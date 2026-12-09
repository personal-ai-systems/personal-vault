// Stop one isolated refresh process and prove the existing watcher recovers.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'win32') { console.log('POSIX suspended-process fixture skipped on Windows.'); process.exit(0); }
const root = await mkdtemp(path.join(tmpdir(), 'vault-watch-deadline-'));
await mkdir(path.join(root, 'raw'));
// Enough entries to observe the lock before a normal refresh completes.
await Promise.all(Array.from({ length: 150 }, (_, n) => writeFile(path.join(root, `raw/${n}.md`), '# Synthetic\nEvidence.')));
const child = spawn(process.execPath, [fileURLToPath(new URL('./context-index.mjs', import.meta.url)), 'watch', '--root', root, '--interval-ms', '1000', '--debounce-ms', '10', '--refresh-timeout-ms', '1000'], { stdio: ['ignore', 'pipe', 'pipe'] });
const closed = new Promise(resolve => child.once('close', resolve));
let output = '', errors = '';
child.stdout.on('data', data => { output += data; });
child.stderr.on('data', data => { errors += data; });
const until = async predicate => {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw new Error(`Deadline fixture did not progress: ${output} ${errors}`);
};
let paused;
try {
  await until(async () => {
    try { const owner = JSON.parse(await readFile(path.join(root, 'indexes/context-index/refresh.lock/owner.json'), 'utf8')); process.kill(owner.pid, 'SIGSTOP'); paused = owner.pid; return true; } catch { return false; }
  });
  await until(() => output.includes('context-index-error'));
  await until(() => output.includes('context-index-refresh'));
  const manifest = JSON.parse((await readFile(path.join(root, 'indexes/context-index/index.jsonl'), 'utf8')).split('\n')[0]);
  assert.equal(manifest.complete, true);
  assert.equal(manifest.counts.files, 150);
  assert.equal(child.exitCode, null, 'supervisor survived its stalled refresh');
  console.log('Suspended refresh was killed at its deadline; next periodic refresh reclaimed the dead-owner lock and indexed all fixture files.');
} finally {
  child.kill('SIGTERM'); await closed;
  if (paused) { try { process.kill(paused, 'SIGKILL'); } catch {} }
  await rm(root, { recursive: true, force: true });
}
