// The market wall: indexes and large US stocks from one daily feed. Display only, funds never trade on these numbers.
import {dailyChart} from './feed.mjs'
export const INDEXES={'^GSPC':'S&P 500','^IXIC':'Nasdaq','^DJI':'Dow Jones','^RUT':'Russell 2000','^VIX':'VIX','^TNX':'10-year yield'}
export const SECTORS={
 Technology:{NVDA:'NVIDIA',AAPL:'Apple',MSFT:'Microsoft',AVGO:'Broadcom',ORCL:'Oracle',AMD:'AMD',CRM:'Salesforce',PLTR:'Palantir',INTC:'Intel',IBM:'IBM'},
 Internet:{AMZN:'Amazon',GOOGL:'Alphabet',META:'Meta',NFLX:'Netflix',UBER:'Uber',SHOP:'Shopify'},
 Finance:{JPM:'JPMorgan',BAC:'Bank of America',GS:'Goldman Sachs',MS:'Morgan Stanley',V:'Visa',MA:'Mastercard',BLK:'BlackRock',COIN:'Coinbase'},
 Consumer:{TSLA:'Tesla',WMT:'Walmart',COST:'Costco',KO:'Coca-Cola',MCD:'McDonald’s',NKE:'Nike',DIS:'Disney'},
 Health:{LLY:'Eli Lilly',JNJ:'Johnson & Johnson',UNH:'UnitedHealth',PFE:'Pfizer'},
 Industry:{XOM:'Exxon Mobil',CVX:'Chevron',CAT:'Caterpillar',BA:'Boeing',GE:'GE Aerospace'}
}
export const STOCKS=Object.fromEntries(Object.entries(SECTORS).flatMap(([sector,list])=>Object.entries(list).map(([s,name])=>[s,{name,sector}])))
const day=t=>new Date(t*1000).toISOString().slice(0,10)
const pct=(a,b)=>b>0?+((a/b-1)*100).toFixed(2):null

// One chart response -> one tile. Throws when the response is not what was asked for.
export function tile(symbol,result){
 const {meta,timestamp,indicators}=result,price=meta.regularMarketPrice,time=meta.regularMarketTime
 if(meta.symbol!==symbol||!(price>0)||!(time>0))throw Error('Unexpected quote')
 if(STOCKS[symbol]&&meta.currency!=='USD')throw Error('Unexpected currency')
 const q=indicators.quote[0],closes={}
 timestamp.forEach((t,i)=>{if(q.close[i]>0)closes[day(t)]=q.close[i]})
 closes[day(time)]=price
 const line=Object.keys(closes).sort().map(d=>+closes[d].toFixed(2))
 if(line.length<8)throw Error('Incomplete')
 const volume=meta.regularMarketVolume,high=meta.fiftyTwoWeekHigh,low=meta.fiftyTwoWeekLow
 return {symbol,...(STOCKS[symbol]||{name:INDEXES[symbol]}),time,price:+price.toFixed(2),change:+(price-line.at(-2)).toFixed(2),pct:pct(price,line.at(-2)),week:pct(price,line.at(-6)),month:pct(price,line[0]),
  high:meta.regularMarketDayHigh??null,low:meta.regularMarketDayLow??null,yearHigh:high??null,yearLow:low??null,yearPos:high>low?+Math.min(100,Math.max(0,(price-low)/(high-low)*100)).toFixed(1):null,
  volume:STOCKS[symbol]&&volume>0?volume:null,line}
}

// Counters over the stocks that share the latest trading day, so a stale tile never mixes into today's totals.
export function summary(stocks){
 const last=stocks.map(s=>day(s.time)).sort().at(-1),rows=stocks.filter(s=>day(s.time)===last&&s.pct!==null)
 if(!rows.length)return null
 const by=[...rows].sort((a,b)=>b.pct-a.pct),sum=f=>rows.reduce((a,s)=>a+f(s),0),avg=list=>+(list.reduce((a,s)=>a+s.pct,0)/list.length).toFixed(2)
 return {day:last,counted:rows.length,up:rows.filter(s=>s.pct>0).length,down:rows.filter(s=>s.pct<0).length,flat:rows.filter(s=>s.pct===0).length,average:avg(rows),
  shares:sum(s=>s.volume||0),dollars:Math.round(sum(s=>(s.volume||0)*s.price)),
  nearHigh:rows.filter(s=>s.yearHigh&&s.price>=s.yearHigh*.95).length,nearLow:rows.filter(s=>s.yearLow&&s.price<=s.yearLow*1.05).length,
  gainers:by.filter(s=>s.pct>0).slice(0,5).map(s=>s.symbol),losers:by.filter(s=>s.pct<0).slice(-5).reverse().map(s=>s.symbol),
  active:[...rows].sort((a,b)=>(b.volume||0)*b.price-(a.volume||0)*a.price).slice(0,5).map(s=>s.symbol),
  sectors:Object.keys(SECTORS).map(name=>({name,list:rows.filter(s=>s.sector===name)})).filter(s=>s.list.length).map(s=>({name:s.name,count:s.list.length,pct:avg(s.list)}))}
}

export function createWall({load=dailyChart,now=Date.now,ttl=180000,log=console}={}){
 const kept=new Map(),all=[...Object.keys(INDEXES),...Object.keys(STOCKS)]
 let next=0,busy,value=null
 async function refresh(){
  const queue=[...all],fresh=new Set()
  await Promise.all(Array.from({length:8},async()=>{
   for(let s;s=queue.shift();)try{const t=tile(s,await load(s));if(!kept.has(s)||t.time>=kept.get(s).time)kept.set(s,t);fresh.add(s)}catch(e){log.warn('wall',s,e.message)}
  }))
  const pick=list=>list.filter(s=>kept.has(s)).map(s=>({...kept.get(s),cached:!fresh.has(s)}))
  const stocks=pick(Object.keys(STOCKS))
  next=now()+(fresh.size?ttl:30000)
  return value={source:'Yahoo Finance',asof:stocks.length?Math.max(...stocks.map(s=>s.time)):null,total:Object.keys(STOCKS).length,indexes:pick(Object.keys(INDEXES)),stocks,summary:summary(stocks)}
 }
 return async()=>{
  if(value&&now()<next)return value
  busy??=refresh().finally(()=>{busy=null})
  return value||busy // after the first load an old wall is served while the new one is fetched
 }
}
