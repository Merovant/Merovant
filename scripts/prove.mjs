// Asks a running server, Ethereum and CoW Protocol the same questions and compares the answers. Writes a report anyone can repeat.
// Run: node scripts/prove.mjs https://merovant.sbs [report.md]   Without an address it checks this computer. It buys, signs and sends nothing.
import {writeFileSync} from 'node:fs'
import {Contract,JsonRpcProvider,Network,TypedDataEncoder,Wallet} from 'ethers'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {domain} from '../server/cow.mjs'
import {SETTLEMENT,RELAYER} from '../server/tokens.mjs'
import {PUBLIC_RPC} from '../server/swap.mjs'
const site=(process.argv[2]||'http://127.0.0.1:'+(process.env.PORT||48163)).replace(/\/$/,''),file=process.argv[3]
const need=(ok,why)=>{if(!ok)throw Error(why)},wait=ms=>new Promise(r=>setTimeout(r,ms)),usd=n=>'$'+n.toFixed(2)
const get=async(url,options)=>{const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(new URL(url).host+' answered '+r.status);return r}
const post=(path,body,cookie='')=>fetch(site+path,{method:'POST',signal:AbortSignal.timeout(20000),headers:{origin:site,cookie,'content-type':'application/json'},body:JSON.stringify(body)})
// The first public node that answers.
async function chain(read){
 let last
 for(const url of PUBLIC_RPC){
  const node=new JsonRpcProvider(url,Network.from(1),{staticNetwork:true,batchMaxCount:1})
  try{return await Promise.race([read(node),wait(9000).then(()=>{throw Error('no answer')})])}catch(e){last=e}finally{node.destroy()}
 }
 throw Error('No Ethereum node answered: '+(last?.shortMessage||last?.message))
}
const agent=new Client({name:'prove',version:'1'})
const use=async(name,args={})=>{const r=await agent.callTool({name,arguments:args});if(r.isError)throw Error(name+': '+r.content[0].text.slice(0,160));return JSON.parse(r.content[0].text)}
let tokens,quote
const checks=[
 ['The site opens and the server is healthy',async()=>{
  need((await (await get(site+'/')).text()).includes('Merovant'),'unexpected page')
  const h=await (await get(site+'/healthz')).json();need(h.ok&&h.rules!=='late','not healthy: '+JSON.stringify(h));return 'Rule check '+h.rules
 }],
 ['An AI client connects without a key and gets reading tools only',async()=>{
  await agent.connect(new StreamableHTTPClientTransport(new URL(site+'/mcp')))
  const list=(await agent.listTools()).tools,names=list.map(t=>t.name)
  need(list.length>=10&&list.every(t=>t.annotations?.readOnlyHint===true),'a tool that changes something is offered')
  need(!names.includes('propose_order')&&!names.includes('my_stocks'),'order tools are offered without a key')
  return 'Version '+agent.getServerVersion().version+', '+names.length+' tools'
 }],
 ['The market answers for all 40 stocks',async()=>{const m=await use('trading_day');need(m.stocks.length===40,m.stocks.length+' stocks');return '40 stocks, session of '+m.day}],
 ['The token contract on Ethereum is the one the site names',async()=>{
  tokens=(await (await get(site+'/api/v1/tokens')).json()).tokens
  const t=tokens.find(x=>x.symbol==='NVDA'),[name,digits]=await chain(async n=>{const c=new Contract(t.address,['function symbol() view returns(string)','function decimals() view returns(uint8)'],n);return Promise.all([c.symbol(),c.decimals()])})
  need(name==='NVDAon'&&Number(digits)===18,'the contract says '+name);return tokens.length+' tokens listed. '+t.address+' calls itself '+name
 }],
 ['A token price arrives with a fair price and a verdict',async()=>{
  quote=(await use('token_quote',{symbol:'NVDA',side:'buy',amount:100})).quote
  need(quote.get.amount>0&&quote.pool.priceUsd>0&&['ok','warn','stop'].includes(quote.verdict),'incomplete quote')
  return '100 USDC buys '+quote.get.amount.toFixed(5)+' NVDAon at '+usd(quote.pool.priceUsd)+(quote.fair?', fair '+usd(quote.fair.priceUsd):'')+', verdict '+quote.verdict
 }],
 ['CoW Protocol, asked directly, names nearly the same price',async()=>{
  need(quote&&tokens,'there was no quote to compare')
  const r=await (await get('https://api.cow.fi/mainnet/api/v1/quote',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sellToken:'0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',buyToken:tokens.find(x=>x.symbol==='NVDA').address,from:'0x0000000000000000000000000000000000000001',kind:'sell',sellAmountBeforeFee:'100000000',signingScheme:'eip712'})})).json()
  const direct=100/(Number(r.quote.buyAmount)/1e18),gap=Math.abs(direct/quote.pool.priceUsd-1)*100
  need(gap<3,'the prices are '+gap.toFixed(2)+'% apart');return usd(direct)+' there, '+usd(quote.pool.priceUsd)+' here, '+gap.toFixed(2)+'% apart'
 }],
 ['The text a wallet signs is the one the CoW contract expects',async()=>{
  const [separator,relayer]=await chain(async n=>{const c=new Contract(SETTLEMENT,['function domainSeparator() view returns(bytes32)','function vaultRelayer() view returns(address)'],n);return Promise.all([c.domainSeparator(),c.vaultRelayer()])})
  need(separator===TypedDataEncoder.hashDomain(domain()),'the signing domain differs');need(relayer.toLowerCase()===RELAYER.toLowerCase(),'the spender differs')
  return 'Signing domain and spender match '+SETTLEMENT
 }],
 ['A wallet signs in, and its signature works only once',async()=>{
  const w=Wallet.createRandom(),asked=await post('/api/challenge',{address:w.address,chain:1}),{nonce,message}=await asked.json(),first=asked.headers.getSetCookie()[0].split(';')[0],signature=await w.signMessage(message)
  const done=await post('/api/verify',{nonce,signature},first);need(done.ok,'sign-in answered '+done.status)
  const cookie=done.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
  need((await post('/api/verify',{nonce,signature},first)).status===401,'the same signature worked twice')
  need((await (await get(site+'/api/v1/mine',{headers:{cookie}})).json()).length===0,'a new wallet sees funds')
  await post('/api/logout',{},cookie);return 'With a throwaway wallet that holds nothing'
 }],
 ['Nobody without a wallet can start a fund, and a wrong agent key is refused',async()=>{
  need((await post('/api/v1/funds',{})).status===401,'a stranger got through')
  const r=await fetch(site+'/mcp',{method:'POST',signal:AbortSignal.timeout(20000),headers:{authorization:'Bearer mrv_'+'0'.repeat(64),accept:'application/json, text/event-stream','content-type':'application/json'},body:'{"jsonrpc":"2.0","id":1,"method":"tools/list"}'})
  need(r.status===401,'a wrong key got '+r.status);return 'Both answered 401'
 }]
]
const rows=[]
for(const [name,run] of checks){
 let error,note
 // A busy service is not a broken one: two tries.
 for(let i=0;i<2;i++){if(i)await wait(4000);try{note=await run();error=null;break}catch(e){error=e}}
 rows.push([error?'❌':'✅',name,error?error.message:note]);console.log((error?'FAILED ':'ok     ')+name+': '+(error?error.message:note))
 if(error)process.exitCode=1
}
await agent.close().catch(()=>{})
if(file)writeFileSync(file,`# Live check of ${site}\n\n${new Date().toISOString().replace('T',' ').slice(0,16)} UTC. ${rows.filter(r=>r[0]==='✅').length} of ${rows.length} checks passed. Nothing was bought, signed for a trade or sent.\n\n| | Check | Answer |\n|---|---|---|\n${rows.map(r=>'| '+r.map(x=>String(x).replaceAll('|','/').replace(/\s+/g,' ')).join(' | ')+' |').join('\n')}\n`)
