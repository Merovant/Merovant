// The radar: how far every token is from its fair price, measured one token a minute in the background and answered from memory.
// The exchanges count requests for the whole server and visitors come first, so the radar never asks twice at once and steps back when anyone is busy.
const MIN=60000,GAP=50000,SLACK=10000,OLD=3*3600000,MOST=15*MIN,SOFT=4*MIN
const iso=t=>new Date(t).toISOString()
const pct=n=>Math.abs(n).toFixed(2)+'% '+(n<0?'below':'above')
const span=m=>m<1?'less than a minute':m===1?'1 minute':m<60?m+' minutes':Math.floor(m/60)+' h '+m%60+' min'

export function createRadar({swap,now=Date.now,log=console,amount='100'}){
 const kept=new Map(),tried=new Map() // the last good measurement, and when each token was last asked for
 let busy=false,last=-Infinity,until=-Infinity,strikes=0,pools=0
 const old=r=>r.ageMinutes>=60?' (measured '+span(r.ageMinutes)+' ago)':''
 const names=()=>swap.list().tokens.map(t=>t.symbol)
 function rest(){strikes++;until=now()+Math.min(MOST,MIN*2**Math.min(strikes,10))-SLACK}
 // Asked longest ago goes first, whether it worked or not, so a token that fails waits for its next turn like all others.
 const next=()=>names().reduce((a,b)=>a===undefined||(tried.get(b)??-Infinity)<(tried.get(a)??-Infinity)?b:a,undefined)
 async function tick(){
  if(busy)return {waiting:'busy'}
  busy=true
  let symbol
  try{
   const t=now()
   if(t<until)return {waiting:'stepped back'}
   if(t-last<GAP)return {waiting:'too soon'}
   symbol=next()
   if(!symbol)return {waiting:'no tokens'}
   last=t;tried.set(symbol,t)
   const q=await swap.quote({symbol,side:'buy',amount})
   // An older answer shown again means the exchanges are busy. It is not a measurement.
   if(q.late){rest();return {symbol,failed:'busy'}}
   const at=Date.parse(q.at)
   if(!(q.pool?.priceUsd>0)||!(at<=now()+MIN)||at<t-MIN)throw Error('Unexpected quote')
   strikes=0
   kept.set(symbol,{at,token:q.token,priceUsd:q.pool.priceUsd,fairUsd:q.fair?.priceUsd??null,fairAt:q.fair?Date.parse(q.fair.at):null,basis:q.fair?.basis??null,lossPct:q.fair&&Number.isFinite(q.lossPct)?q.lossPct:null,verdict:q.verdict,note:q.note,via:q.via??null})
   // CoW Protocol going quiet does not fail a quote, the pools answer alone. Twice in a row is a sign that its budget is short.
   pools=q.signable===false?pools+1:0
   if(pools>1)until=now()+Math.min(SOFT,pools*MIN)-SLACK
   return {symbol,measured:true}
  }catch(e){
   if(e?.status===429||e?.status===503)rest()
   else if(!e?.status)try{log.warn('radar',symbol,e?.message)}catch{}
   return {symbol,failed:e?.status||'error'}
  }finally{busy=false}
 }
 // Answers from memory only.
 function view({limit=10,order='furthest'}={}){
  const t=now(),all=names(),rows=[]
  let tooOld=0
  for(const symbol of all){
   const k=kept.get(symbol)
   if(!k)continue
   if(t-k.at>OLD){tooOld++;continue}
   rows.push({symbol,token:k.token,priceUsd:k.priceUsd,fairUsd:k.fairUsd,lossPct:k.lossPct,verdict:k.verdict,note:k.note,via:k.via,basis:k.basis,fairAt:Number.isFinite(k.fairAt)?iso(k.fairAt):null,at:iso(k.at),ageMinutes:Math.max(0,Math.floor((t-k.at)/MIN))})
  }
  const far=rows.filter(r=>r.lossPct!==null).sort((a,b)=>Math.abs(b.lossPct)-Math.abs(a.lossPct)||(a.symbol<b.symbol?-1:1)),none=rows.filter(r=>r.lossPct===null)
  const oldest=rows.length?rows.reduce((a,b)=>b.at<a.at?b:a):null,a=far[0],b=far.at(-1),stale=far.filter(r=>r.fairAt&&Date.parse(r.at)-Date.parse(r.fairAt)>3600000).length
  const summary=!rows.length?'No fresh measurements yet. The radar measures one token a minute, so ask again in a few minutes or use token_quote for one token.'
   :`${rows.length} of ${all.length} tokens measured for a ${amount} USDC purchase, the oldest ${span(oldest.ageMinutes)} ago. `
    +(!a?'None of them has a fair price to compare with.':a===b?`${a.token} is ${pct(a.lossPct)} its fair price.`:`Furthest from fair: ${a.token}, ${pct(a.lossPct)}${old(a)}. Closest: ${b.token}, ${pct(b.lossPct)}${old(b)}.`)
    +(stale?` For ${stale} of them the fair price was already more than an hour old, usually because the exchange is closed, so part of the gap may be news.`:'')
  return {forUsdc:Number(amount),total:all.length,measured:rows.length,tooOld,neverMeasured:all.filter(s=>!kept.has(s)).length,oldest:oldest?.at??null,oldestMinutes:oldest?.ageMinutes??null,
   summary,tokens:(order==='closest'?far.reverse():far).slice(0,limit),withoutFairPrice:none,
   note:'Measured one after another in the background, not at one moment. Ask token_quote for the price right now. A gap to the fair price says nothing about where the stock goes.'}
 }
 return {tick,view}
}
