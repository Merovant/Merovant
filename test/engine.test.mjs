import test from 'node:test'
import assert from 'node:assert/strict'
import {step,order,settle,equity,newState,SMALLEST} from '../server/engine.mjs'
import {Config,templates,digest} from '../server/config.mjs'
const limits={maxTradeUsd:100000,maxWeightPct:100,minCashPct:0,maxTradesPerDay:100,maxDrawdownPct:100}
const T=Date.UTC(2026,11,21,15),cfg=(rules,l={})=>Config.parse({rules,limits:{...limits,...l}})
const go=(config,state,prices,now=T,more={})=>step({config,state,prices,now,...more})
const dca={kind:'dca',symbol:'NVDA',amountUsd:100,everyMinutes:60,count:2}
// What CoW Protocol reports for an order: both amounts in the smallest units, at the market price less a small cost.
const fill=(e,cost=0)=>e.side==='buy'?{sold:String(BigInt(e.cents)*10n**4n),bought:String(BigInt(Math.floor(e.cents*1e6/e.market*(1-cost)))*10n**12n)}:{sold:String(BigInt(e.micro)*10n**12n),bought:String(BigInt(Math.floor(e.micro*e.market/1e6*(1-cost)))*10n**4n)}
const signAll=(c,s,events,now=T,cost=0)=>events.filter(e=>e.kind==='order').map(e=>settle(s,c,e,'filled',now,fill(e,cost)))
const orders=r=>r.events.filter(e=>e.kind==='order')
test('templates are valid',()=>templates.forEach(t=>Config.parse(t.config)))
test('an order moves nothing until it is filled, and then the books take the real amounts',()=>{
 const c=cfg([dca]),s=newState(100000),r=go(c,s,{NVDA:10000}),[e]=orders(r)
 assert.equal(e.cents,10000);assert.equal(s.cash,100000);assert.deepEqual(s.positions,{})
 const t=settle(s,c,e,'filled',T,{sold:'100000000',bought:'990000000000000000'})
 assert.deepEqual(t,{kind:'trade',side:'buy',symbol:'NVDA',micro:990000,price:10101,cents:10000})
 assert.equal(s.cash,90000);assert.deepEqual(s.positions.NVDA,{micro:990000,cost:10000})
})
test('dca follows its schedule and stops',()=>{
 const c=cfg([dca]),s=newState(100000)
 signAll(c,s,go(c,s,{NVDA:10000}).events)
 assert.equal(go(c,s,{NVDA:10000},T+59*60000).events.length,0)
 const second=go(c,s,{NVDA:10000},T+60*60000).events;assert.equal(second[0].side,'buy');signAll(c,s,second)
 assert.match(go(c,s,{NVDA:10000},T+120*60000).events[0].reason,/finished/)
 assert.equal(s.cash,80000);assert.equal(s.positions.NVDA.micro,2e6)
})
test('a stock has one unfinished order at a time, and its cash is not promised twice',()=>{
 const c=cfg([{...dca,amountUsd:600,everyMinutes:5,count:9},{...dca,symbol:'AAPL',amountUsd:600}]),s=newState(100000)
 const waiting=[{symbol:'NVDA',side:'buy',cents:60000,exit:false,signed:false}],r=go(c,s,{NVDA:10000,AAPL:10000},T,{waiting})
 assert.deepEqual(orders(r).map(e=>[e.symbol,e.cents]),[['AAPL',40000]])
})
test('rebalance trades only outside the band',()=>{
 const c=cfg([{kind:'rebalance',targets:{NVDA:60},driftPp:5}]),s=newState(1000000)
 signAll(c,s,go(c,s,{NVDA:10000}).events);assert.equal(s.cash,400000)
 assert.equal(orders(go(c,s,{NVDA:10500})).length,0)
 const r=go(c,s,{NVDA:13000});assert.equal(r.events[0].side,'sell');signAll(c,s,r.events)
 const total=equity(s,{NVDA:13000});assert.ok(Math.abs(s.cash/total-.4)<.001)
})
test('limits cap orders and explain blocks once',()=>{
 const c=cfg([{...dca,amountUsd:5000,everyMinutes:5,count:50}],{maxTradeUsd:3000,maxWeightPct:50,minCashPct:10}),s=newState(1000000),px={NVDA:10000}
 let r=go(c,s,px);assert.equal(r.events[0].cents,300000);signAll(c,s,r.events)
 r=go(c,s,px,T+3e5);assert.equal(r.events[0].cents,200000);signAll(c,s,r.events)
 assert.match(go(c,s,px,T+6e5).events[0].reason,/50% limit/)
 assert.equal(go(c,s,px,T+9e5).events.length,0)
})
test('daily order limit resets on the next day',()=>{
 const c=cfg([{...dca,everyMinutes:5,count:9}],{maxTradesPerDay:1}),s=newState(100000)
 signAll(c,s,go(c,s,{NVDA:10000}).events);assert.match(go(c,s,{NVDA:10000},T+3e5).events[0].reason,/daily limit/)
 assert.equal(go(c,s,{NVDA:10000},T+864e5).events[0].kind,'order')
})
test('trigger fires once, exits sell everything even at the day limit',()=>{
 const c=cfg([{kind:'exit',symbol:'NVDA',stopLossPct:5},{kind:'trigger',symbol:'NVDA',side:'buy',when:'below',priceUsd:100,amountUsd:500}],{maxTradesPerDay:1}),s=newState(100000)
 assert.match(go(c,s,{NVDA:10100}).events[0].reason,/Waiting/)
 signAll(c,s,go(c,s,{NVDA:10000}).events);assert.equal(s.positions.NVDA.micro,5e6)
 const out=go(c,s,{NVDA:9400}).events;assert.match(out[0].reason,/Stop loss/);assert.equal(out[0].exit,true);signAll(c,s,out)
 assert.deepEqual(s.positions,{});assert.equal(go(c,s,{NVDA:9000}).events.length,0)
})
test('a protective sale does not wait behind an unsigned purchase, and is not written twice',()=>{
 const c=cfg([{kind:'exit',symbol:'NVDA',stopLossPct:5}]),make=()=>({...newState(50000),positions:{NVDA:{micro:5e6,cost:50000}}})
 const w=x=>({symbol:'NVDA',side:'buy',cents:1000,exit:false,signed:false,...x}),n=waiting=>orders(go(c,make(),{NVDA:9000},T,{waiting})).length
 assert.equal(n([w()]),1);assert.equal(n([w({side:'sell',exit:true})]),0);assert.equal(n([w({side:'sell',signed:true})]),0)
})
test('a no from the owner holds: no new protective sale for a day, no new trigger',()=>{
 const c=cfg([{kind:'exit',symbol:'NVDA',stopLossPct:5},{kind:'trigger',symbol:'AAPL',side:'buy',when:'below',priceUsd:100,amountUsd:50}]),s={...newState(50000),positions:{NVDA:{micro:5e6,cost:50000}}},px={NVDA:9000,AAPL:9000}
 const [sale,buy]=orders(go(c,s,px));assert.equal(settle(s,c,sale,'declined',T),null);settle(s,c,buy,'declined',T)
 assert.equal(s.positions.NVDA.micro,5e6);assert.equal(orders(go(c,s,px,T+3600000)).length,0)
 assert.deepEqual(orders(go(c,s,px,T+864e5)).map(e=>e.symbol),['NVDA'])
 // Nobody answered: the trigger may ask again.
 settle(s,c,{...buy,rule:digest(c.rules[1]).slice(0,16)},'expired',T);assert.ok(orders(go(c,s,px,T+864e5)).some(e=>e.symbol==='AAPL'))
})
test('drawdown halts the fund',()=>{
 const c=cfg([{...dca,amountUsd:1000}],{maxDrawdownPct:10}),s=newState(100000)
 signAll(c,s,go(c,s,{NVDA:10000}).events);assert.equal(go(c,s,{NVDA:8000}).halt,true)
})
test('momentum ignores the current day and compares shares, not tokens',()=>{
 const c=cfg([{kind:'momentum',symbols:['NVDA','TSLA'],lookbackDays:1,gapPct:3,shiftPct:10,everyMinutes:60}])
 const daily={NVDA:[{date:'2026-12-18',price:100},{date:'2026-12-21',price:1}],TSLA:[{date:'2026-12-18',price:100},{date:'2026-12-21',price:900}]}
 const e=go(c,newState(100000),{NVDA:20000,TSLA:90000},T,{daily,stocks:{NVDA:10500,TSLA:10000}}).events[0]
 assert.equal(e.symbol,'NVDA');assert.match(e.reason,/5\.0 points/);assert.equal(e.market,20000)
})
test('an agent order is trimmed or refused, never let through',()=>{
 const c=cfg([{kind:'agent',symbols:['NVDA']}],{maxTradeUsd:100}),s=newState(100000),ask=o=>order({config:c,state:s,prices:{NVDA:10000},now:T,symbol:'NVDA',side:'buy',cents:50000,reason:'x',...o})
 assert.equal(ask().events[0].cents,10000)
 assert.match(ask({side:'sell'}).refused,/holds no NVDA/);assert.match(ask({cents:SMALLEST-1}).refused,/below \$10/)
 assert.match(ask({waiting:[{symbol:'NVDA',side:'buy',cents:1,signed:false}]}).refused,/already waits/)
})
test('random runs never create money, go negative or break limits',()=>{
 let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647
 for(let run=0;run<200;run++){
  const c=cfg([{kind:'rebalance',targets:{NVDA:40,TSLA:30},driftPp:1},{kind:'momentum',symbols:['NVDA','TSLA'],lookbackDays:1,gapPct:.1,shiftPct:20,everyMinutes:5}],{minCashPct:10,maxWeightPct:50}),cost=rnd()*.03
  const s=newState(10000+Math.floor(rnd()*1e8)),px={NVDA:14166,TSLA:37764},daily={NVDA:[{date:'2026-12-01',price:140}],TSLA:[{date:'2026-12-01',price:380}]}
  for(let i=0;i<40;i++){
   for(const k in px)px[k]=Math.max(1,Math.round(px[k]*(.95+rnd()*.1)))
   const before=equity(s,px),r=go(c,s,px,T+i*3e5,{daily}),spent=orders(r).filter(e=>e.side==='buy').reduce((n,e)=>n+e.cents,0)
   assert.ok(s.cash-spent>=Math.floor(before*.1)-2||!spent,'the reserve stays')
   for(const e of orders(r))assert.ok(e.cents>=SMALLEST)
   signAll(c,s,r.events,T,cost)
   assert.ok(equity(s,px)<=before+4);assert.ok(s.cash>=0)
   for(const p of Object.values(s.positions))assert.ok(Number.isSafeInteger(p.micro)&&p.micro>0&&p.cost>=0)
  }
 }
})
test('config rejects impossible rules',()=>{
 for(const [rules,l] of [[[dca,dca]],[[{kind:'rebalance',targets:{NVDA:60,TSLA:50},driftPp:5}]],[[{kind:'exit',symbol:'NVDA'}]],[[{...dca,symbol:'XXX'}]],[[{...dca,symbol:'MS'}]],[[{...dca,amountUsd:5}]],[[{kind:'rebalance',targets:{NVDA:60},driftPp:5}],{maxWeightPct:50}],[[{...dca,extra:1}]]])assert.throws(()=>cfg(rules,l))
})
