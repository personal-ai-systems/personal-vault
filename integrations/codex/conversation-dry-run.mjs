import { createVault } from '../../lib/index.mjs';
import { digest } from './capture.mjs';
import { parseTranscript, parseChatgptExport } from './transcript.mjs';

/** Read-only proposal. It never publishes an index or mutates a source. */
export async function conversationDryRun({ root, timeZone = 'Australia/Sydney', titles = {}, metadataOnly = [], vaultFactory = createVault }) {
  const vault = vaultFactory({ root });
  const localDay = value => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
  localDay(new Date().toISOString()); // Reject invalid timezones before reading.
  const sources = [], dayGroups = new Map(), errors = [], conflicts = [];
  const serviceTurns = new Set();
  const counts = { rawMarkdown: 0, captures: 0, chatgptExports: 0, importedWithoutMessageTimes: 0, legacyCodexWithoutMessageTimes: 0, otherMarkdown: 0, metadataOnly: 0, datedMessages: 0, serviceMessages: 0, unverifiedMessages: 0, undatedMessages: 0, duplicateEvents: 0, provenanceVerifiedMessages: 0, computedFromSourceMessages: 0, assistantChannelUnknown: 0 };
  const selected = [];
  async function walk(folder) {
    const entries = await vault.list(folder, false, 1000);
    if (entries.length >= 1000) errors.push({ path: folder, reason: 'folder-list-limit' });
    for (const entry of entries) {
      if (entry.kind === 'folder') { if (!entry.path.endsWith('.assets')) await walk(entry.path); }
      else if (entry.path.endsWith('.md')) selected.push(entry.path);
    }
  }
  await walk('raw');
  for (const relative of selected) {
    counts.rawMarkdown++;
    if (metadataOnly.some(p => relative === p || relative.startsWith(p + '/'))) { counts.metadataOnly++; sources.push({ path: relative, kind: 'metadata-only', status: 'excluded-by-owner' }); continue; }
    try {
      const content = (await vault.readText(relative)).content;
      const row = { path: relative, sha256: digest(content), kind: 'other-markdown', status: 'unchanged-file', issues: [] };
      const parsed = parseTranscript(content) || parseChatgptExport(content);
      if (parsed) {
        if (parsed.format === 'chatgpt-export') counts.chatgptExports++; else counts.captures++;
        row.kind = parsed.format === 'chatgpt-export' ? 'chatgpt-export' : 'codex-capture'; row.provider = parsed.format; row.conversationId = parsed.sessionId;
        row.title = titles[parsed.sessionId] || parsed.title || null;
        row.titleBasis = titles[parsed.sessionId] ? 'supplied-app-title-map' : parsed.titleBasis || 'unavailable';
        row.issues.push(...parsed.errors);
        if (parsed.limits) row.limits = parsed.limits;
        if (parsed.declaredMessageCount && parsed.declaredMessageCount !== parsed.messages.length) row.issues.push('Declared count differs from rendered messages; original export needed to reconcile skipped or empty messages.');
        row.messages = [];
        for (const message of parsed.messages) if (message.service && message.role === 'user') serviceTurns.add(`${parsed.format}:${parsed.sessionId}:${message.turnId}`);
        for (const message of parsed.messages) {
          if (!message.validHash) { counts.unverifiedMessages++; row.issues.push(`unverified-message:${message.eventId}`); continue; }
          if (message.service) { counts.serviceMessages++; continue; }
          if (!message.recordedAt) { counts.undatedMessages++; row.issues.push(`unknown-message-date:${message.eventId}`); continue; }
          row.messages.push({ eventId: message.eventId, turnId: message.turnId, role: message.role,
            date: localDay(message.recordedAt), recordedAt: message.recordedAt, dateBasis: message.dateBasis,
            contentSha256: message.contentSha256, startLine: message.startLine, endLine: message.endLine,
            hashBasis: message.hashBasis, identityBasis: message.identityBasis || 'saved-event-id', channelBasis: message.channelBasis || 'final-answer-hook',
            originBasis: 'recorded-host-role; known-service-envelopes-excluded' });
        }
        row.status = row.messages.length ? 'would-add-daily-locators' : row.issues.length ? 'needs-source-review' : 'service-only-excluded';
      } else if (/^source:\s*["']?openai-export["']?\s*$/m.test(content.slice(0, 8192).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '')) {
        counts.importedWithoutMessageTimes++; row.kind = 'openai-import'; row.status = 'message-dates-unavailable';
        row.issues.push('Original provider export is required for per-message timestamps; conversation creation date and filename cannot substitute.');
      } else if (/^source:\s*["']?codex-jsonl["']?\s*$/m.test(content.slice(0, 8192).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '')) {
        counts.legacyCodexWithoutMessageTimes++; row.kind = 'legacy-codex-export'; row.status = 'message-dates-unavailable';
        row.issues.push('Rendered legacy Codex export omits message times; an owner-selected original JSONL may recover them. Referenced host paths are not followed automatically.');
      } else counts.otherMarkdown++;
      sources.push(row);
    } catch (error) { errors.push({ path: relative, reason: error.code || error.message }); }
  }
  // A concurrent append/edit invalidates that source's proposed locators. Do not
  // publish stale groups or overwrite another agent's changes to fix the report.
  const seen = new Set();
  for (const source of sources) {
    if (!source.sha256) continue;
    try {
      if (digest((await vault.readText(source.path)).content) !== source.sha256) { conflicts.push(source.path); source.status = 'changed-during-dry-run'; continue; }
    } catch (error) { conflicts.push(source.path); source.status = 'unavailable-after-read'; continue; }
    for (const message of source.messages || []) {
      if (serviceTurns.has(`${source.provider}:${source.conversationId}:${message.turnId}`)) { counts.serviceMessages++; continue; }
      const identity = `${source.provider}:${source.conversationId}:${message.eventId}`;
      if (seen.has(identity)) { counts.duplicateEvents++; continue; }
      seen.add(identity);
      const key = `${message.date}:${source.provider}:${source.conversationId}`;
      if (!dayGroups.has(key)) dayGroups.set(key, { date: message.date, provider: source.provider, conversationId: source.conversationId, title: source.title, titleBasis: source.titleBasis, messages: [] });
      dayGroups.get(key).messages.push({ ...message, sourcePath: source.path, sourceSha256: source.sha256 });
      counts.datedMessages++;
      if (message.hashBasis === 'saved-message-provenance') counts.provenanceVerifiedMessages++; else counts.computedFromSourceMessages++;
      if (message.channelBasis === 'not-preserved-by-exporter') counts.assistantChannelUnknown++;
    }
  }
  const groups = [...dayGroups.values()].sort((a, b) => b.date.localeCompare(a.date) || a.conversationId.localeCompare(b.conversationId));
  for (const group of groups) group.messages.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.eventId.localeCompare(b.eventId));
  const dates = [...new Set(groups.map(g => g.date))];
  const versions = new Map();
  for (const group of groups) for (const message of group.messages) {
    const key = `${group.provider}:${group.conversationId}:${message.turnId}:${message.role}`;
    if (!versions.has(key)) versions.set(key, []);
    versions.get(key).push(message.eventId);
  }
  return { kind: 'conversation-reindex-dry-run', generatedAt: new Date().toISOString(), timeZone, applied: false,
    scope: 'Readable raw Markdown outside attachment and owner-protected subtrees; no semantic review or complete provider-history claim.',
    coverageComplete: errors.length === 0 && conflicts.length === 0, counts,
    proposedIndexWrites: dates.map(day => `indexes/conversations/by-day/${day}.json`),
    proposedRawWrites: [], proposedMoves: [], proposedDeletes: [],
    unknownTitleGroups: groups.filter(g => !g.title || ['unavailable', 'first-message-preview'].includes(g.titleBasis)).length,
    multipleVersions: [...versions].filter(([, ids]) => ids.length > 1).map(([key, eventIds]) => ({ key, eventIds })),
    limits: ['Recorded hook time is not proof of original provider send time.', 'Unknown author origins are not certified as human by the user role.', 'Per-message dates omitted by old imports require original exports.', 'Missing messages, attachment bytes, branches or titles cannot be invented from this index.', 'No active index is replaced; historical application requires owner review.'],
    groups, sources: sources.map(({ messages, ...source }) => ({ ...source, ...(messages ? { proposedMessageCount: messages.length } : {}) })), errors, conflicts };
}
