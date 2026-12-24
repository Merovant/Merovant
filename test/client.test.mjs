// What an AI client sees when it connects: names, icons, schemas, search, market hours, and the pages around the MCP address.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createApp} from '../server.mjs'
import {SYMBOLS} from '../server/config.mjs'
import {marketClock,sessionOpen} from '../server/runner.mjs'
import {sayQuote} from '../server/mcp.mjs'
import {TOKENS} from '../server/tokens.mjs'
const OPEN=Date.UTC(2026,11,24,15)
const price={NVDA:101,AAPL:100.2,TSLA:99.9} // against a fair price of 100
const view=({symbol,side,amount})=>{
 if(symbol==='KO')throw Object.assign(Error('No pool can fill this amount right now'),{status:404})
 const p=price[symbol]||100,n=Number(amount),lossPct=+(side==='buy'?p-100:100-p).toFixed(2)
 return {symbol,side,token:symbol+'on',address:TOKENS[symbol],pay:{amount:n,unit:side==='buy'?'USDC':symbol+'on'},get:{amount:side==='buy'?n/p:n*p,unit:side==='buy'?symbol+'on':'USDC'},fair:{priceUsd:100},pool:{priceUsd:p,venues:['CoW Protocol']},lossPct,verdict:'ok',note:'Close to the fair price.',at:'a',expires:'b'}
}
async function boot(t,port,more={}){
 const quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:OPEN/1000-60,values:[{date:'2026-12-23',price:100,pct:0},{date:'2026-12-24',price:101,pct:1}]}))
 const asked=[],swap={quote:async q=>{asked.push(q.symbol);return view(q)},list:()=>({})}
 const made=createApp({port,file:':memory:',quotes,bars:async()=>[],wall:async()=>({asof:OPEN/1000,indexes:[],stocks:[{symbol:'NVDA',name:'NVIDIA',sector:'Technology',price:1,pct:1}],summary:null}),swap,now:()=>OPEN,...more}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 const c=new Client({name:'test',version:'1'});await c.connect(new StreamableHTTPClientTransport(new URL(made.origin+'/mcp')))
 t.after(()=>{c.close();server.closeAllConnections();server.close();made.store.close()})
 return {...made,c,asked,use:async(name,args={})=>{const r=await c.callTool({name,arguments:args});let data;try{data=JSON.parse(r.content[0].text)}catch{data=r.content[0].text}return {bad:!!r.isError,data,typed:r.structuredContent}}}
}
test('the server introduces itself, and every tool has a name for people',async t=>{
 const s=await boot(t,48951),me=s.c.getServerVersion()
 assert.equal(me.title,'Merovant');assert.equal(me.websiteUrl,s.origin);assert.ok(me.description)
 for(const i of me.icons){const r=await fetch(i.src);assert.equal(r.status,200,i.src);assert.ok(r.headers.get('content-type').startsWith(i.mimeType))}
 const {tools}=await s.c.listTools()
 for(const x of tools){assert.ok(x.title&&x.title!==x.name,x.name);assert.equal(x.annotations.title,x.title);assert.equal(x.annotations.destructiveHint,false);assert.equal(x.annotations.readOnlyHint,true,x.name+' works without a key, so it only reads')}
 assert.equal(new Set(tools.map(x=>x.title)).size,tools.length)
 assert.equal(tools.find(x=>x.name==='token_quote').annotations.openWorldHint,true);assert.equal(tools.find(x=>x.name==='find_stock').annotations.openWorldHint,false)
 for(const name of ['get_quotes','token_quote'])assert.equal(tools.find(x=>x.name===name).outputSchema.type,'object')
})
test('prices come as text and as checked data, and the two agree',async t=>{
 const s=await boot(t,48952)
 for(const [name,args] of [['get_quotes',{symbols:['NVDA'],days:2}],['token_quote',{symbol:'NVDA',amount:100}]]){const r=await s.use(name,args);assert.equal(r.bad,false);assert.deepEqual(r.typed,r.data)}
 const none=await s.use('token_quote',{symbol:'KO',amount:100});assert.equal(none.bad,true);assert.match(none.data.error,/No pool/)
 assert.equal((await s.use('get_quotes',{symbols:['NVDAon']})).data.quotes[0].symbol,'NVDA','the name of the token works too')
 assert.match((await s.use('get_quotes',{symbols:['APPLE']})).data,/find_stock/)
})
test('a quote in one sentence never turns better into worse',()=>{
 assert.equal(sayQuote(view({symbol:'NVDA',side:'buy',amount:'101'})),'101 USDC buys 1 NVDAon, $101.00 per token. Fair price $100.00, so this is 1.00% worse than fair.')
 assert.match(sayQuote(view({symbol:'NVDA',side:'sell',amount:'2'})),/^2 NVDAon sells for 202\.00 USDC, .* 1\.00% better than fair\.$/)
 assert.match(sayQuote(view({symbol:'IBM',side:'buy',amount:'5'})),/this is the same\.$/)
 assert.match(sayQuote({...view({symbol:'IBM',side:'buy',amount:'5'}),fair:null,lossPct:null}),/No fair price/)
})
test('stocks are found by company, ticker and token name',async t=>{
 const s=await boot(t,48953),find=async query=>(await s.use('find_stock',query===undefined?{}:{query})).data.stocks.map(x=>x.symbol)
 for(const [q,want] of [['apple','AAPL'],['Coca Cola','KO'],['mcdonalds','MCD'],['nvdaon','NVDA'],['v','V'],['google','GOOGL'],['facebook','META'],['jp morgan','JPM'],['Tesla Inc','TSLA']])assert.equal((await find(q))[0],want,q)
 assert.equal((await find()).length,40);assert.deepEqual(await find('zzzz'),[])
 const ms=(await s.use('find_stock',{query:'Morgan Stanley'})).data.stocks[0];assert.equal(ms.token,null)
 assert.equal((await s.use('find_stock',{query:'!!'})).bad,true)
})
test('comparing tokens: closest to fair first, one missing price does not spoil the rest',async t=>{
 const s=await boot(t,48954),r=await s.use('compare_tokens',{symbols:['NVDA','KO','AAPL','TSLA']})
 assert.deepEqual(r.data.tokens.map(x=>x.symbol),['TSLA','AAPL','NVDA','KO']);assert.match(r.data.tokens[3].error,/No pool/);assert.equal(r.data.canTrade,false)
 assert.deepEqual(s.asked,['NVDA','KO','AAPL','TSLA'])
 const more=await s.use('compare_tokens',{symbols:['NVDA','AAPL','TSLA']});assert.equal(more.data.tokens.filter(x=>/Too many/.test(x.error)).length,1,'each stock counts as a quote')
 assert.equal((await s.use('compare_tokens',{symbols:['NVDA']})).bad,true)
})
test('the market clock knows short days, holidays, weekends and summer time',()=>{
 const at=(...x)=>marketClock(Date.UTC(...x))
 assert.deepEqual(at(2026,11,24,15),{open:true,closesAt:'2026-12-24T18:00:00.000Z',note:'Open until 13:00 New York, a short day'})
 // Christmas on Friday: next is Monday.
 assert.deepEqual(at(2026,11,24,19),{open:false,opensAt:'2026-12-28T14:30:00.000Z',note:'Closed now. Opens Monday, December 28 at 9:30 New York'})
 assert.match(at(2026,11,25,15).note,/^No trading today\. Opens Monday, December 28/)
 assert.match(at(2026,11,24,8).note,/^Closed now\. Opens Thursday, December 24 at 9:30 New York and closes early, at 13:00$/)
 assert.equal(at(2026,6,1,12).opensAt,'2026-07-01T13:30:00.000Z');assert.equal(at(2026,6,1,15).closesAt,'2026-07-01T20:00:00.000Z')
 assert.equal(at(2027,2,13,15).opensAt,'2027-03-15T13:30:00.000Z','the clocks change that weekend')
 // It always agrees with the switch that decides about trades.
 for(let h=Date.UTC(2026,9,28);h<Date.UTC(2027,0,5);h+=1800000){const c=marketClock(h);assert.equal(c.open,sessionOpen(h));if(!c.open){const t=Date.parse(c.opensAt);assert.ok(t>h&&sessionOpen(t)&&!sessionOpen(t-60000),new Date(h).toISOString())}else assert.ok(!sessionOpen(Date.parse(c.closesAt))&&sessionOpen(Date.parse(c.closesAt)-60000))}
})
test('the MCP address in a browser leads to the page, and AI models get a text about the site',async t=>{
 const s=await boot(t,48955),get=(p,accept)=>fetch(s.origin+p,{redirect:'manual',headers:{accept}})
 const page=await get('/mcp','text/html');assert.equal(page.status,302);assert.equal(page.headers.get('location'),'/#mcp')
 const stream=await get('/mcp','text/event-stream');assert.equal(stream.status,405);assert.equal(stream.headers.get('allow'),'POST')
 const llms=await get('/llms.txt','*/*'),text=await llms.text();assert.match(llms.headers.get('content-type'),/text\/plain/);assert.ok(text.includes(s.origin+'/mcp'))
 for(const [,path] of text.matchAll(/\]\(http:\/\/[^/]+(\/[^)]*)\)/g))assert.equal((await get(path,'*/*')).status,200,path)
 assert.equal((await get('/favicon.ico','*/*')).status,200)
})
