// The console: one component for the MCP page and for the side panel. Every answer comes from /mcp.
// Names and reasons are written by people and agents, so nothing here goes through innerHTML.
{
const COMMAND_GROUPS=['Learn','Market','Funds']
const KEY_TOOLS={my_funds:'Read',morning_brief:'Read',my_watches:'Read',get_fund:'Read',fund_receipts:'Read',verify_receipts:'Read',watch_price:'Manage',remove_watch:'Manage',create_fund:'Manage',change_rules:'Manage',pause_fund:'Manage',my_stocks:'Orders',my_orders:'Orders',propose_order:'Orders',withdraw_order:'Orders'}
const FUND_ID=/^[a-f0-9]{16}$/
const past=[],seen=new Map() // typed commands, and fund ids already shown in an answer
const svgNS='http://www.w3.org/2000/svg'
function el(tag,cls,...kids){
 const n=document.createElement(tag)
 if(cls)n.className=cls
 n.append(...kids.flat().filter(k=>k!==null&&k!==undefined&&k!==false).map(k=>k instanceof Node?k:String(k)))
 return n
}
const dollars=n=>n===null||n===undefined?'—':(n<0?'−$':'$')+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const change=n=>n===null||n===undefined?el('span','tSoft','—'):el('span',n>0?'tUp':n<0?'tDown':'tSoft',(n>0?'▲ +':n<0?'▼ −':'')+Math.abs(n).toFixed(2)+'%')
const plural=(n,word)=>n+' '+word+(n===1?'':'s')
const line=(...kids)=>el('div','tLine',...kids)
const soft=(...kids)=>el('div','tLine tSoft',...kids)
const head=(text,extra)=>el('div','tHead',el('span','tTitle',text),extra)
const facts=(rows,cls='tFacts')=>el('dl',cls,rows.filter(Boolean).map(([k,...v])=>el('div','',el('dt','',k),el('dd','',...v))))
const stats=rows=>facts(rows,'tStats')
// Columns: [heading, right aligned, hidden when narrow]
function table(columns,rows){
 const css=([,right,wide])=>(right?'tNum ':'')+(wide?'tWide':'')
 return el('table','tTable',el('thead','',el('tr','',columns.map(c=>{const th=el('th',css(c),c[0]);th.scope='col';return th}))),el('tbody','',rows.map(r=>el('tr','',r.map((v,i)=>el('td',css(columns[i]),v))))))
}
const board=list=>el('div','tBoard',list.map(s=>el('div','',el('b','',s.symbol),el('span','',dollars(s.priceUsd)),change(s.dayPct))))
function priceLine(closes,big){
 const values=closes.map(c=>c[1]),lo=Math.min(...values),hi=Math.max(...values),w=big?300:120,h=big?72:24
 const at=(v,i)=>[(i*(w-8)/(values.length-1||1)+4).toFixed(1),(hi===lo?h/2:h-4-(h-8)*(v-lo)/(hi-lo)).toFixed(1)]
 const s=document.createElementNS(svgNS,'svg'),add=(tag,a)=>{const n=document.createElementNS(svgNS,tag);for(const k in a)n.setAttribute(k,a[k]);s.append(n)}
 s.setAttribute('viewBox',`0 0 ${w} ${h}`);s.setAttribute('class','tSpark'+(big?' big':''));s.setAttribute('role','img')
 s.setAttribute('aria-label',`${closes.length} daily closes, low ${dollars(lo)}, high ${dollars(hi)}`)
 const points=values.map(at)
 if(big)add('polygon',{points:`4,${h} ${points.map(p=>p.join()).join(' ')} ${w-4},${h}`,fill:'#e4c990','fill-opacity':'.1'})
 add('polyline',{points:points.map(p=>p.join()).join(' '),fill:'none',stroke:'#e4c990','stroke-width':'1.6','stroke-linejoin':'round'})
 const [x,y]=points.at(-1);add('circle',{cx:x,cy:y,r:big?3.2:2.6,fill:'#ffe9b8'})
 return s
}
const plainError=m=>String(m).replace(/^MCP error -?\d+: /,'').replace(/^Input validation error: /,'').replace(/^Invalid arguments for (tool|prompt) \w+: /,'')
class Hint extends Error{constructor(message,...fixes){super(message);this.fixes=fixes}}
function distance(a,b){
 let row=Array.from({length:b.length+1},(_,i)=>i)
 for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next}
 return row[b.length]
}
function closest(word,list){
 const [best,d]=list.map(x=>[x,distance(word.toLowerCase(),x.toLowerCase())]).sort((a,b)=>a[1]-b[1])[0]||[]
 return d<=Math.max(1,Math.floor(word.length/3))?best:list.find(x=>word.length>1&&x.toLowerCase().startsWith(word.toLowerCase()))
}
function tickerOf(word){
 const up=word.toUpperCase(),low=word.toLowerCase()
 if(priority.includes(up))return up
 const named=low.length>2&&priority.find(s=>companies[s].toLowerCase().startsWith(low))
 if(named)return named
 const near=closest(up,priority)
 throw new Hint(`${word.slice(0,24)} is not one of the ${priority.length} stocks listed here.`,...(near?['quote '+near]:[]),'market')
}
const noArgs=(a,name)=>{if(a.length)throw new Hint(name+' takes nothing after it.',name);return {}}
const oneFund=name=>a=>{
 if(a.length===1&&FUND_ID.test(a[0].toLowerCase()))return {fund:a[0].toLowerCase()}
 throw new Hint(name+' needs a fund id, 16 characters. Click a fund in one of these lists to get it.',...[...seen.keys()].slice(0,2).map(id=>name+' '+id),'mine')
}
function fundTable(list,t){
 return table([['Fund'],['Status',0,1],['Value',1],['Return',1],['Filled',1,1]],list.map(f=>{
  seen.set(f.id,f.name)
  const b=el('button','tFund',el('b','',f.name),el('code','',f.id));b.type='button';b.title='Put this id in the command line';b.onclick=()=>t.fill('fund '+f.id)
  return [b,f.status,dollars(f.valueUsd),change(f.returnPct),f.filledOrders]
 }))
}
const ruleText=r=>{try{return describe(r)}catch{return JSON.stringify(r)}}
const LIMIT_TEXT={maxTradeUsd:['Largest order',v=>dollars(v)],maxWeightPct:['Most in one stock',v=>v+'%'],minCashPct:['Cash kept aside',v=>v+'%'],maxTradesPerDay:['Orders per day',v=>v],maxDrawdownPct:['Pauses after a fall of',v=>v+'%']}
const limitFacts=l=>facts(Object.entries(l).map(([k,v])=>[LIMIT_TEXT[k]?.[0]||k,LIMIT_TEXT[k]?LIMIT_TEXT[k][1](v):v]))
const stockNote=d=>soft(d.source||'Yahoo Finance',d.mayBeDelayed===false?'':' · may be delayed')

