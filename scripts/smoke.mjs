// Checks a running server from outside: market tools, wallet sign-in with a throwaway key, watchlist, logout.
// Run: npm start, then npm run smoke in a second terminal.
import {Wallet} from 'ethers'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import assert from 'node:assert/strict'
const origin='http://127.0.0.1:'+(process.env.PORT||48163)
const c=new Client({name:'test',version:'1'})
await c.connect(new StreamableHTTPClientTransport(new URL(origin+'/mcp')))
const use=async(name,args={})=>{const r=await c.callTool({name,arguments:args});assert.ok(!r.isError,name);return JSON.parse(r.content[0].text)}
const tools=(await c.listTools()).tools.map(t=>t.name)
assert.ok(!tools.includes('propose_order'),'no key, no orders')
assert.equal((await use('trading_day')).stocks.length,40)
console.log('market',(await use('get_quotes',{symbols:['NVDA']})).quotes[0])
console.log('tools without a key',tools.length)
await c.close()
const w=Wallet.createRandom(), address=w.address
let cookie=''
const post=(path,body={})=>fetch(origin+'/api/'+path,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)})
assert.equal((await post('toggle',{symbol:'NVDA'})).status,401)
const asked=await post('challenge',{address,chain:1}),{nonce,message}=await asked.json()
cookie=asked.headers.get('set-cookie').split(';')[0]
const signature=await w.signMessage(message)
const r=await post('verify',{nonce,signature})
assert.equal((await r.json()).address,address)
cookie=r.headers.get('set-cookie').split(';')[0]
assert.equal((await post('verify',{nonce,signature})).status,401)
assert.deepEqual((await (await post('toggle',{symbol:'NVDA'})).json()).list,['NVDA'])
await post('logout')
assert.equal((await post('toggle',{symbol:'NVDA'})).status,401)
console.log('Sign-in, reused signature refused, watchlist, logout ok')
