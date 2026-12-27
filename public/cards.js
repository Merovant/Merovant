// Draws the answer of a tool as a card. The site and the chat of an AI client use this same file.
// Text comes from a server and may repeat what people wrote, so it is only ever set as text.
(()=>{
const NS='http://www.w3.org/2000/svg'
const el=(tag,cls,...kids)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.append(...kids.flat().filter(k=>k!==null&&k!==undefined&&k!==false).map(k=>k instanceof Node?k:String(k)));return n}
const svg=(tag,a={},...kids)=>{const n=document.createElementNS(NS,tag);for(const k in a)n.setAttribute(k,a[k]);n.append(...kids.filter(Boolean));return n}
const num=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—'
const usd=n=>Number.isFinite(n)?(n<0?'−$':'$')+num(Math.abs(n)):'—'
const whole=n=>Number.isFinite(n)?Math.floor(n).toLocaleString('en-US'):'—'
const few=n=>Number.isFinite(n)?String(+n.toPrecision(5)):'—'
const pct=n=>Number.isFinite(n)?(n>0?'+':n<0?'−':'')+num(Math.abs(n))+'%':'—'
const WORDS={ok:'Close to fair',warn:'Look twice',stop:'Stop'}
const seal=v=>el('span','mcSeal '+(WORDS[v]?v:'info'),WORDS[v]||'No verdict')
const facts=rows=>el('dl','mcFacts',rows.filter(Boolean).map(([k,v])=>el('div','',el('dt','',k),el('dd','',v))))
const big=(value,label,cls='')=>el('div','mcBig '+cls,el('strong','',value),el('span','',label))
const clamp=(n,a=0,b=100)=>Math.max(a,Math.min(b,n))
// The needle: fair in the middle, further out is further from fair. The scale is not even, so that 1% and 300% both show.
const place=loss=>50+Math.sign(loss)*Math.min(46,Math.log10(1+Math.abs(loss))*18)
function needle(loss){
 const marks=[-100,-10,-1,0,1,10,100],s=svg('svg',{viewBox:'0 0 400 58',class:'mcNeedle',role:'img','aria-label':Number.isFinite(loss)?pct(loss)+' against the fair price':'No fair price'})
 s.append(svg('path',{d:'M10 30H390',class:'mcRail'}))
 for(let i=0;i<=60;i++)s.append(svg('path',{d:`M${10+i*380/60} ${i%10?27:24}V30`,class:'mcTick'}))
 for(const m of marks){const x=place(m)*4,t=svg('text',{x,y:50});t.textContent=!m?'fair':Math.abs(m)===1?'':(m>0?'+':'−')+Math.abs(m)+'%';s.append(svg('path',{d:`M${x} 20V34`,class:'mcTick mcStrong'}),t)}
 if(Number.isFinite(loss))s.append(svg('path',{d:'M0 30L-6 6L0 0L6 6Z',transform:`translate(${place(loss)*4} 0)`,class:'mcHand'}))
 return s
}
const bar=(part,cls='')=>{const b=el('i','mcBar '+cls,el('b',''));b.firstChild.style.width=clamp(part)+'%';return b}
// One light for every 10,000 burned MRVT, always in the same places. The new ones shine brighter.
const chance=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
function lights(count,fresh=0){
 let unit=1;while(count/unit>400)unit*=10
 const n=Math.floor(count/unit),from=n-Math.floor(fresh/unit),s=svg('svg',{viewBox:'0 0 600 118',class:'mcLights',preserveAspectRatio:'xMidYMid slice',role:'img','aria-label':whole(n)+' lights'},svg('radialGradient',{id:'mcGlow'},svg('stop',{offset:0,'stop-color':'#ffe2a0','stop-opacity':.95}),svg('stop',{offset:.3,'stop-color':'#ffb14e','stop-opacity':.42}),svg('stop',{offset:1,'stop-color':'#ff8a30','stop-opacity':0})))
 for(let i=0;i<n;i++){const r=.8+1.5*chance(i+.2),x=8+584*chance(i+.7),y=16+94*chance(i+.4),g=svg('g',{class:i>=from?'mcNew':'',style:`animation-delay:${(chance(i+.9)*-5).toFixed(2)}s`});g.append(svg('circle',{cx:x.toFixed(1),cy:y.toFixed(1),r:(r*6).toFixed(1),fill:'url(#mcGlow)',class:'halo'}),svg('circle',{cx:x.toFixed(1),cy:y.toFixed(1),r:r.toFixed(1)}));s.append(g)}
 return {node:s,unit}
}
const say=(...t)=>el('p','mcSay',...t),note=t=>t?el('p','mcNote',t):null
const CARDS={
 token_quote(d){
  const q=d.quote,buy=q.side!=='sell'
  return {title:q.token,sub:buy?'Buying on Ethereum':'Selling on Ethereum',seal:q.verdict,body:[
   el('div','mcPair',big(usd(q.pool.priceUsd),'the price you would get'),big(q.fair?usd(q.fair.priceUsd):'—','the fair price','soft')),needle(q.lossPct),
   facts([['You pay',few(q.pay.amount)+' '+q.pay.unit],['You get',few(q.get.amount)+' '+q.get.unit],['Worth at the fair price',usd(d.worthUsd)],['Against fair',Number.isFinite(q.lossPct)?num(Math.abs(q.lossPct))+'% '+(q.lossPct<0?'better':'worse'):'—']]),note(q.note)],
   next:buy?[['And if you sold it straight back?','round_trip',{symbol:q.symbol,amountUsdc:q.pay.amount}]]:[]}
 },
 round_trip(d){
  const back=d.returnsUsdc
  return {title:d.token,sub:'Bought and sold straight back',seal:back===null||d.lostPct>10?'stop':d.lostPct>2?'warn':'ok',body:[
   el('div','mcTrip',big('$'+few(d.paysUsdc),'in'),el('span','mcArrow','→'),big(back===null?'nothing':usd(back),back===null?'nobody buys that many':'back')),
   bar(back===null?0:back/d.paysUsdc*100,d.lostPct>10||back===null?'bad':''),say(back===null?d.summary:d.lostUsdc>=0?usd(d.lostUsdc)+' would stay on the way, '+num(d.lostPct)+'%.':d.summary),note(d.note)],
   next:[['Check the price again','token_quote',{symbol:d.symbol,side:'buy',amount:d.paysUsdc}]]}
 },
 buy_check(d){
  return {title:d.token,sub:'Before you spend '+few(d.amountUsdc)+' USDC',seal:d.verdict,body:[say(d.summary),needle(d.lossPct),
   el('ul','mcChecks',d.checks.map(c=>el('li',WORDS[c.level]?c.level:'info',el('b','',c.check),el('span','',c.text)))),note(d.note)],
   next:[['See the way back','round_trip',{symbol:d.symbol,amountUsdc:d.amountUsdc}]]}
 },
 compare_tokens(d){
  return {title:'Side by side',sub:few(d.amountUsdc)+' USDC in each, closest to fair first',body:[el('div','mcRows',d.tokens.map(t=>el('div','mcRow',el('b','',t.symbol),t.error?el('span','wide',t.error):[el('span','',usd(t.priceUsd)),el('span','soft','fair '+usd(t.fairUsd)),el('em',t.verdict,pct(t.lossPct)),needle(t.lossPct)]))),note('Plus means dearer than fair. It says nothing about where a stock goes.')],
   next:d.tokens.filter(t=>!t.error).slice(0,2).map(t=>[t.symbol+' there and back','round_trip',{symbol:t.symbol,amountUsdc:d.amountUsdc}])}
 },
 token_radar(d){
  const rows=(d.tokens||[]).slice(0,12)
  return {title:'Token radar',sub:'How far each token is from its fair price',body:[rows.length?radar(rows):null,rows.length?el('div','mcRows slim',rows.slice(0,6).map(t=>el('div','mcRow',el('b','',t.symbol),el('span','',usd(t.priceUsd)),el('span','soft','fair '+usd(t.fairUsd)),el('em',t.verdict,pct(t.lossPct))))):say(d.summary||'No fresh measurements yet.'),note('For a purchase of 100 USDC, measured one after another in the background. Ask for a quote before you rely on one.')],
   next:rows.slice(0,2).map(t=>['Quote '+t.symbol,'token_quote',{symbol:t.symbol,side:'buy',amount:100}])}
 },
 moves_together(d){
  return {title:'Moving together',sub:d.from+' to '+d.to+', '+d.days+' days',body:[el('div','mcRows',d.pairs.slice(0,10).map(p=>el('div','mcRow pair',el('b','',p.pair.join(' + ')),el('em',p.alike>=.7?'warn':'ok',p.alike===null?'—':num(p.alike).replace('-','−')),bar(p.alike===null?0:Math.abs(p.alike)*100,p.alike<0?'cold':'')))),note('1 is always together, 0 is no link, below zero is the opposite way. '+(d.note||''))],next:[]}
 },
 mrvt_ledger(d){
  const l=lights(d.burned.tokens/10000),s=d.supplyPct
  return {title:'MRVT',sub:'Counted from Robinhood Chain',lake:l.node,body:[big(whole(d.burned.tokens),'MRVT burned in '+d.burned.burns+(d.burned.burns===1?' burn':' burns')),
   say(d.burned.tokens>=10000?'Each light is '+whole(10000*l.unit)+' of them.':''),el('div','mcShares',['pool','wallets','burned'].map(k=>{const b=el('i',k);b.style.flexGrow=Math.max(.4,s[k]);return b})),
   facts([['In the pool',num(s.pool)+'%'],['In wallets',num(s.wallets)+'%'],['Holders',whole(d.holders)],['Trades',whole(d.trades.all)],['Traded',few(d.trades.volumeEth)+' ETH'],['Ten largest',num(d.topTenPct)+'%']]),note(d.note)],path:'/#token',next:[]}
 },
 burn_preview(d){
  const l=lights(d.after.lights,d.after.lights-d.before.lights)
  return {title:'If '+whole(d.burns)+' MRVT burned',sub:'Arithmetic. Nothing is sent',lake:l.node,body:[el('div','mcTrip',big(whole(d.before.tokens),'burned now'),el('span','mcArrow','→'),big(whole(d.after.tokens),'after')),
   facts([['Share of the supply',few(d.after.pctOfSupply)+'%'],['New lights',whole(d.after.lights-d.before.lights)]]),note(d.note)],path:'/#token',next:[]}
 }
}
function radar(rows){
 const s=svg('svg',{viewBox:'0 0 400 230',class:'mcRadar',role:'img','aria-label':'Distance from the fair price: '+rows.map(r=>r.symbol+' '+pct(r.lossPct)).join(', ')}),X=200,Y=115,R=v=>18+Math.min(84,Math.log10(1+Math.abs(v))*38)
 for(const m of [1,10,100])s.append(svg('ellipse',{cx:X,cy:Y,rx:R(m)*1.72,ry:R(m)}))
 s.append(svg('path',{d:'M200 109l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z',class:'mcStar'}))
 rows.forEach((r,i)=>{const a=i*2.399963-1.2,k=R(r.lossPct??0),x=X+Math.cos(a)*k*1.72,y=Y+Math.sin(a)*k,t=svg('text',{x:x+(x<200?-8:8),y:y+4,'text-anchor':x<200?'end':'start'});t.textContent=r.symbol;s.append(svg('circle',{cx:x,cy:y,r:4,class:r.verdict}),t)})
 return s
}
// Any other answer: its summary, the plain facts, and the first list as a table.
const label=k=>k.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase()).replace(/ Usd\b/g,', $').replace(/ Usdc\b/g,', USDC').replace(/ Pct\b/g,', %')
const plain=v=>typeof v==='boolean'?(v?'Yes':'No'):typeof v==='number'?(Number.isInteger(v)?whole(v):String(+v.toPrecision(6))):String(v)
function any(tool,d){
 const flat=Object.entries(d).filter(([k,v])=>v!==null&&typeof v!=='object'&&!['summary','note','realMarket','canTrade','about','site','realMoney'].includes(k)&&String(v).length<90).slice(0,8)
 const list=Object.entries(d).find(([,v])=>Array.isArray(v)&&v.length&&v.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))
 let table=null
 if(list){const cols=Object.keys(list[1][0]).filter(k=>list[1].some(r=>r[k]!==null&&typeof r[k]!=='object'&&String(r[k]).length<40)).slice(0,4);table=el('div','mcTable',el('table','',el('thead','',el('tr','',cols.map(c=>el('th','',label(c))))),el('tbody','',list[1].slice(0,8).map(r=>el('tr','',cols.map(c=>el('td','',r[c]===null||r[c]===undefined||typeof r[c]==='object'?'—':plain(r[c]))))))))}
 const words=d.summary&&typeof d.summary==='string'?d.summary:typeof d.about==='string'?d.about:''
 return {title:label(tool.replace(/_./g,m=>m[1].toUpperCase())),sub:'',body:[words?say(words):null,flat.length?facts(flat.map(([k,v])=>[label(k),plain(v)])):null,table,list&&list[1].length>8?note('And '+(list[1].length-8)+' more.'):null,typeof d.note==='string'?note(d.note):null],next:[]}
}
window.merovantCard=(tool,data,{call=null,open=null,show=null}={})=>{
 let c
 if(!data||data.error)c={title:'No answer this time',sub:'',body:[say(data?.error||'The server sent nothing.')],next:[]}
 else try{c=(Object.hasOwn(CARDS,tool)?CARDS[tool]:x=>any(tool,x))(data)}catch{c=any(tool,data)}
 const said=el('p','mcStatus');said.setAttribute('role','status')
 const act=(text,run)=>{const b=el('button','',text);b.type='button';b.onclick=()=>run(b);return b}
 const buttons=[...(call&&show?c.next.map(([text,name,args])=>act(text,async b=>{
  b.disabled=true;said.textContent='Asking for live prices…'
  try{show(name,await call(name,args))}catch(e){b.disabled=false;said.textContent=e.message}
 })):[]),...(open?[act('Open Merovant',()=>open(c.path||'/#mcp'))]:[])]
 return el('article','mCard'+(c.lake?' withLake':''),el('div','mcTop',c.lake||null,el('div','mcHead',el('div','',el('h3','',c.title),c.sub?el('p','',c.sub):null),c.seal?seal(c.seal):null)),el('div','mcBody',c.body),buttons.length?el('div','mcFoot',buttons):null,said)
}
merovantCard.waiting=(text='Asking the server…')=>el('article','mCard',el('div','mcTop',el('div','mcHead',el('div','',el('h3','','Merovant'),el('p','',text)))),el('div','mcWait'))
})()
