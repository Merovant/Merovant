// A sale from the first word to the last token: an AI agent writes the purchase over MCP, a second person offers the same stock on the site,
// both sign in their own wallets, and the settlement contract of CoW Protocol swaps the tokens on a local copy of Ethereum.
// Run: npm ci, then cd proof && npm ci && npm run sale [report.md]   No real money moves, and nothing is sent to the real network.
import {writeFileSync} from 'node:fs'
import {Wallet} from 'ethers'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createApp} from '../server.mjs'
import {createSwap} from '../server/swap.mjs'
import {USDC,TOKENS,SETTLEMENT} from '../server/tokens.mjs'
import {copyOfEthereum,orderBook} from './chain.mjs'
const SYMBOL='NVDA',TOKEN=TOKENS[SYMBOL],PORT=48552,rows=[],quiet={log(){},warn(){},error:console.error}
const need=(ok,why)=>{if(!ok)throw Error(why)},wait=ms=>new Promise(r=>setTimeout(r,ms)),dollars=n=>(Number(n)/1e6).toFixed(2)+' USDC',shares=n=>(Number(n)/1e18).toFixed(6)+' '+SYMBOL+'on'
const step=async(name,run)=>{const note=await run();rows.push([name,note]);console.log('ok     '+name+': '+note)}
const chain=await copyOfEthereum(),book=await orderBook(chain)
const swap=createSwap({ask:book.ask,rpcs:[chain.url],trading:true}),{app,store,origin}=createApp({port:PORT,file:':memory:',swap,log:quiet}),server=app.listen(PORT,'127.0.0.1')
await new Promise(r=>server.once('listening',r))
// A person with a wallet and a browser session.
async function person(){
 const wallet=Wallet.createRandom().connect(chain.node),jar=new Map()
 const call=async(path,body)=>{
  const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{origin,cookie:[...jar].map(c=>c.join('=')).join('; '),'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})})
  for(const c of r.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');jar.set(k,v)}
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(j.error||path+' answered '+r.status),{status:r.status});return j
 }
 const {nonce,message}=await call('/api/challenge',{address:wallet.address,chain:1});await call('/api/verify',{nonce,signature:await wallet.signMessage(message)})
 // What the page does after "Continue in the wallet": the exact allowance, then the signature.
 const sign=async draft=>{
  if(draft.approve)await (await wallet.sendTransaction({to:draft.approve.to,data:draft.approve.data})).wait()
  const {EIP712Domain,...types}=draft.sign.types
  return wallet.signTypedData(draft.sign.domain,types,draft.sign.message)
 }
 return {wallet,call,sign,address:wallet.address,money:async()=>({usdc:await chain.held(USDC,wallet.address),token:await chain.held(TOKEN,wallet.address)})}
}
// The public price services ask callers to slow down now and then.
const patient=async run=>{for(let i=0;;i++)try{return await run()}catch(e){if(i>3||![429,503].includes(e.status))throw e;await wait(4000)}}
const quote=(who,side,amount)=>patient(()=>who.call('/api/v1/tokens/quote',{symbol:SYMBOL,side,amount}))
const agent=new Client({name:'buyer-agent',version:'1'})
let failed
try{
 const buyer=await person(),seller=await person(),stranger=await person()
 for(const p of [buyer,seller])await chain.giveEth(p.address,10n**17n)
 await chain.give(USDC,buyer.address,1000_000000n);await chain.give(TOKEN,seller.address,2n*10n**18n)
 const before=[await buyer.money(),await seller.money()]
 let idea,buy,sell,price,receipt
 // The first look at 39 tokens is slow on a fresh copy, so it starts now.
 const warm=buyer.call('/api/v1/desk/holdings').catch(()=>{})
 await step('Two people sign in with their own wallets',async()=>`Copy of Ethereum at block ${chain.block}. The buyer holds ${dollars(before[0].usdc)}, the seller ${shares(before[1].token)}`)
 await step('The agent of the buyer writes an order over MCP',async()=>{
  const {token}=await buyer.call('/api/v1/keys',{name:'Buyer agent',scopes:['read','propose'],fund:null,days:7})
  await agent.connect(new StreamableHTTPClientTransport(new URL(origin+'/mcp'),{requestInit:{headers:{authorization:'Bearer '+token}}}))
  const use=async(name,args)=>{const r=await agent.callTool({name,arguments:args}),j=JSON.parse(r.content[0].text);if(r.isError)throw Object.assign(Error(j.error),{status:429});return j}
  const q=await patient(()=>use('token_quote',{symbol:SYMBOL,side:'buy',amount:100}));price=q.quote.fair.priceUsd
  idea=await use('propose_order',{symbol:SYMBOL,side:'buy',amount:100,reason:'The token trades close to its fair price.',requestId:'sale-proof-1'})
  need(idea.status==='proposed'&&!book.orders.size,'the order did not wait');return `${idea.side} ${idea.token} for ${idea.amount}. Status: ${idea.status}. Nothing was sent`
 })
 await step('Nobody else can touch that order',async()=>{
  const e=await stranger.call('/api/v1/desk/prepare',{id:idea.order,accepted:'1',eligible:true}).catch(e=>e);need(e.status===404,'a stranger reached it');return 'A stranger gets 404'
 })
 await step('The buyer checks the price, allows the exact amount and signs',async()=>{
  const q=await quote(buyer,'buy','100'),draft=await patient(()=>buyer.call('/api/v1/desk/prepare',{id:idea.order,accepted:q.get.exact,slippage:200,eligible:true}))
  need(draft.approve,'no allowance was asked for')
  const signature=await buyer.sign(draft),wrong=await buyer.call('/api/v1/desk/sign',{id:draft.id,signature:await stranger.wallet.signMessage('x')}).catch(e=>e)
  need(wrong.status===400,'a foreign signature passed');need(await chain.allowed(USDC,buyer.address)===100_000000n,'the allowance is not exact')
  buy=await buyer.call('/api/v1/desk/sign',{id:draft.id,signature});need(buy.status==='open',buy.status);return 'Allowance 100.00 USDC, not a cent more. A signature of another wallet was refused. Status: open'
 })
 await step('The seller offers the same stock on the site and signs',async()=>{
  const amount=(100/price).toFixed(6),q=await quote(seller,'sell',amount),draft=await patient(()=>seller.call('/api/v1/desk/prepare',{symbol:SYMBOL,side:'sell',amount,limitPriceUsd:null,days:null,accepted:q.get.exact,slippage:200,eligible:true}))
  sell=await seller.call('/api/v1/desk/sign',{id:draft.id,signature:await seller.sign(draft)});need(sell.status==='open',sell.status);return `sell ${amount} ${SYMBOL}on for at least ${sell.atLeast.toFixed(2)} USDC. Status: open`
 })
 const a=book.open('buy'),b=book.open('sell')
 await step('The contract refuses to cheat either side',async()=>{
  const cheap=await book.refusal(a,b,{token:BigInt(b.order.sellAmount)/2n}),thief=await book.refusal(a,b,{change:{receiver:stranger.address}})
  need(/limit price/.test(cheap||''),'half the tokens for the same money: '+cheap);need(thief,'a changed receiver passed')
  return `Half the tokens for the same money: "${cheap}". With another receiver the signature is no longer that of the buyer: "${thief}"`
 })
 await step('The contract swaps the tokens',async()=>{
  receipt=await book.settle(a,b);need(receipt.status===1,'the settlement failed')
  const again=await book.refusal(a,b);need(/filled/.test(again||''),'the same orders passed twice: '+again)
  return `One transaction to ${SETTLEMENT}. Sent a second time: "${again}"`
 })
 await step('Both wallets hold exactly what was signed',async()=>{
  const [x,y]=[await buyer.money(),await seller.money()],usdc=100_000000n,token=BigInt(b.order.sellAmount)
  need(x.usdc===before[0].usdc-usdc&&x.token===token&&y.usdc===usdc&&y.token===before[1].token-token,'the balances do not add up');need(token>=BigInt(a.order.buyAmount),'less than the signed minimum')
  return `Buyer: ${dollars(x.usdc)} and ${shares(x.token)}. Seller: ${dollars(y.usdc)} and ${shares(y.token)}. The server and the solver kept nothing`
 })
 await warm
 await step('The site and the agent report the sale',async()=>{
  const x=await buyer.call('/api/v1/desk/orders/'+buy.id),y=await seller.call('/api/v1/desk/orders/'+sell.id);need(x.status==='filled'&&y.status==='filled'&&x.tx===receipt.hash,'the site does not know about it')
  const seen=JSON.parse((await agent.callTool({name:'my_orders',arguments:{}})).content[0].text).orders[0],hold=await patient(()=>buyer.call('/api/v1/desk/holdings'));need(seen.status==='filled'&&hold.stocks[0]?.symbol===SYMBOL,'the agent does not know about it')
  return `Status: filled, bought ${x.bought.toFixed(6)} ${x.token}. The portfolio shows ${hold.stocks[0].token}`
 })
}catch(e){failed=e;rows.push([e.message,'failed']);console.log('FAILED '+e.message);process.exitCode=1}
finally{await agent.close().catch(()=>{});server.closeAllConnections();server.close();store.close();chain.stop()}
if(process.argv[2])writeFileSync(process.argv[2],`# A sale on a copy of Ethereum\n\n${new Date().toISOString().replace('T',' ').slice(0,16)} UTC. ${failed?'It failed.':rows.length+' of '+rows.length+' steps passed.'} The contracts and prices are the real ones, the money is not, and nothing reached the real network.\n\n| | Step | What happened |\n|---|---|---|\n${rows.map(([n,x],i)=>`| ${failed&&i===rows.length-1?'❌':'✅'} | ${n} | ${x} |`).join('\n')}\n`)
process.exit()
