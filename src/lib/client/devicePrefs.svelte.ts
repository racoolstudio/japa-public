/**
 * This device's work settings (docs/WORK-SPEC.md §7.7, O3): "Narrate shift" and "Work clothes on shift" live in
 * localStorage (every access in try/catch); the first load reads them (the base venue dresses your figure for work), the
 * rest of the shift code (tasks.svelte.ts) is loaded only when a shift view shows.
 */

const NARRATE_KEY = 'japa:narrate';
const CLOTHES_KEY = 'japa:workClothes';
const read = (k: string): boolean => {
	try {
		return localStorage.getItem(k) !== 'off';
	} catch {
		return true;
	}
};
const write = (k: string, on: boolean) => {
	try {
		localStorage.setItem(k, on ? 'on' : 'off');
	} catch {
		/* private mode: the setting lasts this page */
	}
};
/**
 * WALK MODE (owner, 14 Oct): 🎮 Walk or 👆 Tap in every interior, remembered on this device; Tap until you switch
 * (screen readers keep Tap and the All actions list); `walkHint` once the one-time "Try Walk mode" has shown
 */
const WALK_KEY = 'japa:walk';
const WALK_HINT_KEY = 'japa:walkHint';
const readStr = (k: string): string | null => {
	try {
		return localStorage.getItem(k);
	} catch {
		return null;
	}
};
const writeStr = (k: string, v: string) => {
	try {
		localStorage.setItem(k, v);
	} catch {
		/* private mode: the setting lasts this page */
	}
};
/**
 * SOUND (owner, 15 Oct): this device's sound, in one key (JSON): `on` the master switch, then the music (the radio),
 * effects and ambience volumes, 0 to 1. A first visit has effects and ambience on at a gentle level and the music's
 * volume ready for the radio, which stays off until the player starts it; with Data Saver on, ambience starts at 0
 * (its loops are the biggest files). sound.svelte.ts reads these; setSound() writes them.
 */
const SOUND_KEY = 'japa:sound';
export interface SoundPrefs {
	on: boolean;
	music: number;
	fx: number;
	amb: number;
}
const vol = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);
function readSound(): SoundPrefs {
	let saveData = false;
	try {
		saveData = (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData === true;
	} catch {
		saveData = false;
	}
	const d: SoundPrefs = { on: true, music: 0.7, fx: 0.7, amb: saveData ? 0 : 0.7 };
	try {
		const j = JSON.parse(localStorage.getItem(SOUND_KEY) ?? 'null') as Partial<SoundPrefs> | null;
		if (j && typeof j === 'object') return { on: j.on !== false, music: vol(j.music, d.music), fx: vol(j.fx, d.fx), amb: vol(j.amb, d.amb) };
	} catch {
		/* no storage: the defaults */
	}
	return d;
}
/** this device's work settings; on by default; `load()` reads storage (never during SSR) */
export const devicePrefs = $state({ narrate: true, clothes: true, walk: false, walkHint: false, loaded: false, sound: { on: true, music: 0.7, fx: 0.7, amb: 0.7 } as SoundPrefs });
/** changes this device's sound settings and remembers them (sound.svelte.ts setSound also applies them) */
export function writeSound(part: Partial<SoundPrefs>) {
	loadDevicePrefs();
	const s = devicePrefs.sound;
	const next: SoundPrefs = { on: part.on ?? s.on, music: vol(part.music, s.music), fx: vol(part.fx, s.fx), amb: vol(part.amb, s.amb) };
	devicePrefs.sound = next;
	writeStr(SOUND_KEY, JSON.stringify(next));
}
export function loadDevicePrefs() {
	if (devicePrefs.loaded || typeof window === 'undefined') return;
	devicePrefs.loaded = true;
	devicePrefs.narrate = read(NARRATE_KEY);
	devicePrefs.clothes = read(CLOTHES_KEY);
	devicePrefs.walk = readStr(WALK_KEY) === 'on';
	devicePrefs.walkHint = readStr(WALK_HINT_KEY) === 'seen';
	devicePrefs.sound = readSound();
}
/** Walk mode on this device (off: Tap mode) */
export function setWalk(on: boolean) {
	loadDevicePrefs();
	devicePrefs.walk = on;
	writeStr(WALK_KEY, on ? 'on' : 'off');
	// a switch counts as having seen the hint
	walkHintSeen();
}
/** the one-time "Try Walk mode" hint has shown (or Walk was tried): never again on this device */
export function walkHintSeen() {
	loadDevicePrefs();
	if (devicePrefs.walkHint) return;
	devicePrefs.walkHint = true;
	writeStr(WALK_HINT_KEY, 'seen');
}
/** "Narrate shift" (§7.2, §8.1): beat and event lines in the card's live region */
export function setNarrate(on: boolean) {
	loadDevicePrefs();
	devicePrefs.narrate = on;
	write(NARRATE_KEY, on);
}
/** "Work clothes on shift" (§2.9, O3): read by the routine (R1/R2 `dressForWork`) */
export function setWorkClothes(on: boolean) {
	loadDevicePrefs();
	devicePrefs.clothes = on;
	write(CLOTHES_KEY, on);
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('japa:workclothes', { detail: on }));
}
/** for the routine: work clothes go on at the post unless this device turned them off */
export function workClothesOn(): boolean {
	loadDevicePrefs();
	return devicePrefs.clothes;
}
