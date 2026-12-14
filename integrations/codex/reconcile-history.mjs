// Opt-in recovery of visible dialogue. No credentials, network calls or edits to hook state.
import { open, mkdir, rmdir } from 'node:fs/promises';
import { digest, serviceMessageKind } from './capture.mjs';
import { parseTranscript, parseChatgptExport } from './transcript.mjs';

const json = value => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
const key = (...parts) => digest(JSON.stringify(parts));
const normalized = s => s.replaceAll('\r\n', '\n').trim();
const safeTitle = s => s.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+/, '').slice(0, 45) || 'Conversation';
const parse = s => parseTranscript(s) || parseChatgptExport(s);
const blocked = (path, prefixes) => prefixes.some(p => path === p || path.startsWith(p + '/'));

function readable(text) {
  const reply = text.trim().match(/^<send_user_message_question_reply>([\s\S]+)<\/send_user_message_question_reply>$/);
  if (!reply) return text;
  try {
    const answers = JSON.parse(reply[1]);
    if (answers.length && answers.every(a => typeof a.question === 'string' && typeof a.answer === 'string')) {
      return answers.map(a => '> ' + a.question.replaceAll('\n', '\n> ') + '\n\n' + a.answer).join('\n\n');
    }
  } catch { /* An incomplete reply needs review. */ }
  return '';
}

function identity(provider, id, role, turn, time, body) {
  return key(provider, id, role, provider === 'codex' ? turn : time, normalized(readable(body)));
}

async function inventory(vault, ids, prefixes) {
  const seen = new Set(), parsedIds = new Set();
  const markers = [...ids].flatMap(id => [digest(id), id]);
  const versions = new Map();
  async function walk(folder) {
    if (blocked(folder, prefixes)) return;
    const entries = await vault.list(folder, false, 1000);
    if (entries.length >= 1000) throw Error('Incomplete source listing. Reconciliation stopped.');
    for (const entry of entries) {
      const path = entry.path;
      if (blocked(path, prefixes) || path.endsWith('.assets')) continue;
      if (entry.kind === 'folder') { await walk(path); continue; }
      if (!/\.md$/i.test(path)) continue;
      const fd = await open(vault.resolvePath(path), 'r');
      const head = Buffer.alloc(8192);
      try { await fd.read(head, 0, head.length, 0); } finally { await fd.close(); }
      const prefix = head.toString();
      if (!markers.some(s => prefix.includes(s))) continue;
      versions.set(path, [entry.sizeBytes, entry.changedAt]);
      const parsed = parse((await vault.readText(path)).content);
      if (!parsed) continue;
      if (!parsed.sessionId) throw Error('Invalid conversation identity.');
      if (!ids.has(parsed.sessionId)) continue;
      if (parsed.errors.length || parsed.messages.some(m => !m.validHash)) throw Error('Invalid existing transcript. Review before recovery.');
      const provider = parsed.format === 'codex' ? 'codex' : 'chatgpt';
      parsedIds.add(parsed.sessionId);
      for (const m of parsed.messages) {
        if (!m.recordedAt) throw Error('Undated transcript requires review.');
        seen.add(identity(provider, parsed.sessionId, m.role, m.turnId, new Date(m.recordedAt).toISOString(), m.content));
      }
    }
  }
  await walk('raw');
  return { seen, parsedIds, versions };
}

function render({ id, provider, title, date, messages }, timeZone) {
  if (provider === 'chatgpt') {
    const header = ['---', 'source: chatgpt-export', 'conversation_id: ' + json(id), 'title: ' + json(title),
      'message_count: ' + messages.length, 'asset_count: 0', 'export_method: visible-history-recovery',
      'coverage: visible text only', 'timestamp_basis: message or turn time', 'timezone: ' + json(timeZone), '---'];
    return header.join('\n') + '\n\n# ' + title + '\n\n' + messages.map(m =>
      '## ' + (m.role === 'user' ? 'User' : 'Assistant') + ' (' + m.time + ')\n\n' + m.body + '\n\n').join('');
  }
  const meta = { sessionId: id, title, titleBasis: 'host-history', date, timeZone, coverage: 'Recovered dialogue text only' };
  let content = '<!-- personal-vault-codex-session:' + digest(id) + ' -->\n# ' + title +
    '\n\n<!-- personal-vault-conversation: ' + json(meta) + ' -->\n';
  for (const m of messages) {
    const event = key(id, m.turnId, m.role, m.body);
    const provenance = { turnId: m.turnId, dateBasis: 'history-message-or-turn-time', contentSha256: digest(m.body) };
    content += '\n<!-- personal-vault-codex-event:' + event + ' -->\n## ' + m.role + ' — ' + m.time +
      '\n\n<!-- provenance: ' + json(provenance) + ' -->\n\n' + m.body + '\n';
  }
  return content;
}

const control = m => serviceMessageKind(m.body, m.role) ||
  (m.role === 'user' && /^\s*<(realtime_delegation|environment_context|app_context|system-reminder)\b/.test(m.body));
const sensitive = /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:gh[pousr]_|sk-[a-z]|AIza|AKIA)[\w-]{16,}|(?:password|access.?token|api.?key)\s*[:=]\s*\S{7,}/i;
function iso(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 1e10) throw Error('Expected Unix seconds.');
  return new Date(Math.round(seconds * 1000)).toISOString();
}

