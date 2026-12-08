import {useState} from 'react'
import type {CSSProperties} from 'react'
import {Activity, ArrowRight, ArrowUpRight, BarChart3, ChartNoAxesCombined, CircleDot, Database, Flame, Gauge, Grid2X2, Layers3, Radio, Radar, Settings2, Sparkles, TrendingUp} from 'lucide-react'
import {useApp} from './context'
import {compact,dateLabel,mark,num,pct,signed,stockUrl,symbolLabel,useRead} from './lib'
import {Badge,Change,ChartPanel,Empty,ErrorBox,Loading,Modal,PageHead,PanelHeader,SignalDetails,SignalRow,Spark,TextLink} from './ui'
import type {Market,Quote,Stock} from './types'

const indexIcons=[ChartNoAxesCombined,BarChart3,Layers3,Gauge]
const indexSub:Record<string,string>={NIFTY50:'Benchmark index',BANKNIFTY:'Banking index',NIFTYIT:'Technology index',INDIAVIX:'Volatility index'}

function MarketCard({quote,index,onSelect,active}:{quote:Quote;index:number;onSelect:()=>void;active:boolean}){
  const Icon=indexIcons[index%indexIcons.length]
  return <button className={'panel market-card '+(active?'current':'')} onClick={onSelect} aria-pressed={active}>
    <div className="market-card-top"><span className={'index-icon index-tone-'+index}><Icon size={17}/></span><span><strong>{symbolLabel(quote.symbol)}</strong><small>{indexSub[quote.symbol]||quote.sector}</small></span><ArrowUpRight size={15} className="card-arrow"/></div>
    <div className="market-card-value"><strong>{num(quote.price)}</strong><Spark values={quote.spark} tone={mark(quote.pct)}/></div>
    <div className="market-change"><Change value={quote.pct} arrow/><span className="plain-change">{signed(quote.change)} pts</span></div>
  </button>
}

function Breadth({market}:{market:Market}){
  const b=market.breadth
  const all=b.advances+b.declines+b.flat
  const ratio=all?Math.round(b.advances/all*100):0
  return <section className="panel breadth"><PanelHeader icon={<Activity size={17}/>} title="Market breadth" sub="Archived equity universe"><Badge tone="muted">{all} STOCKS</Badge></PanelHeader>
    <div className="breadth-body"><div className="breadth-label"><div><strong>{ratio}<small>%</small></strong><span> advancing</span></div><Badge tone={ratio>55?'green':ratio<45?'red':'amber'}>{ratio>55?'Positive':ratio<45?'Negative':'Mixed'}</Badge></div>
      <div className="breadth-track">{[[b.advances,'green'],[b.declines,'red'],[b.flat,'neutral']].filter(([count])=>count).map(([count,tone])=><div className={String(tone)} key={tone} style={{flex:Number(count)}}/>)}</div>
      <div className="breadth-legend">{[[b.advances,'Advances','green'],[b.declines,'Declines','red'],[b.flat,'Unchanged','neutral']].map(([count,name,tone])=><div key={name}><span><i className={'dot '+tone}/>{name}</span><strong>{count}</strong></div>)}</div>
    </div>
  </section>
}
function Sectors({quotes}:{quotes:Quote[]}){
  const {go}=useApp()
  const sorted=[...quotes].sort((a,b)=>Math.abs(b.pct)-Math.abs(a.pct))
  const max=Math.max(...sorted.map(q=>Math.abs(q.pct)),1)
  return <section className="panel sectors"><PanelHeader icon={<Layers3 size={17}/>} title="Sector performance" sub="Change from prior close"><Badge tone="blue">NSE</Badge></PanelHeader>
    <div className="sector-list">{sorted.slice(0,5).map(q=><button key={q.symbol} onClick={()=>go(stockUrl(q.symbol))}><span>{q.sector}</span><i className="sector-track"><b className={mark(q.pct)} style={{'--bar':Math.max(4,Math.abs(q.pct)/max*100)+'%'} as CSSProperties}/></i><Change value={q.pct}/></button>)}</div>
  </section>
}
export function Heatmap({market}:{market:Market}){
  const {go}=useApp()
  const [style,setStyle]=useState('All stocks')
  const groups=Array.from(new Set(market.universe.filter(x=>x.kind==='Equity').map(x=>x.sector))).sort()
  const results=market.universe.filter(x=>x.kind==='Equity'&&(style==='All stocks'||x.sector===style)).sort((a,b)=>(b.volume||0)-(a.volume||0))
  return <section className="panel heatmap"><PanelHeader icon={<Grid2X2 size={17}/>} title="Equity heatmap" sub="Prior-close change · ordered by traded volume">
    <select aria-label="Heatmap sector" value={style} onChange={e=>setStyle(e.target.value)}>{['All stocks',...groups].map(x=><option key={x}>{x}</option>)}</select></PanelHeader><div className="heat-grid">
    {results.map(q=><button key={q.symbol} className={'heat-tile '+mark(q.pct)} title={q.name+' · '+pct(q.pct)} onClick={()=>go(stockUrl(q.symbol))} style={{'--intensity':Math.min(.42,.09+Math.abs(q.pct)*.045)} as CSSProperties}><strong>{q.symbol}</strong><span>{pct(q.pct)}</span></button>)}</div>
  </section>
}

