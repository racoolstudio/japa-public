/**
 * The drive view's timeline (docs/WORK-SPEC.md §2.15; builder D): what a driver does on the city map during a shift.
 * Pure, seeded like the routine (§2.1: hash32 of handle, startedAt, the routine key and the level), no three.js, no DOM,
 * no server state: two devices showing the same shift show the same vehicle at the same pin at the same second.
 *
 * A shift is a chain of runs from the base (the shift's place: `p.at` never moves, §2.15 "the drive is presentation"):
 * a wait at the rank, a pickup (the first passenger of the shift gets on at the base; the rank jobs keep loading at the
 * base, the delivery and ride-hail jobs drive to a pickup pin), a leg to the drop-off pin, the drop-off, then either a leg
 * to the next pickup or a leg back to the base. Each leg plays over 25 to 45 s (longer for a longer way), a pickup stop
 * 6 to 10 s, a drop-off 5 to 8 s, a wait at the rank 10 to 20 s; the last run reaches the base at `endsAt`.
 *
 * Pins are the city's places and lots among the 10 nearest the base (seeded picks; per trade: food lots for pickups and
 * doors for drops in food delivery, the named places for the danfo's stops). No pin whose name `hasBanned` flags, and pin
 * labels go through `neutralPlaceName` (banned.ts), so no Now line names a real brand.
 *
 * The map (CityScene, `drive()`), the base venue (R1: rank or out, `driveBeat`) and the card (`DriveState.now`) all read
 * this one plan. venue-rules checks it (§11.2.1): legs between valid pins, no banned pin, the last run home at `endsAt`.
 */
import { ABROAD_JOBS, NG_JOBS } from './config.ts';
import { PLACES } from './places.ts';
import { isResidential, lotById, lotsOf, type Lot, type LotCat } from './lots.ts';
import { placeKm } from './location.ts';
import { hasBanned, neutralPlaceName } from './banned.ts';
import { hash32 } from './money.ts';
import { driveStyle, lvl5, type DriveShift, type DriveStyle, type DriveTrade } from './driveCore.ts';
import { taskJobKey } from './tasks.ts';
import type { City, Phase, PlayerState } from './types.ts';

// ---------------------------------------------------------------- who drives, in what (driveCore.ts: loaded on the first load)

export * from './driveCore.ts';

/** the shift's place (the base): the job's own place in config (Ojuelegba, Gwagwalada, Peckham Rye, Downtown) */
export function driveBase(phase: Phase, city: City, job: string): string | null {
	if (phase === 'ng') return Object.hasOwn(NG_JOBS, job) ? NG_JOBS[job].place : null;
	const by = ABROAD_JOBS[city];
	return by && Object.hasOwn(by, job) ? by[job].place : null;
}

// ---------------------------------------------------------------- the timeline's shape

/** a stretch of the shift: a stop at a pin, or a leg between two pins (t0, t1: seconds since startedAt) */
export interface DriveSeg {
	kind: 'rank' | 'pickup' | 'drop' | 'leg';
	/** where it happens (a stop) or where the leg starts */
	at: string;
	/** a leg's end (equal to `at` for a stop) */
	to: string;
	t0: number;
	t1: number;
	/** the run it belongs to (0-based) */
	run: number;
	/** a leg: the passengers (or the order) aboard, 0 on the way to a pickup or back; a pickup: aboard when it ends. The map
	 *  draws at most the style's `seats` of them (none inside a car) */
	pax: number;
	/** a leg back to the base */
	back?: true;
	/** the index of this leg among the shift's legs (legs only) */
	leg?: number;
}
export interface DrivePlan {
	key: string;
	lvl: number;
	city: City;
	base: string;
	style: DriveStyle;
	seed: number;
	/** the shift's own length, seconds */
	len: number;
	segs: DriveSeg[];
	/** the legs only, in order (each one's `leg` is its index here) */
	legs: DriveSeg[];
	runs: number;
	/** every pin the plan uses (the base first) and its label in Now lines */
	pins: Record<string, string>;
}

/** the timing of §2.15 (seconds) */
export const DRIVE = {
	leg: [25, 45] as const,
	pickup: [6, 10] as const,
	drop: [5, 8] as const,
	rank: [10, 20] as const,
	/** the nearest this many pins (after the trade's filter) are the candidates */
	near: 10,
	/** a pin closer to the base than this (km) is no run at all */
	minKm: 0.25,
	/** a drop chains on to the next pickup at most this many times before the run goes back to the rank */
	chainMax: 1,
	/** how far the plan may stretch or squeeze a leg's natural length to fill the shift */
	legFit: [0.85, 1.15] as const
};

