// One checked copy of the database a day, the last seven kept next to it. Same disk: it helps against mistakes, not against a lost server.
import {mkdirSync,existsSync,readdirSync,renameSync,rmSync,chmodSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
const NAME=/^merovant-\d{4}-\d{2}-\d{2}\.db$/,DAY=86400000
export function createBackups({store,dir,keep=7,now=Date.now,log=console}){
 mkdirSync(dir,{recursive:true})
 const list=()=>readdirSync(dir).filter(f=>NAME.test(f)).sort()
 function run(){
  const file=join(dir,'merovant-'+new Date(now()).toISOString().slice(0,10)+'.db'),part=file+'.part'
  if(existsSync(file))return false
  try{
   rmSync(part,{force:true})
   store.copyTo(part)
   const db=new DatabaseSync(part,{readOnly:true})
   try{if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('The copy is damaged')}finally{db.close()}
   chmodSync(part,0o600);renameSync(part,file)
   for(const old of list().slice(0,-keep))rmSync(join(dir,old))
   return true
  }catch(e){log.error('backup',e.message);rmSync(part,{force:true});return false}
 }
 // Fresh means a copy from the last two days exists.
 const fresh=()=>{const last=list().at(-1);return !!last&&statSync(join(dir,last)).size>0&&now()-Date.parse(last.slice(9,19))<2*DAY}
 return {run,list,fresh}
}
