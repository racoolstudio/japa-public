/**
 * Place chats, the wiring (docs/PLACE-CHAT-SPEC.md §5.7): the one file of the place store that reads DATABASE_URL, dev and
 * JAPA_VN_LIVE_GB, opens the store in join(dirname(DATABASE_URL), 'placechat'), wires japa.db's feed and pushes into the
 * pure layer's callbacks, and runs the sweep: once at start before the first place-chat request (from `init` in
 * hooks.server.ts), then every 60 s on its own timer (§6.2). Real time only (never TIME_SCALE).
 */
import { dirname, join } from 'node:path';
import { building, dev } from '$app/env';
import * as env from '$app/env/private';
import { db, sqlite } from '#lib/server/db/index.ts';
import { insertFeed } from '#lib/server/players.ts';
import { notifyUser } from '#lib/server/push.ts';
import { bump } from '#lib/server/db/metrics.ts';
import { PLACE_CHAT } from '#lib/sim/placeChat.ts';
import { openStore, type PlaceHooks, type PlaceStore } from './store.ts';
import { sweepPlaceChat, type SweepCounts } from './sweep.ts';
import { moderationHourly } from './mod.ts';

/** data/placechat/ in dev, /app/data/placechat/ in Docker: inside the writable ./data volume, outside git and backups */
export const PLACE_DIR = join(dirname(env.DATABASE_URL || './data/japa.db'), 'placechat');
/**
 * JAPA_VN_LIVE_GB raises the global live-audio cap (at most 20 GiB, never lowers it below 2). Read from process.env: a
 * deployment-only knob (docker.env), absent from dev's .env, so $app/env/private has no type for it.
 */
const liveGb = Math.min(20, Math.max(PLACE_CHAT.liveBytesMax / 1024 ** 3, Number(process.env.JAPA_VN_LIVE_GB ?? 0) || 0));

let store: PlaceStore | null = null;
/** the place store (opened once per process; a dev reload gets the same connection) */
export function placeStore(): PlaceStore {
	if (store && !store.closed) return store;
	store = openStore({ dir: PLACE_DIR });
	store.caps.liveBytesMax = Math.max(store.caps.liveBytesMax, Math.round(liveGb * 1024 ** 3));
	return store;
}
/** the clock every place-chat rule uses: real time */
export const placeNow = () => Date.now();

const qPlayerOfUser = sqlite.prepare('SELECT id FROM players WHERE user_id = ?');
const qAdmins = sqlite.prepare('SELECT id FROM users WHERE is_admin = 1');
let pushedAt = 0;
/** the callbacks the pure layer may call (§5.7): feed lines to the account's current player, content-free admin pushes */
export const placeHooks: PlaceHooks = {
	feed(userId, lines) {
		const p = qPlayerOfUser.get(userId) as { id: number } | undefined;
		if (!p || !lines.length) return;
		insertFeed(db, p.id, lines.map((text) => ({ kind: 'event' as const, text })), Date.now());
	},
	pushAdmins(text) {
		// at most one every 10 minutes, no content (§7.6)
		const now = Date.now();
		if (now - pushedAt < 10 * 60_000) return;
		pushedAt = now;
		for (const a of qAdmins.all() as { id: number }[]) void notifyUser(a.id, { title: 'Japa', body: text, url: '/admin/place' }).catch(() => {});
	},
	hourly(now) {
		hourlyWired(now);
	},
	log: (line) => console.log(line)
};

/** the wired hourly step: memory maps (gates.ts registers its pruner) and the moderation checks (M) */
const hourlyTasks: ((now: number) => void)[] = [];
export function onPlaceHourly(fn: (now: number) => void) {
	hourlyTasks.push(fn);
}
function hourlyWired(now: number) {
	for (const t of hourlyTasks) {
		try {
			t(now);
		} catch (e) {
			console.warn(`[placechat] hourly task failed: ${(e as Error).message}`);
		}
	}
	// ended bans older than 180 days and mod_actions older than a year: metrics.ts prune, once a day (§5.1, phase 2)
	try {
		moderationHourly(now);
	} catch (e) {
		console.warn(`[placechat] moderation checks failed: ${(e as Error).message}`);
	}
}

let lastFailLog = 0;
/** one sweep now; failures are logged (once a minute) and leave `sweptAt` old, so start and say stop collecting */
export function runPlaceSweep(now = placeNow(), boot = false): SweepCounts | null {
	try {
		const c = sweepPlaceChat({ dir: placeStore().dir, now, boot }, placeHooks);
		for (let i = 0; i < Math.min(c.expiredUnreviewed, 500); i++) bump('vn:expiredUnreviewed', now);
		return c;
	} catch (e) {
		if (now - lastFailLog > 60_000) {
			lastFailLog = now;
			console.error(`[placechat] sweep failed: ${(e as Error).message}`);
		}
		return null;
	}
}

const G = globalThis as { __placeSweep?: ReturnType<typeof setInterval> };
/**
 * Called from `init` (hooks.server.ts): the boot sweep (loops until done) before the first request, then every 60 s.
 * Skipped while building; a second call after a dev hot reload replaces the timer instead of adding one.
 */
export function startPlaceSweep(): void {
	if (building) return;
	runPlaceSweep(placeNow(), true);
	if (G.__placeSweep) clearInterval(G.__placeSweep);
	G.__placeSweep = setInterval(() => runPlaceSweep(), PLACE_CHAT.sweepEveryMs);
	G.__placeSweep.unref?.();
	if (dev) console.log(`[placechat] store at ${PLACE_DIR}, sweep every ${PLACE_CHAT.sweepEveryMs / 1000} s`);
}
/** close the store on a clean stop, like japa.db (db/index.ts) */
const GS = globalThis as { __placeClose?: boolean };
if (!GS.__placeClose) {
	GS.__placeClose = true;
	process.once('sveltekit:shutdown', () => {
		if (G.__placeSweep) clearInterval(G.__placeSweep);
		store?.close();
	});
}
