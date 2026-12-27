// Cards: the answer of a tool drawn inside the chat, for AI clients that support MCP Apps (extension io.modelcontextprotocol/ui, 2026-01-26).
// The drawing code is public/cards.js, the same file the site uses. Every answer still has its full text, so other clients lose nothing.
import {readFileSync} from 'node:fs'
const read=(f,as='utf8')=>readFileSync(new URL('../public/'+f,import.meta.url),as)
export const CARD_TOOLS=['token_quote','round_trip','buy_check','compare_tokens','token_radar','moves_together','mrvt_ledger','burn_preview']
export const CARD_MIME='text/html;profile=mcp-app'
const uri=name=>'ui://merovant/'+name
// Both the current key and the older flat one, which some clients still read.
export const cardOf=name=>CARD_TOOLS.includes(name)?{_meta:{ui:{resourceUri:uri(name)},'ui/resourceUri':uri(name)}}:{}
const JS=read('cards.js'),BRIDGE=read('card-bridge.js'),CSS=read('cards.css').replace('url(lake-card.webp)','url(data:image/webp;base64,'+read('lake-card.webp','base64')+')')
for(const s of [JS,BRIDGE])if(/<\/script|<!--/i.test(s))throw Error('A card script would end its own tag')
export const cardPage=(name,site)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Merovant</title><style>
@font-face{font-family:Instrument;src:url(${site}/instrument-serif-regular.woff2?v=6) format("woff2")}@font-face{font-family:Instrument;font-style:italic;src:url(${site}/instrument-serif-italic.woff2?v=6) format("woff2")}@font-face{font-family:Jet;font-weight:100 800;src:url(${site}/jetbrains-mono-latin-wght-normal.woff2?v=6) format("woff2")}
html,body{margin:0;background:transparent}
${CSS}</style></head><body data-tool="${name}" data-site="${site}"><div id="card"></div><script>${JS}</script><script>${BRIDGE}</script></body></html>`
export function cardResources(server,site){
 // Fonts are the only thing a card loads, and only from this site. It calls no address by itself.
 const ui={csp:{resourceDomains:[site]},prefersBorder:false}
 for(const name of CARD_TOOLS)server.registerResource('card-'+name.replaceAll('_','-'),uri(name),{title:'Card for '+name,description:'Shows the answer of '+name+' in the chat.',mimeType:CARD_MIME,_meta:{ui}},u=>({contents:[{uri:u.href,mimeType:CARD_MIME,text:cardPage(name,site),_meta:{ui}}]}))
}
