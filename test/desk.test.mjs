// Real orders, with a small stand-in for CoW Protocol, Ethereum and Yahoo. The stand-in checks signatures the way the real service does.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {Interface,AbiCoder,Wallet,TypedDataEncoder} from 'ethers'
import {createApp} from '../server.mjs'
import {createSwap} from '../server/swap.mjs'
import {SYMBOLS} from '../server/config.mjs'
import {access,traders} from '../server/desk.mjs'
import {APP,APP_HASH,createCow,domain,line,uidOf} from '../server/cow.mjs'
import {USDC,BEACON,POSTED,TOKENS,RELAYER,SETTLEMENT,MULTICALL} from '../server/tokens.mjs'
const quiet={log(){},warn(){},error(){}},T=1_900_000_000,E18=10n**18n,JSONH={'content-type':'application/json'}
const word=(types,values)=>AbiCoder.defaultAbiCoder().encode(types,values)
const typesOf=p=>{const {EIP712Domain,...t}=p.types;return t}
const sign=(wallet,p)=>wallet.signTypedData(p.domain,typesOf(p),p.message)
function world(set={}){
 const w={price:100,held:10n**9n,allowed:10n**30n,posted:100,orders:new Map(),sent:[],looks:0,t:T,cowDown:false,...set}
 const json=(body,status=200)=>new Response(JSON.stringify(body),{status})
 w.ask=async(url,options={})=>{
  const body=options.body&&JSON.parse(options.body)
  if(url.includes('yahoo'))return json({chart:{result:[{meta:{symbol:/chart\/(\w+)/.exec(url)[1],currency:'USD'},timestamp:[w.t-3660,w.t-120],indicators:{quote:[{close:[100,100]}]}}]}})
  if(url.includes('kyberswap'))return json({code:4008},400)
  if(url.includes('cow.fi')){
   if(w.cowDown)throw Error('offline')
   if(url.endsWith('/quote')){
    if(w.slow)await new Promise(r=>setTimeout(r,w.slow))
    assert.equal(body.appData,APP);assert.equal(body.appDataHash,APP_HASH);assert.equal(body.receiver,body.from)
    if(w.noPrice)return json({errorType:'NoLiquidity'},404)
    const buy=body.sellToken===USDC,n=BigInt(body.sellAmountBeforeFee),out=buy?n*10n**14n/BigInt(Math.round(w.price*100)):n*BigInt(Math.round(w.price*100))/10n**14n
    return json({quote:{sellToken:body.sellToken,buyToken:body.buyToken,sellAmount:String(n-1000n),feeAmount:'1000',buyAmount:String(out)},id:7})
   }
   if(url.endsWith('/orders')&&options.method==='POST'){
    const {appData,appDataHash,signingScheme,signature,from,quoteId,...rest}=body,order={...rest,appData:appDataHash}
    w.sent.push(body)
    if(w.lose){const uid=uidOf(order,from);if(w.lose==='late')w.orders.set(uid,{status:'open'});throw Error('timeout')}
    if(w.refuse)return json({errorType:w.refuse},400)
    const uid=uidOf(order,from);w.orders.set(uid,{status:'open',sell:order.sellAmount,buy:order.buyAmount});await w.meanwhile?.();return json(uid,201)
   }
   if(options.method==='DELETE'){for(const u of body.orderUids)w.orders.get(u).status='cancelled';return json('Cancelled')}
   if(url.includes('/trades'))return json(w.noTx?[]:[{txHash:'0x'+'ab'.repeat(32)}])
   w.looks++;const o=w.orders.get(url.split('/').at(-1));return o?json({status:o.status,executedSellAmount:o.sell,executedBuyAmount:o.buy}):json({},404)
  }
  return json(body.map(({id,method,params:[c]})=>{
   const ok=result=>({jsonrpc:'2.0',id,result}),f=c.data?.slice(0,10)
   if(method==='eth_getStorageAt')return ok('0x'+BEACON.slice(2).padStart(64,'0'))
   if(c.to===POSTED)return ok(w.posted?word(['uint256','uint64','uint32','uint16'],[BigInt(w.posted)*E18,w.t-3600,172800,1000]):word(['uint256','uint64','uint32','uint16'],[0n,0,0,0]))
   if(c.to===MULTICALL)return ok(word(['tuple(bool,bytes)[]'],[[[true,word(['uint256'],[250000000n])],...Object.keys(TOKENS).map(s=>[true,word(['uint256'],[s==='NVDA'?2n*E18:0n])]),[true,word(['uint256'],[E18/100n])]]]))
   if(f==='0x95d89b41')return ok(word(['string'],[Object.entries(TOKENS).find(([,a])=>a===c.to)[0]+'on']))
   if(f==='0x313ce567')return ok(word(['uint8'],[18]))
   if(f==='0x70a08231')return ok(word(['uint256'],[c.to===USDC?w.held:3n*E18]))
   if(f==='0xdd62ed3e')return ok(word(['uint256'],[w.allowed]))
   throw Error('unexpected call '+f)
  }))
 }
 return w
}
let port=49200
async function site(t,set={},opts={}){
 const w=world(set),mine=port++,origin=opts.hosted?'https://merovant.test':'http://127.0.0.1:'+mine
 const swap=createSwap({ask:w.ask,rpcs:['https://one.test'],trading:opts.trading??true,cowRest:1,now:()=>w.t*1000,log:quiet})
 const made=createApp({port:mine,file:':memory:',quotes:opts.quotes?()=>opts.quotes(w):async()=>[],bars:async()=>[],wall:async()=>({stocks:[]}),swap,only:opts.only??null,log:quiet,now:()=>w.t*1000,...(opts.hosted?{publicOrigin:origin}:{})}),server=made.app.listen(mine,'127.0.0.1')
 await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const {request}=await import('node:http')
 const http=(path,{body,headers={},method=body?'POST':'GET'}={})=>new Promise((done,no)=>{const q=request({port:mine,host:'127.0.0.1',path,method,headers:{host:new URL(origin).host,origin,...JSONH,...headers}},r=>{let s='';r.on('data',d=>s+=d);r.on('end',()=>{let j=null;try{j=JSON.parse(s)}catch{};done({status:r.statusCode,json:j,cookie:r.headers['set-cookie']?.[0].split(';')[0]})})});q.on('error',no);q.end(body&&JSON.stringify(body))})
 const enter=async()=>{
  const wallet=Wallet.createRandom(),asked=await http('/api/challenge',{body:{address:wallet.address,chain:1}}),c=asked.json,{cookie}=await http('/api/verify',{body:{nonce:c.nonce,signature:await wallet.signMessage(c.message)},headers:{cookie:asked.cookie||''}})
  const as=(path,body,headers={})=>http('/api/v1/'+path,{body,headers:{cookie,...headers}})
  const agent=async(scopes,name='Scout')=>{const k=(await as('keys',{name,scopes,fund:null,days:7})).json;return async(tool,args={})=>{const r=(await http('/mcp',{body:{jsonrpc:'2.0',id:1,method:tool==='list'?'tools/list':'tools/call',params:tool==='list'?{}:{name:tool,arguments:args}},headers:{accept:'application/json, text/event-stream',authorization:'Bearer '+k.token}})).json.result;return tool==='list'?r.tools:{error:!!r.isError,data:r.content?.[0].text.startsWith('{')?JSON.parse(r.content[0].text):r.content?.[0].text}}}
  return {wallet,as,agent,owner:wallet.address.toLowerCase()}
 }
 return {w,http,enter,...made}
}
const market={symbol:'NVDA',side:'buy',amount:'100',accepted:String(E18),eligible:true},limit={symbol:'NVDA',side:'buy',amount:'100',limitPriceUsd:90,days:7,eligible:true}

