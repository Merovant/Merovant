// The MCP page: issue and revoke agent keys, connect a client, see what each agent did.
const HOSTED=location.protocol==='https:',MCP_URL=(local?'http://127.0.0.1:48163':location.origin)+'/mcp'
const SCOPE_TEXT={
 read:['Read','Sees your funds, their receipts and your price watches.'],
 manage:['Manage','Starts funds, changes their rules, pauses a fund. The rules then write orders by themselves, and each one waits for your signature. It can tighten limits, never loosen them.'],
 propose:['Orders','Sees the tokenized stocks in your wallet and writes orders to buy or sell. An order does nothing until you sign it here.']
}
const CLIENTS={
 'Claude Code':['Run this in a terminal.',k=>`claude mcp add --transport http merovant ${MCP_URL} --header "Authorization: Bearer ${k}"`],
 'Claude web and phone':['',k=>publicUrl?`URL             ${publicUrl}\nSign-in method  API key\nSend as         Authorization: Bearer\nKey             ${k}`:'Public.cmd'],
 Cursor:['Add this to .cursor/mcp.json in your home folder.',k=>JSON.stringify({mcpServers:{merovant:{url:MCP_URL,headers:{Authorization:'Bearer '+k}}}},null,1)],
 'VS Code':['Add this to .vscode/mcp.json. VS Code asks for the key once and keeps it out of the file.',()=>JSON.stringify({inputs:[{type:'promptString',id:'merovant-key',description:'Merovant agent key',password:true}],servers:{merovant:{type:'http',url:MCP_URL,headers:{Authorization:'Bearer ${input:merovant-key}'}}}},null,1)],
 Codex:['Add this to ~/.codex/config.toml.',k=>`[mcp_servers.merovant]\nurl = "${MCP_URL}"\nhttp_headers = { Authorization = "Bearer ${k}" }`],
 'Gemini CLI':['Run this in a terminal.',k=>`gemini mcp add --transport http --header "Authorization: Bearer ${k}" merovant ${MCP_URL}`],
 Other:['Any client that supports Streamable HTTP and request headers.',k=>`URL     ${MCP_URL}\nHeader  Authorization: Bearer ${k}`]
}
// The same address without a key: public data only, nothing to create first.
const KEYLESS={
 'Claude Code':()=>`claude mcp add --transport http merovant ${MCP_URL}`,
 'Claude web and phone':()=>`URL  ${MCP_URL}`,
 Cursor:()=>JSON.stringify({mcpServers:{merovant:{url:MCP_URL}}},null,1),
 'VS Code':()=>JSON.stringify({servers:{merovant:{type:'http',url:MCP_URL}}},null,1),
 Codex:()=>`[mcp_servers.merovant]\nurl = "${MCP_URL}"`,
 'Gemini CLI':()=>`gemini mcp add --transport http merovant ${MCP_URL}`,
 Other:()=>`URL  ${MCP_URL}`
}
// Links these editors open themselves. Only for the address without a key: a key does not belong in a link.
const QUICK={
 Cursor:()=>'cursor://anysphere.cursor-deeplink/mcp/install?name=merovant&config='+encodeURIComponent(btoa(JSON.stringify({url:MCP_URL}))),
 'VS Code':()=>'vscode:mcp/install?'+encodeURIComponent(JSON.stringify({name:'merovant',type:'http',url:MCP_URL}))
}
const SKILL_URL=(local?'http://127.0.0.1:48163':location.origin)+'/skill/merovant'
const SKILL_SETUP={
 'macOS and Linux':`mkdir -p ~/.claude/skills/merovant && curl -fsSL ${SKILL_URL}/SKILL.md -o ~/.claude/skills/merovant/SKILL.md`,
 'Windows PowerShell':`New-Item -ItemType Directory -Force "$HOME\\.claude\\skills\\merovant" | Out-Null; Invoke-WebRequest -UseBasicParsing ${SKILL_URL}/SKILL.md -OutFile "$HOME\\.claude\\skills\\merovant\\SKILL.md"`
}
const PHRASES=[
 ['Use Merovant. Start with start_here and tell me what you can do.','Works with any key'],
 ['Use Merovant. What does 100 USDC of tokenized Nvidia cost right now, and is that a fair price?','Works without a key'],
 ['Use Merovant. Review my funds: what each one did, why, and which limit mattered.','Works with any key'],
 ['Use Merovant. Design a calm fund with two stocks and tight limits, explain its rules, and ask me before you start it.','Needs Manage'],
 ['Use Merovant. Look at the stocks in my wallet, tell me what they are worth, and write one order for me to sign if I agree.','Needs Orders']
]
let publicUrl=null,freshKey=null,keyless=null,client='Claude Code',skillSystem=/Win/.test(navigator.platform)?'Windows PowerShell':'macOS and Linux'
let pageDial=null,pageTerminal=null,agentCalls=[],refusedOnly=false
async function copyText(button,text){
 const was=button.dataset.label??=button.textContent
 try{await navigator.clipboard.writeText(text);button.textContent='Copied'}catch{button.textContent='Select the text and copy it'}
 setTimeout(()=>{if(button.isConnected)button.textContent=was},2000)
}
function connectBox(){
 const box=$('connectBox');if(!box)return
 const web=client==='Claude web and phone',free=(keyless??(!freshKey&&!user.address))&&(HOSTED||!web),token=freshKey?.token||'YOUR_KEY',[text,withKey]=CLIENTS[client],make=free?KEYLESS[client]:withKey
 const hint=!web?(free&&client==='VS Code'?'Add this to .vscode/mcp.json.':free&&client==='Other'?'Any client that supports Streamable HTTP.':text):free?'In Claude open Connectors and add a custom connector with this address. It then works on the phone too.':publicUrl?'In Claude open Connectors, add a custom connector and fill it in like this. It then works on the phone too.':'Claude connects from the cloud, so this computer needs a public address. Run Public.cmd in the project folder, then <button class="linkish" onclick="agentsView()">check again</button>.'
 const credit=free?'Without a key your AI reads the market and token prices. It cannot see your wallet or funds, and it cannot write orders.':HOSTED?'Anyone holding the key can use it until it expires, so treat it like a password. Revoke it below at any time.':web?'The public address opens MCP only, and only with a key. This site stays on your computer. Close the Public.cmd window to switch it off.':'This address works on this computer only.'
 box.innerHTML=`${freshKey?`<div class="newKey" role="status"><strong>Key for ${esc(freshKey.name)}</strong><p>The name appears in receipts. Copy the key now, the site keeps only a fingerprint and cannot show it again.</p><code id="keyText">${esc(freshKey.token)}</code><button class="solid" id="copyKey">Copy key</button></div>`:''}
 <div class="clients keyChoice" role="group" aria-label="Key">${[['With a key',false],['Without a key',true]].map(([t,v])=>`<button aria-pressed="${free===v}" ${v&&web&&!HOSTED?'disabled':''} onclick="keyless=${v};connectBox()">${t}</button>`).join('')}</div>
 <div class="clients" role="group" aria-label="Client">${Object.keys(CLIENTS).map(c=>`<button aria-pressed="${c===client}" onclick="client='${c}';connectBox()">${c}</button>`).join('')}</div>
 <p>${hint}</p><pre id="snippet">${esc(make(token))}</pre><button class="outline" id="copySnippet">Copy</button>${free&&QUICK[client]?` <a class="outline quickLink" href="${esc(QUICK[client]())}">Open in ${client}</a>`:''}
 <p class="credit">${freshKey||free?'':'YOUR_KEY is a placeholder. Create a key first and it is filled in here. '}${credit}</p>`
 $('copySnippet').onclick=e=>copyText(e.target,make(token))
 if(freshKey)$('copyKey').onclick=e=>copyText(e.target,freshKey.token)
}
function skillBox(){
 const box=$('skillBox');if(!box)return
 box.innerHTML=`<p>A short handbook for your AI. It learns the order of work, how to read limits and refusals, and when to ask you first.</p>
 <div class="bar"><a class="solid" href="${SKILL_URL}.zip" download>Download skill</a><a class="outline" href="${SKILL_URL}/SKILL.md" target="_blank" rel="noopener">Read it</a></div>
 <h4>Claude Code</h4><div class="clients" role="group" aria-label="System">${Object.keys(SKILL_SETUP).map(s=>`<button aria-pressed="${s===skillSystem}" onclick="skillSystem='${s}';skillBox()">${s}</button>`).join('')}</div>
 <pre id="skillCommand">${esc(SKILL_SETUP[skillSystem])}</pre><button class="outline" id="copySkill">Copy</button>
 <h4>Claude web and phone</h4><p>Download the zip. In Claude, open Settings, find Skills and upload it there.</p>`
 $('copySkill').onclick=e=>copyText(e.target,SKILL_SETUP[skillSystem])
}
function goStep(n){
 const step=$('step'+n);if(!step)return
 (n===1&&$('keyPath')||step).scrollIntoView({block:'start'});step.querySelector('h3').focus({preventScroll:true})
}
function drawPath(keys){
 const used=keys.filter(k=>k.used).sort((a,b)=>b.used-a.used)[0],ready=!!(freshKey||keys.length),done=[ready,!!used]
 const now=!ready?1:!used?2:3
 $('keyPath').innerHTML=['Create a key','Connect','Give it the skill','Say the first sentence'].map((t,i)=>`<li class="${done[i]?'done':i+1===now?'now':''}"><button onclick="goStep(${i+1})" ${i+1===now?'aria-current="step"':''}><b aria-hidden="true">${done[i]?'✓':i+1}</b><span>${t}${done[i]?'<i class="unseen">, done</i>':''}</span></button></li>`).join('')
 $('linkState').innerHTML=used?`<strong>Connected.</strong> ${esc(used.name)} last called ${dayTime(used.used)}. <button class="linkish" id="nextStep">Give it the skill</button>`:ready?'<strong>Waiting for the first call.</strong> Connect your AI, ask it anything about Merovant, then <button class="linkish" id="checkLink">check again</button>.':''
 if($('nextStep'))$('nextStep').onclick=()=>goStep(3)
 if($('checkLink'))$('checkLink').onclick=async e=>{e.target.disabled=true;await agentsView()}
}
function drawCalls(){
 const box=$('agentLog');if(!box)return
 const no=agentCalls.filter(c=>!c.ok).length,list=refusedOnly?agentCalls.filter(c=>!c.ok):agentCalls
 box.innerHTML=agentCalls.length?`<div class="logBar"><span>Last ${agentCalls.length} ${agentCalls.length===1?'call':'calls'}, newest first</span><div role="group" aria-label="Show calls"><button aria-pressed="${!refusedOnly}" onclick="refusedOnly=false;drawCalls()">All</button><button aria-pressed="${refusedOnly}" onclick="refusedOnly=true;drawCalls()">Refused · ${no}</button></div></div>
 <ol class="calls">${list.map(c=>`<li class="${c.ok?'':'refused'}"><time>${dayTime(c.at)}</time><strong>${esc(c.name)}</strong><code>${esc(c.tool)}</code><span>${c.ok?'<b aria-hidden="true">✓</b> ':'<b>✕ Refused.</b> '}${esc(c.note)}</span></li>`).join('')||'<li class="empty">Nothing was refused.</li>'}</ol>`:'<p class="empty">❯ No calls yet. Everything your AI does with a key appears here, refused steps too.</p>'
}
// The console stays mounted while the rest of the page refreshes, and stops when the page is left.
function agentsShell(){
 if($('agentsPage')&&pageDial)return
 leaveStage()
 ws.innerHTML=`<div id="agentsPage"><div class="agentsStage"><div class="agentsHead"><h2>Your AI, <em>at the dial</em></h2>
 <p>Every field is something your AI can ask Merovant. Turn the dial, run a tool, then connect your own AI. It writes orders, only you can sign them.</p><button class="solid" onclick="goStep(1)">Connect your AI <span aria-hidden="true">↓</span></button></div><div class="stageTabs" id="stageTabs" role="group" aria-label="Dial, chat or console"><button id="tabDial">Dial</button><button id="tabChat" hidden>Chat</button><button id="tabConsole">Console</button></div><div id="pageDial"></div><div id="pageChat" hidden></div><div id="pageTerm" hidden></div></div>
 <div class="agentsPaper"><div id="agentsBody"><p>Loading…</p></div></div></div>`
 pageDial=createDial();$('pageDial').append(pageDial.root)
 $('tabDial').onclick=()=>stage('dial');$('tabConsole').onclick=()=>{stage('console');pageTerminal.focus()}
 stage('dial')
 pageTerminal=createTerminal();$('pageTerm').append(pageTerminal.root);pageTerminal.greet()
 // The chat shows up only on a server that has it.
 chatStatus().then(s=>{
  if(!s.on||!$('agentsPage')||window.chatBox)return
  window.chatBox=createChat(s);$('pageChat').append(chatBox.root);$('tabChat').hidden=false
  $('tabChat').onclick=()=>{stage('chat');chatBox.focus()}
 })
}
function stage(now){
 if(!$('stageTabs'))return
 for(const [name,box,tab] of [['dial','pageDial','tabDial'],['chat','pageChat','tabChat'],['console','pageTerm','tabConsole']]){$(box).hidden=name!==now;$(tab).setAttribute('aria-pressed',String(name===now))}
}
function leaveStage(){pageTerminal?.destroy();pageTerminal=null;window.chatBox?.destroy();window.chatBox=null;pageDial?.destroy();pageDial=null}
window.useAgentsTerminal=first=>{
 if(location.hash!=='#mcp'||!pageTerminal||!$('agentsPage'))return false
 if(panel.open)panel.close()
 stage('console')
 pageTerminal.root.scrollIntoView({block:'center'});pageTerminal.focus();if(first)pageTerminal.run(first)
 return true
}
addEventListener('hashchange',()=>{if(location.hash!=='#mcp')leaveStage()})
async function agentsView(){
 const mark=++view
 agentsShell()
 if(local){
  $('agentsBody').innerHTML=`<h3 id="step1" tabindex="-1">Connect your AI</h3>${OFFLINE}<ol class="offlineSteps"><li>Create a key and choose what it may do.</li><li>Connect Claude, Cursor, VS Code or another MCP client.</li><li>Give it the Merovant skill.</li><li>Say: “${PHRASES[0][0]}”</li></ol>`
  return
 }
 let data,list
 try{[data,list]=await Promise.all([v1('keys'),v1('mine')])}catch(e){if(mark===view&&$('agentsBody')&&!$('keyForm')){$('agentsBody').innerHTML='<p>'+esc(e.message)+'</p><button class="outline" onclick="agentsView()">Try again</button>'}else say('feedback',e.message);return}
 if(mark!==view||location.hash!=='#mcp')return
 pageTerminal?.refresh();window.chatBox?.refresh()
 publicUrl=data.publicUrl;agentCalls=data.calls
 const open=list.filter(f=>f.status!=='closed'),nameOf=id=>list.find(f=>f.id===id)?.name||'one fund'
 if(!$('keyForm'))drawSteps()
 const pick=$('keyFund'),chosen=pick.value
 pick.innerHTML='<option value="">All my funds</option>'+open.map(f=>`<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')
 if(open.some(f=>f.id===chosen))pick.value=chosen
 const long=$('keyDays').querySelector('[value="90"]')
 if(user.address&&!long)$('keyDays').insertAdjacentHTML('beforeend','<option value="90">90 days</option>');else if(!user.address)long?.remove()
 $('makeKey').textContent=user.address?'Create key':'Connect wallet to create a key'
 connectBox();drawPath(data.keys);drawCalls()
 $('keyList').innerHTML=data.keys.map(k=>`<div class="record agentKey"><div><strong>${esc(k.name)}</strong><small>${k.scopes.map(s=>SCOPE_TEXT[s][0]).join(', ')} · ${k.fund?esc(nameOf(k.fund)):'all funds'} · ${k.used?'last used '+dayTime(k.used):'not used yet'} · until ${dayTime(k.until)}</small></div><button class="outline" onclick="revokeKey('${String(k.id).replace(/[^\w-]/g,'')}',this)" aria-label="Revoke ${esc(k.name)}">Revoke</button></div>`).join('')||'<p>No keys yet.</p>'
}
function drawSteps(){
 const title=(n,t)=>`<h3 tabindex="-1"><b aria-hidden="true">${n}</b>${t}</h3>`
 $('agentsBody').innerHTML=`<ol id="keyPath" aria-label="Four steps"></ol>
 <div class="agentGrid"><section id="step1">${title(1,'Create a key')}<p>Only to read prices? Then you need no key, go to step 2.</p>
 <form id="keyForm"><div class="fields"><label for="keyName"><span>Agent name</span><input id="keyName" maxlength="32" required minlength="2" value="My agent"></label>
 <label for="keyFund"><span>Works with</span><select id="keyFund"></select></label>
 <label for="keyDays"><span>Expires after</span><select id="keyDays"><option value="7">7 days</option><option value="30" selected>30 days</option></select></label></div>
 <div class="scopes">${Object.entries(SCOPE_TEXT).map(([k,[name,text]])=>`<label for="scope-${k}"><input type="checkbox" id="scope-${k}" ${k==='read'?'checked disabled':''}><span><strong>${name}</strong>${text}</span></label>`).join('')}</div>
 <button class="solid" id="makeKey">Create key</button><div id="feedback" role="status"></div></form>
 <p class="credit">No key can resume or close a fund, loosen a limit, or move money. Only you can, here on the site. With Orders an agent writes an order, and only your signature makes it real.</p></section>
 <section id="step2">${title(2,'Connect')}<div id="connectPart"><div id="connectBox"></div><p id="linkState" role="status"></p></div></section>
 <section id="step3">${title(3,'Give it the skill')}<div id="skillBox"></div></section>
 <section id="step4">${title(4,'Say the first sentence')}<p>Copy one into your AI. The first one makes it look around before it does anything.</p>
 <ul class="phrases">${PHRASES.map(([t,note],i)=>`<li><q>${t}</q><small>${note}</small><button class="outline" data-phrase="${i}" aria-label="Copy sentence ${i+1}">Copy</button></li>`).join('')}</ul></section></div>
 <h3>Active keys</h3><div id="keyList"></div>
 <h3>What agents did</h3><div id="agentLog"></div><p class="credit">The last 40 calls. The journal is kept for 30 days.</p>`
 skillBox()
 for(const b of ws.querySelectorAll('[data-phrase]'))b.onclick=()=>copyText(b,PHRASES[b.dataset.phrase][0])
 $('keyForm').onsubmit=async e=>{
  e.preventDefault();const b=$('makeKey');if(b.disabled)return
  if(!user.address)return login()
  b.disabled=true;say('feedback','')
  const name=$('keyName').value.trim(),body={name,scopes:Object.keys(SCOPE_TEXT).filter(k=>$('scope-'+k).checked&&!$('scope-'+k).disabled||k==='read'),fund:$('keyFund').value||null,days:Number($('keyDays').value)}
  try{
   freshKey={name,...await v1('keys',body)};keyless=false
   await agentsView();say('feedback','Key created. It is shown once, in step 2.');goStep(2)
  }catch(e){say('feedback',e.message)}
  b.disabled=false
 }
}
async function revokeKey(id,button){
 button.disabled=true
 try{await v1('keys/'+id+'/revoke',{});if(freshKey?.id===id)freshKey=null;say('feedback','');agentsView()}catch(e){button.disabled=false;button.textContent='Try again';button.title=e.message}
}
