// The three tools of MCP 4.1: price by size, there and back, and the address check. Also what a quote is worth at the fair price.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createApp} from '../server.mjs'
import {SYMBOLS} from '../server/config.mjs'
import {TOKENS} from '../server/tokens.mjs'
const OPEN=Date.UTC(2026,11,24,15),MRVT='0xc8a35799AC1d97de0cDbd4712E465d77707d21E6'
const no=(status,message)=>{throw Object.assign(Error(message),{status})}
// NVDA is deep. BAC gets 1% dearer for every 100 USDC. KO has no buyers, IBM no fair price, GE no pool, and XOM fails for the smallest size.
function quote({symbol,side,amount}){
 const n=Number(amount),buy=side==='buy'
 if(symbol==='GE'||symbol==='KO'&&!buy||symbol==='XOM'&&n<50)no(404,'No pool can fill this amount right now')
 const off=symbol==='BAC'?(buy?n/100:50):symbol==='AAPL'?(buy?400:0):.1,p=100*(1+(buy?off:-off)/100),fair=symbol==='IBM'?null:{priceUsd:100}
 return {symbol,side,token:symbol+'on',address:TOKENS[symbol],pay:{amount:n,unit:buy?'USDC':symbol+'on'},get:{amount:buy?n/p:n*p,unit:buy?symbol+'on':'USDC'},fair,pool:{priceUsd:p,venues:['CoW Protocol']},lossPct:fair&&+off.toFixed(2),verdict:off>5?'stop':'ok',note:'n',at:'a',expires:'b'}
}
const live={address:MRVT,live:true,state:async()=>({priceEth:2e-9,capEth:2,raised:.3,feeBps:100,taxBps:300,at:'now'}),quote:async()=>no(500,'x'),holdings:async()=>no(500,'x')}
async function boot(t,port,more={}){
 let clock=OPEN;const asked=[],swap={quote:async q=>{asked.push(q);return quote(q)},list:()=>({})},quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:OPEN/1000-60,values:[{date:'2026-12-24',price:100,pct:0}]}))
 const made=createApp({port,file:':memory:',quotes,bars:async()=>[],wall:async()=>({asof:OPEN/1000,indexes:[],stocks:[],summary:null}),swap,coin:live,now:()=>clock,...more}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 const c=new Client({name:'test',version:'1'});await c.connect(new StreamableHTTPClientTransport(new URL(made.origin+'/mcp')))
 t.after(()=>{c.close();server.closeAllConnections();server.close();made.store.close()})
 return {c,asked,wait:s=>{clock+=s*1000},use:async(name,args={})=>{const r=await c.callTool({name,arguments:args});let data;try{data=JSON.parse(r.content[0].text)}catch{data=r.content[0].text}return {bad:!!r.isError,data}}}
}
test('price by size: sorted, no size asked twice, and the largest one close to fair',async t=>{
 const s=await boot(t,48871),r=(await s.use('price_by_size',{symbol:'BAC',amountsUsdc:[500,50,100,50]})).data
 assert.deepEqual(r.sizes.map(x=>[x.usdc,x.lossPct]),[[50,.5],[100,1],[500,5]]);assert.equal(s.asked.length,3)
 assert.equal(r.largestNearFairUsdc,100);assert.match(r.summary,/up to 100 USDC costs at most 1% more/);assert.equal(r.sizes[2].worthUsd,476.19)
 const none=(await s.use('price_by_size',{symbol:'BAC',amountsUsdc:[300,900]})).data;assert.equal(none.largestNearFairUsdc,null);assert.match(none.summary,/Even 300 USDC costs 3\.00% more/)
})
test('price by size never calls a size close when a smaller one or the fair price is missing',async t=>{
 const s=await boot(t,48872),gap=(await s.use('price_by_size',{symbol:'XOM',amountsUsdc:[25,100]})).data
 assert.equal(gap.largestNearFairUsdc,null);assert.match(gap.summary,/smallest size could not be compared/);assert.ok(gap.sizes[0].error)
 const blind=(await s.use('price_by_size',{symbol:'IBM'})).data;assert.equal(blind.largestNearFairUsdc,null);assert.match(blind.summary,/No fair price/);assert.equal(blind.sizes[0].worthUsd,null)
 s.wait(11);const dead=await s.use('price_by_size',{symbol:'GE'});assert.equal(dead.bad,true);assert.match(dead.data.error,/No pool/)
 assert.equal((await s.use('price_by_size',{symbol:'NVDA',amountsUsdc:[1,2,3,4,5,6]})).bad,true)
})
test('there and back: sells no more than it bought, and says when nobody buys',async t=>{
 const s=await boot(t,48873),r=(await s.use('round_trip',{symbol:'BAC',amountUsdc:100})).data,[buy,sell]=s.asked
 assert.equal(buy.side,'buy');assert.equal(sell.side,'sell');assert.ok(Number(sell.amount)<=100/101);assert.match(sell.amount,/^\d+\.\d{1,6}$/)
 assert.equal(r.returnsUsdc,49.5);assert.equal(r.lostUsdc,50.5);assert.equal(r.lostPct,50.5);assert.match(r.summary,/returns 49\.50 USDC, 50\.50 less than you paid/)
 const stuck=(await s.use('round_trip',{symbol:'KO'})).data;assert.equal(stuck.returnsUsdc,null);assert.match(stuck.summary,/nobody offers to buy/)
})
test('every size and both halves count: 6 quotes in ten seconds, 15 in a minute',async t=>{
 const s=await boot(t,48874)
 await s.use('price_by_size',{symbol:'NVDA'});const part=(await s.use('price_by_size',{symbol:'NVDA'})).data
 assert.equal(s.asked.length,6);assert.match(part.sizes[2].error,/Too many/);assert.equal(part.largestNearFairUsdc,100,'sizes that were not measured are never called close')
 s.wait(11);await s.use('price_by_size',{symbol:'NVDA'});await s.use('round_trip',{symbol:'NVDA'});assert.equal(s.asked.length,12)
 s.wait(11);await s.use('round_trip',{symbol:'NVDA'});const r=await s.use('round_trip',{symbol:'NVDA'})
 assert.equal(r.bad,true);assert.match(r.data.error,/Too many/);assert.equal(s.asked.length,15)
})
test('a quote far from fair says what the tokens are worth',async t=>{
 const s=await boot(t,48875),r=(await s.use('token_quote',{symbol:'AAPL',amount:100})).data
 assert.equal(r.worthUsd,20);assert.match(r.summary,/worth \$20\.00\.$/);assert.doesNotMatch((await s.use('token_quote',{symbol:'NVDA',amount:100})).data.summary,/worth/)
})
test('the MRVT address: the whole of it, nothing else',async t=>{
 const s=await boot(t,48876),ask=async address=>(await s.use('check_mrvt',address===undefined?{}:{address})).data
 assert.equal((await ask()).official,MRVT);assert.equal((await ask()).live.feePct,4)
 assert.equal((await ask(MRVT)).isOfficial,true);assert.equal((await ask(MRVT.toLowerCase())).isOfficial,true)
 const twin=MRVT.slice(0,20)+'0000'+MRVT.slice(24),fake=await ask(twin);assert.equal(fake.isOfficial,false);assert.match(fake.summary,/^No, .*0xc8a35799AC1d97de0cDbd4712E465d77707d21E6\.$/)
 for(const bad of ['0xc8a3…21e6','MRVT',MRVT+'0','']){const r=await ask(bad);assert.equal(r.isOfficial,false,bad);assert.match(r.summary,/not a full address/)}
})
test('the address check works without the chain, and is closed before a launch',async t=>{
 const s=await boot(t,48877,{coin:{...live,state:async()=>no(503,'silent')}}),r=(await s.use('check_mrvt',{address:MRVT})).data
 assert.equal(r.isOfficial,true);assert.equal(r.live,null)
 const off=await boot(t,48878,{coin:{address:null,state:async()=>({live:false})}});assert.equal((await off.use('check_mrvt')).bad,true)
})
