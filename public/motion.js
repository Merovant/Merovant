const motionPref=matchMedia('(prefers-reduced-motion: reduce)')
const steps=Array.from(document.querySelectorAll('.pathway button'))
let step=0,running=!motionPref.matches,heroVisible=true
function highlight(n){
 step=n
 steps.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===n)))
 $('home').dataset.phase=n
}
function animatePath(on){
 running=on
 $('sequence').textContent=on?'Ⅱ':'▷'
 $('sequence').setAttribute('aria-label',on?'Pause animation':'Play animation')
 $('home').classList.toggle('still',!on)
}
steps.forEach((b,i)=>b.onclick=()=>{highlight(i);animatePath(false)})
$('sequence').onclick=()=>animatePath(!running)
highlight(0);animatePath(running)
const onscreen=new IntersectionObserver(items=>{
 for(const item of items){
 item.target.classList.toggle('onScreen',item.isIntersecting)
 if(item.target.id==='home')heroVisible=item.isIntersecting
 }
})
for(const id of ['home','tape','connect'])onscreen.observe($(id))
setInterval(()=>{if(running&&heroVisible&&!document.hidden&&!panel.open)highlight((step+1)%3)},3400)
document.querySelector('.lightDust').innerHTML=Array.from({length:12},(_,i)=>'<i style="left:'+(49+Math.random()*50)+'%;top:'+(22+Math.random()*65)+'%;animation-delay:-'+i*1.6+'s"></i>').join('')
let chosenSymbol='NVDA',lengthChoice=innerWidth<700?36:78,barIndex=0,scaleOf,plotW=1000,plotH=380
const seriesBySymbol={...barSnapshot},fromNetwork=new Set(),readAt={}
let wantedSymbol=chosenSymbol
const fmtTime=t=>new Date(t*1000).toLocaleString('en-US',{timeZone:'UTC',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
function candleSVG(data,w,h,mini){
 const min=Math.min(...data.map(x=>x[3])),max=Math.max(...data.map(x=>x[2]))
 const y=p=>6+(h-12)*(max-p)/(max-min||1)
 const d=w/data.length
 const markup=data.map((row,i)=>{
 const [t,o,high,low,c]=row,x=(i+.5)*d,bw=d*.57
 const split=i&&t-data[i-1][0]>600
 return (split&&!mini?'<path d="M'+i*d+' 0v'+h+'" stroke="#ffffff55" stroke-dasharray="3 5"/>':'')+
 `<g class="stick" style="--delay:${i*700/data.length}ms" fill="${c>=o?'#98d7bb':'#e69b80'}"><rect x="${x-.55}" y="${y(high)}" width="1.1" height="${Math.max(1,y(low)-y(high))}"/><rect x="${x-bw/2}" y="${y(Math.max(o,c))}" width="${bw}" height="${Math.max(1.7,Math.abs(y(c)-y(o)))}"/></g>`
 }).join('')
 return {markup,min,max}
}
const visibleBars=()=>(seriesBySymbol[chosenSymbol]||[]).slice(-lengthChoice)
function readBar(index){
 const rows=visibleBars(),i=Math.max(0,Math.min(index,rows.length-1))
 if(!rows.length)return
 barIndex=i
 const [t,...prices]=rows[i],x=(i+.5)*plotW/rows.length,y=scaleOf(prices[3]),move=(prices[3]/prices[0]-1)*100
 $('guide').setAttribute('d','M'+x+' 0V'+plotH+'M0 '+y+'H'+plotW)
 $('priceTag').textContent=prices[3].toFixed(2);$('priceTag').style.top=y+'px'
 $('timeTag').textContent=fmtTime(t).split(', ')[1];$('timeTag').style.left=Math.max(24,Math.min(plotW-24,x))+'px'
 $('timeLabels').querySelectorAll('span').forEach(l=>l.style.visibility=Math.abs(parseFloat(l.style.left)-parseFloat($('timeTag').style.left))<48?'hidden':'')
 $('bars').setAttribute('aria-valuenow',String(i+1))
 const txt=prices.map((p,j)=>['O','H','L','C'][j]+' '+p.toFixed(2))
 $('bars').setAttribute('aria-valuetext',fmtTime(t)+' UTC '+txt.join(' '))
 $('ohlc').innerHTML='<span class="at">'+fmtTime(t)+' UTC</span>'+prices.map((p,j)=>'<span><small>'+['Open','High','Low','Close'][j]+'</small>'+p.toFixed(2)+'</span>').join('')+'<span class="'+(move<0?'down':'up')+'"><small>Candle</small>'+(move<0?'−':'+')+Math.abs(move).toFixed(2)+'%</span>'
}
// The chart is drawn in real pixels, so lines stay crisp at any width. Rising candles are hollow, falling ones solid.
let noBars=false
function showBars(keep){
 const rows=visibleBars(),n=rows.length
 if(!n){noBars=true;for(const id of ['bars','priceLabels','timeLabels','ohlc','barSource'])$(id).innerHTML='';plotState('Candles for '+chosenSymbol+' are not available right now.',true);return}
 if(noBars){noBars=false;keep=false;plotState('')}
 plotW=$('bars').clientWidth||1000;plotH=$('bars').clientHeight||380
 const lows=Math.min(...rows.map(r=>r[3])),highs=Math.max(...rows.map(r=>r[2])),pad=(highs-lows||1)*.07,min=lows-pad,max=highs+pad
 scaleOf=p=>plotH*(max-p)/(max-min)
 const raw=(max-min)/6,mag=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].find(k=>k*mag>=raw)*mag,marks=[]
 for(let p=Math.ceil(min/step)*step;p<max;p+=step)marks.push(p)
 const d=plotW/n,bw=Math.max(1.6,Math.min(16,d*.62)),every=Math.ceil(n/(plotW<560?3:6))
 const grid=marks.map(p=>`<path d="M0 ${Math.round(scaleOf(p))+.5}H${plotW}"/>`).join('')
 const splits=rows.map((r,i)=>i&&r[0]-rows[i-1][0]>600?`<path class="split" d="M${i*d} 0V${plotH}"/><text x="${i*d+8}" y="18">${fmtTime(r[0]).split(',')[0]}</text>`:'').join('')
 const sticks=rows.map(([,o,h,l,c],i)=>{
 const x=(i+.5)*d,top=scaleOf(Math.max(o,c)),end=Math.max(top+1.4,scaleOf(Math.min(o,c)))
 return `<g class="stick ${c>=o?'rise':'fall'}" style="--delay:${Math.round(i*600/n)}ms"><path d="M${x} ${scaleOf(h)}V${top}M${x} ${end}V${scaleOf(l)}"/><rect class="${bw<5?'slim':''}" x="${x-bw/2}" y="${top}" width="${bw}" height="${end-top}"/></g>`
 }).join('')
 $('bars').setAttribute('viewBox','0 0 '+plotW+' '+plotH)
 $('bars').setAttribute('aria-valuemax',String(n))
 $('bars').innerHTML='<g class="grid">'+grid+'</g>'+splits+sticks+'<path id="guide"/>'
 $('priceLabels').innerHTML=marks.map(p=>`<span style="top:${scaleOf(p)}px">${p.toFixed(2)}</span>`).join('')+'<output id="priceTag"></output>'
 $('timeLabels').innerHTML=rows.map((r,i)=>i%every===Math.floor(every/2)?`<span style="left:${(i+.5)*d}px">${fmtTime(r[0]).split(', ')[1]}</span>`:'').join('')+'<output id="timeTag"></output>'
 $('barSource').textContent='Yahoo Finance · '+(fromNetwork.has(chosenSymbol)?'May be delayed':'Saved snapshot')+' · '+new Date(rows.at(-1)[0]*1000).toISOString().slice(0,16).replace('T',' ')+' UTC'
 document.querySelectorAll('[data-size]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.size)===lengthChoice)))
 readBar(keep===true?barIndex:n-1)
}
function miniBars(){
 $('miniBars').innerHTML=candleSVG((seriesBySymbol.NVDA||[]).slice(-36),240,62,true).markup
}
// Any stock on the wall can be charted. Its candles are read when it is first chosen.
function plotState(text,retry){
 $('priceStudy').classList.toggle('waiting',Boolean(text))
 $('plotState').innerHTML=text?esc(text)+(retry?' <button>Try again</button>':''):''
 const again=$('plotState').querySelector('button')
 if(again)again.onclick=()=>chooseStock(wantedSymbol)
}
async function readSeries(symbol){
 const r=await fetch('/api/bars/'+symbol)
 const rows=await r.json()
 if(!r.ok||!Array.isArray(rows)||rows.length<78||rows.at(-1)[0]<(seriesBySymbol[symbol]?.at(-1)?.[0]||0))throw Error()
 seriesBySymbol[symbol]=rows;fromNetwork.add(symbol);readAt[symbol]=Date.now()
}
async function chooseStock(symbol){
 wantedSymbol=symbol
 window.nameStudy?.(symbol)
 if(!seriesBySymbol[symbol]){
 plotState('Reading '+symbol+' candles…')
 try{await readSeries(symbol)}catch{if(wantedSymbol===symbol)plotState('Candles for '+symbol+' are not available right now.',true);return}
 if(wantedSymbol!==symbol)return
 }
 plotState('');chosenSymbol=symbol;showBars()
 if(!local&&Date.now()-(readAt[symbol]||0)>300000)readSeries(symbol).catch(()=>fromNetwork.delete(symbol)).then(()=>{if(chosenSymbol===symbol)showBars(true)})
}
$('mini').onclick=()=>{chooseStock('NVDA');$('priceStudy').scrollIntoView()}
document.querySelectorAll('[data-size]').forEach(b=>{b.title=b.dataset.size+' candles';b.onclick=()=>{lengthChoice=Number(b.dataset.size);showBars()}})
$('bars').onpointermove=e=>{
 const r=e.currentTarget.getBoundingClientRect()
 const index=Math.max(0,Math.min(visibleBars().length-1,Math.floor((e.clientX-r.left)/r.width*visibleBars().length)))
 if(index!==barIndex)readBar(index)
}
$('bars').onpointerdown=$('bars').onpointermove
$('bars').onkeydown=e=>{
 if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
 e.preventDefault();readBar(({ArrowRight:barIndex+1,ArrowLeft:barIndex-1,Home:0,End:lengthChoice-1})[e.key])
 }
}
async function loadBars(){
 if(document.hidden)return
 await Promise.all([...new Set(['NVDA',chosenSymbol])].map(s=>readSeries(s).catch(()=>fromNetwork.delete(s))))
 showBars(true);miniBars()
}
showBars();miniBars()
let drawnW=plotW
new ResizeObserver(()=>{if($('bars').clientWidth&&$('bars').clientWidth!==drawnW){drawnW=$('bars').clientWidth;showBars(true)}}).observe($('bars'))
if(!local){loadBars();setInterval(loadBars,300000)}
function setLite(active){
 document.documentElement.classList.toggle('lite',active)
 $('lite').textContent=active?'Lite mode · On':'Lite mode · Off'
 $('lite').setAttribute('aria-pressed',String(active))
 allowMotion=!active&&!motionPref.matches&&!navigator.connection?.saveData
 syncPlayback()
 animatePath(!active&&!motionPref.matches)
 paused=active||motionPref.matches
 pauseTicker()
 try{localStorage.setItem('vesper-lite',String(active))}catch{}
}
$('lite').onclick=()=>setLite(!document.documentElement.classList.contains('lite'))
try{if(localStorage.getItem('vesper-lite')==='true')setLite(true)}catch{}
