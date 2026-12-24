// Plays an AI agent against a running server: checks a price, writes an order, then takes it back.
// Run: MCP_KEY=mrv_... node examples/agent.mjs   (MCP_URL defaults to this computer). The key needs the Orders permission.
// The order is written only if real orders are on (TOKEN_TRADING) and the wallet holds the USDC. Otherwise you see why not.
// The order is about real money, but it only waits for a signature. This script withdraws it at the end.
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
const {MCP_URL='http://127.0.0.1:48163/mcp',MCP_KEY}=process.env
if(!MCP_KEY){console.error('Set MCP_KEY to an agent key from the MCP page');process.exit(2)}
const c=new Client({name:'example-agent',version:'1'})
await c.connect(new StreamableHTTPClientTransport(new URL(MCP_URL),{requestInit:{headers:{authorization:'Bearer '+MCP_KEY}}}))
const use=async(name,args={})=>{const r=await c.callTool({name,arguments:args});console.log(name,r.content[0].text.slice(0,420),'\n');try{return r.isError?null:JSON.parse(r.content[0].text)}catch{return null}}
await use('my_access')
await use('token_quote',{symbol:'NVDA',side:'buy',amount:50})
const o=await use('propose_order',{symbol:'NVDA',side:'buy',amount:50,reason:'An example order. It will be withdrawn in a moment.',requestId:'example-'+Date.now()})
if(o?.id)await use('withdraw_order',{order:o.id,reason:'This was only an example.'})
await c.close()
