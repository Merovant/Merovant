// Names, reasons, notes, answers and error texts are other people's words. No renderer may let them become markup.
import test from 'node:test'
import assert from 'node:assert/strict'
import {browser,settle,harm,BAD} from './browser-help.mjs'
const ME='0x1111111111111111111111111111111111111111',ID='0123456789abcdef'
const clean=p=>assert.deepEqual(harm(p.writes),[])
const signedIn=p=>p.run(`user={address:'${ME}',list:['NVDA',${JSON.stringify(BAD)}]}`)
const shown=(p,...words)=>{const all=p.writes.join('\n');for(const w of words)assert.ok(all.includes(w),'not drawn: '+w)}

test('the helper that looks for harm does find it',()=>{
 assert.ok(harm([`<p>${BAD}</p>`]).length);assert.ok(harm([`<input value="${BAD}">`]).length);assert.ok(harm([`<button onclick="f('');pwn();//')">x</button>`]).length)
})
test('escaping covers quotes, angle brackets and direction overrides',()=>{
 const p=browser(),out=p.run(`esc(${JSON.stringify(BAD)})`)
 assert.doesNotMatch(out,/[<>"'\u202a-\u202e\u2066-\u2069]/);assert.equal(p.run(`esc('שלום & co')`),'שלום &#38; co')
})
test('orders, the review and the portfolio',async()=>{
 const order=status=>({id:BAD,by:BAD,reason:BAD,symbol:BAD,token:BAD,unit:BAD,side:'buy',amount:'10',status,why:BAD,fund:BAD,fundName:BAD,tx:BAD,limitPriceUsd:null,days:BAD,created:Date.now(),updated:Date.now(),until:Date.now(),sold:1,bought:2,cancelIdea:{by:BAD,why:BAD}})
 const p=browser();signedIn(p)
 p.window.orders=['proposed','open','filled','declined','failed'].map(order)
 p.window.held={usdc:BAD,eth:1,totalUsd:5,stocks:[{symbol:BAD,token:BAD,amount:2,priceUsd:BAD,valueUsd:3,exact:'2'}]}
 p.run('real.orders=orders;real.holdings=held;realDesk(false)')
 shown(p,'Stocks','Finished orders');clean(p)
 p.run('real.holdings=null;real.holdingsError=orders[0].why;realDesk(false)');clean(p)
 const q={symbol:'NVDA',side:'buy',pay:{amount:10},get:{amount:1,exact:'1000000000000000000',unit:BAD},pool:{priceUsd:BAD,venues:[BAD]},fair:{priceUsd:BAD},note:BAD,verdict:BAD,signable:true,at:new Date().toISOString()}
 p.window.q=q;p.window.o={...order('proposed'),symbol:'NVDA'}
 p.run(`tokenDesk.info={trading:true,access:{rule:'attest'},tokens:[]}`);await p.run('reviewOrder(o,q)');await settle()
 shown(p,'At least','wrote this order');clean(p)
 p.answers['/api/v1/tokens/quote']=()=>new Response(JSON.stringify({error:BAD}),{status:409})
 await p.run('reviewOrder(o,null)');await p.run('reviewOrder(orders[0],null)');await settle();clean(p)
})
test('the quote card and the trade form',async()=>{
 const p=browser()
 p.window.q={side:'buy',token:BAD,get:{amount:1,unit:BAD},sharesPerToken:BAD,lossPct:2,stock:{priceUsd:BAD,at:Date.now()},fair:{priceUsd:BAD,basis:'issuer',at:Date.now()},pool:{priceUsd:BAD,venues:[BAD]},compared:{priceUsd:BAD},via:'kyber',gasUsd:BAD,note:BAD,verdict:BAD,late:true,at:new Date().toISOString()}
 p.writes.push(p.run('quoteCard(q)'));clean(p)
 p.run(`tokenDesk.info={trading:true,access:{rule:'closed',why:${JSON.stringify(BAD)}},tokens:[{symbol:'NVDA',address:${JSON.stringify(BAD)}}]};location.hash='#trade/NVDA';tokenDesk.amount.buy=${JSON.stringify(BAD)};ticket()`)
 await settle(5);p.stop();shown(p,'live prices');clean(p)
})
const fund={id:ID,name:BAD,status:'active',revision:BAD,value:100,budget:5000,returnPct:1,cash:100,trades:BAD,lastTrade:Date.now(),assets:['NVDA'],kinds:['agent'],
 positions:[{symbol:BAD,tokens:1,value:100,cost:90}],config:{rules:[{kind:'agent',symbols:[BAD]},{kind:'dca',symbol:BAD,amountUsd:BAD,everyMinutes:60,count:BAD},{kind:'rebalance',targets:{[BAD]:BAD},driftPp:BAD},{kind:'trigger',side:'buy',symbol:BAD,when:BAD,priceUsd:BAD,amountUsd:BAD}],limits:{maxTradeUsd:BAD,maxWeightPct:BAD,minCashPct:BAD,maxTradesPerDay:BAD,maxDrawdownPct:BAD}}}
const receipts=['trade','order','manager','decision'].map((kind,i)=>({at:Date.now(),kind,side:'buy',symbol:BAD,micro:1,price:100,cents:100,agent:BAD,reason:BAD,hash:BAD,seq:BAD}))
test('funds: the list, the fund page, Explore and Build',async()=>{
 const p=browser({answers:{'/api/session':()=>({address:ME,list:[]}),'/api/v1/mine':[fund,{...fund,id:'f'.repeat(16)}],'/api/v1/funds/0123456789abcdef':fund,['/api/v1/funds/0123456789abcdef/nav']:[[Date.now()-1000,90]],['/api/v1/funds/0123456789abcdef/receipts']:receipts,
  '/api/v1/templates':{templates:[{name:BAD,about:BAD,config:{rules:[{kind:'dca',symbol:'NVDA',amountUsd:BAD,everyMinutes:5,count:1}],limits:{}}}]},'/api/v1/desk':{orders:[]}}})
 signedIn(p)
 await p.run('controlView()');await p.run(`fundPage('${ID}')`);await p.run('liveList()');await p.run('buildView()');await settle()
 p.run('confirmClose()');shown(p,'Receipts','Verify chain','Also yours','What happens next','Rules');clean(p)
 p.answers['/api/v1/mine']=()=>new Response(JSON.stringify({error:BAD}),{status:500});await p.run('controlView()');clean(p)
})
test('agent keys and what the agents did',async()=>{
 const p=browser({answers:{'/api/v1/keys':{publicUrl:BAD,calls:[{at:Date.now(),name:BAD,tool:BAD,note:BAD,ok:false},{at:Date.now(),name:BAD,tool:BAD,note:BAD,ok:true}],keys:[{id:BAD,name:BAD,scopes:['read'],fund:BAD,used:Date.now(),until:Date.now()}]},'/api/v1/mine':[{id:BAD,name:BAD,status:'active'}]}})
 signedIn(p);p.window.location.hash='#mcp';p.run('leaveStage=()=>{}')
 p.run(`createTerminal=()=>({root:new El(),greet(){},refresh(){}})`)
 await p.run('agentsView()');await settle()
 p.run(`freshKey={name:${JSON.stringify(BAD)},token:${JSON.stringify(BAD)}};client='Claude web and phone';connectBox()`)
 shown(p,'Revoke','Refused','Key for');clean(p)
})
test('the profile, the wallet window and the wallet list',()=>{
 const p=browser();p.run(`user={address:${JSON.stringify(BAD)},list:['NVDA',${JSON.stringify(BAD)}]}`)
 p.run('profile();login()');shown(p,'Watchlist','Your wallet');clean(p)
 p.run(`user={list:[]};providers.set({request(){}},{name:${JSON.stringify(BAD)},icon:'',rdns:'x'});login()`);clean(p)
})
test('the market wall, the home figures and the radar',async()=>{
 const t=Math.floor(Date.now()/1000),stock={symbol:BAD,name:BAD,sector:BAD,price:BAD,pct:1,week:1,month:1,volume:5,line:[1,2],yearPos:BAD,time:t,cached:false}
 const day=new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'})
 const wall={asof:t,total:BAD,stocks:[stock,{...stock,symbol:'NVDA',pct:-1}],indexes:[{symbol:BAD,name:BAD,price:BAD,pct:1,change:1,line:[1,2],time:t,cached:true}],
  summary:{day,dollars:5e9,counted:BAD,up:BAD,down:BAD,flat:BAD,average:1,shares:5,nearHigh:BAD,nearLow:BAD,gainers:[BAD],losers:['NVDA'],active:[BAD],sectors:[{name:BAD,count:BAD,pct:1}]}}
 const p=browser({answers:{'/api/v1/wall':wall,'/api/v1/tokens/radar':{tokens:[{symbol:'NVDA',priceUsd:BAD,fairUsd:BAD,lossPct:1,ageMinutes:BAD}],withoutFairPrice:[]}}})
 await settle();p.run('chooseToken("NVDA");drawTokens()');shown(p,'Furthest moves','leader of the day','Measured');clean(p)
})
test('share prices of an unknown shape are not drawn',async()=>{
 const rows=n=>Array.from({length:39},()=>({symbol:BAD,time:1,values:[{date:BAD,price:1,pct:1}]}))
 const p=browser({answers:{'/api/markets':rows}});await p.run('refresh()');await settle();clean(p)
 assert.ok(p.run('quotes.every(q=>q.cached)'))
})
const everything=n=>[n.textContent,...(n.kids||[]).flatMap(k=>typeof k==='string'?[]:everything(k))].join(' ')
const links=p=>p.created.filter(e=>e.tagName==='A').map(a=>String(a.href))
test('the console writes answers as text only, and follows no script link',async()=>{
 const tool={name:BAD,description:BAD,inputSchema:{properties:{[BAD]:{type:BAD,description:BAD}}}}
 const results={start_here:{about:BAD,access:{connected:true,name:BAD,permissions:{[BAD]:1},never:[BAD]},market:{note:BAD},funds:[{id:ID,name:BAD,status:BAD}],nextSteps:[{do:BAD,tool:BAD}],skill:'javascript:pwn()'},
  get_fund:{id:ID,name:BAD,status:BAD,agentMayOrder:[BAD],positions:[{token:BAD,tokens:1}],config:{rules:[{kind:BAD,x:BAD}],limits:{[BAD]:BAD}}},
  fund_receipts:{fund:ID,receipts:[{seq:1,at:0,by:BAD,kind:BAD,reason:BAD,hash:BAD}]}}
 const p=browser({answers:{'/mcp':m=>m.method.startsWith('notifications')?new Response(''):{result:m.method==='initialize'?{serverInfo:{name:BAD,title:BAD,version:BAD}}:m.method==='tools/list'?{tools:[...Object.keys(results).map(name=>({name})),tool]}:results[m.params.name]?{content:[{text:JSON.stringify(results[m.params.name])}]}:{isError:true,content:[{text:JSON.stringify({error:BAD})}]}}}})
 p.run('term=createTerminal();term.greet()');await settle()
 const before=p.writes.length
 for(const c of ['start','fund '+ID,'receipts '+ID,'market','tools',BAD,'quote '+BAD])await p.run(`term.run(${JSON.stringify(c)})`)
 await settle()
 assert.equal(p.writes.length,before,'the console must not write markup');assert.ok(everything(p.run('term.root')).includes('<img src=x'))
 assert.ok(links(p).every(h=>!/^\s*javascript:/i.test(h)),links(p).join())
})
test('the chat writes what the model says as text only',async()=>{
 const events=[{type:'start',chat:'c1',left:3},{type:'tool',title:BAD},{type:'text',text:'**'+BAD+'** [go](javascript:pwn())\n'+BAD},{type:'order',id:BAD},{type:'error',error:BAD}]
 const p=browser({answers:{'/api/v1/chat':()=>new Response(events.map(e=>JSON.stringify(e)+'\n').join(''))}});signedIn(p)
 p.run(`chat=createChat({on:true,model:${JSON.stringify(BAD)},perDay:5,left:5})`);await settle()
 const before=p.writes.length
 await p.run('chat.send("hi")');await settle()
 assert.equal(p.writes.length,before,'the chat must not write markup');assert.ok(everything(p.run('chat.root')).includes('<img src=x'))
 assert.ok(links(p).length&&links(p).every(h=>h==='#portfolio'),links(p).join())
})
