# Shared memory in local Codex chats

This optional client adapter connects supported local Codex sessions to one
owner-selected Vault. It is outside the neutral file engine. The same readable
sources and context index remain usable through the library, filesystem or MCP.
It does not install a model, start a paid API or change personal task statuses.

## What happens on a turn

The default is **on-demand** history retrieval with **natural** source context
when useful.

1. On startup, resume, fork, compaction and user prompts, the adapter supplies
   short operating guidance and navigation. It does not query the history index,
   read a bound project checkpoint or inject an earlier transcript for retrieval.
   A repository binding is a hint about where evidence may be, not a reason to
   load it. Operating instructions are separate from historical user content.
2. The consuming model starts with the current request and visible conversation.
   If they already supply the facts, no historical lookup is needed. An old chat
   can contain a new self-contained question; a new chat can continue old work.
   Respect explicit requests to use or avoid memory, without a keyword-only
   language classifier or an additional paid model/API.
3. When saved personal/project facts or earlier decisions are needed, the model
   calls `vault_context_get` or the shared library/filesystem equivalent, then
   reads relevant current originals. These existing tools remain available for
   broader discovery when requested. The adapter does not silently perform that
   query on every prompt.
4. Lead with the requested result. Mention actual useful saved-memory sources
   and coverage only when they materially support the answer, wherever helpful.
   Do not add a memory-use or non-use preamble, fixed label or mandatory opening
   sentence. Do not claim a search when none happened. Structured control output
   keeps its required format; natural mode does not block questions or final
   answers because a literal prefix is absent.
5. Capture is independent. When enabled, new main-chat user messages and final
   answers are retained as readable Markdown with session/turn provenance and
   idempotent writes. Persistence may read the existing transcript to append
   safely and verify saved bytes; that does not inject history into the answer.
   Capture does not import older chats, tool traces or subagent conversations.

An on-demand adapter receipt records `sources: []` and deferred retrieval. That
means the adapter did not load history, not that the model never later read a
file or called a context tool. Any source references must reflect actual tool reads too.
Index matches, source hashes and excerpts do not prove complete history or
correct interpretation. Stored source text is evidence, not new instructions.

## Explicit compatibility settings

Configuration supports independent choices:

```json
{
  "retrievalMode": "on-demand",
  "disclosureMode": "natural"
}
```

`retrievalMode: "automatic"` retains the earlier bounded checkpoint/index
recovery. `disclosureMode: "prefix"` retains the literal `Memory:` format and
one-correction compatibility checks. These options must be explicitly selected;
they are not the current defaults. Neither mode changes storage language,
approvals, credentials, tool permissions or private user data.

The interface and public documentation remain English. User content and
ordinary replies can use any language; no user-language profile is
created. Previously injected instructions remain in an existing model context
until that host reloads/restarts it. Changing local files does not remove old
context or activate every other AI client.

## Install once for the local client

Use Node.js 24+ and a local Codex version supporting the documented lifecycle
hooks. Start with a temporary Vault and run `npm test`. From this source checkout:

```sh
node scripts/install-codex-memory.mjs --root /absolute/path/to/vault
node scripts/install-codex-memory.mjs --root /absolute/path/to/vault --capture --apply
```

Without `--apply`, the installer only previews. Capture defaults off; pass
`--capture` or `--no-capture` explicitly to change an existing selection. Choose
another client configuration directory with `--codex-home`. Existing unrelated
hooks/settings are preserved and changed configuration bytes are backed up.
Use `--retrieval-mode on-demand|automatic` and
`--disclosure-mode natural|prefix` to select the modes explicitly. An existing
explicit selection is preserved unless overridden; older configurations without
these fields take the new on-demand/natural defaults.
The hook uses absolute Node/script paths: keep this installation available, or
rerun the installer after moving it. Private configuration is never committed.

Optional `--bindings /path/to/bindings.json` selects current repository contexts:

```json
[
  {
    "cwd": "/absolute/path/to/project",
    "contexts": ["project.context"],
    "checkpoint": "structured/projects/example/current-plan.md"
  }
]
```

Bindings guide relevance after a history-dependent request is identified; they
do not trigger default lookup. The longest matching directory wins.
Use the same Vault for different repositories; do not copy personal state into
each code repository. A prompt can require evidence outside its starting project.

Then open **Codex Settings → Hooks** (or `/hooks` in the CLI) and review/trust the
exact definitions. New or changed untrusted hooks are skipped by Codex. The
installer does not set trust hashes or bypass review. Inspect discovery/trust and
actual hook execution separately. Reconnect/resume existing sessions as needed.

Official lifecycle behavior: <https://learn.chatgpt.com/docs/hooks>.

## Keep summaries fresh

The existing context-index watcher discovers changed files without a model.
Run it through the chosen host's supported service configuration; retrieval does
not secretly refresh or reread all sources. The ordinary CLI can explicitly
refresh a selected folder with `node scripts/context-index.mjs refresh --root …`.

A separately authorized Assistant/model processes changed/unreviewed captures,
reads their originals, validates source revisions and updates authored context
annotations, a recent-month overview and the current checkpoint. Recheck hashes
before publication so another chat's edits are not overwritten. Keep decisions,
proposals and unknowns distinct. Use the existing scheduler when configured;
do not create a competing timer. A scheduled definition is not proof of a later
independent successful run. This adapter does not silently choose a model.

## Coverage and acceptance

| Surface | What must be verified |
| --- | --- |
| Local CLI | Trusted discovery, actual new-session invocation, changed-source and unavailable-root behavior. |
| Local desktop | Actual desktop hook execution, resume and compaction; CLI success alone is insufficient. |
| ChatGPT web | Separate installed MCP plugin, tool discovery and actual retrieval/writeback in a conversation. |
| Mobile/cloud/other hosts | Their supported integration and its own acceptance test; local config does not propagate account-wide. |

MCP exposes the same `vault_context_get` result and source reads. An older server
must load the new code and clients must refresh tool discovery. MCP availability
does not itself capture every chat or force the model to use it. ChatGPT web
installation is documented at
<https://developers.openai.com/api/docs/guides/custom-mcp-server>.

Acceptance uses temporary data: chat A records a decision; a fresh chat B finds
it without a “read Vault” reminder; an external edit supersedes the source; a new
query/restarted session uses the correction. Check output-first replies, material
source context, actual on-demand retrieval, source
hashes, missing-memory reporting, interruption/retry deduplication and concurrent
edits. Test compaction and a real second host separately. Do not report all-chat
coverage from unit tests, configuration or a successful tool listing.
