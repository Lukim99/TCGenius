'use strict';

const fs = require('node:fs');
const path = require('node:path');
const rules = require('./rag-rules.cjs');
const { types, clean, compact, number } = require('./rag-ask.cjs');

// 조사나 띄어쓰기가 달라도 검색되도록 두 글자씩 분해한다.
function terms(text) {
  const tf = new Map();
  const add = t => tf.set(t, (tf.get(t) || 0) + 1);
  for (const word of clean(text).match(/[가-힣a-z]+/g) || []) {
    if (word === '펫') add(word);
    for (let i=1; i<word.length; i++) add(word.slice(i-1,i+1));
  }
  return tf;
}

const docs = rules.map(([title,anchor,tags,excerpt,check]) => {
  const [file,fn] = (anchor.includes(':') ? anchor : 'rpgenius.js:'+anchor).split(':');
  const tf = terms(title+' '+tags+' '+excerpt);
  const length = [...tf.values()].reduce((a,b)=>a+b,0);
  return { title, file, fn, tags:clean(tags).split(' '), excerpt, check, tf, length };
});
const df = new Map();
for (const doc of docs) for (const token of doc.tf.keys()) df.set(token,(df.get(token)||0)+1);
const idf = token => Math.log(1+(docs.length-(df.get(token)||0)+.5)/((df.get(token)||0)+.5));
const avg = docs.reduce((s,d)=>s+d.length,0)/docs.length;

