// What an agent meets when things go wrong, and what one visitor can take from the shared pool requests.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createApp} from '../server.mjs'
import {templates,SYMBOLS} from '../server/config.mjs'
import {poolShare} from '../server/api.mjs'
import {exchange,signIn} from './help.mjs'
const herald=templates.find(t=>t.id==='herald').config,quiet={log(){},warn(){},error(){}}
let port=49100
async function boot(t,more={}){
 const env={t:Date.UTC(2026,11,21,15),px:100,quoted:0,broken:false,mine:port++}
 const boom=()=>{if(env.broken)throw Error('boom in /secret/path.mjs')}
 const quotes=async()=>{boom();return SYMBOLS.map(symbol=>({symbol,cached:false,time:env.t/1000-60,values:[{date:'2026-12-18',price:100,pct:0},{date:'2026-12-21',price:env.px,pct:1}]}))}
 const view={symbol:'NVDA',side:'buy',token:'NVDAon',address:'0x0',pay:{amount:1,unit:'USDC'},get:{amount:1,unit:'NVDAon'},fair:{priceUsd:100},pool:{priceUsd:100,venues:['CoW Protocol']},lossPct:0,verdict:'ok',note:'Close.',at:'',expires:''}
 const swap=exchange({quote:async()=>{boom();env.quoted++;return view},fair:async()=>{boom();return {price:env.px,shares:1}},...more})
 const made=createApp({port:env.mine,file:':memory:',quotes,bars:async()=>[],wall:async()=>{boom();return {stocks:[]}},swap,now:()=>env.t,log:quiet}),server=made.app.listen(env.mine,'127.0.0.1')
 await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const person=async()=>{
  const {cookie,owner}=await signIn(made.origin)
  const call=async(path,body)=>{const r=await fetch(made.origin+'/api/v1/'+path,{method:body?'POST':'GET',headers:{cookie,...(body?{origin:made.origin,'content-type':'application/json'}:{})},body:body&&JSON.stringify(body)});return {status:r.status,json:await r.json()}}
  return {call,owner,fund:async(config=herald)=>(await call('funds',{name:'Agent fund',budgetUsd:1000,config})).json.id,key:async(scopes=['read','manage','propose'],fund=null,days=30)=>(await call('keys',{name:'Test agent',scopes,fund,days})).json}
 }
 const agent=async token=>{
  const c=new Client({name:'test',version:'1'})
  await c.connect(new StreamableHTTPClientTransport(new URL(made.origin+'/mcp'),{requestInit:{headers:token?{authorization:'Bearer '+token}:{}}}))
  t.after(()=>c.close())
  return {tools:async()=>(await c.listTools()).tools,use:async(name,args={})=>{const r=await c.callTool({name,arguments:args}),text=r.content[0].text;let data;try{data=JSON.parse(text)}catch{data=text}return {bad:!!r.isError,data,text}}}
 }
 return {...made,env,person,agent}
}
const idea=(requestId,more={})=>({symbol:'NVDA',side:'buy',amount:50,reason:'A small first position.',requestId,...more})

