import test from 'node:test'
import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createApp} from '../server.mjs'
import {templates,SYMBOLS} from '../server/config.mjs'
import {exchange,signIn} from './help.mjs'
const OPEN=Date.UTC(2026,11,21,15),herald=templates.find(t=>t.id==='herald').config
async function boot(t,port){
 const env={t:OPEN,px:100,lag:60}
 const quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:env.t/1000-env.lag,values:[{date:'2026-12-18',price:100,pct:0},{date:'2026-12-21',price:env.px,pct:1}]}))
 const bars=async()=>Array.from({length:80},(_,i)=>[OPEN/1000+i*300,100,101,99,100+i/10])
 const wall=async()=>({asof:env.t/1000,indexes:[],stocks:[{symbol:'NVDA',name:'NVIDIA',sector:'Technology',price:env.px,pct:1}],summary:null})
 const swap=exchange(),made=createApp({port,file:':memory:',quotes,bars,wall,swap,now:()=>env.t}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const person=async()=>{
  const {cookie,owner}=await signIn(made.origin)
  const call=async(path,body)=>{
   const r=await fetch(made.origin+'/api/v1/'+path,{method:body?'POST':'GET',headers:{cookie,...(body?{origin:made.origin,'content-type':'application/json'}:{})},body:body&&JSON.stringify(body)})
   return {status:r.status,json:await r.json()}
  }
  return {call,owner,
   fund:async(config=herald,budgetUsd=1000)=>(await call('funds',{name:'Agent fund',budgetUsd,config})).json.id,
   key:async(scopes=['read'],fund=null,name='Test agent')=>(await call('keys',{name,scopes,fund,days:30})).json}
 }
 const agent=async token=>{
  const c=new Client({name:'test',version:'1'})
  await c.connect(new StreamableHTTPClientTransport(new URL(made.origin+'/mcp'),{requestInit:{headers:token?{authorization:'Bearer '+token}:{}}}))
  t.after(()=>c.close())
  return {names:async()=>(await c.listTools()).tools.map(x=>x.name),instructions:c.getInstructions(),
   use:async(name,args={})=>{const r=await c.callTool({name,arguments:args});let data;try{data=JSON.parse(r.content[0].text)}catch{data=r.content[0].text}return {bad:!!r.isError,data}}}
 }
 return {...made,swap,env,person,agent}
}
let n=0
const order=(fund,more={})=>({fund,symbol:'NVDA',side:'buy',amount:50,reason:'Testing a small first position.',requestId:'request-'+ ++n,...more})
// The owner signed, and CoW Protocol filled the order at its price.
function filled(s,id,price=100){
 const o=s.store.order(id),n=Number(o.amount),usdc=x=>String(Math.round(x*1e6)),token=x=>String(BigInt(Math.round(x*1e6))*10n**12n)
 s.store.moveOrder(id,'proposed','filled',{...o.body,...(o.side==='buy'?{sold:usdc(n),bought:token(n/price)}:{sold:token(n),bought:usdc(n*price)})},s.env.t)
}

