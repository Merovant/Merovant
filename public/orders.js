// Real orders for tokenized stocks: review, allowance, signature, news about the order, and what the wallet holds.
// The server prepares, this page checks the text once more, and only the wallet can sign.
const USDC_CONTRACT='0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',COW_SETTLEMENT='0x9008d19f58aabd9ed0d60971565aa8510560ab41',COW_RELAYER='0xc92e8bdf79f0507f65a392b0ab4667716bfe0110'
// What a signature may name is written here, not taken from an answer. test/browser-orders compares it with server/tokens.mjs and server/cow.mjs.
const APP_DATA='0x26d3cd075e5269640ec4e9db2e0a8f438dc2f1f33c840204a29608cbc0bcdf47'
const TOKEN_AT={NVDA:'0x2d1f7226bd1f780af6b9a49dcc0ae00e8df4bdee',AAPL:'0x14c3abf95cb9c93a8b82c1cdcb76d72cb87b2d4c',MSFT:'0xb812837b81a3a6b81d7cd74cfb19a7f2784555e5',AVGO:'0x0d54d4279b9e8c54cd8547c2c75a8ee81a0bcae8',ORCL:'0x8a23c6baadb88512b30475c83df6a63881e33e1e',AMD:'0x0c1f3412a44ff99e40bf14e06e5ea321ae7b3938',CRM:'0x55720ef5b023fd043ae5f8d2e526030207978950',PLTR:'0x0c666485b02f7a87d21add7aeb9f5e64975aa490',INTC:'0xfda09936dbd717368de0835ba441d9e62069d36f',IBM:'0x25d3f236b2d61656eebdea86ac6d42168e340011',AMZN:'0xbb8774fb97436d23d74c1b882e8e9a69322cfd31',GOOGL:'0xba47214edd2bb43099611b208f75e4b42fdcfedc',META:'0x59644165402b611b350645555b50afb581c71eb2',NFLX:'0x032dec3372f25c41ea8054b4987a7c4832cdb338',UBER:'0x5bcd8195e3ef58f677aef9ebc276b5087c027050',SHOP:'0x908266c1192628371cff7ad2f5eba4de061a0ac5',JPM:'0x03c1ec4ca9dbb168e6db0def827c085999cbffaf',BAC:'0x576e9ca70e3a040c00d8139b0665a2b7b7b64844',GS:'0xdb57d9c14e357fc01e49035a808779df41e9b4e2',V:'0xac37c20c1d0e5285035e056101a64e263ff94a41',MA:'0xa29dc2102dfc2a0a4a5dcb84af984315567c9858',BLK:'0x7a0f89c1606f71499950aa2590d547c3975b728e',COIN:'0xf042cfa86cf1d598a75bdb55c3507a1f39f9493b',TSLA:'0xf6b1117ec07684d3958cad8beb1b302bfd21103f',WMT:'0x82106347ddbb23ce44cf4ce4053ef1adf8b9323b',COST:'0x0c8276e4fec072cf7854be69c70f7773d1610857',KO:'0x74a03d741226f738098c35da8188e57aca50d146',MCD:'0x4c82c8cd9a218612dce60b156b73a36705645e3b',NKE:'0xd8e26fcc879b30cb0a0b543925a2b3500f074d81',DIS:'0xc3d93b45249e8e06cfeb01d25a96337e8893265d',LLY:'0xf192957ae52db3eb088654403cc2eded014ae556',JNJ:'0xdd0e1e6162666a210905ffe8d368661b313c00e9',UNH:'0x075756f3b6381a79633438faa8964946bf40163d',PFE:'0x06954faa913fa14c28eb1b2e459594f22f33f3de',XOM:'0xf05ad9840924ea6f977ebccb3b1da87e31dcd0b4',CVX:'0x8f3e41b378ae010c46d255f36bfc1d303b52dceb',CAT:'0xf719b02079e0faa5450392da2d3e11a1e5b0eadb',BA:'0x57270d35a840bc5c094da6fbeca033fb71ea6ab0',GE:'0xd904bcf89b7cedf5c89f9df7e829191d695f847e'}
const typed=s=>s.split(',').map(x=>{const [type,name]=x.split(' ');return {name,type}})
const DOMAIN_TYPE=typed('string name,string version,uint256 chainId,address verifyingContract'),DOMAIN={name:'Gnosis Protocol',version:'v2',chainId:1,verifyingContract:COW_SETTLEMENT}
const SIGN_TYPES={Order:typed('address sellToken,address buyToken,address receiver,uint256 sellAmount,uint256 buyAmount,uint32 validTo,bytes32 appData,uint256 feeAmount,string kind,bool partiallyFillable,string sellTokenBalance,string buyTokenBalance'),OrderCancellations:typed('bytes[] orderUids')}
const MESSAGE_KEYS={Order:SIGN_TYPES.Order.map(f=>f.name),OrderCancellations:['orderUids']}
const sameKeys=(x,keys)=>!!x&&typeof x==='object'&&Object.keys(x).sort().join()===[...keys].sort().join()
const fields=list=>Array.isArray(list)&&list.map(f=>f?.type+' '+f?.name).join()
// The whole typed text, not only the numbers in it: another domain, type list or extra field would make the signature mean something else.
function exactShape(sign,primary){
 const d=sign?.domain,t=sign?.types
 return sign?.primaryType===primary&&sameKeys(sign,['types','primaryType','domain','message'])&&sameKeys(d,Object.keys(DOMAIN))&&d.name===DOMAIN.name&&d.version===DOMAIN.version&&d.chainId===1&&low(d.verifyingContract)===COW_SETTLEMENT
  &&sameKeys(t,['EIP712Domain',primary])&&fields(t.EIP712Domain)===fields(DOMAIN_TYPE)&&fields(t[primary])===fields(SIGN_TYPES[primary])&&sameKeys(sign.message,MESSAGE_KEYS[primary])
}
// What goes to the wallet is put together here.
const toWallet=(primary,message)=>({types:{EIP712Domain:DOMAIN_TYPE,[primary]:SIGN_TYPES[primary]},primaryType:primary,domain:DOMAIN,message})
const unitsOf=(amount,dec)=>{const [whole,part='']=String(amount).split('.');return BigInt(whole+part.padEnd(dec,'0'))}
// The exact signed number, cut and never rounded up: a minimum on the page is never above the minimum in the order.
function floorText(value,dec){
 const s=String(value).padStart(dec+1,'0'),whole=s.slice(0,-dec),part=s.slice(-dec)
 const first=(whole+part).search(/[1-9]/),sig=whole==='0'?5:7
 const keep=first<0?0:Math.max(0,first+sig-whole.length),cut=whole.length>sig?whole.slice(0,sig)+'0'.repeat(whole.length-sig):whole,frac=part.slice(0,keep).replace(/0+$/,'')
 return cut.replace(/\B(?=(\d{3})+$)/g,',')+(frac?'.'+frac:'')
}
// The amount the person pays or sells is shown to the last decimal.
const exactText=amount=>{const [whole,part='']=String(amount).split('.'),frac=part.replace(/0+$/,'');return esc(whole.replace(/\B(?=(\d{3})+$)/g,',')+(frac?'.'+frac:''))}
// The lowest amount that may arrive, in the units of the token that arrives. The same arithmetic as the server.
function leastOf(o,q){
 const buy=o.side==='buy'
 if(o.limitPriceUsd==null)return BigInt(q.get.exact)*9950n/10000n
 const price=unitsOf(Number(o.limitPriceUsd).toFixed(2),6),amount=unitsOf(o.amount,buy?6:18)
 return buy?amount*10n**18n/price:amount*price/10n**18n
}
// Order numbers and links go into attributes and inline handlers, so only letters and digits pass.
const key=x=>String(x??'').replace(/[^\w-]/g,'')
const real={orders:null,holdings:null,error:'',holdingsError:'',timer:0,loading:false,again:false}
const low=x=>String(x).toLowerCase()
const orderStop=text=>Object.assign(Error(text),{plain:true})
const ORDER_STATE={proposed:'Waits for you',sending:'Being sent',open:'Open',filled:'Done',cancelled:'Cancelled',expired:'Expired',declined:'Declined',failed:'Not placed'}
const orderState=o=>o.lost?'No record':ORDER_STATE[o.status]
const orderTitle=o=>`${o.side==='buy'?'Buy':'Sell'} ${esc(o.token||o.symbol+'on')} ${o.side==='buy'?'for':'·'} ${exactText(o.amount)} ${o.side==='buy'?'USDC':Number(o.amount)===1?'token':'tokens'}`

