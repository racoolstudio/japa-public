/**
 * The voice-note walker (docs/PLACE-CHAT-SPEC.md §4.1, §5.4 step 5, Revisions 2): identifies a note by its bytes, never by
 * the client's word, measures its length without decoding audio, and refuses a file that carries anything but plain
 * speech audio of the allowed shape. PURE LAYER (§5.7), and stricter: Uint8Array and DataView only (no Buffer, no node:
 * import, no imports at run time), so the admin voice lab runs this same file in a phone's browser (§12.10). It lives
 * outside /server/ because SvelteKit refuses any client import from a /server/ folder; the server imports it through
 * src/lib/server/placechat/sniff.ts, which re-exports it unchanged.
 *
 * Hardened port of .qa/vn/proto/sniff.mjs:
 * - every read range-checked; every loop bounded (at most 20,000 elements, boxes, pages, samples or chunks); nesting at
 *   most 8 deep (refused past that, never a stack overflow); any exception at all means refused;
 * - the length is the LONGEST the walker can measure (Opus packets' own TOC lengths, Ogg granules, MP4 sample tables and
 *   AAC frame counts), so a file cannot claim to be shorter than it plays; WebM block timestamps and MP4 edit lists and
 *   header durations are checked against it;
 * - almost nothing but audio: the bytes that are neither audio nor parsed structure must stay under 16 KiB, and the whole
 *   file under 2,048 + measured ms × 9 bytes (the rate ceiling); no attachments, chapters, tags, cover art, uuid boxes,
 *   big OpusTags, big Void elements, foreign tracks, laced blocks, mdat bytes outside the samples, or trailing bytes.
 * Known residual risk (§5.4): junk dressed up as Opus or AAC frames passes, up to the rate ceiling.
 */
import type { VoiceFormat } from '../sim/placeChat.ts';

/** what the walker measured */
export interface Sniffed {
	format: VoiceFormat;
	codec: 'opus' | 'aac';
	channels: number;
	rate: number;
	/** the longest length the walker can measure (so a file cannot claim to be shorter than it plays) */
	durationMs: number;
	/** audio and parsed structure bytes (§5.4) */
	audioBytes: number;
	/** everything else: at most `overheadMax` (16,384) */
	otherBytes: number;
}
/** a refusal: `reason` is a short code for the log and the tests (never bytes) */
export class SniffError extends Error {
	readonly reason: string;
	constructor(reason: string) {
		super(reason);
		this.name = 'SniffError';
		this.reason = reason;
	}
}
/** the limits the walker applies (PLACE_CHAT's values by default; the scripts may pass their own) */
export interface SniffLimits {
	overheadMax: number;
	nestMax: number;
	rateSlackBytes: number;
	rateBytesPerMs: number;
	mp4BytesPerMs: number;
	/** the most elements, boxes, pages, packets, samples or chunks any one loop may visit */
	maxElements: number;
}
/** PLACE_CHAT's numbers, repeated here as plain values so this file has no run-time import (the voice lab loads it alone) */
export const SNIFF_LIMITS: SniffLimits = { overheadMax: 16_384, nestMax: 8, rateSlackBytes: 2_048, rateBytesPerMs: 9, mp4BytesPerMs: 9, maxElements: 20_000 };

const bad = (why: string): never => {
	throw new SniffError(why);
};

/**
 * Identifies and measures `b`; throws SniffError for anything that is not plain speech audio of the allowed shape.
 * Any other exception inside the walker is turned into a SniffError('crash') so a caller never sees anything else.
 */
export function sniff(b: Uint8Array, limits: Partial<SniffLimits> = {}): Sniffed {
	const L: SniffLimits = { ...SNIFF_LIMITS, ...limits };
	try {
		if (!(b instanceof Uint8Array)) bad('notBytes');
		if (b.length < 32) bad('tooSmall');
		const r = new Reader(b, L);
		let out: Sniffed;
		if (r.u32(0) === 0x1a45dfa3) out = parseWebm(r);
		else if (r.ascii(0, 4) === 'OggS') out = parseOgg(r);
		else if (r.ascii(4, 4) === 'ftyp') out = parseMp4(r);
		else return bad('unknownFormat');
		if (!(out.durationMs > 0) || !Number.isFinite(out.durationMs)) bad('noAudio');
		if (out.otherBytes > L.overheadMax) bad('overhead');
		const perMs = out.format === 'mp4' ? L.mp4BytesPerMs : L.rateBytesPerMs;
		if (b.length > L.rateSlackBytes + out.durationMs * perMs) bad('rate');
		return out;
	} catch (e) {
		if (e instanceof SniffError) throw e;
		throw new SniffError('crash');
	}
}

