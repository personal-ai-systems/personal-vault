#!/bin/zsh
# Incrementally copy readable Vault files to Drive. The historical filename is
# retained for existing LaunchAgents; this no longer creates or uploads ZIPs.
set -euo pipefail
umask 077

VAULT_DIR="${PERSONAL_VAULT_ROOT:-$HOME/personal-vault}"
CONFIG_DIR="${PERSONAL_VAULT_CONFIG_DIR:-$HOME/.config/personal-vault}"
RCLONE_BIN="${RCLONE_BIN:-/opt/homebrew/bin/rclone}"
RCLONE_CONFIG_FILE="${RCLONE_CONFIG_FILE:-$HOME/.config/rclone/rclone.conf}"
# Deliberately separate from the old archive-destination environment variable.
COPY_REMOTE="${PERSONAL_VAULT_DRIVE_COPY_REMOTE:-personal-vault-drive:Personal Vault/Files}"
DRY_RUN=0
if (( $# > 1 )); then
  echo "Usage: $0 [--dry-run]" >&2
  exit 2
fi
case "${1:-}" in
  '') ;;
  --dry-run) DRY_RUN=1 ;;
  *) echo "Usage: $0 [--dry-run]" >&2; exit 2 ;;
esac

[[ -d "$VAULT_DIR" ]] || { echo "Vault directory is unavailable." >&2; exit 1; }
[[ -x "$RCLONE_BIN" ]] || { echo "rclone is unavailable." >&2; exit 1; }
[[ -f "$RCLONE_CONFIG_FILE" ]] || { echo "rclone configuration is unavailable." >&2; exit 1; }
zmodload zsh/system || { echo "zsh file locking is unavailable." >&2; exit 1; }
VAULT_DIR="${VAULT_DIR:A}"
CONFIG_DIR="${CONFIG_DIR:A}"
RCLONE_CONFIG_FILE="${RCLONE_CONFIG_FILE:A}"
if [[ "$CONFIG_DIR/" == "$VAULT_DIR/"* ]]; then
  echo "Copy runtime state must be outside the Vault." >&2
  exit 1
fi
if [[ "$RCLONE_CONFIG_FILE" == "$VAULT_DIR/"* ]]; then
  echo "rclone credentials must be outside the copied Vault." >&2
  exit 1
fi
# Permit local destinations for disposable tests, but never recursive self-copy.
if [[ "$COPY_REMOTE" != *:* ]]; then
  LOCAL_DEST="${COPY_REMOTE:A}"
  if [[ "$LOCAL_DEST/" == "$VAULT_DIR/"* || "$VAULT_DIR/" == "$LOCAL_DEST/"* ]]; then
    echo "Copy source and destination must not overlap." >&2
    exit 1
  fi
fi

mkdir -p "$CONFIG_DIR"
LOCK_FILE="$CONFIG_DIR/google-drive-file-copy.lock"
# The OS releases this advisory lock on exit/crash. Keep the lock inode: unlinking
# it would let a second process lock a different file at the same pathname.
: >> "$LOCK_FILE"
if zsystem flock -t 0.1 -f COPY_LOCK_FD "$LOCK_FILE"; then
  :
else
  LOCK_RESULT=$?
  if (( LOCK_RESULT == 2 )); then
    echo "A Vault file copy is already running; skipping this check."
    exit 0
  fi
  echo "Cannot acquire the Vault file-copy lock." >&2
  exit 1
fi
CHECK_TMP="$CONFIG_DIR/google-drive-file-copy-check.tmp.$$"
STATUS_TMP="$CONFIG_DIR/google-drive-file-copy-status.tmp.$$"
trap 'rm -f "$CHECK_TMP" "$STATUS_TMP"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

typeset -a common
common=(
  --config "$RCLONE_CONFIG_FILE"
  --copy-links=false --links=false --local-links=false --skip-links
  --local-no-check-updated=false
  --size-only=false --ignore-checksum=false
  --drive-import-formats '' --drive-skip-shortcuts
  --exclude '.DS_Store' --exclude '.env*'
  --exclude '.git/**' --exclude '.trash/**'
  --exclude '/logs/**' --exclude '/tmp/**'
  --log-level NOTICE
)

if (( DRY_RUN )); then
  "$RCLONE_BIN" copy "$VAULT_DIR" "$COPY_REMOTE" "${common[@]}" --checksum --dry-run
  echo "Dry run finished; no files copied and no success receipt updated."
  exit 0
fi

# copy never removes destination-only files. Do not replace this with sync/move.
# Drive files remain ordinary files: no native-document conversion or symlinks.
"$RCLONE_BIN" copy "$VAULT_DIR" "$COPY_REMOTE" "${common[@]}" \
  --checksum --transfers 8 --checkers 8 --fast-list \
  --stats 30s --stats-one-line --stats-log-level NOTICE
# A failed or changing-source check must not advance the last-success receipt.
"$RCLONE_BIN" check "$VAULT_DIR" "$COPY_REMOTE" "${common[@]}" \
  --one-way --fast-list --combined "$CHECK_TMP"

cat > "$STATUS_TMP" <<STATUS
# Personal Vault file copy

- Last successful check: $(date -u '+%Y-%m-%dT%H:%M:%SZ')
- Source: $VAULT_DIR
- Destination: $COPY_REMOTE
- Transfer: copy new/changed files using checksums; identical files skipped
- Verification: one-way size/hash check; destination-only files retained
- Excluded: symlinks, .DS_Store, .env*, .git, .trash, root logs and tmp
- This is a current file copy, not an atomic snapshot or retained recovery history.
- Existing ZIP archives are untouched; no new ZIP was created.
STATUS
mv -f "$CHECK_TMP" "$CONFIG_DIR/google-drive-file-copy-check.txt"
mv -f "$STATUS_TMP" "$CONFIG_DIR/google-drive-file-copy-latest.md"
echo "Vault file copy verified: $COPY_REMOTE"
