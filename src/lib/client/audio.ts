/**
 * The sound engine (owner, 15 Oct): one Web Audio graph for the page's life, loaded on the first tap while sound is on
 * (sound.svelte.ts unlocks the context in that tap and hands it over). Client only.
 *
 *   graph      master ← music (← the duck ← the radio), effects, ambience; each bus at its volume squared (a slider's
 *              middle is about -12 dB). Master goes to 0 when sound is off or a hall is silent.
 *   files      static/audio/manifest.json, fetched with the first sound; each file fetched the first time it is played,
 *              decoded at 32 kHz (an OfflineAudioContext: half the memory of 48 kHz; every effect and bed is mono) and kept
 *              in a small cache (10 MB of decoded audio, least recently used out first, never one that plays)
 *   one-shots  at most 8 at once (the oldest stops); the same sound twice within 50 ms plays once; a sound whose file
 *              comes more than 0.9 s after its moment (a quarter of its length for a long one) is dropped: late is worse
 *              than silent
 *   beds       one per slot, looped sample-exact (AudioBufferSourceNode.loop: the files are cross-faded at the seam),
 *              started at a random point and cross-faded 1.5 s in, 1.2 s out
 *   radio      one <audio> element for the music (streamed, never decoded whole: a 60 s track would be 11 MB), routed
 *              through the context so its volume and the duck work on iPhones too; its talk between tracks is the
 *              browser's speech (speechSynthesis), the music ducked under it; off with the panel's Presenter switch
 *   hidden     the tab hidden: the context suspends and the radio pauses; back: both resume
 * Music never plays until the player starts the radio (📻), and holds in prayer halls and churches.
 */
import { STATION, TRACKS, type Track } from '#lib/audio/tracks.ts';
import type { SoundPrefs } from './devicePrefs.svelte.ts';
import type { BedSlot, BedWant, Hush, SfxOpts, radioState as RadioStateT, want as WantT } from './sound.svelte.ts';

interface Item {
	id: string;
	file: string;
	kind: 'sfx' | 'amb' | 'music';
	loop: boolean;
	gain: number;
	duration: number;
	bytes: number;
	group: string;
}
interface LiveBed {
	id: string;
	s: AudioBufferSourceNode;
	g: GainNode;
}
interface Voice {
	id: string;
	s: AudioBufferSourceNode;
	g: GainNode;
}

/** decode rate: mono at 32 kHz is 128 KB of memory a second */
const SR = 32000;
const CACHE_BYTES = 10 << 20;
const MAX_VOICES = 8;
const SLOTS: readonly BedSlot[] = ['place', 'weather', 'power', 'vehicle', 'cook', 'flight'];
/** beds that are effects (an engine, the stove) rather than ambience (a place, the weather, the cabin) */
const FX_SLOTS: ReadonlySet<BedSlot> = new Set<BedSlot>(['power', 'vehicle', 'cook']);
const TALK_KEY = 'japa:radio-talk';
const curve = (v: number) => v * v;
/** an artist's name as the presenter says it (no "(loop edit: …)") */
const said = (t: Track) => `${t.title}, by ${t.artist.replace(/\s*\(.*\)\s*/, '')}`;

export type Engine = ReturnType<typeof createEngine>;