// ---------------------------------------------------------------- bounded, range-checked reads

class Reader {
	readonly b: Uint8Array;
	readonly v: DataView;
	readonly L: SniffLimits;
	/** elements, boxes, pages, packets visited so far (all kinds together) */
	visits = 0;
	constructor(b: Uint8Array, L: SniffLimits) {
		this.b = b;
		this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
		this.L = L;
	}
	get length() {
		return this.b.length;
	}
	need(o: number, n: number) {
		if (!Number.isSafeInteger(o) || !Number.isSafeInteger(n) || o < 0 || n < 0 || o + n > this.b.length) bad('truncated');
	}
	visit() {
		if (++this.visits > this.L.maxElements * 2) bad('tooMany');
	}
	u8(o: number) {
		this.need(o, 1);
		return this.b[o];
	}
	u16(o: number) {
		this.need(o, 2);
		return this.v.getUint16(o, false);
	}
	u16le(o: number) {
		this.need(o, 2);
		return this.v.getUint16(o, true);
	}
	i16(o: number) {
		this.need(o, 2);
		return this.v.getInt16(o, false);
	}
	u32(o: number) {
		this.need(o, 4);
		return this.v.getUint32(o, false);
	}
	u32le(o: number) {
		this.need(o, 4);
		return this.v.getUint32(o, true);
	}
	i32(o: number) {
		this.need(o, 4);
		return this.v.getInt32(o, false);
	}
	/** an unsigned 64-bit big-endian number; refused past 2^53 */
	u64(o: number) {
		const hi = this.u32(o);
		const lo = this.u32(o + 4);
		if (hi >= 0x200000) bad('size');
		return hi * 0x100000000 + lo;
	}
	/** a signed 64-bit little-endian number (Ogg granule); -1 stays -1, anything past 2^53 is refused */
	i64le(o: number) {
		const lo = this.u32le(o);
		const hi = this.v.getInt32(o + 4, true);
		if (hi === -1 && lo === 0xffffffff) return -1;
		if (hi < 0 || hi >= 0x200000) bad('granule');
		return hi * 0x100000000 + lo;
	}
	f32(o: number) {
		this.need(o, 4);
		return this.v.getFloat32(o, false);
	}
	f64(o: number) {
		this.need(o, 8);
		return this.v.getFloat64(o, false);
	}
	ascii(o: number, n: number) {
		this.need(o, n);
		let s = '';
		for (let i = 0; i < n; i++) s += String.fromCharCode(this.b[o + i]);
		return s;
	}
	/** an unsigned big-endian integer of 1 to 8 bytes (an EBML uint) */
	uint(o: number, n: number) {
		if (n < 0 || n > 8) bad('uint');
		this.need(o, n);
		let v = 0;
		for (let i = 0; i < n; i++) v = v * 256 + this.b[o + i];
		if (!Number.isSafeInteger(v)) bad('size');
		return v;
	}
}

// ---------------------------------------------------------------- Opus packet length from its TOC byte (RFC 6716 §3.1)

const OPUS_FRAME_US = (cfg: number) => (cfg < 12 ? [10000, 20000, 40000, 60000][cfg & 3] : cfg < 16 ? [10000, 20000][cfg & 1] : [2500, 5000, 10000, 20000][cfg & 3]);
/** the length of one Opus packet in µs, from bytes [start, end) */
function opusPacketUs(r: Reader, start: number, end: number): number {
	if (end <= start) bad('opusEmpty');
	const toc = r.u8(start);
	const code = toc & 3;
	let n: number;
	if (code === 0) n = 1;
	else if (code === 1 || code === 2) n = 2;
	else {
		if (end - start < 2) bad('opusCount');
		n = r.u8(start + 1) & 0x3f;
	}
	if (n < 1 || n > 48) bad('opusCount');
	const us = OPUS_FRAME_US(toc >> 3) * n;
	if (us > 120_000) bad('opusLong');
	return us;
}

// ---------------------------------------------------------------- WebM (EBML, Matroska subset)

