/**
 * The sweep and the delete helper (docs/PLACE-CHAT-SPEC.md §6.2). PURE LAYER (§5.7): every call takes `{ dir, now }`
 * (real time from the wired layer, a fake clock in scripts/vn-retention.ts; never TIME_SCALE, never Date.now() here) and
 * the callbacks it needs.
 *
 * Each run, at most 500 rows per step (the boot run loops until done):
 *   1. messages with expires_at <= now: rows deleted in one transaction (the cascade removes pc_voice), then the files
 *      unlinked (their hourly key goes at the end of the hour);
 *   2. rows in state 2 or 3 older than 15 minutes (they only lived on to report `gone`);
 *   3. sweepCases (M): held copies, closed and forgotten cases;
 *   4. rooms past 500 text messages: the oldest beyond 500;
 *   5. upload reservations past their time, then the hourly key wipe;
 *   6. once an hour: orphan files, rows whose file is missing, the wired layer's hourly step (memory maps, bans,
 *      moderation checks);
 *   7. if anything was deleted: wal_checkpoint(TRUNCATE) (busy: again next minute).
 * One log line when something happened, counts only.
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sweepCases } from './cases.ts';
import { notePath, pruneReservations, shred, unlinkQuiet } from './audio.ts';
import { checkpoint, openStore, recountBytes, st, storePaths, STATE, type PlaceHooks, type PlaceStore } from './store.ts';

const BATCH = 500;
const ORPHAN_AGE_MS = 10 * 60_000;
const HOUR_MS = 3_600_000;

export interface SweepCounts {
	notes: number;
	texts: number;
	holds: number;
	orphans: number;
	keys: number;
	/** rows that only lived on to report `gone` */
	gone: number;
	/** text rows past a room's 500 */
	trimmed: number;
	/** report cases that ran out before a moderator looked (sweepCases; the phase-2 metric vn:expiredUnreviewed) */
	expiredUnreviewed: number;
}

/**
 * The delete helper for unsend, forget, voice off, remove, treat as under 18 and erase (§6.2): at once, for each message:
 * a voice note's file is zero-filled, then unlinked, and its pc_voice row (note id, file name, peaks, iv, tag) deleted;
 * the words go (body and norm emptied); state becomes `state` (2 removed by a moderator, 3 unsent) with changed_at = now,
 * so `gone` can report it for 15 minutes. Then a checkpoint. Returns how many messages changed.
 */
export function dropMessages(ctx: { dir: string; now: number }, ids: readonly number[], state: 2 | 3): number {
	const store = openStore({ dir: ctx.dir });
	return dropIn(store, ids, state, ctx.now);
}
export function dropIn(store: PlaceStore, ids: readonly number[], state: 2 | 3, now: number): number {
	const list = [...new Set(ids.filter((x) => Number.isSafeInteger(x) && x > 0))];
	if (!list.length) return 0;
	const files: string[] = [];
	let n = 0;
	const getFile = st(store, 'SELECT file, bytes FROM pc_voice WHERE message_id = ?');
	const delVoice = st(store, 'DELETE FROM pc_voice WHERE message_id = ?');
	const upd = st(store, "UPDATE pc_messages SET state = ?, body = '', norm = '', changed_at = ? WHERE id = ? AND state IN (0, 1)");
	store.db.transaction(() => {
		for (const id of list) {
			const v = getFile.get(id) as { file: string; bytes: number } | undefined;
			const changed = upd.run(state, now, id).changes;
			if (!changed) continue;
			n++;
			if (v) {
				files.push(v.file);
				delVoice.run(id);
				store.liveBytes = Math.max(0, store.liveBytes - v.bytes);
			}
		}
	})();
	// rows first, files after: a crash in between leaves only an orphan file whose key row is gone (the hourly step
	// removes it; its hourly key is wiped at the end of the hour)
	for (const f of files) shred(notePath(store.dir, f));
	if (n) checkpoint(store);
	return n;
}