test('buying takes one signature over exactly what was shown, and the order is followed to the end',async t=>{
 const s=await site(t),me=await s.enter(),p=(await me.as('desk/prepare',market)).json,m=p.sign.message
 assert.equal(p.approve,null);assert.equal(p.sign.domain.verifyingContract,SETTLEMENT);assert.equal(m.receiver,me.wallet.address)
 assert.equal(m.sellToken.toLowerCase(),USDC);assert.equal(m.buyToken.toLowerCase(),TOKENS.NVDA);assert.equal(m.sellAmount,'100000000');assert.equal(BigInt(m.buyAmount),E18*995n/1000n);assert.equal(m.feeAmount,'0');assert.equal(m.partiallyFillable,false)
 assert.equal((await me.as('desk')).json.orders.length,0,'a draft is not an order')
 const r=await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)});assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.json.status,'open')
 assert.equal(s.w.sent.length,1);assert.equal(s.w.sent[0].quoteId,7)
 assert.equal((await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})).status,409);assert.equal(s.w.sent.length,1,'the same order is never sent twice')
 s.w.orders.get(r.json.uid).status='fulfilled'
 const done=(await me.as('desk/orders/'+p.id)).json;assert.equal(done.status,'filled');assert.equal(done.sold,100);assert.equal(done.bought,.995);assert.match(done.tx,/^0x(ab){32}$/)
})
test('the typed data hashes the same way as in the exchange contract',()=>{
 assert.equal(TypedDataEncoder.hashDomain(domain()),'0xc078f884a2676e1345748b1feace7b0abee5d00ecadb6e574dcdd109a63e8943','read from the contract on Ethereum')
})
test('an allowance covers this order and the open ones, and nothing more',async t=>{
 const s=await site(t,{allowed:0n,held:250000000n}),me=await s.enter(),amount=async o=>new Interface(['function approve(address,uint256)']).decodeFunctionData('approve',o.approve.data)
 let p=(await me.as('desk/prepare',limit)).json;assert.equal(p.approve.to,USDC);assert.deepEqual([...await amount(p)],[RELAYER,100000000n])
 await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})
 p=(await me.as('desk/prepare',limit)).json;assert.equal((await amount(p))[1],200000000n)
 await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})
 const no=await me.as('desk/prepare',limit);assert.equal(no.status,409);assert.match(no.json.error,/promised to open orders/)
})
test('a limit order guarantees its price and refuses a slip of the finger',async t=>{
 const s=await site(t),me=await s.enter()
 const p=(await me.as('desk/prepare',limit)).json;assert.ok(Math.abs(p.atLeast-100/90)<1e-9);assert.equal(p.sign.message.validTo,T+7*86400)
 const sell=(await me.as('desk/prepare',{...limit,side:'sell',amount:'1.5',limitPriceUsd:120.5})).json;assert.equal(sell.atLeast,180.75);assert.equal(sell.sign.message.sellAmount,String(E18*3n/2n))
 assert.match((await me.as('desk/prepare',{...limit,limitPriceUsd:900})).json.error,/worse than the fair price/);assert.match((await me.as('desk/prepare',{...limit,side:'sell',amount:'1',limitPriceUsd:10})).json.error,/worse than the fair price/)
 for(const bad of [{limitPriceUsd:'90'},{limitPriceUsd:0},{limitPriceUsd:.004},{days:365},{days:null}])assert.equal((await me.as('desk/prepare',{...limit,...bad})).status,400)
 assert.match((await me.as('desk/prepare',{...limit,limitPriceUsd:.004})).json.error,/at least one cent/)
})
test('nothing to sign when a check fails',async t=>{
 const s=await site(t),me=await s.enter(),no=async(body,code,text)=>{const r=await me.as('desk/prepare',body);assert.equal(r.status,code,JSON.stringify(r.json));if(text)assert.match(r.json.error,text)}
 assert.equal((await s.http('/api/v1/desk/prepare',{body:market})).status,401)
 await no({...market,eligible:'yes'},400,/may hold/);await no({...market,accepted:undefined},400);await no({...market,slippage:900},400);await no({...market,amount:'-1'},400);await no({...market,symbol:'MS'},404)
 await no({...market,accepted:String(E18*2n)},409,/moved/);await no({...market,id:'ffffffffffffffff'},404)
 s.w.held=5n;await no(market,409,/holds/);s.w.held=10n**9n
 s.w.price=200;s.w.t+=60;await no({...market,accepted:String(E18/2n)},409,/more than fair/)
 s.w.price=100;s.w.noPrice=true;assert.notEqual((await me.as('desk/prepare',market)).status,200)
 assert.equal(s.w.sent.length,0)
})
test('without a fair price a quote says stop',async()=>{const w=world({posted:0}),swap=createSwap({ask:(u,o)=>{if(u.includes('yahoo'))throw Error('offline');return w.ask(u,o)},rpcs:['https://one.test'],trading:true,cowRest:1,now:()=>T*1000,log:quiet});assert.equal((await swap.quote({symbol:'NVDA',side:'buy',amount:'100'})).verdict,'stop')})
test('a wrong signature, a stranger and an old price are refused',async t=>{
 const s=await site(t),me=await s.enter(),other=await s.enter(),p=(await me.as('desk/prepare',market)).json
 assert.equal((await me.as('desk/sign',{id:p.id,signature:await sign(other.wallet,p.sign)})).status,400)
 assert.equal((await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,{...p.sign,message:{...p.sign.message,buyAmount:'1'}})})).status,400)
 assert.equal((await me.as('desk/sign',{id:p.id,signature:'0x12'})).status,400)
 assert.equal((await other.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})).status,404);assert.equal((await other.as('desk/orders/'+p.id)).status,404)
 s.w.t+=601;assert.match((await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})).json.error,/ten minutes/);assert.equal(s.w.sent.length,0)
})
test('a lost answer is looked up, not sent again',async t=>{
 const s=await site(t,{lose:'late'}),me=await s.enter(),send=async()=>{const p=(await me.as('desk/prepare',market)).json;return (await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})).json}
 let o=await send();assert.equal(o.status,'sending');assert.equal((await me.as('desk/orders/'+o.id)).json.status,'open')
 s.w.lose='gone';o=await send();s.w.t+=61;await s.desk.sweep();assert.equal((await me.as('desk/orders/'+o.id)).json.status,'sending','a minute is too early to give up')
 s.w.t+=540;await s.desk.sweep();const lost=(await me.as('desk/orders/'+o.id)).json;assert.equal(lost.status,'failed');assert.equal(lost.lost,true);assert.match(lost.why,/no record/)
 s.w.lose=null;s.w.refuse='InsufficientAllowance';const p=(await me.as('desk/prepare',market)).json,r=await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)});assert.equal(r.status,409);assert.match(r.json.error,/allowance/)
 s.w.orders.set(uidOf(p.sign.message,me.wallet.address),{status:'open'});await s.desk.sweep();assert.equal((await me.as('desk/orders/'+p.id)).json.status,'failed','what CoW refused is final')
})
test('cancelling needs the owner, and works from anywhere, with trading off too',async t=>{
 const s=await site(t),me=await s.enter(),other=await s.enter(),p=(await me.as('desk/prepare',limit)).json
 await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})
 const c=(await me.as('desk/cancel',{id:p.id})).json;assert.equal(c.sign.primaryType,'OrderCancellations')
 assert.equal((await me.as('desk/cancel',{id:p.id,signature:await sign(other.wallet,c.sign)})).status,400);assert.equal((await other.as('desk/cancel',{id:p.id})).status,404)
 assert.equal((await me.as('desk/cancel',{id:p.id,signature:await sign(me.wallet,c.sign)})).json.status,'cancelled')
 const off=await site(t,{},{trading:false}),you=await off.enter();assert.equal((await you.as('desk/prepare',market)).status,403)
})
test('the switch: off, everyone or named wallets, and a typo leaves it off',()=>{
 const a='0x9008D19f58AAbD9eD0D60971565AA8510560ab41',b='0xc92e8bdf79f0507f65a392b0ab4667716bfe0110'
 for(const x of [undefined,'','0',' '])assert.deepEqual(traders(x),{on:false,only:null});assert.deepEqual(traders('1'),{on:true,only:null})
 assert.deepEqual(traders(a+', '+b),{on:true,only:new Set([a.toLowerCase(),b])})
 for(const x of ['yes','true','2',a+',',a.slice(0,-1),a.replace('D19f','d19f'),a+',everyone',a.slice(2)])assert.deepEqual(traders(x),{on:false,only:null,wrong:true},x)
})
test('named wallets only: everyone else reads prices and sees no way to buy',async t=>{
 const only=new Set(),s=await site(t,{},{only}),me=await s.enter(),other=await s.enter(),open=async who=>(await (who?who.as('tokens'):s.http('/api/v1/tokens'))).json.trading
 let p=await other.as('desk/prepare',market);assert.equal(p.status,403);assert.match(p.json.error,/not open to this wallet/)
 only.add(me.owner)
 assert.equal(await open(),false);assert.equal(await open(other),false);assert.equal(await open(me),true)
 assert.equal((await other.as('desk/prepare',market)).status,403);assert.equal((await other.as('desk')).json.trading,false);assert.equal((await me.as('desk')).json.trading,true)
 const idea={symbol:'NVDA',side:'buy',amount:50,reason:'A small first position.',requestId:'idea-0003'},theirs=await other.agent(['propose']),mine=await me.agent(['propose'])
 assert.match((await theirs('propose_order',idea)).data.error,/not open to this wallet/);assert.equal((await theirs('my_orders')).data.ordersOn,false);assert.equal((await mine('propose_order',idea)).data.status,'proposed')
 const start=(await theirs('start_here')).data;assert.equal(start.orders.switchedOn,false);assert.match(start.orders.how,/not open to this wallet/);assert.ok(!start.nextSteps.some(x=>/propose_order|create_fund/.test(JSON.stringify(x))),'no step that would only be refused')
 p=(await me.as('desk/prepare',limit)).json;const q=(await me.as('desk/prepare',limit)).json
 assert.equal((await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})).json.status,'open')
 only.delete(me.owner)
 assert.equal((await me.as('desk/sign',{id:q.id,signature:await sign(me.wallet,q.sign)})).status,403,'closed again between the price and the signature');assert.equal(s.w.sent.length,1)
 const c=(await me.as('desk/cancel',{id:p.id})).json;assert.equal((await me.as('desk/cancel',{id:p.id,signature:await sign(me.wallet,c.sign)})).json.status,'cancelled','an open order can always be cancelled')
})
test('countries: closed, experts only, and unknown behind the proxy',async t=>{
 assert.equal(access(null,false).rule,'attest');for(const c of ['US','CA','RU','CH','XX','T1',null,'us'])assert.equal(access(c,true).rule,'closed',String(c))
 assert.equal(access('IT',true).rule,'expert');assert.equal(access('AR',true).rule,'attest')
 const s=await site(t,{},{hosted:true}),me=await s.enter(),from=(c,body=market)=>me.as('desk/prepare',body,c?{'cf-ipcountry':c}:{})
 assert.equal((await from('US')).status,451);assert.equal((await from(null)).status,451);assert.equal((await from('IT')).status,400);assert.equal((await from('IT',{...market,expert:true})).status,200);assert.equal((await from('AR')).status,200)
 assert.equal((await s.http('/api/v1/tokens',{headers:{'cf-ipcountry':'US'}})).json.access.rule,'closed')
})
test('an agent writes an order, and only the owner makes it real',async t=>{
 const s=await site(t),me=await s.enter(),ai=await me.agent(['read','propose']),plain=await me.agent(['read','manage'],'Other')
 const names=(await ai('list')).map(x=>x.name);for(const n of ['my_stocks','my_orders','propose_order','withdraw_order'])assert.ok(names.includes(n));assert.ok(!(await plain('list')).some(x=>x.name==='propose_order'))
 const idea={symbol:'nvda',side:'sell',amount:1,limitPriceUsd:120,reason:'Take profit if it runs up.',requestId:'idea-0001'}
 const a=await ai('propose_order',idea);assert.equal(a.data.status,'proposed',JSON.stringify(a));assert.equal(a.data.done,false);assert.equal((await ai('propose_order',idea)).data.repeated,true);assert.equal(s.w.sent.length,0)
 assert.doesNotMatch(JSON.stringify(a.data),/signature|0x095ea7b3|"sign"/)
 const [o]=(await me.as('desk')).json.orders;assert.equal(o.by,'Scout');assert.equal(o.days,7);assert.equal(o.reason,idea.reason)
 const p=(await me.as('desk/prepare',{id:o.id,eligible:true})).json,r=await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)});assert.equal(r.json.status,'open');assert.equal(s.w.sent[0].sellToken.toLowerCase(),TOKENS.NVDA)
 const bearer=await s.http('/api/v1/desk/sign',{body:{id:o.id,signature:'0x'},headers:{authorization:'Bearer mrv_'+'a'.repeat(64)}});assert.equal(bearer.status,401,'agent keys do not open the desk')
 const w=await ai('withdraw_order',{order:o.id,reason:'The plan changed today.'});assert.equal(w.data.status,'open','an agent cannot cancel');assert.equal(s.w.orders.get(r.json.uid).status,'open');assert.equal((await me.as('desk')).json.orders[0].cancelIdea.by,'Scout')
 const h=(await ai('my_stocks')).data;assert.deepEqual(h.stocks.map(x=>[x.symbol,x.amount,x.valueUsd]),[['NVDA',2,200]]);assert.equal(h.usdc,250);assert.equal(h.totalUsd,450)
 for(let i=0;i<5;i++)assert.equal((await ai('propose_order',{...idea,requestId:'more-000'+i})).error,false);assert.match((await ai('propose_order',{...idea,requestId:'more-0009'})).data.error,/wait for the owner/)
 const first=(await me.as('desk')).json.orders.filter(x=>x.status==='proposed');assert.equal((await ai('withdraw_order',{order:first[0].id,reason:'Not needed any more.'})).data.status,'declined');assert.equal((await me.as('desk/decline',{id:first[1].id})).json.status,'declined')
 s.w.t+=86401;await s.desk.sweep();assert.equal((await me.as('desk')).json.orders.filter(x=>x.status==='proposed').length,0,'ideas end after a day')
})
test('without a wallet there are no keys and no orders, and another owner sees nothing',async t=>{
 const s=await site(t)
 assert.equal((await s.http('/api/v1/keys',{body:{name:'Bot',scopes:['read','propose'],fund:null,days:7}})).status,401);assert.equal((await s.http('/api/v1/desk')).status,401)
 const me=await s.enter(),other=await s.enter();await (await me.agent(['propose']))('propose_order',{symbol:'NVDA',side:'buy',amount:50,reason:'A small first position.',requestId:'idea-0002'})
 assert.equal((await other.as('desk')).json.orders.length,0);assert.equal((await (await other.agent(['propose']))('my_orders')).data.orders.length,0)
})
test('quotes go one at a time, and a person about to sign goes first',async()=>{
 const order=[],run=line(2);let most=0,now=0
 const job=n=>async()=>{now++;most=Math.max(most,now);await new Promise(r=>setTimeout(r,2));now--;order.push(n)}
 const all=[run(job(1)),run(job(2)),run(job(3))];await assert.rejects(run(job(9)),/Many quotes/);all.push(run(job(0),true));await Promise.all(all)
 assert.equal(most,1);assert.deepEqual(order,[1,0,2,3])
 const many=Array.from({length:13},()=>run(job(0),true));await assert.rejects(run(job(0),true),e=>e.status===429,'twelve wait at most, the first one runs');await Promise.all(many)
})
const place=async(s,me,body)=>{const p=(await me.as('desk/prepare',body)).json;return (await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})).json}
test('a lost order that shows up late is followed for an hour, and until then its money is promised',async t=>{
 const s=await site(t,{lose:'gone',held:150000000n}),me=await s.enter(),o=await place(s,me,market),state=async x=>(await me.as('desk/orders/'+x.id)).json
 s.w.t+=300;assert.match((await me.as('desk/prepare',market)).json.error,/promised/)
 s.w.t+=301;await s.desk.sweep();assert.equal((await state(o)).status,'failed')
 s.w.orders.set(o.uid,{status:'fulfilled',sell:'100000000',buy:String(E18)});s.w.t+=1800;await s.desk.sweep()
 const done=(await me.as('desk')).json.orders[0];assert.equal(done.status,'filled');assert.equal(done.bought,1);assert.equal(done.lost,undefined);assert.equal(done.why,undefined)
 const p=await place(s,me,limit);s.w.t+=601;await state(p);s.w.t+=3601;s.w.orders.set(p.uid,{status:'open'});const n=s.w.looks;await s.desk.sweep()
 assert.equal((await state(p)).status,'failed');assert.equal(s.w.looks,n,'after an hour nobody asks any more')
})
test('an open order CoW forgot ends an hour after its time, not earlier',async t=>{
 const s=await site(t),me=await s.enter(),o=await place(s,me,market),state=async()=>(await me.as('desk/orders/'+o.id)).json.status
 s.w.orders.clear();s.w.t+=1200+3599;assert.equal(await state(),'open');s.w.t+=2;assert.equal(await state(),'expired')
})
test('an answer from CoW that makes no sense is never written down',async t=>{
 const s=await site(t),me=await s.enter(),o=await place(s,me,market),known=s.w.orders.get(o.uid),good={...known}
 for(const bad of [{status:'nonsense'},{status:7},{status:'fulfilled',sell:undefined},{status:'fulfilled',sell:'0'},{status:'fulfilled',buy:'-5'},{status:'fulfilled',buy:'1e9'},{status:'fulfilled',buy:5}]){
  s.w.orders.set(o.uid,{...good,...bad});assert.equal((await me.as('desk/orders/'+o.id)).status,503,JSON.stringify(bad));await s.desk.sweep();assert.equal(s.store.order(o.id).status,'open')
 }
 assert.equal((await me.as('desk')).status,200)
})
test('two orders over the same USDC: only one is sent, even at the same moment',async t=>{
 const s=await site(t,{held:150000000n}),me=await s.enter(),draft=async()=>{const p=(await me.as('desk/prepare',limit)).json;return {id:p.id,signature:await sign(me.wallet,p.sign)}}
 const a=await draft();s.w.t++;const b=await draft(),r=await Promise.all([a,b].map(x=>me.as('desk/sign',x)))
 assert.deepEqual(r.map(x=>x.status).sort(),[200,409]);assert.match(r.find(x=>x.status===409).json.error,/promised to open orders/);assert.equal(s.w.sent.length,1)
 const poor=await site(t),you=await poor.enter(),p=(await you.as('desk/prepare',limit)).json;poor.w.held=5n
 assert.match((await you.as('desk/sign',{id:p.id,signature:await sign(you.wallet,p.sign)})).json.error,/less than the amount/);assert.equal(poor.w.sent.length,0,'the USDC left the wallet after the price')
})
test('an order the sweep sees before CoW has answered is still a placed order',async t=>{
 const s=await site(t),me=await s.enter();s.w.meanwhile=()=>s.desk.sweep()
 assert.equal((await place(s,me,market)).status,'open')
})
test('one price at a time for one wallet',async t=>{
 const s=await site(t,{slow:60}),me=await s.enter(),other=await s.enter(),r=await Promise.all([me,me,other].map(x=>x.as('desk/prepare',limit)))
 assert.deepEqual(r.map(x=>x.status).sort(),[200,200,429]);assert.equal(r[2].status,200)
 assert.equal((await me.as('desk/prepare',{...limit,days:2})).status,400);assert.equal((await me.as('desk/prepare',limit)).status,200,'a refused one does not lock the wallet')
})
test('limit orders are looked at every five minutes, market orders every minute',async t=>{
 const s=await site(t),me=await s.enter(),looks=async wait=>{s.w.t+=wait;const n=s.w.looks;await s.desk.sweep();return s.w.looks-n}
 await place(s,me,limit);assert.equal(await looks(0),1);assert.equal(await looks(60),0);assert.equal(await looks(239),0);assert.equal(await looks(1),1)
 await place(s,me,market);assert.equal(await looks(60),1);assert.equal(await looks(60),1)
})
test('orders nobody signed are forgotten after a month, signed ones never',async t=>{
 const s=await site(t),me=await s.enter(),idea=()=>s.desk.propose({owner:me.owner,agent:'Scout',reason:'A small first position.',symbol:'NVDA',side:'buy',amount:'50'}).id
 const no=idea(),old=idea(),signed=await place(s,me,market);s.desk.decline(me.owner,no)
 s.w.orders.get(signed.uid).status='expired';s.w.t+=86401;await s.desk.sweep();assert.equal(s.store.order(old).status,'expired');assert.equal(s.store.order(signed.id).status,'expired')
 s.w.t+=29*86400-1;await s.desk.sweep();assert.ok(s.store.order(no)&&s.store.order(old))
 s.w.t+=86402;await s.desk.sweep();assert.equal(s.store.order(no),undefined);assert.equal(s.store.order(old),undefined);assert.ok(s.store.order(signed.id))
})
test('one budget for CoW: reading stops first, signing later, sending and cancelling never',async()=>{
 let t=0,n=0;const uid='0x12',cow=createCow({now:()=>t,rest:1,ask:async(u,o)=>{n++;const b=o.body&&JSON.parse(o.body);return new Response(JSON.stringify(u.endsWith('/quote')?{quote:{sellToken:b.sellToken,buyToken:b.buyToken,sellAmount:b.sellAmountBeforeFee,feeAmount:'0',buyAmount:'5'}}:{status:'open'}))}})
 const quote=first=>cow.quote({sellToken:USDC,buyToken:TOKENS.NVDA,amountIn:'9',from:RELAYER,first}),until=async f=>{for(let i=0;i<99;i++)try{await f()}catch(e){assert.equal(e.status,429);return i}}
 assert.equal(await until(()=>quote(false)),36);assert.equal(await until(()=>cow.look(uid)),15);assert.equal(await cow.txOf(uid),null);assert.equal(await until(()=>quote(true)),9);assert.equal(n,60)
 for(let i=0;i<100;i++)await cow.cancel(uid,'0x');assert.equal(n,160);await assert.rejects(quote(true),/Many requests/);t+=4000;await quote(true) // a rush leaves no debt behind
 t+=4000;await cow.cancel(uid,'0x');await assert.rejects(quote(true),/Many requests/,'a cancellation counts')
 t+=3600000*9;assert.equal(await until(()=>quote(false)),36,'sixty saved up at most')
})
test('the page signs only what it showed: at least 99.5% of a market quote',()=>{
 const me=RELAYER,page=vm.createContext({addEventListener(){},user:{address:me},tokenDesk:{info:{tokens:[{symbol:'NVDA',address:TOKENS.NVDA}]}}});vm.runInContext(readFileSync(new URL('../public/orders.js',import.meta.url),'utf8'),page)
 const exact=1000000000000000333n,floor=exact*9950n/10000n
 const check=n=>page.checkText({sign:{primaryType:'Order',domain:{chainId:1,verifyingContract:SETTLEMENT},message:{sellToken:USDC,buyToken:TOKENS.NVDA,receiver:me,sellAmount:'100000000',buyAmount:String(n),validTo:Math.floor(Date.now()/1000)+1200,feeAmount:'0',kind:'sell',partiallyFillable:false,sellTokenBalance:'erc20',buyTokenBalance:'erc20'}}},{symbol:'NVDA',side:'buy',amount:'100'},{get:{exact:String(exact)}})
 check(floor);assert.throws(()=>check(floor-1n),/does not match/)
})
test('people about to sign are served first come, first served',async()=>{
 const order=[],run=line(4),job=n=>async()=>{await new Promise(r=>setTimeout(r,1));order.push(n)}
 await Promise.all([run(job('now')),run(job('reader')),run(job('first'),true),run(job('second'),true)]);assert.deepEqual(order,['now','first','second','reader'])
})
test('a transaction link that was missing when the order filled arrives later',async t=>{
 const s=await site(t,{noTx:true}),me=await s.enter(),p=(await me.as('desk/prepare',market)).json,o=(await me.as('desk/sign',{id:p.id,signature:await sign(me.wallet,p.sign)})).json
 s.w.orders.get(o.uid).status='fulfilled';await s.desk.sweep();const seen=async()=>(await me.as('desk')).json.orders[0]
 assert.equal((await seen()).status,'filled');assert.equal((await seen()).tx,undefined)
 s.w.noTx=false;s.w.t+=60;await s.desk.sweep();assert.match((await seen()).tx,/^0x(ab){32}$/)
})

