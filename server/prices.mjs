// What one token is worth now: the share price from the exchange times the shares inside one token.
// The shares per token hardly move, so they are remembered for ten minutes. That is often enough to notice a stock split.
import {TOKENS} from './tokens.mjs'
const FRESH=600000,USABLE=3600000
export function createPrices({quotes,swap,now=Date.now}){
 const kept=new Map(),asking=new Map()
 function shares(symbol){
  const old=kept.get(symbol)
  if(old&&now()-old.at<FRESH)return old.shares
  if(!asking.has(symbol))asking.set(symbol,(async()=>{
   try{
    const f=await swap.fair(symbol)
    if(f?.shares>0){kept.set(symbol,{shares:f.shares,at:now()});return f.shares}
   }catch{}finally{asking.delete(symbol)}
   return old&&now()-old.at<USABLE?old.shares:null
  })())
  return asking.get(symbol)
 }
 // tokens and stocks are cents by ticker. A token without a price is left out, never guessed.
 return async symbols=>{
  const rows=await quotes(),bySymbol=Object.fromEntries(rows.map(q=>[q.symbol,q])),stocks=Object.fromEntries(rows.map(q=>[q.symbol,Math.round(q.values.at(-1).price*100)])),tokens={}
  const list=[...new Set(symbols)].filter(s=>Object.hasOwn(TOKENS,s)&&stocks[s]>0)
  for(let i=0;i<list.length;i+=8)await Promise.all(list.slice(i,i+8).map(async s=>{const n=await shares(s);if(n)tokens[s]=Math.round(bySymbol[s].values.at(-1).price*n*100)}))
  return {rows,bySymbol,stocks,tokens}
 }
}
export const heldBy=funds=>funds.flatMap(f=>Object.keys(f.state.positions))
