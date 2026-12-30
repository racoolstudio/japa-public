/**
 * Writes the measured length into a WebM recording's Segment Info (PLACE-CHAT-SPEC §4.2.5). Client only, no package.
 *
 * Chrome's MediaRecorder WebM (recorded with a timeslice) has no Duration element, so players show "Infinity" and cannot
 * seek. Before upload the client adds `Duration` (0x4489, an 8-byte float in TimecodeScale units) to `Info`
 * (0x1549A966). Written from the EBML spec (RFC 8794) and the Matroska element table.
 *
 * Safe by refusal: anything unexpected returns null and the note is sent as recorded (the bubble then plays from the
 * start and says seeking is not available, §14). It never patches a file with a SeekHead or Cues, whose byte offsets the
 * insertion would move, nor one whose Segment or Info has a size it cannot rewrite. The server never trusts this value
 * (it measures the packets, §5.4).
 */

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const SEEKHEAD = 0x114d9b74;
const CUES = 0x1c53bb6b;
const CLUSTER = 0x1f43b675;
const DURATION = 0x4489;
const TIMECODE_SCALE = 0x2ad7b1;

interface Vint {
	/** the value (marker bit kept for ids, removed for sizes) */
	v: number;
	len: number;
	/** a size of all ones: "unknown" (live recordings use it for the Segment and Clusters) */
	unknown: boolean;
}

function vint(b: Uint8Array, o: number, isId: boolean): Vint | null {
	if (o >= b.length) return null;
	const first = b[o];
	if (!first) return null;
	const len = Math.clz32(first) - 23;
	if (len < 1 || len > 8 || o + len > b.length) return null;
	const mask = 0xff >> len;
	let v = isId ? first : first & mask;
	let ones = (first & mask) === mask;
	for (let i = 1; i < len; i++) {
		v = v * 256 + b[o + i];
		if (b[o + i] !== 0xff) ones = false;
	}
	return { v, len, unknown: !isId && ones };
}

/** a size in exactly `len` bytes, or null when it does not fit (all ones is reserved for "unknown") */
function sizeBytes(value: number, len: number): Uint8Array | null {
	if (len < 1 || len > 8 || value >= 2 ** (7 * len) - 1) return null;
	const out = new Uint8Array(len);
	let v = value;
	for (let i = len - 1; i >= 0; i--) {
		out[i] = v % 256;
		v = Math.floor(v / 256);
	}
	out[0] |= 0x80 >> (len - 1);
	return out;
}

function readUint(b: Uint8Array, o: number, n: number): number {
	let v = 0;
	for (let i = 0; i < n; i++) v = v * 256 + b[o + i];
	return v;
}

function readFloat(b: Uint8Array, o: number, n: number): number {
	const dv = new DataView(b.buffer, b.byteOffset + o, n);
	return n === 4 ? dv.getFloat32(0) : n === 8 ? dv.getFloat64(0) : NaN;
}

interface El {
	id: number;
	start: number;
	sizeAt: number;
	size: Vint;
	data: number;
	end: number;
}

function element(b: Uint8Array, o: number, limit: number): El | null {
	const id = vint(b, o, true);
	if (!id) return null;
	const size = vint(b, o + id.len, false);
	if (!size) return null;
	const data = o + id.len + size.len;
	const end = size.unknown ? limit : data + size.v;
	if (end > limit) return null;
	return { id: id.v, start: o, sizeAt: o + id.len, size, data, end };
}

/**
 * The recording with `Duration` written into `Info`, or null when it cannot be done safely (the caller sends the
 * original). An existing Duration that is positive and finite is left alone (the original comes back unchanged).
 */
