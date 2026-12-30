/**
 * The first-day coach's memory (beginner guide). One record per account on this device, in localStorage
 * (`japa:coach:<handle>`, every access in try/catch): `s` is 'on' (running, `i` is the step to resume), 'skipped' or
 * 'done'. A new player has none, which starts the tour. "Show me around" (the checklist, the guide page, the
 * `?tour=1` link) starts it again at step 1. `japa:coach-off` is a device kill switch for the test suite.
 */
export type CoachRec = { s: 'on' | 'skipped' | 'done'; i: number };

const key = (handle: string) => `japa:coach:${handle.toLowerCase()}`;

export function coachRead(handle: string): CoachRec | null {
	try {
		const j = JSON.parse(localStorage.getItem(key(handle)) ?? 'null') as Partial<CoachRec> | null;
		if (j && (j.s === 'on' || j.s === 'skipped' || j.s === 'done')) return { s: j.s, i: Math.max(0, Math.floor(Number(j.i) || 0)) };
	} catch {
		/* no storage */
	}
	return null;
}

export function coachWrite(handle: string, rec: CoachRec) {
	try {
		localStorage.setItem(key(handle), JSON.stringify(rec));
	} catch {
		/* private mode: the tour lasts this page */
	}
}

export function coachDisabled(): boolean {
	try {
		return localStorage.getItem('japa:coach-off') === '1';
	} catch {
		return false;
	}
}

/** "Show me around": anything on the map page that listens bumps to start over */
export const coachAsk = $state({ nonce: 0 });
export function requestTour() {
	coachAsk.nonce++;
}
