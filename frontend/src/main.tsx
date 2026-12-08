import {useCallback,useEffect,useState} from 'react'
import type {FormEvent} from 'react'
import {Activity,ArrowRight,ArrowUpRight,Bell,ChartNoAxesCombined,ChevronDown,ChevronRight,CircleHelp,Database,ExternalLink,FlaskConical,Grid2X2,LogIn,LogOut,Menu,Moon,Radio,Search,Settings2,Shield,Sun,UserRound} from 'lucide-react'
import {createRoot} from 'react-dom/client'
import {AppContext,useApp} from './context'
import {Dashboard} from './dashboard'
import {Backtesting,Derivatives,Risk} from './lab'
import {LiveMarket} from './kite'
import {api,dateLabel,msg,num,rs,stockUrl,symbolLabel,useRead} from './lib'
import {AssistantPage,NewsPage,Scanner,StockPage} from './research'
import {Badge,Change,Empty,ErrorBox,Field,Loading,Logo,Modal,TextLink} from './ui'
import {Alerts,Connections,Paper,Portfolio} from './workspace'
import type {Market,NewsData,Session} from './types'
import './styles.css'

type Nav={name:string;path?:string;items?:[string,string,string][]}
const navigation:Nav[]=[
  {name:'Market',items:[['Market overview','/','Index charts, breadth and heatmap'],['Live market','/live','Zerodha watchlist and minute candles'],['News terminal','/news','Official RBI and SEBI releases'],['Data connections','/connections','Sources and implementation status']]},
  {name:'Signals',path:'/signals'},
  {name:'Scanner',path:'/scanner'},
  {name:'Strategies',items:[['Strategy builder','/strategies','Combine no-code entry conditions'],['Backtesting','/backtesting','Test fills and trading costs'],['Paper trading','/paper','Historical virtual order replay']]},
  {name:'Derivatives',path:'/derivatives'},
  {name:'Research',items:[['Alpha AI','/assistant','Ask the research terminal'],['News terminal','/news','Read official announcements'],['Stock search','/search','Find a company or index']]},
  {name:'Portfolio',items:[['Portfolio manager','/portfolio','Transactions and sector allocation'],['Risk centre','/risk','Position sizing and exposure'],['Price alerts','/alerts','Dated price thresholds']]},
]

function Header(){
  const {path,go,theme,setTheme,session,showSearch,signIn,refreshSession,notify}=useApp()
  const [menu,setMenu]=useState('')
  useEffect(()=>{setMenu('')},[path])
  useEffect(()=>{
    if(!menu)return
    function close(e:PointerEvent){if(!(e.target as HTMLElement).closest('.nav-wrap,.profile-wrap,.mobile-toggle'))setMenu('')}
    function escape(e:KeyboardEvent){if(e.key==='Escape')setMenu('')}
    window.addEventListener('pointerdown',close);window.addEventListener('keydown',escape)
    return ()=>{window.removeEventListener('pointerdown',close);window.removeEventListener('keydown',escape)}
  },[menu])
  const open=(to:string)=>{setMenu('');if(to==='/search')showSearch();else go(to)}
  const selected=(nav:Nav)=>nav.path===path||nav.items?.some(([,to])=>to===path)||(nav.name==='Market'&&path.startsWith('/stock/'))
  return <header className="site-header"><div className="header-inner">
    <a className="brand-link" href="/" aria-label="Alpha Nexus AI home" onClick={e=>{if(!e.ctrlKey&&!e.metaKey){e.preventDefault();open('/')}}}><Logo/></a>
    <nav className={'nav-wrap '+(menu==='mobile'?'mobile-open':'')} aria-label="Main navigation">{navigation.map(nav=><div key={nav.name} className="nav-item">
      {nav.path?<a href={nav.path} className={selected(nav)?'nav-button active':'nav-button'} onClick={e=>{if(!e.ctrlKey&&!e.metaKey){e.preventDefault();open(nav.path!)}}}>{nav.name}</a>:
        <button className={selected(nav)?'nav-button active':'nav-button'} aria-expanded={menu===nav.name} onClick={()=>setMenu(menu===nav.name?'':nav.name)}>{nav.name}<ChevronDown size={11}/></button>}
      {nav.items&&(menu===nav.name||menu==='mobile')&&<div className="pop-menu nav-menu">{nav.items.map(([label,to,desc])=><button key={label} onClick={()=>open(to)}><span><strong>{label}</strong><small>{desc}</small></span><ChevronRight size={14}/></button>)}</div>}
    </div>)}</nav>
    <div className="header-actions">
      <button className="global-search" onClick={showSearch} aria-label="Search stocks or indices"><Search size={16}/><span>Search stocks…</span><kbd>Ctrl K</kbd></button>
      <button className="icon-btn notification-button" aria-label="Price alerts" title="Price alerts" onClick={()=>open('/alerts')}><Bell size={18}/></button>
      <div className="profile-wrap"><button className="profile-button" aria-label="Account and display settings" aria-expanded={menu==='profile'} onClick={()=>setMenu(menu==='profile'?'':'profile')}>
        {session?.user?session.user.email.slice(0,2).toUpperCase():<UserRound size={16}/>}</button>
        {menu==='profile'&&<div className="pop-menu profile-menu">
          <strong>{session?.user?.email||'Guest workspace'}</strong>
          {session?.user?<button onClick={async()=>{try{await api('/logout',{});refreshSession();notify('Signed out.');setMenu('')}catch(error){notify(msg(error))}}}><LogOut size={15}/> Sign out</button>:
            <button onClick={()=>{setMenu('');signIn()}}><LogIn size={15}/> Sign in</button>}
          <button onClick={()=>{setTheme(theme==='dark'?'light':'dark');setMenu('')}}>{theme==='dark'?<Sun size={15}/>:<Moon size={15}/>} {theme==='dark'?'Light mode':'Dark mode'}</button>
          <button onClick={()=>open('/connections')}><Settings2 size={15}/> Data connections</button>
        </div>}
      </div>
      <button className="icon-btn mobile-toggle" aria-label="Open navigation" aria-expanded={menu==='mobile'} onClick={()=>setMenu(menu==='mobile'?'':'mobile')}><Menu size={22}/></button>
    </div>
  </div></header>
}

