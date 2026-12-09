import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,readdir,writeFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createVault} from '../lib/index.mjs';
import {captureEvent,digest} from '../integrations/codex/capture.mjs';
import {parseTranscript} from '../integrations/codex/transcript.mjs';
import {conversationDryRun} from '../integrations/codex/conversation-dry-run.mjs';
async function fixture(run){const root=await mkdtemp(path.join(tmpdir(),'pv-daily-dry-run-'));const vault=createVault({root});try{await run(root,vault)}finally{await rm(root,{recursive:true,force:true})}}
const legacy=(id,messages)=>`<!-- personal-vault-codex-session:${digest(id)} -->\n# Codex conversation\n\nSession: ${JSON.stringify(id)}\n`+messages.map(([role,turn,time,content])=>`\n<!-- personal-vault-codex-event:${digest(JSON.stringify([id,turn,role,content]))} -->\n## ${role} — ${time}\n\nProvenance: ${JSON.stringify({turnId:turn,contentSha256:digest(content)})}\n\n${content}\n`).join('');
async function snapshot(root){const data={};async function walk(p){for(const d of await readdir(p,{withFileTypes:true})){if(d.isSymbolicLink())continue;const f=path.join(p,d.name);if(d.isDirectory())await walk(f);else data[path.relative(root,f)]=digest(await readFile(f))}}await walk(root);return data}

