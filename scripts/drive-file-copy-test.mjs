#!/usr/bin/env node
// Execute the actual scheduled script with disposable local endpoints only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { accessSync, constants, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../deploy/backup-personal-vault-to-google-drive.sh', import.meta.url));
const executable = (file) => { try { accessSync(file, constants.X_OK); return true; } catch { return false; } };
const rclone = [process.env.PERSONAL_VAULT_TEST_RCLONE, '/opt/homebrew/bin/rclone', '/usr/local/bin/rclone', ...(process.env.PATH ?? '').split(path.delimiter).map((dir) => path.join(dir, 'rclone'))].find((file) => file && executable(file));
if (process.platform !== 'darwin' || !executable('/bin/zsh') || !rclone || spawnSync('/bin/zsh', ['-fc', 'zmodload zsh/system']).status !== 0) {
  console.log('SKIP Drive file-copy tests: macOS zsh/system and an installed rclone are required.');
  process.exit(0);
}
const keepFixtures = process.env.PERSONAL_VAULT_TEST_KEEP_FIXTURES === '1';
const fixture = realpathSync(mkdtempSync('/private/tmp/personal-vault-file-copy-test-'));
const callsFile = path.join(fixture, 'calls.jsonl'), wrapperModule = path.join(fixture, 'rclone-wrapper.mjs'), wrapper = path.join(fixture, 'rclone-wrapper');
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
writeFileSync(wrapperModule, String.raw`import { appendFileSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const args = process.argv.slice(2);
const [command, source, destination] = args;
const root = process.env.PV_COPY_TEST_ROOT;
const inside = (value) => path.resolve(value).startsWith(root + path.sep);
if (!['copy', 'check'].includes(command) || !inside(source) || !inside(destination) || destination.includes(':')) throw new Error('Test wrapper refuses non-fixture endpoints.');
const configIndex = args.indexOf('--config');
if (configIndex < 0 || args[configIndex + 1] !== process.env.PV_COPY_TEST_CONFIG) throw new Error('Test wrapper refuses a non-fixture configuration.');
const mode = process.env.PV_COPY_TEST_MODE ?? '';
let status, output;
if (mode === 'fail-copy' && command === 'copy') {
  status = 31; output = 'Injected copy failure';
} else {
  const result = spawnSync(process.env.PV_COPY_TEST_RCLONE, [...args, '--use-json-log', '--log-level', 'INFO', '--stats', '0', '--cache-dir', path.join(root, 'cache'), '--temp-dir', path.join(root, 'runtime')], { encoding: 'utf8' });
  status = result.status ?? 1; output = (result.stdout ?? '') + (result.stderr ?? '');
  if (result.error) output += String(result.error);
  if (status === 0 && command === 'copy' && mode === 'corrupt-after-copy') {
    const target = path.join(destination, 'raw', 'note.md');
    const previous = statSync(target), bytes = readFileSync(target);
    bytes[0] ^= 1; writeFileSync(target, bytes); utimesSync(target, previous.atime, previous.mtime);
  }
}
appendFileSync(process.env.PV_COPY_TEST_CALLS, JSON.stringify({ command, args, mode, status, output }) + '\n');
process.stdout.write(output); process.exit(status);
`);
writeFileSync(wrapper, '#!/bin/sh\nexec ' + quote(process.execPath) + ' ' + quote(wrapperModule) + ' "$@"\n', { mode: 0o700 });
const inherited = { ...process.env };
for (const name of Object.keys(inherited)) if (/^(RCLONE_|PERSONAL_VAULT_|PV_COPY_TEST_)/.test(name)) delete inherited[name];
let assertions = 0;
const expect = (condition, message) => { assertions++; assert.ok(condition, message); };
const put = (base, relative, bytes) => { const target = path.join(base, relative); mkdirSync(path.dirname(target), { recursive: true }); writeFileSync(target, bytes); return target; };
const files = (base, relative = '') => !existsSync(base) ? [] : readdirSync(path.join(base, relative), { withFileTypes: true }).flatMap((entry) => {
  const next = path.join(relative, entry.name); return entry.isDirectory() ? files(base, next) : [next];
}).sort();
const calls = () => existsSync(callsFile) ? readFileSync(callsFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
const makeCase = (name) => {
  const root = path.join(fixture, name), source = path.join(root, 'Vault with spaces'), config = path.join(root, 'copy configuration'), destination = path.join(root, 'Drive Files'), legacy = path.join(root, 'old archive destination'), rcloneConfig = path.join(root, 'empty-rclone.conf');
  mkdirSync(source, { recursive: true }); mkdirSync(config, { recursive: true }); writeFileSync(rcloneConfig, '');
  return { root, source, config, destination, legacy, rcloneConfig };
};
const run = (testCase, options = {}) => {
  const before = calls().length;
  const result = spawnSync('/bin/zsh', ['-f', script, ...(options.args ?? [])], { encoding: 'utf8', timeout: 30000, env: {
    ...inherited, PERSONAL_VAULT_ROOT: testCase.source, PERSONAL_VAULT_CONFIG_DIR: testCase.config,
    PERSONAL_VAULT_DRIVE_COPY_REMOTE: testCase.destination, PERSONAL_VAULT_RCLONE_REMOTE: testCase.legacy,
    RCLONE_BIN: wrapper, RCLONE_CONFIG_FILE: testCase.rcloneConfig,
    PV_COPY_TEST_ROOT: fixture, PV_COPY_TEST_CONFIG: testCase.rcloneConfig, PV_COPY_TEST_CALLS: callsFile,
    PV_COPY_TEST_RCLONE: realpathSync(rclone), PV_COPY_TEST_MODE: options.mode ?? '', ...(options.env ?? {}),
  } });
  if (result.error) throw result.error;
  return { ...result, output: (result.stdout ?? '') + (result.stderr ?? ''), calls: calls().slice(before) };
};
const succeeded = (result, label) => expect(result.status === 0, label + ': ' + result.output);
const receiptFiles = (item) => ['google-drive-file-copy-latest.md', 'google-drive-file-copy-check.txt'].map((name) => path.join(item.config, name));
const receipts = (item) => receiptFiles(item).map((file) => ({ file, content: readFileSync(file, 'utf8'), ino: statSync(file, { bigint: true }).ino, mtime: statSync(file, { bigint: true }).mtimeNs }));
const unchangedReceipts = (previous, label) => {
  for (const item of previous) { const current = statSync(item.file, { bigint: true }); expect(readFileSync(item.file, 'utf8') === item.content && current.ino === item.ino && current.mtimeNs === item.mtime, label); }
};
const noTransientState = (item) => expect(!files(item.config).some((name) => name.includes('.tmp.')), 'Temporary receipt files must be cleaned up');
const copiedObjects = (result) => result.calls.flatMap((call) => call.output.split('\n').flatMap((line) => {
  try { const event = JSON.parse(line); return event.msg?.startsWith('Copied (') ? [event.object] : []; } catch { return []; }
}));

const lockHolders = new Set();
const holdLock = async (file) => {
  const child = spawn('/bin/zsh', ['-f', '-c', 'zmodload zsh/system || exit 10; : >> "$1"; zsystem flock -t 0 -f HELD_LOCK "$1" || exit $?; print -r -- ready; IFS= read -r release', 'fixture-lock-holder', file], { stdio: ['pipe', 'pipe', 'pipe'] });
  lockHolders.add(child);
  const stopped = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  await new Promise((resolve, reject) => {
    let ready = false, output = '';
    const timer = setTimeout(() => reject(new Error('Lock holder did not become ready: ' + output)), 5000);
    child.stdout.on('data', (chunk) => { output += chunk; if (!ready && output.includes('ready')) { ready = true; clearTimeout(timer); resolve(); } });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.once('error', (error) => { clearTimeout(timer); reject(error); });
    child.once('exit', () => { if (!ready) { clearTimeout(timer); reject(new Error('Lock holder exited before readiness: ' + output)); } });
  });
  return { child, stopped };
};
const releaseLock = async (holder, crash = false) => {
  if (crash) holder.child.kill('SIGKILL'); else holder.child.stdin.end('\n');
  const stopped = await holder.stopped; lockHolders.delete(holder.child); return stopped;
};

let complete = false;
try {
  const main = makeCase('main');
  const included = {
    'raw/note.md': '# stable source\n', 'structured/meeting.md': '# meeting\n',
    'structured/meeting.assets/document.pdf': '%PDF-1.7\nsynthetic attachment\n',
    'incoming/space ünicode.txt': 'Unicode fixture\n', 'archive/retained.md': 'Retain if removed at source\n',
    'indexes/backup-state/old-receipt.md': 'Historical receipt\n', 'structured/project/logs/notes.md': 'Ordinary nested content\n',
  };
  for (const [relative, bytes] of Object.entries(included)) put(main.source, relative, bytes);
  for (const relative of ['.DS_Store', 'nested/.DS_Store', '.env', '.env.local', 'structured/.env.production', '.git/config', 'nested/.git/config', '.trash/deleted.md', 'nested/.trash/deleted.md', 'logs/runtime.log', 'tmp/working.md']) put(main.source, relative, 'Excluded fixture\n');
  const outside = put(main.root, 'outside/original.txt', 'Outside bytes\n');
  symlinkSync(outside, path.join(main.source, 'external-file-link'));
  symlinkSync(path.dirname(outside), path.join(main.source, 'external-directory-link'));
  symlinkSync(path.join(main.root, 'missing'), path.join(main.source, 'dangling-link'));
  const fixedSeconds = 1700000000, changedSource = path.join(main.source, 'raw/note.md'), changedDestination = path.join(main.destination, 'raw/note.md');
  utimesSync(changedSource, fixedSeconds, fixedSeconds);

  let result = run(main);
  succeeded(result, 'Initial copy/check');
  expect(JSON.stringify(files(main.destination)) === JSON.stringify(Object.keys(included).sort()), 'Only eligible ordinary files should copy');
  for (const [relative, bytes] of Object.entries(included)) expect(readFileSync(path.join(main.destination, relative), 'utf8') === bytes, 'Initial content must match: ' + relative);
  expect(result.calls.map((call) => call.command).join(',') === 'copy,check', 'Actual script must copy and verify');
  expect(!existsSync(main.legacy), 'Legacy archive destination variable must be ignored');
  expect(receiptFiles(main).every((file) => existsSync(file)), 'Successful verification must publish both receipts');
  noTransientState(main);

  const beforeInodes = Object.fromEntries(files(main.destination).map((file) => [file, statSync(path.join(main.destination, file)).ino]));
  result = run(main); succeeded(result, 'Unchanged copy/check');
  expect(copiedObjects(result).length === 0, 'Unchanged run must transfer no files');
  expect(Object.entries(beforeInodes).every(([file, ino]) => statSync(path.join(main.destination, file)).ino === ino), 'Unchanged destination files must not be replaced');

  const edit = readFileSync(changedSource); edit[2] ^= 1; writeFileSync(changedSource, edit); utimesSync(changedSource, fixedSeconds, fixedSeconds);
  expect(statSync(changedSource).mtimeMs === statSync(changedDestination).mtimeMs && statSync(changedSource).size === statSync(changedDestination).size, 'Edited fixture must preserve exact size and mtime');
  result = run(main); succeeded(result, 'Same-size edit with unchanged mtime');
  expect(readFileSync(changedDestination).equals(edit), 'Checksum copy must detect changed bytes');
  expect(JSON.stringify(copiedObjects(result)) === JSON.stringify(['raw/note.md']), 'Only changed file should transfer');

  const retained = path.join(main.destination, 'archive/retained.md'), retainedBytes = readFileSync(retained);
  unlinkSync(path.join(main.source, 'archive/retained.md'));
  result = run(main); succeeded(result, 'Source deletion with one-way verification');
  expect(readFileSync(retained).equals(retainedBytes), 'Source deletion must not remove destination-only files');
  expect(result.calls.find((call) => call.command === 'check')?.args.includes('--one-way'), 'Verification must tolerate destination-only files');

  const dry = makeCase('dry-run'); put(dry.source, 'raw/dry.md', 'Must not copy\n');
  result = run(dry, { args: ['--dry-run'] }); succeeded(result, 'Dry run');
  expect(files(dry.destination).length === 0, 'Dry run must not copy file bytes');
  expect(receiptFiles(dry).every((file) => !existsSync(file)), 'Dry run must not publish receipts');
  expect(result.calls.length === 1 && result.calls[0].command === 'copy' && result.calls[0].args.includes('--dry-run'), 'Dry run must use rclone dry-run without verification publication');
  noTransientState(dry);

  for (const destination of [main.source, path.join(main.source, 'nested-copy'), main.root]) {
    result = run(main, { env: { PERSONAL_VAULT_DRIVE_COPY_REMOTE: destination } });
    expect(result.status !== 0 && result.output.includes('must not overlap') && result.calls.length === 0, 'Equal, descendant and ancestor destinations must reject before rclone');
  }
  for (const config of [main.source, path.join(main.source, 'copy-state')]) {
    result = run(main, { env: { PERSONAL_VAULT_CONFIG_DIR: config } });
    expect(result.status !== 0 && result.output.includes('outside the Vault') && result.calls.length === 0, 'Runtime state inside source must reject before rclone');
  }
  const internalCredentials = put(main.source, 'empty-credentials.conf', '');
  result = run(main, { env: { RCLONE_CONFIG_FILE: internalCredentials } });
  expect(result.status !== 0 && result.calls.length === 0, 'Credential configuration inside source must reject before rclone');
  unlinkSync(internalCredentials);

  let previous = receipts(main);
  const lock = path.join(main.config, 'google-drive-file-copy.lock');
  const lockInode = statSync(lock).ino;
  const holder = await holdLock(lock);
  result = run(main); succeeded(result, 'Active advisory-lock skip');
  expect(result.output.includes('already running') && result.calls.length === 0, 'Active advisory lock must skip before copying');
  unchangedReceipts(previous, 'Active advisory-lock skip must preserve receipts');
  const crashed = await releaseLock(holder, true);
  expect(crashed.signal === 'SIGKILL', 'Crash fixture must terminate the lock holder');
  result = run(main); succeeded(result, 'Advisory lock released by process termination');
  expect(result.calls.map((call) => call.command).join(',') === 'copy,check', 'Process termination must release the OS lock');
  expect(statSync(lock).ino === lockInode, 'Lock file must retain its inode after process termination and rerun');
  const graceful = await holdLock(lock);
  expect((await releaseLock(graceful)).code === 0, 'Graceful fixture lock holder must exit successfully');
  result = run(main); succeeded(result, 'Advisory lock released by normal exit');
  expect(result.calls.map((call) => call.command).join(',') === 'copy,check', 'Normal process exit must release the OS lock');

  previous = receipts(main); result = run(main, { mode: 'fail-copy' });
  expect(result.status !== 0 && result.calls.length === 1 && result.calls[0].status === 31, 'Failed copy must stop before checking');
  unchangedReceipts(previous, 'Failed copy must preserve success receipts'); noTransientState(main);

  previous = receipts(main); result = run(main, { mode: 'corrupt-after-copy' });
  expect(result.status !== 0 && result.calls.map((call) => call.command).join(',') === 'copy,check' && result.calls[1].status !== 0, 'Actual check must reject equal-size destination corruption');
  unchangedReceipts(previous, 'Failed check must preserve success receipts'); noTransientState(main);
  result = run(main); succeeded(result, 'Repair after failed check');
  expect(readFileSync(changedDestination).equals(edit), 'Normal rerun must repair destination');
  noTransientState(main);

  const child = spawnSync('/usr/bin/true', [], { encoding: 'utf8' });
  const stalePid = child.pid;
  expect(child.status === 0 && Number.isInteger(stalePid), 'Stale-content fixture must use an exited real child PID');
  let deadPid = false;
  try { process.kill(stalePid, 0); } catch (error) { deadPid = error.code === 'ESRCH'; }
  expect(deadPid, 'Stale-content fixture PID must not exist');
  writeFileSync(lock, String(stalePid) + '\n');
  result = run(main); succeeded(result, 'Unlocked stale PID text');
  expect(result.calls.map((call) => call.command).join(',') === 'copy,check', 'Stale PID text must not block an unlocked advisory lock');
  expect(statSync(lock).ino === lockInode, 'Lock file must not be unlinked or replaced');
  noTransientState(main);

  writeFileSync(path.join(fixture, 'report.json'), JSON.stringify({ status: 'PASS', assertions, script: 'deploy/backup-personal-vault-to-google-drive.sh', scriptSha256: createHash('sha256').update(readFileSync(script)).digest('hex'), rcloneVersion: spawnSync(rclone, ['version'], { encoding: 'utf8' }).stdout.split('\n')[0], endpoints: 'disposable local fixtures only', configuration: 'empty temporary regular file; no real credentials', calls: calls() }, null, 2) + '\n');
  complete = true;
  if (keepFixtures) console.log('Fixture report: ' + path.join(fixture, 'report.json'));
  console.log('PASS Drive file-copy script: ' + assertions + ' assertions; local disposable endpoints, empty configuration, no cloud access.');
} catch (error) {
  console.error('Drive file-copy fixture retained: ' + fixture);
  throw error;
} finally {
  for (const holder of lockHolders) holder.kill('SIGKILL');
  if (complete && !keepFixtures) rmSync(fixture, { recursive: true, force: true });
}
