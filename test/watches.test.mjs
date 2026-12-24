import test from 'node:test'
import assert from 'node:assert/strict'
import {openStore} from '../server/store.mjs'
import {createWatches,HOW} from '../server/watches.mjs'
const MIN=60000,DAY=86400000,OPEN=Date.UTC(2026,11,23,16) // Wednesday, 11:00 in New York
const ME='0x'+'1'.repeat(40),YOU='0x'+'2'.repeat(40),quiet={warn(){},error(){},log(){}}
function boot(t,more={}){
 const w={t:OPEN},store=openStore(':memory:');t.after(()=>store.close())
 w.store=store;w.watches=createWatches({store,now:()=>w.t,log:quiet,...more})
 w.rows=(price,set={})=>[{symbol:'TSLA',time:w.t/1000-30,cached:false,values:[{date:'x',price:1,pct:0},{date:'y',price,pct:0}],...set}]
 w.add=(set={},rows)=>w.watches.add({owner:ME,by:'Claude',symbol:'TSLA',when:'below',priceUsd:380,...set},rows)
 w.later=(n=MIN)=>{w.t+=n;return w}
 return w
}
const status=s=>e=>e.status===s
test('a watch waits, fires once and is reported once',t=>{
 const w=boot(t),r=w.add({note:'buy more?'},w.rows(400));assert.equal(r.created,true);assert.equal(r.stockPriceUsd,400);assert.equal(r.how,HOW);assert.equal(r.watch.until,new Date(OPEN+30*DAY).toISOString())
 assert.equal(w.watches.due(),true)
 assert.equal(w.later().watches.check(w.rows(380.01)).reached,0);assert.equal(w.later().watches.check(w.rows(380)).reached,1)
 const at=w.t;assert.equal(w.later().watches.check(w.rows(300)).reached,0);assert.equal(w.watches.due(),false)
 const [f]=w.watches.fresh(ME);assert.equal(f.status,'reached');assert.equal(f.reachedPriceUsd,380);assert.equal(f.reachedAt,new Date(at).toISOString());assert.equal(f.note,'buy more?');assert.equal(f.by,'Claude')
 assert.equal(w.watches.seen(YOU,[f.id]),0);assert.equal(w.watches.seen(ME,[f.id,f.id,null]),1);assert.deepEqual(w.watches.fresh(ME),[]);assert.equal(w.watches.list(ME)[0].told,true)
})
test('above works the other way round',t=>{
 const w=boot(t);w.add({when:'above',priceUsd:420.5},w.rows(400))
 assert.equal(w.later().watches.check(w.rows(420.49)).reached,0);assert.equal(w.later().watches.check(w.rows(420.5)).reached,1)
})
test('old, remembered, closed-market and broken prices fire nothing',t=>{
 const w=boot(t);w.add();w.later()
 for(const rows of [w.rows(1,{cached:true}),w.rows(1,{time:w.t/1000-1201}),w.rows(1,{time:OPEN/1000-60}),w.rows(NaN),w.rows(0),w.rows(1,{values:[]}),w.rows(1,{symbol:'NVDA'}),[null],null,{}])assert.deepEqual(w.watches.check(rows),{reached:0})
 w.t=Date.UTC(2026,11,23,22);assert.equal(w.watches.check(w.rows(1)).reached,0);assert.equal(w.watches.due(),false)
 w.t=Date.UTC(2026,11,25,16);assert.equal(w.watches.check(w.rows(1)).reached,0,'Christmas')
})
test('a line that is already crossed is answered at once, but only when the price is sure',t=>{
 const w=boot(t),r=w.add({},w.rows(379));assert.equal(r.created,false);assert.equal(r.alreadyMet,true);assert.match(r.say,/already at or below \$380\.00: the last price is \$379\.00/);assert.equal(w.watches.list(ME).length,0)
 const unsure=w.add({},w.rows(379,{cached:true}));assert.equal(unsure.created,true);assert.match(unsure.say,/may already be crossed/)
 w.t=Date.UTC(2026,11,23,23);const closed=w.add({priceUsd:390},w.rows(379,{time:Date.UTC(2026,11,23,21)/1000}));assert.equal(closed.alreadyMet,true);assert.match(closed.say,/closed/)
})
test('the same watch twice is one watch',t=>{
 const w=boot(t),a=w.add(),b=w.add({note:'again',days:90});assert.equal(b.duplicate,true);assert.equal(b.created,false);assert.equal(b.watch.id,a.watch.id);assert.equal(w.watches.list(ME).length,1)
 assert.equal(w.add({owner:YOU}).created,true);assert.equal(w.add({when:'above'}).created,true)
})
test('bad input is refused with a reason',t=>{
 const w=boot(t)
 for(const set of [{symbol:'APPLE'},{symbol:'constructor'},{symbol:null},{when:'at'},{priceUsd:0},{priceUsd:-1},{priceUsd:NaN},{priceUsd:Infinity},{priceUsd:'380'},{priceUsd:1.005},{priceUsd:1000001},{days:0},{days:91},{days:1.5},{note:'a\nb'},{note:'a\u202eb'},{note:'x'.repeat(201)},{note:5},{by:'a\u0000'},{owner:''},{owner:null}])assert.throws(()=>w.add(set),status(400),JSON.stringify(set))
 for(const priceUsd of [.01,.29,1.1,999999.99,1e6])assert.equal(w.add({priceUsd}).watch.priceUsd,priceUsd)
 assert.equal(w.add({priceUsd:5,note:"'); DROP TABLE funds;--"}).watch.note,"'); DROP TABLE funds;--")
})
test('twenty may wait, a removed or finished one makes room, and a stranger sees nothing',t=>{
 const w=boot(t);for(let i=1;i<=20;i++)w.add({priceUsd:i})
 assert.throws(()=>w.add({priceUsd:50}),status(409));assert.equal(w.add({priceUsd:5}).duplicate,true)
 const id=w.watches.list(ME)[0].id
 for(const [o,i] of [[YOU,id],[ME,'nope'],[ME,null]])assert.throws(()=>w.watches.remove(o,i),status(404))
 assert.deepEqual(w.watches.remove(ME,id),{id,removed:true});assert.equal(w.add({priceUsd:50}).created,true);assert.deepEqual(w.watches.list(YOU),[])
 assert.throws(()=>boot(t,{most:0}).add(),status(503))
})
test('time runs out, and finished watches leave after thirty days',t=>{
 const w=boot(t);w.add({days:1});w.add({priceUsd:300,days:60});w.later(DAY)
 assert.equal(w.watches.check(w.rows(379)).reached,0);assert.deepEqual(w.watches.list(ME).map(x=>x.status),['waiting','expired'])
 w.later(30*DAY);w.watches.sweep();assert.equal(w.watches.list(ME).length,2);w.later(1);w.watches.sweep();assert.deepEqual(w.watches.list(ME).map(x=>x.status),['waiting'])
})
test('finished watches of one owner stay few, news nobody heard stays longest',t=>{
 const w=boot(t);w.add();w.later().watches.check(w.rows(379));const news=w.watches.fresh(ME)[0].id
 for(let n=0;n<3;n++){for(let i=1;i<=20;i++)w.add({priceUsd:i});w.later().watches.check(w.rows(.5));w.watches.seen(ME,w.watches.fresh(ME).map(x=>x.id).filter(x=>x!==news))}
 w.watches.sweep();const l=w.watches.list(ME);assert.equal(l.length,40);assert.ok(l.some(x=>x.id===news))
})
test('it survives a second start, leaves the fund watchlist alone and never throws on the timer',t=>{
 const w=boot(t);w.add();w.store.toggle(ME,'spire');const again=createWatches({store:w.store,now:()=>w.t,log:quiet});assert.equal(again.list(ME).length,1);assert.deepEqual(w.store.watchlist(ME),['spire'])
 w.store._db.exec('DROP TABLE price_watches');assert.equal(w.watches.check(w.rows(1)).error,true);assert.equal(w.watches.due(),false);w.watches.sweep()
})
