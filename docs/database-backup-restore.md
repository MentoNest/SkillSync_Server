# Database backup and restore strategy

## Objectives

- **RPO:** up to 24 hours for scheduled backups. Take an on-demand backup before risky releases or manual data changes.
- **RTO:** target under 60 minutes for a full logical restore into a clean PostgreSQL database.
- **Integrity:** every backup is a PostgreSQL custom-format archive (`pg_dump --format=custom`) with SHA-256 checksum verification.
- **Safety:** backups are created with restricted permissions (`umask 077`), validated with `pg_restore --list`, and retained for 7 days by default.

## Prerequisites

- `postgresql-client` matching or newer than the PostgreSQL server (`pg_dump`, `pg_restore`, `psql`).
- `sha256sum` (GNU coreutils).
- A `DATABASE_URL` for the source database, e.g. `postgres://user:password@host:5432/skillsync`.
- An encrypted, access-controlled backup volume or off-host object storage synced after backup completion.
- A separate restore target database/role. Do not point restore drills or tests at production.

## Scheduled backups

Run a nightly backup at 02:00 UTC via cron (or the platform scheduler). Example crontab entry:

```cron
0 2 * * * cd /srv/skillsync && DATABASE_URL="postgres://backup:secret@db:5432/skillsync" BACKUP_DIR=/var/backups/skillsync BACKUP_RETENTION_DAYS=7 ./scripts/backup-db.sh >> /var/log/skillsync-backup.log 2>&1
```

The script:

1. Writes a temporary `.partial` archive so incomplete dumps are never treated as valid backups.
2. Validates the archive with `pg_restore --list`.
3. Atomically publishes `<prefix>-<UTC timestamp>.dump` and `<file>.sha256`.
4. Verifies the checksum immediately after writing.
5. Deletes matching `.dump` and `.dump.sha256` files older than `BACKUP_RETENTION_DAYS`.

Copy completed backups and checksum files to encrypted off-host storage after the run. Keep backups encrypted at rest and restrict restore permissions to operators.

## On-demand backup

```bash
export DATABASE_URL="postgres://backup:secret@db:5432/skillsync"
BACKUP_DIR=./backups ./scripts/backup-db.sh
```

Useful optional variables: `BACKUP_RETENTION_DAYS`, `BACKUP_COMPRESSION`, `BACKUP_FILE_PREFIX`, `BACKUP_TIMESTAMP`.

## Restore procedure

1. **Announce maintenance and stop write traffic.** Scale the API to zero or stop the service so no writes race with the restore. Stop workers/consumers as well.
2. **Take a pre-restore backup** of the current target database if it is reachable:
   ```bash
   BACKUP_DIR=./backups/pre-restore ./scripts/backup-db.sh
   ```
3. **Verify the backup checksum manually** if desired:
   ```bash
   (cd backups && sha256sum --check skillsync-20260101T020000Z.dump.sha256)
   ```
4. **Create/confirm a clean restore target** and set `DATABASE_URL` to it.
5. **Run the restore** with explicit confirmation:
   ```bash
   DATABASE_URL="postgres://restore:secret@db:5432/skillsync_restore" \
     ./scripts/restore-db.sh backups/skillsync-20260101T020000Z.dump --yes
   ```
   The script refuses to run without `--yes` or `CONFIRM_RESTORE=yes`, verifies the checksum when the `.sha256` file exists, and restores in a single transaction so a failed restore does not leave a partially applied archive.
6. **Start the application**, verify migrations/schema state if any pending migrations exist, and run smoke checks (authentication, profile fetch, health endpoint, recent records count).
7. **Resume traffic** only after smoke checks pass.

## Restore drills

Perform a restore drill at least monthly and after schema changes:

1. Take the latest production backup copy into an isolated environment.
2. Restore it into a scratch database using `scripts/restore-db.sh`.
3. Verify row counts for core tables, application startup, and key API flows.
4. Record the restore duration and any issues; confirm it meets the RTO target.
5. Delete the scratch database and any downloaded backup copies when finished.

## Rollback

If post-restore verification fails, keep traffic stopped and restore the pre-restore backup from step 2 using the same procedure.

## Security notes

- Store `DATABASE_URL` in your secret manager, not in source control.
- Prefer a dedicated backup role with read-only access for backups and a dedicated restore role for restore targets.
- Never restore an untrusted or checksum-failing archive.
- Limit backup directory permissions (for example `chmod 700 /var/backups/skillsync`) and encrypt off-host copies.