/** mulberry32 */
function rng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
const between = (r: () => number, [a, b]: readonly [number, number]) => a + r() * (b - a);

// ---------------------------------------------------------------- pins

interface Cand { id: string; km: number; label: string; venue: boolean; cat: LotCat | null }
const FOOD: ReadonlySet<LotCat> = new Set<LotCat>(['eatery', 'grill']);
const DOORS: Record<string, ReadonlySet<LotCat>> = {
	// London: a door (houses and flats), an office, a market, a clinic
	'london:delivery': new Set<LotCat>(['house', 'flats', 'compound', 'tower', 'office', 'officeTower', 'market', 'clinic']),
	// Toronto: the towers (condos and offices), a clinic
	'toronto:uber': new Set<LotCat>(['tower', 'flats', 'officeTower', 'office', 'clinic', 'market'])
};
/** places a two-wheeler or a keke does not go (the airport road): only the cars take them */
const isAirport = (city: City, id: string) => !!(PLACES[city] ?? []).find((p) => p.id === id)?.widgets?.includes('japa');

/** a pin's word in a Now line: a residential lot by its district ("Yaba"), a named lot or a place by its neutral name */
function labelOf(city: City, id: string): string {
	const lot = lotById(city, id);
	if (lot && isResidential(lot)) return lot.district;
	return neutralPlaceName(city, id);
}
/** "Driving to {label}" in at most 40 characters (§11.2.6): the district when the name is too long, else a cut at a word */
export function fitLine(head: string, label: string, alt?: string): string {
	const s = `${head}${label}`;
	if (s.length <= 40) return s;
	if (alt && `${head}${alt}`.length <= 40) return `${head}${alt}`;
	const room = 40 - head.length - 1;
	const cut = label.slice(0, room).replace(/\s+\S*$/, '');
	return `${head}${cut || label.slice(0, room)}…`;
}

/** the candidates for this job, nearest first: [pickups, drops] */
function candidates(key: string, style: DriveStyle, city: City, base: string): [Cand[], Cand[]] {
	const all: Cand[] = [];
	const ok = (id: string, name: string) => id !== base && id !== 'home' && !hasBanned(name) && !hasBanned(neutralPlaceName(city, id));
	for (const p of PLACES[city] ?? []) {
		if (!ok(p.id, p.name)) continue;
		if (style.vehicle !== 'sedan' && isAirport(city, p.id)) continue;
		all.push({ id: p.id, km: placeKm(city, base, p.id), label: labelOf(city, p.id), venue: true, cat: null });
	}
	for (const l of lotsOf(city) as readonly Lot[]) {
		const label = labelOf(city, l.id);
		if (!ok(l.id, label)) continue;
		all.push({ id: l.id, km: placeKm(city, base, l.id), label, venue: false, cat: l.cat });
	}
	const near = (xs: Cand[]) => xs.filter((c) => c.km >= DRIVE.minKm).sort((a, b) => a.km - b.km || (a.id < b.id ? -1 : 1)).slice(0, DRIVE.near);
	if (style.trade === 'food') {
		const doors = DOORS[key] ?? DOORS['london:delivery'];
		return [near(all.filter((c) => c.cat && FOOD.has(c.cat))), near(all.filter((c) => c.cat && doors.has(c.cat)))];
	}
	if (style.trade === 'bus') {
		const stops = near(all.filter((c) => c.venue));
		return [stops, stops];
	}
	if (style.trade === 'hail') {
		// one passenger, longer trips: picked up nearby, dropped at the named places further out ("to the island")
		return [near(all), near(all.filter((c) => c.venue))];
	}
	return [near(all), near(all)];
}

// ---------------------------------------------------------------- the plan

/** hash32(handle:startedAt:key:lvl:drive): the routine's seed rule (§2.1), its own stream */
export const driveSeed = (handle: string, startedAt: number, key: string, lvl: number) => hash32(`${handle}:${startedAt}:${key}:${lvl}:drive`);

/** a leg's natural length (s) for a crow distance (km): 25 s round the corner, 45 s across town; ±2 s of the seed's */
const legS = (km: number, r: () => number) => Math.max(DRIVE.leg[0], Math.min(DRIVE.leg[1], 25 + 4 * km + (r() - 0.5) * 4));

/**
 * Lays out the whole shift once (§2.15). `startedAt` and `endsAt` are server times (ms); times in the plan are seconds
 * since `startedAt`. Null when the shift does not drive or its base is not a place of the city.
 */
