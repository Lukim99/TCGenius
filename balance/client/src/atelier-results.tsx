import {Fragment, useMemo, useRef, useState} from 'react'
import {ArrowRight, ArrowUpLeft, Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, Download, Pin, Search, Sparkles, X} from 'lucide-react'
import type {Character, Row, Stats} from './domain'
import {changeUnit,clock,diff,download,fmt,pct,sign,tint,type Analysis} from './atelier-shared'
import {HuntBudget} from './atelier-economy'

type Metric = Exclude<keyof Stats,'field'|'recommended'>
const metrics:Record<Metric,[string,string]>={
  power:['전투력',''],attack:['공격력',''],hp:['체력',''],defense:['방어력',''],crit:['치명타 확률','%'],
  basicDamage:['평타 피해',''],killChance:['1마리 이상 처치 확률','%'],hits:['평타당 처치','마리'],gold:['평타 100회 골드','골드'],
  pen:['방어 관통력',''],drop:['드롭 보너스','%'],finalDamage:['최종 피해 보너스','%'],damage:['피해량 보너스','%'],
  mp:['MP',''],critDamage:['치명타 피해','%'],combo:['연격 확률','%'],goldBonus:['골드 보너스','%'],penetrationRate:['방어력 감소율','%'],
  takenDamage:['받는 피해','%'],recovery:['회복 효과','%'],shield:['보호막 효과','%']
}
const ids=Object.keys(metrics) as Metric[]
type Category='up'|'same'|'down'|'off'
const status:Record<Category,string>={up:'증가',same:'동일',down:'감소',off:'비교 제외'}
const categories=Object.keys(status) as Category[]
const who:Record<'card'|'level'|'stars'|'form'|'gear'|'avatar',string>={card:'주 카드',level:'레벨',stars:'성급',form:'카드 종류',gear:'기존 무기',avatar:'아바타'}
type Group=keyof typeof who
const tag=(n:number):Category=>n>0?'up':n<0?'down':'same'
const hunting:Metric[]=['hits','gold','basicDamage','killChance']
const qualifies=(r:Row|undefined,k:Metric)=>!!r?.applied&&Number.isFinite(r.before[k])&&Number.isFinite(r.after[k])
const value=(n:number|undefined,unit='')=>n!=null&&Number.isFinite(n)?fmt(n)+unit:'미집계'
const mean=(arr:number[])=>arr.reduce((sum,v)=>sum+v,0)/arr.length
const slug=(p:Character,g:Group)=>{
  if(g==='level'){
    const start=Math.floor((p.level-1)/25)*25+1
    return '레벨 '+start+'~'+(start+24)
  }
  return g==='stars'?(p.stars?p.stars+'성':'미확인'):p[g]||'없음'
}
type Entry={
  char:Character
  row?:Row
  a?:Row
  before?:number
  after?:number
  delta:number
  side:Category
  reason:string
  pair:string
  gate?:'enter'|'leave'
}
const stepGate=(r:Row|undefined)=>{
  if(!r?.applied||!Number.isFinite(r.before.recommended)||!Number.isFinite(r.after.recommended))return
  const pass=r.before.power>=r.before.recommended!
  const next=r.after.power>=r.after.recommended!
  return pass!==next?(next?'enter':'leave'):undefined
}
function entries(current:Analysis,ref:Analysis|undefined,k:Metric):Entry[]{
  const earlier=new Map(ref?.result.rows.map(r=>[r.id,r]))
  const lookup=new Map(current.result.rows.map(r=>[r.id,r]))
  return current.characters.map(char=>{
    const row=lookup.get(char.id),a=earlier.get(char.id)
    const forecast=qualifies(row,k),previous=qualifies(a,k)
    const joined=!ref||!!previous&&row?.before[k]===a?.before[k]&&(!hunting.includes(k)||row?.before.field===a?.before.field)
    const before=ref?a?.after[k]:row?.before[k]
    const after=row?.after[k]
    const reason=!row?'전투력 계산 자료 부족':!row.applied?row.reason||'변경 대상 아님':!forecast?'지표 미집계':
      !joined?!previous?'A안 '+(a?.reason||'미적용 또는 미집계'):'두 안의 계산 기준이 다릅니다.':''
    const delta=reason?0:diff(after!,before!)
    return {char,row,a,before,after,reason,delta,side:reason?'off':tag(delta),gate:ref?undefined:stepGate(row),
      pair:reason||!ref?'':tag(diff(before!,a!.before[k]!))+'/'+tag(diff(after!,row!.before[k]!))}
  })
}
type Focus = {title:string;rows:Entry[]}
function Spread({rows,unit,open}:{rows:Entry[];unit:string;open:(v:Focus)=>void}){
  const [hover,select]=useState<number>()
  const changed=rows.filter(r=>r.delta!==0)
  const distinct=Array.from(new Set(changed.map(r=>r.delta))).sort((a,b)=>a-b)
  if(!changed.length)return null
  const n=distinct.length>8?8:distinct.length
  const min=distinct[0],max=distinct[distinct.length-1]
  const groups=Array.from({length:n},()=>[] as Entry[])
  for(const row of changed){
    const i=distinct.length<=8?distinct.indexOf(row.delta):Math.min(n-1,Math.floor(n*(row.delta-min)/(max-min)))
    groups[i].push(row)
  }
  const height=Math.max(...groups.map(g=>g.length))
  const limits=groups.map(group=>{
    if(!group.length)return {group,lo:0,hi:0,text:'해당 범위 없음'}
    const values=group.map(x=>x.delta)
    const lo=Math.min(...values),hi=Math.max(...values)
    const text=lo===hi?sign(lo)+unit:sign(lo)+'~'+sign(hi)+unit
    return {group,lo,hi,text}
  })
  const focused=limits[hover??groups.findIndex(g=>g.length===height)]
  return <div className="atl-spread">
    <div className="atl-row">
      <h3>변화량 분포 <small>{fmt(changed.length)}건</small></h3>
      {focused?.group.length>0&&<span>{focused.text} <b>{focused.group.length}건</b></span>}
    </div>
    <div className={'atl-bars'+(n===1?' single':'')} style={{gridTemplateColumns:'repeat('+n+',minmax(0,1fr))'}} onPointerLeave={()=>select(undefined)}>
      {limits.map(({text,group,lo,hi},i)=><button key={i} disabled={!group.length} title={text+' / '+group.length+'건'}
        aria-label={'변화량 '+text+' / '+group.length+'건 보기'} aria-pressed={focused?.group===group}
        className={!group.length?'':lo>0?'atl-positive':hi<0?'atl-negative':'atl-mixed'} onPointerEnter={()=>select(i)} onFocus={()=>select(i)}
        onClick={()=>open({title:'변화량 '+text,rows:group})}>
        <b>{group.length||''}</b><i style={{height:group.length?'max(3px,'+(group.length/height)*74+'%)':'0'}}/>
      </button>)}
    </div>
    <div className="atl-row"><small>{sign(min)}{unit}</small>
      <small>막대를 눌러 기록 보기</small>{min!==max&&<small>{sign(max)}{unit}</small>}
    </div>
  </div>
}
function Matrix({rows,open}:{rows:Entry[];open:(v:Focus)=>void}){
  const changed=rows.filter(r=>r.pair&&r.pair.split('/')[0]!==r.pair.split('/')[1])
  const sides=categories.filter(c=>c!=='off')
  return <section className="atl-grid-compare">
    <div className="atl-row">
      <h3>기존 대비 변화 방향</h3>
      <button className="atl-link" disabled={!changed.length} onClick={()=>open({title:'변화 방향이 다른 캐릭터',rows:changed})}>분류가 다른 {changed.length}건<ChevronRight/></button>
    </div>
    <div className="atl-grid-set">
      <span>행 A / 열 B</span>{sides.map(s=><span key={s}>B {status[s]}</span>)}
      {sides.map(s=><Fragment key={s}>
        <span>A {status[s]}</span>
        {sides.map(t=>{
          const list=rows.filter(r=>r.pair===s+'/'+t)
          const title='A '+status[s]+' / B '+status[t]
          return <button key={t} aria-label={title+' '+list.length+'건'} className={s===t?'':'cross'} disabled={!list.length} onClick={()=>open({title,rows:list})}>{fmt(list.length)}</button>
        })}
      </Fragment>)}
    </div>
    <small>현재 운영값과 비교한 방향입니다. 두 후보를 모두 계산한 캐릭터만 집계합니다.</small>
  </section>
}

