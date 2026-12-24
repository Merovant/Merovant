// The Merovant skill: one Markdown file that teaches an AI agent how to work here. Served as text, as an MCP resource and as a zip for Claude.
import {readFileSync} from 'node:fs'
import {crc32} from 'node:zlib'
export const SKILL=readFileSync(new URL('../public/skill/merovant/SKILL.md',import.meta.url),'utf8').replace(/\r\n/g,'\n')
// A zip with one stored file and a fixed date, so the same text always gives the same bytes.
export function zip(path,text){
 const name=Buffer.from(path),data=Buffer.from(text),head=Buffer.alloc(26)
 head.writeUInt16LE(20,0);head.writeUInt16LE(0x5c21,8);head.writeUInt32LE(crc32(data),10)
 head.writeUInt32LE(data.length,14);head.writeUInt32LE(data.length,18);head.writeUInt16LE(name.length,22)
 const local=Buffer.concat([Buffer.from('PK\x03\x04','latin1'),head,name,data])
 const central=Buffer.concat([Buffer.from('PK\x01\x02\x14\x00','latin1'),head,Buffer.alloc(14),name])
 const end=Buffer.alloc(22);end.write('PK\x05\x06',0,'latin1')
 end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(local.length,16)
 return Buffer.concat([local,central,end])
}
export const SKILL_ZIP=zip('merovant/SKILL.md',SKILL)
