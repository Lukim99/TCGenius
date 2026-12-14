import {useMemo,useState} from 'react'
import {ArrowUpRight,Search} from 'lucide-react'
import type {Live,Patch} from './domain'
import {fmt} from './api'
const metrics={power:'전투력',level:'레벨',attack:'공격력',defense:'방어력',hp:'체력'}
export function Characters({data,start}:{data:Live,start:(p:Patch)=>void}){
  const [q,set]=useState(''),[selected,pick]=useState(''),[metric,order]=useState<keyof typeof metrics>('power')
  const lookup=useMemo(()=>new Map(data.objects.map(o=>[o.id,o])),[data.objects])
  const linkIds=(c:Live['characters'][number])=>[...new Set([...(c.gearIds||[]),...(c.cardIds||[]),data.objects.find(o=>o.kind==='avatar'&&o.name===c.avatar)?.id].filter((x):x is string=>!!x))]
  const people=data.characters.filter(c=>[c.name,c.gear,c.avatar,c.card,...linkIds(c).map(k=>lookup.get(k)?.name)].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a,b)=>(b[metric]??-1)-(a[metric]??-1))
  const c=people.find(c=>c.id===selected)||people[0]
  const max=people[0]?.[metric]||1
  const valid=data.characters.filter(p=>p.power!=null)
  const powers=valid.map(p=>p.power!).sort((a,b)=>a-b)
  const rank=c?.power==null?undefined:1+powers.filter(n=>n>c.power!).length
  return <section className="desk">
    <div className="topline"><h1>캐릭터</h1><small>전투력 산출 {valid.length}명 / 전체 {data.characters.length}명</small></div>
    <div className="columns">
      <div className="surface">
        <div className="toolbar"><label className="lookup"><Search/><input type="search" placeholder="닉네임, 카드, 장비, 아바타" aria-label="캐릭터 검색" value={q} onChange={e=>set(e.target.value)}/></label>
          <select aria-label="정렬 기준" value={metric} onChange={e=>order(e.target.value as keyof typeof metrics)}>{Object.entries(metrics).map(([k,v])=><option key={k} value={k}>{v}순</option>)}</select></div>
        <div className="browsetop"><small>{fmt(people.length)}명</small><small>{metrics[metric]}</small></div>
        <div className="browse playerlist">{people.map(x=><button key={x.id} className={c?.id===x.id?'chosen':''} onClick={()=>pick(x.id)}>
          <span><b>{x.name}</b><small>Lv. {x.level} / {x.card||'주 카드 미선택'}</small></span>
          <span className="end"><b>{fmt(x[metric])}</b><span className="rail"><span style={{width:100*(x[metric]||0)/max+'%'}}/></span></span>
        </button>)}{!people.length&&<p className="blank">일치하는 캐릭터가 없습니다.</p>}</div>
      </div>
      {c&&<div className="surface sheet">
        <div className="hrow"><h2>{c.name}</h2><small>Lv. {c.level}</small></div>
        <div className="hero-value">{fmt(c.power)}<small>마을 전투력{rank?' / '+rank+'위':''}</small></div>
        {!!rank&&<div className="silhouette" title="전투력 오름차순 분포">{powers.map((v,i)=><i key={i} data-me={v===c.power} style={{height:Math.max(2,v/powers.at(-1)!*100)+'%'}}/>)}</div>}
        <div className="figures">{([['공격력',c.attack],['방어력',c.defense],['체력',c.hp]] as const).map(([k,v])=><div key={k}><small>{k}</small><strong>{fmt(v)}</strong></div>)}</div>
        <h3>현재 구성</h3>
        <div className="quick">{linkIds(c).map(id=>{const o=lookup.get(id);if(!o)return null
          return <button key={id} disabled={!o.fields.length} onClick={()=>start({id,mode:'edit',values:{}})}>
            <span>{o.name}<small>{o.kind==='card'?(o.id===c.cardIds?.[0]?c.form+' '+c.stars+'성 / 주 카드':'슬롯 카드'):o.kind==='avatar'?'아바타':o.category+(o.name===c.gear?' / '+(c.gearLevel||0)+'강':'')}</small></span>
            {o.fields.length>0&&<span className="action-text">실험<ArrowUpRight/></span>}
          </button>})}</div>
        {c.power===null&&<p className="warm">주 카드가 선택되지 않아 전투력을 계산할 수 없습니다.</p>}
      </div>}
    </div>
  </section>
}
