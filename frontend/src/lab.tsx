import {useState} from 'react'
import type {FormEvent} from 'react'
import {Activity,FlaskConical,Gauge,GitBranch,Layers3,Play,Plus,Shield,Trash2} from 'lucide-react'
import {useApp} from './context'
import {api,dayOffset,todayInIndia,dateLabel,downloadReport,mark,msg,num,pct,rs,useRead} from './lib'
import {Badge,Empty,EquityChart,ErrorBox,ExportSelect,Field,Fields,PageHead,PanelHeader,Stat,SymbolSelect} from './ui'
import type {Rule,TestConfig,TestReport} from './types'

const strategies=['EMA crossover','RSI reversal','Donchian breakout','Bollinger reversion','Consensus']
const metrics=['rsi','close','ema20','ema50','ema200','macd','macd_signal','rvol','momentum']
const blankRule:Rule={metric:'rsi',operator:'crosses above',value:40,reference:null,negate:false}
const initial:TestConfig={symbol:'RELIANCE',strategy:'EMA crossover',start:'2018-01-01',end:'2021-04-30',
  capital:100000,risk:1,stop:3,target:6,brokerage:3,slippage:5,stt:10,exchange:.297,gst:18,stamp:1.5,fee_effective:'2024-10-01',combine:'AND',conditions:[blankRule]}
type SavedStrategy={id:number;name:string;configuration:TestConfig}
const renderMetric=(key:string,value:number|null)=>value==null?'—':key==='Trades'?num(value,0):
  ['Sharpe','Sortino','Calmar','Profit factor','Beta'].includes(key)?num(value):
  ['Average winner','Average loser','Value per trade'].includes(key)?rs(value):num(value)+'%'