async function deskWallet(){
 if(!user.address)throw orderStop('Connect your wallet first.')
 if(!providers.size&&window.ethereum)rememberWallet(window.ethereum)
 const provider=[...providers].find(([,i])=>i.rdns===localStorage.getItem('wallet'))?.[0]
 if(!provider)throw orderStop('The wallet you signed in with is not in this browser. Connect it again.')
 const request=(method,params=[])=>provider.request({method,params})
 const owner=low(user.address)
 const mine=async()=>{const [a]=await request('eth_requestAccounts');if(!user.address||low(user.address)!==owner||low(a)!==owner)throw orderStop('The wallet shows another account. Switch to the one you signed in with.')}
 await mine()
 if(Number(await request('eth_chainId'))!==1)await request('wallet_switchEthereumChain',[{chainId:'0x1'}])
 if(Number(await request('eth_chainId'))!==1)throw orderStop('Switch the wallet to Ethereum first.')
 // Looked at again right before each request: the account or the network may have changed between the steps.
 const ready=async()=>{await mine();if(Number(await request('eth_chainId'))!==1)throw orderStop('Switch the wallet to Ethereum first.')}
 return {request,send:async tx=>{await ready();return request('eth_sendTransaction',[tx])},sign:async text=>{await ready();return request('eth_signTypedData_v4',[user.address,JSON.stringify(text)])}}
}
const walletSays=e=>e?.code===4001||e?.code==='ACTION_REJECTED'?'You declined it in the wallet. Nothing was placed.':e?.code===-32002?'The wallet already has a request open. Answer it there first.':e?.plain||!e?.code?e?.message||'Something went wrong.':'The wallet did not accept the request. Nothing was placed.'
const agreeText=()=>`<label class="agree"><input type="checkbox" id="eligible"><span>I may hold this token. I am not a US person and I am not in Canada, Russia, Belarus or another <a target="_blank" rel="noopener" href="https://docs.ondo.finance/ondo-stocks/eligibility">closed place</a>.</span></label>
 ${tokenDesk.info.access.rule==='expert'?'<label class="agree"><input type="checkbox" id="expert"><span>My country allows these tokens to professional clients or qualified investors only, and I am one under its rules.</span></label>':''}`