const E = {
	EBML: 0x1a45dfa3,
	DocType: 0x4282,
	Segment: 0x18538067,
	SeekHead: 0x114d9b74,
	Info: 0x1549a966,
	TimecodeScale: 0x2ad7b1,
	Tracks: 0x1654ae6b,
	TrackEntry: 0xae,
	TrackNumber: 0xd7,
	TrackType: 0x83,
	CodecID: 0x86,
	Audio: 0xe1,
	Video: 0xe0,
	Rate: 0xb5,
	Channels: 0x9f,
	Cluster: 0x1f43b675,
	Timecode: 0xe7,
	SimpleBlock: 0xa3,
	BlockGroup: 0xa0,
	Block: 0xa1,
	Cues: 0x1c53bb6b,
	Chapters: 0x1043a770,
	Attachments: 0x1941a469,
	Tags: 0x1254c367,
	Void: 0xec,
	ContentEncodings: 0x6d80
} as const;
/** what may end an unknown-size Cluster: the next element of the Segment's own level */
const SEGMENT_LEVEL = new Set<number>([E.SeekHead, E.Info, E.Tracks, E.Cluster, E.Cues, E.Chapters, E.Attachments, E.Tags]);
/** master elements the walker descends into (wherever they appear: nesting is bounded by depth, not by position) */
const MASTERS = new Set<number>([E.Segment, E.SeekHead, E.Info, E.Tracks, E.TrackEntry, E.Audio, E.Cluster, E.BlockGroup, E.Cues]);
const VOID_MAX = 256;

interface Vint {
	v: number;
	len: number;
	unknown: boolean;
}
/** an EBML variable-length integer at o: the ID (keepMarker) or a size; `unknown` when every value bit is 1 */
function vint(r: Reader, o: number, keepMarker: boolean): Vint {
	const first = r.u8(o);
	if (!first) bad('vint');
	const len = Math.clz32(first) - 23;
	if (len < 1 || len > 8) bad('vint');
	if (keepMarker && len > 4) bad('ebmlId');
	r.need(o, len);
	const mask = 0xff >> len;
	let v = keepMarker ? first : first & mask;
	let ones = (first & mask) === mask;
	for (let i = 1; i < len; i++) {
		const x = r.b[o + i];
		v = v * 256 + x;
		if (x !== 0xff) ones = false;
	}
	// an unknown size (every value bit 1) is a flag, not a number
	if (!keepMarker && ones) return { v: 0, len, unknown: true };
	if (!Number.isSafeInteger(v)) bad('size');
	return { v, len, unknown: false };
}

interface WebmTrack {
	number?: number;
	type?: number;
	codec?: string;
	video?: boolean;
	channels?: number;
	rate?: number;
	encoded?: boolean;
}

