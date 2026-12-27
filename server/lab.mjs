// The study and build tools of the MCP server. All of them only read, and none needs a key.
// The sums are plain functions, so they can be checked without a server.
import {z} from 'zod'
import {getAddress} from 'ethers'
import {closingMinute} from './calendar.mjs'
import {STOCKS,SECTORS} from './wall.mjs'
import {Config,Limits,base,symbolsOf,TRADABLE} from './config.mjs'
import {APP_HASH,domain} from './cow.mjs'
import {TOKENS,USDC,CHAIN,SETTLEMENT,RELAYER,BEACON} from './tokens.mjs'
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const two=n=>+n.toFixed(2),usd=n=>'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),plain=n=>n.toFixed(6).replace(/\.?0+$/,'')
const PAST='Past prices only. They say nothing about what comes next.'
export const LAB_TITLES={stock_stats:'A month in numbers',moves_together:'Which stocks move together',sector_view:'Sectors',market_calendar:'Trading days ahead',check_basket:'Look at a mix of stocks',basket_quote:'Price a mix of tokens',tradable_now:'Tokens close to fair now',suggest_limit:'Work out a limit price',token_contract:'Token contract',check_rules:'Check fund rules',preview_order:'The twelve lines of an order'}
export const LAB_LIVE=['stock_stats','moves_together','sector_view','check_basket','basket_quote','suggest_limit','preview_order']

const moves=p=>p.slice(1).map((v,i)=>v/p[i]-1)
const spread=r=>{const m=r.reduce((a,b)=>a+b,0)/r.length;return Math.sqrt(r.reduce((a,b)=>a+(b-m)**2,0)/r.length)}
export function deepestFall(line){let top=-Infinity,worst=0;for(const v of line){top=Math.max(top,v);worst=Math.min(worst,v/top-1)}return worst*100}
export function statsOf(values){
 const p=values.map(v=>v.price),r=moves(p)
 if(!r.length)return null
 const best=r.indexOf(Math.max(...r)),worst=r.indexOf(Math.min(...r))
 return {from:values[0].date,to:values.at(-1).date,days:r.length,changePct:two((p.at(-1)/p[0]-1)*100),usualDailyMovePct:two(spread(r)*100),bestDay:{date:values[best+1].date,pct:two(r[best]*100)},worstDay:{date:values[worst+1].date,pct:two(r[worst]*100)},deepestFallPct:two(deepestFall(p)),upDays:r.filter(x=>x>0).length}
}
// Prices of several stocks on the days all of them have.
export function shared(lists){
 const maps=lists.map(v=>new Map(v.map(x=>[x.date,x.price]))),dates=lists[0].map(v=>v.date).filter(d=>maps.every(m=>m.has(d))).sort()
 return {dates,prices:maps.map(m=>dates.map(d=>m.get(d)))}
}
export function correlation(a,b){
 const ma=a.reduce((x,y)=>x+y,0)/a.length,mb=b.reduce((x,y)=>x+y,0)/b.length
 let up=0,sa=0,sb=0;a.forEach((x,i)=>{up+=(x-ma)*(b[i]-mb);sa+=(x-ma)**2;sb+=(b[i]-mb)**2})
 return sa>0&&sb>0?up/Math.sqrt(sa*sb):null
}
// Trading days from the New York date on, with short days, and the weekdays that are off.
export function sessions(now,count){
 const [y,m,d]=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now).split('-').map(Number)
 const days=[],off=[]
 for(let t=Date.UTC(y,m-1,d);days.length<count;t+=86400000){
  const x=new Date(t),date=x.toISOString().slice(0,10),end=closingMinute(x.getUTCFullYear(),x.getUTCMonth()+1,x.getUTCDate())
  if(end)days.push({date,weekday:x.toLocaleDateString('en-US',{timeZone:'UTC',weekday:'long'}),opens:'9:30',closes:Math.floor(end/60)+':'+String(end%60).padStart(2,'0'),...(end<960?{shortDay:true}:{})})
  else if(x.getUTCDay()%6)off.push(date)
 }
 return {days,holidays:off}
}

