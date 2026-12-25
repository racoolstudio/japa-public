/**
 * Who drives, in what, and the running shift's drive (docs/WORK-SPEC.md §2.15): the small part of drive.ts that the /play
 * page and the base venue need on the first load (is this shift a drive shift?). The timeline itself (`drivePlan` and
 * the rest) stays in drive.ts, which is loaded with the drive view; drive.ts re-exports all of this.
 */
import { taskJobKey } from './tasks.ts';
import type { City, Phase, PlayerState } from './types.ts';

// ---------------------------------------------------------------- who drives, in what

/** what carries you on the map: the okada, the keke (you up front), the danfo (`bus` on the map), a sedan, a moped (the
 *  okada tinted dark with a delivery box) */
export type DriveVehicle = 'okada' | 'keke' | 'danfo' | 'sedan' | 'moped';
/**
 * how a job works the road: `ride` loads passengers at the rank (okada, keke); `bus` loads at the park and stops at the
 * named places (danfo); `hail` drives to a pickup pin for one passenger (ride-hail, rideshare); `food` collects at a food
 * lot and hands over at a door (delivery)
 */
export type DriveTrade = 'ride' | 'bus' | 'hail' | 'food';
export interface DriveStyle {
	vehicle: DriveVehicle;
	trade: DriveTrade;
	/** passengers drawn on the vehicle at most (the okada's pillion, the keke's bench); 0: none shown (inside a car, food) */
	seats: number;
}
const STYLE: Record<string, Partial<Record<number, DriveStyle>>> = {
	okada: {
		1: { vehicle: 'okada', trade: 'ride', seats: 1 },
		2: { vehicle: 'keke', trade: 'ride', seats: 3 },
		3: { vehicle: 'danfo', trade: 'bus', seats: 0 },
		4: { vehicle: 'sedan', trade: 'hail', seats: 0 }
	},
	abjKeke: { 1: { vehicle: 'keke', trade: 'ride', seats: 3 }, 2: { vehicle: 'keke', trade: 'ride', seats: 3 } },
	'london:delivery': { 1: { vehicle: 'moped', trade: 'food', seats: 0 } },
	'toronto:uber': { 1: { vehicle: 'sedan', trade: 'food', seats: 0 } },
	'houston:uber': { 1: { vehicle: 'sedan', trade: 'hail', seats: 0 } }
};
/** the five drive jobs (routine keys) */
export const DRIVE_KEYS: readonly string[] = Object.keys(STYLE);
export const lvl5 = (n: number) => Math.max(1, Math.min(5, Math.floor(Number.isFinite(n) ? n : 1)));
/**
 * The drive style of a routine key at a level, or null when that shift does not drive (okada L5 and abjKeke L3-5 play the
 * fleet owner's yard in the base venue). The abroad jobs have no ladder: every level drives the same.
 */
export function driveStyle(key: string | null, lvl: number): DriveStyle | null {
	if (!key || !Object.hasOwn(STYLE, key)) return null;
	const by = STYLE[key];
	return by[lvl5(lvl)] ?? (key.includes(':') ? (by[1] ?? null) : null);
}
/** the routine key when this shift plays on the map (U routes watchShift and the clock-in result to follow mode, §2.15) */
export function driveKey(phase: Phase, city: City, job: string, lvl: number): string | null {
	const key = taskJobKey(phase, city, job);
	return driveStyle(key, lvl) ? key : null;
}
/** does this shift play on the map: okada L1-4, abjKeke L1-2, london:delivery, toronto:uber, houston:uber */
export const drivesOnMap = (phase: Phase, city: City, job: string, lvl: number): boolean => driveKey(phase, city, job, lvl) !== null;

/** what CityScene needs to lay out a drive (and what /dev/map builds by hand); `skew` = server clock minus this device's */
export interface DriveShift {
	phase: Phase;
	city: City;
	job: string;
	lvl: number;
	handle: string;
	startedAt: number;
	endsAt: number;
	skew?: number;
	/** dev pages: the server's clock itself (a held or sped-up shift, /dev/map); default Date.now() + skew */
	clock?: () => number;
}
/**
 * The drive of the player's running shift, or null (no shift, or a job that does not drive at this level). The page passes
 * it to CityScene's `drive` prop; `skew` is the server's clock minus this device's (data.view.now − Date.now() at load).
 */
export function driveShift(p: Pick<PlayerState, 'phase' | 'city' | 'handle' | 'shift' | 'job' | 'jobLevel'>, skew = 0): DriveShift | null {
	const sh = p.shift;
	if (!sh) return null;
	const lvl = sh.lvl ?? (p.phase === 'ng' && p.job === sh.job ? p.jobLevel : 1);
	if (!drivesOnMap(p.phase, p.city, sh.job, lvl)) return null;
	return { phase: p.phase, city: p.city, job: sh.job, lvl, handle: p.handle, startedAt: sh.startedAt, endsAt: sh.endsAt, skew };
}
