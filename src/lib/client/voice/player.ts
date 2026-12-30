/**
 * Playing voice notes (PLACE-CHAT-SPEC §4.6, §4.7, §14). Client only. One VoicePlayer per thread.
 *
 * - **One audio element per thread**, made in the first play tap and reused: the next note swaps its `src`. One note
 *   plays at a time.
 * - **Unlock first, then fetch** (iPhone Safari): inside the tap, before anything is awaited, the element gets the
 *   silent clip (tones.ts) and `play()`; then the note is fetched, `src` swapped to its `blob:` URL and `play()` again.
 *   A `play()` after a 4 s download would otherwise fail with NotAllowedError. The element stays unlocked for play-on.
 * - **Fetch once, play from memory**: `fetch` with `cache: 'no-store'`, the body streamed for the percentage, an
 *   AbortController to cancel; a per-thread memory cache of up to 8 MB, oldest out first; every `blob:` URL revoked
 *   when evicted, when the note goes, when the thread closes, on `away` and on `pagehide`.
 * - **Before download**, `canPlayType` for the note's format (the bubble shows "This phone can't play…" without
 *   downloading).
 * - **Play on**: when a note ends and the next message in the list is a playable voice note, a soft tone and the next
 *   one; after the last note of a run, a different tone. Data Saver with the next not downloaded, or "Play the next one"
 *   off, stops the run ("Tap to play · 60 KB" on the next bubble).
 * - **Never without a tap**: nothing plays on arrival; nothing starts while the page is hidden.
 *
 * Svelte store contract: `$player` is a PlayerSnap.
 */
import { PLACE_CHAT, type PlaceMessage, type VoiceFormat } from '#lib/sim/placeChat.ts';
import { canPlayFormat, getPlayNext, getSpeed, nextSpeed, reducedMotion, resumeAudio, saveData, setSpeed, VN_RECORDING, type Speed } from './support.ts';
import { silentClip, tone } from './tones.ts';
import { testLog } from './support.ts';
// SOUND (owner, 15 Oct): the radio's music ducks while a note plays
import { duck } from '../sound.svelte.ts';
let duckSeq = 0;

export interface PlayItem {
	/** 'm:<message id>' for a message, 'p:<tmp>' for an unsent note, anything else for local takes */
	key: string;
	/** the message id (played state is kept by message id, never by note id: §4.6) */
	messageId: number | null;
	/** the id in /api/place/voice/<id>; null for a local recording */
	noteId: string | null;
	/** a local recording (the preview, an unsent note): played from memory, never fetched */
	blob?: Blob | null;
	format: VoiceFormat;
	durationMs: number;
	bytes: number;
	expiresAt?: number;
}

export type Phase = 'idle' | 'loading' | 'playing' | 'paused';

export interface PlayerSnap {
	key: string | null;
	phase: Phase;
	/** download progress of the current note, 0..1 */
	loaded: number;
	/** seconds played / the note's length in seconds */
	t: number;
	d: number;
	/** false for a WebM whose Duration patch failed: "Seeking isn't available for this note" */
	seekable: boolean;
	rate: Speed;
	/** keys whose download failed ("Couldn't load · Retry") */
	failed: ReadonlySet<string>;
	/** the daily listening limit answered 429 */
	slow: boolean;
	/** the key a stopped run waits on ("Tap to play · 60 KB") */
	waiting: string | null;
	/** bumps whenever a played mark changes */
	marks: number;
}

export type Loader = (noteId: string, signal: AbortSignal, onprogress: (f: number) => void, expectedBytes: number) => Promise<Blob>;

/** a download refused: 'slow' is the daily listening limit (429), 'failed' anything else */
export class LoadError extends Error {
	constructor(readonly why: 'slow' | 'failed') {
		super(why);
	}
}