/** one sweep run (§6.2); `boot` loops each step until nothing is left */
export function sweepPlaceChat(ctx: { dir: string; now: number; boot?: boolean }, hooks: PlaceHooks = {}): SweepCounts {
	const store = openStore({ dir: ctx.dir });
	const now = ctx.now;
	const c: SweepCounts = { notes: 0, texts: 0, holds: 0, orphans: 0, keys: 0, gone: 0, trimmed: 0, expiredUnreviewed: 0 };
	const loops = ctx.boot ? 10_000 : 1;

	// the key file was missing or the wrong size: every live note is unreadable, so all of them go (§6.2, §14)
	if (store.kekFresh) {
		const rows = st(store, 'SELECT v.message_id AS id, v.file AS file FROM pc_voice v').all() as { id: number; file: string }[];
		store.db.transaction(() => {
			for (const r of rows) st(store, 'DELETE FROM pc_messages WHERE id = ?').run(r.id);
		})();
		for (const r of rows) unlinkQuiet(notePath(store.dir, r.file));
		c.notes += rows.length;
		store.kekFresh = false;
	}

	// 1. expired messages: rows (and their pc_voice rows by cascade) in one transaction, then the files
	const qExp = st(store, `SELECT m.id AS id, m.kind AS kind, v.file AS file FROM pc_messages m LEFT JOIN pc_voice v ON v.message_id = m.id WHERE m.expires_at <= ? ORDER BY m.expires_at LIMIT ${BATCH}`);
	const delMsg = st(store, 'DELETE FROM pc_messages WHERE id = ?');
	for (let i = 0; i < loops; i++) {
		const rows = qExp.all(now) as { id: number; kind: string; file: string | null }[];
		if (!rows.length) break;
		store.db.transaction(() => {
			for (const r of rows) delMsg.run(r.id);
		})();
		for (const r of rows) {
			if (r.file) {
				unlinkQuiet(notePath(store.dir, r.file));
				c.notes++;
			} else c.texts++;
		}
		if (rows.length < BATCH) break;
	}

	// 2. unsent and removed rows past the `gone` window
	const qGone = st(store, `SELECT id FROM pc_messages WHERE state IN (2, 3) AND changed_at <= ? LIMIT ${BATCH}`);
	for (let i = 0; i < loops; i++) {
		const rows = qGone.all(now - store.caps.goneWindowMs) as { id: number }[];
		if (!rows.length) break;
		const files = rows.map((r) => (st(store, 'SELECT file FROM pc_voice WHERE message_id = ?').get(r.id) as { file: string } | undefined)?.file).filter((f): f is string => !!f);
		store.db.transaction(() => {
			for (const r of rows) delMsg.run(r.id);
		})();
		// dropIn already removed their pc_voice rows and files; anything left (an older path) is shredded now
		for (const f of files) shred(notePath(store.dir, f));
		c.gone += rows.length;
		if (rows.length < BATCH) break;
	}

	// 3. cases (M): held copies at their hold's end, cases closed by expiry, forgotten cases
	try {
		const r = sweepCases({ dir: ctx.dir, now }, hooks) as { holds: number; expiredUnreviewed?: number };
		c.holds += r.holds;
		c.expiredUnreviewed += r.expiredUnreviewed ?? 0;
	} catch (e) {
		hooks.log?.(`[placechat] sweepCases failed: ${(e as Error).message}`);
	}

	// 4. rooms past 500 text messages: the oldest go
	const big = st(store, "SELECT channel FROM pc_messages WHERE kind = 'text' GROUP BY channel HAVING count(*) > ?").all(store.caps.textKeep) as { channel: string }[];
	for (const b of big) c.trimmed += trimRoom(store, b.channel);

	// 5. reservations past their time; then the hourly keys of hours that have fully passed
	const keep = pruneReservations(store, now);
	c.keys += store.kek.wipe(now, keep);

	// 6. once an hour
	if (now - store.hourlyAt >= HOUR_MS || ctx.boot) {
		store.hourlyAt = now;
		c.orphans += orphans(store, now);
		try {
			hooks.hourly?.(now);
		} catch (e) {
			hooks.log?.(`[placechat] hourly step failed: ${(e as Error).message}`);
		}
	}

	recountBytes(store);
	const deleted = c.notes + c.texts + c.holds + c.orphans + c.gone + c.trimmed;
	if (deleted || store.checkpointDue) checkpoint(store);
	store.sweptAt = now;
	if (deleted || c.keys) (hooks.log ?? console.log)(`[placechat] sweep: ${c.notes} notes, ${c.texts} texts, ${c.holds} hold${c.holds === 1 ? '' : 's'}, ${c.orphans} orphans, ${c.keys} key${c.keys === 1 ? '' : 's'}`);
	return c;
}

/** the oldest text rows of a room beyond `textKeep` (also on post, like chat.ts) */
export function trimRoom(store: PlaceStore, channel: string): number {
	return st(store, "DELETE FROM pc_messages WHERE id IN (SELECT id FROM pc_messages WHERE channel = ? AND kind = 'text' ORDER BY id DESC LIMIT -1 OFFSET ?)").run(channel, store.caps.textKeep).changes;
}

/**
 * The hourly tidy (§6.2 step 6): a file under vn/ or held/ with no row and older than 10 minutes (an interrupted write,
 * or a crash between a row delete and its unlink) is removed; a pc_voice row whose file is missing is deleted with its
 * message.
 */
function orphans(store: PlaceStore, now: number): number {
	const p = storePaths(store.dir);
	let n = 0;
	const known = new Set((st(store, 'SELECT file FROM pc_voice').all() as { file: string }[]).map((r) => r.file));
	for (const sub of safeList(p.vn)) {
		const d = join(p.vn, sub);
		for (const f of safeList(d)) {
			const path = join(d, f);
			if (known.has(f)) continue;
			if (old(path, now)) {
				shred(path);
				n++;
			}
		}
	}
	const held = new Set((st(store, 'SELECT hold_file AS file FROM pc_cases WHERE hold_file IS NOT NULL').all() as { file: string }[]).map((r) => r.file));
	for (const f of safeList(p.held)) {
		const path = join(p.held, f);
		if (held.has(f)) continue;
		if (old(path, now)) {
			shred(path);
			n++;
		}
	}
	const rows = st(store, 'SELECT message_id AS id, file FROM pc_voice').all() as { id: number; file: string }[];
	const missing = rows.filter((r) => !exists(notePath(store.dir, r.file)));
	if (missing.length) {
		store.db.transaction(() => {
			for (const r of missing) st(store, 'DELETE FROM pc_messages WHERE id = ?').run(r.id);
		})();
		n += missing.length;
	}
	return n;
}
function safeList(dir: string): string[] {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}
function exists(path: string): boolean {
	try {
		statSync(path);
		return true;
	} catch {
		return false;
	}
}
/** older than 10 minutes by mtime, compared with the sweep's clock (a fake clock in tests ages files by passing time) */
function old(path: string, now: number): boolean {
	try {
		return now - statSync(path).mtimeMs >= ORPHAN_AGE_MS;
	} catch {
		return false;
	}
}

export { STATE };
