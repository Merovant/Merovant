import test from 'node:test'
import assert from 'node:assert/strict'
import {AbiCoder} from 'ethers'
import {createApp} from '../server.mjs'
import {createSwap,fairPrice,verdict,lossOf} from '../server/swap.mjs'
import {USDC,ROUTER,BEACON,POSTED,TOKENS} from '../server/tokens.mjs'
import {STOCKS} from '../server/wall.mjs'
const quiet={log(){},warn(){},error(){}},T=1_900_000_000,ME='0x2222222222222222222222222222222222222222',E18=10n**18n
const word=(types,values)=>AbiCoder.defaultAbiCoder().encode(types,values)
// A small stand-in for Yahoo, Ethereum and KyberSwap. Stock 100 USD, one share per token, the pool gives `out` tokens for 100 USDC.
function world(set={}){
 const w={out:E18,held:10n**9n,allowed:0n,symbol:'NVDAon',beacon:BEACON,posted:100,postedAt:T-3600,calls:[],down:[],...set}
 w.ask=async(url,options={})=>{
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status})
  w.calls.push(url)
  if(w.down.some(d=>url.includes(d)))throw Error('offline')
  if(url.includes('yahoo'))return json({chart:{result:[{meta:{symbol:'NVDA',currency:'USD'},timestamp:[T-3660,T-120],indicators:{quote:[{close:[100,100]}]}}]}})
  if(url.includes('cow.fi')&&w.cow){await w.cow;const b=JSON.parse(options.body);return json({quote:{sellToken:b.sellToken,buyToken:b.buyToken,sellAmount:b.sellAmountBeforeFee,feeAmount:'0',buyAmount:String(E18)},id:7})}
  if(url.includes('/routes?')){
   await w.pools
   if(w.kyberStatus)return json({message:'Forbidden'},w.kyberStatus)
   const p=new URL(url).searchParams
   return json({code:0,data:{routerAddress:ROUTER,routeSummary:{tokenIn:p.get('tokenIn'),tokenOut:p.get('tokenOut'),amountIn:p.get('amountIn'),amountOut:String(w.out),gasUsd:'0.1',route:[[{exchange:'uniswap-v4'}]]}}})
  }
  const answer=({id,method,params:[c,,state]})=>{
   const ok=result=>({jsonrpc:'2.0',id,result}),f=c?.data?.slice(0,10)
   if(method==='eth_blockNumber')return ok('0x100000')
   if(method==='eth_getLogs'){w.looks=(w.looks||0)+1;return ok(w.looks===1&&w.past?[{topics:[c.topics[0],'0x'+TOKENS.NVDA.slice(2).toLowerCase().padStart(64,'0')],data:word(['uint256','uint256','uint256','uint256'],[104n*E18,T-3590,103n*E18,T-2000])}]:[])}
   if(method==='eth_getStorageAt')return ok('0x'+w.beacon.slice(2).padStart(64,'0'))
   if(c.to===POSTED)return ok(word(['uint256','uint64','uint32','uint16'],[BigInt(w.posted)*E18,w.postedAt,172800,1000]))
   if(f==='0x95d89b41')return ok(word(['string'],[w.symbol]))
   if(f==='0x313ce567')return ok(word(['uint8'],[18]))
   if(f==='0x70a08231')return ok(word(['uint256'],[w.held]))
   if(f==='0xdd62ed3e')return ok(word(['uint256'],[w.allowed]))
   throw Error('unexpected call '+f)
  }
  return json(JSON.parse(options.body).map(answer))
 }
 w.swap=createSwap({ask:w.ask,rpcs:['https://one.test','https://two.test'],trading:true,now:()=>(w.t??T)*1000,log:quiet,...set.options})
 return w
}
const buy={symbol:'NVDA',side:'buy',amount:'100'}
const status=(p,code,text)=>assert.rejects(p,e=>e.status===code&&(!text||text.test(e.message))||assert.fail(e.status+' '+e.message))

