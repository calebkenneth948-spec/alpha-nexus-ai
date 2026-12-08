import {useEffect, useState} from 'react'
import type {Bar} from './types'

export async function api<T>(path:string, body?:unknown, method?:string):Promise<T> {
  const response=await fetch('/api'+path, {
    method:method??(body===undefined?'GET':'POST'), credentials:'same-origin',
    headers:body!==undefined||method?{'Content-Type':'application/json','X-Alpha-Request':'1'}:undefined,
    body:body===undefined?undefined:JSON.stringify(body),
  })
  if(!response.ok){
    const value=await response.json().catch(()=>null)
    const message=typeof value?.detail==='string'?value.detail:value?.detail?.map?.((item:{msg:string})=>item.msg).join(' · ')
    throw new Error(message||'Request failed ('+response.status+')')
  }
  return response.json()
}

export function useRead<T>(path:string|null) {
  const [state,setState]=useState<{data:T|null;error:string}>({data:null,error:''})
  const [revision,refresh]=useState(0)
  useEffect(()=>{
    if(!path){setState({data:null,error:''});return}
    let active=true
    setState({data:null,error:''})
    api<T>(path).then(data=>{if(active)setState({data,error:''})}).catch((error:Error)=>{if(active)setState({data:null,error:error.message})})
    return ()=>{active=false}
  },[path,revision])
  return {...state,refresh:()=>refresh(value=>value+1)}
}

export const num=(value:number|null|undefined, digits=2)=> value==null?'—':new Intl.NumberFormat('en-IN',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(value)
export const signed=(value:number|null|undefined,digits=2)=>value==null?'—':(value>0?'+':'')+num(value,digits)
export const pct=(value:number|null|undefined)=>value==null?'—':signed(value)+'%'
export const rs=(value:number|null|undefined)=>value==null?'—':'₹'+num(value)
export const mark=(value:number|null|undefined)=>value==null||value===0?'flat':value>0?'up':'down'
export const compact=(value:number|null|undefined)=>value==null?'—':new Intl.NumberFormat('en-IN',{notation:'compact',maximumFractionDigits:1}).format(value)
export const dateLabel=(date:string|null|undefined)=>date?new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(date)):'—'
export const timeLabel=(date:string|null|undefined)=>date?new Intl.DateTimeFormat('en-IN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Kolkata'}).format(new Date(date))+' IST':'—'
export const dayOffset=(day:string,delta:number)=>{
  const date=new Date(day+'T00:00:00Z')
  date.setUTCDate(date.getUTCDate()+delta)
  return date.toISOString().slice(0,10)
}
export const todayInIndia=()=>new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Kolkata'}).format(new Date())
export const symbolLabel=(symbol:string)=>({NIFTY50:'NIFTY 50',BANKNIFTY:'NIFTY BANK',NIFTYIT:'NIFTY IT',INDIAVIX:'INDIA VIX',NIFTYMIDCAP:'NIFTY MIDCAP 100',NIFTYAUTO:'NIFTY AUTO',NIFTYPHARMA:'NIFTY PHARMA',NIFTYFMCG:'NIFTY FMCG',NIFTYMETAL:'NIFTY METAL',NIFTYENERGY:'NIFTY ENERGY'}[symbol]||symbol)
export const stockUrl=(symbol:string)=>'/stock/'+encodeURIComponent(symbol)
export function msg(error:unknown){return error instanceof Error?error.message:'Something went wrong.'}

export async function downloadReport(title:string,format:string,source:string,method:string,headers:string[],rows:(string|number|null)[][]){
  const response=await fetch('/api/export',{method:'POST',headers:{'Content-Type':'application/json','X-Alpha-Request':'1'},
    body:JSON.stringify({title,format,source,method,headers,rows})})
  if(!response.ok)throw new Error('The report could not be exported.')
  const url=URL.createObjectURL(await response.blob())
  const link=document.createElement('a')
  link.href=url
  link.download='alpha-nexus-'+title.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.'+format
  link.click()
  window.setTimeout(()=>URL.revokeObjectURL(url),2500)
}

export function aggregate(bars:Bar[],interval:string):Bar[]{
  if(interval==='D')return bars
  const groups=new Map<string,Bar>()
  for(const bar of bars){
    const date=new Date(bar.day+'T00:00:00Z')
    if(interval==='W')date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7))
    else date.setUTCDate(1)
    const key=date.toISOString().slice(0,10)
    const before=groups.get(key)
    groups.set(key,before?{day:key,open:before.open,close:bar.close,low:Math.min(before.low,bar.low),
      high:Math.max(before.high,bar.high),volume:before.volume==null||bar.volume==null?null:before.volume+bar.volume}:{...bar,day:key})
  }
  return [...groups.values()]
}

export function movingAverage(bars:Bar[],window=20){
  let sum=0
  return bars.flatMap((bar,i)=>{
    sum+=bar.close
    if(i>=window)sum-=bars[i-window].close
    return i>=window-1?[{time:bar.day,value:sum/window}]:[]
  })
}
