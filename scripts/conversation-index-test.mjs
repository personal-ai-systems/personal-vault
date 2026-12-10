import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,stat,symlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createVault} from '../lib/index.mjs';
import {digest} from '../integrations/codex/capture.mjs';
import {parseTranscript,parseChatgptExport} from '../integrations/codex/transcript.mjs';
import {refreshConversationIndex,validateConversationIndex,CONVERSATION_INDEX} from '../lib/conversation-index.mjs';
const legacy=(id,ms)=>`<!-- personal-vault-codex-session:${digest(id)} -->\n# Codex conversation\n\nSession: ${JSON.stringify(id)}\n`+ms.map(([role,turn,time,text])=>`\n<!-- personal-vault-codex-event:${digest(JSON.stringify([id,turn,role,text]))} -->\n## ${role} — ${time}\n\nProvenance: ${JSON.stringify({turnId:turn,contentSha256:digest(text)})}\n\n${text}\n`).join('');
async function fixture(fn){const root=await mkdtemp(path.join(tmpdir(),'pv-conversation-index-'));const v=createVault({root});try{await fn(root,v)}finally{await rm(root,{recursive:true,force:true})}}
const enable=(v,extra={})=>v.writeText('indexes/conversations/config.json',JSON.stringify({version:1,enabled:true,timeZone:'Australia/Sydney',titles:{chat:'Title / Привет'},...extra}));
const get=async v=>validateConversationIndex(JSON.parse((await v.readText(CONVERSATION_INDEX)).content));
async function rawHashes(root){const out={};async function walk(p){for(const d of await readdir(path.join(root,p),{withFileTypes:true})){if(d.isSymbolicLink())continue;const f=p+'/'+d.name;if(d.isDirectory())await walk(f);else out[f]=digest(await readFile(path.join(root,f)))}}await walk('raw');return out;}

test('disabled by default: no source read or index creation',()=>fixture(async(root,v)=>{await v.writeText('raw/kept.md','# Keep');assert.deepEqual(await refreshConversationIndex({vault:v}),{enabled:false,changed:false});await assert.rejects(()=>v.readText(CONVERSATION_INDEX));}));
test('all months group by message time, preserve exact content and raw/assets, deduplicate exact events',()=>fixture(async(root,v)=>{
 await enable(v);
 const text=legacy('chat',[['user','one','2026-10-31T12:59:59Z','Question\n'],['assistant','one','2026-10-31T13:00:01Z','Answer\n\n'],['user','two','2026-12-09T00:00:00Z','New month.']]);
 await v.writeText('raw/2026/01/old.md',text);await v.writeText('raw/duplicate.md',text);await v.writeText('raw/old.assets/original.md','Attachment unchanged.');const before=await rawHashes(root);
 const result=await refreshConversationIndex({vault:v});assert.equal(result.days,3);assert.equal(result.counts.datedMessages,3);assert.equal(result.counts.duplicateEvents,3);
 const index=await get(v);assert.deepEqual(index.groups.map(g=>g.date),['2026-12-09','2026-11-01','2026-10-31']);
 assert.ok(index.groups.every(g=>g.path.includes('Title   Привет')===false&&!g.path.includes('Title /')));
 for(const g of index.groups)for(const m of g.messages){const text=(await v.readText(m.sourcePath)).content;assert.equal(digest(text.slice(m.contentStart,m.contentEnd)),m.contentSha256);}
 assert.deepEqual(await rawHashes(root),before);assert.equal(result.rawWrites,0);
 const bytes=(await v.readText(CONVERSATION_INDEX)).content;assert.ok(!bytes.includes('Question\\n'));assert.ok(!bytes.includes('Answer\\n'));
}));
test('service prompt and paired assistant are excluded even in separate source files; meaningful versions retained',()=>fixture(async(root,v)=>{
 await enable(v);
 await v.writeText('raw/a.md',legacy('chat',[['user','service','2026-12-09T00:00:00Z','<heartbeat>Automatic</heartbeat>'],['user','real','2026-12-09T00:01:00Z','Original']]));
 await v.writeText('raw/b.md',legacy('chat',[['assistant','service','2026-12-09T00:02:00Z','Machine reply'],['user','real','2026-12-09T00:01:00Z','Corrected']]));
 const r=await refreshConversationIndex({vault:v});assert.equal(r.counts.serviceMessages,2);assert.equal(r.counts.datedMessages,2);assert.equal(r.counts.multipleVersions,1);assert.equal((await get(v)).groups[0].messages.length,2);
}));

