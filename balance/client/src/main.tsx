import {useCallback,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {LogOut,RefreshCw,FlaskConical,UsersRound,BookOpenText,ChartNoAxesCombined,MessagesSquare} from 'lucide-react'
import type {Live,Patch,Result} from './domain'
import {request,clock,explain,reset} from './api'
import './styles.css'
import {Atelier} from './Atelier'
import {Economics} from './Economics'
import {Characters} from './Characters'
import {Library} from './Library'
import {Review} from './Review'

const tabs=[
  ['test','패치 실험',FlaskConical],['players','캐릭터',UsersRound],['economy','경제',ChartNoAxesCombined],
  ['library','게임 도감',BookOpenText],['review','AI 검토',MessagesSquare]
] as const
type Page=typeof tabs[number][0]
const fromHash=()=>tabs.find(([id])=>location.hash==='#'+id)?.[0]??'test'
function App(){
  const [page,setPage]=useState<Page>(fromHash)
  const [data,setData]=useState<Live>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [seed,setSeed]=useState<Patch>()
  const [result,setResult]=useState<Result|null>(null)
  const [prompt,setPrompt]=useState<{value:string;include:boolean}>()
  const [economyQuery,setEconomyQuery]=useState<{value:string}>()
  const [search,setSearch]=useState<{value:string}>()
  const lock=useRef(false),etag=useRef(''),last=useRef(0)
  const refresh=useCallback(async()=>{
    if(lock.current)return
    lock.current=true;setBusy(true)
    try{
      const next=await request<Live>('data',undefined,etag.current)
      if(next.unchanged)setData(prev=>prev?{...prev,asOf:next.asOf}:prev)
      else{etag.current=next.etag;setData(next)}
      last.current=Date.now();setError('')
    }catch(e){setError(explain(e))}
    finally{lock.current=false;setBusy(false)}
  },[])
  useEffect(()=>{
    refresh()
    const update=()=>{if(document.visibilityState==='visible'&&Date.now()-last.current>=28000)refresh()}
    const timer=window.setInterval(update,5000)
    const hash=()=>{setPage(fromHash());window.scrollTo(0,0)}
    const restore=(e:PageTransitionEvent)=>{if(e.persisted)reset()}
    const logout=()=>reset()
    const messages=new BroadcastChannel('rpgenius.balance')
    messages.onmessage=logout
    window.addEventListener('hashchange',hash)
    window.addEventListener('pageshow',restore)
    document.addEventListener('visibilitychange',update)
    return()=>{messages.close();window.clearInterval(timer);window.removeEventListener('hashchange',hash);window.removeEventListener('pageshow',restore);document.removeEventListener('visibilitychange',update)}
  },[refresh])
  function move(next:Page){location.hash=next;setPage(next);window.scrollTo(0,0)}
  function start(p:Patch){setSeed({...p});move('test')}
  function ask(q:string,include=false){setPrompt({value:q,include});move('review')}
  const run=async(p:Patch)=>{
    try{return await request<Result>('preview',{patch:p,revision:data!.revision})}
    catch(e){refresh();throw Error(explain(e))}
  }
  async function leave(){
    try{await request('logout',{});const chan=new BroadcastChannel('rpgenius.balance');chan.postMessage('logout');chan.close();reset()}catch{setError('로그아웃하지 못했습니다. 연결을 확인하고 다시 시도하세요.')}
  }
  return <>
    <header className="mast"><div className="mast-inner">
      <a className="labmark" href="#test" aria-label="RPGenius 밸런스 연구소"><img src="/balance/art/mark.svg" alt="" width="33"/><span>RPGenius<small>밸런스 연구소</small></span></a>
      <nav aria-label="분석 메뉴">{tabs.map(([id,label,Icon])=><a href={'#'+id} key={id} aria-current={page===id?'page':undefined}><Icon/>{label}</a>)}</nav>
      <div className="sync">
        <button type="button" onClick={refresh} disabled={busy} title="운영 데이터 새로고침" aria-label="운영 데이터 새로고침">
          <RefreshCw className={busy?'spinning':''}/>{data?<time dateTime={data.asOf}>{clock(data.asOf)}</time>:'조회 중'}
        </button>
        <button type="button" onClick={leave} aria-label="로그아웃" title="로그아웃"><LogOut/></button>
      </div>
    </div></header>
    <main className="lab-main">
      {error&&<div className="alert" role="alert">{error} <button onClick={refresh}>다시 조회</button></div>}
      {!data&&!error&&<div className="startup" role="status"><img className="spinning" src="/balance/art/mark.svg" width="38" alt=""/>게임에서 캐릭터와 운영표를 불러오고 있습니다.</div>}
      {data&&<>
        <div hidden={page!=='test'}><Atelier data={data} seed={seed} run={run} onResult={setResult} onMarket={s=>{setEconomyQuery({value:s});move('economy')}} onAsk={q=>ask(q,true)}/></div>
        <div hidden={page!=='players'}><Characters data={data} start={start}/></div>
        <div hidden={page!=='economy'}><Economics query={economyQuery} data={data} ask={ask} lookup={s=>{setSearch({value:s});move('library')}} start={start}/></div>
        <div hidden={page!=='library'}><Library entries={data.library} ask={ask} query={search}/></div>
        <div hidden={page!=='review'}><Review data={data} prompt={prompt} result={result} start={start} refresh={refresh}/></div>
      </>}
    </main>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
