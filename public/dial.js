// The instrument on the MCP page. Every field of the dial is a tool of the server: outside the ones that need no key, inside the ones that do.
// The person turns it, reads what a tool does and runs it here. A field lights up when an AI somewhere calls that tool.
// Drawn on one canvas. The loop runs only while something moves.
(()=>{
// About, a sentence for the person's own AI, and what to send when it runs here. No third part: it cannot run on this page.
const TOOLS={
 start_here:['Where your AI begins: what it may do, whether the market is open and what comes next.','Start with Merovant and tell me what you can do.',{}],
 market_overview:['Indexes, movers, sectors and every listed stock at a glance.','How is the US market doing?',{}],
 find_stock:['Finds a stock by its name and tells you if it has a token.','Does Coca-Cola have a token on Merovant?',{query:'coca'}],
 get_quotes:['The share price on the exchange, with recent closes if you like.','What do Nvidia and Apple shares cost?',{symbols:['NVDA','AAPL']}],
 token_quote:['What a tokenized stock costs on Ethereum right now, next to its fair price.','What does 100 USDC of tokenized Nvidia cost, and is that fair?',{symbol:'NVDA',side:'buy',amount:100}],
 compare_tokens:['Two to four tokens for the same money, the one closest to fair first.','Compare the Nvidia and Apple tokens for 100 USDC.',{symbols:['NVDA','AAPL'],amountUsdc:100}],
 price_by_size:['Shows the order size at which the price starts to break.','How much tokenized Nvidia can I buy before the price gets bad?',{symbol:'NVDA',amountsUsdc:[25,500]}],
 round_trip:['Buys a token and sells it straight back, on paper. What is left is the cost of getting out.','If I bought 100 USDC of Bank of America and sold it at once, what would I get?',{symbol:'BAC',amountUsdc:100}],
 buy_check:['Price, way back, opening hours and the usual daily move, checked in one go.','Check Nvidia for me before I spend 100 USDC.',{symbol:'NVDA',amountUsdc:100}],
 server_pulse:['Which tools AIs ask for on this server. Names and numbers, never who.','What do other AIs ask Merovant for?',{}],
 check_mrvt:['Tells you whether an MRVT address is the official one.','Is this the real MRVT contract?',{}],
 token_radar:['Every token by its distance from the fair price, measured around the clock.','Which tokenized stocks are furthest from their fair price?',{limit:12}],
 trading_day:['All stocks on one day of the past month, best first.','Which stocks did best on the last trading day?',{}],
 mrvt_ledger:['MRVT counted from the chain: burned, held, traded.','How much MRVT is burned?',{}],
 mrvt_activity:['The latest MRVT trades and burns, each with its transaction.','Show me the latest MRVT trades.',{limit:8}],
 mrvt_curve:['How the MRVT price follows its curve. Arithmetic, not a forecast.','Where does MRVT stand on its curve?',{}],
 mrvt_sell_quote:['What selling MRVT would return in ETH after all fees.','What would I get for 250,000 MRVT?',{amount:'250000'}],
 check_burn:['Checks whether a transaction really burned MRVT.','Did this transaction burn MRVT?',{tx:'0xce3c56509f8164a2b906c9443c6ea924da02adad6275467c5f7c80ac034346e2'}],
 burn_preview:['What a burn would change, before anyone sends it.','What would burning 500,000 MRVT change?',{amount:500000}],
 stock_stats:['A month of a stock in numbers: moves, best and worst day, deepest fall.','How rough was the past month for Nvidia and Coca-Cola?',{symbols:['NVDA','KO']}],
 moves_together:['Shows when a mix of stocks is really one bet.','Do Nvidia, AMD, Coca-Cola and JPMorgan move together?',{symbols:['NVDA','AMD','KO','JPM']}],
 sector_view:['Six sectors over the day, the week and the month.','Which sector did best this month?',{}],
 market_calendar:['The next trading days, with short days and holidays.','When does the US market open next?',{days:5}],
 check_basket:['What a mix of stocks did over the past month.','How did half Nvidia, half Coca-Cola do over the past month?',{mix:{NVDA:50,KO:50}}],
 basket_quote:['What a whole mix of tokens costs right now, and what is lost on the way in.','What would 200 USDC in half Nvidia, half Apple really cost?',{mix:{NVDA:50,AAPL:50},totalUsdc:200}],
 tradable_now:['The tokens that cost close to their fair price.','Which tokenized stocks have a fair price right now?',{}],
 suggest_limit:['Works out a limit price from the percent you accept.','Give me a limit price for one Nvidia token, half a percent above fair.',{symbol:'NVDA',side:'buy',amount:1,givePct:.5}],
 token_contract:['Address, decimals and network of a token, for developers.','What is the contract of the Nvidia token?',{symbol:'NVDA'}],
 check_rules:['Reads the rules of a fund and says what is wrong with them.','Check these fund rules before I use them.'],
 preview_order:['The twelve lines you would sign for an order.','Show me what I would sign to buy 100 USDC of Nvidia.',{symbol:'NVDA',side:'buy',amount:100}],
 fund_rules:['Every rule, limit and template a fund can use.','Explain the rules a Merovant fund can follow.',{}],
 my_access:['What this connection may do, and what no AI may ever do.','What are you allowed to do on Merovant?',{}],
 my_funds:['Your funds with their value and what waits for you.','How are my funds doing?','read'],
 get_fund:['One fund in full: cash, positions, rules and limits.','Show me my fund in detail.','read'],
 fund_receipts:['What a fund did, when and why.','Why did my fund write that order?','read'],
 verify_receipts:['Proves that nobody edited the record of a fund.','Check that my receipts were never changed.','read'],
 morning_brief:['What happened since yesterday and what needs you.','Give me my morning brief.','read'],
 my_watches:['The prices your AI is watching for you.','Which prices are you watching?','read'],
 watch_price:['Remembers a price you are waiting for.','Tell me when Nvidia falls below 130 dollars.','manage'],
 remove_watch:['Forgets a price watch.','Stop watching Nvidia.','manage'],
 create_fund:['Starts a fund from rules you agreed on.','Start the fund we just designed.','manage'],
 change_rules:['Changes the rules of a fund. Limits only get tighter.','Lower the largest order of my fund to 50 dollars.','manage'],
 pause_fund:['Stops a fund at once. Only you can start it again.','Pause my fund.','manage'],
 my_stocks:['The tokenized stocks in your wallet and their worth.','What do I hold, and what is it worth?','propose'],
 my_orders:['Your orders: waiting, open, filled.','Which orders wait for my signature?','propose'],
 propose_order:['Writes an order and leaves it for you to sign.','Write an order for 100 USDC of Nvidia, and say why.','propose'],
 withdraw_order:['Takes back an order you have not signed.','Take back that order.','propose']
}
const NEED={read:'Read',manage:'Manage',propose:'Orders'},TAU=Math.PI*2,R=392
const nameOf=n=>n.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase()).replace('mrvt','MRVT').replace('Mrvt','MRVT')
const calm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.classList.contains('lite')
const make=(tag,cls,...kids)=>{const n=document.createElement(tag);if(cls)n.className=cls;n.append(...kids.filter(k=>k!==null&&k!==undefined&&k!==false));return n}
const button=(cls,text,run)=>{const b=make('button',cls,text);b.type='button';b.onclick=()=>run(b);return b}
const art=src=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.onerror=()=>r(null);i.src=src})
window.dialTools=TOOLS
window.createDial=()=>{
 const all=Object.keys(TOOLS),rings=[
  {names:all.filter(n=>typeof TOOLS[n][2]!=='string'),from:232,to:338,size:11.6,ink:'#fff3d2'},
  {names:all.filter(n=>typeof TOOLS[n][2]==='string'),from:132,to:222,size:9.8,ink:'#2b2010'}]
 for(const r of rings){r.step=TAU/r.names.length;r.at=calm()?0:-2.4;r.goal=0}
 rings[1].at*=-1
 const canvas=make('canvas','dialFace'),sheen=make('i','dialSheen'),face=make('div','dialWrap',canvas,sheen),pick=make('select'),plate=make('div','dialPlate'),answer=make('div','dialAnswer'),pulse=make('p','dialPulse')
 canvas.setAttribute('aria-hidden','true');answer.setAttribute('aria-live','polite')
 pick.id='dialPick';pick.setAttribute('aria-label','Tool on the dial')
 for(const [text,r] of [['Work without a key',rings[0]],['Need a key',rings[1]]]){const g=make('optgroup');g.label=text;g.append(...r.names.map(n=>{const o=make('option','',nameOf(n));o.value=n;return o}));pick.append(g)}
 const turn=make('div','dialTurn',button('','‹',()=>step(-1)),pick,button('','›',()=>step(1)));turn.firstChild.setAttribute('aria-label','Previous tool');turn.lastChild.setAttribute('aria-label','Next tool')
 const root=make('div','dial',make('div','dialMain',make('div','dialLeft',face),make('div','dialRight',turn,plate,answer)),pulse)
 let chosen=null,dead=false,frame=0,last=0,busy=0,lit=[],layers=null,scale=0,onScreen=true,seen=null,timer=0,running=null
 const find=n=>{const r=rings.findIndex(x=>x.names.includes(n));return [rings[r],rings[r].names.indexOf(n)]}
 // ---- Drawing
 const stack=()=>{const c=document.createElement('canvas');c.width=c.height=Math.ceil(R*2*scale);const x=c.getContext('2d');x.scale(scale,scale);x.translate(R,R);return [c,x]}
 async function forge(){
  const tower=await art('tower.webp');if(dead)return
  try{await Promise.all([document.fonts.load('600 12px Jet')])}catch{}
  const brass=(x,a)=>{const q=x.createConicGradient(a,0,0);for(const [p,c] of [[0,'#8a6227'],[.07,'#f7e2a8'],[.13,'#c99b4c'],[.24,'#6f4b1b'],[.33,'#d9b266'],[.4,'#fff0c2'],[.47,'#b98a3e'],[.6,'#5f3f16'],[.7,'#cda257'],[.78,'#f9e6b2'],[.86,'#a97a34'],[1,'#8a6227']])q.addColorStop(p,c);return q}
  const disc=(x,a,b,fill)=>{x.fillStyle=fill;x.beginPath();x.arc(0,0,b,0,TAU);x.arc(0,0,a,0,TAU,true);x.fill()}
  const band=(x,a,b,rot)=>{disc(x,a,b,brass(x,rot));const q=x.createRadialGradient(0,0,a,0,0,b);for(const [p,c] of [[0,'rgba(30,16,2,.75)'],[.16,'rgba(255,244,205,.5)'],[.42,'rgba(255,240,190,0)'],[.8,'rgba(50,28,4,.18)'],[.93,'rgba(255,246,214,.55)'],[1,'rgba(30,16,2,.8)']])q.addColorStop(p,c);disc(x,a,b,q)}
  const plates=rings.map((r,k)=>{
   const [c,x]=stack(),n=r.names.length,tones=k?[['#f3e7c6','#fffaea','#eadcb4'],['#e2d2a8','#f0e3c0','#d8c596']]:[['#123c40','#1d5a5d','#10363a'],['#0f3438','#195055','#0d2e32']]
   for(let i=0;i<n;i++){const a=(i-.5)*r.step,q=x.createRadialGradient(0,0,r.from,0,0,r.to);tones[i%2].forEach((t,j)=>q.addColorStop(j/2,t));x.fillStyle=q;x.beginPath();x.arc(0,0,r.to,a,a+r.step+.003);x.arc(0,0,r.from,a+r.step+.003,a,true);x.fill()}
   x.save();x.beginPath();x.arc(0,0,r.to,0,TAU);x.arc(0,0,r.from,0,TAU,true);x.clip();x.strokeStyle=k?'rgba(122,84,28,.16)':'rgba(214,238,226,.1)';x.lineWidth=.45
   const mid=(r.from+r.to)/2,wide=(r.to-r.from)/2-3;for(let j=0;j<48;j++){x.beginPath();for(let i=0;i<=240;i++){const a=i/240*TAU,d=mid+wide*Math.sin(a*(k?9:12)+j/48*TAU);x.lineTo(Math.cos(a)*d,Math.sin(a)*d)}x.stroke()}x.restore()
   for(let i=0;i<n;i++){const a=(i-.5)*r.step,X=Math.cos(a),Y=Math.sin(a);x.beginPath();x.moveTo(X*r.from,Y*r.from);x.lineTo(X*r.to,Y*r.to);x.lineWidth=2.2;x.strokeStyle=k?'#8a622766':'#2a1906';x.stroke();x.lineWidth=1.1;x.strokeStyle=k?'#8a6227':'#e9c987';x.stroke()}
   return c})
  const [under,u]=stack();u.fillStyle='#071519';u.beginPath();u.arc(0,0,384,0,TAU);u.fill()
  const [over,x]=stack()
  band(x,222,232,.6);band(x,338,350,2.1);disc(x,350,371,'#0b1c20')
  for(let i=0;i<360;i++){const a=i*TAU/360,L=i%30===0?15:i%10===0?11:i%5===0?8:5;x.strokeStyle=i%10===0?'#ffe7b0':'#cfa75e';x.lineWidth=i%10===0?1.3:.7;x.beginPath();x.moveTo(Math.cos(a)*353,Math.sin(a)*353);x.lineTo(Math.cos(a)*(353+L),Math.sin(a)*(353+L));x.stroke()}
  band(x,371,384,.2)
  x.save();x.beginPath();x.arc(0,0,122,0,TAU);x.clip();x.fillStyle='#f6ecd4';x.fillRect(-122,-122,244,244);if(tower){const k=tower.width/1672;x.drawImage(tower,930*k,45*k,700*k,700*k,-124,-124,248,248)}
  const q=x.createRadialGradient(-34,-42,20,0,0,124);for(const [p,c] of [[0,'rgba(255,252,232,.42)'],[.55,'rgba(255,236,188,.06)'],[.86,'rgba(150,100,34,.16)'],[1,'rgba(70,40,10,.6)']])q.addColorStop(p,c);x.fillStyle=q;x.fillRect(-122,-122,244,244);x.restore();band(x,122,132,3.4)
  layers={plates,under,over}
 }
 const shape=(x,r,a)=>{x.beginPath();x.arc(0,0,r.to-1,a-r.step/2,a+r.step/2);x.arc(0,0,r.from+1,a+r.step/2,a-r.step/2,true);x.closePath()}
 function draw(now){
  if(!layers||!scale)return
  const fast=rings.some(r=>Math.abs(r.goal-r.at)>.05),x=canvas.getContext('2d'),put=c=>x.drawImage(c,-R,-R,R*2,R*2);x.setTransform(1,0,0,1,0,0);x.clearRect(0,0,canvas.width,canvas.height);x.setTransform(scale,0,0,scale,R*scale,R*scale);put(layers.under)
  rings.forEach((r,k)=>{x.save();x.rotate(r.at);put(layers.plates[k]);x.restore()})
  // Lit fields: gold for the chosen one, a fading glow for one that an AI has just called.
  for(const f of lit){const [r,i]=find(f.name),age=(now-f.at)/2600,a=r.at+i*r.step;if(age<0||age>1)continue;x.save();x.globalCompositeOperation='screen';shape(x,r,a);x.fillStyle=`rgba(255,196,96,${(1-age)*(1-age)*.95})`;x.shadowColor='#ffc46a';x.shadowBlur=40*scale;x.fill();x.restore()}
  if(chosen){const [r,i]=find(chosen),a=r.at+i*r.step,q=x.createRadialGradient(0,0,r.from,0,0,r.to);q.addColorStop(0,'#c58f3d');q.addColorStop(.5,'#ffe9b0');q.addColorStop(1,'#d09a48');x.save();shape(x,r,a);x.shadowColor='#ffcf7c';x.shadowBlur=fast?0:26*scale;x.fillStyle=q;x.fill();x.restore()}
  rings.forEach(r=>r.names.forEach((n,i)=>{let a=(r.at+i*r.step)%TAU;const flip=Math.cos(a)<-1e-6,on=n===chosen;x.save();x.rotate(flip?a+Math.PI:a);x.font=`600 ${r.size*(on?1.06:1)}px Jet, monospace`;x.textAlign='center';x.textBaseline='middle';x.fillStyle=on?'#1d1204':r.ink;x.fillText(n,(flip?-1:1)*(r.from+r.to)/2,.5,r.to-r.from-8);x.restore()}))
  put(layers.over)
  // The hand points right, at the plate.
  const star=(X,Y,s,glow)=>{x.save();x.translate(X,Y);x.shadowColor='#ffd98a';x.shadowBlur=fast?0:glow*scale;x.fillStyle='#fff0c4';x.beginPath();for(let i=0;i<8;i++){const a=i*TAU/8,r=i%2?s*.22:s;x.lineTo(Math.cos(a)*r,Math.sin(a)*r)}x.closePath();x.fill();x.restore()}
  star(361,0,19,24)
  if(running){const a=(now-running)/900;for(let i=0;i<14;i++){x.globalAlpha=1-i/14;const b=a-i*.045;star(Math.cos(b)*361,Math.sin(b)*361,i?6-i*.3:12,18)}x.globalAlpha=1}
  for(const f of lit){const t=(now-f.at)/700;if(t<0||t>1)continue;const [r,i]=find(f.name),a=r.at+i*r.step,d=384-(384-(r.from+r.to)/2)*t*t;star(Math.cos(a)*d,Math.sin(a)*d,15,30)}
 }
 function loop(now){
  frame=0;if(dead||!onScreen||document.hidden)return
  const dt=Math.min(.05,(now-last)/1000);last=now;let moving=!!running||!!busy
  for(const r of rings){const gap=r.goal-r.at;if(Math.abs(gap)>.0004&&!busy){r.at+=gap*(1-Math.exp(-dt*4.6));moving=true}else if(!busy)r.at=r.goal}
  lit=lit.filter(f=>now-f.at<2600);if(lit.length)moving=true
  draw(now);if(moving)frame=requestAnimationFrame(loop)
 }
 const wake=()=>{if(!frame&&!dead&&onScreen&&!document.hidden){last=performance.now();frame=requestAnimationFrame(loop)}}
 const settle=()=>{if(calm()){for(const r of rings)r.at=r.goal;lit=[]}wake()}
 function fit(){
  const w=canvas.clientWidth;if(!w)return
  const next=Math.min(2,devicePixelRatio||1)*w/(R*2);if(Math.abs(next-scale)<.01)return
  scale=next;canvas.width=canvas.height=Math.round(w*Math.min(2,devicePixelRatio||1));forge().then(wake)
 }
 // ---- Choosing and running
 const near=(r,a)=>a+Math.round((r.at-a)/TAU)*TAU
 function choose(name,show=true){
  const [r,i]=find(name),same=chosen===name;chosen=name;pick.value=name;r.goal=near(r,-i*r.step);settle();if(same)return
  const [about,sentence,how]=TOOLS[name],locked=typeof how==='string',can=!locked&&how!==undefined&&!local
  answer.replaceChildren()
  plate.replaceChildren(make('div','dialTags',make('code','',name),make('span',locked?'locked':'open',locked?'Needs a key with '+NEED[how]:'Works without a key')),make('h3','',nameOf(name)),make('p','dialAbout',about),
   make('div','dialSay',make('small','','Say this to your AI'),make('q','',sentence)),
   make('div','dialDo',can?button('solid','Run it here',run):locked?button('solid','Create a key',()=>goStep(1)):null,button('outline','Copy the sentence',b=>copyText(b,'Use Merovant. '+sentence))))
  if(show&&!calm())plate.animate?.([{opacity:.2,transform:'translateX(-10px)'},{opacity:1,transform:'none'}],{duration:380,easing:'cubic-bezier(.2,.8,.2,1)'})
 }
 const step=by=>{const list=[...rings[0].names,...rings[1].names];choose(list[(list.indexOf(chosen)+by+list.length)%list.length])}
 const quit=new AbortController(),server=async(name,args)=>{const r=await rpc('tools/call',{name,arguments:args},{signal:quit.signal}),text=r.content?.[0]?.text||'';try{return JSON.parse(text)}catch{return {error:text}}}
 function place(name,data){answer.replaceChildren(merovantCard(name,data,{show:place,call:async(n,a)=>{flash(n);return server(n,a)}}))}
 async function run(b){
  const name=chosen;b.disabled=true;b.textContent='Asking…';running=performance.now();flash(name);answer.replaceChildren(merovantCard.waiting())
  let data;try{data=await server(name,TOOLS[name][2])}catch(e){data={error:e instanceof TypeError?'No answer from the server. Check your connection and try again.':e.message}}
  if(dead)return
  running=null;wake();b.disabled=false;b.textContent='Run it again';if(chosen===name)place(name,data);else if(!answer.querySelector('.mcBody'))answer.replaceChildren()
 }
 function flash(name){if(!Object.hasOwn(TOOLS,name)||calm())return;lit.push({name,at:performance.now()});if(lit.length>12)lit.shift();wake()}
 pick.onchange=()=>choose(pick.value)
 // A mouse can turn a ring. A finger taps, so that the page still scrolls.
 const spot=e=>{const b=canvas.getBoundingClientRect(),x=(e.clientX-b.left-b.width/2)/b.width*R*2,y=(e.clientY-b.top-b.height/2)/b.height*R*2,d=Math.hypot(x,y);return {a:Math.atan2(y,x),ring:rings.find(r=>d>=r.from&&d<=r.to)}}
 let hold=null
 canvas.onpointerdown=e=>{const s=spot(e);if(!s.ring||e.button)return;hold={ring:s.ring,a:s.a,moved:0,speed:0,t:e.timeStamp,touch:e.pointerType!=='mouse'};if(!hold.touch)canvas.setPointerCapture(e.pointerId)}
 canvas.onpointermove=e=>{const s=spot(e);if(!hold||hold.touch){canvas.style.cursor=s.ring?'grab':'';return}let d=s.a-hold.a;d-=Math.round(d/TAU)*TAU;hold.a=s.a;hold.moved+=Math.abs(d);if(hold.moved<.012)return;busy=1;canvas.style.cursor='grabbing';hold.ring.at+=d;hold.speed=.7*hold.speed+.3*d/Math.max(.004,(e.timeStamp-hold.t)/1000);hold.t=e.timeStamp;wake()}
 const drop=e=>{
  const h=hold;hold=null;busy=0;canvas.style.cursor='';if(!h)return
  if(e.type==='pointercancel'){h.ring.goal=Math.round(h.ring.at/h.ring.step)*h.ring.step;return settle()}
  const r=h.ring,n=r.names.length,at=h.moved<.012?spot(e).a:-Math.max(-2.5,Math.min(2.5,h.speed*.22)),i=((Math.round((at-r.at)/r.step)%n)+n)%n
  if(h.moved>=.012){chosen=null}
  choose(r.names[i])
 }
 canvas.onpointerup=drop;canvas.onpointercancel=drop
 // ---- What AIs ask for elsewhere
 async function listen(){
  clearTimeout(timer);if(dead||local)return
  if(!document.hidden&&onScreen)try{
   const d=await v1('mcp/pulse');if(dead)return
   if(seen!==null&&d.calls>=seen)d.latest.filter(x=>x.n>seen).reverse().slice(-6).forEach((x,i)=>setTimeout(()=>flash(x.tool),i*420))
   seen=d.calls
   const top=Object.keys(d.tools)[0];pulse.replaceChildren(make('b','',d.calls.toLocaleString('en-US')),(d.calls===1?' call':' calls')+' over MCP since '+dayTime(d.since)+(top?', most often ':''),top?make('code','',top):'','. A field lights up when the next one comes in.')
  }catch{}
  timer=setTimeout(listen,6000)
 }
 const sizes=new ResizeObserver(fit),watch=new IntersectionObserver(e=>{onScreen=e.at(-1).isIntersecting;if(onScreen){wake();listen()}})
 sizes.observe(canvas);watch.observe(face)
 const back=()=>{if(!document.hidden)wake()};document.addEventListener('visibilitychange',back)
 choose('token_quote',false)
 return {root,choose,flash,destroy(){if(dead)return;dead=true;quit.abort();clearTimeout(timer);cancelAnimationFrame(frame);sizes.disconnect();watch.disconnect();document.removeEventListener('visibilitychange',back);root.remove()}}
}
})()
