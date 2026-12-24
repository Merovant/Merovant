// One daily chart request per symbol, shared by the wall and by trading quotes, so both always show the same price.
const kept=new Map(),waiting=[]
let running=0
const slot=()=>running<8?(running++,Promise.resolve()):new Promise(r=>waiting.push(r))
const release=()=>{const next=waiting.shift();next?next():running--}
// A quote from the future would block every later one, and a glitch in the price would set off stop losses.
export function sane(chart,now=Date.now()){
 const {meta,timestamp,indicators}=chart,today=Math.floor(meta.regularMarketTime/86400),close=indicators.quote[0].close
 if(meta.regularMarketTime*1000>now+300000)throw Error('Quote from the future')
 const before=close[timestamp.findLastIndex((t,i)=>close[i]>0&&Math.floor(t/86400)<today)],ratio=meta.regularMarketPrice/before
 if(ratio<.4||ratio>2.5)throw Error('Unlikely jump in price')
 return chart
}
async function load(symbol){
 await slot()
 try{
  const r=await fetch('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval=1d&range=1mo',{headers:{'user-agent':'Mozilla/5.0'},signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error(String(r.status))
  return sane((await r.json()).chart.result[0])
 }finally{release()}
}
export function dailyChart(symbol){
 const old=kept.get(symbol)
 if(old&&old.until>Date.now())return old.value
 const value=load(symbol),entry={value,until:Date.now()+60000}
 value.catch(()=>{if(kept.get(symbol)===entry)kept.delete(symbol)})
 kept.set(symbol,entry)
 return value
}
// Nobody waits long for a slow feed. The last known prices are shown instead, marked so that no fund trades on them.
export function patient(load,ms=4000){
 let last=null
 return async()=>{
  const fresh=load().then(rows=>last=rows)
  if(!last)return fresh
  let timer
  const kept=new Promise(r=>{timer=setTimeout(()=>r(last.map(q=>({...q,cached:true}))),ms)})
  return Promise.race([fresh,kept]).finally(()=>clearTimeout(timer))
 }
}