function Movers({market}:{market:Market}){
  const {go}=useApp()
  const [tab,setTab]=useState('Gainers')
  const equity=market.universe.filter(x=>x.kind==='Equity'&&x.day===market.day)
  const rows=equity.filter(x=>tab==='Gainers'?x.pct>0:tab==='Losers'?x.pct<0:true).sort((x,y)=>tab==='Volume'?(y.volume||0)-(x.volume||0):tab==='Gainers'?y.pct-x.pct:x.pct-y.pct).slice(0,7)
  return <section className="panel movers"><PanelHeader icon={<Flame size={17}/>} title="Market movers" sub="Historical session leaders"><TextLink to="/scanner">Scanner <ArrowRight size={13}/></TextLink></PanelHeader>
    <div className="mover-tabs segmented">{['Gainers','Losers','Volume'].map(x=><button key={x} onClick={()=>setTab(x)} className={x===tab?'selected':''}>{x}</button>)}</div>
    <div className="table-wrap"><table><thead><tr><th>Symbol</th><th className="right">Price</th><th className="right">{tab==='Volume'?'Volume':'Change'}</th></tr></thead><tbody>{rows.map(q=><tr key={q.symbol}><td><button className="table-link" onClick={()=>go(stockUrl(q.symbol))}>{q.symbol}</button></td><td className="right mono">{num(q.price)}</td><td className="right">{tab==='Volume'?compact(q.volume):<Change value={q.pct}/>}</td></tr>)}</tbody></table></div>
  </section>
}

