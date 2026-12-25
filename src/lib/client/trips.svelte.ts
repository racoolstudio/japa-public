/**
 * TRIPS ON THE MAP (beginner guide, 15 Oct: "the bike just teleports").
 *
 * Why a trip can look instant, found in CityScene.startTrip and +page.svelte:
 *  1. the phone's own "Reduce motion" (prefers-reduced-motion, also set by some battery savers): the trip becomes a
 *     300 ms crossfade, by design, and the player was never told. Now a device setting (Me, Trips) can turn the ride
 *     back on for Japa only, and the first instant trip says so.
 *  2. a tap, drag, wheel or key on the map skips the ride: a thumb still down from Go, or a map drag, ended it at once.
 *     CityScene now ignores input for the first 1.5 s.
 *  3. the animation was 2 s for a short hop (contract tripMs clamps 2 to 5 s) and 600 ms of that went in the first
 *     camera ease and the vehicle growing in. `visibleMs` floors the ride at 3.2 s (6.5 s at most) on the client;
 *     the contract and the server do not change, and Skip › still jumps ahead.
 * The low graphics tier does not skip trips (it only lowers the drive view's follow rate).
 */
const KEY = 'japa:trips';

export type TripAnim = 'auto' | 'on' | 'off';
export const tripPrefs = $state({ mode: 'auto' as TripAnim, loaded: false });

export function loadTripPrefs() {
	if (tripPrefs.loaded || typeof window === 'undefined') return;
	tripPrefs.loaded = true;
	try {
		const v = localStorage.getItem(KEY);
		if (v === 'on' || v === 'off') tripPrefs.mode = v;
	} catch {
		/* no storage: follow the phone */
	}
}

// read once, on the client, as the module loads (never inside a $derived)
loadTripPrefs();

/** the phone asks for no motion */
export const osReducesMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** trips play as a short fade (true) or ride across the map (false): the Me switch wins, else the phone's setting */
export function tripsInstant(): boolean {
	// pure: it runs inside $derived, where state may not be written (the stored choice is read when this module loads)
	if (tripPrefs.mode === 'on') return false;
	if (tripPrefs.mode === 'off') return true;
	return osReducesMotion();
}

/** Me, Trips: switch the ride on or off for this device */
export function setTripAnim(on: boolean) {
	loadTripPrefs();
	tripPrefs.mode = on ? 'on' : 'off';
	try {
		localStorage.setItem(KEY, tripPrefs.mode);
	} catch {
		/* private mode: it lasts this page */
	}
}

export const TRIP_MIN_MS = 3200;
export const TRIP_MAX_MS = 6500;
/** a ride is on screen for at least a few seconds (a 0.3 km hop was 2 s) and never past 6.5 s */
export const visibleMs = (ms: number) => Math.min(TRIP_MAX_MS, Math.max(TRIP_MIN_MS, ms));

/** the first instant trip of a tab says why (once per tab) */
export function tellInstantOnce(): boolean {
	try {
		if (sessionStorage.getItem('japa:tripsTold') === '1') return false;
		sessionStorage.setItem('japa:tripsTold', '1');
	} catch {
		/* private mode: it may repeat on reload, which is fine */
	}
	return true;
}
