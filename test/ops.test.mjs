import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readdirSync,readFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,matchesGlob} from 'node:path'
import {openStore} from '../server/store.mjs'
import {createBackups} from '../server/backup.mjs'
import {templates} from '../server/config.mjs'
import {createApp} from '../server.mjs'
const quiet={log(){},warn(){},error(){}},DAY=86400000
function place(t){const dir=mkdtempSync(join(tmpdir(),'merovant-')),store=openStore(join(dir,'live.db'));t.after(()=>{try{store.close()}catch{}rmSync(dir,{recursive:true,force:true})});return {store,dir:join(dir,'backups')}}
test('a daily copy opens as a full database, and only seven are kept',t=>{
 const {store,dir}=place(t),env={t:Date.UTC(2026,11,1,5)},b=createBackups({store,dir,now:()=>env.t,log:quiet})
 assert.equal(b.fresh(),false)
 const f=store.create({owner:'x',name:'Kept',isPublic:true,budget:1e6,config:templates[0].config,now:env.t})
 assert.equal(b.run(),true);assert.equal(b.run(),false,'once a day');assert.equal(b.fresh(),true)
 const copy=openStore(join(dir,b.list()[0]));assert.equal(copy.fund(f.id).name,'Kept');assert.equal(copy.verify(f.id).ok,true);copy.close()
 writeFileSync(join(dir,'notes.txt'),'mine')
 for(let i=0;i<9;i++){env.t+=DAY;assert.equal(b.run(),true)}
 assert.equal(b.list().length,7);assert.equal(b.list().at(-1),'merovant-2026-12-10.db');assert.ok(existsSync(join(dir,'notes.txt')),'other files are left alone')
 env.t+=3*DAY;assert.equal(b.fresh(),false)
})
test('a failed copy leaves nothing behind and the old ones stay',t=>{
 const {store,dir}=place(t);let day=1
 const b=createBackups({store:{copyTo:f=>day>1?writeFileSync(f,'not a database at all, only text'):store.copyTo(f)},dir,now:()=>Date.UTC(2026,11,day),log:quiet})
 assert.equal(b.run(),true);day=2;assert.equal(b.run(),false);assert.deepEqual(b.list(),['merovant-2026-12-01.db']);assert.ok(!readdirSync(dir).some(f=>f.endsWith('.part')))
})
test('health tells when the minute work or the backups are late, or the database is gone',async t=>{
 const env={t:Date.UTC(2026,11,1)},port=48978,made=createApp({port,file:':memory:',quotes:async()=>[],bars:async()=>[],wall:async()=>({stocks:[]}),now:()=>env.t,log:quiet}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close()})
 const ask=async()=>{const r=await fetch(made.origin+'/healthz');return [r.status,await r.json()]}
 made.pulse.backup=()=>true;assert.deepEqual(await ask(),[200,{ok:true,rules:'on time',backup:'on time'}])
 env.t+=600000;made.pulse.backup=()=>false;assert.deepEqual(await ask(),[200,{ok:true,rules:'late',backup:'late'}])
 made.store.close();assert.equal((await ask())[0],503)
})
test('the image build gets the files it copies and no private ones',()=>{
 const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),lines=read('.dockerignore').split(/\r?\n/).filter(l=>l&&!l.startsWith('#'))
 const hidden=f=>lines.some(l=>matchesGlob(f,l)||matchesGlob(f,l+'/**'))
 for(const f of ['node_modules/express/index.js','data/merovant.db','data/merovant.db-wal','backups/a.db','design/a.png','editorial/a.md','vesper-artifact/a.html','test/api.test.mjs','.env','deploy/.env','.env.local','copy.db','server/copy.db'])assert.ok(hidden(f),f)
 const copied=[...read('deploy/Dockerfile').matchAll(/^COPY (.+) \S+$/gm)].flatMap(m=>m[1].split(' '))
 assert.ok(copied.includes('server.mjs')&&copied.includes('public'))
 const inside=f=>{const at=new URL('../'+f,import.meta.url);try{return readdirSync(at,{recursive:true}).map(x=>f+'/'+x.replaceAll('\\','/'))}catch{return []}}
 for(const f of copied)for(const x of [f,...inside(f)])assert.ok(!hidden(x),x)
})
