// The project's token: its price curve, and buying, selling and burning in the person's own wallet on Robinhood Chain.
// The server reads the chain. Every transaction is put together here, out of the fixed addresses below, and only the wallet can send it.
const COIN_CHAIN='0x1237',COIN_ROUTER='0x8876789976decbfcbbbe364623c63652db8c0904',COIN_PERMIT2='0x000000000022d473030f116ddee9f6b43ac78ba3',ZERO='0x'+'0'.repeat(40)
const COIN_NET={chainId:COIN_CHAIN,chainName:'Robinhood Chain',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:['https://rpc.mainnet.chain.robinhood.com'],blockExplorerUrls:['https://robinhoodchain.blockscout.com']}

// ---- Transaction data. test/coin.test.mjs compares every one of these with ethers.
const word=x=>{const n=BigInt(x);if(n<0n||n>>256n)throw Error('Number out of range');return n.toString(16).padStart(64,'0')}
const bytesOf=hex=>word(hex.length/2)+hex.padEnd(Math.ceil(hex.length/64)*64,'0')
const listOf=items=>{let at=items.length*32;return word(items.length)+items.map(i=>{const w=word(at);at+=i.length/2;return w}).join('')+items.join('')}
const coinData={
 approve:(spender,amount)=>'0x095ea7b3'+word(spender)+word(amount),
 permit:(token,amount,until)=>'0x87517c45'+word(token)+word(COIN_ROUTER)+word(amount)+word(until),
 burn:amount=>'0x42966c68'+word(amount),
 // Uniswap Universal Router: one v4 swap with an exact input, pay it, take at least the minimum.
 swap(key,buy,amount,least,deadline){
  const one=word(32)+[key.currency0,key.currency1,key.fee,key.tickSpacing,key.hooks,buy?1:0,amount,least,288,0].map(word).join('')
  const pay=word(buy?key.currency0:key.currency1)+word(amount),take=word(buy?key.currency1:key.currency0)+word(least)
  const steps=bytesOf('060c0f'),input=word(64)+word(64+steps.length/2)+steps+listOf([one,pay,take].map(bytesOf))
  const command=bytesOf('10')
  return '0x3593564c'+word(96)+word(96+command.length/2)+word(deadline)+command+listOf([bytesOf(input)])
 }
}
// Launched on 27 December 2026. index.html names it too, for readers without scripts.
const COIN_MRVT='0xc8a35799AC1d97de0cDbd4712E465d77707d21E6'
// ---- The curve. A locked position from the opening price up follows x*y=k, so the share bought gives the price.
const coinMultiple=share=>1/(1-share)**2,coinShare=multiple=>1-1/Math.sqrt(Math.max(1,multiple))
const OPENING={live:false,supply:1e9,openPriceEth:1.6892350099495285e-9,priceEth:1.6892350099495285e-9,multiple:1,sold:0,raised:0,capEth:1.6892350099495285,burned:0,feeBps:100,taxBps:0,snipeBps:0,access:{buy:true}}
const short=(n,d=3)=>n===0?'0':n>=1e9?+(n/1e9).toPrecision(d)+'B':n>=1e6?+(n/1e6).toPrecision(d)+'M':n>=1e4?+(n/1e3).toPrecision(d)+'K':n>=1?n.toLocaleString('en-US',{maximumFractionDigits:2}):n<1e-6?'under 0.000001':String(Number(n.toPrecision(d)).toFixed(12)).replace(/0+$/,'')
const share=n=>n>0&&n<.0001?'under 0.01%':(n*100).toLocaleString('en-US',{maximumFractionDigits:2})+'%'
const coin={state:null,side:'buy',held:null,quote:null,failed:false,busy:false,seq:0,peek:null}
const coinNow=()=>coin.state?.live?coin.state:OPENING
const coinSymbol=()=>coin.state?.live?esc(coin.state.symbol):'tokens'

async function coinApi(path,body){
 let r
 try{r=await fetch('/api/v1/coin'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:undefined)}catch{throw orderStop('No connection. Check the internet and try again.')}
 const data=await r.json().catch(()=>({}))
 if(!r.ok)throw Object.assign(orderStop(String(data.error||'The server did not answer. Try again.')),{status:r.status})
 return data
}