export async function reconcileHistory({ vault, threads, from, until, timeZone, apply = false, metadataOnly = [] }) {
  if (!Array.isArray(threads) || !timeZone || ![from, until].every(d => /^\d{4}-\d\d-\d\d$/.test(d)
    && new Date(d).toISOString().startsWith(d)) || from > until) throw Error('Supply a valid inclusive date range, time zone and thread array.');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const ids = new Set();
  for (const t of threads) {
    if (!['codex', 'chatgpt'].includes(t.provider) || !/^[\w.-]{1,200}$/.test(t.id || '') ||
        typeof t.id !== 'string' || ids.has(t.id) || !Array.isArray(t.turns)) throw Error('Supply one canonical record per thread.');
    ids.add(t.id);
  }
  let config;
  try { config = JSON.parse((await vault.readText('indexes/conversations/config.json')).content); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (config?.timeZone && config.timeZone !== timeZone) throw Error('Use the Vault conversation time zone.');
  const prefixes = [...metadataOnly, ...(config?.metadataOnly || [])].map(p => p.replace(/\/+$/, ''));
  if (prefixes.some(p => !p)) throw Error('Invalid metadata-only path.');
  const lock = vault.resolvePath('indexes/history-reconcile.lock');
  if (apply) {
    await mkdir(vault.resolvePath('indexes'), { recursive: true, mode: 0o700 });
    await mkdir(lock, { mode: 0o700 });
  }
  try {
    const { seen, parsedIds, versions } = await inventory(vault, ids, prefixes);
    const groups = new Map(), report = { apply, from, until, timeZone, threads: [], files: [] };
    for (const thread of threads) {
      const { provider, id } = thread;
      const title = String(thread.title || 'Conversation').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 300) || 'Conversation';
      const stats = { id, prior: parsedIds.has(id), matched: 0, referenced: 0, missing: 0, excluded: 0, review: 0, emptyTurns: 0 };
      report.threads.push(stats);
      // A reviewed legacy note can contain direct quotes without transcript markers.
      // Require an explicit association, a pinned revision and an exact text match.
      const references = [];
      for (const ref of thread.references || []) {
        if (!/^raw\/[^\\]+\.md$/.test(ref.path) || ref.path.split('/').some(p => p.startsWith('.') || p.endsWith('.assets'))
            || blocked(ref.path, prefixes)) throw Error('Invalid evidence path.');
        const note = (await vault.readText(ref.path)).content;
        if (digest(note) !== ref.sha256) throw Error('Legacy evidence changed. Review it again.');
        references.push(note);
      }
      for (const turn of thread.turns) {
        if (typeof turn.id !== 'string' || !turn.id || !Array.isArray(turn.items)) throw Error('Missing turn identity or items.');
        if (!turn.items.length) stats.emptyTurns++;
        const items = turn.items.filter(m => ['user', 'assistant'].includes(m.role) && typeof m.body === 'string' && m.body.trim());
        const human = items.some(m => m.role === 'user' && !control(m));
        const final = items.findLast(m => m.role === 'assistant' && !control(m));
        for (const m of items) {
          if (control(m) || (!human && items.some(control)) ||
            (provider === 'codex' && m.role === 'assistant' && m !== final)) { stats.excluded++; continue; }
          const time = iso(m.at ?? (m.role === 'user' ? turn.startedAt : turn.completedAt));
          const date = day.format(new Date(time));
          if (date < from || date > until) continue;
          const body = m.role === 'user' ? readable(m.body) : m.body;
          const k = identity(provider, id, m.role, turn.id, time, body);
          if (seen.has(k)) { stats.matched++; continue; }
          if (body.length >= 45 && references.some(note => note.includes(body))) {
            seen.add(k);
            stats.referenced++;
            continue;
          }
          if (!human || turn.withhold || ['inProgress', 'in_progress', 'active'].includes(turn.status) || m.truncated || !body.trim() || sensitive.test(body) || sensitive.test(title)
            || /^<!-- personal-vault-(codex-event:|conversation:)|^## (?:User|Assistant|tool|system|developer|unknown)(?: \([^)]+\))?\r?$/m.test(body)) {
            stats.review++; continue;
          }
          seen.add(k);
          stats.missing++;
          const groupKey = key(provider, id, date);
          if (!groups.has(groupKey)) groups.set(groupKey, { provider, id, title, date, messages: [] });
          groups.get(groupKey).messages.push({ time, body, role: m.role, turnId: turn.id });
        }
      }
    }
    const plans = [];
    for (const g of groups.values()) {
      g.messages.sort((a,b) => a.time.localeCompare(b.time));
      const content = render(g, timeZone), parsed = parse(content);
      if (parsed?.sessionId !== g.id || parsed.errors.length || parsed.messages.length !== g.messages.length ||
          parsed.messages.some((m,i) => !m.validHash || m.service || m.content !== g.messages[i].body ||
            m.role !== g.messages[i].role || m.recordedAt !== g.messages[i].time)) throw Error('Transcript round-trip failed.');
      const sha256 = digest(content);
      const path = 'raw/' + g.date.replaceAll('-', '/') + '/' + safeTitle(g.title) + ' (recovered ' + sha256.slice(0,12) + ').md';
      if (blocked(path, prefixes)) throw Error('Recovery destination is metadata-only.');
      vault.resolvePath(path);
      plans.push({ path, content, sha256, id: g.id, count: g.messages.length });
    }
    if (apply && plans.length) {
      const current = await inventory(vault, ids, prefixes);
      if (JSON.stringify([...versions]) !== JSON.stringify([...current.versions])) {
        throw Error('Source changed during recovery. Re-run with fresh history.');
      }
    }
    for (const { content, ...file } of plans) {
      if (apply) {
        await vault.writeText(file.path, content);
        if ((await vault.readText(file.path)).content !== content) throw Error('Recovery read-back mismatch.');
      }
      report.files.push(file);
    }
    return report;
  } finally { if (apply) await rmdir(lock); }
}
