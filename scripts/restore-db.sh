#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/restore-db.sh <backup-file> [--yes]

Restores a pg_dump custom-format archive or plain SQL file into DATABASE_URL.
The dump is verified against <backup-file>.sha256 when present. Pass --yes or
set CONFIRM_RESTORE=yes to confirm that the target database may be overwritten.

Required environment:
  DATABASE_URL                PostgreSQL connection URL for the restore target
EOF
}

DUMP_FILE=""
CONFIRM="${CONFIRM_RESTORE:-no}"

for arg in "$@"; do
  case "$arg" in
    -h|--help)
      usage
      exit 0
      ;;
    --yes)
      CONFIRM="yes"
      ;;
    -*)
      echo "Unknown option: $arg" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [[ -n "$DUMP_FILE" ]]; then
        echo "Unexpected argument: $arg" >&2
        usage >&2
        exit 2
      fi
      DUMP_FILE="$arg"
      ;;
  esac
done

if [[ -z "$DUMP_FILE" ]]; then
  usage >&2
  exit 2
fi
if [[ ! -f "$DUMP_FILE" ]]; then
  echo "Backup file not found: $DUMP_FILE" >&2
  exit 1
fi
if [[ "$CONFIRM" != "yes" ]]; then
  echo "Refusing to overwrite the target database without --yes or CONFIRM_RESTORE=yes" >&2
  exit 2
fi
: "${DATABASE_URL:?DATABASE_URL is required}"

CHECKSUM_FILE="${DUMP_FILE}.sha256"
if [[ -f "$CHECKSUM_FILE" ]]; then
  if ! command -v sha256sum >/dev/null 2>&1; then
    echo "sha256sum is required to verify ${CHECKSUM_FILE}" >&2
    exit 1
  fi
  echo "Verifying backup checksum"
  (
    cd "$(dirname "$DUMP_FILE")"
    sha256sum --check --status "$(basename "$CHECKSUM_FILE")"
  )
fi

if command -v pg_restore >/dev/null 2>&1 && pg_restore --list "$DUMP_FILE" >/dev/null 2>&1; then
  echo "Restoring custom-format archive ${DUMP_FILE} into target database"
  pg_restore \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    --single-transaction \
    --exit-on-error \
    --dbname="$DATABASE_URL" \
    "$DUMP_FILE"
elif command -v psql >/dev/null 2>&1; then
  echo "Restoring plain SQL ${DUMP_FILE} into target database"
  psql "$DATABASE_URL" \
    --set ON_ERROR_STOP=1 \
    --single-transaction \
    --file="$DUMP_FILE"
else
  echo "pg_restore and psql (postgresql-client) are required" >&2
  exit 1
fi

echo "Restore complete. Run your post-restore verification checks before resuming traffic."
