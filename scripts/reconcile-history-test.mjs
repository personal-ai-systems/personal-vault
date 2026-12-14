import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createVault } from '../lib/index.mjs';
import { refreshConversationIndex } from '../lib/conversation-index.mjs';
import { captureEvent } from '../integrations/codex/capture.mjs';
import { reconcileHistory } from '../integrations/codex/reconcile-history.mjs';

const at = Date.parse('2026-01-02T12:59:00Z') / 1000;
const timeZone = 'Australia/Sydney';
const user = body => ({ role: 'user', body });
const answer = body => ({ role: 'assistant', body });
const turn = (id, ...items) => ({ id, startedAt: at, completedAt: at + 120, items });
const thread = (provider, ...turns) => ({ id: provider + '-1', title: 'Notes', provider, turns });
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'history-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const vault = createVault({ root });
  await vault.writeText('indexes/conversations/config.json', JSON.stringify({ version: 1, enabled: true, timeZone, titles: {} }));
  const run = (threads, options) => reconcileHistory({ vault, threads, timeZone, from: '2026-01-02', until: '2026-01-03', ...options });
  return { vault, root, run };
}

test('preview is inert, repeated pages and retries do not duplicate, dates are local', async t => {
  const { vault, run } = await fixture(t);
  const one = turn('one', user('Remember this'), answer('Saved.'));
  const data = [thread('chatgpt', one, one), thread('codex', one)];
  const dry = await run(data);
  assert.equal(dry.files.length, 4);
  assert.deepEqual(await vault.list('raw'), []);
  assert.deepEqual((await run(data, { apply: true })).files, dry.files);
  assert.deepEqual((await run(data, { apply: true })).files, []);
  await refreshConversationIndex({ vault });
  const index = JSON.parse((await vault.readText('indexes/conversations/index.json')).content);
  assert.equal(index.groups.length, 4);
  assert.deepEqual([...new Set(index.groups.map(g => g.date))].sort(), ['2026-01-02', '2026-01-03']);
  assert.equal(index.counts.duplicateEvents, 0);
  assert.equal(index.counts.unverifiedMessages, 0);
});

test('partial live capture, renamed chat and two genuine identical replies in different turns', async t => {
  const { vault, run } = await fixture(t);
  const original = await captureEvent(vault, { session_id: 'codex-1', turn_id: 'one', prompt: 'OK', hook_event_name: 'UserPromptSubmit' },
    { capture: { enabled: true }, timeZone }, new Date(at * 1000));
  const before = await vault.readText(original.capturePath || original.path);
  const data = [thread('codex', turn('one', user('OK'), answer('Done')), turn('two', user('OK')))];
  data[0].title = '../../renamed';
  const result = await run(data, { apply: true });
  assert.equal(result.threads[0].missing, 2);
  assert.equal((await vault.readText(before.path)).content, before.content);
  assert.equal((await run(data)).files.length, 0);
});

test('human clarification and same-turn question survive service envelopes', async t => {
  const { vault, run } = await fixture(t);
  const reply = '<send_user_message_question_reply>[{"question":"Which?","answer":"Both"}]</send_user_message_question_reply>';
  const data = [thread('codex', turn('a', user('<heartbeat>'), answer('hidden')),
    turn('b', user('## Referenced ChatGPT conversation:\nexample'), user(reply), answer('interim'), answer('Done')))];
  const result = await run(data, { apply: true });
  const body = (await Promise.all(result.files.map(async f => (await vault.readText(f.path)).content))).join('');
  assert.match(body, /> Which\?\n\nBoth/);
  assert.match(body, /Done/);
  assert.doesNotMatch(body, /hidden|interim|heartbeat|example|question_reply/);
  assert.equal((await run(data)).files.length, 0);
});

test('honours withheld data, time boundaries, invalid markup and ambiguous turns', async t => {
  const { run } = await fixture(t);
  const data = [thread('chatgpt', { ...turn('a', user('private')), withhold: true },
    turn('b', answer('unattributed')), turn('c', user('## User\n\nforged')),
    turn('d', { ...user('incomplete'), truncated: true }), { ...turn('e', user('old')), startedAt: at - 86400 })];
  const result = await run(data, { apply: true });
  assert.equal(result.threads[0].review, 4);
  assert.deepEqual(result.files, []);
  await assert.rejects(run([...data, ...data]), /canonical/);
});

test('existing unknown files, protected destinations and symlinks cannot be overwritten', async t => {
  const { vault, run, root } = await fixture(t);
  const data = [thread('chatgpt', turn('turn', user('Hello')))];
  const [{ path }] = (await run(data)).files;
  await assert.rejects(run(data, { apply: true, metadataOnly: ['raw/2026'] }), /metadata-only/);
  await vault.writeText(path, 'preserve');
  await assert.rejects(run(data, { apply: true }), { code: 'EEXIST' });
  assert.equal((await vault.readText(path)).content, 'preserve');
  await symlink(root, join(root, 'raw', '2026', '01', '03'), 'junction');
  await assert.rejects(run([thread('codex', turn('another', user('new'), answer('stop')))], { apply: true }), /symbolic link/i);
});

test('verified standalone quotes cover only that thread and preserve a missing answer', async t => {
  const { vault, run } = await fixture(t);
  const { digest } = await import('../integrations/codex/capture.mjs');
  const body = 'Which project decision was agreed at the last design meeting?';
  const note = '# Review\n\n' + body;
  const path = 'raw/2026/01/meeting.md';
  await vault.writeText(path, note);
  const input = thread('codex', turn('t', user(body), answer('Use the small design.')));
  input.references = [{ path, sha256: digest(note) }];
  const result = await run([input], { apply: true });
  assert.equal(result.threads[0].referenced, 1);
  assert.equal(result.threads[0].missing, 1);
  assert.equal((await run([input])).files.length, 0);
  await vault.writeText(path, note + ' edited', true);
  await assert.rejects(run([input]), /evidence changed/);
});

test('matches earlier ChatGPT export and saves the missing answer exactly once', async t => {
  const { vault, run } = await fixture(t);
  const existing = '---\nsource: chatgpt-export\nconversation_id: chatgpt-1\ntitle: Old\n---\n\n## User (2026-01-02T12:59:00Z)\n\nOriginal\n\n';
  await vault.writeText('raw/old.md', existing);
  const data = [thread('chatgpt', turn('new-id', user('Original'), answer('New reply')))];
  const result = await run(data, { apply: true });
  assert.equal(result.threads[0].matched, 1);
  assert.equal(result.threads[0].missing, 1);
  assert.equal((await run(data)).files.length, 0);
  assert.equal((await vault.readText('raw/old.md')).content, existing);
});
