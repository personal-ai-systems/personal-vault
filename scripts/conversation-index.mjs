#!/usr/bin/env node
// Explicit opt-in publication. Does not move, rewrite or delete source files.
import { readFile } from 'node:fs/promises';
import { createVault } from '../lib/index.mjs';
import { refreshConversationIndex } from '../lib/conversation-index.mjs';
const args=process.argv.slice(2),options={};
while(args.length){const key=args.shift(),value=args.shift();if(!['--root','--enable','--titles','--time-zone','--metadata-only'].includes(key)||!value)throw Error('Use --root PATH [--enable true --titles JSON --time-zone IANA] [--metadata-only PREFIX].');if(key==='--metadata-only')(options.metadataOnly||=[]).push(value);else options[key.slice(2)]=value;}
if(!options.root)throw Error('Select an explicit existing Vault with --root.');
const vault=createVault({root:options.root});
if(options.enable!==undefined){
 if(options.enable!=='true')throw Error('--enable accepts true only; disabling uses the readable config.');
 let old=null;try{old=JSON.parse((await vault.readText('indexes/conversations/config.json')).content);}catch(e){if(e.code!=='ENOENT')throw e;}
 const config={...old,version:1,enabled:true,timeZone:options['time-zone']||old?.timeZone||'Australia/Sydney',titles:options.titles?JSON.parse(await readFile(options.titles,'utf8')):old?.titles||{},metadataOnly:options.metadataOnly||old?.metadataOnly||[]};
 const text=JSON.stringify(config,null,2)+'\n';
 if(old)await vault.writeText('indexes/conversations/config.json',text,true);else await vault.writeText('indexes/conversations/config.json',text);
}
console.log(JSON.stringify(await refreshConversationIndex({vault,metadataOnly:options.metadataOnly})));