test('fair price: shares per token come from prices of the same minute',()=>{
 const bars=[[1000,100],[2000,110]]
 let f=fairPrice({posted:{price:104,at:1010},bars});assert.equal(f.basis,'stock');assert.equal(f.shares,1.04);assert.ok(Math.abs(f.price-114.4)<1e-9)
 f=fairPrice({posted:{price:120,at:5000},bars});assert.equal(f.basis,'issuer');assert.equal(f.price,120);assert.equal(f.shares,null,'an old stock price says nothing about shares per token')
 f=fairPrice({posted:null,bars,known:2});assert.equal(f.price,220)
 assert.equal(fairPrice({posted:{price:99,at:900},bars}).basis,'issuer')
 assert.equal(fairPrice({posted:null,bars}),null);assert.equal(fairPrice({posted:null,bars:[]}),null)
})
test('a price posted at night is matched through an earlier one, unless there was a split',()=>{
 const bars=[[1000,100],[2000,110],[9000,120]],posted={price:115,at:5000}
 let f=fairPrice({posted,bars,past:[{price:113,at:4000},{price:104,at:1010}]});assert.equal(f.basis,'stock');assert.equal(f.shares,1.04);assert.ok(Math.abs(f.price-124.8)<1e-9)
 f=fairPrice({posted:{price:57,at:5000},bars,past:[{price:104,at:1010}]});assert.equal(f.shares,null);assert.equal(f.price,57,'the newest post alone counts')
 f=fairPrice({posted,bars,past:[{price:116,at:4500},{price:114.5,at:4000}]});assert.equal(f.basis,'estimate');assert.ok(Math.abs(f.shares-115/110)<1e-9);assert.equal(verdict('buy',.2,0,false,true).verdict,'warn')
 assert.equal(fairPrice({posted,bars,past:[{price:116,at:4500},{price:109,at:4000}]}).basis,'issuer','posts that disagree give no estimate')
 assert.equal(fairPrice({posted:{price:57,at:5000},bars,known:1.04}).shares,null)
})
test('loss and verdict point the right way for buyers and sellers',()=>{
 assert.ok(Math.abs(lossOf('buy',100,103)-3)<1e-9);assert.ok(Math.abs(lossOf('sell',100,97)-3)<1e-9);assert.equal(lossOf('buy',undefined,1),null)
 const v=(...a)=>verdict('buy',...a).verdict
 assert.equal(v(0.2,0.1,false),'ok');assert.equal(v(2,0.1,false),'warn');assert.equal(v(6,0,false),'stop');assert.equal(v(-6,0,false),'stop');assert.equal(v(null,0,false),'stop');assert.equal(v(0,3,false),'warn');assert.equal(v(0,0,true),'warn')
 assert.match(verdict('sell',30,0).note,/pays 30% less/)
})
test('every listed token belongs to a stock on the wall and appears once',()=>{
 for(const [s,a] of Object.entries(TOKENS)){assert.ok(STOCKS[s]);assert.match(a,/^0x[a-f0-9]{40}$/)}
 assert.equal(new Set(Object.values(TOKENS)).size,Object.keys(TOKENS).length)
})
test('a quote compares the pool with the fair price',async()=>{
 const w=world({out:E18*98n/100n}),q=await w.swap.quote(buy)
 assert.equal(q.stock.priceUsd,100);assert.equal(q.fair.priceUsd,100);assert.equal(q.sharesPerToken,1);assert.equal(q.lossPct,2.04);assert.equal(q.verdict,'warn');assert.deepEqual(q.pool.venues,['uniswap-v4'])
 const n=w.calls.length;await w.swap.quote(buy);assert.equal(w.calls.length,n,'the same question is answered from memory')
})
test('a fake token, a bad request and a silent service all end without a quote',async()=>{
 await status(world({symbol:'NVDA'}).swap.quote(buy),502,/not the Ondo token/)
 await status(world({beacon:ME}).swap.quote(buy),502,/not the Ondo token/)
 for(const bad of [{amount:'0'},{amount:'1e5'},{amount:5},{side:'x'},{amount:'-1'}])await status(world().swap.quote({...buy,...bad}),400)
 for(const symbol of [['NVDA'],{},Object.create(null),null,5])await status(world().swap.quote({...buy,symbol}),404,/Unknown stock/)
 await status(world().swap.quote({...buy,symbol:'MS'}),404);await status(world().swap.quote({...buy,symbol:'__proto__'}),404)
 await status(world({down:['kyberswap']}).swap.quote(buy),503)
 const w=world({kyberStatus:403});await status(w.swap.quote(buy),429);const n=w.calls.filter(u=>u.includes('kyber')).length
 await status(w.swap.quote({...buy,amount:'5'}),429);assert.equal(w.calls.filter(u=>u.includes('kyber')).length,n,'the router is left alone after it asks to slow down')
 await status(world({down:['.test']}).swap.quote(buy),503,/Ethereum/)
})
test('the second public node answers when the first is down',async()=>{
 assert.equal((await world({down:['one.test']}).swap.quote(buy)).verdict,'ok')
})
test('the node that answered goes first, and only the search through events may take long',async t=>{
 const waits=[],w=world({down:['one.test'],posted:103,postedAt:T-2000,past:true});t.mock.method(AbortSignal,'timeout',ms=>{waits.push(ms)})
 const ask=w.ask,nodes=[];w.swap=createSwap({ask:(u,o)=>{const ms=waits.at(-1);if(u.includes('.test'))nodes.push([u,o.body.includes('eth_getLogs'),ms]);return ask(u,o)},rpcs:['https://one.test','https://two.test'],now:()=>T*1000,log:quiet})
 await w.swap.quote(buy);assert.ok(nodes.some(x=>x[1]));for(const [,logs,ms] of nodes)assert.equal(ms,logs?8000:3000)
 nodes.length=0;w.down=['two.test'];await w.swap.balances(ME,[]).catch(()=>{});assert.deepEqual(nodes.map(x=>x[0]),['https://two.test','https://one.test'])
})
test('a slow exchange does not hold up the other one, and a signature waits for CoW',async t=>{
 const never=new Promise(()=>{}),flush=async()=>{for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r))}
 const race=async(set,call,ms)=>{
  t.mock.timers.enable({apis:['setTimeout']})
  try{let out;const w=world(set),p=call(w).then(x=>out=x);await flush();t.mock.timers.tick(ms-1);await flush();assert.equal(out,undefined,'too early');t.mock.timers.tick(1);await flush();return out}finally{t.mock.timers.reset()}
 }
 const quote=w=>w.swap.quote(buy),offer=w=>w.swap.offer(w.swap.parse(buy),ME)
 let q=await race({cow:never},quote,6000);assert.equal(q.via,'kyber');assert.equal(q.signable,false)
 q=await race({cow:Promise.resolve(),pools:never},quote,2000);assert.equal(q.via,'cow');assert.equal(q.signable,true);assert.equal(q.compared,null)
 assert.equal(await race({cow:never},offer,9000),undefined,'only CoW can be signed')
 const lateNo=[];process.on('unhandledRejection',lateNo.push.bind(lateNo));let no;const cow=new Promise((_,r)=>no=r);cow.catch(()=>{})
 await race({cow},quote,6000);no(Error('late'));await flush();assert.deepEqual(lateNo,[]);process.removeAllListeners('unhandledRejection')
})
test('a price to sign asks the shared pools only when CoW has none',async()=>{
 const routes=w=>w.calls.filter(u=>u.includes('/routes?')).length,offer=w=>w.swap.offer(w.swap.parse(buy),ME)
 let w=world({cow:Promise.resolve(),pools:new Promise(()=>{})})
 for(let i=0;i<15;i++)assert.equal((await offer(w)).signed.buyAmount,String(E18))
 assert.equal(routes(w),0);w.pools=null;assert.equal((await w.swap.quote({...buy,amount:'7'})).compared.name,'KyberSwap pools','the readers still have their pools')
 w=world();const q=await offer(w);assert.equal(q.signed,null);assert.equal(q.view.via,'kyber');assert.equal(routes(w),1)
})
test('a quote leaves no timer behind',async()=>{
 const timers=()=>process.getActiveResourcesInfo().filter(x=>x==='Timeout').length,n=timers()
 await world({cow:Promise.resolve()}).swap.quote(buy);assert.equal(timers(),n)
 await status(world({cow:new Promise(()=>{}),beacon:ME}).swap.quote(buy),502);assert.equal(timers(),n)
})
test('without a fair price a quote can be read, not bought',async()=>{
 const w=world({posted:0,down:['yahoo']}),q=await w.swap.quote(buy)
 assert.equal(q.fair,null);assert.equal(q.lossPct,null);assert.equal(q.verdict,'stop')
})
test('over HTTP: quotes are open to the site only and have a limit',async t=>{
 const w=world(),port=48969,made=createApp({port,file:':memory:',quotes:async()=>[],bars:async()=>[],wall:async()=>({stocks:[]}),swap:w.swap,log:quiet}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const post=(path,body,headers={})=>fetch(made.origin+path,{method:'POST',headers:{origin:made.origin,'content-type':'application/json',...headers},body:JSON.stringify(body)})
 assert.equal((await (await fetch(made.origin+'/api/v1/tokens')).json()).tokens.length,Object.keys(TOKENS).length)
 assert.equal((await post('/api/v1/tokens/quote',buy)).status,200);assert.equal((await post('/api/v1/tokens/quote',buy,{origin:'https://evil.test'})).status,403)
 assert.equal((await post('/api/v1/tokens/steal',buy)).status,404);assert.equal((await post('/api/v1/tokens/rehearse',buy)).status,404)
 assert.equal((await (await fetch(made.origin+'/api/v1/tokens/radar')).json()).measured,0)
 const codes=[];for(let i=0;i<9;i++)codes.push((await post('/api/v1/tokens/quote',buy)).status);assert.ok(codes.includes(429))
})
test('an agent can read a token price and has no tool that could spend',async t=>{
 const w=world(),port=48970,made=createApp({port,file:':memory:',quotes:async()=>[],bars:async()=>[],wall:async()=>({stocks:[]}),swap:w.swap,log:quiet}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const rpc=async(method,params)=>(await (await fetch(made.origin+'/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json()).result
 const call=async args=>{const r=await rpc('tools/call',{name:'token_quote',arguments:args});return {error:!!r.isError,data:JSON.parse(r.content[0].text)}}
 const tool=(await rpc('tools/list',{})).tools.find(x=>x.name==='token_quote');assert.equal(tool.annotations.readOnlyHint,true)
 const q=await call({symbol:'nvda',amount:100});assert.equal(q.data.canTrade,false);assert.equal(q.data.quote.verdict,'ok');assert.equal(q.data.passed,undefined)
 assert.deepEqual([(await call({symbol:'MS',amount:1})).error,(await call({symbol:'MS',amount:1})).data.error],[true,'MS has no Ondo token'])
})
test('a crowd with one question costs one request, and a busy router still leaves something to read',async()=>{
 const w=world(),kyber=()=>w.calls.filter(u=>u.includes('/routes?')).length
 await Promise.all(Array.from({length:50},()=>w.swap.quote(buy)));assert.equal(kyber(),1)
 w.t=T+20;w.kyberStatus=429
 const q=await w.swap.quote(buy);assert.equal(q.late,true);assert.equal(q.at,new Date(T*1000).toISOString())
 w.t=T+90;await status(w.swap.quote(buy),429);w.t=T+120;w.kyberStatus=0;assert.equal((await w.swap.quote(buy)).late,undefined)
})
test('night and weekend: the newest known price wins, and an old one is called old',async()=>{
 let w=world({postedAt:T-5,posted:103});let q=await w.swap.quote(buy);assert.equal(q.fair.basis,'issuer');assert.equal(q.fair.priceUsd,103);assert.equal(q.lossPct,-2.91)
 w=world();w.t=T+2*86400;q=await w.swap.quote(buy);assert.equal(q.fair.old,true);assert.equal(q.verdict,'warn');assert.match(q.note,/exchange is closed/)
 w=world({out:E18*9n/10n});w.t=T+2*86400;assert.equal((await w.swap.quote(buy)).verdict,'stop')
})
test('a night price finds the shares per token in the events of the last days, once for everyone',async()=>{
 const w=world({posted:103,postedAt:T-2000,past:true}),q=await w.swap.quote(buy)
 assert.equal(q.fair.basis,'stock');assert.equal(q.sharesPerToken,1.04);assert.equal(q.fair.priceUsd,104)
 await w.swap.fair('AAPL').catch(()=>{});assert.equal(w.looks,3,'three days, one look')
})
test('a router key goes to the key gateway in a header and never into an answer',async()=>{
 const w=world();let seen;const swap=createSwap({ask:(u,o)=>{if(u.includes('kyberswap'))seen=[u,o.headers['X-Api-Key']];return w.ask(u,o)},rpcs:['https://one.test'],kyberKey:'secret-1',now:()=>T*1000,log:quiet})
 assert.doesNotMatch(JSON.stringify(await swap.quote(buy)),/secret-1/);assert.match(seen[0],/^https:\/\/api\.kyberswap\.com\/swap\/ethereum\/api\/v1\/routes/);assert.equal(seen[1],'secret-1')
})
