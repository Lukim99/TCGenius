import {useEffect,useMemo,useState} from 'react'
import {ArrowRight,ArrowUpRight,ChevronRight,Minus,Plus,RotateCcw,Search} from 'lucide-react'
import type {CostResult,Live,Offer,Patch} from './domain'
import {clock,explain,fmt,request} from './api'

type Props={query?:{value:string};data:Live;ask:(q:string)=>void;lookup:(name:string)=>void;start:(p:Patch)=>void}
type CostRow=CostResult['rows'][number]
function summarize(rows:CostRow[]){
  const grouped=new Map<string,{before:number;after:number}>()
  for(const row of rows){
    const prior=grouped.get(row.owner)||{before:0,after:0}
    grouped.set(row.owner,{before:Math.max(prior.before,row.before),after:Math.max(prior.after,row.after)})
  }
  const all=[...grouped.values()]
  return {before:all.filter(x=>x.before>0).length,after:all.filter(x=>x.after>0).length,gained:all.filter(x=>!x.before&&x.after).length,lost:all.filter(x=>x.before&&!x.after).length,all:all.length}
}
function CostSheet({offer,data,ask,lookup,start}:Props&{offer:Offer}){
  const baseline=offer.costs.map(c=>String(c.value))
  const [values,setValues]=useState(baseline),[busy,wait]=useState(false)
  const [report,save]=useState<CostResult&{etag:string}>(),[error,fail]=useState('')
  const [filter,show]=useState('change'),[q,find]=useState('')
  const craft=offer.kind==='recipe'
  const invalid=values.some(x=>!Number.isSafeInteger(+x)||+x<1||+x>1e12)
  function edit(i:number,v:string){
    setValues(prev=>prev.map((x,j)=>j===i?v:x));save(undefined);fail('')
  }
  async function calculate(){
    if(invalid||busy)return
    wait(true);fail('')
    try{
      const result=await request<CostResult>('cost',{id:offer.id,values:values.map(Number)})
      save({...result,etag:data.etag});show(result.rows.some(r=>r.before!==r.after)?'change':'all');find('')
    }catch(e){fail(explain(e))}
    finally{wait(false)}
  }
  const rows=report?.rows||[]
  const sum=summarize(rows)
  const matches=rows.filter(x=>(filter==='all'||(filter==='cross'?!!x.before!==!!x.after:x.before!==x.after))&&
      (x.name+' '+x.owner).toLowerCase().includes(q.trim().toLowerCase())).sort((a,b)=>Number(!!b.before!==!!b.after)-Number(!!a.before!==!!a.after)||Math.abs(b.before-b.after)-Math.abs(a.before-a.after))
  const related=data.objects.find(x=>x.name===offer.name&&x.fields.length>0)
  return <div className="surface sheet">
    <div className="hrow"><small>{offer.group} / {craft?'결과물 ':'한 번에 '}{offer.output||offer.name}</small>
      <button className="plain" disabled={busy} onClick={()=>{setValues(baseline);save(undefined);fail('')}}><RotateCcw/>원래 값</button></div>
    <h2 className="quoted">{offer.name}</h2>
    <h3>{craft?'한 번 제작할 때 필요한 재료':'한 번 구매할 때 필요한 재화'}</h3>
    <div className="costs">{offer.costs.map((cost,i)=><div key={i} className="cost">
      <div>{data.library.some(x=>x.name===cost.name)?<button className="plain" onClick={()=>lookup(cost.name)}>{cost.name}<ArrowUpRight/></button>:<b>{cost.name}</b>}
        <small>현재 {fmt(cost.value)}</small>
      </div>
      <div className="stepper">
        <button aria-label={cost.name+' 1 감소'} disabled={busy||+values[i]<=1} onClick={()=>edit(i,String(+values[i]-1))}><Minus/></button>
        <input type="number" min="1" max="1000000000000" step="1" inputMode="numeric" aria-label={cost.name+' 변경량'} value={values[i]} onChange={e=>edit(i,e.target.value)} disabled={busy}/>
        <button aria-label={cost.name+' 1 증가'} disabled={busy} onClick={()=>edit(i,String(+values[i]+1))}><Plus/></button>
      </div>
    </div>)}</div>
    <div className="actions">
      <button className="solid" onClick={calculate} disabled={invalid||busy||offer.closed}>{busy?'계산 중':craft?'제작 가능량 비교':'구매 가능량 비교'}<ArrowRight/></button>
      {related&&<button className="plain" onClick={()=>start({id:related.id,mode:'edit',values:{}})}>성능 조정<ArrowUpRight/></button>}
      <button className="plain" onClick={()=>ask(offer.name+(craft?' 제작 재료를 바꿀 때 어떤 조건을 확인해야 하나요?':' 상점 가격과 구매 한도를 바꿀 때 주의할 점은?'))}>규칙 검토<ArrowUpRight/></button>
    </div>
    {offer.closed&&<p className="warm">판매가 종료된 상품입니다.</p>}
    {invalid&&<p className="warm">1 이상 1조 이하의 정수를 입력하세요.</p>}
    {error&&<p className="warm" role="alert">{error}</p>}
    {!report?<p className="hint">현재 보유량을 기준으로 {craft?'먼저 부족해지는 재료를':'재화와 남은 구매 한도를'} 확인합니다. 같은 계정에 캐릭터가 여럿이어도 한 번만 셉니다.</p>:<>
      <div className="divide"/>
      <div className="hrow"><h3>한 번 이상 가능한 계정</h3><small>{clock(report.asOf)} 기준</small></div>
      {report.etag!==data.etag&&<p className="warm">데이터가 갱신됐습니다. 다시 비교하세요.</p>}
      <div className="hero-value">{sum.before} <ArrowRight/> {sum.after}<small>전체 {sum.all}계정</small></div>
      {[sum.before,sum.after].map((n,i)=><div className="bigbar" key={i}><small>{i?'변경':'현재'}</small><span className="rail"><span style={{width:100*n/Math.max(1,sum.all)+'%'}}/></span>{fmt(100*n/Math.max(1,sum.all))}%</div>)}
      <div className="actions"><b className="good">새로 가능 {sum.gained}계정</b><b className="warm">불가능 전환 {sum.lost}계정</b></div>
      <p className="hint">한 계정에서 캐릭터 한 명이라도 조건을 만족하면 포함합니다. 캐릭터별 수량은 재화를 공유하므로 합산하지 않습니다.{craft?'':' 인벤토리 공간과 다른 계정의 선구매는 제외합니다.'}</p>
      <div className="toolbar noedge"><label className="lookup"><Search/><input placeholder="계정, 캐릭터" aria-label="계정 또는 캐릭터 검색" type="search" value={q} onChange={e=>find(e.target.value)}/></label>
        <select value={filter} onChange={e=>show(e.target.value)} aria-label="보유량 변화 필터"><option value="change">수량 변화</option><option value="cross">가능 여부 변화</option><option value="all">전체</option></select>
      </div>
      <div className="rowtable">
        <div className="trow tablehead"><span>캐릭터 / 계정</span><span>현재</span><span>변경</span><span>차이</span></div>
        {matches.map(x=><details key={x.id}><summary className="trow"><span>{x.name}<small>{x.owner}</small></span><span>{fmt(x.before)}</span><span>{fmt(x.after)}</span><b className={x.after>x.before?'good':x.after<x.before?'warm':''}>{x.after>x.before?'+':''}{fmt(x.after-x.before)}</b></summary>
          <p>{offer.costs.map((c,i)=>c.name+' '+fmt(x.have[i])+' 보유').join(', ')}{x.cap!==null?' / 남은 구매 한도 '+fmt(x.cap):''}</p></details>)}
        {!matches.length&&<p className="blank">해당하는 캐릭터가 없습니다.</p>}
      </div>
    </>}
  </div>
}
export function Economics(props:Props){
  const {data}=props,e=data.economy
  const [id,pick]=useState(''),[q,set]=useState(''),[kind,select]=useState<'recipe'|'shop'|'market'>('recipe')
  const [group,choose]=useState('')
  const [linked,link]=useState('')
  useEffect(()=>{
    if(!props.query)return
    const v=props.query.value
    const hasTrade=e.market.some(x=>x.name.includes(v))
    const source=e.offers.find(x=>[x.name,x.output,...x.costs.map(c=>c.name)].some(n=>n.includes(v)))
    link(v);set(v);pick('');choose('');select(hasTrade?'market':source?.kind||'market')
  },[props.query])
  const trades=e.market.filter(m=>m.name.toLowerCase().includes(q.trim().toLowerCase()))
  const groups=useMemo(()=>[...new Set(e.offers.filter(o=>o.kind==='shop').map(o=>o.group))],[e.offers])
  const matches=e.offers.filter(o=>o.kind===kind&&(!group||o.group===group)&&[o.name,o.output,...o.costs.map(c=>c.name)].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  const offer=matches.find(o=>o.id===id)||matches[0]
  return <section className="desk">
    <div className="topline"><h1>경제</h1><small>계정 {e.accounts}개</small></div>
    <div className="figures wide">{[['전체 보유 골드',fmt(e.gold)],['전체 보유 가넷',fmt(e.garnet)],['오늘 사냥 한도 소진',e.capped+' / '+e.limited+'계정']].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
    <div className="switcher">{(['recipe','shop','market'] as const).map((k,i)=><button key={k} aria-pressed={k===kind} onClick={()=>{select(k);choose('');set(linked);pick('')}}>{['제작','상점','거래 기록'][i]}</button>)}</div>
    {linked&&<div className="related"><span>관련 항목 검색 <b>{linked}</b></span><button className="plain" onClick={()=>{link('');set('')}}>전체 보기</button></div>}
    {kind==='market'?<section className="surface sheet"><div className="hrow"><h2>최근 체결</h2><small>체결 {fmt(trades.reduce((s,x)=>s+x.count,0))}건</small></div><p className="hint">품목마다 최근 30건까지 표시합니다. 같은 품목도 옵션과 강화 단계에 따라 가격이 다를 수 있습니다.</p>
      <div className="toolbar noedge"><label className="lookup"><Search/><input type="search" placeholder="거래 품목 검색" value={q} onChange={e=>{set(e.target.value);link('')}}/></label></div>
      <div className="rowtable"><div className="trow tablehead"><span>품목</span><span>거래 수</span><span>수량</span><span>평균 단가</span></div>
      {trades.map(m=>{
        const item=data.objects.find(o=>o.name===m.name&&o.fields.length)
        const peak=Math.max(...m.series.map(x=>x.price))
        return <details key={m.key}><summary className="trow"><span><ChevronRight size={15}/> {m.name}</span><span>{m.count}</span><span>{fmt(m.volume)}</span><b>{fmt(m.total/m.volume)}<small>{m.currency}</small></b></summary>
          <div className="trade-list">
            <div className="hrow"><strong>체결 단가</strong>{item&&<button className="plain" onClick={()=>props.start({id:item.id,mode:'edit',values:{}})}>성능 조정<ArrowUpRight/></button>}</div>
            {[...m.series].reverse().map((s,i)=><div className="bigbar" key={i}><small>{new Date(s.at).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})}</small>
              <span className="rail"><span style={{width:100*s.price/peak+'%'}}/></span><b>{fmt(s.price)}</b><small>{fmt(s.qty)}개</small></div>)}
          </div></details>
      })}
      {!trades.length&&<p className="blank">일치하는 거래 기록이 없습니다.</p>}</div>
    </section>:<div className="columns">
      <div className="surface">
        <div className="toolbar"><label className="lookup"><Search/><input type="search" aria-label="상품 또는 재료 검색" placeholder="이름, 재료, 재화 검색" value={q} onChange={e=>{set(e.target.value);link('')}}/></label>
          {kind==='shop'&&<select value={group} aria-label="상점 구분" onChange={e=>choose(e.target.value)}><option value="">모든 상점</option>{groups.map(g=><option key={g}>{g}</option>)}</select>}</div>
        <div className="browsetop"><small>{kind==='recipe'?'제작식':'상품'} {matches.length}개</small></div>
        <div className="browse">{matches.map(o=><button key={o.id} onClick={()=>pick(o.id)} className={o.id===offer?.id?'chosen':''}>
          <span><b>{o.name}</b><small>{kind==='recipe'?o.costs.map(x=>x.name).join(', '):o.group+' / '+fmt(o.costs[0].value)+' '+o.costs[0].name}</small></span>
          <ChevronRight/></button>)}{!matches.length&&<p className="blank">해당 항목이 없습니다.</p>}</div></div>
      {offer&&<CostSheet {...props} key={offer.id} offer={offer}/>}
    </div>}
  </section>
}
