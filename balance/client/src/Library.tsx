import {useEffect,useId,useMemo,useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,ChevronRight,Download,Minus,Plus,RotateCcw,Search,Sparkles,X} from 'lucide-react'
import type {Entry} from './domain'
import {download} from './atelier-shared'
import './library.css'

type Props={entries:Entry[];ask:(q:string)=>void;query?:{value:string}}
type Reward=NonNullable<Entry['drops']>[number]
type Rated=Reward&{weight:number}
type Source={entry:Entry;idx:number;rates?:Rated[];mismatch:boolean}
const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:8})
const fmt=(v:number)=>number.format(v)
const clean=(s:string)=>s.replace(/\s+/g,'').toLowerCase()
const count=(s:string)=>s.replace(/^([\d,]+)~\1$/,'$1')
const label=(r:Reward,i:number)=>(i+1)+'. '+r.name+' × '+count(r.count)
const close=(v:number)=>Math.abs(v)<1e-13?0:v
const pct=(v:number)=>v>0&&v<1e-10?'<0.00000001%':v<1&&v>1-1e-10?'>99.99999999%':fmt(100*v)+'%'
const signed=(n:number)=>(n>0?'+':'')+fmt(n*100)+'%p'
const ink=(d:number)=>d>0?'lib-rise':d<0?'lib-fall':''
const printed=(n:number)=>Number((100*n).toFixed(4))
const mark=(n:number)=>printed(n)+'%'
const unit=(n:number)=>fmt(n)+'회'
const int=(s:string)=>/^\d+$/.test(s)&&Number.isSafeInteger(+s)&&+s>0
const decimal=(s:string)=>/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)&&+s<=100

// pickPackEntry scans cumulative rolls once. Any interval left over belongs to the final row.
function probabilities(weights:number[]){
  let sum=0
  const actual=weights.map((weight,index)=>{
    const start=Math.min(1,sum)
    sum+=weight
    const end=index===weights.length-1?1:Math.min(1,sum)
    return Number((end-start).toPrecision(14))
  })
  return {actual,total:close(sum-1)?sum:1}
}
function source(entry:Entry,idx:number):Source{
  const rates=entry.group==='뽑기'&&entry.drops?.length&&entry.drops.every(r=>typeof r.weight==='number'&&Number.isFinite(r.weight)&&r.weight>=0)?entry.drops as Rated[]:undefined
  if(!rates)return {entry,idx,mismatch:false}
  const {actual}=probabilities(rates.map(r=>r.weight))
  return {entry,idx,rates,mismatch:rates.some((r,i)=>close(actual[i]-printed(r.weight)/100)!==0)}
}
function success(p:number,n:number){
  return p>=1?1:p<=0?0:-Math.expm1(n*Math.log1p(-p))
}
function chanceText(p:number,n:number,miss=false){
  if(p<=0||p>=1)return pct(miss?1-p:p)
  const value=miss?Math.exp(n*Math.log1p(-p)):success(p,n)
  return value===0?'<0.00000001%':value===1?'>99.99999999%':pct(value)
}
function needed(p:number,target:number,rolls:number){
  if(p>=1)return 1
  if(p<=0||target>=1)return Infinity
  const n=Math.log1p(-target)/(rolls*Math.log1p(-p))
  return Math.max(1,Math.ceil(n-Number.EPSILON*n*3))
}
const times=(n:number)=>!Number.isFinite(n)?'도달 불가':!Number.isSafeInteger(n)?'범위 초과':unit(n)
function Odds({prev,next,rolls}:{prev:number;next:number;rolls:number}){
  const [target,setTarget]=useState('90')
  const [trial,setTrial]=useState('100')
  const valid=decimal(target)&&+target>0
  const marks=[...new Set([50,75,90,95,99,...valid?[+target]:[]])].sort((a,b)=>a-b)
  const levels=marks.map(v=>({v,old:needed(prev,v/100,rolls),candidate:needed(next,v/100,rolls)}))
  const max=Math.max(1,...levels.flatMap(m=>[m.old,m.candidate]).filter(Number.isSafeInteger))
  const length=(n:number)=>Number.isSafeInteger(n)?'max(2px,'+100*n/max+'%)':'0'
  const draw=+trial*rolls
  const validCount=int(trial)&&Number.isSafeInteger(draw)
  return <section className="lib-odds">
    <div className="lib-row">
      <h3>한 번 이상 얻는 데 필요한 개봉 수</h3>
      <label>목표 확률 <input inputMode="decimal" aria-invalid={!valid} value={target} maxLength={12} onChange={e=>setTarget(e.target.value)}/> %</label>
    </div>
    {!valid&&<p className="lib-fall" role="alert">목표는 0보다 크고 100 이하인 값으로 정하세요.</p>}
    <div className="lib-bars">
      <div><span>목표</span><span>개봉 수</span><span>기존</span><span>변경</span></div>
      {levels.map(({v,old,candidate})=><button key={v} aria-pressed={v===+target} onClick={()=>setTarget(String(v))}>
        <b>{fmt(v)}%</b>
        <span aria-hidden="true"><i style={{width:length(old)}}/><i style={{width:length(candidate)}}/></span>
        <span>{times(old)}</span><strong>{times(candidate)}</strong>
      </button>)}
    </div>
    <div className="lib-trial">
      <label>개봉 <input inputMode="numeric" value={trial} aria-invalid={!validCount} maxLength={15} onChange={e=>setTrial(e.target.value)}/>회</label>
      {validCount?<div><span>획득 확률 {chanceText(prev,draw)}</span><ArrowRight/><strong>{chanceText(next,draw)}</strong></div>:<small role="alert" className="lib-fall">1 이상의 정수를 입력하세요.</small>}
    </div>
    {validCount&&<p className="lib-note">{unit(+trial)} 개봉 후에도 못 얻을 확률은 {chanceText(prev,draw,true)}에서 {chanceText(next,draw,true)}로 바뀝니다.</p>}
    <small>개봉마다 {rolls}번 독립적으로 추첨하고, 한 번에 여러 개가 나와도 당첨 한 건으로 셉니다.</small>
  </section>
}

