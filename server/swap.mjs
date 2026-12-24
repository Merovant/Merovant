// Quotes for tokenized stocks. Two aggregators are asked: CoW Protocol, whose orders people sign, and KyberSwap, which reads the public pools.
// Three prices meet here: the stock on the exchange, the token's fair price, and the best price on Ethereum right now.
// The server never holds a key and never sends a transaction.
import {Interface,AbiCoder,id,toBeHex,getAddress,parseUnits,formatUnits} from 'ethers'
import {STOCKS} from './wall.mjs'
import {bucket} from './api.mjs'
import {CHAIN,USDC,ROUTER,BEACON,POSTED,TOKENS,RELAYER,MULTICALL} from './tokens.mjs'
import {createCow} from './cow.mjs'

export const PUBLIC_RPC=['https://ethereum-rpc.publicnode.com','https://eth.drpc.org','https://1rpc.io/eth','https://cloudflare-eth.com','https://rpc.mevblocker.io']
export const LIFE=15000          // a quote is shown for 15 seconds, then it is asked again
export const WARN=1,STOP=5       // percent lost against the fair price: a note, a refusal
// With a key the router allows more requests. The key is a secret and only ever comes from the environment.
const KYBER='https://aggregator-api.kyberswap.com/ethereum/api/v1/',KYBER_GATE='https://api.kyberswap.com/swap/ethereum/api/v1/'
const NOBODY='0x1111111111111111111111111111111111111abc' // asks for a price while there is no wallet yet

const TOKEN=new Interface(['function symbol() view returns(string)','function decimals() view returns(uint8)','function balanceOf(address) view returns(uint256)','function allowance(address,address) view returns(uint256)','function approve(address,uint256) returns(bool)'])
const ORACLE=new Interface(['function prices(address) view returns(uint256 price,uint64 lastUpdated,uint32 maxTimeDelay,uint16 allowedDeviationBps)'])
const MANY=new Interface(['function aggregate3((address target,bool allowFailure,bytes callData)[] calls) view returns((bool success,bytes returnData)[])','function getEthBalance(address) view returns(uint256)'])
// Every new price is also an event: the old price and time, then the new ones.
const POST_EVENT='0xe1835c6d053ab96fb521e0b87fcdb281ca989d57558df21dde4f093b50e8a20e',wide=a=>'0x'+a.slice(2).toLowerCase().padStart(64,'0')
const BEACON_SLOT=toBeHex(BigInt(id('eip1967.proxy.beacon'))-1n,32)
const coder=AbiCoder.defaultAbiCoder()
const same=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase()
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const cut=(n,d=2)=>+n.toFixed(d)

