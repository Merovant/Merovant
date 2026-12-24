// Real orders for tokenized stocks. An order is written here by a person or by their AI agent, and becomes real only with the person's own signature.
// No key, no deposit and no unlimited allowance: the tokens stay in the wallet until CoW Protocol settles the signed order.
import {getAddress,formatUnits,parseUnits} from 'ethers'
import {randomBytes} from 'node:crypto'
import {USDC,RELAYER,TOKENS,CHAIN} from './tokens.mjs'
import {makeOrder,uidOf,orderToSign,cancelToSign,orderSignedBy,cancelSignedBy,approval} from './cow.mjs'
import {STOP} from './swap.mjs'
import {Conflict} from './store.mjs'
export const SLIP={min:10,max:300,usual:50} // basis points
const MARKET_LIFE=1200,OFFER_LIFE=600000,LOST_AFTER=600000,LOST_LOOKS=3600000,IDEA_LIFE=86400000,MAX_IDEAS=5,MAX_OPEN=20
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}

// ---- Who may trade. Ondo's own list, https://docs.ondo.finance/ondo-stocks/eligibility, read on 23 December 2026.
const CLOSED=new Set('AF BY CA CU KP IR LY MM RU SO SS SD SY VE US PR GU VI AS MP UM CH'.split(' ')) // Switzerland: companies only
const EXPERTS=new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IS IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE GB BR HK MY SG'.split(' '))
// country: two letters from the network edge, or null on a computer at home.
export function access(country,hosted){
 if(!hosted&&!country)return {rule:'attest'}
 if(!/^[A-Z]{2}$/.test(country||'')||country==='XX')return {rule:'closed',why:'We cannot tell which country you are in, so real orders are off for this visit'}
 if(CLOSED.has(country))return {rule:'closed',country,why:'The issuer of these tokens does not allow them in your country'}
 return {rule:EXPERTS.has(country)?'expert':'attest',country}
}

// TOKEN_TRADING: empty or 0 is off, 1 is everyone, wallet addresses separated by commas are those wallets only.
// Anything else, one mistyped address included, leaves real orders off: a typo must not open them, and must not stop the site.
export function traders(setting=''){
 const text=setting.trim()
 if(text===''||text==='0')return {on:false,only:null}
 if(text==='1')return {on:true,only:null}
 try{return {on:true,only:new Set(text.split(',').map(a=>{if(!/^\s*0x/i.test(a))throw Error();return getAddress(a.trim()).toLowerCase()}))}}
 catch{return {on:false,only:null,wrong:true}}
}

