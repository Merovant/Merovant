// What a fund is allowed to be: rule kinds, limits, templates. Money in configs is USD, percentages are percent.
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {STOCKS} from './wall.mjs'
import {TOKENS} from './tokens.mjs'
export const SYMBOLS=Object.keys(STOCKS)
// A fund can only hold what it can buy: stocks with a token on Ethereum.
export const TRADABLE=Object.keys(TOKENS)
const symbol=z.enum(TRADABLE,{error:i=>(typeof i.input==='string'&&i.input?i.input.slice(0,12):'This ticker')+' is not one of the '+TRADABLE.length+' stocks with a token'}),amount=z.number().min(10).max(1_000_000).multipleOf(0.01),usd=z.number().min(1).max(1_000_000).multipleOf(0.01),pct=z.number().min(0).max(100)
const minutes=z.number().int().min(5).max(43200)
export const Rule=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('dca'),symbol,amountUsd:amount,everyMinutes:minutes,count:z.number().int().min(1).max(1000)}),
 z.strictObject({kind:z.literal('rebalance'),targets:z.partialRecord(symbol,z.number().min(1).max(100)),driftPp:z.number().min(0.5).max(50)}),
 z.strictObject({kind:z.literal('trigger'),symbol,side:z.enum(['buy','sell']),when:z.enum(['below','above']),priceUsd:usd,amountUsd:amount}),
 z.strictObject({kind:z.literal('momentum'),symbols:z.array(symbol).min(2).max(9),lookbackDays:z.number().int().min(1).max(15),gapPct:z.number().min(0.1).max(100),shiftPct:z.number().min(1).max(50),everyMinutes:minutes}),
 z.strictObject({kind:z.literal('exit'),symbol,stopLossPct:z.number().min(0.5).max(99).optional(),takeProfitPct:z.number().min(0.5).max(1000).optional()}),
 z.strictObject({kind:z.literal('agent'),symbols:z.array(symbol).min(1).max(12)})
])
export const Limits=z.strictObject({
 maxTradeUsd:amount,
 maxWeightPct:z.number().min(1).max(100),
 minCashPct:pct,
 maxTradesPerDay:z.number().int().min(1).max(200),
 maxDrawdownPct:z.number().min(1).max(100)
})
export const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v)
export const digest=v=>createHash('sha256').update(typeof v==='string'?v:canonical(v)).digest('hex')
export const Config=z.strictObject({rules:z.array(Rule).min(1).max(12),limits:Limits}).superRefine((c,ctx)=>{
 const bad=(message,i)=>ctx.addIssue({code:'custom',message,path:['rules',i]})
 const seen=new Set()
 c.rules.forEach((r,i)=>{
  const key=digest(r)
  if(seen.has(key))bad('This rule is listed twice',i)
  seen.add(key)
  if(r.kind==='rebalance'){
   const weights=Object.values(r.targets),sum=weights.reduce((a,b)=>a+b,0)
   if(!weights.length)bad('Choose at least one target',i)
   if(sum>100-c.limits.minCashPct+1e-9)bad('Targets add up to '+sum+'%, more than the cash reserve allows',i)
   if(weights.some(w=>w>c.limits.maxWeightPct))bad('A target is above the maximum weight per stock',i)
  }
  if(r.symbols&&new Set(r.symbols).size!==r.symbols.length)bad('Stocks repeat in this rule',i)
  if(r.kind==='exit'&&r.stopLossPct===undefined&&r.takeProfitPct===undefined)bad('Set a stop loss, a take profit or both',i)
 })
 if(c.rules.filter(r=>r.kind==='agent').length>1)ctx.addIssue({code:'custom',message:'Use one AI agent rule per fund',path:['rules']})
 if(c.rules.filter(r=>r.kind==='rebalance').length>1)ctx.addIssue({code:'custom',message:'Use one rebalance rule per fund',path:['rules']})
})
export const NewFund=z.strictObject({name:z.string().trim().min(2).max(48).regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u,'Remove hidden characters'),budgetUsd:z.number().min(50).max(1_000_000).multipleOf(0.01),config:Config})
export const symbolsOf=c=>[...new Set(c.rules.flatMap(r=>r.kind==='rebalance'?Object.keys(r.targets):r.symbols||[r.symbol]))]
// The runner needs live quotes only for rules it decides itself. An agent brings its own decision.
export const automatic=c=>({...c,rules:c.rules.filter(r=>r.kind!=='agent')})
export const agentRule=c=>c.rules.find(r=>r.kind==='agent')
// What an AI agent may not do to a fund: loosen a limit, drop a protective exit, or bring in a stock through any rule, its own list included.
export function loosened(before,after){
 const a=before.limits,b=after.limits
 for(const [k,label] of Object.entries({maxTradeUsd:'the largest order',maxWeightPct:'the weight per stock',maxTradesPerDay:'orders per day',maxDrawdownPct:'the drawdown pause'}))if(b[k]>a[k])return 'raise '+label+' above '+a[k]
 if(b.minCashPct<a.minCashPct)return 'lower the cash reserve below '+a.minCashPct+'%'
 const kept=new Set(after.rules.map(canonical))
 const exit=before.rules.find(r=>r.kind==='exit'&&!kept.has(canonical(r)))
 if(exit)return 'remove or edit the protective exit on '+exit.symbol
 const was=agentRule(before)?.symbols||[],extra=(agentRule(after)?.symbols||[]).find(s=>!was.includes(s))
 if(extra)return 'give itself permission to write orders for '+extra
 const had=symbolsOf(before),added=symbolsOf(after).find(s=>!had.includes(s))
 if(added)return 'add '+added+', which is not in the rules of this fund'
 return null
}
export const base={maxTradeUsd:250,maxWeightPct:60,minCashPct:5,maxTradesPerDay:5,maxDrawdownPct:25}
export const templates=[
 {id:'spire',name:'Spire',about:'Holds a fixed mix and trims whatever runs ahead.',config:{rules:[{kind:'rebalance',targets:{NVDA:50,AAPL:25,MSFT:15},driftPp:5}],limits:base}},
 {id:'grove',name:'Grove',about:'Buys small amounts on a schedule and cuts a deep loss.',config:{rules:[{kind:'dca',symbol:'TSLA',amountUsd:50,everyMinutes:10080,count:12},{kind:'exit',symbol:'TSLA',stopLossPct:12}],limits:{...base,maxTradeUsd:100}}},
 {id:'mere',name:'Mere',about:'Leans toward the stronger stock when the gap is wide.',config:{rules:[{kind:'momentum',symbols:['NVDA','TSLA','AMD'],lookbackDays:7,gapPct:3,shiftPct:10,everyMinutes:1440}],limits:base}},
 {id:'lantern',name:'Lantern',about:'Waits for a price, buys once, then guards the position.',config:{rules:[{kind:'trigger',symbol:'NVDA',side:'buy',when:'below',priceUsd:140,amountUsd:200},{kind:'exit',symbol:'NVDA',stopLossPct:5,takeProfitPct:10}],limits:base}},
 {id:'herald',name:'Herald',about:'Your own AI agent writes the orders. The limits and stop losses still hold.',config:{rules:[{kind:'agent',symbols:['NVDA','AAPL','MSFT']},{kind:'exit',symbol:'NVDA',stopLossPct:8},{kind:'exit',symbol:'AAPL',stopLossPct:8},{kind:'exit',symbol:'MSFT',stopLossPct:8}],limits:{...base,maxTradeUsd:100,maxWeightPct:40}}}
]
