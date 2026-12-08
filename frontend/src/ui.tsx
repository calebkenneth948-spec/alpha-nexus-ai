import {useEffect, useId, useRef, useState} from 'react'
import type {CSSProperties, ReactNode} from 'react'
import {Activity, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, CandlestickChart, ChartNoAxesCombined, ChevronDown, CircleAlert, Download, Expand, ListFilter, Minimize2, MoveUpRight, X} from 'lucide-react'
import {AreaSeries, CandlestickSeries, createChart, CrosshairMode, HistogramSeries, LineSeries, LineStyle} from 'lightweight-charts'
import type {MouseEventParams, Time} from 'lightweight-charts'
import {useApp} from './context'
import {aggregate, compact, dateLabel, mark, movingAverage, msg, num, pct, rs, signed, stockUrl, symbolLabel} from './lib'
import type {Bar, ChartPoint, Quote, Signal, Stock} from './types'

export function Logo({small=false}:{small?:boolean}){
  return <span className={'brand'+(small?' brand-small':'')}><img src="/nexus.svg" alt=""/><span className="brand-name">ALPHA NEXUS <strong>AI</strong><small>INTELLIGENCE BEYOND INDICATORS</small></span></span>
}

export function PageHead({eyebrow,title,subtitle,children}:{eyebrow:string;title:string;subtitle:string;children?:ReactNode}){
  return <div className="page-head"><div><div className="eyebrow"><span className="accent-line"/>{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{children&&<div className="head-actions">{children}</div>}</div>
}
export function PanelHeader({icon,title,sub,children}:{icon?:ReactNode;title:string;sub?:string;children?:ReactNode}){
  return <div className="panel-head"><div className="panel-heading">{icon&&<span className="panel-icon">{icon}</span>}<div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div></div>{children&&<div className="panel-actions">{children}</div>}</div>
}
export function Badge({children,tone='muted'}:{children:ReactNode;tone?:string}){
  return <span className={'badge '+tone}>{children}</span>
}
export function Change({value,arrow=false}:{value:number|null;arrow?:boolean}){
  return <span className={'change '+mark(value)}>{arrow&&(value??0)>0?<ArrowUpRight size={13}/>:arrow&&(value??0)<0?<ArrowDownRight size={13}/>:null}{pct(value)}</span>
}
export function SignalBadge({signal}:{signal:Signal|null|undefined}){
  return <Badge tone={signal?.direction===1?'green':signal?.direction===-1?'red':signal?.label==='Watchlist'?'amber':'muted'}>{signal?.label||'Unavailable'}</Badge>
}
export function Spark({values,tone,width=94,height=34}:{values:number[];tone:string;width?:number;height?:number}){
  const id=useId().replace(/:/g,'')
  if(values.length<2)return null
  const min=Math.min(...values), span=Math.max(...values)-min||1
  const coords=values.map((v,i)=>[2+i*(width-4)/(values.length-1),height-3-(v-min)/span*(height-9)])
  const path=coords.map(([x,y],i)=>(i?'L':'M')+x.toFixed(2)+' '+y.toFixed(2)).join(' ')
  return <svg aria-hidden="true" className={'spark '+tone} viewBox={'0 0 '+width+' '+height} width={width} height={height} fill="none">
    <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop stopColor="currentColor" stopOpacity=".16"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
    <path d={path+' L '+(width-2)+' '+height+' L 2 '+height+' Z'} fill={'url(#'+id+')'}/>
    <path d={path} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
}
export function Empty({text,icon,children}:{text:string;icon?:ReactNode;children?:ReactNode}){
  return <div className="empty"><div className="empty-icon">{icon||<Activity size={20}/>}</div><p>{text}</p>{children}</div>
}
export function Loading({label='Loading research data…'}:{label?:string}){
  return <div className="empty loading" role="status"><span className="spinner"/>{label}</div>
}
export function ErrorBox({error}:{error:string}){return error?<div role="alert" className="error-box"><CircleAlert size={16}/>{error}</div>:null}
export function Fields({children,className=''}:{children:ReactNode;className?:string}){return <div className={'fields '+className}>{children}</div>}
export function Field({label,children,help}:{label:string;children:ReactNode;help?:string}){
  return <label className="field"><span>{label}</span>{children}{help&&<small>{help}</small>}</label>
}
export function SymbolSelect({value,onChange,equities=false}:{value:string;onChange:(value:string)=>void;equities?:boolean}){
  const {market}=useApp()
  const options=market?.catalog.filter(x=>!equities||x.kind==='Equity')||[]
  return <select aria-label="Instrument" value={value} onChange={e=>onChange(e.target.value)}>
    {!options.some(x=>x.symbol===value)&&<option value={value}>{symbolLabel(value)||'Select an instrument'}</option>}
    {options.map(x=><option key={x.symbol} value={x.symbol}>{symbolLabel(x.symbol)} · {x.name}</option>)}</select>
}
export function ExportSelect({run}:{run:(format:string)=>Promise<void>}){
  const [open,setOpen]=useState(false)
  const {notify}=useApp()
  return <div className="popover-wrap"><button className="btn small" onClick={()=>setOpen(!open)} aria-expanded={open}><Download size={14}/> Export <ChevronDown size={12}/></button>
    {open&&<div className="pop-menu">{['csv','xlsx','pdf'].map(format=><button key={format} onClick={()=>{setOpen(false);run(format).catch(error=>notify(msg(error)))}}>{format.toUpperCase()}</button>)}</div>}</div>
}

const periods=[['1W',8],['1M',23],['3M',65],['6M',126],['1Y',252],['ALL',2500]] as const
type ViewOptions = {area:boolean;average:boolean;levels:boolean;volume:boolean}

function Chart({data,overlay,settings,points,valueFormat,compare}:{data?:Bar[];overlay?:Signal|null;settings?:ViewOptions;points?:ChartPoint[];valueFormat?:'percent'|'money';compare?:Bar[]}){
  const host=useRef<HTMLDivElement>(null)
  const [hover,setHover]=useState<Bar|null>(null)
  const {theme}=useApp()
  useEffect(()=>{
    if(!host.current||(!data?.length&&!points?.length))return
    const light=theme==='light'
    const gridColor=light?'#e5ecee':'#1b2636'
    const axis=light?'#536679':'#78899f'
    const chart=createChart(host.current,{
      autoSize:true, layout:{background:{color:'transparent'},textColor:axis,fontFamily:'IBM Plex Mono, monospace',fontSize:10,
        attributionLogo:true},
      grid:{vertLines:{color:gridColor},horzLines:{color:gridColor}},
      rightPriceScale:{borderColor:gridColor,scaleMargins:{top:.12,bottom:data?.some(row=>row.volume!==null)&&settings?.volume ? .26 : .12}},
      leftPriceScale:{visible:!!compare?.length,borderColor:gridColor},
      timeScale:{borderColor:gridColor,rightOffset:4,minBarSpacing:2,tickMarkFormatter:(time:Time)=>typeof time==='string'?new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(time)):'',},
      crosshair:{mode:CrosshairMode.Normal,vertLine:{color:'#597080',labelBackgroundColor:'#155044'},horzLine:{color:'#597080',labelBackgroundColor:'#155044'}},
      localization:{priceFormatter:(v:number)=>num(v)+(valueFormat==='percent'?'%':'')},
    })
    let onCross:((param:MouseEventParams<Time>)=>void)|undefined
    if(data?.length){
      const plotted=settings?.area?chart.addSeries(AreaSeries,{lineColor:'#38d7aa',topColor:'#32d2a94a',bottomColor:'#32d2a901',lineWidth:2,priceLineColor:'#38d7aa'}):
        chart.addSeries(CandlestickSeries,{upColor:'#31cca4',downColor:'#ef697b',borderVisible:false,wickUpColor:'#31cca4',wickDownColor:'#ef697b',priceLineColor:mark(data.at(-1)!.close-data.at(-1)!.open)==='down'?'#ef697b':'#31cca4'})
      if(settings?.area) (plotted as ReturnType<typeof chart.addSeries<"Area">>).setData(data.map(row=>({time:row.day,value:row.close})))
      else (plotted as ReturnType<typeof chart.addSeries<"Candlestick">>).setData(data.map(row=>({...row,time:row.day})))
      if(data.some(row=>row.volume!==null)&&settings?.volume){
        const volumes=chart.addSeries(HistogramSeries,{priceScaleId:'volume',priceFormat:{type:'volume'},lastValueVisible:false,priceLineVisible:false})
        chart.priceScale('volume').applyOptions({scaleMargins:{top:.79,bottom:0}})
        volumes.setData(data.filter(row=>row.volume!==null).map(row=>({time:row.day,value:row.volume!,
          color:row.close>=row.open?'#30d9aa51':'#ef697b51'})))
      }
      if(settings?.average){
        const average=chart.addSeries(LineSeries,{color:'#6596ff',lineWidth:1,lastValueVisible:false,priceLineVisible:false})
        average.setData(movingAverage(data))
      }
      if(settings?.levels&&overlay){
        const levels:[number|null,string,string][]=[[overlay.range_high,'Resistance','#7799f8'],[overlay.range_low,'Support','#7799f8'],
          [overlay.stop,'Stop','#f06a82'],[overlay.targets[1]??null,'Target 2','#46dbb0']]
        for(const [price,title,color] of levels)if(price!==null)plotted.createPriceLine({price,color,title,lineStyle:LineStyle.Dashed,lineWidth:1,axisLabelVisible:false})
      }
      if(compare?.length){
        const line=chart.addSeries(LineSeries,{color:'#b59aff',lineWidth:2,priceScaleId:'left',lastValueVisible:false,priceLineVisible:false,
          priceFormat:{type:'custom',formatter:(value:number)=>pct(value)}})
        const start=compare[0].close
        line.setData(compare.map(row=>({time:row.day,value:(row.close/start-1)*100})))
      }
      const byDay=new Map(data.map(row=>[row.day,row]))
      onCross=param=>setHover(typeof param.time==='string'?byDay.get(param.time)||null:null)
      chart.subscribeCrosshairMove(onCross)
    }else if(points?.length){
      const series=chart.addSeries(AreaSeries,{lineColor:valueFormat==='percent'?'#f37888':'#38d7aa',
        topColor:valueFormat==='percent'?'#f3788833':'#32d2a943',bottomColor:'transparent',lineWidth:2,priceLineVisible:false})
      series.setData(points.map(row=>({time:row.day,value:row.value})))
    }
    chart.timeScale().fitContent()
    return ()=>{if(onCross)chart.unsubscribeCrosshairMove(onCross);chart.remove()}
  },[data,overlay,settings,points,theme,valueFormat,compare])
  const active=hover||data?.at(-1)
  return <div className="chart-frame">{active&&<div className="chart-hover">
    {hover&&<span className="chart-hover-day">{dateLabel(active.day)}</span>}
    {[['O',active.open],['H',active.high],['L',active.low],['C',active.close]].map(([key,value])=><span key={key}>{key} <b className={mark(active.close-active.open)}>{num(value as number)}</b></span>)}
    {active.volume!==null&&<span>VOL <b>{compact(active.volume)}</b></span>}
  </div>}<div ref={host} className="chart-host" role="img" aria-label={data?'Interactive price chart':'Performance chart'}/></div>
}

