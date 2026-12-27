const $=id=>document.getElementById(id), local=location.protocol==='file:', panel=$('panel')
let user={list:[]}
const ico=n=>`<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`
function modal(html,consoleMode=false){
 panel.className=consoleMode?'console':''
 $('body').innerHTML=html
 panel.showModal()
 panel.scrollTop=0
}
function draw(){
 $('account').textContent=user.address?user.address.slice(0,6)+'…'+user.address.slice(-4):'Connect wallet'
 renderDirectory()
}
async function api(action,data={}){
 let r
 try{r=await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})}
 catch{throw Object.assign(Error('No connection. Check the internet and try again.'),{status:0})}
 if(!r.ok)throw Object.assign(Error('Request failed'),{status:r.status})
 return r.json()
}
let saving=false
async function save(symbol){
 if(!user.address)return login(symbol)
 if(saving)return
 saving=true
 try{user=await api('toggle',{symbol});draw()}
 catch(e){
  if(e.status===401){user={list:[]};directory('all');login(symbol)}
  else modal('<h2>Watchlist</h2><p>The watchlist did not change. Try again in a moment.</p>')
 }finally{saving=false}
}
// Wallets announce themselves (EIP-6963). A provider is kept with the name and icon it gave.
const providers=new Map()
function rememberWallet(provider,info={}){
 if(!provider?.request||providers.has(provider))return
 providers.set(provider,{name:String(info.name||'Browser wallet').slice(0,40),icon:/^data:image\//.test(info.icon)?info.icon:'',rdns:String(info.rdns||'browser')})
 // Signing in is tied to one address, so another account in the same wallet ends the session.
 provider.on?.('accountsChanged',async accounts=>{
  if(!user.address||localStorage.getItem('wallet')!==providers.get(provider).rdns||accounts?.[0]?.toLowerCase()===user.address.toLowerCase())return
  await signOut().catch(()=>{})
  if(panel.open)panel.close()
 })
 if($('walletList'))login(walletThen)
}
window.addEventListener('eip6963:announceProvider',e=>rememberWallet(e.detail?.provider,e.detail?.info))
window.dispatchEvent(new Event('eip6963:requestProvider'))
// Older wallets never announce themselves. Without this, their account changes would go unnoticed after a reload.
setTimeout(()=>{if(!providers.size&&window.ethereum)rememberWallet(window.ethereum)},500)
function refreshViews(){
 draw()
 if(location.hash==='#control')controlView()
 if(location.hash==='#mcp')agentsView()
 if(location.hash==='#portfolio')portfolio()
 loadHeld().then(drawTicket)
 forgetReal();tokenDesk.info=null // who may place real orders depends on the wallet
 if(!$('landing').hidden)liveList()
 if(location.hash.startsWith('#trade'))ticket()
}
async function signOut(){user=await api('logout');localStorage.removeItem('wallet');directory('all');refreshViews()}
function walletError(e){
 if(e?.code===4001||e?.code==='ACTION_REJECTED')return 'You declined the request in the wallet. Nothing was signed.'
 if(e?.code===-32002)return 'The wallet already has a request open. Open the wallet and answer it there.'
 if(e?.step==='verify')return 'The request expired or the signature did not match. Try again. Smart contract wallets are not supported yet, so please use a regular account.'
 if(e?.step==='account')return 'The account changed while signing. Try again with the account you want.'
 if(e?.step==='empty')return 'The wallet did not share an account. Unlock it and try again.'
 if(e?.status===429)return 'Too many attempts. Wait a minute and try again.'
 if(e?.status===0||e?.status>=500)return 'The server did not answer. Check the connection and try again.'
 return 'The wallet did not connect. Unlock it and try again.'
}
const walletStep=name=>Object.assign(Error(name),{step:name})
async function connectWallet(provider,then){
 const info=providers.get(provider),status=$('status'),buttons=[...document.querySelectorAll('#walletList button')]
 const request=(method,params=[])=>provider.request({method,params})
 buttons.forEach(b=>b.disabled=true)
 try{
  status.textContent='Choose an account in '+info.name+'…'
  const [address]=await request('eth_requestAccounts')
  if(!address)throw walletStep('empty')
  const chain=Number(await request('eth_chainId')),{nonce,message}=await api('challenge',{address,chain})
  status.textContent='Now sign the message in '+info.name+'. It is free and moves nothing.'
  const hex='0x'+Array.from(new TextEncoder().encode(message),x=>x.toString(16).padStart(2,'0')).join('')
  const signature=await request('personal_sign',[hex,address])
  if((await request('eth_accounts'))[0]?.toLowerCase()!==address.toLowerCase())throw walletStep('account')
  try{user=await api('verify',{nonce,signature})}catch(e){throw e.status===401?walletStep('verify'):e}
  localStorage.setItem('wallet',info.rdns)
  refreshViews()
  if(!status.isConnected||!panel.open)return
  if(then!==undefined){panel.close();await save(then)}else login()
 }catch(e){status.textContent=walletError(e);buttons.forEach(b=>b.disabled=false)}
}
let walletThen
function login(then){
 walletThen=then
 if(user.address){
  modal(`<small>Signed in</small><h2>Your wallet</h2><p class="address">${esc(user.address)}</p><p>Your orders, funds, agent keys and watchlist are kept under this address.</p><p id="status" role="status"></p><div class="bar"><button class="solid" id="myFunds">My funds</button><button id="copyAddress">Copy address</button><button id="sign">Sign out</button></div><p class="credit">Signing in never moves anything. Buying or selling a stock is always a separate request that you confirm in the wallet. Nobody from Merovant will ask for your recovery phrase.</p>`)
  $('myFunds').onclick=()=>{panel.close();location.hash='control'}
  $('copyAddress').onclick=async()=>{try{await navigator.clipboard.writeText(user.address);$('status').textContent='Address copied.'}catch{$('status').textContent='Select the address above to copy it.'}}
  $('sign').onclick=async()=>{try{await signOut();panel.close()}catch{$('status').textContent='Sign-out did not complete. Please try again.'}}
  return
 }
 if(!providers.size&&window.ethereum)rememberWallet(window.ethereum)
 const found=!local&&providers.size,phone=/Android|iPhone|iPad/i.test(navigator.userAgent)||navigator.maxTouchPoints>1&&/Mac/.test(navigator.platform)
 const site=location.host+location.pathname,url=encodeURIComponent(location.origin+'/')
 const links=local?[]:phone?[['Open in MetaMask','https://metamask.app.link/dapp/'+site],['Open in Coinbase Wallet','https://go.cb-w.com/dapp?cb_url='+url],['Open in Trust Wallet','https://link.trustwallet.com/open_url?coin_id=60&url='+url]]:[['Get MetaMask','https://metamask.io/download/'],['Get Rabby','https://rabby.io/'],['Get Coinbase Wallet','https://www.coinbase.com/wallet/downloads']]
 modal(`<small>Free · No transaction</small><h2>Connect wallet</h2><p>${local?'This is an offline copy. Open the site itself to sign in.':found?'Sign one message to see your stocks, sign orders, and keep your funds under your address.':phone?'Open Merovant inside your wallet app, then connect there.':'No wallet found in this browser. Install one, then reload the page.'}</p><p id="status" role="status"></p><div id="walletList"></div><p class="credit">Works with regular Ethereum accounts. Connecting asks for one signature and moves nothing. Nobody from Merovant will ask for your recovery phrase.</p>`)
 const list=$('walletList')
 if(found)for(const [provider,info] of providers){
  const b=document.createElement('button'),name=document.createElement('span')
  if(info.icon){const img=new Image();img.src=info.icon;img.alt='';b.append(img)}else b.innerHTML=ico('wallet')
  name.textContent=info.name;b.append(name);b.onclick=()=>connectWallet(provider,then);list.append(b)
 }
 else for(const [text,href] of links){
  const a=document.createElement('a');a.href=href;a.textContent=text+' ↗'
  if(!phone){a.target='_blank';a.rel='noopener'}
  list.append(a)
 }
}
let seq=0
async function rpc(method,params,{signal,trace}={}){
 const notice=method.startsWith('notifications/'),started=performance.now()
 const call={request:{jsonrpc:'2.0',...(notice?{}:{id:++seq}),method,params}}
 trace?.push(call)
 const r=await fetch('/mcp',{method:'POST',signal,headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify(call.request)}),text=await r.text()
 let answer=null
 try{answer=JSON.parse(text)}catch{}
 if(answer)Object.assign(call,{response:answer,ms:Math.round(performance.now()-started),bytes:new Blob([text]).size})
 if(!r.ok||answer?.error||!notice&&!answer)throw Error(answer?.error?.message||'The server did not accept that. Try again in a moment.')
 return answer?.result
}
// On the MCP page the console is already there, everywhere else it opens in the side panel.
function terminal(first=''){
 if(!window.useAgentsTerminal?.(first))openTerminal(first)
}
const sky=$('home')
$('dusk').onclick=()=>{
 const dark=sky.classList.toggle('evening')
 $('dusk').setAttribute('aria-pressed',String(dark))
 $('dusk').innerHTML=dark?ico('sun'):moon
 document.documentElement.classList.toggle('dusk',dark)
 window.toneHeader?.()
}
const moon=$('dusk').innerHTML
document.querySelector('.stars').innerHTML=Array.from({length:32},(_,i)=>'<span style="left:'+Math.random()*100+'%;top:'+Math.random()*55+'%;animation-delay:-'+i%7+'s"></span>').join('')
if(!local)api('session').then(async u=>{
 if(document.readyState==='loading')await new Promise(r=>addEventListener('DOMContentLoaded',r,{once:true})) // the views live in later scripts
 user=u;refreshViews()}).catch(()=>{})
// Signed in, out or expired in another tab: catch up when this one is looked at again.
document.addEventListener('visibilitychange',async()=>{
 if(local||document.hidden||panel.open)return
 try{const u=await api('session');if(u.address===user.address)return;user=u;refreshViews()}catch{}
})

