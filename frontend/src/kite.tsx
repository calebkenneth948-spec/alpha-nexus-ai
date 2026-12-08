import {useEffect,useMemo,useRef,useState} from 'react'
import type {FormEvent} from 'react'
import {CandlestickSeries,createChart} from 'lightweight-charts'
import type {IChartApi,ISeriesApi,UTCTimestamp} from 'lightweight-charts'
import {Activity,ArrowRight,ArrowUpRight,CandlestickChart,CircleDot,Copy,KeyRound,Link2,Radio,RefreshCw} from 'lucide-react'
import {useApp} from './context'
import {api,dateLabel,msg,num,pct,symbolLabel,timeLabel,useRead} from './lib'
import {Badge,Empty,ErrorBox,Field,Fields,PageHead,PanelHeader,SymbolSelect,TextLink} from './ui'

type KiteStatus={configured:boolean;connected:boolean;expires:number|null;vault:boolean;watchlist:string[];redirect_path:string}
type KiteQuote={symbol:string;price:number;pct:number|null;exchange_time:number;trade_time:number|null;volume:number|null;bid:number|null;ask:number|null}
type Minute={time:number;open:number;high:number;low:number;close:number;volume?:number}
const defaultWatch=['NIFTY50','BANKNIFTY','RELIANCE','HDFCBANK','INFY','TCS','ICICIBANK','SBIN']
const stamp=(epoch:number|null|undefined)=>epoch?new Date(epoch*1000).toISOString():null
const formatTime=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const localSession=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})

export function KiteSettings(){
  const {session,signIn,notify,refreshMarket}=useApp()
  const kite=useRead<KiteStatus>('/kite/status'+(session?.user?'?view=private':''))
  const [key,setKey]=useState('')
  const [secret,setSecret]=useState('')
  const [symbol,setSymbol]=useState('NIFTY50')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [revealSettings,setRevealSettings]=useState(false)
  const [copied,setCopied]=useState(false)
  const flag=new URLSearchParams(location.search).get('kite')
  const callback=location.origin+(kite.data?.redirect_path||'/api/kite/callback')
  async function work(action:()=>Promise<void>){
    if(!session?.user){signIn();return}
    setBusy(true);setError('')
    try{await action()}catch(err){setError(msg(err))}finally{setBusy(false)}
  }
  function save(e:FormEvent){e.preventDefault();void work(async()=>{
    await api('/kite/settings',{key:key.trim(),secret:secret.trim()})
    setKey('');setSecret('');setRevealSettings(false);kite.refresh()
    notify('Kite Connect app settings saved.')
  })}
  async function begin(){
    const redirect=await api<{url:string}>('/kite/login',{})
    window.location.assign(redirect.url)
  }
  return <section className="panel">
    <PanelHeader icon={<Link2 size={18}/>} title="Zerodha Kite Connect" sub="Live NSE quotes, minute charts and daily research">
      <Badge tone={kite.data?.connected?'green':'amber'}>{kite.data?.connected?'Connected':kite.data?.configured?'Sign-in required':'Setup required'}</Badge>
    </PanelHeader>
    <div className="padded">
      {flag==='connected'&&kite.data?.connected&&<p className="note up">Zerodha authorisation succeeded. Open Live market to start the quote stream.</p>}
      <ErrorBox error={error||kite.error||(flag==='login-failed'?'Kite sign-in did not complete. Check the redirect URL and try Connect Zerodha again.':'')}/>
      <p className="note">Add this exact redirect URL to your Kite Connect app. A Kite Connect subscription with market data is required for live quotes and candles.</p>
      <div className="kite-copy">
        <input aria-label="Kite Connect redirect URL" readOnly value={callback} onFocus={event=>event.currentTarget.select()}/>
        <button type="button" className="btn" onClick={async()=>{try{await navigator.clipboard.writeText(callback);setCopied(true)}catch{setError('Select and copy the redirect URL from the field.')}}}><Copy size={14}/> {copied?'Copied':'Copy'}</button>
      </div>
      <div className="form-actions">
        <a className="text-btn" href="https://developers.kite.trade/" target="_blank" rel="noreferrer">Kite developer console <ArrowUpRight size={14}/></a>
        {!session?.user&&<button className="btn primary small" onClick={signIn}>Sign in to Alpha Nexus</button>}
      </div>
      {session?.user&&<>
        {kite.data&&!kite.data.vault&&<ErrorBox error="The preview needs a server credential key before you can connect."/>}
        {(!kite.data?.configured||revealSettings)&&<form className="sync-form" onSubmit={save}>
          <Fields><Field label="Kite API key"><input required minLength={6} maxLength={120} autoComplete="off" spellCheck={false} value={key} onChange={e=>setKey(e.target.value)}/></Field>
            <Field label="Kite API secret"><input type="password" required minLength={8} maxLength={256} autoComplete="new-password" value={secret} onChange={e=>setSecret(e.target.value)}/></Field></Fields>
          <div className="form-actions"><button className="btn primary" disabled={busy||!kite.data?.vault}><KeyRound size={15}/> Save Kite app settings</button></div>
        </form>}
        {kite.data?.configured&&<>
          <div className="form-actions">
            <button className="btn primary" disabled={busy} onClick={()=>void work(begin)}>{kite.data.connected?'Reconnect Zerodha':'Connect Zerodha'} <ArrowUpRight size={14}/></button>
            <button className="btn" onClick={()=>setRevealSettings(!revealSettings)}>{revealSettings?'Hide settings':'Change API settings'}</button>
            <button className="btn danger" disabled={busy} onClick={()=>void work(async()=>{
              await api('/kite/settings',undefined,'DELETE');kite.refresh();refreshMarket();notify('Zerodha connection cleared.')
            })}>Disconnect</button>
          </div>
          {kite.data.connected&&<><p className="note">Session expires {dateLabel(stamp(kite.data.expires))} at {timeLabel(stamp(kite.data.expires))}. <TextLink to="/live">Open Live market</TextLink></p>
            <div className="sync-form">
              <Field label="Instrument for daily research"><SymbolSelect value={symbol} onChange={setSymbol}/></Field>
              <div className="form-actions"><button className="btn" disabled={busy} onClick={()=>void work(async()=>{
                const result=await api<{bars:number;latest:string}>('/kite/sync/'+encodeURIComponent(symbol),{})
                refreshMarket()
                notify('Synced '+result.bars+' daily candles through '+dateLabel(result.latest)+'.')
              })}><RefreshCw size={14}/> Sync daily candles</button></div>
            </div>
          </>}
        </>}
      </>}
    </div>
  </section>
}

