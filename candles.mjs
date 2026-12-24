import {writeFileSync} from 'node:fs'
import {STOCKS} from './server/wall.mjs'
const cache=new Map()
async function load(symbol){
 const response=await fetch('https://query1.finance.yahoo.com/v8/finance/chart/'+symbol+'?interval=5m&range=5d',{headers:{'user-agent':'Mozilla/5.0'},signal:AbortSignal.timeout(9000)})
 if(!response.ok)throw Error('Feed unavailable')
 const {timestamp,indicators,meta}=(await response.json()).chart.result[0]
 if(meta.symbol!==symbol||meta.currency!=='USD')throw Error('Unexpected quote')
 const q=indicators.quote[0]
 const rows=timestamp.map((t,i)=>[t,q.open[i],q.high[i],q.low[i],q.close[i]]).filter(([t,o,h,l,c])=>t%300===0&&t+300<=meta.regularMarketTime&&l>0&&h>=Math.max(o,c)&&l<=Math.min(o,c))
 if(rows.length<78)throw Error('Too few prices')
 return rows.slice(-156)
}
export async function candleData(symbol){
 if(!Object.hasOwn(STOCKS,symbol))throw Error('Unknown symbol')
 const prev=cache.get(symbol)
 if(prev&&prev.expires>Date.now())return prev.value
 const value=load(symbol)
 value.catch(()=>cache.delete(symbol)) // a failed request must not block the next one
 cache.set(symbol,{expires:Date.now()+120000,value})
 return value
}
if(process.argv.includes('--save-bars')){
 const data={}
 await Promise.all(['NVDA','TSLA','AAPL'].map(async s=>{
 data[s]=await candleData(s)
 console.log(s,data[s].length,new Date(data[s].at(-1)[0]*1000))
 }))
 writeFileSync('public/bars.js','const barSnapshot='+JSON.stringify(data))
}
