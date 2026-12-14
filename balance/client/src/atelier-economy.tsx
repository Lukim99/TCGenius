import {useState} from 'react'
import {Download} from 'lucide-react'
import {diff,download,fmt,sign,tint,type Analysis} from './atelier-shared'

const choices=[
  ['days','기간 (일)',1,365],['hits','하루 평타 횟수',0,1000000],
  ['chance','시도당 획득 확률 (%)',0,100],['tries','하루 획득 기회',0,10000],
  ['cost','시도당 비용 (골드)',0,1000000000],['fee','교체 비용 (골드)',0,1000000000]
] as const
type Choice=typeof choices[number][0]

function exposure(days:number,daily:number,p:number,late:boolean){
  const owned=(n:number)=>!n?0:p===1?1:-Math.expm1(Math.log1p(-p)*n)
  const share=owned(days*daily)
  const attempts=p===0?days*daily:share/p
  let active=0
  for(let day=1;day<=days;day++)active+=owned((day-(late?1:0))*daily)
  return {share,attempts,active}
}
export function HuntBudget({analysis}:{analysis:Analysis}){
  const [settings,adjust]=useState({days:'1',hits:'100',chance:'100',tries:'1',cost:'0',fee:'0'})
  const [late,post]=useState(false)
  const [fast,gate]=useState(false)
  const [loss,only]=useState(false)
  const [limit,more]=useState(5)
  const swap=analysis.result.patch.mode==='swap'
  const range=swap?choices:choices.slice(0,2)
  const errors=range.filter(([key,,min,max])=>!/^\d+(?:\.\d+)?$/.test(settings[key])||
    +settings[key]<min||+settings[key]>max||(key!=='chance'&&!Number.isInteger(+settings[key])))
  if(!analysis.result.rows.some(r=>r.applied&&Number.isFinite(r.before.gold)&&Number.isFinite(r.after.gold)))return null
  const days=errors.length?1:+settings.days,hits=+settings.hits
  const model=swap?exposure(days,+settings.tries,+settings.chance/100,late):{active:days,attempts:0,share:1}
  const characters=new Map(analysis.characters.map(c=>[c.id,c]))
  const rows=analysis.result.rows.flatMap(r=>{
    if(errors.length||!r.applied||!Number.isFinite(r.before.gold)||!Number.isFinite(r.after.gold))return []
    if(swap&&fast&&!(r.before.hits!=null&&r.after.hits!=null&&r.after.hits>r.before.hits))return []
    const earned=diff(r.after.gold!,r.before.gold!)*model.active*hits/100
    const fees=swap?model.attempts*(+settings.cost)+model.share*(+settings.fee):0
    return [{name:characters.get(r.id)?.name??r.id,id:r.id,field:r.before.field??'',earned,fees,delta:diff(earned,fees)}]
  }).sort((a,b)=>a.delta-b.delta)
  const sum=rows.reduce((v,r)=>v+r.delta,0)
  const cost=rows.reduce((v,r)=>v+r.fees,0)
  const negative=rows.filter(x=>x.delta<0)
  const list=loss?negative:rows
  const caps=negative.filter(x=>x.earned-model.attempts*(+settings.cost)>=0&&model.share>0).map(x=>Math.floor((x.earned-model.attempts*(+settings.cost))/model.share))
  const cap=caps.length?Math.min(...caps):null
  const set=(k:Choice,v:string)=>{adjust(prev=>({...prev,[k]:v}));more(5)}
  return <details className="atl-fold atl-budget">
    <summary>사냥 수입과 {swap?'교체 비용':'기간별 골드'} 계산</summary>
    <p>입력한 활동량을 각 캐릭터에 동일하게 적용합니다. 일일 한도와 실제 플레이 시간은 반영하지 않습니다.</p>
    <div className="atl-budget-form">
      {range.map(([k,label,min,max])=><label key={k}>{label}<input type="number" min={min} max={max} step={k==='chance'?'any':1} value={settings[k]}
        onChange={e=>set(k,e.target.value)} aria-invalid={errors.some(([id])=>id===k)}/></label>)}
      {swap&&<>
        <label>시도 시점<select value={Number(late)} onChange={e=>post(e.target.value==='1')}>
          <option value="0">매일 사냥 전</option><option value="1">매일 사냥 후</option>
        </select></label>
        <label>교체 대상<select value={Number(fast)} onChange={e=>gate(e.target.value==='1')}>
          <option value="0">교체 가능 전체</option><option value="1">평타당 처치 증가 시</option>
        </select></label>
      </>}
    </div>
    {errors.length?<p className="atl-warning" role="alert">{errors[0][1]}에 {fmt(errors[0][2])}~{fmt(errors[0][3])} 사이의 {errors[0][0]==='chance'?'숫자':'정수'}를 입력하세요.</p>:!rows.length?<p>계산 가능한 캐릭터가 없습니다.</p>:<>
      <p>{rows.length}건의 {days}일간 사냥 골드 {sum+cost>0?'증가':'차이'} <b>{sign(sum+cost)}</b>{swap&&<>, 예상 비용 <b>{fmt(cost)}</b>, 순차이 <b className={tint(sum)}>{sign(sum)}</b></>}</p>
      {swap&&<p>기간 내 획득 확률 {fmt(model.share*100)}%, 캐릭터당 예상 시도 {fmt(model.attempts)}회입니다. 매 시도 확률은 고정이며 첫 성공 뒤에는 중단합니다.</p>}
      {swap&&negative.length>0&&<div className="atl-warning">
        {negative.length-caps.length>0&&<span>교체 비용을 없애도 {negative.length-caps.length}건에서 골드가 줄어듭니다. </span>}
        {cap!==null&&<span>{negative.length>caps.length?'나머지 ':''}{caps.length}건에 공통으로 추가 수입이 비용을 충당하는 최대 정수 교체비는 {fmt(cap)}골드입니다.</span>}
      </div>}
      <div className="atl-row">
        <div className="atl-filters">
          <button aria-pressed={!loss} onClick={()=>{only(false);more(5)}}>전체 {rows.length}</button>
          <button aria-pressed={loss} onClick={()=>{only(true);more(5)}}>골드 감소 {negative.length}</button>
        </div>
        <button className="atl-link" disabled={!list.length} onClick={()=>download(analysis.item.name+'_사냥골드',[
          ['기준 시각','패치','닉네임','사냥터','일수','하루 평타','추가 사냥 골드','기대 비용','골드 순차이','시도 시점','시도당 획득률 %','시도 비용','하루 기회','교체 비용','교체 조건','기간 내 교체율 %','캐릭터당 예상 시도'],
          ...list.map(x=>[analysis.result.asOf,analysis.summary,x.name,x.field,days,hits,x.earned,x.fees,x.delta,...swap?[late?'사냥 후':'사냥 전',settings.chance,settings.cost,settings.tries,settings.fee,fast?'처치 증가':'전체',model.share*100,model.attempts]:['','','','','','','']])
        ])}><Download/>CSV {list.length}행</button>
      </div>
      <div className="atl-money">
        <div><span>캐릭터</span><span>사냥 수입 차이</span><span>예상 비용</span><span>순차이</span></div>
        {list.slice(0,limit).map(x=><div key={x.id}><b>{x.name}</b><span>{sign(x.earned)}</span><span>{fmt(x.fees)}</span><b className={tint(x.delta)}>{sign(x.delta)}</b></div>)}
      </div>
      {!list.length&&<small>골드가 감소하는 캐릭터가 없습니다.</small>}
      {limit<list.length&&<button className="atl-more" onClick={()=>more(limit+10)}>기록 더 보기</button>}
    </>}
  </details>
}