export function drivePlan(s: DriveShift): DrivePlan | null {
	const key = taskJobKey(s.phase, s.city, s.job);
	const style = driveStyle(key, s.lvl);
	const base = driveBase(s.phase, s.city, s.job);
	if (!key || !style || !base) return null;
	const lvl = lvl5(s.lvl);
	const seed = driveSeed(s.handle, s.startedAt, key, lvl);
	const r = rng(seed);
	const len = Math.max(1, (s.endsAt - s.startedAt) / 1000);
	const [ups, downs] = candidates(key, style, s.city, base);
	const pins: Record<string, string> = { [base]: labelOf(s.city, base) };
	const km = (a: string, b: string) => (a === b ? 0 : placeKm(s.city, a, b));
	// no pin near enough (a bare test city): the whole shift at the rank
	if (!downs.length || (style.trade !== 'ride' && style.trade !== 'bus' && !ups.length)) {
		const seg: DriveSeg = { kind: 'rank', at: base, to: base, t0: 0, t1: len, run: 0, pax: 0 };
		return { key, lvl, city: s.city, base, style, seed, len, segs: [seg], legs: [], runs: 0, pins };
	}
	const pick = (xs: Cand[], not: string[]) => {
		const ok = xs.filter((c) => !not.includes(c.id));
		const c = (ok.length ? ok : xs)[Math.floor(r() * (ok.length || xs.length)) % (ok.length || xs.length)];
		pins[c.id] = c.label;
		return c.id;
	};
	/** aboard a carrying leg: 1 to the bench's seats on a keke, one passenger (or one order) otherwise */
	const aboard = () => (style.seats > 1 ? 1 + (Math.floor(r() * style.seats) % style.seats) : 1);
	/** loads at the base: the rank jobs always; everyone for the shift's first passenger (food: the first order too) */
	const atRank = (run: number) => style.trade === 'ride' || style.trade === 'bus' || (run === 0 && style.trade === 'hail');

	// runs one after another, nominal lengths, until well past the shift; each run is closed by a leg back to the base
	type Run = { segs: DriveSeg[]; close: DriveSeg };
	const runs: Run[] = [];
	let nominal = 0, at = base, prevDrop = '';
	for (let run = 0; nominal < len * 1.6 && run < 40; run++) {
		const segs: DriveSeg[] = [];
		const stop = (kind: DriveSeg['kind'], pin: string, d: number, pax: number) => segs.push({ kind, at: pin, to: pin, t0: 0, t1: d, run, pax });
		const leg = (from: string, to: string, pax: number) => segs.push({ kind: 'leg', at: from, to, t0: 0, t1: legS(km(from, to), r), run, pax });
		if (at === base) stop('rank', base, between(r, DRIVE.rank), 0);
		let chains = 0;
		for (;;) {
			const pax = aboard();
			let up = base;
			if (!(at === base && atRank(run))) {
				up = pick(ups, [at, prevDrop, base]);
				leg(at, up, 0);
			}
			stop('pickup', up, between(r, DRIVE.pickup), pax);
			const down = pick(downs, [up, base, prevDrop]);
			leg(up, down, pax);
			stop('drop', down, between(r, DRIVE.drop), 0);
			at = prevDrop = down;
			// on to the next pickup (a passenger flags you down, the next order pings) or back to the rank
			if (chains < DRIVE.chainMax && r() < (style.trade === 'bus' ? 0.6 : 0.35)) { chains++; continue; }
			break;
		}
		const close: DriveSeg = { kind: 'leg', at, to: base, t0: 0, t1: legS(km(at, base), r), run, pax: 0, back: true };
		runs.push({ segs, close });
		nominal += segs.reduce((a, x) => a + x.t1, 0) + close.t1;
		at = base;
	}

	// how many runs fill the shift best: the one whose natural length is nearest the shift's
	let best = 1, bestErr = Infinity, acc = 0;
	for (let n = 1; n <= runs.length; n++) {
		const rn = runs[n - 1];
		acc += rn.segs.reduce((a, x) => a + x.t1, 0) + rn.close.t1;
		const err = Math.abs(len - acc);
		if (err < bestErr - 1e-9) { bestErr = err; best = n; }
	}
	const chosen = runs.slice(0, best);
	const segs: DriveSeg[] = chosen.flatMap((rn) => [...rn.segs, rn.close]);
	let stops = 0, legsSum = 0, ranks = 0;
	for (const x of segs) {
		if (x.kind === 'leg') legsSum += x.t1;
		else stops += x.t1;
		if (x.kind === 'rank') ranks += x.t1;
	}
	// what is left over (or missing): the legs take up to ±15 % of their natural pace, the waits at the rank up to
	// 6-25 s, the legs whatever is still left; a short test shift (legs under half their pace) scales everything together
	const spare = len - stops - legsSum;
	const k0 = Math.max(DRIVE.legFit[0], Math.min(DRIVE.legFit[1], 1 + spare / Math.max(1, legsSum)));
	const rankK = ranks > 0 ? Math.max(0.6, Math.min(1.25, (ranks + spare - legsSum * (k0 - 1)) / ranks)) : 1;
	const k = (len - (stops - ranks) - ranks * rankK) / Math.max(1e-6, legsSum);
	if (k >= 0.5) for (const x of segs) x.t1 *= x.kind === 'leg' ? k : x.kind === 'rank' ? rankK : 1;
	else {
		const all = len / Math.max(1e-6, stops + legsSum);
		for (const x of segs) x.t1 *= all;
	}
	// lay them end to end; the last leg home ends exactly at the shift's end
	let t = 0, li = 0;
	const legs: DriveSeg[] = [];
	for (const x of segs) {
		const d = x.t1;
		x.t0 = t;
		x.t1 = t + d;
		t = x.t1;
		if (x.kind === 'leg') { x.leg = li++; legs.push(x); }
	}
	segs[segs.length - 1].t1 = len;
	return { key, lvl, city: s.city, base, style, seed, len, segs, legs, runs: chosen.length, pins };
}

