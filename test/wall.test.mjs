import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import vm from 'node:vm'
import {createWall,tile,summary,STOCKS,INDEXES,SECTORS} from '../server/wall.mjs'
import {SYMBOLS,TRADABLE,Config} from '../server/config.mjs'
const D=86400,T=1797886800
const chart=(symbol,closes,extra={})=>({meta:{symbol,currency:'USD',regularMarketPrice:closes.at(-1),regularMarketTime:T,regularMarketVolume:1000,fiftyTwoWeekHigh:200,fiftyTwoWeekLow:100,...extra},timestamp:closes.map((_,i)=>T-(closes.length-1-i)*D),indicators:{quote:[{close:closes}]}})
const rising=[100,101,102,103,104,105,106,108,110]
test('every tradable stock is on the wall',()=>SYMBOLS.forEach(s=>assert.ok(STOCKS[s],s)))
test('tile measures day, week and month from daily closes',()=>{
 const t=tile('NVDA',chart('NVDA',rising))
 assert.equal(t.pct,1.85);assert.equal(t.week,+((110/103-1)*100).toFixed(2));assert.equal(t.month,10);assert.equal(t.yearPos,10)
 assert.throws(()=>tile('NVDA',chart('AAPL',rising)));assert.throws(()=>tile('NVDA',chart('NVDA',rising,{currency:'EUR'})));assert.throws(()=>tile('NVDA',chart('NVDA',[1,2,3])))
})
test('totals ignore stocks from an older day',()=>{
 const a=tile('NVDA',chart('NVDA',rising)),b=tile('AAPL',chart('AAPL',[...rising].reverse())),old={...tile('TSLA',chart('TSLA',rising)),time:T-3*D}
 const s=summary([a,b,old])
 assert.deepEqual([s.counted,s.up,s.down,s.shares,s.dollars],[2,1,1,2000,210000]);assert.deepEqual([s.gainers,s.losers],[['NVDA'],['AAPL']]);assert.equal(summary([]),null)
})
test('a failed stock keeps its last price and is marked saved',async()=>{
 let clock=0,down=false,calls=0
 const wall=createWall({now:()=>clock,ttl:1000,log:{warn(){}},load:async s=>{calls++;if(down&&s==='NVDA')throw Error('503');return chart(s,rising)}})
 const [first]=await Promise.all([wall(),wall()]);const n=Object.keys(STOCKS).length+Object.keys(INDEXES).length
 assert.equal(calls,n);assert.equal(first.stocks.length,first.total);assert.equal(first.indexes[0].volume,null)
 down=true;clock=2000;await wall();await new Promise(r=>setTimeout(r,20))
 const again=await wall();assert.equal(again.stocks.find(s=>s.symbol==='NVDA').cached,true);assert.equal(again.stocks.find(s=>s.symbol==='AAPL').cached,false)
})
test('no feed gives an empty wall, not invented numbers',async()=>{
 const w=await createWall({log:{warn(){}},load:async()=>{throw Error('offline')}})()
 assert.deepEqual([w.stocks,w.summary,w.asof],[[],null,null])
})
test('the page lists the same stocks, names and sectors as the server',()=>{
 const src=readFileSync(new URL('../public/stocks.js',import.meta.url),'utf8').split('\n')[0]
 assert.deepEqual(JSON.parse(JSON.stringify(vm.runInNewContext(src+';sectors'))),SECTORS)
 assert.equal(SYMBOLS.length,40)
 // The saved quotes are downloaded on the first start, so a fresh copy has none yet.
 const file=new URL('../public/snapshot.js',import.meta.url)
 if(existsSync(file))assert.deepEqual(JSON.parse(readFileSync(file,'utf8').split('=')[1]).map(q=>q.symbol).sort(),[...SYMBOLS].sort())
})
test('funds accept every stock with a token and name an unknown one',()=>{
 const limits={maxTradeUsd:2500,maxWeightPct:60,minCashPct:5,maxTradesPerDay:20,maxDrawdownPct:25}
 for(const symbol of TRADABLE)assert.ok(Config.safeParse({limits,rules:[{kind:'dca',symbol,amountUsd:100,everyMinutes:60,count:2}]}).success,symbol)
 for(const rule of [{kind:'momentum',symbols:['NVDA','ZZZZ'],lookbackDays:7,gapPct:3,shiftPct:10,everyMinutes:60},{kind:'rebalance',targets:{NVDA:50,ZZZZ:20},driftPp:5}]){
  const r=Config.safeParse({limits,rules:[rule]});assert.equal(r.success,false);assert.match(r.error.issues[0].message,/ZZZZ/)
 }
})
