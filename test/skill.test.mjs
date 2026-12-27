import test from 'node:test'
import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createApp} from '../server.mjs'
import {SKILL,SKILL_ZIP} from '../server/skill.mjs'
import {exchange,signIn} from './help.mjs'
import {Rule,SYMBOLS,templates} from '../server/config.mjs'
const OPEN=Date.UTC(2026,11,21,15),config=id=>templates.find(t=>t.id===id).config
async function boot(t,port){
 const env={t:OPEN}
 const quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:env.t/1000-60,values:[{date:'2026-12-18',price:100,pct:0},{date:'2026-12-21',price:101,pct:1}]}))
 const made=createApp({port,file:':memory:',quotes,bars:async()=>[],wall:async()=>({asof:env.t/1000,indexes:[],stocks:[],summary:null}),swap:exchange(),now:()=>env.t}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const {cookie}=await signIn(made.origin)
 const call=async(path,body)=>(await fetch(made.origin+'/api/v1/'+path,{method:'POST',headers:{cookie,origin:made.origin,'content-type':'application/json'},body:JSON.stringify(body)})).json()
 const agent=async(scopes,fund=null)=>{
  const token=scopes&&(await call('keys',{name:'Test agent',scopes,fund,days:7})).token,c=new Client({name:'test',version:'1'})
  await c.connect(new StreamableHTTPClientTransport(new URL(made.origin+'/mcp'),{requestInit:{headers:token?{authorization:'Bearer '+token}:{}}}))
  t.after(()=>c.close())
  return Object.assign(c,{start:async()=>JSON.parse((await c.callTool({name:'start_here',arguments:{}})).content[0].text)})
 }
 return {...made,env,agent,keys:async()=>(await fetch(made.origin+'/api/v1/keys',{headers:{cookie}})).json(),fund:async id=>(await call('funds',{name:'Skill fund',budgetUsd:1000,config:config(id)})).id,status:(id,status)=>call('funds/'+id+'/status',{status})}
}
const tools=s=>s.nextSteps.map(x=>x.tool).filter(Boolean)

test('start_here fits its answer to the key, the funds and the market',async t=>{
 const s=await boot(t,48961),visitor=await (await s.agent()).start()
 assert.equal(visitor.access.connected,false);assert.equal(visitor.funds,null);assert.equal(visitor.market.open,true);assert.equal(visitor.realMoney,true)
 assert.match(JSON.stringify(visitor.nextSteps),/#mcp/)
 const manager=await s.agent(['manage']),empty=await manager.start()
 assert.deepEqual(empty.funds,[]);assert.ok(tools(empty).includes('fund_rules'))
 assert.match(JSON.stringify((await (await s.agent(['read'])).start()).nextSteps),/#build/)
 const plain=await s.fund('spire'),open=await s.fund('herald'),writer=await s.agent(['propose'])
 const ready=await writer.start(),price=ready.nextSteps.find(x=>x.tool==='token_quote')
 assert.equal(price.args.symbol,'NVDA');assert.deepEqual(ready.funds.find(f=>f.id===open).agentMayOrder,['NVDA','AAPL','MSFT'])
 assert.ok(!tools(await manager.start()).includes('token_quote'),'no permission to write orders, no such step')
 await writer.callTool({name:'propose_order',arguments:{fund:open,symbol:'NVDA',side:'buy',amount:20,reason:'A small first position.',requestId:'start-00001'}})
 const waits=await writer.start();assert.ok(tools(waits).includes('my_orders'));assert.equal(waits.orders.waitingForSignature,4,'three from the rules, one from the agent')
 const bound=await (await s.agent(['propose'],plain)).start();assert.deepEqual(bound.funds.map(f=>f.id),[plain])
 s.env.t=Date.UTC(2026,11,20,15)
 const closed=await writer.start()
 assert.equal(closed.market.open,false);assert.match(closed.nextSteps.find(x=>x.tool==='token_quote').do,/closed/)
 await s.status(open,'paused')
 assert.match(JSON.stringify((await writer.start()).nextSteps),/only the owner can resume/)
 // Every step names a tool this key really has.
 for(const c of [manager,writer]){const names=(await c.listTools()).tools.map(x=>x.name);for(const x of tools(await c.start()))assert.ok(names.includes(x),x)}
})
test('the skill is served as text, resource and zip, and matches the server',async t=>{
 const s=await boot(t,48962),c=await s.agent(['manage','propose'])
 const md=await fetch(s.origin+'/skill/merovant/SKILL.md');assert.match(md.headers.get('content-type'),/text\/plain/);assert.equal(await md.text(),SKILL)
 assert.equal((await c.readResource({uri:'merovant://skill'})).contents[0].text,SKILL)
 const zip=Buffer.from(await (await fetch(s.origin+'/skill/merovant.zip')).arrayBuffer());assert.ok(zip.equals(SKILL_ZIP));assert.ok(zip.includes('merovant/SKILL.md'))
 const front=SKILL.match(/^---\nname: ([a-z0-9-]{1,64})\ndescription: ([^\n]+)\n---\n/)
 assert.equal(front[1],'merovant');assert.ok(front[2].length<=1024&&!/[<>]/.test(front[2]))
 const names=(await c.listTools()).tools.map(x=>x.name),used=[...SKILL.matchAll(/`([a-z]+_[a-z_]+)`/g)].map(m=>m[1])
 assert.ok(used.length>8);for(const x of used)assert.ok(names.includes(x),x+' is not a tool')
 const rules=JSON.parse(SKILL.match(/```json\n([\s\S]+?)```/)[1]);rules.forEach(r=>Rule.parse(r));assert.equal(rules.length,6)
})
test('prompts give ready first messages and reject hidden text',async t=>{
 const s=await boot(t,48963),c=await s.agent(),k=await s.agent(['propose'])
 assert.deepEqual((await c.listPrompts()).prompts.map(p=>p.name),['start','design_fund','before_i_buy','test_a_mix'])
 assert.deepEqual((await k.listPrompts()).prompts.map(p=>p.name).sort(),['before_i_buy','design_fund','morning','review_fund','review_stocks','start','test_a_mix'])
 assert.match((await c.getPrompt({name:'start'})).messages[0].content.text,/start_here/)
 assert.match((await c.getPrompt({name:'design_fund',arguments:{goal:'calm tech mix'}})).messages[0].content.text,/calm tech mix/)
 await assert.rejects(c.getPrompt({name:'design_fund',arguments:{goal:'line\nbreak'}}))
 await assert.rejects(k.getPrompt({name:'review_fund',arguments:{fund:'nope'}}))
})
test('the journal does not show a repeated request as a second order',async t=>{
 const s=await boot(t,48964),fund=await s.fund('herald'),c=await s.agent(['propose']),args={fund,symbol:'NVDA',side:'buy',amount:20,reason:'A small first position.',requestId:'journal-0001'}
 for(let i=0;i<2;i++)await c.callTool({name:'propose_order',arguments:args})
 const calls=(await s.keys()).calls;assert.equal(calls.length,2);assert.ok(calls.every(x=>x.ok))
 assert.equal(s.store.waiting(fund).length,1)
})
