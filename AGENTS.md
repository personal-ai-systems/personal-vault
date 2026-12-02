# Personal Vault

## The idea

Personal Vault is a user-owned memory store, independent of Personal Assistant.
Read [the current product boundary](docs/product-boundary.md) before making
architecture, positioning or UI-scope decisions. The independent file browser
belongs to Vault; daily planning, interpretation and execution do not.

The memory lives in a normal folder that belongs to its user.

The files in that folder are the product. A person must be able to open the folder in Finder, read a note in any Markdown editor, move it, back it up and understand what is there without an app or an account.

The API and MCP server are a helpful doorway to those same files. They must not create a second hidden storage system.

Local applications may use the shared `personal-vault` library directly. A local
Assistant does not need an MCP server or public hosting. Vault owns neutral file
operations; Assistant owns meaning and workflows. Remote clients can use an
authenticated API/MCP connection. Neither mode changes the readable folder.

## Use saved context only when needed

Decide whether the current request needs saved personal/project history before
searching the Vault. A self-contained question does not need history, including
in a long-running project chat. A new chat may need it when the user asks about
an earlier decision or continuation. Chat age, working directory, broad words
and a project binding alone are not retrieval triggers.

Respect explicit requests to use or avoid memory. For history-dependent work,
use the existing context tools/locators and read only relevant current sources.
Read operating instructions at startup or revision changes; do not repeatedly
reread them or treat them as personal-history retrieval. Reading code or a file
explicitly requested by the user is separate from searching old conversations.

Lead with the requested result. Mention useful saved-memory sources and scope
only when they materially support the answer, wherever helpful. Do not add a
memory-use or non-use preamble, fixed label or mandatory opening sentence.
Never imply a search, original read or complete history that did not happen.
Keep structured control output, such as heartbeat XML, in its required format.

The optional Codex adapter defaults to on-demand retrieval and natural source
explanation; capture remains separate. See [client behavior](docs/codex-memory.md).

## Keep it simple

- Keep the MVP interface, public documentation, agent instructions and code
  comments in English. Preserve user content and Unicode fixtures in their
  original language; do not infer a project or language profile from a prompt.
  Additional interface localization is deferred. See the product boundary.

- Markdown notes and normal attachments are the source of truth.
- Keep meaningful names and folders such as `raw/2026/08/` and `structured/`.
- Return readable paths from the API, never internal names.
- Save attachments beside their Markdown file in a visible `.assets` folder.
- Search the files themselves. A temporary cache is optional and must never be required to read the Vault.
- Archive by moving a file into the visible `archive/` folder. Do not permanently delete user files during normal use.
- Personal Vault stores files. Personal Assistant decides what Health, Today, Planner or projects mean.

## Before changing code

1. Test only against a temporary folder.
2. Do not touch a real Vault unless the user explicitly asks.
3. Keep the public API small: list, read, create, update, search, attach, archive and restore.
4. Do not introduce hidden storage formats, internal names, or application-specific concepts.
5. Do not commit personal files, tokens, backups or logs.

## Scope of this chat

Current paired desktop UI redesign and continuation checklist:
`../personal-vault-ui/docs/simple-ui-redesign-handoff.md`. It owns normal versus
advanced presentation; file lifecycle operations remain in this repository.
Do not confuse local redesign work with the published preview.3 archives.

This conversation is for **Personal Vault development only**: this repository
(file API, MCP server, scripts, docs) and the paired `personal-vault-ui`
desktop app.

Out of scope here — keep it in a separate chat:

- Moltis gateway, its web UI, sessions, channels, cron jobs, provider/routing logs.
- Any other project that is not Personal Vault.

Rules for this chat:

1. Investigate Personal Vault first: repository files, `git status`, tests, the
   Vault MCP service and the desktop app.
2. Never answer a Personal Vault question with Moltis runtime evidence, and never
   report Moltis connectivity as Personal Vault status.
3. Personal Vault availability is independent of Moltis. The only shared surface
   is that a client may call the Vault MCP endpoint.
4. Treat the real Vault (`PERSONAL_VAULT_ROOT`, default `~/personal-vault`) as
   read-only unless the user explicitly asks for a change.

## Local runtime facts

Verify these before repeating them; recorded 2026-09-20.

- The Vault MCP server runs as a launchd service `com.kirill.personal-vault.mcp`
  (`~/Library/LaunchAgents/com.kirill.personal-vault.mcp.plist`, `KeepAlive=true`).
- It executes this repository's working tree, bound to `127.0.0.1:8788`, path
  `/mcp`, with `PERSONAL_VAULT_ROOT=$HOME/personal-vault`.
- Because that service holds port 8788, a second manual start
  (`npm run mcp:vault`) fails with `EADDRINUSE`. Pass a different `MCP_PORT` or
  stop the service first.
- Status endpoint: `curl -s http://127.0.0.1:8788/status`. Periodic health log:
  `$PERSONAL_VAULT_ROOT/logs/personal-vault-mcp-health.log`.
- The desktop app is packaged in the sibling `personal-vault-ui`; see
  `docs/desktop-integration.md` and `../personal-vault-ui/docs/desktop-macos.md`.
- Launching either server directly (`node mcp/personal-vault-server.mjs`) is not
  the supported way to start the product. Prefer the service or the desktop app.