// ---- Review. o is an order from the form, or one an agent wrote (then it has an id).
async function reviewOrder(o,q){
 const buy=o.side==='buy',limit=o.limitPriceUsd!=null,unit=buy?'USDC':esc(o.symbol)+'on',gets=buy?esc(o.symbol)+'on':'USDC',row=(k,v)=>`<div class="line"><span>${k}</span><span>${v}</span></div>`
 modal(`<small>Ethereum · Real tokens, real money</small><h2>${buy?'Buy':'Sell'} ${esc(o.symbol)}on</h2>
 ${o.reason?`<blockquote class="agentWord"><small>${o.by?esc(o.by)+' wrote this order':'A rule wrote this order'}${o.fundName?' for '+esc(o.fundName):''}</small><p>${esc(o.reason)}</p></blockquote>`:''}
 <div id="orderFacts">${row('You '+(buy?'pay':'sell'),exactText(o.amount)+' '+unit)}<p role="status">Asking for the price…</p></div>
 <div id="orderAgree" hidden></div>
 <p id="swapStatus" role="status"></p><div class="bar"><button id="signSwap" class="solid" disabled>Continue in the wallet</button>${o.id?'<button id="notNow">Decline order</button>':''}</div>
 <p class="credit">The first time, the wallet asks to allow exactly this amount and Ethereum charges a small fee in ETH for it. Then you sign the order, which is free. CoW Protocol fills it at your minimum or better, or not at all. Merovant never holds your tokens. A filled order cannot be undone, and the token can lose value. Not financial advice.</p>`)
 if(o.id)$('notNow').onclick=()=>declineOrder(o.id)
 const facts=$('orderFacts')
 try{
  if(!tokenDesk.info){const r=await fetch('/api/v1/tokens');if(!r.ok)throw Error('Tokens did not load. Try again in a moment.');tokenDesk.info=await r.json()}
  // A quote for another stock, side or amount is never used, and neither is an old one.
  const fits=x=>x?.symbol===o.symbol&&x.side===o.side&&x.pay?.amount===Number(o.amount)
  if(!fits(q)||q.late||!(Date.now()-Date.parse(q.at)<=30000))q=await tokenCall('quote',{symbol:o.symbol,side:o.side,amount:o.amount})
  if(!fits(q))throw Error('The price is for another order. Try again in a moment.')
  if(!facts.isConnected)return
  if(!mayBuy())throw Error(tokenDesk.info.trading?tokenDesk.info.access.why+'.':'Real orders are switched off right now.')
  if(!limit&&(q.verdict==='stop'||!q.signable))throw Error(q.signable?q.note:'No solver offers a price right now. Try again in a moment.')
  const dec=buy?18:6
  // The number "about" and the exact one the signature is checked against have to be the same quote.
  if(!limit&&!(Math.abs(Number(q.get.exact)/10**dec-q.get.amount)<=q.get.amount*1e-6))throw Error('The price did not add up. Try again in a moment.')
  const least=floorText(leastOf(o,q),dec)
  facts.innerHTML=row('You '+(buy?'pay':'sell'),exactText(o.amount)+' '+unit)+(limit?row(buy?'Highest price':'Lowest price',usd(o.limitPriceUsd)+' per token')+row('Price now',usd(q.pool.priceUsd))+row('Waits for',Number(o.days)+(o.days===1?' day':' days')):row('You receive about',units(q.get.amount)+' '+gets))+row('At least',least+' '+gets)+row('Fair price',q.fair?usd(q.fair.priceUsd):'—')+(limit?'':`<p class="tokenNote ${esc(q.verdict)}">${esc(q.note)}</p>`)
  const box=$('orderAgree'),go=$('signSwap');box.innerHTML=agreeText();box.hidden=false
  box.onchange=()=>{go.disabled=[...box.querySelectorAll('input')].some(i=>!i.checked)}
  go.onclick=()=>signOrder(o,q)
 }catch(e){if(facts.isConnected)facts.innerHTML=`<p class="tokenNote stop">${esc(e.message)}</p>`}
}
async function receiptOf(request,hash){
 for(let i=0;i<120;i++){
  const r=await request('eth_getTransactionReceipt',[hash]).catch(()=>null)
  if(r){if(Number(r.status)!==1)throw orderStop('Ethereum rejected the allowance. Only the network fee was spent.');return}
  await new Promise(r=>setTimeout(r,3000))
 }
 throw orderStop('Still waiting for Ethereum. Look at the transaction before trying again.')
}
// The text the wallet will show has to say what the person just read here.
function checkText(p,o,q){
 const m=p.sign?.message,d=p.sign?.domain,token=Object.hasOwn(TOKEN_AT,o.symbol)?TOKEN_AT[o.symbol]:'',buy=o.side==='buy',dec=buy?6:18
 const ok=m&&d&&p.sign.primaryType==='Order'&&Number(d.chainId)===1&&low(d.verifyingContract)===COW_SETTLEMENT&&low(m.receiver)===low(user.address)&&low(m.sellToken)===(buy?USDC_CONTRACT:token)&&low(m.buyToken)===(buy?token:USDC_CONTRACT)&&BigInt(m.sellAmount)===unitsOf(o.amount,dec)&&m.kind==='sell'&&m.feeAmount==='0'&&m.partiallyFillable===false&&m.sellTokenBalance==='erc20'&&m.buyTokenBalance==='erc20'
  // Twenty minutes at the market, or the days chosen, and an hour of slack for a wrong clock.
  &&m.validTo<Date.now()/1000+(o.limitPriceUsd!=null?o.days*86400:1200)+3600
 if(!ok||!(BigInt(m.buyAmount||0)>=leastOf(o,q)))throw orderStop('The order text does not match what you chose, so it was not sent to the wallet.')
 if(p.approve){
  const a=p.approve,want='0x095ea7b3'+COW_RELAYER.slice(2).padStart(64,'0')
  if(low(a.to)!==low(m.sellToken)||low(a.from)!==low(user.address)||Number(a.value)!==0||!low(a.data).startsWith(want)||a.data.length!==138||BigInt('0x'+a.data.slice(74))>=2n**96n)throw orderStop('The allowance does not look right, so it was not sent.')
 }
}
// Everything else in the answer, checked before the wallet hears of it.
async function checkRest(p,o){
 if(!exactShape(p.sign,'Order')||p.sign.message.appData!==APP_DATA||!['sellAmount','buyAmount'].every(k=>/^\d+$/.test(p.sign.message[k]))||!Number.isInteger(p.sign.message.validTo))throw orderStop('The order text does not match what you chose, so it was not sent to the wallet.')
 if(!p.approve)return
 const bad=()=>orderStop('The allowance does not look right, so it was not sent.')
 if(!sameKeys(p.approve,['from','to','data','value'])||!/^0x[0-9a-f]+$/i.test(p.approve.data))throw bad()
 const allow=BigInt('0x'+p.approve.data.slice(74)),own=BigInt(p.sign.message.sellAmount)
 if(allow<=own)return
 // More than this order only by what the wallet's other open orders already promised from the same token.
 const {orders}=await v1('desk'),dec=o.side==='buy'?6:18
 const promised=orders.filter(x=>x.id!==p.id&&['sending','open'].includes(x.status)&&x.side===o.side&&(o.side==='buy'||x.symbol===o.symbol)).reduce((n,x)=>n+unitsOf(x.amount,dec),0n)
 if(allow>own+promised)throw bad()
}
async function signOrder(o,q){
 const status=$('swapStatus'),button=$('signSwap'),lock=on=>{for(const x of [button,$('eligible'),$('expert'),$('notNow')])if(x)x.disabled=on}
 const say=(text,hash)=>{status.textContent=text+' ';if(hash){const a=document.createElement('a');a.href='https://etherscan.io/tx/'+hash;a.target='_blank';a.rel='noopener';a.textContent='See it on Etherscan ↗';status.append(a)}}
 // One order at a time, also after the panel was closed and opened again.
 if(real.signing){status.textContent='Another order is still waiting in the wallet. Answer it there first.';return}
 // A closed panel means the person walked away, so nothing more is asked of the wallet.
 const stay=()=>{if(!panel.open||!button.isConnected)throw orderStop('You closed the order, so the wallet was not asked.')}
 let signed=false
 real.signing=tokenDesk.busy=true;lock(true)
 try{
  const wallet=await deskWallet()
  let id=o.id
  const prepare=async()=>{const p=await v1('desk/prepare',{...(id?{id}:{symbol:o.symbol,side:o.side,amount:o.amount,...(o.limitPriceUsd!=null?{limitPriceUsd:o.limitPriceUsd,days:o.days}:{})}),accepted:q.get.exact,eligible:true,expert:!!$('expert')?.checked});id=p.id;checkText(p,o,q);await checkRest(p,o);return p}
  say('Checking the price and your balance…')
  let p=await prepare()
  if(p.approve){
   say('Step 1 of 2. Allow the amount in the wallet.')
   stay()
   const hash=await wallet.send({from:p.approve.from,to:p.approve.to,data:p.approve.data,value:'0x0'})
   say('Step 1 of 2. Waiting for Ethereum…',hash);await receiptOf(wallet.request,hash)
   say('Checking the price again…');p=await prepare()
   if(p.approve)throw orderStop('The allowance is lower than the amount. Try again and keep the suggested amount in the wallet.')
   say('Step 2 of 2. Sign the order in the wallet.')
  }else say('Sign the order in the wallet.')
  stay()
  const signature=await wallet.sign(toWallet('Order',p.sign.message))
  signed=true;say('Sending the order…')
  let r=await v1('desk/sign',{id,signature})
  // An answer without a state says nothing, least of all that nothing was sold.
  if(!ORDER_STATE[r.status])throw Object.assign(Error('No answer'),{lost:true})
  real.signing=false
  loadReal()
  if(o.limitPriceUsd!=null&&r.status==='open')say('Order placed. It waits for your price, and you can cancel it in Portfolio.')
  else{
   say('Order placed. Solvers are competing for it, usually under a minute…')
   for(let i=0;i<29&&['open','sending'].includes(r.status);i++){await new Promise(r=>setTimeout(r,i<8?4000:10000));r=await v1('desk/orders/'+id).then(x=>ORDER_STATE[x.status]?x:r,()=>r)}
   if(r.status==='filled')say(`Done. You received ${units(r.bought)} ${o.side==='buy'?o.symbol+'on':'USDC'}.`,r.tx)
   else if(r.status==='sending')say('CoW Protocol has not confirmed the order yet. Look in Portfolio before you try again.')
   else if(r.status==='open')say('Still open. It fills or expires within 20 minutes. Portfolio shows what happened.')
   else say(orderState(r)+'. '+(r.why||'Nothing was sold.'))
  }
  button.textContent='Open Portfolio';button.disabled=false;button.onclick=()=>{panel.close();if(location.hash==='#portfolio')portfolio();else location.hash='portfolio'}
  forgetReal()
 }catch(e){
  // After a signature left the wallet, the button stays off, so nobody orders twice by accident.
  if(signed&&(e.lost||!e.status||e.status>=500))say('We lost the connection after you signed. Look in Portfolio before you try again.')
  else{say(walletSays(e));lock(false)}
 }finally{real.signing=tokenDesk.busy=false}
}
async function declineOrder(id){
 try{await v1('desk/decline',{id});panel.close();await loadReal()}catch(e){if($('swapStatus'))$('swapStatus').textContent=e.message}
}
async function cancelOrder(id,button){
 const note=text=>{const n=document.getElementById('note-'+id);if(n)n.textContent=text}
 button.disabled=true
 try{
  const wallet=await deskWallet(),{sign}=await v1('desk/cancel',{id}),o=real.orders?.find(x=>x.id===id)
  if(!o?.uid||!exactShape(sign,'OrderCancellations')||sign.message.orderUids.length!==1||low(sign.message.orderUids[0])!==low(o.uid))throw orderStop('The text does not match this order, so it was not sent to the wallet.')
  note('Sign the cancellation in the wallet. It is free.')
  const r=await v1('desk/cancel',{id,signature:await wallet.sign(toWallet('OrderCancellations',sign.message))})
  note(r.status==='open'?'Cancellation sent. It can take a minute.':'');await loadReal()
 }catch(e){note(walletSays(e));button.disabled=false}
}

