import {useEffect,useState} from 'react'
import type {FormEvent} from 'react'
import {ArrowDownUp,ArrowRight,ArrowUpRight,BarChart3,Bot,ChartNoAxesCombined,Database,FlaskConical,ListFilter,Radio,Radar,Search,Send,Sparkles,TrendingUp} from 'lucide-react'
import {useApp} from './context'
import {api,compact,dateLabel,downloadReport,mark,msg,num,rs,stockUrl,symbolLabel,timeLabel,useRead} from './lib'
import {BackLink,Badge,Change,ChartPanel,Empty,ErrorBox,ExportSelect,Field,Fields,Loading,PageHead,PanelHeader,SignalBadge,SignalDetails,Spark,Stat,TextLink} from './ui'
import type {Quote,Stock} from './types'

const screeners=['All equities','Bullish consensus','Bearish consensus','Volume breakout','RSI reversal','52-week extremes','Top gainers','Top losers']
type ScannerState={preset:string;sector:string;query:string;rsi:number;volume:number;strength:number}
type Saved<T>={id:number;name:string;configuration:T}
const initialScanner:ScannerState={preset:'All equities',sector:'All sectors',query:'',rsi:100,volume:0,strength:0}

export function QuoteTable({rows,signals=false}:{rows:Quote[];signals?:boolean}){
  const {go}=useApp()
  const [sort,setSort]=useState<{key:'symbol'|'price'|'pct'|'volume'|'strength';asc:boolean}>({key:signals?'strength':'pct',asc:false})
  const key=(row:Quote)=>sort.key==='strength'?row.signal?.strength||0:row[sort.key]??0
  const sorted=[...rows].sort((a,b)=>{
    const left=key(a),right=key(b)
    return (typeof left==='string'?left.localeCompare(String(right)):Number(left)-Number(right))*(sort.asc?1:-1)
  })
  function order(field:typeof sort.key){setSort({key:field,asc:sort.key===field?!sort.asc:field==='symbol'})}
  function heading(name:string,field:typeof sort.key,align=''){return <th className={align}><button onClick={()=>order(field)} className="sort-btn">{name} <ArrowDownUp size={12}/></button></th>}
  return sorted.length?<div className="table-wrap quote-table"><table><thead><tr>
    {heading('Symbol','symbol')}<th>Sector</th>{heading('Close','price','right')}{heading('Change','pct','right')}
    {heading(signals?'Strength':'Volume',signals?'strength':'volume','right')}<th>Consensus</th><th className="right">22 sessions</th><th aria-label="Open instrument"/>
  </tr></thead><tbody>{sorted.map(q=><tr key={q.symbol}><td><button className="symbol-link" onClick={()=>go(stockUrl(q.symbol))}><span className="ticker-avatar neutral">{q.symbol.slice(0,2)}</span><span><strong>{symbolLabel(q.symbol)}</strong><small>{q.name}</small></span></button></td><td>{q.sector}</td><td className="right mono">{num(q.price)}</td>
    <td className="right"><Change value={q.pct} arrow/></td><td className="right mono">{signals?(q.signal?.strength??'—'):compact(q.volume)}</td><td><SignalBadge signal={q.signal}/></td>
    <td className="right"><Spark values={q.spark} tone={mark(q.pct)} width={68} height={22}/></td><td><button className="icon-btn subtle" aria-label={'Open '+q.symbol} onClick={()=>go(stockUrl(q.symbol))}><ArrowUpRight size={15}/></button></td></tr>)}</tbody></table></div>:
    <Empty icon={<Search size={20}/>} text="No instruments match these filters."/>
}

