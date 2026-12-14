'use strict';

const types = {
  gear: '장비', avatar: '아바타', card: '캐릭터 카드', passive: '패시브', skill: '스킬',
  shop: '상점', dungeon: '사냥터', item: '아이템', pet: '펫', recipe: '제작', orb: '보주', title: '칭호', draw: '뽑기', other: '기타'
};
const clean = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[−–]/g, '-')
  .replace(/드랍(율|률)?/g, '드롭$1').replace(/드롭율/g, '드롭률').replace(/치확/g, '치명타 확률')
  .replace(/치명\s*확률/g, '치명타 확률').replace(/공격\s*속도/g, '공속').replace(/방관/g, '관통')
  .replace(/체력|hp/gi, '체력').replace(/마나|mp/gi, '마나').replace(/발동\s*확률/g, '발동률')
  .replace(/(?:퍼센트|%)\s*포인트/g, '%p').replace(/퍼센트/g, '%');
const compact = text => clean(text).replace(/[\s'‘’“”"()[\]{}]/g,'');
const number = value => value.toLocaleString('ko-KR', { maximumFractionDigits: 8 });
const aliases = {
  'passive.rate': ['패시브확률','패시브발동률','발동률'],
  'stat.atk': ['기본공격력','공격력'], 'plusStat.atk': ['공격력%','공격력증가율','공격력보너스'],
  'stat.crit': ['치명타확률'], 'stat.critMul': ['치명타배율','치명타피해','치명피해'],
  'stat.pnt': ['방어관통','관통력'], 'unique.drop': ['드롭률','드롭확률'],
  'unique.recovery': ['회복','보호막'], 'unique.defense': ['받는피해감소','받피감']
};
function findTargets(q, objects) {
  const text = compact(q).replace(/유니크아바타/g, '유니크');
  const words = clean(q).split(/[^\p{Letter}\d]+/u);
  const kinds = Object.keys(types).filter(k => text.includes(compact(types[k])));
  const hits = [], related = [];
  for (const obj of objects) {
    const name = compact(obj.name);
    const title = name.replace(/^\d+차(?=유니크)/, '');
    if (!title || title.length < 2) continue;
    if (title.startsWith('유니크') && text.includes('유니크') && text.includes(title.slice(3)) && !text.includes(title)) {
      hits.push({obj,title,exact:false,explicit:true});
      continue;
    }
    if (!text.includes(title)) {
      const short = clean(obj.name).split(/\s+/).at(-1);
      if (short.length>=3 && words.some(w=>w.startsWith(short)) && (!kinds.length || kinds.includes(obj.kind))) related.push(obj);
      continue;
    }
    if (title.length===2 && !words.some(w=>w.startsWith(title)) && !kinds.includes(obj.kind)) continue;
    if (obj.kind==='card' && /유니크|아바타/.test(text) && !/카드|캐릭터/.test(text)) continue;
    hits.push({ obj, title, exact: text.includes(name), explicit: kinds.includes(obj.kind) });
  }
  if (!hits.length) return related.length>1 ? related : [];
  // '운명'과 '운명의 아이온'이 함께 잡히면 긴 명칭의 일부인지 먼저 구분한다.
  const longer = new Set(hits.map(x => x.title));
  const named = hits.filter(({title,obj}) => ![...longer].some(n => n !== title && n.includes(title) && !text.replace(n,'').includes(title))
    && !(obj.kind==='passive' && hits.some(h=>h.obj.kind==='gear' && h.obj.fields.some(f=>f.id==='passive.rate' && compact(f.name).startsWith(title)))));
  const first = named.filter(v => v.explicit);
  const choices = first.length ? first : named;
  const editable = choices.filter(v => v.obj.fields.length);
  const pool = (editable.length && !first.length ? editable : choices).sort((x,y) => Number(y.exact)-Number(x.exact));
  return pool.map(hit => hit.obj);
}
function chooseField(text, obj, patch) {
  const matches = [];
  for (const f of obj.fields) {
    const label = compact(f.name);
    const plain = label.replace(/^(선택|기초)/,'').replace(/가산$/,'');
    const words = [label,plain,...(aliases[f.id] || [])].filter(w => w && text.includes(w));
    if (words.length) matches.push({field:f, word:words.sort((a,b)=>b.length-a.length)[0]});
  }
  const filtered = matches.filter(x => !matches.some(y => x !== y && y.word !== x.word && y.word.includes(x.word)));
  if (filtered.length) return filtered.length === 1 ? filtered[0].field : null;
  if (obj.fields.length === 1 && /수치|효과|발동률|확률|가격|관통|공격력|체력|방어력/.test(text) === false) return obj.fields[0];
  if (patch && patch.id === obj.id && /이값|이수치|그대로|이항목|이걸|대신/.test(text) && Object.keys(patch.values).length === 1) {
    return obj.fields.find(f => Object.hasOwn(patch.values, f.id));
  }
  return null;
}
function propose(question, obj, active) {
  if (!['gear','passive','card','avatar'].includes(obj.kind)) return {};
  const raw = compact(question).replace(/유니크아바타/g,'유니크');
  const name = compact(obj.name);
  const q = raw.replace(raw.includes(name)?name:name.replace(/^\d+차(?=유니크)/,''),'')
    .replace(/(\d),(?=\d{3}(\D|$))/g,'$1');
  const swapping = /교체|갈아끼|바꿔끼|새로장착/.test(q);
  const tokens = [...q.matchAll(/([+-]?)(\d+(?:\.\d+)?|\.\d+)(%p?)?/g)]
    .filter(t=>!/^성|^차|^강|^명|^레벨/.test(q.slice(t.index+t[0].length)));
  const swap = obj.canSwap && swapping;
  if (swapping && !swap) return {message:'이 항목은 교체 대신 수치 조정만 지원합니다.'};
  if (!tokens.length) return swap ? {suggestion:{id:obj.id, mode:'swap', values:{}}} : {};
  const field = chooseField(q, obj, active);
  if (!field) return obj.fields.length ? {message:'어떤 수치를 바꿀지 항목 이름과 변경량을 하나씩 입력하세요.'} : {};
  if (/\d+강/.test(q)) return {message:'특정 강화 단계만 따로 수정할 수 없습니다. 기본 능력치 또는 비율 보너스를 지정하세요.'};
  if (obj.kind==='card' && (/\d+성/.test(q) || /슬롯/.test(q)) && !field.id.startsWith('slot.'))
    return {message:'기초 능력치 가산은 모든 성급에 적용됩니다. 슬롯 효과를 바꿀 때는 카드 종류와 5성 기준 항목을 지정하세요.'};
  const fromTo = tokens.length === 2 && /에서|→|부터/.test(q.slice(tokens[0].index, tokens[1].index));
  if (tokens.length !== 1 && !fromTo) return {message:'여러 값을 함께 검토할 때는 변경안에서 직접 지정하세요.'};
  if (fromTo && Number(tokens[0][1]+tokens[0][2]) !== field.value) return {message:'입력한 시작값과 운영표의 현재 값이 다릅니다. 현재 값부터 확인하세요.'};
  const t = tokens.at(-1), text = q.slice(t.index+t[0].length);
  const direction = q.replace(compact(field.name).replace(/^선택/,''),'').replace(/받피감|증가율/,'');
  const inc = /증가|올리|올려|오르|늘리|늘려|높이|높여|더하|더해|상향|추가|버프/.test(direction);
  const dec = /감소|내리|내려|줄이|줄여|낮추|낮춰|빼면|차감|하향|너프/.test(direction);
  const fixed = fromTo || /^(으?로|지정|설정|맞춰)/.test(text) || q[t.index-1] === '=';
  if (!fixed && !inc && !dec && !t[1]) return {message:'변경량은 + 또는 −로, 목표값은 “으로 설정”으로 표시하세요.'};
  if (!fixed && (inc && dec || t[1] === '+' && dec || t[1] === '-' && inc))
    return {message:'증가와 감소가 함께 읽힙니다. 변경할 항목과 방향을 다시 확인하세요.'};
  const percent = /^%/.test(field.unit), relative = q.includes('상대') && t[3] === '%';
  if (t[3] && !percent && !relative) return {message:'선택한 항목은 비율 단위가 아닙니다. 고정 수치 또는 상대 변화율을 지정하세요.'};
  if (percent && !fixed && t[3] === '%' && !relative)
    return {message:'기존 비율에 더할 때는 “+1%p”, 현재 값의 1%만큼 늘릴 때는 “상대 1% 증가”로 적어 주세요.'};
  const n = Number(t[2]) * (t[1] === '-' || (!fixed && dec) ? -1 : 1);
  const v = Number((fixed ? n : relative ? field.value*(1+n/100) : field.value+n).toFixed(8));
  if (!Number.isFinite(v) || v < (field.min ?? -Infinity) || v > (field.max ?? Infinity) || field.id.endsWith('.maxCmb') && !Number.isInteger(v))
    return {message:'입력한 수치가 현재 항목의 조정 범위를 벗어납니다.'};
  if (v === field.value && !swap) return {message:'운영표에 이미 같은 값이 설정돼 있습니다.'};
  return {suggestion:{id:obj.id, mode:swap ? 'swap':'edit', values:{[field.id]:v}}};
}
module.exports = {types, clean, compact, number, findTargets, propose};