test('reference wrappers preserve real replies and same-turn dialogue across source files',()=>fixture(async(root,v)=>{
 await enable(v);
 const reply='<send_user_message_question_reply>\n[{"question":"How long?","answer":"Six months"}]\n</send_user_message_question_reply>';
 await v.writeText('raw/reference.md',legacy('chat',[['user','shared','2026-12-10T00:00:00Z','## Referenced ChatGPT conversation:\nEarlier context.']]));
 await v.writeText('raw/dialogue.md',legacy('chat',[
  ['user','shared','2026-12-10T00:00:01Z',reply],['user','shared','2026-12-10T00:00:02Z','I want a six-month stay.'],
  ['assistant','shared','2026-12-10T00:00:03Z','## Referenced ChatGPT conversation:\nAn example in my genuine answer.'],
 ]));
 const before=await rawHashes(root);const result=await refreshConversationIndex({vault:v});
 assert.equal(result.counts.serviceMessages,1);assert.equal(result.counts.datedMessages,3);
 assert.deepEqual((await get(v)).groups[0].messages.map(m=>m.role),['user','user','assistant']);
 assert.deepEqual(await rawHashes(root),before);
}));

test('an earlier classifier cache is reparsed even when source bytes and timestamps are unchanged',()=>fixture(async(root,v)=>{
 await enable(v);
 await v.writeText('raw/internal.md',legacy('chat',[['user','internal','2026-12-10T00:00:00Z','Consolidate the supplied rollout summaries into `memory_summary.md`']]));
 const before=await rawHashes(root);const now=new Date();await refreshConversationIndex({vault:v,now});
 const p='indexes/conversations/source-cache.json';
 for(const field of ['classificationVersion','parserVersion']) {
  const cache=JSON.parse((await v.readText(p)).content);
  cache[field]=0;for(const s of cache.sources)for(const m of s.messages)m.service=false;
  cache.contentSha256=digest(JSON.stringify(cache.sources));await v.writeText(p,JSON.stringify(cache),true);
  const result=await refreshConversationIndex({vault:v,now:new Date(+now+1000)});
  assert.equal(result.readFiles,1,field);assert.equal(result.reusedFiles,0);assert.equal((await get(v)).groups.length,0);
 }
 assert.deepEqual(await rawHashes(root),before);
}));
test('unknown dates and broken hashes are withheld; unknown titles and channels stay explicit',()=>fixture(async(root,v)=>{
 await enable(v,{titles:{}});await v.writeText('raw/old.md','---\nsource: codex-jsonl\n---\n# Old export\nNo times.');
 await v.writeText('raw/bad.md',legacy('chat',[['user','one','2026-12-09T00:00:00Z','Original']]).replace('Original','Edited'));
 await v.writeText('raw/export.md','---\nsource: chatgpt-export\nconversation_id: "bulk"\ntitle: "Bulk"\nmessage_count: 2\n---\n\n# Bulk\n\n## User (2026-09-01T00:00:00Z)\n\nQuestion\n\n## Assistant (2026-09-01T00:01:00Z)\n\nAnswer\n\n');
 const r=await refreshConversationIndex({vault:v});assert.equal(r.counts.datedMessages,2);assert.equal(r.counts.unverifiedMessages,1);assert.equal(r.counts.assistantChannelUnknown,1);assert.ok((await get(v)).gaps.some(g=>g.path==='raw/old.md'));
 const source=(await v.readText('raw/export.md')).content;for(const m of parseChatgptExport(source).messages)assert.equal(source.slice(m.contentStart,m.contentEnd),m.content);
}));
test('incremental refresh reuses parsed locators and finds edits, additions and removals without source writes',()=>fixture(async(root,v)=>{
 await enable(v);await v.writeText('raw/a.md',legacy('chat',[['user','one','2026-12-09T00:00:00Z','First']]));
 const a=await refreshConversationIndex({vault:v});const stamp=(await stat(v.resolvePath(CONVERSATION_INDEX))).mtimeMs;
 const b=await refreshConversationIndex({vault:v});assert.equal(b.changed,false);assert.equal(b.readFiles,0);assert.equal(b.reusedFiles,1);assert.equal((await stat(v.resolvePath(CONVERSATION_INDEX))).mtimeMs,stamp);
 await v.writeText('raw/a.md',legacy('chat',[['user','one','2026-12-09T00:00:00Z','Edited']]),true);
 const c=await refreshConversationIndex({vault:v});assert.equal(c.readFiles,1);assert.notEqual(c.indexRevision,a.indexRevision);
 const prev=JSON.parse((await v.readText('indexes/conversations/previous.json')).content);assert.equal(prev.contentSha256,a.indexRevision);
 await v.writeText('raw/b.md',legacy('other',[['user','two','2026-10-01T00:00:00Z','Another']]));assert.equal((await refreshConversationIndex({vault:v})).counts.datedMessages,2);
 await v.archive('raw/b.md');assert.equal((await refreshConversationIndex({vault:v})).counts.datedMessages,1);
}));
test('racing source edit leaves prior index unchanged and next refresh recovers',()=>fixture(async(root,v)=>{
 await enable(v);await v.writeText('raw/a.md',legacy('chat',[['user','one','2026-12-09T00:00:00Z','First']]));await refreshConversationIndex({vault:v});const before=(await v.readText(CONVERSATION_INDEX)).content;
 await assert.rejects(()=>refreshConversationIndex({vault:v,beforePublish:()=>v.appendText('raw/a.md','\nChanged externally.')}),/source changed before publication/);
 assert.equal((await v.readText(CONVERSATION_INDEX)).content,before);await refreshConversationIndex({vault:v});
}));
test('protected paths and symlinks are not read and cache corruption is rebuilt',()=>fixture(async(root,v)=>{
 await enable(v,{metadataOnly:['raw/protected']});await v.writeText('raw/protected/never.md','# private');await v.writeText('raw/a.md',legacy('chat',[['user','one','2026-12-09T00:00:00Z','Okay']]));await symlink(v.resolvePath('raw/protected'),v.resolvePath('raw/link'));
 const reads=[];const wrapped={...v,readText:p=>{reads.push(p);return v.readText(p)}};await refreshConversationIndex({vault:wrapped});assert.ok(!reads.includes('raw/protected/never.md'));assert.ok(!(await get(v)).sources.some(s=>s.path.includes('protected')));
 const cache=JSON.parse((await v.readText('indexes/conversations/source-cache.json')).content);cache.sources[0].messages=[];await v.writeText('indexes/conversations/source-cache.json',JSON.stringify(cache),true);const r=await refreshConversationIndex({vault:v});assert.equal(r.readFiles,1);assert.equal(r.counts.datedMessages,1);
}));
test('same titles stay separate by stable identity and index corruption fails closed',()=>fixture(async(root,v)=>{
 await enable(v,{titles:{a:'Same',b:'Same'}});for(const id of ['a','b'])await v.writeText(`raw/${id}.md`,legacy(id,[['user','one','2026-12-09T00:00:00Z','Question']]));await refreshConversationIndex({vault:v});const i=await get(v);assert.equal(new Set(i.groups.map(g=>g.path)).size,2);i.groups[0].title='Tampered';assert.throws(()=>validateConversationIndex(i),/integrity/);
}));
