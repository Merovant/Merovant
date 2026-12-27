// MCP tools about MRVT, the project's own token. They read Robinhood Chain and do sums. None of them trades, and none names a wallet.
import {z} from 'zod'
export const MRVT_TITLES={mrvt_ledger:'MRVT in numbers',mrvt_activity:'Latest MRVT trades and burns',mrvt_curve:'The MRVT price curve',mrvt_sell_quote:'What selling MRVT returns',check_burn:'Check an MRVT burn',burn_preview:'What a burn would change'}
export const MRVT_LIVE=Object.keys(MRVT_TITLES)
const RISK='MRVT is a small token and can lose all its value. Nothing here is investment advice.'
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const p=(n,d=4)=>+n.toPrecision(d),whole=n=>Math.floor(n).toLocaleString('en-US')
export function mrvtTools({tool,coin,mayPool,site}){
 const official=()=>{if(!coin?.address)fail(409,'The token is not switched on here')}
 const book=()=>{official();const d=coin.ledger?.();if(!d?.ready)fail(503,'The trades are still being counted. Ask again in half a minute');return d}
 const age=d=>({countedTo:d.through,...(d.late?{late:'The chain has not answered for some minutes, so newer trades are missing'}:{})})
 tool('mrvt_ledger','MRVT, the project\'s own token, counted from the chain: how much is burned, how much sits in the pool and in wallets, holders, trades, volume and the share of the ten largest holders. Totals only, no wallet is named. Reads only.',{},async()=>{
  const d=book();let s=null
  try{s=await coin.state()}catch(e){if(!e.status)throw e}
  return {canTrade:false,summary:whole(d.burns.tokens)+' MRVT burned in '+d.burns.count+(d.burns.count===1?' burn':' burns')+', '+d.holders+' holders, '+d.trades+' trades worth '+p(d.volumeEth)+' ETH.',
   burned:{tokens:d.burns.tokens,pctOfSupply:d.shares.burnedPct,burns:d.burns.count},supplyPct:{pool:d.shares.poolPct,wallets:d.shares.walletsPct,burned:d.shares.burnedPct},
   holders:d.holders,topTenPct:d.topTenPct,trades:{all:d.trades,buys:d.buys,sells:d.sells,volumeEth:p(d.volumeEth)},last24Hours:{trades:d.day.trades,buys:d.day.buys,volumeEth:p(d.day.volumeEth)},
   price:s&&{priceEth:p(s.priceEth),timesOpening:p(s.multiple),marketCapEth:p(s.capEth),ethInPool:p(s.raised)},...age(d),site:site+'/#token',
   note:'A holder is an address with 1 MRVT or more, and one person can have several. The top ten leaves out the pool. '+RISK}
 })
 tool('mrvt_activity','The latest MRVT trades and burns with amount, time and transaction, newest first. No wallet is named. Reads only.',{kind:z.enum(['all','buy','sell','burn']).default('all'),limit:z.number().int().min(1).max(30).default(10)},async({kind,limit})=>{
  const d=book(),rows=(kind==='burn'?d.burns.latest:d.latest.filter(x=>kind==='all'||x.kind===kind)).slice(0,limit)
  return {canTrade:false,summary:rows.length?'The latest is a '+rows[0].kind+' of '+whole(rows[0].tokens)+' MRVT at '+rows[0].at+'.':'Nothing of this kind among the latest entries.',
   latest:rows.map(x=>({...x,tokens:p(x.tokens,6),...(x.eth===undefined?{}:{eth:p(x.eth)}),url:'https://robinhoodchain.blockscout.com/tx/'+x.tx})),...age(d),note:'Looks through the last 30 entries, or the last 10 burns. Past trades say nothing about the next price. '+RISK}
 })
 tool('mrvt_curve','The price of MRVT follows a fixed curve: the more of the supply is bought out of the pool, the higher it is, and it falls the same way when people sell. Give a share bought, or a multiple of the opening price, and get the price and the ETH the pool would hold. This is arithmetic, not a forecast. Reads only.',{boughtPct:z.number().min(0).max(99).optional().describe('Percent of the supply bought out of the pool'),timesOpening:z.number().min(1).max(10000).optional().describe('Price as a multiple of the opening price')},async({boughtPct,timesOpening})=>{
  official();if(boughtPct!==undefined&&timesOpening!==undefined)fail(400,'Give a share or a multiple, not both')
  const s=await coin.state(),at=m=>({timesOpening:p(m),boughtPct:p((1-1/Math.sqrt(m))*100),priceEth:p(s.openPriceEth*m),ethInPool:p(s.supply*s.openPriceEth*(Math.sqrt(m)-1))})
  const today=at(s.multiple),asked=boughtPct===undefined&&timesOpening===undefined?null:at(timesOpening??1/(1-boughtPct/100)**2)
  return {canTrade:false,now:today,...(asked?{asked,ethBetween:p(asked.ethInPool-today.ethInPool)}:{}),
   summary:asked?'With '+asked.boughtPct+'% of the supply bought, the price is '+asked.timesOpening+' times the opening price and the pool holds '+asked.ethInPool+' ETH. Now it is '+today.boughtPct+'% and '+today.ethInPool+' ETH.':'Now '+today.boughtPct+'% of the supply is bought, the price is '+today.timesOpening+' times the opening price and the pool holds '+today.ethInPool+' ETH.',
   note:'ethBetween is before the trading fees, and below zero it is ETH leaving the pool. The curve says what a price would take, not whether it will come. '+RISK}
 })
 tool('mrvt_sell_quote','What selling an amount of MRVT would return in ETH right now, after all fees, and how much of it the fees and the price move take. A quote, not a trade: selling happens on the site with the person\'s own wallet. Buying is not quoted here because it is closed in some places. Reads only.',{amount:z.string().trim().regex(/^\d{1,12}(\.\d{1,18})?$/,'A plain number, such as 250000').describe('How many MRVT')},async({amount})=>{
  official();if(!mayPool())fail(429,'Too many token quotes. Wait a minute')
  const q=await coin.quote({side:'sell',amount}),eth=Number(q.outText)
  return {canTrade:false,sells:amount+' MRVT',returnsEth:p(eth,6),lostPct:+q.lossPct.toFixed(2),at:q.at,summary:'Selling '+amount+' MRVT would return about '+p(eth)+' ETH. Fees and the price move take '+q.lossPct.toFixed(1)+'%.',
   note:'The network fee is not included, and the amount changes with every trade. '+RISK,site:site+'/#token'}
 })
 tool('check_burn','Check a transaction somebody calls an MRVT burn. Says whether it really destroyed official MRVT, how much and when. Sending tokens to another wallet is not a burn. Reads only.',{tx:z.string().trim().regex(/^0x[a-fA-F0-9]{64}$/,'The full transaction hash: 0x and 64 characters')},async({tx})=>{
  const d=book(),found=coin.burn(tx.toLowerCase()),sum=found.reduce((a,x)=>a+x.tokens,0)
  return {canTrade:false,tx,isBurn:!!found.length,...(found.length?{tokens:sum,at:found[0].at}:{}),summary:found.length?'Yes. This transaction burned '+whole(sum)+' MRVT for good.':'No burn of official MRVT in this transaction, as far as the chain is counted.',...age(d),url:'https://robinhoodchain.blockscout.com/tx/'+tx,
   note:'A burn sent in the last minute may not be counted yet.'}
 })
 tool('burn_preview','What burning an amount of MRVT would change: the total burned, its share of the supply, and the lights over the lake on the site, one for every 10,000. Arithmetic, nothing is sent. A burn cannot be undone and pays nothing back. Never suggest one.',{amount:z.number().min(1).max(1e9).describe('How many MRVT')},({amount})=>{
  const d=book(),supply=1e9,after=d.burns.tokens+amount
  if(after>supply)fail(400,'That is more than what is left of the supply')
  const pct=n=>+(n/supply*100).toPrecision(4),lights=n=>Math.floor(n/10000)
  return {canTrade:false,burns:amount,before:{tokens:d.burns.tokens,pctOfSupply:pct(d.burns.tokens),lights:lights(d.burns.tokens)},after:{tokens:after,pctOfSupply:pct(after),lights:lights(after)},
   summary:'Burning '+whole(amount)+' MRVT would bring the total to '+whole(after)+', '+pct(after)+'% of the supply, and light '+(lights(after)-lights(d.burns.tokens))+' more lights.',...age(d),site:site+'/#token',
   note:'The tokens would be gone for good, and the one who burns them gets nothing for it. A burn does not promise a higher price. '+RISK}
 })
}
