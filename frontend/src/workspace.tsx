import {useEffect,useState} from 'react'
import type {FormEvent} from 'react'
import {ArrowUpRight,Bell,Database,Download,LockKeyhole,Plug,Plus,Shield,Trash2,Wallet} from 'lucide-react'
import {useApp} from './context'
import {api,dayOffset,todayInIndia,dateLabel,downloadReport,mark,msg,num,rs,timeLabel,useRead} from './lib'
import {Badge,Empty,ErrorBox,ExportSelect,Field,Fields,Loading,PageHead,PanelHeader,Stat,SymbolSelect} from './ui'
import type {Status} from './types'
import {KiteSettings} from './kite'

function SignedOut({text}:{text:string}){
  const {signIn}=useApp()
  return <section className="panel"><Empty icon={<LockKeyhole size={22}/>} text={text}><button className="btn primary" onClick={signIn}>Sign in</button></Empty></section>
}

export function Connections(){
  const state=useRead<Status>('/status')
  const row=state.data
  const tone=(value:string)=>value==='Operational'?'green':value==='Failed connection'?'red':value.includes('development')?'muted':'amber'
  return <main className="main"><PageHead eyebrow="TERMINAL SETTINGS" title="Data connections" subtitle="Manage authorised data access and check the implementation status of each module."/>
    <div className="workspace-grid"><KiteSettings/>
      <section className="panel"><PanelHeader icon={<Database size={17}/>} title="Historical research sources" sub="Source and session attribution"/>
        <div className="padded source-list"><div><Badge tone="amber">HISTORICAL EOD</Badge><p>Snapshot date {dateLabel(row?.archive)}. Daily equity and index observations are sourced from attributed Kaggle research archives.</p>
          <a target="_blank" rel="noreferrer" href="https://www.kaggle.com/datasets/rohanrao/nifty50-stock-market-data" className="text-btn">Equity data <ArrowUpRight size={14}/></a>
          <a target="_blank" rel="noreferrer" href="https://www.kaggle.com/datasets/debashis74017/stock-market-index-data-india-1990-2022" className="text-btn">Index data <ArrowUpRight size={14}/></a></div>
          <div><Badge tone="blue">OFFICIAL RSS</Badge><p>SEBI and RBI links are refreshed from their official feeds.</p>{Object.entries(row?.feeds||{}).map(([feed,state])=><Badge key={feed} tone={tone(state)}>{feed} · {state}</Badge>)}</div>
          <div><a href="/downloads/source" className="btn small"><Download size={15}/> Download source and documentation</a></div></div>
      </section></div>
    <ErrorBox error={state.error}/><section className="panel"><PanelHeader icon={<Shield size={17}/>} title="Implementation status" sub="Regional and licensed features are labelled by availability"/>
      {row?<div className="table-wrap"><table><thead><tr><th>Capability</th><th>Status</th></tr></thead><tbody>{row.features.map(([name,state])=><tr key={name}><td>{name}</td><td><Badge tone={tone(state)}>{state}</Badge></td></tr>)}</tbody></table></div>:<Loading/>}
    </section>
  </main>
}

type Trade={symbol:string;side:string;day:string;quantity:number;price:number;fee:number}
type Book={id:number;name:string;trades:Trade[];holdings:{symbol:string;quantity:number;cost:number;mark:number|null;value:number|null;sector:string;day:string|null}[];priced_value:number;invested:number;realised:number;unrealised:number;unpriced:number;
  risk:{symbols:string[];correlation:(number|null)[][];first:string;last:string;observations:number;value_at_risk:number;
    expected_shortfall:number;volatility:number;beta:number|null;drawdown:number;largest_weight:number}|null}
