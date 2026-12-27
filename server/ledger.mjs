// The ledger of the project's token: trades, burns and holders, read from the events on Robinhood Chain and kept in memory.
// Totals only grow by new blocks, so each look asks for what happened since the last one. No wallet address ever leaves this file.
import {id,AbiCoder,formatEther} from 'ethers'
export const POOLS='0x8366a39cc670b4001a1121b8f6a443a643e40951' // Uniswap v4 PoolManager on Robinhood Chain
export const TRANSFER=id('Transfer(address,address,uint256)'),SWAP=id('Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)')
const STEP=1000000,SAFE=20,KEEP=5000,EXACT=200,DAY=86400000,ZERO='0x'+'0'.repeat(40),DEAD='0x000000000000000000000000000000000000dead'
const coder=AbiCoder.defaultAbiCoder(),hex=n=>'0x'+n.toString(16),addr=t=>'0x'+t.slice(-40).toLowerCase(),num=n=>Number(formatEther(n)),two=n=>+n.toFixed(2)

export function createLedger({token,rpcs,launch,ask=fetch,now=Date.now,log=console,fresh=12000}){
 const held=new Map(),times=new Map(),trades=[],burns=[]
 let next=null,busy=null,last=-Infinity,value=null,rpcId=0,totals={trades:0,buys:0,sells:0,eth:0,burned:0,burns:0}
 async function rpc(calls){
  let error
  for(const url of rpcs)try{
   const body=calls.map(([method,params])=>({jsonrpc:'2.0',id:++rpcId,method,params}))
   const r=await ask(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)}),list=await r.json()
   if(!Array.isArray(list))throw Error(list?.error?.message||'HTTP '+r.status)
   return body.map(b=>{const x=list.find(x=>x.id===b.id);if(!x||x.error||x.result===undefined||x.result===null)throw Error(x?.error?.message||'Incomplete answer');return x.result})
  }catch(e){error=e}
  throw error
 }
 const stamp=async n=>{if(!times.has(n)){const [b]=await rpc([['eth_getBlockByNumber',[hex(n),false]]]);times.set(n,Number(b.timestamp)*1000)}return times.get(n)}
 // The last block before the launch, found by halving.
 async function before(t,top){
  let low=0,high=top
  while(high-low>1){const mid=Math.floor((low+high)/2);if(await stamp(mid)<t)low=mid;else high=mid}
  return low
 }
 // Known blocks give exact times. Between two of them the time is a straight line.
 function clock(){
  const known=[...times].sort((a,b)=>a[0]-b[0])
  return n=>{
   if(times.has(n))return times.get(n)
   let i=known.findIndex(([b])=>b>n);if(i<0)i=known.length-1;if(i<1)i=1
   const [a,ta]=known[i-1],[b,tb]=known[i];return Math.round(ta+(tb-ta)*(n-a)/(b-a))
  }
 }
 async function look(){
  const l=await launch(),[head]=await rpc([['eth_getBlockByNumber',['latest',false]]]),top=Number(head.number)-SAFE
  times.set(Number(head.number),Number(head.timestamp)*1000)
  if(next===null)next=await before(Date.parse(l.launchedAt)-60000,top)
  while(next<=top){
   const end=Math.min(top,next+STEP-1),range={fromBlock:hex(next),toBlock:hex(end)}
   const [moves,swaps]=await rpc([['eth_getLogs',[{address:token,topics:[TRANSFER],...range}]],['eth_getLogs',[{address:POOLS,topics:[SWAP,l.pool],...range}]]])
   for(const e of moves){
    const from=addr(e.topics[1]),to=addr(e.topics[2]),n=BigInt(e.data)
    held.set(from,(held.get(from)||0n)-n);held.set(to,(held.get(to)||0n)+n)
    if(n>0n&&from!==ZERO&&(to===ZERO||to===DEAD)){totals.burned+=num(n);totals.burns++;burns.push({kind:'burn',tokens:num(n),block:Number(e.blockNumber),order:Number(e.logIndex),tx:e.transactionHash})}
   }
   for(const e of swaps){
    // The hook of the pool moves its own fees through it. That is not somebody trading.
    if(addr(e.topics[2])===l.hook.toLowerCase())continue
    const [eth,tokens]=coder.decode(['int128','int128','uint160','uint128','int24','uint24'],e.data),buy=eth<0n,size=num(eth<0n?-eth:eth)
    totals.trades++;totals[buy?'buys':'sells']++;totals.eth+=size
    trades.push({kind:buy?'buy':'sell',eth:size,tokens:num(tokens<0n?-tokens:tokens),block:Number(e.blockNumber),order:Number(e.logIndex),tx:e.transactionHash})
   }
   next=end+1
  }
  if(trades.length>KEEP)trades.splice(0,trades.length-KEEP)
  if(burns.length>KEEP)burns.splice(0,burns.length-KEEP)
  const all=[...trades,...burns].sort((a,b)=>b.block-a.block||b.order-a.order),need=[...new Set(all.slice(0,EXACT).map(x=>x.block))].filter(b=>!times.has(b))
  for(let i=0;i<need.length;i+=50){const part=need.slice(i,i+50);(await rpc(part.map(b=>['eth_getBlockByNumber',[hex(b),false]]))).forEach((b,j)=>times.set(part[j],Number(b.timestamp)*1000))}
  const at=clock(),show=x=>({kind:x.kind,tokens:x.tokens,...(x.eth===undefined?{}:{eth:x.eth}),at:new Date(at(x.block)).toISOString(),tx:x.tx}),since=now()-DAY,today=trades.filter(x=>at(x.block)>=since)
  const apart=new Set([ZERO,DEAD,POOLS,l.hook.toLowerCase(),token.toLowerCase()]),wallets=[...held].filter(([a,n])=>!apart.has(a)&&n>=10n**18n).map(([,n])=>num(n)).sort((a,b)=>b-a)
  const pool=num(held.get(POOLS)||0n),sum=wallets.reduce((a,b)=>a+b,0),pct=n=>+(n/l.supply*100).toFixed(4)
  // Old times are only needed to draw a line between, so a few of them stay.
  if(times.size>2000){const keep=[...times].sort((a,b)=>a[0]-b[0]).filter((_,i,a)=>i%10===0||i>=a.length-500);times.clear();keep.forEach(([b,t])=>times.set(b,t))}
  value={ready:true,through:new Date(Number(head.timestamp)*1000).toISOString(),holders:wallets.length,topTenPct:pct(wallets.slice(0,10).reduce((a,b)=>a+b,0)),
   shares:{poolPct:pct(pool),walletsPct:pct(sum),burnedPct:pct(totals.burned)},
   trades:totals.trades,buys:totals.buys,sells:totals.sells,volumeEth:totals.eth,
   day:{trades:today.length,buys:today.filter(x=>x.kind==='buy').length,volumeEth:today.reduce((a,x)=>a+x.eth,0)},
   burns:{count:totals.burns,tokens:totals.burned,latest:burns.slice(-10).reverse().map(show)},latest:all.slice(0,30).map(show)}
  return value
 }
 // A look that fails halfway would count events twice, so everything starts over after one.
 function refresh(){
  if(busy)return busy
  if(now()-last<fresh)return Promise.resolve()
  last=now()
  return busy=look().catch(e=>{log.warn('token ledger',e.message);held.clear();times.clear();trades.length=burns.length=0;next=null;totals={trades:0,buys:0,sells:0,eth:0,burned:0,burns:0}}).finally(()=>{busy=null})
 }
 // Nobody waits: the last picture goes out at once, and a new one is on its way.
 return {refresh,burn:tx=>{const at=clock();return burns.filter(x=>x.tx.toLowerCase()===tx).map(x=>({tokens:x.tokens,at:new Date(at(x.block)).toISOString()}))},view(){refresh();return value?{...value,late:now()-Date.parse(value.through)>300000}:{ready:false}}}
}
