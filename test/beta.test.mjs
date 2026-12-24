// What happens to real people: a busy server, a broken price feed, holidays, an old database.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {openStore} from '../server/store.mjs'
import {createRunner,sessionOpen} from '../server/runner.mjs'
import {fundView} from '../server/api.mjs'
import {templates,SYMBOLS} from '../server/config.mjs'
import {createApp} from '../server.mjs'
import {exchange} from './help.mjs'
const quiet={log(){},warn(){},error(){}},OPEN=Date.UTC(2026,11,21,15),DAY=86400000
const quotes=async()=>SYMBOLS.map(symbol=>({symbol,time:OPEN/1000-60,values:[{date:'2026-12-18',price:100},{date:'2026-12-21',price:100}]}))
const fund=(store,i,owner='o'+i)=>store.create({owner,name:'Fund '+i,budget:1e6,config:templates[0].config,now:OPEN-DAY}).id

test('lists stay fast when funds have a long history',()=>{
 const store=openStore(':memory:'),ids=Array.from({length:60},(_,i)=>fund(store,i,i%2?'other':'me')),add=store._db.prepare("INSERT INTO receipts VALUES(?,?,?,'trade',100,?,'','')")
 store._db.exec('BEGIN')
 for(const [n,id] of ids.entries())for(let k=0;k<1500;k++)add.run(id,k+2,OPEN-(1500-k)*60000+n,JSON.stringify({fund:id,seq:k+2,at:OPEN-(1500-k)*60000+n}))
 store._db.exec('COMMIT')
 const prices=Object.fromEntries(SYMBOLS.map(s=>[s,10000])),started=performance.now()
 const views=store.owned('me').map(f=>fundView(store,f,prices,OPEN)),ms=performance.now()-started
 assert.equal(views.length,30);assert.equal(views[0].trades,1500);assert.equal(views[0].volume,150000);assert.equal(views[0].trades24h,1440)
 assert.ok(ms<500,'took '+Math.round(ms)+' ms')
 store.close()
})
test('visitors are answered while the rules of many funds run',async()=>{
 const store=openStore(':memory:')
 for(let i=0;i<60;i++)fund(store,i)
 // A slow disk: every write takes a few milliseconds.
 const run=store.run,slow={...store,run:(...a)=>{const until=performance.now()+4;while(performance.now()<until);return run(...a)}}
 let turns=0,on=true
 ;(function turn(){turns++;if(on)setImmediate(turn)})()
 const r=createRunner({store:slow,quotes:async()=>{const q=await quotes();turns=0;return q},swap:exchange(),now:()=>OPEN,log:quiet}),report=await r.tick()
 on=false
 assert.equal(report.ran,60);assert.equal(report.failed,0);assert.ok(turns>=8,'other work ran '+turns+' times')
 store.close()
})
test('the exchange calendar knows holidays and short days',()=>{
 const noon=(y,m,d)=>sessionOpen(Date.UTC(y,m-1,d,16)),afternoon=(y,m,d)=>sessionOpen(Date.UTC(y,m-1,d,19,30))
 // Published NYSE holidays.
 for(const d of [[2026,1,1],[2026,1,19],[2026,2,16],[2026,4,3],[2026,5,25],[2026,6,19],[2026,7,3],[2026,9,7],[2026,11,26],[2026,12,25],[2027,1,1],[2027,1,18],[2027,2,15],[2027,3,26],[2027,5,31],[2027,6,18],[2027,7,5],[2027,9,6],[2027,11,25],[2027,12,24]])assert.equal(noon(...d),false,d.join('-'))
 for(const d of [[2026,11,27],[2026,12,24],[2027,11,26],[2028,7,3]]){assert.equal(noon(...d),true,d.join('-'));assert.equal(afternoon(...d),false,d.join('-')+' closes at 13:00')}
 for(const d of [[2026,12,22],[2026,12,28],[2026,12,31],[2027,12,31],[2026,7,2],[2027,7,2],[2027,12,23]])assert.equal(afternoon(...d),true,d.join('-'))
 assert.equal(sessionOpen(Date.UTC(2026,11,24,17,59)),true);assert.equal(sessionOpen(Date.UTC(2026,11,24,18)),false)
})
test('a broken feed neither moves funds nor keeps people waiting',async t=>{
 const real=globalThis.fetch,today=Math.floor(Date.now()/1000);t.after(()=>{globalThis.fetch=real})
 let bad=null
 const chart=symbol=>{const time=today,days=Array.from({length:15},(_,i)=>time-(14-i)*86400),q={price:100,time,...(symbol==='NVDA'&&bad)};return {chart:{result:[{meta:{symbol,currency:'USD',regularMarketPrice:q.price,regularMarketTime:q.time},timestamp:days,indicators:{quote:[{close:days.map(()=>100)}]}}]}}}
 globalThis.fetch=async(url,{signal})=>{
  if(bad==='silent')return new Promise((_,no)=>signal.addEventListener('abort',()=>no(Error('timeout'))))
  return {ok:true,json:async()=>chart(decodeURIComponent(String(url).match(/chart\/([^?]+)/)[1]))}
 }
 const {dailyChart,patient}=await import('../server/feed.mjs')
 assert.equal((await dailyChart('AAPL')).meta.symbol,'AAPL')
 for(const x of [{time:today+86400},{price:1},{price:10000}]){bad=x;await assert.rejects(dailyChart('NVDA'),/future|jump/)}
 bad=null
 const clock=Date.now;let shift=0;Date.now=()=>clock()+shift;t.after(()=>{Date.now=clock})
 const markets=patient((await import('../markets.mjs')).markets)
 const good=await markets();assert.equal(good.length,40);assert.ok(good.every(q=>!q.cached))
 shift=300000;bad='silent'
 const started=performance.now(),rows=await markets(),ms=performance.now()-started
 assert.ok(ms<6000,'answered after '+Math.round(ms)+' ms');assert.equal(rows.length,40)
 assert.ok(rows.every(q=>q.cached),'old prices are marked, so no fund trades on them')
})
test('a database error during the cleanup does not end the process',()=>{
 const errors=[],made=createApp({file:':memory:',quotes,log:{...quiet,error:(...a)=>errors.push(a)}})
 made.store.close();made.sweep();assert.deepEqual(errors.map(e=>e[0]),['sweep','watches'])
})
test('a database of an earlier version opens with everything in it',t=>{
 const dir=mkdtempSync(join(tmpdir(),'merovant-')),file=join(dir,'old.db');t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const first=openStore(file),id=fund(first,1),head=first.verify(id).head
 first._db.exec('DROP INDEX receipts_fund;DROP TABLE requests;DROP TABLE calls;DROP TABLE keys');first.close()
 const next=openStore(file);assert.equal(next.fund(id).name,'Fund 1');assert.deepEqual(next.verify(id),{ok:true,receipts:1,head})
 next.issueKey({owner:'o1',name:'A',scopes:['read'],until:OPEN,now:OPEN-DAY});assert.equal(next.keys('o1',OPEN-DAY).length,1);next.close()
 const db=new DatabaseSync(file);assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name='receipts_fund'").get());db.close()
})

test('funds of the time before real orders stay in the database and are shown to nobody',t=>{
 const dir=mkdtempSync(join(tmpdir(),'merovant-')),file=join(dir,'old.db');t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const first=openStore(file),id=fund(first,1);first._db.exec('ALTER TABLE funds DROP COLUMN real');first.close()
 const next=openStore(file);assert.equal(next.fund(id),undefined);assert.deepEqual([next.owned('o1').length,next.active().length,next.count('o1')],[0,0,0])
 assert.equal(next._db.prepare('SELECT count(*) n FROM funds').get().n,1);assert.ok(fund(next,2));assert.equal(next.active().length,1);next.close()
})
