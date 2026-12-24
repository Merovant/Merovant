// Real orders for tokenized stocks: review, allowance, signature, news about the order, and what the wallet holds.
// The server prepares, this page checks the text once more, and only the wallet can sign.
const USDC_CONTRACT='0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',COW_SETTLEMENT='0x9008d19f58aabd9ed0d60971565aa8510560ab41',COW_RELAYER='0xc92e8bdf79f0507f65a392b0ab4667716bfe0110'
const real={orders:null,holdings:null,error:'',holdingsError:'',timer:0,loading:false,again:false}
const low=x=>String(x).toLowerCase()
const orderStop=text=>Object.assign(Error(text),{plain:true})
const ORDER_STATE={proposed:'Waits for you',sending:'Being sent',open:'Open',filled:'Done',cancelled:'Cancelled',expired:'Expired',declined:'Declined',failed:'Not placed'}
const orderState=o=>o.lost?'No record':ORDER_STATE[o.status]
const orderTitle=o=>`${o.side==='buy'?'Buy':'Sell'} ${o.token||o.symbol+'on'} ${o.side==='buy'?'for':'·'} ${units(Number(o.amount))} ${o.side==='buy'?'USDC':Number(o.amount)===1?'token':'tokens'}`

async function deskWallet(){
 if(!user.address)throw orderStop('Connect your wallet first.')
 if(!providers.size&&window.ethereum)rememberWallet(window.ethereum)
 const provider=[...providers].find(([,i])=>i.rdns===localStorage.getItem('wallet'))?.[0]
 if(!provider)throw orderStop('The wallet you signed in with is not in this browser. Connect it again.')
 const request=(method,params=[])=>provider.request({method,params})
 const mine=async()=>{const [a]=await request('eth_requestAccounts');if(low(a)!==low(user.address))throw orderStop('The wallet shows another account. Switch to the one you signed in with.')}
 await mine()
 if(Number(await request('eth_chainId'))!==1)await request('wallet_switchEthereumChain',[{chainId:'0x1'}])
 if(Number(await request('eth_chainId'))!==1)throw orderStop('Switch the wallet to Ethereum first.')
 return {request,mine,sign:async text=>{await mine();return request('eth_signTypedData_v4',[user.address,JSON.stringify(text)])}}
}
const walletSays=e=>e?.code===4001||e?.code==='ACTION_REJECTED'?'You declined it in the wallet. Nothing was placed.':e?.code===-32002?'The wallet already has a request open. Answer it there first.':e?.plain||!e?.code?e?.message||'Something went wrong.':'The wallet did not accept the request. Nothing was placed.'
const agreeText=()=>`<label class="agree"><input type="checkbox" id="eligible"><span>I may hold this token. I am not a US person and I am not in Canada, Russia, Belarus or another <a target="_blank" rel="noopener" href="https://docs.ondo.finance/ondo-stocks/eligibility">closed place</a>.</span></label>
 ${tokenDesk.info.access.rule==='expert'?'<label class="agree"><input type="checkbox" id="expert"><span>My country allows these tokens to professional clients or qualified investors only, and I am one under its rules.</span></label>':''}`

