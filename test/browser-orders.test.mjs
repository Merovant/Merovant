// The last check before the wallet: a server that answers something else than the person chose gets no signature.
import test from 'node:test'
import assert from 'node:assert/strict'
import {browser,settle} from './browser-help.mjs'
import {TOKENS,USDC,SETTLEMENT,RELAYER} from '../server/tokens.mjs'
import {makeOrder,orderToSign,cancelToSign,approval,APP_HASH} from '../server/cow.mjs'
const ME='0x1111111111111111111111111111111111111111',OTHER='0x2222222222222222222222222222222222222222'
const EXACT='567890123456789012',LEAST=BigInt(EXACT)*9950n/10000n
const copy=x=>JSON.parse(JSON.stringify(x))
const now=()=>Math.floor(Date.now()/1000)
const quote=(more={})=>({symbol:'NVDA',side:'buy',token:'NVDAon',pay:{amount:100,unit:'USDC'},get:{amount:Number(EXACT)/1e18,unit:'NVDAon',exact:EXACT},fair:{priceUsd:175,basis:'issuer',at:new Date().toISOString()},pool:{priceUsd:176.09,venues:['CoW Protocol']},signable:true,verdict:'ok',note:'Close to the fair price.',at:new Date().toISOString(),...more})
const answer=({order={},amount=100000000n,allowance=true}={})=>{
 const made=makeOrder({sellToken:USDC,buyToken:TOKENS.NVDA,sellAmount:amount,buyAmount:LEAST,validTo:now()+1200,receiver:ME,...order})
 return {id:'abc123',sign:copy(orderToSign(made)),approve:allowance?{from:ME,to:USDC,data:approval(amount),value:'0x0'}:null}
}
// A page with a wallet in it. Every request to the wallet is written down.
function page({prepared=()=>answer(),wallet={},sent=()=>({status:'open'}),orders=[],q=quote(),after={status:'filled',bought:0.5},sign=()=>'0xsigned'}={}){
 const asked=[],state={account:ME,chain:'0x1',prepares:0}
 const provider={request:async({method,params})=>{
  asked.push({method,params})
  if(wallet[method])return wallet[method](state,params,asked)
  if(method==='eth_requestAccounts')return [state.account]
  if(method==='eth_chainId')return state.chain
  if(method==='eth_sendTransaction')return '0x'+'ab'.repeat(32)
  if(method==='eth_getTransactionReceipt')return {status:'0x1'}
  if(method==='eth_signTypedData_v4')return sign()
  if(method==='wallet_switchEthereumChain')return null
  throw Error(method)
 }}
 const p=browser({answers:{
  '/api/v1/desk/prepare':body=>prepared(++state.prepares,body),
  '/api/v1/desk/sign':b=>sent(b),
  '/api/v1/desk/orders/abc123':after,
  '/api/v1/desk':()=>({trading:true,orders}),
  '/api/v1/tokens/quote':b=>quote()
 }})
 p.window.provider=provider
 p.run(`user={address:'${ME}',list:[]};providers.set(provider,{rdns:'test',name:'Test'});localStorage.setItem('wallet','test');
  tokenDesk.info={tokens:Object.entries(TOKEN_AT).map(([symbol,address])=>({symbol,address})),trading:true,access:{rule:'attest'}}`)
 const methods=()=>asked.map(a=>a.method)
 const review=async(o={symbol:'NVDA',side:'buy',amount:'100'},shown=q)=>{p.window.o=o;p.window.q=shown;await p.run('reviewOrder(o,q)');await settle()}
 const press=async()=>{await p.$('signSwap').onclick();await settle()}
 return {...p,asked,state,methods,review,press,signed:()=>asked.filter(a=>a.method==='eth_signTypedData_v4'),sentTx:()=>asked.filter(a=>a.method==='eth_sendTransaction'),status:()=>p.$('swapStatus').textContent}
}
async function buy(options,o){const p=page(options);await p.review(o);await p.press();return p}