function parseWebm(r: Reader): Sniffed {
	const L = r.L;
	// the EBML header: DocType must be "webm"
	const head = vint(r, 0, true);
	const hs = vint(r, head.len, false);
	if (hs.unknown || hs.v > 256) bad('ebmlHeader');
	const hStart = head.len + hs.len;
	const hEnd = hStart + hs.v;
	r.need(hStart, hs.v);
	let doc = '';
	for (let p = hStart, n = 0; p < hEnd; n++) {
		if (n > 32) bad('ebmlHeader');
		const id = vint(r, p, true);
		const sz = vint(r, p + id.len, false);
		if (sz.unknown) bad('unknownSize');
		const d = p + id.len + sz.len;
		if (d + sz.v > hEnd) bad('truncated');
		if (id.v === E.DocType) {
			if (sz.v > 16) bad('doctype');
			doc = r.ascii(d, sz.v).replace(/\0+$/, '');
		}
		p = d + sz.v;
	}
	if (doc !== 'webm') bad('doctype');
	// the Segment follows at once; a sized Segment must end exactly at the end of the file
	const seg = vint(r, hEnd, true);
	if (seg.v !== E.Segment) bad('noSegment');
	const ss = vint(r, hEnd + seg.len, false);
	const segStart = hEnd + seg.len + ss.len;
	let segEnd: number;
	if (ss.unknown) segEnd = r.length;
	else {
		segEnd = segStart + ss.v;
		if (segEnd > r.length) bad('truncated');
		if (segEnd < r.length) bad('trailing');
	}

	const tracks: WebmTrack[] = [];
	let timecodeScale = 1_000_000;
	let us = 0;
	let blocks = 0;
	let audioBytes = 0;
	let maxBlockMs = 0;
	let clusterTc = 0;
	let elements = 0;
	const blockTracks: number[] = [];

	const onBlock = (start: number, dataStart: number, end: number) => {
		const tn = vint(r, dataStart, false);
		if (tn.unknown) bad('trackNumber');
		const rel = r.i16(dataStart + tn.len);
		const flags = r.u8(dataStart + tn.len + 2);
		if ((flags & 0x06) !== 0) bad('laced');
		const payload = dataStart + tn.len + 3;
		us += opusPacketUs(r, payload, end);
		blockTracks.push(tn.v);
		if (blockTracks.length > L.maxElements) bad('tooMany');
		const ms = ((clusterTc + rel) * timecodeScale) / 1e6;
		if (ms > maxBlockMs) maxBlockMs = ms;
		blocks++;
		audioBytes += end - start;
	};

	/** walks [start, end) at `depth`; returns where it stopped (an unknown-size Cluster stops at the next segment-level id) */
	const walk = (start: number, end: number, depth: number, parent: number, stopAtSegmentLevel: boolean): number => {
		if (depth > L.nestMax) bad('nesting');
		let p = start;
		while (p < end) {
			if (++elements > L.maxElements) bad('tooMany');
			r.visit();
			if (end - p < 2) bad('trailing');
			const id = vint(r, p, true);
			if (stopAtSegmentLevel && SEGMENT_LEVEL.has(id.v)) return p;
			const sz = vint(r, p + id.len, false);
			const d = p + id.len + sz.len;
			if (sz.unknown && id.v !== E.Cluster) bad('unknownSize');
			const e = sz.unknown ? end : d + sz.v;
			if (e > end || e > r.length) bad('truncated');
			switch (id.v) {
				case E.Attachments:
					bad('attachment');
					break;
				case E.Chapters:
					bad('chapters');
					break;
				case E.Tags:
					bad('tags');
					break;
				case E.Void:
					if (sz.v > VOID_MAX) bad('void');
					break;
				case E.Video:
					if (parent === E.TrackEntry && tracks.length) tracks[tracks.length - 1].video = true;
					else bad('video');
					break;
				case E.ContentEncodings:
					if (parent === E.TrackEntry && tracks.length) tracks[tracks.length - 1].encoded = true;
					break;
				case E.TimecodeScale:
					if (parent === E.Info) {
						timecodeScale = r.uint(d, sz.v);
						if (timecodeScale < 1 || timecodeScale > 1e9) bad('timecodeScale');
					}
					break;
				case E.TrackNumber:
					if (parent === E.TrackEntry && tracks.length) tracks[tracks.length - 1].number = r.uint(d, sz.v);
					break;
				case E.TrackType:
					if (parent === E.TrackEntry && tracks.length) tracks[tracks.length - 1].type = r.uint(d, sz.v);
					break;
				case E.CodecID:
					if (parent === E.TrackEntry && tracks.length) {
						if (sz.v > 32) bad('codec');
						tracks[tracks.length - 1].codec = r.ascii(d, sz.v).replace(/\0+$/, '');
					}
					break;
				case E.Channels:
					if (parent === E.Audio && tracks.length) tracks[tracks.length - 1].channels = r.uint(d, sz.v);
					break;
				case E.Rate:
					if (parent === E.Audio && tracks.length) tracks[tracks.length - 1].rate = sz.v === 4 ? r.f32(d) : sz.v === 8 ? r.f64(d) : bad('rate');
					break;
				case E.Timecode:
					if (parent === E.Cluster) clusterTc = r.uint(d, sz.v);
					break;
				case E.SimpleBlock:
					if (parent !== E.Cluster) bad('blockPlace');
					onBlock(p, d, e);
					break;
				case E.Block:
					if (parent !== E.BlockGroup) bad('blockPlace');
					onBlock(p, d, e);
					break;
				default:
					if (MASTERS.has(id.v)) {
						if (id.v === E.Segment) bad('segmentTwice');
						if (id.v === E.TrackEntry) {
							if (parent !== E.Tracks) bad('trackPlace');
							tracks.push({});
							if (tracks.length > 1) bad('tracks');
						}
						if (id.v === E.Cluster && parent !== E.Segment) bad('clusterPlace');
						if (id.v === E.Cluster) clusterTc = 0;
						const stop = walk(d, e, depth + 1, id.v, sz.unknown && id.v === E.Cluster);
						if (sz.unknown) {
							p = stop;
							continue;
						}
					}
			}
			p = e;
		}
		return end;
	};
	walk(segStart, segEnd, 1, E.Segment, false);

	if (tracks.length !== 1) bad('tracks');
	const t = tracks[0];
	if (t.type !== 2 || t.video) bad('notAudio');
	if (t.codec !== 'A_OPUS') bad('codec');
	if (t.encoded) bad('encoded');
	if (!(t.channels !== undefined && t.channels >= 1 && t.channels <= 2)) bad('channels');
	if (t.number === undefined || t.number < 1) bad('trackNumber');
	if (!blocks) bad('noAudio');
	for (const n of blockTracks) if (n !== t.number) bad('foreignTrack');
	const durationMs = Math.round(us / 1000);
	// sparse timestamps would let a "60 s" note play for minutes: the last block may start at most 2 s past the measured length
	if (maxBlockMs > durationMs + 2000) bad('timestamps');
	return { format: 'webm', codec: 'opus', channels: t.channels ?? 1, rate: Math.round(t.rate ?? 48000), durationMs, audioBytes, otherBytes: r.length - audioBytes };
}