export function EquityChart({points,percent=false}:{points:ChartPoint[];percent?:boolean}){
  return <div className="equity-chart"><Chart points={points} valueFormat={percent?'percent':'money'}/></div>
}

export function ChartPanel({stock,quotes,active,onSelect,comparison}:{stock:Stock|null;quotes?:Quote[];active:string;onSelect?:(s:string)=>void;comparison?:Stock|null}){
  const [period,setPeriod]=useState('3M')
  const [interval,setInterval]=useState('D')
  const [settings,setSettings]=useState<ViewOptions>({area:false,average:false,levels:false,volume:true})
  const [indicators,setIndicators]=useState(false)
  const [full,setFull]=useState(false)
  const {go}=useApp()
  useEffect(()=>{
    if(!full)return
    const handle=(e:KeyboardEvent)=>{if(e.key==='Escape')setFull(false)}
    window.addEventListener('keydown',handle)
    return ()=>window.removeEventListener('keydown',handle)
  },[full])
  const count=periods.find(([key])=>key===period)?.[1]||65
  const visible=aggregate(stock?.bars.slice(-count)||[],interval)
  const compare=comparison?aggregate(comparison.bars.filter(x=>x.day>=(visible[0]?.day||'')&&x.day<=(visible.at(-1)?.day||'')),interval):undefined
  const q=stock?.quote
  return <section className={'panel chart-panel'+(full?' chart-full':'')}>
    <div className="chart-title-row">
      <div className="chart-title-group"><span className="panel-icon"><CandlestickChart size={17}/></span><div>
        {onSelect&&quotes?<div className="chart-select"><select aria-label="Chart instrument" value={active} onChange={e=>onSelect(e.target.value)}>{quotes.map(q=><option key={q.symbol} value={q.symbol}>{symbolLabel(q.symbol)}</option>)}</select><ChevronDown size={14}/></div>:<h2>{symbolLabel(active)}</h2>}
        <p>{q?.kind==='Index'?'NSE · INDEX':'NSE · EQUITY'}</p>
      </div></div>
      <div className="chart-actions">
        <div className="popover-wrap"><button className={'btn small '+(indicators?'chosen':'')} onClick={()=>setIndicators(!indicators)} aria-expanded={indicators}><ListFilter size={14}/> <span>Indicators</span></button>
          {indicators&&<div className="pop-menu indicator-menu"><strong>Chart overlays</strong>{([['average','SMA 20'],['levels','Support, resistance & signal levels'],['volume','Volume']] as const).map(([key,label])=><label key={key}><input type="checkbox" checked={settings[key]} onChange={e=>setSettings({...settings,[key]:e.target.checked})}/>{label}</label>)}</div>}
        </div>
        <button className={'icon-btn '+(settings.area?'chosen':'')} aria-label={settings.area?'Switch to candlesticks':'Switch to area chart'} title="Chart type" onClick={()=>setSettings({...settings,area:!settings.area})}>{settings.area?<CandlestickChart size={17}/>:<ChartNoAxesCombined size={17}/>}</button>
        <button className="icon-btn" aria-label={full?'Exit full screen':'Full-screen chart'} title={full?'Exit full screen':'Full screen'} onClick={()=>setFull(!full)}>{full?<Minimize2 size={16}/>:<Expand size={16}/>}</button>
      </div>
    </div>
    <div className="chart-controls"><div className="chart-price">{q?num(q.price):'—'} {q&&<Change value={q.pct} arrow/>}</div>
      <div className="chart-time"><div className="segmented" aria-label="Chart range">{periods.map(([name])=><button key={name} className={period===name?'selected':''} onClick={()=>setPeriod(name)} aria-pressed={period===name}>{name}</button>)}</div>
        <select aria-label="Candle interval" className="interval" value={interval} onChange={e=>setInterval(e.target.value)}><option value="D">1D</option><option value="W">1W</option><option value="M">1M</option></select></div>
    </div>
    {visible.length?<Chart data={visible} settings={settings} overlay={stock?.signal} compare={compare}/>:stock?<Empty icon={<CandlestickChart size={21}/>} text="No historical candles are available for this instrument."/>:<Loading label="Loading chart…"/>}
    <div className="chart-footer"><span><span className={'dot '+(stock?.fresh?'green':'amber')}/> {stock?.mode||'Historical archive'}{q?' · '+dateLabel(q.day):''}</span>
      {comparison?.quote&&<span className="comparison-key">{symbolLabel(comparison.quote.symbol)} · % change</span>}
      {onSelect&&<button className="text-btn" onClick={()=>go(stockUrl(active))}>Stock intelligence <ArrowRight size={13}/></button>}
      {!onSelect&&stock&&<a className="text-btn" href={stock.url} target="_blank" rel="noreferrer">Data source <MoveUpRight size={13}/></a>}
    </div>
  </section>
}