test('the pinned contracts, token list, app data and typed text are the ones the server uses',()=>{
 const p=page()
 assert.deepEqual(copy(p.run('TOKEN_AT')),TOKENS);assert.equal(p.run('APP_DATA'),APP_HASH);assert.equal(p.run('USDC_CONTRACT'),USDC)
 assert.equal(p.run('COW_SETTLEMENT'),SETTLEMENT.toLowerCase());assert.equal(p.run('COW_RELAYER'),RELAYER.toLowerCase())
 for(const [primary,real] of [['Order',orderToSign({})],['OrderCancellations',cancelToSign('0x12')]]){
  const mine=copy(p.run(`toWallet('${primary}',{})`))
  assert.deepEqual(mine.types,copy(real.types));assert.deepEqual({...mine.domain,verifyingContract:SETTLEMENT},real.domain)
 }
})
test('the good path: allowance for exactly this amount, then one signature of the text that was checked',async()=>{
 const p=await buy({prepared:n=>answer({allowance:n===1})})
 assert.equal(p.sentTx().length,1);assert.equal(p.signed().length,1)
 assert.deepEqual(copy(p.sentTx()[0].params[0]),{from:ME,to:USDC,data:approval(100000000n),value:'0x0'})
 const text=JSON.parse(p.signed()[0].params[1])
 assert.equal(p.signed()[0].params[0],ME);assert.equal(text.message.receiver,ME);assert.equal(text.message.buyAmount,String(LEAST));assert.equal(text.domain.name,'Gnosis Protocol')
 assert.match(p.status(),/^Done\. You received 0\.5 NVDAon/);assert.equal(p.run('real.signing'),false)
})

