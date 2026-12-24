import test from 'node:test'
import assert from 'node:assert/strict'
import {request} from 'node:http'
import {Wallet} from 'ethers'
import {createApp} from '../server.mjs'
const ORIGIN='https://merovant.sbs'
test('behind the proxy: own host only, secure cookie, wallet sign-in, MCP from an AI client',async t=>{
 const made=createApp({port:48991,file:':memory:',publicOrigin:ORIGIN,quotes:async()=>[],bars:async()=>[],wall:async()=>({stocks:[]}),log:{log(){},warn(){},error(){}}}),server=made.app.listen(48991,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const ask=(method,path,body,headers={})=>new Promise((done,no)=>{const r=request({host:'127.0.0.1',port:48991,method,path,headers:{host:'merovant.sbs','x-forwarded-for':'203.0.113.7',...(body?{'content-type':'application/json',accept:'application/json, text/event-stream',origin:ORIGIN}:{}),...headers}},m=>{let d='';m.on('data',c=>d+=c).on('end',()=>{let json;try{json=JSON.parse(d)}catch{};done({status:m.statusCode,headers:m.headers,json})})});r.on('error',no);r.end(body&&JSON.stringify(body))})
 assert.equal((await ask('GET','/healthz')).status,200)
 const home=await ask('GET','/');assert.equal(home.status,200);assert.ok(home.headers['strict-transport-security']);assert.equal(home.headers['x-powered-by'],undefined)
 assert.equal((await ask('GET','/',null,{host:'other.example'})).status,404)
 assert.equal((await ask('POST','/api/challenge',{},{origin:'https://evil.example'})).status,403)
 const w=Wallet.createRandom(),asked=await ask('POST','/api/challenge',{address:w.address,chain:1}),{nonce,message}=asked.json,mark=asked.headers['set-cookie'][0]
 for(const flag of [/^merovant_ask=/,/HttpOnly/,/Secure/,/SameSite=Strict/,/Path=\/api;/,/Max-Age=300;/])assert.match(mark,flag)
 assert.match(message,/^merovant\.sbs wants you to sign in/);assert.match(message,/URI: https:\/\/merovant\.sbs/)
 const signature=await w.signMessage(message),back={cookie:mark.split(';')[0]},ok=await ask('POST','/api/verify',{nonce,signature},back)
 assert.equal(ok.json.address,w.address)
 const set=ok.headers['set-cookie'][0];assert.match(set,/^vesper=/);assert.match(set,/HttpOnly/);assert.match(set,/Secure/);assert.match(set,/SameSite=Strict/);assert.match(set,/Max-Age=604800/)
 assert.match(ok.headers['set-cookie'][1],/^merovant_ask=;.*Path=\/api;.*1970/)
 assert.equal((await ask('POST','/api/verify',{nonce,signature},back)).status,401)
 const cookie=set.split(';')[0]
 assert.equal((await ask('GET','/api/v1/keys',null,{cookie})).json.publicUrl,ORIGIN+'/mcp')
 const {token}=(await ask('POST','/api/v1/keys',{name:'Claude',scopes:['read'],fund:null,days:30},{cookie})).json
 const list={jsonrpc:'2.0',id:1,method:'tools/list',params:{}},names=r=>r.json.result.tools.map(x=>x.name)
 assert.ok(names(await ask('POST','/mcp',list,{origin:'https://claude.ai',authorization:'Bearer '+token})).includes('my_funds'))
 assert.equal((await ask('POST','/mcp',list,{origin:'https://evil.example',cookie})).status,401)
 assert.ok(!names(await ask('POST','/mcp',list,{origin:ORIGIN})).includes('my_funds'))
})
test('limits by address count a whole IPv6 network as one visitor',async t=>{
 const made=createApp({port:48992,file:':memory:',publicOrigin:ORIGIN,quotes:async()=>[],bars:async()=>[],wall:async()=>({stocks:[]}),swap:{quote:async()=>({}),list:()=>({})},log:{log(){},warn(){},error(){}}}),server=made.app.listen(48992,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const ask=(path,body,ip,headers={})=>new Promise((done,no)=>{const r=request({host:'127.0.0.1',port:48992,method:body?'POST':'GET',path,headers:{host:'merovant.sbs','x-forwarded-for':ip,origin:ORIGIN,'content-type':'application/json',accept:'application/json, text/event-stream',...headers}},m=>{m.resume().on('end',()=>done(m.statusCode))});r.on('error',no);r.end(body&&JSON.stringify(body))})
 const address=Wallet.createRandom().address,list={jsonrpc:'2.0',id:1,method:'tools/list',params:{}}
 for(const [name,max,path,body,headers] of [['challenge',30,'/api/challenge',{address,chain:1}],['verify',30,'/api/verify',{nonce:'x'}],['wrong key',30,'/mcp',list,{authorization:'Bearer x'}],['mcp',120,'/mcp',list]]){
  // Each limit gets its own network, so that they do not add up in the limit all changes share.
  const net='2001:db8:1:'+max.toString(16)+name.length+'::',codes=[]
  for(let i=1;i<=max+1;i++)codes.push(await ask(path,body,net+i.toString(16),headers))
  assert.equal(codes.indexOf(429),max,name);assert.notEqual(await ask(path,body,'2001:db8:2::1',headers),429,name)
 }
})
test('a public address must be https',()=>assert.throws(()=>createApp({file:':memory:',publicOrigin:'http://merovant.sbs'}),/https/))
