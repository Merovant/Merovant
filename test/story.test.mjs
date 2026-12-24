// The morning brief. Checked on hand-made data and on a real store run by the real runner.
import test from 'node:test'
import assert from 'node:assert/strict'
import {brief} from '../server/story.mjs'
import {openStore} from '../server/store.mjs'
import {createRunner,marketClock} from '../server/runner.mjs'
import {exchange} from './help.mjs'
import {base,Config,SYMBOLS} from '../server/config.mjs'
const OPEN=Date.UTC(2026,11,24,15),H=3600000,DAY=24*H
const status=(s,re)=>e=>e.status===s&&re.test(e.message)

const cfg=(rules,limits={})=>Config.parse({rules,limits:{...base,...limits}})
// A real store, real funds and the real runner, over three days of made-up live quotes.
async function world(){
 const store=openStore(':memory:'),price={},clock={t:OPEN-2*DAY}
 for(const s of SYMBOLS)price[s]=100
 const quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:clock.t/1000-60,values:[{date:'2026-12-18',price:100,pct:0},{date:'2026-12-22',price:price[symbol],pct:0}]}))
 const runner=createRunner({store,quotes,swap:exchange(),now:()=>clock.t})
 const make=(name,rules,limits)=>store.create({owner:'me',name,budget:1000000,config:cfg(rules,limits),now:clock.t}).id
 const ids={
  trader:make('Trader',[{kind:'agent',symbols:['NVDA','AAPL']},{kind:'exit',symbol:'NVDA',stopLossPct:8}],{maxTradeUsd:6000,maxWeightPct:60,maxTradesPerDay:5,maxDrawdownPct:10}),
  waiter:make('Waiter',[{kind:'trigger',symbol:'TSLA',side:'buy',when:'below',priceUsd:50,amountUsd:1000}]),
  stopped:make('Stopped',[{kind:'dca',symbol:'AMD',amountUsd:100,everyMinutes:60,count:5}]),
  shut:make('Shut',[{kind:'dca',symbol:'AMD',amountUsd:100,everyMinutes:60,count:5}])
 }
 store.setStatus(ids.shut,'closed',clock.t)
 await runner.tick()
 store.setStatus(ids.stopped,'paused',clock.t,{agent:'bot',why:'Waiting for the earnings call.'})
 // The agent writes, the owner signs, CoW Protocol fills at the market price.
 const place=async(symbol,side,cents,reason='Testing the same idea again')=>{
  const r=await runner.write(ids.trader,{symbol,side,amount:side==='buy'?cents/100:cents/100/price[symbol],reason,agent:'bot'})
  if(!r.order)return r
  const o=store.order(r.order),n=Number(o.amount),usdc=x=>String(Math.round(x*1e6)),token=x=>String(BigInt(Math.round(x*1e6))*10n**12n)
  store.moveOrder(o.id,'proposed','filled',side==='buy'?{sold:usdc(n),bought:token(n/price[symbol]*.999)}:{sold:token(n),bought:usdc(n*price[symbol]*.999)},clock.t)
  return r
 }
 clock.t=OPEN
 await place('NVDA','buy',600000)
 clock.t+=5*60000;await place('NVDA','sell',100000)
 clock.t+=5*60000;await place('AAPL','buy',200000)
 clock.t+=5*60000;await place('AAPL','buy',100000)
 // the weight limit refuses, then the price slides towards the stop loss
 clock.t+=5*60000;await place('NVDA','buy',600000);await place('NVDA','buy',600000)
 price.NVDA=93;clock.t+=10*60000;await runner.tick()
 const args={funds:store.owned('me'),receiptsOf:store.receipts,navOf:store.nav,prices:(await runner.pricesOf(['NVDA','AAPL','TSLA'])).tokens,waiting:[],clock:marketClock(clock.t),now:clock.t}
 return {store,runner,ids,args,price,clock}
}

test('brief on a real store: values, changes, trades, limits and what needs a person',async t=>{
 const {store,ids,args}=await world();t.after(()=>store.close())
 const b=brief(args),by=Object.fromEntries(b.funds.map(f=>[f.name,f]))
 assert.deepEqual(Object.keys(by).sort(),['Stopped','Trader','Waiter'])
 assert.equal(by.Trader.trades,store.trades(ids.trader,args.now-DAY).n);assert.ok(by.Trader.trades>=4)
 assert.ok(by.Trader.valueUsd<10000);assert.ok(by.Trader.returnPct<0)
 assert.equal(by.Trader.periodChangeUsd,+(by.Trader.valueUsd-10000).toFixed(2))
 assert.equal(by.Trader.receipts.length,3);assert.ok(by.Trader.receipts.every(r=>r.seq>0&&r.reason))
 const near=by.Trader.closeToLimits.map(x=>x.limit)
 assert.ok(near.includes('stopLossPct'),near.join());assert.ok(near.includes('maxTradesPerDay'),near.join())
 assert.equal(b.attention.length,1);assert.equal(b.attention[0].pausedBy,'agent');assert.match(b.attention[0].why,/earnings call/)
 assert.equal(b.totalValueUsd,+b.funds.reduce((n,f)=>n+f.valueUsd,0).toFixed(2))
 assert.match(b.summary,/3 open funds/);assert.equal(b.market.open,true)
 // a period longer than the life of the fund has nothing to compare with
 const long=brief({...args,hours:200});assert.equal(long.funds[0].periodChangePct,null);assert.match(long.funds[0].periodNote,/before this period/)
 // no prices: unknown, not invented
 const blind=brief({...args,prices:{}}),tr=blind.funds.find(f=>f.name==='Trader')
 assert.equal(tr.valueUsd,null);assert.equal(tr.periodChangeUsd,null);assert.equal(blind.totalValueUsd,null);assert.ok(blind.attention.some(a=>/No price for/.test(a.why)))
 assert.throws(()=>brief({...args,hours:0}),status(400,/hours/))
})
test('an unsigned order is the first thing the person hears about',()=>{
 const b=brief({funds:[],waiting:[{id:'a1',fundName:'Trader',side:'sell',amount:'2',unit:'NVDAon',token:'NVDAon',exit:true}],receiptsOf:()=>[],navOf:()=>[],prices:{},clock:marketClock(OPEN),now:OPEN})
 assert.match(b.attention[0].why,/Waits for your signature: sell 2 NVDAon\. It protects the fund/);assert.match(b.summary,/1 thing for you/)
})
test('brief: no funds is a calm answer, and a busy fund is counted past one page',()=>{
 const none=brief({funds:[],receiptsOf:()=>[],navOf:()=>[],prices:{},clock:marketClock(OPEN),now:OPEN})
 assert.match(none.summary,/No open funds/);assert.deepEqual(none.funds,[]);assert.equal(none.totalValueUsd,0)
 const all=Array.from({length:450},(_,i)=>({seq:450-i,at:OPEN-i*1000,kind:'trade',side:'buy',symbol:'NVDA',cents:100,reason:'x'}))
 const f={id:'a',name:'Busy',status:'active',budget:1000,state:{cash:1000,positions:{},trades:0,day:'',peak:1000},config:cfg([{kind:'agent',symbols:['NVDA']}])}
 const run=receiptsOf=>brief({funds:[f],receiptsOf,navOf:()=>[],prices:{},clock:{},now:OPEN}).funds[0]
 assert.equal(run((id,before=1e9,limit=50)=>all.filter(r=>r.seq<before).slice(0,limit)).trades,450)
 assert.equal(run(()=>all.slice(0,50)).tradesAtLeast,50)
})

