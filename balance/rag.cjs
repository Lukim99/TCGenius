'use strict';

const { types, compact, number, findTargets, propose } = require('./rag-ask.cjs');
const { retrieve, officialNotes, asksHistory, fromLibrary } = require('./rag-search.cjs');

const kind = obj => Object.hasOwn(types,obj.kind) ? types[obj.kind] : '기타';
const fmt = (f,n) => number(n)+f.unit;
const signed = n => {
  const rounded=Number(n.toFixed(4));
  return (n>0?'+':'')+number(rounded || n);
};
const changed = (object,patch) => object?.fields.filter(f=>Number.isFinite(patch?.values?.[f.id])) || [];
const samePatch = (a,b) => a?.id === b?.id && a?.mode === b?.mode &&
  Object.keys(a.values).length===Object.keys(b.values).length &&
  Object.entries(a.values).every(([k,v])=>v===b.values[k]);

function describe(object,patch) {
  const fields = changed(object,patch);
  const list = fields.map(f=>f.name+' '+fmt(f,f.value)+' → '+fmt(f,patch.values[f.id]));
  if (patch.mode==='swap') list.unshift('교체');
  return object.name+' '+list.join(', ');
}
function current(object,question,fields) {
  const q = compact(question);
  const info = [];
  if (Number.isFinite(object.owned)) info.push('보유 '+number(object.owned));
  if (Number.isFinite(object.equipped) && /^(gear|avatar|card|passive|title|orb|pet)$/.test(object.kind))
    info.push((object.kind==='card'?'주 카드 또는 슬롯 사용':'장착')+' '+number(object.equipped));
  const sorted = object.fields.slice().sort((a,b)=>{
    const score = f => fields.includes(f)?2:q.includes(compact(f.name))?1:0;
    return score(b)-score(a);
  });
  for (const f of sorted.slice(0,5)) info.push(f.name+' '+fmt(f,f.value));
  return info.join(', ') || String(object.description||object.category||kind(object)).slice(0,180);
}

// 이름, 행 식별자, 비고, 텍스트 필드는 집계하지 않는다.
function summary(report,question) {
  if (!report) return '';
  if (!Array.isArray(report.rows)) {
    const {total,applied,up,down,same,mean} = report;
    if (![total,applied,up,down,same].every(n=>Number.isSafeInteger(n)&&n>=0) || !Number.isFinite(mean)) return '';
    return '전체 '+number(total)+'명 중 적용 '+number(applied)+'명. 전투력 상승 '+number(up)+'명, 하락 '+number(down)+'명, 동일 '+number(same)+'명. 평균 변화 '+signed(mean)+'.';
  }
  const rows = report.rows.filter(r=>r.applied && r.before && r.after);
  const valid = (row,k) => Number.isFinite(row.before[k]) && Number.isFinite(row.after[k]);
  const changes = key => rows.filter(r=>valid(r,key)).map(r=>r.after[key]-r.before[key]);
  const average = values => values.reduce((a,b)=>a+b,0)/values.length;
  const power = changes('power');
  const parts = ['전체 '+number(report.rows.length)+'명 중 '+number(rows.length)+'명에게 적용됩니다.'];
  if (!rows.length) return parts[0]+' 현재 적용 조건을 충족한 캐릭터가 없습니다.';
  if (!power.length) return parts[0]+' 적용 대상의 전투력 자료가 부족합니다.';
  const up = power.filter(x=>x>0).length, down = power.filter(x=>x<0).length;
  parts.push('전투력 평균 '+signed(average(power))+' (상승 '+number(up)+'명, 하락 '+number(down)+'명, 유지 '+number(power.length-up-down)+'명)');
  if (power.length>=2 && /누가|누구|집단|구간|차이|캐릭터마다|유리|불리|격차|위험|순위/.test(question)) {
    const sorted=rows.filter(r=>valid(r,'power')).sort((a,b)=>a.before.power-b.before.power);
    const pivot=sorted[Math.floor((sorted.length-1)/2)].before.power;
    const low=sorted.filter(r=>r.before.power<=pivot), high=sorted.slice(low.length);
    const group=members=>'('+number(members.length)+'명) 평균 '+signed(average(members.map(r=>r.after.power-r.before.power)));
    if (high.length) parts.push('기존 전투력 '+number(pivot)+' 이하'+group(low)+', 초과'+group(high));
  }
  const gate = rows.filter(r=>valid(r,'power') && valid(r,'recommended') && r.before.field===r.after.field);
  const crossed = gate.map(r=>Number(r.after.power>=r.after.recommended)-Number(r.before.power>=r.before.recommended));
  if (crossed.some(Boolean)) parts.push('사냥터 권장 전투력 신규 도달 '+number(crossed.filter(x=>x>0).length)+'명, 미달 전환 '+number(crossed.filter(x=>x<0).length)+'명');
  const hits = changes('hits'), gold = changes('gold'), kill = changes('killChance');
  const hunting=/사냥|처치|타수|확률|평타|한방|한 방/.test(question);
  const economy=/골드|지급|수입|경제|재화|보상/.test(question);
  if (hits.length && (hunting || hits.some(Boolean))) parts.push('평타당 예상 처치 수 평균 '+signed(average(hits))+'마리 ('+number(hits.length)+'명)');
  if (kill.length && hunting) parts.push('평타로 처치할 확률 평균 '+signed(average(kill))+'%p');
  if (gold.length && (economy || gold.some(Boolean))) {
    const count=gold.filter(Boolean).length;
    parts.push('한도 적용 전 평타 100회 예상 골드 평균 '+signed(average(gold))+' ('+number(gold.length)+'명 중 '+number(count)+'명 변동)');
  }
  return parts.join('\n');
}

