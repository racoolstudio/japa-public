/**
 * The routine: the scene of a shift (docs/WORK-SPEC.md §2). Data shapes only: pure, no three.js, no server state.
 * Builder R1 owns this file; R2 writes the routines (`routine/families/<family>.ts`, `ROUTINES`), W the bubble pools
 * (`routine/lines/<file>.ts`, `export default`). The scheduler is schedule.ts, the 3D runtime scene/routine3d.ts.
 */
import type { SimClip, SlotName, VenueTemplate, VenueVariant } from '../../sim/contract.ts';
import type { EventKey, TaskKind } from '../tasks.ts';
import type { Look } from '../avatar.ts';
import type { City } from '../types.ts';

export type PropKey = 'pos' | 'cash' | 'nylon' | 'carton' | 'tray' | 'cup' | 'plate' | 'bowl' | 'spoon' | 'clipboard'
	| 'file' | 'files' | 'mic' | 'ticket' | 'mirror' | 'torch' | 'phone' | 'kettle' | 'tripodPhone';
export const PROP_KEYS: readonly PropKey[] = ['pos', 'cash', 'nylon', 'carton', 'tray', 'cup', 'plate', 'bowl', 'spoon', 'clipboard', 'file', 'files', 'mic', 'ticket', 'mirror', 'torch', 'phone', 'kettle', 'tripodPhone'];
/** props held in front with both hands (actor.hold('both')); the rest go in one hand */
export const TWO_HAND: ReadonlySet<PropKey> = new Set<PropKey>(['carton', 'tray', 'files']);

/**
 * a point: a slot (with index), or an offset from another station in that station's own frame. `{ slot, i }` resolves to the
 * slot's approach point (ax, az) and takes its seat, floor and yaw; `{ at: [x, z] }` is a point in the venue's frame.
 * `seat`: the seat height when a seated clip plays at a free point (the POS plastic chair); `floor`: a raised stage
 */
export interface Station { slot?: SlotName; i?: number; at?: [number, number]; from?: string; off?: [number, number]; yaw?: number; seat?: number; floor?: number }
export interface Dressing { kind: 'piece' | 'helper' | 'prop'; name: string; at: string | [number, number]; yaw?: number; level?: number }
export interface Beat {
	id: string;
	/** seconds, min and max; the seed picks */
	s: [number, number];
	at: string;
	clip: SimClip;
	hold?: { R?: PropKey; L?: PropKey };
	who?: 'customer' | 'coworker' | 'regular';
	them?: { at: string; clip: SimClip; hold?: { R?: PropKey } };
	/** the beat uses the customer at `front` (it waits while a task holds that customer) */
	needsFront?: true;
	/** the card's Now label, ≤ 40 characters, e.g. "Serving a customer" */
	now: string;
	/** the screen-reader sentence, standard English, ≤ 120 characters; absent = no announcement */
	sr?: string;
	/** the task kinds this beat can stage (§2.18) */
	hosts?: TaskKind[];
	/** runs in 1 cycle of n */
	every?: number;
}
export interface Routine {
	key: string;
	/** a workroom built behind a yard door (§2.12) */
	room?: { template: VenueTemplate; variant: VenueVariant; sign: string };
	clothes?: Partial<Look>;
	stations: Record<string, Station>;
	dress?: Dressing[];
	open: Beat[];
	cycle: Beat[];
	close: Beat[];
	/** the beat used when a task's kind matches no cycle beat: you at the main station facing `front` */
	hold: Beat;
	variants?: { every: number; replaces: string; beat: Beat }[];
	cast: { customers: 0 | 1 | 2 | 3; coworker?: { look: Partial<Look>; at: string; clip: SimClip }; regulars?: string[] };
	events: EventKey[];
	/** key into routine/lines (W's bubble pools) */
	lines: string;
	levels?: Partial<Record<1 | 2 | 3 | 4 | 5, Partial<Omit<Routine, 'key' | 'levels'>>>>;
	/** the stations the camera frames (§2.14) */
	zone: string[];
	/** when rush hour can happen (§2.8), in the city's local time: minutes from..to, on these weekdays (0 Sunday), or from this day of the month to its end */
	rush?: { from: number; to: number; days?: number[]; monthDay?: number }[];
	/** the view forces night lighting whatever the clock says (the care home's night shift, §2.11) */
	night?: true;
	/** a drive job: this is its base-venue scene (the rank, the fleet owner); the road is the drive view's (§2.15) */
	drive?: true;
}

export type Speaker = 'you' | 'them' | 'coworker';
/**
 * A bubble pool (W): beat id → speaker → lines (each ≤ 70 characters, ≤ 60 where it can). Special keys: '@good' and '@ok'
 * (the thank-you after a task, said by them), '@hold' (them while a task holds them; default "…"), '@nepa', '@nepaBack',
 * '@rush', '@rain', '@winter' (event bubbles, any speaker).
 * A lines file (`routine/lines/<file>.ts`) does `export default` a `Record<string, LinePool>` keyed by routine key, plus
 * '*' shared by every key in the file; `lines/common.ts` is keyed by city (plus '*').
 */
export type LinePool = Record<string, Partial<Record<Speaker, string[]>>>;
export type LinesFile = Record<string, LinePool>;
export type CommonLines = Partial<Record<City | '*', LinePool>>;

/** one stretch of the timeline: a beat from t0 to t1 (seconds since the shift started) */
export interface Entry { t0: number; t1: number; beat: Beat; cycle: number; event?: EventKey; bubble?: { who: Speaker; line: string } }
/** a seeded world event: from t0 to t1 (seconds since the shift started) */
export interface WorldEvent { key: EventKey; t0: number; t1: number }
/** who is served in a cycle: they reach `front` at `arrive` and walk out after `leave` (seconds); a regular's NPC key */
export interface Visit { cycle: number; arrive: number; leave: number; regular?: string }
export interface Timeline {
	key: string;
	seed: number;
	/** the shift's own length, seconds */
	len: number;
	/** where the close starts, seconds */
	close: number;
	entries: Entry[];
	events: WorldEvent[];
	/** one per cycle that has a customer, in order */
	visits: Visit[];
	/** the card's Now line when the routine has its own words for a time (a drive shift's base: "Out on a run to Yaba") */
	now?: (t: number) => string;
}