test('an expired key stops at once, for reading too',async t=>{
 const s=await boot(t),p=await s.person(),k=await p.key(['read'],null,7),a=await s.agent(k.token)
 assert.equal((await a.use('my_funds')).bad,false);s.env.t+=7*86400000
 await assert.rejects(a.use('my_funds'),/expired/);assert.equal((await p.call('keys')).json.keys.length,0)
})
test('a key for a fund that was closed can still read it, and writes nothing',async t=>{
 const s=await boot(t),p=await s.person(),id=await p.fund(),a=await s.agent((await p.key(['manage','propose'],id)).token)
 await p.call('funds/'+id+'/status',{status:'closed'})
 assert.equal((await a.use('get_fund',{fund:id})).data.status,'closed');assert.equal((await a.use('verify_receipts',{fund:id})).data.ok,true)
 const no=await a.use('propose_order',idea('closed-0001',{fund:id}));assert.equal(no.bad,true);assert.match(no.data.error,/closed/);assert.doesNotMatch(no.data.error,/resume/)
 for(const [tool,args] of [['pause_fund',{fund:id,reason:'Stop it for good.'}],['change_rules',{fund:id,revision:1,rules:herald.rules,limits:{maxTradeUsd:50},reason:'Smaller orders only.'}]])assert.match((await a.use(tool,args)).data.error,/closed/,tool)
 assert.equal((await a.use('my_orders')).data.orders.length,0)
})
test('a requestId belongs to one key, and an error does not use it up',async t=>{
 let held=0n
 const s=await boot(t,{allowance:async()=>({held,allowed:0n})}),p=await s.person(),one=await s.agent((await p.key()).token),two=await s.agent((await p.key()).token)
 assert.match((await one.use('propose_order',idea('retry-0001'))).data.error,/wallet holds/i)
 held=10n**10n
 const first=(await one.use('propose_order',idea('retry-0001'))).data;assert.equal(first.status,'proposed');assert.equal(first.repeated,undefined)
 assert.equal((await one.use('propose_order',idea('retry-0001'))).data.order,first.order)
 const other=(await two.use('propose_order',idea('retry-0001'))).data;assert.notEqual(other.order,first.order,'another key is another caller')
 assert.match((await one.use('create_fund',{name:'Same id',budgetUsd:100,rules:herald.rules,requestId:'retry-0001'})).data.error,/already used/)
})
test('every tool answers a failure with a sentence, never with internals',async t=>{
 const s=await boot(t),p=await s.person(),id=await p.fund(),a=await s.agent((await p.key()).token),names=(await a.tools()).map(x=>x.name)
 const bad={fund:'nope',order:'nope',watch:'nope',symbol:'ZZZZ',symbols:['ZZZZ'],date:'soon',hours:-1,limit:9999,requestId:'!',reason:'',side:'hold',amount:-5,priceUsd:-1,when:'never',name:'',budgetUsd:1,rules:[],revision:0,query:'\n',order_:1}
 const clean=r=>assert.doesNotMatch(r.text,/\n\s+at |secret|\.mjs/,r.text)
 for(const name of names){const r=await a.use(name,bad);clean(r)}
 s.env.broken=true
 const good={market_overview:{},get_quotes:{symbols:['NVDA']},token_quote:{symbol:'NVDA',amount:1},compare_tokens:{symbols:['NVDA','AAPL']},trading_day:{},get_fund:{fund:id},morning_brief:{},start_here:{},my_funds:{},watch_price:{symbol:'NVDA',when:'below',priceUsd:1}}
 for(const [name,args] of Object.entries(good)){const r=await a.use(name,args);clean(r)}
 assert.equal((await a.use('market_overview')).data.error,'Something went wrong on the server')
})
test('the rules page and the morning brief answer',async t=>{
 const s=await boot(t),p=await s.person(),id=await p.fund(),a=await s.agent((await p.key()).token)
 const rules=(await a.use('fund_rules')).data;assert.deepEqual(rules.templates.map(x=>x.id),templates.map(x=>x.id));for(const kind of ['rebalance','dca','trigger','momentum','exit','agent'])assert.ok(rules.rules[kind])
 await a.use('propose_order',idea('brief-0001',{fund:id}))
 const brief=(await a.use('morning_brief',{hours:48}));assert.equal(brief.bad,false,brief.text);assert.match(brief.text,/NVDA/)
})
test('an agent that sells a number of tokens sells that number',async t=>{
 const s=await boot(t),p=await s.person(),id=await p.fund({...herald,limits:{...herald.limits,maxTradeUsd:900,maxWeightPct:100}}),a=await s.agent((await p.key()).token)
 const bought=(await a.use('propose_order',idea('units-0001',{fund:id,amount:300}))).data.order
 s.store.moveOrder(bought,'proposed','filled',{sold:'300000000',bought:String(2n*10n**18n)},s.env.t)
 s.env.px=211.37
 const sale=(await a.use('propose_order',idea('units-0002',{fund:id,side:'sell',amount:.333333}))).data
 assert.match(sale.amount,/^0\.333333 NVDAon/,JSON.stringify(sale));assert.equal(sale.trimmed,false)
})
test('one owner with two keys gets one share of the pool requests, and the site counts the same address',async t=>{
 const s=await boot(t),p=await s.person(),one=await s.agent((await p.key()).token),two=await s.agent((await p.key()).token),anon=await s.agent()
 const ask=a=>a.use('token_quote',{symbol:'NVDA',amount:1})
 const site=async()=>(await fetch(s.origin+'/api/v1/tokens/quote',{method:'POST',headers:{origin:s.origin,'content-type':'application/json'},body:JSON.stringify({symbol:'NVDA',side:'buy',amount:'1'})})).status
 for(let i=0;i<3;i++){assert.equal((await ask(one)).bad,false);assert.equal((await ask(two)).bad,false)}
 assert.match((await ask(one)).data.error,/Too many token quotes/);assert.match((await ask(two)).data.error,/Too many/)
 assert.equal(await site(),200);assert.equal(await site(),200)
 assert.equal((await ask(anon)).bad,true,'eight from one address is all');assert.equal(await site(),429)
 s.env.t+=10000
 for(let i=0;i<3;i++){assert.equal(await site(),200);assert.equal((await ask(anon)).bad,false)}
 assert.equal(await site(),429,'without a key the site and MCP are one visitor')
})
test('a market order written without room for a pool request is not priced now, and is still written',async t=>{
 const s=await boot(t),p=await s.person(),a=await s.agent((await p.key()).token)
 for(let i=0;i<5;i++)assert.equal((await a.use('propose_order',idea('flood-000'+i,{amount:10+i}))).data.status,'proposed')
 assert.equal(s.env.quoted,5)
 for(const x of (await a.use('my_orders')).data.orders)await a.use('withdraw_order',{order:x.order,reason:'Making room again.'})
 for(let i=5;i<10;i++)assert.equal((await a.use('propose_order',idea('flood-000'+i,{amount:10+i}))).data.status,'proposed')
 assert.equal(s.env.quoted,6,'six in ten seconds, the rest wait for signing')
})
test('the share: by owner or address, and by address over all of them',()=>{
 let t=0;const share=poolShare(()=>t),n=(ip,owner)=>{let k=0;while(share(ip,owner))k++;return k}
 assert.equal(n('a'),6);assert.equal(n('a','x'),2,'the address has two left');assert.equal(n('b','y'),6);assert.equal(n('c','y'),0,'the owner is the same from anywhere');assert.equal(n('c','z'),6)
 t+=10000;assert.equal(n('a'),6)
})
