// Asks a live site three questions and fails if an answer is missing. GitHub runs it on a schedule and emails the owner when it fails.
// Run: node scripts/uptime.mjs https://your.domain
const site=(process.argv[2]||'http://127.0.0.1:48163').replace(/\/$/,''),wait=ms=>new Promise(r=>setTimeout(r,ms))
const ask=async(path,options)=>{const r=await fetch(site+path,{...options,signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('HTTP '+r.status);return r}
const checks={
 'site opens':async()=>{if(!(await (await ask('/')).text()).includes('Merovant'))throw Error('unexpected page')},
 'server, rules and backups':async()=>{const h=await (await ask('/healthz')).json();if(!h.ok||h.rules==='late'||h.backup==='late')throw Error(JSON.stringify(h))},
 'token quote':async()=>{const r=await ask('/api/v1/tokens/quote',{method:'POST',headers:{origin:site,'content-type':'application/json'},body:JSON.stringify({symbol:'NVDA',side:'buy',amount:'100'})});if(!((await r.json()).get?.amount>0))throw Error('no quote')}
}
for(const [name,run] of Object.entries(checks)){
 let error
 // One slow answer is not an outage: three tries, twenty seconds apart.
 for(let i=0;i<3;i++){if(i)await wait(20000);try{await run();error=null;break}catch(e){error=e}}
 console.log((error?'FAILED ':'ok     ')+name+(error?': '+error.message:''))
 if(error)process.exitCode=1
}
