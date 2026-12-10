import { digest, serviceMessageKind } from './capture.mjs';
export { SERVICE_CLASSIFICATION_VERSION } from './capture.mjs';

export const TRANSCRIPT_PARSER_VERSION = 2;

/** Resolve turns across source files without treating a context wrapper as a
 * blacklist for genuine input. Message metadata contains no duplicated text. */
export function classifyConversationSources(sources) {
  const human = new Set(), controlled = new Set();
  const key = (s, m) => JSON.stringify([s.kind, s.conversationId, m.turnId]);
  for (const s of sources) for (const m of s.messages) {
    if (m.role !== 'user' || !m.validHash) continue;
    (m.serviceKind ? controlled : human).add(key(s, m));
  }
  for (const s of sources) for (const m of s.messages) {
    m.service = Boolean(m.serviceKind) || (m.role === 'assistant' && !human.has(key(s, m)) && controlled.has(key(s, m)));
  }
}

function classify(parsed) {
  for (const m of parsed.messages) m.serviceKind = ['user', 'assistant'].includes(m.role) ? serviceMessageKind(m.content, m.role) : 'provider-role';
  classifyConversationSources([{ kind: parsed.format, conversationId: parsed.sessionId, messages: parsed.messages }]);
  return parsed;
}

/** Parse saved evidence only; never execute transcript content or change files. */
export function parseTranscript(source) {
  const text = String(source);
  const header = text.match(/^<!-- personal-vault-codex-session:([a-f0-9]{64}) -->\r?\n# ([^\n]+)\r?\n/);
  if (!header) return null;
  let metadata = {};
  const daily = text.match(/^<!-- personal-vault-conversation: (.+) -->$/m);
  try { if (daily) metadata = JSON.parse(daily[1]); } catch { return { errors: ['invalid-conversation-metadata'], messages: [] }; }
  let sessionId = metadata.sessionId;
  try { if (!sessionId) sessionId = JSON.parse(text.match(/^Session: (.+)$/m)?.[1]); } catch { /* Report below. */ }
  if (typeof sessionId !== 'string' || digest(sessionId) !== header[1]) return { errors: ['missing-or-invalid-conversation-id'], messages: [] };
  const messages = [], errors = [];
  const markers = [...text.matchAll(/^<!-- personal-vault-codex-event:([a-f0-9]{64}) -->\r?\n/gm)];
  for (let i = 0; i < markers.length; i++) {
    const marker = markers[i], end = markers[i + 1]?.index ?? text.length;
    const start = marker.index + marker[0].length;
    const body = text.slice(start, end).replace(/\n$/, i + 1 < markers.length ? '' : '\n');
    // One separator newline belongs to the following event marker, not text.
    const block = body.match(/^## (user|assistant) — ([^\n]+)\r?\n\r?\n(?:Provenance: ([^\n]+)|<!-- provenance: ([^\n]+) -->)\r?\n\r?\n([\s\S]*)$/);
    if (!block) { errors.push(`unparsed-event:${marker[1]}`); continue; }
    let provenance;
    try { provenance = JSON.parse(block[3] || block[4]); } catch { errors.push(`invalid-provenance:${marker[1]}`); continue; }
    const content = block[5].replace(/\n$/, '');
    const contentSha256 = digest(content);
    const validHash = contentSha256 === provenance.contentSha256 && digest(JSON.stringify([sessionId, provenance.turnId, block[1], content])) === marker[1];
    const validDate = /^\d{4}-\d{2}-\d{2}T/.test(block[2]) && Number.isFinite(Date.parse(block[2]));
    messages.push({ eventId: marker[1], role: block[1], recordedAt: validDate ? block[2] : null,
      dateBasis: provenance.dateBasis || 'observed-at', turnId: provenance.turnId,
      content, contentStart: start + body.length - block[5].length, contentEnd: start + body.length - block[5].length + content.length,
      contentSha256, validHash, hashBasis: 'saved-message-provenance', startLine: text.slice(0, start).split('\n').length,
      endLine: text.slice(0, end).split('\n').length });
  }
  if (!markers.length) errors.push('no-message-markers');
  return classify({ format: 'codex', sessionId, title: daily ? metadata.title || header[2] : null, titleBasis: metadata.titleBasis || 'unavailable', metadata, messages, errors });
}

/** The older bulk exporter kept message times, but omitted message IDs/channels.
 * Its stored Markdown is recoverable evidence; it is not the original JSON. */
export function parseChatgptExport(source) {
  const text = String(source), header = text.slice(0, 8192).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  if (!header || !/^source:\s*["']?chatgpt-export["']?\s*$/m.test(header)) return null;
  function field(name) {
    const raw = header.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1];
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return raw.replace(/^['"]|['"]$/g, ''); }
  }
  const sessionId = field('conversation_id'), title = field('title');
  if (typeof sessionId !== 'string' || !sessionId) return { format: 'chatgpt-export', errors: ['missing-conversation-id'], messages: [] };
  const markers = [...text.matchAll(/^## (User|Assistant|tool|system|developer|unknown)(?: \(([^)]+)\))?\r?$/gm)];
  const messages = [];
  for (let i = 0; i < markers.length; i++) {
    const marker = markers[i], start = marker.index + marker[0].length;
    let end = markers[i + 1]?.index ?? text.length;
    if (i === markers.length - 1 && Number(field('asset_count')) > 0) {
      const assets = text.lastIndexOf('\n## Assets\n');
      if (assets > start) end = assets;
    }
    const rawBlock = text.slice(start, end);
    const contentStart = start + (rawBlock.match(/^\r?\n\r?\n/)?.[0].length || 0);
    const content = rawBlock.replace(/^\r?\n\r?\n/, '').replace(/\r?\n\r?\n$/, '');
    const role = marker[1].toLowerCase(), contentSha256 = digest(content);
    const recordedAt = /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(marker[2] || '') && Number.isFinite(Date.parse(marker[2])) ? marker[2] : null;
    const eventId = digest(JSON.stringify([sessionId, role, recordedAt, contentSha256]));
    messages.push({ eventId, role, recordedAt, dateBasis: 'source-message-time',
      turnId: `export-message-${i + 1}`, content, contentStart, contentEnd: contentStart + content.length, contentSha256, validHash: true,
      hashBasis: 'computed-from-saved-markdown', identityBasis: 'derived-time-and-content; original-message-id-unavailable',
      channelBasis: role === 'assistant' ? 'not-preserved-by-exporter' : null,
      startLine: text.slice(0, start).split('\n').length + 2, endLine: text.slice(0, end).split('\n').length });
  }
  return classify({ format: 'chatgpt-export', sessionId, title, titleBasis: 'saved-export-title', messages,
    declaredMessageCount: Number(field('message_count')) || null,
    errors: markers.length ? [] : ['no-message-headings'],
    limits: ['Original provider message IDs, assistant channels and unselected branches are not preserved in this Markdown.'] });
}