/** GET /api/place/voice/<id>: no-store, streamed for the percentage, cancellable */
export const fetchNote: Loader = async (noteId, signal, onprogress, expected) => {
	const res = await fetch(`/api/place/voice/${encodeURIComponent(noteId)}`, { cache: 'no-store', credentials: 'same-origin', signal });
	if (res.status === 429) throw new LoadError('slow');
	if (!res.ok) throw new LoadError('failed');
	const type = res.headers.get('content-type') ?? '';
	const total = Number(res.headers.get('content-length')) || expected || 0;
	if (!res.body || typeof res.body.getReader !== 'function') {
		const b = await res.blob();
		onprogress(1);
		return b;
	}
	const reader = res.body.getReader();
	const parts: Uint8Array<ArrayBuffer>[] = [];
	let got = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (value) {
			parts.push(value as Uint8Array<ArrayBuffer>);
			got += value.length;
			if (total) onprogress(Math.min(1, got / total));
		}
	}
	onprogress(1);
	return new Blob(parts, { type });
};

// ------------------------------------------------------------------------------------------------ played state (device only)

const PLAYED_KEY = 'japa:vn-played';
let played: Map<number, number> | null = null;

function playedMap(): Map<number, number> {
	if (played) return played;
	played = new Map();
	const now = Date.now();
	try {
		const a = JSON.parse(localStorage.getItem(PLAYED_KEY) ?? '[]') as unknown;
		if (Array.isArray(a))
			for (const e of a) if (Array.isArray(e) && typeof e[0] === 'number' && typeof e[1] === 'number' && e[1] > now) played.set(e[0], e[1]);
		// pruned on every load: only notes still live are remembered
		localStorage.setItem(PLAYED_KEY, JSON.stringify([...played].slice(-2000)));
	} catch {
		/* no storage: every note looks unplayed and nothing breaks */
	}
	return played;
}

/** true when this device has played the message's note (theirs only; the sender is never told) */
export function isPlayed(messageId: number | null): boolean {
	return messageId !== null && playedMap().has(messageId);
}

export function markPlayed(messageId: number | null, expiresAt: number | undefined) {
	if (messageId === null) return;
	const m = playedMap();
	if (m.has(messageId)) return;
	m.set(messageId, expiresAt ?? Date.now() + PLACE_CHAT.keepMs);
	try {
		localStorage.setItem(PLAYED_KEY, JSON.stringify([...m].slice(-2000)));
	} catch {
		/* the page's own memory */
	}
}

// ------------------------------------------------------------------------------------------------ the player

/** one per thread: PlaceThread makes it on open and calls destroy() when it closes */
export function createPlayer(opts: { loader?: Loader } = {}): VoicePlayer {
	return new VoicePlayer(opts);
}

/** can this browser play the item at all (checked before any download, §4.7) */
export const playable = (format: VoiceFormat) => canPlayFormat(format);

const players = new Set<VoicePlayer>();
/** a recording started: every player pauses (§4.2.5) */
export function pauseAll() {
	for (const p of players) p.pause();
}
if (typeof window !== 'undefined')
	window.addEventListener(VN_RECORDING, (e) => {
		if ((e as CustomEvent<{ on?: boolean } | null>).detail?.on !== false) pauseAll();
	});

interface Reg {
	el: HTMLElement;
	item: () => PlayItem | null;
}

interface Cached {
	blob: Blob;
	url: string;
}

type Sub = (s: PlayerSnap) => void;

export class VoicePlayer {
	private el: HTMLAudioElement | null = null;
	private snap: PlayerSnap = { key: null, phase: 'idle', loaded: 0, t: 0, d: 0, seekable: true, rate: getSpeed(), failed: new Set(), slow: false, waiting: null, marks: 0 };
	private subs = new Set<Sub>();
	private regs = new Map<string, Reg>();
	private cache = new Map<string, Cached>();
	private cacheBytes = 0;
	private local = new WeakMap<Blob, string>();
	private localUrls = new Set<string>();
	private abort: AbortController | null = null;
	private item: PlayItem | null = null;
	private ticker: ReturnType<typeof setInterval> | null = null;
	private run = 0;
	private pendingSeek: number | null = null;
	private deferRevoke = new Set<string>();
	private list: readonly PlaceMessage[] | null = null;
	loader: Loader;

