import {useEffect, useId, useMemo, useRef, useState} from 'react'
import {ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronRight, CircleUserRound, Crosshair, Gem, LoaderCircle, Minus, Plus, RotateCcw, Search, Shield, Sparkles, Swords, X} from 'lucide-react'
import type {Character, Field, Item, Kind, Patch, Result, Snapshot} from './domain'
import {changeUnit,clock,diff,fmt,sign,tint,titleFor,type Analysis} from './atelier-shared'
import {Readout} from './atelier-results'
import './atelier.css'

type Props={data:Snapshot;seed?:Patch;run:(p:Patch)=>Promise<Result>;onResult:(r:Result|null)=>void;onAsk:(q:string)=>void;onMarket:(name:string)=>void}
type Draft={id:string;mode:Patch['mode'];values:Record<string,string>;base:Item;alias?:string}
const label:Record<Kind,string>={gear:'장비',avatar:'아바타',card:'캐릭터 카드',passive:'패시브',skill:'스킬',other:'기타',shop:'상점',dungeon:'사냥터',item:'아이템',pet:'펫',recipe:'제작식',orb:'보주',title:'칭호',draw:'뽑기'}
const kindIcon={gear:Shield,avatar:Gem,card:CircleUserRound,passive:Sparkles,skill:Swords}
const keys=Object.keys(label) as Kind[]
const cleaned=(s:string)=>s.toLocaleLowerCase().replace(/\s+/g,'')
const initials=(s:string)=>Array.from(s,c=>{
  const k=c.charCodeAt(0)-44032
  return k>=0&&k<11172?'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor(k/588)]:c
}).join('')
const changedBase=(a:Item,b:Item)=>a.name!==b.name||a.kind!==b.kind||a.canSwap!==b.canSwap||JSON.stringify(a.fields)!==JSON.stringify(b.fields)
const draftFor=(item:Item,patch?:Patch):Draft=>({id:item.id,mode:patch?.mode??'edit',base:item,values:Object.fromEntries(item.fields.map(f=>[f.id,String(patch?.values[f.id]??f.value)]))})
const affected=(o:Item)=>o.kind==='card'?'채택':o.kind==='passive'?'적용':'장착'
function Icon({kind}:{kind:Kind}){
  const Glyph=kindIcon[kind as keyof typeof kindIcon]??Crosshair
  return <span className={'atl-icon atl-'+kind}><Glyph aria-hidden="true"/></span>
}
function Picker({items,close,pick,mode,switchMode}:{items:Item[];close?:()=>void;pick:(item:Item)=>void;mode:Patch['mode'];switchMode:(m:Patch['mode'])=>void}){
  const [text,query]=useState(''),[kind,filter]=useState<Kind|''>(''),[active,setActive]=useState(-1)
  const list=useRef<HTMLDivElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const id=useId()
  const swap=mode==='swap'
  const source=useMemo(()=>swap?items.filter(it=>it.canSwap):items,[items,swap])
  const kinds=keys.filter(k=>source.some(it=>it.kind===k))
  const phrase=cleaned(text)
  const ranked=useMemo(()=>source.map(item=>{
    const name=cleaned(item.name)
    const terms=[name,initials(name),cleaned(item.category),cleaned(label[item.kind]),...item.fields.map(f=>cleaned(f.name))]
    return {item,name,terms}
  }),[source])
  const found=useMemo(()=>{
    const terms=text.toLowerCase().trim().split(/\s+/)
    const rank=(name:string)=>!phrase?0:name===phrase?3:name.startsWith(phrase)?2:name.includes(phrase)?1:0
    return ranked.filter(x=>(!kind||x.item.kind===kind)&&(!phrase||x.name.includes(phrase)||terms.every(t=>x.terms.some(s=>s.includes(t)))))
      .sort((a,b)=>rank(b.name)-rank(a.name)||b.item.equipped-a.item.equipped||a.name.localeCompare(b.name,'ko')).map(x=>x.item)
  },[text,phrase,kind,ranked])
  function reset(){setActive(-1);if(list.current)list.current.scrollTop=0}
  const change=(k:Kind|'')=>{filter(k);reset()}
  const switchTo=(v:Patch['mode'])=>{switchMode(v);change('');query('')}
  return <div className="atl-picker">
    <div className="atl-row">
      <h2>{swap?'원본 선택':'변경 대상'}</h2>
      {close&&<button className="atl-link" onClick={close}><ArrowLeft/>편집으로</button>}
    </div>
    {items.some(it=>it.canSwap)&&<div className="atl-mode">
      <button aria-pressed={!swap} onClick={()=>switchTo('edit')}>기존 수치 조정</button>
      <button aria-pressed={swap} onClick={()=>switchTo('swap')}>신규 후보 만들기</button>
    </div>}
    <p className="atl-hint">{swap?'새 장비나 아바타와 착용 조건이 같은 원본을 선택하세요.':'조정할 대상을 고르면 변경할 수 있는 능력치가 나옵니다.'}</p>
    <div className="atl-search">
      <Search/>
      <input ref={input} role="combobox" aria-controls={id} aria-expanded="true" aria-autocomplete="list" aria-activedescendant={active<0?undefined:id+'-'+active}
        aria-label="변경 대상 찾기" type="text" placeholder="이름, 초성, 능력치 검색" maxLength={100} value={text}
        onChange={e=>{query(e.target.value);reset()}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==='Escape'){if(text){query('');reset()}else close?.();return}
          if(e.key==='Enter'&&found.length){e.preventDefault();pick(found[Math.max(active,0)]??found[0]);return}
          if((e.key==='ArrowDown'||e.key==='ArrowUp')&&found.length){
            e.preventDefault()
            const i=Math.max(0,Math.min(found.length-1,active+(e.key==='ArrowDown'?1:-1)))
            setActive(i)
            list.current?.children[i]?.scrollIntoView({block:'nearest'})
          }
        }}/>
      {text&&<button aria-label="검색어 지우기" onClick={()=>{query('');reset();input.current?.focus()}}><X/></button>}
    </div>
    <div className="atl-filters">
      <button aria-pressed={!kind} onClick={()=>change('')}>전체</button>
      {kinds.slice(0,4).map(k=><button key={k} aria-pressed={kind===k} onClick={()=>change(k)}>{k==='card'?'캐릭터':label[k]}</button>)}
      {kinds.length>4&&<select aria-label="추가 분류" value={kind&&kinds.indexOf(kind)>=4?kind:''} onChange={e=>change(e.target.value as Kind|'')}>
        <option value="">더 보기</option>{kinds.slice(4).map(k=><option key={k} value={k}>{label[k]}</option>)}
      </select>}
    </div>
    <div className="atl-row atl-pick-label"><span>{fmt(found.length)}개 대상</span><span>{phrase?'이름 일치 우선':'사용 캐릭터 많은 순'}</span></div>
    <div className="atl-list" ref={list} id={id} role="listbox" aria-label="패치할 대상">
      {found.map((item,i)=><button key={item.id} id={id+'-'+i} type="button" role="option" tabIndex={-1}
        aria-selected={active===i} onClick={()=>pick(item)}>
        <Icon kind={item.kind}/>
        <span><b>{item.name}</b><small>{[label[item.kind],item.category&&item.category!==label[item.kind]?item.category:''].filter(Boolean).join(' / ')}</small></span>
        <span>{fmt(item.equipped)}<ChevronRight/></span>
      </button>)}
    </div>
    {!found.length&&<div className="atl-zero"><b>일치하는 항목이 없습니다.</b><button onClick={()=>{query('');change('');input.current?.focus()}}>필터 지우기</button></div>}
  </div>
}