// ---------------------------------------------------------------- where the drive is at t

/** the index of the segment that covers t (seconds since the start, clamped): a binary search, no allocation */
export function segIndex(plan: DrivePlan, t: number): number {
	const xs = plan.segs;
	if (t <= xs[0].t0) return 0;
	let lo = 0, hi = xs.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (xs[mid].t0 <= t) lo = mid;
		else hi = mid - 1;
	}
	return lo;
}
export const segAt = (plan: DrivePlan, t: number): DriveSeg => plan.segs[segIndex(plan, t)];

const WORDS: Record<DriveTrade, { rank: string; rankSr: string; up: (p: string) => string; upSr: (p: string) => string; drop: string; dropSr: string; one: string }> = {
	ride: {
		rank: 'Waiting at the rank', rankSr: 'You wait at the rank for a passenger.',
		up: (p) => `Picking up at ${p}`, upSr: (p) => `A passenger gets on at ${p}.`,
		drop: 'Dropping off', dropSr: 'The passenger gets off and pays.', one: 'passenger'
	},
	bus: {
		rank: 'Loading at the park', rankSr: 'You wait at the park while the bus fills up.',
		up: (p) => `Loading at ${p}`, upSr: (p) => `Passengers get on at ${p}.`,
		drop: 'Dropping off', dropSr: 'Passengers get off and pay the conductor.', one: 'passenger'
	},
	hail: {
		rank: 'Waiting for a ride request', rankSr: 'You wait for a ride request.',
		up: (p) => `Picking up at ${p}`, upSr: (p) => `A passenger gets in at ${p}.`,
		drop: 'Dropping off', dropSr: 'The passenger gets out at the kerb.', one: 'passenger'
	},
	food: {
		rank: 'Waiting for an order', rankSr: 'You wait for the next order.',
		up: (p) => `Collecting at ${p}`, upSr: (p) => `You collect an order at ${p}.`,
		drop: 'Handing over the order', dropSr: 'You hand the order over at the door.', one: 'customer'
	}
};

export interface DriveLine {
	/** the card's Now label (≤ 40 characters) */
	now: string;
	/** the screen-reader sentence (≤ 120 characters) */
	sr: string;
}
/** a segment's Now line and sentence (§2.15: "Waiting at the rank", "Picking up at Yaba", "Driving to CMS", "Dropping off", "Heading back") */
export function segLine(plan: DrivePlan, seg: DriveSeg): DriveLine {
	const w = WORDS[plan.style.trade];
	const label = (id: string) => plan.pins[id] ?? id;
	const alt = (id: string) => {
		const lot = lotById(plan.city, id);
		return lot ? lot.district : undefined;
	};
	switch (seg.kind) {
		case 'rank':
			return { now: w.rank, sr: w.rankSr };
		case 'pickup':
			return { now: fitLine(w.up(''), label(seg.at), alt(seg.at)), sr: w.upSr(label(seg.at)) };
		case 'drop':
			return { now: w.drop, sr: w.dropSr };
		default:
			if (seg.back) return { now: 'Heading back', sr: `You head back to ${label(plan.base)}.` };
			return { now: fitLine('Driving to ', label(seg.to), alt(seg.to)), sr: seg.pax ? `You drive towards ${label(seg.to)}.` : `You drive to ${label(seg.to)} for the next ${w.one}.` };
	}
}
/** the Now line at t */
export const driveNow = (plan: DrivePlan, t: number): string => segLine(plan, segAt(plan, t)).now;