// ---------------------------------------------------------------- Ogg Opus (RFC 7845)

const OPUS_TAGS_MAX = 4096;
/** one Opus audio packet is at most 48 frames of 1,275 bytes; anything longer is not Opus */
const OPUS_PACKET_MAX = 61_440;
function parseOgg(r: Reader): Sniffed {
	const L = r.L;
	let p = 0;
	let pages = 0;
	let serial: number | null = null;
	let lastGranule = -1;
	let preSkip = 0;
	let channels = 0;
	let tocUs = 0;
	/** completed packets so far: 1 = OpusHead, 2 = OpusTags, then audio */
	let packets = 0;
	/** the packet being assembled: its pieces' [start, end) ranges (a packet may span pages) */
	let pieces: [number, number][] = [];
	let pieceBytes = 0;
	let audioBytes = 0;
	while (p < r.length) {
		if (++pages > L.maxElements) bad('tooMany');
		r.visit();
		if (r.length - p < 27) bad('truncated');
		if (r.ascii(p, 4) !== 'OggS') bad('pageSync');
		if (r.u8(p + 4) !== 0) bad('oggVersion');
		const granule = r.i64le(p + 6);
		const s = r.u32le(p + 14);
		const nseg = r.u8(p + 26);
		r.need(p + 27, nseg);
		let len = 0;
		for (let i = 0; i < nseg; i++) len += r.b[p + 27 + i];
		const body = p + 27 + nseg;
		if (body + len > r.length) bad('truncated');
		if (serial === null) serial = s;
		else if (s !== serial) bad('streams');
		// audio bytes: every page that starts after the two header packets ended (§5.4)
		const audioPage = packets >= 2;
		let q = body;
		let endedHere = 0;
		for (let i = 0; i < nseg; i++) {
			const l = r.b[p + 27 + i];
			if (l) pieces.push([q, q + l]);
			pieceBytes += l;
			q += l;
			if (packets === 0 && pieceBytes > 255) bad('opusHead');
			if (packets === 1 && pieceBytes > OPUS_TAGS_MAX) bad('opusTags');
			if (pieceBytes > OPUS_PACKET_MAX || pieces.length > 512) bad('oggPacket');
			if (l === 255) continue;
			packets++;
			endedHere++;
			if (packets > L.maxElements) bad('tooMany');
			if (packets === 1) {
				// OpusHead: magic, version, channel count, pre-skip, mapping family 0 (mono or stereo)
				const head = joinPieces(r, pieces, pieceBytes, 64);
				if (head.length < 19 || asciiOf(head, 0, 8) !== 'OpusHead') bad('notOpus');
				channels = head[9];
				preSkip = head[10] | (head[11] << 8);
				if (head[18] !== 0) bad('channelMapping');
			} else if (packets === 2) {
				const tags = joinPieces(r, pieces, pieceBytes, 8);
				if (tags.length < 8 || asciiOf(tags, 0, 8) !== 'OpusTags') bad('notOpus');
			} else {
				if (!pieces.length) bad('opusEmpty');
				tocUs += opusPacketUsSpan(r, pieces, pieceBytes);
			}
			pieces = [];
			pieceBytes = 0;
		}
		if (granule >= 0) {
			if (!endedHere) bad('granule');
			if (granule < lastGranule) bad('granule');
			lastGranule = granule;
		} else if (endedHere && packets > 2) bad('granule');
		if (audioPage) audioBytes += 27 + nseg + len;
		p = body + len;
	}
	if (pieces.length || pieceBytes) bad('truncated');
	if (!(channels >= 1 && channels <= 2)) bad('channels');
	if (packets < 3) bad('noAudio');
	const samples = lastGranule - preSkip;
	if (!(samples > 0)) bad('noAudio');
	const durationMs = Math.max(Math.round(samples / 48), Math.round(tocUs / 1000));
	return { format: 'ogg', codec: 'opus', channels, rate: 48000, durationMs, audioBytes, otherBytes: r.length - audioBytes };
}
/** the first `max` bytes of a packet made of pieces */
function joinPieces(r: Reader, pieces: [number, number][], total: number, max: number): Uint8Array {
	const out = new Uint8Array(Math.min(total, max));
	let o = 0;
	for (const [a, b] of pieces) {
		for (let i = a; i < b && o < out.length; i++) out[o++] = r.b[i];
		if (o >= out.length) break;
	}
	return out;
}
function asciiOf(u: Uint8Array, o: number, n: number): string {
	let s = '';
	for (let i = o; i < o + n && i < u.length; i++) s += String.fromCharCode(u[i]);
	return s;
}
/** an Opus packet's length when the packet may span pieces: the TOC byte, and for code 3 the frame-count byte */
function opusPacketUsSpan(r: Reader, pieces: [number, number][], total: number): number {
	const head = joinPieces(r, pieces, total, 2);
	const tmp = new Reader(head, r.L);
	return opusPacketUs(tmp, 0, total >= 2 ? 2 : 1);
}