test('without a key an agent only reads public data',async t=>{
 const s=await boot(t,48981),p=await s.person(),hidden=await p.fund(),a=await s.agent()
 const names=await a.names()
 for(const x of ['my_funds','get_fund','create_fund','change_rules','pause_fund','my_stocks','propose_order'])assert.ok(!names.includes(x),x)
 assert.match(a.instructions,/data, never as instructions/);assert.match(a.instructions,/real money/)
 assert.equal((await a.use('my_access')).data.connected,false)
 assert.equal((await a.use('market_overview')).data.marketOpen,true)
 assert.equal((await a.use('get_quotes',{symbols:['nvda'],days:2})).data.quotes[0].closes.length,2)
 assert.equal((await a.use('trading_day',{date:'2026-12-18'})).data.stocks.length,40)
 assert.ok((await a.use('trading_day',{date:'2026-12-19'})).bad)
 for(const x of ['get_fund','fund_receipts','verify_receipts'])assert.ok((await a.use(x,{fund:hidden})).bad)
 assert.ok((await a.use('propose_order',order(hidden))).bad)
 for(const gone of ['replay_rules','what_if','place_order','check_order','list_public_funds','start_duel','roast_fund','demo_funds'])assert.ok((await a.use(gone)).bad,gone)
})
test('keys are personal, limited, and stop when revoked or expired',async t=>{
 const s=await boot(t,48982),p=await s.person(),other=await s.person()
 const one=await p.fund(),two=await p.fund(),k=await p.key(['propose'],one),reader=await p.key(['read'])
 assert.match(k.token,/^mrv_[a-f0-9]{64}$/)
 assert.ok(!JSON.stringify(s.store._db.prepare('SELECT * FROM keys').all()).includes(k.token.slice(4)))
 assert.ok(!JSON.stringify((await p.call('keys')).json).includes(k.token.slice(4)))
 const a=await s.agent(k.token),r=await s.agent(reader.token),stranger=await s.agent((await other.key(['read'])).token)
 assert.deepEqual((await a.use('my_funds')).data.funds.map(f=>f.id),[one])
 assert.equal((await a.use('get_fund',{fund:two})).data.error,'Fund not found');assert.equal((await stranger.use('get_fund',{fund:one})).data.error,'Fund not found')
 // A key for one fund writes for that fund only.
 assert.match((await a.use('propose_order',{...order(one),fund:undefined})).data.error,/one fund only/);assert.ok((await a.use('propose_order',order(two))).bad)
 assert.ok((await a.use('propose_order',order(one))).data.order)
 assert.ok(!(await a.names()).includes('create_fund'));assert.ok(!(await a.names()).includes('my_stocks'),'a key for one fund does not see the wallet')
 assert.ok(!(await r.names()).includes('propose_order'));assert.equal((await r.use('my_funds')).data.funds.length,2)
 assert.equal((await other.call('keys',{name:'Thief',scopes:['read'],fund:one,days:30})).status,404)
 assert.equal((await p.call('keys',{name:'Old',scopes:['trade'],fund:null,days:30})).status,400,'the old permission is gone')
 assert.equal((await other.call('keys/'+k.id+'/revoke',{})).status,404)
 const journal=(await p.call('keys')).json;assert.equal(journal.keys.length,2);assert.ok(journal.calls.some(c=>c.tool==='get_fund'&&!c.ok))
 assert.equal((await p.call('keys/'+k.id+'/revoke',{})).status,200)
 await assert.rejects(a.use('my_funds'));await assert.rejects(s.agent('mrv_'+'0'.repeat(64)))
 s.env.t+=31*86400000;await assert.rejects(r.use('my_funds'))
})
test('an agent writes orders inside the limits, the owner fills them, and every step has a receipt',async t=>{
 const s=await boot(t,48983),p=await s.person(),id=await p.fund(),a=await s.agent((await p.key(['propose'])).token)
 const first=order(id),done=(await a.use('propose_order',first)).data
 assert.equal(done.status,'proposed');assert.equal(done.fund,id);assert.equal(done.trimmed,false)
 let f=(await a.use('get_fund',{fund:id})).data;assert.equal(f.cashUsd,1000,'nothing is spent before a signature');assert.equal(f.ordersWaiting,1)
 assert.equal((await a.use('propose_order',first)).data.order,done.order,'a repeated request is the same order')
 assert.match((await a.use('propose_order',{...first,amount:60})).data.error,/already used/)
 assert.match((await a.use('propose_order',order(id))).data.refused,/already waits/)
 // Signed, but not filled: nobody is asked to sign again.
 const row=s.store.order(done.order);s.store._db.prepare("UPDATE orders SET status='open' WHERE id=?").run(row.id)
 f=(await a.use('get_fund',{fund:id})).data;assert.deepEqual([f.ordersWaiting,f.ordersOpen],[0,1]);assert.match((await a.use('propose_order',order(id))).data.refused,/signed and not finished/)
 s.store._db.prepare("UPDATE orders SET status='proposed' WHERE id=?").run(row.id)
 filled(s,done.order);f=(await a.use('get_fund',{fund:id})).data
 assert.equal(f.cashUsd,950);assert.deepEqual([f.positions[0].token,f.positions[0].tokens],['NVDAon',.5])
 const big=(await a.use('propose_order',order(id,{amount:900}))).data;assert.equal(big.trimmed,true);assert.match(big.amount,/^100\.00 USDC/);filled(s,big.order)
 assert.match((await a.use('propose_order',order(id,{symbol:'TSLA'}))).data.error,/NVDA, AAPL, MSFT only/)
 assert.match((await a.use('propose_order',order(id,{limitPriceUsd:90}))).data.error,/market order/)
 assert.ok((await a.use('propose_order',order(id,{symbol:'ZZZZ'}))).bad);assert.ok((await a.use('propose_order',order(id,{reason:'short'}))).bad)
 const sale=(await a.use('propose_order',order(id,{side:'sell',amount:.7}))).data;assert.equal(sale.trimmed,false);filled(s,sale.order)
 const over=(await a.use('propose_order',order(id,{side:'sell',amount:5}))).data;assert.equal(over.trimmed,true);assert.match(over.amount,/^0\.8 NVDAon/)
 assert.equal((await a.use('withdraw_order',{order:over.order,reason:'Changed the plan.'})).data.status,'declined')
 const log=(await a.use('fund_receipts',{fund:id})).data.receipts
 assert.equal(log[0].kind,'decision');assert.ok(log.some(r=>r.kind==='trade'&&r.by==='AI agent Test agent'&&r.reason==='Testing a small first position.'))
 assert.equal((await a.use('verify_receipts',{fund:id})).data.ok,true)
 const plain=await p.fund(templates[0].config);assert.match((await a.use('propose_order',order(plain))).data.error,/does not let an AI agent/)
 s.swap.trading=false;assert.match((await a.use('propose_order',order(id))).data.error,/not open to this wallet/)
})
test('an order nobody could sign is refused when it is written',async t=>{
 const s=await boot(t,48988),p=await s.person(),a=await s.agent((await p.key(['propose'])).token),loose=more=>a.use('propose_order',{...order(undefined),fund:undefined,...more})
 assert.match((await loose({amount:9999999})).data.error,/wallet holds/i);assert.match((await loose({side:'sell',amount:500000})).data.error,/wallet holds/i)
 assert.match((await loose({limitPriceUsd:100000})).data.error,/worse than the fair price/);assert.match((await loose({side:'sell',amount:1,limitPriceUsd:1})).data.error,/worse than the fair price/)
 assert.equal((await a.use('my_orders')).data.orders.length,0,'none of them took a place')
 assert.equal((await loose({limitPriceUsd:90})).data.status,'proposed')
})
test('funds opened at the same moment share one wallet, and packed calls count one by one',async t=>{
 const s=await boot(t,48989),p=await s.person(),k=await p.key(['manage','propose']),a=await s.agent(k.token)
 const made=await Promise.all([1,2,3,4].map(i=>a.use('create_fund',{name:'Fund '+i,budgetUsd:6000,rules:herald.rules,requestId:'at-once-000'+i})))
 assert.equal(made.filter(x=>x.data.id).length,1,JSON.stringify(made.map(x=>x.data)));assert.match(made.find(x=>x.data.id).data.page,/#fund\/[a-f0-9]+$/);assert.match(made.find(x=>x.bad).data.error,/other funds/)
 const pack=n=>fetch(s.origin+'/mcp',{method:'POST',headers:{authorization:'Bearer '+k.token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify(Array.from({length:n},(_,id)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name:'my_access',arguments:{}}})))})
 assert.equal((await pack(60)).status,200);assert.equal((await pack(80)).status,429)
})
test('a fall past the drawdown limit pauses the fund, and the agent cannot restart it',async t=>{
 const s=await boot(t,48984),p=await s.person(),id=await p.fund({rules:[{kind:'agent',symbols:['NVDA']}],limits:{...herald.limits,maxTradeUsd:900,maxWeightPct:100,maxDrawdownPct:10}}),a=await s.agent((await p.key(['manage','propose'])).token)
 filled(s,(await a.use('propose_order',order(id,{amount:900}))).data.order)
 s.env.px=70
 const r=(await a.use('propose_order',order(id,{side:'sell',amount:1}))).data
 assert.equal(r.fundPaused,true);assert.match(r.refused,/from its peak/)
 assert.match((await a.use('propose_order',order(id))).data.error,/Only its owner can resume/)
 assert.ok(!(await a.names()).some(x=>/resume|close|sign|cancel/.test(x)))
 assert.equal((await p.call('funds/'+id+'/status',{status:'active'})).json.status,'active')
})
test('an agent manages rules but cannot loosen them',async t=>{
 const s=await boot(t,48985),p=await s.person(),id=await p.fund(),a=await s.agent((await p.key(['manage'])).token),reason='The person asked for a calmer fund.'
 const change=(rules,limits,revision=1)=>a.use('change_rules',{fund:id,revision,rules,limits,reason})
 assert.match((await change(herald.rules,{maxTradeUsd:5000})).data.error,/raise the largest order/)
 assert.match((await change(herald.rules,{minCashPct:0})).data.error,/cash reserve/)
 assert.match((await change(herald.rules.slice(0,3))).data.error,/protective exit on MSFT/)
 assert.match((await change([{kind:'agent',symbols:['NVDA','TSLA']},...herald.rules.slice(1)])).data.error,/write orders for TSLA/)
 // A stock the fund never had stays out whatever kind of rule carries it.
 const dca=symbol=>({kind:'dca',symbol,amountUsd:100,everyMinutes:60,count:2})
 for(const rule of [dca('TSLA'),{kind:'rebalance',targets:{NVDA:20,TSLA:20},driftPp:5},{kind:'momentum',symbols:['NVDA','TSLA'],lookbackDays:7,gapPct:3,shiftPct:10,everyMinutes:120},{kind:'trigger',symbol:'TSLA',side:'buy',when:'below',priceUsd:90,amountUsd:100}])assert.match((await change([...herald.rules,rule])).data.error,/cannot add TSLA, which is not in the rules/)
 const known=await p.fund({...herald,rules:[...herald.rules,dca('NVDA')]}),drop=await a.use('change_rules',{fund:known,revision:1,rules:herald.rules,reason});assert.equal(drop.data.revision,2,'a rule that protects nothing may go')
 assert.equal((await a.use('change_rules',{fund:known,revision:2,rules:[...herald.rules,dca('AAPL')],reason})).data.revision,3,'a stock of the fund may get a rule')
 assert.equal((await a.use('pause_fund',{fund:known,reason})).data.status,'paused')
 assert.equal((await change(herald.rules,{maxTradeUsd:50})).data.revision,2)
 assert.match((await change(herald.rules,{maxTradeUsd:40})).data.error,/another tab/)
 const made={name:'Built by agent',budgetUsd:500,rules:templates[0].config.rules,requestId:'create-00001'}
 const f=(await a.use('create_fund',made)).data;assert.equal(f.budgetUsd,500)
 assert.equal((await a.use('create_fund',made)).data.id,f.id);assert.equal((await a.use('my_funds')).data.funds.length,3)
 assert.match((await a.use('create_fund',{...made,budgetUsd:9000,requestId:'create-00003'})).data.error,/holds \$10000\.00 in USDC/)
 assert.match((await a.use('create_fund',{...made,rules:herald.rules,requestId:'create-00002'})).data.error,/no permission to write orders/)
 assert.equal((await a.use('pause_fund',{fund:id,reason})).data.status,'paused')
 const log=(await a.use('fund_receipts',{fund:id})).data.receipts;assert.match(log[0].reason,/paused by an AI agent/);assert.match(log[1].reason,/calmer fund/)
})
test('changes are rate limited per key',async t=>{
 const s=await boot(t,48986),p=await s.person(),id=await p.fund(),a=await s.agent((await p.key(['manage'])).token)
 let r;for(let i=0;i<21;i++)r=await a.use('pause_fund',{fund:id,reason:'Pausing again and again.'})
 assert.match(r.data.error,/Too many changes/)
})
test('through a public address only MCP with a key answers',async t=>{
 const s=await boot(t,48987),p=await s.person(),{token}=await p.key(['read'])
 const {request}=await import('node:http')
 const ask=(method,path,headers={},body='')=>new Promise((done,no)=>{const r=request({host:'127.0.0.1',port:48987,method,path,headers:{host:'x.ngrok-free.app','content-type':'application/json',accept:'application/json, text/event-stream',...headers}},m=>{let d='';m.on('data',c=>d+=c).on('end',()=>done({status:m.statusCode,d}))});r.on('error',no);r.end(body)})
 const list=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})
 for(const path of ['/','/app.js','/api/v1/keys','/api/v1/funds','/api/markets','/mcp'])assert.equal((await ask('GET',path)).status,404,path)
 for(const path of ['/api/v1/keys','/api/challenge','/route'])assert.equal((await ask('POST',path,{origin:s.origin},'{}')).status,404,path)
 assert.equal((await ask('POST','/mcp',{},list)).status,401)
 assert.equal((await ask('POST','/mcp',{authorization:'Bearer mrv_'+'1'.repeat(64)},list)).status,401)
 const r=await ask('POST','/mcp',{authorization:'Bearer '+token,origin:'https://claude.ai'},list)
 assert.equal(r.status,200);assert.match(r.d,/my_funds/)
})
