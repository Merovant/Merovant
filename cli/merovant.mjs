#!/usr/bin/env node
// merovant: connects an AI client to the Merovant MCP server and shows public data. No dependencies.
import {readFileSync,writeFileSync,renameSync,unlinkSync,mkdirSync,statSync,chmodSync,realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {createInterface} from 'node:readline'
import {homedir} from 'node:os'
import {join,dirname,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
export const VERSION=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version
const DEFAULT_URL='https://merovant.sbs/mcp',KEY=/^mrv_[a-f0-9]{64}$/
const CLIENTS={'claude-code':'Claude Code',cursor:'Cursor',vscode:'VS Code',codex:'Codex'}
const HELP=`merovant ${VERSION}: your AI agent and Merovant (US stock prices, tokenized stocks on Ethereum, orders you sign).

Run it from the repository as: node cli/merovant.mjs <command>

  connect <client>   set up ${Object.keys(CLIENTS).join(', ')}
  quote NVDA [100]   what 100 USDC of the tokenized stock buys now
  price NVDA AAPL    latest share prices
  market             is the market open, what moved
  tools              what an agent can do without a key
  chat               talk to Claude with your agent key

  --key      connect with an agent key (from MEROVANT_KEY, or typed hidden)
  --no-key   ignore MEROVANT_KEY
  --yes      do not ask before changing settings
  --help, --version

Without a key your AI reads public data only. Keys: https://merovant.sbs/#mcp`
const stop=(message,code=1)=>{throw Object.assign(Error(message),{code_:code})}
// Text from the server, a file or another program is data: no terminal escapes, no hidden characters.
export const clean=s=>String(s??'').replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu,' ')
const scrub=s=>s.replace(/mrv_[A-Za-z0-9]{8,}/g,'mrv_…')
const isObject=x=>!!x&&typeof x==='object'&&!Array.isArray(x)

export function serverUrl(env){
 if(!env.MEROVANT_URL)return DEFAULT_URL
 let u
 try{u=new URL(env.MEROVANT_URL)}catch{stop('MEROVANT_URL is not an address',2)}
 // The key goes to this address, so plain http is for this computer only.
 if(u.username||u.password||!(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)))stop('MEROVANT_URL must be https://, or http:// on 127.0.0.1 or localhost',2)
 return u.href
}
async function rpc(io,method,params,key){
 const url=serverUrl(io.env)
 let status,body
 try{
  const r=await io.fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(io.timeout),headers:{'content-type':'application/json',accept:'application/json, text/event-stream',...(key?{authorization:'Bearer '+key}:{})},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
  status=r.status;body=await r.text()
 }catch(e){stop(e.name==='TimeoutError'?'The server did not answer in '+io.timeout/1000+' seconds':'Could not reach '+url+'. Check your connection')}
 let answer
 try{answer=JSON.parse(body)}catch{stop('The server sent an answer that cannot be read (HTTP '+status+')')}
 if(answer?.error)stop(clean(answer.error.message||'The server refused the request'))
 if(!isObject(answer?.result))stop('The server sent an unexpected answer (HTTP '+status+')')
 return answer.result
}
async function call(io,name,args,key){
 const r=await rpc(io,'tools/call',{name,arguments:args},key),text=r.content?.[0]?.text
 let data
 try{data=JSON.parse(text)}catch{}
 if(r.isError)stop(clean(data?.error||text||'The server refused the request'))
 if(!isObject(data))stop('The server sent an unexpected answer')
 return data
}