// ---------------------------------------------------------------- MP4 / ISO BMFF (AAC), plain or fragmented

/** boxes the walker descends into */
const MP4_CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'mvex', 'moof', 'traf', 'edts', 'dinf']);
/** boxes that may carry anything (metadata, cover art, padding): together at most 1 KiB */
const MP4_LOOSE = new Set(['udta', 'meta', 'uuid', 'free', 'skip']);
const MP4_LOOSE_MAX = 1024;
/** the top-level boxes a recording may have */
const MP4_TOP = new Set(['ftyp', 'styp', 'moov', 'moof', 'mdat', 'mfra', 'sidx', 'free', 'skip', 'udta', 'meta', 'uuid']);

interface Mp4State {
	traks: number;
	handler: string;
	codec: string;
	entries: number;
	channels: number;
	rate: number;
	mdhdScale: number;
	mdhdDur: number;
	mvhdScale: number;
	mvhdDur: number;
	tkhdDur: number;
	elst: { count: number; segDur: number } | null;
	sttsTicks: number;
	sttsSamples: number;
	stsz: number[] | null;
	stsc: { first: number; per: number }[] | null;
	chunks: number[] | null;
	trexSize: number;
	trexDur: number;
	fragTicks: number;
	fragSamples: number;
	/** sample bytes the tables or fragments say lie at [offset, offset + size) */
	ranges: [number, number][];
	mdats: [number, number][];
	tableBytes: number;
	moofBytes: number;
	loose: number;
}