const change=f=>()=>{const a=answer();f(a,a.sign.message,a.sign);return a}
const word=(spender,amount)=>'0x095ea7b3'+spender.slice(2).toLowerCase().padStart(64,'0')+amount.toString(16).padStart(64,'0')
const LIES={
 'another receiver':change((a,m)=>m.receiver=OTHER),
 'another sell token':change((a,m)=>m.sellToken=TOKENS.TSLA),
 'another buy token':change((a,m)=>m.buyToken=TOKENS.TSLA),
 'a bigger amount':change((a,m)=>m.sellAmount='100000001'),
 'a worse minimum':change((a,m)=>m.buyAmount=String(LEAST-1n)),
 'a longer validity':change((a,m)=>m.validTo=now()+86000),
 'a validity that is no number':change((a,m)=>m.validTo='1'),
 'a fee':change((a,m)=>m.feeAmount='1'),
 'a partial fill':change((a,m)=>m.partiallyFillable=true),
 'a buy order':change((a,m)=>m.kind='buy'),
 'other app data, which can carry hooks and partner fees':change((a,m)=>m.appData='0x'+'11'.repeat(32)),
 'one more field in the message':change((a,m)=>m.spender=OTHER),
 'a missing field':change((a,m)=>delete m.appData),
 'another chain':change((a,m,s)=>s.domain.chainId=137),
 'another contract in the domain':change((a,m,s)=>s.domain.verifyingContract=OTHER),
 'another domain name':change((a,m,s)=>s.domain.name='Permit2'),
 'another domain version':change((a,m,s)=>s.domain.version='v1'),
 'a domain with one more part':change((a,m,s)=>s.domain.salt='0x'+'00'.repeat(32)),
 'a domain type that leaves the contract out':change((a,m,s)=>s.types.EIP712Domain=s.types.EIP712Domain.slice(0,3)),
 'an order type without the receiver':change((a,m,s)=>s.types.Order=s.types.Order.filter(f=>f.name!=='receiver')),
 'an order type that signs other words':change((a,m,s)=>s.types.Order=[{name:'spender',type:'address'}]),
 'a second type':change((a,m,s)=>s.types.Permit=[{name:'spender',type:'address'}]),
 'another primary type':change((a,m,s)=>s.primaryType='Permit'),
 'no text at all':change(a=>a.sign=null),
 'an unlimited allowance':change(a=>a.approve.data=word(RELAYER,2n**256n-1n)),
 'a very large allowance under 2^96':change(a=>a.approve.data=word(RELAYER,2n**96n-1n)),
 'an allowance one unit over':change(a=>a.approve.data=word(RELAYER,100000001n)),
 'an allowance to another spender':change(a=>a.approve.data=word(OTHER,100000000n)),
 'an approval on another contract':change(a=>a.approve.to=TOKENS.NVDA),
 'another function':change(a=>a.approve.data='0xa9059cbb'+a.approve.data.slice(10)),
 'extra calldata':change(a=>a.approve.data+='00'.repeat(32)),
 'money sent with the allowance':change(a=>a.approve.value='0x1'),
 'a gas price of its own':change(a=>a.approve.maxFeePerGas='0xffffffffffff'),
 'a second data field':change(a=>a.approve.input=word(OTHER,2n**255n)),
 'another sender':change(a=>a.approve.from=OTHER)
}
for(const [name,prepared] of Object.entries(LIES))test('stops before the wallet is asked: '+name,async()=>{
 const p=await buy({prepared})
 assert.equal(p.sentTx().length+p.signed().length,0,p.status());assert.ok(p.status().length>5);assert.equal(p.$('signSwap').disabled,false)
})
test('the second answer, after the allowance, is checked like the first',async()=>{
 const p=await buy({prepared:n=>n===1?answer():{...change((a,m)=>m.receiver=OTHER)(),approve:null}})
 assert.equal(p.sentTx().length,1);assert.equal(p.signed().length,0);assert.match(p.status(),/does not match/)
})
test('a larger allowance passes only for what the open orders already promised from the same token',async()=>{
 const prepared=n=>({...answer(),approve:n===1?{from:ME,to:USDC,data:word(RELAYER,150000000n),value:'0x0'}:null})
 const open={id:'old',status:'open',side:'buy',symbol:'TSLA',amount:'50'}
 assert.equal((await buy({prepared,orders:[open]})).signed().length,1)
 for(const other of [{...open,side:'sell'},{...open,status:'filled'},{...open,amount:'49'},{...open,id:'abc123'}])assert.equal((await buy({prepared,orders:[other]})).sentTx().length,0)
})
test('selling and limit orders: the minimum is worked out to the last unit, and the days are the ones chosen',async()=>{
 const sell=(buyAmount,validTo=now()+86400)=>()=>({id:'abc123',sign:copy(orderToSign(makeOrder({sellToken:TOKENS.NVDA,buyToken:USDC,sellAmount:1500000000000000000n,buyAmount,validTo,receiver:ME}))),approve:null})
 const o={symbol:'NVDA',side:'sell',amount:'1.5',limitPriceUsd:200.01,days:1},q=quote({side:'sell',pay:{amount:1.5,unit:'NVDAon'}})
 const run=async prepared=>{const p=page({prepared,sent:()=>({status:'open'})});await p.review(o,q);await p.press();return p}
 assert.equal((await run(sell(300015000n))).signed().length,1)
 assert.equal((await run(sell(300014999n))).signed().length,0)
 assert.equal((await run(sell(300015000n,now()+3*86400))).signed().length,0)
})
test('the wrong network is switched, and a wallet that stays there is asked for nothing',async()=>{
 const switched=page({wallet:{wallet_switchEthereumChain:s=>{s.chain='0x1';return null}},prepared:()=>answer({allowance:false})});switched.state.chain='0x89';await switched.review();await switched.press()
 assert.equal(switched.signed().length,1)
 const stuck=page();stuck.state.chain='0x89';await stuck.review();await stuck.press()
 assert.match(stuck.status(),/Switch the wallet to Ethereum/);assert.equal(stuck.calls.filter(c=>c.url.endsWith('prepare')).length,0)
})
test('network or account changed between the steps: nothing more is asked',async()=>{
 for(const move of [s=>s.chain='0x89',s=>s.account=OTHER]){
  const signing=page({prepared:()=>answer({allowance:false})})
  signing.answers['/api/v1/desk/prepare']=()=>{move(signing.state);return answer({allowance:false})}
  await signing.review();await signing.press();assert.equal(signing.signed().length,0)
  const sending=page();sending.answers['/api/v1/desk/prepare']=()=>{move(sending.state);return answer()}
  await sending.review();await sending.press();assert.equal(sending.sentTx().length,0,sending.status())
  const between=page({wallet:{eth_getTransactionReceipt:s=>{move(s);return {status:'0x1'}}},prepared:n=>answer({allowance:n===1})})
  await between.review();await between.press();assert.equal(between.sentTx().length,1);assert.equal(between.signed().length,0)
 }
 const signedIn=page();await signedIn.review()
 signedIn.answers['/api/v1/desk/prepare']=()=>{signedIn.run(`user={address:'${OTHER}',list:[]}`);signedIn.state.account=OTHER;return answer({allowance:false})}
 await signedIn.press();assert.equal(signedIn.signed().length,0)
})
test('a rejection in the wallet places nothing and the button comes back',async()=>{
 const no=()=>{throw Object.assign(Error('denied'),{code:4001})}
 for(const method of ['eth_sendTransaction','eth_signTypedData_v4','eth_requestAccounts']){
  const p=await buy({wallet:{[method]:no},prepared:n=>answer({allowance:method==='eth_sendTransaction'})})
  assert.match(p.status(),/You declined it/);assert.equal(p.$('signSwap').disabled,false);assert.equal(p.calls.filter(c=>c.url.endsWith('desk/sign')).length,0);assert.equal(p.run('real.signing'),false)
 }
})
test('two presses, or a panel closed and opened again, never make two signatures',async()=>{
 let release;const wait=new Promise(r=>release=r)
 const p=page({prepared:()=>answer({allowance:false}),sign:()=>wait});await p.review()
 const first=p.$('signSwap').onclick();await settle();assert.equal(p.$('signSwap').disabled,true)
 p.run('panel.close()');await p.review();await p.press();assert.match(p.status(),/still waiting in the wallet/)
 release('0xsigned');await first;await settle()
 assert.equal(p.signed().length,1);assert.equal(p.calls.filter(c=>c.url.endsWith('desk/sign')).length,1)
})
test('a panel closed half way: the wallet is not asked any more',async()=>{
 const p=page();await p.review()
 p.answers['/api/v1/desk/prepare']=()=>{p.run('panel.close()');return answer()}
 await p.press();assert.equal(p.sentTx().length+p.signed().length,0)
 const later=page({wallet:{eth_getTransactionReceipt:()=>{later.run('panel.close()');return {status:'0x1'}}},prepared:n=>answer({allowance:n===1})})
 await later.review();await later.press();assert.equal(later.sentTx().length,1);assert.equal(later.signed().length,0)
})
test('the answer lost after signing is never reported as nothing sold, and the button stays off',async()=>{
 const lost=[()=>{throw TypeError('network')},()=>new Response('<html>',{status:200}),()=>new Response('{}',{status:200}),()=>new Response('{"error":"boom"}',{status:500}),()=>new Response('',{status:502})]
 for(const sent of lost){
  const p=await buy({prepared:()=>answer({allowance:false}),sent})
  assert.match(p.status(),/after you signed/);assert.equal(p.$('signSwap').disabled,true)
 }
 const refused=await buy({prepared:()=>answer({allowance:false}),sent:()=>new Response('{"error":"CoW Protocol did not accept the order"}',{status:409})})
 assert.match(refused.status(),/did not accept/);assert.equal(refused.$('signSwap').disabled,false)
 const garbage=await buy({prepared:()=>answer({allowance:false}),sent:()=>({status:'sending'}),after:{}})
 assert.match(garbage.status(),/has not confirmed/);assert.doesNotMatch(garbage.status(),/Nothing was sold|undefined/)
})
test('cancelling signs only the cancellation of this very order',async()=>{
 const uid='0x'+'cd'.repeat(56),good=()=>copy(cancelToSign(uid))
 const run=async f=>{const sign=good();f(sign)
  const p=page();p.answers['/api/v1/desk/cancel']=b=>b.signature?{status:'open'}:{id:'abc123',sign}
  p.run(`real.orders=[{id:'abc123',uid:'${uid}',status:'open'}]`);p.window.button=new p.El();await p.run(`cancelOrder('abc123',button)`);return p}
 assert.equal((await run(()=>{})).signed().length,1)
 for(const f of [s=>s.message.orderUids=['0x'+'ee'.repeat(56)],s=>s.message.orderUids.push(uid),s=>s.domain.chainId=10,s=>s.domain.name='x',s=>s.types.OrderCancellations=[{name:'owner',type:'address'}],s=>s.message.extra=1,s=>s.primaryType='Order'])assert.equal((await run(f)).signed().length,0)
})