export function createEngine(ctx: AudioContext, want: typeof WantT, prefs: () => SoundPrefs, R: typeof RadioStateT, note: (s: string) => void) {
	const t = () => ctx.currentTime;
	const ramp = (p: AudioParam, v: number, s = 0.25) => {
		const n = t();
		try {
			p.cancelScheduledValues(n);
			p.setValueAtTime(p.value, n);
			p.linearRampToValueAtTime(v, n + s);
		} catch {
			p.value = v;
		}
	};
	const master = ctx.createGain();
	master.connect(ctx.destination);
	const bus = () => {
		const g = ctx.createGain();
		g.connect(master);
		return g;
	};
	const fx = bus(), amb = bus(), music = bus();
	const duckG = ctx.createGain();
	duckG.connect(music);
	const hushNow = (): Hush => Math.max(0, ...Object.values(want.hush)) as Hush;
	const any = (o: Record<string, boolean>) => Object.values(o).some(Boolean);
	const live = () => {
		const p = prefs();
		return p.on && (p.fx > 0 || p.amb > 0 || p.music > 0);
	};

	// ------------------------------------------------------------------------------------------------ files
	let items: Map<string, Item> | null = null;
	let itemsP: Promise<Map<string, Item>> | null = null;
	const manifest = () =>
		(itemsP ??= fetch('/audio/manifest.json')
			.then((r) => {
				if (!r.ok) throw new Error(String(r.status));
				return r.json() as Promise<{ items: Item[] }>;
			})
			.then((j) => (items = new Map(j.items.map((i) => [i.id, i]))))
			.catch((e) => {
				itemsP = null;
				throw e;
			}));
	let off: BaseAudioContext | null = null;
	const decoder = (): BaseAudioContext => {
		if (!off) {
			try {
				const O = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
				off = O ? new O(1, 1, SR) : ctx;
			} catch {
				off = ctx;
			}
		}
		return off;
	};
	const decodeOn = (c: BaseAudioContext, ab: ArrayBuffer) =>
		new Promise<AudioBuffer>((res, rej) => {
			// the callback form: Safari before 14.1 has no promise; the promise is caught so it never goes unhandled
			(c.decodeAudioData(ab, res, rej) as unknown as Promise<AudioBuffer> | undefined)?.catch?.(() => {});
		});
	async function decode(ab: ArrayBuffer): Promise<AudioBuffer> {
		const d = decoder();
		if (d === ctx) return decodeOn(ctx, ab);
		const copy = ab.slice(0);
		try {
			return await decodeOn(d, ab);
		} catch {
			off = ctx;
			return decodeOn(ctx, copy);
		}
	}
	const bufs = new Map<string, { b: AudioBuffer; size: number; at: number }>();
	const loading = new Map<string, Promise<AudioBuffer | null>>();
	const inUse = new Map<string, number>();
	const use = (id: string, d: number) => inUse.set(id, Math.max(0, (inUse.get(id) ?? 0) + d));
	let held = 0;
	function keep(id: string, b: AudioBuffer) {
		const size = b.length * b.numberOfChannels * 4;
		bufs.set(id, { b, size, at: performance.now() });
		held += size;
		if (held <= CACHE_BYTES) return;
		for (const [k, v] of [...bufs].sort((a, c) => a[1].at - c[1].at)) {
			if (held <= CACHE_BYTES) break;
			if (k === id || inUse.get(k)) continue;
			bufs.delete(k);
			held -= v.size;
		}
	}
	function load(id: string): Promise<AudioBuffer | null> {
		const hit = bufs.get(id);
		if (hit) {
			hit.at = performance.now();
			return Promise.resolve(hit.b);
		}
		let p = loading.get(id);
		if (!p) {
			p = manifest()
				.then(async (m) => {
					const it = m.get(id);
					if (!it) {
						note(`missing:${id}`);
						return null;
					}
					const r = await fetch(it.file);
					if (!r.ok) throw new Error(`${it.file} ${r.status}`);
					const b = await decode(await r.arrayBuffer());
					keep(id, b);
					note(`loaded:${id}`);
					return b;
				})
				.catch((e) => {
					note(`fail:${id}:${e}`);
					return null;
				})
				.finally(() => loading.delete(id));
			loading.set(id, p);
		}
		return p;
	}
	const gainOf = (id: string) => items?.get(id)?.gain ?? 0.7;

	// ------------------------------------------------------------------------------------------------ levels
	function levels() {
		const p = prefs(), h = hushNow();
		ramp(master.gain, p.on && h < 2 ? 1 : 0, 0.3);
		ramp(fx.gain, curve(p.fx) * (h === 1 ? 0.5 : 1));
		ramp(amb.gain, curve(p.amb), 0.6);
		// a hall's quiet holds the music too (the radio pauses; this covers the moment before it does)
		ramp(music.gain, h > 0 || any(want.noMusic) ? 0 : curve(p.music));
		ramp(duckG.gain, any(want.duck) ? 0.28 : 1, 0.35);
		if (el && !node) el.volume = Math.min(1, curve(p.music));
	}

	// ------------------------------------------------------------------------------------------------ one-shots
	const voices: Voice[] = [];
	const lastAt = new Map<string, number>();
	function stopVoice(v: Voice) {
		try {
			v.s.stop();
		} catch {
			/* not started yet */
		}
	}
	function sfx(id: string, o: SfxOpts = {}): boolean {
		const p = prefs();
		if (!p.on || p.fx <= 0 || hushNow() >= 2 || document.hidden) {
			note(`drop:${id}`);
			return false;
		}
		power();
		const t0 = performance.now();
		// (a sound set for later, a task's second and third star, is never the same tap twice)
		if (!o.delay) {
			if (t0 - (lastAt.get(id) ?? -1e9) < 50) return false;
			lastAt.set(id, t0);
		}
		void load(id).then((b) => {
			// a long sound (a takeoff, thunder) may come a little later than a tap's
			const late = Math.max(900, (items?.get(id)?.duration ?? 0) * 250);
			if (!b || performance.now() - t0 > late || hushNow() >= 2 || document.hidden) return;
			if (voices.length >= MAX_VOICES) {
				const old = voices.shift();
				if (old) stopVoice(old);
			}
			const s = ctx.createBufferSource();
			s.buffer = b;
			if (o.rate) s.playbackRate.value = o.rate;
			const g = ctx.createGain();
			g.gain.value = gainOf(id) * (o.gain ?? 1);
			s.connect(g);
			g.connect(fx);
			const v: Voice = { id, s, g };
			voices.push(v);
			use(id, 1);
			s.onended = () => {
				const i = voices.indexOf(v);
				if (i >= 0) voices.splice(i, 1);
				use(id, -1);
				s.disconnect();
				g.disconnect();
			};
			s.start(t() + Math.max(0, o.delay ?? 0));
			note(`sfx:${id}`);
		});
		return true;
	}

	// ------------------------------------------------------------------------------------------------ beds
	const beds = new Map<BedSlot, LiveBed>();
	const pending = new Map<BedSlot, string>();
	const bedOk = (slot: BedSlot) => {
		const p = prefs();
		return p.on && hushNow() < 2 && (FX_SLOTS.has(slot) ? p.fx : p.amb) > 0;
	};
	const bedGain = (w: BedWant) => gainOf(w.id) * (w.gain ?? 1);
	function fadeOut(b: LiveBed, s = 1.2) {
		ramp(b.g.gain, 0, s);
		try {
			b.s.stop(t() + s + 0.05);
		} catch {
			/* stopped */
		}
		b.s.onended = () => {
			use(b.id, -1);
			b.s.disconnect();
			b.g.disconnect();
		};
		note(`bed-off:${b.id}`);
	}
	function startBed(slot: BedSlot, w: BedWant, b: AudioBuffer) {
		const s = ctx.createBufferSource();
		s.buffer = b;
		s.loop = true;
		if (w.rate) s.playbackRate.value = w.rate;
		const g = ctx.createGain();
		g.gain.value = 0;
		s.connect(g);
		g.connect(FX_SLOTS.has(slot) ? fx : amb);
		s.start(0, Math.random() * b.duration);
		ramp(g.gain, bedGain(w), 1.5);
		beds.set(slot, { id: w.id, s, g });
		use(w.id, 1);
		note(`bed:${slot}:${w.id}`);
	}
	function syncBeds() {
		for (const slot of SLOTS) {
			const w = bedOk(slot) ? (want.beds[slot] ?? null) : null;
			const cur = beds.get(slot);
			if (cur && w && cur.id === w.id) {
				ramp(cur.g.gain, bedGain(w), 0.8);
				if (Math.abs((w.rate ?? 1) - cur.s.playbackRate.value) > 1e-3) ramp(cur.s.playbackRate, w.rate ?? 1, 0.8);
				continue;
			}
			if (cur) {
				fadeOut(cur);
				beds.delete(slot);
			}
			if (!w) {
				pending.delete(slot);
				continue;
			}
			if (pending.get(slot) === w.id) continue;
			pending.set(slot, w.id);
			const id = w.id;
			void load(id).then((b) => {
				if (pending.get(slot) !== id) return;
				pending.delete(slot);
				const now = want.beds[slot];
				if (!b || !now || now.id !== id || beds.has(slot) || !bedOk(slot)) return;
				startBed(slot, now, b);
			});
		}
	}

	// ------------------------------------------------------------------------------------------------ the radio
	let el: HTMLAudioElement | null = null;
	let node: MediaElementAudioSourceNode | null = null;
	let talkOn = true;
	try {
		talkOn = localStorage.getItem(TALK_KEY) !== 'off';
	} catch {
		talkOn = true;
	}
	let played = 0;
	let talkTimer: ReturnType<typeof setTimeout> | undefined;
	const track = (i = R.i) => TRACKS[((i % TRACKS.length) + TRACKS.length) % TRACKS.length];
	function element(): HTMLAudioElement {
		if (el) return el;
		const a = new Audio();
		// nothing ahead of play (⏭ while paused downloads nothing)
		a.preload = 'none';
		a.addEventListener('ended', () => {
			const was = track();
			R.i = (R.i + 1) % TRACKS.length;
			played++;
			radioApply();
			// the presenter between every second track
			if (played % 2 === 0) talk(`That was ${was.title}. On ${STATION}, next: ${said(track())}.`);
		});
		a.addEventListener('error', () => note(`radio:error:${a.currentSrc}`));
		el = a;
		return a;
	}
	function connect() {
		if (node || !el) return;
		try {
			node = ctx.createMediaElementSource(el);
			node.connect(duckG);
		} catch {
			// no routing (an old browser): the element plays on its own, at its own volume
			node = null;
		}
		levels();
	}
	const heldWhy = (): '' | 'hall' | 'off' => {
		const p = prefs();
		if (!p.on || p.music <= 0) return 'off';
		return hushNow() > 0 || any(want.noMusic) ? 'hall' : '';
	};
	/** the element as the state says: playing when on and nothing holds it (call inside a tap when it may start) */
	function radioApply() {
		R.held = R.on ? heldWhy() : '';
		if (!R.on || R.held || document.hidden) {
			if (el && !el.paused) el.pause();
			if (R.held || !R.on) stopTalk();
			return;
		}
		const a = element();
		const want0 = track().file;
		if (!a.src.endsWith(want0)) a.src = want0;
		connect();
		if (a.paused)
			a.play().then(
				() => note(`radio:play:${track().id}`),
				(e) => {
					note(`radio:refused:${e}`);
					R.on = false;
					R.held = '';
				}
			);
	}
	function stopTalk() {
		clearTimeout(talkTimer);
		if (R.talk) R.talk = '';
		if (want.duck.talk) {
			delete want.duck.talk;
			levels();
		}
		try {
			window.speechSynthesis?.cancel();
		} catch {
			/* no speech */
		}
	}
	/** Prefer a real regional English voice; a browser's forced fallback is often the robotic part players hear. */
	function presenterVoice(ss: SpeechSynthesis): SpeechSynthesisVoice | null {
		const rank = (v: SpeechSynthesisVoice) => {
			const lang = v.lang.toLowerCase();
			if (lang.startsWith('en-ng')) return 100;
			if (lang.startsWith('en-gb')) return 80;
			if (lang.startsWith('en-za')) return 70;
			if (lang.startsWith('en-ie')) return 60;
			if (lang.startsWith('en-au')) return 50;
			if (lang.startsWith('en-us')) return 40;
			return 0;
		};
		return ss.getVoices().filter((v) => rank(v) > 0).sort((a, b) => rank(b) - rank(a))[0] ?? null;
	}
	/** the presenter: the line in the panel, and said aloud (the music ducked under it) when the browser can speak */
	function say(ss: SpeechSynthesis, text: string) {
		const voice = presenterVoice(ss);
		// Chrome's voice list is empty until voiceschanged. Wait once, then speak. A loaded list with no regional English stays text.
		if (!voice) {
			if (ss.getVoices().length === 0) {
				const retry = () => {
					ss.removeEventListener('voiceschanged', retry);
					if (R.talk === text) say(ss, text);
				};
				ss.addEventListener('voiceschanged', retry);
				talkTimer = setTimeout(() => { if (R.talk === text) R.talk = ''; }, 7000);
				return;
			}
			talkTimer = setTimeout(() => (R.talk = ''), 7000);
			return;
		}
		const u = new SpeechSynthesisUtterance(text);
		u.voice = voice;
		u.lang = voice.lang;
		u.rate = 0.97;
		u.pitch = 0.98;
		u.volume = Math.min(1, curve(prefs().music) * 1.4);
		u.onend = u.onerror = () => stopTalk();
		want.duck.talk = true;
		levels();
		// a voice that never says it finished (headless, some Androids) lets go after 9 s
		talkTimer = setTimeout(stopTalk, 9000);
		ss.speak(u);
		note('radio:talk');
	}
	function talk(text: string) {
		stopTalk();
		R.talk = text;
		const ss = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
		if (!ss || !talkOn || heldWhy() || typeof SpeechSynthesisUtterance === 'undefined') {
			talkTimer = setTimeout(() => (R.talk = ''), 7000);
			return;
		}
		try {
			say(ss, text);
		} catch {
			stopTalk();
		}
	}
	const radio = {
		/** ▶ from a tap: the first time, a track picked at random and the presenter's hello */
		play() {
			const first = R.i < 0;
			if (first) R.i = Math.floor(Math.random() * TRACKS.length);
			R.on = true;
			radioApply();
			if (!R.held) talk(`${STATION}. ${first ? 'Here is' : 'Back to'} ${said(track())}.`);
		},
		pause() {
			R.on = false;
			radioApply();
		},
		/** ⏭ the next track (playing on if it was) */
		next() {
			if (R.i < 0) R.i = Math.floor(Math.random() * TRACKS.length);
			R.i = (R.i + 1) % TRACKS.length;
			stopTalk();
			if (el) {
				el.pause();
				el.src = track().file;
			}
			radioApply();
		},
		track: () => (R.i < 0 ? null : track()),
		talkOn: () => talkOn,
		setTalk(on: boolean) {
			talkOn = on;
			if (!on) stopTalk();
			try {
				localStorage.setItem(TALK_KEY, on ? 'on' : 'off');
			} catch {
				/* this page only */
			}
		}
	};

	// ------------------------------------------------------------------------------------------------ the page
	let suspendT: ReturnType<typeof setTimeout> | undefined;
	const busy = () => beds.size > 0 || voices.length > 0 || pending.size > 0 || loading.size > 0 || (!!el && !el.paused) || !!R.talk;
	/**
	 * The context works only while there is something to hear: sound off, it stops after the fades; with nothing playing
	 * for 20 s it rests too (a cheap phone's battery), and the next sound, bed or tap wakes it
	 */
	function power() {
		clearTimeout(suspendT);
		if (!live()) {
			suspendT = setTimeout(() => {
				if (!live()) void ctx.suspend().catch(() => {});
			}, 1500);
			return;
		}
		wake();
		suspendT = setTimeout(function rest() {
			if (!live() || document.hidden) return;
			if (busy()) {
				suspendT = setTimeout(rest, 20_000);
				return;
			}
			if (ctx.state === 'running') {
				void ctx.suspend().catch(() => {});
				note('rest');
			}
		}, 20_000);
	}
	function wake() {
		if (ctx.state === 'suspended' && !document.hidden && live()) void ctx.resume().catch(() => {});
	}
	function sync() {
		levels();
		syncBeds();
		radioApply();
		power();
	}
	function visible(on: boolean) {
		if (!on) {
			el?.pause();
			stopTalk();
			void ctx.suspend().catch(() => {});
			note('hidden');
			return;
		}
		note('visible');
		sync();
	}
	return {
		sync,
		sfx,
		visible,
		radio,
		debug: () => ({
			engine: true,
			ctx: ctx.state,
			gains: { master: master.gain.value, fx: fx.gain.value, amb: amb.gain.value, music: music.gain.value, duck: duckG.gain.value },
			voices: voices.map((v) => v.id),
			beds: Object.fromEntries([...beds].map(([k, b]) => [k, b.id])),
			cached: [...bufs.keys()],
			cachedBytes: held,
			el: el ? { src: el.currentSrc || el.src, paused: el.paused, t: el.currentTime, routed: !!node } : null,
			talkOn
		})
	};
}
