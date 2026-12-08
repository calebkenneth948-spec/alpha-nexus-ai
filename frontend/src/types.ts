export type Signal = {
  label:string; strength:number; direction:number; regime:string; day:string; timeframe:string; holding:string; version:string; price:number;
  entry:number[]; stop:number|null; targets:number[]; rr:number|null;
  atr_pct:number|null; rsi:number|null; rvol:number|null; momentum:number|null; macd:number|null; ema20:number|null; ema50:number|null;
  range_high:number|null; range_low:number|null; invalidation:string;
  notes:{group:string; strategy:string; score:number; weight:number; text:string}[]
}
export type Quote = {
  symbol:string; name:string; sector:string; kind:string; price:number; change:number; pct:number; day:string; volume:number|null;
  open:number; high:number; low:number; spark:number[]; source:string; signal:Signal|null; high52:number; low52:number;
}
export type Bar = {day:string;open:number;high:number;low:number;close:number;volume:number|null}
export type Stock = {quote:Quote|null; instrument:{symbol:string;name:string;kind:string;sector:string;provider_key:string|null}; bars:Bar[];source:string;url:string;mode:string;fresh:boolean;signal:Signal|null;checked:string|null}
export type Instrument = Pick<Quote,'symbol'|'name'|'sector'|'kind'>
export type Market = {catalog:Instrument[];data_mode:'archive'|'broker';ticker:Quote[];featured:Quote[];universe:Quote[];sectors:Quote[];radar:Quote[];breadth:{advances:number;declines:number;flat:number};day:string|null;session:string;status:string}
export type User = {id:number;email:string;role:string}
export type Session = {user:User|null;registration:boolean;preview:boolean}
export type News = {headline:string;source:string;url:string;published:string|null;summary:string;category:string}
export type NewsData = {items:News[];checks:Record<string,string>;checked:string|null}
export type Rule = {metric:string;operator:string;value:number;reference:string|null;negate:boolean}
export type TestConfig = {symbol:string;strategy:string;start:string;end:string;capital:number;risk:number;stop:number;target:number;brokerage:number;slippage:number;stt:number;exchange:number;gst:number;stamp:number;fee_effective:string;combine:string;conditions:Rule[]}
export type TestReport = {symbol:string;strategy:string;source:string;generated:string;first:string;last:string;assumptions:string[];metrics:Record<string,number|null>;equity:{day:string;value:number;drawdown:number}[];months:Record<string,number>;trades:{entry_day:string;exit_day:string;entry:number;exit:number;quantity:number;reason:string;pnl:number}[];settings:TestConfig}
export type Status = {archive:string|null;upstox:string;checked:string|null;vault:boolean;feeds:Record<string,string>;features:[string,string][]}
export type ChartPoint = {day:string;value:number}
