// MCP 5.0: the study and build tools. The sums by hand, then the tools through a real MCP client.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createApp} from '../server.mjs'
import {SYMBOLS,templates} from '../server/config.mjs'
import {TOKENS} from '../server/tokens.mjs'
import {STOCKS} from '../server/wall.mjs'
import {statsOf,correlation,deepestFall,shared,sessions} from '../server/lab.mjs'
const OPEN=Date.UTC(2026,11,24,15),day=i=>'2026-12-'+String(i+1).padStart(2,'0')
const series=p=>p.map((price,i)=>({date:day(i),price,pct:0}))
const UP=[100,102,101,104,103,107,106,110,108,112],DOWN=UP.map(v=>1e4/v)
test('the sums: change, falls, links and shared days',()=>{
 const s=statsOf(series([100,110,99,121]))
 assert.equal(s.changePct,21);assert.equal(s.deepestFallPct,-10);assert.deepEqual(s.worstDay,{date:'2026-12-03',pct:-10});assert.equal(s.bestDay.date,'2026-12-04');assert.equal(s.upDays,2);assert.equal(statsOf(series([5])),null)
 assert.equal(deepestFall([1,2,3]),0);assert.equal(deepestFall([4,2,3,1]),-75)
 assert.ok(Math.abs(correlation([1,2,3],[2,4,6])-1)<1e-12);assert.ok(Math.abs(correlation([1,2,3],[3,2,1])+1)<1e-12);assert.equal(correlation([1,1],[1,2]),null)
 assert.deepEqual(shared([series([1,2,3]),series([4,5,6]).slice(1)]),{dates:['2026-12-02','2026-12-03'],prices:[[2,3],[5,6]]})
})
test('trading days skip weekends and holidays and mark short days',()=>{
 const s=sessions(Date.UTC(2026,11,23,15),4)
 assert.deepEqual(s.days.map(d=>[d.date,d.closes]),[['2026-12-23','16:00'],['2026-12-24','13:00'],['2026-12-28','16:00'],['2026-12-29','16:00']]);assert.equal(s.days[1].shortDay,true);assert.deepEqual(s.holidays,['2026-12-25'])
 assert.equal(sessions(Date.UTC(2026,11,24,3),1).days[0].date,'2026-12-23','late evening in New York is still the same day there')
})
function quote({symbol,side,amount}){
 const n=Number(amount),buy=side==='buy',off=symbol==='BAC'?300:1,p=100*(1+(buy?off:-off)/100),got=buy?n/p:n*p
 return {symbol,side,token:symbol+'on',address:TOKENS[symbol],pay:{amount:n,unit:buy?'USDC':symbol+'on'},get:{amount:got,unit:buy?symbol+'on':'USDC',exact:String(BigInt(Math.round(got*1e6))*(buy?10n**12n:1n))},fair:symbol==='IBM'?null:{priceUsd:100,old:false},pool:{priceUsd:p,venues:[]},lossPct:off,verdict:off>5?'stop':'ok',note:'n',at:'a',expires:'b'}
}
async function boot(t,port){
 const quotes=async()=>SYMBOLS.map(symbol=>({symbol,cached:false,time:OPEN/1000-60,values:series(symbol==='KO'?DOWN:UP)}))
 const wall=async()=>({asof:OPEN/1000,indexes:[],summary:null,stocks:SYMBOLS.map((symbol,i)=>({symbol,...STOCKS[symbol],price:1,pct:1,week:2,month:i,yearPos:50}))})
 const made=createApp({port,file:':memory:',quotes,bars:async()=>[],wall,swap:{quote:async q=>quote(q),list:()=>({tokens:[]})},now:()=>OPEN}),server=made.app.listen(port,'127.0.0.1')
 await new Promise(r=>server.once('listening',r))
 const c=new Client({name:'test',version:'1'});await c.connect(new StreamableHTTPClientTransport(new URL(made.origin+'/mcp')))
 t.after(()=>{c.close();server.closeAllConnections();server.close();made.store.close()})
 return {c,use:async(name,args={})=>{const r=await c.callTool({name,arguments:args});let data;try{data=JSON.parse(r.content[0].text)}catch{data=r.content[0].text}return {bad:!!r.isError,data}}}
}
test('29 tools without a key, all of them only read',async t=>{
 const s=await boot(t,47781),{tools}=await s.c.listTools()
 assert.equal(tools.length,29);assert.ok(tools.every(x=>x.annotations.readOnlyHint&&x.title&&x.title!==x.name));assert.equal(new Set(tools.map(x=>x.title)).size,29)
})
test('stocks, sectors and mixes',async t=>{
 const s=await boot(t,47782)
 assert.equal((await s.use('stock_stats',{symbols:['NVDA','KO']})).data.stocks[0].changePct,12)
 const m=(await s.use('moves_together',{symbols:['NVDA','AMD','KO']})).data;assert.deepEqual(m.pairs[0],{pair:['NVDA','AMD'],alike:1});assert.ok(m.pairs[2].alike<-.99)
 assert.equal((await s.use('moves_together',{symbols:['NVDA','NVDAon']})).bad,true,'one stock under two names is not a pair')
 assert.equal((await s.use('sector_view')).data.sectors.length,6);assert.equal((await s.use('sector_view',{sector:'Health'})).data.stocks.length,4)
 const b=(await s.use('check_basket',{mix:{NVDA:50,AMD:25}})).data;assert.equal(b.changePct,9);assert.equal(b.usdcPct,25);assert.deepEqual(b.largestSector,{name:'Technology',pct:75})
 for(const mix of [{NVDA:80,AMD:30},{},{MS:50}])assert.equal((await s.use('check_basket',{mix})).bad,true,JSON.stringify(mix))
})
test('a mix of tokens: the total counts only when every part has a price',async t=>{
 const s=await boot(t,47783),r=(await s.use('basket_quote',{mix:{NVDA:50,BAC:50},totalUsdc:200})).data
 assert.equal(r.spendUsdc,200);assert.equal(r.worthUsd,124.01);assert.equal(r.lossUsd,75.99);assert.match(r.summary,/Far from fair: BAC/)
 const blind=(await s.use('basket_quote',{mix:{NVDA:50,IBM:50}})).data;assert.equal(blind.worthUsd,null);assert.match(blind.summary,/no total/)
 assert.equal((await s.use('basket_quote',{mix:{NVDA:50}})).bad,true)
})
test('a limit never gives away more than the person said',async t=>{
 const s=await boot(t,47784),ask=async(side,givePct)=>(await s.use('suggest_limit',{symbol:'NVDA',side,amount:1,givePct})).data
 let r=await ask('buy',.5);assert.equal(r.limitPriceUsd,100.5);assert.equal(r.wouldFillNow,false)
 r=await ask('buy',1);assert.equal(r.limitPriceUsd,101);assert.equal(r.wouldFillNow,true)
 assert.equal((await ask('buy',.333)).limitPriceUsd,100.33);r=await ask('sell',.333);assert.equal(r.limitPriceUsd,99.67);assert.equal(r.wouldFillNow,false)
 const none=await s.use('suggest_limit',{symbol:'IBM',side:'buy',amount:1});assert.equal(none.bad,true);assert.match(none.data.error,/no fair price/)
})
test('rules are checked and nothing is created',async t=>{
 const s=await boot(t,47785)
 for(const x of templates){const r=(await s.use('check_rules',{rules:x.config.rules,limits:x.config.limits})).data;assert.equal(r.valid,true,x.id)}
 const r=(await s.use('check_rules',{rules:[{kind:'rebalance',targets:{NVDA:90},driftPp:5}]})).data;assert.equal(r.valid,false);assert.match(r.problems[0].problem,/maximum weight/);assert.equal(r.problems[0].where,'rules.0')
 assert.equal((await s.use('check_rules',{rules:[{kind:'steal'}],limits:{x:1}})).data.valid,false)
})
test('the twelve lines: right amounts, and nothing that could be signed as it is',async t=>{
 const s=await boot(t,47786),buy=(await s.use('preview_order',{symbol:'NVDA',amount:101,slippagePct:1})).data,at=(d,f)=>d.lines.find(l=>l.field===f).value
 assert.equal(buy.lines.length,12);assert.equal(at(buy,'sellAmount'),'101000000');assert.equal(at(buy,'buyAmount'),'990000000000000000');assert.equal(at(buy,'receiver'),null);assert.equal(at(buy,'validTo'),null)
 const sell=(await s.use('preview_order',{symbol:'NVDA',side:'sell',amount:.5})).data;assert.equal(at(sell,'sellAmount'),'500000000000000000');assert.equal(at(sell,'buyAmount'),'49252500')
 const c=(await s.use('token_contract',{symbol:'NVDA'})).data;assert.equal(c.address.toLowerCase(),TOKENS.NVDA);assert.equal((await s.use('token_contract',{symbol:'MS'})).bad,true)
 const none=(await s.use('tradable_now')).data;assert.equal(none.measured,0);assert.match(none.summary,/No fresh measurements/)
})
