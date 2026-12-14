#!/usr/bin/env node
import { readFile, stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createVault } from '../lib/index.mjs';
import { reconcileHistory } from '../integrations/codex/reconcile-history.mjs';

const { values } = parseArgs({ options: {
  root: { type: 'string' }, input: { type: 'string' }, from: { type: 'string' },
  until: { type: 'string' }, 'time-zone': { type: 'string' }, apply: { type: 'boolean' },
  'metadata-only': { type: 'string', multiple: true }
} });
if (!values.root || !(await stat(values.root)).isDirectory() || !values.input) {
  throw Error('Select an existing --root and a private --input file. See docs/history-reconciliation.md.');
}
let threads;
try { threads = JSON.parse(await readFile(values.input, 'utf8')); }
catch { throw Error('Cannot read the private JSON input.'); }
const report = await reconcileHistory({ vault: createVault({ root: values.root }), threads,
  from: values.from, until: values.until, timeZone: values['time-zone'],
  metadataOnly: values['metadata-only'], apply: !!values.apply });
process.stdout.write(JSON.stringify(report) + '\n');
