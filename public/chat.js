// The chat with Claude on the MCP page. The model runs on the server under the key of the site, with the same tools an outside agent gets.
// Everything the model writes is text: it goes in as text nodes, never as markup.
{
const make=(tag,cls,...kids)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.append(...kids.filter(k=>k!==null&&k!==undefined));return n}
const button=(cls,text,run)=>{const b=make('button',cls,text);b.type='button';b.onclick=run;return b}
const STARTS=['What can you do for me here?','Is 100 USDC of Nvidia a fair price right now?','What do I own, and what is it worth?','Write an order to buy 50 USDC of Apple']
// Bold is the only markup that is shown. The rest stays as it was written.
function write(box,text){box.replaceChildren(...text.split(/(\*\*[^*\n]+\*\*)/).map(p=>/^\*\*[^*]+\*\*$/.test(p)?make('b','',p.slice(2,-2)):p.replace(/^#{1,4} /gm,'').replace(/^[-*] /gm,'· ')))}
// The page may be drawn again while an answer is on its way, so the conversation lives here.
let talk={id:null,said:[],busy:false},owner=null
window.chatStatus=async()=>{if(local)return {on:false};try{const r=await fetch('/api/v1/chat');return r.ok?await r.json():{on:false}}catch{return {on:false}}}
window.createChat=state=>{
 let dead=false
 const lamp=make('span','tLamp on'),name=make('span','tState'),fresh=button('cNew','New chat',()=>{if(talk.busy)return;talk={id:null,said:[],busy:false};draw();input.focus()})
 const log=make('div','tLog cLog'),input=make('textarea'),go=make('button','tGo','Send ↵'),form=make('form','tForm',input,go),hint=make('div','tHint')
 const root=make('div','term chatBox',make('div','tBar',make('div','tStatus',lamp,name),fresh),log,form,hint)
 log.setAttribute('role','log');log.setAttribute('aria-label','Conversation');log.tabIndex=0
 Object.assign(input,{rows:1,maxLength:2000,placeholder:'Write a message',id:'chatLine'});input.setAttribute('aria-label','Message')
 const near=()=>log.scrollHeight-log.scrollTop-log.clientHeight<90,down=()=>{log.scrollTop=log.scrollHeight}
 function bubble(m){
  const text=make('div','cText'),steps=make('div','cSteps'),extra=make('div','cExtra'),box=make('div','cMsg '+m.by,make('span','cBy',m.by==='me'?'You':'Claude'),steps,text,extra)
  m.show=()=>{
   if(dead)return
   const follow=near()
   write(text,m.text);steps.replaceChildren(...m.steps.map(s=>make('span','',s)))
   extra.replaceChildren(...(m.orders||[]).map(()=>{const a=make('a','cOrder',make('b','','Order written'),make('span','','Check it and sign in Portfolio →'));a.href='#portfolio';return a}),...(m.error?[make('p','cError',m.error)]:[]),...(m.waiting?[make('span','cWait',m.steps.length?'Working…':'Thinking…')]:[]))
   if(follow)down()
  }
  m.show();return box
 }
 function draw(){
  if(dead)return
  const signed=!!user.address
  if(owner!==(user.address||null)){owner=user.address||null;talk={id:null,said:[],busy:false}}
  name.textContent=state.model+' · '+(signed?'your wallet, and nothing is signed for you':'connect your wallet to start')
  fresh.hidden=!talk.said.length
  log.replaceChildren(...(talk.said.length?talk.said.map(bubble):[make('div','cHello',make('span','tTitle','Ask Claude'),
   make('p','','It reads live prices, your wallet and your funds, and it can write an order. An order does nothing until you sign it.'),
   signed?make('div','cStarts',...STARTS.map(s=>button('cStart',s,()=>send(s)))):button('solid','Connect wallet',()=>login()))]))
  input.disabled=!signed||!!state.resting;settle();down()
 }
 function settle(){
  if(dead)return
  const none=state.resting||state.left===0
  go.disabled=talk.busy||input.disabled||none
  hint.replaceChildren(make('span','',state.resting?'The chat has reached its limit for today. It opens again at midnight UTC.':state.left===undefined?'Your messages go to Anthropic, the maker of Claude. Never write keys here.':state.left+' of '+state.perDay+' messages left today · Messages go to Anthropic. Never write keys here.'))
 }
 async function send(text){
  text=text.trim();if(!text||talk.busy||go.disabled)return
  const here=talk,mine={by:'me',text,steps:[]},reply={by:'ai',text:'',steps:[],orders:[],waiting:true}
  if(!here.said.length)log.replaceChildren()
  here.said.push(mine,reply);here.busy=true;input.value='';grow();log.append(bubble(mine),bubble(reply));fresh.hidden=false;settle();down()
  let over=false,ended=false
  const event=e=>{
   if(e.type==='start')here.id=e.chat
   else if(e.type==='text')reply.text+=e.text
   else if(e.type==='tool')reply.steps.push(e.title)
   else if(e.type==='order')reply.orders.push(e.id)
   else if(e.type==='error'){reply.error=e.error;ended=true}
   else if(e.type==='end'){over=e.over;ended=true}
   if(e.left!==undefined)state.left=e.left
   if(ended)reply.waiting=false
   reply.show()
  }
  try{
   const r=await fetch('/api/v1/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,...(here.id?{chat:here.id}:{})})})
   if(!r.ok){
    const data=await r.json().catch(()=>({}))
    if(r.status===401&&user.address)sessionOver()
    // Nothing was sent, so the text goes back to the person.
    if(!dead&&!input.value&&r.status!==404){input.value=text;grow()}
    if(r.status===404||r.status===409&&/too long/.test(data.error))here.id=null
    throw Error(data.error||'The chat did not answer. Try again')
   }
   const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();let rest=''
   for(;;){
    const {value,done}=await reader.read();if(done)break
    const lines=(rest+value).split('\n');rest=lines.pop()
    for(const l of lines)if(l)event(JSON.parse(l))
   }
   if(!ended)throw Error('The connection was lost. If an order was written, it waits in Portfolio')
  }catch(e){reply.waiting=false;reply.error=e instanceof TypeError?'No connection. Check the internet and try again.':e.message}
  // The server no longer carries a chat this long. The next message starts a new one.
  if(over){here.id=null;reply.error='This chat is full. Your next message starts a new one.'}
  here.busy=false;reply.show();window.chatBox?.settle()
 }
 function grow(){input.style.height='auto';input.style.height=Math.min(input.scrollHeight,150)+'px'}
 input.oninput=grow
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send(input.value)}}
 form.onsubmit=e=>{e.preventDefault();send(input.value)}
 draw()
 return {root,send,settle,focus(){if(matchMedia('(pointer:fine)').matches)input.focus({preventScroll:true})},
  async refresh(){if(owner!==(user.address||null)){const s=await chatStatus();if(s.on)state=s;draw()}},
  destroy(){dead=true;root.remove()}}
}
}
