// MCP 6.0: cards in the chat, the check before buying, the preview of a burn, the call counter and the dial.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createApp} from '../server.mjs'
import {KEYED,createPulse} from '../server/mcp.mjs'
import {CARD_TOOLS,CARD_MIME} from '../server/cards.mjs'
import {SYMBOLS} from '../server/config.mjs'
import {signIn,exchange} from './help.mjs'
const OPEN=Date.UTC(2026,11,24,15),read=f=>readFileSync(new URL('../public/'+f,import.meta.url),'utf8')
// NVDA is close to fair. BAC is dear. KO is fair to buy but pays little back, IBM has nobody who buys.
function quote({symbol,side,amount}){
 const n=Number(amount),buy=side==='buy',off=symbol==='BAC'?300:symbol==='KO'&&!buy?20:symbol==='AMD'&&!buy?5:0,p=100*(1+(buy?off:-off)/100)
 if(symbol==='IBM'&&!buy)throw Object.assign(Error('No pool can fill this amount right now'),{status:404})
 return {symbol,side,token:symbol+'on',address:'0x',pay:{amount:n,unit:'USDC'},get:{amount:buy?n/p:n*p,unit:'x'},fair:{priceUsd:100},pool:{priceUsd:p,venues:[]},lossPct:off,verdict:off>5?'stop':'ok',note:'Note.'}
}
const coin=burned=>({address:'0xc8a35799AC1d97de0cDbd4712E465d77707d21E6',live:true,warm(){},burn:()=>[],state:async()=>({}),quote:async()=>({}),ledger:()=>({ready:true,through:'now',late:false,burns:{tokens:burned,count:1,latest:[]}})})
async function boot(t,port,more={}){
 const values=[100,102,101].map((price,i)=>({date:'2026-12-2'+i,price,pct:0})),made=createApp({port,file:':memory:',quotes:async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:OPEN/1000,values})),bars:async()=>[],wall:async()=>({asof:1,indexes:[],stocks:[],summary:null}),swap:exchange({quote:async q=>quote(q)}),coin:coin(1995000),now:()=>OPEN,...more}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 const clients=[],connect=async headers=>{const c=new Client({name:'test',version:'1'});await c.connect(new StreamableHTTPClientTransport(new URL(made.origin+'/mcp'),{requestInit:{headers}}));clients.push(c);return c}
 t.after(()=>{for(const c of clients)c.close();server.closeAllConnections();server.close();made.store.close()})
 const c=await connect({})
 return {c,connect,origin:made.origin,store:made.store,use:async(name,args={},who=c)=>{const r=await who.callTool({name,arguments:args});let data;try{data=JSON.parse(r.content[0].text)}catch{data=r.content[0].text}return {bad:!!r.isError,data}}}
}
test('every card tool names a card that exists, and only those do',async t=>{
 const s=await boot(t,47901),{tools}=await s.c.listTools(),{resources}=await s.c.listResources()
 assert.deepEqual(tools.filter(x=>x._meta?.ui).map(x=>x.name).sort(),[...CARD_TOOLS].sort())
 for(const x of tools.filter(x=>x._meta?.ui)){
  const uri=x._meta.ui.resourceUri;assert.equal(x._meta['ui/resourceUri'],uri);assert.ok(resources.some(r=>r.uri===uri&&r.mimeType===CARD_MIME))
  const c=(await s.c.readResource({uri})).contents[0];assert.equal(c.mimeType,CARD_MIME);assert.deepEqual(c._meta.ui.csp,{resourceDomains:[s.origin]})
  assert.ok(c.text.includes(`data-tool="${x.name}"`));assert.ok(c.text.length<140000)
  // A card loads fonts from this site and nothing else, and never calls an address by itself.
  for(const [,u] of c.text.matchAll(/(?:src|href)=["']?([^"'\s>]+)|url\(([^)]+)\)/g))if(u)assert.fail('loads '+u)
  assert.ok([...c.text.matchAll(/url\(([^)]+)\)/g)].every(([,u])=>u.startsWith(s.origin+'/')||u.startsWith('data:image/webp')||u==='#mcGlow'))
  assert.doesNotMatch(c.text,/fetch\(|XMLHttpRequest|innerHTML|eval\(/)
 }
})
test('fonts may be read from outside, nothing else may',async t=>{
 const s=await boot(t,47902),from=path=>fetch(s.origin+path,{headers:{origin:'null'}})
 const font=await from('/instrument-serif-regular.woff2');assert.equal(font.status,200);assert.equal(font.headers.get('access-control-allow-origin'),'*');await font.arrayBuffer()
 for(const path of ['/','/app.js','/api/v1/mcp/pulse','/api/v1/keys','/x/../api/v1/keys.woff2'])assert.notEqual((await from(path)).status,200,path)
 assert.equal((await fetch(s.origin+'/instrument-serif-regular.woff2',{method:'POST',headers:{origin:'null'}})).status,403)
})
test('the check before buying takes the worse of the price and the way back',async t=>{
 let clock=OPEN
 const s=await boot(t,47903,{now:()=>clock}),ask=async symbol=>(clock+=61000,(await s.use('buy_check',{symbol})).data)
 let r=await ask('NVDA');assert.equal(r.verdict,'ok');assert.equal(r.returnsUsdc,100);assert.equal(r.checks.length,4);assert.match(r.checks[2].text,/Open now/);assert.match(r.checks[3].text,/% a day/)
 r=await ask('AMD');assert.equal(r.verdict,'warn');assert.equal(r.lostPct,5)
 r=await ask('KO');assert.equal(r.verdict,'stop');assert.match(r.summary,/get out/)
 r=await ask('BAC');assert.equal(r.verdict,'stop');assert.match(r.summary,/far from fair/)
 r=await ask('IBM');assert.equal(r.verdict,'stop');assert.equal(r.returnsUsdc,null);assert.match(r.checks[1].text,/Nobody/)
})
test('a burn preview counts whole lights and stays inside the supply',async t=>{
 const s=await boot(t,47904),r=(await s.use('burn_preview',{amount:5000})).data
 assert.deepEqual([r.before.lights,r.after.lights,r.after.tokens,r.after.pctOfSupply],[199,200,2000000,.2]);assert.match(r.summary,/1 more lights?/)
 assert.equal((await s.use('burn_preview',{amount:999000000})).bad,true);assert.equal((await s.use('burn_preview',{amount:0})).bad,true)
})
test('the counter names tools, never people, and leaves out the site and private tools',async t=>{
 const s=await boot(t,47905),{owner}=await signIn(s.origin),pulse=async()=>(await fetch(s.origin+'/api/v1/mcp/pulse')).json()
 await s.use('fund_rules');await s.use('fund_rules');await s.use('market_calendar')
 const site=await s.connect({origin:s.origin});await s.use('fund_rules',{},site)
 const key=s.store.issueKey({owner,name:'Agent',scopes:['read'],until:OPEN+1e9,now:OPEN})
 const mine=await s.connect({authorization:'Bearer '+key.token});assert.equal((await s.use('my_funds',{},mine)).bad,false)
 const p=await pulse();assert.equal(p.calls,3);assert.deepEqual(p.tools,{fund_rules:2,market_calendar:1});assert.deepEqual(p.latest.map(x=>x.n),[3,2,1]);assert.deepEqual(Object.keys(p).sort(),['calls','latest','since','tools'])
 const c=createPulse(()=>0);for(const n of KEYED)c.hit(n);assert.equal(c.view().calls,0);for(let i=0;i<99;i++)c.hit('start_here');assert.equal(c.view().latest.length,24)
})
test('the dial names every tool of the server once, with the right lock',async t=>{
 const s=await boot(t,47906),open=(await s.c.listTools()).tools,window={},body=read('dial.js')
 new Function('window','document','matchMedia',body)(window,{},()=>({matches:false}))
 const T=window.dialTools,locked=Object.keys(T).filter(n=>typeof T[n][2]==='string')
 assert.deepEqual(Object.keys(T).filter(n=>!locked.includes(n)).sort(),open.map(x=>x.name).sort());assert.deepEqual(locked.sort(),[...KEYED].sort())
 for(const x of open){const args=T[x.name][2];if(args===undefined)continue;for(const need of x.inputSchema.required||[])assert.ok(need in args,x.name+' '+need);for(const k in args)assert.ok(k in x.inputSchema.properties,x.name+' '+k)}
 for(const f of ['dial.js','cards.js'])assert.doesNotMatch(read(f),/innerHTML|insertAdjacentHTML/)
})
