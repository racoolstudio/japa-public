/**
 * SOUND (owner, 15 Oct: "the music and sound effect"): what the game wants to hear, in a few small calls, and the first
 * tap that unlocks it. Client only; nothing here plays a file itself: the engine (audio.ts, one Web Audio graph) is
 * imported on the first tap while sound is on, and it reads `want` on every change (sync).
 *
 *   sfx(id)            a one-shot from static/audio/manifest.json (dropped before the engine is here: the first tap loads it)
 *   bed(slot, id)      a looping bed per slot, cross-faded: place (the venue's ambience), weather (rain), power (the
 *                      generator), vehicle (a trip, the drive view), cook (the stove), flight (the cabin); null stops it
 *   hush(key, level)   1 quiet (a prayer hall: effects halved, no music), 2 silent (a congregation, Jumu'ah, your own
 *                      prayer, a voice note being recorded: nothing at all); the loudest key wins
 *   noMusic(key, on)   the radio holds (a prayer hall, a church); duck(key, on) lowers the music (a voice note, the radio's talk)
 *
 * The unlock (iOS and Android rules): every pointerup, touchend, click and key press resumes the page's one AudioContext
 * (audioCtx.ts, shared with voice notes) and, the first time, starts a one-sample buffer in the tap. Nothing at all
 * happens while sound is off or every volume is 0: no context, no engine, no fetch (soundLive). A click on a button
 * plays the light tap (ui_tap; ui_back for back and close); `data-sound="off"` on an element or a parent turns that off.
 * Dev: window.__sound (state, sfx, log) for the e2e (tests/e2e/32-sound.spec.ts).
 */
import { dev } from '$app/env';
import { devicePrefs, loadDevicePrefs, writeSound, type SoundPrefs } from './devicePrefs.svelte.ts';
import { audioContext, contextIfAny } from './audioCtx.ts';
import type { Engine } from './audio.ts';

export type BedSlot = 'place' | 'weather' | 'power' | 'vehicle' | 'cook' | 'flight';
export interface BedWant {
	id: string;
	/** times the manifest's gain */
	gain?: number;
	/** playback rate (an engine idling, a bigger one) */
	rate?: number;
}
export type Surface = 'carpet' | 'concrete' | 'tile' | 'wood';
export interface SfxOpts {
	gain?: number;
	rate?: number;
	/** seconds from now */
	delay?: number;
}
export type Hush = 0 | 1 | 2;

/** what the game wants to hear now; the engine makes it so on every sync */
export const want = {
	beds: {} as Partial<Record<BedSlot, BedWant | null>>,
	hush: {} as Record<string, Hush>,
	noMusic: {} as Record<string, boolean>,
	duck: {} as Record<string, boolean>
};
/** the radio as the 📻 button and its panel show it (the engine writes it): `held` says why it waits */
export const radioState = $state({ on: false, i: -1, held: '' as '' | 'hall' | 'off', talk: '', ready: false });

let eng: Engine | null = null;
let engP: Promise<Engine | null> | null = null;
let primed = false;
let lastTap = 0;
/** the last tap or key anywhere (performance.now()): money that moves just after one is the player's doing */
let lastGesture = -1e9;
const devLog: string[] = [];
const note = (s: string) => {
	if (dev && devLog.push(s) > 400) devLog.splice(0, 100);
};

export const soundPrefs = (): SoundPrefs => {
	loadDevicePrefs();
	return devicePrefs.sound;
};
/** some sound can be heard: the master switch on and a volume above 0 */
export function soundLive(): boolean {
	const p = soundPrefs();
	return p.on && (p.fx > 0 || p.amb > 0 || p.music > 0);
}
export const hushLevel = (): Hush => Math.max(0, ...Object.values(want.hush)) as Hush;
export const recentGesture = (ms: number) => performance.now() - lastGesture < ms;

