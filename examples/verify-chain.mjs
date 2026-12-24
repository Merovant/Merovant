// Recomputes the receipts of a fund straight from the database file, without the server's own code. No dependencies.
// Run on the machine with the database: node examples/verify-chain.mjs data/merovant.db FUND_ID [HASH_YOU_SAVED_EARLIER]
import {createHash} from 'node:crypto'
import {existsSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
const [file,fund,saved]=process.argv.slice(2)
const stop=(message,code)=>{console.error(message);return code}
function check(){
 if(!file||!fund||!existsSync(file))return stop('Usage: node examples/verify-chain.mjs DATABASE FUND_ID [SAVED_HASH]',2)
 // The same text for the same data: keys sorted, no spaces.
 const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v)
 const all=new DatabaseSync(file,{readOnly:true}).prepare('SELECT body,prev,hash FROM receipts WHERE fund=? ORDER BY seq').all(fund)
 if(!all.length)return stop('No receipts for this fund',2)
 let prev='0'.repeat(64),seq=0,found=!saved
 for(const r of all){
  const body=JSON.parse(r.body),real=createHash('sha256').update(canonical({body,prev})).digest('hex')
  if(body.seq!==++seq||r.prev!==prev||r.hash!==real)return stop('Broken at receipt '+seq,1)
  prev=r.hash
  if(prev===saved)found=true
 }
 if(!found)return stop('The hash you saved is not in this chain: the history was rewritten',1)
 console.log('Chain intact. '+seq+' receipts, last hash '+prev)
 return 0
}
process.exitCode=check()
