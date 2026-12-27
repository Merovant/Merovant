// The project's token: what the server reads, who may buy, and that the page builds exactly the transactions we think it does.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Interface,AbiCoder,ZeroAddress,getAddress,keccak256} from 'ethers'
import {createCoin,coinAccess,curveAt,FACTORY,QUOTER,STATE_VIEW,UNIVERSAL_ROUTER,PERMIT2} from '../server/coin.mjs'
import {createApp} from '../server.mjs'
import {llms} from '../server/llms.mjs'
import {browser,settle,BAD,harm} from './browser-help.mjs'
const TOKEN='0x1b8D6e68ae13D06f5c81E2Be3E25ef28EC1b1132',HOOK='0xB496109611aAFb4F4B3792fff19F7bc80e5D65Cc',OWNER='0x00000000000000000000000000000000C0FFEE01'
const quiet={log(){},warn(){},error(){}},c=AbiCoder.defaultAbiCoder(),near=(a,b,e=1e-6)=>assert.ok(Math.abs(a/b-1)<e,a+' is not near '+b)
const sel=s=>new Interface(['function '+s]).fragments[0].selector
const LAUNCH='tuple(address,address,address,address,address,uint256,uint24,int24,uint16,bool,uint8,uint256,uint256,uint256,bool)'
// A small Robinhood Chain: the answers of the contracts by address and selector.
function chain({exists=true,pair=ZeroAddress,registered=true,price=1.6892350099495285e-9*4,total=9n*10n**26n,out=5n*10n**23n,depth=null}={}){
 const e18=10n**18n,answers={
  [FACTORY+sel('getLaunchedToken(address)')]:()=>c.encode([LAUNCH],[[TOKEN,ZeroAddress,OWNER,OWNER,pair,0,0,200,100,false,2,0,0,1798320000,exists]]),
  [FACTORY+sel('hookOf(address)')]:()=>c.encode(['address'],[HOOK]),
  [FACTORY+sel('getLaunchConfig(uint256)')]:()=>c.encode(['tuple(uint256,uint24,int24,int24,bool)'],[[10n**27n,0,200,-202000,true]]),
  [TOKEN+sel('name()')]:()=>c.encode(['string'],['Merovant']),[TOKEN+sel('symbol()')]:()=>c.encode(['string'],['MERO']),[TOKEN+sel('decimals()')]:()=>c.encode(['uint8'],[18]),
  [TOKEN+sel('totalSupply()')]:()=>c.encode(['uint256'],[total]),
  [TOKEN+sel('balanceOf(address)')]:data=>c.encode(['uint256'],[data.toLowerCase().endsWith('dead')?10n**25n:7n*e18]),
  [TOKEN+sel('allowance(address,address)')]:()=>c.encode(['uint256'],[3]),
  [PERMIT2+sel('allowance(address,address,address)')]:()=>c.encode(['uint160','uint48','uint48'],[4,5,0]),
  [HOOK+sel('launches(bytes32)')]:()=>c.encode(['bool','bool','address','address','address','address','uint16','uint16','uint16','uint16','uint16','bool','uint64'],[registered,false,TOKEN,ZeroAddress,OWNER,OWNER,100,3000,0,100,300,false,0]),
  [HOOK+sel('currentSnipeTaxBps(bytes32,bool)')]:()=>c.encode(['uint256'],[0]),
  [STATE_VIEW+sel('getSlot0(bytes32)')]:()=>c.encode(['uint160','int24','uint24','uint24'],[BigInt(Math.sqrt(1/price)*2**96),0,0,0]),
  [STATE_VIEW+sel('getLiquidity(bytes32)')]:()=>c.encode(['uint128'],[depth??41100304256121642060962n]),
  [QUOTER+sel('quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes))')]:()=>out===null?null:c.encode(['uint256','uint256'],[out,1])
 },low=Object.fromEntries(Object.entries(answers).map(([k,v])=>[k.toLowerCase(),v])),seen=[]
 const ask=async(_,{body})=>new Response(JSON.stringify(JSON.parse(body).map(({id,params:[{to,data}]})=>{
  seen.push(to+data.slice(0,10));const f=low[(to+data.slice(0,10)).toLowerCase()],result=f?.(data)
  return result?{id,result}:{id,error:{code:3,message:'execution reverted'}}
 })))
 return {ask,seen}
}
const coinOf=(more,extra={})=>createCoin({address:TOKEN,log:quiet,...extra,ask:chain(more).ask})