// ---- Fair price. Pure, so every branch is tested.
// posted: {price,at} from Ondo. bars: [[minute end, close]] of the stock, extended hours included, oldest first. past: earlier posts, newest first.
export function fairPrice({posted,bars,known=null,past=[]}){
 const last=bars.at(-1)||null,before=p=>p&&bars.findLast(b=>b[0]<=p.at)
 // Ondo's price divided by the stock price of the same minute = shares per token. Dividends make it grow, a split can make it jump.
 const ratio=p=>{const b=before(p);return b&&p.at-b[0]<=300?p.price/b[1]:null}
 let shares=ratio(posted),rough=false
 if(!shares){
  for(const p of past)if(shares=ratio(p))break
  shares??=known
  // An older number must still agree with the newest post, or there was a split in between.
  const near=before(posted)
  if(shares&&near&&posted.at-near[0]<43200&&Math.abs(posted.price/(near[1]*shares)-1)>.1)shares=null
  // Nothing from trading hours: three or more posts that agree within 3% give an estimate, their middle one.
  if(!shares&&posted){
   const all=[posted,...past].flatMap(p=>{const b=before(p);return b&&p.at-b[0]<=259200?[p.price/b[1]]:[]}).sort((a,b)=>a-b)
   if(all.length>2&&all.at(-1)/all[0]<1.03){shares=all[all.length>>1];rough=true}
  }
 }
 const stock=last?{price:last[1],at:last[0]}:null
 // Ondo spoke after the last trade of the stock: its own price is the newer one.
 if(posted&&(!last||posted.at>last[0]||!shares))return {price:posted.price,at:posted.at,basis:'issuer',shares,stock}
 if(shares&&last)return {price:last[1]*shares,at:last[0],basis:rough?'estimate':'stock',shares,stock}
 return null
}
// What a person loses against the fair price, in percent. Below zero is a better deal than fair.
export const lossOf=(side,fair,pool)=>fair>0&&pool>0?(side==='buy'?pool/fair-1:1-pool/fair)*100:null
export function verdict(side,loss,gasPct,stale,rough=false){
 if(loss===null)return {verdict:'stop',note:'There is no fair price to compare with right now, so this quote is for reading only.'}
 if(loss>STOP)return {verdict:'stop',note:`The market ${side==='buy'?'asks':'pays'} ${cut(loss,1)}% ${side==='buy'?'more':'less'} than fair. There is too little of this token on offer for that amount.`}
 if(loss<-STOP)return {verdict:'stop',note:`The market is ${cut(-loss,1)}% away from the fair price in your favour. That usually means one of the prices is wrong.`}
 if(stale)return {verdict:'warn',note:'The fair price is more than an hour old, usually because the exchange is closed. The token still trades and may have moved.'}
 if(rough)return {verdict:'warn',note:'The fair price is an estimate, usually right within a percent or two. Ondo has not posted a price during recent trading hours.'}
 if(loss>WARN)return {verdict:'warn',note:`You lose about ${cut(loss,1)}% against the fair price. A smaller amount usually costs less.`}
 if(gasPct>WARN)return {verdict:'warn',note:`The network fee is about ${cut(gasPct,1)}% of this amount.`}
 return {verdict:'ok',note:'Close to the fair price.'}
}
export function createSwap({ask=fetch,rpcs=PUBLIC_RPC,trading=false,kyberKey='',cowRest=1200,now=Date.now,log=console}={}){
 const genuine=new Map(),stocks=new Map(),shares=new Map(),recent=new Map(),posts=new Map(),pace=bucket(kyberKey?60:12,10000,now),cow=createCow({ask,rest:cowRest,now})
 let rpcId=0,best=0,quietUntil=0
 // One question to Ethereum. The node that answered last time goes first, the next one is asked when it is down. A contract that says no is an answer, not an outage.
 async function chain(calls){
  let last
  const wait=calls.some(([method])=>method==='eth_getLogs')?8000:3000 // only the search through days of events is slow by nature
  for(let i=0,start=best;i<rpcs.length;i++)try{
   const at=(start+i)%rpcs.length,url=rpcs[at]
   const body=calls.map(([method,params])=>({jsonrpc:'2.0',id:++rpcId,method,params}))
   const r=await ask(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(wait)})
   const list=await r.json()
   if(!Array.isArray(list))throw Error(list?.error?.message||'HTTP '+r.status)
   const out=body.map(b=>list.find(x=>x.id===b.id))
   const broken=out.find(x=>!x||x.error&&!(x.error.code===3||/revert/i.test(x.error.message)))
   if(broken!==undefined||out.includes(undefined))throw Error(broken?.error?.message||'Incomplete answer')
   best=at
   return out.map(x=>x.error?{reverted:x.error.message}:x.result)
  }catch(e){last=e}
  log.warn('ethereum',last?.message)
  fail(503,'Ethereum did not answer. Try again in a moment')
 }
 const read=(to,abi,name,args=[])=>['eth_call',[{to,data:abi.encodeFunctionData(name,args)},'latest']]
 const open=(abi,name,result)=>{if(typeof result!=='string'||result==='0x')fail(502,'Unexpected answer from the token contract');return abi.decodeFunctionResult(name,result)}

 // Name, decimals and the Ondo beacon, once per token for as long as the server runs.
 function check(symbol){
  const token=TOKENS[symbol]
  if(!genuine.has(symbol)){
   const p=chain([read(token,TOKEN,'symbol'),read(token,TOKEN,'decimals'),['eth_getStorageAt',[token,BEACON_SLOT,'latest']]]).then(([s,d,b])=>{
    if(open(TOKEN,'symbol',s)[0]!==symbol+'on'||open(TOKEN,'decimals',d)[0]!==18n||!same('0x'+String(b).slice(-40),BEACON))fail(502,'This contract is not the Ondo token we expect')
   })
   p.catch(()=>genuine.delete(symbol));genuine.set(symbol,p)
  }
  return genuine.get(symbol)
 }
 // Minute prices of the stock, pre-market and after-hours included.
 function stockBars(symbol){
  const old=stocks.get(symbol)
  if(old&&old.until>now())return old.value
  const value=(async()=>{
   const r=await ask('https://query1.finance.yahoo.com/v8/finance/chart/'+symbol+'?interval=1m&range=5d&includePrePost=true',{headers:{'user-agent':'Mozilla/5.0'},signal:AbortSignal.timeout(8000)})
   const c=(await r.json()).chart.result[0],close=c.indicators.quote[0].close
   if(c.meta.symbol!==symbol||c.meta.currency!=='USD')throw Error('Unexpected quote')
   const t=now()/1000
   return c.timestamp.map((x,i)=>[Math.min(x+60,t),close[i]]).filter(b=>b[1]>0)
  })()
  value.catch(()=>stocks.delete(symbol));stocks.set(symbol,{value,until:now()+30000})
  return value
 }
 // Ondo posts a price a few times a day, so half a minute of memory costs nothing.
 function postedPrice(symbol){
  const old=posts.get(symbol)
  if(old&&old.until>now())return old.value
  const value=chain([read(POSTED,ORACLE,'prices',[TOKENS[symbol]])]).then(([r])=>{const p=open(ORACLE,'prices',r);return p.price>0n?{price:Number(formatUnits(p.price,18)),at:Number(p.lastUpdated)}:null})
  value.catch(()=>posts.delete(symbol));posts.set(symbol,{value,until:now()+30000})
  return value
 }
 // Ondo posts at any hour. When its newest price came while the exchange slept, an earlier one from trading hours tells the shares per token.
 // One look covers all tokens for the last three days and is kept for an hour.
 let history={until:0,value:null}
 function earlier(){
  if(history.until>now())return history.value
  const value=(async()=>{
   const [head]=await chain([['eth_blockNumber',[]]]),top=Number(head),names=new Map(Object.entries(TOKENS).map(([s,a])=>[wide(a),s])),out={}
   if(!Number.isSafeInteger(top))return out
   const hex=n=>'0x'+n.toString(16),parts=await Promise.allSettled([0,1,2].map(i=>chain([['eth_getLogs',[{address:POSTED,topics:[POST_EVENT,[...names.keys()]],fromBlock:hex(top-7000*(i+1)+1),toBlock:hex(top-7000*i)}]]])))
   for(const p of parts)for(const e of Array.isArray(p.value?.[0])?p.value[0]:[]){
    const symbol=names.get(e.topics?.[1]);if(!symbol)continue
    const [was,wasAt,price,at]=coder.decode(['uint256','uint256','uint256','uint256'],e.data)
    for(const [n,t] of [[was,wasAt],[price,at]])if(n>0n)(out[symbol]??=[]).push({price:Number(formatUnits(n,18)),at:Number(t)})
   }
   for(const list of Object.values(out))list.sort((a,b)=>b.at-a.at)
   if(parts.some(p=>p.status==='rejected'))history.until=now()+120000 // a gap in the answer: ask again soon
   return out
  })().catch(e=>{log.warn('earlier prices',e.message);history.until=now()+60000;return {}})
  history={until:now()+3600000,value};return value
 }
 // A person waits at most this long. The look goes on in the background and helps the next quote.
 const soon=(p,ms)=>{let t;return Promise.race([p,new Promise(r=>{t=setTimeout(r,ms,{})})]).finally(()=>clearTimeout(t))}
 async function fair(symbol){
  const [posted,bars]=await Promise.all([
   postedPrice(symbol).catch(()=>null),
   stockBars(symbol).catch(e=>{log.warn('stock',symbol,e.message);return []})
  ])
  const known=shares.get(symbol)??null
  let f=fairPrice({posted,bars,known})
  if(posted&&bars.length&&!f?.shares)f=fairPrice({posted,bars,past:(await soon(earlier(),4000))[symbol]||[]})
  if(f?.shares&&f.basis!=='estimate')shares.set(symbol,f.shares)
  return f
 }
 async function kyber(path,options={}){
  if(now()<quietUntil||!pace('all'))fail(429,'Many quotes at once. Try again in a few seconds')
  let r,j
  try{r=await ask((kyberKey?KYBER_GATE:KYBER)+path,{...options,headers:{'x-client-id':'merovant',...(kyberKey?{'X-Api-Key':kyberKey}:{}),...options.headers},signal:AbortSignal.timeout(12000)});j=await r.json()}catch{j=null}
  if(r?.status===403||r?.status===429){quietUntil=now()+15000;fail(429,'The exchange router asked us to slow down. Try again in a few seconds')}
  if(j?.code===4008||j?.code===4011)fail(404,'No pool can fill this amount right now')
  if(!r?.ok||!j?.data)fail(503,'The exchange router did not answer. Try again in a moment')
  return j.data
 }
 const legs=(symbol,side)=>side==='buy'?{tokenIn:USDC,tokenOut:TOKENS[symbol],inDec:6,outDec:18}:{tokenIn:TOKENS[symbol],tokenOut:USDC,inDec:18,outDec:6}
 function parse({symbol,side,amount}){
  if(typeof symbol!=='string')fail(404,'Unknown stock')
  if(!Object.hasOwn(TOKENS,symbol))fail(404,Object.hasOwn(STOCKS,symbol)?symbol+' has no Ondo token':'Unknown stock')
  if(side!=='buy'&&side!=='sell'||typeof amount!=='string'||!/^\d{1,7}(\.\d{1,6})?$/.test(amount)||!(Number(amount)>0))fail(400,'Send a side and a positive amount with up to six decimals')
  const l=legs(symbol,side)
  return {...l,symbol,side,amountIn:parseUnits(amount,l.inDec).toString()}
 }
 async function route(o){
  // Market makers sign private prices for one buyer. They are left out, so the comparison shows what anyone can get.
  const {routeSummary:r,routerAddress}=await kyber('routes?'+new URLSearchParams({tokenIn:o.tokenIn,tokenOut:o.tokenOut,amountIn:o.amountIn,excludeRFQSources:'true'}))
  if(!same(r.tokenIn,o.tokenIn)||!same(r.tokenOut,o.tokenOut)||r.amountIn!==o.amountIn||!/^\d+$/.test(r.amountOut)||BigInt(r.amountOut)<=0n||!same(routerAddress,ROUTER))fail(502,'The router answered with a different swap')
  return r
 }
 // Both aggregators answer the same question. One of them is enough for a quote.
 // A slow one does not hold up the other: KyberSwap gets two more seconds after CoW, and CoW gets six in all once KyberSwap is there.
 // Someone about to sign always waits for CoW, because only its price can be signed. The pools are asked then only if CoW has no price,
 // so many wallets signing at once do not use up the few pool requests that everybody shares.
 async function fresh(o,who=NOBODY){
  const signing=who!==NOBODY,good=x=>!(x instanceof Error),late=Error('Too late'),timers=[]
  let over=false
  const after=ms=>new Promise(go=>{if(!over)timers.push(setTimeout(go,ms,late))})
  const solvers=cow.quote({sellToken:o.tokenIn,buyToken:o.tokenOut,amountIn:o.amountIn,from:who,first:signing}).catch(e=>e)
  const compare=()=>route(o).catch(e=>e),pools=signing?solvers.then(x=>good(x)?late:compare()):compare()
  const patience=signing?null:after(6000)
  const [k,c,f]=await Promise.all([
   Promise.race([pools,solvers.then(x=>good(x)?after(2000):pools)]),
   signing?solvers:Promise.race([solvers,Promise.all([pools,patience]).then(([x])=>good(x)?late:solvers)]),
   fair(o.symbol),check(o.symbol)
  ]).finally(()=>{over=true;timers.forEach(clearTimeout)})
  const r=good(k)?k:null,signed=good(c)?c:null
  if(!r&&!signed)throw k.status===404?c:k
  const given=Number(formatUnits(o.amountIn,o.inDec)),out=x=>Number(formatUnits(x,o.outDec)),priceOf=got=>o.side==='buy'?given/got:got/given
  // People sign CoW orders, so its price is the one shown. The pools stand next to it for comparison.
  const best=signed?'cow':'kyber',exact=best==='cow'?signed.buyAmount:r.amountOut
  const got=out(exact),pool=priceOf(got)
  const loss=lossOf(o.side,f?.price,pool),gas=best==='cow'?0:Number(r.gasUsd),usd=o.side==='buy'?given:got,at=now(),stale=!!f&&at/1000-f.at>3600
  return {summary:r,signed,fairUsd:f?.price??null,view:{
   symbol:o.symbol,side:o.side,token:o.symbol+'on',address:getAddress(TOKENS[o.symbol]),
   pay:{amount:given,unit:o.side==='buy'?'USDC':o.symbol+'on'},get:{amount:got,unit:o.side==='buy'?o.symbol+'on':'USDC',exact},
   stock:f?.stock?{priceUsd:cut(f.stock.price),at:new Date(f.stock.at*1000).toISOString()}:null,
   sharesPerToken:f?.shares?cut(f.shares,4):null,
   fair:f?{priceUsd:cut(f.price),at:new Date(f.at*1000).toISOString(),basis:f.basis,old:stale}:null,
   pool:{priceUsd:cut(pool),venues:best==='cow'?['CoW Protocol']:[...new Set(r.route.flat().map(h=>String(h.exchange)))]},
   via:best,signable:!!signed,compared:best==='cow'&&r?{name:'KyberSwap pools',priceUsd:cut(priceOf(out(r.amountOut)))}:null,
   lossPct:loss===null?null:cut(loss),gasUsd:Number.isFinite(gas)?cut(gas):null,...verdict(o.side,loss,gas/usd*100,stale,f?.basis==='estimate'),
   at:new Date(at).toISOString(),expires:new Date(at+LIFE).toISOString()}}
 }
 // The same question within fifteen seconds gets the same answer, so a crowd on one stock costs one request.
 // When the services are busy, a quote under a minute old is shown again and says so. It can be read, not traded on.
 function quoted(o,{late=false}={}){
  const key=[o.symbol,o.side,o.amountIn].join(),t=now(),old=recent.get(key)
  if(old&&old.until>t)return old.value
  for(const [k,v] of recent)if(v.at<t-60000)recent.delete(k)
  const entry={at:t,until:t+15000}
  entry.value=fresh(o).catch(e=>{
   if(recent.get(key)===entry)old&&now()-old.at<60000?recent.set(key,old):recent.delete(key)
   if(!late||!old||now()-old.at>=60000||![429,503].includes(e.status))throw e
   return old.value.then(q=>({...q,view:{...q.view,late:true}}))
  })
  recent.set(key,entry)
  return entry.value
 }
 return {
  trading,
  list:()=>({chain:CHAIN,trading,tokens:Object.entries(TOKENS).map(([symbol,address])=>({symbol,token:symbol+'on',address:getAddress(address)}))}),
  parse,fair,cow,
  warm:earlier, // called once at the start, so the first visitor does not wait for it
 
  // A price for one wallet, never from memory: what a signature will be based on.
  offer:(o,who)=>fresh(o,who),
  // Everything the wallet holds of our tokens, in one question.
  async balances(who,symbols=Object.keys(TOKENS)){
   const list=[USDC,...symbols.map(s=>TOKENS[s])],calls=[...list.map(target=>({target,allowFailure:false,callData:TOKEN.encodeFunctionData('balanceOf',[who])})),{target:MULTICALL,allowFailure:false,callData:MANY.encodeFunctionData('getEthBalance',[who])}]
   const [r]=await chain([read(MULTICALL,MANY,'aggregate3',[calls])]),rows=open(MANY,'aggregate3',r)[0].map(x=>BigInt(x.returnData))
   return {usdc:rows[0],eth:rows.at(-1),tokens:Object.fromEntries(symbols.map((s,i)=>[s,rows[i+1]]).filter(([,n])=>n>0n))}
  },
  async allowance(token,who){const [held,allowed]=(await chain([read(token,TOKEN,'balanceOf',[who]),read(token,TOKEN,'allowance',[who,RELAYER])])).map((r,i)=>open(TOKEN,i?'allowance':'balanceOf',r)[0]);return {held,allowed}},
  quote:async input=>(await quoted(parse(input),{late:true})).view
 }
}
