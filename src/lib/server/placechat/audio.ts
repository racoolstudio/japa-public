/**
 * Voice-note bytes (docs/PLACE-CHAT-SPEC.md §5.4 steps 6-7, §5.5, §6.2). PURE LAYER (§5.7): node:fs, node:crypto, the
 * store and the key file; no $app, no japa.db. Encryption at rest, the note's paths, atomic writes, zero-fill before unlink,
 * the range parser, upload reservations, storing a note and opening one for playing.
 *
 * A note's key is HKDF-SHA256(the hourly key of the hour it expires in, salt 'japa-vn-1', info = its file name), computed
 * when needed and dropped; AES-256-GCM over the whole file; the 12-byte iv and the 16-byte tag (neither secret) are kept
 * in pc_voice. The note id (URLs, client memory) and the file name (disk) are independent random values.
 */
import { closeSync, existsSync, fdatasyncSync, fstatSync, mkdirSync, openSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { VoiceFormat } from '../../sim/placeChat.ts';
import { khourOf } from '../../game/placeChat.ts';
import { foldText, getMessage, getVoiceByNote, st, storePaths, type MessageRow, type PlaceStore, type Reservation, type VoiceRow } from './store.ts';

// ---------------------------------------------------------------- names and paths

/** 128 random bits, base64url: the id in /api/place/voice/<id> (22 characters) */
export const newNoteId = () => randomBytes(16).toString('base64url');
/** another 128 random bits, hex: the file name on disk (32 characters) */
export const newFileName = () => randomBytes(16).toString('hex');
/** 128 random bits, base64url: an upload reservation */
export const newUploadId = () => randomBytes(16).toString('base64url');
export const NOTE_ID_RE = /^[A-Za-z0-9_-]{22}$/;
const FILE_RE = /^[0-9a-f]{32}$/;
/** data/placechat/vn/<first 2 hex>/<32 hex>: a live note, ciphertext only, no extension */
export function notePath(dir: string, file: string): string {
	if (!FILE_RE.test(file)) throw new Error('bad note file name');
	return join(storePaths(dir).vn, file.slice(0, 2), file);
}
/** data/placechat/held/<32 hex>: a held copy (M's cases), ciphertext only */
export function heldPath(dir: string, file: string): string {
	if (!FILE_RE.test(file)) throw new Error('bad held file name');
	return join(storePaths(dir).held, file);
}

// ---------------------------------------------------------------- crypto

/** the note key: HKDF-SHA256(hour key, salt 'japa-vn-1', info = file name), 32 bytes; the caller fills it with zeros after use */
export function noteKey(hourKey: Buffer, file: string): Buffer {
	return Buffer.from(hkdfSync('sha256', hourKey, 'japa-vn-1', file, 32));
}
/** AES-256-GCM with a fresh 12-byte iv */
export function seal(plain: Uint8Array, key: Buffer): { ct: Buffer; iv: Buffer; tag: Buffer } {
	const iv = randomBytes(12);
	const c = createCipheriv('aes-256-gcm', key, iv);
	const ct = Buffer.concat([c.update(plain), c.final()]);
	return { ct, iv, tag: c.getAuthTag() };
}
/** the plaintext, or null when the tag fails (a wrong or wiped key, a damaged file) */
export function unseal(ct: Uint8Array, key: Buffer, iv: Uint8Array, tag: Uint8Array): Buffer | null {
	try {
		const d = createDecipheriv('aes-256-gcm', key, iv);
		d.setAuthTag(tag);
		return Buffer.concat([d.update(ct), d.final()]);
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------- files

/** writes `<path>.part` (mode 0600, flag wx), then renames it into place; the folder is made 0700 */
export function writeFileAtomic(path: string, data: Uint8Array): void {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const part = `${path}.part`;
	const fd = openSync(part, 'wx', 0o600);
	try {
		writeSync(fd, data, 0, data.length, 0);
		fdatasyncSync(fd);
	} finally {
		closeSync(fd);
	}
	renameSync(part, path);
}
/** overwrites a file with zeros in place (open r+, write, fdatasync); false when it is not there */
export function zeroFill(path: string): boolean {
	let fd: number;
	try {
		fd = openSync(path, 'r+');
	} catch {
		return false;
	}
	try {
		const size = fstatSync(fd).size;
		const zero = Buffer.alloc(Math.min(Math.max(size, 1), 1 << 20));
		for (let off = 0; off < size; off += zero.length) writeSync(fd, zero, 0, Math.min(zero.length, size - off), off);
		fdatasyncSync(fd);
	} finally {
		closeSync(fd);
	}
	return true;
}
/** unlink, ENOENT ignored */
export function unlinkQuiet(path: string): void {
	try {
		unlinkSync(path);
	} catch {
		// already gone
	}
}
/** zero-fill, then unlink: an early delete leaves nothing readable even while its hourly key still lives (§6.2) */
export function shred(path: string): void {
	if (existsSync(path)) zeroFill(path);
	unlinkQuiet(path);
}

// ---------------------------------------------------------------- ranges (§5.5)

export type RangeAnswer = { status: 200 } | { status: 206; start: number; end: number } | { status: 416 };
/**
 * One `bytes=` range of a `size`-byte body: `a-b`, `a-` and `-n` are honoured (206); a range that starts past the end is
 * 416; several ranges or anything unparseable get the whole body (200), as RFC 9110 allows.
 */
export function parseRange(header: string | null | undefined, size: number): RangeAnswer {
	if (!header) return { status: 200 };
	const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header);
	if (!m) return { status: 200 };
	const [, a, b] = m;
	if (a === '' && b === '') return { status: 200 };
	if (a.length > 15 || b.length > 15) return { status: 200 };
	if (a === '') {
		const n = Number(b);
		if (n <= 0) return { status: 416 };
		if (size === 0) return { status: 416 };
		return { status: 206, start: Math.max(0, size - n), end: size - 1 };
	}
	const start = Number(a);
	if (start >= size) return { status: 416 };
	let end = b === '' ? size - 1 : Number(b);
	if (end < start) return { status: 200 };
	end = Math.min(end, size - 1);
	return { status: 206, start, end };
}

// ---------------------------------------------------------------- upload reservations (§5.4 step 7)

/** drops reservations past their time; returns the hours still held (kept from the key wipe) */
export function pruneReservations(store: PlaceStore, now: number): Set<number> {
	const keep = new Set<number>();
	for (const [id, r] of store.uploads) {
		if (r.expiresAt <= now) {
			store.uploads.delete(id);
			if (store.uploadOf.get(r.userId) === id) store.uploadOf.delete(r.userId);
		} else keep.add(r.khour);
	}
	return keep;
}
/** the sweep has not finished within 10 minutes: `start` and `say` refuse `full` (§6.2 "If we cannot delete, we stop collecting") */
export const sweepStale = (store: PlaceStore, now: number) => now - store.sweptAt > store.caps.sweepStaleMs;
/**
 * Reserves an upload (the caller checked every gate, the declared fields and the caps): one per account (a new one
 * replaces the old), at most 100 server-wide, 120 s. `full` when the sweep is stale, the server holds 100 already, or the
 * hourly key slot the note would use still holds an older hour.
 */
export function reserveUpload(store: PlaceStore, r: Omit<Reservation, 'uploadId' | 'khour' | 'expiresAt' | 'done'>, now: number): Reservation | 'full' {
	if (sweepStale(store, now)) return 'full';
	pruneReservations(store, now);
	const old = store.uploadOf.get(r.userId);
	if (old) {
		store.uploads.delete(old);
		store.uploadOf.delete(r.userId);
	}
	if (store.uploads.size >= store.caps.uploadsMax) return 'full';
	const khour = khourOf(now + store.caps.keepMs);
	if (!store.kek.ready(khour)) return 'full';
	const res: Reservation = { ...r, uploadId: newUploadId(), khour, expiresAt: now + store.caps.uploadTtlMs };
	store.uploads.set(res.uploadId, res);
	store.uploadOf.set(r.userId, res.uploadId);
	return res;
}
/** this account's live reservation by id, else null */
export function reservationFor(store: PlaceStore, uploadId: string, userId: number, now: number): Reservation | null {
	const r = store.uploads.get(uploadId);
	if (!r || r.userId !== userId || r.expiresAt <= now) return null;
	return r;
}
/** bytes held by reservations not yet stored (the global cap counts them, §5.4 step 5) */
export function reservedBytes(store: PlaceStore, now: number): number {
	let n = 0;
	for (const r of store.uploads.values()) if (!r.done && r.expiresAt > now) n += r.bytes;
	return n;
}

// ---------------------------------------------------------------- storing and opening a note

/**
 * Encrypts and stores a note whose bytes passed the sniff (§5.4 step 6): the key from the hourly slot of the hour it
 * expires in, AES-256-GCM, `<file>.part` then rename, then one place-store transaction for pc_messages (kind voice,
 * expires_at = now + 24 h) and pc_voice. If the rows fail, the file is unlinked. Nothing is written to japa.db.
 * `full` when the hourly slot still holds an older hour.
 */
export function storeNote(
	store: PlaceStore,
	n: { channel: string; userId: number; handle: string; caption: string; format: VoiceFormat; durationMs: number; peaks: number[] },
	bytes: Uint8Array,
	now: number
): { message: MessageRow; voice: VoiceRow } | 'full' {
	const expiresAt = now + store.caps.keepMs;
	const khour = khourOf(expiresAt);
	const hourKey = store.kek.ensure(khour);
	if (!hourKey) return 'full';
	const file = newFileName();
	const noteId = newNoteId();
	const key = noteKey(hourKey, file);
	let sealed: { ct: Buffer; iv: Buffer; tag: Buffer };
	try {
		sealed = seal(bytes, key);
	} finally {
		key.fill(0);
	}
	const path = notePath(store.dir, file);
	writeFileAtomic(path, sealed.ct);
	let messageId = 0;
	try {
		store.db.transaction(() => {
			messageId = Number(
				st(store, "INSERT INTO pc_messages (channel, user_id, handle, kind, body, norm, at, expires_at, state) VALUES (?, ?, ?, 'voice', ?, ?, ?, ?, 0)").run(n.channel, n.userId, n.handle, n.caption, foldText(n.caption), now, expiresAt)
					.lastInsertRowid
			);
			st(store, 'INSERT INTO pc_voice (message_id, note_id, file, format, bytes, duration_ms, peaks, khour, iv, tag) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
				messageId,
				noteId,
				file,
				n.format,
				bytes.length,
				n.durationMs,
				Buffer.from(Uint8Array.from(n.peaks)),
				khour,
				sealed.iv,
				sealed.tag
			);
		})();
	} catch (e) {
		shred(path);
		throw e;
	}
	store.liveBytes += bytes.length;
	const message = getMessage(store, messageId)!;
	const voice = getVoiceByNote(store, noteId)!;
	return { message, voice };
}

/**
 * A live note's plaintext for playing (§5.5): the row exists, `expires_at > now` (checked here, so a late sweep never
 * serves an expired note), state shown, the hourly slot still holds its hour, the tag verifies. Null otherwise. The
 * caller has already checked who may hear it.
 */
export async function openNote(store: PlaceStore, noteId: string, now: number): Promise<{ voice: VoiceRow; message: MessageRow; plain: Buffer } | null> {
	if (!NOTE_ID_RE.test(noteId)) return null;
	const v = getVoiceByNote(store, noteId);
	if (!v || v.msg.expiresAt <= now || v.msg.state !== 0) return null;
	return openVoiceRow(store, v, v.msg);
}
/** decrypts a voice row's file (no state or expiry check: M's held-copy step uses this on a live note it just checked) */
export async function openVoiceRow(store: PlaceStore, v: VoiceRow, message: MessageRow): Promise<{ voice: VoiceRow; message: MessageRow; plain: Buffer } | null> {
	const hourKey = store.kek.key(v.khour);
	if (!hourKey) return null;
	let ct: Buffer;
	try {
		ct = await readFile(notePath(store.dir, v.file));
	} catch {
		return null;
	}
	const key = noteKey(hourKey, v.file);
	try {
		const plain = unseal(ct, key, v.iv, v.tag);
		if (!plain) {
			console.warn('[placechat] a note failed its tag check');
			return null;
		}
		return { voice: v, message, plain };
	} finally {
		key.fill(0);
	}
}
