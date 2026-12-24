// Thousands of random steps over the real store: rules write orders, an agent writes orders, the owner signs or says no.
// After every step the money still adds up. The seed is fixed, so a failure repeats.
import test from 'node:test'
import assert from 'node:assert/strict'
import {openStore} from '../server/store.mjs'
import {step,order,equity,value,SMALLEST} from '../server/engine.mjs'
import {Config} from '../server/config.mjs'
const SYMS=['NVDA','AAPL','MSFT','TSLA'],DAY=86400000
const random=seed=>()=>{seed=seed+0x6d2b79f5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}
const rules=[{kind:'agent',symbols:SYMS},{kind:'dca',symbol:'NVDA',amountUsd:60,everyMinutes:60,count:1000},{kind:'rebalance',targets:{AAPL:30,MSFT:20},driftPp:3},
 {kind:'momentum',symbols:['NVDA','TSLA'],lookbackDays:2,gapPct:2,shiftPct:10,everyMinutes:120},{kind:'trigger',symbol:'TSLA',side:'buy',when:'below',priceUsd:200,amountUsd:100},
 {kind:'exit',symbol:'NVDA',stopLossPct:8,takeProfitPct:12},{kind:'exit',symbol:'MSFT',stopLossPct:6}]
function play(seed,steps){
 const r=random(seed),pick=list=>list[Math.floor(r()*list.length)],store=openStore(':memory:')
 const limits={maxTradeUsd:pick([80,250,600]),maxWeightPct:pick([35,60,100]),minCashPct:pick([0,5,20]),maxTradesPerDay:pick([2,6,30]),maxDrawdownPct:pick([20,60])}
 const config=Config.parse({rules:limits.maxWeightPct<35?rules.filter(x=>x.kind!=='rebalance'):rules,limits:{...limits,minCashPct:Math.min(limits.minCashPct,20)}})
 let now=Date.UTC(2030,0,7,15);const px={NVDA:13000,AAPL:21137,MSFT:41999,TSLA:19900},daily={NVDA:[],TSLA:[]},held={},seen={order:0,filled:0,sold:0,refused:0}
 const id=store.create({owner:'0x'+'1'.repeat(40),name:'Random',budget:200000,config,now}).id
 const check=()=>{
  const f=store.fund(id)
  assert.ok(Number.isSafeInteger(f.state.cash)&&f.state.cash>=0,'seed '+seed+': cash '+f.state.cash)
  for(const s of SYMS)assert.equal(f.state.positions[s]?.micro??0,held[s]??0,'seed '+seed+': '+s)
 }
 // One decision, then the limits are checked against the books it was made from.
 const decide=run=>store.run(id,now,f=>{
  const before=structuredClone(f.state),total=equity(before,px),open=store.waiting(id),result=run(f)
  let free=before.cash-open.filter(w=>w.side==='buy').reduce((n,w)=>n+w.cents,0),count=before.day===new Date(now).toISOString().slice(0,10)?before.trades:0
  for(const e of result.events.filter(e=>e.kind==='order')){
   seen.order++;count++
   const say='seed '+seed+': '+JSON.stringify({e,limits,total,free})
   assert.ok(e.cents>=SMALLEST,say)
   if(!e.exit){assert.ok(count<=config.limits.maxTradesPerDay,say);assert.ok(e.cents<=config.limits.maxTradeUsd*100+Math.ceil(px[e.symbol]/1e6),say)}
   assert.ok(!open.some(w=>w.symbol===e.symbol&&(e.side==='buy'||w.signed&&w.side==='sell')),'one order per stock: '+say)
   if(e.side==='buy'){
    free-=e.cents
    assert.ok(free>=Math.ceil(total*config.limits.minCashPct/100),say)
    assert.ok(value(held[e.symbol]??0,px[e.symbol])+e.cents<=Math.floor(total*config.limits.maxWeightPct/100),say)
   }else assert.ok(e.micro<=(held[e.symbol]??0),say)
  }
  return {...result,total:equity(f.state,px)}
 })
 for(let i=0;i<steps;i++){
  now+=Math.floor(r()*3*3600000)
  if(r()<.05)now+=DAY
  for(const s of SYMS)px[s]=Math.max(500,Math.round(px[s]*(1+(r()-.5)*.08)))
  for(const s of ['NVDA','TSLA'])daily[s].push({date:new Date(now-DAY).toISOString().slice(0,10),price:px[s]/100*(1+(r()-.5)*.1)})
  const roll=r()
  if(roll<.35)decide(f=>step({config:f.config,state:f.state,prices:px,daily,now,waiting:store.waiting(id)}))
  else if(roll<.55){
   const symbol=pick(SYMS),side=pick(['buy','sell']),units=side==='sell'?pick([Math.floor(r()*3e6),held[symbol]??1e6]):null
   decide(f=>{const o=order({config:f.config,state:f.state,prices:px,now,waiting:store.waiting(id),symbol,side,units,cents:side==='buy'?Math.floor(r()*90000):Math.round(units*px[symbol]/1e6),reason:'Random step.'});if(o.refused)seen.refused++;return o})
  }else if(roll<.99){
   const open=store.waiting(id);if(!open.length)continue
   const o=store.order(pick(open).id),how=r()
   if(how<.15)store.moveOrder(o.id,o.status,pick(['declined','expired']),o.body,now)
   else if(o.status==='proposed'&&how<.35)store.moveOrder(o.id,'proposed','open',o.body,now)
   else{
    // Filled, a little better or worse than the price of the moment. A buy spends exactly what was signed.
    const n=Number(o.amount),slip=1+(r()-.5)*.04
    const sold=o.side==='buy'?BigInt(Math.round(n*1e6)):BigInt(Math.round(n*1e6))*10n**12n
    const bought=o.side==='buy'?BigInt(Math.max(1,Math.floor(n*100/px[o.symbol]*slip*1e6)))*10n**12n:BigInt(Math.max(1,Math.floor(n*px[o.symbol]*slip*1e4)))
    store.moveOrder(o.id,o.status,'filled',{sold:String(sold),bought:String(bought)},now)
    const micro=Number((o.side==='buy'?bought:sold)/10n**12n),after=(held[o.symbol]??0)+(o.side==='buy'?micro:-micro)
    held[o.symbol]=after<=1&&o.side==='sell'?0:after;seen.filled++;if(o.side==='sell')seen.sold++
   }
  }else store.setStatus(id,'active',now)
  if(store.fund(id).status==='paused'&&r()<.5)store.setStatus(id,'active',now)
  check()
  if(i%200===199||i===steps-1)assert.equal(store.verify(id).ok,true,'seed '+seed)
 }
 store.close()
 return seen
}
test('random rules, agent orders and fills keep cash, limits, receipts and positions right',()=>{
 const total={order:0,filled:0,sold:0,refused:0}
 for(let seed=1;seed<=8;seed++)for(const [k,v] of Object.entries(play(seed,500)))total[k]+=v
 assert.ok(total.order>300&&total.filled>200&&total.sold>30&&total.refused>50,'the run did something: '+JSON.stringify(total))
})