const COMMANDS={
 start:{group:'Learn',about:'What an AI reads first: access, market, funds, next steps',tool:'start_here',args:a=>noArgs(a,'start'),show(d,t){
  const a=d.access||{},allowed=Object.entries(a.permissions||{})
  return [line(d.about),facts([
   ['Access',a.connected?a.name+' · '+(allowed.map(([k])=>k).join(', ')||'no permissions'):'Public data only'],
   ['Market',d.market?.open?el('span','tUp','Open now'):'Closed',' · '+(d.market?.note||d.market?.tradingHours)],
   a.expires&&['Expires',dayTime(a.expires)],
   a.never&&['No agent can',a.never.join('; ')]]),
   ...(d.funds?.length?[head('Your funds'),fundTable(d.funds,t)]:d.funds?[soft('You have no funds yet.')]:[]),
   head('Next steps'),el('ol','tSteps',(d.nextSteps||[]).map(s=>{const c=t.commandFor(s.tool,s.args);return el('li','',el('span','',s.do),c?t.chip(c):s.tool?el('code','',s.tool):null)})),
   ...(/^https?:/.test(d.skill||'')?[soft('Skill for your AI: ',t.link(d.skill,d.skill))]:[])]}},
 help:{group:'Learn',about:'Every command with an example',local:true,args:a=>noArgs(a,'help'),show:(_,t)=>[
  line('Type a command, or click one. Everything here only reads.'),
  ...COMMAND_GROUPS.flatMap(g=>[head(g),el('div','tHelp',Object.entries(COMMANDS).filter(([,c])=>c.group===g).map(([n,c])=>el('div','',c.eg===''?el('code','',n+' <id>'):t.chip(c.eg||n),el('span','',c.about))))]),
  soft('Tab completes commands, tickers and fund ids. ↑ and ↓ bring back earlier commands. Ctrl+L clears.')]},
 tools:{group:'Learn',about:'The tools this connection offers. Add a name to see its fields',eg:'tools get_quotes',list:'tools/list',show(d,t,a){
  const name=a[0]?.toLowerCase(),missing=Object.keys(KEY_TOOLS).filter(k=>!d.tools.some(x=>x.name===k))
  if(name){
   const one=d.tools.find(x=>x.name===name)
   if(!one){
    if(KEY_TOOLS[name])return [line(el('code','',name),KEY_TOOLS[name]==='Read'?' appears once you connect your wallet.':` needs an agent key with the ${KEY_TOOLS[name]} permission. This console only reads, so it is not offered here.`),soft('The key goes into your AI client, never into this console.')]
    const near=closest(name,d.tools.map(x=>x.name));throw new Hint('No tool called '+name.slice(0,40)+'.',...(near?['tools '+near]:[]),'tools')
   }
   const p=Object.entries(one.inputSchema?.properties||{}),need=one.inputSchema?.required||[],c=t.commandFor(one.name)
   const type=s=>s.enum?s.enum.join(' | '):s.type==='array'?'list of '+(s.items?.type||'values'):s.type||'value'
   return [head(one.name,el('span','tTag',one.annotations?.readOnlyHint?'Only reads':'Changes data')),line(one.description),
    p.length?table([['Field'],['Type'],['Notes',0,1]],p.map(([k,s])=>[el('span','',el('code','',k),need.includes(k)?el('span','tTag','required'):null),type(s),s.description||(s.default!==undefined?'Default '+s.default:'')])):soft('Takes no input.'),
    ...(c?[line('In this console: ',t.chip(c))]:[])]
  }
  return [line(plural(d.tools.length,'tool')+' on this connection.'),el('div','tTools',d.tools.map(x=>el('div','',t.chip('tools '+x.name,x.name),el('span','',x.description)))),
   ...(missing.length?[head('With an agent key'),line('This console only reads. Your AI also gets these when its key allows it.'),el('div','tKeys',missing.map(k=>el('span','',el('code','',k),' '+KEY_TOOLS[k])))]:[])]}},
 rules:{group:'Learn',about:'Fund rules, limits and templates',tool:'fund_rules',args:a=>noArgs(a,'rules'),show:d=>[
  line('A fund follows rules inside limits. ',d.schedule),head('Rules'),facts(Object.entries(d.rules)),head('Limits'),
  table([['Limit'],['Means',0,1],['Default',1]],Object.entries(d.limits).map(([k,v])=>[el('code','',k),v,LIMIT_TEXT[k]?LIMIT_TEXT[k][1](d.defaultLimits[k]):d.defaultLimits[k]])),
  head('Templates'),facts(d.templates.map(x=>[x.name,x.about,...x.config.rules.map(r=>el('span','tRule',ruleText(r)))]))]},
 prompts:{group:'Learn',about:'Ready requests your AI client can offer',list:'prompts/list',show(d,t,a,extra){
  if(extra)return [line(extra.description||'What your AI receives:'),...extra.messages.map(m=>el('div','tQuote',m.content?.text||''))]
  return d.prompts.map(p=>el('div','tPrompt',el('b','',p.title||p.name),el('span','',p.description),p.arguments?.length?el('button','tChip',`prompts ${p.name} …`):t.chip('prompts '+p.name))).map((n,i)=>{
   const p=d.prompts[i],b=p.arguments?.length&&n.querySelector('button');if(b){b.type='button';b.onclick=()=>t.fill('prompts '+p.name+' ')};return n})}},
 market:{group:'Market',about:'Indexes, movers, sectors and all listed stocks',tool:'market_overview',args:a=>noArgs(a,'market'),show(d){
  const s=d.summary,column=(title,list)=>list?.length?el('div','',el('div','tSoft',title),board(d.stocks.filter(x=>list.includes(x.symbol)).sort((x,y)=>list.indexOf(x.symbol)-list.indexOf(y.symbol)))):null
  return [head(d.marketOpen?'Market open':'Market closed',soft(d.session||d.tradingHours)),
   table([['Index'],['Value',1],['Day',1]],d.indexes.map(i=>[i.name,i.value?.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})??'—',change(i.dayPct)])),
   ...(s?[line(el('span','tUp',s.rose+' rose'),' · ',el('span','tDown',s.fell+' fell'),' · average ',change(s.averagePct)),el('div','tPair',column('Leaders',s.leaders),column('Laggards',s.laggards)),
    head('Sectors'),el('div','tBoard',s.sectors.map(x=>el('div','',el('span','tName',x.name),change(x.dayPct))))]:[]),
   head('All '+d.stocks.length+' stocks'),board(d.stocks),stockNote(d)]}},
 token:{group:'Market',about:'A tokenized stock on Ethereum: the price you would get against the fair one',eg:'token NVDA 100',tool:'token_quote',args(a){
  if(!a.length||a.length>2)throw new Hint('Add a ticker and how many USDC to spend.','token NVDA 100')
  const amount=a[1]===undefined?100:Number(a[1])
  if(!(amount>0))throw new Hint('The amount is a number above zero.','token NVDA 100')
  return {symbol:tickerOf(a[0]),side:'buy',amount}
 },show(d,t){
  const q=d.quote
  return [el('div','tQuoteCard',el('div','',el('div','tSoft',q.token+' on Ethereum · '+q.pay.amount+' USDC buys'),el('div','tPrice',String(+q.get.amount.toPrecision(5))))),
   facts([['Share on the exchange',dollars(q.stock?.priceUsd)],['Fair token price',dollars(q.fair?.priceUsd)],['Your price now',dollars(q.pool.priceUsd)],...(q.compared?[['Public pools',dollars(q.compared.priceUsd)]]:[]),['Difference for you',q.lossPct===null?'—':(q.lossPct>0?'−':'+')+Math.abs(q.lossPct).toFixed(2)+'%'],['Network fee',q.via==='cow'?'in the price':dollars(q.gasUsd)]]),
   el('div',q.verdict==='stop'?'tNo':'tSoft',q.note)]}},
 compare:{group:'Market',about:'2 to 4 tokenized stocks for the same money, closest to fair first',eg:'compare NVDA TSLA KO',tool:'compare_tokens',args(a){
  if(a.length<2||a.length>4)throw new Hint('Add 2 to 4 tickers.','compare NVDA TSLA KO')
  return {symbols:a.map(x=>tickerOf(x.replace(/,$/,''))),amountUsdc:100}
 },show:d=>[head('Buying for '+d.amountUsdc+' USDC each'),table([['Token'],['Your price',1],['Fair',1],['Against fair',1]],d.tokens.map(r=>[el('b','',r.token||r.symbol),r.error||dollars(r.priceUsd),dollars(r.fairUsd),r.lossPct===null||r.lossPct===undefined?'—':(r.lossPct>0?'−':'+')+Math.abs(r.lossPct).toFixed(2)+'%'])),...d.tokens.filter(r=>r.verdict==='stop').map(r=>el('div','tNo',r.symbol+' · '+r.note)),soft('Prices from public exchanges on Ethereum. Reading only.')]},
 sizes:{group:'Market',about:'One token at four order sizes: where the price breaks',eg:'sizes NVDA',tool:'price_by_size',args(a){
  if(a.length!==1)throw new Hint('Add one ticker.','sizes NVDA')
  return {symbol:tickerOf(a[0]),amountsUsdc:[25,100,500,2000]}
 },show:d=>[head(d.token+' by order size'),line(d.summary),table([['You spend',1],['Price',1,1],['Worth at fair',1],['Against fair',1]],d.sizes.map(r=>[dollars(r.usdc),r.error||dollars(r.priceUsd),r.error?'':dollars(r.worthUsd),r.lossPct===null||r.lossPct===undefined?'—':(r.lossPct>0?'−':'+')+Math.abs(r.lossPct).toFixed(2)+'%'])),soft(d.note)]},
 trip:{group:'Market',about:'Buy a token and sell it straight back: what you would lose',eg:'trip NVDA 100',tool:'round_trip',args(a){
  if(!a.length||a.length>2)throw new Hint('Add a ticker and how many USDC to spend.','trip NVDA 100')
  const amount=a[1]===undefined?100:Number(a[1])
  if(!(amount>=1))throw new Hint('The amount is a number from 1.','trip NVDA 100')
  return {symbol:tickerOf(a[0]),amountUsdc:amount}
 },show:d=>[head(d.token+', there and back'),line(d.summary),...(d.returnsUsdc===null?[]:[facts([['You pay',dollars(d.paysUsdc)],['You get back',dollars(d.returnsUsdc)],['Lost on the way',dollars(d.lostUsdc)+' ('+d.lostPct+'%)']])]),soft(d.note)]},
 before:{group:'Market',about:'One check before buying: price, way back, opening hours',eg:'before NVDA 100',tool:'buy_check',args(a){
  if(!a.length||a.length>2)throw new Hint('Add a ticker and how many USDC you would spend.','before NVDA 100')
  const amountUsdc=a[1]===undefined?100:Number(a[1])
  if(!(amountUsdc>0))throw new Hint('The amount is a number above zero.','before NVDA 100')
  return {symbol:tickerOf(a[0]),amountUsdc}
 },show:d=>[merovantCard('buy_check',d)]},
 burnif:{group:'Market',about:'What burning an amount of MRVT would change. Nothing is sent',eg:'burnif 500000',tool:'burn_preview',args(a){
  const amount=Number(a[0]?.replaceAll(',',''))
  if(a.length!==1||!(amount>=1))throw new Hint('Add how many MRVT.','burnif 500000')
  return {amount}
 },show:d=>[merovantCard('burn_preview',d)]},
 pulse:{group:'Learn',about:'Which tools AIs call on this server',tool:'server_pulse',args:a=>noArgs(a,'pulse'),show:d=>[merovantCard('server_pulse',{summary:d.summary,note:d.note,tools:Object.entries(d.tools).map(([tool,calls])=>({tool,calls}))})]},
 mrvt:{group:'Market',about:'The official MRVT address, or check one you were sent',eg:'mrvt',tool:'check_mrvt',args(a){
  if(a.length>1)throw new Hint('Paste one address, or nothing.','mrvt')
  return a.length?{address:a[0].slice(0,100)}:{}
 },show:d=>[el('div',d.isOfficial===false?'tNo':'',d.summary),facts([['Official contract',el('code','',d.official)],['Network',d.network],...(d.live?[['Price',d.live.priceEth.toExponential(3)+' ETH'],['In the pool',d.live.ethInPool.toFixed(3)+' ETH']]:[])]),soft(d.note)]},
 burned:{group:'Market',about:'MRVT burned, holders and trades',tool:'mrvt_ledger',args:a=>noArgs(a,'burned'),show:d=>[head('MRVT in numbers'),facts([['Burned',Math.floor(d.burned.tokens).toLocaleString('en-US')+' ('+d.burned.pctOfSupply+'%)'],['In the pool',d.supplyPct.pool+'%'],['Holders',String(d.holders)],['Top ten hold',d.topTenPct+'%'],['Trades',d.trades.all+', '+d.trades.volumeEth+' ETH']]),soft(d.note)]},
 trades:{group:'Market',about:'The latest MRVT trades and burns',tool:'mrvt_activity',args:a=>noArgs(a,'trades'),show:d=>[head('Latest MRVT trades'),table([['What'],['MRVT',1],['ETH',1],['Time, UTC',1,1]],d.latest.map(x=>[el('b','',{buy:'Buy',sell:'Sell',burn:'Burn'}[x.kind]||''),x.tokens.toLocaleString('en-US',{maximumFractionDigits:0}),x.eth===undefined?'—':String(x.eth),x.at.slice(5,16).replace('T',' ')])),soft(d.note)]},
 deals:{group:'Market',about:'Tokens that cost close to their fair price',tool:'tradable_now',args:a=>noArgs(a,'deals'),show:(d,t)=>[head('Close to fair'),line(d.summary),...(d.tokens.length?[table([['Token'],['Price',1],['Against fair',1],['Measured',1,1]],d.tokens.map(r=>[t.chip('token '+r.symbol+' 100',r.token),dollars(r.priceUsd),Math.abs(r.lossPct).toFixed(2)+'% '+(r.lossPct<0?'below':'above'),r.ageMinutes<1?'now':r.ageMinutes+' min ago']))]:[]),soft(d.note)]},
 stats:{group:'Market',about:'The past month of a stock in numbers. Up to 12 tickers',eg:'stats NVDA KO',tool:'stock_stats',args(a){
  if(!a.length||a.length>12)throw new Hint('Add 1 to 12 tickers.','stats NVDA KO')
  return {symbols:a.map(x=>tickerOf(x.replace(/,$/,'')))}
 },show:d=>[head('The past month'),table([['Stock'],['Change',1],['Usual day',1,1],['Deepest fall',1],['Worst day',1,1]],d.stocks.map(s=>[el('b','',s.symbol),s.error||change(s.changePct),s.error?'':'±'+s.usualDailyMovePct.toFixed(2)+'%',s.error?'':change(s.deepestFallPct),s.error?'':s.worstDay.date])),soft(d.note)]},
 alike:{group:'Market',about:'Which stocks move together. 2 to 8 tickers',eg:'alike NVDA AMD KO',tool:'moves_together',args(a){
  if(a.length<2||a.length>8)throw new Hint('Add 2 to 8 tickers.','alike NVDA AMD KO')
  return {symbols:a.map(x=>tickerOf(x.replace(/,$/,'')))}
 },show:d=>[head('Moving together',soft('1 always, 0 no link')),table([['Pair'],['Alike',1]],d.pairs.map(p=>[p.pair.join(' and '),p.alike===null?'—':p.alike.toFixed(2)])),soft(d.note)]},
 sectors:{group:'Market',about:'Six sectors over the day, week and month',tool:'sector_view',args:a=>noArgs(a,'sectors'),show:d=>[head('Sectors'),table([['Sector'],['Day',1],['Week',1,1],['Month',1]],d.sectors.map(s=>[s.sector,change(s.dayPct),change(s.weekPct),change(s.monthPct)])),soft('Plain averages of the stocks listed here.')]},
 calendar:{group:'Market',about:'The next trading days, short days and holidays',tool:'market_calendar',args:a=>noArgs(a,'calendar'),show:d=>[head('Trading days',soft('New York time')),line(d.now.note),table([['Day'],['Date'],['Open']],d.tradingDays.map(x=>[x.weekday,x.date,x.opens+' to '+x.closes+(x.shortDay?', short':'')])),...(d.weekdaysClosed.length?[line('Closed: '+d.weekdaysClosed.join(', '))]:[])]},
 lines:{group:'Learn',about:'The twelve lines you sign when you buy',eg:'lines NVDA 100',tool:'preview_order',args(a){
  if(!a.length||a.length>2)throw new Hint('Add a ticker and how many USDC to spend.','lines NVDA 100')
  const amount=a[1]===undefined?100:Number(a[1])
  if(!(amount>0))throw new Hint('The amount is a number above zero.','lines NVDA 100')
  return {symbol:tickerOf(a[0]),side:'buy',amount}
 },show:d=>[head('Twelve lines, one signature'),facts(d.lines.map(l=>[l.field,l.means])),soft(d.note)]},
 radar:{group:'Market',about:'All tokens, furthest from their fair price first. Measured in the background',tool:'token_radar',args(a){
  if(a.length>1||a[0]&&!['furthest','closest'].includes(a[0].toLowerCase()))throw new Hint('Radar takes furthest or closest.','radar','radar closest')
  return {limit:15,order:a[0]?.toLowerCase()||'furthest'}
 },show:(d,t)=>[head('Token radar',soft(d.measured+' of '+d.total+' measured')),line(d.summary),...(d.tokens.length?[table([['Token'],['Price',1],['Fair',1,1],['Against fair',1],['Measured',1,1]],d.tokens.map(r=>[t.chip('token '+r.symbol+' '+d.forUsdc,r.token),dollars(r.priceUsd),dollars(r.fairUsd),Math.abs(r.lossPct).toFixed(2)+'% '+(r.lossPct<0?'below':'above'),r.ageMinutes<1?'now':r.ageMinutes+' min ago']))]:[]),soft(d.note)]},
 find:{group:'Market',about:'A stock by company name, with its token',eg:'find apple',tool:'find_stock',args:a=>a.length?{query:a.join(' ').slice(0,40)}:{},show:(d,t)=>d.stocks.length?[table([['Stock'],['Company'],['Sector',0,1],['Token']],d.stocks.map(s=>[t.chip('quote '+s.symbol,s.symbol),s.name,s.sector,s.token?t.chip('token '+s.symbol+' 100',s.token):'—']))]:[line(d.note)]},
 quote:{group:'Market',about:'Price and a month of closes. Up to 12 tickers',eg:'quote NVDA',tool:'get_quotes',args(a){
  if(!a.length)throw new Hint('Which stock? Add a ticker or a company name.','quote NVDA','quote AAPL MSFT TSLA')
  if(a.length>12)throw new Hint('Up to 12 stocks at a time.')
  // One company name may be several words, like quote eli lilly.
  if(a.length>1&&!a.every(x=>priority.includes(x.toUpperCase()))){const s=priority.find(s=>companies[s].toLowerCase()===a.join(' ').toLowerCase());if(s)return {symbols:[s],days:22}}
  return {symbols:[...new Set(a.map(x=>tickerOf(x.replace(/,$/,''))))],days:22}
 },show(d){
  const list=d.quotes,q=list[0]
  if(list.length===1&&q.error)return [el('div','tNo',q.symbol+' · '+q.error)]
  if(list.length===1){
   const closes=q.closes||[],v=closes.map(c=>c[1])
   return [el('div','tQuoteCard',el('div','',el('div','tSoft',q.name+' · '+q.symbol),el('div','tPrice',dollars(q.priceUsd)),el('div','',change(q.dayPct),' on the day')),
    closes.length>1?el('div','',priceLine(closes,true),el('div','tEnds',el('span','',closes[0][0]),el('span','',closes.at(-1)[0]))):null),
    closes.length>1?stats([['Low close',dollars(Math.min(...v))],['High close',dollars(Math.max(...v))],['Since '+closes[0][0],change((v.at(-1)/v[0]-1)*100)]]):null,
    soft('As of '+dayTime(q.asOf)+' · '+(q.stale?'Saved snapshot, not live':'Yahoo Finance · may be delayed'))]
  }
  return [table([['Stock'],['Price',1],['Day',1],['Month',1,1]],list.map(q=>[el('span','',el('b','',q.symbol),el('span','tName tWide',' '+(q.name||''))),q.error||dollars(q.priceUsd),change(q.dayPct),q.closes?.length>1?priceLine(q.closes):''])),stockNote(d)]}},
 session:{group:'Market',about:'All stocks on one trading day, best first',eg:'session',tool:'trading_day',args(a){
  if(!a.length)return {}
  if(a.length===1&&/^\d{4}-\d{2}-\d{2}$/.test(a[0]))return {date:a[0]}
  throw new Hint('Write the day as YYYY-MM-DD.','session',...(sessionDays().at(-2)?['session '+sessionDays().at(-2)]:[]))
 },show:d=>[head('Trading day '+d.day,soft(plural(d.stocks.length,'stock')+', best first')),board(d.stocks),stockNote(d)]},
 mine:{group:'Funds',about:'Your funds',tool:'my_funds',args:a=>noArgs(a,'mine'),show:(d,t)=>d.funds.length?[fundTable(d.funds,t),soft('Click a fund to put its id in the command line.')]:[line('You have no funds yet. ',t.link('#build','Start one in Build'))]},
 brief:{group:'Funds',about:'Your funds since yesterday, limits that are close, what needs you',tool:'morning_brief',args:a=>noArgs(a,'brief'),show(d,t){
  for(const f of d.funds)seen.set(f.id,f.name)
  return [head('Morning brief',soft(d.market?.note||'')),line(d.summary),...d.attention.map(a=>el('div','tNo',a.name+' · '+a.why)),...(d.watchesReached||[]).map(w=>line(el('span','tBrass','Price reached. '),w.summary)),
   d.funds.length?table([['Fund'],['Value',1],['Since then',1],['Filled',1,1]],d.funds.map(f=>[t.chip('fund '+f.id,f.name),dollars(f.valueUsd),change(f.periodChangePct),f.trades??f.tradesAtLeast+'+'])):null,
   ...d.funds.flatMap(f=>f.closeToLimits.map(c=>soft(f.name+' · '+c.note))),soft('Quotes may be delayed.')]}},
 watches:{group:'Funds',about:'Prices your AI is watching for you',tool:'my_watches',args:a=>noArgs(a,'watches'),show:d=>d.watches.length?[table([['Stock'],['When'],['Status'],['Until',0,1]],d.watches.map(w=>[el('b','',w.symbol),w.when+' '+dollars(w.priceUsd),w.status==='reached'?el('span','tUp','Reached at '+dollars(w.reachedPriceUsd)):w.status,dayTime(w.until)])),soft(d.how)]:[line('No price watches yet. Ask your AI, for example: watch Tesla below $300.')]},
 fund:{group:'Funds',about:'One fund: cash, positions, rules, limits',eg:'',tool:'get_fund',args:oneFund('fund'),show(d,t){
  seen.set(d.id,d.name)
  return [head(d.name,el('span','tTag',d.status)),
   stats([['Value',dollars(d.valueUsd)],['Return',change(d.returnPct)],['Cash',dollars(d.cashUsd)],['Filled orders',d.filledOrders],['Wait for you',d.ordersWaiting],['Left today',d.ordersLeftToday],['AI may order',d.agentMayOrder.join(', ')||'Nothing']]),
   head('Positions'),d.positions.length?table([['Token'],['Amount',1],['Cost',1,1],['Value',1]],d.positions.map(p=>[el('b','',p.token),p.tokens.toFixed(4),dollars(p.costUsd),dollars(p.valueUsd)])):soft('No stocks yet. All in USDC.'),
   head('Rules'),el('ul','tRules',(d.config?.rules||[]).map(r=>el('li','',ruleText(r)))),
   head('Limits'),limitFacts(d.config?.limits||{}),
   el('div','tChips',t.chip('receipts '+d.id,'receipts'),t.chip('verify '+d.id,'verify'),t.link('#fund/'+d.id,'Open the fund page'))]}},
 receipts:{group:'Funds',about:'What a fund did and why',eg:'',tool:'fund_receipts',args:oneFund('receipts'),show:(d,t)=>d.receipts.length?[el('ol','tReceipts',d.receipts.map(r=>{
   const trade=r.kind==='trade',ask=r.kind==='order',no=/refus|block|skip|halt/.test(r.kind)
   return el('li',no?'no':'',el('div','tMeta',el('b','','#'+r.seq),el('span','',dayTime(r.at)),el('span','',r.by)),
    el('div','',trade?el('span',r.side==='buy'?'tUp':'tDown',r.side==='buy'?'Bought ':'Sold '):el('span',no?'tDown':'tBrass',no?'✕ '+r.kind:ask?'Order to sign ':r.kind==='manager'?'Change':'Decision'),trade?`${r.tokens.toFixed(4)} ${r.symbol}on at ${dollars(r.priceUsd)} · ${dollars(r.amountUsd)}`:ask?`${r.side} ${r.symbol}on · ${r.amount}`:''),
    el('div','tWhy',r.reason),el('code','tHash','hash '+r.hash))})),el('div','tChips',t.chip('verify '+d.fund,'verify'))]:[line('No receipts yet.')]},
 verify:{group:'Funds',about:'Check that no receipt was edited',eg:'',tool:'verify_receipts',args:oneFund('verify'),show:d=>[d.ok?line(el('span','tUp','✓ Chain intact'),' · '+plural(d.receipts,'receipt')+' recomputed, none edited'):el('div','tNo','✕ Chain broken at receipt #'+d.brokenAt)]},
 clear:{group:'Learn',about:'Empty the screen',local:true}
}
const sessionDays=()=>[...new Set(quotes.flatMap(q=>q.values.map(v=>v.date)))].sort()
// Without a server the same views run on the saved prices that ship with the page.
function savedAnswer(name,args){
 if(name==='quote')return {quotes:args.symbols.map(s=>{const q=quotes.find(x=>x.symbol===s),v=q?.values.at(-1);return v?{symbol:s,name:companies[s],priceUsd:v.price,dayPct:v.pct,asOf:q.time*1000,stale:true,closes:q.values.slice(-22).map(x=>[x.date,x.price])}:{symbol:s,error:'No saved price'}})}
 if(name==='session'){
  const day=args.date||sessionDays().at(-1),list=quotes.map(q=>[q.symbol,q.values.find(v=>v.date===day)]).filter(x=>x[1]).map(([symbol,v])=>({symbol,priceUsd:v.price,dayPct:v.pct})).sort((a,b)=>b.dayPct-a.dayPct)
  if(!list.length)throw new Hint('No saved prices for that day.','session')
  return {day,stocks:list,source:'Saved prices, not live',mayBeDelayed:false}
 }
 throw new Hint('This needs the Merovant server. Offline you can use the saved prices.','quote NVDA','session')
}
// Short objects stay on one line, so a request and the start of its answer fit on one screen.
function pretty(v,pad=''){
 const flat=JSON.stringify(v)
 if(v===null||typeof v!=='object'||flat.length+pad.length<76)return flat.replace(/("(?:[^"\\]|\\.)*")|([:,])/g,(m,text)=>text||m+' ')
 const deep=pad+'  ',list=Array.isArray(v),rows=list?v.map(x=>deep+pretty(x,deep)):Object.entries(v).map(([k,x])=>deep+JSON.stringify(k)+': '+pretty(x,deep))
 return (list?'[':'{')+'\n'+rows.join(',\n')+'\n'+pad+(list?']':'}')
}
function jsonView(value){
 const pre=el('pre','tJson'),text=typeof value==='string'?value:pretty(value)
 let at=0
 if(typeof value!=='string')for(const m of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)){
  if(m.index>at)pre.append(text.slice(at,m.index))
  const token=m[1]||m[0];pre.append(el('span',m[2]?'jKey':m[1]?'jText':'jNum',token));at=m.index+token.length
 }
 pre.append(text.slice(at))
 return pre
}
function callView({request,response,ms,bytes}){
 const tool=request.method==='tools/call',answer=tool&&response?.result?.content?.[0]?.text
 let body=response,note='Answer'
 if(answer!==undefined&&answer!==false){note='Answer, the text in result.content[0]';try{body=JSON.parse(answer)}catch{body=answer}}
 return el('div','tCall',el('div','tWire',el('b','','→'),' Your AI sends ',el('code','',request.method+(tool?' '+request.params.name:''))),jsonView(request),
  ...(response?[el('div','tWire',el('b','','←'),' '+note,el('span','tMs',ms+' ms · '+(bytes<1000?bytes+' B':(bytes/1000).toFixed(1)+' KB')))]:[el('div','tWire',el('b','','←'),request.id===undefined?' A notice, no answer expected':' No answer')]),response?jsonView(body):null)
}
let mode='read',serial=0
window.createTerminal=({compact=false}={})=>{
 const quit=new AbortController(),options=trace=>({signal:quit.signal,trace}),number=++serial
 let tools=null,dead=false,cursor=past.length,typed=''
 const lamp=el('span','tLamp'),state=el('span','tState','Connecting…')
 const readable=el('button','','Readable'),raw=el('button','','What your AI sees'),views=el('div','tViews',readable,raw)
 const log=el('div','tLog'),deck=el('div','tDeck'),input=el('input'),go=el('button','tGo','Run ↵'),hint=el('div','tHint'),form=el('form','tForm',el('span','tMark','❯'),input,go)
 const root=el('div','term'+(compact?' compact':''),el('div','tBar',el('div','tStatus',lamp,state),views),log,deck,form,hint)
 for(const b of [readable,raw])b.type='button'
 views.setAttribute('role','group');views.setAttribute('aria-label','How answers are shown')
 log.setAttribute('role','log');log.setAttribute('aria-label','Console output');log.tabIndex=0
 deck.setAttribute('role','group');deck.setAttribute('aria-label','Commands')
 Object.assign(input,{autocomplete:'off',spellcheck:false,maxLength:300,placeholder:'quote NVDA',id:'termLine'+number});input.setAttribute('autocapitalize','off');input.setAttribute('aria-label','Command')
 hint.setAttribute('aria-live','polite')
 const t={
  chip(command,label=command){const b=el('button','tChip',label);b.type='button';b.onclick=()=>run(command);return b},
  link(href,text){const a=el('a','tLink',text);a.href=href;if(!href.startsWith('#')){a.target='_blank';a.rel='noopener'}return a},
  fill(text){input.value=text;input.focus();input.setSelectionRange(text.length,text.length);resetHint()},
  commandFor(tool,args){
   const found=Object.entries(COMMANDS).find(([,c])=>c.tool===tool);if(!tool||!found||tools&&!tools.includes(tool))return null
   const extra=args?.fund||args?.symbols?.join(' ')||args?.date||''
   return extra?found[0]+' '+extra:found[1].eg===''?null:found[1].eg||found[0]
  }
 }
 function setMode(m){
  const first=[...log.children].findLast(e=>e.offsetTop<=log.scrollTop+20)
  mode=m;root.classList.toggle('raw',m==='raw')
  readable.setAttribute('aria-pressed',String(m==='read'));raw.setAttribute('aria-pressed',String(m==='raw'))
  if(m==='raw')for(const e of log.children)e.wire?.()
  if(first)log.scrollTop=first.offsetTop-14
 }
 readable.onclick=()=>setMode('read');raw.onclick=()=>setMode('raw')
 const status=(text,kind)=>{state.textContent=text;lamp.className='tLamp '+kind}
 function resetHint(){hint.replaceChildren(el('span','tKeysHint','Tab completes · ↑ earlier commands · Ctrl+L clears'))}
 // The wire view is built only when someone looks at it. A market answer alone is a thousand tokens.
 function entry(command){
  const calls=[],read=el('div','tRead',el('div','tSoft tWait','Asking the server…')),wire=el('div','tRaw'),box=el('div','tEntry',command?el('div','tCmd',el('span','','❯ '),command):null,read,wire)
  box.wire=()=>{if(!box.done||wire.childNodes.length)return;wire.append(...(calls.length?calls.map(callView):[soft(local?'Offline preview. No MCP call was made.':'This ran inside the console. No MCP call was made.')]))}
  log.append(box);while(log.children.length>50)log.firstChild.remove()
  const show=()=>{log.scrollTop=box.offsetTop-14};show()
  return {calls,finish(nodes,bad){if(dead)return;box.done=true;if(bad)box.classList.add('bad');read.replaceChildren(...nodes.filter(Boolean));if(mode==='raw')box.wire();show()}}
 }
 const failure=e=>e instanceof Hint?[el('div','tNo',e.message),e.fixes.length?el('div','tChips',el('span','tSoft','Try'),e.fixes.map(f=>t.chip(f))):null]
  :[el('div','tNo',e instanceof TypeError||e.name==='TimeoutError'?'No answer from the server. Check your connection and try again.':plainError(e.message))]
 async function listTools(trace){tools=(await rpc('tools/list',{},options(trace))).tools.map(x=>x.name);return tools}
 async function execute(text,calls){
  const [word,...args]=text.split(/\s+/),name=word.toLowerCase(),c=Object.hasOwn(COMMANDS,name)&&COMMANDS[name]
  if(!c){
   if(FUND_ID.test(name))throw new Hint('That is a fund id.','fund '+name)
   const byTool=Object.entries(COMMANDS).find(([,x])=>x.tool===name)
   if(byTool)throw new Hint(name+' is the tool your AI calls. Here the command is '+byTool[0]+'.',byTool[1].eg||byTool[0])
   if(Object.hasOwn(KEY_TOOLS,name))throw new Hint(name+' needs an agent key. This console only reads.','tools '+name)
   if(priority.includes(word.toUpperCase()))throw new Hint('Did you mean quote '+word.toUpperCase()+'?','quote '+word.toUpperCase())
   const near=closest(name,Object.keys(COMMANDS))
   throw new Hint(near?`No command “${word.slice(0,30)}”. Did you mean ${near}?`:`No command “${word.slice(0,30)}”.`,...(near?[COMMANDS[near].eg||near]:[]),...(near==='help'?[]:['help']))
  }
  if(c.list){
   if(local)throw new Hint('This needs the Merovant server.','help')
   if(name==='prompts'&&args.length){
    const which=args[0].toLowerCase(),all=(await rpc('prompts/list',{},options())).prompts,p=all.find(x=>x.name===which)
    if(!p){const near=closest(which,all.map(x=>x.name));throw new Hint('No prompt called '+args[0].slice(0,30)+'.',...(near?['prompts '+near]:[]),'prompts')}
    const field=p.arguments?.[0],value=args.slice(1).join(' ')
    if(field?.required&&!value){t.fill('prompts '+p.name+' ');throw new Hint(`${p.name} needs one more thing: ${field.description||field.name}. Add it after the name.`)}
    return c.show(null,t,args,await rpc('prompts/get',{name:p.name,arguments:field&&value?{[field.name]:value}:{}},options(calls)))
   }
   if(args.length>1)throw new Hint(name+' takes one name at a time.',name)
   return c.show(await rpc(c.list,{},options(calls)),t,args)
  }
  const values=c.args(args)
  if(c.local)return c.show(null,t)
  if(local)return c.show(savedAnswer(name,values),t)
  if(tools&&!tools.includes(c.tool)&&!(await listTools()).includes(c.tool)){
   if(KEY_TOOLS[c.tool]==='Read')return [line('Connect your wallet first, then your funds show here. New ones start in ',t.link('#build','Build'),'.')]
   throw new Hint('The server does not offer '+c.tool+' right now.','tools')
  }
  const result=await rpc('tools/call',{name:c.tool,arguments:values},options(calls)),body=result.content?.[0]?.text||''
  if(result.isError){let m=body;try{m=JSON.parse(body).error}catch{}throw Error(m)}
  return c.show(JSON.parse(body),t,args)
 }
 async function run(text,quiet){
  text=text.trim().replace(/\s+/g,' ');if(!text||dead)return
  if(!quiet){if(past.at(-1)!==text)past.push(text);if(past.length>100)past.shift();cursor=past.length;typed=''}
  resetHint()
  if(text.toLowerCase()==='clear'){log.replaceChildren();return}
  const e=entry(text)
  try{e.finish(await execute(text,e.calls));if(!local)online()}
  catch(x){if(dead)return;if(x instanceof TypeError)status('No connection','off');if(!(x instanceof Hint)&&!(x instanceof TypeError)&&!x.message)console.error(x);e.finish(failure(x),true)}
 }
 const online=()=>status('Connected · Read only','on')
 async function greet(first){
  if(local){
   status('Offline preview · Saved prices','off')
   if(!first)entry().finish([head('Merovant console'),line('This page is open without its server, so it shows saved prices only.'),el('div','tChips',['quote NVDA','session','help'].map(c=>t.chip(c)))])
   return first&&run(first,true)
  }
  const e=entry()
  try{
   const hello=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'merovant-web',version:'4.0'}},options(e.calls))
   await rpc('notifications/initialized',{},options())
   await listTools(e.calls);online()
   // A command that was asked for goes first. Only the full greeting reads the state of the market.
   let d=null
   if(!first&&tools.includes('start_here')){const r=await rpc('tools/call',{name:'start_here',arguments:{}},options(e.calls));if(!r.isError)d=JSON.parse(r.content[0].text)}
   const info=hello.serverInfo||{},market=d?.market&&(d.market.open?el('span','tUp','Open now'):el('span','','Closed'))
   if(first)e.finish([soft((info.title||info.name)+' '+info.version+' · '+plural(tools.length,'tool')+' · read only')])
   else e.finish([head(info.title||info.name||'Merovant',soft('version '+info.version)),line('This console speaks MCP, the protocol your AI uses. Ask here, and see exactly what it would see.'),
    facts([['Connection',d?.access?.connected?'You, read only':'Public data only'],market&&['US market',market,' · '+(d.market.note||d.market.tradingHours)],['Tools',tools.length+' available here. ',t.chip('tools','List them')],['Address',MCP_URL]]),
    el('div','tChips',el('span','tSoft','Start with'),['start','market','quote NVDA','help'].filter(c=>c!=='start'||d).map(c=>t.chip(c)))])
   if(first)await run(first,true)
  }catch(x){
   if(dead)return
   status(x instanceof TypeError?'No connection':'Not connected','off');e.finish([...failure(x),el('div','tChips',(()=>{const b=el('button','tChip','Try again');b.type='button';b.onclick=()=>{log.replaceChildren();status('Connecting…','');greet(first)};return b})())],true)
  }
 }
 function candidates(){
  const text=input.value,parts=text.trimStart().split(/\s+/),last=parts.at(-1),name=parts[0].toLowerCase()
  if(!text.trim())return null
  const pool=parts.length===1?Object.keys(COMMANDS):name==='quote'?priority:parts.length>2?[]:['fund','receipts','verify'].includes(name)?[...seen.keys()]:name==='session'?sessionDays().reverse():name==='tools'?tools||[]:name==='prompts'?['start','design_fund','review_fund','morning']:[]
  return {base:text.slice(0,text.length-last.length),last,list:pool.filter(x=>x.toLowerCase().startsWith(last.toLowerCase()))}
 }
 input.onkeydown=e=>{
  if(e.key==='Tab'&&!e.shiftKey&&!e.ctrlKey&&!e.altKey){
   // Tab works as in a shell while it can add something. After that it moves the focus on, as on any page.
   const c=candidates();if(!c||!c.list.length)return
   let common=c.list[0];for(const x of c.list)while(!x.toLowerCase().startsWith(common.toLowerCase()))common=common.slice(0,-1)
   const only=c.list.length===1,next=c.base+common+(only&&COMMANDS[common]&&!c.base&&(COMMANDS[common].eg!==undefined)?' ':'')
   if(next!==input.value){e.preventDefault();input.value=next;if(only){resetHint();return}}
   if(!only&&!hint.querySelector('button')){
    e.preventDefault()
    hint.replaceChildren(...c.list.slice(0,12).map(x=>{const b=el('button','tChip',seen.has(x)?seen.get(x)+' · '+x.slice(0,6)+'…':x);b.type='button';b.onclick=()=>t.fill(c.base+x+(c.base?'':' '));return b}),...(c.list.length>12?[el('span','tSoft','+'+(c.list.length-12)+' more')]:[]))
   }
  }else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
   if(!past.length)return
   e.preventDefault();if(cursor===past.length)typed=input.value
   cursor=Math.max(0,Math.min(past.length,cursor+(e.key==='ArrowUp'?-1:1)))
   input.value=cursor===past.length?typed:past[cursor];input.setSelectionRange(input.value.length,input.value.length)
  }else if(e.ctrlKey&&e.key.toLowerCase()==='l'){e.preventDefault();log.replaceChildren()}
 }
 input.oninput=()=>{if(hint.querySelector('button'))resetHint()}
 form.onsubmit=e=>{e.preventDefault();const v=input.value;input.value='';run(v)}
 for(const g of COMMAND_GROUPS)deck.append(el('div','',el('span','tGroup',g),el('div','',Object.entries(COMMANDS).filter(([n,c])=>c.group===g&&c.eg!==''&&n!=='clear').map(([n,c])=>{const b=t.chip(n==='quote'?c.eg:n,n);b.title=c.about;return b}))))
 resetHint();setMode(mode)
 return {root,run,greet,
  focus(){if(matchMedia('(pointer:fine)').matches)input.focus({preventScroll:true})},
  refresh(){if(!local&&!dead&&tools)listTools().catch(()=>{})},
  destroy(){if(dead)return;dead=true;quit.abort();root.remove()}}
}
let side=null
window.openTerminal=first=>{
 side?.destroy()
 modal('<h2>Console</h2><div id="sideTerm"></div><button class="linkish" onclick="panel.close();location.hash=\'mcp\'">Connect your own AI</button>',true)
 side=createTerminal({compact:true});$('sideTerm').append(side.root);side.greet(first);side.focus()
}
panel.addEventListener('close',()=>{if(panel.open)return;side?.destroy();side=null})
}
