// Explore: the tokens of listed stocks on Ethereum, next to their fair price. The radar on the server measures one token a minute.
const LISTED=priority.filter(s=>s!=='MS') // Morgan Stanley has no token
const sectorOf=s=>Object.keys(sectors).find(k=>sectors[k][s])
const radar={rows:new Map(),failed:false,at:0}
const BEARING=[180,146,112],STARS=['NVDA','TSLA','AAPL'] // degrees clockwise from the right
const SHORT=matchMedia('(max-width:600px)').matches?6:12
let star=0,scale=2,chosenToken='NVDA',tabMode='all',allRows=false
const price=n=>'$'+Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const lastOf=s=>quotes.find(q=>q.symbol===s)?.values.at(-1)
const ageText=r=>r.ageMinutes<1?'just now':r.ageMinutes<60?Number(r.ageMinutes)+' min ago':Math.floor(r.ageMinutes/60)+' h ago'
const gapText=r=>r.lossPct===null?'no fair price now':Math.abs(r.lossPct)<.005?'at the fair price':Math.abs(r.lossPct).toFixed(2)+'% '+(r.lossPct>0?'above':'below')+' fair'
const gapKind=r=>Math.abs(r.lossPct)<=.1?'Kept':r.lossPct>0?'Sell':'Buy'
const press=(box,index)=>box.querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(j===index)))
const setHtml=(box,html)=>{if(box.dataset.html!==html){box.innerHTML=html;box.dataset.html=html}}

function chapter(i){
 star=i
 const s=STARS[i],box=$('chapters'),v=lastOf(s),r=radar.rows.get(s)
 if(!box.children.length)box.innerHTML=STARS.map((x,j)=>`<button style="--x:${50+44*Math.cos(BEARING[j]*Math.PI/180)}%;--y:${50+44*Math.sin(BEARING[j]*Math.PI/180)}%;--n:${j}" onclick="chapter(${j})"><span class="star"></span><span class="starName">${companies[x]}<small>${x}on</small></span></button>`).join('')
 press(box,i)
 $('limb').style.setProperty('--aim',BEARING[i]+'deg')
 // A level arm would run into its own label, so it stops short of it.
 $('limb').classList.toggle('level',BEARING[i]===180)
 const line=(k,n,note)=>`<li><b>${k}</b><strong>${n}</strong><span>${note}</span></li>`
 setHtml($('featured'),`<a class="fundTitle" href="#trade/${s}">${logo(s)}<span>${companies[s]}</span><small>Trade ${s}on ↗</small></a><ul>${v?line('Share',price(v.price),(v.pct>=0?'+':'−')+Math.abs(v.pct).toFixed(2)+'% on the day'):line('Share','—','not available right now')}${r?line('Token',price(r.priceUsd),gapText(r)+', '+ageText(r)):line('Token','—',radar.failed?'not reaching us now':'being measured')}</ul>`)
 window.aimSight?.()
}
function renderMetrics(){
 const rows=[...radar.rows.values()],gap=rows.filter(r=>r.lossPct!==null)
 setHtml($('metrics'),[['Stocks with a token',LISTED.length],['Measured lately',rows.length],['Below fair price',gap.filter(r=>r.lossPct<0).length],['Above fair price',gap.filter(r=>r.lossPct>0).length]].map(([k,v])=>`<div><strong>${v}</strong><small>${k}</small></div>`).join(''))
}
// One lane per sector. Every mark is a token, left of the middle it costs less than its fair price, right of it more.
function gapView(){
 const scales=[1,2,5],ranges=$('ranges'),at=p=>50+46*Math.max(-1,Math.min(1,p/scale))
 if(!ranges.children.length)ranges.innerHTML=scales.map(n=>`<button onclick="scale=${n};gapView()">±${n}%</button>`).join('')
 press(ranges,scales.indexOf(scale))
 const known=s=>radar.rows.get(s)?.lossPct!=null
 if(!known(chosenToken))chosenToken=LISTED.find(known)||chosenToken
 setHtml($('track'),Object.keys(sectors).map(name=>`<div class="lane"><span class="laneName">${name}</span><div class="laneSky">${LISTED.filter(s=>sectors[name][s]&&known(s)).map(s=>{const r=radar.rows.get(s),far=Math.abs(r.lossPct)>scale;return `<button class="pulse ${gapKind(r)}${far?' far':''}" data-s="${s}" title="${s}on · ${gapText(r)}" aria-label="${companies[s]}, ${gapText(r)}${far?', off the scale':''}" style="left:${at(r.lossPct)}%" onclick="chooseToken('${s}')"><span></span></button>`}).join('')}</div></div>`).join('')+`<div class="hours">${[-1,-.5,0,.5,1].map(k=>`<span class="tick" style="left:${at(k*scale)}%">${k?(k>0?'+':'−')+Math.abs(k*scale)+'%':'fair'}</span>`).join('')}</div>`)
 $('eventCount').textContent=radar.rows.size?radar.rows.size+' of '+LISTED.length+' measured':radar.failed?'No answer from the server':'Measuring, one a minute'
 chooseToken(chosenToken)
}
function chooseToken(s){
 chosenToken=s
 $('track').querySelectorAll('.pulse').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.s===s)))
 const r=radar.rows.get(s),row=(k,v)=>`<div><dt>${k}</dt><dd>${v}</dd></div>`
 setHtml($('note'),r?`<small>${s}on · measured ${ageText(r)}</small><a class="noteName" href="#trade/${s}">${companies[s]} ↗</a><dl>${row('For 100 USDC',price(r.priceUsd)+' per token')}${row('Fair price',r.fairUsd===null?'not known now':price(r.fairUsd))}${row('Difference',gapText(r))}</dl>`
  :`<small>Token prices</small><p>${local?'This is an offline copy. Token prices need the Merovant server.':radar.failed?'Token prices are not reaching us right now. They will retry in a minute.':'The first tokens are being measured. One is asked for every minute.'}</p>`)
}
async function readRadar(){
 if(local||document.hidden)return
 try{
  const r=await fetch('/api/v1/tokens/radar');if(!r.ok)throw Error()
  const d=await r.json()
  radar.rows=new Map([...d.tokens,...d.withoutFairPrice].map(x=>[x.symbol,x]));radar.failed=false;radar.at=Date.now()
 }catch{radar.failed=true}
 drawTokens()
}
function drawTokens(){chapter(star);renderMetrics();gapView();renderDirectory();window.drawTrade?.()}