function Cohorts({rows,unit,open}:{rows:Entry[];unit:string;open:(v:Focus)=>void}){
  const [group,by]=useState<Group>('card')
  const [expanded,more]=useState(false)
  const grouped=new Map<string,Entry[]>()
  for(const row of rows){
    const key=slug(row.char,group)
    if(!grouped.has(key))grouped.set(key,[])
    grouped.get(key)!.push(row)
  }
  const stats=[...grouped].map(([name,list])=>({name,list,n:list.filter(r=>r.delta!==0).length,avg:mean(list.map(r=>r.delta))}))
    .sort((x,y)=>y.n-x.n||Math.abs(y.avg)-Math.abs(x.avg)||y.list.length-x.list.length)
  const peak=Math.max(...stats.map(x=>Math.abs(x.avg)))||1
  return <div className="atl-cohorts">
    <div className="atl-row"><h3>집단별 변화</h3>
      <select aria-label="집단 나누기" value={group} onChange={e=>{by(e.target.value as Group);more(false)}}>
        {(Object.keys(who) as Group[]).map(k=><option key={k} value={k}>{who[k]}</option>)}
      </select>
    </div>
    <div className="atl-cohort-head"><span>{who[group]}</span><span>변화 / 대상</span><span>평균 차이</span></div>
    <div className="atl-cohort-list">{stats.slice(0,expanded?undefined:5).map(({name,list,n,avg})=><button key={name} onClick={()=>open({title:who[group]+' / '+name,rows:list})}>
      <b>{name}</b><span>{fmt(n)} / {fmt(list.length)}</span>
      <i><i className={tint(avg)} style={{width:50*Math.abs(avg)/peak+'%',...(avg<0?{right:'50%'}:{left:'50%'})}}/></i>
      <span className={tint(avg)}>{sign(avg)}{unit}</span><ChevronRight/>
    </button>)}</div>
    {stats.length>5&&<button className="atl-more" onClick={()=>more(!expanded)}>{expanded?'접기':'전체 '+fmt(stats.length)+'개 집단 보기'}</button>}
  </div>
}