const validNumber=(s:string)=>/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s.trim())&&Number.isFinite(Number(s))
const validation=(f:Field,v:string)=>!validNumber(v)?'숫자를 입력하세요.':f.id.endsWith('.maxCmb')&&!Number.isInteger(+v)?'연격 횟수는 정수로 입력하세요.':f.min!=null&&+v<f.min?fmt(f.min)+f.unit+' 이상으로 입력하세요.':f.max!=null&&+v>f.max?fmt(f.max)+f.unit+' 이하로 입력하세요.':''
function Adjust({field:f,value,original,target,change}:{field:Field;value:string;target:string;original:Field;change:(v:string)=>void}){
  const id=useId()
  const error=validation(f,value)
  const d=error?0:diff(+target,original.value)
  const n=validNumber(value)?+value:f.value
  const unit=changeUnit(f.unit)
  function move(k:number){
    const v=Number((n+f.step*k).toPrecision(14))
    change(String(Math.min(f.max??Infinity,Math.max(f.min??-Infinity,v))))
  }
  return <div data-stat={original.id} className={'atl-control'+(d?' changed':'')+(error?' invalid':'')}>
    <div>
      <label htmlFor={id}>{f.name}</label>
      <small>{fmt(original.value)}{original.unit}{d!==0&&<em className={tint(d)}>{original===f?sign(d)+unit:'→ '+fmt(+target)+original.unit}</em>}</small>
    </div>
    <div className="atl-nudge">
      <button type="button" aria-label={f.name+' '+fmt(f.step)+unit+' 감소'} title={'−'+fmt(f.step)+unit} disabled={f.min!==undefined&&n<=f.min} onClick={e=>move(e.shiftKey?-10:-1)}><Minus/></button>
      <input id={id} inputMode="decimal" autoComplete="off" spellCheck="false" value={value} maxLength={22} aria-invalid={!!error}
        onFocus={e=>e.target.select()} onChange={e=>change(e.target.value)} onKeyDown={e=>{
          if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();move((e.key==='ArrowUp'?1:-1)*(e.shiftKey?10:1))}
        }}/>
      {f.unit&&<span>{f.unit}</span>}
      <button type="button" aria-label={f.name+' '+fmt(f.step)+unit+' 증가'} title={'+'+fmt(f.step)+unit} disabled={f.max!==undefined&&n>=f.max} onClick={e=>move(e.shiftKey?10:1)}><Plus/></button>
    </div>
    {error&&<small role="alert" className="atl-warning">{error}</small>}
  </div>
}

