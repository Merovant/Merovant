// The npm command line tool. Every run gets a temporary home: real client settings are never touched, and claude is never started.
import test from 'node:test'
import {signIn} from './help.mjs'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync,rmSync,existsSync,statSync} from 'node:fs'
import {execFileSync,spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createApp} from '../server.mjs'
import {SYMBOLS} from '../server/config.mjs'
import {TOKENS} from '../server/tokens.mjs'
import {run,findClaude,serverUrl,VERSION} from '../cli/merovant.mjs'
const cli=fileURLToPath(new URL('../cli/merovant.mjs',import.meta.url)),OPEN=Date.UTC(2026,11,24,15),FAKE='mrv_'+'ab'.repeat(32)
const URL_='https://merovant.sbs/mcp'
function temp(t){const d=mkdtempSync(join(tmpdir(),'mrv-cli-'));t.after(()=>rmSync(d,{recursive:true,force:true}));return d}
const put=(path,text)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text)}
const read=path=>readFileSync(path,'utf8')
// One run with everything replaced. answers: replies to questions in order.
function sandbox(t,more={}){
 const home=temp(t),cwd=temp(t),log={out:'',err:'',asked:[],spawned:[],fetched:0}
 const answers=[...(more.answers||[])],secrets=[...(more.secrets||[])]
 const go=async(line,extra={})=>{
  log.out='';log.err=''
  const code=await run(line.split(' ').filter(Boolean),{env:{},home,cwd,platform:'linux',tty:true,color:false,out:s=>log.out+=s,err:s=>log.err+=s,
   ask:async q=>{log.asked.push(q);return answers.shift()??''},askSecret:async q=>{log.asked.push(q);return secrets.shift()??''},
   spawn:(f,a)=>{log.spawned.push([f,...a]);return {status:0}},fetch:async()=>{log.fetched++;throw Error('no network in tests')},...more,...extra})
  return {code,all:log.out+log.err,...log}
 }
 return {home,cwd,go,log,answers,secrets,cursor:join(home,'.cursor','mcp.json'),codex:join(home,'.codex','config.toml'),vscode:join(cwd,'.vscode','mcp.json')}
}
// A server that accepts any well formed key.
const good=()=>async()=>new Response(JSON.stringify({result:{content:[{text:JSON.stringify({connected:true,name:'My agent',permissions:{read:'x'}})}]}}))