function Individual({e,paired}:{e:Entry;paired:boolean}){
  const {char:c,row,a}=e
  return <div className="atl-person">
    <div className="atl-person-title"><b>{c.name}</b> <span>레벨 {c.level}</span> <span>{c.card} {c.stars?c.stars+'성':''} {c.form}</span></div>
    <div className="atl-worn">
      <span>기존 무기 <b>{c.gear||'없음'}{c.gear&&!!c.gearLevel&&' +'+c.gearLevel}</b></span>
      <span>아바타 <b>{c.avatar||'없음'}</b></span>
      {row?.before.field&&<span>사냥터 <b>{row.before.field}</b></span>}
    </div>
    {e.reason&&<p className="atl-warning">비교 제외 / {e.reason}</p>}
    {row&&<div className={'atl-lineitems'+(paired?' pair':'')}>
      <div><span>지표</span><span>기존</span>{paired&&<span>A안</span>}<span>{paired?'B안':'변경'}</span><span>{paired?'B − A':'차이'}</span></div>
      {ids.map(k=>{
        const before=row.before[k],after=row.applied?row.after[k]:undefined
        const prev=a?.applied?a.after[k]:undefined
        if(before==null&&after==null&&prev==null)return null
        const [name,u]=metrics[k]
        const from=paired?prev:before
        const gap=from!=null&&after!=null&&(!paired||a?.before[k]===before)?diff(after,from):null
        return <div key={k}><b>{name}</b><span>{value(before,u)}</span>{paired&&<span>{value(prev,u)}</span>}
          <span>{value(after,u)}</span><span className={gap?tint(gap):''}>{gap==null?'제외':sign(gap)+changeUnit(u)}</span>
        </div>
      })}
    </div>}
    {row?.before.recommended!=null&&<small>해당 사냥터의 권장 전투력은 {fmt(row.before.recommended)}입니다. 입장 조건과 별개입니다.</small>}
  </div>
}