export function Stat({label,value,tone=''}:{label:string;value:ReactNode;tone?:string}){
  return <div className="stat"><span>{label}</span><strong className={tone}>{value}</strong></div>
}
export function TextLink({to,children}:{to:string;children:ReactNode}){
  const {go}=useApp()
  return <a className="text-btn" href={to} onClick={e=>{if(e.ctrlKey||e.metaKey||e.shiftKey)return;e.preventDefault();go(to)}}>{children}</a>
}
export function BackLink({to='/',children='Market overview'}:{to?:string;children?:ReactNode}){
  return <TextLink to={to}><ArrowLeft size={14}/>{children}</TextLink>
}
export function Modal({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}){
  const surface=useRef<HTMLDivElement>(null)
  const titleId=useId()
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null
    const priorOverflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    const getFocusable=()=>Array.from(surface.current?.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex="0"]')||[]).filter(x=>!(x as HTMLButtonElement).disabled)
    const focus=surface.current?.querySelector<HTMLElement>('[data-focus]')||getFocusable()[0]
    focus?.focus()
    function handle(e:KeyboardEvent){
      if(e.key==='Escape'){e.preventDefault();onClose()}
      if(e.key==='Tab'){
        const items=getFocusable()
        if(items.length&&e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1)?.focus()}
        else if(items.length&&!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0]?.focus()}
      }
    }
    window.addEventListener('keydown',handle)
    return ()=>{window.removeEventListener('keydown',handle);document.body.style.overflow=priorOverflow;previous?.focus()}
  },[onClose])
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={surface}><div className="modal-head"><h2 id={titleId}>{title}</h2><button className="icon-btn" aria-label="Close dialog" onClick={onClose}><X size={19}/></button></div>{children}</div></div>
}

