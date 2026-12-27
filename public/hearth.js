// The token's ledger under the ticket. Every light over the lake stands for the same number of burned tokens, so counting them gives the total.
// One canvas and one loop. It stops when the lake is off the screen, the tab is hidden, or the person pauses it.
const hearth={data:null,lights:[],unit:10000,on:false,paused:matchMedia('(prefers-reduced-motion: reduce)').matches,frame:0,last:0,time:0,rings:[],shown:0,seen:new Set(),first:true}
const HEARTH_MOST=260,WATER=.612,MOON=.785
const whole=n=>Math.floor(n).toLocaleString('en-US')
const ago=t=>{const s=Math.max(0,(Date.now()-Date.parse(t))/1000);return s<90?'just now':s<5400?Math.round(s/60)+' min ago':s<129600?Math.round(s/3600)+' h ago':Math.round(s/86400)+' days ago'}
// The same place for the same light on every visit.
const chance=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
// 10,000 tokens a light, then 100,000 and so on, so that there are never too many to draw.
function hearthUnit(burned){let u=10000;while(burned/u>HEARTH_MOST)u*=10;return u}
function hearthLights(burned){
 const unit=hearthUnit(burned),many=Math.floor(burned/unit),old=hearth.unit===unit?hearth.lights.length:0
 if(hearth.unit!==unit)hearth.lights=[]
 hearth.unit=unit;hearth.lights.length=Math.min(hearth.lights.length,many)
 for(let i=hearth.lights.length;i<many;i++){
  const far=chance(i+.2)
  hearth.lights.push({x:.02+.96*chance(i+.7),up:.05+.9*Math.pow(chance(i+.4),1.25),size:.45+.75*(1-far),sway:6.283*chance(i+.9),pace:.35+.5*chance(i+.1),born:hearth.time+(hearth.first?.4+2.6*chance(i+.6):.35*(i-old))})
 }
 if(!hearth.first&&many>old)hearth.rings.push({born:hearth.time})
}
let glowKept=null
function hearthGlow(){
 if(glowKept)return glowKept
 const c=document.createElement('canvas');c.width=c.height=96
 const x=c.getContext('2d'),g=x.createRadialGradient(48,48,0,48,48,48)
 for(const [at,col] of [[0,'#fffbe6'],[.09,'#ffe9ad'],[.2,'rgba(255,186,92,.62)'],[.45,'rgba(255,138,52,.17)'],[1,'rgba(255,120,40,0)']])g.addColorStop(at,col)
 x.fillStyle=g;x.fillRect(0,0,96,96);return glowKept=c
}
function hearthDraw(){
 const c=$('hearthLights'),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return
 const d=Math.min(1.5,devicePixelRatio||1);if(c.width!==Math.round(w*d)||c.height!==Math.round(h*d)){c.width=Math.round(w*d);c.height=Math.round(h*d)}
 const x=c.getContext('2d'),glow=hearthGlow(),t=hearth.time,small=w<760,s=Math.max(w/1440,h/720),water=(h-720*s)*.45+720*s*WATER,moon=(w-1440*s)*(small?.76:.7)+1440*s*MOON
 const left=small?.03:.4,wide=small?.94:.58,top=small?h*.4:h*.05,still=hearth.paused&&matchMedia('(prefers-reduced-motion: reduce)').matches
 x.setTransform(d,0,0,d,0,0);x.clearRect(0,0,w,h);x.globalCompositeOperation='lighter'
 // The moon's path on the water.
 x.fillStyle='#d9ecf2'
 for(let i=0;i<46;i++){const deep=chance(i+.3),a=Math.max(0,Math.sin(t*(.7+chance(i))+i*2.4));x.globalAlpha=.26*a*(1-deep*.6);const long=(9+44*deep)*(.6+.6*chance(i+.8));x.fillRect(moon+(chance(i+.5)-.5)*(26+(small?50:120)*deep)-long/2,water+4+deep*(h-water)*.72,long,1+deep*1.4)}
 for(const l of hearth.lights){
  const age=still?99:t-l.born;if(age<=0)continue
  const climb=1-Math.pow(1-Math.min(1,age/5),3),rise=(water-top)*l.up*climb,px=w*(left+wide*l.x)+Math.sin(t*l.pace*.5+l.sway)*(7+9*l.size),py=water-8-rise+Math.sin(t*l.pace+l.sway*2)*5
  const flick=.8+.2*Math.sin(t*(2.1+l.pace*3)+l.sway*5),r=(small?15:21)*l.size,near=Math.min(1,age/.6)
  x.globalAlpha=near*flick;x.drawImage(glow,px-r,py-r,r*2,r*2)
  const down=water+(water-py)*.42;if(down<h){x.globalAlpha=near*flick*.3*(1-l.up*.55);x.drawImage(glow,px-r*.75+Math.sin(t*2+l.sway)*2,down-r*1.5,r*1.5,r*3)}
 }
 // Rings on the water when a new burn arrives.
 x.lineWidth=1.2;x.strokeStyle='#ffdc94'
 hearth.rings=hearth.rings.filter(r=>t-r.born<4.5)
 for(const r of hearth.rings)for(let k=0;k<3;k++){const a=(t-r.born-k*.5)/3;if(a<=0||a>=1)continue;x.globalAlpha=(1-a)*.8;x.beginPath();x.ellipse(w*(left+wide/2),water+(h-water)*.3,a*w*.3,a*w*.045,0,0,6.284);x.stroke()}
 x.globalAlpha=1;x.globalCompositeOperation='source-over'
}
function hearthLoop(now){
 hearth.frame=0;if(!hearth.on||hearth.paused||document.hidden)return
 hearth.time+=Math.min(.05,(now-hearth.last)/1000);hearth.last=now;hearthDraw();hearth.frame=requestAnimationFrame(hearthLoop)
}
function hearthRun(){if(hearth.frame||!hearth.on||hearth.paused||document.hidden)return;hearth.last=performance.now();hearth.frame=requestAnimationFrame(hearthLoop)}
function hearthCount(to){
 const el=$('hearthBurned'),from=hearth.shown;hearth.shown=to
 if(hearth.paused||from===to||document.hidden){el.textContent=whole(to);return}
 const start=performance.now(),run=++hearth.counting
 const step=now=>{if(run!==hearth.counting)return;const p=Math.min(1,(now-start)/2200);el.textContent=whole(from+(to-from)*(1-Math.pow(1-p,4)));if(p<1)requestAnimationFrame(step)}
 requestAnimationFrame(step)
}
hearth.counting=0
const DEALS={buy:'Buy',sell:'Sell',burn:'Burn'}
function hearthShow(d){
 if(!d?.ready){if(!hearth.data)$('hearthNote').textContent='Counting the trades on Robinhood Chain. This takes a few seconds.';return}
 hearth.data=d;document.querySelector('.hearth').classList.remove('waiting')
 hearthLights(d.burns.tokens);hearthCount(d.burns.tokens)
 const cut=n=>n>0&&n<.01?'under 0.01%':n.toLocaleString('en-US',{maximumFractionDigits:2})+'%'
 $('hearthSaid').textContent=d.burns.tokens>0?`${cut(d.shares.burnedPct)} of the supply${d.burns.count===1?', in one burn':', in '+whole(d.burns.count)+' burns'}. ${hearth.lights.length?'Each light is '+whole(hearth.unit)+' MRVT.':''}`:'Nobody has burned MRVT yet. Each burn will light up the lake.'
 for(const [part,n] of [['pool',d.shares.poolPct],['held',d.shares.walletsPct],['burned',d.shares.burnedPct]]){const bar=$('hearthBar').querySelector('.'+part);bar.style.flexBasis=`calc(${Math.max(0,Math.min(100,n))}% - 2px)`;bar.hidden=!n;$('hearthKey').querySelector('.'+part+' b').textContent=cut(n)}
 const cell=(k,v,n)=>`<div><dt>${k}</dt><dd>${v}</dd><dd class="sub">${n}</dd></div>`
 $('hearthFigures').innerHTML=cell('Holders',whole(d.holders),'with 1 MRVT or more')+cell('Trades',whole(d.trades),`${whole(d.buys)} buys, ${whole(d.sells)} sells`)+cell('Traded',short(d.volumeEth)+' ETH',short(d.day.volumeEth)+' ETH in the last 24 hours')+cell('Top ten',cut(d.topTenPct),'of the supply, without the pool')
 $('hearthDeals').innerHTML=d.latest.filter(x=>Object.hasOwn(DEALS,x.kind)&&/^0x[0-9a-f]{64}$/i.test(x.tx)).slice(0,6).map((x,i)=>{
  const mark=x.kind+x.tx+x.tokens,fresh=!hearth.seen.has(mark);hearth.seen.add(mark)
  return `<li class="${x.kind}${fresh?' new':''}" style="--i:${i}"><a href="https://robinhoodchain.blockscout.com/tx/${x.tx}" target="_blank" rel="noopener"><em>${DEALS[x.kind]}</em><span>${short(Number(x.tokens))} MRVT</span><span class="eth">${x.eth===undefined?'':short(Number(x.eth))+' ETH'}</span><time datetime="${esc(x.at)}">${ago(x.at)}</time></a></li>`}).join('')
 $('hearthNote').textContent=`Read from the chain${d.late?', last at '+new Date(d.through).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',timeZone:'UTC',hourCycle:'h23'})+' UTC. New trades are not reaching us right now':''}. Burning does not move the price of the pool by itself.`
 hearth.first=false
 if(hearth.on&&!hearth.paused)hearthRun();else hearthDraw()
}
async function loadHearth(){try{hearthShow(await coinApi('/ledger'))}catch{if(!hearth.data)$('hearthNote').textContent='The numbers are not reaching us right now. Try again in a minute.'}}
function hearthButton(){$('hearthPause').textContent=hearth.paused?'▷':'Ⅱ';$('hearthPause').setAttribute('aria-label',hearth.paused?'Play the lights':'Pause the lights')}
{
 document.documentElement.classList.add('js-coin')
 $('hearthPause').onclick=()=>{hearth.paused=!hearth.paused;hearthButton();hearthRun()}
 hearthButton()
 new IntersectionObserver(([e])=>{hearth.on=e.isIntersecting;if(e.isIntersecting)e.target.closest('.hearth').classList.add('seen');hearthRun()}).observe(document.querySelector('.hearthScene'))
 new IntersectionObserver(([e])=>{e.target.classList.toggle('onScreen',e.isIntersecting);if(e.intersectionRatio>.25)e.target.classList.add('drawn')},{threshold:[0,.3]}).observe(document.querySelector('.coinScene'))
 document.addEventListener('visibilitychange',hearthRun)
 new ResizeObserver(()=>{if(!hearth.frame)hearthDraw()}).observe($('hearthLights'))
 // Starts when the lake itself comes near, so the lights rise in front of the person.
 let near=false
 if(!local){
  new IntersectionObserver(([e])=>{if(e.isIntersecting&&!near)loadHearth();near=e.isIntersecting},{rootMargin:'0px 0px -12% 0px'}).observe(document.querySelector('.hearth'))
  setInterval(()=>{if(near&&!document.hidden&&!panel.open)loadHearth()},15000)
 }
}