function directory(mode){
 if(mode==='mine'&&!user.address)return login()
 tabMode=mode;renderDirectory()
}
function renderDirectory(){
 for(const id of ['all','mine'])$(id).setAttribute('aria-pressed',String(tabMode===id))
 const text=$('query').value.toLowerCase().trim(),sector=$('asset').value,order=$('sort').value,gap=s=>Math.abs(radar.rows.get(s)?.lossPct??1e6)
 const list=LISTED.filter(s=>(tabMode==='all'||user.list.includes(s))&&(!sector||sectors[sector][s])&&(s+'on '+companies[s]).toLowerCase().includes(text))
 list.sort((a,b)=>(order==='day'?Math.abs(lastOf(b)?.pct??0)-Math.abs(lastOf(a)?.pct??0):order==='gap'?gap(a)-gap(b):0)||companies[a].localeCompare(companies[b]))
 if(!list.length)return setHtml($('rows'),'<p>'+(tabMode==='mine'&&!user.list.length?'Your watchlist is empty. Press ☆ next to a stock to keep it here.':'No matches. Try another sector or name.')+'</p><button class="outline" onclick="resetDirectory()">Show all stocks</button>')
 const shown=allRows||text||sector||tabMode==='mine'?list:list.slice(0,SHORT)
 setHtml($('rows'),`<div class="folioHead" aria-hidden="true"><span>Stock</span><span>Share, today</span><span>Token on Ethereum</span><span>Against fair</span></div>`+shown.map(s=>{
  const v=lastOf(s),r=radar.rows.get(s),kept=user.list.includes(s)
  return `<div class="folio">${logo(s)}<div class="fName"><a href="#trade/${s}">${companies[s]}</a><small>${s}on · ${sectorOf(s)}</small></div><div class="fShare">${v?price(v.price)+' '+percent(v.pct):'—'}</div><div class="fToken">${r?price(r.priceUsd)+`<small>${ageText(r)}</small>`:'<small>not measured yet</small>'}</div><div class="fGap ${r&&r.lossPct!==null?gapKind(r):''}">${r?gapText(r):'—'}</div><button class="keep" aria-pressed="${kept}" aria-label="${kept?'Remove':'Add'} ${companies[s]} ${kept?'from':'to'} watchlist" onclick="save('${s}')">${kept?'★':'☆'}</button></div>`
 }).join('')+(list.length>shown.length?`<button class="outline moreRows" onclick="allRows=true;renderDirectory()">Show all ${list.length} stocks</button>`:''))
}
function resetDirectory(){$('query').value='';$('asset').value='';directory('all')}
$('asset').insertAdjacentHTML('beforeend',Object.keys(sectors).map(s=>`<option>${s}</option>`).join(''))
$('query').oninput=$('asset').onchange=$('sort').onchange=renderDirectory

const film=$('film'),player=$('player')
const calmer=matchMedia('(prefers-reduced-motion: reduce)')
let visibleLake=false,allowMotion=!calmer.matches&&!navigator.connection?.saveData
film.muted=true
function playbackUI(on){
 player.textContent=on?'Ⅱ  Pause':'▷  Play'
 player.setAttribute('aria-label',(on?'Pause':'Play')+' background video')
}
function syncPlayback(){
 if(!visibleLake||document.hidden||!allowMotion||panel.open){film.pause();return}
 if(!film.hasAttribute('src'))film.src=film.dataset.src
 film.play().catch(()=>playbackUI(false))
}
film.onplaying=()=>{film.classList.add('visible');playbackUI(true)}
film.onpause=()=>playbackUI(false)
film.onerror=()=>{film.classList.remove('visible');player.hidden=true}
player.onclick=()=>{allowMotion=film.paused;syncPlayback()}
calmer.onchange=()=>{allowMotion=!calmer.matches;syncPlayback()}
document.addEventListener('visibilitychange',()=>{syncPlayback();if(!document.hidden&&Date.now()-radar.at>60000)readRadar()})
new IntersectionObserver(([e])=>{visibleLake=e.intersectionRatio>=0.08;syncPlayback()},{threshold:[0,0.08]}).observe(film)
panel.addEventListener('toggle',syncPlayback)
drawTokens()
readRadar()
if(!local)setInterval(readRadar,60000)
