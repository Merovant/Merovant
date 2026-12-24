// Price watches: "tell me when Tesla is below $380". A watch notes the first fresh stock price that reaches its line. It is not an order and nothing here can trade.
// The price is the share on the exchange, not the token on Ethereum.
import {randomBytes} from 'node:crypto'
import {STOCKS} from './wall.mjs'
import {tradable,sessionOpen} from './runner.mjs'
const DAY=86400000,KEEP=30*DAY,MAX_ENDED=40
export const MAX_WATCHES=20
export const HOW='The server cannot wake anyone. A watch that was reached is shown the next time an AI asks, in start_here, morning_brief and my_watches. Prices are checked while the US market is open, about once a minute, so a short touch in between can be missed.'
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const iso=t=>t?new Date(t).toISOString():null
const usd=c=>'$'+(c/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
const text=(v,max,what)=>{
 if(v===undefined||v===null)return null
 if(typeof v!=='string')fail(400,what+' must be text')
 const s=v.trim()
 if(s.length>max)fail(400,what+' can have up to '+max+' characters')
 if(/[\p{C}\p{Zl}\p{Zp}]/u.test(s))fail(400,'Remove hidden characters and line breaks from '+what.toLowerCase())
 return s||null
}
const met=(side,line,price)=>side==='below'?price<=line:price>=line

export function createWatches({store,now=Date.now,log=console,most=20000}){
 const db=store._db
 db.exec(`CREATE TABLE IF NOT EXISTS price_watches(id TEXT PRIMARY KEY,owner TEXT NOT NULL,agent TEXT,symbol TEXT NOT NULL,side TEXT NOT NULL CHECK(side IN('below','above')),cents INTEGER NOT NULL,note TEXT,status TEXT NOT NULL CHECK(status IN('waiting','reached','expired')),created INTEGER NOT NULL,until INTEGER NOT NULL,ended INTEGER,price INTEGER,quoted INTEGER,told INTEGER);
 CREATE INDEX IF NOT EXISTS price_watches_owner ON price_watches(owner,status);
 CREATE INDEX IF NOT EXISTS price_watches_due ON price_watches(status,symbol);
 CREATE UNIQUE INDEX IF NOT EXISTS price_watches_once ON price_watches(owner,symbol,side,cents) WHERE status='waiting';`)
 const cache=new Map(),q=sql=>{if(!cache.has(sql))cache.set(sql,db.prepare(sql));return cache.get(sql)}
 function tx(work){db.exec('BEGIN IMMEDIATE');try{const r=work();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
 const expire=t=>q("UPDATE price_watches SET status='expired',ended=until WHERE status='waiting' AND until<=?").run(t)
 const waiting=owner=>q("SELECT count(*) n FROM price_watches WHERE owner=? AND status='waiting'").get(owner).n
 // Finished watches of one owner stay few. Those nobody has heard about yet are the last to go.
 const trim=owner=>q("DELETE FROM price_watches WHERE id IN(SELECT id FROM price_watches WHERE owner=? AND status<>'waiting' ORDER BY (status='reached' AND told IS NULL) DESC,ended DESC LIMIT -1 OFFSET ?)").run(owner,MAX_ENDED)
 const view=w=>({id:w.id,symbol:w.symbol,name:STOCKS[w.symbol]?.name??null,when:w.side,priceUsd:w.cents/100,status:w.status,...(w.note?{note:w.note}:{}),...(w.agent?{by:w.agent}:{}),created:iso(w.created),until:iso(w.until),
  ...(w.status==='reached'?{reachedAt:iso(w.ended),reachedPriceUsd:w.price/100,quoteAt:iso(w.quoted),told:!!w.told,summary:`${w.symbol} was at ${usd(w.price)}, ${w.side==='below'?'at or below':'at or above'} ${usd(w.cents)}. The price may have moved since.`}:{}),
  })
 const priceOf=(rows,symbol)=>{
  const r=Array.isArray(rows)?rows.find(r=>r?.symbol===symbol):null,cents=Math.round(r?.values?.at(-1)?.price*100)
  return cents>0&&r.time>0?{row:r,cents}:null
 }
 return {
  // rows: the answer of quotes(), to say at once when the line is already crossed. Without it the watch is made and says that it could not compare.
  add({owner,by,symbol,when,priceUsd,note,days=30},rows=null){
   if(typeof owner!=='string'||!owner)fail(400,'A watch needs an owner')
   if(typeof symbol!=='string'||!Object.hasOwn(STOCKS,symbol))fail(400,'Not one of the listed stocks, find_stock searches them by name')
   if(when!=='below'&&when!=='above')fail(400,'when is below or above')
   const cents=typeof priceUsd==='number'?Math.round(priceUsd*100):NaN
   if(!(cents>=1&&cents<=1e8)||Math.abs(priceUsd*100-cents)>1e-4)fail(400,'priceUsd is a price from 0.01 to 1000000 with up to two decimals')
   if(!Number.isInteger(days)||days<1||days>90)fail(400,'days is a whole number from 1 to 90')
   const words=text(note,200,'The note'),agent=text(by,80,'The name'),t=now(),p=priceOf(rows,symbol)
   const seen=p?{stockPriceUsd:p.cents/100,priceAt:iso(p.row.time*1000)}:{stockPriceUsd:null,priceAt:null}
   // The newest price there is: a fresh one, or the last one of a finished session. An old quote in the middle of a session decides nothing.
   const sure=!!p&&(tradable(p.row,t)||!p.row.cached&&!sessionOpen(t))
   return tx(()=>{
    expire(t)
    const old=q("SELECT * FROM price_watches WHERE owner=? AND symbol=? AND side=? AND cents=? AND status='waiting'").get(owner,symbol,when,cents)
    if(old)return {created:false,duplicate:true,watch:view(old),...seen,say:'This watch already exists and is still waiting. Nothing was changed.',how:HOW}
    // A watch whose line is already crossed would only repeat what is known now, so the answer is given instead.
    if(sure&&met(when,cents,p.cents))return {created:false,alreadyMet:true,...seen,say:`${symbol} is already ${when==='below'?'at or below':'at or above'} ${usd(cents)}: the last price is ${usd(p.cents)}${sessionOpen(t)?'':', and the market is closed now'}. No watch was made. Tell the person, and ask for another price if they still want one.`}
    if(waiting(owner)>=MAX_WATCHES)fail(409,MAX_WATCHES+' watches are waiting already. Remove one first')
    if(q('SELECT count(*) n FROM price_watches').get().n>=most)fail(503,'The server holds as many watches as it can right now. Try again later')
    const id=randomBytes(8).toString('hex')
    q("INSERT INTO price_watches(id,owner,agent,symbol,side,cents,note,status,created,until) VALUES(?,?,?,?,?,?,?,'waiting',?,?)").run(id,owner,agent,symbol,when,cents,words,t,t+days*DAY)
    return {created:true,watch:view(q('SELECT * FROM price_watches WHERE id=?').get(id)),...seen,say:sure?`Watching ${symbol}, now ${usd(p.cents)}, until it is ${when==='below'?'at or below':'at or above'} ${usd(cents)}.`:`Watching ${symbol}. There is no fresh price to compare with right now, so the line may already be crossed. The next fresh price decides.`,how:HOW}
   })
  },
  list(owner){
   expire(now())
   return q("SELECT * FROM price_watches WHERE owner=? ORDER BY CASE status WHEN 'reached' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END,coalesce(ended,created) DESC,rowid DESC").all(owner).map(view)
  },
  remove(owner,id){
   if(typeof id!=='string'||!q('DELETE FROM price_watches WHERE id=? AND owner=?').run(id,owner).changes)fail(404,'Watch not found')
   return {id,removed:true}
  },
  // Is there anything to look at? Saves the timer a request for quotes.
  due(){try{return sessionOpen(now())&&!!q("SELECT 1 FROM price_watches WHERE status='waiting' AND until>? LIMIT 1").get(now())}catch(e){log.error('watches',e.message);return false}},
  // Runs on a timer, so it reports trouble instead of throwing. Only a quote taken after the watch was made counts.
  check(rows){
   const t=now();let reached=0
   try{
    tx(()=>{
     expire(t)
     for(const r of Array.isArray(rows)?rows:[]){
      const p=priceOf([r],r?.symbol)
      if(!p||!tradable(r,t))continue
      reached+=Number(q("UPDATE price_watches SET status='reached',ended=?,price=?,quoted=? WHERE status='waiting' AND symbol=? AND created<=? AND (side='below' AND cents>=? OR side='above' AND cents<=?)").run(t,p.cents,Math.round(r.time*1000),r.symbol,Math.round(r.time*1000),p.cents,p.cents).changes)
     }
    })
    return {reached}
   }catch(e){log.error('watches',e.message);return {reached:0,error:true}}
  },
  // Reached and not reported yet. Call seen only when the answer really goes to the person's AI.
  fresh:owner=>q("SELECT * FROM price_watches WHERE owner=? AND status='reached' AND told IS NULL ORDER BY ended DESC,rowid DESC LIMIT 20").all(owner).map(view),
  seen(owner,ids){
   if(!Array.isArray(ids))return 0
   let n=0
   for(const id of ids.slice(0,100))if(typeof id==='string')n+=Number(q("UPDATE price_watches SET told=? WHERE id=? AND owner=? AND status='reached' AND told IS NULL").run(now(),id,owner).changes)
   return n
  },
  sweep(){
   try{
    const t=now();expire(t)
    q("DELETE FROM price_watches WHERE status<>'waiting' AND ended<?").run(t-KEEP)
    for(const {owner} of q("SELECT owner FROM price_watches WHERE status<>'waiting' GROUP BY owner HAVING count(*)>?").all(MAX_ENDED))trim(owner)
   }catch(e){log.error('watches',e.message)}
  }
 }
}