// ---- Picture
const CW=1000,CH=560,CFLOOR=478,CTOP=62
function drawCoin(){
 const s=coinNow(),live=s!==OPENING,top=Math.max(100,10**Math.ceil(Math.log10(s.multiple*1.5))),last=coinShare(top)
 const x=a=>40+(CW-80)*a/last,y=m=>CFLOOR-(CFLOOR-CTOP)*Math.log10(m)/Math.log10(top)
 const line=(a,b)=>'M'+Array.from({length:61},(_,i)=>{const q=a+(b-a)*i/60;return x(q).toFixed(1)+' '+y(coinMultiple(q)).toFixed(1)}).join('L')
 const at=Math.min(last,Math.max(0,s.sold/s.supply)),peek=coin.peek??Math.max(at,.25),steps=[1,2,10,100,1000,10000,100000].filter(m=>m<=top)
 $('coinCurve').setAttribute('viewBox',`0 0 ${CW} ${CH}`)
 $('coinCurve').innerHTML=steps.map(m=>`<path class="iron" d="M40 ${y(m).toFixed(1)}H${CW-40}"/>`).join('')+`<path class="all" d="${line(0,last)}"/>`+(at>.0005?`<path class="shade" d="${line(0,at)}V${CFLOOR}H40Z"/><path class="line" d="${line(0,at)}"/>`:'')+`<path class="look" d="M${x(peek).toFixed(1)} ${CFLOOR}V${y(coinMultiple(peek)).toFixed(1)}"/>`
 $('coinCurve').setAttribute('aria-label',`Price curve. ${live?`${share(at)} of the supply is bought and the price is ${short(s.multiple)} times the opening price.`:'The current price is not loaded, so the curve stands at the opening.'}`)
 const place=(a,m)=>`left:${x(a)/CW*100}%;top:${y(m)/CH*100}%`
 $('coinLabels').innerHTML=steps.slice(1).map(m=>`<span class="step${m===2?' far':''}" style="top:${y(m)/CH*100}%">${m.toLocaleString('en-US')}×</span>`).join('')+`<i class="peek" style="${place(peek,coinMultiple(peek))}"></i>${live?`<u id="coinPulse" style="${place(at,s.multiple)}"></u>`:''}<i style="${place(at,s.multiple)}"></i><b class="${at>last*.6?'left':''}" style="${place(at,s.multiple)}">${live?'Now':'Opening'}</b><span class="date">0% bought</span><span class="date till">${Math.round(last*100)}% bought</span>`
 $('coinLook').max=Math.floor(last*1000);if(document.activeElement!==$('coinLook')||coin.peek===null)$('coinLook').value=Math.round(peek*1000)
 const m=coinMultiple(peek),said=`${share(peek)} bought: ${short(m)}× the opening price, ${short(s.supply*s.openPriceEth*(Math.sqrt(m)-1))} ETH in the pool`
 $('coinLook').setAttribute('aria-valuetext',said);$('coinSaid').textContent=said
 const cell=(k,v,n)=>`<div><dt>${k}</dt><dd>${v}</dd><dd class="sub">${n}</dd></div>`
 $('coinFigures').innerHTML=cell('Price',short(s.priceEth*1e6)+' ETH','for 1M tokens')+cell('Market cap',short(s.capEth)+' ETH',live?short(s.multiple)+'× the opening':'at the opening')+cell('Bought',share(s.sold/s.supply),short(s.raised)+' ETH in the pool')+cell('Burned',live?short(s.burned):'0',live?share(s.burned/s.supply)+' of the supply':'none yet')
}
// ---- Ticket
const SIDES={buy:['Buy','ETH'],sell:['Sell',''],burn:['Burn','']}
function drawTicket(){
 const s=coinNow(),live=s!==OPENING,gate=coin.state?.access||OPENING.access,side=coin.side,unit=side==='buy'?'ETH':coinSymbol()
 $('coinName').innerHTML=live?`${esc(s.name)} <em>${esc(s.symbol)}</em>`:'Merovant <em>MRVT</em>'
 const at=live?s.address:COIN_MRVT;$('coinAddress').innerHTML=`<a href="https://robinhoodchain.blockscout.com/token/${key(at)}" target="_blank" rel="noopener">${key(at)}</a>`
 for(const b of $('coinSides').children)b.setAttribute('aria-pressed',String(b.dataset.side===side))
 $('coinUnit').textContent=side==='buy'?'ETH':live?s.symbol:'tokens'
 $('coinMax').hidden=side==='buy'||!coin.held
 $('coinSlip').hidden=side==='burn'
 $('coinHeld').innerHTML=coin.held?`You hold ${short(Number(coin.held.balanceText))} ${unit==='ETH'?coinSymbol():unit}`:''
 $('coinAmount').disabled=!live
 const closed=side==='buy'&&!gate.buy
 $('coinNote').innerHTML=!live?(coin.failed?'The current price is not reaching us right now. Try again in a minute.':coin.state?'Buying, selling and burning are switched off here right now.':'MRVT is live on Robinhood Chain, launched through Pons. Loading the current price.'):closed?esc(gate.why)+' Selling and burning still work.':side==='burn'?'Burned tokens leave the supply for good. You get nothing back for them.':s.snipeBps>0?`Launch tax is on: buys pay ${share(s.snipeBps/1e4)} extra for the first seconds. Wait a moment.`:`Every trade pays ${share((s.feeBps+s.taxBps)/1e4)}${s.taxBps?`: ${share(s.feeBps/1e4)} to Pons and the creator, ${share(s.taxBps/1e4)} creator tax`:', shared by Pons and the creator'}.`
 const go=$('coinGo');go.disabled=!live||closed
 go.textContent=!live?(coin.failed||coin.state?'Unavailable right now':'Loading'):!user.address?'Connect wallet':SIDES[side][0]+' '+s.symbol
 coinEstimate()
}
const coinTyped=()=>{const t=$('coinAmount').value.trim().replace(',','.');return /^\d{1,12}(\.\d{1,18})?$/.test(t)&&/[1-9]/.test(t)?t:null}
const coinSlip=()=>BigInt([100,300,500].includes(Number($('coinSlipPick').value))?$('coinSlipPick').value:100)
const coinLeast=q=>BigInt(q.out)*(10000n-coinSlip())/10000n
let coinWait=0
function coinEstimate(){
 clearTimeout(coinWait);const n=++coin.seq,amount=coinTyped(),side=coin.side,host=$('coinGet')
 if(!coinNow().live||!amount||side==='buy'&&!coin.state.access.buy){host.innerHTML='';return}
 if(side==='burn'){host.innerHTML=`<div class="line"><span>Leaves the supply</span><span>${exactText(amount)} ${coinSymbol()}</span></div>`;return}
 coinWait=setTimeout(async()=>{
  try{const q=await coinApi('/quote',{side,amount});if(n===coin.seq)host.innerHTML=coinFacts(q)}
  catch(e){if(n===coin.seq)host.innerHTML=`<p class="tokenNote stop">${esc(e.message)}</p>`}
 },350)
}
function coinFacts(q){
 const unit=q.side==='buy'?coinSymbol():'ETH',row=(k,v)=>`<div class="line"><span>${k}</span><span>${v}</span></div>`,loss=Number(q.lossPct)
 return row('You get about',floorText(BigInt(q.out),18)+' '+unit)+row('At least',floorText(coinLeast(q),18)+' '+unit)+row('Fees and price move',loss.toFixed(1)+'%')+(loss>10?`<p class="tokenNote warn">This trade moves the price a lot. A smaller amount costs less.</p>`:'')
}
async function loadCoin(){
 try{coin.state=await coinApi('');coin.failed=false}catch{coin.failed=true}
 await loadHeld();drawCoin()
 if(document.activeElement!==$('coinAmount'))drawTicket()
}
async function loadHeld(){
 if(!user.address||!coin.state?.live){coin.held=null;return}
 try{coin.held=await coinApi('/wallet')}catch(e){if(e.status===401)coin.held=null}
}
// ---- Wallet
async function coinWallet(){
 if(!user.address)throw orderStop('Connect your wallet first.')
 if(!providers.size&&window.ethereum)rememberWallet(window.ethereum)
 const provider=[...providers].find(([,i])=>i.rdns===localStorage.getItem('wallet'))?.[0]
 if(!provider)throw orderStop('The wallet you signed in with is not in this browser. Connect it again.')
 const request=(method,params=[])=>provider.request({method,params}),owner=low(user.address)
 const ready=async()=>{
  const [a]=await request('eth_requestAccounts')
  if(!user.address||low(user.address)!==owner||low(a)!==owner)throw orderStop('The wallet shows another account. Switch to the one you signed in with.')
  if(Number(await request('eth_chainId'))!==Number(COIN_CHAIN))throw orderStop('Switch the wallet to Robinhood Chain first.')
 }
 if(Number(await request('eth_chainId'))!==Number(COIN_CHAIN))try{await request('wallet_switchEthereumChain',[{chainId:COIN_CHAIN}])}catch(e){
  if(e?.code===4001)throw e
  await request('wallet_addEthereumChain',[COIN_NET])
  if(Number(await request('eth_chainId'))!==Number(COIN_CHAIN))await request('wallet_switchEthereumChain',[{chainId:COIN_CHAIN}])
 }
 await ready()
 return {
  // Tried on the chain first, so a transaction that would fail never reaches the wallet's own window.
  async send(to,data,value=0n){
   await ready()
   const tx={from:user.address,to,data,value:'0x'+value.toString(16)}
   try{await request('eth_estimateGas',[tx])}catch(e){if(e?.code===4001)throw e;throw orderStop('The network says this transaction would fail. The price moved, or there is not enough ETH on Robinhood Chain for it and the network fee. Nothing was sent.')}
   return request('eth_sendTransaction',[tx])
  },
  async done(hash){
   for(let i=0;i<60;i++){
    const r=await request('eth_getTransactionReceipt',[hash]).catch(()=>null)
    if(r?.status)return Number(r.status)===1
    await new Promise(r=>setTimeout(r,1500))
   }
   return null
  }
 }
}
const coinTx=hash=>/^0x[0-9a-f]{64}$/i.test(hash)?` <a href="https://robinhoodchain.blockscout.com/tx/${hash}" target="_blank" rel="noopener">See it on the explorer ↗</a>`:''
const coinSays=e=>e?.plain?e.message:e?.code===4001||e?.code==='ACTION_REJECTED'?'You declined it in the wallet. Nothing more was sent.':e?.code===-32002?'The wallet already has a request open. Answer it there first.':'The wallet did not accept the request.'