type SimProps={entry:Entry;rates:Rated[];initial:number;ask:Props['ask'];find:(word:string)=>void}
function Simulation({entry,initial,rates,ask,find}:SimProps){
  const [i,choose]=useState(initial)
  const [value,type]=useState(String(Number((rates[initial].weight*100).toPrecision(14))))
  const [other,offset]=useState(-1)
  const [all,combine]=useState(false)
  const [changed,only]=useState(false)
  const [word,filter]=useState('')
  const ref=useRef<HTMLDivElement>(null)
  const input=useId()
  const active=rates[i],rolls=entry.rolls??1
  const original=rates.map(r=>r.weight)
  const proposed=[...original]
  const valid=decimal(value)
  const delta=valid?close(+value/100-active.weight):0
  if(valid)proposed[i]=+value/100
  if(other>=0)proposed[other]=close(original[other]-delta)
  const error=!valid?'확률은 0~100 사이의 숫자로 입력하세요.':other>=0&&(proposed[other]<0||close(proposed[other]-1)>0)?'함께 조절할 보상의 확률이 0~100%를 벗어납니다.':''
  const before=probabilities(original)
  const after=probabilities(proposed)
  const changedRows=rates.map((r,j)=>({...r,j,old:before.actual[j],candidate:after.actual[j],change:close(after.actual[j]-before.actual[j])}))
  const different=changedRows.filter(r=>r.change!==0)
  const others=different.filter(r=>r.j!==i)
  const visible=(changed?different:changedRows).filter(r=>clean(r.name).includes(clean(word)))
  const same=rates.filter(r=>r.name===active.name).length
  const rows=changedRows.filter(r=>r.j===i||all&&r.name===active.name)
  const sum=(which:'old'|'candidate')=>rows.length===rates.length?1:Math.min(1,rows.reduce((s,r)=>s+r[which],0))
  const prev=sum('old'),next=sum('candidate')
  const gap=close(after.total-1)
  function change(j:number,scroll=false){
    choose(j);offset(-1);combine(false);only(false);filter('')
    type(String(Number((rates[j].weight*100).toPrecision(14))))
    if(scroll)ref.current?.scrollIntoView({block:'start'})
  }
  function step(d:number){
    const base=valid?+value:active.weight*100
    type(String(Math.max(0,Math.min(100,Number((base+d).toPrecision(14))))))
  }
  function csv(){
    download(entry.name+'_지급확률',[
      ['뽑기','개봉당 추첨 수','순서','보상','수량','기존 설정 %','기존 판정 %','변경 설정 %','변경 판정 %','판정 차이 %p'],
      ...changedRows.map(r=>[entry.name,rolls,r.j+1,r.name,r.count,100*r.weight,100*r.old,100*proposed[r.j],100*r.candidate,100*r.change])
    ])
  }
  const targetName=all&&same>1?active.name+' 전체':label(active,i)
  function review(){
    const exchanged=other<0?'다른 표기값을 유지':label(rates[other],other)+'의 설정을 '+pct(proposed[other])+'로 함께 조정'
    ask(entry.name+'의 '+label(active,i)+' 설정을 '+pct(active.weight)+'에서 '+pct(proposed[i])+'로 바꾸고 '+exchanged+'했을 때, '+
      targetName+'의 판정 확률은 '+pct(prev)+'에서 '+pct(next)+'로 변합니다. 개봉 1회에 '+rolls+'번 추첨합니다. '+
      '다른 보상 중 판정이 달라진 항목 '+others.length+'개'+(others.length?' ('+others.slice(0,4).map(r=>r.name+' '+signed(r.change)).join(', ')+')':'')+
      '. 보상 공급과 검증할 위험을 정리해 줘.')
  }
  return <div className="lib-sim" ref={ref}>
    <div className="lib-row">
      <h3>보상 확률 조정</h3>
      <button className="lib-link" onClick={()=>change(i)}><RotateCcw/>원래 값</button>
    </div>
    <div className="lib-setup">
      <label>보상 선택<select value={i} onChange={e=>change(+e.target.value)}>
        {rates.map((r,j)=><option key={j} value={j}>{label(r,j)} / {mark(r.weight)}</option>)}
      </select></label>
      <div><label htmlFor={input}>변경할 표기 확률</label>
        <span className="lib-step">
          <button aria-label="0.1%p 감소" onClick={()=>step(-.1)} disabled={valid&&+value===0}><Minus/>0.1</button>
          <input id={input} inputMode="decimal" value={value} maxLength={16} onFocus={e=>e.target.select()} aria-invalid={!valid}
            onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();step(e.key==='ArrowUp'?.1:-.1)}}}/>
          <span>%</span>
          <button aria-label="0.1%p 증가" onClick={()=>step(.1)} disabled={valid&&+value===100}><Plus/>0.1</button>
        </span>
      </div>
    </div>
    {rates.length>1&&<label className="lib-other">변경 폭만큼 반대로 조정할 보상
      <select value={other} onChange={e=>offset(+e.target.value)}>
        <option value="-1">없음</option>
        {rates.map((r,j)=>j===i?null:<option key={j} value={j}>{label(r,j)} / {mark(r.weight)}</option>)}
      </select>
    </label>}
    {error?<p role="alert" className="lib-fall">{error}</p>:<>
      <div className="lib-totals">
        <div className="lib-row"><span>설정 합계</span><strong>{pct(before.total)} <ArrowRight/> {pct(after.total)}</strong></div>
        {gap?<p className="lib-fall">{gap<0?'남은 '+pct(-gap)+'를 마지막 보상에 더합니다.':'100%를 초과한 '+pct(gap)+'는 뒤쪽 보상부터 지급되지 않습니다.'}</p>
        :<p>위에서부터 확률을 더해 추첨합니다. 100%까지 남은 구간은 마지막 보상에 돌아갑니다.</p>}
        {valid&&delta!==0&&!changedRows[i].change&&<p className="lib-fall">선택한 보상은 표기만 바뀌고 실제 판정 확률은 같습니다.</p>}
      </div>
      {same>1&&<label className="lib-mix"><input type="checkbox" checked={all} onChange={e=>combine(e.target.checked)}/>수량이 달라도 같은 이름의 보상 {same}개를 합산</label>}
      <div className="lib-delta" aria-live="polite">
        <div><small>1회 판정</small><strong>{pct(prev)} <ArrowRight/> {pct(next)}</strong></div>
        <div><small>1회 개봉</small><strong>{chanceText(prev,rolls)} <ArrowRight/> {chanceText(next,rolls)}</strong></div>
        <div><small>다른 보상의 판정 변화</small><strong>{others.length}개</strong></div>
      </div>
      {others.slice(0,3).map(r=><div className="lib-diff" key={r.j}>
        <span>{label(r,r.j)}</span><b className={ink(r.change)}>{signed(r.change)}</b>
      </div>)}
      {others.length>3&&<small>외 {others.length-3}개는 아래 지급표에서 확인하세요.</small>}
      <Odds prev={prev} next={next} rolls={rolls}/>
      <div className="lib-row lib-tools">
        <button className="lib-link" onClick={()=>find(active.name)}><Search/>같은 보상 찾기</button>
        <button onClick={review}><Sparkles/>AI에 검토 요청</button>
      </div>
      <div className="lib-table">
        <div className="lib-row">
          <h3>지급 순서와 확률</h3>
          <button className="lib-link" onClick={csv}><Download/>전체 CSV</button>
        </div>
        <div className="lib-row lib-filter">
          <div className="lib-search"><Search/><input aria-label="지급표 내 검색" placeholder="보상 검색" type="search" value={word} onChange={e=>filter(e.target.value)}/></div>
          <button aria-pressed={changed} onClick={()=>only(!changed)}>판정 변화 {different.length}개</button>
        </div>
        <div className="lib-cell lib-label"><span>보상과 수량</span><span>기존 표기</span><span>기존 판정</span><span>변경 판정</span><span>차이</span></div>
        {visible.map(r=><button key={r.j} className="lib-cell" aria-pressed={i===r.j} onClick={()=>change(r.j,true)}>
          <span>{label(r,r.j)}</span>
          <span>{mark(r.weight)}</span>
          <span className={close(r.old-printed(r.weight)/100)?'lib-fall':''}>{pct(r.old)}</span>
          <strong>{pct(r.candidate)}</strong>
          <span className={ink(r.change)}>{signed(r.change)}</span>
        </button>)}
        {!visible.length&&<p className="lib-note">조건에 맞는 보상이 없습니다.</p>}
      </div>
    </>}
  </div>
}

