#!/bin/sh
# Set up and start Japa with Docker on this machine (Linux or Mac): sh scripts/docker-setup.sh
# First run: writes docker.env (this machine's address, a random BET_SALT), creates ./data, builds, starts.
# Later runs: rebuilds and restarts with the current code; docker.env and ./data are kept.
# Before anything restarts it checks the compose files and Caddy's settings, so a broken setting never takes a
# running game down.
set -e
cd "$(dirname "$0")/.."
command -v docker >/dev/null 2>&1 || { echo "Docker is not installed: https://docs.docker.com/engine/install/"; exit 1; }
# users outside the docker group run it through sudo (DOCKER="sudo docker" also works)
if [ -z "$DOCKER" ]; then
	if docker info >/dev/null 2>&1; then DOCKER=docker; else DOCKER="sudo docker"; fi
fi
$DOCKER compose version >/dev/null 2>&1 || { echo "Docker Compose v2 is missing (the 'docker compose' command)."; exit 1; }
PORT="${JAPA_PORT:-3000}"

if [ ! -f docker.env ]; then
	IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
	[ -n "$IP" ] || IP="$(ipconfig getifaddr en0 2>/dev/null || true)"
	[ -n "$IP" ] || IP=127.0.0.1
	SALT="$(od -An -tx1 -N24 /dev/urandom | tr -d ' \n')"
	# the file holds secrets (BET_SALT, later the mail and push keys): readable by its owner only
	(umask 077 && sed -e "s|^ORIGIN=.*|ORIGIN=http://$IP:$PORT|" -e "s|^BET_SALT=.*|BET_SALT=$SALT|" docker.env.example > docker.env)
	echo "Wrote docker.env with ORIGIN=http://$IP:$PORT (edit it if that is not this machine's address)."
fi
chmod 600 docker.env 2>/dev/null || true

# machine settings for compose live in .env (never overwritten by a deploy); add the missing ones once
setting() { [ -f .env ] && grep -q "^$1=" .env; }
add_setting() {
	touch .env
	# keep one setting per line even when the file did not end with a newline
	[ -s .env ] && [ -n "$(tail -c 1 .env)" ] && echo >> .env
	printf '%s=%s\n' "$1" "$2" >> .env
	echo "Added $1=$2 to .env"
}

# the container writes ./data as you, so your saves stay yours
mkdir -p data
if [ "$(id -u)" != "1000" ] || [ "$(id -g)" != "1000" ]; then
	setting JAPA_UID || { add_setting JAPA_UID "$(id -u)"; add_setting JAPA_GID "$(id -g)"; }
fi

# INFRA-5: who can reach the plain-http port. Docker publishes ports past ufw/firewalld, so this is the switch.
# An https ORIGIN means the internet reaches the game through a proxy on this machine: keep the port private.
# The value as compose reads it: surrounding quotes and spaces dropped, any letter case (ORIGIN="https://..." is https).
if ! setting JAPA_BIND; then
	case "$(grep '^ORIGIN=' docker.env | tail -n 1 | cut -d= -f2- | tr -d "\"' \r" | tr 'A-Z' 'a-z')" in
		https://*) add_setting JAPA_BIND 127.0.0.1 ;;
		*) add_setting JAPA_BIND 0.0.0.0 ;; # home network: phones on the Wi-Fi open http://<this machine>:3000
	esac
fi

# compose refuses a CPU cap above the machine's CPU count; the default is 1.5
if ! setting JAPA_CPUS; then
	NCPU="$($DOCKER info --format '{{.NCPU}}' 2>/dev/null || echo 2)"
	[ "${NCPU:-2}" -lt 2 ] 2>/dev/null && add_setting JAPA_CPUS 1
fi

# INFRA-4: behind another proxy, Caddy must trust that one proxy, not a whole network of other containers
# Every entry is checked (a list such as "172.21.0.0/24 172.21.0.11/32" still trusts the /24): one address (/32,
# /128 or no prefix) is fine; a wider range or a keyword such as private_ranges gets the warning.
TP="$(grep '^JAPA_TRUSTED_PROXIES=' .env 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d "\"'\r" | tr ',' ' ')"
wide=
for p in $TP; do
	case "$p" in
		*/32 | */128) ;;
		*/* | *[!0-9a-fA-F.:]*) wide=1 ;;
	esac
done
if [ -n "$wide" ]; then
	echo "WARNING: JAPA_TRUSTED_PROXIES=$TP in .env trusts a whole network: any container on it can choose the"
	echo "         visitor IP the game rate-limits by. Set it to the proxy's own address, e.g. 172.21.0.11/32."
fi

# check before touching anything that runs: the compose files, then Caddy's settings with the image it will run
# (its own container name: a compose.override.yaml may give the service a fixed one that is already running)
$DOCKER compose config --quiet
check_caddy() {
	$DOCKER compose run --rm --no-deps -T --name "japa-check-$1-$$" "$1" \
		caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null ||
		{ echo "Caddy's settings for $1 do not validate (above); nothing was restarted."; exit 1; }
}
check_caddy web
case ",${COMPOSE_PROFILES:-$(grep '^COMPOSE_PROFILES=' .env 2>/dev/null | tail -n 1 | cut -d= -f2-)}," in
	*,https,*) check_caddy web-https ;;
esac

$DOCKER compose up -d --build

# GAP6-3: name the image after the commit it was built from (REVISION, when present), keep the
# last three for a quick rollback, drop older ones so builds do not pile up on the disk
if [ -f REVISION ]; then
	REV="$(head -c 12 REVISION)"
	$DOCKER tag japa:latest "japa:$REV"
	echo "Image japa:$REV ($(cat REVISION))"
	$DOCKER image ls japa --format '{{.CreatedAt}} {{.Tag}}' | sort -r | awk '{print $NF}' | grep -E '^[0-9a-f]{12}$' |
		tail -n +4 | while read -r old; do
		$DOCKER image rm "japa:$old" >/dev/null 2>&1 || true
	done
fi
echo
echo "Japa is starting. Open: $(grep '^ORIGIN=' docker.env | cut -d= -f2-)"
echo "Logs: $DOCKER compose logs -f japa    Stop: $DOCKER compose down"
