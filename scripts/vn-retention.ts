/**
 * The retention test with a fake clock (docs/PLACE-CHAT-SPEC.md §6.6, §12.3). Imports ONLY the pure layer (§5.7) and
 * passes `{ dir: <temporary folder>, now: t }` to every call, with stub callbacks for the feed, admin pushes and the
 * voice switch; `t` is a fake clock that starts at the real time (so file times line up) and jumps forward.
 *   npx tsx scripts/vn-retention.ts
 * Proves: a note and a text live 24 hours and not a millisecond more (the read-time check before any sweep); the sweep
 * leaves no row, no file, no note id, caption or key bytes in place.db or its WAL; the hourly key slot is zeroed in place
 * after its hour; reported copies keep to their hold (14 days, 30 for a child, a legal hold) and are zero-filled before
 * the unlink; unsend zero-fills at once; a crash between row delete and unlink leaves nothing readable; the stale-sweep
 * and busy-slot fail-safes stop collection; the moderation fail-safe drops voice to `listen`.
 */
import assert from 'node:assert/strict';
import { existsSync, linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { insertText, openStore, st, STATE, type PlaceHooks, type PlaceStore } from '../src/lib/server/placechat/store.ts';
import { KEK_BYTES, KEK_SLOT_BYTES } from '../src/lib/server/placechat/kek.ts';
import { notePath, noteKey, openNote, reserveUpload, storeNote } from '../src/lib/server/placechat/audio.ts';
import { dropMessages, sweepPlaceChat } from '../src/lib/server/placechat/sweep.ts';
import * as cases from '../src/lib/server/placechat/cases.ts';
import { sniff } from '../src/lib/game/voiceSniff.ts';
import { kekSlot, khourOf } from '../src/lib/game/placeChat.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MIN = 60_000;
const TMP = mkdtempSync(join(tmpdir(), 'vn-retention-'));
const NOTE = new Uint8Array(readFileSync(join(ROOT, 'tests/fixtures/vn/live5.webm')));
const MEASURED = sniff(NOTE).durationMs;
let checks = 0;
const ok = async (name: string, fn: () => void | Promise<void>) => {
	await fn();
	checks++;
	console.log(`ok  ${name}`);
};
const token = () => `tok${randomBytes(9).toString('hex')}`;
const fed: { userId: number; lines: string[] }[] = [];
const pushes: string[] = [];
const voiceSets: { value: string; why: string }[] = [];
const hooks: PlaceHooks = {
	feed: (userId, lines) => fed.push({ userId, lines }),
	pushAdmins: (text) => pushes.push(text),
	setVoice: (value, why) => voiceSets.push({ value, why }),
	log: () => {}
};
const sweep = (dir: string, now: number, boot = false) => sweepPlaceChat({ dir, now, boot }, hooks);
const peaks = Array.from({ length: 64 }, (_, i) => 10 + (i % 50));
/** stores a voice note through the real reserve-then-store path at `now` */
function voice(store: PlaceStore, now: number, userId: number, caption: string, channel = 'place:lagos:buka') {
	const res = reserveUpload(store, { userId, handle: `u${userId}`, channel, format: 'webm', durationMs: 5000, bytes: NOTE.length, peaks, caption }, now);
	assert.notEqual(res, 'full', 'the reservation');
	if (res === 'full') throw new Error('full');
	const out = storeNote(store, { channel, userId, handle: `u${userId}`, caption, format: 'webm', durationMs: MEASURED, peaks }, NOTE, now);
	assert.notEqual(out, 'full', 'the store');
	if (out === 'full') throw new Error('full');
	res.done = { messageId: out.message.id };
	return out;
}
/** every byte of place.db and its WAL */
const dbBytes = (dir: string) => Buffer.concat([join(dir, 'place.db'), join(dir, 'place.db-wal')].filter(existsSync).map((f) => readFileSync(f)));
const has = (hay: Buffer, needle: string | Buffer) => hay.includes(typeof needle === 'string' ? Buffer.from(needle) : needle);
const kekSlotBytes = (dir: string, hour: number) => readFileSync(join(dir, 'kek')).subarray(kekSlot(hour) * KEK_SLOT_BYTES, (kekSlot(hour) + 1) * KEK_SLOT_BYTES);
const allZero = (b: Uint8Array) => b.every((x) => x === 0);

try {
	// ---------------------------------------------------------------- 1-4: a text and two notes live 24 hours, then nothing is left
	const A = join(TMP, 'a');
	const t0 = Date.now();
	sweep(A, t0, true);
	const s = openStore({ dir: A });
	const caption = token();
	const textTok = token();
	const text = insertText(s, { channel: 'place:lagos:buka', userId: 1, handle: 'u1', body: `hello ${textTok}` }, t0);
	const n1 = voice(s, t0, 1, caption);
	const n2 = voice(s, t0 + 1, 2, '');
	const file1 = notePath(A, n1.voice.file);
	const H = n1.voice.khour;
	const slot = Buffer.from(kekSlotBytes(A, H));
	const slotKey = Buffer.from(slot.subarray(8, 40));
	const derived = noteKey(slotKey, n1.voice.file);

	await ok('1. at t0: a text, a captioned note (real encrypt-and-store) and a second note; the slot holds the hour; no key in place.db', () => {
		assert.equal(H, khourOf(t0 + s.caps.keepMs));
		assert.equal(Number(slot.readBigUInt64LE(0)), H, 'the slot holds the hour');
		assert.ok(!allZero(slotKey), 'the slot key is set');
		assert.ok(existsSync(file1));
		assert.ok(!has(readFileSync(file1), Buffer.from(NOTE.subarray(0, 64))), 'the file is ciphertext');
		const bytes = dbBytes(A);
		assert.ok(!has(bytes, derived), 'the derived note key is not in place.db');
		assert.ok(!has(bytes, slotKey), 'the slot key is not in place.db');
	});
	await ok('2. at t0 + 23 h 59 m: the sweep deletes nothing and the note plays', async () => {
		const t = t0 + 23 * HOUR + 59 * MIN;
		const c = sweep(A, t);
		assert.equal(c.notes + c.texts, 0);
		const o = await openNote(s, n1.voice.noteId, t);
		assert.ok(o && Buffer.compare(o.plain, Buffer.from(NOTE)) === 0, 'the same bytes');
	});
	await ok('3. at t0 + 24 h + 1 ms, before any sweep, the note does not play (the read-time check)', async () => {
		assert.equal(await openNote(s, n1.voice.noteId, t0 + DAY + 1), null);
		assert.equal(await openNote(s, n2.voice.noteId, t0 + DAY + 2), null);
	});
	await ok('4. the sweep: no rows, no files, no note id, caption, text or key in place.db or its WAL; the slot zeroed after its hour', () => {
		const t = t0 + DAY + 2;
		const c = sweep(A, t);
		assert.ok(c.notes >= 2 && c.texts >= 1, `swept ${JSON.stringify(c)}`);
		assert.equal((st(s, 'SELECT count(*) AS n FROM pc_messages').get() as { n: number }).n, 0);
		assert.equal((st(s, 'SELECT count(*) AS n FROM pc_voice').get() as { n: number }).n, 0);
		assert.ok(!existsSync(file1) && !existsSync(notePath(A, n2.voice.file)), 'the files are gone');
		const bytes = dbBytes(A);
		for (const [what, needle] of [
			['note id', n1.voice.noteId],
			['second note id', n2.voice.noteId],
			['file name', n1.voice.file],
			['caption', caption],
			['text', textTok]
		] as const)
			assert.ok(!has(bytes, needle), `${what} is nowhere in place.db or its WAL`);
		assert.ok(!has(bytes, derived), 'no note key at any point');
		assert.equal(text.id > 0, true);
		// the slot lives to the end of its hour, then the next sweep zeroes it in place
		const endOfHour = (H + 1) * HOUR;
		if (t < endOfHour) {
			assert.ok(!allZero(kekSlotBytes(A, H)), 'the slot still holds its key before the hour ends');
			sweep(A, endOfHour - 1);
			assert.ok(!allZero(kekSlotBytes(A, H)));
		}
		sweep(A, endOfHour);
		assert.ok(allZero(kekSlotBytes(A, H)), 'the slot reads all zeros');
		const kek = readFileSync(join(A, 'kek'));
		assert.ok(!has(kek, slotKey), 'the 32 slot bytes are nowhere in kek');
		assert.equal(kek.length, KEK_BYTES, 'kek is still 1,248 bytes');
		assert.equal(statSync(join(A, 'kek')).size, 1248);
	});

	// ---------------------------------------------------------------- 6: unsend zero-fills at once; the row goes 15 minutes later
	await ok('6. unsend at t0 + 1 h: the file is zero-filled and gone at once; the row is gone 15 minutes later', () => {
		const B = join(TMP, 'b');
		const t = t0;
		sweep(B, t, true);
		const sb = openStore({ dir: B });
		const n = voice(sb, t, 7, token());
		const path = notePath(B, n.voice.file);
		const link = join(TMP, 'unsend-link');
		linkSync(path, link);
		assert.ok(!allZero(readFileSync(link)));
		const u = t + HOUR;
		assert.equal(dropMessages({ dir: B, now: u }, [n.message.id], 3), 1);
		assert.ok(!existsSync(path), 'the file is gone');
		assert.ok(allZero(readFileSync(link)), 'zero-filled in place before the unlink (the hard link reads zeros)');
		assert.equal((st(sb, 'SELECT count(*) AS n FROM pc_voice').get() as { n: number }).n, 0, 'the note id and file name are gone at once');
		const row = st(sb, 'SELECT state, body FROM pc_messages WHERE id = ?').get(n.message.id) as { state: number; body: string };
		assert.equal(row.state, STATE.unsent);
		assert.equal(row.body, '');
		sweep(B, u + 14 * MIN);
		assert.ok(st(sb, 'SELECT 1 FROM pc_messages WHERE id = ?').get(n.message.id), 'still there for `gone` at 14 minutes');
		sweep(B, u + 15 * MIN);
		assert.equal(st(sb, 'SELECT 1 FROM pc_messages WHERE id = ?').get(n.message.id), undefined, 'gone after 15 minutes');
		sb.close();
	});

	// ---------------------------------------------------------------- 7: a crash between the row delete and the unlink
	await ok('7. a crash between the row delete and the unlink: the hourly step removes the orphan; after its hour the key is gone for good', () => {
		const C = join(TMP, 'c');
		const t = t0;
		sweep(C, t, true);
		const sc = openStore({ dir: C });
		const n = voice(sc, t, 8, '');
		const path = notePath(C, n.voice.file);
		const ct = readFileSync(path);
		// the crash: rows deleted, file left behind
		st(sc, 'DELETE FROM pc_messages WHERE id = ?').run(n.message.id);
		assert.ok(existsSync(path));
		sweep(C, t + 5 * MIN);
		assert.ok(existsSync(path), 'younger than 10 minutes: left alone (it may be a write in progress)');
		const c = sweep(C, t + HOUR + 11 * MIN);
		assert.ok(c.orphans >= 1 && !existsSync(path), 'the hourly step removed the orphan');
		sweep(C, (n.voice.khour + 1) * HOUR);
		assert.equal(sc.kek.key(n.voice.khour), null, 'the hour key is wiped');
		assert.ok(allZero(kekSlotBytes(C, n.voice.khour)), 'its slot reads zeros: the ciphertext can never be decrypted');
		assert.ok(ct.length > 0);
		sc.close();
	});

	// ---------------------------------------------------------------- 8: the fail-safes that stop collecting
	await ok('8. the stale sweep (last good sweep 11 minutes ago) and a slot still holding an older hour both make start refuse full', () => {
		const D = join(TMP, 'd');
		const t = t0;
		sweep(D, t, true);
		const sd = openStore({ dir: D });
		const r = { userId: 9, handle: 'u9', channel: 'place:lagos:buka', format: 'webm' as const, durationMs: 5000, bytes: NOTE.length, peaks, caption: '' };
		assert.notEqual(reserveUpload(sd, r, t + 9 * MIN), 'full', 'fine at 9 minutes');
		assert.equal(reserveUpload(sd, r, t + 11 * MIN), 'full', 'stale at 11 minutes');
		sweep(D, t + 11 * MIN);
		const t2 = t + 11 * MIN;
		const h = khourOf(t2 + sd.caps.keepMs);
		// the slot this upload needs still holds hour h - 26 (as if the sweep had been failing for a day)
		assert.ok(sd.kek.ensure(h - 26), 'the older hour took the slot');
		assert.equal(reserveUpload(sd, r, t2), 'full', 'a busy slot refuses rather than overwrite a live key');
		sd.close();
	});

	// ---------------------------------------------------------------- 5: reported copies (M's cases.ts)
	const net = Buffer.alloc(16, 1);
	async function reportedNote(dir: string, t: number, reason: 'abuse' | 'child') {
		sweep(dir, t, true);
		const sr = openStore({ dir });
		const n = voice(sr, t, 20, token());
		const out = await cases.addReport({ dir, now: t }, { message: n.message, reporterUserId: 21, reason, weight: 1, net }, hooks);
		assert.equal(out.copy, 'kept', `the held copy (${out.copy})`);
		const row = st(sr, 'SELECT hold_file AS file FROM pc_cases WHERE id = ?').get(out.caseId) as { file: string };
		return { sr, n, caseId: out.caseId, heldFile: join(dir, 'held', row.file) };
	}
	const caseRow = (sr: PlaceStore, id: string) =>
		st(sr, 'SELECT outcome, closed_at AS closedAt, channel, body, context, forget_at AS forgetAt, legal_until AS legalUntil, hold_file AS f, hold_key AS k, hold_iv AS iv, hold_tag AS tag, hold_bytes AS b FROM pc_cases WHERE id = ?').get(id) as
			| { outcome: string | null; closedAt: number | null; channel: string | null; body: string | null; context: string | null; forgetAt: number | null; legalUntil: number | null; f: string | null; k: Buffer | null; iv: Buffer | null; tag: Buffer | null; b: number | null }
			| undefined;
	await ok('5. a reported note: the held copy outlives the live note, then at 14 days + 1 ms it is zero-filled, unlinked and the case closes expired', async () => {
		const E = join(TMP, 'e');
		const t = t0;
		const { sr, n, caseId, heldFile } = await reportedNote(E, t, 'abuse');
		sweep(E, t + DAY + 1);
		assert.equal(await openNote(sr, n.voice.noteId, t + DAY + 1), null, 'the live note is gone');
		assert.ok(!existsSync(notePath(E, n.voice.file)));
		const held = await cases.openHeld(sr, caseId);
		assert.ok(held && Buffer.compare(held.plain, Buffer.from(NOTE)) === 0, 'the held copy decrypts to the note');
		const link = join(TMP, 'held-link');
		linkSync(heldFile, link);
		sweep(E, t + 14 * DAY - 1);
		assert.ok(existsSync(heldFile), 'kept to its hold');
		sweep(E, t + 14 * DAY + 1);
		assert.ok(!existsSync(heldFile), 'the held file is gone');
		assert.ok(allZero(readFileSync(link)), 'zero-filled before the unlink');
		const c = caseRow(sr, caseId)!;
		assert.equal(c.outcome, 'expired');
		assert.equal(c.closedAt, t + 14 * DAY + 1);
		assert.ok(c.channel === null && c.body === null && c.context === null, 'no channel, body or context');
		assert.ok(c.f === null && c.k === null && c.iv === null && c.tag === null && c.b === null, 'key columns null');
		assert.equal(c.forgetAt, c.closedAt! + 180 * DAY);
		sweep(E, c.forgetAt! - 1);
		assert.ok(caseRow(sr, caseId), 'the summary stays 180 days');
		sweep(E, c.forgetAt!);
		assert.equal(caseRow(sr, caseId), undefined, 'then the case row goes');
		sr.close();
	});
	await ok('5. a child report keeps the copy 30 days', async () => {
		const F = join(TMP, 'f');
		const t = t0;
		const { sr, caseId, heldFile } = await reportedNote(F, t, 'child');
		sweep(F, t + 29 * DAY);
		assert.ok(existsSync(heldFile), 'kept at 29 days');
		sweep(F, t + 30 * DAY + 1);
		assert.ok(!existsSync(heldFile), 'gone after 30 days');
		assert.equal(caseRow(sr, caseId)!.outcome, 'expired');
		sr.close();
	});
	await ok('5. a legal hold to t0 + 300 d: kept at 299 d, gone after 300 d; the row lives to max(closed_at + 180 d, legal_until); 545-day backstop', async () => {
		const G = join(TMP, 'g');
		const t = t0;
		const { sr, caseId, heldFile } = await reportedNote(G, t, 'abuse');
		assert.ok(cases.setLegalHold(sr, caseId, t + 300 * DAY, 'test reference', t));
		sweep(G, t + 299 * DAY);
		assert.ok(existsSync(heldFile), 'kept at 299 days under the legal hold');
		assert.ok(await cases.openHeld(sr, caseId), 'and it decrypts');
		sweep(G, t + 300 * DAY + 1);
		assert.ok(!existsSync(heldFile), 'gone after 300 days');
		const c = caseRow(sr, caseId)!;
		assert.ok(c, 'the case row stays');
		assert.ok(c.forgetAt! >= Math.max(c.closedAt! + 180 * DAY, t + 300 * DAY), `forget_at ${c.forgetAt} ≥ max(closed_at + 180 d, legal_until)`);
		sweep(G, c.forgetAt!);
		assert.equal(caseRow(sr, caseId), undefined);
		sr.close();
		// the backstop: an open case with a long legal hold is still deleted 545 days after it opened
		const H2 = join(TMP, 'h');
		const r2 = await reportedNote(H2, t, 'abuse');
		const st2 = r2.sr;
		st(st2, 'UPDATE pc_cases SET legal_until = ?, hold_until = ? WHERE id = ?').run(t + 10_000 * DAY, t + 10_000 * DAY, r2.caseId);
		sweep(H2, t + 544 * DAY);
		assert.ok(caseRow(st2, r2.caseId), 'there at 544 days');
		sweep(H2, t + 545 * DAY);
		assert.equal(caseRow(st2, r2.caseId), undefined, 'gone 545 days after it opened, whatever its state');
		st2.close();
	});

	// ---------------------------------------------------------------- 9: the moderation fail-safe
	await ok('9. the moderation fail-safe: an urgent case open 48 h, or 21 cases open 7 days, drops voice to listen (stub callback)', async () => {
		const due = (cases as Record<string, unknown>).failSafeDue as ((store: PlaceStore, now: number) => 'urgent' | 'stale' | null) | undefined;
		assert.ok(typeof due === 'function', "cases.ts exports failSafeDue(store, now) (asked of M in .qa/vn/M/requests.md)");
		const run = (store: PlaceStore, now: number) => {
			const why = due!(store, now);
			if (why) hooks.setVoice?.('listen', why);
			return why;
		};
		const I = join(TMP, 'i');
		const t = t0;
		sweep(I, t, true);
		const si = openStore({ dir: I });
		const m = insertText(si, { channel: 'place:lagos:buka', userId: 40, handle: 'u40', body: 'x' }, t);
		await cases.addReport({ dir: I, now: t }, { message: m, reporterUserId: 41, reason: 'child', weight: 0, net }, hooks);
		voiceSets.length = 0;
		assert.equal(run(si, t + 47 * HOUR), null, 'not yet at 47 hours');
		assert.equal(run(si, t + 48 * HOUR), 'urgent');
		assert.deepEqual(voiceSets.map((v) => v.value), ['listen']);
		si.close();
		const J = join(TMP, 'j');
		sweep(J, t, true);
		const sj = openStore({ dir: J });
		for (let i = 0; i < 21; i++) {
			const mm = insertText(sj, { channel: 'place:lagos:buka', userId: 50 + i, handle: `u${50 + i}`, body: `x${i}` }, t);
			await cases.addReport({ dir: J, now: t }, { message: mm, reporterUserId: 99, reason: 'spam', weight: 0, net }, hooks);
		}
		voiceSets.length = 0;
		assert.equal(run(sj, t + 7 * DAY - 1), null, 'not before 7 days');
		assert.equal(run(sj, t + 7 * DAY), 'stale', '21 cases over 7 days old');
		assert.deepEqual(voiceSets.map((v) => v.value), ['listen']);
		sj.close();
	});

	s.close();
	const leftovers = readdirSync(TMP);
	console.log(`vn-retention: ${checks} checks passed (fake clock; ${leftovers.length} temporary stores, removed)`);
} finally {
	rmSync(TMP, { recursive: true, force: true });
}
