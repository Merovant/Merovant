// Funds: Build, Control, the fund page and the person's own list in Explore. A fund writes orders, its owner signs them.
// Direction overrides are dropped too, so a name cannot turn the words around it backwards.
const esc=s=>String(s).replace(/[\u202a-\u202e\u2066-\u2069]/g,'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const when=t=>new Date(t).toISOString().slice(0,16).replace('T',' ')
const pageHead=(kicker,title,side='')=>`<div class="pageHead"><div><small>${kicker}</small><h2>${title}</h2></div>${side}</div>`
const emptyPlate=(scene,title,text,action='')=>`<div class="emptyPlate"><span class="plateArt s-${scene}" aria-hidden="true"></span><div><strong>${title}</strong><p>${text}</p>${action}</div></div>`
const ART=['spire','grove','mere','lake','keep']
const OFFLINE='<p>This is an offline copy. Funds need the Merovant server. Start it with Start.cmd and open http://127.0.0.1:48163/.</p>'
async function v1(path,body){
 let r
 try{r=await fetch('/api/v1/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:undefined)}
 catch{throw Object.assign(Error('No connection. Check the internet and try again.'),{lost:true})}
 const data=await r.json().catch(()=>({}))
 if(r.status===401&&user.address)throw sessionOver()
 if(!r.ok)throw Object.assign(Error(plainError(data.error)),{status:r.status,lost:r.status>=502})
 return data
}
// The header must not show an address the server no longer knows, or an empty list looks like lost funds.
function sessionOver(){
 user={list:[]};draw()
 return Object.assign(Error('Your session ended. Connect the wallet again, your funds are safe.'),{status:401})
}
// "config limits minCashPct: Too small: expected number to be >=1" becomes "Cash kept aside, %: at least 1".
function plainError(text){
 if(!text)return 'Request failed. Try again.'
 const m=/^(?:config )?(budgetUsd|name|limits (\w+)|rules (\d+) (\w+)[^:]*): (.+)$/.exec(text)
 if(!m)return text
 const label=m[1]==='name'?'Name':m[1]==='budgetUsd'?'Budget, USDC':m[2]?LIMITS[m[2]]:Object.values(KINDS).map(k=>k[1][m[4]]?.[0]).find(Boolean)
 const what=m[5].replace(/^Too small: expected .*?>=?\s*/,'at least ').replace(/^Too big: expected .*?<=?\s*/,'at most ').replace(/^Invalid input: expected int.*/,'a whole number, please').replace(/^Invalid input: expected number.*/,'enter a number').replace(/^Invalid number: must be a multiple of .*/,'no more than two decimals')
 return label?(m[3]?'Rule '+m[3]+', ':'')+label+': '+what:text
}
const KINDS={
 rebalance:['Keep a fixed mix',{targets:['Targets, %','text'],driftPp:['Rebalance when off by, points']},{targets:{NVDA:50,AAPL:30},driftPp:5}],
 dca:['Buy on a schedule',{symbol:['Stock','stock'],amountUsd:['Amount, USD'],everyMinutes:['Every, minutes'],count:['Purchases']},{symbol:'NVDA',amountUsd:50,everyMinutes:10080,count:12}],
 trigger:['Act at a price',{side:['Action',['buy','sell']],symbol:['Stock','stock'],when:['When price is',['below','above']],priceUsd:['Token price, USD'],amountUsd:['Amount, USD']},{symbol:'NVDA',side:'buy',when:'below',priceUsd:140,amountUsd:200}],
 momentum:['Follow the stronger stock',{symbols:['Stocks','text'],lookbackDays:['Compare over, days'],gapPct:['Minimum gap, points'],shiftPct:['Move, % of fund'],everyMinutes:['Check every, minutes']},{symbols:['NVDA','TSLA'],lookbackDays:7,gapPct:3,shiftPct:10,everyMinutes:1440}],
 exit:['Protect a position',{symbol:['Stock','stock'],stopLossPct:['Stop loss, %','optional'],takeProfitPct:['Take profit, %','optional']},{symbol:'NVDA',stopLossPct:8,takeProfitPct:15}],
 agent:['Let your AI agent write orders',{symbols:['Stocks it may order','text']},{symbols:['NVDA','AAPL']}]
}
const LIMITS={maxTradeUsd:'Largest order, USD',maxWeightPct:'Most in one stock, %',minCashPct:'Cash kept aside, %',maxTradesPerDay:'Orders per day',maxDrawdownPct:'Pause after a fall of, %'}
let draft,catalogue,editing=null,view=0
const copy=x=>JSON.parse(JSON.stringify(x))
const say=(id,text)=>{const el=$(id);if(el)el.textContent=text}
const showValue=(k,v)=>v===undefined?'':k==='targets'?Object.entries(v).map(p=>p.join(' ')).join(', '):Array.isArray(v)?v.join(', '):v
function field(id,label,type,value,key){
 const control=Array.isArray(type)||type==='stock'?`<select id="${id}">${type==='stock'?stockOptions(value):type.map(o=>`<option ${o===value?'selected':''}>${o}</option>`).join('')}</select>`
 :`<input id="${id}" type="${type==='text'?'text':'number'}" step="any" value="${esc(showValue(key,value))}">`
 return `<label for="${id}"><span>${label}</span>${control}</label>`
}
function readValue(key,type,raw){
 raw=raw.trim()
 if(key==='symbols')return raw.toUpperCase().split(/[\s,]+/).filter(Boolean)
 if(key==='targets')return Object.fromEntries(raw.toUpperCase().split(',').filter(x=>x.trim()).map(x=>{const [s,w]=x.replace('%','').trim().split(/[\s:]+/);return [s,Number(w)]}))
 if(Array.isArray(type)||type==='stock')return raw
 return raw===''?undefined:Number(raw)
}
function collect(){
 if(!$('fundName'))return
 draft.name=$('fundName').value;draft.budgetUsd=readValue('budgetUsd','number',$('fundBudget').value)
 draft.config.rules.forEach((r,i)=>{for(const [k,[,type]] of Object.entries(KINDS[r.kind][1]))r[k]=readValue(k,type,$('r'+i+k).value)})
 for(const k in LIMITS)draft.config.limits[k]=readValue(k,'number',$('l'+k).value)
}
// An empty field or a typo must stop here. Sent on, it would quietly become a zero or a different mix.
function checkDraft(){
 const need=(v,label)=>{if(v===undefined||Number.isNaN(v))throw Error(label+': enter a number')}
 need(draft.budgetUsd,'Budget, USDC')
 draft.config.rules.forEach((r,i)=>{for(const [k,[label,type]] of Object.entries(KINDS[r.kind][1])){
  if(k==='targets'){
   const seen=new Set()
   for(const part of $('r'+i+k).value.toUpperCase().split(',').map(x=>x.trim()).filter(Boolean)){
    const m=/^([A-Z.]+)[\s:]+\d+(\.\d+)?\s*%?$/.exec(part)
    if(!m)throw Error('Targets: “'+part.slice(0,30)+'” is not clear. Write a ticker and a percentage with commas between them, for example NVDA 50, AAPL 25')
    if(seen.has(m[1]))throw Error('Targets: '+m[1]+' is listed twice')
    seen.add(m[1])
   }
   if(!seen.size)throw Error('Targets: add at least one stock, for example NVDA 50')
  }else if(type===undefined)need(r[k],KINDS[r.kind][0]+', '+label.toLowerCase())
 }})
 for(const k in LIMITS)need(draft.config.limits[k],LIMITS[k])
}
async function buildView(){
 const mark=++view
 if(local){ws.innerHTML='<h2>Build a fund</h2>'+OFFLINE;return}
 try{catalogue??=await v1('templates')}catch(e){if(mark===view)ws.innerHTML='<h2>Build a fund</h2><p>'+esc(e.message)+'</p>';return}
 if(mark!==view)return
 if(!draft){const t=catalogue.templates[0];draft={name:t.name,budgetUsd:500,config:copy(t.config)}}
 drawBuild()
}
function drawBuild(){
 ws.innerHTML=`${pageHead('Real stocks · You sign every order',editing?'Edit <em>rules</em>':'Build a <em>fund</em>')}
 ${editing?'':`<div class="starts">${catalogue.templates.map((t,i)=>`<button onclick="pickTemplate(${i})" aria-pressed="${t.name===draft.name}"><span class="thumb s-${ART[i%5]}" aria-hidden="true"></span><strong>${esc(t.name)}</strong><span class="about">${esc(t.about)}</span></button>`).join('')}</div>`}
 <div class="deskGrid buildGrid"><div class="chart">
 <div class="fields" ${editing?'hidden':''}>${`<label for="fundName"><span>Name</span><input id="fundName" maxlength="48" value="${esc(draft.name)}"></label>`+field('fundBudget','Budget, USDC','number',draft.budgetUsd)}</div>
 <h3>Rules</h3><p class="credit listHint">Any of the 39 stocks with a token on Ethereum. In a list, use tickers, for example JPM 30, LLY 20.</p>${draft.config.rules.map((r,i)=>`<fieldset><legend>${KINDS[r.kind][0]}</legend><div class="fields">${Object.entries(KINDS[r.kind][1]).map(([k,[label,type]])=>field('r'+i+k,label,type,r[k],k)).join('')}</div>${draft.config.rules.length>1?`<button class="drop" onclick="dropRule(${i})">Remove rule</button>`:''}</fieldset>`).join('')}
 <div class="addRule"><span>Add a rule</span>${Object.entries(KINDS).map(([k,[name]])=>`<button onclick="addRule('${k}')">+ ${name}</button>`).join('')}</div>
 <h3>Limits</h3><div class="fields">${Object.entries(LIMITS).map(([k,label])=>field('l'+k,label,'number',draft.config.limits[k])).join('')}</div></div>
 <div id="ticket"><small>What happens next</small><ol class="nextUp"><li>The rules look at the market once a minute while the US exchange is open.</li><li>When a rule wants to buy or sell, it writes an order. The order waits in Portfolio for up to a day.</li><li>You check the price and sign in your wallet, or decline. Only then is anything bought or sold.</li></ol>
 <p class="tokenNote warn">A stop loss is an order too. It protects you only once you sign it, so look in often.</p>
 <button id="launch" class="solid wide" onclick="launch()">${ico('build')}${editing?'Save as a new revision':user.address?'Start fund':'Connect wallet to start'}</button>
 <div id="feedback" role="status"></div><p class="credit">The budget stays in your wallet as USDC. It is the most this fund may count on. Tokens can lose value. Not financial advice.</p></div></div>`
}
function pickTemplate(i){const t=catalogue.templates[i];collect();draft={...draft,name:t.name,config:copy(t.config)};drawBuild()}
function addRule(k){collect();draft.config.rules.push({kind:k,...copy(KINDS[k][2])});drawBuild()}
function dropRule(i){collect();draft.config.rules.splice(i,1);drawBuild()}
const line2=(points,label)=>{
 const v=points.map(p=>p[1]),lo=Math.min(...v),hi=Math.max(...v)
 return `<svg class="navline" viewBox="0 0 660 160" preserveAspectRatio="none" role="img" aria-label="${label}"><polyline fill="none" stroke="#396548" stroke-width="2.2" vector-effect="non-scaling-stroke" points="${v.map((y,i)=>[i*660/(v.length-1||1),hi===lo?80:152-144*(y-lo)/(hi-lo)].join(',')).join(' ')}"/></svg>`
}
const signed=n=>n===null?'—':percent(+n.toFixed(2)||0)
const eventRow=e=>`<div class="receipt"><small>${when(e.at)} · ${e.kind==='trade'?(e.side==='buy'?'Bought':'Sold'):e.kind==='order'?'Order to sign':e.kind==='manager'?'Manager':'Decision'}${e.agent?' · '+esc(e.agent):''}</small><div>${e.kind==='trade'?`<strong>${(e.micro/1e6).toFixed(4)} ${esc(e.symbol)}on at ${money(e.price)} · ${money(e.cents)}</strong>`:e.kind==='order'?`<strong>${e.side==='buy'?'Buy':'Sell'} ${esc(e.symbol)}on · about ${money(e.cents)}</strong>`:''}${esc(e.reason)}</div>${e.hash?`<code title="${esc(e.hash)}">#${Number(e.seq)} ${esc(e.hash.slice(0,10))}</code>`:''}</div>`
async function launch(){
 collect()
 if(!editing&&!user.address)return login()
 const b=$('launch');b.disabled=true;say('feedback','')
 try{
 checkDraft()
 if(editing){
 const {id,revision}=editing
 await v1('funds/'+id+'/rules',{config:draft.config,revision});editing=null;draft=null;location.hash='fund/'+id
 }else{
 const {id}=await v1('funds',draft);draft=null;location.hash='fund/'+id
 }
 }catch(e){
  say('feedback',e.message);b.disabled=false
  if(!$('feedback'))return
  if(e.lost&&!editing)$('feedback').innerHTML='The answer was lost, so the fund may already be running. Look in <a href="#control">Control</a> before you try again.'
  if(e.status===409&&editing)$('feedback').innerHTML=esc(e.message)+' <a href="#fund/'+editing.id+'">Open the fund</a>'
 }
}
const STATUS={active:'Running',paused:'Paused',closed:'Closed'}
const fundRow=f=>`<a class="directoryRow" href="#fund/${esc(f.id)}"><span>${esc(f.name)}</span><div>${f.assets.map(logo).join('')}</div><div>${f.kinds.map(k=>KINDS[k][0]).join(' · ')}<br><small>${STATUS[f.status]} · ${Number(f.trades)} filled</small></div><div class="figure">${f.value===null?'—':money(f.value)}<br>${signed(f.returnPct)}</div><b>↗</b></a>`
async function controlView(){
 const mark=++view
 ws.innerHTML=pageHead('Your funds','Control')+'<div id="mineList"><p>Loading…</p></div>'
 if(local){$('mineList').innerHTML=OFFLINE;return}
 if(!user.address){$('mineList').innerHTML=emptyPlate('keep','Your funds live here','Connect your wallet to see them, pause them or change their rules.','<button class="solid" onclick="login()">'+ico('wallet')+'Connect wallet</button>');return}
 try{
 const [now,list]=await Promise.all([api('session'),v1('mine')]);if(mark!==view)return
 if(!now.address)throw sessionOver()
 user=now;draw()
 const build='<a class="solid" href="#build">'+ico('build')+'Build a fund</a>'
 $('mineList').innerHTML=(list.length?'<div class="fundLedger">'+list.map(fundRow).join('')+'</div><div class="bar">'+build+'</div>':emptyPlate('keep','No funds yet','Pick a template, set the limits and choose how much USDC the fund may count on.',build))
 }catch(e){if(mark===view)$('mineList').innerHTML='<p>'+esc(e.message)+'</p>'}
}
const every=m=>m%10080===0?(m===10080?'week':m/10080+' weeks'):m%1440===0?(m===1440?'day':m/1440+' days'):m%60===0?(m===60?'hour':m/60+' hours'):m+' minutes'
const describe=r=>({
 rebalance:()=>'Hold '+showValue('targets',r.targets).replace(/ (\d+(\.\d+)?)/g,' $1%')+'. Rebalance when off by '+r.driftPp+' points.',
 dca:()=>'Buy $'+r.amountUsd+' of '+r.symbol+' every '+every(r.everyMinutes)+', '+r.count+' times.',
 trigger:()=>(r.side==='buy'?'Buy':'Sell')+' $'+r.amountUsd+' of '+r.symbol+' once the price is '+r.when+' $'+r.priceUsd+'.',
 momentum:()=>'Compare '+r.symbols.join(', ')+' over '+r.lookbackDays+' days. Move '+r.shiftPct+'% to the leader when the gap reaches '+r.gapPct+' points.',
 exit:()=>'Sell all '+r.symbol+[r.stopLossPct!==undefined&&' after a '+r.stopLossPct+'% loss',r.takeProfitPct!==undefined&&' after a '+r.takeProfitPct+'% gain'].filter(Boolean).join(' or')+'.',
 agent:()=>'Your AI agent may write orders for '+r.symbols.join(', ')+'.'
})[r.kind]()
async function fundPage(id,quiet){
 const mark=quiet?view:++view
 if(!quiet){ws.innerHTML='<p>Loading…</p>';window.readOlder=false}
 if(local||!/^[a-f0-9]{16}$/.test(id||'')){ws.innerHTML='<h2>Fund</h2>'+(local?OFFLINE:'<p>Fund not found.</p>');return}
 try{
 const [f,nav,log]=await Promise.all([v1('funds/'+id),v1('funds/'+id+'/nav'),v1('funds/'+id+'/receipts')])
 if(mark!==view)return
 const points=f.value===null?nav:[...nav,[Date.now(),f.value]]
 window.openFund=f
 ws.innerHTML=`${pageHead(`${STATUS[f.status]} · Revision ${Number(f.revision)}`,esc(f.name),'<a href="#control">Your funds ↗</a>')}
 ${f.status==='active'&&wallState().session?.open===false?'<p class="notice">The US exchange is closed. The fund writes new orders when regular trading opens at 9:30 New York time.</p>':''}
 <div id="fundOrders"></div>
 <div class="summary">${metric('Value',f.value===null?'—':money(f.value))+metric('Return',signed(f.returnPct))+metric('Cash',money(f.cash))+metric('Filled orders',Number(f.trades))}</div>
 <div class="deskGrid fundGrid"><div class="chart"><small>Value · USD</small>${line2(points,'Fund value')}<div class="axis"><span>${when(points[0][0])}</span><span>${when(points.at(-1)[0])} UTC</span></div>
 <h3>Positions</h3>${f.positions.map(p=>`<div class="record">${logo(p.symbol)} ${esc(p.symbol)}on · ${units(p.tokens)}<span>${p.value===null?'—':money(p.value)+' '+signed((p.value/p.cost-1)*100)}</span></div>`).join('')||'<p>All in USDC.</p>'}<p class="credit">Counted from filled orders. Tokens you move out of the wallet yourself are not noticed here.</p></div>
 <div id="ticket"><small>Rules</small><ul>${f.config.rules.map(r=>'<li>'+esc(describe(r))+'</li>').join('')}</ul><small>Limits</small>${Object.entries(LIMITS).map(([k,l])=>`<div class="line"><span>${l}</span><span>${esc(f.config.limits[k])}</span></div>`).join('')}
 ${f.status!=='closed'?`<div class="bar"><button class="solid" onclick="fundStatus('${f.status==='active'?'paused':'active'}')">${f.status==='active'?'Pause':'Resume'}</button><button onclick="editFund()">Edit rules</button><button onclick="confirmClose()">Close</button></div>${f.kinds.includes('agent')?'<p class="credit">An AI agent writes orders here. <a href="#mcp">Create a key and connect it</a></p>':''}`:''}<div id="feedback" role="status"></div></div></div>
 <div class="deskTitle"><h3>Receipts</h3><button class="outline" onclick="verifyFund()">Verify chain</button></div><p id="verdict" role="status">Each receipt includes the hash of the one before it, so a later edit breaks the chain.</p>
 <div class="receipts" id="receiptLog">${log.map(eventRow).join('')}</div>${log.length===50?'<button class="outline" id="older" onclick="olderReceipts()">Older receipts</button>':''}`
 window.oldest=log.at(-1)?.seq
 fundOrders();if(!quiet)loadReal()
 document.title='Merovant · '+f.name
 }catch(e){if(mark===view&&!quiet)ws.innerHTML='<h2>Fund</h2><p>'+esc(e.message)+'</p>'+(user.address?'':'<button class="solid" onclick="login()">Connect wallet</button>')}
}
// Orders of the open fund that wait for a signature or for the market.
function fundOrders(){
 const box=$('fundOrders');if(!box||!window.openFund)return
 const rows=(real.orders||[]).filter(o=>o.fund===openFund.id&&['proposed','sending','open'].includes(o.status))
 box.innerHTML=rows.length?'<h3>Waiting for you</h3><ul class="realOrders">'+rows.map(orderRow).join('')+'</ul>':''
}
async function fundStatus(status){try{await v1('funds/'+openFund.id+'/status',{status});if(panel.open)panel.close();fundPage(openFund.id)}catch(e){if(panel.open)panel.close();say('feedback',e.message)}}
function confirmClose(){modal(`<small>Fund</small><h2>Close ${esc(openFund.name)}?</h2><p>The fund stops for good and its unsigned orders end. The tokens and the USDC stay in your wallet. Its receipts stay in Control. This cannot be undone.</p><div class="bar"><button class="solid" onclick="fundStatus('closed')">Close fund</button><button onclick="panel.close()">Keep it</button></div>`)}
function editFund(){editing={id:openFund.id,revision:openFund.revision};draft={name:openFund.name,budgetUsd:openFund.budget/100,config:copy(openFund.config)};location.hash='build'}
async function verifyFund(){try{const r=await v1('funds/'+openFund.id+'/verify');say('verdict',r.ok?'Chain intact. '+r.receipts+' receipts, last hash '+r.head.slice(0,16)+'.':'Chain broken at receipt #'+r.brokenAt+'.')}catch(e){say('verdict',e.message)}}
async function olderReceipts(){window.readOlder=true;try{const more=await v1('funds/'+openFund.id+'/receipts?before='+oldest);$('receiptLog').insertAdjacentHTML('beforeend',more.map(eventRow).join(''));oldest=more.at(-1)?.seq;if(more.length<50)$('older').remove()}catch(e){say('feedback',e.message)}}
// Explore only: the person's funds as an almanac. The picture follows the fund's first rule.
const SCENES={rebalance:'spire',dca:'grove',momentum:'mere',trigger:'lake',exit:'keep',agent:'spire'}
// Three crops of each engraving: file, aspect, then [centre x, centre y, zoom] in shares of the picture.
const CROPS={
 spire:['places',3,[.168,.27,2.3],[.165,.46,1.45],[.112,.56,2.3]],
 grove:['places',3,[.512,.24,1.9],[.504,.52,2.2],[.622,.8,2.3]],
 mere:['places',3,[.9,.28,1.8],[.897,.55,2.3],[.768,.86,2.2]],
 lake:['lake',2,[.826,.153,2.5],[.44,.33,2.1],[.785,.7,1.8]],
 keep:['lake',2,[.64,.2,2.3],[.13,.34,1.7],[.93,.45,2]]
}
let taken=new Set()
// The fund id picks the crop; a neighbour that already has it passes to the next one.
function cropOf(f){
 const scene=SCENES[f.kinds[0]];let n=parseInt(f.id.slice(0,4),16)%3
 for(let k=0;k<2&&taken.has(scene+n);k++)n=(n+1)%3
 taken.add(scene+n);return [scene,n]
}
function etch([scene,n],ratio,ease=1){
 const [file,aspect,...shots]=CROPS[scene],[u,v,z]=shots[n],zoom=Math.max(1.05,z*ease),at=x=>(100*Math.max(0,Math.min(1,x))).toFixed(1)+'%'
 return `class="of-${file}" style="background-size:auto ${Math.round(zoom*100)}%;background-position:${at((u*aspect*zoom-ratio/2)/(aspect*zoom-ratio))} ${at((v*zoom-.5)/(zoom-1))}"`
}
const PAGE=7,navs=new Map()
let allFunds=false
const dayTime=t=>new Date(t).toLocaleString('en-US',{timeZone:'UTC',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' UTC'
const rulesOf=f=>f.kinds.map(k=>KINDS[k][0]).join(', then ').replace(/, then (.)/g,(_,c)=>', then '+c.toLowerCase())
const holds=f=>`<span class="holds">${f.assets.map(logo).join('')}<span>${f.assets.map(esc).join(' ')}</span></span>`
async function readNav(f){
 const key=f.value+':'+f.trades
 if(navs.get(f.id)?.key===key)return
 try{const past=await v1('funds/'+f.id+'/nav');navs.set(f.id,{key,points:f.value===null?past:[...past,[Date.now(),f.value]]})}catch{}
}
function curve(f,w,h,full){
 const v=(navs.get(f.id)?.points||[]).map(p=>p[1])
 if(v.length<2)return full?'<p class="reading">The value line starts after the second reading.</p>':'<span class="noline"></span>'
 // At least one percent of the starting cash tall, so noise does not look like a slide.
 let lo=Math.min(f.budget,...v),hi=Math.max(f.budget,...v)
 const slack=Math.max(0,f.budget*.01-(hi-lo))/2;lo-=slack;hi+=slack
 const y=c=>h-6-(h-12)*(c-lo)/(hi-lo)
 const pts=v.map((c,i)=>(i*w/(v.length-1)).toFixed(1)+','+y(c).toFixed(1)).join(' ')
 return `<svg class="curve" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Fund value since the start">${full?`<defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0 5V0" stroke="currentColor" stroke-width="1.1"/></pattern></defs><polygon points="0,${h} ${pts} ${w},${h}" fill="url(#hatch)" opacity=".34"/>`:''}<path class="base" d="M0 ${y(f.budget)}H${w}"/><polyline points="${pts}"/></svg>`
}
const leadPage=f=>`<article class="lead framed"><a class="etching" href="#fund/${esc(f.id)}" tabindex="-1" aria-hidden="true"><span ${etch(cropOf(f),.72,.8)}></span></a>
 <div class="leadText"><h3><a href="#fund/${esc(f.id)}">${esc(f.name)}</a></h3><p class="rulesLine">${rulesOf(f)}</p>
 <div class="worth"><strong>${f.value===null?'—':money(f.value)}</strong>${signed(f.returnPct)}<small>started with ${money(f.budget)}</small></div>
 ${curve(f,600,130,true)}
 <dl class="leaders"><div><dt>Holds or watches</dt><dd>${holds(f)}</dd></div><div><dt>Status</dt><dd>${STATUS[f.status]}</dd></div><div><dt>Filled orders</dt><dd>${Number(f.trades)}</dd></div><div><dt>Last one</dt><dd>${f.lastTrade?dayTime(f.lastTrade):'None yet'}</dd></div></dl>
 <a class="outline" href="#fund/${esc(f.id)}">Read its receipts <span aria-hidden="true">→</span></a></div></article>`
const entryRow=f=>`<a class="entry" href="#fund/${esc(f.id)}"><span ${etch(cropOf(f),.82).replace('class="','class="cameo ')}></span><span class="who"><strong>${esc(f.name)}</strong><span>${rulesOf(f)}</span></span>${holds(f)}${curve(f,120,40)}<span class="worth"><strong>${f.value===null?'—':money(f.value)}</strong>${signed(f.returnPct)}</span><small>${STATUS[f.status]} · ${Number(f.trades)} ${f.trades===1?'order':'orders'} filled · ${f.lastTrade?'last '+dayTime(f.lastTrade):'none yet'}</small></a>`
// A blank page of the almanac: nothing yet, or no reading at all.
const blankPage=(scene,title,text,action,form)=>`<div class="lead framed blank"><span class="arch s-${scene}" aria-hidden="true"></span><div class="leadText"><h3>${title}</h3><p class="rulesLine">${text}</p>${form?`<dl class="leaders"><div><dt>Name</dt><dd>yours to choose</dd></div><div><dt>Rule</dt><dd>mix, schedule, price or momentum</dd></div><div><dt>Limits</dt><dd>order size, cash kept, orders a day</dd></div><div><dt>Budget</dt><dd>USDC in your own wallet</dd></div></dl>`:''}${action}</div></div>`
function putLive(html){const box=$('liveFunds');if(box.dataset.html===html)return;const back=box.contains(document.activeElement)&&document.activeElement.getAttribute('href');box.innerHTML=html;box.dataset.html=html;if(back)[...box.querySelectorAll('a')].find(a=>a.getAttribute('href')===back&&a.tabIndex>=0)?.focus({preventScroll:true})}
function moreFunds(){allFunds=true;liveList()}
async function liveList(){
 const connect='<button class="solid" onclick="login()">'+ico('wallet')+'Connect wallet</button>'
 if(local){putLive(blankPage('keep','The observatory is offline',OFFLINE.replace(/<\/?p>/g,''),''));return}
 if(!user.address){putLive(blankPage('lake','This page is yours','Connect your wallet, and the value, rules and orders of your funds are written here. Nobody else sees them.',connect,true));return}
 try{
 const list=(await v1('mine')).filter(f=>f.status!=='closed'),shown=allFunds?list:list.slice(0,PAGE)
 await Promise.all(shown.map(readNav))
 const [lead,...rest]=shown
 taken=new Set()
 putLive((lead?leadPage(lead):blankPage('lake','This page is still blank','Start your first fund, and its value, rules and orders are written here.','<a class="solid" href="#build">Build a fund</a>',true))+(rest.length?`<div class="spread single"><section class="entries"><h3>Also yours</h3>${rest.map(entryRow).join('')}${list.length>shown.length?`<button class="outline" onclick="moreFunds()">Show all ${list.length} funds</button>`:''}</section></div>`:''))
 $('liveFunds').dataset.read=dayTime(Date.now())
 }catch(e){
 const box=$('liveFunds')
 if(e.status!==401&&box.dataset.read){if(!box.querySelector('.stale'))box.insertAdjacentHTML('afterbegin','<p class="stale" role="status"></p>');box.querySelector('.stale').textContent='Your funds could not refresh. This is the reading from '+box.dataset.read+'. It will retry in a minute.';box.dataset.html='';return}
 putLive(e.status===401?blankPage('keep','Your session ended','Connect the wallet again, your funds are safe.',connect):blankPage('keep','Clouds over the lake','Your funds could not load. They will retry in a minute.','<button class="solid" onclick="liveList()">Try again now</button>'))
 }
}
setInterval(()=>{
 if(local||document.hidden||panel.open)return
 if(!$('landing').hidden)liveList()
 else if(location.hash.startsWith('#fund/')&&window.oldest!==undefined&&!window.readOlder)fundPage(location.hash.slice(6),true)
},60000)