export function Backtesting({builder=false}:{builder?:boolean}){
  const {session,signIn,notify,market}=useApp()
  const [config,setConfig]=useState<TestConfig>(()=>{
    const end=market?.day||todayInIndia()
    const dates=market?.data_mode==='archive'&&market.day?{start:initial.start,end}:{start:dayOffset(end,-365),end}
    return {...initial,...dates,symbol:new URLSearchParams(location.search).get('symbol')||initial.symbol,strategy:builder?'Custom':initial.strategy}
  })
  const [report,setReport]=useState<TestReport|null>(null)
  const [fees,setFees]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [name,setName]=useState('')
  const [tab,setTab]=useState('Equity curve')
  const saved=useRead<SavedStrategy[]>(builder&&session?.user?'/rules/strategy':null)
  const update=<K extends keyof TestConfig>(key:K,value:TestConfig[K])=>setConfig(prev=>({...prev,[key]:value}))
  function editRule(index:number,patch:Partial<Rule>){update('conditions',config.conditions.map((x,i)=>i===index?{...x,...patch}:x))}
  async function run(e:FormEvent){
    e.preventDefault();setError('');setBusy(true)
    try{setReport(await api<TestReport>('/backtest',config))}
    catch(error){setError(msg(error))}finally{setBusy(false)}
  }
  async function save(){
    if(!session?.user){signIn();return}
    if(!name.trim()){setError('Enter a name for this strategy.');return}
    try{await api('/rules',{name:name.trim(),kind:'strategy',configuration:config});saved.refresh();notify('Strategy saved.')}
    catch(error){setError(msg(error))}
  }
  const numeric=(label:string,key:'capital'|'risk'|'stop'|'target'|'brokerage'|'slippage'|'stt'|'exchange'|'gst'|'stamp',min:number,max:number,step='any')=><Field key={key} label={label}><input required type="number" min={min} max={max} step={step} value={config[key]} onChange={e=>update(key,Number(e.target.value))}/></Field>
  return <main className="main"><PageHead eyebrow={builder?'NO-CODE STRATEGY LAB':'STRATEGY VALIDATION'} title={builder?'Strategy builder':'Backtesting lab'} subtitle={builder?'Combine technical conditions and validate them on historical daily candles.':'Test entry rules and execution assumptions against sourced daily price history.'}><Badge tone="blue">DAILY · LONG ONLY</Badge></PageHead>
    <section className="panel"><PanelHeader icon={builder?<GitBranch size={17}/>:<FlaskConical size={17}/>} title={builder?'Build a trading rule':'Test configuration'} sub="Choose the instrument, date range, sizing and costs"/>
      <form className="padded" onSubmit={run}><Fields>
        <Field label="Instrument"><SymbolSelect value={config.symbol} onChange={x=>update('symbol',x)}/></Field>
        {!builder&&<Field label="Strategy"><select value={config.strategy} onChange={e=>update('strategy',e.target.value)}>{strategies.map(x=><option key={x}>{x}</option>)}</select></Field>}
        <Field label="From"><input required type="date" value={config.start} onChange={e=>update('start',e.target.value)}/></Field>
        <Field label="Through"><input required type="date" value={config.end} onChange={e=>update('end',e.target.value)}/></Field>
        {numeric('Initial capital (₹)','capital',1,1e10)}{numeric('Risk per trade (%)','risk',.01,100)}
        {numeric('Stop loss (%)','stop',.01,99)}{numeric('Target (%)','target',.01,300)}</Fields>
        {builder&&<div className="builder"><div className="builder-title"><h3>Entry conditions</h3><label>Combine with <select aria-label="Combine rules" value={config.combine} onChange={e=>update('combine',e.target.value)}><option>AND</option><option>OR</option></select></label></div>
          {config.conditions.map((rule,i)=><div className="rule-row" key={i}>
            <select aria-label={'Condition '+(i+1)+' metric'} value={rule.metric} onChange={e=>editRule(i,{metric:e.target.value})}>{metrics.map(x=><option key={x}>{x}</option>)}</select>
            <select aria-label={'Condition '+(i+1)+' operator'} value={rule.operator} onChange={e=>editRule(i,{operator:e.target.value})}>{['>','<','crosses above','crosses below'].map(x=><option key={x}>{x}</option>)}</select>
            <select aria-label={'Condition '+(i+1)+' comparison'} value={rule.reference||''} onChange={e=>editRule(i,{reference:e.target.value||null})}><option value="">Fixed value</option>{metrics.map(x=><option key={x}>{x}</option>)}</select>
            {!rule.reference&&<input aria-label={'Threshold '+(i+1)} type="number" step="any" value={rule.value} onChange={e=>editRule(i,{value:Number(e.target.value)})}/>}
            <label className="check"><input type="checkbox" checked={rule.negate} onChange={e=>editRule(i,{negate:e.target.checked})}/> NOT</label>
            <button type="button" className="icon-btn" disabled={config.conditions.length===1} aria-label={'Remove condition '+(i+1)} onClick={()=>update('conditions',config.conditions.filter((_,x)=>x!==i))}><Trash2 size={15}/></button>
          </div>)}
          <button type="button" className="btn small" disabled={config.conditions.length===12} onClick={()=>update('conditions',[...config.conditions,{...blankRule}])}><Plus size={14}/> Add condition</button></div>}
        <details open={fees} onToggle={e=>setFees(e.currentTarget.open)}><summary>Brokerage, charges and slippage</summary><Fields>
          {numeric('Brokerage (bps)','brokerage',0,100)}{numeric('Slippage (bps)','slippage',0,500)}{numeric('STT (bps each side)','stt',0,100)}
          {numeric('Exchange charge (bps)','exchange',0,100)}{numeric('GST (%)','gst',0,100)}{numeric('Buy stamp duty (bps)','stamp',0,100)}
          <Field label="Fee schedule label date"><input type="date" required value={config.fee_effective} onChange={e=>update('fee_effective',e.target.value)}/></Field>
        </Fields></details>
        <ErrorBox error={error}/>
        <div className="form-actions"><button className="btn primary" disabled={busy}><Play size={15}/>{busy?'Running…':'Run backtest'}</button>
          {builder&&<><input aria-label="Strategy name" placeholder="Strategy name" maxLength={80} value={name} onChange={e=>setName(e.target.value)}/><button type="button" className="btn" onClick={save}>Save strategy</button>
            {!!saved.data?.length&&<select aria-label="Load strategy" value="" onChange={e=>{const item=saved.data?.find(x=>x.id===Number(e.target.value));if(item){setConfig(item.configuration);setName(item.name)}}}><option value="">Load strategy</option>{saved.data.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}</>}
        </div>
      </form>
    </section>
    {report&&<section className="panel result-panel"><PanelHeader icon={<Activity size={17}/>} title={report.symbol+' · '+report.strategy} sub={dateLabel(report.first)+' to '+dateLabel(report.last)+' · '+report.source}>
      <ExportSelect run={format=>downloadReport('Backtest '+report.symbol,format,report.source,report.assumptions.join(' '),
        ['Section','Item','Value','Entry day','Exit day','Price / exit','Quantity','Reason'],
        [...Object.entries(report.metrics).map(([key,value])=>['Metric',key,value]),...Object.entries(report.settings).map(([key,value])=>['Setting',key,typeof value==='object'?JSON.stringify(value):value]),
          ...report.trades.map(row=>['Trade',row.entry,row.pnl,row.entry_day,row.exit_day,row.exit,row.quantity,row.reason])] as (string|number|null)[][])}/></PanelHeader>
      <div className="padded stats-grid five">{['Return','CAGR','Sharpe','Max drawdown','Trades'].map(key=><Stat key={key} label={key} value={renderMetric(key,report.metrics[key])} tone={key==='Return'||key==='Max drawdown'?mark(report.metrics[key]):''}/>)}</div>
      <div className="tabs inner">{['Equity curve','Drawdown','Monthly returns','Trade log','All metrics'].map(x=><button key={x} className={tab===x?'active':''} onClick={()=>setTab(x)}>{x}</button>)}</div>
      {tab==='Equity curve'&&<EquityChart points={report.equity}/>}
      {tab==='Drawdown'&&<EquityChart percent points={report.equity.map(x=>({day:x.day,value:x.drawdown}))}/>}
      {tab==='Monthly returns'&&<div className="month-grid padded">{Object.entries(report.months).map(([month,value])=><div key={month} className={'stat '+mark(value)}><span>{month}</span><strong>{pct(value)}</strong></div>)}</div>}
      {tab==='Trade log'&&(report.trades.length?<div className="table-wrap"><table><thead><tr>{['Entry day','Exit day','Entry','Exit','Quantity','Reason','Net P&L'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{report.trades.map((row,i)=><tr key={i}><td>{row.entry_day}</td><td>{row.exit_day}</td><td>{rs(row.entry)}</td><td>{rs(row.exit)}</td><td>{row.quantity}</td><td>{row.reason}</td><td className={mark(row.pnl)}>{rs(row.pnl)}</td></tr>)}</tbody></table></div>:<Empty text="The strategy generated no fills in this period."/>)}
      {tab==='All metrics'&&<div className="padded stats-grid four">{Object.entries(report.metrics).map(([key,value])=><Stat key={key} label={key} value={renderMetric(key,value)}/>)}</div>}
      <div className="padded methodology"><h3>Execution assumptions</h3><ul>{report.assumptions.map(x=><li key={x}>{x}</li>)}</ul></div>
    </section>}
  </main>
}

export function Risk(){
  const [capital,setCapital]=useState(100000)
  const [risk,setRisk]=useState(1)
  const [entry,setEntry]=useState(1500)
  const [stop,setStop]=useState(1475)
  const [target,setTarget]=useState(1560)
  const [limit,setLimit]=useState(25)
  const [exposure,setExposure]=useState(0)
  const [atr,setAtr]=useState(20)
  const [multiplier,setMultiplier]=useState(1.5)
  const valid=capital>0&&risk>0&&risk<=100&&entry>0&&stop>0&&target>0&&entry!==stop&&(entry-stop)*(target-entry)>0
  const budget=capital*risk/100
  const distance=Math.abs(entry-stop)
  const size=valid?Math.max(0,Math.floor(Math.min(budget/distance,(capital*limit/100-exposure)/entry,capital/entry))):0
  const ratio=valid?Math.abs(target-entry)/distance:null
  const result=valid?capital>0&&exposure+size*entry<=capital*limit/100?'Within specified exposure cap':'Exposure cap exceeded':'Check price levels'
  const numeric=(label:string,value:number,set:(v:number)=>void,min=0,max?:number)=><Field label={label}><input type="number" min={min} max={max} step="any" value={value} onChange={e=>set(Math.max(min,Math.min(max??Number.POSITIVE_INFINITY,Number(e.target.value))))}/></Field>
  return <main className="main"><PageHead eyebrow="CAPITAL PROTECTION" title="Risk centre" subtitle="Calculate position size, planned stop risk and permitted exposure with your own inputs."/>
    <div className="workspace-grid"><section className="panel"><PanelHeader title="Trade inputs" icon={<Shield size={17}/>}/><div className="padded"><Fields>
      {numeric('Trading capital (₹)',capital,setCapital)}{numeric('Risk per trade (%)',risk,setRisk,0,100)}
      {numeric('Entry price (₹)',entry,setEntry)}{numeric('Stop price (₹)',stop,setStop)}{numeric('Target price (₹)',target,setTarget)}
      {numeric('Maximum exposure (%)',limit,setLimit,0,100)}{numeric('Existing exposure (₹)',exposure,setExposure)}
      {numeric('ATR (₹)',atr,setAtr)}{numeric('ATR multiple',multiplier,setMultiplier)}
    </Fields></div></section><section className="panel"><PanelHeader title="Position assessment" icon={<Gauge size={17}/>}/><div className="padded"><Badge tone={valid&&size?'green':'amber'}>{result}</Badge>
      <div className="stats-grid two top-gap"><Stat label="Position size" value={num(size,0)+' units'}/><Stat label="Maximum planned loss" value={rs(valid?size*distance:0)}/><Stat label="Capital at risk limit" value={rs(budget)}/><Stat label="Reward to risk" value={ratio===null?'—':num(ratio)+' : 1'}/><Stat label="New notional" value={rs(size*entry)}/><Stat label="ATR stop" value={rs(entry-Math.sign(entry-stop)*atr*multiplier)}/></div>
      <p className="note">Sizing is rounded down and capped by capital and exposure. Realised losses can exceed the planned stop when prices gap.</p><ExportSelect run={format=>downloadReport('Risk calculation',format,'User-provided trade inputs','Maximum of zero and minimum of risk-budget units, exposure cap units and cash units. Costs and gaps excluded.', ['Metric','Value'],[['Capital',capital],['Entry',entry],['Stop',stop],['Units',size],['Reward/risk',ratio]])}/></div></section></div>
  </main>
}

const optionPresets={
  'Bull call spread':[{kind:'Call',side:'Long',strike:24000,premium:220},{kind:'Call',side:'Short',strike:24400,premium:80}],
  'Bear put spread':[{kind:'Put',side:'Long',strike:24000,premium:210},{kind:'Put',side:'Short',strike:23600,premium:65}],
  'Long straddle':[{kind:'Call',side:'Long',strike:24000,premium:220},{kind:'Put',side:'Long',strike:24000,premium:210}],
  'Iron condor':[{kind:'Put',side:'Long',strike:23400,premium:25},{kind:'Put',side:'Short',strike:23700,premium:80},{kind:'Call',side:'Short',strike:24300,premium:90},{kind:'Call',side:'Long',strike:24600,premium:30}],
}
type Leg={kind:string;side:string;strike:number;premium:number}
export function Derivatives(){
  const [preset,setPreset]=useState<keyof typeof optionPresets>('Bull call spread')
  const [legs,setLegs]=useState<Leg[]>(optionPresets[preset])
  const [lot,setLot]=useState(1)
  const price=(at:number)=>legs.reduce((sum,leg)=>sum+(leg.side==='Long'?1:-1)*(Math.max(0,leg.kind==='Call'?at-leg.strike:leg.strike-at)-leg.premium)*lot,0)
  const strikes=[0,...Array.from(new Set(legs.map(x=>x.strike))).sort((a,b)=>a-b)]
  const high=strikes.at(-1)||0
  const slope=legs.filter(x=>x.kind==='Call').reduce((sum,x)=>sum+(x.side==='Long'?1:-1)*lot,0)
  const breaks:number[]=[]
  for(let i=0;i<strikes.length-1;i++){
    const left=strikes[i],right=strikes[i+1],a=price(left),b=price(right)
    if(a===0)breaks.push(left)
    if(a*b<0)breaks.push(left-a*(right-left)/(b-a))
  }
  if(price(high)===0)breaks.push(high)
  else if(slope!==0&&-price(high)/slope>0)breaks.push(high-price(high)/slope)
  const lowStrike=Math.min(...legs.map(x=>x.strike))
  const end=Math.max(high*1.04,...breaks)+150
  const start=Math.max(0,Math.min(lowStrike*.96,...breaks)-150)
  const xs=[start,...strikes.filter(x=>x>start&&x<end),end]
  const ymin=Math.min(0,...xs.map(price)),ymax=Math.max(0,...xs.map(price))
  const y=(value:number)=>215-(value-ymin)/(ymax-ymin||1)*175
  const x=(value:number)=>50+(value-start)/(end-start||1)*650
  const edit=(i:number,patch:Partial<Leg>)=>setLegs(legs.map((leg,index)=>index===i?{...leg,...patch}:leg))
  return <main className="main"><PageHead eyebrow="OPTIONS RESEARCH" title="Derivatives lab" subtitle="Model expiry payoff with editable option legs and premiums."><Badge tone="amber">MANUAL SCENARIO · NO CHAIN</Badge></PageHead>
    <section className="panel"><PanelHeader title="Option payoff builder" sub="Inputs are illustrative and can be replaced with your own quotes." icon={<Layers3 size={17}/>}/>
      <div className="padded"><Fields className="two"><Field label="Strategy template"><select value={preset} onChange={e=>{const v=e.target.value as keyof typeof optionPresets;setPreset(v);setLegs(optionPresets[v])}}>{Object.keys(optionPresets).map(x=><option key={x}>{x}</option>)}</select></Field>
        <Field label="Contract multiplier"><input type="number" min="1" value={lot} onChange={e=>setLot(Math.max(1,Math.floor(Number(e.target.value))))}/></Field></Fields>
        {legs.map((leg,i)=><div className="option-row" key={i}><Field label={'Leg '+(i+1)}><select value={leg.kind} onChange={e=>edit(i,{kind:e.target.value})}><option>Call</option><option>Put</option></select></Field>
          <Field label="Direction"><select value={leg.side} onChange={e=>edit(i,{side:e.target.value})}><option>Long</option><option>Short</option></select></Field>
          <Field label="Strike"><input type="number" min="0" value={leg.strike} onChange={e=>edit(i,{strike:Math.max(0,Number(e.target.value))})}/></Field>
          <Field label="Premium"><input type="number" min="0" value={leg.premium} onChange={e=>edit(i,{premium:Math.max(0,Number(e.target.value))})}/></Field>
          <button className="icon-btn" aria-label={'Remove leg '+(i+1)} disabled={legs.length===1} onClick={()=>setLegs(legs.filter((_,index)=>i!==index))}><Trash2 size={15}/></button></div>)}
        <button className="btn small" disabled={legs.length>=8} onClick={()=>setLegs([...legs,{kind:'Call',side:'Long',strike:high,premium:0}])}><Plus size={14}/> Add option leg</button>
      </div></section>
    <section className="panel"><PanelHeader title="Payoff at expiry" sub="Net of premiums · excludes fees and margin" icon={<Activity size={17}/>}/><div className="padded">
      <div className="stats-grid three"><Stat label="Maximum profit" value={slope>0?'Unbounded':rs(Math.max(...strikes.map(price)))}/><Stat label="Maximum loss" value={slope<0?'Unbounded':rs(Math.max(0,-Math.min(...strikes.map(price))))}/><Stat label="Breakeven prices" value={breaks.length?Array.from(new Set(breaks)).map(v=>num(v)).join(' · '):'None'}/></div>
      <svg className="payoff-chart" viewBox="0 0 750 250" role="img" aria-label="Option payoff by underlying expiry price">
        {[0,.25,.5,.75,1].map(r=><g key={r}><line x1={50+r*650} x2={50+r*650} y1="29" y2="217"/><text x={50+r*650} y="239" textAnchor="middle">{num(start+(end-start)*r,0)}</text></g>)}
        <line x1="50" x2="700" y1={y(0)} y2={y(0)} strokeDasharray="5 5"/><text x="39" y={y(0)+4} textAnchor="end">0</text>
        <polyline points={xs.map(at=>x(at)+','+y(price(at))).join(' ')} fill="none" stroke="#39d9ad" strokeWidth="2.5"/>
        {breaks.filter(at=>at>=start&&at<=end).map(at=><circle key={at} cx={x(at)} cy={y(0)} r="4" fill="#a795ff"/>)}</svg>
      <p className="note">Assumes a shared expiry, linear intrinsic payoff, no early assignment and an underlying value of zero or greater. Live option chains and margin estimates require provider data.</p>
    </div></section>
  </main>
}