function Tickers(){
  const {market,news,go}=useApp()
  return <>
    <div className="ticker-bar"><div className="ticker-inner">
      <button className="ticker-label" onClick={()=>go('/connections')} title="Price data sources"><span className="dot amber"/> {market?.data_mode==='broker'?'BROKER EOD':'NSE ARCHIVE'}</button>
      <div className="ticker-window">{market?.ticker.length?<div className="ticker-track">{[...market.ticker,...market.ticker].map((q,i)=><button className="ticker-item" key={q.symbol+'-'+i} aria-hidden={i>=market.ticker.length} tabIndex={i>=market.ticker.length?-1:0} onClick={()=>go(stockUrl(q.symbol))}>
        <strong>{symbolLabel(q.symbol)}</strong><span className="ticker-price">{num(q.price)}</span><Change value={q.pct}/></button>)}</div>:<span className="ticker-placeholder">Awaiting market prices</span>}</div>
      <button className="ticker-status" onClick={()=>go('/connections')}><Activity size={13}/> EOD DATA</button>
    </div></div>
    <div className="wire-strip"><div className="ticker-inner">
      <a href="/news" className="wire-label" onClick={e=>{e.preventDefault();go('/news')}}><Radio size={13}/> REGULATORY WIRE</a>
      <div className="ticker-window">{news?.items.length?<div className="wire-track">{[...news.items.slice(0,4),...news.items.slice(0,4)].map((row,i)=><a target="_blank" rel="noreferrer" aria-hidden={i>=Math.min(news.items.length,4)} tabIndex={i>=Math.min(news.items.length,4)?-1:0} href={row.url} key={row.url+i}><b>{row.source}</b><span>{row.headline}</span><ExternalLink size={11}/></a>)}</div>:<span className="ticker-placeholder">Checking official RBI and SEBI feeds</span>}</div>
    </div></div>
  </>
}

