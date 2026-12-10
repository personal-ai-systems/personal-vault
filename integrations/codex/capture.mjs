// Optional host adapter. These files are readable conversation evidence, not
// an indexer's interpretation or an alternative source of personal truth.
import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const digest = (text) => createHash('sha256').update(text).digest('hex');
const VERSION = 1;
// Bump when envelope meaning changes; derived caches must reclassify sources.
export const SERVICE_CLASSIFICATION_VERSION = 2;

export function sessionStatePath(sessionId) {
  return `indexes/codex/${digest(sessionId).slice(0, 24)}.json`;
}

async function readState(vault, sessionId) {
  try {
    const result = JSON.parse((await vault.readText(sessionStatePath(sessionId))).content);
    if (result.version !== VERSION || result.sessionId !== sessionId || (typeof result.capturePath !== 'string' && result.sourceCreated !== false)) throw new Error('Invalid capture checkpoint; inspect it before retrying.');
    if (result.capturePath) vault.resolvePath(result.capturePath);
    for (const key of ['excludedTurnIds', 'contextOnlyTurnIds', 'humanTurnIds']) {
      if (result[key] !== undefined && (!Array.isArray(result[key]) || result[key].some(id => typeof id !== 'string'))) throw new Error('Invalid capture exclusions; inspect the checkpoint before retrying.');
    }
    if (result.dailyCaptures !== undefined) {
      if (!result.dailyCaptures || typeof result.dailyCaptures !== 'object' || Array.isArray(result.dailyCaptures)) throw new Error('Invalid daily capture checkpoint.');
      for (const [day, entry] of Object.entries(result.dailyCaptures)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || typeof entry?.capturePath !== 'string') throw new Error('Invalid daily capture entry.');
        vault.resolvePath(entry.capturePath);
      }
    }
    return result;
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

export async function existingCapture(vault, sessionId) {
  if (typeof sessionId !== 'string' || !sessionId) return null;
  const state = await readState(vault, sessionId);
  if (!state) return null;
  const completedDays = Object.keys(state.dailyCaptures || {}).filter(day => state.dailyCaptures[day].sourceCreated).sort();
  const latest = state.dailyCaptures?.[completedDays.at(-1)] || (state.sourceCreated ? state : null);
  if (!latest) return null;
  const source = await vault.readText(latest.capturePath);
  return { ...state, ...latest, content: source.content, currentSha256: digest(source.content), checkpointMatchesSource: digest(source.content) === latest.captureSha256 };
}

export async function atomicState(vault, relative, state) {
  const destination = vault.resolvePath(relative);
  await mkdir(path.dirname(destination), { recursive: true, mode: 0o700 });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(state, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(temporary, destination);
  } finally { await rm(temporary, { force: true }); }
}

async function acquireLock(vault, sessionId) {
  const relative = `indexes/codex/locks/${digest(sessionId).slice(0, 24)}.lock`;
  const lock = vault.resolvePath(relative);
  await mkdir(path.dirname(lock), { recursive: true, mode: 0o700 });
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await mkdir(lock, { mode: 0o700 });
      await writeFile(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, uid: process.getuid?.(), startedAt: new Date().toISOString() }), { mode: 0o600, flag: 'wx' });
      return async () => rm(lock, { recursive: true, force: true });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const recovery = `${lock}.recovery`;
      let recovering = false;
      try {
        await mkdir(recovery, { mode: 0o700 }); recovering = true;
        const ownerPath = path.join(lock, 'owner.json');
        const before = await lstat(ownerPath);
        const owner = JSON.parse(await readFile(ownerPath, 'utf8'));
        if (before.isFile() && !before.isSymbolicLink() && before.uid === process.getuid?.() && Number.isSafeInteger(owner.pid) && owner.pid > 0 && owner.uid === process.getuid?.()) {
          let dead = false;
          try { process.kill(owner.pid, 0); } catch (ownerError) { dead = ownerError.code === 'ESRCH'; }
          if (dead) {
            const after = await lstat(ownerPath);
            if (before.ino === after.ino && before.mtimeMs === after.mtimeMs) await rm(lock, { recursive: true });
          }
        }
      } catch { /* An incomplete, unfamiliar or concurrently reclaimed owner stays intact. */ }
      finally { if (recovering) await rm(recovery, { recursive: true, force: true }); }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  throw new Error('Conversation capture is busy; no source was overwritten. Retry this event.');
}

