// Checks that the documentation matches the repository: links, anchors, images and the MCP tools. No network.
// Run: node scripts/check-docs.mjs
import {existsSync,readdirSync,readFileSync,statSync} from 'node:fs'
import {createServer} from 'node:net'
import {dirname,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Wallet} from 'ethers'
import {createApp} from '../server.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const problems=[]
const read=path=>readFileSync(join(root,path),'utf8')
const markdown=(dir='')=>readdirSync(join(root,dir),{withFileTypes:true}).flatMap(e=>{
 const path=dir?dir+'/'+e.name:e.name
 if(e.isDirectory())return ['node_modules','.git','data'].includes(e.name)?[]:markdown(path)
 return e.name.endsWith('.md')?[path]:[]
})

// ---- Links, anchors and images
const noFences=text=>text.replace(/^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1[ \t]*$/gm,'')
// The names GitHub gives to headings.
function anchors(path){
 const seen=new Map(),all=new Set()
 for(const [,title] of noFences(read(path)).matchAll(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm)){
  const slug=title.replace(/\[([^\]]*)\]\([^)]*\)/g,'$1').toLowerCase().replace(/[^\p{L}\p{N}_\- ]/gu,'').replaceAll(' ','-')
  const n=seen.get(slug)||0
  seen.set(slug,n+1);all.add(n?slug+'-'+n:slug)
 }
 return all
}
// existsSync ignores letter case on Windows and macOS, GitHub and Linux do not.
function exists(path){
 let at=root
 for(const part of relative(root,path).split(sep).filter(Boolean)){
  if(part==='..'||!existsSync(at)||!statSync(at).isDirectory()||!readdirSync(at).includes(part))return false
  at=join(at,part)
 }
 return true
}
const files=markdown()
for(const file of files){
 const text=noFences(read(file)).replace(/`[^`\n]*`/g,'')
 const targets=[...text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g),...text.matchAll(/\b(?:href|src)="([^"]+)"/g)].map(m=>m[1])
 for(const target of targets){
  if(/^[a-z][a-z0-9+.-]*:/i.test(target))continue
  const bad=why=>problems.push(file+': '+target+' '+why)
  // Links such as ../../actions work on github.com only: two steps up leave /blob/<branch>.
  const web=target.match(/^((?:\.\.\/)+)actions(?:\/workflows\/([\w.-]+?\.yml)(?:\/badge\.svg)?)?$/)
  if(web){
   if(web[1].length/3!==file.split('/').length+1)bad('has the wrong number of ../')
   if(web[2]&&!exists(join(root,'.github','workflows',web[2])))bad('names a workflow that does not exist')
   continue
  }
  const [path,anchor]=target.split('#'),full=path?resolve(root,dirname(file),decodeURIComponent(path)):join(root,file)
  if(!exists(full)){bad('does not exist');continue}
  if(anchor&&full.endsWith('.md')&&!anchors(relative(root,full).replaceAll(sep,'/')).has(anchor))bad('has no such heading')
 }
}

// ---- MCP tools: what the server offers against what docs/MCP.md and README.md say
const free=await new Promise(done=>{const s=createServer().listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>done(port))})})
const made=createApp({port:free,file:':memory:'})
const server=made.app.listen(free,'127.0.0.1')
await new Promise((done,fail)=>server.once('listening',done).once('error',fail))
try{
 let cookie=''
 const post=(path,body,headers={})=>fetch(made.origin+path,{method:'POST',headers:{origin:made.origin,cookie,'content-type':'application/json',...headers},body:JSON.stringify(body)})
 const keep=r=>{cookie=r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');return r}
 const tools=async headers=>(await (await post('/mcp',{jsonrpc:'2.0',id:1,method:'tools/list'},{accept:'application/json, text/event-stream',...headers})).json()).result.tools.map(t=>t.name)
 const wallet=Wallet.createRandom()
 const {nonce,message}=await (keep(await post('/api/challenge',{address:wallet.address,chain:1}))).json()
 keep(await post('/api/verify',{nonce,signature:await wallet.signMessage(message)}))
 const {token}=await (await post('/api/v1/keys',{name:'docs check',scopes:['read','manage','propose'],fund:null,days:7})).json()
 cookie=''
 const open=await tools(),full=await tools({authorization:'Bearer '+token})
 const documented=[...read('docs/MCP.md').matchAll(/^\| `([a-z_]+)` \|/gm)].map(m=>m[1])
 for(const name of full)if(!documented.includes(name))problems.push('docs/MCP.md: the tool '+name+' is not documented')
 for(const name of documented)if(!full.includes(name))problems.push('docs/MCP.md: documents '+name+', which the server does not have')
 const said=read('README.md').match(/(\d+) without a key, (\d+) with every permission/)
 if(!said)problems.push('README.md: the tool counts are gone')
 else if(+said[1]!==open.length||+said[2]!==full.length)problems.push(`README.md: says ${said[1]} and ${said[2]} tools, the server has ${open.length} and ${full.length}`)
}finally{
 server.closeAllConnections();server.close();made.store.close()
}

for(const p of problems)console.error(p)
console.log(problems.length?problems.length+' problems in the documentation':'Documentation checked: '+files.length+' files, links and MCP tools are in order')
process.exitCode=problems.length?1:0
