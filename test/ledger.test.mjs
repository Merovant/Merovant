// The ledger of the project's token: every event counted once, no wallet named, and the MCP tools that read it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {AbiCoder,parseEther,zeroPadValue} from 'ethers'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {createLedger,POOLS,TRANSFER,SWAP} from '../server/ledger.mjs'
import {createApp} from '../server.mjs'
import {browser,settle,BAD,harm} from './browser-help.mjs'
const TOKEN='0xc8a35799AC1d97de0cDbd4712E465d77707d21E6',HOOK='0xB496109611aAFb4F4B3792fff19F7bc80e5D65Cc',ZERO='0x'+'0'.repeat(40),DEAD='0x000000000000000000000000000000000000dEaD',ANNA='0x'+'a1'.repeat(20),BOB='0x'+'b2'.repeat(20)
const T0=Date.UTC(2026,11,27,5),POOL='0x'+'77'.repeat(32),c=AbiCoder.defaultAbiCoder(),hex=n=>'0x'+n.toString(16),hash=n=>'0x'+n.toString(16).padStart(64,'0'),quiet={log(){},warn(){},error(){}}
// One block a second. The launch is block 1000.
function world(){
 const logs=[],w={head:1600,down:false,asked:[],failOn:null};let n=0
 const time=b=>Math.floor(T0/1000)+b-1000
 w.move=(block,from,to,amount)=>logs.push({address:TOKEN,topics:[TRANSFER,zeroPadValue(from,32),zeroPadValue(to,32)],data:hex(parseEther(String(amount))),blockNumber:hex(block),logIndex:hex(++n),transactionHash:hash(n)})
 w.swap=(block,who,eth,tokens)=>logs.push({address:POOLS,topics:[SWAP,POOL,zeroPadValue(who,32)],data:c.encode(['int128','int128','uint160','uint128','int24','uint24'],[parseEther(String(eth)),parseEther(String(tokens)),1,1,0,0]),blockNumber:hex(block),logIndex:hex(++n),transactionHash:hash(n)})
 w.ask=async(_,{body})=>{if(w.down)throw Error('down');return Response.json(JSON.parse(body).map(({id,method,params})=>{
  w.asked.push(method);if(method===w.failOn)return {id,error:{message:'busy'}}
  if(method==='eth_getBlockByNumber'){const b=params[0]==='latest'?w.head:Number(params[0]);return {id,result:{number:hex(b),timestamp:hex(time(b))}}}
  const f=params[0];return {id,result:logs.filter(l=>l.address===f.address&&l.topics[0]===f.topics[0]&&(f.topics.length<2||l.topics[1]===f.topics[1])&&Number(l.blockNumber)>=Number(f.fromBlock)&&Number(l.blockNumber)<=Number(f.toBlock))}
 }))}
 w.clock=T0+600000
 w.book=createLedger({token:TOKEN,rpcs:['x'],launch:async()=>({supply:1000,pool:POOL,hook:HOOK,launchedAt:new Date(T0).toISOString()}),ask:w.ask,now:()=>w.clock,log:quiet})
 w.move(1000,ZERO,POOLS,1000);w.move(1010,POOLS,ANNA,200);w.swap(1010,BOB,-2,200);w.swap(1011,HOOK,-1,5);w.move(1100,ANNA,BOB,50);w.move(1200,ANNA,ZERO,30);w.move(1300,BOB,DEAD,10);w.move(1310,BOB,POOLS,20);w.swap(1310,ANNA,.15,-20)
 return w
}
test('trades, burns and holders, each event once',async()=>{
 const w=world();assert.deepEqual(w.book.view(),{ready:false});await w.book.refresh();let d=w.book.view()
 assert.deepEqual([d.trades,d.buys,d.sells],[2,1,1],'the fee swaps of the hook are not trades');assert.equal(+d.volumeEth.toFixed(9),2.15)
 assert.equal(d.burns.tokens,40);assert.equal(d.burns.count,2,'the zero and the dead address both count')
 assert.deepEqual(d.shares,{poolPct:82,walletsPct:14,burnedPct:4});assert.equal(d.holders,2);assert.equal(d.topTenPct,14)
 assert.deepEqual(d.latest.map(x=>x.kind),['sell','burn','burn','buy']);assert.equal(d.latest[3].at,'2026-12-27T05:00:10.000Z')
 w.head=1700;w.move(1650,BOB,ZERO,5);w.clock+=100000;await w.book.refresh();d=w.book.view();assert.equal(d.burns.tokens,45);assert.equal(d.trades,2)
 w.clock+=100000;w.head=1800;await w.book.refresh();assert.equal(w.book.view().burns.tokens,45)
})
test('no wallet address leaves the ledger',async()=>{const w=world();await w.book.refresh();const out=JSON.stringify(w.book.view()).toLowerCase();for(const a of [ANNA,BOB,HOOK,DEAD])assert.ok(!out.includes(a.slice(2).toLowerCase()))})
test('a silent chain keeps the last numbers, says they are old, and never counts twice',async()=>{
 const w=world();await w.book.refresh();w.down=true;w.clock+=20000;await w.book.refresh();assert.equal(w.book.view().trades,2)
 w.clock+=400000;assert.equal(w.book.view().late,true);await w.book.refresh();w.down=false;w.head=2100;w.clock+=20000;await w.book.refresh()
 const d=w.book.view();assert.equal(d.trades,2);assert.equal(d.burns.tokens,40);assert.equal(d.late,false)
 const z=world();z.failOn='eth_getLogs';await z.book.refresh();assert.equal(z.book.view().ready,false);z.failOn=null;z.clock+=20000;await z.book.refresh();assert.equal(z.book.view().burns.tokens,40)
})
test('many visitors make one look, and only after a pause',async()=>{const w=world();await Promise.all([w.book.refresh(),w.book.refresh()]);const n=w.asked.length;for(let i=0;i<50;i++)w.book.view();assert.equal(w.asked.length,n)})
test('the MRVT tools',async t=>{
 const w=world();await w.book.refresh();const no=async()=>{throw Error('unused')}
 const coin={address:TOKEN,ledger:()=>w.book.view(),burn:x=>w.book.burn(x),state:async()=>({supply:1e9,openPriceEth:1e-9,priceEth:4e-9,multiple:4,capEth:4,raised:1}),quote:async({side,amount})=>{assert.equal(side,'sell');return {outText:'0.5',lossPct:4.2,at:'now',amount}},holdings:no}
 const made=createApp({port:47791,file:':memory:',quotes:async()=>[],bars:async()=>[],wall:async()=>({stocks:[]}),swap:{quote:no,list:()=>({})},coin}),server=made.app.listen(47791,'127.0.0.1');await new Promise(r=>server.once('listening',r))
 const m=new Client({name:'t',version:'1'});await m.connect(new StreamableHTTPClientTransport(new URL(made.origin+'/mcp')));t.after(()=>{m.close();server.closeAllConnections();server.close();made.store.close()})
 const use=async(name,args={})=>{const r=await m.callTool({name,arguments:args});return r.isError?{bad:r.content[0].text}:JSON.parse(r.content[0].text)}
 const d=await use('mrvt_ledger');assert.equal(d.burned.tokens,40);assert.match(d.summary,/^40 MRVT burned in 2 burns, 2 holders, 2 trades/)
 assert.deepEqual((await use('mrvt_activity',{kind:'burn'})).latest.map(x=>x.tokens),[10,30]);assert.equal((await use('mrvt_activity',{kind:'buy'})).latest.length,1)
 const v=await use('mrvt_curve',{boughtPct:75});assert.equal(v.asked.timesOpening,16);assert.equal(v.asked.ethInPool,3);assert.equal(v.ethBetween,2);assert.equal(v.now.boughtPct,50)
 assert.equal((await use('mrvt_curve',{timesOpening:16})).asked.boughtPct,75);assert.ok((await use('mrvt_curve',{boughtPct:1,timesOpening:2})).bad)
 assert.equal((await use('mrvt_sell_quote',{amount:'1000'})).returnsEth,.5);for(const amount of ['1e9','-1','','0x1'])assert.ok((await use('mrvt_sell_quote',{amount})).bad,amount)
 const burn=w.book.view().burns.latest[0].tx,buy=w.book.view().latest.find(x=>x.kind==='buy').tx
 assert.equal((await use('check_burn',{tx:burn})).isBurn,true);assert.equal((await use('check_burn',{tx:buy})).isBurn,false);assert.ok((await use('check_burn',{tx:'0x12'})).bad)
 const r=await(await fetch(made.origin+'/api/v1/coin/ledger')).json();assert.equal(r.burns.tokens,40)
})
test('the lake: one light for each part burned, and hostile answers stay text',async()=>{
 const b=browser();b.run('hearthDraw=()=>{}')
 for(const [burned,unit,lights] of [[0,10000,0],[1e6,10000,100],[2600000,10000,260],[2700000,1e5,27],[5e8,1e7,50]]){b.run(`hearthLights(${burned})`);assert.deepEqual(JSON.parse(b.run('JSON.stringify([hearth.unit,hearth.lights.length])')),[unit,lights],String(burned))}
 const row={kind:BAD,tokens:BAD,eth:BAD,at:BAD,tx:BAD};b.window.D=JSON.stringify({ready:true,through:BAD,holders:1,topTenPct:1,shares:{poolPct:90,walletsPct:9,burnedPct:1},trades:1,buys:1,sells:0,volumeEth:1,day:{volumeEth:1},burns:{count:1,tokens:1e6},latest:[row,{...row,kind:'buy',tx:hash(1)}]})
 b.run('hearthShow(JSON.parse(D))');await settle();assert.deepEqual(harm(b.writes),[]);b.stop()
})
test('the page has every part the lake script writes to',()=>{const read=f=>readFileSync(new URL('../public/'+f,import.meta.url),'utf8'),html=read('index.html');for(const [,id] of read('hearth.js').matchAll(/\$\('(\w+)'\)/g))assert.ok(html.includes(`id="${id}"`),id)})
