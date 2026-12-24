import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {Wallet} from 'ethers'
import {createApp} from '../server.mjs'
import {signIn} from './help.mjs'
import {templates} from '../server/config.mjs'
const quiet={log(){},warn(){},error(){}}
async function boot(t,port,more={}){
 const made=createApp({port,file:':memory:',quotes:async()=>[],bars:async()=>[],wall:async()=>({stocks:[]}),log:quiet,...more}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 return {...made,post:(path,body,headers={})=>fetch(made.origin+path,{method:'POST',headers:{origin:made.origin,'content-type':'application/json',...headers},body})}
}
test('every answer tells the browser to refuse outside code and framing',async t=>{
 const s=await boot(t,48965)
 for(const path of ['/','/app.js','/api/v1/templates']){
  const r=await fetch(s.origin+path),csp=r.headers.get('content-security-policy')
  assert.match(csp,/default-src 'none'/);assert.match(csp,/script-src 'self';/);assert.match(csp,/frame-ancestors 'none'/)
  assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('x-frame-options'),'DENY');assert.equal(r.headers.get('x-powered-by'),null)
 }
})
test('the page has no inline scripts and no outside files, so the policy holds',()=>{
 const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8')
 for(const [,attrs,body] of html.matchAll(/<script([^>]*)>([^]*?)<\/script>/g)){assert.match(attrs,/ src="[\w.-]+"/);assert.equal(body,'')}
 for(const [,href] of html.matchAll(/<link[^>]*href="([^"]+)"/g))assert.match(href,/^(?:[\w-]+\/)?[\w.-]+$/)
 for(const f of readdirSync(new URL('../public/',import.meta.url)).filter(f=>f.endsWith('.js')))assert.doesNotMatch(readFileSync(new URL('../public/'+f,import.meta.url),'utf8'),/\beval\(|new Function|document\.write/,f)
})
test('broken input gets a short answer without a stack trace',async t=>{
 const s=await boot(t,48966)
 for(const [body,status] of [['{',400],['{"a":"'+'x'.repeat(40000)+'"}',413]]){
  const r=await s.post('/api/v1/keys',body),text=await r.text()
  assert.equal(r.status,status);assert.deepEqual(JSON.parse(text),{error:'The request could not be read'})
 }
 assert.doesNotMatch(await (await fetch(s.origin+'/%E0%A4%A')).text(),/node_modules|at /)
})
test('cookies and agent keys are stored as digests only',async t=>{
 const s=await boot(t,48967)
 const {cookie}=await signIn(s.origin)
 const {token}=await (await s.post('/api/v1/keys',JSON.stringify({name:'Agent',scopes:['read'],fund:null,days:7}),{cookie})).json()
 assert.match(token,/^mrv_[a-f0-9]{64}$/)
 const dump=JSON.stringify(['sessions','keys','calls','requests'].map(x=>s.store._db.prepare('SELECT * FROM '+x).all()))
 assert.ok(dump.includes('Agent'));assert.ok(!dump.includes(token));assert.ok(!dump.includes(token.slice(4)));assert.ok(!dump.includes(cookie.split('=')[1]))
})
test('guessing keys and hashing long histories are rate limited',async t=>{
 const s=await boot(t,48968)
 const guess=()=>s.post('/mcp','{}',{authorization:'Bearer mrv_'+'0'.repeat(64)}).then(r=>r.status)
 for(let i=0;i<30;i++)assert.equal(await guess(),401)
 assert.equal(await guess(),429)
 const {owner,cookie}=await signIn(s.origin),f=s.store.create({owner,name:'Open',budget:1e6,config:templates[0].config,now:Date.now()})
 const check=()=>fetch(s.origin+'/api/v1/funds/'+f.id+'/verify',{headers:{cookie}}).then(r=>r.status)
 for(let i=0;i<30;i++)assert.equal(await check(),200)
 assert.equal(await check(),429)
})
// A browser of its own: it keeps cookies the way a real one does.
function browser(s){
 const jar=new Map()
 return Object.assign(async(path,body)=>{
  const r=await s.post('/api/'+path,JSON.stringify(body),{cookie:[...jar].map(c=>c.join('=')).join('; ')})
  for(const c of r.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');v?jar.set(k,v):jar.delete(k)}
  return {status:r.status,json:r.headers.get('content-type')?.includes('json')?await r.json():null}
 },{jar})
}
test('a signed sign-in text works only in the browser that asked for it',async t=>{
 const s=await boot(t,48957),w=Wallet.createRandom(),a=browser(s),thief=browser(s)
 const ask=async(who,wallet=w)=>{const {nonce,message}=(await who('challenge',{address:wallet.address,chain:1})).json;return {nonce,signature:await wallet.signMessage(message)}}
 const proof=await ask(a)
 assert.equal((await thief('verify',proof)).status,401,'no cookie');await ask(thief);assert.equal((await thief('verify',proof)).status,401,'a cookie of its own')
 assert.ok(!thief.jar.has('vesper'))
 assert.equal((await a('verify',proof)).json.address,w.address,'the attempts of others did not use it up')
 assert.deepEqual([...a.jar.keys()],['vesper']);assert.equal((await a('verify',proof)).status,401)
 // Two tabs of one browser
 const other=Wallet.createRandom(),first=await ask(a),second=await ask(a,other)
 assert.equal((await a('verify',first)).status,200);assert.equal((await a('verify',second)).json.address,other.address);assert.ok(!a.jar.has('merovant_ask'))
 // A wrong signature still uses the text up, and tries are counted
 const spoiled=await ask(a);assert.equal((await a('verify',{...spoiled,signature:await other.signMessage('x')})).status,401);assert.equal((await a('verify',spoiled)).status,401)
 let last;for(let i=0;i<30;i++)last=(await thief('verify',{nonce:'0'.repeat(48),signature:'0x'})).status
 assert.equal(last,429)
})
test('waiting sign-ins have a ceiling, and the oldest one gives way',async t=>{
 const s=await boot(t,48958,{maxPending:2}),w=Wallet.createRandom(),a=browser(s),asked=[]
 for(let i=0;i<3;i++)asked.push((await a('challenge',{address:w.address,chain:1})).json)
 const verify=async({nonce,message})=>(await a('verify',{nonce,signature:await w.signMessage(message)})).status
 assert.deepEqual([await verify(asked[0]),await verify(asked[1]),await verify(asked[2])],[401,200,200])
})
test('one visitor cannot use up the shared pool requests in one burst',async t=>{
 const env={t:Date.UTC(2026,11,21,15)},s=await boot(t,48959,{now:()=>env.t,swap:{quote:async()=>({}),list:()=>({})}})
 const quote=async()=>{const r=await s.post('/api/v1/tokens/quote','{}');return [r.status,(await r.json()).error]}
 for(let round=0;round<5;round++){
  for(let i=0;i<6;i++)assert.equal((await quote())[0],200)
  assert.deepEqual(await quote(),[429,'Too many requests. Wait a minute'])
  env.t+=10000
 }
 assert.equal((await quote())[0],429,'30 a minute still holds');env.t+=10000;assert.equal((await quote())[0],200)
})