	constructor(opts: { loader?: Loader } = {}) {
		this.loader = opts.loader ?? fetchNote;
		players.add(this);
		if (typeof window !== 'undefined') window.addEventListener('pagehide', this.onPagehide);
	}

	// -------------------------------------------------------------------------------------------- store
	subscribe(run: Sub): () => void {
		this.subs.add(run);
		run(this.snap);
		return () => this.subs.delete(run);
	}
	private readonly duckKey = `vn${++duckSeq}`;
	private set(part: Partial<PlayerSnap>) {
		this.snap = { ...this.snap, ...part };
		duck(this.duckKey, this.snap.phase === 'playing' || this.snap.phase === 'loading');
		for (const s of this.subs) s(this.snap);
	}
	get state(): PlayerSnap {
		return this.snap;
	}

	// -------------------------------------------------------------------------------------------- bubbles
	/** a bubble on screen (for play-on: its row's place among the `[data-mid]` rows of its `[role=log]`) */
	register(key: string, el: HTMLElement, item: () => PlayItem | null): () => void {
		this.regs.set(key, { el, item });
		return () => {
			if (this.regs.get(key)?.el === el) this.regs.delete(key);
		};
	}

	/** a note's bytes are already here (your own note just sent: no download to play it back) */
	seed(noteId: string, blob: Blob) {
		if (this.cache.has(noteId)) return;
		this.put(noteId, blob);
	}

	/** the thread's visible messages in order, for play-on (a typed message between two notes ends the run) */
	setList(list: readonly PlaceMessage[]) {
		this.list = list;
	}

	/** a message went (unsent, removed, hidden, blocked, muted, reported): playback of it stops and its bytes go. An
	 * expired note is not dropped this way: it finishes from memory (VoiceBubble calls forget()). */
	drop(messageId: number) {
		const m = this.list?.find((x) => x.id === messageId);
		const noteId = m?.voice?.id ?? (this.item?.messageId === messageId ? this.item.noteId : null);
		// unsent, removed, hidden, blocked or muted while it plays: the next poll's `gone` stops it (§14)
		if (this.item?.messageId === messageId && this.snap.key && this.snap.phase !== 'idle') this.stop();
		this.forget(noteId);
	}

	has(item: PlayItem): boolean {
		return !!item.blob || (!!item.noteId && this.cache.has(item.noteId));
	}