function People({selection,all,k,analysis,refA,reset}:{selection:Focus;all:Entry[];k:Metric;analysis:Analysis;refA?:Analysis;reset:()=>void}){
  const [q,search]=useState(''),[order,sort]=useState('largest'),[page,turn]=useState(0)
  const [opened,set]=useState('')
  const [metric,unit]=metrics[k],deltaUnit=changeUnit(unit)
  const list=selection.rows.filter(({char:c})=>[c.name,c.card,c.gear,c.avatar,c.form].some(s=>s.toLowerCase().includes(q.trim().toLowerCase())))
  list.sort((x,y)=>order==='desc'?y.delta-x.delta:order==='asc'?x.delta-y.delta:order==='level'?y.char.level-x.char.level:Math.abs(y.delta)-Math.abs(x.delta)||x.char.name.localeCompare(y.char.name,'ko'))
  const size=10,pages=Math.ceil(list.length/size),at=Math.max(0,Math.min(page,pages-1))
  function exportCSV(){
    const csv:(string|number)[][]=[['계산 시각',...(refA?['A안']:[]),'변경안','닉네임','레벨','주 카드','종류','성급','기존 무기','기존 아바타','지표','단위','기존',...(refA?['A안 예측','B안 예측','B안과 A안 차이']:['변경 예측','차이']),'차이 단위','구분','제외 사유','사냥터','권장 전투력','권장 기준 변화']]
    for(const r of list){
      const c=r.char
      csv.push([analysis.result.asOf,...(refA?[refA.summary]:[]),analysis.summary,c.name,c.level,c.card,c.form,c.stars,c.gear,c.avatar,metric,unit,r.row?.before[k]??'',
        ...(refA?[r.a?.applied?r.a.after[k]??'':'']:[]),r.row?.applied?r.row.after[k]??'':'',r.reason?'':r.delta,deltaUnit,status[r.side],r.reason,r.row?.before.field??'',r.row?.before.recommended??'',r.gate==='enter'?'도달':r.gate==='leave'?'미달로 변경':''])
    }
    download(analysis.item.name+'_'+metric+'_영향',csv)
  }
  return <div className="atl-people">
    <div className="atl-row">
      <h3>캐릭터별 {metric} <small>{fmt(list.length)}건</small></h3>
      <button className="atl-link" disabled={!list.length} onClick={exportCSV} title="현재 목록의 닉네임을 포함합니다."><Download/>CSV {fmt(list.length)}행</button>
    </div>
    <div className="atl-row atl-find">
      <div className="atl-search"><Search/><input type="search" aria-label="캐릭터 결과 검색" value={q} placeholder="닉네임, 카드, 무기, 아바타" onChange={e=>{search(e.target.value);turn(0)}}/></div>
      <select value={order} aria-label="캐릭터 정렬" onChange={e=>{sort(e.target.value);turn(0)}}>
        <option value="largest">변화 큰 순</option><option value="desc">증가 순</option><option value="asc">감소 순</option><option value="level">레벨 순</option>
      </select>
    </div>
    <div className="atl-row atl-focus">
      <span>{selection.title}</span>
      {(selection.rows!==all||q)&&<button className="atl-link" onClick={()=>{reset();search('');turn(0)}}>전체 {fmt(all.length)}건 보기<X/></button>}
    </div>
    <div className="atl-record atl-record-head">
      <span>닉네임 / 주 카드</span><span>{refA?'A안':'기존'}</span><span>{refA?'B안':'변경'}</span><span>{refA?'B − A':'차이'}</span>
    </div>
    {list.slice(at*size,(at+1)*size).map(r=>{
      const h=r.char,show=h.id===opened
      return <Fragment key={h.id}>
        <button className="atl-record" onClick={()=>set(show?'':h.id)} aria-expanded={show}>
          <span><b>{h.name}</b><small>{h.card||'주 카드 없음'} / 레벨 {h.level}</small></span>
          {r.reason?<small className="atl-reason">{r.reason}</small>:<>
            <span>{value(r.before,unit)}</span><b>{value(r.after,unit)}</b>
            <strong className={tint(r.delta)}>{sign(r.delta)}{deltaUnit}</strong>
          </>}
          <ChevronDown/>
        </button>
        {show&&<Individual e={r} paired={!!refA}/>}
      </Fragment>
    })}
    {!list.length&&<div className="atl-zero">조건에 맞는 캐릭터가 없습니다.</div>}
    {pages>1&&<div className="atl-pages"><button disabled={at<=0} onClick={()=>turn(at-1)}><ChevronLeft/>이전</button><span>{at+1} / {pages}</span><button disabled={at>=pages-1} onClick={()=>turn(at+1)}>다음<ChevronRight/></button></div>}
  </div>
}