function readTransactions(text:string):Trade[]{
  const lines=text.trim().split(/\r?\n/)
  if(lines.shift()?.toLowerCase().replace(/^\uFEFF/,'').trim()!=='symbol,day,side,quantity,price,fee')throw new Error('CSV header must be symbol,day,side,quantity,price,fee.')
  return lines.filter(x=>x.trim()).map(line=>{
    const [symbol,day,side,quantity,price,fee,...extra]=line.split(',').map(x=>x.trim())
    if(extra.length||!fee||!day||!symbol||!side||!quantity||!price||[quantity,price,fee].some(x=>!Number.isFinite(Number(x))))throw new Error('CSV contains an invalid six-column transaction.')
    return {symbol,day,side,quantity:Number(quantity),price:Number(price),fee:Number(fee)}
  })
}
export function Portfolio(){
  const {session,notify,market}=useApp()
  const books=useRead<{id:number;name:string}[]>(session?.user?'/portfolios':null)
  const [active,setActive]=useState<number|null>(null)
  const book=useRead<Book>(session?.user&&active?'/portfolios/'+active:null)
  const [name,setName]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [trade,setTrade]=useState<Trade>({symbol:'RELIANCE',side:'Buy',day:'2021-04-29',quantity:1,price:2000,fee:0})
  useEffect(()=>{if(active===null&&books.data?.length)setActive(books.data[0].id)},[books.data,active])
  async function create(e:FormEvent){
    e.preventDefault();setBusy(true);setError('')
    try{const newBook=await api<{id:number}>('/portfolios',{name});setActive(newBook.id);setName('');books.refresh();notify('Portfolio created.')}
    catch(error){setError(msg(error))}finally{setBusy(false)}
  }
  async function save(trades:Trade[]){
    setBusy(true);setError('')
    try{await api('/portfolios/'+active+'/trades',trades);book.refresh();notify(trades.length+' transaction(s) recorded.')}
    catch(error){setError(msg(error))}finally{setBusy(false)}
  }
  const row=book.data
  const update=<K extends keyof Trade>(key:K,value:Trade[K])=>setTrade(old=>({...old,[key]:value}))
  const exposure=Object.entries((row?.holdings||[]).reduce<Record<string,number>>((acc,x)=>({...acc,[x.sector]:(acc[x.sector]||0)+(x.value||0)}),{})).sort((a,b)=>b[1]-a[1])
  return <main className="main"><PageHead eyebrow="PRIVATE WORKSPACE" title="Portfolio manager" subtitle="Record transactions, analyse dated marks and monitor equity exposure."/>
    {!session?.user?<SignedOut text="Sign in to create and maintain private portfolios."/>:<>
      <section className="panel"><PanelHeader title="Your portfolios" icon={<Wallet size={17}/>}/><div className="padded"><form onSubmit={create} className="inline-form"><input aria-label="Portfolio name" required maxLength={80} placeholder="New portfolio name" value={name} onChange={e=>setName(e.target.value)}/><button className="btn primary" disabled={busy}><Plus size={15}/> Create portfolio</button>
        {!!books.data?.length&&<select aria-label="Active portfolio" value={active||''} onChange={e=>setActive(Number(e.target.value))}>{books.data.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}</form></div></section>
      <ErrorBox error={error||books.error||book.error}/>
      {row&&<>
        <section className="panel"><PanelHeader title={row.name} sub={row.unpriced+' holdings awaiting a mark from a source dated after their latest trade'} icon={<Wallet size={17}/>}>
          <ExportSelect run={format=>downloadReport(row.name+' portfolio',format,'Stored user transactions; archive or broker EOD marks',
            'Weighted-average cost accounting. Unmarked holdings excluded from priced value and unrealised P&L.',
            ['Symbol','Quantity','Cost','Mark','Mark date','Value','Sector'],row.holdings.map(x=>[x.symbol,x.quantity,x.cost,x.mark,x.day,x.value,x.sector]))}/></PanelHeader>
          <div className="padded stats-grid four"><Stat label="Priced value" value={rs(row.priced_value)}/><Stat label="Invested capital" value={rs(row.invested)}/><Stat label="Unrealised P&L" value={rs(row.unrealised)} tone={mark(row.unrealised)}/><Stat label="Realised P&L" value={rs(row.realised)} tone={mark(row.realised)}/></div>
          <div className="table-wrap"><table><thead><tr>{['Holding','Shares','Cost','Mark','Mark date','Value','Sector'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{row.holdings.map(x=><tr key={x.symbol}><td>{x.symbol}</td><td>{x.quantity}</td><td>{rs(x.cost)}</td><td>{rs(x.mark)}</td><td>{dateLabel(x.day)}</td><td>{rs(x.value)}</td><td>{x.sector}</td></tr>)}</tbody></table></div>
          {!!exposure.length&&<div className="padded allocation">{exposure.map(([sector,value])=><Badge tone="blue" key={sector}>{sector} · {num(row.priced_value?value/row.priced_value*100:0)}%</Badge>)}</div>}
        </section>
        <section className="panel"><PanelHeader title="Portfolio risk" sub={row.risk?row.risk.observations+' joint daily returns through '+dateLabel(row.risk.last):'Requires at least 60 shared daily returns for priced holdings'} icon={<Shield size={17}/>}/>
          {row.risk?<><div className="padded stats-grid four"><Stat label="Daily 95% VaR" value={rs(row.risk.value_at_risk)}/><Stat label="Daily expected shortfall" value={rs(row.risk.expected_shortfall)}/>
            <Stat label="Annualised volatility" value={num(row.risk.volatility)+'%'}/><Stat label="Beta to Nifty 50" value={num(row.risk.beta)}/>
            <Stat label="Historical drawdown" value={num(row.risk.drawdown)+'%'}/><Stat label="Largest allocation" value={num(row.risk.largest_weight)+'%'}/></div>
            <details className="padded"><summary>Return correlation matrix</summary><div className="table-wrap"><table><thead><tr><th>Instrument</th>{row.risk.symbols.map(symbol=><th key={symbol}>{symbol}</th>)}</tr></thead><tbody>
              {row.risk.correlation.map((values,i)=><tr key={row.risk!.symbols[i]}><td>{row.risk!.symbols[i]}</td>{values.map((value,j)=><td key={j} className="mono">{num(value)}</td>)}</tr>)}
            </tbody></table></div></details><p className="padded note">Historical estimates apply current marked weights to common daily returns. Unpriced holdings and fees are excluded.</p></>:<Empty text="Insufficient overlapping price history for these holdings."/>}
        </section>
        <section className="panel"><PanelHeader title="Record a transaction" icon={<Plus size={17}/>}/><form className="padded" onSubmit={e=>{e.preventDefault();save([trade])}}>
          <Fields><Field label="Equity"><SymbolSelect value={trade.symbol} onChange={x=>update('symbol',x)} equities/></Field><Field label="Side"><select value={trade.side} onChange={e=>update('side',e.target.value)}><option>Buy</option><option>Sell</option></select></Field>
            <Field label="Trade date"><input type="date" required value={trade.day} onChange={e=>update('day',e.target.value)}/></Field>
            {(['quantity','price','fee'] as const).map(key=><Field key={key} label={key==='quantity'?'Quantity':key==='price'?'Price (₹)':'Fees (₹)'}><input required type="number" min={key==='fee'?0:key==='price'?.01:1} step={key==='quantity'?1:'any'} value={trade[key]} onChange={e=>update(key,Number(e.target.value))}/></Field>)}
          </Fields><p className="note">The preview archive is dated {dateLabel(market?.day)}. Newer trades require a newer closing mark.</p>
          <div className="form-actions"><button className="btn primary" disabled={busy}>Record transaction</button>
            <label className="btn file-btn">Import CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;e.target.value='';try{if(file.size>1000000)throw new Error('CSV exceeds 1 MB.');await save(readTransactions(await file.text()))}catch(error){setError(msg(error))}}}/></label></div>
          <small className="meta">CSV columns&nbsp; symbol,day,side,quantity,price,fee</small>
        </form></section>
        <section className="panel"><PanelHeader title="Transaction history" sub={row.trades.length+' recorded'}/><div className="table-wrap"><table><thead><tr>{['Date','Symbol','Side','Quantity','Price','Fees'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{row.trades.map((x,i)=><tr key={i}><td>{dateLabel(x.day)}</td><td>{x.symbol}</td><td>{x.side}</td><td>{x.quantity}</td><td>{rs(x.price)}</td><td>{rs(x.fee)}</td></tr>)}</tbody></table></div></section>
      </>}
    </>}
  </main>
}

type Order={id:number;symbol:string;side:string;quantity:number;order_type:string;status:string;fill_day:string|null;fill_price:number|null;fee:number|null}
type PaperBook={cash:number;initial_cash:number;orders:Order[];holdings:{symbol:string;quantity:number;cost:number}[];realised:number}
export function Paper(){
  const {session,notify,market}=useApp()
  const book=useRead<PaperBook>(session?.user?'/paper':null)
  const [capital,setCapital]=useState(1000000)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [order,setOrder]=useState(()=>{
    const through=market?.day||todayInIndia()
    return {symbol:'RELIANCE',side:'Buy',quantity:10,order_type:'Market',trigger:1950,after:dayOffset(through,-6),through}
  })
  const update=<K extends keyof typeof order>(key:K,value:typeof order[K])=>setOrder(old=>({...old,[key]:value}))
  async function submit(e:FormEvent){
    e.preventDefault();setBusy(true);setError('')
    try{const result=await api<{status:string;day:string|null;price:number|null}>('/paper',{...order,trigger:order.order_type==='Market'?null:order.trigger});
      notify(result.status+(result.price?' at '+rs(result.price)+' on '+dateLabel(result.day):' in the replay window')+'.')
      if(result.day)update('after',result.day);book.refresh()
    }catch(error){setError(msg(error))}finally{setBusy(false)}
  }
  return <main className="main"><PageHead eyebrow="VIRTUAL EXECUTION" title="Paper trading" subtitle="Replay market, limit and stop orders against recorded daily prices."><Badge tone="purple">PAPER · HISTORICAL REPLAY</Badge></PageHead>
    {!session?.user?<SignedOut text="Sign in to start a virtual trading account."/>:<>
      <ErrorBox error={book.error||error}/>
      {book.data?<><div className="stats-grid four"><Stat label="Virtual cash" value={rs(book.data.cash)}/><Stat label="Starting capital" value={rs(book.data.initial_cash)}/><Stat label="Realised P&L" value={rs(book.data.realised)} tone={mark(book.data.realised)}/><Stat label="Open holdings" value={book.data.holdings.length}/></div>
        <div className="workspace-grid top-gap"><section className="panel"><PanelHeader title="New replay order" sub="The simulation looks only at sessions after your decision date." icon={<Plus size={17}/>}/>
          <form className="padded" onSubmit={submit}><Fields><Field label="Equity"><SymbolSelect value={order.symbol} onChange={x=>update('symbol',x)} equities/></Field>
            <Field label="Side"><select value={order.side} onChange={e=>update('side',e.target.value)}><option>Buy</option><option>Sell</option></select></Field>
            <Field label="Quantity"><input required type="number" min="1" value={order.quantity} onChange={e=>update('quantity',Number(e.target.value))}/></Field>
            <Field label="Order type"><select value={order.order_type} onChange={e=>update('order_type',e.target.value)}>{['Market','Limit','Stop'].map(x=><option key={x}>{x}</option>)}</select></Field>
            {order.order_type!=='Market'&&<Field label="Trigger price (₹)"><input required type="number" min=".01" step=".01" value={order.trigger} onChange={e=>update('trigger',Number(e.target.value))}/></Field>}
            <Field label="Decision date"><input required type="date" value={order.after} onChange={e=>update('after',e.target.value)}/></Field>
            <Field label="Replay through"><input required type="date" value={order.through} onChange={e=>update('through',e.target.value)}/></Field></Fields>
            <div className="form-actions"><button className="btn primary" disabled={busy}>Submit virtual order</button></div></form></section>
        <section className="panel"><PanelHeader title="Virtual holdings" sub="Recorded fills and weighted-average cost" icon={<Wallet size={17}/>}/>
          {book.data.holdings.length?<div className="table-wrap"><table><thead><tr><th>Symbol</th><th>Shares</th><th>Cost</th></tr></thead><tbody>{book.data.holdings.map(x=><tr key={x.symbol}><td>{x.symbol}</td><td>{x.quantity}</td><td>{rs(x.cost)}</td></tr>)}</tbody></table></div>:<Empty text="Your first paper fill will appear here."/>}
          {!book.data.orders.length&&<form className="padded inline-form" onSubmit={async e=>{e.preventDefault();try{await api('/paper/capital',{capital});book.refresh();notify('Virtual capital updated.')}catch(error){setError(msg(error))}}}>
            <Field label="Starting capital (₹)"><input required type="number" min="1000" max="1000000000" value={capital} onChange={e=>setCapital(Number(e.target.value))}/></Field><button className="btn">Set capital</button></form>}
        </section></div>
        <section className="panel"><PanelHeader title="Order history" sub="5 bps adverse slippage, fee estimate and 1% session-volume cap"/>
          <div className="table-wrap"><table><thead><tr>{['Symbol','Side','Order','Quantity','Status','Fill date','Fill price','Fee'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{book.data.orders.map(x=><tr key={x.id}><td>{x.symbol}</td><td>{x.side}</td><td>{x.order_type}</td><td>{x.quantity}</td><td><Badge tone={x.status==='Filled'?'green':'amber'}>{x.status}</Badge></td><td>{dateLabel(x.fill_day)}</td><td>{rs(x.fill_price)}</td><td>{rs(x.fee)}</td></tr>)}</tbody></table></div>
        </section></>:!book.error&&<Loading/>}
    </>}
  </main>
}

type Alert={id:number;symbol:string;relation:string;level:number;day:string|null;price:number|null;reached:boolean}
export function Alerts(){
  const {session,notify}=useApp()
  const data=useRead<Alert[]>(session?.user?'/alerts':null)
  const [symbol,setSymbol]=useState('RELIANCE')
  const [relation,setRelation]=useState('above')
  const [level,setLevel]=useState(2000)
  const [error,setError]=useState('')
  async function write(e:FormEvent){
    e.preventDefault();setError('')
    try{await api('/alerts',{symbol,relation,level});data.refresh();notify('Alert rule saved.')}
    catch(error){setError(msg(error))}
  }
  return <main className="main"><PageHead eyebrow="WORKSPACE NOTIFICATIONS" title="Price alerts" subtitle="Check saved thresholds against the latest available dated closing price."/>
    {!session?.user?<SignedOut text="Sign in to create your own price alerts."/>:<>
    <section className="panel"><PanelHeader icon={<Bell size={17}/>} title="New price threshold"/><form className="padded" onSubmit={write}><Fields>
      <Field label="Instrument"><SymbolSelect onChange={setSymbol} value={symbol}/></Field>
      <Field label="Condition"><select value={relation} onChange={e=>setRelation(e.target.value)}><option value="above">At or above</option><option value="below">At or below</option></select></Field>
      <Field label="Threshold"><input type="number" required min=".01" step=".01" value={level} onChange={e=>setLevel(Number(e.target.value))}/></Field>
    </Fields><div className="form-actions"><button className="btn primary"><Plus size={15}/> Create alert</button><button type="button" className="btn" onClick={data.refresh}>Recheck thresholds</button></div></form></section>
    <ErrorBox error={error||data.error}/>
    <section className="panel"><PanelHeader title="Saved thresholds" sub="Evaluation uses source closes. Push delivery is unavailable."/>
      {!data.data?.length?<Empty text="No saved thresholds."/>:<div className="table-wrap"><table><thead><tr>{['Symbol','Threshold','Close','Session','Status','Action'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{data.data.map(x=><tr key={x.id}><td>{x.symbol}</td><td>{x.relation} {num(x.level)}</td><td>{num(x.price)}</td><td>{dateLabel(x.day)}</td><td><Badge tone={x.reached?'green':'muted'}>{x.reached?'Condition met':'Waiting'}</Badge></td><td><button className="icon-btn" aria-label={'Remove '+x.symbol+' alert'} onClick={async()=>{try{await api('/alerts/'+x.id,undefined,'DELETE');data.refresh()}catch(error){setError(msg(error))}}}><Trash2 size={14}/></button></td></tr>)}</tbody></table></div>}
    </section></>}
  </main>
}