export function Dashboard(){
  const {market:overviewMarket,marketError,go,news,session}=useApp()
  const [view,setView]=useState<'archive'|'broker'|null>(null)
  const mode=view||overviewMarket?.data_mode||'archive'
  const alternative=!!view&&view!==overviewMarket?.data_mode
  const additional=useRead<Market>(alternative?'/market?mode='+view:null)
  const market=alternative?additional.data:overviewMarket
  const [active,setActive]=useState('NIFTY50')
  const [detail,setDetail]=useState<Quote|null>(null)
  const selected=market?.universe.some(q=>q.symbol===active)?active:market?.featured[0]?.symbol||active
  const stock=useRead<Stock>(market?.featured.length?'/instruments/'+encodeURIComponent(selected)+'?mode='+mode:null)
  const chartQuotes=market?[...market.featured,...market.universe.filter(q=>!market.featured.some(x=>x.symbol===q.symbol)&&q.kind==='Equity')]:[]
  const archiveView=mode==='archive'
  const lead=market?.radar.find(x=>x.signal?.direction!==0)
  const overview=market?.featured.find(x=>x.symbol==='NIFTY50')
  const marketState=overview?.signal?.regime||'Unavailable'
  return <main className="main dashboard">
    <PageHead eyebrow="MARKET INTELLIGENCE" title="Market overview" subtitle="Indian equities, technical signals and market structure in one terminal.">
      <div className="snapshot"><span className="dot amber"/><div><strong>{archiveView?'Historical EOD':market?.status||'Broker EOD'}</strong><small>{dateLabel(market?.day)} · {archiveView?'NSE snapshot':'Broker data'}</small></div></div>
      {session?.user&&<select aria-label="Dashboard data view" value={mode} onChange={e=>setView(e.target.value as 'archive'|'broker')}><option value="archive">Archive</option><option value="broker">Broker EOD</option></select>}
      <button className="btn primary" onClick={()=>go('/live')}><Radio size={15}/> Live market</button>
      <button className="btn" onClick={()=>go('/connections')}><Settings2 size={15}/> Data connections</button>
    </PageHead>
    <ErrorBox error={marketError||additional.error}/>
    {!market&&!marketError&&!additional.error?<Loading/>:market&&!market.featured.length?<Empty text={archiveView?'Load a historical archive to explore the terminal.':'Connect Zerodha and sync daily candles to populate your market overview.'}><button className="btn" onClick={()=>go('/connections')}>Data connections</button></Empty>:null}
    {!!market?.featured.length&&<>
      <section className="market-cards" aria-label={market.featured.every(q=>q.kind==='Index')?'Market indices':'Featured instruments'}>{market.featured.map((q,i)=><MarketCard key={q.symbol} quote={q} index={i} active={selected===q.symbol} onSelect={()=>setActive(q.symbol)}/>)}</section>
      <div className="dashboard-grid">
        <div><ErrorBox error={stock.error}/><ChartPanel stock={stock.data} quotes={chartQuotes} active={selected} onSelect={setActive}/></div>
        <section className="panel radar">
          <PanelHeader icon={<Radar size={18}/>} title="Signal radar" sub="Multi-strategy consensus"><Badge tone="purple"><Sparkles size={11}/> RESEARCH</Badge></PanelHeader>
          <div className="radar-context"><span><i className="dot amber"/> {archiveView?'Historical signals':'Synced EOD research'}</span><span>STRENGTH</span></div>
          <div className="radar-list">{!market.radar.length&&<Empty text="No fresh technical signals for this data view."/>}{market.radar.slice(0,5).map(q=><SignalRow key={q.symbol} quote={q} onClick={()=>setDetail(q)}/>)}</div>
          <div className="radar-footer"><TextLink to="/signals">Explore signal centre <ArrowRight size={14}/></TextLink></div>
        </section>
      </div>
      <div className="analytics-grid">
        <Breadth market={market}/>
        {!!market.sectors.length&&<Sectors quotes={market.sectors}/>}
        {overview&&<section className="panel outlook">
          <PanelHeader icon={<Sparkles size={17}/>} title="Market outlook" sub="Rule-based regime assessment"/>
          <div className="outlook-body"><Badge tone={marketState.includes('Bearish')?'red':marketState.includes('Bullish')?'green':'amber'}><CircleDot size={12}/> {marketState}</Badge>
            <p>Nifty 50 closed <b className={mark(overview.pct)}>{pct(overview.pct)}</b> versus the prior session. {lead?.signal&&<>The strongest directional reading in this snapshot was <b>{lead.symbol}</b> ({lead.signal.strength}/100).</>}</p>
            <TextLink to="/assistant">Ask Alpha AI <ArrowRight size={13}/></TextLink></div>
        </section>}
      </div>
      <div className="dashboard-grid lower"><Heatmap market={market}/><Movers market={market}/></div>
      <section className="panel news-preview"><PanelHeader icon={<Radio size={17}/>} title="Regulatory wire" sub="Official RBI and SEBI releases"><TextLink to="/news">News terminal <ArrowRight size={13}/></TextLink></PanelHeader>
        {news?.items.length?<div className="news-preview-list">{news.items.slice(0,3).map(item=><a key={item.url} href={item.url} target="_blank" rel="noreferrer"><Badge tone="blue">{item.source}</Badge><strong>{item.headline}</strong><span>{dateLabel(item.published)} <ArrowUpRight size={13}/></span></a>)}</div>:<Empty text="Waiting for the official feeds."/>}</section>
    </>}
    {detail&&detail.signal&&<Modal title={detail.symbol+' · Signal research'} onClose={()=>setDetail(null)}><SignalDetails signal={detail.signal} archive={archiveView}/><div className="modal-foot"><button className="btn primary" onClick={()=>{go(stockUrl(detail.symbol));setDetail(null)}}>Open stock intelligence <ArrowRight size={15}/></button></div></Modal>}
  </main>
}
