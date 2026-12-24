// CoW Protocol: a person signs an order, competing solvers fill it, and the exchange contract enforces the signed minimum.
// The signature costs nothing. A swap that would give less than the signed minimum cannot settle.
import {TypedDataEncoder,keccak256,toUtf8Bytes,solidityPacked,verifyTypedData,Interface} from 'ethers'
import {CHAIN,SETTLEMENT,RELAYER} from './tokens.mjs'
const API='https://api.cow.fi/mainnet/api/v1/'
export const APP=JSON.stringify({appCode:'Merovant',metadata:{},version:'1.1.0'}),APP_HASH=keccak256(toUtf8Bytes(APP))
const field=s=>s.split(',').map(x=>{const [type,name]=x.trim().split(' ');return {name,type}})
const ORDER={Order:field('address sellToken,address buyToken,address receiver,uint256 sellAmount,uint256 buyAmount,uint32 validTo,bytes32 appData,uint256 feeAmount,string kind,bool partiallyFillable,string sellTokenBalance,string buyTokenBalance')}
const CANCEL={OrderCancellations:field('bytes[] orderUids')}
export const domain=(chainId=CHAIN)=>({name:'Gnosis Protocol',version:'v2',chainId,verifyingContract:SETTLEMENT})
const same=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase()
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const APPROVE=new Interface(['function approve(address,uint256) returns(bool)'])
export const approval=amount=>APPROVE.encodeFunctionData('approve',[RELAYER,amount])

// A sell order: exactly sellAmount leaves the wallet, at least buyAmount arrives, only at the signer's own address.
export const makeOrder=({sellToken,buyToken,sellAmount,buyAmount,validTo,receiver})=>({sellToken,buyToken,receiver,sellAmount:String(sellAmount),buyAmount:String(buyAmount),validTo,appData:APP_HASH,feeAmount:'0',kind:'sell',partiallyFillable:false,sellTokenBalance:'erc20',buyTokenBalance:'erc20'})
export const uidOf=(order,owner,chainId)=>solidityPacked(['bytes32','address','uint32'],[TypedDataEncoder.hash(domain(chainId),ORDER,order),owner,order.validTo])
// What eth_signTypedData_v4 expects.
const DOMAIN_FIELDS=field('string name,string version,uint256 chainId,address verifyingContract')
const typed=(types,primaryType,message,chainId)=>({types:{EIP712Domain:DOMAIN_FIELDS,...types},primaryType,domain:domain(chainId),message})
export const orderToSign=(order,chainId)=>typed(ORDER,'Order',order,chainId)
export const cancelToSign=(uid,chainId)=>typed(CANCEL,'OrderCancellations',{orderUids:[uid]},chainId)
const signedBy=(types,message,signature,who,chainId)=>{try{return same(verifyTypedData(domain(chainId),types,message,signature),who)}catch{return false}}
export const orderSignedBy=(order,signature,who,chainId)=>signedBy(ORDER,order,signature,who,chainId)
export const cancelSignedBy=(uid,signature,who,chainId)=>signedBy(CANCEL,{orderUids:[uid]},signature,who,chainId)