// ---- Looking things up. No key is sent: this is public data.
const number=n=>typeof n==='number'&&Number.isFinite(n)
const usd=n=>number(n)?'$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'no price'
const pct=n=>number(n)?(n>0?'+':'')+n.toFixed(2)+'%':''
const symbol=s=>/^[A-Za-z.]{1,10}$/.test(s||'')?s.toUpperCase():stop('Give a ticker, such as NVDA',2)
async function quote(io,[name,amount='100',...rest]){
 if(rest.length||!/^\d{1,7}(\.\d{1,6})?$/.test(amount)||!(Number(amount)>0))stop('Use: merovant quote NVDA 100  (the amount is in USDC)',2)
 const data=await call(io,'token_quote',{symbol:symbol(name),side:'buy',amount:Number(amount)})
 io.say(clean(data.summary))
 if(data.quote?.note)io.say(clean(data.quote.note))
}
async function price(io,names){
 if(!names.length||names.length>12)stop('Use: merovant price NVDA AAPL  (up to 12 tickers)',2)
 const data=await call(io,'get_quotes',{symbols:names.map(symbol)})
 for(const q of data.quotes||[])io.say(clean(q.symbol).padEnd(6)+(q.error?clean(q.error):usd(q.priceUsd).padStart(11)+'  '+pct(q.dayPct).padStart(7)+(q.asOf?'  as of '+clean(q.asOf):'')+(q.stale?'  (old price)':'')))
 io.say('Source: '+clean(data.source)+(data.mayBeDelayed?', may be delayed':''))
}
async function market(io,extra){
 if(extra.length)stop('Use: merovant market',2)
 const data=await call(io,'market_overview',{})
 io.say(io.bold(data.marketOpen?'Market open':'Market closed')+(data.session?'. '+clean(data.session):''))
 for(const i of data.indexes||[])io.say('  '+clean(i.name)+'  '+(number(i.value)?i.value.toLocaleString('en-US'):'')+'  '+pct(i.dayPct))
 const s=data.summary,day=new Map((data.stocks||[]).map(x=>[x.symbol,x.dayPct])),line=list=>list.slice(0,5).map(x=>clean(x)+' '+pct(day.get(x))).join(', ')
 if(s){
  io.say('Rose '+clean(s.rose)+', fell '+clean(s.fell)+(number(s.averagePct)?', average '+pct(s.averagePct):''))
  if(s.leaders?.length)io.say('Leaders:  '+line(s.leaders))
  if(s.laggards?.length)io.say('Laggards: '+line(s.laggards))
 }
 io.say('Source: '+clean(data.source)+(data.mayBeDelayed?', may be delayed':''))
}
async function tools(io,extra){
 if(extra.length)stop('Use: merovant tools',2)
 const r=await rpc(io,'tools/list',{})
 for(const t of r.tools||[])io.say(clean(t.name).padEnd(20)+clean(t.title))
 io.say('These work without a key. With a key an agent also gets tools for your own funds, as its permissions allow.')
}