export function patchWebmDuration(bytes: Uint8Array, durationMs: number): Uint8Array | null {
	if (!(durationMs > 0) || !Number.isFinite(durationMs)) return null;
	const b = bytes;
	const head = element(b, 0, b.length);
	if (!head || head.id !== EBML || head.size.unknown) return null;
	const seg = element(b, head.end, b.length);
	if (!seg || seg.id !== SEGMENT) return null;
	const segEnd = seg.size.unknown ? b.length : seg.end;

	// the top-level children up to the first Cluster: Info must come before any Cluster, and no SeekHead or Cues anywhere
	let info: El | null = null;
	let o = seg.data;
	let guard = 0;
	while (o < segEnd && guard++ < 64) {
		const el = element(b, o, segEnd);
		if (!el) return null;
		if (el.id === SEEKHEAD || el.id === CUES) return null;
		if (el.id === INFO) {
			if (el.size.unknown || info) return null;
			info = el;
		}
		if (el.id === CLUSTER) {
			// a sized Segment may hold Cues after the clusters: only a Segment we can walk to its end is patched
			if (!seg.size.unknown) {
				let p = o;
				let n = 0;
				while (p < segEnd && n++ < 20_000) {
					const c = element(b, p, segEnd);
					if (!c || c.size.unknown) return null;
					if (c.id === CUES || c.id === SEEKHEAD) return null;
					p = c.end;
				}
				if (p !== segEnd) return null;
			}
			break;
		}
		if (el.size.unknown) return null;
		o = el.end;
	}
	if (!info) return null;

	// inside Info: the scale (default 1,000,000 ns, so Duration counts milliseconds) and any Duration already there
	let scale = 1_000_000;
	let dur: El | null = null;
	for (let p = info.data, n = 0; p < info.end && n < 64; n++) {
		const el = element(b, p, info.end);
		if (!el || el.size.unknown) return null;
		if (el.id === TIMECODE_SCALE && el.size.v >= 1 && el.size.v <= 8) scale = readUint(b, el.data, el.size.v) || 1_000_000;
		if (el.id === DURATION) dur = el;
		p = el.end;
	}
	const value = (durationMs * 1_000_000) / scale;

	if (dur) {
		const n = dur.size.v;
		if (n !== 4 && n !== 8) return null;
		const had = readFloat(b, dur.data, n);
		if (Number.isFinite(had) && had > 0) return b;
		// a zero or broken Duration: overwritten in place, same size
		const out = b.slice();
		const dv = new DataView(out.buffer, out.byteOffset + dur.data, n);
		if (n === 4) dv.setFloat32(0, value);
		else dv.setFloat64(0, value);
		return out;
	}

	// a new Duration element: id 44 89, size 0x88 (8), the float
	const add = new Uint8Array(11);
	add[0] = 0x44;
	add[1] = 0x89;
	add[2] = 0x88;
	new DataView(add.buffer).setFloat64(3, value);
	const infoSize = sizeBytes(info.size.v + add.length, info.size.len) ?? sizeBytes(info.size.v + add.length, 8);
	if (!infoSize) return null;
	const grow = add.length + (infoSize.length - info.size.len);
	let segSize: Uint8Array | null = null;
	if (!seg.size.unknown) {
		segSize = sizeBytes(seg.size.v + grow, seg.size.len);
		if (!segSize) return null;
	}

	const parts: Uint8Array[] = [];
	// up to the Segment's size: as is; then the Segment's size (rewritten when it is known)
	parts.push(b.subarray(0, seg.sizeAt));
	parts.push(segSize ?? b.subarray(seg.sizeAt, seg.data));
	// up to Info's size, Info's new size, its data, the Duration, then the rest of the file as is
	parts.push(b.subarray(seg.data, info.sizeAt));
	parts.push(infoSize);
	parts.push(b.subarray(info.data, info.end));
	parts.push(add);
	parts.push(b.subarray(info.end));
	const total = parts.reduce((s, p) => s + p.length, 0);
	const out = new Uint8Array(total);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

/** reads the Duration back (ms), or null: for the voice lab and the tests */
export function webmDurationMs(b: Uint8Array): number | null {
	const head = element(b, 0, b.length);
	if (!head || head.id !== EBML) return null;
	const seg = element(b, head.end, b.length);
	if (!seg || seg.id !== SEGMENT) return null;
	const segEnd = seg.size.unknown ? b.length : seg.end;
	for (let o = seg.data, n = 0; o < segEnd && n < 64; n++) {
		const el = element(b, o, segEnd);
		if (!el) return null;
		if (el.id === INFO) {
			let scale = 1_000_000;
			let d: number | null = null;
			for (let p = el.data, k = 0; p < el.end && k < 64; k++) {
				const c = element(b, p, el.end);
				if (!c) return null;
				if (c.id === TIMECODE_SCALE && c.size.v >= 1 && c.size.v <= 8) scale = readUint(b, c.data, c.size.v) || 1_000_000;
				if (c.id === DURATION) d = readFloat(b, c.data, c.size.v);
				p = c.end;
			}
			return d !== null && Number.isFinite(d) ? (d * scale) / 1_000_000 : null;
		}
		if (el.id === CLUSTER || el.size.unknown) return null;
		o = el.end;
	}
	return null;
}

/** The blob with its Duration written, or the blob as it was (the patch is a bonus, never a reason not to send). */
export async function withWebmDuration(blob: Blob, durationMs: number): Promise<{ blob: Blob; patched: boolean }> {
	try {
		const bytes = new Uint8Array(await blob.arrayBuffer());
		const out = patchWebmDuration(bytes, durationMs);
		if (!out) return { blob, patched: false };
		if (out === bytes) return { blob, patched: true };
		return { blob: new Blob([out as Uint8Array<ArrayBuffer>], { type: blob.type }), patched: true };
	} catch {
		return { blob, patched: false };
	}
}
