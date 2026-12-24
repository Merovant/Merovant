import test from 'node:test'
import assert from 'node:assert/strict'
import {createRadar} from '../server/radar.mjs'
import {TOKENS} from '../server/tokens.mjs'
const MIN=60000,HOUR=60*MIN,T0=Date.UTC(2026,11,23,15),ALL=Object.keys(TOKENS),quiet={warn(){},error(){},log(){}}
const err=(status,message='x')=>Object.assign(Error(message),{status})
// A stand-in for swap with a clock moved by hand. w.answer may throw or change the quote.
function world(set={}){
 const w={t:T0,asked:[],running:0,most:0,loss:{},answer:null,...set}
 w.swap={list:()=>({tokens:(w.tokens||ALL).map(symbol=>({symbol,token:symbol+'on'}))}),quote:async q=>{
  w.asked.push({...q,at:w.t});w.running++;w.most=Math.max(w.most,w.running)
  try{
   await w.gate
   const lossPct=w.loss[q.symbol]??1,v={symbol:q.symbol,token:q.symbol+'on',fair:{priceUsd:100,at:new Date(w.t-MIN).toISOString(),basis:'stock',old:false},pool:{priceUsd:100+lossPct,venues:[]},lossPct,verdict:'ok',note:'Close to the fair price.',signable:true,at:new Date(w.t).toISOString()}
   return w.answer?await w.answer(q,v):v
  }finally{w.running--}
 }}
 w.radar=createRadar({swap:w.swap,now:()=>w.t,log:quiet})
 w.minutes=async n=>{for(let i=0;i<n;i++){await w.radar.tick();w.t+=MIN}}
 return w
}
const perHour=(asked)=>Math.max(...asked.map((a,i)=>{let n=0;for(let j=i;j<asked.length&&asked[j].at<a.at+HOUR;j++)n++;return n}))

test('a whole day: one token a minute, all 39 covered, never more than 60 questions an hour',async()=>{
 const w=world({answer:(q,v)=>{if(q.symbol==='KO')throw err(404);return v}})
 await w.minutes(39)
 assert.equal(new Set(w.asked.map(a=>a.symbol)).size,39);assert.equal(w.radar.view().measured,38)
 await w.minutes(24*60-39)
 assert.equal(w.asked.length,1440);assert.equal(perHour(w.asked),60);assert.equal(w.most,1)
 const v=w.radar.view({limit:39});assert.equal(v.measured,38);assert.ok(v.oldestMinutes<=39);assert.equal(v.neverMeasured,1)
 assert.deepEqual(w.asked[0],{symbol:'NVDA',side:'buy',amount:'100',at:T0})
})
test('a busy exchange: the pauses grow to a quarter of an hour, and one good answer ends them',async()=>{
 for(const answer of [()=>{throw err(429)},()=>{throw err(503)},(q,v)=>({...v,late:true})]){
  const w=world({answer});await w.minutes(120)
  const gaps=w.asked.slice(1).map((a,i)=>(a.at-w.asked[i].at)/MIN)
  assert.deepEqual(gaps.slice(0,5),[2,4,8,15,15]);assert.equal(Math.max(...gaps),15);assert.equal(w.radar.view().measured,0,'an old answer is not a measurement')
  assert.equal(new Set(w.asked.map(a=>a.symbol)).size,w.asked.length,'each try takes another token')
  w.answer=null;w.asked.length=0;await w.minutes(30);assert.ok(w.asked.length>14)
  assert.equal(w.asked.at(-1).at-w.asked.at(-2).at,MIN)
 }
})
test('quotes from the pools alone twice in a row slow the radar down, but all tokens still fit into three hours',async()=>{
 const w=world({answer:(q,v)=>({...v,signable:false})});await w.minutes(180)
 assert.ok(perHour(w.asked)<=20);const v=w.radar.view();assert.equal(v.measured,39);assert.equal(v.tooOld,0)
})
test('two ticks never overlap, and extra ticks ask nothing',async()=>{
 let open;const w=world({gate:new Promise(r=>{open=r})}),first=w.radar.tick()
 w.t+=5*MIN;assert.deepEqual(await w.radar.tick(),{waiting:'busy'});assert.equal(w.asked.length,1)
 open();await first;await w.radar.tick();for(let i=0;i<40;i++){w.t+=1000;await w.radar.tick()}
 assert.equal(w.asked.length,2);assert.equal(w.most,1)
})
test('a token that fails keeps its last measurement until that is three hours old',async()=>{
 const w=world({tokens:['NVDA','AAPL']});await w.minutes(2)
 w.answer=(q,v)=>{if(q.symbol==='NVDA')throw Error('boom');return v}
 await w.minutes(170);let v=w.radar.view();assert.equal(v.measured,2);assert.ok(v.oldestMinutes>=170);assert.equal(v.oldest,new Date(T0).toISOString())
 await w.minutes(12);v=w.radar.view();assert.deepEqual(v.tokens.map(r=>r.symbol),['AAPL']);assert.equal(v.tooOld,1)
})
test('the order goes by distance in both directions, and no fair price stands apart',async()=>{
 const w=world({tokens:['NVDA','AAPL','TSLA','KO'],loss:{NVDA:.5,AAPL:-3,TSLA:2},answer:(q,v)=>q.symbol==='KO'?{...v,fair:null,lossPct:null,verdict:'stop'}:v})
 await w.minutes(4);const n=w.asked.length,v=w.radar.view()
 assert.deepEqual(v.tokens.map(r=>r.symbol),['AAPL','TSLA','NVDA']);assert.deepEqual(v.withoutFairPrice.map(r=>r.symbol),['KO'])
 assert.deepEqual(w.radar.view({order:'closest',limit:1}).tokens.map(r=>r.symbol),['NVDA'])
 assert.match(v.summary,/^4 of 4 tokens .* 4 minutes ago\. Furthest from fair: AAPLon, 3\.00% below\. Closest: NVDAon, 0\.50% above\.$/)
 assert.equal(w.asked.length,n,'a look asks nobody')
 for(const k of ['symbol','token','priceUsd','fairUsd','lossPct','verdict','note','basis','at','ageMinutes'])assert.ok(k in v.tokens[0],k)
})
test('nothing measured and broken answers: said plainly, never thrown',async()=>{
 const w=world();assert.match(w.radar.view().summary,/No fresh/)
 for(const answer of [()=>({}),()=>null,(q,v)=>({...v,at:'never'}),(q,v)=>({...v,at:new Date(w.t-HOUR).toISOString()}),(q,v)=>({...v,pool:{priceUsd:NaN}}),()=>{throw null}]){w.answer=answer;await w.radar.tick();w.t+=MIN}
 assert.equal(w.radar.view().measured,0)
 assert.ok((await createRadar({swap:{list(){throw Error('no')}},log:{warn(){throw Error('disk')}}}).tick()).failed)
})