function MinuteChart({bars,selected}:{bars:Minute[];selected:string}){
  const {theme}=useApp()
  const host=useRef<HTMLDivElement>(null)
  const chart=useRef<IChartApi|null>(null)
  const candles=useRef<ISeriesApi<'Candlestick'>|null>(null)
  const painted=useRef<Minute[]>([])
  useEffect(()=>{
    if(!host.current)return
    const light=theme==='light'
    const current=createChart(host.current,{
      autoSize:true,
      layout:{background:{color:'transparent'},textColor:light?'#526579':'#8597ad',attributionLogo:true},
      grid:{vertLines:{color:light?'#e4ecf0':'#1b2636'},horzLines:{color:light?'#e4ecf0':'#1b2636'}},
      timeScale:{timeVisible:true,secondsVisible:false,tickMarkFormatter:(time:unknown)=>typeof time==='number'?formatTime.format(time*1000):null},
      localization:{timeFormatter:(time:unknown)=>typeof time==='number'?new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(time*1000):String(time)},
    })
    chart.current=current
    candles.current=current.addSeries(CandlestickSeries,{
      upColor:'#31cca4',downColor:'#ef697b',borderVisible:false,wickUpColor:'#31cca4',wickDownColor:'#ef697b',
    })
    painted.current=[]
    return ()=>{current.remove();chart.current=null;candles.current=null;painted.current=[]}
  },[theme,selected])
  useEffect(()=>{
    const existing=painted.current
    const target=candles.current
    if(!target||!bars.length)return
    const hasNewLast=existing.length&&bars.length===existing.length+1
    const sameSpan=existing.length&&bars.length===existing.length
    const unchanged=existing.length>0&&bars[0].time===existing[0].time&&existing.at(-1)!.time<=bars.at(-1)!.time&&
      (sameSpan||hasNewLast)&&existing.slice(0,-1).every((bar,i)=>bar===bars[i])
    if(unchanged){
      if(hasNewLast)target.update({...bars.at(-2)!,time:bars.at(-2)!.time as UTCTimestamp})
      target.update({...bars.at(-1)!,time:bars.at(-1)!.time as UTCTimestamp})
    }else{
      target.setData(bars.map(bar=>({...bar,time:bar.time as UTCTimestamp})))
      if(!existing.length)chart.current?.timeScale().setVisibleLogicalRange({from:Math.max(0,bars.length-118),to:bars.length+1})
    }
    painted.current=bars
  },[bars,theme,selected])
  return <div className="kite-chart" ref={host} role="img" aria-label={symbolLabel(selected)+' one-minute price chart'}/>
}

