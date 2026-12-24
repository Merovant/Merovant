// Starting again on the same database file, a file from an older version, and a start that cannot work.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {fileURLToPath} from 'node:url'
import {openStore} from '../server/store.mjs'
import {templates} from '../server/config.mjs'
const dirs=[],temp=()=>{const d=mkdtempSync(join(tmpdir(),'merovant-edge-'));dirs.push(d);return d}
const owner='0x'+'2'.repeat(40),config=templates.find(t=>t.id==='herald').config
function fill(store){
 const cookie=store.login(owner,owner,10_000),key=store.issueKey({owner,name:'Bot',scopes:['read'],until:10_000,now:1})
 const fund=store.create({owner,name:'Kept',budget:50000,config,now:1}).id
 const order=store.addOrder({owner,symbol:'NVDA',side:'buy',amount:'10',status:'proposed',body:{}},1).id
 store.answer(key.id,'request-1',{a:1},{ok:1},1)
 return {cookie,key,fund,order}
}
test('everything is there after a restart',t=>{
 const file=join(temp(t),'deep','merovant.db');let store=openStore(file);const had=fill(store);store.close()
 store=openStore(file)
 assert.equal(store.session(had.cookie,5).owner,owner);assert.equal(store.key(had.key.token,5).id,had.key.id);assert.equal(store.fund(had.fund).name,'Kept');assert.equal(store.order(had.order).status,'proposed')
 assert.equal(store.verify(had.fund).ok,true);assert.equal(store.answered(had.key.id,'request-1',{a:1}).repeated,true)
 store.close()
})
test('a database from before funds wrote orders is brought up to date',t=>{
 const file=join(temp(t),'old.db');let store=openStore(file);const had=fill(store)
 // Back to the older shape: no made-up cash mark on funds, no chat keys, orders that belong to no fund.
 store._db.exec('DROP INDEX orders_fund;ALTER TABLE orders DROP COLUMN fund;ALTER TABLE orders DROP COLUMN rule;ALTER TABLE orders DROP COLUMN exit;ALTER TABLE orders DROP COLUMN settled;ALTER TABLE keys DROP COLUMN chat;ALTER TABLE funds DROP COLUMN real');store.close()
 store=openStore(file)
 assert.equal(store.fund(had.fund),undefined,'a fund from before real orders is not shown');assert.equal(store.owned(owner).length,0)
 assert.equal(store.order(had.order).symbol,'NVDA');assert.equal(store.key(had.key.token,5).id,had.key.id);assert.equal(store.keys(owner,5).length,1);assert.ok(store.chatKey(owner,5).id)
 const fund=store.create({owner,name:'New',budget:50000,config,now:2}).id;assert.equal(store.fund(fund).name,'New')
 store.close();openStore(file).close()
})
// The real process, with no way out: the only node of Ethereum it knows is a closed port on this computer.
// Children go first: a running server holds its database open.
const stops=[]
test.afterEach(async()=>{for(const stop of stops.splice(0))await stop();for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true,maxRetries:5,retryDelay:100})})
function start(t,env){
 const dir=temp(t),child=spawn(process.execPath,[fileURLToPath(new URL('../server.mjs',import.meta.url))],{env:{...process.env,DB_FILE:join(dir,'m.db'),ETH_RPC:'http://127.0.0.1:1',ANTHROPIC_API_KEY:'',KYBER_KEY:'',TOKEN_TRADING:'',PUBLIC_ORIGIN:'',HOST:'',...env},stdio:['ignore','pipe','pipe']})
 let out='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d)
 const done=new Promise(r=>child.on('close',code=>r({code,out})))
 stops.push(async()=>{child.kill();await done})
 return {done,seen:async text=>{for(let i=0;i<1200&&!out.includes(text);i++)await new Promise(r=>setTimeout(r,25));return out}}
}
test('the server starts, answers its health check, and a second one on the same port says why it stops',async t=>{
 const first=start(t,{PORT:'49190'}),said=await first.seen('Chat: ');assert.match(said,/Real orders: off/)
 assert.equal((await (await fetch('http://127.0.0.1:49190/healthz')).json()).ok,true)
 const busy=createServer();await new Promise(r=>busy.listen(49191,'127.0.0.1',r));t.after(()=>busy.close())
 const {code,out}=await start(t,{PORT:'49191'}).done
 assert.equal(code,1);assert.match(out,/Port 49191 is busy/);assert.doesNotMatch(out,/\n\s+at /)
})
test('a port or an address that cannot be read stops the start with a sentence',async t=>{
 const stopped=async env=>{const {code,out}=await start(t,env).done;assert.notEqual(code,0,out);assert.ok(code!==null);return out}
 await Promise.all(['abc','70000','0','1.5'].map(async PORT=>{const out=await stopped({PORT});assert.match(out,/PORT must be a number/,PORT);assert.doesNotMatch(out,/\n\s+at /)}))
 await Promise.all(['merovant.sbs','https://merovant.sbs/','http://merovant.sbs'].map(async PUBLIC_ORIGIN=>assert.match(await stopped({PORT:'49192',PUBLIC_ORIGIN}),/PUBLIC_ORIGIN must look like/,PUBLIC_ORIGIN)))
})