function ReviewActions({text,ask}:{text:string;ask?:()=>void}){
  const [copy,state]=useState<'done'|'manual'>()
  async function share(){
    try{
      await navigator.clipboard.writeText(text)
      state('done')
    }catch{state('manual')}
  }
  return <div>
    <div className="atl-actions">
      <button onClick={share}>{copy==='done'?<Check/>:<ClipboardCheck/>} {copy==='done'?'요약 복사됨':'QA 요약 복사'}</button>
      {ask&&<button onClick={ask}><Sparkles/>AI에 검토 요청</button>}
    </div>
    {copy==='manual'&&<textarea rows={5} readOnly autoFocus onFocus={e=>e.target.select()} aria-label="QA 요약 직접 복사" value={text}/>}
  </div>
}
type Reading={analysis:Analysis;compare?:Analysis;pinned:boolean;pin:()=>void;change:()=>void;ask?:()=>void}
export function Readout(props:Reading){
  const {analysis,compare}=props
  const [single,solo]=useState(false)
  const pair=single?undefined:compare
  const options=useMemo(()=>ids.map(metric=>{
    const rows=entries(analysis,pair,metric)
    return {metric,rows,count:rows.filter(r=>r.delta!==0).length,available:rows.filter(r=>!r.reason).length}
  }).filter(o=>o.available>0||o.metric==='power'),[analysis,pair])
  const [key,pick]=useState<Metric>()
  const selected=options.find(v=>v.metric===key)??options.find(v=>v.count>0)??options[0]
  const prominent=options.filter(o=>o.count||o.metric===selected.metric||o.metric==='power'||o.metric==='gold'||o.metric==='hits')
  const visible=prominent.slice(0,6)
  if(!visible.includes(selected))visible[visible.length-1]=selected
  return <div className="atl-results">
    <div className="atl-row">
      <h2>{compare?'두 안 비교':'변경 영향'}</h2>
      {compare?<div className="atl-filters">
        <button aria-pressed={!single} onClick={()=>solo(false)}>A와 B</button>
        <button aria-pressed={single} onClick={()=>solo(true)}>기존과 B</button>
      </div>:<button className="atl-link" disabled={props.pinned} onClick={props.pin}><Pin/>{props.pinned?'A안 고정됨':'A안으로 고정'}</button>}
    </div>
    {compare&&<p className="atl-caption">A / {compare.summary}</p>}
    <p className="atl-caption">{compare?'B / ':''}{analysis.summary}</p>
    <div className="atl-metrics" role="group" aria-label="비교할 지표와 달라진 캐릭터 수">
      {visible.map(({metric,count})=><button key={metric} aria-pressed={selected.metric===metric} title={metrics[metric][0]+' 변화 '+count+'건'} onClick={()=>pick(metric)}>{metrics[metric][0]} <b>{count}</b></button>)}
      {options.length>visible.length&&<select aria-label="모든 지표에서 선택" value="" onChange={e=>pick(e.target.value as Metric)}>
        <option value="" disabled>전체 지표 {options.length}개</option>
        {options.map(({metric,count})=><option key={metric} value={metric}>{metrics[metric][0]} / 변화 {count}건</option>)}
      </select>}
    </div>
    <Detail key={selected.metric+String(single)} k={selected.metric} rows={selected.rows} analysis={analysis} compare={pair} ask={props.ask} change={props.change} />
  </div>
}

