// The project's own token on Pons v3 (Robinhood Chain): its price curve, quotes and what a wallet holds.
// A v3 launch has no bonding curve contract. The whole supply sits in one locked Uniswap v4 position, so the price follows x*y=k from the opening price up.
// This server only reads the chain. The page builds the transaction, the wallet signs and sends it.
import {createLedger} from './ledger.mjs'
import {Interface,AbiCoder,ZeroAddress,getAddress,isAddress,keccak256,formatEther,parseUnits} from 'ethers'

export const COIN_CHAIN=4663,COIN_RPC=['https://rpc.mainnet.chain.robinhood.com']
// Factory: docs.ponsfamily.com, v3 contracts. The rest: developers.uniswap.org, v4 deployments.
export const FACTORY='0x134216dE473810945cD63d6c874e7a5c42E64ced',QUOTER='0x8dc178efb8111bb0973dd9d722ebeff267c98f94',STATE_VIEW='0xf3334192d15450cdd385c8b70e03f9a6bd9e673b'
export const UNIVERSAL_ROUTER='0x8876789976decbfcbbbe364623c63652db8c0904',PERMIT2='0x000000000022d473030f116ddee9f6b43ac78ba3'
const DEAD='0x000000000000000000000000000000000000dEaD'
const KEY='tuple(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)'
const FACT=new Interface(['function getLaunchedToken(address) view returns(tuple(address token,address curve,address deployer,address creatorFeeRecipient,address pairToken,uint256 graduationThreshold,uint24 poolFee,int24 tickSpacing,uint16 creatorTaxBps,bool buybackEnabled,uint8 phase,uint256 sweptQuote,uint256 sweptTokens,uint256 sweptAt,bool exists))','function hookOf(address) view returns(address)','function getLaunchConfig(uint256) view returns(tuple(uint256 supply,uint24 poolFee,int24 tickSpacing,int24 openingTick,bool enabled))'])
const HOOK=new Interface(['function launches(bytes32) view returns(bool registered,bool memecoinIsCurrency0,address memecoin,address quoteToken,address creator,address buybackCreatorRecipient,uint16 creatorTaxBps,uint16 protocolFeeShareBps,uint16 buybackBurnBps,uint16 hookFeeBps,uint16 maxInternalPriceImpactBps,bool buybackEnabled,uint64 buybackVestingSeconds)','function currentSnipeTaxBps(bytes32,bool) view returns(uint256)'])
const VIEW=new Interface(['function getSlot0(bytes32) view returns(uint160 sqrtPriceX96,int24 tick,uint24 protocolFee,uint24 lpFee)','function getLiquidity(bytes32) view returns(uint128)'])
const QUOTE=new Interface([`function quoteExactInputSingle(tuple(${KEY} poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData)) returns(uint256 amountOut,uint256 gasEstimate)`])
const ERC=new Interface(['function name() view returns(string)','function symbol() view returns(string)','function decimals() view returns(uint8)','function totalSupply() view returns(uint256)','function balanceOf(address) view returns(uint256)','function allowance(address,address) view returns(uint256)'])
const PERMIT=new Interface(['function allowance(address,address,address) view returns(uint160 amount,uint48 expiration,uint48 nonce)'])
const coder=AbiCoder.defaultAbiCoder(),same=(a,b)=>String(a).toLowerCase()===String(b).toLowerCase()
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}

// Places the Pons terms name (section 3, read on 27 December 2026): the EU, the UK and countries under broad sanctions.
const CLOSED=new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB CU IR KP SY RU BY MM VE'.split(' '))
export const coinAccess=(country,hosted)=>{
 if(!hosted)return {buy:true}
 if(!country||country==='XX'||country==='T1')return {buy:false,why:'We could not tell your country, so buying is off here.'}
 return CLOSED.has(country)?{buy:false,why:'The Pons terms do not allow buying from your country.'}:{buy:true}
}

