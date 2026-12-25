import { sqlite } from './db/index.ts';

/**
 * Tiny health counters for /admin/health: server errors and mails sent, failed or held. One row per kind and clock hour
 * (health_counts), so a restart does not forget them and the table stays a few hundred rows. A count is a number: never
 * an address, a path, a handle or a message, so there is nothing personal in here. Every function swallows its own errors:
 * counting must never be the thing that breaks a request or a mail.
 */
export type CountKind = 'error' | 'mail-sent' | 'mail-logged' | 'mail-failed' | 'mail-held';

const HOUR = 3_600_000;
/** rows older than this are dropped */
const KEEP_DAYS = 9;

sqlite.exec('CREATE TABLE IF NOT EXISTS health_counts (kind TEXT NOT NULL, bucket INTEGER NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, bucket)) WITHOUT ROWID');
const up = sqlite.prepare('INSERT INTO health_counts (kind, bucket, n) VALUES (?, ?, 1) ON CONFLICT(kind, bucket) DO UPDATE SET n = n + 1');
const sweep = sqlite.prepare('DELETE FROM health_counts WHERE bucket < ?');
const sumSince = sqlite.prepare('SELECT coalesce(sum(n), 0) AS n FROM health_counts WHERE kind = ? AND bucket >= ?');
const byBucket = sqlite.prepare('SELECT bucket, n FROM health_counts WHERE kind = ? AND bucket >= ? ORDER BY bucket');

/** counts one event now */
export function count(kind: CountKind, now = Date.now()): void {
	try {
		up.run(kind, Math.floor(now / HOUR));
		if (Math.random() < 0.01) sweep.run(Math.floor(now / HOUR) - KEEP_DAYS * 24);
	} catch {
		// a locked or full database: the count is lost, the request is not
	}
}
/** an unexpected server error (hooks.server.ts handleError). Counted, nothing else kept. */
export const countServerError = (now = Date.now()) => count('error', now);

/** how many `kind` events happened in the last `hours` clock hours (this one included, so "24 h" is 23 full hours and the running one) */
export function countLast(kind: CountKind, hours: number, now = Date.now()): number {
	try {
		return (sumSince.get(kind, Math.floor(now / HOUR) - (hours - 1)) as { n: number }).n;
	} catch {
		return 0;
	}
}
/** the same, as one number per clock hour, oldest first (hours with nothing are left out) */
export function countsByHour(kind: CountKind, hours: number, now = Date.now()): { bucket: number; n: number }[] {
	try {
		return byBucket.all(kind, Math.floor(now / HOUR) - (hours - 1)) as { bucket: number; n: number }[];
	} catch {
		return [];
	}
}
