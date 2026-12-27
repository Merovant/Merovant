// The facade: market figures on the plate's border, and the glasshouse where a trade starts.
(()=>{
 const num=(n,d=2)=>Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})
 const pc=n=>(n>0?'+':n<0?'−':'')+num(Math.abs(n))+'%'
 const side=n=>n>0?'up':n<0?'down':'flat'
 const move=n=>`<span class="${side(n)}"><i aria-hidden="true">${n>0?'▲':n<0?'▼':'■'}</i>${pc(n)}</span>`

 // Instrument Serif has no tabular figures: every digit gets the same box, so a new value never moves its neighbours.
 const still=(v,cls='')=>`<span class="${cls}" role="img" aria-label="${v}">${String(v).replace(/\d/g,'<b>$&</b>')}</span>`

 /* The border of the plate has one division per stock, from the largest fall to the largest rise. */
 window.drawFacade=()=>{
  const {wall,failed,session}=window.wallState(),s=wall?.summary,host=$('datum'),zebra=$('zebra')
  if(!wall?.stocks.length){
   zebra.innerHTML=''
   host.innerHTML=failed?'<p>Market figures are not reaching us right now. Everything else works as usual.</p>':'<p>Reading the market…</p>'
   return
  }
  const rows=s?wall.stocks.filter(q=>q.pct!==null&&new Date(q.time*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'})===s.day).sort((a,b)=>a.pct-b.pct):[]
  const marksHtml=rows.map(q=>`<i class="${side(q.pct)}"></i>`).join('')
  if(zebra.dataset.v!==marksHtml){zebra.dataset.v=marksHtml;zebra.innerHTML=marksHtml}
  const rest=s?s.counted-s.up-s.down:0,first=s&&wall.stocks.find(q=>q.symbol===s.gainers[0])
  const html=(s?`<dl><div class="fell"><dd><i class="down" aria-hidden="true">▼</i>${still(Number(s.down))}</dd><dt>fell</dt></div>
${s.dollars>0?`<div class="money"><dd>${still('≈ $'+num(s.dollars/1e9,1))} billion</dd><dt>traded ${session.open?'today':'in the last session'} <span>price × volume</span></dt></div>`:''}
<div class="mean"><dd class="${side(s.average)}">${still(pc(s.average))}</dd><dt>average move</dt></div>
${first?`<div class="lead"><dd><button data-pick="${esc(first.symbol)}" aria-label="${esc(first.symbol)}, ${pc(first.pct)}, see its candles">${esc(first.symbol)} ${still(pc(first.pct),'up')}</button></dd><dt>leader of the day</dt></div>`:''}
<div class="rose"><dd>${still(Number(s.up))}<i class="up" aria-hidden="true">▲</i></dd><dt>rose</dt></div></dl>`:'')
+`<p>${s?`Each mark is one of ${Number(s.counted)} US stocks${s.counted<wall.total?` with fresh prices, out of ${Number(wall.total)}`:''}: ${Number(s.down)} fell, ${Number(s.up)} rose${rest>0?`, ${rest} unchanged`:''}. `:''}Yahoo Finance. ${session.text}, ${session.clock} New York. ${failed?'Saved figures':'May be delayed'}.</p>`
  if(host.dataset.v!==html){host.dataset.v=html;host.innerHTML=html}
 }

 $('datum').onclick=e=>{const b=e.target.closest('[data-pick]');if(b)window.wallState().show(b.dataset.pick)}

 /* The glasshouse: panes are the scale, the vine is the stock's month of closing prices. */
 let picked='NVDA'
 const PICKS=['NVDA','TSLA','AAPL','JPM','LLY'],W=1000,H=560,TOP=236,SILL=506
 const day=d=>new Date(d+'T12:00:00Z').toLocaleString('en-US',{timeZone:'UTC',month:'short',day:'numeric'})
 $('tradePick').innerHTML=Object.entries(sectors).map(([name,list])=>`<optgroup label="${name}">${Object.entries(list).filter(([s])=>s!=='MS').map(([s,n])=>`<option value="${s}">${s} · ${n}</option>`).join('')}</optgroup>`).join('')
 const pick=s=>{picked=s;drawTrade()}
 $('tradePick').onchange=e=>pick(e.target.value)
 $('stocks').onclick=e=>{const b=e.target.closest('[data-s]');if(b)pick(b.dataset.s)}
 // Iron ribs of the fanlight and the uprights between the panes.
 const bars=Array.from({length:7},(_,i)=>{const a=Math.PI*(i+1)/8;return `M${W/2-90*Math.cos(a)} ${TOP-46*Math.sin(a)}L${W/2-W*.5*Math.cos(a)} ${TOP-TOP*Math.sin(a)}`}).join('')+Array.from({length:7},(_,i)=>`M${W*(i+1)/8} ${TOP}V${H}`).join('')+`M0 ${TOP}H${W}M${W/2-90} ${TOP}A90 46 0 0 1 ${W/2+90} ${TOP}M${W/2-280} ${TOP}A280 146 0 0 1 ${W/2+280} ${TOP}`
 window.drawTrade=()=>{
  const q=quotes.find(q=>q.symbol===picked)
  const quick=()=>PICKS.map(s=>{const l=quotes.find(q=>q.symbol===s)?.values.at(-1);return `<button data-s="${s}" aria-pressed="${s===picked}">${logo(s)}<b>${s}</b>${l?move(l.pct):'—'}</button>`}).join('')
  $('tradePick').value=picked
  if(!q){
   $('vine').innerHTML='';$('vineLabels').innerHTML=''
   $('specimen').innerHTML=`<p class="name">${logo(picked)}${companies[picked]}</p><p>${NO_PRICES}</p><a class="solid" href="#trade/${picked}">${ico('trade')}Buy ${picked}on</a><small>Real order, signed in your wallet</small>`
   $('stocks').innerHTML=quick()
   return
  }
  const v=q.values,last=v.at(-1),p=v.map(x=>x.price),lo=Math.min(...p),hi=Math.max(...p),r=hi-lo||1
  const x=i=>24+(W-48)*i/(p.length-1),y=a=>SILL-26-(SILL-TOP-66)*(a-lo)/r
  const whole=(last.price/p[0]-1)*100,cents=Math.round(last.price*100),token=radar.rows.get(picked)
  const line='M'+p.map((a,i)=>x(i).toFixed(1)+' '+y(a).toFixed(1)).join('L')
  $('vine').setAttribute('viewBox',`0 0 ${W} ${H}`);$('vine').setAttribute('preserveAspectRatio','none')
  $('vine').setAttribute('aria-label',`${companies[picked]}, daily closing prices from ${day(v[0].date)} to ${day(last.date)}, from $${num(p[0])} to $${num(last.price)}`)
  $('vine').innerHTML=`<path class="iron" d="${bars}"/><path class="shade" d="${line}V${SILL}H${x(0)}Z"/><path class="case" d="${line}"/><path class="line" d="${line}"/>`
  const label=(i,cls)=>`<span class="${cls}" style="left:${x(i)/W*100}%;top:${y(p[i])/H*100}%">$${num(p[i])}</span>`,hiAt=p.indexOf(hi),loAt=p.indexOf(lo),end=p.length-1
  $('vineLabels').innerHTML=(hiAt<end-2?label(hiAt,'high'+(hiAt<3?' first':'')):'')+(loAt<end-2?label(loAt,'low'+(loAt<3?' first':loAt>end/2?' late':'')):'')+`<i style="left:${x(end)/W*100}%;top:${y(last.price)/H*100}%"></i><span class="date">${day(v[0].date)}</span><span class="date till">${day(last.date)}</span>`
  $('specimen').innerHTML=`<p class="name">${logo(picked)}${companies[picked]}</p><p class="price">${money(cents)}</p>
<dl><div><dt>Day</dt><dd>${move(last.pct)}</dd></div><div><dt>Since ${day(v[0].date)}</dt><dd>${move(whole)}</dd></div><div><dt>Range</dt><dd>$${num(lo)} – $${num(hi)}</dd></div></dl>
<p class="buys">${picked==='MS'?'Morgan Stanley has no token on Ethereum yet.':token?`100 USDC buys about <strong>${+(100/token.priceUsd).toPrecision(3)} ${picked}on</strong> on Ethereum.`:`You can buy a part of one ${picked}on token.`}</p>
<a class="solid" href="#trade/${picked}">${ico('trade')}Buy ${picked}on</a><small>Real order, signed in your wallet</small>`
  $('stocks').innerHTML=quick()
 }
 drawFacade();drawTrade()
})()
;(()=>{ // A direct link to a block below Explore: hold it in place while the lists above are still filling.
 const target=['#token','#equities','#activity','#connect'].includes(location.hash)&&document.querySelector(location.hash)
 if(!target)return
 const hold=new ResizeObserver(()=>target.scrollIntoView({behavior:'instant'})),stop=()=>hold.disconnect()
 hold.observe($('explore'));setTimeout(stop,4000)
 for(const e of ['wheel','touchstart','keydown','pointerdown','hashchange'])addEventListener(e,stop,{once:true,passive:true})
})()

;(()=>{ // Phone only: the button that opens the folded tables of its block.
 document.querySelectorAll('.unfold').forEach(b=>b.onclick=()=>{
  const shut=b.closest('#wall,.observatory').classList.toggle('folded')
  b.setAttribute('aria-expanded',String(!shut));b.textContent=shut?b.dataset.more:b.dataset.less
 })
})()
