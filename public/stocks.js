const sectors={Technology:{NVDA:"NVIDIA",AAPL:"Apple",MSFT:"Microsoft",AVGO:"Broadcom",ORCL:"Oracle",AMD:"AMD",CRM:"Salesforce",PLTR:"Palantir",INTC:"Intel",IBM:"IBM"},Internet:{AMZN:"Amazon",GOOGL:"Alphabet",META:"Meta",NFLX:"Netflix",UBER:"Uber",SHOP:"Shopify"},Finance:{JPM:"JPMorgan",BAC:"Bank of America",GS:"Goldman Sachs",MS:"Morgan Stanley",V:"Visa",MA:"Mastercard",BLK:"BlackRock",COIN:"Coinbase"},Consumer:{TSLA:"Tesla",WMT:"Walmart",COST:"Costco",KO:"Coca-Cola",MCD:"McDonald’s",NKE:"Nike",DIS:"Disney"},Health:{LLY:"Eli Lilly",JNJ:"Johnson & Johnson",UNH:"UnitedHealth",PFE:"Pfizer"},Industry:{XOM:"Exxon Mobil",CVX:"Chevron",CAT:"Caterpillar",BA:"Boeing",GE:"GE Aerospace"}}
const companies=Object.assign({},...Object.values(sectors)),priority=Object.keys(companies)
let quotes=snapshot.map(q=>({...q,cached:true})),paused=matchMedia('(prefers-reduced-motion: reduce)').matches
const money=n=>'$'+(n/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const percent=p=>'<span class="'+(p>=0?'up':'down')+'">'+(p>=0?'+':'')+p.toFixed(2)+'%</span>'
const stamp=q=>new Date(q.time*1000).toISOString().slice(0,16).replace('T',' ')+' UTC'
function pauseTicker(){
 $('strip').style.animationPlayState=paused?'paused':''
 $('pause').textContent=paused?'▷':'Ⅱ'
 $('pause').setAttribute('aria-label',paused?'Play ticker':'Pause ticker')
}
$('pause').onclick=()=>{paused=!paused;pauseTicker()}
// A first start without internet has no saved prices. The page says so instead of showing made-up ones.
const NO_PRICES='Prices are not available right now.'
function ticker(){
 const tape=quotes.map((q,i)=>{
 const v=q.values.at(-1)
 return `<button title="${stamp(q)} · May be delayed" onclick="stock(${i})">${logo(q.symbol)}${q.symbol} <span>$${v.price.toFixed(2)}</span> ${percent(v.pct)}</button>`
 }).join('')
 $('strip').innerHTML=tape?'<div>'+tape+'</div><div inert>'+tape+'</div>':'<div><p>'+NO_PRICES+'</p></div><div inert></div>'
 $('strip').lastChild.removeAttribute('inert')
 $('strip').lastChild.setAttribute('aria-hidden','true')
 $('strip').lastChild.querySelectorAll('button').forEach(b=>b.tabIndex=-1)
 pauseTicker()
}

function plot(values){
 const p=values.map(v=>v.price),low=Math.min(...p),range=Math.max(...p)-low||1
 if(p.length<2)return ''
 return '<svg class="plot" viewBox="0 0 300 60" preserveAspectRatio="none" aria-label="Daily prices"><polyline fill="none" stroke="currentColor" stroke-width="1.6" points="'+p.map((v,i)=>[300*i/(p.length-1),57-54*(v-low)/range].join(',')).join(' ')+'"/></svg>'
}
// Stocks without a logo file get a drawn seal with the first letters of the ticker.
const seal=s=>'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 26 26"><circle cx="13" cy="13" r="12.4" fill="#203727" stroke="#b28a46"/><circle cx="13" cy="13" r="10.4" fill="none" stroke="#b28a46" stroke-width=".5"/><text x="13" y="17" text-anchor="middle" font-family="Georgia,serif" font-size="11" fill="#f0d79f">'+(s.length<3?s:s[0]+s[1].toLowerCase())+'</text></svg>')
function logo(symbol){return '<img alt="" width="26" height="26" src="'+(marks[symbol]||seal(symbol))+'">'}
// The glasshouse in home.js draws one chosen stock from these quotes.
function book(){
 $('asof').textContent=!quotes.length?NO_PRICES:(quotes.some(q=>q.cached)?'Snapshot':'May be delayed')+' · '+stamp(quotes.reduce((a,b)=>a.time<b.time?a:b))
 window.drawTrade?.()
}
function stock(i){location.hash='trade/'+quotes[i].symbol}
async function refresh(){
 if(document.hidden)return
 try{
 const rows=await (await fetch('/api/markets')).json()
 // Tickers and dates are printed as they are, so only the known shape gets in.
 if(rows.length!==priority.length||!rows.every(q=>Object.hasOwn(companies,q.symbol)&&Number.isFinite(q.time)&&q.values.length&&q.values.every(v=>/^\d{4}-\d\d-\d\d$/.test(v.date)&&Number.isFinite(v.price)&&Number.isFinite(v.pct))))throw Error()
 quotes=rows
 }catch{quotes=quotes.map(q=>({...q,cached:true}))}
 ticker();book();window.syncDesk?.()
}
ticker();book()
if(!local){refresh();setInterval(refresh,120000)}
const observer=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting)e.target.classList.add('arrived')}))
document.querySelectorAll('#equities,#explore,#activity,#connect').forEach(s=>observer.observe(s))
