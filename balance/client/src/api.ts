export const fmt=(v:number|null|undefined,digits=1)=>v==null?'미산출':v.toLocaleString('ko-KR',{maximumFractionDigits:digits})
export const clock=(s:string)=>new Date(s).toLocaleTimeString('ko-KR',{hour12:false,timeZone:'Asia/Seoul'})
export function reset(){document.getElementById('root')!.replaceChildren();location.replace('/balance/')}
export async function request<T>(path:string,body?:unknown,etag?:string):Promise<T>{
  const headers:Record<string,string>={'X-Balance-Lab':'1'}
  if(body)headers['Content-Type']='application/json'
  if(etag)headers['X-Lab-State']=etag
  const response=await fetch('/balance/api/'+path,{headers,cache:'no-store',method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(33500)})
  if(response.status===401){reset();throw Error('로그인이 필요합니다.')}
  const data=await response.json().catch(()=>null)
  if(!response.ok||!data)throw Error(data?.error||'서버 응답을 확인할 수 없습니다.')
  return data
}
export function explain(error:unknown){
  if(error instanceof TypeError||error instanceof DOMException)return '서버 연결을 확인한 후 다시 시도하세요.'
  return error instanceof Error?error.message:'다시 시도하세요.'
}
