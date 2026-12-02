# Personal Vault deploy

Everything here belongs to Personal Vault and is versioned with it. The Vault data
directory (`PERSONAL_VAULT_ROOT`, default `~/personal-vault`) holds only files the
user owns: Markdown, attachments, indexes, logs. No executable code lives there.

## Files

| File | Purpose |
|---|---|
| `backup-personal-vault-to-google-drive.sh` | Copy new/changed readable files to Drive, skip identical files, then verify source files against the copy |
| `check-vault-health.sh` | Health check for this Vault MCP server only |
| `start-vault-ngrok.sh` | Public tunnel to the Vault MCP on port 8788 |
| `install-launchd.sh` | Render `launchd/*.template` and install the LaunchAgents |
| `launchd/*.plist.template` | Templates with `__PLACEHOLDER__` values |

## Configuration

Machine settings and secrets live in `~/.config/personal-vault/` (override with
`PERSONAL_VAULT_CONFIG_DIR`):

| File | Contents |
|---|---|
| `settings.env` | `PUBLIC_BASE_URL`, `GOOGLE_AUTH`, `GOOGLE_ALLOWED_EMAILS` |
| `ngrok.env` | `NGROK_DOMAIN`, `MCP_TARGET` |
| `mcp-service-token` | Service token used by MCP clients |

None of these are in git and none are inside the data directory.

## Incremental Drive file copy

The existing hourly LaunchAgent now copies ordinary files to
`personal-vault-drive:Personal Vault/Files`. Its historical label/script name
is retained for compatibility. No ZIP is built, and the old daily-date gate
is no longer used. The scheduled copier does not modify legacy archives in
`Personal Vault/Backups`; any cleanup is a separate explicitly authorized action.

`rclone copy --checksum` uploads new files and files whose contents changed;
unchanged files are skipped. This is a one-way copy from the local Vault, not
bidirectional editing. A remote edit can be replaced by the next local copy.
`rclone check --one-way` then compares source file sizes/hashes against Drive.
An unsuccessful copy/check does not update the last-success receipt.

Source deletions and renames do not remove old remote paths. This deliberately
retains recovery material, but those extra paths are not current local files.
There is no automatic cross-folder deduplication, rename tracking or guarantee
of retained historical revisions. This is not an atomic filesystem snapshot.
Do not replace `copy` with `sync` or add deletion flags.

The same filters apply to transfer and verification: skip symlinks, `.DS_Store`,
`.env*`, `.git`, `.trash`, and root `logs`/`tmp`. Authored indexes and historical
backup receipts remain included. Attachments keep their ordinary formats;
Google-native conversion is disabled. Referenced external documents are not
followed or imported.

Configuration uses `PERSONAL_VAULT_ROOT`, `PERSONAL_VAULT_CONFIG_DIR`,
`RCLONE_BIN`, `RCLONE_CONFIG_FILE` and the new
`PERSONAL_VAULT_DRIVE_COPY_REMOTE`. The old `PERSONAL_VAULT_RCLONE_REMOTE`
archive setting is intentionally ignored. Keep the runtime config directory
outside the copied Vault. It contains an OS advisory lock, the latest successful check
report and `google-drive-file-copy-latest.md`; credentials remain in rclone's
existing config. No additional scheduler is required.

```bash
./deploy/backup-personal-vault-to-google-drive.sh --dry-run
npm run test:drive-file-copy  # disposable local roots; requires zsh/system and rclone
```

For a change to an existing installation, update only this LaunchAgent; the
general installer below reloads all Vault agents. Rollback requires stopping
this agent and restoring its previous script/template/config. Keep the file
copy and historical archives until a separately reviewed cleanup; rollback
must not delete user data. Restore a copy into a separate temporary folder and
check it before replacing live files.

## Install

```bash
./deploy/install-launchd.sh --dry-run   # render only
./deploy/install-launchd.sh             # write to ~/Library/LaunchAgents and load
```

## Boundary

Vault health asserts Vault tools (`vault_files_list`, `vault_files_create`,
`vault_files_search`). It deliberately does not assert `capture_note` or
`get_today_plan`: those are Assistant-shaped tools that do not belong to this
service's contract.

Backups of Assistant runtime, dashboard logs and Health Connect imports are not
this repository's responsibility. See `personal-dashboard/deploy/`.
