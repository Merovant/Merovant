// Header tone, the sight line from the chosen light to its reading, and pausing off screen.
{
 const root=document.documentElement,head=document.querySelector('header')
 const lake=document.querySelector('.lake'),sight=$('sight')
 const darkBlocks=['.descent','.lake','#wall','.observatory','#equities','#connect','.sitefoot'].map(s=>document.querySelector(s))
 const under=(el,y)=>{const r=el.getBoundingClientRect();return r.height>0&&r.top<=y&&r.bottom>y}
 window.toneHeader=()=>{
  const night=root.classList.contains('dusk')&&!$('landing').hidden||darkBlocks.some(el=>under(el,head.getBoundingClientRect().bottom+1))
  head.classList.toggle('night',night)
  head.classList.toggle('clear',Math.abs(lake.getBoundingClientRect().top)<24&&!$('landing').hidden)
 }
 let waiting=false
 const later=()=>{if(waiting)return;waiting=true;requestAnimationFrame(()=>{waiting=false;toneHeader()})}
 addEventListener('scroll',later,{passive:true})
 new MutationObserver(later).observe($('landing'),{attributes:true,attributeFilter:['hidden']})
 // Measured from the layout, moved with a transform only.
 window.aimSight=()=>{
  const star=document.querySelector('#chapters [aria-pressed=true] .star'),box=lake.getBoundingClientRect()
  if(!star||!box.width)return
  const a=star.getBoundingClientRect(),b=$('featured').getBoundingClientRect()
  let x=a.left+a.width/2-box.left,y=a.top+a.height/2-box.top,dx=b.right-box.left-x,dy=b.top-box.top-y
  // From the rim of the light to the node on the reading's upper rule.
  const cut=23/Math.hypot(dx,dy);x+=dx*cut;y+=dy*cut;dx*=1-cut;dy*=1-cut
  const angle=Math.atan2(dy,dx)*180/Math.PI
  sight.style.transform=`translate(${x}px,${y}px) rotate(${angle<0?angle+360:angle}deg) scaleX(${Math.hypot(dx,dy)})`
 }
 const watch=new ResizeObserver(()=>{aimSight();later()})
 watch.observe(lake);watch.observe($('featured'))
 document.fonts?.ready.then(aimSight)
 // Fonts and data can change heights after the first jump to a hash. Land again unless the reader has moved.
 let moved=false
 for(const e of ['wheel','touchstart','keydown','pointerdown'])addEventListener(e,()=>moved=true,{once:true,passive:true})
 const land=()=>{const el=['#explore','#live','#catalog'].includes(location.hash)&&$(location.hash.slice(1));if(el&&!moved&&!$('landing').hidden)el.scrollIntoView({behavior:'instant'})}
 window.landAgain=land
 document.fonts?.ready.then(land)
 if(document.readyState==='complete')land();else addEventListener('load',()=>requestAnimationFrame(land),{once:true})
 $('degrees').innerHTML=Array.from({length:24},(_,i)=>`<text x="300" y="6.5" text-anchor="middle" transform="rotate(${i*15} 300 300)">${i*15}</text>`).join('')
 new IntersectionObserver(([e])=>lake.classList.toggle('onScreen',e.isIntersecting)).observe(lake)
 $('nav').addEventListener('keydown',e=>{if(e.key==='Escape'&&$('nav').classList.contains('open')){toggleMenu(false);$('menu').focus({preventScroll:true})}})
 document.addEventListener('click',e=>{if($('nav').classList.contains('open')&&!head.contains(e.target))toggleMenu(false)})
 $('duskMenu').onclick=()=>$('dusk').click()
 new MutationObserver(()=>{$('duskMenu').hidden=$('dusk').hidden}).observe($('dusk'),{attributes:true,attributeFilter:['hidden']})
 $('duskMenu').hidden=$('dusk').hidden
 toneHeader();aimSight()
}