function intent(question) {
  const q = compact(question);
  const goals = [];
  if (/누가|유리|불리|어떤유저|피해자|누구|집단|차이|캐릭터마다/.test(q)) goals.push('효과를 받거나 놓치는 집단의 차이');
  if (/사냥|처치|평타|타수|클리어|던전/.test(q)) goals.push('사냥 효율과 처치 구간');
  if (/수입|경제|재화|드롭|공급|재고|골드|상점|가격/.test(q)) goals.push('보상과 경제에 미치는 경로');
  if (/재료|제작|레시피/.test(q)) goals.push('제작할 때 부족해지는 재료와 수량 변경의 영향');
  if (/전투력|순위|랭킹|역전/.test(q)) goals.push('전투력 변화와 순위 해석');
  if (/교체|신규|새로운|새로추가/.test(q)) goals.push('기존 선택지를 대체할 가능성');
  if (/확률|보장|발동률/.test(q)) goals.push('확률이 달라지는 조건');
  return goals.join(', ') || '적용 조건과 패치 전 확인할 위험';
}

const labels = {
  'stat.atk':'공격력', 'plusStat.atk':'공격력 보너스', 'stat.hp':'체력', 'stat.def':'방어력',
  'stat.crit':'치명타 확률', 'stat.critMul':'치명타 배율', 'stat.pnt':'관통', 'passive.rate':'패시브 발동률',
  'unique.drop':'드롭률', 'unique.finalDamage':'최종 피해', 'unique.defense':'받는 피해 감소',
  'unique.recovery':'회복과 보호막', 'unique.crit':'치명타 확률', 'base.atk':'기초 공격력 가산'
};
// 외부 모델은 검토 문장만 작성한다. 질문과 운영표, 패치 노트 원문은 전송하지 않는다.
function promptFor(topic,object,patch,stats,sources) {
  const fields = changed(object,patch).slice(0,4).map(f=>{
    const label = Object.hasOwn(labels,f.id)?labels[f.id]:'수치';
    const unit = f.unit==='%' ? '%' : '';
    return label+' '+number(f.value)+unit+' → '+number(patch.values[f.id])+unit;
  });
  return [
    'RPGenius 게임 밸런스 담당자가 확인할 구체적인 조건을 근거 문단 안에서만 찾아 답하세요.',
    '검토 주제 '+topic+'. 대상 '+(object?kind(object):'게임 규칙')+'.',
    patch ? (patch.mode==='swap'?'교체 ':'조정 ')+fields.join(', ') : '',
    stats || '이 요청에는 계산 결과가 없습니다. 영향의 크기나 방향을 단정하지 마세요.',
    ...sources.map(s=>'['+s.id+'] '+s.excerpt),
    '앞쪽 근거 한두 개만 사용하세요. 한국어로 총 90자 이내, 짧은 두 문장으로 씁니다. 첫 문장은 결과가 갈릴 수 있는 조건을 짚습니다. 다음 문장은 무엇을 나눠서 비교할지 제안합니다.',
    '“기준이 되므로”, “경로에 의해”, “하는 것이 좋습니다” 같은 말은 생략하세요. 효과를 단정하거나 유저 행동과 매출을 예측하지 마세요.',
    '숫자, 이름, 인용 표시, 목록은 본문에 쓰지 말고 구분은 쉼표로 하세요.',
    '코드 블록 없이 JSON 객체만 반환하세요. review는 본문, basis는 사용한 문단 번호의 정수 배열입니다. 예시 {"review":"검토 문장","basis":['+sources[0].id+']}'
  ].filter(Boolean).join('\n');
}
async function ollama(model,prompt) {
  const r = await fetch('http://127.0.0.1:11434/api/chat',{
    method:'POST', redirect:'error', headers:{'content-type':'application/json'},signal:AbortSignal.timeout(12000),
    body:JSON.stringify({model,stream:false,format:'json',options:{temperature:.15,num_predict:350},messages:[{role:'user',content:prompt}]})
  });
  if (!r.ok) throw new Error('ollama');
  return (await r.json()).message?.content;
}
async function review(prompt,sources,{generate,modelName,ollamaModel}) {
  const providers = [];
  if (typeof generate==='function') providers.push([modelName||'GPT',generate]);
  if (ollamaModel) providers.push([ollamaModel,p=>ollama(ollamaModel,p)]);
  for (const [model,run] of providers) {
    try {
      if (prompt.length>2000) break;
      const raw = await run(prompt);
      const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));
      const {basis} = parsed;
      const review = typeof parsed.review==='string' ? parsed.review.replace(/[·ㆍ]/g,', ').replace(/ㅡ/g,' ').replace(/\s+/g,' ') : '';
      if (!Array.isArray(basis) || !basis.length || !basis.every(n=>Number.isInteger(n)&&sources.some(s=>s.id===String(n)))) continue;
      if (!/[가-힣]/.test(review) || /[\d%<>#*[\]]|https?:|검토 문장/.test(review) || review.length>340) continue;
      return {model,mode:'ai',text:review.trim()+' '+[...new Set(basis)].map(n=>'['+n+']').join('')};
    } catch { /* 인증 정보나 외부 오류 본문은 사용자 화면으로 내보내지 않는다. */ }
  }
  if (providers.length) return {warning:'AI 답변을 확인할 수 없어 관련 규칙을 표시합니다.'};
  return {};
}