const levels=['card','gear','avatar'] as const
const usage={card:'주 카드',gear:'장착 무기',avatar:'아바타'}
function Roster({characters,items,pick,selected,swap}:{characters:Character[];items:Item[];pick:(it:Item)=>void;selected?:Item;swap:boolean}){
  const [index,show]=useState(0)
  const [kind,by]=useState<typeof levels[number]>(swap?'gear':'card')
  const people=characters.filter(c=>c.power!==null).sort((a,b)=>b.power!-a.power!)
  const linked=selected&&selected.kind!=='passive'?new Set(people.filter(c=>
    selected.kind==='card'?c.cardIds?.includes(selected.id):selected.kind==='avatar'?c.avatar===selected.name:
    c.gearIds?.includes(selected.id)).map(c=>c.id)):undefined
  const max=Math.max(1,...people.map(c=>c.power!))
  const maxLv=Math.max(1,...people.map(c=>c.level))
  const groups=new Map<string,number>()
  for(const c of people)if(c[kind])groups.set(c[kind],(groups.get(c[kind])??0)+1)
  const available=levels.filter(l=>!swap||l!=='card')
  const ranked=Array.from(groups).sort((a,b)=>b[1]-a[1]).flatMap(([name,count])=>{
    const match=items.filter(x=>x.kind===kind&&x.name===name&&(!swap||x.canSwap))
    return match.length===1?[{it:match[0],n:count}]:[]
  })
  const point=people[Math.min(index,people.length-1)]
  const uid=useId()
  function nearest(e:React.PointerEvent<HTMLDivElement>){
    const box=e.currentTarget.getBoundingClientRect()
    const x=e.clientX-box.left,y=e.clientY-box.top
    let distance=Infinity,k=0
    people.forEach((c,i)=>{
      const gap=(x-box.width*c.level/maxLv)**2+(y-box.height*(1-c.power!/max))**2
      if(gap<distance){distance=gap;k=i}
    })
    show(k)
  }
  return <section className="atl-roster">
    <div className="atl-row">
      <h2>{selected?'비교 기준':'운영 캐릭터'}</h2>
      {selected&&<small>{selected.name} / {affected(selected)} {fmt(selected.equipped)}건</small>}
    </div>
    <p className="atl-hint">{selected
      ?swap?'교체 가능한 캐릭터의 현재 장비와 신규 후보를 비교합니다.':'값을 정하고 영향 계산을 누르면 각 캐릭터의 변화가 나옵니다.'
      :swap?'원본의 부위와 효과를 그대로 두고 능력치를 바꿔 교체 효과를 계산합니다.':'대상과 능력치를 고르면 전투력과 사냥 수입이 누구에게 얼마나 달라지는지 확인할 수 있습니다.'}</p>
    {point?<div className="atl-starmap">
      <div className="atl-row"><b>레벨별 전투력</b><small>캐릭터 {fmt(people.length)}건{people.length!==characters.length?' / 미집계 '+fmt(characters.length-people.length)+'건':''}</small></div>
      <div className="atl-plot">
        <div className="atl-y">{[max,max/2,0].map((n,i)=><span key={i}>{fmt(Math.round(n))}</span>)}</div>
        <div className="atl-plane" onPointerDown={nearest} onPointerMove={e=>{if(e.pointerType!=='touch')nearest(e)}}>
          <svg aria-hidden="true" width="100%" height="100%">
            <defs><linearGradient id={uid} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop stopColor="#90a7ff"/><stop offset="1" stopColor="#66eadb"/>
            </linearGradient></defs>
            {[0,25,50,75,100].map(p=><g key={p} stroke="#8faace" strokeOpacity=".21">
              <line x1={p+'%'} y1="0%" x2={p+'%'} y2="100%" strokeDasharray="2 6"/>
              <line x1="0%" y1={p+'%'} x2="100%" y2={p+'%'}/>
            </g>)}
            <g fill={'url(#'+uid+')'}>{people.map(c=><circle key={c.id} cx={100*c.level/maxLv+'%'} cy={100-100*c.power!/max+'%'} r={linked?.has(c.id)?5:3.8} fill={linked&&!linked.has(c.id)?'#8391b0':undefined} opacity={linked&&!linked.has(c.id)?.47:.83}/>)}</g>
            <line x1={100*point.level/maxLv+'%'} y1="0" x2={100*point.level/maxLv+'%'} y2="100%" stroke="#eeeee6" strokeDasharray="4 4" opacity=".45"/>
            {[13,6].map(r=><circle key={r} cx={100*point.level/maxLv+'%'} cy={100-100*point.power!/max+'%'} r={r} fill="#faf7e9" opacity={r===6?1:.18}/>)}
          </svg>
          <input type="range" min={0} max={people.length-1} value={Math.min(index,people.length-1)} aria-label="전투력 순서로 캐릭터 확인" aria-valuetext={point.name+' 레벨 '+point.level+' 전투력 '+point.power}
            onChange={e=>show(Number(e.target.value))}/>
          <div className="atl-x">{[0,.25,.5,.75,1].map(f=><span key={f}>{f===1?'레벨 ':''}{Math.round(f*maxLv)}</span>)}</div>
        </div>
      </div>
      <div className="atl-inspector">
        <b>{point.name}</b><span>레벨 {point.level}</span><span>{point.card}</span>{linked?.has(point.id)&&<span className="atl-high">현재 사용</span>}<strong>{fmt(point.power!)}</strong>
      </div>
    </div>:<p className="atl-zero">전투력 기록이 없습니다.</p>}
    {selected?linked&&<div className="atl-links">
      <b>현재 {swap?'원본을 ':''}사용 중인 캐릭터 {linked.size}건</b>
      {linked.size>0?<div>{people.flatMap((c,i)=>linked.has(c.id)?[<button key={c.id} aria-pressed={point.id===c.id} onClick={()=>show(i)}>{c.name}</button>]:[]).slice(0,12)}
        {linked.size>12&&<small>외 {linked.size-12}건</small>}</div>:!swap&&selected.canSwap?<small>신규 후보로 바꾸면 착용 가능한 캐릭터에게 적용할 수 있습니다.</small>:null}
    </div>:<div className="atl-popular">
      <div className="atl-row"><h3>사용 현황</h3><div className="atl-filters">
        {available.map(v=><button key={v} aria-pressed={v===kind} onClick={()=>by(v)}>{usage[v]}</button>)}
      </div></div>
      <small>{swap?'이름을 눌러 원본으로 선택하세요.':'이름을 눌러 수치를 조정할 수 있습니다.'}</small>
      {ranked.slice(0,5).map(({it,n})=><button key={it.id} onClick={()=>pick(it)}>
        <span>{it.name}</span><i><i style={{width:100*n/people.length+'%'}}/></i><b>{fmt(n)}건</b><ArrowUpRight/>
      </button>)}
      {!ranked.length&&<p className="atl-hint">사용 중인 항목과 연결된 대상을 찾지 못했습니다.</p>}
    </div>}
  </section>
}

