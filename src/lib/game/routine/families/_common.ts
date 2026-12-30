/**
 * Shared authoring helpers for the routine families (WORK-SPEC §2.16, builder R2). Pure data, no three.js.
 *
 * Conventions every family follows:
 * - Points are metres in the venue's own frame (x east, z south; the back walls north and west), the same frame as
 *   venue3d.ts's slots. Venues are never mirrored (only lots are), and workrooms are plain templates.
 * - Yaw: 0 faces +z (south, towards the default camera side), PI north, PI/2 east, −PI/2 west (venue3d's convention).
 * - Every routine names `front` (where a customer stands to be served), `q1`, `q2` (the queue behind, 0.8 m steps) and
 *   `in` (where people appear; its path to `front` is at most 7 m, checked by scripts/venue-rules.ts).
 * - Beat ids are fixed: W's bubble pools (`routine/lines/<file>.ts`) are keyed by them.
 * - `now` labels are standard English, at most 40 characters; `sr` sentences at most 120 (venue-rules checks both).
 */
import type { SimClip } from '../../../sim/contract.ts';
import type { TaskKind } from '../../tasks.ts';
import type { Beat, Routine, Station } from '../types.ts';

/** a rush window on the city's clock (§2.8): local minutes; days 0 Sunday … 6 Saturday; monthDay 25 = the 25th to the month's end */
export type RushWindow = NonNullable<Routine['rush']>[number];
/** a routine as R2 writes it (R1's Routine: rush, night, drive and Station.seat / floor are in types.ts since 19:08) */
export type RoutineData = Routine;

export const S = 0, N = Math.PI, E = Math.PI / 2, W = -Math.PI / 2;

/** an absolute point in the venue's frame, facing `yaw` */
export const P = (x: number, z: number, yaw?: number, o: { seat?: number; floor?: number } = {}): Station => ({ at: [x, z], ...(yaw !== undefined ? { yaw } : {}), ...o }) as Station;
/** a template slot (its approach point, its seat and facing) */
export const SL = (slot: Station['slot'], i = 0, yaw?: number): Station => ({ slot, i, ...(yaw !== undefined ? { yaw } : {}) }) as Station;

type BeatOpts = Omit<Partial<Beat>, 'id' | 's' | 'at' | 'clip' | 'now' | 'sr'>;
/** a beat: id, seconds (one number or [min, max]), station, clip, the Now label, the screen-reader sentence */
export function beat(id: string, s: number | [number, number], at: string, clip: SimClip, now: string, sr?: string, o: BeatOpts = {}): Beat {
	return { id, s: typeof s === 'number' ? [s, s] : s, at, clip, now, ...(sr ? { sr } : {}), ...o } as Beat;
}
/** the customer at `front` takes part in this beat (the routine holds it while a task holds them) */
export const front = (clip: SimClip, hosts?: TaskKind[], o: BeatOpts = {}): BeatOpts => ({ who: 'customer', needsFront: true, them: { at: 'front', clip }, ...(hosts ? { hosts } : {}), ...o });
/** the customer at `front` walks out (to `in`); q1 steps up */
export const leaves: BeatOpts = { who: 'customer', them: { at: 'in', clip: 'walk' } };

/**
 * The hold beat (§2.16): you at the main station facing `front`, `talk`; the customer at `front` in `idle` with a "…"
 * bubble. `word` is the family's word for the person served (customer, patient, guest, passenger, visitor).
 */
export function holdBeat(at: string, word = 'customer', clip: SimClip = 'talk', sr?: string): Beat {
	return beat('hold', [4, 6], at, clip, `Serving a ${word}`, sr ?? `You turn to the ${word} in front of you.`, { who: 'customer', needsFront: true, them: { at: 'front', clip: 'idle' } });
}
/** a one-beat open: you arrive at your post (0:00 to 0:20) */
export const arrive = (at: string, now: string, sr: string, clip: SimClip = 'idle', o: BeatOpts = {}): Beat => beat('arrive', [16, 20], at, clip, now, sr, o);
/** the close beat (11:30 to 12:00): one wrap-up per family */
export const closing = (at: string, clip: SimClip, now: string, sr: string, o: BeatOpts = {}): Beat => beat('close', [26, 30], at, clip, now, sr, o);

/** local minutes */
export const hm = (h: number, m = 0) => h * 60 + m;