// ---- Portfolio: the real part, and the count of waiting orders in the menu.
function forgetReal(){real.holdings=null;real.orders=null;loadReal()}
async function loadReal(){
 clearTimeout(real.timer)
 if(local||!user.address){real.orders=real.holdings=null;waitingMark();realDesk(false);return}
 if(real.loading){real.again=true;return} // something changed meanwhile, so look once more afterwards
 real.loading=true;real.holdingsError=''
 const mark=user.address,look=location.hash==='#portfolio'
 try{
  const [d,h]=await Promise.all([v1('desk'),look?v1('desk/holdings').catch(e=>{real.holdingsError=e.message;return real.holdings}):real.holdings])
  if(mark!==user.address)real.again=true
  else{real.orders=d.orders;real.trading=d.trading;if(h)real.holdings=h}
  real.error=''
 }catch(e){real.error=e.message}
 finally{real.loading=false}
 if(real.again){real.again=false;return loadReal()}
 waitingMark();realDesk(false);window.fundOrders?.()
 if(user.address)real.timer=setTimeout(()=>document.hidden?real.timer=setTimeout(loadReal,60000):loadReal(),look&&real.orders?.some(o=>['open','sending'].includes(o.status))?30000:90000)
}
function waitingMark(){
 const n=real.orders?.filter(o=>o.status==='proposed'||o.cancelIdea&&o.status==='open').length||0,a=document.querySelector('#nav a[href="#portfolio"]')
 if(!a)return
 const label=a.querySelector('span');if(n){a.dataset.waiting=n;label.dataset.count=n;a.title=n+(n===1?' order waits for you':' orders wait for you')}else{delete a.dataset.waiting;delete label.dataset.count;a.removeAttribute('title')}
}
function orderRow(o){
 const limit=o.limitPriceUsd!=null,waits=o.status==='proposed'
 const detail=waits||o.status==='open'?(limit?`${o.side==='buy'?'At most':'At least'} ${usd(o.limitPriceUsd)} per token, ${waits?Number(o.days)+(o.days===1?' day':' days'):'until '+when(o.until)+' UTC'}`:'At the market price'):o.status==='filled'?`${units(o.sold)} ${esc(o.unit)} → ${units(o.bought)} ${o.side==='buy'?esc(o.token):'USDC'}`:o.why?esc(o.why):when(o.updated)+' UTC'
 const id=key(o.id)
 return `<li class="realOrder ${key(o.status)}">${logo(o.symbol)}<div><b>${orderTitle(o)}</b><small>${detail}</small>
 ${o.reason?`<p class="said"><i>${o.by?esc(o.by):'Rule'}</i>${o.fund?` for <a href="#fund/${key(o.fund)}">${esc(o.fundName||'your fund')}</a>.`:''} ${esc(o.reason)}</p>`:''}${o.cancelIdea&&o.status==='open'?`<p class="said"><i>${esc(o.cancelIdea.by)} suggests cancelling</i> ${esc(o.cancelIdea.why)}</p>`:''}<p class="orderNote" id="note-${id}" role="status"></p></div>
 <div class="orderDo"><span>${orderState(o)}</span>${waits?`<button class="solid" onclick="reviewOrder(real.orders.find(x=>x.id==='${id}'))">Review</button>`:o.status==='open'?`<button class="outline" onclick="cancelOrder('${id}',this)">Cancel</button>`:o.tx?`<a target="_blank" rel="noopener" href="https://etherscan.io/tx/${key(o.tx)}">Etherscan ↗</a>`:''}</div></li>`
}
function sellReal(symbol){
 const h=real.holdings.stocks.find(x=>x.symbol===symbol),[a,b='']=h.exact.split('.')
 side='sell';tokenDesk.kind='market';tokenDesk.amount.sell=(a+'.'+b.slice(0,6)).replace(/\.?0*$/,'')||'0';location.hash='trade/'+symbol
}
function buyReal(){side='buy';location.hash='trade/NVDA'}
function realDesk(load=true){
 const box=$('realDesk');if(!box)return
 if(local){box.innerHTML='<p>This is an offline copy. Your portfolio needs the Merovant server.</p>';return}
 if(!user.address){box.innerHTML=emptyPlate('keep','Your own wallet','Connect it to see your tokenized stocks, sign orders, and let your funds or your AI write them for you.',`<button class="solid" onclick="login()">${ico('wallet')}Connect wallet</button>`);return}
 const h=real.holdings,orders=real.orders||[],ask=orders.filter(o=>o.status==='proposed'),live=orders.filter(o=>['open','sending'].includes(o.status)),past=orders.filter(o=>!['proposed','open','sending'].includes(o.status)).slice(0,12)
 const list=(name,rows)=>rows.length?`<h4>${name}</h4><ul class="realOrders">${rows.map(orderRow).join('')}</ul>`:''
 box.innerHTML=(h?`<div class="summary">${metric('Stocks and USDC',h.totalUsd===null?'—':usd(h.totalUsd))+metric('USDC',usd(h.usdc))+metric('ETH for fees',units(h.eth)||'0')+metric('Orders waiting',ask.length+live.length)}</div>`:real.holdingsError||real.error?`<p>${esc(real.holdingsError||real.error)} <button class="linkish" onclick="loadReal()">Try again</button></p>`:'<p role="status">Reading your wallet…</p>')
 +list('Waiting for your signature',ask)+list('Open orders',live)
 +(h?`<h4>Stocks</h4>${h.stocks.map(s=>`<div class="record">${logo(s.symbol)}<b>${esc(s.token)}<small>${units(s.amount)} ${s.amount===1?'token':'tokens'} · ${s.priceUsd===null?'no price now':usd(s.priceUsd)+' fair price'}</small></b><span>${s.valueUsd===null?'—':usd(s.valueUsd)}</span><button class="outline" onclick="sellReal('${key(s.symbol)}')">Sell</button></div>`).join('')||'<p>No tokenized stocks in this wallet yet.</p>'}<button class="solid" onclick="buyReal()">${ico('trade')}Buy stocks</button>`:'')
 +list('Finished orders',past)
 if(load)loadReal()
}
addEventListener('hashchange',()=>{if(location.hash==='#portfolio')loadReal()})