// ---- Settings files
// Returns null when the file does not exist. Writing goes through a symlink to the real file, not over the link.
function readFile(path){
 try{const real=realpathSync(path);return {real,text:readFileSync(real,'utf8'),mode:statSync(real).mode&0o777}}
 catch(e){if(e.code==='ENOENT')return null;stop('Cannot read '+path+' ('+e.code+')')}
}
function atomic(path,text,mode){
 const temp=path+'.'+randomBytes(6).toString('hex')+'.tmp'
 try{
  writeFileSync(temp,text,{mode,flag:'wx'})
  try{chmodSync(temp,mode)}catch{}
  renameSync(temp,path)
 }catch(e){try{unlinkSync(temp)}catch{};stop('Cannot write '+path+' ('+e.code+')')}
}
function save(path,old,text,secret){
 const now=readFile(path)
 if((now?.text??null)!==(old?.text??null))stop(path+' changed while you were answering. Nothing written, run the command again')
 try{mkdirSync(dirname(path),{recursive:true})}catch(e){stop('Cannot create '+dirname(path)+' ('+e.code+')')}
 // The copy may hold keys of other servers, so only the owner reads it.
 if(old)atomic(old.real+'.bak',old.text,0o600)
 atomic(old?.real??path,text,secret?0o600:old?.mode??0o644)
}
const header=key=>({Authorization:'Bearer '+key})
function entry(client,url,keyed,key){
 if(client==='vscode')return {type:'http',url,...(keyed?{headers:header('${input:merovant-key}')}:{})}
 return {url,...(keyed?{headers:header(key)}:{})}
}
const INPUT={type:'promptString',id:'merovant-key',description:'Merovant agent key',password:true}
const toml=(url,keyed,key)=>`[mcp_servers.merovant]\nurl = ${JSON.stringify(url)}`+(keyed?`\nhttp_headers = { Authorization = ${JSON.stringify('Bearer '+key)} }`:'')
function snippet(client,url,keyed){
 if(client==='codex')return toml(url,keyed,'YOUR_KEY')
 const server={merovant:entry(client,url,keyed,'YOUR_KEY')}
 return JSON.stringify(client==='vscode'?{...(keyed?{inputs:[INPUT]}:{}),servers:server}:{mcpServers:server},null,1)
}
function manual(io,path,why,client,url,keyed){
 io.say(why+' Nothing was changed.')
 io.say('Add this to '+path+' yourself'+(keyed&&client!=='vscode'?', with your key in place of YOUR_KEY':'')+':\n\n'+snippet(client,url,keyed)+'\n')
 return 1
}
// The text without the [mcp_servers.merovant] tables and their subtables, or null when their end cannot be told for sure.
function withoutMerovant(text){
 if(text.includes('"""')||text.includes("'''"))return null
 const own=/^\s*\[\s*(["']?)mcp_servers\1\s*\.\s*(["']?)merovant\2\s*(\.[^\[\]]*)?\]\s*(#.*)?$/
 const header=/^\s*(\[[^\[\]]+\]|\[\[[^\[\]]+\]\])\s*(#.*)?$/
 // A whole setting on one line: strings are blanked first, then every bracket must close on the same line.
 const whole=line=>{
  const bare=line.replace(/"(\\.|[^"\\])*"|'[^']*'/g,'0').replace(/#.*/,'').trim()
  const count=c=>bare.split(c).length
  return !bare||/^[\w.\- ]+=\s*\S/.test(bare)&&!/["']/.test(bare)&&count('[')===count(']')&&count('{')===count('}')
 }
 const out=[],kept=[]
 let inside=false,found=false
 for(const line of text.split(/(?<=\n)/)){
  const bare=line.replace(/\r?\n$/,'')
  if(own.test(bare)){inside=found=true;kept.length=0;continue}
  if(inside&&header.test(bare)){
   inside=false
   // One blank line is enough where the table was.
   while(kept.length&&!kept[0].trim()&&!out.at(-1)?.trim())kept.shift()
   out.push(...kept.splice(0))
  }
  if(!inside){out.push(line);continue}
  if(!whole(bare))return null
  // Blank lines and comments right before the next table belong to that table.
  if(/^\s*(#|$)/.test(bare))kept.push(line);else kept.length=0
 }
 return found?out.concat(kept).join(''):null
}
// A merovant server written in some other way than its own table, or a file that appending would break.
function codexTrouble(text){
 const lines=text.replace(/^\s*#.*$/gm,'')
 const table=lines.split(/^\s*\[\s*mcp_servers\s*\]\s*$/m)[1]?.split(/^\s*\[/m)[0]||''
 if(/^[^#\n]*\bmcp_servers\b[^\n#]*\bmerovant\b/m.test(lines)||/^\s*["']?merovant["']?\s*[.=]/m.test(table))return 'There is already a merovant server in this file.'
 // Appending after an inline table or inside an open string would break the file.
 if(/^\s*(mcp_servers\s*=|\[\[\s*mcp_servers)/m.test(lines)||['"""',"'''"].some(q=>(lines.split(q).length-1)%2))return 'This file is written in a way that cannot be extended safely.'
 return null
}
// What the file holds now, or why it must not be touched.
function inspect(client,old){
 const text=old?.text.replace(/^\uFEFF/,'')??''
 if(client==='codex'){
  const rest=withoutMerovant(text),why=codexTrouble(rest??text)
  return why?{why}:{has:rest!==null,rest}
 }
 let json={}
 if(text.trim())try{json=JSON.parse(text)}catch{return {why:'This file is not plain JSON (broken, or with comments).'}}
 const box=client==='vscode'?'servers':'mcpServers'
 if(!isObject(json)||json[box]!==undefined&&!isObject(json[box])||client==='vscode'&&json.inputs!==undefined&&!Array.isArray(json.inputs))return {why:'This file has an unexpected shape.'}
 return {json,box,has:!!json[box]&&Object.hasOwn(json[box],'merovant')}
}
function merged(client,old,found,url,keyed,key){
 if(client==='codex'){
  const eol=old?.text.includes('\r\n')?'\r\n':'\n'
  let text=found.rest??old?.text??''
  // The old tables are gone, so the blank lines that led to them go too.
  if(found.has)text=text.replace(/(\r?\n)(\r?\n)+$/,'$1')
  return text+(text?(text.endsWith('\n')?'':eol)+eol:'')+toml(url,keyed,key).replaceAll('\n',eol)+eol
 }
 const {json,box}=found
 json[box]={...json[box],merovant:entry(client,url,keyed,key)}
 if(client==='vscode'&&keyed)json.inputs=[...(json.inputs||[]).filter(i=>i?.id!==INPUT.id),INPUT]
 return JSON.stringify(json,null,old?.text.match(/\n([ \t]+)"/)?.[1]??2)+'\n'
}
const agreed=async(io,yes,question)=>yes||/^y(es)?$/i.test((await io.ask(question+' [y/N] ')).trim())

// ---- The key
async function readKey(io,url,prompt){
 let key=io.env.MEROVANT_KEY?.trim()
 if(key)io.say('Using the key from MEROVANT_KEY.')
 else{
  if(!prompt)return null
  if(!io.tty)stop('No keyboard to type the key. Set the MEROVANT_KEY variable instead',2)
  key=(await io.askSecret('Agent key (hidden, from '+url.replace(/\/mcp$/,'')+'/#mcp): ')).trim()
 }
 if(!KEY.test(key))stop('That is not an agent key: it starts with mrv_ and has 64 characters after it')
 let access
 try{access=await call(io,'my_access',{},key)}catch(e){stop('The key was not accepted: '+e.message+'. Nothing was changed')}
 if(access.connected!==true)stop('The server did not recognise the key. Nothing was changed')
 io.say('Key works: '+clean(access.name)+' ('+Object.keys(access.permissions||{}).map(clean).join(', ')+').')
 return key
}

// ---- Claude Code
// Finds the real program behind "claude". No shell is ever used, and a .cmd file is not run but read.
export function findClaude(env,platform){
 const dirs=String(env.PATH??env.Path??'').split(platform==='win32'?';':':').map(d=>d.replace(/^"|"$/g,'')).filter(d=>d&&isAbsolute(d))
 const file=p=>{try{return statSync(p).isFile()}catch{return false}}
 for(const dir of dirs){
  if(platform!=='win32'){if(file(join(dir,'claude')))return [join(dir,'claude')];continue}
  if(file(join(dir,'claude.exe')))return [join(dir,'claude.exe')]
  if(!file(join(dir,'claude.cmd')))continue
  const to=readFileSync(join(dir,'claude.cmd'),'utf8').match(/"%(?:~dp0|dp0%)\\?([^"%]+)"\s+%\*/i)?.[1]
  const target=to&&join(dir,...to.split('\\'))
  if(!target||!file(target))return null
  return /\.exe$/i.test(target)?[target]:/\.[cm]?js$/i.test(target)?[process.execPath,target]:null
 }
 return null
}
async function claudeCode(io,url,{yes,wantKey,noKey}){
 const fromEnv=!noKey&&!!io.env.MEROVANT_KEY?.trim(),keyed=!noKey&&(wantKey||fromEnv)
 if(keyed)await readKey(io,url,true)
 // The setting refers to the variable, so the key is never in process arguments or in Claude's settings file.
 const args=['mcp','add','--transport','http','merovant',url,...(keyed?['--header','Authorization: Bearer ${MEROVANT_KEY}']:[])]
 const command='claude '+args.map(a=>/^[\w.:/-]+$/.test(a)?a:"'"+a.replaceAll("'","'\\''")+"'").join(' ')
 const later=()=>{
  if(!keyed)return
  io.say('Claude Code reads the key from the MEROVANT_KEY variable each time it starts.')
  if(!fromEnv)io.say('Set it before you start claude, for example:\n  bash or zsh:  read -rs MEROVANT_KEY && export MEROVANT_KEY\n  PowerShell:   $env:MEROVANT_KEY = Read-Host\nTo keep it, add it to your shell profile or to the Windows environment variables.')
 }
 const found=findClaude(io.env,io.platform)
 if(!found){
  io.say('Could not start claude from here. Run this yourself (bash, zsh or PowerShell):\n\n  '+command+'\n');later();return 1
 }
 io.say('This runs, for the current folder:\n  '+command)
 if(!await agreed(io,yes,'Run it?')){io.say('Nothing was changed.');return 1}
 const run=a=>io.spawn(found[0],[...found.slice(1),...a])
 let r=run(args)
 if(r.status!==0&&/already exists/i.test((r.stderr||'')+(r.stdout||''))){
  if(!await agreed(io,yes,'Claude Code already has a merovant server here. Replace it?')){io.say('Nothing was changed.');return 1}
  r=run(['mcp','remove','--scope','local','merovant'])
  if(r.status===0)r=run(args)
 }
 if(r.status!==0)stop('claude did not finish: '+clean(r.stderr||r.stdout||r.error?.message||'unknown error').trim().slice(0,400)+'\nRun it yourself: '+command)
 io.say(io.bold('Done.')+' Claude Code is connected'+(keyed?'.':' without a key: public data only.'))
 later()
 return 0
}

async function connect(io,rest,flags){
 const [client,...extra]=rest
 if(!Object.hasOwn(CLIENTS,client||'')||extra.length)stop('Use: merovant connect <'+Object.keys(CLIENTS).join(' | ')+'>',2)
 const url=serverUrl(io.env),{yes,wantKey,noKey}=flags
 if(!yes&&!io.tty)stop('This asks before changing settings. Run it in a terminal, or add --yes',2)
 if(url!==DEFAULT_URL)io.say('Server: '+url)
 if(client==='claude-code')return claudeCode(io,url,flags)
 const path=client==='vscode'?join(io.cwd,'.vscode','mcp.json'):client==='cursor'?join(io.home,'.cursor','mcp.json'):join(io.home,'.codex','config.toml')
 const keyed=!noKey&&(wantKey||!!io.env.MEROVANT_KEY?.trim())
 const old=readFile(path),found=inspect(client,old)
 if(found.why)return manual(io,path,found.why,client,url,keyed)
 // VS Code asks for the key itself. A key at hand is still checked, but never written.
 const key=keyed?await readKey(io,url,client!=='vscode'):null,secret=keyed&&client!=='vscode'
 io.say((old?'Change ':'Create ')+path+':\n  '+(found.has?'replace':'add')+' the server "merovant" ('+url+', '+(!keyed?'no key':secret?'with your key, stored in this file':'VS Code will ask for the key')+')'+(old?'\n  everything else stays, the old file is copied to .bak':''))
 if(!await agreed(io,yes,found.has?'Replace the merovant server that is already there?':'Write it?')){io.say('Nothing was changed.');return 1}
 save(path,old,merged(client,old,found,url,keyed,key),secret)
 io.say(io.bold('Done.')+' Restart '+CLIENTS[client]+' and ask: "Use Merovant. Call start_here and tell me what you can do."')
 if(secret&&io.platform==='win32')io.say('The file holds your key. Keep your Windows account private.')
 return 0
}

// ---- The chat
// Text of the model: line breaks stay, everything else a terminal could act on goes.
const words=s=>String(s??'').replace(/\r\n?/g,'\n').replace(/[^\P{C}\n]|[\u2028\u2029]/gu,'')
async function ask(io,url,key,chat,text){
 let r
 try{r=await io.fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(200000),headers:{'content-type':'application/json',authorization:'Bearer '+key},body:JSON.stringify({text,...(chat?{chat}:{})})})}
 catch{stop('Could not reach '+url+'. Check your connection')}
 if(r.status!==200){
  let error;try{error=(await r.json()).error}catch{}
  return {error:clean(error||'The server refused the message (HTTP '+r.status+')'),chat:r.status===404||/too long/.test(error)?null:chat}
 }
 const decoder=new TextDecoder();let rest='',out={chat,error:'The connection was lost. If an order was written, it waits in Portfolio on the site'},open=false
 const event=e=>{
  if(e.type==='start')out.chat=e.chat
  else if(e.type==='tool'){io.out((open?'\n':'')+'  · '+clean(e.title)+'\n');open=false}
  else if(e.type==='text'){io.out(scrub(words(e.text)));open=true}
  else if(e.type==='order')out.order=true
  else if(e.type==='error')out.error=clean(e.error)
  else if(e.type==='end'){out.error=null;out.left=e.left;if(e.over)out.chat=null}
 }
 try{for await(const part of r.body){const lines=(rest+decoder.decode(part,{stream:true})).split('\n');rest=lines.pop();for(const l of lines)if(l)event(JSON.parse(l))}}catch{}
 if(open)io.out('\n')
 return out
}
async function chat(io,rest){
 const mcp=serverUrl(io.env),url=new URL('/api/v1/chat',mcp).href,once=rest.join(' ').trim()
 let info
 try{const r=await io.fetch(url,{redirect:'error',signal:AbortSignal.timeout(io.timeout)});info=r.ok?await r.json():null}catch{stop('Could not reach '+url+'. Check your connection')}
 if(!info?.on)stop('The chat is not switched on at this server')
 if(!once&&!io.tty)stop('Run this in a terminal, or add the question: merovant chat "What is Nvidia worth?"',2)
 const key=await readKey(io,mcp,true)
 io.say('You talk to '+clean(info.model)+'. Your messages go to Anthropic, the maker of Claude. It can do only what your key allows, and you sign every order yourself.')
 let id=null
 const turn=async text=>{
  const a=await ask(io,url,key,id,text);id=a.chat
  if(a.order)io.say(io.bold('An order waits for your signature: ')+new URL('/#portfolio',mcp).href)
  if(a.error)io.say(a.error)
  return a
 }
 if(once)return (await turn(once)).error?1:0
 io.say('An empty line ends the chat.')
 for(;;){
  const text=(await io.ask('\n> ')).trim()
  if(!text)return 0
  const a=await turn(text)
  if(a.left<=5&&!a.error)io.say('('+a.left+' messages left today)')
 }
}

// ---- Terminal
function hidden(input,output,question){
 return new Promise((done,fail)=>{
  let text=''
  const end=()=>{input.off('data',data);input.setRawMode(false);input.pause();output.write('\n')}
  const data=chunk=>{
   for(const c of String(chunk).replace(/\x1b\[[\d;]*[~A-Za-z]/g,'')){
    if(c==='\r'||c==='\n'||c==='\u0004'){end();return done(text)}
    if(c==='\u0003'){end();return fail(Object.assign(Error('Stopped. Nothing was changed'),{code_:1}))}
    if(c==='\u007f'||c==='\b')text=text.slice(0,-1)
    else if(c>=' ')text+=c
   }
  }
  output.write(question);input.setRawMode(true);input.setEncoding('utf8');input.on('data',data);input.resume()
 })
}
function question(input,output,text){
 return new Promise(done=>{
  const r=createInterface({input,output})
  r.on('close',()=>done(''))
  r.question(text,answer=>{done(answer);r.close()})
 })
}

const COMMANDS={connect,quote,price,market,tools,chat}
export async function run(argv,more={}){
 const io={env:process.env,cwd:process.cwd(),home:homedir(),platform:process.platform,fetch:globalThis.fetch,timeout:20000,
  out:s=>process.stdout.write(s),err:s=>process.stderr.write(s),tty:!!process.stdin.isTTY,color:!!process.stdout.isTTY,
  ask:q=>question(process.stdin,process.stdout,q),askSecret:q=>hidden(process.stdin,process.stdout,q),
  spawn:(file,args)=>spawnSync(file,args,{encoding:'utf8',timeout:60000,windowsHide:true}),...more}
 // Everything printed passes here, so a key cannot reach the screen by accident.
 io.say=s=>io.out(scrub(s)+'\n')
 io.bold=s=>io.color&&!io.env.NO_COLOR?'\x1b[1m'+s+'\x1b[0m':s
 try{
  if(argv.some(a=>/mrv_[a-f0-9]{16}/i.test(a)))stop('Do not put the key in the command: it stays in your shell history. Revoke that key on the site, create a new one, and run "merovant connect <client> --key"',2)
  const flags={},words=[]
  for(const a of argv){
   if(a==='--yes'||a==='-y')flags.yes=true
   else if(a==='--key')flags.wantKey=true
   else if(a==='--no-key')flags.noKey=true
   else if(a==='--help'||a==='-h'){io.say(HELP);return 0}
   else if(a==='--version'||a==='-v'){io.say(VERSION);return 0}
   else if(a.startsWith('-'))stop('Unknown option '+clean(a.split('=')[0])+'. See merovant --help',2)
   else words.push(a)
  }
  const [name,...rest]=words
  if(!name||name==='help'){io.say(HELP);return 0}
  if(!Object.hasOwn(COMMANDS,name))stop('Unknown command "'+clean(name)+'". See merovant --help',2)
  if(flags.wantKey&&flags.noKey)stop('Choose --key or --no-key',2)
  if(name!=='connect'&&Object.keys(flags).length)stop('--key, --no-key and --yes belong to connect',2)
  return await COMMANDS[name](io,rest,flags)??0
 }catch(e){
  io.err(scrub('merovant: '+(e.code_?e.message:'something went wrong: '+clean(e.message)))+'\n')
  return e.code_||1
 }
}
// npx starts this through a link, so compare real paths.
const direct=()=>{try{return realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))}catch{return false}}
if(direct())process.exitCode=await run(process.argv.slice(2))