// The launch position alone, in whole tokens and ETH. root is the square root of the price in ETH per token.
export function curveAt({supply,open,price}){
 const m=Math.max(1,price/open),r=Math.sqrt(m)
 return {multiple:m,sold:supply*(1-1/r),raised:supply*open*(r-1)}
}

export function createCoin({address='',rpcs=COIN_RPC,ask=fetch,now=Date.now,log=console,fresh=4000}={}){
 if(address&&!isAddress(address))throw Error('COIN_ADDRESS must be a contract address')
 const token=address?getAddress(address):null
 let launch=null,kept=null,asking=null,rpcId=0
 async function chain(calls){
  let last
  for(const url of rpcs)try{
   const body=calls.map(([to,data])=>({jsonrpc:'2.0',id:++rpcId,method:'eth_call',params:[{to,data},'latest']}))
   const r=await ask(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(6000)}),list=await r.json()
   if(!Array.isArray(list))throw Error(list?.error?.message||'HTTP '+r.status)
   return body.map(b=>{
    const x=list.find(x=>x.id===b.id)
    if(!x||x.error&&!(x.error.code===3||/revert/i.test(x.error.message)))throw Error(x?.error?.message||'Incomplete answer')
    return x.error?null:x.result
   })
  }catch(e){last=e}
  log.warn('robinhood chain',last?.message)
  fail(503,'Robinhood Chain did not answer. Try again in a moment')
 }
 const read=(to,abi,name,args=[])=>[to,abi.encodeFunctionData(name,args)]
 const open=(abi,name,x)=>{if(!x||x==='0x')fail(502,'Unexpected answer from the token contracts');return abi.decodeFunctionResult(name,x)}

 // What never changes after the launch. Asked once, and only a token of this factory, priced in ETH, passes.
 async function identity(){
  if(launch)return launch
  const [a,h,c]=await chain([read(FACTORY,FACT,'getLaunchedToken',[token]),read(FACTORY,FACT,'hookOf',[token]),read(FACTORY,FACT,'getLaunchConfig',[0])])
  const l=open(FACT,'getLaunchedToken',a)[0]
  if(!l.exists||!same(l.token,token))fail(502,'This address is not a Pons v3 token')
  if(!same(l.pairToken,ZeroAddress))fail(502,'This token is not priced in ETH')
  const hook=open(FACT,'hookOf',h)[0],key=[ZeroAddress,token,l.poolFee,l.tickSpacing,hook],pool=keccak256(coder.encode(['address','address','uint24','int24','address'],key))
  const [n,s,d,r,q]=await chain([read(token,ERC,'name'),read(token,ERC,'symbol'),read(token,ERC,'decimals'),read(hook,HOOK,'launches',[pool]),read(STATE_VIEW,VIEW,'getLiquidity',[pool])])
  const record=open(HOOK,'launches',r),config=open(FACT,'getLaunchConfig',c)[0]
  if(open(ERC,'decimals',d)[0]!==18n||!record.registered||!same(record.memecoin,token)||record.memecoinIsCurrency0)fail(502,'The pool of this token is not the one we expect')
  // Pons may change the opening price for later launches. The locked position never changes, so less liquidity than expected means this token opened lower.
  const supply=Number(formatEther(config.supply)),usual=1.0001**Number(config.openingTick),depth=Number(formatEther(open(VIEW,'getLiquidity',q)[0]))
  const start=depth>0&&depth<supply*Math.sqrt(usual)*.999?(depth/supply)**2:usual
  return launch={name:open(ERC,'name',n)[0],symbol:open(ERC,'symbol',s)[0],hook,key,pool,supply,open:start,feeBps:Number(record.hookFeeBps),taxBps:Number(record.creatorTaxBps),launchedAt:new Date(Number(l.sweptAt)*1000).toISOString()}
 }
 async function look(){
  const l=await identity()
  const [s,t,d,x]=await chain([read(STATE_VIEW,VIEW,'getSlot0',[l.pool]),read(token,ERC,'totalSupply'),read(token,ERC,'balanceOf',[DEAD]),read(l.hook,HOOK,'currentSnipeTaxBps',[l.pool,true])])
  const root=Number(open(VIEW,'getSlot0',s).sqrtPriceX96)/2**96,price=1/root**2
  const total=open(ERC,'totalSupply',t)[0],dead=open(ERC,'balanceOf',d)[0],burned=l.supply-Number(formatEther(total-dead)),at=curveAt({...l,price})
  return {live:true,address:token,chain:COIN_CHAIN,name:l.name,symbol:l.symbol,supply:l.supply,openPriceEth:l.open,priceEth:price,...at,capEth:price*(l.supply-burned),burned:Math.max(0,burned),
   feeBps:l.feeBps,taxBps:l.taxBps,snipeBps:x?Number(open(HOOK,'currentSnipeTaxBps',x)[0]):0,launchedAt:l.launchedAt,
   key:{currency0:ZeroAddress,currency1:token,fee:Number(l.key[2]),tickSpacing:Number(l.key[3]),hooks:l.hook},at:new Date(now()).toISOString()}
 }
 // Every visitor shares one reading. When the chain is silent the last one stays for five minutes, with its time on it.
 async function state(){
  if(!token)return {live:false}
  if(kept&&now()-kept.t<fresh)return kept.value
  asking??=look().then(value=>{kept={value,t:now()};return value}).finally(()=>{asking=null})
  try{return await asking}catch(e){
   if(kept&&now()-kept.t<300000)return {...kept.value,late:true}
   throw e
  }
 }
 function units(amount){
  const text=String(amount??'').trim()
  if(!/^\d{1,12}(\.\d{1,18})?$/.test(text))fail(400,'Enter an amount, for example 0.05')
  const n=parseUnits(text,18)
  if(n<=0n||n>=1n<<127n)fail(400,'Enter an amount above zero')
  return n
 }
 async function quote({side,amount}){
  if(!token)fail(409,'The token is not live yet')
  if(!['buy','sell'].includes(side))fail(400,'Choose buy or sell')
  const n=units(amount),l=await identity(),buy=side==='buy'
  const [x,s]=await chain([read(QUOTER,QUOTE,'quoteExactInputSingle',[[l.key,buy,n,'0x']]),read(STATE_VIEW,VIEW,'getSlot0',[l.pool])])
  if(!x)fail(409,buy?'The pool cannot fill this amount. Try a smaller one':'Nobody has put enough ETH in the pool to buy this many tokens back. Try a smaller amount')
  const out=open(QUOTE,'quoteExactInputSingle',x).amountOut
  if(!out)fail(409,'This amount is too small')
  const price=(2**96/Number(open(VIEW,'getSlot0',s).sqrtPriceX96))**2,given=Number(formatEther(n)),got=Number(formatEther(out)),fair=buy?given/price:given*price
  return {side,amount:String(amount).trim(),in:String(n),out:String(out),outText:formatEther(out),lossPct:Math.max(0,(1-got/fair)*100),at:new Date(now()).toISOString()}
 }
 async function holdings(owner){
  if(!token)fail(409,'The token is not live yet')
  const [b,a,p]=await chain([read(token,ERC,'balanceOf',[owner]),read(token,ERC,'allowance',[owner,PERMIT2]),read(PERMIT2,PERMIT,'allowance',[owner,token,UNIVERSAL_ROUTER])])
  const spend=open(PERMIT,'allowance',p),balance=open(ERC,'balanceOf',b)[0]
  return {balance:String(balance),balanceText:formatEther(balance),toPermit2:String(open(ERC,'allowance',a)[0]),toRouter:String(spend.amount),toRouterUntil:Number(spend.expiration)}
 }
 const book=token?createLedger({token,rpcs,launch:identity,ask,now,log}):null
 return {state,quote,holdings,live:!!token,address:token,ledger:()=>book?book.view():{ready:false},burn:tx=>book?.burn(tx)||[],warm:()=>book?.refresh()}
}
