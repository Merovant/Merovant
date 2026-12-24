// SQLite storage. Every change to a fund and its receipts commits in one transaction.
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {dirname} from 'node:path'
import {randomBytes} from 'node:crypto'
import {digest} from './config.mjs'
import {newState,settle} from './engine.mjs'
export class Conflict extends Error{}
export function openStore(file){
 if(file!==':memory:')mkdirSync(dirname(file),{recursive:true})
 const db=new DatabaseSync(file)
 db.exec(`PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT NOT NULL,address TEXT,until INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS watch(owner TEXT,fund TEXT,PRIMARY KEY(owner,fund));
 CREATE TABLE IF NOT EXISTS funds(id TEXT PRIMARY KEY,owner TEXT NOT NULL,name TEXT NOT NULL,public INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN('active','paused','closed')),budget INTEGER NOT NULL,revision INTEGER NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS funds_owner ON funds(owner);
 CREATE TABLE IF NOT EXISTS revisions(fund TEXT REFERENCES funds(id),revision INTEGER,config TEXT NOT NULL,hash TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(fund,revision));
 CREATE TABLE IF NOT EXISTS receipts(fund TEXT REFERENCES funds(id),seq INTEGER,at INTEGER NOT NULL,kind TEXT NOT NULL,cents INTEGER,body TEXT NOT NULL,prev TEXT NOT NULL,hash TEXT NOT NULL,PRIMARY KEY(fund,seq));
 CREATE INDEX IF NOT EXISTS receipts_at ON receipts(kind,at);
 CREATE INDEX IF NOT EXISTS receipts_fund ON receipts(fund,kind,at,cents,seq);
 CREATE TABLE IF NOT EXISTS nav(fund TEXT REFERENCES funds(id),at INTEGER,cents INTEGER NOT NULL,PRIMARY KEY(fund,at));
 CREATE TABLE IF NOT EXISTS keys(id TEXT PRIMARY KEY,owner TEXT NOT NULL,name TEXT NOT NULL,hash TEXT NOT NULL UNIQUE,scopes TEXT NOT NULL,fund TEXT REFERENCES funds(id),created INTEGER NOT NULL,until INTEGER NOT NULL,revoked INTEGER,used INTEGER);
 CREATE INDEX IF NOT EXISTS keys_owner ON keys(owner);
 CREATE TABLE IF NOT EXISTS calls(key TEXT NOT NULL REFERENCES keys(id),at INTEGER NOT NULL,tool TEXT NOT NULL,fund TEXT,ok INTEGER NOT NULL,note TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS calls_key ON calls(key,at);
 CREATE TABLE IF NOT EXISTS requests(key TEXT NOT NULL REFERENCES keys(id),request TEXT NOT NULL,body TEXT NOT NULL,reply TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(key,request));
 CREATE TABLE IF NOT EXISTS chats(day TEXT NOT NULL,owner TEXT NOT NULL,n INTEGER NOT NULL,micro INTEGER NOT NULL,PRIMARY KEY(day,owner));
 CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,owner TEXT NOT NULL,agent TEXT,reason TEXT,symbol TEXT NOT NULL,side TEXT NOT NULL,amount TEXT NOT NULL,lim REAL,days INTEGER,status TEXT NOT NULL CHECK(status IN('proposed','prepared','sending','open','filled','cancelled','expired','declined','failed')),uid TEXT UNIQUE,body TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,looked INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS orders_owner ON orders(owner,created);
 CREATE INDEX IF NOT EXISTS orders_status ON orders(status,looked);`)
 // Funds from before real orders held made-up cash. They stay in the file, but nothing reads them: only rows with real=1 exist for the site.
 const has=(table,column)=>db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name=?').get(table,column)
 if(!has('funds','real'))db.exec('ALTER TABLE funds ADD COLUMN real INTEGER NOT NULL DEFAULT 0')
 if(!has('keys','chat'))db.exec('ALTER TABLE keys ADD COLUMN chat INTEGER NOT NULL DEFAULT 0')
 if(!has('orders','fund'))db.exec('ALTER TABLE orders ADD COLUMN fund TEXT;ALTER TABLE orders ADD COLUMN rule TEXT;ALTER TABLE orders ADD COLUMN exit INTEGER NOT NULL DEFAULT 0;ALTER TABLE orders ADD COLUMN settled INTEGER NOT NULL DEFAULT 0')
 db.exec('CREATE INDEX IF NOT EXISTS orders_fund ON orders(fund,settled)')
 const cache=new Map(),q=sql=>{if(!cache.has(sql))cache.set(sql,db.prepare(sql));return cache.get(sql)}
 function tx(work){
  db.exec('BEGIN IMMEDIATE')
  try{const r=work();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}
 }
 const inflate=f=>f&&{...f,public:!!f.public,state:JSON.parse(f.state),config:JSON.parse(f.config)}
 const select='SELECT f.*,r.config,r.hash configHash FROM funds f JOIN revisions r ON r.fund=f.id AND r.revision=f.revision '
 const fund=id=>inflate(q(select+'WHERE f.real=1 AND f.id=?').get(id))
 function append(id,revision,at,events){
  let last=q('SELECT seq,hash FROM receipts WHERE fund=? ORDER BY seq DESC LIMIT 1').get(id)||{seq:0,hash:'0'.repeat(64)}
  for(const e of events){
   const body={fund:id,seq:last.seq+1,at,revision,...e},hash=digest({body,prev:last.hash})
   q('INSERT INTO receipts VALUES(?,?,?,?,?,?,?,?)').run(id,body.seq,at,e.kind,e.cents??null,JSON.stringify(body),last.hash,hash)
   last={seq:body.seq,hash}
  }
 }
 const unpack=r=>r&&{...r,body:JSON.parse(r.body)},order=id=>unpack(q('SELECT * FROM orders WHERE id=?').get(id))
 const write=f=>q('UPDATE funds SET status=?,revision=?,state=? WHERE id=?').run(f.status,f.revision,JSON.stringify(f.state),f.id)
 const insert=(o,now)=>{const id=randomBytes(8).toString('hex');q('INSERT INTO orders(id,owner,agent,reason,symbol,side,amount,lim,days,status,body,created,updated,fund,rule,exit) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,o.owner,o.agent??null,o.reason??null,o.symbol,o.side,o.amount,o.lim??null,o.days??null,o.status,JSON.stringify(o.body??{}),now,now,o.fund??null,o.rule??null,+!!o.exit);return id}
 // ---- Orders of a fund. The books change once per order, when it has ended for good.
 const LOST=3600000,ended=(r,now)=>['filled','cancelled','expired','declined'].includes(r.status)||r.status==='failed'&&(!r.body.lost||now-r.updated>=LOST)
 const WORDS={declined:'The owner declined the order',cancelled:'The owner cancelled the order',failed:'CoW Protocol did not take the order',withdrawn:'Taken back before anyone signed: the order'}
 function finish(r,now,outcome=r.status){
  q('UPDATE orders SET settled=1 WHERE id=?').run(r.id)
  const f=fund(r.fund)
  if(!f)return
  const trade=settle(f.state,f.config,r,outcome,now,r.body),words=outcome==='expired'?r.uid?'Signed, but not filled in time: the order':'Nobody signed in time: the order':WORDS[outcome]
  write(f)
  append(f.id,f.revision,now,[trade?{...trade,reason:r.reason||'Order filled.',order:r.id,...(r.agent?{agent:r.agent}:{})}:{kind:'decision',symbol:r.symbol,order:r.id,reason:words+' to '+r.side+' '+r.symbol+'on.'+(r.body.why?' '+r.body.why.replace(/\.$/,'')+'.':'')}])
 }
 const loose=id=>q("SELECT * FROM orders WHERE fund=? AND settled=0 AND status='proposed'").all(id).map(unpack)
 function takeBack(rows,why,now){for(const r of rows){const body={...r.body,why};q("UPDATE orders SET status='declined',body=?,updated=? WHERE id=?").run(JSON.stringify(body),now,r.id);finish({...r,body},now,'withdrawn')}}
 return {
  close:()=>db.close(),fund,order,
  fundName:id=>q('SELECT name FROM funds WHERE id=? AND real=1').get(id)?.name??null,
  // Orders of a fund that still count on its cash or tokens.
  waiting:id=>q('SELECT * FROM orders WHERE fund=? AND settled=0').all(id).map(unpack).map(r=>({id:r.id,symbol:r.symbol,side:r.side,cents:r.side==='buy'?Math.round(r.amount*100):0,exit:!!r.exit,signed:r.status!=='proposed'})),
  settleFunds(now){for(const r of q("SELECT * FROM orders WHERE fund IS NOT NULL AND settled=0 AND status NOT IN('proposed','sending','open')").all().map(unpack))if(ended(r,now))tx(()=>finish(r,now))},
  // Real orders. A status only moves on from the one the caller saw, so two tabs cannot decide the same order twice.
  addOrder:(o,now,done)=>tx(()=>{const r=order(insert(o,now));done?.(r);return r}),
  moveOrder:(id,from,to,body,now,uid=null)=>tx(()=>{
   if(!q('UPDATE orders SET status=?,body=?,updated=?,uid=coalesce(?,uid) WHERE id=? AND status=?').run(to,JSON.stringify(body),now,uid,id,from).changes)throw new Conflict('This order was changed in another tab. Reload and look again')
   const r=order(id)
   if(r.fund&&!r.settled&&ended(r,now))finish(r,now)
   return r
  }),
  orders:owner=>q("SELECT * FROM (SELECT * FROM orders WHERE owner=? AND status IN('proposed','sending','open') UNION SELECT * FROM (SELECT * FROM orders WHERE owner=? ORDER BY created DESC LIMIT 60)) ORDER BY created DESC").all(owner,owner).map(unpack),
  uidKnown:uid=>!!q('SELECT 1 FROM orders WHERE uid=?').get(uid),
  // Orders to ask CoW Protocol about. A limit order waits for days, so it is looked at every five minutes at most.
  // One that CoW had no record of (lost) is asked about for one more hour, and so is a filled one whose transaction is still missing.
  waitingOrders:(n,now)=>q("SELECT * FROM orders WHERE (status IN('sending','open') OR updated>? AND (status='failed' AND json_extract(body,'$.lost') OR status='filled' AND json_extract(body,'$.tx') IS NULL)) AND (days IS NULL OR looked<=?) ORDER BY looked LIMIT ?").all(now-3600000,now-300000,n).map(unpack),
  touchOrder:(id,now)=>q('UPDATE orders SET looked=? WHERE id=?').run(now,id),
  // Orders that were never signed are dropped a month after they ended. A signed one has a uid and stays.
  endIdeas(ideas,drafts,now){q("UPDATE orders SET status='expired',updated=? WHERE status='proposed' AND created<?").run(now,ideas);q("DELETE FROM orders WHERE status='prepared' AND updated<?").run(drafts);q("DELETE FROM orders WHERE uid IS NULL AND status IN('declined','expired') AND updated<?").run(now-30*86400000)},
  alive:()=>q('SELECT 1 one').get().one===1,
  copyTo:file=>db.prepare('VACUUM INTO ?').run(file),
  // sessions: only a digest of the cookie is stored
  session(token,now){return token&&q('SELECT owner,address FROM sessions WHERE token=? AND until>?').get(digest(token),now)},
  login(owner,address,until){const token=randomBytes(32).toString('hex');q('INSERT INTO sessions VALUES(?,?,?,?)').run(digest(token),owner,address,until);return token},
  logout(token){if(token)q('DELETE FROM sessions WHERE token=?').run(digest(token))},
  sweep(now){q('DELETE FROM sessions WHERE until<=?').run(now);q('DELETE FROM calls WHERE at<?').run(now-30*86400000);q('DELETE FROM requests WHERE at<?').run(now-30*86400000);q('DELETE FROM chats WHERE day<?').run(new Date(now-30*86400000).toISOString().slice(0,10))},
  // agent keys: shown once, stored as a digest
  issueKey({owner,name,scopes,fund=null,until,now}){
   const id=randomBytes(6).toString('hex'),token='mrv_'+randomBytes(32).toString('hex')
   q('INSERT INTO keys(id,owner,name,hash,scopes,fund,created,until) VALUES(?,?,?,?,?,?,?,?)').run(id,owner,name,digest(token),scopes.join(' '),fund,now,until)
   return {id,token}
  },
  key(token,now){
   const k=q('SELECT id,owner,name,scopes,fund,until FROM keys WHERE hash=? AND revoked IS NULL AND until>?').get(digest(token),now)
   if(!k)return null
   q('UPDATE keys SET used=? WHERE id=?').run(now,k.id)
   return {...k,scopes:k.scopes.split(' ')}
  },
  // The chat on the site works under a key nobody holds: its secret is thrown away here. The person sees its calls in the journal.
  chatKey(owner,now){
   const read=()=>q('SELECT id,owner,name,scopes,fund,until FROM keys WHERE owner=? AND chat=1 AND until>?').get(owner,now)
   let k=read()
   if(!k){q('INSERT INTO keys(id,owner,name,hash,scopes,fund,created,until,chat) VALUES(?,?,?,?,?,NULL,?,?,1)').run(randomBytes(6).toString('hex'),owner,'Chat on the site',digest(randomBytes(32).toString('hex')),'read manage propose',now,now+7*86400000);k=read()}
   return {...k,scopes:k.scopes.split(' ')}
  },
  // How much the chat was used: messages per person, and millionths of a dollar.
  chatUse:(day,owner)=>q('SELECT n,micro FROM chats WHERE day=? AND owner=?').get(day,owner)||{n:0,micro:0},
  chatSpent:day=>q('SELECT coalesce(sum(micro),0) s FROM chats WHERE day=?').get(day).s/1e6,
  chatAsk(day,owner){q('INSERT INTO chats VALUES(?,?,1,0) ON CONFLICT(day,owner) DO UPDATE SET n=n+1').run(day,owner)},
  chatPay(day,owner,micro){q('INSERT INTO chats VALUES(?,?,0,?) ON CONFLICT(day,owner) DO UPDATE SET micro=micro+excluded.micro').run(day,owner,micro)},
  keys:(owner,now)=>q('SELECT id,name,scopes,fund,created,until,used FROM keys WHERE chat=0 AND owner=? AND revoked IS NULL AND until>? ORDER BY created DESC,id').all(owner,now).map(k=>({...k,scopes:k.scopes.split(' ').filter(s=>s!=='trade')})),
  revokeKey:(owner,id,now)=>q('UPDATE keys SET revoked=? WHERE id=? AND owner=? AND revoked IS NULL').run(now,id,owner).changes===1,
  logCall:(key,at,tool,fund,ok,note)=>q('INSERT INTO calls VALUES(?,?,?,?,?,?)').run(key,at,tool,fund??null,+ok,note.slice(0,200)),
  calls:owner=>q('SELECT c.at,c.tool,c.fund,c.ok,c.note,k.name FROM calls c JOIN keys k ON k.id=c.key WHERE k.owner=? ORDER BY c.at DESC,c.rowid DESC LIMIT 40').all(owner).map(c=>({...c,ok:!!c.ok})),
  // A retried request gets the first answer instead of a second trade.
  answered(key,request,body){
   const r=q('SELECT body,reply FROM requests WHERE key=? AND request=?').get(key,request)
   if(r&&r.body!==digest(body))throw new Conflict('This requestId was already used for a different request')
   return r?{...JSON.parse(r.reply),repeated:true}:null
  },
  answer:(key,request,body,reply,now)=>q('INSERT INTO requests VALUES(?,?,?,?,?)').run(key,request,digest(body),JSON.stringify(reply),now),
  watchlist:owner=>q('SELECT fund FROM watch WHERE owner=?').all(owner).map(r=>r.fund),
  toggle(owner,id){if(!q('DELETE FROM watch WHERE owner=? AND fund=?').run(owner,id).changes)q('INSERT INTO watch VALUES(?,?)').run(owner,id)},
  count:owner=>q("SELECT count(*) n FROM funds WHERE real=1 AND owner=? AND status<>'closed'").get(owner).n,
  create({owner,name,budget,config,now,agent,done}){
   const id=randomBytes(8).toString('hex')
   tx(()=>{
    q("INSERT INTO funds(id,owner,name,public,status,budget,revision,state,created,real) VALUES(?,?,?,0,'active',?,1,?,?,1)").run(id,owner,name,budget,JSON.stringify(newState(budget)),now)
    q('INSERT INTO revisions VALUES(?,?,?,?,?)').run(id,1,JSON.stringify(config),digest(config),now)
    append(id,1,now,[{kind:'manager',reason:'Fund opened. Its cash stays in the wallet of the owner.',budget,configHash:digest(config),...(agent?{agent}:{})}])
    q('INSERT INTO nav VALUES(?,?,?)').run(id,now,budget)
    done?.(id)
   })
   return fund(id)
  },
  revise(id,config,expected,now,{agent,why}={}){return tx(()=>{
   const f=fund(id)
   if(f.status==='closed')throw new Conflict('This fund is closed')
   if(f.revision!==expected)throw new Conflict('The rules changed in another tab. Reload and try again')
   const hash=digest(config)
   if(hash===f.configHash)throw new Conflict('Nothing changed')
   f.revision++
   q('INSERT INTO revisions VALUES(?,?,?,?,?)').run(id,f.revision,JSON.stringify(config),hash,now)
   const keep=new Set(config.rules.map(r=>digest(r).slice(0,16))) // unchanged rules keep their schedule
   for(const box of [f.state.rules,f.state.said])for(const k of Object.keys(box))if(!keep.has(k))delete box[k]
   write(f)
   append(id,f.revision,now,[{kind:'manager',reason:'Rules changed to revision '+f.revision+'.'+(why?' '+why:''),configHash:hash,...(agent?{agent}:{})}])
   takeBack(loose(id).filter(r=>r.rule&&!keep.has(r.rule)),'The rule behind it was changed',now)
   return fund(id)
  })},
  setStatus(id,status,now,{agent,why}={}){return tx(()=>{
   const f=fund(id)
   if(f.status==='closed')throw new Conflict('This fund is closed')
   if(f.status===status)return f
   f.status=status
   if(status==='active')f.state.peak=0 // the drawdown limit restarts from the value at resume
   write(f)
   append(id,f.revision,now,[{kind:'manager',reason:agent?'Fund paused by an AI agent. '+why:{active:'Fund resumed by its owner.',paused:'Fund paused by its owner.',closed:'Fund closed by its owner.'}[status],...(agent?{agent}:{})}])
   // A paused fund buys nothing more. A sale that already waits may still protect it, a closed fund drops everything unsigned.
   if(status!=='active')takeBack(loose(id).filter(r=>status==='closed'||r.side==='buy'),'The fund is '+status,now)
   return fund(id)
  })},
  // Reads, decides and writes inside one transaction, so a crash cannot leave an order without its receipt.
  // An event of the kind 'order' becomes an order that waits for the owner.
  run(id,now,decide){return tx(()=>{
   const f=fund(id)
   if(f?.status!=='active')return 0
   const result=decide(f)
   if(!result)return 0
   const {halt,total}=result,gone=[]
   if(halt)f.status='paused'
   write(f)
   const events=result.events.map(({micro,...e})=>{
    if(e.kind!=='order')return e
    if(e.exit)gone.push(...loose(id).filter(r=>r.symbol===e.symbol))
    const amount=e.side==='buy'?(e.cents/100).toFixed(2):(micro/1e6).toFixed(6).replace(/\.?0+$/,'')
    return {...e,amount,order:insert({owner:f.owner,agent:e.agent,reason:e.reason,symbol:e.symbol,side:e.side,amount,status:'proposed',fund:id,rule:e.rule,exit:e.exit},now)}
   })
   append(id,f.revision,now,events)
   takeBack(gone,'A protective sale took its place',now)
   if(halt)takeBack(loose(id).filter(r=>r.side==='buy'),'The fund is paused',now)
   const last=q('SELECT max(at) at FROM nav WHERE fund=?').get(id).at
   if(now-last>=300000)q('INSERT INTO nav VALUES(?,?,?)').run(id,now,total)
   return events
  })},
  active:()=>q("SELECT id,owner FROM funds WHERE real=1 AND status='active'").all(),
  owned:owner=>q(select+'WHERE f.real=1 AND f.owner=? ORDER BY f.created DESC').all(owner).map(inflate),
  trades:(id,since=0)=>q("SELECT count(*) n,coalesce(sum(cents),0) cents,max(at) last FROM receipts WHERE kind='trade' AND fund=? AND at>=?").get(id,since),
  receipts:(id,before=Number.MAX_SAFE_INTEGER,limit=50)=>q('SELECT body,prev,hash FROM receipts WHERE fund=? AND seq<? ORDER BY seq DESC LIMIT ?').all(id,before,limit).map(r=>({...JSON.parse(r.body),prev:r.prev,hash:r.hash})),
  nav:(id,limit=2000)=>q('SELECT at,cents FROM (SELECT at,cents FROM nav WHERE fund=? ORDER BY at DESC LIMIT ?) ORDER BY at').all(id,limit).map(r=>[r.at,r.cents]),
  verify(id){
   let prev='0'.repeat(64),seq=0
   for(const r of q('SELECT seq,at,kind,cents,body,prev,hash FROM receipts WHERE fund=? ORDER BY seq').iterate(id)){
    const body=JSON.parse(r.body)
    if(r.seq!==++seq||body.seq!==seq||body.at!==r.at||body.kind!==r.kind||(body.cents??null)!==r.cents||r.prev!==prev||digest({body,prev})!==r.hash)return {ok:false,brokenAt:seq}
    prev=r.hash
   }
   return {ok:true,receipts:seq,head:prev}
  },
  _db:db
 }
}
