// The page opens on saved quotes until live ones arrive. They are not shipped with the code, so the first start downloads them.
// Without a connection the server starts anyway with empty files, and the next start tries again.
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('../',import.meta.url))
const files=[
 {file:'public/snapshot.js',empty:'const snapshot=[]',args:['markets.mjs','--snapshot']},
 {file:'public/bars.js',empty:'const barSnapshot={}',args:['candles.mjs','--save-bars']}
]
const missing=({file,empty})=>{try{return readFileSync(cwd+file,'utf8')===empty}catch{return true}}
const wanted=files.filter(missing)
if(wanted.length){
 console.log('Saving recent quotes from Yahoo Finance…')
 for(const f of wanted){
  try{execFileSync(process.execPath,f.args,{cwd,stdio:'ignore',timeout:60000})}catch{}
  if(missing(f)){
   writeFileSync(cwd+f.file,f.empty)
   console.warn('Could not reach Yahoo Finance for '+f.file+'. The server starts without saved quotes. Restart it when you are online.')
  }
 }
}
