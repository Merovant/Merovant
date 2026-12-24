// Shared by the tests: a stand-in for the token exchange, and people who sign in with a real wallet signature.
import {createServer} from 'node:http'
import {Wallet} from 'ethers'
import {createSwap} from '../server/swap.mjs'
import {USDC} from '../server/tokens.mjs'
const quiet={log(){},warn(){},error(){}},real=createSwap({ask:async()=>{throw Error('offline')},rpcs:['https://one.test'],log:quiet})
// One share per token. Every wallet holds the same USDC, $10,000 unless a test says otherwise, and plenty of every token.
export const exchange=(more={})=>({trading:true,parse:real.parse,fair:async()=>({price:100,shares:1}),allowance:async token=>({held:token===USDC?10n**10n:10n**22n,allowed:0n}),
 balances:async()=>({usdc:10n**10n,eth:0n,tokens:{}}),quote:async()=>({}),list:()=>({}),cow:{look:async()=>null,txOf:async()=>null},...more})
// Signs in on a running site and returns the cookie.
export async function signIn(origin,wallet=Wallet.createRandom()){
 const post=(path,body,cookie='')=>fetch(origin+path,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)})
 const asked=await post('/api/challenge',{address:wallet.address,chain:1}),{nonce,message}=await asked.json()
 const done=await post('/api/verify',{nonce,signature:await wallet.signMessage(message)},asked.headers.getSetCookie()[0].split(';')[0])
 return {wallet,owner:wallet.address.toLowerCase(),cookie:done.headers.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith('vesper='))}
}
// A stand-in for the Claude API that speaks its stream format. script: one entry per request, a list of blocks or an error status.
export async function model(t,port,script){
 const seen=[],server=createServer(async(req,res)=>{
  let raw='';for await(const c of req)raw+=c
  const body=JSON.parse(raw);seen.push({body,headers:req.headers,url:req.url})
  const step=script[seen.length-1],turn=typeof step==='function'?await step(body):step
  if(!turn||turn.status){res.writeHead(turn?.status||500,{'content-type':'application/json'});return res.end(JSON.stringify({type:'error',error:{type:'api_error',message:'stand-in sk-secret'}}))}
  res.writeHead(200,{'content-type':'text/event-stream'})
  const send=(type,data)=>res.write(`event: ${type}\ndata: ${JSON.stringify({type,...data})}\n\n`),usage={input_tokens:1000,output_tokens:1,cache_read_input_tokens:0,cache_creation_input_tokens:0}
  send('message_start',{message:{id:'msg_'+seen.length,type:'message',role:'assistant',model:body.model,content:[],stop_reason:null,stop_sequence:null,usage}})
  if(turn.cut){send('content_block_start',{index:0,content_block:{type:'text',text:''}});return setTimeout(()=>res.destroy(),30)}
  turn.blocks.forEach((b,index)=>{
   const tool=b.type==='tool_use',thinking=b.type==='thinking'
   send('content_block_start',{index,content_block:tool?{...b,input:{}}:thinking?{type:'thinking',thinking:'',signature:''}:b.type==='text'?{type:'text',text:''}:b})
   if(tool)send('content_block_delta',{index,delta:{type:'input_json_delta',partial_json:JSON.stringify(b.input)}})
   if(thinking)send('content_block_delta',{index,delta:{type:'signature_delta',signature:b.signature}})
   if(b.type==='text')for(const part of b.text.match(/[^]{1,12}/g))send('content_block_delta',{index,delta:{type:'text_delta',text:part}})
   send('content_block_stop',{index})
  })
  send('message_delta',{delta:{stop_reason:turn.stop||(turn.blocks.some(b=>b.type==='tool_use')?'tool_use':'end_turn'),stop_sequence:null},usage:{output_tokens:turn.out??200}})
  send('message_stop',{});res.end()
 })
 await new Promise(r=>server.listen(port,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close()})
 return {seen,url:'http://127.0.0.1:'+port}
}
export const says=(text,more={})=>({blocks:[{type:'text',text}],...more})
export const calls=(name,input,more={})=>({blocks:[{type:'thinking',thinking:'',signature:'sig-'+name},{type:'tool_use',id:'toolu_'+name,name,input}],...more})