function SearchModal({onClose}:{onClose:()=>void}){
  const {market,go}=useApp()
  const [query,setQuery]=useState('')
  const [position,setPosition]=useState(0)
  const markBySymbol=new Map(market?.universe.map(quote=>[quote.symbol,quote]))
  const filters=market?.catalog.filter(q=>(q.symbol+' '+q.name).toLowerCase().includes(query.toLowerCase().trim()))||[]
  const preferred=['NIFTY50','BANKNIFTY','RELIANCE','TCS','INFY','HDFCBANK']
  const suggestions=(query.trim()?filters:preferred.flatMap(s=>filters.find(q=>q.symbol===s)||[])).slice(0,9)
  function choose(symbol:string){go(stockUrl(symbol));onClose()}
  return <Modal title="Find a stock or index" onClose={onClose}><div className="search-modal-content"><div className="modal-input"><Search size={18}/><input data-focus aria-label="Search by company, symbol or index" aria-controls="stock-results" placeholder="Search by company, symbol or index" value={query}
    onChange={e=>{setQuery(e.target.value);setPosition(0)}} onKeyDown={e=>{
      if(e.key==='ArrowDown'){e.preventDefault();setPosition(x=>Math.min(x+1,suggestions.length-1))}
      if(e.key==='ArrowUp'){e.preventDefault();setPosition(x=>Math.max(x-1,0))}
      if(e.key==='Enter'&&suggestions[position])choose(suggestions[position].symbol)
    }}/></div>
    <div id="stock-results" className="search-results">{suggestions.length?suggestions.map((q,i)=><button key={q.symbol} className={i===position?'highlight':''} onClick={()=>choose(q.symbol)}>
      <span className="ticker-avatar neutral">{q.symbol.slice(0,2)}</span><span><strong>{symbolLabel(q.symbol)}</strong><small>{q.name}</small></span><span className="search-result-price"><strong>{num(markBySymbol.get(q.symbol)?.price)}</strong><Change value={markBySymbol.get(q.symbol)?.pct??null}/></span><ArrowUpRight size={15}/></button>):<Empty text="No instruments found in the available universe."/>}</div></div></Modal>
}

const referencePrices = [
  {symbol:'RELIANCE', name:'Reliance Industries', price:1994.50},
  {symbol:'TCS', name:'Tata Consultancy Services', price:3035.65},
  {symbol:'INFY', name:'Infosys', price:1354.35},
]

function AuthForm({onSuccess,onModeChange}:{onSuccess?:()=>void;onModeChange?:(register:boolean)=>void}){
  const {session,refreshSession,notify}=useApp()
  const [register,setRegister]=useState(false)
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  async function handle(event:FormEvent){
    event.preventDefault()
    setBusy(true)
    setError('')
    try{
      await api(register?'/register':'/login',{email,password})
      refreshSession()
      notify(register?'Research account created.':'Signed in.')
      onSuccess?.()
    }catch(error){setError(msg(error))}
    finally{setBusy(false)}
  }
  return <form onSubmit={handle} className="auth-form">
    <Field label="Email address"><input data-focus type="email" autoComplete="email" value={email} required maxLength={180} onChange={event=>setEmail(event.target.value)} placeholder="you@example.com"/></Field>
    <Field label="Password" help={register?'Use at least 12 characters.':undefined}><input type="password" required minLength={12} maxLength={128} autoComplete={register?'new-password':'current-password'} value={password} onChange={event=>setPassword(event.target.value)}/></Field>
    <ErrorBox error={error}/>
    <button className="btn primary" disabled={busy}>{busy?'Working…':register?'Create account':'Sign in'} <ArrowRight size={15}/></button>
    {session?.registration&&<button type="button" className="text-btn auth-switch" onClick={()=>{
      const next=!register
      setRegister(next);setError('');onModeChange?.(next)
    }}>{register?'Already have an account? Sign in':'Create an account'}</button>}
  </form>
}

function LoginPage(){
  const [register,setRegister]=useState(false)
  return <main className="login-page">
    <header className="login-brand"><Logo/></header>
    <div className="login-grid">
      <section className="login-overview" aria-labelledby="login-market-title">
        <h1 id="login-market-title">Indian market research</h1>
        <p>Research stocks and manage your personal Zerodha watchlist.</p>
        <div className="login-prices" aria-label="Historical NSE closing prices">
          <div className="login-prices-heading"><strong>Stock prices</strong><a href="https://www.kaggle.com/datasets/rohanrao/nifty50-stock-market-data" target="_blank" rel="noreferrer">30 Apr 2021 close <ExternalLink size={12}/></a></div>
          <ul>{referencePrices.map(stock=><li key={stock.symbol}><span><strong>{stock.symbol}</strong><small>{stock.name}</small></span><b>{rs(stock.price)}</b></li>)}</ul>
        </div>
      </section>
      <section className="panel login-form-card" aria-labelledby="login-title">
        <h2 id="login-title">{register?'Create your account':'Sign in'}</h2>
        <AuthForm onModeChange={setRegister}/>
      </section>
    </div>
  </main>
}

function AuthModal({onClose}:{onClose:()=>void}){
  const [register,setRegister]=useState(false)
  return <Modal title={register?'Create a research account':'Sign in to Alpha Nexus'} onClose={onClose}>
    <AuthForm onSuccess={onClose} onModeChange={setRegister}/>
  </Modal>
}

