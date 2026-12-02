# Document originals and references

Date: 30 November 2026; updated 2 December 2026. **Status: incremental file copying is implemented; external-reference automation remains a proposal.**

## Approved incremental file-copy amendment

On 30 November the owner approved replacing the scheduled full ZIP with ordinary
readable files and transferring only changes, initially without committing. On
2 December the owner authorized publishing all pending changes and moving the
old full ZIP to recoverable Drive Trash. The deploy
script now uses copy/check against a separate `Personal Vault/Files` folder;
the scheduled copier does not modify legacy archives. The existing hourly agent is reused,
without the old once-per-day gate. See [deployment behavior](../deploy/README.md#incremental-drive-file-copy).

This is local-authoritative copy-only behavior. It skips identical files and
does not delete old cloud paths after local removal or rename. It is not a
bidirectional sync, remote-edit conflict resolver, automatic deduplication,
shortcut creator or retained recovery history. Deployment/verification results
are recorded in the [handoff](personal-vault-codex-handoff.md).

The sections below retain the initial analysis. Their statements about the
previous ZIP script describe the pre-amendment implementation. The external
reference convention, shortcut automation, dependency-aware export and
existing-document migration remain proposals.

## Recommendation

Keep one **chosen authority for each document/version**, with several ways to
find it. This does not mean keeping only one physical copy: a local replica and
an independent recoverable backup serve different purposes.

| Object | Role |
| --- | --- |
| Original | The chosen authoritative document and its meaningful versions. |
| Sync replica / cache | Additional bytes representing that document; direction, availability and conflicts must be explicit. |
| Reference / shortcut | Navigation and provenance; supplies neither the target bytes nor access permission. |
| Backup | Intentional recovery redundancy, with retained recovery points and a tested restore. Sync alone can propagate deletion. |

For **new Vault-owned captures**, keep one ordinary local original beside its
owning note in .assets. Other structured grouping notes link to it. Desktop is
staging/review, not a second authority.

For **existing external originals**, including Drive archives, retain their
current authority and reference them without silently importing bytes. The
same convention works entirely locally, without Google.

The optional deployed file copy exposes ordinary cloud files for Vault-owned
content. Creating project-folder shortcuts to those real cloud files remains
separate work. A ZIP archive cannot supply per-file shortcut targets.

## What is already implemented

Static inspection before the file-copy amendment found:

- Readable Markdown, adjacent attachments, HTTPS links, file hashes and
  note-plus-assets archive/trash/restore already exist. No new storage format
  is needed to write an ordinary reference note.
- Containment rejects escaping paths and existing symlink components;
  listing/search skip symlinks. Preserve these guards. A descriptive external
  locator is not permission to traverse outside the selected Vault.
- Within configured source roots, eligible Markdown/plain text outside .assets
  is indexed as text, except owner-configured metadataOnly paths. Attachments,
  .assets contents and unsupported formats such as PDF are inventoried and
  hashed, not parsed. Reading a reference does not read its linked document.
- Rename repairs a moved note's own asset links; it does not maintain inbound
  links from other notes or arbitrary links rebased by a folder move.
- HTTP(S) opens through the OS default browser, without a Chrome/profile
  guarantee; file: links are blocked. Note download exports Markdown only,
  without assets or linked originals.
- The full-Vault backup script prepares latest.zip and a manifest, checks the
  local ZIP and explicitly checks remote size after transfer. Its presence
  proves neither current execution nor retained history, an independent remote
  SHA-256 readback, a successful restore, or a browsable mirror.

Missing: external-reference resolution/access/integrity checks, export dependency
reporting and shortcut creation. The file-copy amendment supplies a browsable
copy, without a general identity/rename resolver. Raw immutability is a workflow
rule, not current generic API enforcement. Keep reference/grouping edits under
structured; preserve raw captures. The optional annotation `sourceLocator`
concerns supporting passages, not external-document identity; see
[the context contract](context-index.md#authored-context-annotations).

## First convention: ordinary Markdown

Keep searchable reference notes outside .assets. Use ordinary fields as needed,
without a mandatory schema:

~~~
# Synthetic meeting document
Original: [Open the original](https://example.org/documents/meeting)
Storage: external original; target bytes are not stored in this Vault
Source identity: provider and opaque file ID, when available
Provenance: why this document is referenced and which source identified it
Last checked: not checked
Optional local locator: configured location hint; may be unavailable elsewhere
Optional observed target version/hash: value, method and observation date
Offline/export coverage: external dependency; no local snapshot included
~~~

The index hash of this Markdown note is **not** the target document's hash.
For native cloud documents, use a provider revision or a named export format
and fingerprint; do not describe an export hash as the live native document.

Filesystem, library and MCP readers can read the same note now. A client may
read a target only through its existing authorized capabilities; the Vault's
relative-path APIs remain confined. An MCP-only client cannot follow an
external local locator through confined Vault APIs. Report that limitation;
a link does not supply target bytes.

Keep meaningful original versions. Matching hashes establish byte equality,
not authority, provenance, latest user edits, permission or permission to delete.
Do not silently substitute another file with the same name or hash.

## Remaining optional cloud stage

The approved copy/check script now supplies the browsable cloud-file stage,
with initial seeding/verification tracked in the handoff. An existing sync client
is an alternative, subject to offline-file, conflict, deletion and root-path
tests. Do not relocate a real Vault as part of this proposal.

The implemented copy is local-authoritative and never deletes destination-only
paths. A general identity/move resolver and remote-edit conflict reporting are
still proposals. Select a visible identity mapping only if needed; provider
logic stays outside the neutral file engine.

Drive shortcuts target actual Drive file/folder IDs. They do not grant target
access; losing access or deleting the target breaks them. Shortcut names can
remain old after a target rename. Removing a shortcut leaves its original.
They cannot point to an arbitrary local file or a member inside a ZIP.
See [Drive shortcut semantics](https://developers.google.com/workspace/drive/api/guides/shortcuts)
and [Drive Help](https://support.google.com/drive/answer/9700156).

## Staged proposal and acceptance

1. **Review, then synthetic local pilot.** After separate approval, use a
   temporary Vault and external temporary folder: one owned attachment with
   two references, one external original and one unavailable target. Include
   a synthetic PDF and mock cloud IDs; no real cloud writes.
2. **Only demonstrated gaps.** Reuse existing file/link/index/lifecycle code.
   Add target-status or export dependency reporting only when needed. No new
   database or mandatory resolver.
3. **Optional provider pilot.** Separately authorize a few synthetic cloud
   files and verify identity, access, shortcuts and conflicts. Mocks cannot
   establish real provider behavior.
4. **Existing-file reconciliation.** Migration/deletion needs a reviewed
   manifest: exact IDs/paths, chosen authority, versions/hashes, access,
   dependencies, backup coverage, proposed actions and rollback. No automatic
   deduplication.

Pilot acceptance must cover:

- Read/search reference text without copying or claiming to parse target bytes.
- Distinguish not checked, checked/unchanged, changed, offline/unavailable,
  access denied and confirmed missing; failed access alone is not deletion.
- Change bytes at the same path; rename/move originals and reference notes;
  test duplicate names and stale locators. Report broken links honestly.
- Trash/archive/restore a **reference** without changing target bytes/hash.
  Deleting an **owning note** currently moves its adjacent assets: it is a
  different operation and must not be mislabeled as reference removal.
- Export/restore into a fresh root: owned bytes, relative links and reference
  provenance survive; external dependencies remain explicit. A self-contained
  export needs a separately authorized, versioned snapshot of external bytes.
  Text-only download must not claim completeness.
- Roll back only pilot notes, configuration and derived output. Preserve
  originals and raw captures; stop an optional mirror without deleting sources.

## Evidence and limits

Current source pointers: [file mechanics](../lib/index.mjs),
[index coverage](context-index.md), [index implementation](../lib/context-index.mjs),
[desktop boundary](desktop-integration.md),
[backup script](../deploy/backup-personal-vault-to-google-drive.sh), and the
paired UI's vault-links, Markdown renderer, note download and desktop external-open code.

The earlier read-only UI check (node scripts/test-ui-rules.mjs in the paired UI)
passed. The file-copy script has separate actual-script fixture tests and
observed Drive checks, recorded in the handoff. The synthetic external-reference
pilot, shortcut/identity automation and complete export/restore remain
unimplemented or unverified. This note preserves the [product boundary](product-boundary.md).