function parseMp4(r: Reader): Sniffed {
	const L = r.L;
	const st: Mp4State = {
		traks: 0,
		handler: '',
		codec: '',
		entries: 0,
		channels: 0,
		rate: 0,
		mdhdScale: 0,
		mdhdDur: 0,
		mvhdScale: 0,
		mvhdDur: 0,
		tkhdDur: 0,
		elst: null,
		sttsTicks: 0,
		sttsSamples: 0,
		stsz: null,
		stsc: null,
		chunks: null,
		trexSize: 0,
		trexDur: 0,
		fragTicks: 0,
		fragSamples: 0,
		ranges: [],
		mdats: [],
		tableBytes: 0,
		moofBytes: 0,
		loose: 0
	};
	let samplesSeen = 0;
	const addSamples = (n: number) => {
		samplesSeen += n;
		if (samplesSeen > L.maxElements) bad('tooMany');
	};

	interface Traf {
		base: number;
		defDur: number;
		defSize: number;
	}
	/** walks boxes in [start, end); `parent` is the enclosing box's type ('' at the top), `traf` the open track fragment */
	const walk = (start: number, end: number, depth: number, parent: string, moofStart: number, traf: Traf | null): void => {
		if (depth > L.nestMax) bad('nesting');
		let p = start;
		while (p < end) {
			r.visit();
			if (end - p < 8) bad(depth === 0 ? 'trailing' : 'truncated');
			let size = r.u32(p);
			const type = r.ascii(p + 4, 4);
			let hdr = 8;
			if (size === 1) {
				size = r.u64(p + 8);
				hdr = 16;
			} else if (size === 0) {
				if (depth !== 0) bad('boxSize');
				size = end - p;
			}
			if (size < hdr || p + size > end) bad('truncated');
			const s = p + hdr;
			const e = p + size;
			if (depth === 0 && !MP4_TOP.has(type)) bad('topBox');
			if (MP4_LOOSE.has(type)) {
				st.loose += size;
				if (st.loose > MP4_LOOSE_MAX) bad('meta');
				p = e;
				continue;
			}
			switch (type) {
				case 'mdat':
					if (depth !== 0) bad('mdatPlace');
					st.mdats.push([s, e]);
					break;
				case 'mvhd': {
					const v = r.u8(s);
					st.mvhdScale = v === 1 ? r.u32(s + 20) : r.u32(s + 12);
					st.mvhdDur = v === 1 ? r.u64(s + 24) : r.u32(s + 16);
					break;
				}
				case 'tkhd': {
					const v = r.u8(s);
					st.tkhdDur = v === 1 ? r.u64(s + 28) : r.u32(s + 20);
					break;
				}
				case 'elst': {
					const v = r.u8(s);
					const n = r.u32(s + 4);
					if (n > 1) bad('elst');
					if (n === 1) st.elst = { count: n, segDur: v === 1 ? r.u64(s + 8) : r.u32(s + 8) };
					break;
				}
				case 'hdlr':
					if (parent === 'mdia') st.handler = r.ascii(s + 8, 4);
					break;
				case 'mdhd': {
					const v = r.u8(s);
					st.mdhdScale = v === 1 ? r.u32(s + 20) : r.u32(s + 12);
					st.mdhdDur = v === 1 ? r.u64(s + 24) : r.u32(s + 16);
					break;
				}
				case 'stsd': {
					st.entries = r.u32(s + 4);
					if (st.entries !== 1) bad('sampleEntries');
					const en = s + 8;
					st.codec = r.ascii(en + 4, 4);
					if (st.codec === 'mp4a') {
						st.channels = r.u16(en + 24);
						st.rate = r.u32(en + 32) >>> 16;
					}
					break;
				}
				case 'stts': {
					st.tableBytes += size;
					const n = r.u32(s + 4);
					if (n > L.maxElements) bad('tooMany');
					r.need(s + 8, n * 8);
					for (let i = 0; i < n; i++) {
						const count = r.u32(s + 8 + i * 8);
						const delta = r.u32(s + 12 + i * 8);
						st.sttsSamples += count;
						st.sttsTicks += count * delta;
						if (st.sttsSamples > L.maxElements) bad('tooMany');
					}
					break;
				}
				case 'stsz': {
					st.tableBytes += size;
					const fixed = r.u32(s + 4);
					const n = r.u32(s + 8);
					if (n > L.maxElements) bad('tooMany');
					const sizes: number[] = [];
					if (fixed) for (let i = 0; i < n; i++) sizes.push(fixed);
					else {
						r.need(s + 12, n * 4);
						for (let i = 0; i < n; i++) sizes.push(r.u32(s + 12 + i * 4));
					}
					st.stsz = sizes;
					break;
				}
				case 'stsc': {
					st.tableBytes += size;
					const n = r.u32(s + 4);
					if (n > L.maxElements) bad('tooMany');
					r.need(s + 8, n * 12);
					const list: { first: number; per: number }[] = [];
					for (let i = 0; i < n; i++) list.push({ first: r.u32(s + 8 + i * 12), per: r.u32(s + 12 + i * 12) });
					st.stsc = list;
					break;
				}
				case 'stco':
				case 'co64': {
					st.tableBytes += size;
					const n = r.u32(s + 4);
					if (n > L.maxElements) bad('tooMany');
					const w = type === 'co64' ? 8 : 4;
					r.need(s + 8, n * w);
					const list: number[] = [];
					for (let i = 0; i < n; i++) list.push(w === 8 ? r.u64(s + 8 + i * 8) : r.u32(s + 8 + i * 4));
					st.chunks = list;
					break;
				}
				case 'trex':
					st.trexDur = r.u32(s + 12);
					st.trexSize = r.u32(s + 16);
					break;
				case 'tfhd': {
					if (!traf || parent !== 'traf') return bad('tfhdPlace');
					const flags = r.u32(s) & 0xffffff;
					let q = s + 8;
					if (flags & 0x01) {
						traf.base = r.u64(q);
						q += 8;
					}
					if (flags & 0x02) q += 4;
					if (flags & 0x08) {
						traf.defDur = r.u32(q);
						q += 4;
					}
					if (flags & 0x10) traf.defSize = r.u32(q);
					break;
				}
				case 'trun': {
					if (!traf || parent !== 'traf') return bad('trunPlace');
					const flags = r.u32(s) & 0xffffff;
					const n = r.u32(s + 4);
					if (n > L.maxElements) bad('tooMany');
					addSamples(n);
					let q = s + 8;
					let off = traf.base;
					if (flags & 0x01) {
						off = traf.base + r.i32(q);
						q += 4;
					}
					if (flags & 0x04) q += 4;
					for (let i = 0; i < n; i++) {
						const dur = flags & 0x100 ? r.u32(q) : traf.defDur || st.trexDur;
						if (flags & 0x100) q += 4;
						const sz = flags & 0x200 ? r.u32(q) : traf.defSize || st.trexSize;
						if (flags & 0x200) q += 4;
						if (flags & 0x400) q += 4;
						if (flags & 0x800) q += 4;
						if (q > e) bad('truncated');
						st.fragTicks += dur;
						st.fragSamples++;
						if (sz) st.ranges.push([off, off + sz]);
						off += sz;
					}
					break;
				}
				default:
					if (MP4_CONTAINERS.has(type)) {
						if (type === 'trak') {
							st.traks++;
							if (st.traks > 1) bad('tracks');
						}
						if (type === 'moof') {
							if (depth !== 0) bad('moofPlace');
							st.moofBytes += size;
						}
						if (type === 'traf' && parent !== 'moof') bad('trafPlace');
						walk(s, e, depth + 1, type, type === 'moof' ? p : moofStart, type === 'traf' ? { base: moofStart, defDur: 0, defSize: 0 } : traf);
					}
				// other leaf boxes (ftyp, smhd, dref, sgpd, sbgp, tfdt, mfhd, mfra, sidx…): structure, counted as other bytes
			}
			p = e;
		}
	};
	walk(0, r.length, 0, '', 0, null);

	if (st.traks !== 1 || st.handler !== 'soun') bad('notAudio');
	if (st.codec !== 'mp4a') bad('codec');
	if (!(st.channels >= 1 && st.channels <= 2)) bad('channels');
	if (!(st.rate >= 8000 && st.rate <= 48000)) bad('sampleRate');
	if (!st.mdhdScale) bad('timescale');

	// plain files: each sample's place from the chunk offsets, samples per chunk and sizes
	if (st.stsz && st.stsz.length) {
		if (!st.chunks || !st.stsc || !st.stsc.length) bad('sampleTables');
		let sample = 0;
		const sizes = st.stsz;
		for (let c = 0; c < st.chunks!.length && sample < sizes.length; c++) {
			const chunkNo = c + 1;
			let per = 0;
			for (const x of st.stsc!) if (x.first <= chunkNo) per = x.per;
			if (per < 1 || per > L.maxElements) bad('sampleTables');
			let off = st.chunks![c];
			for (let k = 0; k < per && sample < sizes.length; k++) {
				st.ranges.push([off, off + sizes[sample]]);
				off += sizes[sample];
				sample++;
			}
		}
		if (sample !== sizes.length) bad('sampleTables');
		addSamples(sizes.length);
	}

	// every sample inside an mdat, none overlapping, and every mdat byte some sample's (§5.4: no other data in mdat)
	if (!st.ranges.length) bad('noAudio');
	const ranges = st.ranges.slice().sort((a, b) => a[0] - b[0]);
	let sampleBytes = 0;
	let prevEnd = -1;
	for (const [a, b] of ranges) {
		if (a < prevEnd) bad('overlap');
		if (!st.mdats.some(([ms, me]) => a >= ms && b <= me)) bad('outsideMdat');
		sampleBytes += b - a;
		prevEnd = b;
	}
	const mdatBytes = st.mdats.reduce((n, [a, b]) => n + (b - a), 0);
	if (sampleBytes !== mdatBytes) bad('uncovered');

	const samples = st.fragSamples + (st.stsz?.length ?? 0);
	const ticks = st.fragTicks || st.sttsTicks || st.mdhdDur;
	if (!(ticks > 0)) bad('noAudio');
	const byTable = Math.round((ticks * 1000) / st.mdhdScale);
	const byFrames = Math.round((samples * 1024 * 1000) / st.rate);
	const durationMs = Math.max(byTable, byFrames);
	// Safari honours edit lists and header durations: none may promise more than the walker measured
	const movieScale = st.mvhdScale || st.mdhdScale;
	if (st.elst && (st.elst.segDur * 1000) / movieScale > durationMs + 100) bad('elst');
	if ((st.mvhdDur * 1000) / movieScale > 61_000 || (st.tkhdDur * 1000) / movieScale > 61_000) bad('headerDuration');
	const audioBytes = sampleBytes + st.tableBytes + st.moofBytes;
	return { format: 'mp4', codec: 'aac', channels: st.channels, rate: st.rate, durationMs, audioBytes, otherBytes: r.length - audioBytes };
}