test('help, version and mistakes: exit codes and no stack traces',async t=>{
 const s=sandbox(t)
 for(const line of ['','--help','help','connect --help']){const r=await s.go(line);assert.equal(r.code,0);assert.match(r.out,/node cli\/merovant\.mjs/);assert.match(r.out,/connect <client>/)}
 assert.equal((await s.go('--version')).out,VERSION+'\n')
 for(const line of ['dance','connect','connect vim','quote','quote NVDA ten','quote NVDA -5','quote NVDA 0','price','market now','quote NVDA --yes','connect cursor --key --no-key','connect cursor --token=x']){
  const r=await s.go(line);assert.equal(r.code,2,line);assert.doesNotMatch(r.all,/\n\s+at /,line)
 }
 assert.equal((await s.go('price NVDA')).code,1);assert.match(s.log.err,/Could not reach/)
})
test('a key in the command line is refused and not echoed',async t=>{
 const s=sandbox(t)
 for(const line of ['connect cursor '+FAKE,'connect cursor --key='+FAKE,FAKE]){
  const r=await s.go(line);assert.equal(r.code,2);assert.match(r.err,/shell history/);assert.ok(!r.all.includes('abababab'))
 }
 assert.ok(!existsSync(s.cursor))
})
test('the server address: https, or this computer',()=>{
 assert.equal(serverUrl({}),URL_)
 assert.equal(serverUrl({MEROVANT_URL:'http://127.0.0.1:1/mcp'}),'http://127.0.0.1:1/mcp')
 assert.equal(serverUrl({MEROVANT_URL:'https://example.com/mcp'}),'https://example.com/mcp')
 for(const bad of ['http://example.com/mcp','http://127.0.0.1.example.com/mcp','ftp://localhost','https://a:b@example.com','nonsense'])assert.throws(()=>serverUrl({MEROVANT_URL:bad}),/MEROVANT_URL/,bad)
})
test('cursor: new file, then other servers and fields stay, with a copy of the old one',async t=>{
 const s=sandbox(t)
 let r=await s.go('connect cursor --yes');assert.equal(r.code,0,r.all)
 assert.deepEqual(JSON.parse(read(s.cursor)),{mcpServers:{merovant:{url:URL_}}});assert.ok(!existsSync(s.cursor+'.bak'))
 const before='\uFEFF'+JSON.stringify({theme:'x',mcpServers:{other:{command:'a',env:{T:'1'}}}},null,4)
 writeFileSync(s.cursor,before)
 s.answers.push('y');r=await s.go('connect cursor');assert.equal(r.code,0,r.all)
 assert.match(r.out,/Change .*mcp\.json/);assert.match(r.asked.at(-1),/Write it/)
 assert.deepEqual(JSON.parse(read(s.cursor)),{theme:'x',mcpServers:{other:{command:'a',env:{T:'1'}},merovant:{url:URL_}}})
 assert.match(read(s.cursor),/\n    "theme"/);assert.equal(read(s.cursor+'.bak'),before)
 assert.deepEqual(readdirSync(dirname(s.cursor)).sort(),['mcp.json','mcp.json.bak'],'no temporary files left')
})
test('replacing merovant is asked, and no means no change',async t=>{
 const s=sandbox(t),before=JSON.stringify({mcpServers:{merovant:{url:'https://old.example/mcp'}}})
 put(s.cursor,before)
 let r=await s.go('connect cursor');assert.equal(r.code,1);assert.match(r.asked.at(-1),/Replace/);assert.equal(read(s.cursor),before);assert.ok(!existsSync(s.cursor+'.bak'))
 s.answers.push('yes');r=await s.go('connect cursor');assert.equal(r.code,0);assert.equal(JSON.parse(read(s.cursor)).mcpServers.merovant.url,URL_)
 r=await s.go('connect cursor',{tty:false});assert.equal(r.code,2);assert.match(r.err,/--yes/)
})
test('broken or commented files are left alone and the text to paste is shown',async t=>{
 const s=sandbox(t,{env:{MEROVANT_KEY:FAKE}})
 for(const before of ['{ "mcpServers": {',"{\n // mine\n \"mcpServers\": {}\n}",'[1]','{"mcpServers":[]}','{"servers":{},"mcpServers":null}']){
  put(s.cursor,before)
  const r=await s.go('connect cursor --yes');assert.equal(r.code,1,before);assert.match(r.out,/Nothing was changed/);assert.match(r.out,/YOUR_KEY/)
  assert.equal(read(s.cursor),before);assert.ok(!r.all.includes(FAKE));assert.equal(r.fetched,0,'the key is not even sent')
 }
 put(s.vscode,'{"inputs":{}}');assert.equal((await s.go('connect vscode --yes')).code,1);assert.equal(read(s.vscode),'{"inputs":{}}')
})
test('keys: from the variable or typed, checked first, saved but never printed',async t=>{
 const s=sandbox(t,{fetch:good()})
 let r=await s.go('connect cursor --yes',{env:{MEROVANT_KEY:FAKE}});assert.equal(r.code,0,r.all)
 assert.equal(JSON.parse(read(s.cursor)).mcpServers.merovant.headers.Authorization,'Bearer '+FAKE);assert.ok(!r.all.includes(FAKE));assert.match(r.out,/Key works: My agent/)
 if(process.platform!=='win32')assert.equal(statSync(s.cursor).mode&0o777,0o600)
 s.secrets.push(FAKE);r=await s.go('connect cursor --key --yes');assert.equal(r.code,0,r.all);assert.match(r.asked.at(-1),/hidden/);assert.ok(!r.all.includes(FAKE))
 assert.equal((await s.go('connect cursor --yes --no-key',{env:{MEROVANT_KEY:FAKE}})).code,0);assert.equal(JSON.parse(read(s.cursor)).mcpServers.merovant.headers,undefined)
 const before=read(s.cursor)
 r=await s.go('connect cursor --yes',{env:{MEROVANT_KEY:'mrv_short'}});assert.equal(r.code,1);assert.match(r.err,/not an agent key/)
 r=await s.go('connect cursor --yes',{env:{MEROVANT_KEY:FAKE},fetch:async()=>new Response(JSON.stringify({error:{message:'This agent key is wrong'}}),{status:401})});assert.equal(r.code,1);assert.match(r.err,/not accepted/)
 r=await s.go('connect cursor --yes',{env:{MEROVANT_KEY:FAKE},fetch:async()=>new Response(JSON.stringify({result:{content:[{text:'{"connected":false}'}]}}))});assert.equal(r.code,1)
 r=await s.go('connect cursor --yes --key',{tty:false});assert.equal(r.code,2);assert.match(r.err,/MEROVANT_KEY/)
 assert.equal(read(s.cursor),before)
})
test('vscode: the key is asked by VS Code and never written',async t=>{
 const s=sandbox(t,{fetch:good()})
 put(s.vscode,JSON.stringify({inputs:[{id:'mine'}],servers:{other:{type:'stdio'}}}))
 let r=await s.go('connect vscode --key --yes');assert.equal(r.code,0,r.all);assert.deepEqual(r.asked,[])
 let j=JSON.parse(read(s.vscode))
 assert.deepEqual(j.inputs.map(i=>i.id),['mine','merovant-key']);assert.equal(j.servers.merovant.headers.Authorization,'Bearer ${input:merovant-key}');assert.equal(j.servers.merovant.type,'http');assert.ok(j.servers.other)
 r=await s.go('connect vscode --yes',{env:{MEROVANT_KEY:FAKE}});assert.equal(r.code,0,r.all)
 assert.ok(!read(s.vscode).includes(FAKE));assert.equal(JSON.parse(read(s.vscode)).inputs.length,2)
})
test('codex: appends, and never doubles or breaks a table',async t=>{
 const s=sandbox(t,{fetch:good(),env:{MEROVANT_KEY:FAKE}})
 put(s.codex,'model = "x"\r\n\r\n[mcp_servers.other]\r\ncommand = "a"')
 const r=await s.go('connect codex --yes');assert.equal(r.code,0,r.all)
 assert.equal(read(s.codex),`model = "x"\r\n\r\n[mcp_servers.other]\r\ncommand = "a"\r\n\r\n[mcp_servers.merovant]\r\nurl = "${URL_}"\r\nhttp_headers = { Authorization = "Bearer ${FAKE}" }\r\n`)
 assert.equal(read(s.codex+'.bak'),'model = "x"\r\n\r\n[mcp_servers.other]\r\ncommand = "a"')
 for(const before of ['[mcp_servers]\nmerovant = {url="a"}\n','mcp_servers.merovant.url = "a"\n','mcp_servers = { a = {} }\n','x = """\nopen\n','[mcp_servers.merovant]\nargs = [\n "a",\n]\n','[mcp_servers.merovant]\nurl="a"\nnote = """\n[x]\n"""\n','[mcp_servers.merovant]\nurl="a"\n[mcp_servers]\nmerovant = {url="b"}\n','[mcp_servers.merovant]\nnot toml\n']){
  writeFileSync(s.codex,before)
  const again=await s.go('connect codex --yes');assert.equal(again.code,1,before);assert.equal(read(s.codex),before);assert.match(again.out,/\[mcp_servers\.merovant\]/);assert.ok(!again.all.includes(FAKE))
 }
 writeFileSync(s.codex,'# mcp_servers.merovant was here\n[mcp_servers.merovant_old]\nurl="a"\n')
 assert.equal((await s.go('connect codex --yes')).code,0,'a comment and a similar name do not count')
})
test('codex: an earlier merovant entry is replaced only after a yes, and nothing else changes',async t=>{
 const s=sandbox(t,{fetch:good(),env:{MEROVANT_KEY:FAKE}})
 const head='model = "x"\n\n',tail='# the next one\n[mcp_servers.other]\nargs = [\n  "a",\n]\n[mcp_servers.merovant_old]\nurl="o"\n'
 const before=head+'[mcp_servers."merovant"]\nurl = "https://old.example/mcp" # old\nhttp_headers = { Authorization = "Bearer [old]" }\n\n'+tail+'\n[ mcp_servers . merovant . env ]\nA = "1"\n'
 put(s.codex,before)
 let r=await s.go('connect codex');assert.equal(r.code,1,r.all);assert.match(r.asked.at(-1),/Replace/);assert.equal(read(s.codex),before);assert.ok(!existsSync(s.codex+'.bak'))
 s.answers.push('y');r=await s.go('connect codex');assert.equal(r.code,0,r.all);assert.match(r.out,/replace the server "merovant"/);assert.ok(!r.all.includes(FAKE))
 assert.equal(read(s.codex),head+tail+`\n[mcp_servers.merovant]\nurl = "${URL_}"\nhttp_headers = { Authorization = "Bearer ${FAKE}" }\n`)
 assert.equal(read(s.codex+'.bak'),before)
 const once=read(s.codex);r=await s.go('connect codex --yes');assert.equal(r.code,0,r.all);assert.equal(read(s.codex),once,'a second run changes nothing')
 writeFileSync(s.codex,'[mcp_servers.merovant]\r\nurl = "a"\r\n');assert.equal((await s.go('connect codex --yes --no-key')).code,0)
 assert.equal(read(s.codex),`[mcp_servers.merovant]\r\nurl = "${URL_}"\r\n`)
})
test('claude code: no shell, no key in the arguments, replace only after a yes',async t=>{
 const bin=temp(t);writeFileSync(join(bin,process.platform==='win32'?'claude.exe':'claude'),'x')
 const s=sandbox(t,{fetch:good(),env:{PATH:bin},platform:process.platform})
 let r=await s.go('connect claude-code --yes');assert.equal(r.code,0,r.all)
 assert.deepEqual(r.spawned[0].slice(1),['mcp','add','--transport','http','merovant',URL_])
 s.log.spawned.length=0
 r=await s.go('connect claude-code --yes',{env:{PATH:bin,MEROVANT_KEY:FAKE}});assert.equal(r.code,0,r.all)
 assert.ok(!JSON.stringify(r.spawned).includes(FAKE));assert.equal(r.spawned[0].at(-1),'Authorization: Bearer ${MEROVANT_KEY}');assert.ok(!r.all.includes(FAKE))
 const taken=()=>{let added=0;return (f,a)=>{s.log.spawned.push(a);return a[1]==='add'&&!added++?{status:1,stderr:'MCP server merovant already exists in local config'}:{status:0}}}
 s.log.spawned.length=0;s.answers.push('y','n');r=await s.go('connect claude-code',{spawn:taken()});assert.equal(r.code,1);assert.equal(r.spawned.length,1)
 s.log.spawned.length=0;s.answers.push('y','y');r=await s.go('connect claude-code',{spawn:taken()});assert.equal(r.code,0,r.all);assert.deepEqual(r.spawned.map(a=>a[1]),['add','remove','add']);assert.deepEqual(r.spawned[1],['mcp','remove','--scope','local','merovant'])
 r=await s.go('connect claude-code --yes',{spawn:()=>({status:1,stderr:'\x1b[31mboom '+FAKE})});assert.equal(r.code,1);assert.match(r.err,/boom/);assert.ok(!r.err.includes('\x1b')&&!r.err.includes(FAKE))
 s.log.spawned.length=0;r=await s.go('connect claude-code',{env:{PATH:''}});assert.equal(r.code,1);assert.match(r.out,/claude mcp add --transport http merovant https:\/\/merovant\.sbs\/mcp/);assert.equal(r.spawned.length,0)
})
test('on Windows the npm .cmd shim is read, not run',t=>{
 const bin=temp(t),env={PATH:bin},shim=to=>writeFileSync(join(bin,'claude.cmd'),'@ECHO off\r\nIF EXIST "%dp0%\\node.exe" SET x=1\r\n"%_prog%"  "%dp0%\\'+to+'"   %*\r\n')
 assert.equal(findClaude(env,'win32'),null)
 shim('pkg\\cli.js');assert.equal(findClaude(env,'win32'),null,'the target is missing')
 put(join(bin,'pkg','cli.js'),'x');assert.deepEqual(findClaude(env,'win32'),[process.execPath,join(bin,'pkg','cli.js')])
 put(join(bin,'pkg','claude.exe'),'x');shim('pkg\\claude.exe');assert.deepEqual(findClaude(env,'win32'),[join(bin,'pkg','claude.exe')])
 writeFileSync(join(bin,'claude.cmd'),'@echo something else %*');assert.equal(findClaude(env,'win32'),null)
 writeFileSync(join(bin,'claude.exe'),'x');assert.deepEqual(findClaude(env,'win32'),[join(bin,'claude.exe')])
 assert.equal(findClaude({PATH:'.'},'win32'),null,'relative folders are skipped')
})
test('quote, price, market and tools against a local server',async t=>{
 const quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:OPEN/1000-60,values:[{date:'2026-12-23',price:100,pct:0},{date:'2026-12-24',price:101,pct:1}]}))
 const swap={list:()=>({}),quote:async({symbol,side,amount})=>{
  if(symbol==='KO')throw Object.assign(Error('No pool can fill this amount right now'),{status:404})
  return {symbol,side,token:symbol+'on',address:TOKENS[symbol],pay:{amount:+amount,unit:'USDC'},get:{amount:amount/101,unit:symbol+'on'},fair:{priceUsd:100},pool:{priceUsd:101,venues:['CoW Protocol']},lossPct:1,verdict:'ok',note:'Close \x1b[2Jto\u202e fair.',at:'a',expires:'b'}
 }}
 const made=createApp({port:49050,file:':memory:',quotes,bars:async()=>[],wall:async()=>({asof:OPEN/1000,indexes:[{name:'S&P 500',price:6000,pct:.5}],stocks:[{symbol:'NVDA',name:'NVIDIA',sector:'Technology',price:1,pct:1}],summary:{day:'2026-12-24',up:30,down:10,average:.4,gainers:['NVDA'],losers:[],sectors:[]}}),swap,now:()=>OPEN})
 const server=made.app.listen(49050,'127.0.0.1');await new Promise(r=>server.once('listening',r))
 t.after(()=>{server.closeAllConnections();server.close();made.store.close()})
 const s=sandbox(t,{env:{MEROVANT_URL:made.origin+'/mcp'},fetch})
 let r=await s.go('quote nvda 101');assert.equal(r.code,0,r.all)
 assert.match(r.out,/^101 USDC buys 1 NVDAon, \$101\.00 per token\. Fair price \$100\.00, so this is 1\.00% worse than fair\.\nClose  \[2Jto  fair\.\n$/)
 r=await s.go('quote KO');assert.equal(r.code,1);assert.match(r.err,/No pool/)
 r=await s.go('price NVDA AAPL');assert.match(r.out,/NVDA\s+\$101\.00\s+\+1\.00%/);assert.match(r.out,/AAPL.*\nSource: Yahoo Finance, may be delayed/)
 r=await s.go('price ZZZZ');assert.equal(r.code,1);assert.match(r.err,/find_stock/)
 r=await s.go('market');assert.match(r.out,/^Market open/);assert.match(r.out,/S&P 500/);assert.match(r.out,/Leaders:\s+NVDA \+1\.00%/);assert.match(r.out,/Rose 30, fell 10/)
 r=await s.go('tools');assert.match(r.out,/token_quote\s+Token price on Ethereum/);assert.doesNotMatch(r.out,/place_order/)
 r=await s.go('market',{color:true});assert.ok(r.out.includes('\x1b[1m'));r=await s.go('market',{color:true,env:{MEROVANT_URL:made.origin+'/mcp',NO_COLOR:'1'}});assert.ok(!r.out.includes('\x1b'))
 // A real key against the real handler.
 const {cookie}=await signIn(made.origin)
 const {token}=await (await fetch(made.origin+'/api/v1/keys',{method:'POST',headers:{cookie,origin:made.origin,'content-type':'application/json'},body:JSON.stringify({name:'CLI test',scopes:['read'],fund:null,days:7})})).json()
 const env={MEROVANT_URL:made.origin+'/mcp',MEROVANT_KEY:token}
 r=await s.go('connect cursor --yes',{env});assert.equal(r.code,0,r.all);assert.match(r.out,/Key works: CLI test \(read\)/);assert.ok(!r.all.includes(token))
 r=await s.go('connect codex --yes',{env:{...env,MEROVANT_KEY:FAKE}});assert.equal(r.code,1);assert.match(r.err,/wrong, expired or revoked/);assert.ok(!existsSync(s.codex))
})
test('a server that hangs or talks nonsense gives a clear message',async t=>{
 const s=sandbox(t)
 let r=await s.go('tools',{timeout:20,fetch:(u,o)=>new Promise((_,no)=>{const keep=setTimeout(()=>{},1000);o.signal.addEventListener('abort',()=>{clearTimeout(keep);no(o.signal.reason)})})});assert.equal(r.code,1);assert.match(r.err,/did not answer/)
 r=await s.go('tools',{fetch:async()=>new Response('<html>',{status:502})});assert.match(r.err,/HTTP 502/)
 r=await s.go('market',{fetch:async()=>new Response('{}')});assert.match(r.err,/unexpected/)
})
test('the real command in its own process, with a temporary home',t=>{
 const home=temp(t),env={...process.env,HOME:home,USERPROFILE:home};delete env.MEROVANT_KEY;delete env.MEROVANT_URL
 const go=(...a)=>spawnSync(process.execPath,[cli,...a],{env,cwd:home,encoding:'utf8',input:''})
 assert.equal(go('--version').stdout,VERSION+'\n')
 assert.equal(go('connect','cursor').status,2,'no terminal and no --yes')
 assert.equal(go('connect','cursor','--yes').status,0);assert.ok(existsSync(join(home,'.cursor','mcp.json')))
})
test('the package holds only what it needs',()=>{
 const npm=join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js'),args=['pack','--dry-run','--json']
 const out=execFileSync(existsSync(npm)?process.execPath:'npm',existsSync(npm)?[npm,...args]:args,{cwd:dirname(cli),encoding:'utf8'})
 assert.deepEqual(JSON.parse(out)[0].files.map(f=>f.path).sort(),['LICENSE','README.md','merovant.mjs','package.json'])
})