function Editor({draft,item,edit,choose,calculate,allow,error,pending,pinned}:{draft:Draft;item:Item;edit:(d:Draft)=>void;choose:()=>void;calculate:()=>void;allow:boolean;error:string;pending:boolean;pinned:boolean}){
  const [more,all]=useState(false)
  const form=useRef<HTMLFormElement>(null)
  const [by,method]=useState<'fixed'|'delta'>('fixed')
  const [offsets,type]=useState<Record<string,string>>({})
  const [history,remember]=useState<Draft[]>([])
  function commit(next:Draft){
    remember(v=>[...v.slice(-12),draft])
    edit(next)
  }
  const setValue=(field:Field,v:string)=>{
    if(by==='delta')type(old=>({...old,[field.id]:v}))
    const target=by==='delta'&&validNumber(v)?String(Number((field.value+Number(v)).toPrecision(14))):v
    commit({...draft,values:{...draft.values,[field.id]:target}})
  }
  const dirty=item.fields.filter(f=>validation(f,draft.values[f.id])||+draft.values[f.id]!==f.value)
  const invalid=dirty.some(f=>validation(f,draft.values[f.id]))
  const reset=(value:Draft)=>{type({});edit(value)}
  const visible=more?item.fields:item.fields.filter((f,i)=>i<5||f.id==='passive.rate'||dirty.includes(f))
  function jump(id:string){
    all(true)
    requestAnimationFrame(()=>{
      const inputs=Array.from(form.current?.querySelectorAll<HTMLDivElement>('[data-stat]')??[])
      const input=inputs.find(el=>el.dataset.stat===id)?.querySelector('input')
      input?.focus({preventScroll:true})
      input?.scrollIntoView({block:'center'})
    })
  }
  return <form ref={form} className="atl-editor" onSubmit={e=>{e.preventDefault();if(allow)calculate()}}>
    <div className="atl-row"><button type="button" className="atl-link" onClick={choose}><ArrowLeft/>대상 변경</button>
      <div className="atl-actions">
        <button type="button" className="atl-link" disabled={!history.length} onClick={()=>{reset(history[history.length-1]);remember(history.slice(0,-1))}}>이전 값</button>
        <button type="button" className="atl-link" disabled={!dirty.length} onClick={()=>{type({});commit({...draftFor(item,{id:item.id,mode:draft.mode,values:{}}),alias:draft.alias})}}><RotateCcw/>초기화</button>
      </div>
    </div>
    <div className="atl-entity">
      <Icon kind={item.kind}/><div><small>{[label[item.kind],item.category!==label[item.kind]?item.category:''].filter(Boolean).join(' / ')}</small><h2>{item.name}</h2></div>
    </div>
    <div className="atl-row atl-stock">
      <span>{affected(item)} <b>{fmt(item.equipped)}건</b></span>
      {item.owned!=null&&<span>보유 <b>{fmt(item.owned)}건</b></span>}
      {item.description&&<details><summary>설명</summary><p>{item.description}</p></details>}
    </div>
    {item.canSwap&&<div className="atl-mode">
      <button type="button" aria-pressed={draft.mode==='edit'} onClick={()=>{if(draft.mode!=='edit')commit({...draft,mode:'edit'})}}>기존 수치 조정</button>
      <button type="button" aria-pressed={draft.mode==='swap'} onClick={()=>{if(draft.mode!=='swap')commit({...draft,mode:'swap'})}}>신규 후보 만들기</button>
    </div>}
    {draft.mode==='swap'&&<>
      <label className="atl-alias">후보 이름 <small>선택</small><input maxLength={40} placeholder={item.name+' 복제본'} value={draft.alias??''} onChange={e=>edit({...draft,alias:e.target.value})}/></label>
      <p className="atl-hint">{item.kind==='avatar'?'원본의 카드와 성급 조건을 적용합니다. 외형과 별개로 능력치 아바타를 교체합니다.':'원본의 착용 조건과 패시브를 유지합니다. 같은 장비는 옵션을 보존하고 다른 장비는 강화 단계만 이어받습니다.'}</p>
    </>}
    <div className="atl-row atl-values"><b>능력치</b><div className="atl-filters">
      <button type="button" aria-pressed={by==='fixed'} disabled={invalid} onClick={()=>{type({});method('fixed')}}>값 지정</button>
      <button type="button" aria-pressed={by==='delta'} disabled={invalid} onClick={()=>method('delta')}>증감 입력</button>
    </div></div>
    {item.fields.length>6&&<select className="atl-stat" aria-label="능력치 바로 찾기" value="" onChange={e=>jump(e.target.value)}>
      <option value="" disabled>능력치 {item.fields.length}개 중 바로 찾기</option>
      {item.fields.map(f=><option value={f.id} key={f.id}>{f.name} / {fmt(f.value)}{f.unit}</option>)}
    </select>}
    {visible.map(f=>{
      const delta=by==='delta'
      const displayField=delta?{...f,unit:changeUnit(f.unit),value:0,min:f.min==null?undefined:diff(f.min,f.value),max:f.max==null?undefined:diff(f.max,f.value)}:f
      const value=draft.values[f.id]
      return <Adjust key={f.id} field={displayField} original={f} target={value} value={delta?offsets[f.id]??String(diff(+value,f.value)):value} change={v=>setValue(f,v)}/>
    })}
    {item.fields.length>5&&(more||visible.length<item.fields.length)&&<button className="atl-more" type="button" onClick={()=>all(!more)}>{more?'접기':'능력치 '+(item.fields.length-visible.length)+'개 더 보기'}</button>}
    {error&&<p role="alert" className="atl-warning">{error}</p>}
    <div className="atl-submit">
      {invalid?<p className="atl-warning">범위를 벗어난 값을 확인하세요.</p>:<small>{dirty.length?dirty.length+'개 항목 변경':draft.mode==='swap'?'현재 능력치로 교체':'숫자를 입력하거나 증감 버튼을 누르세요.'}</small>}
      <button className="atl-primary" disabled={!allow} type="submit">{pending?<><LoaderCircle className="atl-spin"/>계산 중</>:<>{pinned?'B안 계산':'영향 계산'}<ArrowRight/></>}</button>
      <small>실제 게임 데이터는 바뀌지 않습니다.</small>
    </div>
  </form>
}