/**
 * The base venue during a drive shift (§2.15, R1's VenueStage): `rank` while you wait at the base, `board` while the
 * passenger gets on there, `out` otherwise (your post is empty: "Out on a run to Yaba").
 */
export function driveBeat(plan: DrivePlan, t: number): 'rank' | 'board' | 'out' {
	const s = segAt(plan, t);
	if (s.kind === 'rank') return 'rank';
	if (s.kind === 'pickup' && s.at === plan.base) return 'board';
	return 'out';
}
/** the base venue's Now line while you are away: "Out on a run to Yaba" (the run's next drop-off, else "Out on a run") */
export function awayLine(plan: DrivePlan, t: number): string {
	const i = segIndex(plan, t);
	const s = plan.segs[i];
	if (s.kind === 'rank' || (s.kind === 'pickup' && s.at === plan.base)) return driveNow(plan, t);
	if (s.back) return 'Heading back to the rank';
	for (let j = i; j < plan.segs.length; j++) {
		const x = plan.segs[j];
		if (x.kind === 'drop') {
			const lot = lotById(plan.city, x.at);
			return fitLine('Out on a run to ', plan.pins[x.at] ?? x.at, lot?.district);
		}
		if (x.back) break;
	}
	return 'Out on a run';
}
/** where the drive stands at t: the segment, its index, how far along (0..1) */
export function driveAt(plan: DrivePlan, t: number): { seg: DriveSeg; i: number; k: number } {
	const i = segIndex(plan, t);
	const seg = plan.segs[i];
	const k = Math.max(0, Math.min(1, (t - seg.t0) / Math.max(1e-6, seg.t1 - seg.t0)));
	return { seg, i, k };
}

/** every Now line and sentence the plan can show (venue-rules §11.2.7 checks them with hasBanned) */
export function planLines(plan: DrivePlan): DriveLine[] {
	const out = plan.segs.map((s) => segLine(plan, s));
	out.push({ now: awayLine(plan, plan.len / 2), sr: '' });
	return out;
}

/**
 * What the plan must hold (§11.2.1), for venue-rules and D's own checks: every leg between two pins of the plan (a place
 * or a lot of the city, never banned), the segments end to end from 0 to `len`, the last one a leg back to the base.
 * Returns the problems found (empty when the plan is sound).
 */
export function planIssues(plan: DrivePlan): string[] {
	const out: string[] = [];
	const known = (id: string) => (PLACES[plan.city] ?? []).some((p) => p.id === id) || !!lotById(plan.city, id);
	let t = 0;
	for (const [i, s] of plan.segs.entries()) {
		if (Math.abs(s.t0 - t) > 1e-6) out.push(`seg ${i} starts at ${s.t0}, not ${t}`);
		if (!(s.t1 > s.t0)) out.push(`seg ${i} is empty`);
		t = s.t1;
		for (const id of [s.at, s.to]) {
			if (!known(id)) out.push(`seg ${i}: ${id} is not a place of ${plan.city}`);
			const name = plan.pins[id];
			if (name === undefined) out.push(`seg ${i}: ${id} has no label`);
			else if (hasBanned(name)) out.push(`seg ${i}: pin ${id} is named "${name}" (banned)`);
		}
		if (s.kind === 'leg' && s.at === s.to) out.push(`seg ${i}: a leg from ${s.at} to itself`);
		if (i > 0) {
			const p = plan.segs[i - 1];
			if (p.to !== s.at) out.push(`seg ${i} starts at ${s.at}, the last one ended at ${p.to}`);
		}
	}
	if (Math.abs(t - plan.len) > 1e-6) out.push(`the plan ends at ${t}, not ${plan.len}`);
	const last = plan.segs[plan.segs.length - 1];
	if (plan.legs.length && !(last.kind === 'leg' && last.to === plan.base && last.back)) out.push('the last run does not end with the leg back to the base');
	if (plan.segs[0].at !== plan.base) out.push('the shift does not start at the base');
	for (const l of planLines(plan)) {
		if (l.now.length > 40) out.push(`Now line over 40: "${l.now}"`);
		if (l.sr.length > 120) out.push(`sentence over 120: "${l.sr}"`);
		if (hasBanned(l.now) || hasBanned(l.sr)) out.push(`banned name in "${l.now}" / "${l.sr}"`);
	}
	return out;
}
