// The Trade form: a live quote for the tokenized stock and an order the person signs in their own wallet (orders.js).
const tokenDesk={info:null,quote:null,timer:0,ticket:0,amount:{buy:'100',sell:'1'},busy:false,kind:'market',limit:{},days:7}
const mayBuy=()=>!!tokenDesk.info?.trading&&tokenDesk.info.access.rule!=='closed'
const usd=n=>'$'+Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const units=n=>Number(n).toLocaleString('en-US',{maximumSignificantDigits:n<1?5:7})
const clock=t=>new Date(t).toISOString().slice(11,16)+' UTC'
async function tokenCall(action,body){
 const r=await fetch('/api/v1/tokens/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),d=await r.json().catch(()=>({}))
 if(!r.ok)throw Error(d.error||'The server did not answer. Try again in a moment.')
 return d
}
// Three marks on one ruler: the share, the fair token price and the pool. The gap between the last two is what the person loses.
function priceRuler(q){
 const wide=6,loss=q.lossPct,off=Math.max(-wide,Math.min(wide,q.side==='buy'?loss:-loss)),x=150+off*22,far=Math.abs(loss)>wide
 return `<svg class="tokenRuler" viewBox="0 0 300 58" role="img" aria-label="This price is ${Math.abs(loss).toFixed(2)}% ${loss>=0?'worse':'better'} for you than the fair price">
 <path class="rule" d="M8 30H292"/>${Array.from({length:13},(_,i)=>`<path class="rule" d="M${18+i*22} 30v${i%2?5:9}"/>`).join('')}
 <path class="gap" d="M150 30H${x}"/><path class="fairMark" d="M150 12v26"/><path class="poolMark" d="M${x} 23l6 7-6 7-6-7z"/>
 <text x="150" y="8" text-anchor="middle">fair</text><text x="${x}" y="54" text-anchor="${x>250?'end':x<50?'start':'middle'}">price${far?' · off the scale':''}</text></svg>`
}
function quoteCard(q){
 const row=(k,v,note='')=>`<div class="line"><span>${k}${note?`<small>${note}</small>`:''}</span><span>${v}</span></div>`,buy=q.side==='buy'
 const per=q.sharesPerToken?`1 ${esc(q.token)} = ${Number(q.sharesPerToken)} ${q.sharesPerToken===1?'share':'shares'}`:'Shares per token not known yet'
 return `<div class="youGet"><small>You receive about</small><strong>${units(q.get.amount)} <i>${esc(q.get.unit)}</i></strong></div>
 ${q.lossPct===null?'':priceRuler(q)}
 ${q.stock?row('Share on the exchange',usd(q.stock.priceUsd),clock(q.stock.at)):''}
 ${q.fair?row('Fair token price',usd(q.fair.priceUsd),q.fair.basis==='issuer'?'posted by Ondo '+clock(q.fair.at):q.fair.basis==='estimate'?'an estimate':per):''}
 ${row('Your price now',usd(q.pool.priceUsd),q.pool.venues.slice(0,3).map(esc).join(', '))}
 ${q.compared?row('Public pools',usd(q.compared.priceUsd),'KyberSwap, for comparison'):''}
 ${q.lossPct===null?'':row('Difference for you',`<b class="${q.lossPct>1?'down':'up'}">${q.lossPct>0?'−':'+'}${Math.abs(q.lossPct).toFixed(2)}%</b>`)}
 ${row('Network fee',q.via==='cow'?'in the price':q.gasUsd===null?'—':'about '+usd(q.gasUsd))}
 ${q.late?`<p class="tokenNote warn">Many quotes are being asked right now. This one is from ${new Date(q.at).toISOString().slice(11,19)} UTC and updates by itself.</p>`:''}
 <p class="tokenNote ${esc(q.verdict)}">${esc(q.note)}</p>`
}
function stopTokenQuotes(){clearTimeout(tokenDesk.timer);tokenDesk.ticket++}
function ticket(){
 stopTokenQuotes()
 const s=active,buy=side==='buy',box=$('ticket'),unit=buy?'USDC':s+'on',limited=mayBuy()&&tokenDesk.kind==='limit',closed=tokenDesk.info?.trading&&!mayBuy()
 const head='<small>Tokenized stock · Ethereum</small>'
 if(local){box.innerHTML=head+'<p>This is an offline copy. Token quotes need the Merovant server.</p>';return}
 if(!tokenDesk.info){
  box.innerHTML=head+'<p role="status">Loading tokens…</p>'
  const mark=user.address
  fetch('/api/v1/tokens').then(r=>r.ok?r.json():Promise.reject()).then(d=>{if(mark!==user.address)return;tokenDesk.info=d;if($('ticket')===box)ticket()}).catch(()=>{if(box.isConnected)box.querySelector('p').textContent='Tokens did not load. Reload the page to try again.'})
  return
 }
 const token=tokenDesk.info.tokens.find(t=>t.symbol===s)
 if(!token){box.innerHTML=head+`<p>${companies[s]} has no token on Ethereum. Try <a href="#trade/NVDA">NVIDIA</a> or <a href="#trade/TSLA">Tesla</a>.</p>`;return}
 box.innerHTML=`${head}
 <div class="switch sides"><button aria-pressed="${buy}" onclick="side='buy';ticket()">Buy</button><button aria-pressed="${!buy}" onclick="side='sell';ticket()">Sell</button></div>
 <label for="units">You ${buy?'pay':'sell'}</label>
 <div class="quantity"><input type="text" inputmode="decimal" autocomplete="off" id="units" value="${esc(tokenDesk.amount[side])}">${unit}</div>
 ${mayBuy()?`<div class="switch kinds" role="group" aria-label="Order type"><button aria-pressed="${!limited}" onclick="tokenDesk.kind='market';ticket()">Now</button><button aria-pressed="${limited}" onclick="tokenDesk.kind='limit';ticket()">At my price</button></div>`:''}
 ${limited?`<div class="limitRow"><label for="limitPrice"><span>${buy?'Pay at most':'Get at least'}, USD per token</span><input id="limitPrice" type="text" inputmode="decimal" autocomplete="off" value="${esc(tokenDesk.limit[s+side]||'')}"></label><label for="limitDays"><span>Wait for</span><select id="limitDays">${[[1,'1 day'],[7,'7 days'],[30,'30 days']].map(([n,l])=>`<option value="${n}" ${n===tokenDesk.days?'selected':''}>${l}</option>`).join('')}</select></label></div>`:''}
 <div id="estimate" aria-busy="true"></div>
 <div class="tokenActions">${mayBuy()||!user.address?`<button id="swapNow" class="solid" disabled>${user.address?(limited?'Place order':buy?'Buy':'Sell')+' with your wallet':'Connect wallet to '+(buy?'buy':'sell')}</button>`:''}</div>
 ${closed?`<p class="tokenNote stop">${esc(tokenDesk.info.access.why)}. You can still read live prices here.</p>`:!tokenDesk.info.trading?`<p class="tokenNote warn">${user.address?'Real orders are not open to this wallet yet. The price above is live.':'Real orders are not open to everyone yet. Connect your wallet to see if yours can place them.'}</p>`:''}
 <div id="feedback" role="status"></div>
 <p class="credit">${s}on is a token by Ondo that follows the share. It is not the share: no vote, no broker account. <a target="_blank" rel="noopener" href="https://etherscan.io/token/${esc(token.address)}">Contract ↗</a> · <a href="#docs">How the quote works ↗</a></p>`
 const input=$('units'),card=$('estimate'),say=t=>{if(input.isConnected)$('feedback').textContent=t}
 const valid=()=>/^\d{1,7}(\.\d{1,6})?$/.test(input.value)&&Number(input.value)>0
 const ask=()=>({symbol:s,side,amount:input.value})
 const priced=()=>/^\d{1,6}(\.\d{1,2})?$/.test($('limitPrice').value)&&Number($('limitPrice').value)>0
 const enable=()=>{const q=tokenDesk.quote,on=!!q&&!tokenDesk.busy;if($('swapNow'))$('swapNow').disabled=!!user.address&&(limited?!valid()||!priced()||tokenDesk.busy:!on||!q.signable||q.late||q.verdict==='stop')}
 const opened=Date.now()
 async function refresh(){
  const run=++tokenDesk.ticket
  clearTimeout(tokenDesk.timer)
  if(!input.isConnected)return
  if(document.hidden||tokenDesk.busy||panel.open){tokenDesk.timer=setTimeout(refresh,3000);return}
  card.setAttribute('aria-busy','true')
  // A page left open asks less often, so the shared limit stays free for people who are looking.
  let wait=Date.now()-Math.max(opened,tokenDesk.touched||0)>180000?60000:20000
  try{const q=await tokenCall('quote',ask());if(run!==tokenDesk.ticket||!input.isConnected)return;tokenDesk.quote=q;card.innerHTML=quoteCard(q);say(mayBuy()&&!q.signable?'No solver offers a price right now, so this quote is for reading only.':'');if(limited&&!$('limitPrice').value&&q.fair){$('limitPrice').value=tokenDesk.limit[s+side]=q.fair.priceUsd.toFixed(2)}}
  catch(e){if(run!==tokenDesk.ticket||!input.isConnected)return;tokenDesk.quote=null;card.innerHTML='';say(e.message);wait=20000}
  card.setAttribute('aria-busy','false');enable()
  tokenDesk.timer=setTimeout(refresh,wait)
 }
 input.oninput=()=>{
  tokenDesk.touched=Date.now();stopTokenQuotes();tokenDesk.quote=null;input.value=input.value.replace(',','.');tokenDesk.amount[side]=input.value;enable()
  if(valid()){say('');card.setAttribute('aria-busy','true');tokenDesk.timer=setTimeout(refresh,500)}
  else{card.innerHTML='';say('Enter an amount above zero with up to six decimals.')}
 }
 if(limited){
  $('limitPrice').oninput=e=>{e.target.value=e.target.value.replace(',','.');tokenDesk.limit[s+side]=e.target.value;enable()}
  $('limitDays').onchange=e=>{tokenDesk.days=Number(e.target.value)}
 }
 if($('swapNow'))$('swapNow').onclick=()=>user.address?reviewOrder({...ask(),...(limited?{limitPriceUsd:Number($('limitPrice').value),days:tokenDesk.days}:{})},tokenDesk.quote):login()
 if(valid())refresh();else input.oninput()
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!panel.open&&!tokenDesk.busy&&$('units')&&location.hash.startsWith('#trade'))ticket()})