const STATES=['presignaturePending','open','fulfilled','cancelled','expired']
const PLAIN={
 InsufficientBalance:'The wallet holds less than the order needs',InsufficientAllowance:'The allowance in the wallet is lower than the order needs',
 InvalidSignature:'The signature did not match. Smart contract wallets are not supported yet',WrongOwner:'The signature did not match. Smart contract wallets are not supported yet',
 TooManyLimitOrders:'This wallet already has the most open limit orders CoW Protocol allows',InsufficientValidTo:'The order expired before it was sent. Start again',UnsupportedToken:'CoW Protocol does not trade this token right now',
 TransferSimulationFailed:'The token refused the transfer in a trial run, so the order was not placed'
}
// The public service answers one price question at a time per address, and about a thousand requests an hour.
// So quotes wait for each other here, and a price for someone about to sign goes first. Signed orders, cancellations and order news do not wait.
// most: how many ordinary quotes may wait. all: how many may wait in total, people about to sign included.
export function line(most,all=12){
 const queue=[]
 let busy=false
 const next=async()=>{
  const job=queue.shift()
  if(!job)return busy=false
  busy=true
  try{job.done(await job.work())}catch(e){job.failed(e)}
  next()
 }
 return (work,first)=>new Promise((done,failed)=>{
  if(queue.length>=(first?all:most))fail(429,'Many quotes at once. Try again in a few seconds')
  // People about to sign stand before the ordinary quotes, first come, first served.
  const behind=first?queue.findIndex(j=>!j.first):-1
  queue.splice(behind<0?queue.length:behind,0,{work,done,failed,first})
  if(!busy)next()
 })
}
// One budget for the whole server: at most 60 requests saved up, 900 more an hour, spread evenly.
// What matters less stops earlier, so there is something left for people who sign. Orders and cancellations always go out, and count.
const FOR={quote:25,news:10,signing:1,always:-Infinity}
export function budget(now=Date.now,most=60,anHour=900){
 let left=most,at=now()
 return need=>{
  const t=now()
  left=Math.min(most,left+Math.max(0,t-at)*anHour/3600000);at=t
  if(left<need)return false
  left=Math.max(0,left-1);return true // never a debt, or a rush of orders would stop all prices for minutes
 }
}
export function createCow({ask=fetch,api=API,chainId=CHAIN,rest=1200,now=Date.now}={}){
 const oneByOne=line(4),spend=budget(now)
 // need: how much of the budget has to be left for this request.
 async function call(path,need,{method='GET',body,again=true}={}){
  if(!spend(need))fail(429,'Many requests at once. Try again in a few seconds')
  let r,j
  try{r=await ask(api+path,{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(10000)});j=await r.json().catch(()=>null)}
  catch{fail(503,'CoW Protocol did not answer. Try again in a moment')}
  if(r.status===429&&again){await new Promise(go=>setTimeout(go,rest));return call(path,need,{method,body,again:false})}
  return {status:r.status,ok:r.ok,json:j}
 }
 return {
  async quote({sellToken,buyToken,amountIn,from,first=false}){
   const r=await oneByOne(()=>call('quote',first?FOR.signing:FOR.quote,{method:'POST',body:{sellToken,buyToken,from,receiver:from,kind:'sell',sellAmountBeforeFee:amountIn,appData:APP,appDataHash:APP_HASH,signingScheme:'eip712',validFor:1200,priceQuality:'optimal'}}),first)
   if(r.status===429)fail(429,'CoW Protocol is busy. Try again in a few seconds')
   if(!r.ok)fail(r.status>=500?503:404,'No solver offers a price for this amount right now')
   const q=r.json?.quote,num=x=>/^\d+$/.test(x)
   if(!q||!same(q.sellToken,sellToken)||!same(q.buyToken,buyToken)||!num(q.sellAmount)||!num(q.feeAmount)||!num(q.buyAmount)||BigInt(q.sellAmount)+BigInt(q.feeAmount)!==BigInt(amountIn)||BigInt(q.buyAmount)<=0n)fail(502,'CoW Protocol answered with a different order')
   return {buyAmount:q.buyAmount,id:Number.isSafeInteger(r.json.id)?r.json.id:null}
  },
  // The uid is known before sending, so an order that got lost on the way can be looked up instead of being sent twice.
  async send(order,signature,from,quoteId=null){
   const uid=uidOf(order,from,chainId),r=await call('orders',FOR.always,{method:'POST',body:{...order,appData:APP,appDataHash:APP_HASH,signingScheme:'eip712',signature,from,quoteId}})
   if(r.ok){if(!same(r.json,uid))fail(502,'CoW Protocol returned another order number');return uid}
   if(r.json?.errorType==='DuplicatedOrder')return uid
   fail(r.status===429?429:r.status>=500?503:409,PLAIN[r.json?.errorType]||'CoW Protocol did not accept the order'+(r.json?.errorType?' ('+String(r.json.errorType).slice(0,60)+')':''))
  },
  // null: CoW Protocol does not know this order. An answer that makes no sense counts as no answer, so it is never written down.
  async look(uid){
   const r=await call('orders/'+uid,FOR.news)
   if(r.status===404)return null
   const o=r.json,done=o?.status==='fulfilled',amount=x=>typeof x==='string'&&/^[1-9]\d{0,77}$/.test(x)
   if(!r.ok||!STATES.includes(o?.status)||done&&!(amount(o.executedSellAmount)&&amount(o.executedBuyAmount)))fail(503,'CoW Protocol did not answer. Try again in a moment')
   return {status:o.status,...(done?{sold:o.executedSellAmount,bought:o.executedBuyAmount}:{})}
  },
  async txOf(uid){
   const r=await call('../v2/trades?limit=1&orderUid='+uid,FOR.news).catch(()=>null),h=Array.isArray(r?.json)?r.json[0]?.txHash:null
   return /^0x[a-f0-9]{64}$/i.test(h)?h:null
  },
  async cancel(uid,signature){
   const r=await call('orders',FOR.always,{method:'DELETE',body:{orderUids:[uid],signature,signingScheme:'eip712'}})
   if(!r.ok)fail(r.status>=500?503:409,'CoW Protocol did not cancel the order. It may be filled already')
  }
 }
}