// ---- What the person reads before signing.
const facts=p=>p.$('orderFacts').innerHTML
const line=(p,name)=>facts(p).match(new RegExp('<span>'+name+'</span><span>([^<]*)</span>'))?.[1]
test('the minimum on the page is cut, never rounded up above the signed one',async()=>{
 const p=page();await p.review();assert.equal(line(p,'At least'),'0.56505 NVDAon') // exactly 0.565050672839… in the order
 for(const [wei,dec,text] of [[999999999999999999n,18,'0.99999'],[1000000n,6,'1'],[1234567899999n,6,'1,234,567'],[12345678901234n,6,'12,345,670'],[0n,18,'0'],[1n,18,'0.000000000000000001'],[99999999n,6,'99.99999'],[100000001n,6,'100']])assert.equal(p.run(`floorText(${wei}n,${dec})`),text)
})
test('the amount paid is shown to the last decimal',async()=>{
 const o={symbol:'NVDA',side:'buy',amount:'1234567.891234'},p=page()
 await p.review(o,quote({pay:{amount:1234567.891234,unit:'USDC'}}))
 assert.equal(line(p,'You pay'),'1,234,567.891234 USDC');assert.match(p.run('orderTitle(o)'),/1,234,567\.891234 USDC/)
})
test('a quote that is old, or for another order, is asked again, and a minimum that does not fit its own quote stops',async()=>{
 for(const stale of [quote({at:new Date(Date.now()-40000).toISOString()}),quote({symbol:'TSLA',pool:{priceUsd:999,venues:[]}}),quote({side:'sell'}),quote({pay:{amount:10,unit:'USDC'}}),quote({at:undefined})]){
  const p=page();await p.review(undefined,stale);assert.equal(p.calls.filter(c=>c.url.endsWith('quote')).length,1,JSON.stringify(stale).slice(0,80))
 }
 const two=page();await two.review(undefined,quote({get:{amount:5,exact:'1',unit:'NVDAon'}}))
 assert.match(facts(two),/did not add up/);assert.equal(two.$('signSwap').onclick,undefined)
 const wrong=page();wrong.answers['/api/v1/tokens/quote']=quote({symbol:'AAPL'});await wrong.review(undefined,null);assert.match(facts(wrong),/another order/)
})
test('a missing price is a dash, not zero and not a crash',async()=>{
 const p=page();await p.review(undefined,quote({fair:null}));assert.equal(line(p,'Fair price'),'—')
 assert.equal(p.run('usd(NaN)'),'$NaN');assert.equal(p.run(`usd('<img>')`),'$NaN')
})
