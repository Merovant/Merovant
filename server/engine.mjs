// Pure decision engine. It reads a fund and the prices, and says which orders to write. It never fills anything:
// cash and positions change only when settle() is told what CoW Protocol really exchanged for an order the owner signed.
// Cash and prices are integer cents, holdings are integer millionths of a token.
import {digest} from './config.mjs'
const MICRO=1e6,DAY=86400000
export const SMALLEST=1000 // cents: below $10 the cost of the network eats the order
export const value=(micro,px)=>Math.floor(micro*px/MICRO)
export const equity=(s,prices)=>Object.entries(s.positions).reduce((sum,[k,p])=>sum+value(p.micro,prices[k]),s.cash)
export const newState=cents=>({cash:cents,positions:{},rules:{},day:'',trades:0,peak:cents,said:{}})
const usd=c=>'$'+(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const cents=x=>Math.round(x*100)

// Limits and the drawdown pause. Rules and AI agents write orders at the same desk, so neither can step around a limit.
// waiting: orders of this fund that are not finished: [{symbol,side,cents,exit,signed}].
function desk({config,state:s,prices,now,out,waiting=[]}){
 const {limits}=config,day=new Date(now).toISOString().slice(0,10),total=equity(s,prices)
 if(s.day!==day){s.day=day;s.trades=0}
 // Cash that signed and unsigned purchases already count on. Money from a sale counts only once it has arrived.
 let free=s.cash-waiting.filter(w=>w.side==='buy').reduce((n,w)=>n+w.cents,0),refusal=null
 const taken=new Set(waiting.map(w=>w.symbol))
 const say=(key,topic,reason,extra={})=>{
  refusal=reason
  if(s.said[key]===topic)return // repeat of the last statement by this rule
  s.said[key]=topic
  out.push({kind:'decision',reason,...extra})
 }
 function write(key,{side,symbol,want,units=null,reason,rule=null,exit=false,all=false}){
  const px=prices[symbol],pos=s.positions[symbol]||{micro:0,cost:0},others=waiting.filter(w=>w.symbol===symbol)
  // One order per stock at a time. A protective exit takes the place of orders nobody signed yet.
  if(exit?others.some(w=>w.exit||w.signed&&w.side==='sell'):taken.has(symbol)){refusal=others.some(w=>w.signed)?'An order for '+symbol+' in this fund is signed and not finished yet. Wait until it is filled, or the owner cancels it.':'An order for '+symbol+' already waits in this fund. The owner has to sign or decline it first.';return false}
  if(!exit&&s.trades>=limits.maxTradesPerDay){say(key,'day-limit','Blocked. The daily limit of '+limits.maxTradesPerDay+' orders is used up.',{symbol});return false}
  let micro=null,amount
  if(side==='buy'){
   const room={trade:cents(limits.maxTradeUsd),cash:free-Math.ceil(total*limits.minCashPct/100),weight:Math.floor(total*limits.maxWeightPct/100)-value(pos.micro,px)}
   amount=Math.min(want,...Object.values(room))
   if(amount<SMALLEST){
    const why=Object.keys(room).find(k=>room[k]===amount)
    say(key,'blocked-'+why,why==='cash'?'Blocked. The cash reserve of '+limits.minCashPct+'% must stay untouched.':why==='weight'?'Blocked. '+symbol+' is already at the '+limits.maxWeightPct+'% limit.':'Skipped. The order is below '+usd(SMALLEST)+'.',{symbol})
    return false
   }
   free-=amount
  }else{
   if(!pos.micro){say(key,'nothing-held','Nothing to sell. The fund holds no '+symbol+'.',{symbol});return false}
   // units: an agent named a number of tokens. Going through cents and back would sell a little more or less than that.
   const most=Math.ceil((all?cents(limits.maxTradeUsd):Math.min(want,cents(limits.maxTradeUsd)))*MICRO/px)
   micro=exit?pos.micro:Math.min(pos.micro,units===null?most:Math.min(units,Math.ceil(cents(limits.maxTradeUsd)*MICRO/px)))
   amount=value(micro,px)
   if(amount<SMALLEST){say(key,'small','Skipped. The order is below '+usd(SMALLEST)+'.',{symbol});return false}
  }
  taken.add(symbol)
  s.trades++
  delete s.said[key]
  out.push({kind:'order',side,symbol,cents:amount,...(micro===null?{}:{micro}),market:px,reason,rule,...(exit?{exit:true}:{})})
  return true
 }
 const breached=()=>{
  s.peak=Math.max(s.peak,total)
  if(total>s.peak*(1-limits.maxDrawdownPct/100))return false
  out.push({kind:'manager',reason:'Fund paused. Value fell '+((1-total/s.peak)*100).toFixed(1)+'% from its peak, the limit is '+limits.maxDrawdownPct+'%.'})
  return true
 }
 return {say,write,breached,refusal:()=>refusal,day,total}
}

// One order from an AI agent. It is written within the limits, trimmed to them, or refused with the reason.
export function order({config,state,prices,now,waiting,symbol,side,cents,units=null,all=false,reason}){
 const events=[],d=desk({config,state,prices,now,waiting,out:events})
 if(d.breached())return {events,halt:true,refused:events.at(-1).reason}
 const done=d.write('agent:'+symbol,{side,symbol,want:cents,units,all,reason})
 return {events,halt:false,refused:done?null:d.refusal()}
}

// prices: the token in cents. stocks: the share in cents, for comparing with its daily closes.
export function step({config,state:s,prices,stocks=prices,daily={},now,waiting}){
 const out=[],{say,write,breached,day,total}=desk({config,state:s,prices,now,waiting,out})
 if(breached())return {events:out,halt:true}
 // Protective exits run first, whatever their order in the config.
 const ordered=[...config.rules].sort((a,b)=>(b.kind==='exit')-(a.kind==='exit'))
 for(const r of ordered){
  const key=digest(r).slice(0,16),mem=s.rules[key]??={}
  if(now<(mem.quiet??0))continue
  const ask=o=>write(key,{rule:key,...o})
  if(r.kind==='exit'){
   const p=s.positions[r.symbol]
   if(!p)continue
   const gain=(value(p.micro,prices[r.symbol])/p.cost-1)*100
   if(r.stopLossPct!==undefined&&gain<=-r.stopLossPct)ask({side:'sell',symbol:r.symbol,exit:true,reason:'Stop loss. '+r.symbol+' is '+gain.toFixed(1)+'% against its cost.'})
   else if(r.takeProfitPct!==undefined&&gain>=r.takeProfitPct)ask({side:'sell',symbol:r.symbol,exit:true,reason:'Take profit. '+r.symbol+' is up '+gain.toFixed(1)+'% on its cost.'})
  }
  if(r.kind==='dca'){
   mem.done??=0
   if(mem.done>=r.count){say(key,'finished','Schedule finished after '+r.count+' orders.',{symbol:r.symbol});continue}
   if(now<(mem.next??0))continue
   if(ask({side:'buy',symbol:r.symbol,want:cents(r.amountUsd),reason:'Scheduled purchase '+(mem.done+1)+' of '+r.count+'.'}))mem.done++
   mem.next=now+r.everyMinutes*60000
  }
  if(r.kind==='trigger'){
   if(mem.done)continue
   const px=prices[r.symbol],level=cents(r.priceUsd)
   if(r.when==='below'?px<=level:px>=level){
    if(ask({side:r.side,symbol:r.symbol,want:cents(r.amountUsd),reason:r.symbol+'on at '+usd(px)+' reached the '+usd(level)+' trigger.'}))mem.done=true
   }else say(key,'waiting','Waiting. '+r.symbol+'on at '+usd(px)+' is not '+r.when+' '+usd(level)+'.',{symbol:r.symbol})
  }
  if(r.kind==='rebalance'){
   const gaps=Object.entries(r.targets).map(([symbol,target])=>{
    const held=value(s.positions[symbol]?.micro||0,prices[symbol]),weight=held/total*100
    return {symbol,target,weight,delta:Math.round(total*target/100)-held}
   }).filter(g=>Math.abs(g.weight-g.target)>=r.driftPp).sort((a,b)=>a.delta-b.delta)
   if(!gaps.length)say(key,'in-band','Held. Every weight is within '+r.driftPp+' points of its target.')
   for(const g of gaps)ask({side:g.delta<0?'sell':'buy',symbol:g.symbol,want:Math.abs(g.delta),reason:g.symbol+' weight '+g.weight.toFixed(1)+'%, target '+g.target+'% ± '+r.driftPp+'.'})
  }
  if(r.kind==='momentum'){
   if(now<(mem.next??0))continue
   const ranked=r.symbols.map(symbol=>{
    // Only closes from earlier days count as the past.
    const past=(daily[symbol]||[]).filter(v=>v.date<day),ref=past.at(-r.lookbackDays)
    return ref&&{symbol,ret:(stocks[symbol]/100/ref.price-1)*100}
   })
   if(ranked.some(x=>!x)){say(key,'no-history','Skipped. Not enough daily closes for '+r.lookbackDays+' days.');continue}
   ranked.sort((a,b)=>b.ret-a.ret)
   mem.next=now+r.everyMinutes*60000
   const top=ranked[0],low=ranked.at(-1),gap=top.ret-low.ret
   if(gap<r.gapPct){say(key,'narrow','Held. The '+r.lookbackDays+'-day gap is '+gap.toFixed(1)+' points, below '+r.gapPct+'.');continue}
   const want=Math.round(total*r.shiftPct/100),reason=top.symbol+' leads '+low.symbol+' by '+gap.toFixed(1)+' points over '+r.lookbackDays+' days.'
   if(s.positions[low.symbol])ask({side:'sell',symbol:low.symbol,want,reason})
   ask({side:'buy',symbol:top.symbol,want,reason})
  }
 }
 return {events:out,halt:false}
}

// An order of the fund ended. Filled: the books take what was really exchanged, in the smallest units of both tokens. Otherwise the rule learns whether to ask again.
export function settle(s,config,{symbol,side,rule,exit},outcome,now,{sold,bought}={}){
 if(outcome==='filled'){
  const usdc=n=>Number((BigInt(n)+5000n)/10000n),tokens=n=>Number(BigInt(n)/10n**12n),pos=s.positions[symbol]||{micro:0,cost:0}
  let micro,amount
  if(side==='buy'){
   micro=tokens(bought);amount=usdc(sold)
   s.cash-=amount
   s.positions[symbol]={micro:pos.micro+micro,cost:pos.cost+amount}
  }else{
   micro=tokens(sold);amount=usdc(bought)
   const part=pos.micro?Math.min(1,micro/pos.micro):1,cost=Math.round(pos.cost*part)
   s.cash+=amount
   s.realized=(s.realized||0)+amount-cost
   if(pos.micro-micro<=1)delete s.positions[symbol];else s.positions[symbol]={micro:pos.micro-micro,cost:pos.cost-cost}
  }
  return {kind:'trade',side,symbol,micro,price:micro?Math.round(amount*MICRO/micro):0,cents:amount}
 }
 const mem=rule&&s.rules[rule],kind=config.rules.find(r=>digest(r).slice(0,16)===rule)?.kind
 if(mem&&kind){
  // 'withdrawn' means the fund took the order back itself. A no from the owner holds for a day. A price trigger that was answered with no stays answered.
  if(['declined','cancelled'].includes(outcome)){if(exit||kind==='rebalance'||kind==='momentum')mem.quiet=now+DAY}
  else{
   if(kind==='trigger')mem.done=false
   if(outcome==='failed')mem.quiet=now+600000
  }
 }
 return null
}
