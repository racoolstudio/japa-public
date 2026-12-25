/**
 * /admin/health: everything the owner needs to see at a glance, as plain numbers. Read only; admins only (the page's own
 * 404 and the /admin gate). Nothing here names a player: counts, sizes and times.
 *
 * Honest counting, in the words the page uses:
 * - "Online now" is the number of different logged-in accounts with a sign of life in the last 5 minutes, from the three
 *   records the game keeps (the activity log's last time, the account's last seen, the saved game's last tick), each person
 *   once. Visitors who are not logged in are not counted, and a player who reads a page for more than 5 minutes without a
 *   tap drops off until the next one.
 * - Signups per day are Lagos days (UTC+1), accounts created that day, Google sign-ups and lives on a taken inbox included.
 * - Errors and mails come from counters.ts (a tally per clock hour, kept 9 days); they start counting when this version
 *   goes live. "Logged" mails are written to the server log in development, not sent.
 * - Billboard money: the game records no payments, so "booked" is the list price of the slot times the weeks each board was
 *   scheduled for, not money received.
 */
import { statfsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { getHeapStatistics } from 'node:v8';
import * as env from '$app/env/private';
import { dev } from '$app/env';
import { sqlite } from './db/index.ts';
import { lagosDay } from './db/metrics.ts';
import { countLast } from './counters.ts';
import { loopLoad } from './edge.ts';
import { placeStore } from './placechat/index.ts';
import { st } from './placechat/store.ts';
import { BILLBOARD_SLOTS } from '#lib/game/config.ts';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const WEEK = 7 * DAY;
const LAGOS = HOUR;

/** where the data folder is: the database's own folder (the nightly backup writes backup-status.json beside it) */
export const dataDir = () => dirname(env.DATABASE_URL || './data/japa.db');

// ---------------------------------------------------------------- people

const qOnline = sqlite.prepare(
	`SELECT count(*) AS n FROM (
		SELECT user_id AS u FROM active_days WHERE day IN (@today, @before) AND last_at > @since
		UNION SELECT id FROM users WHERE last_seen_at > @since
		UNION SELECT user_id FROM players WHERE last_tick_at > @since
	)`
);
/** different logged-in accounts with a sign of life in the last 5 minutes */
export function onlineNow(now = Date.now()): number {
	const since = now - 5 * MIN;
	return (qOnline.get({ today: lagosDay(now), before: lagosDay(since), since }) as { n: number }).n;
}

export interface SignupDay {
	day: string;
	n: number;
}
const qSignups = sqlite.prepare('SELECT created_at AS t FROM users WHERE created_at >= ?');
/** accounts created per Lagos day, the last `days` days (today last), zeros filled in */
export function signupsPerDay(days = 14, now = Date.now()): SignupDay[] {
	const out: SignupDay[] = [];
	const index = new Map<string, SignupDay>();
	for (let i = days - 1; i >= 0; i--) {
		const d = { day: lagosDay(now - i * DAY), n: 0 };
		out.push(d);
		index.set(d.day, d);
	}
	const first = Date.parse(`${out[0].day}T00:00:00Z`) - LAGOS;
	for (const r of qSignups.all(first) as { t: number }[]) {
		const d = index.get(lagosDay(r.t));
		if (d) d.n++;
	}
	return out;
}

const qUsers = sqlite.prepare('SELECT count(*) AS total, coalesce(sum(verified), 0) AS verified FROM users');
const qUsersSince = sqlite.prepare('SELECT count(*) AS total, coalesce(sum(verified), 0) AS verified FROM users WHERE created_at >= ?');
export interface Verified {
	total: number;
	verified: number;
	/** 0..1, null with no accounts */
	share: number | null;
	/** the same for accounts made in the last 14 Lagos days */
	recentTotal: number;
	recentVerified: number;
	recentShare: number | null;
}
export function verifiedShare(now = Date.now()): Verified {
	const all = qUsers.get() as { total: number; verified: number };
	const since = Date.parse(`${lagosDay(now - 13 * DAY)}T00:00:00Z`) - LAGOS;
	const rec = qUsersSince.get(since) as { total: number; verified: number };
	return { total: all.total, verified: all.verified, share: all.total ? all.verified / all.total : null, recentTotal: rec.total, recentVerified: rec.verified, recentShare: rec.total ? rec.verified / rec.total : null };
}

// ---------------------------------------------------------------- the nightly backup

export interface BackupStatus {
	/** missing: no file yet (the server's backup script is the old one); unreadable: the file is not what the script writes */
	state: 'ok' | 'failed' | 'old' | 'missing' | 'unreadable';
	/** when the script finished (ms), and how long ago (hours) */
	time: number | null;
	ageHours: number | null;
	users: number | null;
	/** bytes of the archive, or the script's own words when it wrote text */
	size: number | string | null;
}
/** the backup is expected nightly; this much older than that and the page says so */
export const BACKUP_STALE_HOURS = 36;
/** Reads data/backup-status.json ({ time, ok, users, size }), written by deploy/japa-backup.sh. Never throws. */
export function backupStatus(now = Date.now(), file = join(dataDir(), 'backup-status.json')): BackupStatus {
	const blank = { time: null, ageHours: null, users: null, size: null };
	let raw: string;
	try {
		raw = readFileSync(file, 'utf8');
	} catch {
		return { state: 'missing', ...blank };
	}
	try {
		const j = JSON.parse(raw) as { time?: unknown; ok?: unknown; users?: unknown; size?: unknown };
		const t = typeof j.time === 'number' ? j.time : typeof j.time === 'string' ? Date.parse(j.time) : NaN;
		if (!Number.isFinite(t) || typeof j.ok !== 'boolean') return { state: 'unreadable', ...blank };
		const ageHours = Math.max(0, (now - t) / HOUR);
		return {
			state: !j.ok ? 'failed' : ageHours > BACKUP_STALE_HOURS ? 'old' : 'ok',
			time: t,
			ageHours,
			users: typeof j.users === 'number' && Number.isFinite(j.users) ? j.users : null,
			size: typeof j.size === 'number' && Number.isFinite(j.size) ? j.size : typeof j.size === 'string' ? j.size.slice(0, 30) : null
		};
	} catch {
		return { state: 'unreadable', ...blank };
	}
}

// ---------------------------------------------------------------- the machine

export interface Machine {
	rss: number;
	heapUsed: number;
	heapLimit: number;
	/** the container's memory cap and use, when the server runs in one (cgroup files); null elsewhere */
	container: { used: number; limit: number } | null;
	uptimeHours: number;
	/** event-loop lag (ms) and busy share (0..1); measured is false in development, where the timer does not run */
	lagMs: number;
	busy: number;
	measured: boolean;
}
function cgroup(): { used: number; limit: number } | null {
	const num = (f: string) => {
		try {
			const s = readFileSync(f, 'utf8').trim();
			return /^\d+$/.test(s) ? Number(s) : null;
		} catch {
			return null;
		}
	};
	const used = num('/sys/fs/cgroup/memory.current') ?? num('/sys/fs/cgroup/memory/memory.usage_in_bytes');
	const limit = num('/sys/fs/cgroup/memory.max') ?? num('/sys/fs/cgroup/memory/memory.limit_in_bytes');
	// "max" (no cap) is not a number; a v1 "no cap" is a huge one
	return used !== null && limit !== null && limit < 2 ** 50 ? { used, limit } : null;
}
export function machine(): Machine {
	const m = process.memoryUsage();
	const load = loopLoad();
	return { rss: m.rss, heapUsed: m.heapUsed, heapLimit: getHeapStatistics().heap_size_limit, container: cgroup(), uptimeHours: process.uptime() / 3600, lagMs: load.steady ?? load.lag, busy: load.util, measured: !dev };
}

export interface Disk {
	free: number;
	total: number;
	/** 0..1 */
	freeShare: number;
}
/** free space on the volume that holds the data folder (fs.statfs), null when the system will not say */
export function diskFree(dir = dataDir()): Disk | null {
	try {
		const s = statfsSync(dir);
		const bs = Number(s.bsize);
		const free = Number(s.bavail) * bs;
		const total = Number(s.blocks) * bs;
		return total > 0 ? { free, total, freeShare: free / total } : null;
	} catch {
		return null;
	}
}

export interface VoiceStore {
	notes: number;
	liveBytes: number;
	liveMax: number;
	heldBytes: number;
	heldMax: number;
}
/** place-chat voice notes on disk now (24-hour notes, plus any held copies of reported ones), null when the store cannot be read */
export function voiceStored(): VoiceStore | null {
	try {
		const s = placeStore();
		const notes = (st(s, 'SELECT count(*) AS n FROM pc_voice').get() as { n: number }).n;
		return { notes, liveBytes: s.liveBytes, liveMax: s.caps.liveBytesMax, heldBytes: s.heldBytes, heldMax: s.caps.heldBytesMax };
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------- mail and errors

export interface MailCounts {
	sent: number;
	logged: number;
	failed: number;
	held: number;
}
const mailIn = (hours: number, now: number): MailCounts => ({ sent: countLast('mail-sent', hours, now), logged: countLast('mail-logged', hours, now), failed: countLast('mail-failed', hours, now), held: countLast('mail-held', hours, now) });

// ---------------------------------------------------------------- billboard money

export interface BoardRow {
	id: number;
	slotName: string;
	advertiser: string;
	priceNaira: number;
	until: number;
	views: number;
	clicks: number;
}
export interface Money {
	/** boards live now, and their list price a week added up */
	active: number;
	weeklyNaira: number;
	/** every board ever scheduled, and what their slots' list prices times their weeks come to */
	everBoards: number;
	bookedNaira: number;
	views: number;
	clicks: number;
	/** the live boards, soonest to end first */
	live: BoardRow[];
	/** ad requests by status */
	requests: Record<'new' | 'replied' | 'booked' | 'declined', number>;
}
const qBoards = sqlite.prepare('SELECT id, slot, advertiser, active_until AS until, created_at AS at, views, clicks FROM billboards');
const qReq = sqlite.prepare('SELECT status, count(*) AS n FROM ad_requests GROUP BY status');
const price = (slot: string) => (Object.hasOwn(BILLBOARD_SLOTS, slot) ? BILLBOARD_SLOTS[slot].priceNaira : 0);
export function billboardMoney(now = Date.now()): Money {
	const rows = qBoards.all() as { id: number; slot: string; advertiser: string; until: number; at: number; views: number; clicks: number }[];
	const live: BoardRow[] = [];
	let weekly = 0;
	let booked = 0;
	let views = 0;
	let clicks = 0;
	for (const b of rows) {
		const p = price(b.slot);
		booked += p * Math.max(1, Math.round((b.until - b.at) / WEEK));
		if (b.until > now) {
			weekly += p;
			views += b.views;
			clicks += b.clicks;
			live.push({ id: b.id, slotName: Object.hasOwn(BILLBOARD_SLOTS, b.slot) ? BILLBOARD_SLOTS[b.slot].name : b.slot, advertiser: b.advertiser, priceNaira: p, until: b.until, views: b.views, clicks: b.clicks });
		}
	}
	live.sort((a, b) => a.until - b.until);
	const requests = { new: 0, replied: 0, booked: 0, declined: 0 };
	for (const r of qReq.all() as { status: string; n: number }[]) if (Object.hasOwn(requests, r.status)) requests[r.status as keyof typeof requests] = r.n;
	return { active: live.length, weeklyNaira: weekly, everBoards: rows.length, bookedNaira: booked, views, clicks, live: live.slice(0, 12), requests };
}

// ---------------------------------------------------------------- all of it

export interface Health {
	at: number;
	online: number;
	signups: SignupDay[];
	verified: Verified;
	errors24h: number;
	mail24h: MailCounts;
	mail7d: MailCounts;
	backup: BackupStatus;
	machine: Machine;
	disk: Disk | null;
	voice: VoiceStore | null;
	money: Money;
}
export function health(now = Date.now()): Health {
	return {
		at: now,
		online: onlineNow(now),
		signups: signupsPerDay(14, now),
		verified: verifiedShare(now),
		errors24h: countLast('error', 24, now),
		mail24h: mailIn(24, now),
		mail7d: mailIn(24 * 7, now),
		backup: backupStatus(now),
		machine: machine(),
		disk: diskFree(),
		voice: voiceStored(),
		money: billboardMoney(now)
	};
}
