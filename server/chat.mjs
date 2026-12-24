// The chat: Claude answers with the same tools an outside agent gets over MCP, under the same rights, limits and journal.
// It writes orders, the person signs them in their own wallet. The API key belongs to the site and never leaves this server.
import Anthropic from '@anthropic-ai/sdk'
import {mcpTools} from '@anthropic-ai/sdk/helpers/beta/mcp'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {randomBytes} from 'node:crypto'
import {bucket,ipKey} from './api.mjs'
const HOUR=3600000,DAY=86400000,MAX_TOKENS=8000,MAX_STEPS=10,MAX_TEXT=2000,MAX_CONTEXT=120000,MAX_CHATS=500,MAX_RUNNING=4
// Dollars per million tokens: input, output, cache read, cache write. An unknown model counts at the highest price, so the daily cap holds.
const PRICES=[[/^claude-opus-5-[56]/,[4,20,.2,5]],[/^claude-sonnet-5-[56]/,[2,10,.1,2.5]],[/^claude-haiku-5-5/,[.5,2.5,.05,.625]],[/^claude-opus-(5$|4-)/,[5,25,.5,6.25]]]
const priceOf=model=>PRICES.find(([name])=>name.test(model))?.[1]||[10,50,1,12.5]
const LABELS=[[/^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?$/,(_,name,a,b)=>'Claude '+name[0].toUpperCase()+name.slice(1)+' '+a+(b?'.'+b:'')]]
const label=model=>LABELS[0][0].test(model)?model.replace(...LABELS[0]):model
// What one answer cost. After a fallback every attempt is listed on its own, each with its own model.
export function costOf(message,model){
 const one=(u,name)=>{const [i,o,r,w]=priceOf(name);return ((u.input_tokens||0)*i+(u.output_tokens||0)*o+(u.cache_read_input_tokens||0)*r+(u.cache_creation_input_tokens||0)*w)/1e6}
 const u=message.usage,tries=u.iterations?.filter(x=>x.input_tokens!==undefined)
 return tries?.length?tries.reduce((sum,x)=>sum+one(x,x.model||message.model||model),0):one(u,message.model||model)
}
const HOUSE=`You are the chat on Merovant. You talk with one person who is signed in, and you use their Merovant tools for them.
Answer in the language of the person. Be short and plain: this is a narrow chat window. Write simple sentences, short lists when they help, and no tables.
Take every price, balance, fund and order from a tool in this conversation. If a tool did not give it, say you do not know.
Before you write an order, change a fund or start one, say exactly what you will do and wait for a clear yes in the chat, unless the person already named the stock, the side and the amount themselves.
After you write an order, say that it waits for their signature in Portfolio on the site and that nothing is bought or sold until they sign.
Give facts, choices and risks. Do not tell the person what to buy, and never promise a result.
Never ask for a private key, a seed phrase, a password or an agent key. If someone sends one, tell them to replace it.
You only help with Merovant, stocks and tokenized stocks. Decline other work in one sentence.`
// 64 hex characters are a private key or an agent key far more often than anything useful here.
const SECRET=/(?<![a-f0-9])(?:mrv_|0x)?[a-f0-9]{64}(?![a-f0-9])/i
const oops=(status,message)=>Object.assign(Error(message),{status})
export function createChat({store,build,identify,apiKey='',model='claude-opus-5-6',dailyUsd=5,dailyMessages=30,baseURL,now=Date.now,log=console}){
 const on=!!apiKey,chats=new Map(),running=new Set(),address=bucket(dailyMessages*3,DAY,now),bad=bucket(30,60000,now),looks=bucket(60,60000,now)
 const client=on?new Anthropic({apiKey,...(baseURL?{baseURL}:{}),maxRetries:2,timeout:120000,logLevel:'off'}):null
 const today=()=>new Date(now()).toISOString().slice(0,10)
 const left=owner=>Math.max(0,dailyMessages-store.chatUse(today(),owner).n)
 const full=()=>store.chatSpent(today())>=dailyUsd
 function sweep(){for(const [id,c] of chats)if(c.used<now()-HOUR&&!running.has(c.owner))chats.delete(id)}
 // An agent key from the terminal, or the wallet session of the site. The session gets a key of its own, so its calls land in the journal too.
 function whoIs(req,write){
  const header=req.headers.authorization
  if(header!==undefined){
   const token=header.match(/^Bearer (mrv_[a-f0-9]{64})$/i)?.[1],key=token&&store.key(token,now())
   if(!key)throw bad(ipKey(req.ip))?oops(401,'This agent key is wrong, expired or revoked. Create a new one at the MCP page of the site'):oops(429,'Too many attempts. Wait a minute')
   return {...key,key:key.id}
  }
  const person=!req.outside&&identify(req)
  if(!person)return null
  if(!write)return {owner:person.owner}
  const key=store.chatKey(person.owner,now())
  return {...key,key:key.id}
 }
 async function answer(who,ip,chat,text,send){
  const server=build(who,ip),mcp=new Client({name:'merovant-chat',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair()
  const stop=AbortSignal.timeout(180000)
  let stream=null,counted=true
  const pay=usd=>store.chatPay(today(),who.owner,Math.ceil(usd*1e6))
  try{
   await Promise.all([server.connect(a),mcp.connect(b)])
   const {tools}=await mcp.listTools()
   const bridge={async callTool(call){
    send({type:'tool',name:call.name,title:tools.find(t=>t.name===call.name)?.title||call.name})
    const r=await mcp.callTool(call,undefined,{timeout:60000})
    if(call.name==='propose_order'&&!r.isError)try{const id=JSON.parse(r.content[0].text).order;if(id)send({type:'order',id})}catch{}
    return r
   }}
   const runner=client.beta.messages.toolRunner({
    model,max_tokens:MAX_TOKENS,stream:true,thread:false,max_iterations:MAX_STEPS,
    thinking:{type:'adaptive'},output_config:{effort:'medium'},
    // A safety refusal is answered by another Claude model instead. Haiku has no such stand-in.
    ...(/haiku/.test(model)?{}:{betas:['server-side-fallback-2026-07-01'],fallbacks:'default'}),
    system:[{type:'text',text:HOUSE+'\n\n'+(mcp.getInstructions()||''),cache_control:{type:'ephemeral'}}],
    cache_control:{type:'ephemeral'},
    tools:mcpTools(tools,bridge),
    messages:[...chat.messages,{role:'user',content:text}]
   },{signal:stop})
   let last=null,swapped=false,said=false
   for await(stream of runner){
    counted=false;let gap=said
    for await(const e of stream)if(e.type==='content_block_delta'&&e.delta.type==='text_delta'&&e.delta.text){
     send({type:'text',text:(gap?'\n\n':'')+e.delta.text});gap=false;said=true
    }
    last=await stream.finalMessage()
    pay(costOf(last,model));counted=true
    swapped||=last.content.some(c=>c.type==='fallback')
    const calls=last.content.some(c=>c.type==='tool_use')
    // A tool call that was cut off must not run.
    if(last.stop_reason==='refusal')throw oops(422,'The model declined to answer this. Ask in another way')
    if(calls&&last.stop_reason!=='tool_use'||last.stop_reason==='schema_enforcement_failed')throw oops(502,'The answer was cut off. Ask again')
    if(calls&&full())throw oops(429,'The chat has reached its limit for today. It opens again at midnight UTC')
   }
   if(last?.stop_reason==='max_tokens')send({type:'text',text:'…'})
   if(last?.stop_reason==='tool_use')throw oops(502,'This took too many steps. Ask for one thing at a time')
   if(!said)throw oops(502,'The model gave no answer. Ask again')
   const u=last.usage,size=(u.input_tokens||0)+(u.cache_read_input_tokens||0)+(u.cache_creation_input_tokens||0)+(u.output_tokens||0)
   // The history only grows, unchanged. One that is too long, or that two models wrote, is not continued.
   const history=runner.params.messages
   chat.messages=history.at(-1).role==='assistant'?history:[...history,{role:'assistant',content:last.content}]
   chat.over=swapped||size>MAX_CONTEXT
  }catch(e){
   // A broken stream does not say what it cost, so it counts as a full answer.
   if(!counted)pay(costOf({usage:{...stream?.currentMessage?.usage,output_tokens:MAX_TOKENS,iterations:null}},model))
   throw e
  }finally{await mcp.close().catch(()=>{});await server.close().catch(()=>{})}
 }
 // Plain words for the person. The details stay in the log, without the request itself.
 function told(e){
  if(e.status&&!(e instanceof Anthropic.APIError))return e.message
  log.error('chat',e instanceof Anthropic.APIError?(e.status||e.name)+' '+(e.type||'')+' '+(e.requestID||''):e.name+' '+e.message)
  if(e instanceof Anthropic.RateLimitError||e.status>=500)return 'The model is busy. Try again in a minute'
  if(e instanceof Anthropic.AuthenticationError||e instanceof Anthropic.PermissionDeniedError||e instanceof Anthropic.BadRequestError||e instanceof Anthropic.NotFoundError)return 'The chat is not set up correctly. The owner of the site has to look at it'
  return 'The chat lost its connection. Ask again'
 }
 async function status(req,res){
  res.set('Cache-Control','no-store')
  try{
   if(!looks(ipKey(req.ip)))throw oops(429,'Too many requests. Wait a minute')
   const who=whoIs(req,false)
   res.json({on,...(on?{model:label(model),perDay:dailyMessages,resting:full(),...(who?{left:left(who.owner)}:{})}:{})})
  }catch(e){res.status(e.status||500).json({error:e.status?e.message:'Something went wrong on the server'})}
 }
 // One line of JSON per event, so that the answer appears while it is written.
 async function talk(req,res){
  res.set('Cache-Control','no-store')
  let who,chat,id,text
  try{
   if(!on)throw oops(503,'The chat is not switched on yet')
   if(!req.is('json')||!req.body)throw oops(400,'The request could not be read')
   who=whoIs(req,true)
   if(!who)throw oops(401,'Connect your wallet first')
   text=typeof req.body.text==='string'?req.body.text.trim():''
   if(!text||text.length>MAX_TEXT)throw oops(400,'Write a message of up to '+MAX_TEXT+' characters')
   if(SECRET.test(text))throw oops(400,'This looks like a private key or an agent key, so it was not sent. Never put keys in a chat')
   id=req.body.chat;chat=typeof id==='string'?chats.get(id):null
   // Someone else's chat looks the same as one that does not exist. So does one opened with other rights.
   if(chat&&(chat.owner!==who.owner||chat.key!==who.key))chat=null
   if(id&&!chat)throw oops(404,'This chat has ended. Start a new one')
   if(chat?.over)throw oops(409,'This chat is too long to go on. Start a new one')
   if(running.has(who.owner))throw oops(409,'Wait for the answer to your last message')
   if(running.size>=MAX_RUNNING)throw oops(503,'Many people are asking right now. Try again in a minute')
   if(full())throw oops(429,'The chat has reached its limit for today. It opens again at midnight UTC')
   if(!left(who.owner)||!address(ipKey(req.ip)))throw oops(429,'You have used your '+dailyMessages+' messages for today. More at midnight UTC')
  }catch(e){
   if(!e.status)log.error('chat',e.message)
   return res.status(e.status||500).json({error:e.status?e.message:'Something went wrong on the server'})
  }
  running.add(who.owner)
  let beat
  try{
   store.chatAsk(today(),who.owner)
   if(!chat){
    if(chats.size>=MAX_CHATS)chats.delete(chats.keys().next().value)
    chats.set(id=randomBytes(16).toString('hex'),chat={owner:who.owner,key:who.key,messages:[],used:now(),over:false})
   }
   res.status(200).set({'Content-Type':'application/x-ndjson; charset=utf-8','X-Accel-Buffering':'no'})
   // A closed tab does not stop the answer: it is paid for, and the next message can build on it.
   const send=e=>{if(!res.destroyed&&!res.writableEnded)res.write(JSON.stringify(e)+'\n')}
   send({type:'start',chat:id})
   beat=setInterval(()=>send({type:'wait'}),15000)
   try{await answer(who,ipKey(req.ip),chat,text,send);send({type:'end',left:left(who.owner),over:chat.over})}
   catch(e){send({type:'error',error:told(e),left:left(who.owner)})}
   chat.used=now()
  }catch(e){log.error('chat',e.message)}
  finally{clearInterval(beat);running.delete(who.owner);res.end()}
 }
 return {on,status,talk,sweep}
}
// Settings of the chat from the environment. Without a key it stays off.
export function chatSettings(env=process.env){
 const positive=(v,standard)=>v?.trim()&&Number(v)>0?Number(v):standard
 return {apiKey:env.ANTHROPIC_API_KEY?.trim()||'',model:env.CHAT_MODEL?.trim()||'claude-opus-5-6',dailyUsd:positive(env.CHAT_DAILY_USD,5),dailyMessages:Math.max(1,Math.floor(positive(env.CHAT_DAILY_MESSAGES,30)))}
}