export function Atelier({data,seed,run,onResult,onAsk,onMarket}:Props){
  const items=useMemo(()=>data.objects.filter(x=>x.fields.length>0),[data.objects])
  const [ draft,write ]=useState<Draft>()
  const [picker,show]=useState(true),[epoch,renew]=useState(0)
  const [mode,switchMode]=useState<Patch['mode']>('edit')
  const [analysis,save]=useState<Analysis>(),[anchor,pin]=useState<Analysis>()
  const [error,fail]=useState(''),[pending,wait]=useState(false)
  const [help,toggle]=useState(false)
  const visits=useRef(0)
  const editor=useRef<HTMLDivElement>(null),results=useRef<HTMLDivElement>(null)
  const current=items.find(x=>x.id===draft?.id)
  const stale=draft&&(!current||changedBase(current,draft.base))
  function clear(){
    visits.current++
    fail('');wait(false);onResult(null);save(undefined)
  }
  function edit(next:Draft){
    clear();write(next)
  }
  function choose(item:Item,value?:Patch,alias?:string){
    edit({...draftFor(item,value),alias});show(false);renew(n=>n+1)
    requestAnimationFrame(()=>{if((editor.current?.getBoundingClientRect().top??0)<80)moveToEditor()})
  }
  const prevSeed=useRef<Patch|undefined>(undefined)
  useEffect(()=>{
    if(seed===prevSeed.current)return
    prevSeed.current=seed
    if(!seed)return
    const it=items.find(x=>x.id===seed.id)
    if(!it||Object.keys(seed.values).some(key=>!it.fields.some(f=>f.id===key))||seed.mode==='swap'&&!it.canSwap){
      clear();show(true);fail('변경할 항목이 현재 목록과 다릅니다. 다시 선택하세요.');return
    }
    choose(it,seed)
  },[seed,items])
  const changes=draft?.base.fields.filter(f=>+draft.values[f.id]!==f.value)??[]
  const allow=!!draft&&!!current&&!stale&&!pending&&(draft.mode==='swap'||!!changes.length)&&
    draft.base.fields.every(f=>!validation(f,draft.values[f.id]))
  async function calculate(){
    if(!allow||!draft||!current)return
    const patch:Patch={mode:draft.mode,id:current.id,values:Object.fromEntries(changes.map(f=>[f.id,+draft.values[f.id]]))}
    const ticket=++visits.current
    wait(true);fail('')
    try{
      const result=await run(patch)
      if(visits.current!==ticket)return
      const alias=draft.mode==='swap'?draft.alias?.trim():undefined
      save({result,item:current,characters:data.characters,alias,summary:(alias?alias+' / 원본 ':'')+titleFor(current,patch)})
      onResult(result)
      if(window.matchMedia('(max-width:920px)').matches)requestAnimationFrame(()=>results.current?.scrollIntoView({block:'start'}))
    }catch(e){
      if(visits.current===ticket){fail(e instanceof Error?e.message:'계산을 마치지 못했습니다. 다시 시도하세요.');onResult(null);save(undefined)}
    }finally{if(visits.current===ticket)wait(false)}
  }
  const frozen=anchor&&anchor.result.revision!==data.revision
  const outOfDate=analysis&&analysis.result.revision!==data.revision
  const compare=anchor&&analysis&&anchor.result.revision===analysis.result.revision&&anchor.result!==analysis.result?anchor:undefined
  const reselect=(it:Item)=>choose(it,{id:it.id,mode,values:{}})
  function moveToEditor(){editor.current?.scrollIntoView({block:'start'})}
  return <div className="atl">
    <div className="atl-heading atl-row">
      <h1>패치 실험</h1>
      <button className="atl-link" onClick={()=>toggle(!help)} aria-expanded={help}><BookOpen/>사용 방법</button>
    </div>
    {help&&<ol className="atl-help">
      <li>이름을 검색하세요. 새 장비나 아바타를 시험할 때는 신규 후보 만들기에서 같은 종류의 원본을 고릅니다.</li>
      <li>값을 직접 입력하거나 증감을 정한 뒤 영향 계산을 누르세요. Shift를 누르면서 조절하면 간격이 10배가 됩니다.</li>
      <li>캐릭터별 변화를 확인하세요. A안을 고정한 뒤 다시 계산하면 두 결과를 비교합니다.</li>
    </ol>}
    {anchor&&<div className="atl-anchor">
      <div><b>A안</b><span>{anchor.summary}</span></div>
      <div className="atl-actions">
        {frozen&&<span className="atl-warning">운영 자료 변경 / 다시 계산 필요</span>}
        <button className="atl-link" disabled={!items.some(o=>o.id===anchor.item.id&&!changedBase(anchor.item,o))}
          onClick={()=>{choose(anchor.item,anchor.result.patch,anchor.alias);moveToEditor()}}>A안 불러오기</button>
        <button className="atl-link" onClick={()=>pin(undefined)}><X/>고정 해제</button>
      </div>
    </div>}
    <div className="atl-work">
      <div ref={editor} className="atl-left">
        {picker||!draft||stale?<>{(error||stale)&&<p className="atl-warning" role="alert">{error||'운영 자료에서 기준값이 달라졌습니다. 대상을 다시 선택하세요.'}</p>}
          <Picker items={items} mode={mode} switchMode={switchMode} pick={reselect} close={draft&&!stale?()=>show(false):undefined}/>
        </>:<Editor key={epoch} item={current??draft.base} draft={draft} edit={edit} choose={()=>{switchMode(draft.mode);show(true)}} calculate={calculate} allow={allow} error={error} pending={pending} pinned={!!anchor&&!frozen}/>}
      </div>
      <div className="atl-right" ref={results}>
        {analysis?<div>
          {outOfDate&&<div className="atl-old">
            <span>{clock(analysis.result.asOf)} 계산 결과입니다. 운영 자료가 갱신됐습니다.</span>
            {!stale&&<button disabled={!allow} onClick={calculate}>다시 계산</button>}
          </div>}
          <button className="atl-link" onClick={()=>onMarket(analysis.item.name)}><ArrowUpRight/>관련 거래와 제작식 보기</button>
          <Readout key={analysis.result.asOf+'-'+(compare?.result.asOf||'')} analysis={analysis} compare={compare}
            pinned={anchor?.result===analysis.result}
            pin={()=>{pin(analysis);show(false);moveToEditor()}}
            change={()=>{show(false);moveToEditor()}}
            ask={!outOfDate?()=>onAsk(analysis.item.name+' 변경 후 캐릭터마다 영향이 다른 이유와 패치 전에 확인할 위험을 짚어 줘.'):undefined}/>
        </div>:<Roster key={picker?mode:draft?.id} characters={data.characters} items={items} pick={reselect} swap={(picker?mode:draft?.mode)==='swap'} selected={draft&&!picker?current:undefined}/>}
      </div>
    </div>
  </div>
}