function Route({path}:{path:string}){
  const {market,marketError}=useApp()
  if(!market&&!marketError&&['/backtesting','/strategies','/paper'].includes(path))return <main className="main"><Loading/></main>
  if(path.startsWith('/stock/')){let symbol='';try{symbol=decodeURIComponent(path.slice(7))}catch{}return <StockPage key={symbol} symbol={symbol}/>}
  switch(path){
    case '/':return <Dashboard/>
    case '/scanner':return <Scanner key="scanner"/>
    case '/signals':return <Scanner key="signals" signalPage/>
    case '/strategies':return <Backtesting key="strategies" builder/>
    case '/backtesting':return <Backtesting key="backtesting"/>
    case '/derivatives':return <Derivatives/>
    case '/portfolio':return <Portfolio/>
    case '/risk':return <Risk/>
    case '/paper':return <Paper/>
    case '/news':return <NewsPage/>
    case '/assistant':return <AssistantPage/>
    case '/alerts':return <Alerts/>
    case '/connections':return <Connections/>
    case '/live':return <LiveMarket/>
    default:return <main className="main"><Empty icon={<CircleHelp size={22}/>} text="This page is unavailable."><TextLink to="/">Return to market overview <ArrowRight size={14}/></TextLink></Empty></main>
  }
}

function Footer(){
  return <footer className="site-footer"><div><span><ChartNoAxesCombined size={15}/> ALPHA NEXUS AI</span><p>Indian market research · Historical and broker EOD data</p></div><div><TextLink to="/connections"><Database size={13}/> Sources and status</TextLink><TextLink to="/risk"><Shield size={13}/> Risk centre</TextLink></div></footer>
}

function Application(){
  const [locationPath,setLocationPath]=useState(()=>location.pathname+location.search)
  const [theme,setTheme]=useState(()=>localStorage.getItem('alpha-theme')||'dark')
  const [modal,setModal]=useState('')
  const [toast,setToast]=useState('')
  const [news,setNews]=useState<NewsData|null>(null)
  const pathname=locationPath.split('?')[0]
  const session=useRead<Session>('/session')
  const market=useRead<Market>(session.data?.preview||session.data?.user?'/market?mode=auto':null)
  const close=useCallback(()=>setModal(''),[])
  const showSearch=useCallback(()=>setModal('search'),[])
  const signIn=useCallback(()=>setModal('auth'),[])
  const go=useCallback((to:string)=>{if(location.pathname+location.search!==to){history.pushState({},'',to);setLocationPath(to);window.scrollTo({top:0})}},[])
  useEffect(()=>{
    const pop=()=>{setLocationPath(location.pathname+location.search);window.scrollTo(0,0)}
    const shortcut=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();showSearch()}}
    window.addEventListener('popstate',pop);window.addEventListener('keydown',shortcut)
    return ()=>{window.removeEventListener('popstate',pop);window.removeEventListener('keydown',shortcut)}
  },[showSearch])
  useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem('alpha-theme',theme)},[theme])
  useEffect(()=>{if(!toast)return;const id=setTimeout(()=>setToast(''),3800);return ()=>clearTimeout(id)},[toast])
  const canRead=!!(session.data?.preview||session.data?.user)
  useEffect(()=>{
    if(!canRead){setNews(null);return}
    let live=true
    const load=()=>api<NewsData>('/news').then(value=>{if(live)setNews(value)}).catch(()=>{})
    load()
    const socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/events')
    socket.addEventListener('message',load)
    const timer=setInterval(load,60000)
    return ()=>{live=false;socket.removeEventListener('message',load);socket.close();clearInterval(timer)}
  },[canRead])
  const privateLanding=session.data&&!session.data.preview&&!session.data.user
  return <AppContext.Provider value={{path:pathname,go,market:market.data,marketError:market.error||session.error,news,session:session.data,
    refreshSession:session.refresh,refreshMarket:market.refresh,signIn,showSearch,notify:setToast,theme,setTheme}}>
    {privateLanding?<LoginPage/>:session.data?<><Header/><Tickers/><Route key={locationPath} path={pathname}/><Footer/>
      {modal==='search'&&<SearchModal onClose={close}/>}
      {modal==='auth'&&<AuthModal onClose={close}/>}
    </>:<main className="login-page"><header className="login-brand"><Logo/></header>
      <Empty text={session.error||'Loading Alpha Nexus…'}>{session.error&&<button className="btn" onClick={session.refresh}>Retry</button>}</Empty>
    </main>}
    {toast&&<div className="toast" role="status"><Badge tone="green"><Activity size={14}/></Badge>{toast}<button className="text-btn" onClick={()=>setToast('')} aria-label="Dismiss notification">Dismiss</button></div>}
  </AppContext.Provider>
}

createRoot(document.getElementById('root')!).render(<Application/>)
if('serviceWorker' in navigator && import.meta.env.PROD)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))