function Detail({analysis,compare,k,rows,ask,change}:Pick<Reading,'analysis'|'compare'|'ask'|'change'>&{k:Metric;rows:Entry[]}){
  const valid=rows.filter(r=>!r.reason)
  const counts=categories.map(side=>({side,list:rows.filter(r=>r.side===side)}))
  const [focus,select]=useState<Focus>()
  const [view,redraw]=useState(0)
  const people=useRef<HTMLDivElement>(null)
  const [name,u]=metrics[k],du=changeUnit(u)
  const changed=rows.filter(r=>r.delta!==0)
  const base=mean(valid.map(r=>r.before!)),after=mean(valid.map(r=>r.after!)),delta=mean(valid.map(r=>r.delta))
  const picked:Focus=focus??(changed.length?{title:'변화 있는 기록',rows:changed}:{title:'전체 기록',rows})
  const gates=rows.filter(r=>r.gate)
  function open(v:Focus){
    select(v);redraw(n=>n+1)
    requestAnimationFrame(()=>people.current?.scrollIntoView({block:'start'}))
  }
  const notes=Array.from(new Set([...(compare?.result.notes??[]),...analysis.result.notes].filter(Boolean)))
  const summary=['RPGenius / '+clock(analysis.result.asOf)+' KST',...(compare?['A안 '+compare.summary]:[]),
    (compare?'B안 ':'')+analysis.summary,name+' 비교 '+valid.length+'건 / 전체 '+rows.length+'건',
    ...(valid.length?[(compare?'평균 A → B ':'평균 기존 → 변경 ')+fmt(base)+u+' → '+fmt(after)+u+' ('+sign(delta)+du+')']:[]),
    counts.map(({side,list})=>status[side]+' '+list.length+'건').join(', '),
    ...(!compare&&gates.length?['사냥터 권장 전투력 새로 도달 '+gates.filter(x=>x.gate==='enter').length+'건, 미달로 변경 '+gates.filter(x=>x.gate==='leave').length+'건']:[]),
    ...notes,'계산 결과입니다. 실제 패치 뒤 같은 대상과 조건에서 재확인이 필요합니다.'].join('\n')
  const excluded=counts.find(v=>v.side==='off')!.list
  const reasonCounts=new Map<string,number>()
  for(const e of excluded)reasonCounts.set(e.reason,(reasonCounts.get(e.reason)??0)+1)
  return <>
    <section className="atl-reading">
      <div className="atl-row"><b>{compare?'공통 대상 ':'비교 대상 '}{fmt(valid.length)}건 / 전체 {fmt(rows.length)}건</b><small>{clock(analysis.result.asOf)} KST</small></div>
      {valid.length>0?<div className="atl-readnumbers">
        <div><small>{compare?'A안':'기존'} 평균 {name}</small><strong>{fmt(base)}<small>{u}</small></strong></div>
        <ArrowRight/>
        <div><small>{compare?'B안':'변경'} 평균 {name}</small><strong>{fmt(after)}<small>{u}</small></strong></div>
        <div><small>평균 차이</small><strong className={tint(delta)}>{sign(delta)}<small>{du}</small></strong></div>
      </div>:<p className="atl-warning">계산 가능한 캐릭터가 없습니다. 아래에서 제외 사유를 확인하세요.</p>}
      <div className="atl-legend">
        {counts.map(({side,list})=><button key={side} disabled={!list.length} className={'atl-'+side}
          onClick={()=>open({title:name+' '+status[side],rows:list})}>
          <span>{status[side]}</span>
          <b>{fmt(list.length)}건</b>
          <i><i style={{width:100*list.length/(rows.length||1)+'%'}}/></i>
        </button>)}
      </div>
      {!!valid.length&&<button className="atl-impact" onClick={()=>open({title:name+' 변화 있는 기록',rows:changed})} disabled={!changed.length}>
        {changed.length?'비교 대상의 '+pct(changed.length,valid.length)+'에서 '+name+' 변화':'현재 조건에서 '+name+' 변화 없음'}
        {!!changed.length&&<ChevronRight/>}
      </button>}
      {hunting.includes(k)&&<small>레벨에 맞는 최고 일반 사냥터에서 평타를 쓴 기댓값입니다. 후속 타격은 표본으로 추정합니다.{k==='gold'?' 골드는 계정 한도 적용 전입니다.':''}</small>}
    </section>
    {!!excluded.length&&<details className="atl-fold">
      <summary>비교에서 제외된 {fmt(excluded.length)}건</summary>
      <div className="atl-excluded">{[...reasonCounts].map(([reason,count])=>
        <button key={reason} onClick={()=>open({title:reason,rows:excluded.filter(e=>e.reason===reason)})}>
          <span>{reason}</span><b>{fmt(count)}건</b><ChevronRight/>
        </button>)}</div>
    </details>}
    {notes.length>0&&<details className="atl-fold">
      <summary>계산 조건과 한계 {notes.length}개</summary><ul>{notes.map(n=><li key={n}>{n}</li>)}</ul>
    </details>}
    {!compare&&!!gates.length&&<div className="atl-bound">
      <b>사냥터 권장 전투력과의 관계가 바뀐 캐릭터</b>
      <div className="atl-actions">
        {(['enter','leave'] as const).map(gate=>{
          const slice=gates.filter(r=>r.gate===gate),title=gate==='enter'?'새로 도달':'미달로 변경'
          return <button key={gate} disabled={!slice.length} onClick={()=>open({title:'권장 전투력 '+title,rows:slice})}>{title} {slice.length}건<ChevronRight/></button>
        })}
      </div>
    </div>}
    {compare&&valid.length>0&&<Matrix rows={valid} open={open}/>}
    {valid.length>0&&<Spread rows={valid} unit={du} open={open}/>}
    {valid.length>0&&<Cohorts rows={valid} unit={du} open={open}/>}
    {!compare&&<HuntBudget analysis={analysis}/>}
    <div ref={people} className="atl-records">
      <People key={view} selection={picked} all={rows} k={k} analysis={analysis} refA={compare} reset={()=>{select({title:'전체 기록',rows});redraw(n=>n+1)}}/>
    </div>
    <div className="atl-actions atl-footer">
      <button className="atl-link" onClick={change}><ArrowUpLeft/>수치 편집</button>
      <ReviewActions text={summary} ask={ask}/>
    </div>
  </>
}
