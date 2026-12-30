#!/bin/sh
# Nightly Japa backup, installed on the server as /usr/local/sbin/japa-backup.sh (run by /etc/cron.d/japa-backup).
# A consistent copy of the live SQLite database through SQLite's online backup API (safe while the game writes;
# never cp a live WAL database), integrity-checked, packed with the secrets that are not in the database
# (data/vapid.json, docker.env), root-only. Keeps 14 nightly and 8 weekly archives in /var/backups/japa.
# Copy the archives to a second machine as well.
#
# Place chats and voice notes are NEVER backed up, on purpose (docs/PLACE-CHAT-SPEC.md §6): they live in
# data/placechat/, which this script never reads, and are deleted 24 hours after they are sent. Do not add
# data/placechat (or data/ as a whole) to the archive: the checks below refuse an archive with anything else in it.
# After every run (ok or failed) it writes $APP/data/backup-status.json, {"time", "ok", "users", "size"}, which the game reads
# for /admin/health ("Last nightly backup"). The file is written beside the database, not into the archive (the archive holds
# exactly three files), readable by the game's user (the script itself runs as root with umask 077).
# JAPA_APP and JAPA_BACKUPS exist for the local test (scripts/vn-rules.ts); the server uses the defaults.
set -eu
APP=${JAPA_APP:-/srv/japa}
DST=${JAPA_BACKUPS:-/var/backups/japa}
TS=$(date -u +%Y%m%dT%H%MZ)
umask 077
mkdir -p "$DST/daily" "$DST/weekly"
WORK=$(mktemp -d "$DST/.work-XXXXXX")
# data/backup-status.json for /admin/health. Written whole, then moved into place, so the game never reads half of it. The
# game runs as another user, so the file is made readable and handed to the owner of the data folder; none of it can fail the backup.
STATUS="$APP/data/backup-status.json"
status() { # $1 true|false  $2 accounts (a number or null)  $3 archive bytes (a number or null)
	{
		printf '{"time":"%s","ok":%s,"users":%s,"size":%s}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2" "$3" > "$STATUS.tmp" &&
			chmod 644 "$STATUS.tmp" &&
			{ OWNER=$(stat -c '%u:%g' "$APP/data" 2>/dev/null) && chown "$OWNER" "$STATUS.tmp" 2>/dev/null || true; } &&
			mv -f "$STATUS.tmp" "$STATUS"
	} 2>/dev/null || true
}
DONE=0
# any way out that is not the success line below (a failed check, a failed command) leaves a "failed" report
trap 'rm -rf "$WORK"; [ "$DONE" = 1 ] || status false "${USERS:-null}" null' EXIT
sqlite3 "$APP/data/japa.db" ".timeout 15000" ".backup '$WORK/japa.db'"
CHECK=$(sqlite3 "$WORK/japa.db" "PRAGMA integrity_check;")
[ "$CHECK" = "ok" ] || { echo "$TS FAILED integrity_check: $CHECK"; exit 1; }
# the place store is a separate file; its tables must never appear in japa.db
PC=$(sqlite3 "$WORK/japa.db" "select count(*) from sqlite_master where name like 'pc!_%' escape '!';")
[ "$PC" = 0 ] || { echo "$TS FAILED: place-chat tables found in japa.db"; exit 1; }
# and no place-chat message in today's chat table (old chat code refuses place: keys; this proves it stays so)
PM=$(sqlite3 "$WORK/japa.db" "select count(*) from messages where channel like 'place:%';")
[ "$PM" = 0 ] || { echo "$TS FAILED: place-chat messages found in japa.db"; exit 1; }
USERS=$(sqlite3 "$WORK/japa.db" "select count(*) from users;")
cp "$APP/data/vapid.json" "$APP/docker.env" "$WORK/"
tar -C "$WORK" -czf "$DST/daily/japa-$TS.tar.gz" japa.db vapid.json docker.env
# exactly these three files, nothing else
LIST=$(tar -tzf "$DST/daily/japa-$TS.tar.gz" | sort | tr '\n' ' ')
[ "$LIST" = "docker.env japa.db vapid.json " ] || { rm -f "$DST/daily/japa-$TS.tar.gz"; echo "$TS FAILED: unexpected files: $LIST"; exit 1; }
if [ "$(date -u +%u)" = 7 ]; then cp "$DST/daily/japa-$TS.tar.gz" "$DST/weekly/"; fi
find "$DST/daily" -name 'japa-*.tar.gz' -mtime +14 -delete
find "$DST/weekly" -name 'japa-*.tar.gz' -mtime +56 -delete
BYTES=$(wc -c < "$DST/daily/japa-$TS.tar.gz" | tr -d ' ')
status true "$USERS" "$BYTES"
DONE=1
echo "$TS ok users=$USERS archive=$(du -h "$DST/daily/japa-$TS.tar.gz" | cut -f1)"
