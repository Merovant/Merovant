import test from 'node:test'
import assert from 'node:assert/strict'
import {createApp} from '../server.mjs'
import {templates,SYMBOLS} from '../server/config.mjs'
import {sessionOpen} from '../server/runner.mjs'
import {bucket,ipKey} from '../server/api.mjs'
import {exchange,signIn} from './help.mjs'
const OPEN=Date.UTC(2026,11,21,15)
async function boot(port){
 const env={t:OPEN,px:100,cached:false,lag:60}
 const quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:env.cached,time:env.t/1000-env.lag,values:[{date:'2026-12-18',price:env.px,pct:0},{date:'2026-12-21',price:env.px,pct:0}]}))
 const bars=async()=>Array.from({length:80},(_,i)=>[OPEN/1000+i*300,100,101,99,100+i/10])
 const swap=exchange(),made=createApp({port,file:':memory:',quotes,bars,swap,now:()=>env.t}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 const client=()=>{const jar=new Map();return Object.assign(async(path,body,headers={})=>{
  const cookie=[...jar].map(c=>c.join('=')).join('; ')
  const r=await fetch(made.origin+path,{method:body?'POST':'GET',headers:{cookie,...(body?{origin:made.origin,'content-type':'application/json'}:{}),...headers},body:body&&JSON.stringify(body)})
  for(const c of r.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');v?jar.set(k,v):jar.delete(k)}
  const text=await r.text();let json;try{json=JSON.parse(text)}catch{}
  return {status:r.status,json}
 },{enter:async()=>{const {cookie}=await signIn(made.origin);jar.set(...cookie.split('='))}})}
 return {...made,swap,env,client,stop:()=>{server.closeAllConnections();server.close();made.store.close()}}
}
const spire={name:'Test <b>fund</b>',budgetUsd:1000,config:templates[0].config}
test('session hours follow New York time',()=>{
 assert.ok(sessionOpen(OPEN));assert.ok(!sessionOpen(Date.UTC(2026,11,21,21)));assert.ok(!sessionOpen(Date.UTC(2026,11,20,15)));assert.ok(sessionOpen(Date.UTC(2026,6,1,13,30)))
})
test('fund life cycle, ownership and receipts',async t=>{
 const s=await boot(48971);t.after(s.stop)
 const a=s.client(),b=s.client()
 assert.equal((await a('/api/v1/funds',spire)).status,401);assert.equal((await a('/api/v1/guest',{})).status,404,'there are no guest accounts')
 await a.enter();await b.enter()
 const made=await a('/api/v1/funds',spire);assert.equal(made.status,201)
 const url='/api/v1/funds/'+made.json.id
 await s.runner.tick();await s.runner.tick()
 let f=(await a(url)).json
 assert.equal(f.waiting,3);assert.equal(f.trades,0,'an order is not a trade');assert.equal(f.value,100000);assert.equal(f.cash,100000)
 const list=(await a('/api/v1/desk')).json.orders;assert.equal(list.length,3);assert.ok(list.every(o=>o.status==='proposed'&&o.fund===made.json.id&&o.fundName===spire.name))
 for(const path of ['','/receipts','/nav','/verify'])assert.equal((await b(url+path)).status,404)
 assert.equal((await b(url+'/status',{status:'closed'})).status,404);assert.equal((await b('/api/v1/desk')).json.orders.length,0)
 assert.equal((await b('/api/v1/funds')).status,404,'nobody can list the funds of others')
 // stale, cached or after-hours prices never write an order
 for(const o of list)assert.equal((await a('/api/v1/desk/decline',{id:o.id})).json.status,'declined')
 assert.equal((await a(url)).json.waiting,0)
 const seen=async()=>(await a('/api/v1/desk')).json.orders.length
 s.env.t+=864e5;s.env.cached=true;await s.runner.tick();s.env.cached=false;s.env.lag=3600;await s.runner.tick();s.env.lag=60;s.env.t+=7*3600000;await s.runner.tick();assert.equal(await seen(),3)
 s.env.t-=7*3600000-60000;await s.runner.tick();assert.equal(await seen(),6,'a no holds for a day')
 // revisions
 const config={...spire.config,limits:{...spire.config.limits,maxTradeUsd:200}}
 assert.equal((await a(url+'/rules',{config,revision:1})).json.revision,2)
 assert.equal((await a(url+'/rules',{config,revision:1})).status,409)
 assert.equal((await a(url+'/status',{status:'paused'})).json.status,'paused');assert.equal((await a(url)).json.waiting,0,'a pause takes unsigned purchases back')
 assert.equal((await a('/api/v1/mine')).json.length,1)
 assert.equal((await a('/api/toggle',{symbol:'NVDA'})).json.list[0],'NVDA');assert.equal((await a('/api/toggle',{symbol:'spire'})).status,400)
 // tampering is detected
 assert.equal((await a(url+'/verify')).json.ok,true)
 s.store._db.exec("UPDATE receipts SET body=replace(body,'\"side\":\"buy\"','\"side\":\"sell\"') WHERE seq=2")
 assert.deepEqual((await a(url+'/verify')).json,{ok:false,brokenAt:2})
 assert.equal((await a(url+'/status',{status:'closed'})).status,200);assert.equal((await a(url+'/status',{status:'active'})).status,409)
})
test('requests are validated, and a fund never opens on money that is not there',async t=>{
 const s=await boot(48972);t.after(s.stop)
 const a=s.client();await a.enter()
 assert.equal((await a('/api/v1/funds',spire,{origin:'http://evil.test'})).status,403)
 assert.equal((await a('/api/v1/funds',{...spire,budgetUsd:-1})).status,400)
 assert.equal((await a('/api/v1/funds',{...spire,name:'x\u202ey'})).status,400)
 for(const path of ['nope','replay','stats'])assert.equal((await a('/api/v1/'+path)).status,404)
 assert.match((await a('/api/v1/funds',{...spire,budgetUsd:10000.01})).json.error,/holds \$10000\.00 in USDC/)
 for(let i=0;i<10;i++)assert.equal((await a('/api/v1/funds',spire)).status,201)
 assert.equal((await a('/api/v1/funds',spire)).status,409)
 s.swap.trading=false;assert.match((await a('/api/v1/funds',spire)).json.error,/switched off/)
})
test('reading is limited too, per person, and one reader does not stop another',async t=>{
 const s=await boot(48974);t.after(s.stop)
 const a=s.client(),b=s.client();await a.enter();await b.enter()
 let ok=0,r;for(let i=0;i<241;i++){r=await a('/api/v1/mine');if(r.status===200)ok++}
 assert.equal(ok,240);assert.equal(r.status,429);assert.match(r.json.error,/Too many requests/)
 assert.equal((await b('/api/v1/mine')).status,200);assert.equal((await a('/api/v1/funds',spire)).status,201,'changes have their own count')
 s.env.t+=60001;assert.equal((await a('/api/v1/mine')).status,200)
})
test('two funds share one wallet, and while real orders are off no rule writes one',async t=>{
 const s=await boot(48973);t.after(s.stop)
 const a=s.client();await a.enter()
 const {id}=(await a('/api/v1/funds',{...spire,budgetUsd:6000})).json
 assert.match((await a('/api/v1/funds',{...spire,budgetUsd:6000})).json.error,/\$6000\.00 of it belongs to your other funds/)
 await s.runner.tick();for(const o of s.store.waiting(id))s.desk.decline(s.store.fund(id).owner,o.id)
 s.env.t+=864e5;s.swap.trading=false;const r=await s.runner.tick();assert.equal(r.ran,0);assert.equal(s.store.waiting(id).length,0)
 s.swap.trading=true;await s.runner.tick();assert.equal(s.store.waiting(id).length,3)
})
test('a limit restarts with its window, forgets the oldest visitor when full, and stays fast with many of them',()=>{
 let t=0;const two=bucket(2,1000,()=>t)
 assert.deepEqual([two('a'),two('a'),two('a'),two('b')],[true,true,false,true])
 t=999;assert.equal(two('a'),false);t=1000;assert.deepEqual([two('a'),two('a'),two('a')],[true,true,false])
 const one=bucket(1,1000,()=>t),started=performance.now()
 for(let i=0;i<50000;i++)one(i)
 assert.equal(one(0),false,'50,000 visitors fit');assert.equal(one('new'),true)
 assert.equal(one(1),false,'only the oldest one is forgotten');assert.equal(one(0),true)
 const ms=performance.now()-started;assert.ok(ms<1000,'took '+Math.round(ms)+' ms')
})
test('one visitor is one key, however the address is written',()=>{
 for(const [ip,key] of [['203.0.113.7','203.0.113.7'],['::ffff:203.0.113.7','203.0.113.7'],['::FFFF:cb00:7107','203.0.113.7'],['2001:db8:1:2:3:4:5:6','2001:db8:1:2::/64'],['2001:0DB8:1:2::9','2001:db8:1:2::/64'],['2001:db8::1','2001:db8:0:0::/64'],['2001:db8:0:0:1::1','2001:db8:0:0::/64'],['fe80::1%eth0','fe80:0:0:0::/64'],['::1','0:0:0:0::/64'],['1.2.3','1.2.3'],['',''],[undefined,undefined]])assert.equal(ipKey(ip),key,ip)
 assert.notEqual(ipKey('2001:db8:1:2::1'),ipKey('2001:db8:1:3::1'))
})
