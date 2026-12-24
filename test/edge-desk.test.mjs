// The life of an order when two things happen at once: a page that polls, a sweep, a cancellation and a fill.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Wallet} from 'ethers'
import {createDesk} from '../server/desk.mjs'
import {openStore} from '../server/store.mjs'
import {exchange} from './help.mjs'
const quiet={log(){},warn(){},error(){}},E18=10n**18n,T=Date.UTC(2026,11,21,15)
function desk(t){
 const env={t:T,state:'open',sent:0,gate:null}
 const cow={send:async()=>{env.sent++},cancel:async()=>{await env.cancel?.()},txOf:async()=>null,look:async()=>{await env.gate;return env.state===null?null:{status:env.state,...(env.state==='fulfilled'?{sold:'100000000',bought:String(E18)}:{})}}}
 const store=openStore(':memory:');t.after(()=>store.close())
 const made=createDesk({store,swap:exchange({cow,offer:async()=>({signed:{buyAmount:String(E18),id:1},fairUsd:100,view:{verdict:'ok'}})}),now:()=>env.t,log:quiet})
 const wallet=Wallet.createRandom(),owner=wallet.address.toLowerCase()
 const sign=p=>{const {EIP712Domain,...types}=p.sign.types;return wallet.signTypedData(p.sign.domain,types,p.sign.message)}
 const draft=async()=>{env.t+=1000;const p=await made.prepare({address:owner,symbol:'NVDA',side:'buy',amount:'10',accepted:String(E18),eligible:true});return {id:p.id,signature:await sign(p),p}}
 const place=async()=>{const d=await draft();return made.submit({address:owner,id:d.id,signature:d.signature})}
 return {env,store,desk:made,owner,wallet,sign,draft,place}
}
const hold=env=>{let open;env.gate=new Promise(r=>open=r);return ()=>{env.gate=null;open()}}

test('two looks at a filled order at once both answer, and neither fails',async t=>{
 const s=desk(t),o=await s.place();s.env.state='fulfilled'
 const release=hold(s.env),both=[s.desk.update(s.owner,o.id),s.desk.update(s.owner,o.id)];release()
 assert.deepEqual((await Promise.all(both)).map(x=>x.status),['filled','filled'])
})
test('a page that polls while the sweep writes gets the written order',async t=>{
 const s=desk(t),o=await s.place();s.env.state='expired'
 const release=hold(s.env),page=s.desk.update(s.owner,o.id),sweep=s.desk.sweep();release()
 assert.equal((await page).status,'expired');await sweep;assert.equal(s.store.order(o.id).status,'expired')
})
test('a cancellation that loses to a fill says filled, not open',async t=>{
 const s=desk(t),o=await s.place(),text=s.desk.cancelText(s.owner,o.id),{EIP712Domain,...types}=text.sign.types,signature=await s.wallet.signTypedData(text.sign.domain,types,text.sign.message)
 // While the cancellation is on its way, the sweep sees the fill and writes it down.
 s.env.cancel=async()=>{s.env.state='fulfilled';await s.desk.sweep()}
 assert.equal((await s.desk.cancel(s.owner,o.id,signature)).status,'filled')
 await assert.rejects(s.desk.cancel(s.owner,o.id,signature),/not open/)
})
test('drafts made before the limit cannot be signed past it',async t=>{
 const s=desk(t),drafts=[]
 for(let i=0;i<22;i++)drafts.push(await s.draft())
 for(const d of drafts.slice(0,20))assert.equal((await s.desk.submit({address:s.owner,id:d.id,signature:d.signature})).status,'open')
 await assert.rejects(s.desk.submit({address:s.owner,id:drafts[20].id,signature:drafts[20].signature}),/20 open orders/)
 assert.equal(s.env.sent,20)
})
test('preparing an order twice leaves only the newer text good',async t=>{
 const s=desk(t),idea=s.desk.propose({owner:s.owner,agent:'Scout',reason:'A small first position.',symbol:'NVDA',side:'buy',amount:'10'})
 const get=async()=>{s.env.t+=1000;return s.desk.prepare({address:s.owner,id:idea.id,accepted:String(E18),eligible:true})}
 const first=await get(),second=await get()
 await assert.rejects(s.desk.submit({address:s.owner,id:idea.id,signature:await s.sign(first)}),/does not match/)
 assert.equal((await s.desk.submit({address:s.owner,id:idea.id,signature:await s.sign(second)})).status,'open');assert.equal(s.env.sent,1)
})