const sync = () => eng?.sync();
export function sfx(id: string, o?: SfxOpts) {
	if (eng) eng.sfx(id, o);
	else if (engP) {
		// the engine is loading (this tap, or the one just before): the sound plays if it comes in time
		const t0 = performance.now();
		void engP.then((e) => (e && performance.now() - t0 < 600 ? e.sfx(id, o) : note(`drop:${id}:late`)));
	} else note(`drop:${id}:off`);
}
export function bed(slot: BedSlot, w: BedWant | string | null) {
	const next = typeof w === 'string' ? { id: w } : w;
	const cur = want.beds[slot];
	if (cur?.id === next?.id && cur?.gain === next?.gain && cur?.rate === next?.rate) return;
	want.beds[slot] = next;
	sync();
}
export function hush(key: string, level: Hush) {
	if ((want.hush[key] ?? 0) === level) return;
	if (level) want.hush[key] = level;
	else delete want.hush[key];
	sync();
}
export function noMusic(key: string, on: boolean) {
	if (!!want.noMusic[key] === on) return;
	if (on) want.noMusic[key] = true;
	else delete want.noMusic[key];
	sync();
}
export function duck(key: string, on: boolean) {
	if (!!want.duck[key] === on) return;
	if (on) want.duck[key] = true;
	else delete want.duck[key];
	sync();
}
let stepN = 0;
/** a footstep on a surface (three takes in turn, the pace a little different each time) */
export function step(surface: Surface, run = false) {
	sfx(`foot_${surface}_${(stepN++ % 3) + 1}`, { gain: run ? 1 : 0.75, rate: 0.94 + Math.random() * 0.12 });
}
/** a task's stars: one chime each, rising */
export function stars(n: number) {
	for (let i = 0; i < Math.min(3, n); i++) sfx('task_star', { delay: i * 0.18, rate: 1 + i * 0.12 });
}
/** this device's sound settings, changed and applied (call it from a tap: turning sound on unlocks it there) */
export function setSound(part: Partial<SoundPrefs>) {
	writeSound(part);
	unlock();
	sync();
}
/** the engine, loaded now when sound is live (the radio panel opens from a tap); null while sound is off */
export function engine(): Promise<Engine | null> {
	unlock();
	return eng ? Promise.resolve(eng) : (engP ?? Promise.resolve(null));
}
export const engineNow = (): Engine | null => eng;

function unlock() {
	if (typeof document === 'undefined' || document.hidden || !soundLive()) return;
	const c = audioContext();
	if (!c) return;
	if (c.state !== 'running') c.resume().catch(() => {});
	if (!primed) {
		primed = true;
		// a sound started inside the tap (older iPhones unlock only on one)
		try {
			const s = c.createBufferSource();
			s.buffer = c.createBuffer(1, 1, 22050);
			s.connect(c.destination);
			s.start(0);
		} catch {
			/* nothing to prime */
		}
	}
	engP ??= import('./audio.ts')
		.then((m) => {
			eng = m.createEngine(c, want, soundPrefs, radioState, note);
			radioState.ready = true;
			eng.sync();
			return eng;
		})
		.catch(() => {
			engP = null;
			return null;
		});
}

const TAP = 'button,a[href],[role="button"],[role="switch"],[role="tab"],[role="menuitem"],summary,select,input[type="checkbox"],input[type="radio"]';
const BACK = /^(‹|←|✕|×)|\b(close|back|cancel|dismiss|not now)\b/i;
function onTap(e: Event) {
	lastGesture = performance.now();
	unlock();
	if (e.type !== 'click' || !(eng || engP)) return;
	const t = (e.target as Element | null)?.closest?.(TAP) as HTMLButtonElement | null;
	if (!t || t.disabled || t.closest('[data-sound="off"]')) return;
	if (lastGesture - lastTap < 70) return;
	lastTap = lastGesture;
	const words = t.getAttribute('aria-label') ?? (t.textContent ?? '').trim().slice(0, 16);
	sfx(BACK.test(words) ? 'ui_back' : 'ui_tap', { gain: 0.7 });
}

let installed = false;
/** the unlock, the light tap on buttons, the hidden tab and recordings (once per page; /play's layout and any stage call it) */
export function installSound() {
	if (installed || typeof window === 'undefined') return;
	installed = true;
	for (const t of ['pointerup', 'touchend', 'keydown', 'click']) window.addEventListener(t, onTap, { capture: true, passive: true });
	document.addEventListener('visibilitychange', () => eng?.visible(!document.hidden));
	// a voice note being recorded: the game goes silent (its sounds would be in the recording)
	window.addEventListener('japa:vn-recording', (e) => hush('rec', (e as CustomEvent<{ on?: boolean }>).detail?.on ? 2 : 0));
	if (dev)
		(window as unknown as { __sound: unknown }).__sound = {
			state: () => ({ live: soundLive(), ctx: contextIfAny()?.state ?? null, hush: hushLevel(), want: JSON.parse(JSON.stringify(want)), radio: { ...radioState }, ...(eng?.debug() ?? { engine: false }) }),
			sfx,
			log: devLog
		};
}
