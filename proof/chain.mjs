// A copy of Ethereum on this computer, made by Anvil from the state of the real network a moment ago, and the part CoW Protocol plays around its contract.
// The contracts are the real ones: USDC, the Ondo token and the CoW settlement contract run their own code here. Only the money is made up.
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {Contract,Interface,JsonRpcProvider,Network,Wallet,toBeHex} from 'ethers'
import {SETTLEMENT,RELAYER,USDC} from '../server/tokens.mjs'
import {orderSignedBy,uidOf} from '../server/cow.mjs'
import {PUBLIC_RPC} from '../server/swap.mjs'
const wait=ms=>new Promise(r=>setTimeout(r,ms)),same=(a,b)=>a.toLowerCase()===b.toLowerCase()
const ERC20=['function balanceOf(address) view returns(uint256)','function allowance(address,address) view returns(uint256)']
const SETTLE=['function authenticator() view returns(address)','function settle(address[] tokens,uint256[] clearingPrices,(uint256 sellTokenIndex,uint256 buyTokenIndex,address receiver,uint256 sellAmount,uint256 buyAmount,uint32 validTo,bytes32 appData,uint256 feeAmount,uint256 flags,uint256 executedAmount,bytes signature)[] trades,(address target,uint256 value,bytes callData)[][3] interactions)','event Trade(address indexed owner,address sellToken,address buyToken,uint256 sellAmount,uint256 buyAmount,uint256 feeAmount,bytes orderUid)']
const settling=new Interface(SETTLE)
function program(){
 const own=createRequire(import.meta.url),at=createRequire(own.resolve('@foundry-rs/anvil/package.json'))
 return at.resolve(`@foundry-rs/anvil-${process.platform}-${process.arch==='x64'?'amd64':process.arch}/bin/anvil${process.platform==='win32'?'.exe':''}`)
}
export async function copyOfEthereum(port=48551){
 const file=program(),url='http://127.0.0.1:'+port
 let last
 for(const from of PUBLIC_RPC.slice(0,3)){
  const p=spawn(file,['--fork-url',from,'--port',String(port),'--silent'],{stdio:'ignore',windowsHide:true}),stop=()=>p.kill()
  process.once('exit',stop)
  const node=new JsonRpcProvider(url,Network.from(1),{staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
  try{
   for(let i=0;;i++){if(p.exitCode!==null)throw Error('Anvil stopped');try{await node.send('eth_blockNumber',[]);break}catch(e){if(i>50)throw e;await wait(300)}}
   await new Contract(SETTLEMENT,SETTLE,node).authenticator()
   return {url,node,block:await node.getBlockNumber(),stop(){node.destroy();stop()},
    give:(token,who,amount)=>node.send('anvil_dealERC20',[who,token,toBeHex(amount)]),
    giveEth:(who,amount)=>node.send('anvil_setBalance',[who,toBeHex(amount)]),
    held:(token,who)=>new Contract(token,ERC20,node).balanceOf(who),
    allowed:(token,who)=>new Contract(token,ERC20,node).allowance(who,RELAYER)}
  }catch(e){last=e;node.destroy();stop();await wait(500)}
 }
 throw Error('No copy of Ethereum: '+last.message)
}
// Takes signed orders the way the order book of CoW Protocol does and settles two that fit each other through the real contract.
// In the real network competing solvers do this. Prices are still asked at the real CoW Protocol.
export async function orderBook(chain){
 const orders=new Map(),solver=Wallet.createRandom().connect(chain.node),json=(body,status=200)=>new Response(JSON.stringify(body),{status})
 const contract=new Contract(SETTLEMENT,SETTLE,solver),list=new Contract(await contract.authenticator(),['function manager() view returns(address)','function addSolver(address)','function isSolver(address) view returns(bool)'],chain.node)
 const boss=await list.manager()
 await chain.giveEth(solver.address,10n**19n);await chain.giveEth(boss,10n**19n)
 await chain.node.send('anvil_impersonateAccount',[boss])
 await (await list.connect(await chain.node.getSigner(boss)).addSolver(solver.address)).wait()
 await chain.node.send('anvil_stopImpersonatingAccount',[boss])
 const trade=(o,tokens,change={})=>({sellTokenIndex:tokens.findIndex(t=>same(t,o.order.sellToken)),buyTokenIndex:tokens.findIndex(t=>same(t,o.order.buyToken)),receiver:o.order.receiver,sellAmount:o.order.sellAmount,buyAmount:o.order.buyAmount,validTo:o.order.validTo,appData:o.order.appData,feeAmount:0,flags:0,executedAmount:0,signature:o.signature,...change})
 // Both sides at one price. The contract checks each signature and each signed minimum by itself.
 const pair=(buy,sell,{usdc=BigInt(buy.order.sellAmount),token=BigInt(sell.order.sellAmount),change={}}={})=>{
  const tokens=[USDC,sell.order.sellToken]
  return [tokens,[token,usdc],[trade(buy,tokens,change),trade(sell,tokens)],[[],[],[]]]
 }
 async function settle(buy,sell){
  const tx=await contract.settle(...pair(buy,sell)),r=await tx.wait()
  for(const log of r.logs)if(same(log.address,SETTLEMENT)){
   const e=settling.parseLog(log)
   if(e?.name==='Trade')Object.assign(orders.get(e.args.orderUid),{status:'fulfilled',sold:String(e.args.sellAmount),bought:String(e.args.buyAmount),tx:r.hash})
  }
  return r
 }
 async function ask(url,options={}){
  if(!url.includes('api.cow.fi')||url.endsWith('/quote'))return fetch(url,options)
  const body=options.body&&JSON.parse(options.body)
  if(url.endsWith('/orders')&&options.method==='POST'){
   const {appData,appDataHash,signingScheme,signature,from,quoteId,...rest}=body,order={...rest,appData:appDataHash},uid=uidOf(order,from)
   if(!orderSignedBy(order,signature,from))return json({errorType:'InvalidSignature'},400)
   const need=BigInt(order.sellAmount)
   if(await chain.held(order.sellToken,from)<need)return json({errorType:'InsufficientBalance'},400)
   if(await chain.allowed(order.sellToken,from)<need)return json({errorType:'InsufficientAllowance'},400)
   orders.set(uid,{uid,order,signature,from,status:'open'});return json(uid,201)
  }
  if(url.includes('/trades')){const o=orders.get(new URL(url).searchParams.get('orderUid'));return json(o?.tx?[{txHash:o.tx}]:[])}
  const o=orders.get(url.split('/').at(-1))
  return o?json({status:o.status,executedSellAmount:o.sold||'0',executedBuyAmount:o.bought||'0'}):json({},404)
 }
 return {ask,orders,settle,
  open:side=>[...orders.values()].find(o=>o.status==='open'&&same(o.order.sellToken,USDC)===(side==='buy')),
  // Asks the contract whether a settlement would pass, and returns its reason when it would not.
  refusal:async(buy,sell,options)=>{try{await contract.settle.staticCall(...pair(buy,sell,options));return null}catch(e){return e.reason||e.shortMessage}}}
}
