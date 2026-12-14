import type {Character, Item, Patch, Result} from './domain'

export type Analysis = {
  result: Result
  item: Item
  characters: Character[]
  summary: string
  alias?: string
}
const number=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:5})
export const fmt=(n:number)=>n!==0&&Math.abs(n)<.0001?Number(n.toPrecision(4)).toString():number.format(n)
export const sign=(n:number)=>(n>0?'+':'')+fmt(n)
export const pct=(n:number,d:number)=>d?fmt(100*n/d)+'%':'계산 불가'
export const changeUnit=(u:string)=>u==='%'?'%p':u
export const tint=(n:number)=>n>0?'atl-high':n<0?'atl-low':''
export function diff(after:number,before:number){
  const d=after-before
  if(Math.abs(d)<=Number.EPSILON*4*Math.max(Math.abs(after),Math.abs(before)))return 0
  return Number(d.toPrecision(14))
}
export const clock=(s:string)=>Number.isNaN(Date.parse(s))?s:new Date(s).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
export const titleFor=(item:Item,patch:Patch)=>[item.name,patch.mode==='swap'?'교체':'조정',...item.fields.filter(f=>patch.values[f.id]!==undefined&&f.value!==patch.values[f.id]).map(f=>f.name+' '+fmt(f.value)+f.unit+' → '+fmt(patch.values[f.id])+f.unit)].join(' / ')

export function download(name:string,rows:(string|number)[][]){
  const cell=(v:string|number)=>{
    const escaped=typeof v==='string'&&/^[\s'\uFEFF]*[=+@-]/.test(v)?"'"+v:String(v)
    return '"'+escaped.replaceAll('"','""')+'"'
  }
  const csv='\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')
  const a=document.createElement('a')
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}))
  a.href=url
  a.download=name.replace(/[<>:"/\\|?*]/g,'_').slice(0,110)+'.csv'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