test('the curve follows x*y=k from the opening price, the figures of the Pons docs',()=>{
 const open=1.6892350099495285e-9,at=m=>curveAt({supply:1e9,open,price:open*m})
 assert.deepEqual(at(1),{multiple:1,sold:0,raised:0});near(at(2).sold,292.9e6,1e-3);near(at(2).raised,.7,1e-3);near(at(10).raised,3.653,1e-3);near(at(100).sold,9e8);assert.equal(at(.5).sold,0)
})
test('state: price, bought, burned (destroyed and sent to the dead address) and fees',async()=>{
 const s=await coinOf().state()
 assert.equal(s.symbol,'MERO');near(s.multiple,4);near(s.sold,5e8);near(s.raised,1.6892350099);near(s.burned,1.1e8);near(s.capEth,s.priceEth*8.9e8);assert.equal(s.feeBps+s.taxBps,200)
 assert.equal(s.key.hooks,HOOK)
})
test('a lower opening price is taken from the locked position',async()=>near((await coinOf({depth:20550152128060821030481n}).state()).openPriceEth,1.6892350099495285e-9/4,1e-3))
test('a token of another launchpad, another pair or an unregistered pool is refused',async()=>{
 await assert.rejects(coinOf({exists:false}).state(),/not a Pons v3 token/)
 await assert.rejects(coinOf({pair:OWNER}).state(),/not priced in ETH/)
 await assert.rejects(coinOf({registered:false}).state(),/not the one we expect/)
 assert.throws(()=>createCoin({address:'0x12'}),/COIN_ADDRESS/)
})
test('many visitors share one reading, and the last one survives a silent chain',async()=>{
 let t=1e12;const net=chain();let down=false
 const coin=createCoin({address:TOKEN,log:quiet,now:()=>t,ask:(...a)=>down?Promise.reject(Error('down')):net.ask(...a)})
 await Promise.all([coin.state(),coin.state(),coin.state()]);const n=net.seen.length;await coin.state();assert.equal(net.seen.length,n)
 down=true;t+=10000;assert.equal((await coin.state()).late,true)
 t+=400000;await assert.rejects(coin.state(),/did not answer/)
})
test('quotes: good, impossible and badly written amounts',async()=>{
 const q=await coinOf().quote({side:'sell',amount:'1000'});assert.equal(q.in,String(1000n*10n**18n));assert.equal(q.out,String(5n*10n**23n))
 await assert.rejects(coinOf({out:null}).quote({side:'buy',amount:'1'}),e=>e.status===409)
 for(const amount of ['','0','-1','1e3','0x10','1,5',{},'1.'+'1'.repeat(19)])await assert.rejects(coinOf().quote({side:'buy',amount}),e=>e.status===400)
 await assert.rejects(coinOf().quote({side:'burn',amount:'1'}),e=>e.status===400)
})
test('buying is closed where the Pons terms close it, and when the country is unknown',()=>{
 for(const x of ['LT','IT','DE','GB','RU',null,'XX','T1'])assert.equal(coinAccess(x,true).buy,false,x)
 for(const x of ['JP','BR','US'])assert.equal(coinAccess(x,true).buy,true,x)
 assert.equal(coinAccess(null,false).buy,true)
})
test('routes: off without an address, a closed country may sell but not buy, balances need a session',async t=>{
 const start=async(coin,port)=>{const site='https://coin.test',{app,store}=createApp({port,file:':memory:',publicOrigin:site,coin,log:quiet}),server=await new Promise(r=>{const s=app.listen(port,'127.0.0.1',()=>r(s))});t.after(()=>{server.closeAllConnections();server.close();store.close()})
  const {request}=await import('node:http')
  return (path,{country,body}={})=>new Promise((ok,no)=>{const r=request({port,path,method:body?'POST':'GET',headers:{host:'coin.test',origin:site,'content-type':'application/json',...(country?{'cf-ipcountry':country}:{})}},async res=>{let x='';for await(const d of res)x+=d;ok({status:res.statusCode,...JSON.parse(x)})});r.on('error',no);r.end(body&&JSON.stringify(body))})}
 const off=await start(createCoin(),49461),on=await start(coinOf(),49462)
 assert.equal((await off('/api/v1/coin')).live,false);assert.equal((await off('/api/v1/coin/quote',{country:'JP',body:{side:'buy',amount:'1'}})).status,409)
 assert.equal((await on('/api/v1/coin',{country:'IT'})).access.buy,false)
 assert.equal((await on('/api/v1/coin/quote',{country:'IT',body:{side:'buy',amount:'1'}})).status,403)
 assert.equal((await on('/api/v1/coin/quote',{country:'IT',body:{side:'sell',amount:'1'}})).status,200)
 assert.equal((await on('/api/v1/coin/quote',{country:'JP',body:{side:'buy',amount:'1'}})).status,200)
 assert.equal((await on('/api/v1/coin/wallet')).status,401)
})
test('the page builds the same transactions as ethers',async()=>{
 const b=browser(),key={currency0:ZeroAddress,currency1:TOKEN,fee:0,tickSpacing:200,hooks:HOOK},K='tuple(address,address,uint24,int24,address)'
 const erc=new Interface(['function approve(address,uint256)','function burn(uint256)']),permit=new Interface(['function approve(address,address,uint160,uint48)']),router=new Interface(['function execute(bytes,bytes[],uint256)'])
 b.window.K=JSON.stringify(key)
 assert.equal(b.run(`coinData.approve(COIN_PERMIT2,123n)`),erc.encodeFunctionData('approve',[PERMIT2,123]))
 assert.equal(b.run(`coinData.burn(5n*10n**18n)`),erc.encodeFunctionData('burn',[5n*10n**18n]))
 assert.equal(b.run(`coinData.permit('${TOKEN}',77n,1800000000)`),permit.encodeFunctionData('approve',[TOKEN,UNIVERSAL_ROUTER,77,1800000000]))
 for(const buy of [true,false]){
  const [pay,take]=buy?[ZeroAddress,TOKEN]:[TOKEN,ZeroAddress]
  const input=c.encode(['bytes','bytes[]'],['0x060c0f',[c.encode([`tuple(${K},bool,uint128,uint128,bytes)`],[[Object.values(key),buy,10n**16n,999,'0x']]),c.encode(['address','uint256'],[pay,10n**16n]),c.encode(['address','uint256'],[take,999])]])
  assert.equal(b.run(`coinData.swap(JSON.parse(K),${buy},10n**16n,999n,1800000000)`),router.encodeFunctionData('execute',['0x10',[input],1800000000]))
 }
 assert.throws(()=>b.run('word(-1n)'))
 b.stop()
})
test('hostile names and errors from the server stay text',async()=>{
 const state={...await coinOf().state(),name:BAD,symbol:BAD,address:BAD,access:{buy:false,why:BAD}},b=browser({answers:{'/api/v1/coin':state,'/api/v1/coin/quote':new Response(JSON.stringify({error:BAD}),{status:409})}})
 await b.run('loadCoin()');b.run(`coin.side='sell';$('coinAmount').value='1';user={address:'${OWNER}',list:[]};drawTicket()`);await settle();await b.run('reviewCoin()');await settle()
 assert.ok(b.writes.some(w=>w.includes('pwn')));assert.deepEqual(harm(b.writes),[]);b.stop()
})
// People are asked to compare the address with the site, and assistants read it without scripts.
test('the page, its script and llms.txt name the same official contract',()=>{
 const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8'),html=read('public/index.html'),official=/COIN_MRVT='(0x[0-9a-fA-F]{40})'/.exec(read('public/coin.js'))[1]
 assert.equal(getAddress(official),official)
 const block=html.slice(html.indexOf('<section id="token">')).split('</section>')[0]
 assert.deepEqual([...new Set(block.match(/0x[0-9a-fA-F]{40}/g))],[official]);assert.match(block,/Official contract on Robinhood Chain/);assert.doesNotMatch(html,/not live yet/i)
 assert.deepEqual(llms('https://merovant.sbs').match(/0x[0-9a-fA-F]{40}/g),[official])
})
