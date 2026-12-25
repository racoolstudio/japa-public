#!/bin/sh
# Back up the saves while the game runs (DUR-1): a consistent copy of the SQLite database made inside the running
# container (VACUUM INTO: one read transaction, never a cp of a live WAL database), checked, compressed, plus
# data/vapid.json and docker.env (BET_SALT and the push keys are not in the database). Keeps KEEP_DAYS days.
# Run on the Linux machine, in the game folder or from anywhere:
#   sh scripts/backup-db.sh                    -> ../japa-backups next to the game folder (outside it, so deploys,
#                                                 which mirror the game folder, never delete a backup)
#   BACKUP_DIR=/srv/backups/japa KEEP_DAYS=30 sh scripts/backup-db.sh
# Daily at 03:30 from root's crontab (sudo crontab -e), then copy the folder off the machine (restic, rclone):
#   30 3 * * * sh /srv/japa/scripts/backup-db.sh >> /var/log/japa-backup.log 2>&1
# Restore: docker compose stop japa; gunzip -c <backup>.db.gz > data/japa.db; rm -f data/japa.db-wal data/japa.db-shm;
#          rm -rf data/placechat; docker compose start japa
#
# Place chats and voice notes are NEVER backed up, on purpose (docs/PLACE-CHAT-SPEC.md §6): they live in
# data/placechat/, which this script never reads, and are deleted 24 hours after they are sent. Do not add
# data/placechat (or data/ as a whole) to the backup. A restore deletes data/placechat (docs/HOSTING.md, "Backups").
set -eu
cd "$(dirname "$0")/.."
GAME="$(pwd -P)"
BACKUP_DIR="${BACKUP_DIR:-$(dirname "$GAME")/japa-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
if [ -z "${DOCKER:-}" ]; then
	if docker info >/dev/null 2>&1; then DOCKER=docker; else DOCKER="sudo docker"; fi
fi
umask 077
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
TMP="data/.backup-$STAMP.db"
# inside the container: snapshot into the data folder (the only place it can write), then check the copy
$DOCKER compose exec -T japa node -e '
const Database = require("better-sqlite3");
const [src, out] = process.argv.slice(1);
const db = new Database(src, { fileMustExist: true });
db.pragma("busy_timeout = 10000");
db.prepare("VACUUM INTO ?").run(out);
db.close();
const copy = new Database(out, { readonly: true });
const check = copy.pragma("integrity_check", { simple: true });
const users = copy.prepare("select count(*) as n from users").get().n;
copy.close();
if (check !== "ok") { console.error("integrity_check: " + check); process.exit(1); }
console.log("snapshot ok, " + users + " accounts");
' /app/data/japa.db "/app/$TMP"
[ -s "$TMP" ] || { echo "backup: no snapshot was written"; exit 1; }
OUT="$BACKUP_DIR/japa-$STAMP.db"
mv "$TMP" "$OUT"
chmod 600 "$OUT"
gzip -9 "$OUT"
[ -f data/vapid.json ] && cp data/vapid.json "$BACKUP_DIR/vapid-$STAMP.json"
[ -f docker.env ] && cp docker.env "$BACKUP_DIR/docker-$STAMP.env"
# keep KEEP_DAYS days of backups (only the files this script writes)
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'japa-*.db.gz' -o -name 'vapid-*.json' -o -name 'docker-*.env' \) \
	-mtime +"$KEEP_DAYS" -exec rm -f {} +
echo "backup: $OUT.gz ($(du -h "$OUT.gz" | cut -f1)); $(find "$BACKUP_DIR" -maxdepth 1 -name 'japa-*.db.gz' | wc -l | tr -d ' ') kept in $BACKUP_DIR"