export function Scanner({signalPage=false}:{signalPage?:boolean}){
  const {market,session,signIn,notify}=useApp()
  const [filters,setFilters]=useState<ScannerState>(signalPage?{...initialScanner,strength:20}:initialScanner)
  const [label,setLabel]=useState('')
  const [status,setStatus]=useState('')
  const [signalTab,setSignalTab]=useState('All signals')
  const saved=useRead<Saved<ScannerState>[]>(session?.user&&!signalPage?'/rules/scanner':null)
  const {go}=useApp()
  const log=useRead<{symbol:string;day:string;created:string;mode:string;signal:Quote['signal']}[]>(signalPage&&signalTab==='Signal log'?'/signals':null)
  const forward=useRead<{symbol:string;day:string;created:string;signal:Quote['signal'];outcome:string;entry:string|null;exit:string|null;net:number|null}[]>(signalPage&&signalTab==='Forward tracking'&&session?.user?'/signals/forward':null)
  useEffect(()=>{setFilters(signalPage?{...initialScanner,strength:20}:initialScanner);setSignalTab('All signals')},[signalPage])
  const equity=market?.universe.filter(x=>x.kind==='Equity'&&x.day===market.day)||[]
  const sectors=['All sectors',...Array.from(new Set(equity.map(x=>x.sector))).sort()]
  const filtered=equity.filter(q=>{
    const signal=q.signal
    const text=(q.symbol+' '+q.name).toLowerCase()
    if(!text.includes(filters.query.toLowerCase())||(filters.sector!=='All sectors'&&q.sector!==filters.sector))return false
    if((signal?.strength||0)<filters.strength||(signal?.rsi??100)>filters.rsi||(signal?.rvol??0)<filters.volume)return false
    switch(signalPage?signalTab:filters.preset){
      case 'Bullish':case 'Bullish consensus': return signal?.direction===1
      case 'Bearish':case 'Bearish consensus': return signal?.direction===-1
      case 'Volume breakout': return !!signal&&signal.rvol!==null&&signal.rvol>=1.5&&signal.range_high!==null&&q.price>signal.range_high
      case 'RSI reversal': return !!signal&&signal.rsi!==null&&signal.rsi<=35
      case '52-week extremes': return q.price>=q.high52*.98||q.price<=q.low52*1.02
      case 'Top gainers':return q.pct>0
      case 'Top losers':return q.pct<0
      default:return true
    }
  })
  async function save(e:FormEvent){
    e.preventDefault()
    if(!session?.user){signIn();return}
    try{await api('/rules',{name:label,kind:'scanner',configuration:filters});saved.refresh();setLabel('');notify('Scanner saved.')}
    catch(error){setStatus(msg(error))}
  }
  const update=<K extends keyof ScannerState>(key:K,value:ScannerState[K])=>setFilters(prev=>({...prev,[key]:value}))
  return <main className="main"><PageHead eyebrow={signalPage?'MULTI-STRATEGY RESEARCH':'MARKET SCREENER'} title={signalPage?'Signal centre':'Stock scanner'} subtitle={signalPage?'Rank archived consensus and inspect the evidence behind each signal.':'Filter the historical NSE equity universe by price, momentum and volume.'}><Badge tone="amber">HISTORICAL EOD · {dateLabel(market?.day)}</Badge></PageHead>
    {signalPage&&<div className="tabs">{['All signals','Bullish','Bearish','Signal log','Forward tracking'].map(x=><button className={signalTab===x?'active':''} onClick={()=>setSignalTab(x)} key={x}>{x}</button>)}</div>}
    {signalTab==='Forward tracking'?<section className="panel"><PanelHeader icon={<Radar size={17}/>} title="Forward signal tracking" sub="Issued broker EOD signals and subsequent session outcomes"/>
      <ErrorBox error={forward.error}/>
      {!session?.user?<Empty text="Sign in and connect Zerodha to record forward research signals."><button className="btn" onClick={signIn}>Sign in</button></Empty>:
        forward.data?.length?<div className="table-wrap"><table><thead><tr><th>Symbol</th><th>Session</th><th>Issued</th><th>Signal</th><th>Entry</th><th>Exit</th><th>Outcome</th><th>Net return</th></tr></thead><tbody>
          {forward.data.map(row=><tr key={row.symbol+row.day+row.signal?.version}><td><TextLink to={stockUrl(row.symbol)}>{row.symbol}</TextLink></td><td>{dateLabel(row.day)}</td><td>{dateLabel(row.created)} · {timeLabel(row.created)}</td><td><SignalBadge signal={row.signal}/></td><td>{dateLabel(row.entry)}</td><td>{dateLabel(row.exit)}</td><td>{row.outcome}</td><td><Change value={row.net}/></td></tr>)}
        </tbody></table></div>:forward.data?<Empty text="No fresh broker EOD signals have been recorded."><button className="btn" onClick={()=>go('/connections')}>Data connections</button></Empty>:!forward.error&&<Loading/>}
      </section>:signalTab==='Signal log'?<section className="panel"><PanelHeader icon={<Radar size={17}/>} title="Persistent research log" sub="Archived signal criteria and creation dates"/><ErrorBox error={log.error}/>
      {log.data?<div className="table-wrap"><table><thead><tr><th>Symbol</th><th>Session</th><th>Generated</th><th>Signal</th><th>Strength</th><th>Mode</th></tr></thead><tbody>{log.data.map(row=><tr key={row.symbol+row.day}><td><TextLink to={stockUrl(row.symbol)}>{row.symbol}</TextLink></td><td>{dateLabel(row.day)}</td><td>{dateLabel(row.created)} · {timeLabel(row.created)}</td><td><SignalBadge signal={row.signal}/></td><td>{row.signal?.strength}</td><td>{row.mode}</td></tr>)}</tbody></table></div>:!log.error&&<Loading/>}</section>:<>
    <section className="panel filter-panel"><PanelHeader icon={<ListFilter size={17}/>} title={signalPage?'Rank opportunities':'Scan conditions'} sub="Daily historical session"/>
      <div className="padded"><Fields>
        {!signalPage&&<Field label="Preset"><select value={filters.preset} onChange={e=>update('preset',e.target.value)}>{screeners.map(x=><option key={x}>{x}</option>)}</select></Field>}
        <Field label="Symbol or company"><input type="search" placeholder="e.g. RELIANCE" value={filters.query} onChange={e=>update('query',e.target.value)}/></Field>
        <Field label="Sector"><select value={filters.sector} onChange={e=>update('sector',e.target.value)}>{sectors.map(x=><option key={x}>{x}</option>)}</select></Field>
        <Field label="Minimum strength"><input type="number" min="0" max="100" value={filters.strength} onChange={e=>update('strength',Number(e.target.value))}/></Field>
        {!signalPage&&<><Field label="Maximum RSI"><input type="number" min="0" max="100" value={filters.rsi} onChange={e=>update('rsi',Number(e.target.value))}/></Field>
          <Field label="Minimum relative volume"><input type="number" min="0" step=".1" value={filters.volume} onChange={e=>update('volume',Number(e.target.value))}/></Field></>}
      </Fields><ErrorBox error={status}/>
      <div className="form-actions"><button className="btn small" onClick={()=>setFilters(signalPage?{...initialScanner,strength:20}:initialScanner)}>Reset filters</button>
        {!signalPage&&<form className="inline-form" onSubmit={save}><input aria-label="Saved screen name" value={label} maxLength={80} onChange={e=>setLabel(e.target.value)} placeholder="Name this screen" required/><button className="btn primary small">Save screen</button></form>}
        {!!saved.data?.length&&<select aria-label="Load saved screen" value="" onChange={e=>{const item=saved.data?.find(x=>x.id===Number(e.target.value));if(item)setFilters(item.configuration)}}><option value="">Load saved screen</option>{saved.data.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
      </div></div></section>
    <section className="panel"><PanelHeader icon={signalPage?<Radar size={17}/>:<BarChart3 size={17}/>} title={filtered.length+' instruments'} sub="Open any row for the price chart and signal evidence">
      <ExportSelect run={format=>downloadReport(signalPage?'Signal research':'Stock scanner',format,'Daily equity prices from the selected data source',
        'Archived daily closes. Consensus strength combines EMA, RSI/MACD, Donchian and Bollinger evidence.',
        ['Session','Symbol','Sector','Close','Change %','Volume','Consensus','Strength'],
        filtered.map(q=>[q.day,q.symbol,q.sector,q.price,q.pct,q.volume,q.signal?.label??null,q.signal?.strength??null]))}/></PanelHeader>
      <QuoteTable rows={filtered} signals={signalPage}/></section></>}
  </main>
}

export function StockPage({symbol}:{symbol:string}){
  const {go,market,session,signIn,notify,refreshMarket}=useApp()
  const [tab,setTab]=useState('Overview')
  const [other,setOther]=useState('')
  const [model,setModel]=useState<Record<string,string|number>|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const stock=useRead<Stock>('/instruments/'+encodeURIComponent(symbol))
  const comparison=useRead<Stock>(other?'/instruments/'+encodeURIComponent(other):null)
  const q=stock.data?.quote
  const signal=stock.data?.signal
  useEffect(()=>{setTab('Overview');setOther('');setModel(null);setError('')},[symbol])
  async function sync(){
    if(!session?.user){signIn();return}
    setBusy(true);setError('')
    try{const data=await api<{bars:number;latest:string}>('/kite/sync/'+encodeURIComponent(symbol),{});notify('Synced '+data.bars+' bars through '+dateLabel(data.latest)+'.');stock.refresh();refreshMarket()}
    catch(error){setError(msg(error));stock.refresh()}finally{setBusy(false)}
  }
  async function evaluate(){
    setBusy(true);setError('')
    try{setModel(await api<Record<string,string|number>>('/model/'+encodeURIComponent(symbol)))}catch(err){setError(msg(err))}finally{setBusy(false)}
  }
  return <main className="main"><BackLink/><PageHead eyebrow="SECURITY INTELLIGENCE" title={symbolLabel(symbol)} subtitle={stock.data?.instrument.name||'Indian market research'}>
    {stock.data?.instrument&&<button className="btn" onClick={sync} disabled={busy}><Database size={15}/> Sync Zerodha</button>}
    <button className="btn primary" onClick={()=>go('/backtesting?symbol='+encodeURIComponent(symbol))}><FlaskConical size={15}/> Backtest</button></PageHead>
    <ErrorBox error={stock.error||error}/>
    {!stock.data&&!stock.error&&<Loading/>}
    {stock.data&&<>
      <div className="tabs">{['Overview','Technical analysis','Signal evidence','Historical data','Model lab'].map(x=><button className={tab===x?'active':''} key={x} onClick={()=>setTab(x)}>{x}</button>)}</div>
      {tab==='Overview'&&<>
        <section className="panel comparison-panel"><div><strong>Price comparison</strong><small>The comparison is rebased to its first close in the displayed period.</small></div>
          <select aria-label="Compare instrument" value={other} onChange={e=>setOther(e.target.value)}><option value="">Select an instrument</option>{market?.catalog.filter(x=>x.symbol!==symbol).map(x=><option key={x.symbol} value={x.symbol}>{symbolLabel(x.symbol)}</option>)}</select>
          <ExportSelect run={format=>downloadReport(symbol+' research',format,stock.data?.source||'', 'Daily OHLCV records as published. Corporate-action adjustments are unavailable in the archive.',
            ['Day','Open','High','Low','Close','Volume'],stock.data?.bars.map(x=>[x.day,x.open,x.high,x.low,x.close,x.volume])||[])}/></section>
        <ChartPanel stock={stock.data} active={symbol} comparison={comparison.data}/>
        {q&&<div className="stats-grid four top-gap"><Stat label="Close" value={num(q.price)}/><Stat label="Open" value={num(q.open)}/><Stat label="Session range" value={num(q.low)+' – '+num(q.high)}/><Stat label="Traded volume" value={compact(q.volume)}/></div>}
      </>}
      {tab==='Technical analysis'&&<section className="panel"><PanelHeader icon={<TrendingUp size={18}/>} title="Technical indicators" sub={stock.data.mode}/>
        {signal?<div className="padded stats-grid three">{[['RSI 14',signal.rsi],['EMA 20',signal.ema20],['EMA 50',signal.ema50],['MACD',signal.macd],['Prior range low',signal.range_low],['Prior range high',signal.range_high],['20-day momentum %',signal.momentum],['ATR %',signal.atr_pct],['Relative volume',signal.rvol]].map(([label,value])=><Stat key={label} label={String(label)} value={num(value as number|null)}/>)}</div>:<Empty text="Technical signals are suspended until sufficient, current source data is available."/>}</section>}
      {tab==='Signal evidence'&&<section className="panel"><PanelHeader icon={<Radar size={17}/>} title="Consensus evidence" sub={stock.data.mode}/>{signal?<SignalDetails signal={signal} archive={!stock.data.fresh}/>:<Empty text="Signal generation is paused for this data source."/>}</section>}
      {tab==='Historical data'&&<section className="panel"><PanelHeader icon={<Database size={17}/>} title="Daily OHLCV" sub={stock.data.source}/><div className="table-wrap"><table><thead><tr>{['Day','Open','High','Low','Close','Volume'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{stock.data.bars.slice(-100).reverse().map(row=><tr key={row.day}><td>{dateLabel(row.day)}</td>{[row.open,row.high,row.low,row.close].map((x,i)=><td className="mono" key={i}>{num(x)}</td>)}<td>{compact(row.volume)}</td></tr>)}</tbody></table></div></section>}
      {tab==='Model lab'&&<section className="panel"><PanelHeader icon={<FlaskConical size={17}/>} title="Walk-forward model" sub="Experimental next-session directional classifier">
        <button className="btn primary small" disabled={busy} onClick={evaluate}>{busy?'Evaluating…':'Evaluate model'}</button></PanelHeader>
        {model?<div className="padded"><div className="stats-grid four"><Stat label="Model" value={model.model}/><Stat label="Test accuracy" value={model.accuracy+'%'}/><Stat label="Brier score" value={model.brier}/><Stat label="Test observations" value={model.testing}/></div><p className="note">{model.method} · {String(model.source)} · {dateLabel(String(model.from))} to {dateLabel(String(model.to))}.</p></div>:<Empty text="Run a chronological, out-of-sample evaluation on available daily candles."/>}</section>}
    </>}
  </main>
}

export function NewsPage(){
  const {news}=useApp()
  const [source,setSource]=useState('All sources')
  const [text,setText]=useState('')
  const rows=news?.items.filter(x=>(source==='All sources'||x.source===source)&&x.headline.toLowerCase().includes(text.toLowerCase()))||[]
  return <main className="main"><PageHead eyebrow="OFFICIAL RELEASES" title="News terminal" subtitle="Regulatory disclosures and central bank releases from official RSS feeds.">
    <Badge tone={news?.items.length?'green':'amber'}><span className={'dot '+(news?.items.length?'green':'amber')}/>{news?.checked?'Refresh '+timeLabel(news.checked):'Connecting feeds'}</Badge></PageHead>
    <section className="panel"><PanelHeader icon={<Radio size={17}/>} title="Regulatory wire" sub="Publication metadata and links to original releases">
      <input aria-label="Search headlines" className="news-filter" placeholder="Search headlines" value={text} onChange={e=>setText(e.target.value)}/>
      <select aria-label="Feed source" value={source} onChange={e=>setSource(e.target.value)}>{['All sources','SEBI','RBI'].map(x=><option key={x}>{x}</option>)}</select></PanelHeader>
      <div className="feed-status">{Object.entries(news?.checks||{}).map(([name,state])=><Badge key={name} tone={state==='Operational'?'green':'amber'}>{name} · {state}</Badge>)}</div>
      {rows.length?<div className="article-list">{rows.map(row=><article key={row.url}><div><Badge tone="blue">{row.source}</Badge><span className="meta">{row.category} · {dateLabel(row.published)} · {timeLabel(row.published)}</span></div>
        <h3><a href={row.url} target="_blank" rel="noreferrer">{row.headline} <ArrowUpRight size={15}/></a></h3>{row.summary&&<p>{row.summary}</p>}</article>)}</div>:<Empty text="No official releases match your filters."/>}
    </section></main>
}

type ResearchAnswer={message:string;rows:Quote[];day:string|null;source:string;url:string}
export function AssistantPage(){
  const [question,setQuestion]=useState('')
  const [messages,setMessages]=useState<{question:string;answer:ResearchAnswer}[]>([])
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  async function send(text:string){
    if(text.trim().length<3||busy)return
    setBusy(true);setError('')
    try{const answer=await api<ResearchAnswer>('/assistant',{question:text.trim()});setMessages(x=>[...x,{question:text,answer}]);setQuestion('')}
    catch(error){setError(msg(error))}finally{setBusy(false)}
  }
  return <main className="main"><PageHead eyebrow="GROUNDED MARKET RESEARCH" title="Alpha AI" subtitle="Query the terminal’s technical research, archived closes and sector data."><Badge tone="purple"><Sparkles size={13}/> RULE-BASED ASSISTANT</Badge></PageHead>
    <section className="panel assistant-panel"><PanelHeader icon={<Bot size={18}/>} title="Research conversation" sub="Answers include the session and original source"/>
      <div className="assistant-body">{messages.length===0&&<Empty icon={<Sparkles size={23}/>} text="Ask about a listed company, a sector or historical momentum."/>}
        {messages.map(({question,answer},i)=><div key={i} className="conversation"><div className="question">{question}</div><div className="answer">
          <p>{answer.message}</p>{answer.rows.length>0&&<QuoteTable rows={answer.rows}/>}
          <a className="text-btn" href={answer.url} target="_blank" rel="noreferrer">{answer.source} · {dateLabel(answer.day)} <ArrowUpRight size={14}/></a></div></div>)}
        <ErrorBox error={error}/>
      </div>
      <div className="assistant-prompts">{['Compare TCS and Infosys','Which sectors outperformed?','Show strong momentum','Analyse RELIANCE'].map(text=><button key={text} className="btn small" onClick={()=>send(text)} disabled={busy}>{text} <ArrowRight size={12}/></button>)}</div>
      <form className="ask-form" onSubmit={e=>{e.preventDefault();send(question)}}><input aria-label="Research question" placeholder="Ask about a company, sector or strategy…" maxLength={1200} value={question} onChange={e=>setQuestion(e.target.value)}/><button className="btn primary" disabled={busy||question.trim().length<3}><Send size={15}/>{busy?'Searching…':'Ask Alpha'}</button></form>
    </section></main>
}
