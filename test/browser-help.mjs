// The page's own scripts in node:vm, with just enough of a browser around them. No DOM library, no network.
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {SYMBOLS} from '../server/config.mjs'
const file=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8')
const PAGE=[...file('index.html').matchAll(/<script src="([\w.-]+)"/g)].map(m=>m[1])
// Saved prices are downloaded on the first start and are not in the repository, so the tests bring their own, the same everywhere.
const DAY=86400,FROM=Date.UTC(2026,10,24)/1000,date=i=>new Date((FROM+i*DAY)*1000).toISOString().slice(0,10)
const SAVED={
 'snapshot.js':'const snapshot='+JSON.stringify(SYMBOLS.map((symbol,k)=>({symbol,time:FROM+21*DAY,values:Array.from({length:22},(_,i)=>({date:date(i),price:100+k+i,pct:1}))}))),
 'bars.js':'const barSnapshot='+JSON.stringify(Object.fromEntries(SYMBOLS.map((symbol,k)=>[symbol,Array.from({length:90},(_,i)=>[FROM+i*300,100+k,102+k,99+k,101+k])])))
}
const scripts=new Map(PAGE.map(name=>[name,new vm.Script(SAVED[name]??file(name),{filename:name})]))

// stubs: a script of the page replaced by the given text, for example saved prices that are empty.
export function browser({answers={},stubs={}}={}){
 const writes=[],ids=new Map(),timers={on:true}
 class Node{}
 class El extends Node{
  constructor(tag='div',id=''){super();Object.assign(this,{tagName:tag.toUpperCase(),id,kids:[],attrs:{},dataset:{},disabled:false,checked:false,hidden:false,value:'',isConnected:true,className:'',title:'',html:'',own:'',made:[],offsetTop:0,offsetLeft:0,offsetWidth:100,clientWidth:600,clientHeight:300,scrollTop:0,scrollLeft:0,scrollHeight:0})
   this.style={setProperty(){}};this.options=[]
   const classes=new Set();this.classList={add:(...c)=>c.forEach(x=>classes.add(x)),remove:(...c)=>c.forEach(x=>classes.delete(x)),contains:c=>classes.has(c),toggle:(c,on=!classes.has(c))=>{on?classes.add(c):classes.delete(c);return on}}
  }
  set innerHTML(html){
   html=String(html);writes.push(html);this.html=html;this.own='';this.kids=[]
   // Whatever had an id inside the old content is gone, and the new content brings its own.
   for(const e of this.made){e.isConnected=false;if(ids.get(e.id)===e)ids.delete(e.id)}
   this.made=[...html.matchAll(/<([a-z0-9]+)\b([^<>]*?\bid="([\w-]+)"[^<>]*)>/gi)].map(([,tag,rest,id])=>{const e=new El(tag,id);e.disabled=/\sdisabled(\s|=|$)/.test(rest);e.value=rest.match(/\bvalue="([^"]*)"/)?.[1]??'';ids.set(id,e);return e})
   // Empty children written right inside an element are there for code that walks them.
   for(const e of this.made){const inner=html.split('id="'+e.id+'"')[1]?.match(/^[^<>]*>((?:<(\w+)[^<>]*><\/\2>)+)/)?.[1];if(inner)e.kids=[...inner.matchAll(/<(\w+)/g)].map(m=>new El(m[1]))}
  }
  get innerHTML(){return this.html}
  insertAdjacentHTML(_,html){writes.push(String(html));this.html+=html}
  set textContent(t){this.own=String(t);this.kids=[];this.html=''}
  get textContent(){return this.own+this.kids.map(k=>typeof k==='string'?k:k.textContent).join('')}
  append(...k){this.kids.push(...k)}
  prepend(...k){this.kids.unshift(...k)}
  insertBefore(n){this.kids.push(n);return n}
  replaceChildren(...k){this.kids=[];this.own='';this.html='';this.kids.push(...k)}
  remove(){this.isConnected=false}
  get children(){return this.kids.filter(k=>typeof k!=='string')}
  get childNodes(){return this.kids}
  get childElementCount(){return this.children.length}
  get firstChild(){return this.children[0]||new El()}
  get lastChild(){return this.children.at(-1)||new El()}
  setAttribute(k,v){this.attrs[k]=String(v)}
  removeAttribute(k){delete this.attrs[k]}
  getAttribute(k){return this.attrs[k]??null}
  querySelector(){return this.stub??=new El()}
  querySelectorAll(){return []}
  addEventListener(){}
  focus(){} click(){} scrollIntoView(){} setSelectionRange(){} pause(){}
  play(){return Promise.resolve()}
  contains(){return false}
  closest(){return null}
  getBoundingClientRect(){return {left:0,top:0,width:600,height:300}}
  showModal(){this.open=true}
  close(){this.open=false}
 }
 const byId=id=>ids.get(id)||ids.set(id,new El('div',id)).get(id)
 const listeners={},created=[]
 const document={getElementById:byId,createElement:t=>{const e=new El(t);created.push(e);return e},createElementNS:(_,t)=>new El(t),querySelector:()=>new El(),querySelectorAll:()=>[],addEventListener(){},documentElement:new El('html'),readyState:'complete',hidden:false,activeElement:null,title:''}
 const observer=class{observe(){} disconnect(){}}
 const calls=[]
 const fetch=async(url,options)=>{
  const body=options?.body?JSON.parse(options.body):undefined;calls.push({url,body})
  const found=Object.entries(answers).find(([path])=>path===url)?.[1]
  const a=typeof found==='function'?await found(body,url):found
  if(a instanceof Response)return a
  return new Response(JSON.stringify(a??{error:'Not found'}),{status:a===undefined?404:200})
 }
 const store=new Map()
 const window={Node,El,document,fetch,console,Response,Request,URL,TextEncoder,TextDecoderStream,AbortController,Blob,performance,navigator:{userAgent:'test',platform:'test',maxTouchPoints:0,clipboard:{writeText:async()=>{}}},
  location:{protocol:'http:',host:'127.0.0.1:49300',pathname:'/',origin:'http://127.0.0.1:49300',hash:''},
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},
  matchMedia:()=>({matches:false,addEventListener(){}}),IntersectionObserver:observer,ResizeObserver:observer,MutationObserver:observer,Image:class extends El{constructor(){super('img')}},Event:class{constructor(type){this.type=type}},
  // Short waits pass at once. Long ones are the page's own refresh clocks, which a test does not want.
  setTimeout:(f,ms=0)=>ms<=10000&&timers.on?setImmediate(()=>{if(timers.on)f()}):0,clearTimeout:t=>t&&clearImmediate(t),setInterval:()=>0,clearInterval(){},requestAnimationFrame:()=>0,cancelAnimationFrame(){},
  addEventListener:(type,f)=>(listeners[type]??=[]).push(f),removeEventListener(){},dispatchEvent(){},scrollTo(){},innerWidth:1280,innerHeight:800,scrollY:0}
 window.window=window;window.self=window
 const context=vm.createContext(window)
 const run=code=>vm.runInContext(code,context)
 for(const name of PAGE)(name in stubs?new vm.Script(stubs[name],{filename:name}):scripts.get(name)).runInContext(context)
 return {run,window,document,$:byId,writes,calls,answers,created,listeners,store,El,stop:()=>{timers.on=false}}
}
export const settle=async(n=40)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r))}

// Every piece of server text in a test carries this: it tries to leave an attribute, a handler string and the text itself.
export const BAD=`z" onmouseover="pwn()" y="'<img src=x onerror=pwn()><a href="javascript:pwn()">\u202E');pwn();//`
const decode=s=>s.replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(n)).replace(/&quot;/g,'"').replace(/&amp;/g,'&')
// What a browser would make of the markup: nothing from that text may have become a tag, a handler or a script link.
export function harm(writes){
 const found=[]
 for(const html of writes){
  if(/<img src=x|<a href="javascript/i.test(html))found.push('markup: '+html.slice(Math.max(0,html.search(/<img src=x|<a href="javascript/i)-80),html.search(/<img src=x|<a href="javascript/i)+40))
  for(const [tag] of html.matchAll(/<[a-zA-Z][\w-]*(?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>/g))
   for(const [,name,a,b] of tag.matchAll(/\s([^\s"'<>\/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)){
    const value=decode(a??b)
    if(/^on/i.test(name)&&/pwn\s*\(/.test(value)||/^(href|src)$/i.test(name)&&/^\s*javascript:/i.test(value))found.push(name+' in '+tag.slice(0,160))
   }
 }
 return found
}
