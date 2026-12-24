import test from 'node:test'
import assert from 'node:assert/strict'
import {createApp} from '../server.mjs'
import {SYMBOLS} from '../server/config.mjs'
import {chatSettings,costOf} from '../server/chat.mjs'
import {exchange,signIn,model,says,calls} from './help.mjs'
const OPEN=Date.UTC(2026,11,21,15),HEX='ab'.repeat(32)
let port=48860
// A site with a stand-in for Claude. Everything else, tools, rights and orders, is the real thing.
async function boot(t,script,settings={}){
 const env={t:OPEN},fake=await model(t,port++,script),logs=[],log={log(){},warn(){},error:(...a)=>logs.push(a.join(' '))}
 const quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:env.t/1000-60,values:[{date:'2026-12-18',price:100,pct:0},{date:'2026-12-21',price:100,pct:1}]}))
 const made=createApp({port:port++,file:':memory:',quotes,bars:async()=>[],wall:async()=>({asof:env.t/1000,indexes:[],stocks:[],summary:null}),swap:exchange(),now:()=>env.t,log,chat:{apiKey:'sk-test',baseURL:fake.url,...settings}})
 const server=made.app.listen(+new URL(made.origin).port,'127.0.0.1');await new Promise(r=>server.once('listening',r))
 t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const ask=async(headers,body)=>{
  const r=await fetch(made.origin+'/api/v1/chat',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)}),raw=await r.text()
  if(r.status!==200)return {status:r.status,error:raw.startsWith('{')?JSON.parse(raw).error:raw}
  const events=raw.trim().split('\n').map(l=>JSON.parse(l)),of=type=>events.filter(e=>e.type===type)
  return {status:200,events,chat:events[0].chat,text:of('text').map(e=>e.text).join(''),tools:of('tool').map(e=>e.name),order:of('order')[0]?.id,error:of('error')[0]?.error,end:of('end')[0]}
 }
 const person=async()=>{
  const {cookie,owner}=await signIn(made.origin),site={cookie,origin:made.origin}
  const api=async(path,body)=>(await fetch(made.origin+'/api/v1/'+path,{method:body?'POST':'GET',headers:{...site,'content-type':'application/json'},body:body&&JSON.stringify(body)})).json()
  return {owner,site,api,ask:body=>ask(site,body),key:async(scopes=['read'])=>{const k=await api('keys',{name:'Terminal',scopes,fund:null,days:30});return {ask:body=>ask({authorization:'Bearer '+k.token},body),id:k.id}}}
 }
 return {...made,env,fake,logs,ask,person}
}
test('the chat reads through the tools, writes an order, and only the signature is left to the person',async t=>{
 const s=await boot(t,[calls('propose_order',{symbol:'NVDA',side:'buy',amount:100,reason:'The person asked for it in the chat',requestId:'chat-0001'}),says('The order waits for your signature.'),says('It still waits.')]),p=await s.person()
 const a=await p.ask({text:'Buy Nvidia for 100 USDC'})
 assert.deepEqual([a.error,a.tools,a.text],[undefined,['propose_order'],'The order waits for your signature.'])
 const {orders}=await p.api('desk');assert.equal(orders.length,1);assert.equal(orders[0].id,a.order);assert.equal(orders[0].status,'proposed');assert.equal(orders[0].by,'Chat on the site')
 const {calls:journal,keys}=await p.api('keys');assert.equal(journal[0].tool,'propose_order');assert.equal(keys.length,0,'the key of the chat is not one the person holds')
 // The next message carries the whole conversation back unchanged, thinking included.
 const b=await p.ask({chat:a.chat,text:'And now?'});assert.equal(b.text,'It still waits.')
 const [first,second,third]=s.fake.seen.map(x=>x.body)
 assert.deepEqual(second.messages.slice(0,1),first.messages);assert.deepEqual(third.messages.slice(0,second.messages.length),second.messages)
 assert.equal(second.messages[1].content[0].signature,'sig-propose_order');assert.equal(third.messages.length,5);assert.equal(third.messages[4].content,'And now?')
 assert.equal(first.thread,undefined);assert.equal(first.fallbacks,'default');assert.match(s.fake.seen[0].headers['anthropic-beta'],/server-side-fallback-2026-07-01/)
 assert.deepEqual([first.model,first.stream,first.tool_choice,first.temperature],['claude-opus-5-6',true,undefined,undefined])
 assert.deepEqual(first.system,third.system);assert.deepEqual(first.tools,third.tools);assert.ok(!JSON.stringify(first.system).includes(p.owner))
 assert.ok(!first.tools.some(x=>/sign|resume|close_fund|transfer/.test(x.name)),'no tool signs or moves money')
})
test('in a terminal the chat has exactly the rights of the key',async t=>{
 const s=await boot(t,[calls('propose_order',{symbol:'NVDA',side:'buy',amount:100,reason:'The person asked for it in the chat',requestId:'chat-0001'}),says('This key may not write orders.'),says('Hello.')]),p=await s.person(),k=await p.key()
 const a=await k.ask({text:'Buy Nvidia for 100 USDC'})
 assert.equal(a.text,'This key may not write orders.');assert.equal((await p.api('desk')).orders.length,0)
 const names=s.fake.seen[0].body.tools.map(x=>x.name);assert.ok(names.includes('my_funds')&&!names.includes('propose_order')&&!names.includes('create_fund'))
 assert.equal((await p.ask({chat:a.chat,text:'Go on with more rights'})).status,404,'another way in does not inherit the chat')
 await p.api('keys/'+k.id+'/revoke',{});assert.equal((await k.ask({text:'Hi'})).status,401)
 const other=await s.person();assert.equal((await other.ask({chat:a.chat,text:'Hi'})).status,404);assert.equal(s.fake.seen.length,2)
})
test('strangers, foreign sites, secrets and nonsense never reach the model',async t=>{
 const s=await boot(t,[]),p=await s.person()
 assert.equal((await s.ask({origin:s.origin},{text:'Hi'})).status,401)
 assert.equal((await s.ask({cookie:p.site.cookie},{text:'Hi'})).status,403,'a cookie without the origin of the site')
 assert.equal((await s.ask({cookie:p.site.cookie,origin:'https://evil.example'},{text:'Hi'})).status,403)
 assert.equal((await s.ask({authorization:'Bearer mrv_'+HEX},{text:'Hi'})).status,401)
 for(const text of ['my key is 0x'+HEX,'mrv_'+HEX,HEX])assert.match((await p.ask({text})).error,/Never put keys/)
 for(const text of ['','  ','x'.repeat(2001),5,null])assert.equal((await p.ask({text})).status,400)
 assert.equal(s.fake.seen.length,0);assert.equal((await p.api('chat')).left,30)
})
test('the limits hold: messages per person, one answer at a time, dollars per day',async t=>{
 let free;const wait=new Promise(r=>free=r)
 const s=await boot(t,[async()=>{await wait;return says('One')},says('Two'),says('Three',{out:40000})],{dailyMessages:2,dailyUsd:.5}),p=await s.person(),q=await s.person()
 const one=p.ask({text:'First'});while(!s.fake.seen.length)await new Promise(r=>setTimeout(r,5))
 assert.equal((await p.ask({text:'Second at once'})).status,409);free();assert.equal((await one).end.left,1)
 assert.equal((await p.ask({text:'Second'})).end.left,0);assert.match((await p.ask({text:'Third'})).error,/your 2 messages/)
 assert.equal((await q.ask({text:'A long one'})).text,'Three');assert.match((await q.ask({text:'More'})).error,/limit for today/)
 assert.equal((await q.api('chat')).resting,true);assert.equal(s.fake.seen.length,3)
 s.env.t+=86400000;assert.equal((await p.api('chat')).left,2);assert.equal((await p.api('chat')).resting,false)
})
test('a failure is told in plain words, leaks nothing and does not spoil the chat',async t=>{
 const s=await boot(t,[says('Fine.'),{status:401},{cut:true},calls('propose_order',{symbol:'NVDA',side:'buy',amount:100,reason:'Cut off in the middle of it',requestId:'chat-0002'},{stop:'max_tokens'}),says('No.',{stop:'refusal'}),says('Good again.')]),p=await s.person()
 const a=await p.ask({text:'Hi'}),chat=a.chat,spent=()=>s.store.chatSpent('2026-12-21')
 assert.match((await p.ask({chat,text:'2'})).error,/not set up correctly/)
 const before=spent();assert.match((await p.ask({chat,text:'3'})).error,/lost its connection/);assert.ok(spent()-before>.15,'a broken answer counts in full')
 assert.match((await p.ask({chat,text:'4'})).error,/cut off/);assert.equal((await p.api('desk')).orders.length,0,'a cut call does not run')
 assert.match((await p.ask({chat,text:'5'})).error,/declined/)
 assert.equal((await p.ask({chat,text:'6'})).text,'Good again.');assert.deepEqual(s.fake.seen.at(-1).body.messages.map(m=>m.role),['user','assistant','user'])
 assert.ok(!s.logs.join().includes('sk-'),s.logs.join())
})
test('without a key the chat is off, and settings are read with care',async t=>{
 const s=await boot(t,[],{apiKey:''}),p=await s.person()
 assert.deepEqual(await p.api('chat'),{on:false});assert.equal((await p.ask({text:'Hi'})).status,503)
 assert.deepEqual(chatSettings({}),{apiKey:'',model:'claude-opus-5-6',dailyUsd:5,dailyMessages:30})
 assert.deepEqual(chatSettings({ANTHROPIC_API_KEY:' k ',CHAT_MODEL:'claude-haiku-5-5',CHAT_DAILY_USD:'abc',CHAT_DAILY_MESSAGES:'0'}),{apiKey:'k',model:'claude-haiku-5-5',dailyUsd:5,dailyMessages:30})
 assert.equal(costOf({model:'claude-opus-5-6',usage:{input_tokens:1e6,output_tokens:1e6}}),24)
 assert.equal(costOf({model:'claude-opus-4-8',usage:{input_tokens:5,iterations:[{type:'message',model:'claude-opus-5-6',input_tokens:1e6,output_tokens:0},{type:'fallback_message',model:'claude-opus-4-8',input_tokens:1e6,output_tokens:0}]}}),9)
 assert.equal(costOf({model:'something-new',usage:{input_tokens:1e6,output_tokens:0}}),10)
})
test('merovant chat talks in a terminal with the key of the person',async t=>{
 const {run}=await import('../cli/merovant.mjs')
 const s=await boot(t,[calls('propose_order',{symbol:'NVDA',side:'buy',amount:100,reason:'The person asked for it in the terminal',requestId:'chat-0009'}),says('Written. \u001b[2JSign it.'),says('Second answer.'),says('Once.')]),p=await s.person()
 const k=await p.api('keys',{name:'Terminal',scopes:['read','propose'],fund:null,days:30})
 const go=async(argv,lines,env={MEROVANT_KEY:k.token})=>{let out='';const code=await run(argv,{env:{...env,MEROVANT_URL:s.origin+'/mcp'},tty:true,color:false,out:x=>out+=x,err:x=>out+=x,ask:async q=>{out+=q;return lines.shift()??''}});return {code,out}}
 const a=await go(['chat'],['Buy Nvidia for 100 USDC','And?'])
 assert.equal(a.code,0);assert.match(a.out,/Claude Opus 5\.6[^]*· Write an order[^]*Written\. \[2JSign it\.\nAn order waits for your signature: http[^\n]*#portfolio[^]*Second answer\./);assert.ok(!a.out.includes('\u001b')&&!a.out.includes(k.token))
 assert.equal((await p.api('desk')).orders[0].by,'Terminal')
 const b=await go(['chat','Just','one'],[]);assert.equal(b.code,0);assert.match(b.out,/Once\./)
 assert.equal((await go(['chat','Hi'],[],{MEROVANT_KEY:'mrv_'+HEX})).code,1)
})