// only: a set of wallets in small letters, or null when the switch is on for everyone.
export function createDesk({store,swap,only=null,now=Date.now,log=console}){
 const who=address=>getAddress(address).toLowerCase()
 const trades=owner=>swap.trading&&(!only||only.has(owner))
 const closedWhy=owner=>trades(owner)?null:swap.trading?'Real orders are not open to this wallet yet':'Real orders are switched off on this server'
 const mustTrade=owner=>{const why=closedWhy(owner);if(why)fail(403,why)}
 const preparing=new Set() // wallets with a prepare under way
 const legs=o=>({sell:o.side==='buy'?USDC:TOKENS[o.symbol],buy:o.side==='buy'?TOKENS[o.symbol]:USDC,inDec:o.side==='buy'?6:18,outDec:o.side==='buy'?18:6})
 const view=r=>{
  const o=r.body.order,l=legs(r)
  return {id:r.id,by:r.agent,reason:r.reason,symbol:r.symbol,token:r.symbol+'on',side:r.side,amount:r.amount,unit:r.side==='buy'?'USDC':r.symbol+'on',limitPriceUsd:r.lim,days:r.days,status:r.status,created:r.created,updated:r.updated,
   ...(o&&r.status!=='proposed'?{atLeast:Number(formatUnits(o.buyAmount,l.outDec)),until:o.validTo*1000}:{}),
   ...(r.body.bought?{sold:Number(formatUnits(r.body.sold,l.inDec)),bought:Number(formatUnits(r.body.bought,l.outDec))}:{}),
   ...(r.fund?{fund:r.fund,fundName:store.fundName(r.fund),...(r.exit?{exit:true}:{})}:{}),...(r.body.tx?{tx:r.body.tx}:{}),...(r.uid?{uid:r.uid}:{}),...(r.body.cancelIdea?{cancelIdea:r.body.cancelIdea}:{}),...(r.body.why?{why:r.body.why}:{}),...(r.body.lost?{lost:true}:{})}
 }
 const get=(owner,id)=>{const r=typeof id==='string'&&store.order(id);if(!r||r.owner!==owner)fail(404,'Order not found');return r}
 // Shape and size, the same for people and agents.
 function shape({symbol,side,amount,limitPriceUsd=null,days=null}){
  swap.parse({symbol,side,amount})
  if(limitPriceUsd===null){if(days!==null)fail(400,'Only a limit order has a number of days')}
  else if(typeof limitPriceUsd!=='number'||!(limitPriceUsd>0)||limitPriceUsd>1e6||![1,7,30].includes(days))fail(400,'A limit order needs a price and 1, 7 or 30 days')
  const lim=limitPriceUsd===null?null:+limitPriceUsd.toFixed(2)
  if(lim===0)fail(400,'The limit must be at least one cent')
  return {symbol,side,amount,lim,days}
 }
 // What other open orders of this wallet already promised from the same token.
 const promised=(owner,token,except)=>store.orders(owner).filter(r=>r.id!==except&&['sending','open'].includes(r.status)&&r.body.order.sellToken.toLowerCase()===token.toLowerCase()).reduce((n,r)=>n+BigInt(r.body.order.sellAmount),0n)
 function enough(o,l,held,others,amount){
  const short=n=>+Number(formatUnits(n,l.inDec)).toFixed(4)
  if(held<others+amount)fail(409,`This wallet holds ${short(held)} ${o.side==='buy'?'USDC':o.symbol+'on'}`+(others?`, and ${short(others)} of it is promised to open orders`:', less than the amount'))
 }
 function limitOut(o,l){
  const price=parseUnits(o.lim.toFixed(2),6),amount=parseUnits(o.amount,l.inDec)
  return o.side==='buy'?amount*10n**18n/price:amount*price/10n**18n
 }
 const farLimit=(o,fairUsd)=>{
  const worse=(o.side==='buy'?o.lim/fairUsd-1:1-o.lim/fairUsd)*100
  if(worse>STOP)fail(409,`This limit is ${worse.toFixed(1)}% worse than the fair price of $${fairUsd.toFixed(2)}. Check the number`)
 }
 // Settled, cancelled or expired: CoW Protocol is asked, never guessed.
 async function refresh(r){
  // CoW had no record of a lost order, but it may only have been slow to show it. So it is asked for one more hour. What CoW refused is final.
  const lost=r.status==='failed'&&!!r.body.lost&&now()-r.updated<LOST_LOOKS
  if(r.status==='filled'&&!r.body.tx){const tx=await swap.cow.txOf(r.uid);return tx?store.moveOrder(r.id,'filled','filled',{...r.body,tx},now()):r}
  if(!lost&&!['sending','open'].includes(r.status))return r
  const seen=await swap.cow.look(r.uid)
  if(!seen){
   if(r.status==='sending'&&now()-r.updated>LOST_AFTER)return store.moveOrder(r.id,'sending','failed',{...r.body,lost:true,why:'CoW Protocol has no record of this order. Look at your wallet before you place it again'},now())
   // An hour past its end nothing can fill it any more, known or not.
   if(r.status==='open'&&now()>r.body.order.validTo*1000+3600000)return store.moveOrder(r.id,'open','expired',r.body,now())
   return r
  }
  const body={...r.body}
  if(lost){delete body.lost;delete body.why}
  if(seen.status==='fulfilled')return store.moveOrder(r.id,r.status,'filled',{...body,sold:seen.sold,bought:seen.bought,tx:await swap.cow.txOf(r.uid)},now())
  if(seen.status==='cancelled'||seen.status==='expired')return store.moveOrder(r.id,r.status,seen.status,body,now())
  return r.status==='open'?r:store.moveOrder(r.id,r.status,'open',body,now())
 }
 // Two looks at one order at once: the slower one gets what the faster one wrote down.
 const latest=r=>refresh(r).catch(e=>{if(e instanceof Conflict)return store.order(r.id);throw e})
 const roomForOne=owner=>{if(store.orders(owner).filter(r=>['sending','open'].includes(r.status)).length>=MAX_OPEN)fail(409,'You already have '+MAX_OPEN+' open orders. Cancel one first')}
 // The signed text of a draft that may still be sent.
 function draft(owner,id){
  const r=get(owner,id)
  if(!['proposed','prepared'].includes(r.status)||!r.body.order)fail(409,'This order was already decided')
  if(now()-r.body.at>OFFER_LIFE)fail(409,'This price is older than ten minutes. Start again')
  return r
 }
 async function prepare({address,id,accepted,slippage=SLIP.usual,eligible,expert,country=null,hosted=false,...input}){
  mustTrade(who(address))
  const gate=access(country,hosted)
  if(gate.rule==='closed')fail(451,gate.why)
  if(eligible!==true||gate.rule==='expert'&&expert!==true)fail(400,'Confirm that you may hold this token')
  const owner=who(address),old=id===undefined?null:get(owner,id)
  if(old&&!['proposed','prepared'].includes(old.status))fail(409,'This order was already decided')
  const o=old||shape(input),l=legs(o),p=swap.parse(o)
  if(!Number.isInteger(slippage)||slippage<SLIP.min||slippage>SLIP.max)fail(400,'Slippage goes from 0.1% to 3%')
  roomForOne(owner)
  const [{signed,fairUsd,view:quote},{held,allowed}]=await Promise.all([swap.offer(p,owner),swap.allowance(l.sell,owner)])
  if(fairUsd===null)fail(409,quote.note)
  let least
  if(o.lim===null){
   if(!signed)fail(503,'No solver offers a price right now. Try again in a moment')
   if(quote.verdict==='stop')fail(409,quote.note)
   if(!/^\d{1,40}$/.test(accepted||''))fail(400,'Send the quote you accepted')
   // The person's own number sets the floor, so a worse price cannot slip in.
   least=BigInt(accepted)*BigInt(10000-slippage)/10000n
   if(least<=0n||BigInt(signed.buyAmount)<least)fail(409,'The price moved below your minimum. Look at the new quote first')
  }else{
   farLimit(o,fairUsd)
   least=limitOut(o,l)
  }
  const others=promised(owner,l.sell,old?.id),need=others+BigInt(p.amountIn)
  enough(o,l,held,others,BigInt(p.amountIn))
  const order=makeOrder({sellToken:getAddress(l.sell),buyToken:getAddress(l.buy),sellAmount:p.amountIn,buyAmount:least,validTo:Math.floor(now()/1000)+(o.days?o.days*86400:MARKET_LIFE),receiver:getAddress(owner)})
  // Two equal orders in one second would share a number, so the later one lives a second longer.
  while(store.uidKnown(uidOf(order,owner)))order.validTo++
  const body={order,quoteId:o.lim===null?signed.id:null,at:now()}
  const row=old?store.moveOrder(old.id,old.status,old.status,body,now()):store.addOrder({owner,agent:null,reason:null,...o,status:'prepared',body},now())
  return {id:row.id,chain:CHAIN,quote,atLeast:Number(formatUnits(least,l.outDec)),until:order.validTo*1000,
   // Exactly what the open orders and this one need, never an unlimited allowance.
   approve:allowed<need?{from:owner,to:l.sell,data:approval(need),value:'0x0'}:null,spender:RELAYER,sign:orderToSign(order)}
 }
 return {
  trades,closedWhy,
  // Before a fund opens: the wallet really holds its cash, next to what the other funds of the owner count on.
  // Gives back the same check to run right before the fund is stored, because another one may have opened in between.
  async canFund(owner,cents){
   if(!/^0x[a-f0-9]{40}$/.test(owner))fail(403,'A fund works with a wallet. Connect one first')
   mustTrade(owner)
   const {held}=await swap.allowance(USDC,owner),have=Number(held/10000n),say=c=>'$'+(c/100).toFixed(2)
   const fits=()=>{
    const taken=store.owned(owner).filter(f=>f.status!=='closed').reduce((n,f)=>n+Math.max(0,f.state.cash),0)
    if(have<taken+cents)fail(409,'This wallet holds '+say(have)+' in USDC'+(taken?', and '+say(taken)+' of it belongs to your other funds':'')+'. Choose a smaller budget or add USDC')
   }
   fits()
   return fits
  },
  // Before an agent writes an order down: could the person sign it at all? The wallet has to hold the amount, and the price has to be sane.
  // Signing checks all of this again. So a service that does not answer right now does not stop the agent.
  async check({owner,priced=true,...input}){
   mustTrade(owner)
   const o=shape(input),l=legs(o),p=swap.parse(o),quiet=e=>{if(e.status!==404&&(!e.status||e.status>=429))return null;throw e}
   const [wallet,fair,quote]=await Promise.all([swap.allowance(l.sell,owner).catch(quiet),o.lim===null?null:swap.fair(o.symbol).catch(quiet),o.lim===null&&priced?swap.quote({symbol:o.symbol,side:o.side,amount:o.amount}).catch(quiet):null])
   if(wallet)enough(o,l,wallet.held,promised(owner,l.sell),BigInt(p.amountIn))
   if(fair)farLimit(o,fair.price)
   if(quote?.verdict==='stop')fail(409,quote.note)
  },
  // An agent writes an idea down. It asks for nothing and moves nothing.
  propose({owner,agent,reason,...input},done){
   mustTrade(owner)
   if(!/^0x[a-f0-9]{40}$/.test(owner))fail(403,'Real orders need a wallet. The owner has to sign in with one on the site')
   const o=shape(input)
   if(store.orders(owner).filter(r=>r.status==='proposed'&&!r.fund&&now()-r.created<IDEA_LIFE).length>=MAX_IDEAS)fail(409,MAX_IDEAS+' orders already wait for the owner. Let them decide first')
   return view(store.addOrder({owner,agent,reason,...o,status:'proposed',body:{}},now(),r=>done?.(view(r))))
  },
  list(owner){return store.orders(owner).filter(r=>r.status!=='prepared').map(view)},
  one:(owner,id)=>view(get(owner,id)),
  async update(owner,id){return view(await latest(get(owner,id)))},
  // Step one of signing: a fresh price, every check, then the exact text the wallet will show.
  // One at a time per wallet: each asks for a price ahead of everyone else.
  async prepare(input){
   const owner=who(input.address)
   if(preparing.has(owner))fail(429,'We are still checking your last order. Try again in a few seconds')
   preparing.add(owner)
   try{return await prepare(input)}finally{preparing.delete(owner)}
  },
  // Step two: the signature must belong to the wallet of this session and to the order written above.
  async submit({address,id,signature}){
   mustTrade(who(address))
   const owner=who(address),first=draft(owner,id),{order,quoteId}=first.body,token=legs(first).sell
   if(typeof signature!=='string'||!orderSignedBy(order,signature,owner))fail(400,'The signature does not match this order')
   const uid=uidOf(order,owner),{held}=await swap.allowance(token,owner)
   // From here to 'sending' nothing waits, so of two orders over the same tokens the second one sees the first.
   const r=draft(owner,id)
   if(uidOf(r.body.order,owner)!==uid)fail(409,'This order was changed in another tab. Reload and look again')
   if(store.uidKnown(uid))fail(409,'The same order was placed a moment ago. Look at your open orders first')
   roomForOne(owner)
   enough(r,legs(r),held,promised(owner,token,id),BigInt(order.sellAmount))
   // Written down before it is sent: if the answer gets lost, the order is looked up, not sent twice.
   store.moveOrder(r.id,r.status,'sending',r.body,now(),uid)
   try{await swap.cow.send(order,signature,owner,quoteId)}
   catch(e){
    if(![502,503].includes(e.status)){store.moveOrder(r.id,'sending','failed',{...r.body,why:e.message},now());throw e}
    log.warn('order',r.id,e.message);return view(store.order(r.id))
   }
   // The sweep may have seen the order at CoW before the answer came back.
   const row=store.order(r.id)
   return view(row.status==='sending'?store.moveOrder(r.id,'sending','open',r.body,now()):row)
  },
  // The owner drops an order that was never signed.
  decline(owner,id){const r=get(owner,id);if(!['proposed','prepared'].includes(r.status))fail(409,'This order was already decided');return view(store.moveOrder(r.id,r.status,'declined',r.body,now()))},
  // An agent takes its own idea back, or asks the owner to cancel an open order. It cannot cancel one itself.
  withdraw(owner,id,agent,why){
   const r=get(owner,id)
   if(r.status==='proposed'){if(!r.agent)fail(403,'This order was not written by an agent');return view(store.moveOrder(r.id,'proposed','declined',{...r.body,why:'Withdrawn by '+agent+'. '+why},now()))}
   if(r.status!=='open')fail(409,'This order is not open')
   return view(store.moveOrder(r.id,'open','open',{...r.body,cancelIdea:{by:agent,why}},now()))
  },
  // Cancelling works even while trading is off, and from every country.
  cancelText(owner,id){const r=get(owner,id);if(r.status!=='open')fail(409,'This order is not open');return {id:r.id,sign:cancelToSign(r.uid)}},
  async cancel(owner,id,signature){
   const r=get(owner,id)
   if(r.status!=='open')fail(409,'This order is not open')
   if(typeof signature!=='string'||!cancelSignedBy(r.uid,signature,owner))fail(400,'The signature does not match')
   await swap.cow.cancel(r.uid,signature)
   return view(await latest(r).catch(()=>store.order(r.id)))
  },
  async holdings(owner){
   const b=await swap.balances(owner),rows=await Promise.all(Object.entries(b.tokens).map(async([symbol,n])=>{
    const f=await swap.fair(symbol).catch(()=>null),amount=Number(formatUnits(n,18))
    return {symbol,token:symbol+'on',amount,exact:formatUnits(n,18),priceUsd:f?+f.price.toFixed(2):null,valueUsd:f?+(f.price*amount).toFixed(2):null}
   }))
   const known=rows.every(r=>r.valueUsd!==null)
   return {address:getAddress(owner),usdc:Number(formatUnits(b.usdc,6)),eth:Number(formatUnits(b.eth,18)),stocks:rows.sort((a,b)=>(b.valueUsd??0)-(a.valueUsd??0)),totalUsd:known?+(rows.reduce((n,r)=>n+r.valueUsd,0)+Number(formatUnits(b.usdc,6))).toFixed(2):null,at:new Date(now()).toISOString()}
  },
  // Once a minute: news about a few open orders, the longest unseen first, because CoW counts our requests. Ideas nobody answered for a day end by themselves.
  async sweep(){
   store.endIdeas(now()-IDEA_LIFE,now()-OFFER_LIFE,now())
   store.settleFunds(now())
   for(const r of store.waitingOrders(8,now()))try{
    if(await refresh(r)===r)store.touchOrder(r.id,now())
   }catch(e){
    log.warn('order',r.id,e.message)
    if(e.status===429)break // the budget is used up, the next minute goes on from here
    store.touchOrder(r.id,now()) // an order CoW cannot answer for goes to the back, so it does not block the others
   }
  }
 }
}