async function reviewCoin(){
 const s=coin.state,side=coin.side,amount=coinTyped()
 if(!s?.live)return
 if(!user.address)return login()
 if(!amount){$('coinGet').innerHTML='<p class="tokenNote warn">Enter an amount above zero.</p>';return $('coinAmount').focus()}
 const units=unitsOf(amount,18),buy=side==='buy',burn=side==='burn',unit=buy?'ETH':esc(s.symbol)
 modal(`<small>Robinhood Chain · Real tokens${burn?'':', real money'}</small><h2>${SIDES[side][0]} ${esc(s.symbol)}</h2>
 <div class="line"><span>You ${buy?'pay':side}</span><span>${exactText(amount)} ${unit}</span></div>
 <div id="coinReview">${burn?'':'<p role="status">Asking for the price…</p>'}</div>
 <label class="agree"><input type="checkbox" id="coinAgree"><span>${burn?'I understand that these tokens are gone for good and I get nothing back.':'I understand that this token can lose all its value, and that Pons has published no audit of its contracts.'}${buy?' I am not in a place the <a target="_blank" rel="noopener" href="https://ponsfamily.com/terms">Pons terms</a> exclude, such as the EU or the UK.':''}</span></label>
 <p id="coinStatus" role="status"></p><div class="bar"><button id="coinSign" class="solid" disabled>${burn?'Burn for good':'Continue in the wallet'}</button></div>
 <p class="credit">${side==='sell'?'The wallet may ask three times: twice to allow exactly this amount, then for the sale. ':''}Your wallet sends it, and you pay a small network fee in ETH on Robinhood Chain. A finished transaction cannot be undone.${burn?'':' The trade goes through the Uniswap router at your minimum or better, or not at all. Not financial advice.'}</p>`)
 let q=null,asked=0,running=false
 const say=(text,html='')=>{if($('coinStatus')){$('coinStatus').textContent=text;if(html)$('coinStatus').insertAdjacentHTML('beforeend',html)}}
 const box=$('coinReview'),open=()=>box.isConnected&&panel.open
 const ask=async()=>{const n=await coinApi('/quote',{side,amount});q=n;asked=Date.now();if(open())box.innerHTML=coinFacts(q)}
 const ready=()=>{if(open())$('coinSign').disabled=running||!$('coinAgree').checked||!burn&&!q}
 $('coinAgree').onchange=ready
 if(!burn)try{await ask()}catch(e){if(open())box.innerHTML=`<p class="tokenNote stop">${esc(e.message)}</p>`;return}
 ready()
 if(!open())return
 $('coinSign').onclick=async()=>{
  if(running||coin.busy)return
  running=coin.busy=true;ready()
  let sent=''
  try{
   if(!buy){
    await loadHeld()
    if(!coin.held)throw orderStop('Your balance is not reaching us right now. Try again in a moment.')
    if(BigInt(coin.held.balance)<units)throw orderStop('You hold '+floorText(BigInt(coin.held.balance),18)+' '+s.symbol+', less than this amount.')
   }
   // A quote older than 20 seconds is asked again. If the new one is below the shown minimum, the person decides again.
   const least=q&&coinLeast(q)
   const same=async()=>{if(Date.now()-asked<20000)return;await ask();if(BigInt(q.out)<least)throw orderStop('The price moved. Look at the new numbers and continue if they suit you.')}
   if(!burn)await same()
   say('Open your wallet…')
   const w=await coinWallet()
   const step=async(text,to,data,value)=>{say(text);const hash=await w.send(to,data,value);sent=hash;say('Sent. Waiting for the network…');const ok=await w.done(hash);if(ok===null)throw orderStop('Sent, but the network has not confirmed it yet. Check it on the explorer before you try again.');if(!ok)throw orderStop('The network refused the transaction. The price probably moved. Only the network fee was spent.')}
   if(burn)await step('Confirm the burn in your wallet.',s.address,coinData.burn(units))
   else{
    if(!buy){
     const soon=Math.floor(Date.now()/1000)+600
     if(BigInt(coin.held.toPermit2)<units)await step('First allow exactly this amount in your wallet.',s.address,coinData.approve(COIN_PERMIT2,units))
     if(BigInt(coin.held.toRouter)<units||coin.held.toRouterUntil<soon)await step('Now allow the router to take it, for 30 minutes.',COIN_PERMIT2,coinData.permit(s.address,units,Math.floor(Date.now()/1000)+1800))
     await same()
    }
    await step('Confirm the '+(buy?'purchase':'sale')+' in your wallet.',COIN_ROUTER,coinData.swap(s.key,buy,units,least,Math.floor(Date.now()/1000)+300),buy?units:0n)
   }
   say(burn?'Burned. The supply is smaller now.':buy?'Done. The tokens are in your wallet.':'Done. The ETH is in your wallet.',coinTx(sent))
   $('coinAmount').value='';running='over'
   if(open())$('coinSign').hidden=true
  }catch(e){running=false;say(coinSays(e),sent?coinTx(sent):'')}
  finally{coin.busy=false;ready();loadCoin()}
 }
}
{
 $('coinSides').onclick=e=>{const b=e.target.closest('[data-side]');if(b&&Object.hasOwn(SIDES,b.dataset.side)&&b.dataset.side!==coin.side){coin.side=b.dataset.side;$('coinAmount').value='';drawTicket()}}
 $('coinAmount').oninput=coinEstimate
 $('coinSlipPick').onchange=coinEstimate
 $('coinMax').onclick=()=>{if(coin.held){$('coinAmount').value=coin.held.balanceText.replace(/\.0$/,'');coinEstimate()}}
 $('coinForm').onsubmit=e=>{e.preventDefault();reviewCoin()}
 $('coinLook').oninput=e=>{coin.peek=e.target.value/1000;drawCoin()}
 drawCoin();drawTicket()
 // Read only while somebody looks at it.
 let seen=false
 if(!local){
  new IntersectionObserver(([e])=>{if(e.isIntersecting&&!seen){seen=true;loadCoin()}else seen=e.isIntersecting},{rootMargin:'300px'}).observe($('token'))
  setInterval(()=>{if(seen&&!document.hidden&&!coin.busy&&!panel.open&&coin.state?.live!==false)loadCoin()},15000)
 }
}
