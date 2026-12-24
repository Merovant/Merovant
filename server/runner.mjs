// Looks at active funds during the regular US session and writes the orders their rules ask for. The owner signs them, nothing is bought or sold here.
import {step,equity,order} from './engine.mjs'
import {createPrices} from './prices.mjs'
import {symbolsOf,automatic,agentRule} from './config.mjs'
import {closingMinute} from './calendar.mjs'
const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
export function sessionOpen(now){
 const p=Object.fromEntries(clock.formatToParts(now).map(x=>[x.type,x.value])),m=p.hour*60+ +p.minute
 return m>=570&&m<closingMinute(+p.year,+p.month,+p.day)
}
// The session in words and as times: when trading ends today, or when it starts next. Short days and holidays included.
const dayName=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'})
export function marketClock(now){
 const p=Object.fromEntries(clock.formatToParts(now).map(x=>[x.type,+x.value])),minute=p.hour*60+p.minute,hours=m=>Math.floor(m/60)+':'+String(m%60).padStart(2,'0')
 const today=Date.UTC(p.year,p.month-1,p.day),end=t=>{const d=new Date(t);return closingMinute(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate())}
 // New York is four or five hours behind UTC. The right guess is the one its own clock agrees with.
 const at=(t,m)=>{const guess=t+(m+240)*60000,q=Object.fromEntries(clock.formatToParts(guess).map(x=>[x.type,+x.value]));return new Date(q.hour*60+q.minute===m?guess:guess+3600000).toISOString()}
 const close=end(today)
 if(minute>=570&&minute<close)return {open:true,closesAt:at(today,close),note:'Open until '+hours(close)+' New York'+(close<960?', a short day':'')}
 let day=today
 if(minute>=570||!close)do day+=86400000;while(!end(day))
 return {open:false,opensAt:at(day,570),note:(close||day===today?'Closed now':'No trading today')+'. Opens '+dayName.format(day)+' at 9:30 New York'+(end(day)<960?' and closes early, at '+hours(end(day)):'')}
}
// A quote is good enough to trade on when it is live and under 20 minutes old. That also covers an unplanned closing.
export const tradable=(q,now)=>!!q&&!q.cached&&now-q.time*1000<1200000&&sessionOpen(now)
const breathe=()=>new Promise(r=>setImmediate(r))
export const centsOf=rows=>Object.fromEntries(rows.map(q=>[q.symbol,Math.round(q.values.at(-1).price*100)]))
// The run that writes orders. trades(owner): may this wallet place real orders at all.
export function createRunner({store,quotes,swap,trades=()=>true,now=Date.now,log=console}){
 let busy=false,last=null
 const pricesOf=createPrices({quotes,swap,now})
 const seen=(events,bySymbol)=>events.map(e=>e.symbol?{...e,quoteAt:bySymbol[e.symbol].time*1000}:e)
 async function tick(){
  if(busy)return
  busy=true
  const report={at:now(),open:sessionOpen(now()),ran:0,waiting:0,failed:0}
  try{
   store.settleFunds(now())
   // Without the right to sign, an order would only wait in vain.
   const all=store.active(),ids=all.filter(f=>trades(f.owner)).map(f=>f.id)
   report.waiting=all.length-ids.length
   if(ids.length&&report.open){
    const needs=f=>[...new Set([...symbolsOf(automatic(f.config)),...Object.keys(f.state.positions)])]
    const {rows,bySymbol,stocks,tokens}=await pricesOf(ids.flatMap(id=>needs(store.fund(id)))),daily=Object.fromEntries(rows.map(q=>[q.symbol,q.values])),at=now()
    let since=performance.now()
    for(const id of ids){
     // Hundreds of funds must not hold up the site: visitors are answered between short stretches of work.
     if(performance.now()-since>20){await breathe();since=performance.now()}
     try{
      if(needs(store.fund(id)).some(k=>!tokens[k]||!tradable(bySymbol[k],at))){report.waiting++;continue}
      store.run(id,at,f=>{
       const r=step({config:f.config,state:f.state,prices:tokens,stocks,daily,now:at,waiting:store.waiting(id)})
       return {...r,events:seen(r.events,bySymbol),total:equity(f.state,tokens)}
      })
      report.ran++
     }catch(e){report.failed++;log.error('fund '+id,e)}
    }
   }else report.waiting=all.length
  }catch(e){report.error=true;log.error('tick',e)}
  finally{busy=false;last=report}
  return report
 }
 // An order an AI agent writes for a fund. It is trimmed to the limits, then waits for the signature like any other.
 // amount: USDC to spend, or tokens to sell. once: returns the stored answer of a repeated request, inside the same transaction.
 async function write(id,{symbol,side,amount,reason,agent,once,done}){
  const refuse=message=>{throw Object.assign(Error(message),{status:409})}
  if(!trades(store.fund(id).owner))refuse('Real orders are not open to this wallet')
  const {bySymbol,tokens}=await pricesOf([symbol,...Object.keys(store.fund(id).state.positions)]),at=now()
  let reply=null
  const events=store.run(id,at,f=>{
   const before=once?.()
   if(before){reply=before;return null}
   const rule=agentRule(f.config)
   if(!rule)refuse('This fund does not let an AI agent write orders. Its owner can add the rule "Let your AI agent write orders" on the site')
   if(!rule.symbols.includes(symbol))refuse('The owner allows this agent to write orders for '+rule.symbols.join(', ')+' only')
   if([symbol,...Object.keys(f.state.positions)].some(k=>!tokens[k]))refuse('A price is missing right now. Try again in a few minutes')
   const cents=side==='buy'?Math.round(amount*100):Math.round(amount*tokens[symbol])
   const r=order({config:f.config,state:f.state,prices:tokens,now:at,waiting:store.waiting(id),symbol,side,cents,...(side==='sell'?{units:Math.round(amount*1e6)}:{}),reason})
   reply={wanted:cents,refused:r.refused,...(r.halt?{fundPaused:true}:{})}
   return {...r,events:seen(r.events,bySymbol).map(e=>({...e,agent})),total:equity(f.state,tokens)}
  })
  if(!events){if(!reply){const {status}=store.fund(id);refuse('The fund is '+status+(status==='closed'?'. Nothing more can be written for it':'. Only its owner can resume it'))};return reply}
  const e=events.find(e=>e.kind==='order'),out=e?{order:e.order,trimmed:e.cents<reply.wanted-2}:{refused:reply.refused,...(reply.fundPaused?{fundPaused:true}:{})}
  return done?done(out):out
 }
 return {tick,write,pricesOf,status:()=>({open:sessionOpen(now()),last})}
}
