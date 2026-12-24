// The market wall and the header ticker. Every figure comes from /api/v1/wall (Yahoo Finance); nothing moves unless a value changed.
(()=>{
 const box=$('wall'),strip=$('tickerStrip'),NAMES={pct:'day',week:'week',month:'month'}
 let wall=null,failed=false,readTime=0,span='pct',order='move',sector='',all=false,seen=false,inView=false,landed=false,tapeStill=false
 const at=(t,o)=>new Date(t*1000).toLocaleString('en-US',{hourCycle:'h23',...o})
 const dayName=iso=>new Date(iso+'T12:00:00Z').toLocaleString('en-US',{timeZone:'UTC',month:'short',day:'numeric'})
 const utc=t=>at(t,{timeZone:'UTC',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})+' UTC'
 const nyDay=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'})
 const num=(n,d=2)=>n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})
 const side=n=>n>0?'up':n<0?'down':'flat'
 const signed=(n,d=2)=>(n>0?'+':n<0?'−':'')+num(Math.abs(n),d)
 const pc=n=>n===null||n===undefined?'—':signed(n)+'%'
 const arrow=n=>n>0?'▲':n<0?'▼':'■'
 const move=n=>`<span class="${side(n)}"><i aria-hidden="true">${n===null?'':arrow(n)}</i>${pc(n)}</span>`
 const short=n=>n>=1e9?num(n/1e9,2)+'B':n>=1e6?num(n/1e6,1)+'M':num(n/1e3,0)+'K'
 const level=q=>q.symbol==='^TNX'?num(q.price)+'%':num(q.price)
 const mark=s=>marks[s]?`<img alt="" width="24" height="24" src="${marks[s]}">`:`<i class="sigil" aria-hidden="true">${esc(s.length<3?s:s[0]+s[1].toLowerCase())}</i>`
 const find=s=>wall?.stocks.find(q=>q.symbol===s)
 const spark=(line,w=100,h=30)=>{
  if(!line||line.length<2)return ''
  const lo=Math.min(...line),r=Math.max(...line)-lo||1
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="M${line.map((v,i)=>(w*i/(line.length-1)).toFixed(1)+' '+(h-2-(h-4)*(v-lo)/r).toFixed(1)).join('L')}"/></svg>`
 }
 // One split-flap card per character. Only the characters that differ fold over.
 // Idea: split-flap board, own principle
 function flaps(el,text,label){
  if(!el||el.dataset.v===text)return
  const old=(el.dataset.v||'').padStart(text.length),chars=[...text]
  el.dataset.v=text
  if(el.childElementCount!==chars.length+1)el.innerHTML='<span class="spoken"></span>'+'<span class="flap" aria-hidden="true"></span>'.repeat(chars.length)
  el.firstChild.textContent=label||text
  chars.forEach((c,i)=>{
   const f=el.children[i+1],was=old.length===chars.length?old[i]:' '
   if(f.dataset.c===c)return
   f.dataset.c=c;f.className='flap'+(/[.,]/.test(c)?' thin':'');f.style.setProperty('--i',i)
   f.innerHTML=`<b>${c}</b><b>${was}</b><b>${was}</b><b>${c}</b>`
  })
 }

 // A landed card is two plain halves again, so no 3D layers stay behind.
 box.addEventListener('animationend',e=>{if(e.animationName!=='foldIn')return;const f=e.target.parentNode;f.children[1].textContent=e.target.textContent;f.children[3].remove();f.children[2].remove()})

 /* ---- Session: only the data decides whether the market is open ---- */
 function session(){
  const s=wall?.summary,t=wall?.asof
  if(!t)return null
  const day=s?.day||nyDay(t),now=Date.now()/1000,today=nyDay(now)
  const clock=at(t,{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit'})
  const open=day===today&&now-t<2700&&clock<'16:00'
  return {day,open,clock,text:open?'Trading now, '+dayName(day):'Last session, '+dayName(day)}
 }

 /* ---- Header ticker ---- */
 const tickItem=(key,q,i,body)=>`<${i<0?'span':'button tabindex="-1"'} class="tk" data-key="${esc(key)}"${i<0?'':` data-pick="${esc(key)}"`}>${body}</${i<0?'span':'button'}>`
 function tape(){
  let items,note
  if(wall?.stocks.length){
   const s=session()
   items=[...wall.indexes.map(q=>[q.symbol,q,-1,`<em>${esc(q.name)}</em> ${level(q)} ${move(q.pct)}`]),...wall.stocks.map((q,i)=>[q.symbol,q,i,`<b>${esc(q.symbol)}</b> $${num(q.price)} ${move(q.pct)}`])]
   note='Yahoo Finance · '+s.text+(failed?' · Saved':' · May be delayed')
  }else{
   items=quotes.map((q,i)=>{const v=q.values.at(-1);return [q.symbol,q,i,`<b>${esc(q.symbol)}</b> $${num(v.price)} ${move(v.pct)}`]})
   note='Yahoo Finance · '+(quotes.some(q=>q.cached)?'Saved snapshot, ':'May be delayed, ')+utc(Math.min(...quotes.map(q=>q.time)))
  }
  $('tickerNote').textContent=note
  const keys=items.map(i=>i[0]).join()
  if(strip.dataset.keys!==keys){
   const row='<span class="tk source">'+esc(note)+'</span>'+items.map(i=>tickItem(...i)).join('')
   strip.dataset.keys=keys
   strip.innerHTML=`<div>${row}</div><div aria-hidden="true">${row}</div>`
   strip.style.setProperty('--time',Math.round(strip.firstChild.offsetWidth/46)+'s')
  }else for(const half of strip.children){
   half.querySelector('.source').textContent=note
   items.forEach(([key,,,body],i)=>{const el=half.children[i+1];if(el.dataset.body!==body){el.dataset.body=body;el.innerHTML=body}})
  }
 }
 function holdTape(on){
  tapeStill=on
  $('ticker').classList.toggle('held',on)
  $('tickerPause').textContent=on?'▷':'Ⅱ'
  $('tickerPause').setAttribute('aria-label',on?'Play market ticker':'Pause market ticker')
 }
 $('tickerPause').onclick=()=>holdTape(!tapeStill)
 strip.onclick=e=>{const b=e.target.closest('[data-pick]');if(b)show(b.dataset.pick)}
 const still=()=>{const s=motionPref.matches||document.documentElement.classList.contains('lite');$('ticker').classList.toggle('still',s);$('tickerRail').tabIndex=s?0:-1;if(!s)$('tickerRail').scrollLeft=0}
 motionPref.addEventListener('change',still)
 new MutationObserver(still).observe(document.documentElement,{attributes:true,attributeFilter:['class']})
 still()

 /* ---- Counters ---- */
 function clockFace(){
  const s=session(),[h,m]=s?s.clock.split(':').map(Number):[]
  const ticks=Array.from({length:60},(_,i)=>`<path d="M100 ${i%5?15:13}V${i%5?19:25}" transform="rotate(${i*6} 100 100)"/>`).join('')
  const roman=['XII','III','VI','IX'].map((t,i)=>`<text x="${[100,158,100,42][i]}" y="${[48,107,166,107][i]}">${t}</text>`).join('')
  $('clockFace').innerHTML=`<circle cx="100" cy="100" r="96"/><circle cx="100" cy="100" r="90"/><circle cx="100" cy="100" r="68" class="faint"/>${ticks}${roman}`+(s?`<path class="hand" d="M97.500 108L100 56L102.500 108Z" transform="rotate(${h%12*30+m/2} 100 100)"/><path class="hand" d="M98.400 112L100 26L101.600 112Z" transform="rotate(${m*6} 100 100)"/><circle cx="100" cy="100" r="4" class="hand"/>`:'')
  $('session').innerHTML=s?`<strong>${s.text}</strong><span>${s.clock} New York</span>`:'<strong>Waiting for quotes</strong>'
 }
 function counters(){
  const s=wall?.summary,money=s&&s.dollars>0
  box.classList.toggle('noMoney',!money)
  if(money){
   const text=num(s.dollars/1e6,0)
   if($('dollars').dataset.kind!=='money'){$('dollars').dataset.kind='money';$('dollars').innerHTML='<span class="unit">≈ $</span><span class="flaps big" id="bigFlaps"></span><span class="unit word">million</span>'}
   if(seen)flaps($('bigFlaps'),text)
   else if(!$('bigFlaps').childElementCount){$('bigFlaps').innerHTML='<span class="spoken">'+text+'</span>'+[...text].map(c=>`<span class="flap${c===','?' thin':''}" aria-hidden="true"></span>`).join('')}
   const n=session()
   $('dollarsNote').textContent=`${n.open?'Changed hands today':'Changed hands in the last session, '+dayName(s.day)}. ${s.counted} stocks, price × volume.`
  }else{$('dollars').textContent='';delete $('dollars').dataset.kind;$('dollarsNote').textContent=wall?'The turnover counter is waiting for a full reading.':failed?'':'Reading the first quotes…'}
  if(!s){$('counters').innerHTML='';$('counters').hidden=true;return}
  $('counters').hidden=false
  if(!$('counters').childElementCount)$('counters').innerHTML=`<div class="breadth"><div class="breadthHead"><p><i class="up" aria-hidden="true">▲</i><span class="flaps" id="nUp"></span> rising</p><p id="flatCount"></p><p><i class="down" aria-hidden="true">▼</i><span class="flaps" id="nDown"></span> falling</p></div><div id="shareBar" aria-hidden="true"><i></i><i></i><i></i></div><svg id="needles" aria-hidden="true" viewBox="0 0 400 90" preserveAspectRatio="none"></svg><small>One needle per stock, from the largest rise to the largest fall of the day</small></div>
<dl class="tallies"><div><dt>Shares traded</dt><dd class="flaps" id="nShares"></dd></div><div><dt>Average move</dt><dd class="flaps" id="nAverage"></dd></div><div><dt>Within 5% of the year’s high</dt><dd class="flaps" id="nHigh"></dd></div><div><dt>Within 5% of the year’s low</dt><dd class="flaps" id="nLow"></dd></div></dl>`
  $('flatCount').textContent=s.flat?s.flat+' unchanged':''
  ;[s.up,s.flat,s.down].forEach((n,i)=>{$('shareBar').children[i].style.flexGrow=n;$('shareBar').children[i].hidden=!n})
  $('nAverage').classList.toggle('down',s.average<0);$('nAverage').classList.toggle('up',s.average>0)
  if(seen){
   flaps($('nUp'),String(s.up));flaps($('nDown'),String(s.down))
   if(s.shares>0)flaps($('nShares'),short(s.shares));else $('nShares').textContent='—'
   flaps($('nAverage'),pc(s.average));flaps($('nHigh'),String(s.nearHigh));flaps($('nLow'),String(s.nearLow))
  }
  const rows=wall.stocks.filter(q=>q.pct!==null&&nyDay(q.time)===s.day).map(q=>q.pct).sort((a,b)=>b-a),hi=Math.max(rows[0],0),lo=Math.min(rows.at(-1),0),d=400/rows.length
  const y=p=>(88-86*(p-lo)/(hi-lo||1)).toFixed(1),needle=(p,i)=>`M${((i+.5)*d).toFixed(1)} ${y(0)}V${y(p)}`
  $('needles').innerHTML=`<path class="zero" d="M0 ${y(0)}H400"/><path class="up" d="${rows.map((p,i)=>p>0?needle(p,i):'').join('')}"/><path class="down" d="${rows.map((p,i)=>p<0?needle(p,i):'').join('')}"/>`
 }
 function indexes(){
  $('indexes').hidden=!wall?.indexes.length
  if(!wall)return
  $('indexes').innerHTML=wall.indexes.map(q=>`<div class="index"><h3>${esc(q.name)}</h3><strong>${level(q)}</strong><p>${move(q.pct)}<span class="${side(q.change)}">${signed(q.change)}${q.symbol==='^TNX'?' pt':''}</span></p>${spark(q.line,100,30)}${q.cached?`<small>Saved, ${utc(q.time)}</small>`:''}</div>`).join('')
 }

 /* ---- The board ---- */
 const orders={move:(a,b)=>(b[span]??-1e9)-(a[span]??-1e9),volume:(a,b)=>(b.volume||0)-(a.volume||0),name:(a,b)=>a.symbol<b.symbol?-1:1}
 const phone=matchMedia('(max-width:600px)')
 const cell=q=>{
  const others=Object.keys(NAMES).filter(k=>k!==span),p=q[span]
  const label=`${q.symbol}, ${q.name}, $${num(q.price)}, ${Object.entries(NAMES).map(([k,n])=>n+' '+pc(q[k])).join(', ')}${q.cached?', saved '+utc(q.time):''}. Show candles`
  return `<span class="who">${mark(q.symbol)}<b>${esc(q.symbol)}</b></span><span class="pc ${side(p)}"><i>${p===null?'':arrow(p)}</i>${p===null?'—':pc(p).slice(0,-1)+'<small>%</small>'}</span><span class="name">${esc(q.name)}</span><span class="price">$${num(q.price)}</span>${spark(q.line)}<span class="vol">${q.cached?'Saved '+at(q.time,{timeZone:'UTC',month:'short',day:'numeric'}):q.volume?short(q.volume)+' sh':''}</span><span class="rest">${others.map(k=>`<span>1${NAMES[k][0].toUpperCase()} <span class="${side(q[k])}">${pc(q[k])}</span></span>`).join('')}</span>${q.yearPos===null?'':`<span class="year"><i style="left:${q.yearPos}%"></i></span>`}<span class="spoken">${esc(label)}</span>`
 }
 function tiles(){
  const host=$('tiles')
  document.querySelectorAll('[data-span]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.span===span)))
  document.querySelectorAll('[data-order]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.order===order)))
  if(!wall){if(!host.childElementCount)host.innerHTML='<span class="tile empty"></span>'.repeat(phone.matches?12:40);return}
  const list=wall.stocks.filter(q=>!sector||q.sector===sector).sort(orders[order]),cut=phone.matches&&!all&&list.length>12
  const shown=cut?list.slice(0,12):list,top=Math.max(...wall.stocks.map(q=>Math.abs(q[span]||0)))||1
  const kept=new Map([...host.querySelectorAll('[data-pick]')].map(b=>[b.dataset.pick,b])),active=document.activeElement
  host.querySelectorAll('.empty').forEach(e=>e.remove())
  shown.forEach((q,i)=>{
   let b=kept.get(q.symbol)
   if(!b){b=document.createElement('button');b.className='tile';b.dataset.pick=q.symbol}
   kept.delete(q.symbol)
   const html=cell(q),main=span+q[span]
   if(b.dataset.html!==html){
    const turned=b.dataset.main!==undefined&&b.dataset.main!==main
    b.innerHTML=html;b.dataset.html=html;b.dataset.main=main
    b.querySelector('.pc').classList.toggle('turn',turned)
   }
   b.classList.toggle('cached',q.cached)
   b.style.setProperty('--i',i);b.style.setProperty('--heat',(Math.abs(q[span]||0)/top).toFixed(2))
   b.dataset.side=side(q[span]);b.setAttribute('aria-current',String(q.symbol===wantedSymbol))
   if(host.children[i]!==b)host.insertBefore(b,host.children[i]||null)
  })
  kept.forEach(b=>b.remove())
  if(inView)host.classList.add('seen')
  if(active&&host.contains(active)&&document.activeElement!==active)active.focus({preventScroll:true})
  $('allTiles').hidden=!cut;$('allTiles').textContent='Show all '+list.length+' stocks'
  const saved=wall.stocks.filter(q=>q.cached).length
  $('boardNote').textContent=(list.length===wall.total?wall.total+' stocks':list.length+' of '+wall.total+' stocks')+(saved?' · '+saved+' from an earlier reading':'')
 }
 $('tiles').onclick=e=>{const b=e.target.closest('[data-pick]');if(b)show(b.dataset.pick)}
 $('spanBar').onclick=e=>{if(e.target.dataset.span){span=e.target.dataset.span;tiles()}}
 $('orderBar').onclick=e=>{if(e.target.dataset.order){order=e.target.dataset.order;tiles()}}
 $('sectorPick').onchange=e=>{sector=e.target.value;tiles()}
 $('allTiles').onclick=()=>{const next=$('tiles').childElementCount;all=true;tiles();$('tiles').children[next]?.focus({preventScroll:true})}
 phone.addEventListener('change',()=>tiles())

 /* ---- Leaders, money and sectors ---- */
 function ledger(){
  const s=wall?.summary,host=$('ledger')
  host.hidden=!s
  if(!s)return
  const up=s.gainers.map(find).filter(Boolean),down=s.losers.map(find).filter(Boolean),far=Math.max(...[...up,...down].map(q=>Math.abs(q.pct)))||1
  const pull=(q,cls)=>q?`<button class="pull ${cls}" data-pick="${esc(q.symbol)}" style="--w:${Math.abs(q.pct)/far}"><b>${esc(q.symbol)}</b>${move(q.pct)}<i class="meter" aria-hidden="true"></i></button>`:'<span></span>'
  const paid=s.active.map(find).filter(q=>q?.volume),most=paid.length?paid[0].volume*paid[0].price:1
  const wide=Math.max(...s.sectors.map(x=>Math.abs(x.pct)))||1
  host.innerHTML=`<section class="pulls"><h3>Furthest moves of the day</h3><div class="pullHead"><span>Falling</span><span>Rising</span></div>${Array.from({length:Math.max(up.length,down.length)},(_,i)=>`<div class="pullRow">${pull(down[i],'down')}${pull(up[i],'up')}</div>`).join('')}</section>
<section class="paid"><h3>Where the money went</h3>${paid.map(q=>`<button data-pick="${esc(q.symbol)}" style="--w:${q.volume*q.price/most}">${mark(q.symbol)}<b>${esc(q.symbol)}</b><span>≈ $${short(q.volume*q.price)}</span><i class="meter" aria-hidden="true"></i></button>`).join('')||'<p>No volume reported yet.</p>'}</section>
<section class="sectors"><h3>Sectors, average move</h3>${s.sectors.map(x=>`<div class="sectorRow ${side(x.pct)}" style="--w:${Math.abs(x.pct)/wide}"><span>${esc(x.name)} <small>${x.count}</small></span><span class="rod" aria-hidden="true"><i></i></span>${move(x.pct)}</div>`).join('')}</section>`
 }
 $('ledger').onclick=e=>{const b=e.target.closest('[data-pick]');if(b)show(b.dataset.pick)}

 /* ---- Price action ---- */
 function show(symbol){
  const go=()=>{chooseStock(symbol);$('priceStudy').scrollIntoView();$('stockPick').focus({preventScroll:true})}
  if(!$('landing').hidden)return go()
  addEventListener('hashchange',()=>setTimeout(go),{once:true});location.hash='explore'
 }
 function options(){
  const pick=$('stockPick'),list=wall?.stocks.length?wall.stocks:Object.keys(barSnapshot).map(symbol=>({symbol,name:companies[symbol],sector:'Saved candles'}))
  const html=[...new Set(list.map(q=>q.sector))].map(g=>`<optgroup label="${esc(g)}">${list.filter(q=>q.sector===g).map(q=>`<option value="${esc(q.symbol)}">${esc(q.symbol)} · ${esc(q.name)}</option>`).join('')}</optgroup>`).join('')
  if(pick.dataset.html!==html){pick.dataset.html=html;pick.innerHTML=html}
  pick.value=wantedSymbol
 }
 window.nameStudy=symbol=>{
  const q=find(symbol),name=q?.name||companies[symbol]||symbol
  $('studyStock').innerHTML=mark(symbol)+`<b>${esc(name)}</b>`+(q?` <span>$${num(q.price)}</span> ${move(q.pct)}`:'')
  const trade=priority.includes(symbol)
  $('tradeLink').hidden=!trade
  if(trade){$('tradeLink').href='#trade/'+symbol;$('tradeLink').textContent='Trade '+symbol}
  $('stockPick').value=symbol
  document.querySelectorAll('#tiles [data-pick]').forEach(b=>b.setAttribute('aria-current',String(b.dataset.pick===symbol)))
 }
 $('stockPick').onchange=e=>chooseStock(e.target.value)

 /* ---- Drawing and reading ---- */
 function foot(){
  const dark=!wall?.stocks.length&&failed
  box.classList.toggle('dark',dark)
  $('wallFoot').innerHTML=dark?(local?'<strong>The wall is dark.</strong> Live quotes need a connection to the Merovant server. Saved prices are in Stock watch below.':'<strong>The wall is dark.</strong> Quotes are not reaching us right now. We try again every minute.')
   :wall?`Source <a href="https://finance.yahoo.com/" target="_blank" rel="noopener">Yahoo Finance ↗</a> · Quotes as of ${utc(wall.asof)} · May be delayed · Checked every minute${failed?'. <strong>The last check failed, these are saved figures.</strong>':''}`:'Source Yahoo Finance · Reading the first quotes…'
 }
 function draw(){
  tape();clockFace();counters();indexes();tiles();ledger();options();nameStudy(wantedSymbol);foot();window.drawFacade?.()
  if(!landed){landed=true;window.landAgain?.()}
 }
 async function read(){
  if(document.hidden)return
  readTime=Date.now()
  try{
   if(local)throw Error('offline')
   const r=await fetch('/api/v1/wall'),data=await r.json()
   if(!r.ok||!data.stocks?.length)throw Error('no quotes')
   wall=data;failed=false
   const names=[...new Set(data.stocks.map(q=>q.sector))]
   if($('sectorPick').options.length!==names.length+1)$('sectorPick').innerHTML='<option value="">All sectors</option>'+names.map(n=>`<option>${esc(n)}</option>`).join('')
   $('sectorPick').value=sector
  }catch{failed=true}
  draw()
 }
 // The facade on the home page reads the same quotes.
 window.wallState=()=>({wall,failed,session:session(),show})
 new IntersectionObserver((e,o)=>{if(!e.some(x=>x.isIntersecting))return;o.disconnect();seen=true;counters()},{threshold:.25}).observe(document.querySelector('.turnover'))
 new IntersectionObserver((e,o)=>{if(!e.some(x=>x.isIntersecting))return;o.disconnect();inView=true;if(wall)$('tiles').classList.add('seen')},{rootMargin:'0px 0px -120px'}).observe($('tiles'))
 tiles();clockFace();options();nameStudy(wantedSymbol);foot()
 read()
 if(!local)setInterval(read,60000)
 document.addEventListener('visibilitychange',()=>{if(!local&&!document.hidden&&Date.now()-readTime>60000)read()})
})()