function calendarDate(now, timeZone) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((item) => [item.type, item.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

// Recognised host envelopes. A prefix classifies this message, not every later
// message with the same turn ID. Unknown origins and user answer envelopes stay
// capturable; a machine-formatted wrapper does not prove machine authorship.
const SERVICE_ENVELOPES = [
  // App-generated composer suggestion. The user did not write it.
  ['suggestion', text => text.startsWith('This is an app-generated request for a suggested next user message. The user did not write this message.')],
  // Memory maintenance runs. Both phases and the consolidation task are
  // addressed to the memory agent, which writes a file under ~/.codex.
  ['memory-maintenance', text => /^## Memory Writing Agent: Phase [12]\b/.test(text)],
  ['memory-maintenance', text => /^Consolidate the supplied rollout summaries into `memory_summary\.md`/i.test(text)],
  // Bounded reference block the host prepends when a chat continues elsewhere.
  // It wraps context rather than a question, and the real turns still follow it.
  ['context-reference', text => /^## Referenced ChatGPT conversation:[ \t]*(\r?\n|$)/.test(text)],
  // Clarification replies are deliberately absent: their payload is user input.
  ['automation', text => /^<(?:heartbeat|codex_delegation|hook_prompt)(?:\s|>)/.test(text)],
];

// Match host envelopes at the start of a message, never topic words or quoted
// examples inside an ordinary conversation. Unknown origins remain capturable.
export function serviceMessageKind(content, role = 'user') {
  const text = String(content ?? '').trimStart();
  // A final answer can quote a prompt or reference heading. Only a machine
  // control envelope identifies an assistant message independently of its turn.
  for (const [kind, matches] of SERVICE_ENVELOPES) if (matches(text)) return role === 'assistant' && kind !== 'automation' ? null : kind;
  return null;
}

const commentJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
async function conversationTitle(event, config, state, role, content) {
  let hostTitle;
  if (config.capture?.titleIndex) {
    try {
      const s = await lstat(config.capture.titleIndex);
      if (s.isFile() && !s.isSymbolicLink() && s.size <= 4 * 1024 * 1024) {
        for (const line of (await readFile(config.capture.titleIndex, 'utf8')).split('\n')) {
          try { const row = JSON.parse(line); if (row.id === event.session_id && typeof row.thread_name === 'string' && row.thread_name.trim() && row.thread_name.length <= 300) hostTitle = row.thread_name; } catch { /* Unrelated malformed metadata is not conversation text. */ }
        }
      }
    } catch { /* An unavailable optional title source never loses a message. */ }
  }
  const supplied = event.conversation_title || hostTitle || config.capture?.titles?.[event.session_id];
  if (typeof supplied === 'string' && supplied.trim()) return { title: supplied.replace(/[\r\n\u0000-\u001f]/g, ' ').trim().slice(0, 300), titleBasis: event.conversation_title ? 'host-event' : hostTitle ? 'host-title-index' : 'owner-title-map' };
  if (state?.conversationTitle) return { title: state.conversationTitle, titleBasis: state.titleBasis };
  if (role === 'user') return { title: content.replace(/\s+/g, ' ').trim().slice(0, 90) || 'Conversation', titleBasis: 'first-message-preview' };
  return { title: 'Conversation', titleBasis: 'unavailable' };
}

async function dailyPath(vault, date, title, sessionId) {
  let name = Array.from(title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '')).slice(0, 90).join('') || 'Conversation';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `Conversation ${name}`;
  const folder = `raw/${date.slice(0, 4)}/${date.slice(5, 7)}/${date.slice(8, 10)}`;
  const candidate = `${folder}/${name}.md`;
  if (!(await vault.exists(candidate))) return candidate;
  return `${folder}/${name} (${digest(sessionId).slice(0, 16)}).md`;
}

export async function captureEvent(vault, event, config, now = new Date()) {
  if (!config.capture?.enabled) return { status: 'disabled' };
  const role = event.hook_event_name === 'UserPromptSubmit' ? 'user' : event.hook_event_name === 'Stop' ? 'assistant' : null;
  if (!role) return { status: 'not-a-capture-event' };
  const content = role === 'user' ? event.prompt : event.last_assistant_message;
  if (content === null || content === undefined || content === '') return { status: 'no-message' };
  if (typeof content !== 'string') throw new Error('Capture requires a text message.');
  if (typeof event.session_id !== 'string' || !event.session_id || typeof event.turn_id !== 'string' || !event.turn_id) throw new Error('Capture requires session_id and turn_id; nothing was guessed or saved.');
  const release = await acquireLock(vault, event.session_id);
  try {
    const statePath = sessionStatePath(event.session_id);
    let state = await readState(vault, event.session_id);
    const excluded = new Set(state?.excludedTurnIds || []);
    const contextOnly = new Set(state?.contextOnlyTurnIds || []);
    const human = new Set(state?.humanTurnIds || []);
    // Older checkpoints did not record human-turn IDs, but a previously saved
    // message must not be suppressed by a later context-only wrapper.
    if (state?.sourceCreated && state.lastObservedTurnId) human.add(state.lastObservedTurnId);
    const internalAgent = Boolean(event.agent_type || event.parent_session_id || event.parent_thread_id);
    const service = internalAgent ? 'subagent' : serviceMessageKind(content, role);
    if (service) {
      if (service === 'context-reference') { if (!human.has(event.turn_id)) contextOnly.add(event.turn_id); }
      else excluded.add(event.turn_id);
      await atomicState(vault, statePath, {
        ...(state || { version: VERSION, sessionId: event.session_id, sourceCreated: false, semanticReview: 'not-required' }),
        excludedTurnIds: [...excluded], contextOnlyTurnIds: [...contextOnly], humanTurnIds: [...human],
      });
      return { status: 'service-excluded', reason: service, statePath };
    }
    if (role === 'user') {
      // Real input also repairs an exclusion left by an earlier bad policy.
      human.add(event.turn_id); excluded.delete(event.turn_id); contextOnly.delete(event.turn_id);
    } else if (!human.has(event.turn_id) && (excluded.has(event.turn_id) || contextOnly.has(event.turn_id))) {
      return { status: 'service-excluded', reason: 'service-only-turn', statePath };
    }
    state = { ...state, excludedTurnIds: [...excluded], contextOnlyTurnIds: [...contextOnly], humanTurnIds: [...human] };
    const eventId = digest(JSON.stringify([event.session_id, event.turn_id, role, content]));
    const eventMarker = `<!-- personal-vault-codex-event:${eventId} -->`;
    // Legacy session files are read only. Replayed old events stay in their old
    // source; genuinely new events always use a daily destination.
    const legacyPath = state?.legacyCapturePath || (!state?.dailyCaptures && state?.sourceCreated ? state.capturePath : null);
    let legacyEventIds = state?.legacyEventIds;
    let legacy;
    if (legacyPath && !legacyEventIds) {
      legacy = await vault.readText(legacyPath);
      legacyEventIds = [...legacy.content.matchAll(/^<!-- personal-vault-codex-event:([a-f0-9]{64}) -->$/gm)].map(m => m[1]);
      state = { ...state, legacyCapturePath: legacyPath, legacyEventIds,
        legacyCaptureReview: state.legacyCaptureReview || { path: legacyPath, sourceSha256: digest(legacy.content), semanticReview: state.semanticReview || 'pending' } };
    }
    if (legacyPath && legacyEventIds?.includes(eventId) && !state?.eventDates?.[eventId]) {
      legacy ||= await vault.readText(legacyPath);
      if (!legacy.content.includes(eventMarker + '\n')) throw new Error('Legacy source changed; inspect it before replaying an old event.');
      await atomicState(vault, statePath, state);
      return { status: 'already-saved', path: legacyPath, sha256: digest(legacy.content), statePath, semanticReview: state.semanticReview };
    }
    const date = state?.eventDates?.[eventId] || calendarDate(now, config.timeZone);
    const naming = await conversationTitle(event, config, state, role, content);
    const dailyCaptures = { ...state?.dailyCaptures };
    let entry = dailyCaptures[date];
    if (!entry) entry = { capturePath: await dailyPath(vault, date, naming.title, event.session_id), sourceCreated: false, captureStartedAt: now.toISOString(), ...naming };
    dailyCaptures[date] = entry;
    const recordedAt = state?.eventTimes?.[eventId] || now.toISOString();
    state = { ...state, version: VERSION, sessionId: event.session_id, format: 'daily-chat-v1',
      ...(legacyPath ? { legacyCapturePath: legacyPath } : {}), dailyCaptures,
      eventDates: { ...state?.eventDates, [eventId]: date }, eventTimes: { ...state?.eventTimes, [eventId]: recordedAt },
      capturePath: entry.capturePath, sourceCreated: entry.sourceCreated, captureStartedAt: entry.captureStartedAt,
      conversationTitle: naming.title, titleBasis: naming.titleBasis,
      coverage: 'Main-chat user prompts and final assistant messages observed by enabled hooks only. Earlier history, tool traces, subagents and interrupted incomplete answers are not captured.',
    };
    // Persist event/day selection before writing, so retries after midnight or
    // after a crash cannot create the same message under a different day.
    await atomicState(vault, statePath, state);
    const marker = `<!-- personal-vault-codex-session:${digest(event.session_id)} -->`;
    let duplicate, appended, saved;
    async function relocate() {
      const next = await dailyPath(vault, date, entry.title, event.session_id);
      if (next === state.capturePath) throw new Error('Daily title collision; the existing file was preserved.');
      entry = { ...entry, capturePath: next };
      state.capturePath = next;
      state.dailyCaptures[date] = entry;
      await atomicState(vault, statePath, state);
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      let previous, sourceExists = false;
      try {
        previous = (await vault.readText(state.capturePath)).content;
        sourceExists = true;
        if (!previous.startsWith(marker + '\n') || !previous.includes(`"date":"${date}"`)) {
          if (!entry.sourceCreated && attempt === 0) { await relocate(); continue; }
          throw new Error('Capture destination is not the expected daily conversation source; it was preserved.');
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        if (entry.sourceCreated) throw new Error('A previously captured conversation is missing; restore or reconcile it before appending.');
        previous = `${marker}\n# ${entry.title}\n\n${date} · ${config.timeZone}\n\n<!-- personal-vault-conversation: ${commentJson({ sessionId: event.session_id, date, timeZone: config.timeZone, title: entry.title, titleBasis: entry.titleBasis, dateBasis: 'observed-at', captureStartedAt: entry.captureStartedAt })} -->\n\n<!-- Coverage: ${state.coverage} -->\n`;
      }
      duplicate = previous.includes(eventMarker + '\n');
      appended = '';
      if (!duplicate) {
        const metadata = commentJson({ turnId: event.turn_id, observedAt: recordedAt, dateBasis: 'observed-at', contentSha256: digest(content) });
        appended = `\n${eventMarker}\n## ${role} — ${recordedAt}\n\n<!-- provenance: ${metadata} -->\n\n${content}\n`;
        if (sourceExists) await vault.appendText(state.capturePath, appended);
        else {
          try { await vault.writeText(state.capturePath, previous + appended); }
          catch (error) {
            if (error.code === 'EEXIST' && attempt === 0) { await relocate(); continue; }
            throw error;
          }
        }
        await chmod(vault.resolvePath(state.capturePath), 0o600);
      }
      saved = (await vault.readText(state.capturePath)).content;
      if (!saved.startsWith(marker + '\n') || !saved.includes(duplicate ? eventMarker + '\n' : appended)) throw new Error('Conversation changed during capture; inspect the source before retrying.');
      break;
    }
    if (saved === undefined) throw new Error('Daily capture collision could not be resolved; sources were preserved.');
    if (duplicate && state.sourceCreated && state.captureSha256 === digest(saved)) return { status: 'already-saved', path: state.capturePath, sha256: state.captureSha256, statePath, semanticReview: state.semanticReview };
    state = {
      ...state, sourceCreated: true, captureSha256: digest(saved),
      dailyCaptures: { ...state.dailyCaptures, [date]: { ...entry, sourceCreated: true, captureSha256: digest(saved), semanticReview: 'pending' } },
      updatedAt: duplicate ? (state.updatedAt || now.toISOString()) : now.toISOString(),
      lastObservedTurnId: event.turn_id, lastObservedRole: role,
      lastEventId: eventId, semanticReview: 'pending',
      reviewInstruction: 'Read changed source evidence, preserve corrections, and update the matching authorized context/checkpoint. This queue entry creates no personal task or approval.',
    };
    await atomicState(vault, statePath, state);
    return { status: duplicate ? 'already-saved' : 'saved', path: state.capturePath, sha256: state.captureSha256, statePath, semanticReview: 'pending' };
  } finally { await release(); }
}
