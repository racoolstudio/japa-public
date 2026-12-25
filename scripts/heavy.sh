#!/bin/sh
# Run CPU-heavy jobs one at a time across every agent and terminal on this laptop (8 cores, 16 GB):
# pnpm check / build, Playwright, pnpm sim, Blender builds and renders.
# Usage: sh scripts/heavy.sh <label> <command> [args...]
# Waits for the lock, runs the command, releases the lock, exits with the command's status.
LOCK="$(cd "$(dirname "$0")/.." && pwd)/.qa/heavy.lock"
label="$1"
shift
mkdir -p "$(dirname "$LOCK")"
waited=0
while ! mkdir "$LOCK" 2>/dev/null; do
	# a lock older than 120 min was left by a killed job
	if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then
		rm -rf "$LOCK"
		continue
	fi
	[ $waited -eq 0 ] && echo "heavy.sh: waiting for $(cat "$LOCK/owner" 2>/dev/null)"
	waited=1
	sleep 15
done
echo "$label (pid $$) since $(date +%H:%M:%S)" > "$LOCK/owner"
trap 'rm -rf "$LOCK"' EXIT
trap 'exit 130' INT TERM
"$@"
