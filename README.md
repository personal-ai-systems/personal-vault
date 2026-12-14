# Personal Vault

**Your models can change. Your project memory stays on your computer.**

A local agent running Qwen tests your notes app and finds a bug. Reconnecting twice creates two drafts. The agent saves the steps and your decision to keep one draft per note. In a new chat, Claude or an OpenAI model can read that record through a connected client and suggest a fix. When you switch back, Qwen can use the same steps to test the next build.

Switch by hand or let a router choose the model. Either way, the shared context lives in ordinary Markdown files and attachments. You choose which clients can read them and where to back them up. A cloud model receives whatever its client sends.

Two things make that possible.

1. **Save the conversation as it happens.** A client with capture enabled writes your messages and the assistant’s replies to readable files in your folder. The [optional local Codex adapter](docs/codex-memory.md) does this. For ChatGPT phone conversations, preview.20 supports [importing an export](#bring-your-chatgpt-history-with-you). It does not automatically record mobile chats.
2. **Pick up where you left off.** The next assistant searches the same folder, reads the relevant conversation and checks for corrections. A trusted local app can read files directly. Compatible clients can request them through MCP. Connecting those tools alone does not save conversations.

Personal Vault keeps the original files readable even if you change providers. Each assistant decides what to look up and how to use it. See the [product boundary](docs/product-boundary.md).

[Check for missing conversations](docs/history-reconciliation.md) with a connected assistant. Preview gaps and recover missing text without replacing existing files.

The MVP interface and public documentation are in English. Your saved memory
can use any language; original files, titles and archives are not translated.
Additional interface languages are deferred until there is demand. See the
[language boundary](docs/product-boundary.md#mvp-language-boundary--7-november-2026).

**[Illustrated desktop guide](https://personal-ai-systems.github.io/personal-vault-ui/)** · [Install or update](https://personal-ai-systems.github.io/personal-vault-ui/#install-the-app) · [Connect AI Assistant](https://personal-ai-systems.github.io/personal-vault-ui/#connect-your-assistant) · [Direct folder access](https://personal-ai-systems.github.io/personal-vault-ui/#work-directly-with-files)

[Try the two-model example](https://personal-ai-systems.github.io/personal-vault-ui/#one-project-across-two-models) · [Set up local Codex capture from source](docs/codex-memory.md#install-once-for-the-local-client)

| Preview.20 | Installer | ZIP alternative |
| --- | --- | --- |
| Windows x64 | [Download EXE](https://github.com/personal-ai-systems/personal-vault-ui/releases/download/v0.2.1-preview.20/Personal-Vault-0.2.1-preview.20-win-x64-setup.exe) | [Windows ZIP](https://github.com/personal-ai-systems/personal-vault-ui/releases/download/v0.2.1-preview.20/Personal-Vault-0.2.1-preview.20-win-x64.zip) |
| Mac — Apple Silicon | [Download DMG](https://github.com/personal-ai-systems/personal-vault-ui/releases/download/v0.2.1-preview.20/Personal.Vault-0.2.1-preview.20-arm64.dmg) | [Mac ZIP](https://github.com/personal-ai-systems/personal-vault-ui/releases/download/v0.2.1-preview.20/Personal.Vault-0.2.1-preview.20-arm64-mac.zip) |

[Release notes](https://github.com/personal-ai-systems/personal-vault-ui/releases/tag/v0.2.1-preview.20) · [SHA-256 checksums](https://github.com/personal-ai-systems/personal-vault-ui/releases/download/v0.2.1-preview.20/SHA256SUMS.txt) · [Build/source receipt](https://github.com/personal-ai-systems/personal-vault-ui/releases/download/v0.2.1-preview.20/source-revisions.json) · [Testing guide](https://github.com/personal-ai-systems/personal-vault-ui/blob/main/docs/testing-preview.md) · [Report a problem](https://github.com/personal-ai-systems/personal-vault-ui/issues)

These public prerelease downloads need no GitHub sign-in and have no 30-day
Actions artifact expiry. Windows is unsigned. The Mac app is ad-hoc signed, not
Developer ID signed or Apple-notarized; OS trust prompts or blocks can remain.

> **Current downloads:** Windows x64 and Apple M-series Macs. Windows installer/UI checks pass on a disposable CI runner; manual Windows 11 browser-download acceptance remains pending. Linux, Intel Mac, Windows ARM64 and secure mobile access are not released in this preview.

## Why use it?

AI chat history is usually tied to one provider. If you move from one model to another, your useful context does not automatically move with you.

Personal Vault keeps that context outside the provider:

- **Your files stay yours.** Notes are Markdown files and attachments in a folder you choose.
- **You can change AI models.** The same folder can support OpenAI GPT or Codex, Anthropic Claude, Google Gemini, DeepSeek, Kimi, or local models such as Llama, Qwen and Mistral through a suitable client.
- **It works without AI.** Browse, search and edit the files in a desktop app, Finder, Windows File Explorer, Obsidian, VS Code or another Markdown editor.
- **AI access is optional.** Compatible clients can use the included local MCP interface to list, read, search, create and update files after you grant access.
- **There is no hidden canonical database.** If the app disappears, the folder is still readable.

```mermaid
flowchart LR
    V["Your Personal Vault folder<br/>Markdown + attachments"]
    S["Personal Vault MCP server"]
    D["Desktop app<br/>Windows x64 + macOS Apple Silicon"]
    E["Finder, File Explorer,<br/>Obsidian or another editor"]
    R["Secure remote access<br/>coming soon"]
    C["Mobile or desktop AI client"]
    M["Model you choose"]

    D <--> S
    S <--> V
    E <--> V
    S <--> R
    R <--> C
    C <--> M
```

## Platform support

Personal Vault is not intended to be tied to macOS. The current implementation is being released in small, testable steps:

| Platform or access path | Status | How it uses the Vault |
| --- | --- | --- |
| macOS Apple Silicon desktop app | **Preview available now** | Bundles the UI and local MCP server; files stay in the selected folder. |
| Vault MCP server on macOS, Windows and Linux | **Available from source; verified in CI on all three platforms** | Runs beside a readable folder using Node.js. Packaged service installers are still to be implemented. |
| Windows x64 desktop app | **Preview available now; Windows 11 manual acceptance pending** | Per-user EXE/ZIP using the same UI, MCP tools and ordinary files; unsigned. |
| Linux desktop app | **Coming soon** | Planned package using the same UI, MCP tools and ordinary files. |
| Intel Mac desktop app | **Coming soon** | Requires a separate signed build and installation testing. |
| ChatGPT web and other remote MCP clients | **Planned** | Connect through an authenticated HTTPS MCP endpoint or secure tunnel to the owner-controlled Vault host. |
| iPhone, iPad and Android | **Planned** | Use a [ChatGPT export](#bring-your-chatgpt-history-with-you) for past chats. The preview has no live mobile capture. |
| iCloud Drive and Google Drive backup | **Planned** | Backup/restore for the readable folder, not a replacement hidden database. |

`localhost:8788` is only for software running on the same computer. A phone cannot reach that address on the Mac. Remote/mobile access must add authentication, HTTPS and an owner-controlled connection method; users should never expose the local port directly to the internet.

## Try the Windows preview

Download the [preview.20 Windows x64 EXE](https://github.com/personal-ai-systems/personal-vault-ui/releases/download/v0.2.1-preview.20/Personal-Vault-0.2.1-preview.20-win-x64-setup.exe),
run it and open **Personal Vault** from the Start menu. It installs for your user
without administrator elevation. Save notes and quit before updating; keep your
existing Vault folder and settings. The preview is unsigned; keep Windows
security protections enabled and report any block. See the
[Windows installation and verification scope](https://github.com/personal-ai-systems/personal-vault-ui/blob/main/docs/desktop-windows.md).

## Try the Mac preview

### 1. Check your Mac

This preview requires an Apple Silicon Mac: M1, M2, M3, M4 or later.

On your Mac, choose **Apple menu → About This Mac**. Look for an **Apple M-series** chip. This build does not run on Intel Macs.

### 2. Download the installer

Download [**Personal.Vault-0.2.1-preview.20-arm64.dmg**](https://github.com/personal-ai-systems/personal-vault-ui/releases/download/v0.2.1-preview.20/Personal.Vault-0.2.1-preview.20-arm64.dmg).

You do not need Node.js, Terminal, an MCP client or an AI subscription to use the app.

### 3. Move the app to Applications

1. Open the downloaded DMG.
2. Drag **Personal Vault** into the **Applications** folder shown in the installer window.
3. Eject the Personal Vault installer.

**Updating an existing copy:** save notes and quit the app first, then choose
**Replace** in Finder. Do not delete the old app first, keep two installed copies,
or remove your Vault folder/settings. Reopen the installed app, check its version
and the selected folder, then reconnect any local Codex session. The preview has
no built-in auto-updater; replacing an ad-hoc-signed build may still require a new
macOS security approval. Developer ID signing and Apple notarization are separate
release requirements, not something reinstalling can fix.

### 4. Approve the first launch

The preview is ad-hoc signed, not Developer ID signed or notarized by Apple.

1. Open **Finder → Applications**.
2. Control-click or right-click **Personal Vault**, then choose **Open**.
3. In the warning dialog, choose **Open**.

If **Open** is not offered, try launching once, then open **System Settings → Privacy & Security**, scroll to **Security**, and choose **Open Anyway** for Personal Vault. Do not disable macOS security globally.

### 5. Choose your folder

For a first test, choose a new empty folder when the folder picker appears, for example:

```text
Documents/Personal Vault Test
```

That folder is your Vault. The app does not upload it, convert it into a database or move existing files into it. After the folder opens, the welcome screen offers three clear choices: import existing OpenAI conversations, create a note or add files in Finder. When upgrading, keep your existing Vault instead of creating or importing another copy. Check **Personal Vault → About Personal Vault → 0.2.1-preview.20**.

## Connect AI Assistant

**Claude Desktop** — open Claude Desktop once, sign in and quit it. In Personal Vault, open a test folder and choose **Personal Vault → Connect Claude Desktop…**. Check the folder before approving. Keep Personal Vault open and restart Claude Desktop. Ask about a saved decision in a new chat and compare the answer with the original. [Connection and removal instructions](https://personal-ai-systems.github.io/personal-vault-ui/#connect-claude-desktop).

Claude can read and change files in whichever Vault is open. Content Claude reads can be sent to Anthropic. For browser-only chat, see [remote MCP and backup copies](https://personal-ai-systems.github.io/personal-vault-ui/#claude-on-the-web-and-google-drive).

**Codex or Claude Code**

1. Open a test Vault and choose **Personal Vault → Connect AI Assistant… → Copy setup prompt**.
2. Leave the app open. Paste into Codex or Claude Code on the same computer and review permission requests. The connection can read and change files in the open Vault.
3. Look for **Connected** after a successful check. The assistant only needs to list up to one entry. If asked, paste the same message in a fresh chat in the same project.

[Verify that another assistant can recall a decision](https://personal-ai-systems.github.io/personal-vault-ui/#verify-a-real-read). Automatic chat capture requires separate setup. For manual connection options see [Connect AI clients](docs/connecting-ai-clients.md).

## Find your way around

| Section | What it is for |
| --- | --- |
| **Memory → Recent** | The default view: the 50 most recently updated saved memories. |
| **Memory → All** | Browse all your saved notes and conversations. Switching Recent / All keeps your search and changes its scope. |
| **Projects** | Browse folders under `structured/projects`, create groups and add links to existing memories or files. Several groups can refer to one original; removing a link leaves that original intact. |
| **Files** | Browse the original Vault folders and files, including technical material. Click a breadcrumb to jump to an ancestor, or use **Up** for the parent folder. |
| **Recently Deleted** | Restore memories you deleted through the app. |

Projects is manual organization, not automatic AI grouping. It does not copy or
move your conversations. Projects and Files share breadcrumbs and Up controls;
Projects stops at its project root and Files at your selected Vault root.
Double-click a memory/file or use **Expand preview** for a larger reading view.

## Bring your ChatGPT history with you

See [Import chat history](https://personal-ai-systems.github.io/personal-vault-ui/#import-chat-history) for the desktop walkthrough and the status of other providers. Only the OpenAI importer has been tested.

To bring your ChatGPT history into a new Vault, follow these steps.

1. In ChatGPT, open **Settings → Data controls → Export data** and confirm the export. OpenAI sends a download link when it is ready; [see OpenAI's export guide](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data).
2. Download the ZIP. Keep it private: an account export can contain sensitive information.
3. Open Personal Vault, check the selected folder and choose **Settings → Import OpenAI data…**.
4. Select the downloaded ZIP. Personal Vault copies each conversation into a readable Markdown file.

The result stays simple and visible:

```text
Personal Vault/
└── raw/
    └── 2026/
        └── 10/
            └── 2026-10-25-openai-weekend-plans.md
```

The conversation title, date, your messages and the assistant's replies are inside the file. A later export can add new conversations. If the Vault already has a conversation with the same ID, the importer skips it, even if you added more messages. The current importer converts conversation text; files and images referenced inside conversations remain in the original OpenAI export.

Check both sides of the conversation in **Memory → All**. Importing history does not enable automatic saving.

## Try it in five minutes

After [connecting your assistant](#connect-ai-assistant) to a test Vault, try this exchange.

1. Ask it to save a decision in Personal Vault. For example, “Our app should keep a single draft per note, even after reconnecting.”
2. Open the saved file in **Files** and check that it contains the decision.
3. Start a fresh chat with a connected assistant. Ask “What did we decide about drafts? Read Personal Vault and show the file path.”
4. Check the answer and the path against the saved file. You can open the same file in Finder or File Explorer.

Dates are not hidden metadata. If you want a chronological journal, keep the date in the file name and folder path so it remains visible in Personal Vault, Finder, Windows File Explorer and any Markdown editor.

## Use it with or without AI

### Without AI

Use the Mac or Windows app, or open the same folder with tools you already use. No AI account, connector or model is required.

### Give selected files to an AI

For an occasional task, attach selected Markdown files to any AI client that accepts file uploads. You decide which files leave your computer.

### Connect a compatible AI client

The current app includes a local MCP service for controlled file operations. A compatible client can list, read, search, create, update, attach, archive and restore files in the selected Vault.

Personal Vault does **not** include model accounts or subscriptions, and it does not automatically connect every provider. Each client must be configured to read the relevant files or connect to the Vault. Switching models preserves the stored memory; it does not silently send that memory to the new provider.

### Use it from a phone

The goal is to talk on your phone and continue on another device without copying the conversation. Today, [import your ChatGPT export](#bring-your-chatgpt-history-with-you) and verify the messages before asking another assistant to use them. [OpenAI limits custom MCP connections to ChatGPT web](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

Live mobile capture would need a compatible app that sends the conversation and an authenticated connection to the computer hosting your Vault. A remote MCP endpoint alone cannot collect a phone’s chat history. The desktop preview does not ship that mobile connection.

## What is stored?

There is no required internal layout. A Vault can be as simple as:

```text
Personal Vault/
├── Daily/
│   └── 2026/10/
│       └── 2026-10-07-daily-reflection.md
├── projects/
│   └── home-renovation.md
├── documents/
│   └── appliance-warranty.pdf
└── archive/
```

You can organise the folder in a way that makes sense to you. Attachments stay as ordinary files. The Projects view uses `structured/projects/`; other folders remain available in Files. Existing archived items remain accessible through Files, and the file API retains archive/restore operations. Use Recently Deleted to recover notes deleted through the app.

## Privacy and preview limitations

- Files remain in the folder you select unless you move, share or back them up yourself.
- The local service listens on the host computer's loopback interface rather than exposing the Vault to the network by default.
- The preview has no built-in cloud sync or backup. Keep your own backup.
- The preview is ad-hoc signed, not Apple Developer ID signed or notarized.
- Automatic updates and Windows, Linux and Intel Mac installers are not available yet.
- This is an early test release, not a promise that every workflow is production-ready.

Please do not include private notes, credentials or personal information in public GitHub issues or screenshots.

## Get help or give feedback

- [Report a bug or request an improvement](https://github.com/personal-ai-systems/personal-vault-ui/issues)
- [Read the current release notes](https://github.com/personal-ai-systems/personal-vault-ui/releases/tag/v0.2.1-preview.20)
- [Read the short usage guide](docs/using-personal-vault.md)

When reporting a problem, include what you tried, what happened, and your operating-system version. Remove personal information from screenshots and sample files.

## For developers

This repository contains the portable readable-file engine and MCP interface. The companion [`personal-vault-ui`](https://github.com/personal-ai-systems/personal-vault-ui) repository contains the Electron interface and the first macOS packaging. Future Windows and Linux packages should bundle the same engine instead of introducing platform-specific storage.

### Run the MCP service locally

Requirements: Node.js 24 or later.

```sh
npm ci
PERSONAL_VAULT_ROOT=/path/to/a/test-folder \
MCP_HOST=127.0.0.1 \
MCP_PORT=8788 \
npm run mcp:vault
```

The local endpoint is `http://127.0.0.1:8788/mcp`. Use a temporary folder for development and tests — never point test commands at a real Vault.

### Use the file library locally

A local application can use the same file operations without starting a server:

```js
import { createVault } from 'personal-vault';

const vault = createVault({ root: '/path/to/a/test-folder' });
await vault.writeText('Daily/first-note.md', '# A readable note\n');
const note = await vault.readText('Daily/first-note.md');
console.log(note.content);
```

The library also reads binary attachments, appends to readable text files,
checks paths, creates folders and moves notes with their adjacent attachments.
Paths, including `info(path)`, are relative to the selected folder. Create never
overwrites an existing file; `writeText(path, content, true)` updates one.

Install the package from a local checkout or an exact Git revision; an npm
registry release is not claimed. Health, Today and Planner belong to consuming
applications. MCP remains available, but is not mandatory for local use.

### Import an OpenAI export from the command line

The importer accepts the downloaded ZIP, an extracted export folder, or its `conversations.json` file:

```sh
npm run import:openai -- /path/to/openai-export.zip --vault /path/to/Personal\ Vault
```

Preview the file paths without writing anything:

```sh
npm run import:openai -- /path/to/openai-export.zip --vault /path/to/Personal\ Vault --dry-run
```

It writes ordinary Markdown under `raw/YYYY/MM/`; it does not create a database or modify the source export.

### Available file operations

- list folders and files;
- read Markdown, text and JSON;
- create and update readable files;
- search text;
- save attachments beside Markdown notes;
- archive and restore files.

See the [API overview](docs/personal-vault-api.md), [desktop integration notes](docs/desktop-integration.md), [provider-neutral context guide](docs/provider-neutral-context.md) and [readable context index](docs/context-index.md).

### Verify a change

```sh
npm test
npm run test:context
npm run scan:secrets
```

Tests use temporary folders, never the user's real Vault.

## License and maintenance

Maintained by **Personal AI Systems**. Source is available under the [Functional Source License 1.1, Apache 2.0 Future License](LICENSE).
