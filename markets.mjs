import {readFileSync,writeFileSync} from 'node:fs'
import {dailyChart} from './server/feed.mjs'
import {SYMBOLS as symbols} from './server/config.mjs'
const day=t=>new Date(t*1000).toISOString().slice(0,10)
async function history(symbol){
 const {meta,timestamp,indicators}=await dailyChart(symbol)
 if(meta.currency!=='USD'||meta.symbol!==symbol||!(meta.regularMarketPrice>0))throw Error('Missing quote')
 const prices=Object.fromEntries(timestamp.map((t,i)=>[day(t),indicators.quote[0].close[i]]).filter(([,v])=>v>0))
 prices[day(meta.regularMarketTime)]=meta.regularMarketPrice
 const dates=Object.keys(prices).sort()
 if(dates.length<8)throw Error('Incomplete')
 const values=dates.slice(1).map((date,i)=>({date,price:+prices[date].toFixed(2),pct:+((prices[date]/prices[dates[i]]-1)*100).toFixed(2)}))
 return {symbol,time:meta.regularMarketTime,values}
}
const file=new URL('./public/snapshot.js',import.meta.url)
let data=[]
try{data=JSON.parse(readFileSync(file,'utf8').split('=')[1])}catch{}
let next=0,promise
export function markets(){
 if(Date.now()<next)return Promise.resolve(data)
 if(promise)return promise
 promise=Promise.all(symbols.map(async s=>{
 const old=data.find(x=>x.symbol===s)
 try{const item=await history(s);if(!old||item.time>=old.time)return item}catch(e){console.warn(s,e.message)}
 return old&&{...old,cached:true}
 })).then(rows=>{
 data=rows.filter(Boolean)
 next=Date.now()+120000
 return data
 }).finally(()=>{promise=null})
 return promise
}
if(process.argv.includes('--snapshot')){
 const rows=await markets()
 console.log(rows.map(r=>[r.symbol,r.time,r.values.at(-1),r.cached]))
 if(rows.length)writeFileSync(file,'const snapshot='+JSON.stringify(rows))
}
