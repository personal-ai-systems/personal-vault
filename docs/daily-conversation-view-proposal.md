# Daily conversation view — proposal

Status: the owner approved the December demonstration and requested all-month
daily navigation on 9 December 2026. New capture and source-linked historical
navigation are implemented locally. See [daily conversations](daily-conversations.md).
The earlier dry-run review gate below is historical; original raw migration and
cleanup remain outside this navigation repair.

## Expected experience

Select a calendar day, then an existing conversation title, and read only that
day's user messages and final assistant answers. Preserve message order and exact
meaningful text. Project/channel grouping is optional; users need not classify a
message before capture. A daily transcript is not a generated summary.

## Pre-repair gaps and remaining historical limits

- The earlier `integrations/codex/capture.mjs` fixed `capturePath` at first capture and appended
  the same session across days. The first date in a filename does not identify
  every message date. Stored titles are generic; session identity is available.
- `scripts/import-openai-export.mjs` preserves conversation title/id and global
  created/updated dates but drops message-level timestamps. A new index cannot
  reconstruct information absent from the imported Markdown. Recover it from an
  available original export or mark the date unknown.
- The existing bulk `chatgpt-export` format is different: it keeps source message
  times and titles. Its daily navigation is recoverable, but original message
  IDs, assistant channels and unselected branches are not retained. A computed
  content hash must not be called verification against a saved provider hash.
- The current Files view shows the original filesystem, including imports and
  asset folders. Ordinary conversation navigation needs a separate date/chat
  projection over those sources. Keep Files available for exact originals.
- The context index inventories files/passages. Freshness or hash verification
  does not establish daily conversation reconstruction or human authorship.
- Known service-envelope exclusions reduce capture noise; role `user` alone
  still does not establish human origin. Do not silently guess unknown origins.

The current product boundary and fluid-capture protocol require readable
originals, optional classification and rebuildable derived navigation. They do
not currently specify the complete daily conversation contract described here.
This proposal records the owner's new explicit clarification without pretending
the old implementation already followed it.

The implemented local capture now writes readable day/chat files, preserves old
raw sources, retains event/day identity across retries and recovers interrupted
saves. The shared UI presentation accepts both legacy and daily envelopes.
`scripts/conversation-dry-run.mjs` emits source-linked candidate day indexes only;
its output path must be outside the Vault and it has no apply mode. Original
files, current indexes and attachment bytes remain unchanged by the dry-run.

## Repair sequence (review approved on 9 December 2026)

1. Preview one real day from existing sources without modifying them. Verify
   source/message hashes, titles, day boundaries, exclusions and coverage gaps.
2. Extend the existing mechanical index worker with day/conversation/message
   locators. No database, paid model, second scheduler or forced project folders.
   Store source paths/revisions and stable message/conversation identity. Titles
   are display metadata, never the sole identity or a deduplication key.
3. Future capture writes one readable conversation slice per local day, for
   example `raw/YYYY/MM/DD/<readable-chat-title>.md`. Retain stable identity in
   minimal provenance; resolve title collisions without merging conversations.
   Prefer actual source-event time; otherwise label the available recorded-time
   basis. Keep the configured timezone explicit. The exact layout is proposed.
4. Historical rebuilding initially changes derived navigation only. Preserve all
   raw sources and attachment bytes/links. Missing dates, messages or attachments
   are gaps, not invented data. Optional exports must not become competing
   canonical transcripts or duplicate search evidence.
5. Publish a dry-run manifest before broad application. Validate midnight and
   timezone boundaries, same-title chats, repeated events, meaningful edits,
   branches, source changes and interrupted rebuilds. Re-read changed sources;
   atomically publish only a complete validated index. Keep the prior index for
   rollback. Physical migration, cleanup and installed-app replacement need their
   own concrete review and authorization.

Filesystem/library/MCP consumers must resolve the same readable source messages
and report the same coverage gaps. A UI-only grouping must not be presented as
new capture storage, a complete provider archive or successful migration.
