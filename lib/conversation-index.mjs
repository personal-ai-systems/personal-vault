// Rebuildable daily navigation. This index stores locators, never conversation
// text. Original readable files remain authoritative and are never modified.
import { lstat, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { digest, SERVICE_CLASSIFICATION_VERSION } from '../integrations/codex/capture.mjs';
import { parseTranscript, parseChatgptExport, classifyConversationSources, TRANSCRIPT_PARSER_VERSION } from '../integrations/codex/transcript.mjs';
export const CONVERSATION_INDEX = 'indexes/conversations/index.json';
const CONFIG = 'indexes/conversations/config.json';
const CACHE = 'indexes/conversations/source-cache.json';
const VERSION = 1;
const contains = (p, prefix) => p === prefix || p.startsWith(prefix + '/');
const safeTitle = s => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '').slice(0, 150) || 'Conversation';
export function conversationPath(group) {
  return `raw/${group.date.replaceAll('-', '/')}/${safeTitle(group.title || 'Conversation')} (${group.id.slice(0, 12)}).md`;
}
async function json(vault, p, fallback = null) {
  try { return JSON.parse((await vault.readText(p)).content); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}
async function atomic(vault, p, value) {
  const destination = vault.resolvePath(p); await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  const temporary = destination + '.' + randomUUID() + '.tmp';
  try { await writeFile(temporary, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600 }); await rename(temporary, destination); }
  finally { await rm(temporary, { force: true }); }
}
export function validateConversationIndex(index) {
  if (index?.schemaVersion !== VERSION || index.kind !== 'daily-conversation-index' || !Array.isArray(index.groups)
    || !Array.isArray(index.sources) || index.contentSha256 !== digest(JSON.stringify([index.groups, index.sources, index.gaps, index.timeZone]))) throw Error('Daily conversation index integrity check failed.');
  for (const g of index.groups) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.date) || !/^[a-f0-9]{64}$/.test(g.id) || g.path !== conversationPath(g) || !Array.isArray(g.messages)) throw Error('Invalid daily conversation locator.');
    for (const m of g.messages) if (!/^raw\//.test(m.sourcePath) || m.sourcePath.split('/').some(p => p === '..' || p.startsWith('.') || p.endsWith('.assets')) || !/^[a-f0-9]{64}$/.test(m.sourceSha256) || !/^[a-f0-9]{64}$/.test(m.contentSha256)) throw Error('Invalid conversation source locator.');
  }
  return index;
}