let cachedRoot, anchors;
function locations(gameRoot) {
  if (!gameRoot) return null;
  if (cachedRoot === gameRoot) return anchors;
  const points = new Map();
  for (const file of new Set(docs.map(d=>d.file))) {
    // 코드나 주석은 모델에 보내지 않고, 현재 배포본의 함수 위치만 참조한다.
    let lines;
    try { lines = fs.readFileSync(path.join(gameRoot, file),'utf8').split('\n'); }
    catch { continue; }
    lines.forEach((line,i)=>{
      const match = line.match(/^\s*(?:async\s+)?function\s+(\w+)\s*\(/);
      if (match) points.set(file+':'+match[1], i+1);
    });
  }
  cachedRoot = gameRoot;
  anchors = points;
  return points;
}

// 질의와 직접 맞는 문단을 BM25로 골라낸 다음, 상위 문단 간의 공통 주제를
// 이용해 순위를 보정한다. 각 단계에서 질문과 가장 가까운 문단에 우선순위를 둔다.
function textRank(candidates) {
  const sum = arr => arr.reduce((a,b)=>a+b,0);
  const norm = arr => {
    const total = sum(arr);
    return total ? arr.map(x=>x/total) : null;
  };
  const prior = norm(candidates.map(x=>x.score*x.score));
  const links = candidates.map(({doc:a})=>norm(candidates.map(({doc:b})=>{
    if (a===b) return 0;
    let shared = 0;
    for (const token of a.tf.keys()) if (b.tf.has(token)) shared+=idf(token);
    return shared / Math.sqrt(a.length*b.length);
  })) || prior);
  let rank = prior;
  for (let n=0; n<8; n++) rank = prior.map((p,i)=>.7*p+.3*sum(links.map((edge,j)=>rank[j]*edge[i])));
  return candidates.map(({doc},i)=>({doc,weight:rank[i]})).sort((a,b)=>b.weight-a.weight);
}

const hints = {
  gear:'장착 조건', avatar:'능력치 아바타', card:'주 카드', passive:'패시브',
  skill:'스킬 계수', shop:'상점 구매', dungeon:'사냥터 입장', pet:'펫 세트',
  recipe:'제작 재료', orb:'보주', title:'칭호', draw:'뽑기'
};
// '공격력'처럼 여러 계통에 공통인 용어 하나로 무관한 계통을 추천하지 않는다.
const specific = {
  '칭호와 무기 강화':/칭호/,
  '보주의 모든 능력치':/보주|올스탯|모든능력치/,
  '운명 발동과 관통':/운명|아이온|방어무시/,
  '펫과 세트':/펫/,
  '유니크 아바타의 선택 효과':/아바타|유니크|선택옵션/,
  '외형과 능력치 아바타':/아바타|외형|코스튬|스킨/,
  '바인드 큐브와 합성 보장':/합성|바인드큐브|보장|천장/,
  '주 카드 종류와 기초 능력치':/카드|캐릭터|각성|광폭|전직/,
  '카드 슬롯':/카드|슬롯|각성|광폭|전직/,
  '상점 잔여 구매량':/상점|구매|가격|판매|상품/,
  '뽑기 구성과 지급 순서':/추첨|뽑기|상자|꾸러미|가챠|번들/,
  '사냥터 입장과 권장 전투력':/권장|사냥터|입장|던전|진입/,
};
function retrieve(question, object, fields, gameRoot) {
  const points = locations(gameRoot);
  const q = object?.kind==='gear' ? clean(question).replace(clean(object.name),'') : clean(question);
  const focus = fields.map(f=>f.name).join(' ');
  const context = object ? [object.name, hints[object.kind]||'', types[object.kind]].join(' ') : '';
  const text = compact(q+' '+focus);
  const background = compact(context);
  const query = terms(q+' '+focus);
  const nearby = terms(context);
  const ranked = [];
  for (const doc of docs) {
    if (specific[doc.title] && !specific[doc.title].test(text+background)) continue;
    const line = points?.get(doc.file+':'+doc.fn);
    if (points && !line) continue;
    let score = 0;
    const b = 1.2*(.25+.75*doc.length/avg);
    for (const [token,tf] of doc.tf) {
      const weight = query.has(token) ? 1 : nearby.has(token) ? .45 : 0;
      score += weight*idf(token)*tf*2.2/(tf+b);
    }
    for (const tag of doc.tags) if (tag.length>1 || tag==='펫') {
      if (text.includes(tag)) score += tag.length*1.75;
      else if (background.includes(tag)) score += tag.length*.7;
    }
    if (text.includes(compact(doc.title))) score += 9;
    if (/공격력/.test(text) && doc.fn==='addPercent') score+=10;
    if (/수급|어디|획득|얻|뽑기|꾸러미/.test(text) && doc.fn==='pickPackEntry') score+=15;
    if (/재료|제작/.test(text) && doc.fn==='getCraftRecipeStatus') score+=15;
    if (/교체|착용|장착/.test(text) && object?.kind==='gear' && doc.fn==='isEquipmentEffectActive') score+=10;
    if (object?.kind==='card' && doc.fn==='calculateCardSlotEffects' && /슬롯|보조/.test(text)) score+=12;
    if (object?.kind==='card' && doc.fn==='calculateUserStats' && doc.tags.includes('카드') && /기초/.test(text)) score+=12;
    if (score >= 3) ranked.push({doc:{...doc,line},score});
  }
  ranked.sort((a,b)=>b.score-a.score);
  if (!ranked.length) return [];
  return textRank(ranked.filter(r=>r.score>=ranked[0].score*.22).slice(0,7)).slice(0,3).map(x=>x.doc);
}

const asksHistory = question => /패치\s*노트|이전\s*패치|지난\s*패치|최근|최신|변경\s*이력|언제.*(출시|추가|등장|패치|변경)|업데이트|과거/.test(question);
function officialNotes(question,object,history) {
  const explicit = asksHistory(question);
  if (!Array.isArray(history) || (!explicit && !object)) return [];
  const name = compact(object?.name);
  const query = terms(question.replace(/패치\s*노트|이전|언제|지난|최근|최신|변경\s*이력|업데이트|과거|알려\s*줘|보여\s*줘|내용|요약/g,''));
  const matches = [];
  for (const note of history.slice(0,150)) {
    const title = String(note?.title||'').trim().slice(0,80);
    const body = String(note?.textbody||'').slice(0,30000);
    if (!title && !body) continue;
    let best;
    for (const line of (title+'\n'+body).split(/\r?\n/)) {
      const text = compact(line);
      if (!text) continue;
      const direct = name && text.includes(name);
      if (name && !direct) continue;
      const tokens = terms(line);
      let score = direct ? 20 : 0;
      for (const token of query.keys()) if (tokens.has(token)) score += 1;
      if (!name && query.size && score < Math.min(2,query.size)) continue;
      if (!best || best.score < score) {
        const pos = direct ? line.indexOf(object.name) : 0;
        const start = Math.max(0,pos-40);
        best = {score,excerpt:(start?'…':'')+line.slice(start,start+180).trim()+(line.length>start+180?'…':'')};
      }
    }
    if (best) {
      const date = String(note.date||'').match(/^\d{4}[-.]\d{1,2}[-.]\d{1,2}/)?.[0] || '';
      matches.push({...best,date,title:[date,title||'패치 노트'].filter(Boolean).join(' ')});
    }
  }
  return matches.sort((a,b)=>b.date.localeCompare(a.date)||b.score-a.score).slice(0,explicit?2:1);
}

// 도감 원문과 현재 뽑기 구성은 관리자 화면에서만 인용한다.
function fromLibrary(question,obj,library) {
  const q=compact(question);
  const named=[], rewards=[];
  const lookup=/어디|수급|획득|얻|보상|뽑기|확률|상자|꾸러미|재료/.test(q);
  for (const row of library) {
    const name=compact(row.name);
    if (name.length<2) continue;
    if (q.includes(name) && (name.length>2 || clean(question).split(/\s+/).some(w=>w.startsWith(name)))) named.push(row);
    else if (lookup && row.drops?.some(d=>{
      const drop=compact(d.name);
      return drop.length>=2 && (obj?drop===compact(obj.name):q.includes(drop));
    })) rewards.push(row);
  }
  named.sort((a,b)=>b.name.length-a.name.length);
  const rows=named.filter(r=>!named.some(s=>s.name!==r.name && s.name.includes(r.name)));
  return [...rows,...rewards].slice(0,3).map(row=>{
    const parts=[row.info, row.detail?.slice(0,100)].filter(Boolean);
    if (row.drops?.length) {
      let total=0;
      const draw=row.group==='뽑기';
      const drops=row.drops.map((d,i)=>{
        // pickPackEntry는 남은 구간을 마지막 보상에 배정한다.
        const chance=i===row.drops.length-1 ? 1-total : Math.min(1-total,Math.max(0,d.weight||0));
        total+=chance;
        return {hit:d.name && q.includes(compact(d.name)),text:d.name+' '+d.count+'개'+(draw?' '+number(chance*100)+'%':'')};
      });
      const hits=drops.filter(d=>d.hit);
      const list=hits.length?hits:drops;
      parts.push((draw?'추첨 1회 ':'구성 ')+list.slice(0,4).map(d=>d.text).join(', ')+(list.length>4?' 외 '+(list.length-4)+'개':''));
    }
    return {title:row.group+' / '+row.name,group:row.group,excerpt:parts.join(', ').slice(0,270)};
  });
}
module.exports = { retrieve, officialNotes, asksHistory, fromLibrary };
