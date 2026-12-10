# Daily conversation navigation

The owner-approved layout is year → month → day → conversation. A day contains
only that day's saved user/assistant messages. It is a transcript view, not an
AI-generated summary or a replacement for the original files.

## Sources and dates

New local Codex captures use `raw/YYYY/MM/DD/<readable title>.md`. Historical
session files remain unchanged: their first capture date is not the date of
every message they contain. The derived navigation reads message-level times
from supported Codex captures and timestamped bulk `chatgpt-export` Markdown.
The configured IANA timezone decides calendar boundaries; hook timestamps are
labelled observation time, not a claimed original provider send time.

Known service envelopes and their paired assistant replies are excluded from
ordinary daily navigation when the turn contains no genuine user input. A
context-reference wrapper is omitted without suppressing real messages sharing
its turn, including when the messages are saved in separate files. Clarification
answer envelopes contain human input and remain part of the dialogue. Assistant
answers may quote reference headings without becoming service messages.
Tool/system records in a bulk export are excluded.
A recorded user role alone cannot prove human authorship. Unrecognised origins
remain uncertain rather than being silently discarded. Exact repeated event
identities are deduplicated; different recorded versions are preserved.

The simpler `openai-export` and early `codex-jsonl` Markdown formats omit
message times. Their originals stay accessible, with an explicit coverage gap;
a filename, conversation creation date or modification time cannot replace the
missing information. Original provider JSON may help later, but stored host
paths are not followed automatically. A bulk Markdown export also cannot recover
omitted branches, original message IDs or assistant channels. The UI labels
unknown assistant-channel coverage rather than certifying final-only answers.

## Rebuildable index and shared access

`indexes/conversations/index.json` is readable JSON containing source paths and
hashes, message identities, roles, timestamps, day/chat groups and source text
locators. It contains no duplicate conversation text. `contentStart` and
`contentEnd` are UTF-16 string offsets for JavaScript readers; line locators and
content hashes are also included. Consumers must verify the current whole-source
hash and the extracted message hash before presenting it. Attachments retain
the original message's source path for relative link resolution.

A local consumer can read this index and the same readable originals through
the library/filesystem. A remote consumer uses the existing authenticated
`vault_files_read` operation. No new transport-specific storage, database,
model call or paid API is required. An index is navigation, not evidence that a
model understands or has reviewed every saved statement.

## Explicit publication and maintenance

Test against a temporary Vault first. Publishing against an existing user's
Vault requires authorization for that folder and scope:

```sh
node scripts/conversation-index.mjs --root /selected/vault \
  --enable true --time-zone Australia/Sydney --titles /selected/title-map.json
```

The optional title map is a JSON object of stable conversation IDs to actual
host titles. Titles are display metadata, never conversation identity.
`indexes/conversations/config.json` records opt-in, timezone, title map and
owner-protected metadata-only prefixes. Symlinks and attachment subtrees are not
read as conversations. An unconfigured Vault stays unchanged.

The existing `scripts/context-index.mjs refresh`/`watch` worker maintains this
opt-in view after its ordinary source scan. There is no second scheduler.
Unchanged source signatures reuse a hash-checked locator cache; changed sources
are reparsed, with periodic full hash verification. The cache contains no
message bodies and is disposable. Parser and classification versions invalidate
older caches even when source bytes and timestamps have not changed.
New, edited, renamed or removed sources are
reconciled from the readable files. Source races abort publication and leave the
previous index intact for the next refresh. Errors are not called success.

Publication atomically replaces the complete index. `previous.json` retains the
prior successful version; `freshness.json` records the exact successful check.
To hold a rollback, first disable the readable config, then restore the validated
previous index. Re-enabling maintenance rebuilds from current originals. Raw
files, attachments, authored context annotations and task statuses are untouched.

## User interface

Files keeps the original Vault root. Under `raw`, **Daily conversations** shows
years, months, days and named chats. **Original files** switches back to the real
folder/file tree, including non-conversation imports and technical material.
Other Vault folders retain ordinary browsing. A missing optional index preserves
the normal file browser; a damaged or inaccessible index reports an error.

A projected chat is read-only. **Original sources** opens its actual saved file
for the usual edit/archive/restore operations. The synthetic row cannot delete,
archive or edit the source. If a source changed since indexing, the reader
reports that conflict and asks for refresh; it never slices new bytes using old
positions or silently replaces unavailable originals.

An isolated export/demo is a review artifact. It must not be indexed as another
canonical conversation archive. UI source acceptance, a packaged app, an
installed version and a public release are separate verification stages.