export async function refreshConversationIndex({ vault, metadataOnly, now = new Date(), verifyAfterMs = 3600000, beforePublish } = {}) {
  const config = await json(vault, CONFIG);
  if (!config?.enabled) return { enabled: false, changed: false };
  if (config.version !== VERSION || typeof config.timeZone !== 'string' || !config.titles || typeof config.titles !== 'object' || Array.isArray(config.titles)) throw Error('Invalid daily conversation configuration.');
  const timezone = config.timeZone;
  const localDay = time => new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(time));
  localDay(now);
  // Owner-protected prefixes survive future worker invocations. Config does not
  // grant permission to inspect new protected subtrees.
  const protectedPaths = [...new Set([...(config.metadataOnly || []), ...(metadataOnly || [])])];
  const lock = vault.resolvePath('indexes/conversations/refresh.lock'); await mkdir(path.dirname(lock), { recursive: true, mode: 0o700 });
  try { await mkdir(lock, { mode: 0o700 }); }
  catch (e) {
    if (e.code !== 'EEXIST') throw e;
    let owner; try { owner = JSON.parse(await readFile(path.join(lock, 'owner.json'), 'utf8')); } catch { throw Error('Daily conversation refresh lock has no readable owner; preserve it for review.'); }
    try { process.kill(owner.pid, 0); throw Error('Daily conversation refresh is already running.'); }
    catch (e2) { if (e2.code !== 'ESRCH') throw e2; }
    await rm(lock, { recursive: true }); await mkdir(lock, { mode: 0o700 });
  }
  await writeFile(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, startedAt: now.toISOString() }), { flag: 'wx', mode: 0o600 });
  try {
    const previous = await json(vault, CONVERSATION_INDEX); if (previous) validateConversationIndex(previous);
    const oldCache = await json(vault, CACHE, { version: VERSION, sources: [] }).catch(() => ({ version: VERSION, sources: [] }));
    const cached = new Map((oldCache.version === VERSION && oldCache.parserVersion === TRANSCRIPT_PARSER_VERSION
      && oldCache.classificationVersion === SERVICE_CLASSIFICATION_VERSION
      && oldCache.contentSha256 === digest(JSON.stringify(oldCache.sources)) ? oldCache.sources : []).map(s => [s.path, s]));
    const sources = [], errors = [], skipped = [], selected = []; let readFiles = 0, reusedFiles = 0;
    async function walk(folder) {
      let entries; try { entries = await vault.list(folder, false, 1000); } catch (e) { if (e.code === 'ENOENT' && folder === 'raw') return; throw e; }
      if (entries.length >= 1000) throw Error('Raw folder listing reached its safety limit: ' + folder);
      for (const entry of entries) {
        if (protectedPaths.some(p => contains(entry.path, p))) { skipped.push({ path: entry.path, reason: 'metadata-only' }); continue; }
        if (entry.kind === 'folder') { if (!entry.path.endsWith('.assets')) await walk(entry.path); }
        else if (/\.md$/i.test(entry.path)) selected.push(entry);
      }
    }
    await walk('raw');
    for (const entry of selected.sort((a,b) => a.path.localeCompare(b.path))) {
      const full = vault.resolvePath(entry.path), st = await stat(full);
      const signature = JSON.stringify([st.size, st.mtimeMs, st.ctimeMs]); const old = cached.get(entry.path);
      if (old?.signature === signature && Number.isFinite(Date.parse(old.verifiedAt)) && now - new Date(old.verifiedAt) < verifyAfterMs) { sources.push(old); reusedFiles++; continue; }
      try {
        const text = (await vault.readText(entry.path)).content; const after = await stat(full);
        if (JSON.stringify([after.size, after.mtimeMs, after.ctimeMs]) !== signature) throw Error('Source changed while reading.');
        const parsed = parseTranscript(text) || parseChatgptExport(text);
        let kind = parsed?.format || 'other-markdown';
        if (!parsed && /^source:\s*["']?(?:openai-export|codex-jsonl)["']?\s*$/m.test(text.slice(0,8192).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '')) kind = 'message-dates-unavailable';
        sources.push({ path: entry.path, signature, sha256: digest(text), verifiedAt: now.toISOString(), kind,
          conversationId: parsed?.sessionId || null, title: parsed?.title || null, titleBasis: parsed?.titleBasis || 'unavailable',
          issues: parsed?.errors || [], limits: parsed?.limits || [], declaredMessageCount: parsed?.declaredMessageCount || null,
          messages: (parsed?.messages || []).map(({ content, ...m }) => m) });
        readFiles++;
      } catch(e) { errors.push({ path: entry.path, reason: e.message }); }
    }
    if (errors.length) throw Error('Daily navigation not published: ' + JSON.stringify(errors));
    classifyConversationSources(sources);
    const groups = new Map(), seen = new Set(), gaps = [...skipped];
    const counts = { rawMarkdown: sources.length, datedMessages: 0, serviceMessages: 0, duplicateEvents: 0, unverifiedMessages: 0, undatedMessages: 0, assistantChannelUnknown: 0, unknownTitles: 0, multipleVersions: 0 };
    const versions = new Map();
    for (const s of sources) {
      if (s.kind === 'message-dates-unavailable') gaps.push({ path: s.path, reason: 'Per-message timestamps unavailable; original export required.' });
      for (const reason of s.issues) gaps.push({ path: s.path, reason });
      if (s.declaredMessageCount && s.declaredMessageCount !== s.messages.length) gaps.push({ path: s.path, reason: 'Declared and rendered message counts differ; skipped empty/nonrendered records cannot be reconciled from Markdown alone.' });
      for (const m of s.messages) {
        if (!m.validHash) { counts.unverifiedMessages++; gaps.push({ path:s.path, eventId:m.eventId, reason:'Message hash failed; withheld.' }); continue; }
        if (m.service) { counts.serviceMessages++; continue; }
        if (!m.recordedAt) { counts.undatedMessages++; gaps.push({ path:s.path,eventId:m.eventId,reason:'Message timestamp missing; withheld.' }); continue; }
        const identity = `${s.kind}:${s.conversationId}:${m.eventId}`; if (seen.has(identity)) { counts.duplicateEvents++; continue; } seen.add(identity);
        const date = localDay(m.recordedAt), id = digest(JSON.stringify([date, s.kind, s.conversationId]));
        if (!groups.has(id)) {
          const title = config.titles[s.conversationId] || s.title || `Conversation (${digest(s.conversationId).slice(0,8)})`;
          const titleBasis = config.titles[s.conversationId] ? 'owner-supplied-host-title-map' : s.titleBasis;
          groups.set(id, { id, date, provider: s.kind, conversationId: s.conversationId, title, titleBasis, messages: [] });
        }
        groups.get(id).messages.push({ eventId:m.eventId, turnId:m.turnId, role:m.role, recordedAt:m.recordedAt, dateBasis:m.dateBasis,
          contentSha256:m.contentSha256, contentStart:m.contentStart, contentEnd:m.contentEnd, hashBasis:m.hashBasis, channelBasis:m.channelBasis || 'final-answer-hook', startLine:m.startLine,endLine:m.endLine,sourcePath:s.path,sourceSha256:s.sha256 });
        counts.datedMessages++; if (m.channelBasis === 'not-preserved-by-exporter') counts.assistantChannelUnknown++;
        const key = `${s.kind}:${s.conversationId}:${m.turnId}:${m.role}`;versions.set(key,(versions.get(key)||0)+1);
      }
    }
    const sorted = [...groups.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
    for (const g of sorted) { g.path = conversationPath(g); g.messages.sort((a,b)=>a.recordedAt.localeCompare(b.recordedAt)||a.eventId.localeCompare(b.eventId)); }
    counts.unknownTitles = sorted.filter(g=>['unavailable','first-message-preview'].includes(g.titleBasis)).length;
    counts.multipleVersions = [...versions.values()].filter(n=>n>1).length;
    const publicSources = sources.map(({ messages, signature, verifiedAt, ...s }) => ({...s,messageCount:messages.length}));
    const index = { kind:'daily-conversation-index',schemaVersion:VERSION,builtAt:now.toISOString(),timeZone:timezone,groups:sorted,sources:publicSources,gaps,counts,
      sourceDateRange:sorted.length?[sorted.at(-1).date, sorted[0].date]:[],rawWrites:0,
      limits:['Raw originals are unchanged; this is rebuildable navigation, not another transcript archive.','Hook time is observation time. Original provider send time is not inferred.','Bulk Markdown lacks original assistant channels, message IDs and unselected branches.','Unknown origin is not certified as human. Missing records and attachments are not invented.'] };
    index.contentSha256 = digest(JSON.stringify([index.groups,index.sources,index.gaps,index.timeZone]));
    if (beforePublish) await beforePublish();
    // Check every source's current identity after the full build. A racing edit
    // leaves the previous index intact and will be picked up on the next pass.
    for (const s of sources) {
      const st = await stat(vault.resolvePath(s.path));
      if (JSON.stringify([st.size,st.mtimeMs,st.ctimeMs]) !== s.signature) throw Error('Daily navigation not published: source changed before publication: '+s.path);
    }
    const changed = previous?.contentSha256 !== index.contentSha256;
    if (changed) {
      if (previous) await atomic(vault,'indexes/conversations/previous.json',previous);
      await atomic(vault,CONVERSATION_INDEX,index);
    }
    await atomic(vault,CACHE,{version:VERSION,parserVersion:TRANSCRIPT_PARSER_VERSION,classificationVersion:SERVICE_CLASSIFICATION_VERSION,sources,contentSha256:digest(JSON.stringify(sources))});
    await atomic(vault,'indexes/conversations/freshness.json',{indexRevision:index.contentSha256,checkedAt:now.toISOString(),readFiles,reusedFiles});
    return {enabled:true,changed,indexPath:CONVERSATION_INDEX,indexRevision:index.contentSha256,builtAt:changed?index.builtAt:previous.builtAt,readFiles,reusedFiles,days:new Set(sorted.map(g=>g.date)).size,conversationDayGroups:sorted.length,counts,gaps:gaps.length,rawWrites:0};
  } finally { await rm(lock,{recursive:true,force:true}); }
}