// ---- From a rule to a filled order, over everything the real thing goes through.
const OPEN=Date.UTC(2030,2,18,15)/1000 // a Monday, the exchange is open
const live=async w=>SYMBOLS.map(symbol=>({symbol,cached:false,time:w.t-60,values:[{date:'2030-03-15',price:100,pct:0},{date:'2030-03-18',price:w.stock??100,pct:0}]}))
const fundOf=config=>({name:'Real fund',budgetUsd:500,config:{rules:config,limits:{maxTradeUsd:250,maxWeightPct:60,minCashPct:5,maxTradesPerDay:5,maxDrawdownPct:50}}})
test('a rule writes an order, one signature fills it, and the fund counts what really arrived',async t=>{
 const s=await site(t,{t:OPEN,stock:100},{quotes:live}),me=await s.enter()
 const made=await me.as('funds',fundOf([{kind:'dca',symbol:'NVDA',amountUsd:100,everyMinutes:10080,count:3},{kind:'exit',symbol:'NVDA',stopLossPct:10}]));assert.equal(made.status,201,JSON.stringify(made.json))
 const id=made.json.id,fund=async()=>(await me.as('funds/'+id)).json,waiting=async()=>(await me.as('desk')).json.orders.filter(o=>o.status==='proposed')
 await s.runner.tick();let [o]=await waiting();assert.equal(o.amount,'100.00');assert.equal(o.fund,id);assert.match(o.reason,/Scheduled purchase 1 of 3/)
 assert.equal((await fund()).cash,50000)
 const go=async o=>{const accepted=o.side==='buy'?E18:98n*10n**6n,p=(await me.as('desk/prepare',{id:o.id,accepted:String(accepted),eligible:true})).json;assert.ok(p.sign,JSON.stringify(p));const r=(await me.as('desk/sign',{id:o.id,signature:await sign(me.wallet,p.sign)})).json;s.w.orders.get(r.uid).status='fulfilled';await s.desk.sweep();return r}
 await go(o);let f=await fund();assert.equal(f.cash,40000);assert.equal(f.positions[0].symbol,'NVDA');assert.ok(f.positions[0].tokens>.99&&f.positions[0].tokens<=1);assert.equal(f.waiting,0);assert.equal(f.trades,1)
 // The price falls: the protective sale is written, and nothing is sold before it is signed.
 s.w.stock=85;s.w.t+=300;await s.runner.tick();[o]=await waiting();assert.equal(o.side,'sell');assert.equal(o.exit,true);assert.match(o.reason,/Stop loss/);assert.equal((await fund()).positions.length,1)
 await s.runner.tick();assert.equal((await waiting()).length,1,'one sale, not one a minute')
 await go(o);f=await fund();assert.equal(f.positions.length,0);assert.equal(f.trades,2);assert.ok(f.cash>49000&&f.cash<50100)
 assert.equal((await me.as('funds/'+id+'/verify')).json.ok,true)
 assert.deepEqual((await me.as('funds/'+id+'/receipts')).json.map(r=>r.kind).filter(k=>k!=='decision').reverse(),['manager','order','trade','order','trade'])
})
test('nobody signs: the order ends after a day and the fund is as before',async t=>{
 const s=await site(t,{t:OPEN},{quotes:live}),me=await s.enter(),{id}=(await me.as('funds',fundOf([{kind:'trigger',symbol:'NVDA',side:'buy',when:'below',priceUsd:200,amountUsd:50}]))).json
 await s.runner.tick();assert.equal(s.store.waiting(id).length,1)
 s.w.t+=86401;await s.desk.sweep();assert.equal(s.store.waiting(id).length,0);const f=(await me.as('funds/'+id)).json;assert.equal(f.cash,50000);assert.equal(f.trades,0)
 await s.runner.tick();assert.equal(s.store.waiting(id).length,1,'the trigger asks again')
})
test('a fund needs the switch, the wallet on the list and the money',async t=>{
 const plan=fundOf([{kind:'dca',symbol:'NVDA',amountUsd:50,everyMinutes:60,count:2}])
 let s=await site(t,{t:OPEN},{trading:false}),me=await s.enter();assert.match((await me.as('funds',plan)).json.error,/switched off/)
 s=await site(t,{t:OPEN},{only:new Set(['0x'+'1'.repeat(40)])});me=await s.enter();assert.match((await me.as('funds',plan)).json.error,/not open to this wallet/)
 s=await site(t,{t:OPEN,held:499990000n});me=await s.enter();assert.match((await me.as('funds',plan)).json.error,/holds \$499\.99 in USDC/)
})
