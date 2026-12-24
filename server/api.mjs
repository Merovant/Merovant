import express from 'express'
import {isIPv6} from 'node:net'
import {z} from 'zod'
import {NewFund,Config,templates,symbolsOf,TRADABLE} from './config.mjs'
import {equity} from './engine.mjs'
import {heldBy} from './prices.mjs'
import {Conflict} from './store.mjs'
const DAY=86400000,MAX_KEYS=10,MAX_HITS=50_000
export const MAX_FUNDS=10
// Every window of one bucket has the same length, so the map stays in order of expiry and the old entries are always in front.
export function bucket(max,windowMs,now=Date.now){
 const hits=new Map()
 return (key,cost=1)=>{
  const t=now()
  for(const [k,v] of hits){if(v.until>t)break;hits.delete(k)}
  let h=hits.get(key)
  if(!h||h.until<=t){
   hits.delete(key)
   if(hits.size>=MAX_HITS)hits.delete(hits.keys().next().value)
   hits.set(key,h={n:0,until:t+windowMs})
  }
  return (h.n+=cost)<=max
 }
}
// Token prices come from pools that allow 12 requests per 10 seconds for everyone together. The site and MCP share this count.
// One visitor, or one owner with any number of agent keys, gets 6. One address that mixes them gets 8.
export function poolShare(now=Date.now){
 const each=bucket(6,10000,now),address=bucket(8,10000,now)
 return (ip,owner)=>each(owner||ip)&&address(ip)
}
// The key for limits by address. One person with IPv6 has a whole /64 to pick addresses from, so all of it counts as one visitor.
export function ipKey(ip){
 const text=String(ip).split('%')[0]
 if(!isIPv6(text))return ip
 // URL writes every spelling of an address the same way, with at most one "::" left to fill in.
 const [head,tail]=new URL('http://['+text+']').hostname.slice(1,-1).split('::').map(s=>s?s.split(':'):[])
 const parts=tail?[...head,...Array(8-head.length-tail.length).fill('0'),...tail]:head
 if(parts.slice(0,5).every(p=>p==='0')&&parts[5]==='ffff')return parts.slice(6).flatMap(p=>[parseInt(p,16)>>8,parseInt(p,16)&255]).join('.')
 return parts.slice(0,4).join(':')+'::/64'
}
export function fundView(store,f,prices,now){
 const all=store.trades(f.id),day=store.trades(f.id,now-DAY)
 const priced=Object.keys(f.state.positions).every(k=>prices[k])
 const total=priced?equity(f.state,prices):null
 return {id:f.id,name:f.name,status:f.status,revision:f.revision,configHash:f.configHash,created:f.created,budget:f.budget,assets:symbolsOf(f.config),kinds:f.config.rules.map(r=>r.kind),value:total,returnPct:total===null?null:(total/f.budget-1)*100,trades:all.n,volume:all.cents,trades24h:day.n,lastTrade:all.last}
}
export function detail(store,f,prices,now){
 return {...fundView(store,f,prices,now),waiting:store.waiting(f.id).length,cash:f.state.cash,realized:f.state.realized||0,positions:Object.entries(f.state.positions).map(([symbol,p])=>({symbol,tokens:p.micro/1e6,cost:p.cost,value:prices[symbol]?Math.floor(p.micro*prices[symbol]/1e6):null})),config:f.config}
}
export const parse=(schema,body)=>{
 const r=schema.safeParse(body)
 if(r.success)return r.data
 const i=r.error.issues[0]
 if(i.code==='unrecognized_keys'&&i.path.at(-1)==='targets')throw Object.assign(Error(i.keys[0].slice(0,12)+' is not one of the listed stocks'),{status:400})
 throw Object.assign(Error(i.path.length?i.path.map(p=>typeof p==='number'?p+1:p).join(' ')+': '+i.message:i.message),{status:400})
}
const NewKey=z.strictObject({name:z.string().trim().min(2).max(32).regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u,'Remove hidden characters'),scopes:z.array(z.enum(['read','manage','propose'])).min(1),fund:z.string().regex(/^[a-f0-9]{16}$/).nullable(),days:z.union([z.literal(7),z.literal(30),z.literal(90)])})
export function fundsApi({store,desk,runner,identify,publicUrl=async()=>null,now=Date.now}){
 const api=express.Router(),writes=bucket(60,60000,now),reads=bucket(240,60000,now),checks=bucket(30,60000,now)
 const prices=async funds=>(await runner.pricesOf(heldBy(funds))).tokens
 const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
 const person=req=>req.who?.address?req.who:fail(401,'Connect your wallet first')
 // A fund shows what is in somebody's wallet, so only its owner sees it. Everyone else gets 404, and ids cannot be probed.
 const owned=req=>{const f=store.fund(req.params.id);if(!f||f.owner!==req.who?.owner)fail(404,'Fund not found');return f}
 api.use((req,res,next)=>{
  res.set('Cache-Control','no-store')
  req.who=identify(req)
  if(!(req.method==='POST'?writes:reads)(req.who?.owner||ipKey(req.ip)))return res.status(429).json({error:'Too many requests. Wait a minute'})
  next()
 })
 api.get('/templates',(req,res)=>res.json({templates,symbols:TRADABLE}))
 api.get('/mine',async(req,res)=>{
  if(!req.who)return res.json([])
  const list=store.owned(req.who.owner),px=await prices(list),t=now()
  res.json(list.map(f=>fundView(store,f,px,t)))
 })
 api.get('/funds/:id',async(req,res)=>{const f=owned(req);res.json(detail(store,f,await prices([f]),now()))})
 api.get('/funds/:id/receipts',(req,res)=>{
  const before=req.query.before===undefined?undefined:Number(req.query.before)
  if(before!==undefined&&!Number.isSafeInteger(before))fail(400,'Bad cursor')
  res.json(store.receipts(owned(req).id,before))
 })
 api.get('/funds/:id/nav',(req,res)=>res.json(store.nav(owned(req).id)))
 // Verification hashes the whole history, so it has its own allowance.
 api.get('/funds/:id/verify',(req,res)=>{
  const f=owned(req)
  if(!checks(ipKey(req.ip)))fail(429,'Too many checks. Wait a minute')
  res.json(store.verify(f.id))
 })
 // Agent keys. Only the site can issue or revoke them, an agent never can.
 api.get('/keys',async(req,res)=>res.json({publicUrl:await publicUrl(),...(req.who?{keys:store.keys(req.who.owner,now()),calls:store.calls(req.who.owner)}:{keys:[],calls:[]})}))
 api.post('/keys',(req,res)=>{
  const who=person(req),d=parse(NewKey,req.body),t=now()
  if(d.fund&&store.fund(d.fund)?.owner!==who.owner)fail(404,'Fund not found')
  if(store.keys(who.owner,t).length>=MAX_KEYS)fail(409,'You already have '+MAX_KEYS+' keys. Revoke one first')
  res.status(201).json(store.issueKey({owner:who.owner,name:d.name,scopes:[...new Set(['read',...d.scopes])],fund:d.fund,until:t+d.days*DAY,now:t}))
 })
 api.post('/keys/:id/revoke',(req,res)=>{
  if(!store.revokeKey(person(req).owner,req.params.id,now()))fail(404,'Key not found')
  res.json({revoked:true})
 })
 api.post('/funds',async(req,res)=>{
  const who=person(req),d=parse(NewFund,req.body),budget=Math.round(d.budgetUsd*100)
  const fits=await desk.canFund(who.owner,budget)
  if(store.count(who.owner)>=MAX_FUNDS)fail(409,'You already run '+MAX_FUNDS+' funds. Close one first')
  fits()
  const f=store.create({owner:who.owner,name:d.name,budget,config:d.config,now:now()})
  res.status(201).json({id:f.id})
  runner.tick()
 })
 api.post('/funds/:id/rules',(req,res)=>{
  const f=owned(req),config=parse(Config,req.body.config)
  if(!Number.isSafeInteger(req.body.revision))fail(400,'Send the revision you edited')
  res.json({revision:store.revise(f.id,config,req.body.revision,now()).revision})
 })
 api.post('/funds/:id/status',(req,res)=>{
  const f=owned(req)
  if(!['active','paused','closed'].includes(req.body.status))fail(400,'Unknown status')
  res.json({status:store.setStatus(f.id,req.body.status,now()).status})
 })
 api.use((req,res)=>res.status(404).json({error:'Not found'}))
 api.use((e,req,res,next)=>{
  const status=e instanceof Conflict?409:e.status||500
  if(status===500)console.error(e)
  res.status(status).json({error:status===500?'Something went wrong on the server':e.message})
 })
 return api
}
