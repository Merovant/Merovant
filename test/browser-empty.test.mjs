// A first start without internet: no saved prices and no candles. Every view still opens and says so.
import test from 'node:test'
import assert from 'node:assert/strict'
import {browser,settle} from './browser-help.mjs'
const empty={'snapshot.js':'const snapshot=[]','bars.js':'const barSnapshot={}'}
const words=p=>[...p.writes,...['asof','barSource','tickerNote','plotState'].map(id=>p.$(id).textContent)].join('\n')
const honest=p=>assert.doesNotMatch(words(p),/Invalid Date|\bNaN\b|Infinity|\$undefined|>undefined<|\$0\.00/)
const views=['','#explore','#catalog','#equities','#trade/NVDA','#portfolio','#mcp','#docs','#build','#control']
async function walk(p){
 for(const hash of views){p.window.location.hash=hash;p.run('route()');await settle(5)}
 p.run(`window.syncDesk();drawTokens();chapter(1);$('sort').value='day';renderDirectory();showBars(true);miniBars();readBar(3);ticker();book()`)
 await p.run('refresh()');await settle();p.stop()
}
test('with nothing saved and no server every view opens and says prices are not available',async()=>{
 const p=browser({stubs:empty});await walk(p);honest(p)
 assert.match(words(p),/Prices are not available right now/);assert.match(words(p),/Candles for NVDA are not available right now/)
 assert.match(p.$('asof').textContent,/not available/);assert.match(p.$('tickerNote').textContent,/not available/)
})
test('the console answers from empty saved prices without a crash',async()=>{
 const p=browser({stubs:empty})
 assert.equal(p.run(`savedAnswer('quote',{symbols:['NVDA']}).quotes[0].error`),'No saved price')
 assert.throws(()=>p.run(`savedAnswer('session',{})`),/No saved prices/)
})
test('candles that arrive later replace the empty state',async()=>{
 const bar=i=>[1797500000+i*300,100,101,99,100.5],p=browser({stubs:empty,answers:{'/api/bars/NVDA':Array.from({length:80},(_,i)=>bar(i))}})
 await p.run('loadBars()');await settle()
 assert.equal(p.$('plotState').innerHTML,'');assert.match(p.$('barSource').textContent,/May be delayed/);honest({writes:[p.$('ohlc').innerHTML],$:p.$})
})
