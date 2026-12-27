const ws=$('workspace')
let active='NVDA',side='buy',period=30
const current=s=>quotes.find(q=>q.symbol===s)
const metric=(k,v)=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>'
function toggleMenu(on=!$('nav').classList.contains('open')){
 $('nav').classList.toggle('open',on);$('menu').setAttribute('aria-expanded',on)
}
$('nav').onclick=()=>toggleMenu(false)
function profile(){
 if(!user.address)return login()
 modal(`<small>Profile</small><h2>My account</h2><p class="address">${esc(user.address)}</p>
 <div class="bar"><button class="solid" onclick="panel.close();location.hash='portfolio'">Portfolio</button><button onclick="panel.close();location.hash='control'">My funds</button><button onclick="login()">Manage wallet</button></div><small>Watchlist</small>
 ${user.list.filter(s=>Object.hasOwn(companies,s)).map(s=>`<button class="saved" onclick="panel.close();location.hash='trade/${s}'">${companies[s]} ↗</button>`).join('')||'<p>Nothing saved yet. Press ☆ next to a stock in Explore.</p>'}`)
}
function portfolio(){
 ws.innerHTML=`${pageHead('In your wallet, on Ethereum','Portfolio')}<div id="realDesk"></div>`
 realDesk()
}
const bigPrice=v=>v?money(Math.round(v.price*100))+' '+percent(v.pct):'—'
function graph(){
 const q=current(active)
 if(!q){$('graph').innerHTML='<p>'+NO_PRICES+'</p>';return}
 const vs=q.values.slice(-period),ps=vs.map(v=>v.price),hi=Math.max(...ps),lo=Math.min(...ps)
 const points=ps.map((v,i)=>[i*660/(ps.length-1),230-212*(v-lo)/(hi-lo||1)])
 const coords=points.map(p=>p.join(',')).join(' ')
 $('graph').innerHTML=`<div class="chartHead"><output id="cursor"></output><div>${[[5,'5D'],[10,'10D'],[30,'1M']].map(([n,l])=>`<button aria-pressed="${period===n}" onclick="period=${n};graph()">${l}</button>`).join('')}</div></div>
 <svg id="curve" role="img" aria-label="Daily USD price of ${active}" viewBox="0 0 660 250" preserveAspectRatio="none">
 <defs><linearGradient id="tint" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#729261" stop-opacity=".38"/><stop offset="1" stop-color="#729261" stop-opacity=".01"/></linearGradient></defs>
 <polygon points="0,250 ${coords} 660,250" fill="url(#tint)"/>
 <polyline points="${coords}" fill="none" stroke="#396548" stroke-width="2.4" vector-effect="non-scaling-stroke"/>
 <path id="cross" stroke="#947846" stroke-dasharray="4 4"/><circle id="point" r="5" fill="#284a35" stroke="white" stroke-width="2"/></svg>
 <div class="axis"><span>${vs[0].date}</span><span>${vs.at(-1).date}</span></div>
 <div class="summary">${metric('Period low',money(Math.round(lo*100)))+metric('Period high',money(Math.round(hi*100)))+metric('Return',percent(+((ps.at(-1)/ps[0]-1)*100).toFixed(2)))}</div>`
 function focus(i){
 const [x,y]=points[i]
 $('cursor').textContent=vs[i].date+'  ·  $'+ps[i].toFixed(2)
 $('cross').setAttribute('d','M'+x+' 0V250')
 $('point').setAttribute('cx',x);$('point').setAttribute('cy',y)
 }
 $('curve').onpointermove=e=>{
 const b=e.currentTarget.getBoundingClientRect()
 focus(Math.max(0,Math.min(ps.length-1,Math.round((e.clientX-b.left)/b.width*(ps.length-1)))))
 }
 $('curve').onpointerleave=()=>focus(ps.length-1)
 focus(ps.length-1)
}
const stockOptions=value=>Object.entries(sectors).map(([sector,list])=>`<optgroup label="${sector}">${Object.keys(list).filter(s=>s!=='MS'||value==='MS').map(s=>`<option value="${s}" ${s===value?'selected':''}>${s} · ${list[s]}</option>`).join('')}</optgroup>`).join('')
function desk(){
 const q=current(active),v=q?.values.at(-1)
 ws.innerHTML=`${pageHead('39 US stocks on Ethereum · USDC','Trade <em>stocks</em>','<a href="#portfolio">Your portfolio ↗</a>')}
 <div class="pickRow"><label for="deskStock">Stock</label><select id="deskStock">${stockOptions(active)}</select></div>
 <div class="symbols">${LISTED.map(s=>`<a class="${s===active?'chosen':''}" href="#trade/${s}">${logo(s)}${s}</a>`).join('')}</div>
 <div class="deskGrid tradeGrid"><div class="chart"><small>${logo(active)} ${companies[active]} · ${active} / USD</small>
 <div class="bigPrice">${bigPrice(v)}</div>
 <div id="graph"></div><div class="credit">The share on the exchange · Yahoo Finance${q?` · ${stamp(q)} · ${q.cached?'Snapshot':'May be delayed'}`:''}</div></div>
 <div id="ticket"></div></div>
 <div class="tradeFoot"><button onclick="terminal('token ${active} 100')">›_ Quote in MCP</button><a href="#risk">Risk disclosure ↗</a><a href="#docs">How trading works ↗</a></div>`
 $('deskStock').onchange=e=>{location.hash='trade/'+e.target.value}
 const strip=ws.querySelector('.symbols'),chosen=strip.querySelector('.chosen')
 strip.scrollLeft=chosen.offsetLeft-strip.offsetLeft-(strip.clientWidth-chosen.offsetWidth)/2
 graph();ticket()
}
function route(){
 if(panel.open)panel.close()
 stopTokenQuotes()
 toggleMenu(false)
 const [view,s]=location.hash.slice(1).split('/')
 const doc=Object.hasOwn(pages,view)
 const standalone=doc||['trade','portfolio','build','control','fund','mcp'].includes(view)
 ws.dataset.view=doc?'doc':view
 if(view!=='build'&&editing){editing=null;draft=null}
 $('landing').hidden=standalone;ws.hidden=!standalone
 $('dusk').hidden=standalone
 document.querySelectorAll('#nav a').forEach(a=>{const on=a.hash==='#'+(['live','catalog'].includes(view)?'explore':view);a.classList.toggle('selected',on);on?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current')})
 if(view==='trade'){active=priority.includes(s)?s:'NVDA';desk()}
 if(view==='portfolio')portfolio()
 if(view==='build')buildView()
 if(view==='control')controlView()
 if(view==='fund')fundPage(s)
 if(view==='mcp')agentsView();else freshKey=null
 if(!standalone)liveList()
 if(doc)ws.innerHTML=renderDoc(view)
 if(standalone)window.scrollTo({top:0,behavior:'instant'})
 else if(['home','explore','live','catalog','activity','equities','token'].includes(view))$(view).scrollIntoView()
 document.title='Merovant · '+(doc?pages[view][0]:view==='trade'?active+' Trade':view==='portfolio'?'Portfolio':view==='build'?'Build':view==='control'?'Control':view==='fund'?'Fund':view==='mcp'?'AI agents':'Your AI writes the order, you sign it')
}
// New share prices: the lists on Explore and the chart follow, the order form is never touched while somebody types.
window.syncDesk=()=>{
 if(!$('landing').hidden)drawTokens()
 else if(location.hash.startsWith('#trade')&&$('graph')){
  ws.querySelector('.bigPrice').innerHTML=bigPrice(current(active)?.values.at(-1));graph()
 }
}
window.addEventListener('hashchange',()=>{route();window.toneHeader?.()})
route()