function addMinute(series:Record<string,Minute[]>,quote:KiteQuote){
  const timestamp=quote.trade_time??quote.exchange_time
  const parts=Object.fromEntries(localSession.formatToParts(timestamp*1000).map(part=>[part.type,part.value]))
  const session=parts.hour+':'+parts.minute
  if(session<'09:15'||session>='15:30')return
  const t=Math.floor(timestamp/60)*60
  const candles=series[quote.symbol]||[]
  const previous=candles.at(-1)
  if(previous&&previous.time>t)return
  if(previous?.time===t){
    if(quote.price===previous.close)return
    series[quote.symbol]=[...candles.slice(0,-1),{...previous,high:Math.max(previous.high,quote.price),low:Math.min(previous.low,quote.price),close:quote.price}]
  }else{
    series[quote.symbol]=[...candles.slice(-419),{time:t,open:quote.price,high:quote.price,low:quote.price,close:quote.price}]
  }
}

export function LiveMarket(){
  const {market,session,signIn}=useApp()
  const kite=useRead<KiteStatus>('/kite/status'+(session?.user?'?view=private':''))
  const [symbol,setSymbol]=useState('NIFTY50')
  const [quotes,setQuotes]=useState<Record<string,KiteQuote>>({})
  const [series,setSeries]=useState<Record<string,Minute[]>>({})
  const buffered=useRef<Record<string,Minute[]>>({})
  const [state,setState]=useState('Waiting for Zerodha')
  const [fail,setFail]=useState('')
  const [retry,setRetry]=useState(0)
  const [clock,setClock]=useState(Math.floor(Date.now()/1000))
  const [mapped,setMapped]=useState<string[]>([])
  const connected=!!session?.user&&!!kite.data?.connected
  const watch=useMemo(()=>[...new Set([...defaultWatch,symbol])].sort().join(','),[symbol])
  const historical=useRead<{bars:Minute[];symbol:string}>(connected?'/kite/intraday/'+encodeURIComponent(symbol):null)
  useEffect(()=>{
    if(!connected)return
    const timer=setInterval(()=>setClock(Math.floor(Date.now()/1000)),8000)
    return ()=>clearInterval(timer)
  },[connected])
  useEffect(()=>{
    if(!connected)return
    let open=true
    let quoteQueue:Record<string,KiteQuote>={}
    let publish:number|undefined
    setState('Connecting');setFail('')
    const proto=location.protocol==='https:'?'wss':'ws'
    const socket=new WebSocket(proto+'://'+location.host+'/api/kite/stream?symbols='+encodeURIComponent(watch))
    socket.onmessage=event=>{
      let eventData
      try{eventData=JSON.parse(event.data)}catch{return}
      if(eventData.type==='connected'){setState('Connected');setMapped(eventData.symbols);return}
      if(eventData.type==='error'){setFail(eventData.message);setState('Disconnected');return}
      if(eventData.type!=='ticks'||!Array.isArray(eventData.quotes))return
      for(const quote of eventData.quotes as KiteQuote[]){quoteQueue[quote.symbol]=quote;addMinute(buffered.current,quote)}
      if(!publish)publish=window.setTimeout(()=>{
        const received=quoteQueue
        quoteQueue={}
        publish=undefined
        setQuotes(old=>({...old,...received}))
        setSeries({...buffered.current})
        setClock(Math.floor(Date.now()/1000))
      },250)
    }
    socket.onclose=event=>{if(open){setState('Disconnected');if(!event.wasClean)setFail(prev=>prev||'The quote stream closed. Refresh your connection and retry.')} }
    socket.onerror=()=>{if(open)setState('Disconnected')}
    return ()=>{open=false;if(publish)window.clearTimeout(publish);socket.close()}
  },[connected,watch,retry])
  const mark=quotes[symbol]
  const recentlyQuoted=clock-(mark?.exchange_time??0)<=120
  const rows=useMemo(()=>{
    const bars=historical.data?.symbol===symbol?historical.data.bars:[]
    const last=bars.at(-1)?.time??0
    const newer=(series[symbol]||[]).filter(bar=>bar.time>last)
    return [...bars,...newer]
  },[historical.data,series,symbol])
  return <main className="main">
    <PageHead eyebrow="ZERODHA KITE CONNECT" title="Live market" subtitle="NSE watchlist quotes and one-minute candles from your Kite Connect session.">
      <Badge tone={state==='Connected'&&recentlyQuoted?'green':'amber'}><CircleDot size={12}/> {connected?state==='Connected'?(recentlyQuoted?'Live ticks':'Awaiting recent quote'):state:'Zerodha connection required'}</Badge>
      {market?.data_mode==='archive'&&market.day&&<TextLink to="/">Historical overview <ArrowRight size={14}/></TextLink>}
    </PageHead>
    {!session?.user?<section className="panel"><Empty icon={<Radio size={20}/>} text="Sign in to Alpha Nexus to view your private Zerodha feed."><button className="btn primary" onClick={signIn}>Sign in</button></Empty></section>:
      !connected?<section className="panel"><Empty icon={<Radio size={20}/>} text="Connect your Kite Connect app to load prices and charts."><TextLink to="/connections">Open data connections</TextLink></Empty></section>:<>
      <ErrorBox error={fail||historical.error}/>
      <div className="dashboard-grid">
        <section className="panel">
          <PanelHeader title={symbolLabel(symbol)} sub="ZERODHA · 1-MINUTE CANDLES" icon={<CandlestickChart size={17}/>}>
            <SymbolSelect value={symbol} onChange={setSymbol}/>
            <button className="btn small" onClick={()=>{setRetry(value=>value+1);historical.refresh()}} aria-label="Retry Zerodha streaming connection"><RefreshCw size={14}/> Retry</button>
          </PanelHeader>
          <div className="kite-quote">
            <strong>{num(mark?.price)}</strong>
            {mark&&<span className={mark.pct!=null&&mark.pct<0?'down':'up'}>{pct(mark.pct)}</span>}
            <span className="meta">{mark?'Exchange time '+dateLabel(stamp(mark.exchange_time))+' · '+timeLabel(stamp(mark.exchange_time)):'Waiting for a Zerodha quote'}</span>
          </div>
          {rows.length?<MinuteChart bars={rows} selected={symbol}/>:<Empty text="Waiting for completed minute candles from Zerodha."/>}
          <div className="chart-footer"><span><Activity size={13}/> Zerodha Kite Connect</span><span>{state==='Connected'&&recentlyQuoted?'Latest candle may be partial':'Historical or last received prices'}</span></div>
        </section>
        <section className="panel">
          <PanelHeader title="NSE watchlist" sub="Click an instrument to chart it" icon={<Radio size={17}/>}/>
          <div className="table-wrap"><table><thead><tr><th>Instrument</th><th className="right">Last</th><th className="right">Change</th><th>Time (IST)</th></tr></thead><tbody>
            {[...new Set([...defaultWatch,symbol])].map(item=>{
              const tick=quotes[item]
              const fresh=clock-(tick?.exchange_time??0)<=120&&state==='Connected'
              return <tr key={item}><td><button className={'table-link '+(item===symbol?'up':'')} onClick={()=>setSymbol(item)}>{symbolLabel(item)}</button></td><td className="right mono">{num(tick?.price)}</td>
                <td className={'right mono '+(tick?.pct==null?'muted':tick.pct<0?'down':'up')}>{pct(tick?.pct)}</td><td className="mono" title={fresh?'Recent exchange quote':'No recent exchange quote'}>{tick?<><span className={'dot '+(fresh?'green':'amber')}/> {formatTime.format(tick.exchange_time*1000)}</>:mapped.length&&!mapped.includes(item)?'Unmapped':'—'}</td></tr>
            })}
          </tbody></table></div>
          <div className="padded"><div className="stats-grid two">
            <div className="stat"><span>Best bid</span><strong>{num(mark?.bid)}</strong></div>
            <div className="stat"><span>Best ask</span><strong>{num(mark?.ask)}</strong></div>
          </div><p className="note">Quote status uses the exchange timestamp. Last received prices remain dated during quiet or closed sessions.</p></div>
        </section>
      </div>
    </>}
  </main>
}
