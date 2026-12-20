#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/backup-db.sh

Creates a compressed PostgreSQL custom-format backup with a SHA-256 checksum
and prunes backups older than BACKUP_RETENTION_DAYS.

Required environment:
  DATABASE_URL                PostgreSQL connection URL (e.g. postgres://user:pass@host:5432/skillsync)

Optional environment:
  BACKUP_DIR                  Destination directory (default: ./backups)
  BACKUP_RETENTION_DAYS       Days to keep old backups (default: 7)
  BACKUP_COMPRESSION          pg_dump compression level 0-9 (default: 6)
  BACKUP_FILE_PREFIX          Filename prefix (default: skillsync)
  BACKUP_TIMESTAMP            Override UTC timestamp for reproducible names
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

: "${DATABASE_URL:?DATABASE_URL is required}"

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
COMPRESSION="${BACKUP_COMPRESSION:-6}"
FILE_PREFIX="${BACKUP_FILE_PREFIX:-skillsync}"
TIMESTAMP="${BACKUP_TIMESTAMP:-$(date -u +%Y%m%dT%H%M%SZ)}"

if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]]; then
  echo "BACKUP_RETENTION_DAYS must be a non-negative integer" >&2
  exit 2
fi
if ! [[ "$COMPRESSION" =~ ^[0-9]$ ]]; then
  echo "BACKUP_COMPRESSION must be an integer between 0 and 9" >&2
  exit 2
fi
if ! command -v pg_dump >/dev/null 2>&1 || ! command -v pg_restore >/dev/null 2>&1; then
  echo "pg_dump and pg_restore (postgresql-client) are required" >&2
  exit 1
fi
if ! command -v sha256sum >/dev/null 2>&1; then
  echo "sha256sum is required to generate backup checksums" >&2
  exit 1
fi

umask 077
mkdir -p "$BACKUP_DIR"

BACKUP_FILE="${BACKUP_DIR}/${FILE_PREFIX}-${TIMESTAMP}.dump"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"
PARTIAL_FILE="${BACKUP_FILE}.partial"

cleanup() {
  rm -f "$PARTIAL_FILE"
}
trap cleanup EXIT

echo "Backing up database to ${BACKUP_FILE}"
pg_dump \
  --format=custom \
  --compress="$COMPRESSION" \
  --no-owner \
  --no-privileges \
  --file="$PARTIAL_FILE" \
  "$DATABASE_URL"

# Verify the archive is readable before publishing it as a completed backup.
pg_restore --list "$PARTIAL_FILE" >/dev/null

mv "$PARTIAL_FILE" "$BACKUP_FILE"
trap - EXIT

(
  cd "$BACKUP_DIR"
  sha256sum "$(basename "$BACKUP_FILE")" > "$(basename "$CHECKSUM_FILE")"
  sha256sum --check --status "$(basename "$CHECKSUM_FILE")"
)

if [[ "$RETENTION_DAYS" -gt 0 ]]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f \
    \( -name "${FILE_PREFIX}-*.dump" -o -name "${FILE_PREFIX}-*.dump.sha256" \) \
    -mtime "+${RETENTION_DAYS}" -print -delete
fi

echo "Backup complete: ${BACKUP_FILE}"
echo "Checksum: ${CHECKSUM_FILE}"