	// -------------------------------------------------------------------------------------------- the audio element
	private ensureEl(): HTMLAudioElement {
		if (this.el) return this.el;
		const a = new Audio();
		a.preload = 'auto';
		(a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
		a.addEventListener('playing', this.onPlaying);
		a.addEventListener('pause', this.onPause);
		a.addEventListener('ended', this.onEnded);
		a.addEventListener('loadedmetadata', this.onMeta);
		a.addEventListener('error', this.onError);
		a.addEventListener('timeupdate', this.onTime);
		this.el = a;
		return a;
	}
	private silent() {
		return !!this.el && this.el.src === silentClip();
	}

	private onPlaying = () => {
		if (this.silent() || !this.item) return;
		testLog(`play:${this.item.key}`);
		markPlayed(this.item.messageId, this.item.expiresAt);
		this.set({ phase: 'playing', marks: this.snap.marks + 1 });
		this.startTicker();
	};
	private onPause = () => {
		if (this.silent() || !this.item || this.el?.ended) return;
		if (this.snap.phase === 'playing') this.set({ phase: 'paused', t: this.el?.currentTime ?? this.snap.t });
		this.stopTicker();
	};
	private onTime = () => {
		if (this.silent() || !this.el || this.snap.phase !== 'playing') return;
		if (this.ticker === null) this.set({ t: this.el.currentTime });
	};
	private onMeta = () => {
		if (this.silent() || !this.el) return;
		const d = this.el.duration;
		const seekable = Number.isFinite(d) && d > 0;
		this.set({ seekable });
		if (this.pendingSeek !== null && seekable) {
			try {
				this.el.currentTime = Math.min(this.pendingSeek, d);
			} catch {
				/* not seekable after all */
			}
		}
		this.pendingSeek = null;
	};
	private onError = () => {
		if (this.silent() || !this.item || this.snap.phase === 'loading') return;
		const failed = new Set(this.snap.failed);
		failed.add(this.item.key);
		this.stopTicker();
		this.set({ phase: 'idle', failed });
	};
	private onEnded = () => {
		if (this.silent() || !this.item || this.snap.phase === 'loading') return;
		const done = this.item;
		testLog(`ended:${done.key}:${Math.round((this.el?.currentTime ?? 0) * 1000)}`);
		this.stopTicker();
		this.set({ phase: 'idle', t: 0 });
		this.flushRevokes();
		this.playOn(done);
	};

	/** progress four times a second with reduced motion (no easing), ten times otherwise */
	private startTicker() {
		this.stopTicker();
		this.ticker = setInterval(() => {
			if (this.el && this.snap.phase === 'playing') this.set({ t: this.el.currentTime });
		}, reducedMotion() ? 250 : 100);
	}
	private stopTicker() {
		if (this.ticker) clearInterval(this.ticker);
		this.ticker = null;
	}

	// -------------------------------------------------------------------------------------------- play, pause, seek
	/**
	 * ▶ / ⏸ / cancel on a bubble. Call it straight from the tap handler: the unlock must happen inside the tap.
	 * `at` (seconds) starts from that point (a tap on the waveform before download).
	 */
	toggle(item: PlayItem, at?: number) {
		const s = this.snap;
		if (s.key === item.key && at === undefined) {
			if (s.phase === 'loading') {
				// tap again to cancel the download
				this.abort?.abort();
				this.abort = null;
				this.set({ phase: 'idle', loaded: 0 });
				return;
			}
			if (s.phase === 'playing') {
				this.el?.pause();
				return;
			}
			if (s.phase === 'paused' && this.el) {
				resumeAudio();
				this.el.play().catch(() => this.set({ phase: 'paused' }));
				return;
			}
		}
		this.run = 1;
		this.start(item, at ?? 0, true);
	}

	/** tap or drag on the waveform: seek when this note is loaded; otherwise download and play from there */
	seek(item: PlayItem, sec: number) {
		const s = this.snap;
		if (s.key === item.key && this.el && (s.phase === 'playing' || s.phase === 'paused')) {
			if (!s.seekable) return;
			try {
				this.el.currentTime = Math.max(0, Math.min(sec, item.durationMs / 1000));
				this.set({ t: this.el.currentTime });
			} catch {
				/* not seekable */
			}
			return;
		}
		if (s.key === item.key && s.phase === 'loading') {
			this.pendingSeek = sec;
			return;
		}
		this.run = 1;
		this.start(item, sec, true);
	}

	cycleRate() {
		const rate = nextSpeed(this.snap.rate);
		setSpeed(rate);
		if (this.el) {
			this.el.defaultPlaybackRate = rate;
			this.el.playbackRate = rate;
		}
		this.set({ rate });
	}

	pause() {
		if (this.snap.phase === 'loading') {
			this.abort?.abort();
			this.abort = null;
			this.set({ phase: 'idle', loaded: 0 });
		}
		if (this.el && !this.el.paused) this.el.pause();
	}

	/** stops whatever plays (closing the chat, leaving the place, `away`) without dropping the cache */
	stop() {
		this.abort?.abort();
		this.abort = null;
		this.stopTicker();
		if (this.el) {
			this.el.pause();
			this.el.removeAttribute('src');
			try {
				this.el.load();
			} catch {
				/* fine */
			}
		}
		this.item = null;
		this.set({ key: null, phase: 'idle', loaded: 0, t: 0, waiting: null });
		this.flushRevokes();
	}

	private start(item: PlayItem, at: number, byTap: boolean) {
		// nothing starts while the page is hidden; a tap is always on a visible page
		if (!byTap && typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
		if (byTap) resumeAudio();
		this.abort?.abort();
		this.abort = null;
		const el = this.ensureEl();
		if (!el.paused) el.pause();
		this.item = item;
		const failed = new Set(this.snap.failed);
		failed.delete(item.key);
		this.pendingSeek = at > 0 ? at : null;
		const local = item.blob ? this.localUrl(item.blob) : null;
		const hit = item.noteId ? this.cache.get(item.noteId) : undefined;
		if (hit) this.touch(item.noteId!);
		const url = local ?? hit?.url ?? null;
		this.set({ key: item.key, phase: url ? 'paused' : 'loading', loaded: url ? 1 : 0, t: at, d: item.durationMs / 1000, failed, waiting: null, seekable: true });
		if (url) {
			this.load(url);
			return;
		}
		if (!item.noteId) return;
		// unlock inside the tap: the silent clip plays now, before anything is awaited
		if (byTap) {
			el.src = silentClip();
			el.play().catch(() => {});
		}
		const ac = new AbortController();
		this.abort = ac;
		const noteId = item.noteId;
		this.loader(noteId, ac.signal, (f) => {
			if (this.abort === ac) this.set({ loaded: f });
		}, item.bytes)
			.then((blob) => {
				if (this.abort !== ac || this.item?.key !== item.key) return;
				this.abort = null;
				const c = this.put(noteId, blob);
				// downloaded: no longer 'loading', so a media error now reads "Couldn't load · Retry" instead of a ring
				this.set({ phase: 'paused', loaded: 1 });
				this.load(c.url);
			})
			.catch((e: unknown) => {
				if (this.abort !== ac) return;
				this.abort = null;
				if (e instanceof LoadError && e.why === 'slow') {
					this.set({ phase: 'idle', loaded: 0, slow: true });
					return;
				}
				const f2 = new Set(this.snap.failed);
				f2.add(item.key);
				this.set({ phase: 'idle', loaded: 0, failed: f2 });
			});
	}

	private load(url: string) {
		const el = this.ensureEl();
		el.src = url;
		el.defaultPlaybackRate = this.snap.rate;
		el.playbackRate = this.snap.rate;
		(el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
		el.play().catch((e: unknown) => {
			// still locked (a browser that did not count the tap): the next tap on ▶ plays it from memory
			if ((e as { name?: string })?.name !== 'AbortError') this.set({ phase: 'paused' });
		});
	}

	// -------------------------------------------------------------------------------------------- play on
	private playOn(done: PlayItem) {
		if (!getPlayNext()) return this.endRun(true);
		const next = this.nextOf(done);
		const item = next?.item() ?? null;
		if (!next || !item || !item.noteId) return this.endRun();
		if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return this.endRun(true);
		const row = next.el.closest<HTMLElement>('[data-mid]') ?? next.el;
		const scroll = () => row.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
		if (!this.has(item) && saveData()) {
			// Data Saver and not downloaded: the run stops; the next bubble says "Tap to play · 60 KB". No tone.
			this.item = null;
			this.set({ key: null, phase: 'idle', waiting: item.key });
			scroll();
			return;
		}
		tone('next');
		scroll();
		this.run++;
		setTimeout(() => {
			if (this.snap.phase === 'idle' && this.snap.key === done.key) this.start(item, 0, false);
		}, 160);
	}

	private endRun(quiet = false) {
		if (!quiet && this.run > 1) tone('end');
		this.run = 0;
	}

	/**
	 * The next message after `done`, if it is a voice bubble on screen: from the thread's list (setList) when there is
	 * one, else from the order of the `[data-mid]` rows in the same `[role=log]`.
	 */
	private nextOf(done: PlayItem): Reg | null {
		if (this.list && done.messageId !== null) {
			const i = this.list.findIndex((m) => m.id === done.messageId);
			const m = i >= 0 ? this.list[i + 1] : undefined;
			if (!m || m.kind !== 'voice') return null;
			return this.regs.get(`m:${m.id}`) ?? null;
		}
		const reg = this.regs.get(done.key);
		if (!reg) return null;
		const row = reg.el.closest<HTMLElement>('[data-mid]') ?? reg.el;
		const root = row.closest('[role="log"]') ?? row.parentElement;
		if (!root) return null;
		const rows = [...root.querySelectorAll<HTMLElement>('[data-mid]')].filter((r) => !r.parentElement?.closest('[data-mid]'));
		const i = rows.indexOf(row);
		if (i < 0 || i + 1 >= rows.length) return null;
		const key = rows[i + 1].querySelector('[data-vn-key]')?.getAttribute('data-vn-key') ?? rows[i + 1].getAttribute('data-vn-key');
		return key ? (this.regs.get(key) ?? null) : null;
	}

	// -------------------------------------------------------------------------------------------- memory
	private localUrl(b: Blob): string {
		let u = this.local.get(b);
		if (!u) {
			u = URL.createObjectURL(b);
			this.local.set(b, u);
			this.localUrls.add(u);
		}
		return u;
	}

	private touch(noteId: string) {
		const c = this.cache.get(noteId);
		if (!c) return;
		this.cache.delete(noteId);
		this.cache.set(noteId, c);
	}

	private put(noteId: string, blob: Blob): Cached {
		const c = { blob, url: URL.createObjectURL(blob) };
		this.cache.set(noteId, c);
		this.cacheBytes += blob.size;
		// oldest out first, never the one playing
		for (const [id, old] of this.cache) {
			if (this.cacheBytes <= PLACE_CHAT.clientCacheBytes) break;
			if (id === noteId || id === this.item?.noteId) continue;
			this.cache.delete(id);
			this.cacheBytes -= old.blob.size;
			URL.revokeObjectURL(old.url);
		}
		return c;
	}

	/** the note expired, was unsent, removed or hidden: its bytes go now (after it finishes, if it is playing) */
	forget(noteId: string | null | undefined) {
		if (!noteId) return;
		const c = this.cache.get(noteId);
		if (!c) return;
		if (this.item?.noteId === noteId && (this.snap.phase === 'playing' || this.snap.phase === 'paused')) {
			this.deferRevoke.add(noteId);
			return;
		}
		this.cache.delete(noteId);
		this.cacheBytes -= c.blob.size;
		URL.revokeObjectURL(c.url);
	}
	private flushRevokes() {
		for (const id of this.deferRevoke) {
			const c = this.cache.get(id);
			if (c && this.item?.noteId !== id) {
				this.cache.delete(id);
				this.cacheBytes -= c.blob.size;
				URL.revokeObjectURL(c.url);
			}
		}
		this.deferRevoke.clear();
	}

	/** bytes in memory now (the e2e and the voice lab read it) */
	get memoryBytes() {
		return this.cacheBytes;
	}

	/**
	 * The thread closed, the player left (`away`), or the page is going away: playback stops, every `blob:` URL is
	 * revoked and every downloaded byte dropped. The player can be used again afterwards.
	 */
	close() {
		this.stop();
		for (const c of this.cache.values()) URL.revokeObjectURL(c.url);
		this.cache.clear();
		this.cacheBytes = 0;
		for (const u of this.localUrls) URL.revokeObjectURL(u);
		this.localUrls.clear();
		this.local = new WeakMap();
		this.deferRevoke.clear();
		this.set({ failed: new Set(), slow: false, waiting: null });
	}

	/** the component that made the player is gone */
	destroy() {
		this.close();
		players.delete(this);
		if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.onPagehide);
		if (this.el) {
			this.el.removeEventListener('playing', this.onPlaying);
			this.el.removeEventListener('pause', this.onPause);
			this.el.removeEventListener('ended', this.onEnded);
			this.el.removeEventListener('loadedmetadata', this.onMeta);
			this.el.removeEventListener('error', this.onError);
			this.el.removeEventListener('timeupdate', this.onTime);
			this.el = null;
		}
		this.subs.clear();
		this.regs.clear();
	}

	private onPagehide = () => this.close();
}
