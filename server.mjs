import express from 'express'
import {createWall} from './server/wall.mjs'
import {getAddress,verifyMessage} from 'ethers'
import {createSwap} from './server/swap.mjs'
import {createDesk,access,traders} from './server/desk.mjs'
import {createBackups} from './server/backup.mjs'
import {randomBytes} from 'node:crypto'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {dirname,join} from 'node:path'
import {markets} from './markets.mjs'
import {candleData} from './candles.mjs'
import {patient} from './server/feed.mjs'
import {openStore,Conflict} from './server/store.mjs'
import {createRunner} from './server/runner.mjs'
import {fundsApi,bucket,poolShare,ipKey} from './server/api.mjs'
import {TOKENS} from './server/tokens.mjs'
import {digest} from './server/config.mjs'
import {mcpHandler} from './server/mcp.mjs'
import {createChat,chatSettings} from './server/chat.mjs'
import {createRadar} from './server/radar.mjs'
import {createCoin,coinAccess} from './server/coin.mjs'
import {createWatches} from './server/watches.mjs'
import {llms} from './server/llms.mjs'
import {SKILL,SKILL_ZIP} from './server/skill.mjs'
const here=f=>fileURLToPath(new URL(f,import.meta.url))
// Address of a running ngrok tunnel to this port, or null. ngrok reports it on this computer only.
async function tunnel(port){
 try{
  const r=await fetch('http://127.0.0.1:4040/api/tunnels',{signal:AbortSignal.timeout(400)})
  const t=(await r.json()).tunnels.find(t=>t.public_url.startsWith('https://')&&t.config.addr.endsWith(':'+port))
  return t?t.public_url+'/mcp':null
 }catch{return null}
}
// The page loads nothing from other sites, so the browser is told to refuse everything else.
// Script files come from this server only. Inline handlers in the markup are the one exception, inline <script> stays blocked.
const CSP=["default-src 'none'","script-src 'self'","script-src-attr 'unsafe-inline'","style-src 'self' 'unsafe-inline'","img-src 'self' data:","font-src 'self'","media-src 'self'","connect-src 'self'","form-action 'self'","base-uri 'none'","frame-ancestors 'none'"].join('; ')
// Dependencies are arguments so that tests can supply their own clock, prices and database.
export function createApp({port=48163,file=here('./data/merovant.db'),quotes=patient(markets),bars=candleData,wall=createWall(),swap=createSwap(),coin=createCoin(),only=null,chat:settings={},now=Date.now,log=console,publicOrigin='',maxPending=10_000}={}){
// publicOrigin is the site's own https address when it runs on a server behind the shared proxy.
const app=express(),origin=publicOrigin||'http://127.0.0.1:'+port,host=URL.parse(origin)?.host,hosted=!!publicOrigin
if(hosted&&(URL.parse(origin)?.origin!==origin||!origin.startsWith('https://')))throw Error('PUBLIC_ORIGIN must look like https://example.com')
app.disable('x-powered-by')
// The proxy replaces X-Forwarded-For with the one real visitor address.
if(hosted)app.set('trust proxy',1)
const store=openStore(file),desk=createDesk({store,swap,only,now,log}),runner=createRunner({store,quotes,swap,trades:desk.trades,now,log}),radar=createRadar({swap,now,log}),watches=createWatches({store,now,log})
// ok: this process can read its database. rules and backup: the once-a-minute and once-a-day work is on time.
const pulse={beat:now(),backup:null}
app.get('/healthz',(_,res)=>{
 let ok=false
 try{ok=store.alive()}catch(e){log.error('health',e.message)}
 res.set('Cache-Control','no-store').status(ok?200:503).json({ok,rules:now()-pulse.beat<300000?'on time':'late',...(pulse.backup?{backup:pulse.backup()?'on time':'late'}:{})})
})
app.use((req,res,next)=>{
 res.set({'Content-Security-Policy':CSP,'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()'})
 if(hosted)res.set('Strict-Transport-Security','max-age=15552000')
 // Any other host name came through a tunnel. It reaches MCP with a key and nothing else: no site, no cookies, no key page.
 if(req.headers.host!==host){
  if(req.method!=='POST'||req.path!=='/mcp')return res.sendStatus(404)
  req.outside=true
  return next()
 }
 // The fonts are open to all: a card inside an AI client has no address of its own and asks for them from outside.
 if(req.headers.origin&&req.headers.origin!==origin&&!(req.method==='GET'&&/^\/[\w-]+\.woff2$/.test(req.path))){
  // An AI client may send its own Origin. It gets MCP with a key, never the visitor's cookie session.
  if(!hosted||req.method!=='POST'||req.path!=='/mcp')return res.sendStatus(403)
  req.outside=true
 }
 res.set('X-Frame-Options','DENY')
 next()
})
app.get('/skill/merovant/SKILL.md',(_,res)=>res.set('Cache-Control','no-cache').type('text/plain').send(SKILL))
app.get('/skill/merovant.zip',(_,res)=>res.set('Cache-Control','no-cache').attachment('merovant.zip').send(SKILL_ZIP))
app.use(express.json({limit:'32kb'}),express.static(here('./public'),{setHeaders:(res,file)=>{res.set('Cache-Control',/\.(webp|png|svg|woff2)$/.test(file)?'public, max-age=604800':'no-cache');if(file.endsWith('.woff2'))res.set('Access-Control-Allow-Origin','*')}}))
app.get('/api/markets',async(req,res)=>res.set('Cache-Control','no-store').json(await quotes()))
app.get('/api/v1/wall',async(req,res)=>{
 const data=await wall()
 res.set('Cache-Control','no-store').status(data.stocks.length?200:503).json(data)
})
app.get('/api/bars/:symbol',async(req,res)=>{
 try{res.json(await bars(req.params.symbol))}catch{res.sendStatus(503)}
})
const cookieOf=req=>req.headers.cookie?.match(/(?:^|; )vesper=([a-f0-9]+)/)?.[1]
// Only wallets sign in. A session without an address is left over from an older version and counts for nothing.
const identify=req=>{const s=store.session(cookieOf(req),now());return s?.address?s:undefined}
const share=poolShare(now),mcp=mcpHandler({store,quotes,wall,swap,coin,desk,radar,watches,runner,identify,site:origin,share,now,log})
app.post('/mcp',mcp)
// A person who opens the address in a browser gets the page that explains it. A client that asks for a stream learns there is none.
app.all('/mcp',(req,res)=>['GET','HEAD'].includes(req.method)&&/text\/html/.test(req.headers.accept||'')?res.redirect(302,'/#mcp'):res.set('Allow','POST').sendStatus(405))
app.get('/api/v1/mcp/pulse',(_,res)=>res.set('Cache-Control','no-store').json(mcp.pulse()))
app.get('/llms.txt',(_,res)=>res.set('Cache-Control','no-cache').type('text/plain').send(llms(origin)))
const random=()=>randomBytes(24).toString('hex'),pending=new Map(),challenges=bucket(30,60000,now),proofs=bucket(30,60000,now)
// A second cookie ties a sign-in text to the browser that asked for it. A text signed for somebody else's browser is worth nothing there.
const askOf=req=>req.headers.cookie?.match(/(?:^|; )merovant_ask=([a-f0-9]{48})(?:;|$)/)?.[1]
const askCookie={httpOnly:true,sameSite:'strict',secure:hosted,path:'/api'}
function signIn(res,{address}){
 const life=7*86400000,owner=address.toLowerCase()
 res.cookie('vesper',store.login(owner,address,now()+life),{httpOnly:true,sameSite:'strict',secure:hosted,maxAge:life})
 return {owner,address}
}
// The chat takes an agent key from a terminal, which sends no Origin, or the wallet session of this site.
const chat=createChat({...settings,store,build:mcp.build,identify,now,log})
app.get('/api/v1/chat',chat.status)
app.post('/api/v1/chat',(req,res,next)=>req.headers.authorization===undefined&&req.headers.origin!==origin?res.sendStatus(403):next(),chat.talk)
app.use(['/api'],(req,res,next)=>req.method==='POST'&&(req.headers.origin!==origin||!req.is('json')||!req.body)?res.sendStatus(403):next())
// Tokenized stocks. Quotes are open to everyone.
const quotesPerMinute=bucket(30,60000,now)
const mayQuote=ip=>share(ip)&&quotesPerMinute(ip)
// Cloudflare names the visitor's country. Without the proxy there is none.
const countryOf=req=>hosted?req.headers['cf-ipcountry']||null:null
app.get('/api/v1/tokens',(req,res)=>res.set('Cache-Control','no-store').json({...swap.list(),trading:desk.trades(identify(req)?.address?.toLowerCase()),access:access(countryOf(req),hosted)}))
// The last measurement of every token, from memory. Costs the exchanges nothing.
app.get('/api/v1/tokens/radar',(req,res)=>res.set('Cache-Control','no-store').json(radar.view({limit:Object.keys(TOKENS).length})))
app.post('/api/v1/tokens/quote',async(req,res)=>{
 res.set('Cache-Control','no-store')
 const {symbol,side,amount}=req.body
 if(!mayQuote(ipKey(req.ip)))return res.status(429).json({error:'Too many requests. Wait a minute'})
 try{
  res.json(await swap.quote({symbol,side,amount}))
 }catch(e){sorry(res,e)}
})
// The project's own token on Robinhood Chain. Reading is open to everyone, the transaction is built in the page and signed in the wallet.
const coinLooks=bucket(60,60000,now)
app.get('/api/v1/coin',async(req,res)=>{
 res.set('Cache-Control','no-store')
 if(!coinLooks(ipKey(req.ip)))return res.status(429).json({error:'Too many requests. Wait a minute'})
 try{res.json({...await coin.state(),access:coinAccess(countryOf(req),hosted)})}catch(e){sorry(res,e)}
})
// Trades, burns and holders, counted from the events of the chain. Totals only, no wallet is named.
app.get('/api/v1/coin/ledger',(req,res)=>{
 res.set('Cache-Control','no-store')
 if(!coinLooks(ipKey(req.ip)))return res.status(429).json({error:'Too many requests. Wait a minute'})
 res.json(coin.ledger())
})
app.post('/api/v1/coin/quote',async(req,res)=>{
 res.set('Cache-Control','no-store')
 const {side,amount}=req.body,gate=coinAccess(countryOf(req),hosted)
 if(side==='buy'&&!gate.buy)return res.status(403).json({error:gate.why})
 if(!mayQuote(ipKey(req.ip)))return res.status(429).json({error:'Too many requests. Wait a minute'})
 try{res.json(await coin.quote({side,amount}))}catch(e){sorry(res,e)}
})
function sorry(res,e){
 const status=e instanceof Conflict?409:e.status||500
 if(status===500)log.error(e)
 res.status(status).json({error:status===500?'Something went wrong on the server':e.message})
}
// Real orders: always the wallet of the session, never an address from the request.
const deskPace=bucket(20,60000,now),deskLooks=bucket(60,60000,now)
const wallet=(run,pace)=>async(req,res)=>{
 res.set('Cache-Control','no-store')
 const address=identify(req)?.address?.toLowerCase()
 if(!address)return res.status(401).json({error:'Connect your wallet first'})
 if(!pace(address))return res.status(429).json({error:'Too many requests. Wait a minute'})
 try{res.json(await run(address,req.body||{},req))}catch(e){sorry(res,e)}
}
app.get('/api/v1/coin/wallet',wallet(address=>coin.holdings(address),deskLooks))
app.get('/api/v1/desk',wallet(address=>({trading:desk.trades(address),orders:desk.list(address)}),deskLooks))
app.get('/api/v1/desk/holdings',wallet(address=>desk.holdings(address),deskPace))
app.get('/api/v1/desk/orders/:id',wallet((address,_,req)=>desk.update(address,req.params.id),deskLooks))
app.post('/api/v1/desk/prepare',wallet((address,{id,symbol,side,amount,limitPriceUsd,days,accepted,slippage,eligible,expert},req)=>desk.prepare({address,id,symbol,side,amount,limitPriceUsd,days,accepted,slippage,eligible,expert,country:countryOf(req),hosted}),deskPace))
app.post('/api/v1/desk/sign',wallet((address,{id,signature})=>desk.submit({address,id,signature}),deskPace))
app.post('/api/v1/desk/decline',wallet((address,{id})=>desk.decline(address,id),deskPace))
app.post('/api/v1/desk/cancel',wallet((address,{id,signature})=>signature===undefined?desk.cancelText(address,id):desk.cancel(address,id,signature),deskLooks))
app.use('/api/v1',fundsApi({store,desk,publicUrl:hosted?async()=>origin+'/mcp':()=>tunnel(port),runner,identify,now}))
app.post('/api/:action',(req,res)=>{
 res.set('Cache-Control','no-store')
 const {action}=req.params,{chain,signature,symbol}=req.body
 let who=identify(req)
 try{
 if(action==='challenge'){
 if(!challenges(ipKey(req.ip)))return res.sendStatus(429)
 const address=getAddress(req.body.address),nonce=random(),until=now()+300000
 if(!Number.isSafeInteger(chain)||chain<1)return res.sendStatus(400)
 const message=[host+' wants you to sign in with your Ethereum account:',address,'','Sign in to Merovant to see your orders, funds and watchlist. This is not an order and allows no spending.','','URI: '+origin,'Version: 1','Chain ID: '+chain,'Nonce: '+nonce,'Issued At: '+new Date(now()).toISOString(),'Expiration Time: '+new Date(until).toISOString()].join('\n')
 // Two tabs may sign in at once: the second one keeps the cookie of the first.
 const ask=askOf(req)||random()
 res.cookie('merovant_ask',ask,{...askCookie,maxAge:300000})
 if(pending.size>=maxPending)pending.delete(pending.keys().next().value)
 pending.set(nonce,{message,address,until,ask:digest(ask)})
 return res.json({nonce,message})
 }
 if(action==='verify'){
 if(!proofs(ipKey(req.ip)))return res.sendStatus(429)
 const item=pending.get(req.body.nonce)
 // A wrong browser is turned away before the nonce is used up, so it cannot spoil the sign-in of the right one.
 if(!item||item.ask!==digest(askOf(req)||''))return res.sendStatus(401)
 pending.delete(req.body.nonce)
 if(item.until<=now()||verifyMessage(item.message,signature)!==item.address)return res.sendStatus(401)
 store.logout(cookieOf(req))
 who=signIn(res,{address:item.address})
 // The cookie goes too, unless another tab is still waiting for its signature.
 if(![...pending.values()].some(p=>p.ask===item.ask&&p.until>now()))res.clearCookie('merovant_ask',askCookie)
 }
 if(action==='logout'){store.logout(cookieOf(req));res.clearCookie('vesper');who=null}
 if(action==='toggle'){
 if(!who)return res.sendStatus(401)
 if(typeof symbol!=='string'||!Object.hasOwn(TOKENS,symbol))return res.sendStatus(400)
 store.toggle(who.owner,symbol)
 }
 if(!['session','verify','logout','toggle'].includes(action))return res.sendStatus(404)
 res.json({address:who?.address,list:who?store.watchlist(who.owner).filter(s=>Object.hasOwn(TOKENS,s)):[]})
 }catch{res.sendStatus(400)}
})
// Broken JSON, an oversized body or a bad address: a short answer, never a stack trace.
app.use((e,req,res,next)=>{
 if(res.headersSent)return next(e)
 const status=e.status>=400&&e.status<500?e.status:500
 if(status===500)log.error(e)
 res.status(status).json({error:status===500?'Something went wrong on the server':'The request could not be read'})
})
// It runs on a timer, where an uncaught error (a full disk, a locked file) would end the process.
const sweep=()=>{for(const [k,v] of pending)if(v.until<=now())pending.delete(k);try{store.sweep(now())}catch(e){log.error('sweep',e.message)};watches.sweep();chat.sweep()}
// Once a minute: one token for the radar, and the price watches when there is something to look at.
const look=async()=>{radar.tick();try{if(watches.due())watches.check(await quotes())}catch(e){log.error('look',e.message)}}
return {app,store,runner,desk,radar,watches,sweep,look,origin,pulse}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const port=Number(process.env.PORT?.trim()||48163)
 if(!Number.isInteger(port)||port<1||port>65535){console.error('PORT must be a number from 1 to 65535');process.exit(1)}
 const file=process.env.DB_FILE||here('./data/merovant.db')
 const rpcs=(process.env.ETH_RPC||'').split(',').map(s=>s.trim()).filter(Boolean)
 const {on,only,wrong}=traders(process.env.TOKEN_TRADING),swap=createSwap({trading:on,kyberKey:process.env.KYBER_KEY||'',...(rpcs.length?{rpcs}:{})})
 // The contract address of the project's token. Empty until the launch: the page then shows the curve with its buttons off.
 const coin=createCoin({address:process.env.COIN_ADDRESS?.trim()||'',...(process.env.COIN_RPC?.trim()?{rpcs:process.env.COIN_RPC.split(',').map(s=>s.trim()).filter(Boolean)}:{})})
 const talk=chatSettings()
 coin.warm()
 const {app,store,runner,desk,sweep,look,origin,pulse}=createApp({port,file,publicOrigin:process.env.PUBLIC_ORIGIN,swap,coin,only,chat:talk})
 swap.warm()
 const backups=createBackups({store,dir:join(dirname(file),'backups')})
 pulse.backup=backups.fresh
 // The runner looks at every active fund. The pulse moves only when it finished without an error.
 const tick=async()=>{const r=await runner.tick();if(r&&!r.error)pulse.beat=Date.now()}
 const server=app.listen(port,process.env.HOST||'127.0.0.1',e=>{
  if(e){console.error(e.code==='EADDRINUSE'?'Port '+port+' is busy. Stop the other server or set PORT.':e);process.exit(1)}
  console.log(origin);console.log('Real orders: '+(wrong?'off, TOKEN_TRADING could not be read':!on?'off':only?'only for '+only.size+(only.size===1?' wallet':' wallets'):'on for everyone'));console.log('Chat: '+(talk.apiKey?talk.model+', up to $'+talk.dailyUsd+' a day':'off, no ANTHROPIC_API_KEY'));console.log('Token: '+(coin.live?'on':'off, no COIN_ADDRESS'));tick();backups.run()
 })
 const timers=[setInterval(tick,60000),setInterval(sweep,60000),setInterval(look,60000),setInterval(()=>desk.sweep().catch(e=>console.error('orders',e.message)),60000),setInterval(backups.run,3600000)]
 for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{timers.forEach(clearInterval);server.close(()=>{store.close();process.exit()});server.closeAllConnections()})
}
