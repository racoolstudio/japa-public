/**
 * The hourly keys (docs/PLACE-CHAT-SPEC.md §6.2). PURE LAYER (§5.7): node:fs and node:crypto only.
 *
 * `data/placechat/kek` holds 26 slots of 48 bytes (1,248 bytes): an 8-byte hour number (0 = empty), a 32-byte key, 8 zero
 * bytes. A note expiring in hour H = floor(expires_at / 1 h) uses slot H mod 26, and its own key is HKDF(slot key, file
 * name), computed when needed and dropped: no note key is ever stored anywhere. The first note of hour H fills that slot;
 * once hour H has fully passed (and no upload reservation still holds it) the sweep overwrites the slot with zeros, in
 * place, with fdatasync: from then on every note of that hour is unreadable wherever its ciphertext still lies. The file is
 * opened r+ and never truncated, renamed or replaced, so the old bytes are overwritten where they lie (ext4).
 */
import { closeSync, existsSync, fdatasyncSync, fstatSync, openSync, readSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { PLACE_CHAT } from '../../sim/placeChat.ts';
import { hourPassed, kekSlot } from '../../game/placeChat.ts';

export const KEK_SLOT_BYTES = 48;
export const KEK_BYTES = PLACE_CHAT.kekSlots * KEK_SLOT_BYTES; // 1,248

export interface Kek {
	path: string;
	/** the key of hour H if its slot holds H now, else null (a wiped or reused slot: the note is gone for good) */
	key(hour: number): Buffer | null;
	/**
	 * The key of hour H, filling its slot with H and 32 fresh random bytes if the slot is empty. Null when the slot still
	 * holds an older hour (the sweep has been failing): the caller refuses `full` rather than overwrite a live key (§6.2).
	 */
	ensure(hour: number): Buffer | null;
	/** would `ensure(hour)` succeed without overwriting another hour (start's check, §6.2) */
	ready(hour: number): boolean;
	/** zero every slot whose hour has fully passed and is not in `keep`; returns how many were wiped */
	wipe(now: number, keep: ReadonlySet<number>): number;
	/** the hour number of each slot (0 = empty): for /api/dev/place-files, never the key bytes */
	hours(): number[];
	close(): void;
}

/**
 * Opens dir/kek. A missing file, or one of the wrong size (both mean every live note is unreadable), is replaced by a
 * fresh all-zero file (a wrong-size file is first overwritten with zeros, then unlinked) and `fresh` is true: the boot
 * sweep then deletes every live note (§6.2, §14).
 */
export function openKek(dir: string): { kek: Kek; fresh: boolean } {
	const path = join(dir, 'kek');
	let fresh = false;
	let fd: number;
	if (existsSync(path)) {
		fd = openSync(path, 'r+');
		if (fstatSync(fd).size !== KEK_BYTES) {
			const size = fstatSync(fd).size;
			const zero = Buffer.alloc(Math.min(size, 1 << 20));
			for (let off = 0; off < size; off += zero.length) writeSync(fd, zero, 0, Math.min(zero.length, size - off), off);
			fdatasyncSync(fd);
			closeSync(fd);
			unlinkSync(path);
			fd = createFresh(path);
			fresh = true;
		}
	} else {
		fd = createFresh(path);
		fresh = true;
	}
	const hours: number[] = [];
	const keys: (Buffer | null)[] = [];
	const all = Buffer.alloc(KEK_BYTES);
	readSync(fd, all, 0, KEK_BYTES, 0);
	for (let i = 0; i < PLACE_CHAT.kekSlots; i++) {
		const off = i * KEK_SLOT_BYTES;
		const h = Number(all.readBigUInt64LE(off));
		hours.push(h);
		keys.push(h ? Buffer.from(all.subarray(off + 8, off + 40)) : null);
	}
	all.fill(0);
	let open = true;
	const writeSlot = (slot: number, bytes: Buffer) => {
		writeSync(fd, bytes, 0, KEK_SLOT_BYTES, slot * KEK_SLOT_BYTES);
		fdatasyncSync(fd);
	};
	const kek: Kek = {
		path,
		key(hour) {
			const s = kekSlot(hour);
			return open && hours[s] === hour && keys[s] ? keys[s] : null;
		},
		ready(hour) {
			const s = kekSlot(hour);
			return open && (hours[s] === 0 || hours[s] === hour);
		},
		ensure(hour) {
			if (!open || !Number.isSafeInteger(hour) || hour <= 0) return null;
			const s = kekSlot(hour);
			if (hours[s] === hour && keys[s]) return keys[s];
			if (hours[s] !== 0) return null;
			const slot = Buffer.alloc(KEK_SLOT_BYTES);
			slot.writeBigUInt64LE(BigInt(hour), 0);
			const key = randomBytes(32);
			key.copy(slot, 8);
			writeSlot(s, slot);
			slot.fill(0);
			hours[s] = hour;
			keys[s] = key;
			return key;
		},
		wipe(now, keep) {
			if (!open) return 0;
			let n = 0;
			for (let s = 0; s < hours.length; s++) {
				const h = hours[s];
				if (!h || !hourPassed(h, now) || keep.has(h)) continue;
				writeSlot(s, Buffer.alloc(KEK_SLOT_BYTES));
				keys[s]?.fill(0);
				keys[s] = null;
				hours[s] = 0;
				n++;
			}
			return n;
		},
		hours: () => hours.slice(),
		close() {
			if (!open) return;
			open = false;
			for (const k of keys) k?.fill(0);
			try {
				closeSync(fd);
			} catch {
				// already closed
			}
		}
	};
	return { kek, fresh };
}

function createFresh(path: string): number {
	const fd = openSync(path, 'wx+', 0o600);
	writeSync(fd, Buffer.alloc(KEK_BYTES), 0, KEK_BYTES, 0);
	fdatasyncSync(fd);
	return fd;
}
