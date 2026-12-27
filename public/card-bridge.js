// Runs inside a card in the chat of an AI client. Talks to that client only, by messages, as MCP Apps describes.
(()=>{
const host=window.parent,waiting=new Map(),slot=document.getElementById('card'),site=document.body.dataset.site
let last=0,tool=document.body.dataset.tool,allowed={}
const post=m=>host.postMessage({jsonrpc:'2.0',...m},'*')
const ask=(method,params)=>new Promise((ok,no)=>{const id=++last;waiting.set(id,{ok,no});post({id,method,params});setTimeout(()=>{if(waiting.delete(id))no(Error('No answer'))},60000)})
const dataOf=r=>{const text=r?.content?.find(c=>c.type==='text')?.text;if(r?.structuredContent)return r.structuredContent;try{return JSON.parse(text)}catch{return {error:text||'No answer'}}}
const context={
 get call(){return allowed.serverTools?async(name,args)=>dataOf(await ask('tools/call',{name,arguments:args})):null},
 get open(){return allowed.openLinks?path=>ask('ui/open-link',{url:site+path}).catch(()=>{}):null}
}
const show=(name,data)=>{tool=name;slot.replaceChildren(merovantCard(name,data,{...context,call:context.call,open:context.open,show}))}
addEventListener('message',e=>{
 const m=e.data;if(e.source!==host||m?.jsonrpc!=='2.0')return
 if(m.id!==undefined&&!m.method){const w=waiting.get(m.id);waiting.delete(m.id);if(w)m.error?w.no(Error(m.error.message||'Refused')):w.ok(m.result);return}
 if(m.method==='ui/notifications/tool-result')show(tool,dataOf(m.params))
 else if(m.method==='ui/notifications/tool-cancelled')show(tool,{error:'The request was stopped.'})
 else if(m.id!==undefined)m.method==='ui/resource-teardown'||m.method==='ping'?post({id:m.id,result:{}}):post({id:m.id,error:{code:-32601,message:'Not supported'}})
})
slot.append(merovantCard.waiting())
let size=''
new ResizeObserver(()=>{const width=Math.ceil(slot.scrollWidth),height=Math.ceil(slot.getBoundingClientRect().height),now=width+'x'+height;if(size!==now&&allowed.ready){size=now;post({method:'ui/notifications/size-changed',params:{width,height}})}}).observe(slot)
ask('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'merovant-card',version:'1.0.0'},appCapabilities:{availableDisplayModes:['inline']}}).then(r=>{
 allowed={...r?.hostCapabilities,ready:true};post({method:'ui/notifications/initialized',params:{}})
 post({method:'ui/notifications/size-changed',params:{width:Math.ceil(slot.scrollWidth),height:Math.ceil(slot.getBoundingClientRect().height)}})
}).catch(()=>{})
})()