export function labTools({tool,ticker,quotes,wall,swap,radar,mayPool,worth,units,clock,now,site}){
 const mix=z.partialRecord(z.enum(TRADABLE),z.number().min(1).max(100)).describe('Ticker to percent, such as {"NVDA":50,"KO":30}. What is missing to 100 stays in USDC')
 const listOf=(rows,symbols)=>[...new Set(symbols)].map(s=>[s,rows.find(r=>r.symbol===s)?.values||[]])
 const total=m=>{const w=Object.entries(m),sum=w.reduce((a,[,v])=>a+v,0);if(!w.length)fail(400,'Name at least one stock');if(sum>100+1e-9)fail(400,'The mix adds up to '+two(sum)+'%, more than 100');return {w,sum}}
 const busy='Too many token quotes. Wait a minute'

 // ---- Study
 tool('stock_stats','The past month of up to 12 stocks in numbers: change, usual daily move, best and worst day, deepest fall from a peak. The share on the exchange, not the token.',{symbols:z.array(ticker).min(1).max(12)},async({symbols})=>{
  const rows=listOf(await quotes(),symbols).map(([symbol,v])=>{const s=statsOf(v);return s?{symbol,name:STOCKS[symbol].name,...s}:{symbol,error:'No prices right now'}})
  if(rows.every(r=>r.error))fail(503,'Market data is unavailable. Try again shortly')
  return {source:'Yahoo Finance',stocks:rows,note:PAST}
 })
 tool('moves_together','How alike 2 to 8 stocks moved day by day over the past month, from 1 (always together) through 0 (no link) to -1 (opposite). Shows when a mix is really one bet.',{symbols:z.array(ticker).min(2).max(8)},async({symbols})=>{
  const list=listOf(await quotes(),symbols)
  if(list.length<2)fail(400,'Name at least two different stocks')
  const {dates,prices}=shared(list.map(([,v])=>v))
  if(dates.length<9)fail(503,'Not enough days that all of these stocks share')
  const r=prices.map(moves),pairs=[]
  for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){const c=correlation(r[i],r[j]);pairs.push({pair:[list[i][0],list[j][0]],alike:c===null?null:two(c)})}
  pairs.sort((a,b)=>(b.alike??-2)-(a.alike??-2))
  return {source:'Yahoo Finance',from:dates[0],to:dates.at(-1),days:dates.length-1,pairs,note:'One month is a short sample, and links between stocks change. '+PAST}
 })
 tool('sector_view','The six sectors here, or the stocks of one: change over the day, the week and the month, and where each price stands between its low and high of the year.',{sector:z.enum(Object.keys(SECTORS)).optional()},async({sector})=>{
  const w=await wall(),avg=(list,k)=>{const v=list.map(s=>s[k]).filter(Number.isFinite);return v.length?two(v.reduce((a,b)=>a+b,0)/v.length):null}
  if(!w.stocks.length)fail(503,'Market data is unavailable. Try again shortly')
  const of=name=>w.stocks.filter(s=>s.sector===name)
  return {source:'Yahoo Finance',mayBeDelayed:true,...(sector?{sector,stocks:of(sector).map(s=>({symbol:s.symbol,name:s.name,priceUsd:s.price,dayPct:s.pct??null,weekPct:s.week??null,monthPct:s.month??null,placeInYearPct:s.yearPos??null})).sort((a,b)=>(b.monthPct??-1e9)-(a.monthPct??-1e9))}
   :{sectors:Object.keys(SECTORS).map(name=>({sector:name,stocks:of(name).length,dayPct:avg(of(name),'pct'),weekPct:avg(of(name),'week'),monthPct:avg(of(name),'month')}))}),note:'Sector numbers are plain averages of the stocks listed here. placeInYearPct: 0 is the low of the year, 100 the high.'}
 })
 tool('market_calendar','The next trading days of the New York exchange, with short days and holidays. Tokens trade around the clock, but fair prices are freshest while the exchange is open.',{days:z.number().int().min(1).max(30).default(5)},({days})=>{const s=sessions(now(),days);return {now:clock(now()),timeZone:'New York',tradingDays:s.days,weekdaysClosed:s.holidays,note:'Computed from the usual holiday rules. An unplanned closing is not in here.'}})
 tool('check_basket','What a mix of stocks did over the past month if bought once and left alone, with its deepest fall and how much sits in one sector. Share prices, without trading costs.',{mix},async({mix})=>{
  const {w,sum}=total(mix),list=listOf(await quotes(),w.map(([s])=>s)),{dates,prices}=shared(list.map(([,v])=>v))
  if(dates.length<2)fail(503,'Not enough days that all of these stocks share')
  const line=dates.map((_,d)=>100-sum+w.reduce((a,[,v],i)=>a+v*prices[i][d]/prices[i][0],0)),sectors={}
  for(const [s,v] of w)sectors[STOCKS[s].sector]=two((sectors[STOCKS[s].sector]||0)+v)
  const [top,share]=Object.entries(sectors).sort((a,b)=>b[1]-a[1])[0]
  return {source:'Yahoo Finance',from:dates[0],to:dates.at(-1),changePct:two(line.at(-1)-100),deepestFallPct:two(deepestFall(line)),usdcPct:two(100-sum),parts:w.map(([symbol,pct],i)=>({symbol,pct,changePct:two((prices[i].at(-1)/prices[i][0]-1)*100)})),sectors,largestSector:{name:top,pct:share},note:PAST}
 })

 // ---- Trade
 tool('basket_quote','What a mix of 2 to 5 tokens costs right now for one sum of USDC: tokens for each part, what the whole is worth at fair prices and what is lost on the way. Reads only. A few seconds per part, and each part counts as a token quote.',{mix,totalUsdc:z.number().min(10).max(9999999).default(500)},async({mix,totalUsdc})=>{
  const {w}=total(mix)
  if(w.length<2||w.length>5)fail(400,'Name 2 to 5 stocks')
  const parts=[]
  for(const [symbol,pct] of w){
   const spend=Math.floor(totalUsdc*pct)/100
   if(spend<1){parts.push({symbol,pct,usdc:spend,error:'Less than 1 USDC'});continue}
   if(!mayPool()){parts.push({symbol,pct,usdc:spend,error:busy});continue}
   try{const q=await swap.quote({symbol,side:'buy',amount:plain(spend)});parts.push({symbol,token:q.token,pct,usdc:spend,gets:units(q.get.amount),priceUsd:q.pool.priceUsd,worthUsd:worth(q),lossPct:q.lossPct,verdict:q.verdict,note:q.note})}
   catch(e){if(!e.status)throw e;parts.push({symbol,pct,usdc:spend,error:e.message})}
  }
  if(parts.every(p=>p.error))fail(503,parts[0].error)
  const whole=parts.every(p=>!p.error&&p.worthUsd!==null),spent=parts.reduce((a,p)=>a+p.usdc,0),value=whole?parts.reduce((a,p)=>a+p.worthUsd,0):null,stop=parts.filter(p=>p.verdict==='stop').map(p=>p.symbol)
  return {realMarket:true,canTrade:false,spendUsdc:two(spent),worthUsd:whole?two(value):null,lossUsd:whole?two(spent-value):null,
   summary:(whole?usd(spent)+' in USDC buys tokens worth '+usd(value)+' at fair prices.':'Some parts have no price, so there is no total.')+(stop.length?' Far from fair: '+stop.join(', ')+'.':''),parts,note:'Each part would be its own order with its own signature.'}
 })
 tool('tradable_now','Tokens whose price was close to fair for a 100 USDC purchase when last measured, closest first, and how many were not close. From memory, with the age of each number: confirm one with token_quote. Close to fair is about cost, not about where the stock goes.',{withinPct:z.number().min(.05).max(10).default(1)},({withinPct})=>{
  const v=radar.view({limit:39,order:'closest'}),all=v.tokens||[],near=all.filter(t=>Math.abs(t.lossPct)<=withinPct)
  return {realMarket:true,canTrade:false,withinPct,total:v.total,measured:v.measured,summary:!v.measured?'No fresh measurements yet. One token is measured each minute, so ask again in a few minutes.':near.length+' of '+v.measured+' measured tokens were within '+withinPct+'% of fair.',tokens:near.map(t=>({symbol:t.symbol,token:t.token,priceUsd:t.priceUsd,fairUsd:t.fairUsd,lossPct:t.lossPct,ageMinutes:t.ageMinutes})),notClose:all.length-near.length,note:v.note}
 })
 tool('suggest_limit','A limit price from the fair price and the most the person agrees to give away, and whether the market would meet it now. A sum, not advice: ask the person for the percent. Use the result as limitPriceUsd in propose_order. Counts as a token quote.',{symbol:ticker,side:z.enum(['buy','sell']),amount:z.number().positive().max(9999999).describe('USDC to spend when buying, tokens to sell when selling'),givePct:z.number().min(0).max(5).default(.5).describe('Percent worse than fair the person accepts')},async({symbol,side,amount,givePct})=>{
  if(!mayPool())fail(429,busy)
  const q=await swap.quote({symbol,side,amount:plain(amount)})
  if(!q.fair)fail(409,'There is no fair price right now, so there is nothing to build a limit on')
  // Rounded in favour of the person, so the promise in percent always holds.
  const buy=side==='buy',raw=q.fair.priceUsd*(1+(buy?givePct:-givePct)/100),limit=(buy?Math.floor(raw*100+1e-6):Math.ceil(raw*100-1e-6))/100,meets=buy?q.pool.priceUsd<=limit:q.pool.priceUsd>=limit
  return {realMarket:true,canTrade:false,symbol,side,limitPriceUsd:limit,fairUsd:q.fair.priceUsd,marketUsd:q.pool.priceUsd,wouldFillNow:meets,
   summary:(buy?'Pay at most ':'Take at least ')+usd(limit)+' per token. The market is at '+usd(q.pool.priceUsd)+(meets?', so an order would fit now.':', so an order would wait.'),fairPriceIsOld:!!q.fair.old,note:q.note}
 })

 // ---- Build
 tool('token_contract','Contract data of one stock token for developers: addresses on Ethereum, decimals, and the CoW Protocol contracts an order touches.',{symbol:ticker},({symbol})=>{
  if(!Object.hasOwn(TOKENS,symbol))fail(404,symbol+' has no Ondo token')
  const address=getAddress(TOKENS[symbol])
  return {symbol,token:symbol+'on',name:STOCKS[symbol].name,issuer:'Ondo',chainId:CHAIN,address,decimals:18,explorer:'https://etherscan.io/token/'+address,beacon:getAddress(BEACON),paidIn:{token:'USDC',address:getAddress(USDC),decimals:6},cowProtocol:{settlement:getAddress(SETTLEMENT),spender:getAddress(RELAYER)},note:'Every genuine Ondo stock token is a proxy that points at this beacon. The server checks that on chain before it quotes a token.'}
 })
 tool('check_rules','Check fund rules and limits without creating anything: valid or not, and what to fix where. The same check create_fund uses. Read fund_rules for the fields.',{rules:z.array(z.record(z.string().max(40),z.unknown())).min(1).max(12),limits:z.record(z.string().max(40),z.unknown()).optional().describe('Anything left out uses defaultLimits')},({rules,limits})=>{
  const r=Config.safeParse({rules,limits:{...base,...limits}})
  if(!r.success)return {valid:false,problems:r.error.issues.slice(0,12).map(i=>({where:i.path.join('.')||'config',problem:i.message.slice(0,300)}))}
  return {valid:true,stocks:symbolsOf(r.data),limits:r.data.limits,noStopLoss:symbolsOf(r.data).filter(s=>!r.data.rules.some(x=>x.kind==='exit'&&x.symbol===s&&x.stopLossPct!==undefined)),note:'Valid means the server would accept it. It does not mean the idea is good.'}
 })
 tool('preview_order','The twelve lines a person would sign for a market order at the price of this moment, each explained. For learning and for building: the wallet and the end time are left open, so this cannot be signed or sent. Counts as a token quote.',{symbol:ticker,side:z.enum(['buy','sell']).default('buy'),amount:z.number().positive().max(9999999).describe('USDC to spend when buying, tokens to sell when selling'),slippagePct:z.number().min(.1).max(3).default(.5)},async({symbol,side,amount,slippagePct})=>{
  if(!mayPool())fail(429,busy)
  const q=await swap.quote({symbol,side,amount:plain(amount)}),buy=side==='buy',token=getAddress(TOKENS[symbol]),dollar=getAddress(USDC),dec=buy?6:18
  const [whole,part='']=plain(amount).split('.'),gives=BigInt(whole+part.padEnd(dec,'0').slice(0,dec)),least=BigInt(q.get.exact)*BigInt(10000-Math.round(slippagePct*100))/10000n
  const line=(field,value,means)=>({field,value,means})
  return {realMarket:true,canTrade:false,standard:'EIP-712',domain:domain(),primaryType:'Order',lines:[
   line('sellToken',buy?dollar:token,'What leaves the wallet: '+(buy?'USDC':q.token)),
   line('buyToken',buy?token:dollar,'What arrives: '+(buy?q.token:'USDC')),
   line('receiver',null,'Where it arrives. The site always puts the signer\'s own address here'),
   line('sellAmount',String(gives),'Exactly '+plain(amount)+' '+q.pay.unit+', in the smallest unit'),
   line('buyAmount',String(least),'The least that may arrive: the quote minus '+slippagePct+'%. Less cannot settle'),
   line('validTo',null,'When the order ends, in seconds since 1970'),
   line('appData',APP_HASH,'A fingerprint that marks the order as written on Merovant'),
   line('feeAmount','0','No separate fee. Costs are inside the price'),
   line('kind','sell','The amount that leaves is fixed, the one that arrives may be better'),
   line('partiallyFillable',false,'All or nothing'),
   line('sellTokenBalance','erc20','Taken from the normal wallet balance'),
   line('buyTokenBalance','erc20','Paid to the normal wallet balance')
  ],verdict:q.verdict,note:q.note+' Change any line after signing and the signature no longer fits.',code:site+'/#docs'}
 })
}
