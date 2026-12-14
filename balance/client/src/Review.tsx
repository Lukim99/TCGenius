import {useEffect,useRef,useState} from 'react'
import {ArrowUp,ArrowUpRight,BookOpen,Check,ChevronRight,LoaderCircle,MessagesSquare,RotateCcw} from 'lucide-react'
import type {Answer,Live,Patch,Result} from './domain'
import {clock,explain,request} from './api'

type ReviewAnswer=Answer&{question:string,asOf:string,revision:string}
type Props={data:Live;prompt?:{value:string;include:boolean};result:Result|null;start:(p:Patch)=>void;refresh:()=>void}
export function Review({data,prompt,result,start,refresh}:Props){
  const [question,setQuestion]=useState(''),[include,toggle]=useState(false)
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [history,setHistory]=useState<ReviewAnswer[]>([])
  const [index,setIndex]=useState(0)
  const review=history[index]
  const input=useRef<HTMLTextAreaElement>(null)
  const active=result?.revision===data.revision?result:undefined
  const item=data.objects.find(o=>o.id===active?.patch.id)
  const quick=active&&item?['현재 결과에서 누가 가장 유리해지나요?','이 변경이 사냥 골드에 미치는 영향은?','이 장비를 교체할 때 발동 조건은?']:
    ['전투력은 어떤 순서로 계산하나요?','사냥 골드 한도는 캐릭터마다 다른가요?','제작 재료 변경 전에 무엇을 확인해야 하나요?']
  function set(q:string,use=false){setQuestion(q);toggle(use);setError('');requestAnimationFrame(()=>input.current?.focus())}
  useEffect(()=>{if(prompt)set(prompt.value,prompt.include)},[prompt])
  async function send(){
    if(!question.trim()||busy)return
    if(include&&!active){setError('운영 데이터가 바뀌었습니다. 패치를 다시 계산하거나 결과 선택을 해제하세요.');return}
    setBusy(true);setError('')
    const q=question.trim()
    try{
      const response=await request<ReviewAnswer>('ask',{question:q,patch:include?active?.patch:undefined,revision:active?.revision})
      setHistory(h=>[{...response,question:q},...h].slice(0,12));setIndex(0)
      setQuestion(v=>v.trim()===q?'':v)
      if(response.revision!==data.revision)refresh()
    }catch(e){setError(explain(e));refresh()}
    finally{setBusy(false)}
  }
  return <section className="desk">
    <div className="topline"><h1>AI 검토</h1>{history.length>0&&<button className="plain" onClick={()=>{setHistory([]);setQuestion('');setError('')}}><RotateCcw/>비우기</button>}</div>
    <div className="columns review">
      <div className="surface sheet">
        <h2>검토할 내용</h2>
        <div className="compose">
          <textarea ref={input} aria-label="검토할 질문" maxLength={600} value={question} placeholder="대상 이름과 바꿀 수치를 입력하거나 게임 규칙을 물어보세요." onChange={e=>setQuestion(e.target.value)}
            onKeyDown={e=>{if(!e.nativeEvent.isComposing&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}}}/>
          <div className="hrow"><small>{question.length} / 600</small><button className="solid" disabled={busy||!question.trim()} onClick={send}>{busy?<LoaderCircle className="spinning"/>:<ArrowUp/>}{busy?'검토 중':'검토 요청'}</button></div>
        </div>
        {(result||include)&&<label className="checkline"><input type="checkbox" checked={include} disabled={!active&&!include} onChange={e=>toggle(e.target.checked)}/>{item?item.name+' 계산 결과 포함':'이전 결과 포함 불가'}</label>}
        <div className="quick">{quick.map(q=><button key={q} onClick={()=>set(q,!!active)}>{q}<ArrowUpRight/></button>)}</div>
        <small className="privacy">GPT에는 게임 규칙과 수치 요약만 전달됩니다. 질문 원문과 캐릭터 이름은 제외됩니다.</small>
        {error&&<p className="warm" role="alert">{error}</p>}
        {history.length>0&&<div className="history"><h3>최근 검토</h3>{history.map((h,i)=><button key={h.asOf} className={i===index?'chosen':''} onClick={()=>setIndex(i)}><span>{h.question}</span><ChevronRight/></button>)}</div>}
      </div>
      <div className="surface sheet" aria-live="polite">
        {busy?<div className="empty"><LoaderCircle className="spinning"/>운영 규칙과 변경 결과를 확인하고 있습니다.</div>:!review?<div className="empty"><MessagesSquare/><h2>답변과 근거</h2><p>실험에서 계산한 결과를 함께 보내면 전투력 구간별로 어떤 차이가 생기는지 확인할 수 있습니다.</p></div>:<>
          <div className="hrow"><small>{review.mode==='ai'?review.model:'게임 자료 검색'} / {clock(review.asOf)}</small><button className="plain" onClick={()=>set(review.question,include)}><RotateCcw/>다시 편집</button></div>
          <h2 className="quoted">{review.question}</h2>
          {review.warning&&<p className="warm">{review.warning}</p>}
          <div className="response">{review.text}</div>
          {review.revision!==data.revision?<p className="warm">검토 후 운영 데이터가 바뀌었습니다. 다시 검토하세요.</p>:review.suggestion&&<button className="solid" onClick={()=>start(review.suggestion!)}><Check/>변경안 불러오기</button>}
          {!!review.sources.length&&<div className="sources"><h3><BookOpen/>검토 근거</h3>
            {review.sources.map(s=><div key={s.id} className="source">
              <strong>[{s.id}] {s.title}</strong><p>{s.excerpt}</p>
              {s.objectId&&data.objects.some(o=>o.id===s.objectId&&o.fields.length>0)&&<button className="plain" onClick={()=>start({id:s.objectId!,mode:'edit',values:{}})}>패치 실험에서 보기<ArrowUpRight/></button>}
            </div>)}
          </div>}
        </>}
      </div>
    </div>
  </section>
}