export function SignalDetails({signal,archive=true}:{signal:Signal;archive?:boolean}){
  return <div className="signal-detail">
    <div className="detail-top"><SignalBadge signal={signal}/><span className="meta"><CalendarDays size={13}/>{dateLabel(signal.day)} · {signal.timeframe}</span></div>
    <div className="stats-grid four"><Stat label="Consensus score" value={signal.strength+'/100'}/><Stat label="Volatility · ATR" value={signal.atr_pct==null?'—':num(signal.atr_pct)+'%'}/><Stat label="Market structure" value={signal.regime}/><Stat label="Relative volume" value={signal.rvol==null?'—':num(signal.rvol)+'×'}/></div>
    {signal.direction!==0&&<div className="stats-grid four trade-levels"><Stat label="Entry zone" value={signal.entry.map(rs).join(' – ')}/><Stat label="Stop level" value={rs(signal.stop)} tone="down"/><Stat label="Targets 1 / 2 / 3" value={signal.targets.map(rs).join(' / ')}/><Stat label="Holding period" value={signal.holding}/></div>}
    <div className="evidence">{signal.notes.map(note=><div className="evidence-row" key={note.group}><div><strong>{note.group}</strong><span>{note.strategy} · {note.weight}% weight</span></div><p>{note.text}</p><b className={mark(note.score)}>{signed(note.score,0)}</b></div>)}</div>
    <p className="note"><strong>Invalidation</strong> {signal.invalidation} {archive?'Historical research. Scores measure evidence, and are not probabilities.':'End-of-day technical research. Data freshness is shown with the chart.'}</p>
  </div>
}

export function SignalRow({quote,active=false,onClick}:{quote:Quote;active?:boolean;onClick:()=>void}){
  const signal=quote.signal
  return <button className={'signal-row'+(active?' active':'')} onClick={onClick}>
    <span className={'ticker-avatar '+(signal?.direction===-1?'bear':signal?.direction===1?'bull':'neutral')}>{quote.symbol.slice(0,2)}</span>
    <span className="signal-symbol"><strong>{quote.symbol}</strong><small>{signal?.notes[0]?.strategy||quote.sector} · Daily</small></span>
    <SignalBadge signal={signal}/><span className="score"><strong>{signal?.strength??'—'}</strong><span className="score-track"><i style={{'--score':(signal?.strength||0)+'%'} as CSSProperties}/></span></span>
  </button>
}
