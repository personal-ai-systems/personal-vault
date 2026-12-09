#!/usr/bin/env node
import { readFile, writeFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { conversationDryRun } from '../integrations/codex/conversation-dry-run.mjs';

const args = process.argv.slice(2), options = {};
while (args.length) {
  const key = args.shift(), value = args.shift();
  if (!['--root', '--output', '--titles', '--time-zone', '--metadata-only'].includes(key) || !value) throw new Error('Use --root PATH --output PATH [--titles JSON] [--time-zone IANA] [--metadata-only RELATIVE_PATH]. Dry-run only.');
  if (key === '--metadata-only') (options.metadataOnly ||= []).push(value);
  else options[key.slice(2)] = value;
}
if (!options.root || !options.output) throw new Error('Select an existing --root and an explicit --output outside that Vault.');
const root = await realpath(options.root), output = path.resolve(options.output);
const outputParent = await realpath(path.dirname(output));
if (outputParent === root || outputParent.startsWith(root + path.sep)) throw new Error('Dry-run output must be outside the Vault; no active index or raw file may be overwritten.');
const titles = options.titles ? JSON.parse(await readFile(options.titles, 'utf8')) : {};
const report = await conversationDryRun({ root, titles, timeZone: options['time-zone'] || 'Australia/Sydney', metadataOnly: options.metadataOnly });
await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify({ output, counts: report.counts, dayIndexes: report.proposedIndexWrites.length, conversationDayGroups: report.groups.length, conflicts: report.conflicts.length, applied: false }));
