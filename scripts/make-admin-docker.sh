#!/bin/sh
# Grant (or remove) /admin for one verified account on a Docker install, inside the running game container.
# The same rules as scripts/make-admin.ts (which needs the source tree and pnpm): only a verified email can be made
# admin, because anyone can type any address at signup. Keep ADMIN_EMAILS in docker.env empty and use this instead.
#   sh scripts/make-admin-docker.sh <handle or email>            make admin
#   sh scripts/make-admin-docker.sh <handle or email> --revoke   remove admin
set -eu
cd "$(dirname "$0")/.."
[ -n "${1:-}" ] || { echo "usage: sh scripts/make-admin-docker.sh <handle or email> [--revoke]"; exit 1; }
if [ -z "${DOCKER:-}" ]; then
	if docker info >/dev/null 2>&1; then DOCKER=docker; else DOCKER="sudo docker"; fi
fi
$DOCKER compose exec -T japa node -e '
const Database = require("better-sqlite3");
const [who, flag] = process.argv.slice(1);
const revoke = flag === "--revoke";
const db = new Database("/app/data/japa.db", { fileMustExist: true });
const user = db.prepare("select id, handle, email, verified from users where lower(handle) = lower(?) or lower(email) = lower(?)").get(who, who);
if (!user) { console.error(`no account for "${who}"`); process.exit(1); }
if (!revoke && !user.verified) { console.error(`@${user.handle} has not verified their email yet. Verify first, then run this again.`); process.exit(1); }
db.prepare("update users set is_admin = ? where id = ?").run(revoke ? 0 : 1, user.id);
console.log(`${revoke ? "revoked admin from" : "made admin:"} @${user.handle}`);
' "$1" "${2:-}"