// ---- Review. o is an order from the form, or one an agent wrote (then it has an id).
async function reviewOrder(o,q){
 const buy=o.side==='buy',limit=o.limitPriceUsd!=null,unit=buy?'USDC':o.symbol+'on',gets=buy?o.symbol+'on':'USDC',row=(k,v)=>`<div class="line"><span>${k}</span><span>${v}</span></div>`
 modal(`<small>Ethereum · Real tokens, real money</small><h2>${buy?'Buy':'Sell'} ${o.symbol}on</h2>
 ${o.reason?`<blockquote class="agentWord"><small>${o.by?esc(o.by)+' wrote this order':'A rule wrote this order'}${o.fundName?' for '+esc(o.fundName):''}</small><p>${esc(o.reason)}</p></blockquote>`:''}
 <div id="orderFacts">${row('You '+(buy?'pay':'sell'),units(Number(o.amount))+' '+unit)}<p role="status">Asking for the price…</p></div>
 <div id="orderAgree" hidden></div>
 <p id="swapStatus" role="status"></p><div class="bar"><button id="signSwap" class="solid" disabled>Continue in the wallet</button>${o.id?'<button id="notNow">Decline order</button>':''}</div>
 <p class="credit">The first time, the wallet asks to allow exactly this amount and Ethereum charges a small fee in ETH for it. Then you sign the order, which is free. CoW Protocol fills it at your minimum or better, or not at all. Merovant never holds your tokens. A filled order cannot be undone, and the token can lose value. Not financial advice.</p>`)
 if(o.id)$('notNow').onclick=()=>declineOrder(o.id)
 const facts=$('orderFacts')
 try{
  if(!tokenDesk.info){const r=await fetch('/api/v1/tokens');if(!r.ok)throw Error('Tokens did not load. Try again in a moment.');tokenDesk.info=await r.json()}
  if(!q||q.late||Date.now()-Date.parse(q.at)>30000)q=await tokenCall('quote',{symbol:o.symbol,side:o.side,amount:o.amount})
  if(!facts.isConnected)return
  if(!mayBuy())throw Error(tokenDesk.info.trading?tokenDesk.info.access.why+'.':'Real orders are switched off right now.')
  if(!limit&&(q.verdict==='stop'||!q.signable))throw Error(q.signable?q.note:'No solver offers a price right now. Try again in a moment.')
  const least=limit?buy?Number(o.amount)/o.limitPriceUsd:Number(o.amount)*o.limitPriceUsd:q.get.amount*.995
  facts.innerHTML=row('You '+(buy?'pay':'sell'),units(Number(o.amount))+' '+unit)+(limit?row(buy?'Highest price':'Lowest price',usd(o.limitPriceUsd)+' per token')+row('Price now',usd(q.pool.priceUsd))+row('Waits for',o.days+(o.days===1?' day':' days')):row('You receive about',units(q.get.amount)+' '+gets))+row('At least',units(least)+' '+gets)+row('Fair price',q.fair?usd(q.fair.priceUsd):'—')+(limit?'':`<p class="tokenNote ${q.verdict}">${q.note}</p>`)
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
 const m=p.sign?.message,d=p.sign?.domain,token=low(tokenDesk.info.tokens.find(t=>t.symbol===o.symbol).address),buy=o.side==='buy',[whole,part='']=String(o.amount).split('.'),dec=buy?6:18
 const ok=m&&d&&p.sign.primaryType==='Order'&&Number(d.chainId)===1&&low(d.verifyingContract)===COW_SETTLEMENT&&low(m.receiver)===low(user.address)&&low(m.sellToken)===(buy?USDC_CONTRACT:token)&&low(m.buyToken)===(buy?token:USDC_CONTRACT)&&BigInt(m.sellAmount)===BigInt(whole+part.padEnd(dec,'0'))&&m.kind==='sell'&&m.feeAmount==='0'&&m.partiallyFillable===false&&m.sellTokenBalance==='erc20'&&m.buyTokenBalance==='erc20'
  &&m.validTo<Date.now()/1000+((o.days||0)+1)*86400 // a day of slack for a wrong clock
 const promised=Number(m?.buyAmount||0)/10**(buy?18:6),expected=buy?Number(o.amount)/o.limitPriceUsd:Number(o.amount)*o.limitPriceUsd
 const least=o.limitPriceUsd!=null?promised>=expected*.9999:BigInt(m?.buyAmount||0)>=BigInt(q.get.exact)*9950n/10000n // the minimum on the page, rounded down like the server does
 if(!ok||!least)throw orderStop('The order text does not match what you chose, so it was not sent to the wallet.')
 if(p.approve){
  const a=p.approve,want='0x095ea7b3'+COW_RELAYER.slice(2).padStart(64,'0')
  if(low(a.to)!==low(m.sellToken)||low(a.from)!==low(user.address)||Number(a.value)!==0||!low(a.data).startsWith(want)||a.data.length!==138||BigInt('0x'+a.data.slice(74))>=2n**96n)throw orderStop('The allowance does not look right, so it was not sent.')
 }
}
async function signOrder(o,q){
 const status=$('swapStatus'),button=$('signSwap'),lock=on=>{for(const x of [button,$('eligible'),$('expert'),$('notNow')])if(x)x.disabled=on}
 const say=(text,hash)=>{status.textContent=text+' ';if(hash){const a=document.createElement('a');a.href='https://etherscan.io/tx/'+hash;a.target='_blank';a.rel='noopener';a.textContent='See it on Etherscan ↗';status.append(a)}}
 let signed=false
 tokenDesk.busy=true;lock(true)
 try{
  const wallet=await deskWallet()
  let id=o.id
  const prepare=async()=>{const p=await v1('desk/prepare',{...(id?{id}:{symbol:o.symbol,side:o.side,amount:o.amount,...(o.limitPriceUsd!=null?{limitPriceUsd:o.limitPriceUsd,days:o.days}:{})}),accepted:q.get.exact,eligible:true,expert:!!$('expert')?.checked});id=p.id;checkText(p,o,q);return p}
  say('Checking the price and your balance…')
  let p=await prepare()
  if(p.approve){
   say('Step 1 of 2. Allow the amount in the wallet.')
   const hash=await wallet.request('eth_sendTransaction',[p.approve])
   say('Step 1 of 2. Waiting for Ethereum…',hash);await receiptOf(wallet.request,hash)
   say('Checking the price again…');p=await prepare()
   if(p.approve)throw orderStop('The allowance is lower than the amount. Try again and keep the suggested amount in the wallet.')
   say('Step 2 of 2. Sign the order in the wallet.')
  }else say('Sign the order in the wallet.')
  const signature=await wallet.sign(p.sign)
  signed=true;say('Sending the order…')
  let r=await v1('desk/sign',{id,signature})
  loadReal()
  if(o.limitPriceUsd!=null&&r.status==='open')say('Order placed. It waits for your price, and you can cancel it in Portfolio.')
  else{
   say('Order placed. Solvers are competing for it, usually under a minute…')
   for(let i=0;i<29&&['open','sending'].includes(r.status);i++){await new Promise(r=>setTimeout(r,i<8?4000:10000));r=await v1('desk/orders/'+id).catch(()=>r)}
   if(r.status==='filled')say(`Done. You received ${units(r.bought)} ${o.side==='buy'?o.symbol+'on':'USDC'}.`,r.tx)
   else if(r.status==='sending')say('CoW Protocol has not confirmed the order yet. Look in Portfolio before you try again.')
   else if(r.status==='open')say('Still open. It fills or expires within 20 minutes. Portfolio shows what happened.')
   else say(orderState(r)+'. '+(r.why||'Nothing was sold.'))
  }
  button.textContent='Open Portfolio';button.disabled=false;button.onclick=()=>{panel.close();if(location.hash==='#portfolio')portfolio();else location.hash='portfolio'}
  forgetReal()
 }catch(e){
  // After a signature left the wallet, the button stays off, so nobody orders twice by accident.
  if(signed&&(e.lost||!e.status))say('We lost the connection after you signed. Look in Portfolio before you try again.')
  else{say(walletSays(e));lock(false)}
 }finally{tokenDesk.busy=false}
}
async function declineOrder(id){
 try{await v1('desk/decline',{id});panel.close();await loadReal()}catch(e){if($('swapStatus'))$('swapStatus').textContent=e.message}
}
async function cancelOrder(id,button){
 const note=text=>{const n=document.getElementById('note-'+id);if(n)n.textContent=text}
 button.disabled=true
 try{
  const wallet=await deskWallet(),{sign}=await v1('desk/cancel',{id}),o=real.orders?.find(x=>x.id===id)
  if(sign.primaryType!=='OrderCancellations'||low(sign.domain.verifyingContract)!==COW_SETTLEMENT||low(sign.message.orderUids.join())!==low(o?.uid))throw orderStop('The text does not match this order, so it was not sent to the wallet.')
  note('Sign the cancellation in the wallet. It is free.')
  const r=await v1('desk/cancel',{id,signature:await wallet.sign(sign)})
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
 const detail=waits||o.status==='open'?(limit?`${o.side==='buy'?'At most':'At least'} ${usd(o.limitPriceUsd)} per token, ${waits?o.days+(o.days===1?' day':' days'):'until '+when(o.until)+' UTC'}`:'At the market price'):o.status==='filled'?`${units(o.sold)} ${o.unit} → ${units(o.bought)} ${o.side==='buy'?o.token:'USDC'}`:o.why?esc(o.why):when(o.updated)+' UTC'
 return `<li class="realOrder ${o.status}">${logo(o.symbol)}<div><b>${orderTitle(o)}</b><small>${detail}</small>
 ${o.reason?`<p class="said"><i>${o.by?esc(o.by):'Rule'}</i>${o.fund?` for <a href="#fund/${o.fund}">${esc(o.fundName||'your fund')}</a>.`:''} ${esc(o.reason)}</p>`:''}${o.cancelIdea&&o.status==='open'?`<p class="said"><i>${esc(o.cancelIdea.by)} suggests cancelling</i> ${esc(o.cancelIdea.why)}</p>`:''}<p class="orderNote" id="note-${o.id}" role="status"></p></div>
 <div class="orderDo"><span>${orderState(o)}</span>${waits?`<button class="solid" onclick="reviewOrder(real.orders.find(x=>x.id==='${o.id}'))">Review</button>`:o.status==='open'?`<button class="outline" onclick="cancelOrder('${o.id}',this)">Cancel</button>`:o.tx?`<a target="_blank" rel="noopener" href="https://etherscan.io/tx/${o.tx}">Etherscan ↗</a>`:''}</div></li>`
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
 +(h?`<h4>Stocks</h4>${h.stocks.map(s=>`<div class="record">${logo(s.symbol)}<b>${s.token}<small>${units(s.amount)} ${s.amount===1?'token':'tokens'} · ${s.priceUsd===null?'no price now':usd(s.priceUsd)+' fair price'}</small></b><span>${s.valueUsd===null?'—':usd(s.valueUsd)}</span><button class="outline" onclick="sellReal('${s.symbol}')">Sell</button></div>`).join('')||'<p>No tokenized stocks in this wallet yet.</p>'}<button class="solid" onclick="buyReal()">${ico('trade')}Buy stocks</button>`:'')
 +list('Finished orders',past)
 if(load)loadReal()
}
addEventListener('hashchange',()=>{if(location.hash==='#portfolio')loadReal()})