test('legacy parsing preserves exact trailing newlines and verifies message identities',()=>{
 const text=legacy('chat',[['user','one','2026-12-09T00:00:00Z','Unicode — привет\n'],['assistant','one','2026-12-09T00:01:00Z','The answer.']]);
 const parsed=parseTranscript(text);assert.deepEqual(parsed.errors,[]);assert.equal(parsed.messages.length,2);assert.ok(parsed.messages.every(m=>m.validHash));assert.equal(parsed.messages[0].content,'Unicode — привет\n');
});
test('dry-run proposes only derived day indexes and leaves raw, assets and current index byte-identical',()=>fixture(async(root,vault)=>{
 const text=legacy('chat',[
  ['user','one','2026-12-09T12:59:59Z','Before midnight.'],['assistant','one','2026-12-09T13:00:01Z','After midnight.'],
  ['user','service','2026-12-09T00:00:00Z','<heartbeat>fixture</heartbeat>'],['assistant','service','2026-12-09T00:01:00Z','Automatic answer.']
 ]);
 await vault.writeText('raw/2026/11/old-session.md',text);await vault.writeText('raw/2026/11/duplicate.md',text);
 await vault.writeText('indexes/context-index/index.jsonl','existing index');
 await vault.writeText('raw/note.assets/attachment.md','do not inspect attachment bytes');
 const before=await snapshot(root);const r=await conversationDryRun({root,titles:{chat:'Actual title'}});
 assert.deepEqual(r.groups.map(g=>g.date),['2026-12-10','2026-12-09']);assert.equal(r.counts.datedMessages,2);assert.equal(r.counts.duplicateEvents,2);assert.equal(r.groups[0].title,'Actual title');
 assert.ok(r.proposedIndexWrites.every(p=>p.startsWith('indexes/conversations/by-day/')));assert.deepEqual(r.proposedRawWrites,[]);assert.equal(r.applied,false);assert.deepEqual(await snapshot(root),before);
}));
test('imports with missing message times, malformed sources and unknown notes are explicit gaps',()=>fixture(async(root,vault)=>{
 await vault.writeText('raw/import.md','---\nsource: openai-export\ncreated: 2026-12-09\n---\n# Existing chat\n## You\nNo individual timestamp.\n');
 await vault.writeText('raw/note.md','# My own note\nsource: openai-export\nThis is quoted text, not import metadata.');
 const corrupted=legacy('broken',[['user','one','2026-12-09T00:00:00Z','Original text.']]).replace('Original text.','Changed text.');
 await vault.writeText('raw/broken.md',corrupted);
 const r=await conversationDryRun({root});assert.equal(r.counts.importedWithoutMessageTimes,1);assert.equal(r.counts.otherMarkdown,1);assert.equal(r.counts.unverifiedMessages,1);assert.equal(r.groups.length,0);
 assert.equal(r.sources.find(s=>s.path==='raw/import.md').status,'message-dates-unavailable');
}));
test('new daily files remain readable by the same parser and unknown titles are labelled',()=>fixture(async(root,vault)=>{
 const event={hook_event_name:'UserPromptSubmit',session_id:'new',turn_id:'one',prompt:'A real question.'};
 const result=await captureEvent(vault,event,{timeZone:'Australia/Sydney',capture:{enabled:true}},new Date('2026-12-09T00:00:00Z'));
 const parsed=parseTranscript((await vault.readText(result.path)).content);assert.equal(parsed.title,'A real question.');assert.ok(parsed.messages[0].validHash);
 const r=await conversationDryRun({root});assert.equal(r.counts.datedMessages,1);assert.equal(r.groups[0].titleBasis,'first-message-preview');assert.equal(r.groups[0].messages[0].dateBasis,'observed-at');
}));
test('protected subtrees are metadata-only and symlinks are not read',()=>fixture(async(root,vault)=>{
 await vault.writeText('raw/protected/record.md','# Protected fixture');
 await symlink(path.join(root,'raw/protected/record.md'),path.join(root,'raw/link.md'));
 const accesses=[];const r=await conversationDryRun({root,metadataOnly:['raw/protected'],vaultFactory:opts=>{const v=createVault(opts);return {...v,readText:p=>{accesses.push(p);return v.readText(p)}}}});
 assert.equal(r.counts.metadataOnly,1);assert.deepEqual(accesses,[]);
}));
test('a concurrent source change is withheld from the proposal instead of publishing stale locators',()=>fixture(async(root,vault)=>{
 const file='raw/source.md';await vault.writeText(file,legacy('chat',[['user','one','2026-12-09T00:00:00Z','Original.']]));
 let n=0;const r=await conversationDryRun({root,vaultFactory:opts=>{const v=createVault(opts);return {...v,readText:async p=>{if(++n===2)await v.appendText(file,'\nExternal change.\n');return v.readText(p)}}}});
 assert.equal(r.coverageComplete,false);assert.deepEqual(r.conflicts,[file]);assert.equal(r.groups.length,0);assert.match((await vault.readText(file)).content,/External change/);
}));
test('the existing bulk ChatGPT export retains source message times and excludes explicit tool records',()=>fixture(async(root,vault)=>{
 const source='---\nsource: chatgpt-export\nconversation_id: "exported-chat"\ntitle: "Original title"\nmessage_count: 3\n---\n\n# Original title\n\n## User (2026-12-09T12:59:59.000Z)\n\nSaved question.\n\n## Assistant (2026-12-09T13:00:01.000Z)\n\nSaved answer.\n\n## tool (2026-12-09T13:00:02.000Z)\n\nInternal tool record.\n';
 await vault.writeText('raw/2026/01/old-export.md',source);
 const r=await conversationDryRun({root});assert.equal(r.counts.chatgptExports,1);assert.equal(r.counts.importedWithoutMessageTimes,0);assert.equal(r.counts.datedMessages,2);assert.equal(r.counts.serviceMessages,1);assert.equal(r.counts.computedFromSourceMessages,2);assert.equal(r.counts.provenanceVerifiedMessages,0);assert.equal(r.counts.assistantChannelUnknown,1);
 assert.deepEqual(r.groups.map(g=>g.date),['2026-12-10','2026-12-09']);assert.equal(r.groups[0].title,'Original title');assert.equal(r.groups[0].messages[0].dateBasis,'source-message-time');
}));

test('CLI rejects an in-Vault output and has no apply mode before changing any files',()=>fixture(async(root,vault)=>{
 await vault.writeText('raw/kept.md','# Keep the original.');const before=await snapshot(root);
 const args=['scripts/conversation-dry-run.mjs','--root',root,'--output',path.join(root,'raw/replacement.json')];
 const inside=spawnSync(process.execPath,args,{encoding:'utf8'});assert.notEqual(inside.status,0);assert.match(inside.stderr,/outside the Vault/);
 const apply=spawnSync(process.execPath,[...args,'--apply','true'],{encoding:'utf8'});assert.notEqual(apply.status,0);assert.match(apply.stderr,/Dry-run only/);
 assert.deepEqual(await snapshot(root),before);
}));