async function answer({question,objects=[],report,history=[],library=[],gameRoot,generate,modelName,ollamaModel}) {
  const q = String(question||'').trim().slice(0,600);
  const response = {text:'',sources:[],model:'TextRank',mode:'search'};
  function source(title,excerpt,objectId) {
    const id=String(response.sources.length+1);
    const item = {id,title,excerpt};
    if (objectId) item.objectId=objectId;
    response.sources.push(item);
    return item;
  }
  const targets = findTargets(q,objects);
  if (targets.length>1) {
    response.text = '여러 대상이 검색됐습니다. 검토할 항목을 선택하세요.';
    for (const obj of targets.slice(0,6)) source(kind(obj)+' / '+obj.name,current(obj,q,[]),obj.id);
    return response;
  }
  const active = report?.patch;
  const followup = /이\s*(장비|값|변경|수치|항목|결과)|현재|방금|누가|결과|변경\s*후|이걸/.test(q);
  const obj = targets[0] || (followup && active && objects.find(o=>o.id===active.id)) || undefined;
  const notes = officialNotes(q,obj,history);
  if (asksHistory(q) && !/영향|교체|바꾸|유리|불리|위험|시뮬|비교|예상|계산/.test(q)) {
    for (const note of notes) {
      const s=source(note.title,note.excerpt,obj?.id);
      response.text += (response.text?'\n\n':'')+s.title+' ['+s.id+']\n'+s.excerpt;
    }
    if (!notes.length) response.text='공식 패치 노트에서 관련 기록을 찾지 못했습니다.';
    return response;
  }
  const {suggestion,message} = obj ? propose(q,obj,active) : {};
  const matched = obj && active?.id===obj.id && !message && (!suggestion || samePatch(suggestion,active));
  const stats = matched ? summary(report,q) : '';
  const patch = suggestion || (matched ? active : undefined);
  const fields = changed(obj,patch);
  const paragraphs = [];
  if (obj) {
    const excerpt = current(obj,q,fields);
    const s = source(kind(obj)+' / '+obj.name,excerpt,obj.id);
    if (suggestion && !stats) {
      response.suggestion=suggestion;
      paragraphs.push(describe(obj,suggestion)+' ['+s.id+']\n변경안을 불러와 계산하면 캐릭터별 결과를 볼 수 있습니다.');
    } else if (!stats) paragraphs.push(obj.name+' ['+s.id+']\n'+excerpt);
    if (message) paragraphs.push(message);
    if (stats) {
      const result=source('변경 결과 / '+describe(obj,active),stats,obj.id);
      paragraphs.push(describe(obj,active)+' ['+result.id+']\n'+stats);
    }
  }
  const libraryRows=fromLibrary(q,obj,library);
  for (const row of libraryRows) {
    const s=source(row.title,row.excerpt);
    if (!obj || /어디|수급|획득|얻|보상|뽑기|상자|꾸러미|재료/.test(q))
      paragraphs.push(s.title+' ['+s.id+']\n'+s.excerpt);
  }
  const docs = retrieve([q,...libraryRows.map(r=>r.group)].join(' '),obj,fields,gameRoot);
  const rules = docs.map(d=>source(d.title+' ('+d.file+(d.line?':'+d.line:' / '+d.fn)+')',d.excerpt));
  for (const note of notes) {
    const s=source(note.title,note.excerpt);
    if (asksHistory(q)) paragraphs.push(s.title+' ['+s.id+']\n'+s.excerpt);
  }
  if (rules.length && !message) {
    const result=await review(promptFor(intent(q),obj,patch,stats,rules),rules,{generate,modelName,ollamaModel});
    if (result.mode==='ai') {
      response.model=result.model;
      response.mode=result.mode;
      paragraphs.push(result.text);
    } else {
      if (result.warning) response.warning=result.warning;
      paragraphs.push(rules[0].excerpt+' ['+rules[0].id+']\n'+docs[0].check);
    }
  }
  response.text=paragraphs.join('\n\n') || '일치하는 항목을 찾지 못했습니다. 운영표의 이름이나 확인할 규칙을 입력하세요.';
  return response;
}

module.exports = { answer };