type Open=(source:Source,reward?:number)=>void
function Sources({target,catalog,go}:{target:string;catalog:Source[];go:Open}){
  const links=catalog.flatMap(source=>{
    const {entry,rates}=source
    const index=entry.drops?.findIndex(r=>clean(r.name)===clean(target))??-1
    if(index<0)return []
    const chances=rates?probabilities(rates.map(r=>r.weight)).actual:undefined
    const p=rates?.reduce((s,r,i)=>s+(clean(r.name)===clean(target)?chances![i]:0),0)
    return [{source,index,note:p===undefined?'포함':chanceText(Math.min(1,p),entry.rolls??1)+' / 개봉'}]
  })
  if(!links.length)return null
  return <div className="lib-links">
    <h3>이름이 일치하는 획득처 {links.length}개</h3>
    {links.map(({source:s,index,note})=><button key={s.idx} onClick={()=>go(s,index)}>
      <span>{s.entry.group}</span><b>{s.entry.name}</b><span>{note}</span><ChevronRight/>
    </button>)}
  </div>
}
function View({source,initial,ask,find,go,catalog}:{source:Source;initial:number;ask:Props['ask'];find:(word:string)=>void;go:Open;catalog:Source[]}){
  const {entry,rates}=source
  const {group,name,info,detail,drops}=entry
  const labels=info.split(' / ').filter(Boolean)
  const parts=detail.split(' / ').filter(Boolean)
  const metrics=group==='사냥터'?[...labels,...parts]:[]
  return <>
    <div className="lib-row lib-title"><small>{group}</small>
      {!rates&&<button className="lib-link" onClick={()=>ask(name+' '+group+'의 조건과 다른 시스템에 미치는 영향, 패치 전 확인할 부분을 알려 줘.')}><Sparkles/>AI에 질문</button>}
    </div>
    <h2>{name}</h2>
    {!!metrics.length?<dl className="lib-stats">{metrics.map((s,i)=>{
      const split=s.search(/\s(?=\d)/)
      return <div key={i}><dt>{split<0?'정보':s.slice(0,split)}</dt><dd>{split<0?s:s.slice(split+1)}</dd></div>
    })}</dl>:<>
      {info&&<p className="lib-note">{info}</p>}
      {detail&&<p className="lib-copy">{detail}</p>}
    </>}
    {rates?<Simulation entry={entry} rates={rates} initial={initial} ask={ask} find={find}/>
      :group==='뽑기'?<p className="lib-box">고정 확률표가 없어 개별 지급 조건을 확인해야 합니다.</p>
      :!!drops?.length&&<div className="lib-links">
        <h3>꾸러미 구성 {drops.length}개</h3>
        {drops.map((d,i)=><button key={i} onClick={()=>find(d.name)} title="같은 보상 찾기">
          <span>{i+1}</span><b>{d.name}</b><span>× {count(d.count)}</span><ArrowUpRight/>
        </button>)}
      </div>}
    <Sources target={name} catalog={catalog} go={go}/>
  </>
}
type Filter={text:string;group:string;prize:boolean;flag:boolean}
const basic:Filter={text:'',group:'',prize:false,flag:false}
export function Library({entries,ask,query}:Props){
  const [filter,update]=useState<Filter>({...basic,text:query?.value??''})
  const [limit,more]=useState(50)
  const [picked,markSource]=useState<{idx:number;name:string;reward:number}>()
  const right=useRef<HTMLDivElement>(null),left=useRef<HTMLDivElement>(null),list=useRef<HTMLDivElement>(null)
  const {text,group,prize,flag}=filter
  const catalog=useMemo(()=>entries.map(source),[entries])
  const groups=Array.from(new Set(entries.map(e=>e.group)))
  const mismatch=catalog.filter(s=>s.mismatch).length
  const term=clean(text)
  const results=useMemo(()=>catalog.flatMap(s=>{
    const {entry}=s
    if(flag&&!s.mismatch||group&&entry.group!==group||prize&&!entry.drops?.length)return []
    const name=clean(entry.name)
    const hit=term?entry.drops?.findIndex(r=>clean(r.name).includes(term))??-1:-1
    const match=!prize&&name.includes(term)
    if(term&&!match&&hit<0)return []
    const rank=term?(match?name===term?5:name.startsWith(term)?4:3:2):s.rates?1:0
    return [{source:s,rank,hit}]
  }).sort((a,b)=>b.rank-a.rank),[catalog,term,flag,group,prize])
  const selected=results.find(r=>r.source.idx===picked?.idx&&r.source.entry.name===picked.name)??results[0]
  const initial=selected?.source.idx===picked?.idx?picked?.reward??0:Math.max(selected?.hit??0,0)
  const active=selected?.source
  const initialRow=active?.rates?.[initial]?initial:0
  function reset(next:Filter){
    update(next);markSource(undefined);more(50)
    if(list.current)list.current.scrollTop=0
  }
  useEffect(()=>{if(query)reset({...basic,text:query.value})},[query])
  const reveal=()=>requestAnimationFrame(()=>right.current?.scrollIntoView({block:'start'}))
  function pick(s:Source,row=0){
    markSource({idx:s.idx,name:s.entry.name,reward:row})
    reveal()
  }
  const go:Open=(s,i=0)=>{reset({...basic,text:s.entry.name});pick(s,i)}
  function find(name:string){
    reset({...basic,text:name,prize:true})
    requestAnimationFrame(()=>left.current?.scrollIntoView({block:'start'}))
  }
  return <div className="lib">
    <div className="lib-row lib-header">
      <h1>게임 도감</h1>
      {mismatch>0&&<button aria-pressed={flag} onClick={()=>reset({...basic,flag:!flag})}>표기와 지급이 다른 뽑기 {mismatch}개<ChevronRight/></button>}
    </div>
    <div className="lib-work">
      <div className="lib-left" ref={left}>
        <div className="lib-modes">
          <button aria-pressed={!prize} onClick={()=>reset({...basic,text})}>전체 검색</button>
          <button aria-pressed={prize} onClick={()=>reset({...basic,text,prize:true})}>보상으로 찾기</button>
        </div>
        <div className="lib-search">
          <Search/><input type="text" aria-label={prize?'보상 이름':'도감 검색'} value={text} placeholder={prize?'얻으려는 보상 이름':'이름 또는 보상 검색'}
            onChange={e=>reset({...filter,text:e.target.value})} maxLength={120}
            onKeyDown={e=>{if(e.nativeEvent.isComposing)return
              if(e.key==='Enter'&&results[0])pick(results[0].source,Math.max(results[0].hit,0))
              if(e.key==='Escape')reset(basic)}}/>
          {text&&<button aria-label="도감 검색어 지우기" onClick={()=>reset({...filter,text:''})}><X/></button>}
        </div>
        <div className="lib-tabs">
          <button aria-pressed={!group&&!flag} onClick={()=>reset({...filter,group:'',flag:false})}>전체</button>
          {groups.filter(g=>!prize||g==='뽑기'||g==='꾸러미').map(g=>
            <button key={g} aria-pressed={g===group} onClick={()=>reset({...filter,group:g,flag:false})}>{g}</button>)}
        </div>
        <div className="lib-row lib-count">
          <span>{flag?'표기 차이':prize?'획득처':'검색 결과'} {fmt(results.length)}개</span>
          {(text||flag||group||prize)&&<button className="lib-link" onClick={()=>reset(basic)}><RotateCcw/>초기화</button>}
        </div>
        <div className="lib-list" ref={list}>
          {results.slice(0,limit).map(({source:s,hit})=><button key={s.idx} aria-pressed={s===active} onClick={()=>pick(s,Math.max(hit,0))}>
            <span><small>{s.entry.group}{s.rates?' / 보상 '+s.rates.length+'개':''}{s.mismatch&&<em>표기 차이</em>}</small>
              <b>{s.entry.name}</b>
              {hit>=0&&<small>보상 / {s.entry.drops![hit].name}</small>}
            </span><ChevronRight/>
          </button>)}
          {!!results.length&&results.length>limit&&<button className="lib-link" onClick={()=>more(limit+50)}>더 보기</button>}
        </div>
      </div>
      <div className="lib-content" ref={right}>
        <button className="lib-link lib-back" onClick={()=>left.current?.scrollIntoView({block:'start'})}><ArrowLeft/>목록으로</button>
        {active?<View key={JSON.stringify([active.idx,active.entry.name,active.entry.drops,active.entry.rolls,initialRow])}
          source={active} initial={initialRow} ask={ask} catalog={catalog} find={find} go={go}/>:<div className="lib-empty">
            <p>{prize?'보상표에 일치하는 항목이 없습니다.':'검색 결과가 없습니다.'}</p>
            <button onClick={()=>reset(basic)}>전체 보기</button>
          </div>}
      </div>
    </div>
  </div>
}
