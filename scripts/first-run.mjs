// The page opens on saved quotes until live ones arrive. They are not shipped with the code, so the first start downloads them.
import {existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../',import.meta.url)),has=f=>existsSync(cwd+'public/'+f)
if(!has('snapshot.js')||!has('bars.js')){
 console.log('First start: saving recent quotes from Yahoo Finance…')
 try{
  execFileSync(process.execPath,['markets.mjs','--snapshot'],{cwd,stdio:['ignore','ignore','inherit']})
  execFileSync(process.execPath,['candles.mjs','--save-bars'],{cwd,stdio:['ignore','ignore','inherit']})
 }catch{}
 if(!has('snapshot.js')||!has('bars.js')){console.error('Could not reach Yahoo Finance. Check the connection and run npm start again.');process.exit(1)}
}
