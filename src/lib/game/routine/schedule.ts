/**
 * The routine's scheduler (docs/WORK-SPEC.md §2.1-2.3, §2.8, §2.18): pure, in the /play entry, no three.js.
 *
 * A routine is data (R2's `families/<family>.ts`) plus this scheduler. From a public seed it lays out the whole shift once,
 * when the view opens: open beats, 10 to 20 cycles of 3 to 6 beats, the close, 0 to 2 world events and who is served in
 * each cycle. It plays the entry that covers `t = now − startedAt` (server time), so reopening the view, turning the phone
 * or coming back from the map lands on the same beat. It needs no server state, no action, no tick and no `ctx.rng`.
 *
 * Without 3D the same timeline answers the card's Now line and the narration (`openSession`, `pureHook`, `narrator`).
 * Families and bubble pools load by dynamic import keyed by the routine key, so they stay out of the entry.
 */
import type { RoutineHook } from '../../sim/contract.ts';
import { hash32 } from '../money.ts';
import { TASK_JOBS, taskJobKey, type EventKey, type TaskKind } from '../tasks.ts';
import type { City, Phase } from '../types.ts';
import type { Beat, CommonLines, Entry, LinePool, LinesFile, Routine, Speaker, Timeline, Visit, WorldEvent } from './types.ts';
import type { DrivePlan } from '../drive.ts';

// ---------------------------------------------------------------- keys, seeds, the registry

/** Nigeria: the job key (`pos`, `abjTea`); abroad `city:job` (`toronto:uber`) */
export const routineKey = (phase: Phase, city: City, job: string): string | null => taskJobKey(phase, city, job);
/** hash32(handle:startedAt:routineKey:lvl): two devices showing the same shift show the same customer at the same second */
export const routineSeed = (handle: string, startedAt: number, key: string, lvl: number) => hash32(`${handle}:${startedAt}:${key}:${lvl}`);

const registry = new Map<string, Routine>();
/** adds routines (a family file's ROUTINES); the loader does it, and so can scripts (venue-rules) and the dev gallery */
export function registerRoutines(map: Readonly<Record<string, Routine>>) {
	for (const [k, r] of Object.entries(map)) registry.set(k, r);
}
/** the family file a routine key lives in (its task family: families/pos.ts, families/nurses.ts ...) */
export const familyOf = (key: string): string | null => (Object.hasOwn(TASK_JOBS, key) ? TASK_JOBS[key].family : null);

/** a routine with its level's overrides merged over the base (stations and cast merged, beat lists replaced) */
export function routineFor(key: string, lvl: number): Routine | null {
	const base = registry.get(key);
	if (!base) return null;
	const o = base.levels?.[Math.max(1, Math.min(5, Math.round(lvl))) as 1 | 2 | 3 | 4 | 5];
	if (!o) return base;
	return {
		...base,
		...o,
		key: base.key,
		stations: { ...base.stations, ...(o.stations ?? {}) },
		cast: { ...base.cast, ...(o.cast ?? {}) },
		levels: base.levels
	};
}

/** loads a routine's family file (once) and answers routineFor; null when the job has no routine yet */
export async function loadRoutine(key: string, lvl: number): Promise<Routine | null> {
	if (!registry.has(key)) {
		const fam = familyOf(key);
		if (!fam) return null;
		try {
			const mod = (await import(`./families/${fam}.ts`)) as { ROUTINES?: Record<string, Routine> };
			if (mod.ROUTINES) registerRoutines(mod.ROUTINES);
		} catch {
			return null;
		}
	}
	return routineFor(key, lvl);
}

const linesCache = new Map<string, LinesFile>();
let commonCache: CommonLines | null = null;
/** a routine's bubble pool: its file's entry for the key over the file's '*' over common's city over common's '*' */
export async function loadLines(r: Routine, city: City): Promise<LinePool> {
	let file = linesCache.get(r.lines);
	if (!file) {
		try {
			file = ((await import(`./lines/${r.lines}.ts`)) as { default?: LinesFile }).default ?? {};
		} catch {
			file = {};
		}
		linesCache.set(r.lines, file);
	}
	if (!commonCache) {
		try {
			commonCache = ((await import('./lines/common.ts')) as { default?: CommonLines }).default ?? {};
		} catch {
			commonCache = {};
		}
	}
	return mergePools(commonCache['*'], commonCache[city], file['*'], file[r.key]);
}
/** later pools win per beat id and speaker */
export function mergePools(...pools: (LinePool | undefined)[]): LinePool {
	const out: LinePool = {};
	for (const p of pools) {
		if (!p) continue;
		for (const [id, by] of Object.entries(p)) out[id] = { ...(out[id] ?? {}), ...by };
	}
	return out;
}

// ---------------------------------------------------------------- the city's clock (rush hours, Jumu'ah)

const TZ: Record<City, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
const fmts = new Map<string, Intl.DateTimeFormat>();
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** the local hour (fractional), weekday (0 Sunday) and day of the month in `city` at `t` */
export function cityClock(city: City, t: number): { hour: number; day: number; date: number } {
	let f = fmts.get(city);
	if (!f) {
		f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ[city] ?? 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short', day: 'numeric' });
		fmts.set(city, f);
	}
	let h = 0, m = 0, day = 0, date = 1;
	for (const p of f.formatToParts(t)) {
		if (p.type === 'hour') h = Number(p.value);
		else if (p.type === 'minute') m = Number(p.value);
		else if (p.type === 'weekday') day = WD[p.value] ?? 0;
		else if (p.type === 'day') date = Number(p.value);
	}
	return { hour: (h % 24) + m / 60, day, date };
}

/**
 * when rush hour can happen (§2.8): the routine's own windows (R2's `rush`), else by task family: coffee mornings, food
 * lunchtimes, POS and transport evenings, the bank's month end, the market's Saturday, the beach's weekend
 */
function rushOk(r: Routine, c: { hour: number; day: number; date: number }): boolean {
	if (r.rush?.length) {
		const min = c.hour * 60;
		return r.rush.some((w) => (w.monthDay ? c.date >= w.monthDay : true) && (!w.days || w.days.includes(c.day)) && (w.monthDay && w.from === w.to ? true : min >= w.from && min < w.to));
	}
	const key = r.key;
	const fam = familyOf(key);
	const between = (a: number, b: number) => c.hour >= a && c.hour < b;
	if (key === 'toronto:timmies') return between(7, 9.5);
	if (fam === 'cooks' || fam === 'waiters') return between(12, 14);
	if (fam === 'pos' || fam === 'riders' || fam === 'retail') return between(17, 19.5);
	if (fam === 'bankers' || fam === 'accountants') return c.date >= 25;
	if (fam === 'traders') return c.day === 6 && between(10, 15);
	if (fam === 'lifeguard') return (c.day === 0 || c.day === 6) && between(12, 18);
	return between(12, 14) || between(17, 19.5);
}

// ---------------------------------------------------------------- the timeline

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
const MAX_ENTRIES = 400;
/** the open lasts at most 20 s and the close 30 s on a 12-minute shift (§2.3); shorter shifts scale them down */
const OPEN_S = 20, CLOSE_S = 30;
/** world events: never in the first 90 s or the last 60 s; at most 90 s each (rush hour 2 to 3 minutes, §2.8) */
const EV_FROM = 90, EV_TAIL = 60;
const EV_LEN: Partial<Record<EventKey, [number, number]>> = { rush: [120, 180], nepa: [40, 70], network: [30, 60], rain: [60, 90], boss: [20, 30], inspect: [20, 30], birthday: [15, 25], heat: [60, 90] };
/** events that last the whole shift, not a stretch of it */
const WHOLE: ReadonlySet<EventKey> = new Set<EventKey>(['winter']);

export interface TimelineOpts {
	/** the city's clock at a server time (default cityClock) */
	clock?: (t: number) => { hour: number; day: number; date: number };
}

/**
 * The whole shift, laid out once (§2.1). `startedAt` and `endsAt` are server times (ms); entry times are seconds since
 * `startedAt`. The creator's viral roll (`hot`) is the server's own outcome: the routine shows it (a 'hot' beat id
 * stands in for the posting beat when the routine has one), it never decides it.
 */
export function timeline(r: Routine, seed: number, startedAt: number, endsAt: number, city: City, hot?: boolean, o: TimelineOpts = {}): Timeline {
	const len = Math.max(1, (endsAt - startedAt) / 1000);
	const rnd = rng(seed);
	const pick = (b: Beat) => Math.max(0.5, b.s[0] + rnd() * Math.max(0, b.s[1] - b.s[0]));
	const entries: Entry[] = [];
	const openEnd = Math.min(OPEN_S, len * 0.03);
	const close = Math.max(openEnd, len - Math.min(CLOSE_S, len * 0.05));
	// open: the natural lengths, squeezed into the open's time when they overrun it
	let t = 0;
	if (r.open.length) {
		const ds = r.open.map(pick);
		const sum = ds.reduce((a, b) => a + b, 0);
		const k = sum > openEnd && sum > 0 ? openEnd / sum : 1;
		r.open.forEach((b, i) => { entries.push({ t0: t, t1: t + ds[i] * k, beat: b, cycle: -1 }); t += ds[i] * k; });
	}
	// the cycle until the close
	const phase = new Map<string, number>();
	const ph = (id: string, every: number) => {
		let p = phase.get(id);
		if (p === undefined) { p = hash32(`${seed}:${id}`) % Math.max(1, every); phase.set(id, p); }
		return p;
	};
	let c = 0;
	while (r.cycle.length && t < close - 0.5 && entries.length < MAX_ENTRIES) {
		const t00 = t;
		for (const b0 of r.cycle) {
			if (t >= close - 0.5 || entries.length >= MAX_ENTRIES) break;
			if (b0.every && b0.every > 1 && (c + ph(b0.id, b0.every)) % b0.every !== 0) continue;
			let b = b0;
			for (const v of r.variants ?? []) if (v.replaces === b0.id && v.every > 1 && (c + ph(`v:${v.beat.id}`, v.every)) % v.every === 0) { b = v.beat; break; }
			if (hot && b0.id === 'post') b = r.cycle.find((x) => x.id === 'hot') ?? b;
			if (b.id === 'hot' && !hot) continue;
			const d = Math.min(pick(b), close - t);
			if (d < 0.5) break;
			entries.push({ t0: t, t1: t + d, beat: b, cycle: c });
			t += d;
		}
		if (t === t00) break;
		c++;
	}
	// the close: fills the last seconds (a wrap-up beat per family)
	if (entries.length) entries[entries.length - 1].t1 = Math.max(entries[entries.length - 1].t1, Math.min(close, len));
	t = Math.min(t, close);
	if (r.close.length) {
		const ds = r.close.map(pick);
		const sum = ds.reduce((a, b) => a + b, 0);
		const k = (len - t) / Math.max(0.001, sum);
		r.close.forEach((b, i) => { entries.push({ t0: t, t1: t + ds[i] * k, beat: b, cycle: -2 }); t += ds[i] * k; });
	} else if (entries.length) entries[entries.length - 1].t1 = len;
	if (!entries.length) entries.push({ t0: 0, t1: len, beat: r.hold, cycle: -1 });

	// world events: 0 to 2, seeded, where the routine allows them and the city's clock says so
	const events: WorldEvent[] = [];
	const clock = o.clock ?? ((x: number) => cityClock(city, x));
	const timed = r.events.filter((k) => !WHOLE.has(k));
	const want = timed.length && len >= EV_FROM + EV_TAIL + 30 ? (rnd() < 0.35 ? 0 : rnd() < 0.7 ? 1 : 2) : 0;
	for (let n = 0, tries = 0; n < want && tries < 12; tries++) {
		const key = timed[Math.floor(rnd() * timed.length) % timed.length];
		if (events.some((e) => e.key === key)) continue;
		const [a, b] = EV_LEN[key] ?? [45, 90];
		const d = Math.min(a + rnd() * (b - a), len - EV_FROM - EV_TAIL);
		const s0 = EV_FROM + rnd() * Math.max(0, len - EV_FROM - EV_TAIL - d);
		if (events.some((e) => s0 < e.t1 + 20 && s0 + d > e.t0 - 20)) continue;
		const at = clock(startedAt + s0 * 1000);
		if (key === 'rush' && !rushOk(r, at)) continue;
		if (key === 'jumuah' && !(at.day === 5 && at.hour >= 13 && at.hour < 14.5)) continue;
		if (key === 'heat' && city !== 'houston') continue;
		if (key === 'nepa' && city !== 'lagos' && city !== 'abuja' && city !== 'ph') continue;
		events.push({ key, t0: s0, t1: s0 + d });
		n++;
	}
	events.sort((x, y) => x.t0 - y.t0);
	for (const e of entries) {
		const ev = events.find((x) => e.t0 < x.t1 && e.t1 > x.t0);
		if (ev) e.event = ev.key;
	}

	// who is served in each cycle: the cycle's first beat with `them` (a customer or a regular) to its last
	const visits: Visit[] = [];
	let cur: Visit | null = null;
	for (const e of entries) {
		const b = e.beat;
		if (e.cycle < 0 || !b.them || b.who === 'coworker') continue;
		if (!cur || cur.cycle !== e.cycle) {
			cur = { cycle: e.cycle, arrive: e.t0, leave: e.t1 };
			visits.push(cur);
		} else cur.leave = e.t1;
	}
	// once a shift a named regular is the customer (§2.4): a cycle in the middle half; the stage checks they are here
	const regs = r.cast.regulars ?? [];
	if (regs.length && visits.length >= 4) {
		const mid = visits.slice(Math.floor(visits.length / 4), Math.ceil((visits.length * 3) / 4));
		const v = mid[Math.floor(rnd() * mid.length) % mid.length];
		if (v) v.regular = regs[Math.floor(rnd() * regs.length) % regs.length];
	}
	return { key: r.key, seed, len, close, entries, events, visits };
}

/** the index of the entry that covers t (seconds since the start; clamped to the shift): a binary search, no allocation */
export function entryIndex(tl: Timeline, t: number): number {
	const es = tl.entries;
	if (t <= es[0].t0) return 0;
	let lo = 0, hi = es.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (es[mid].t0 <= t) lo = mid;
		else hi = mid - 1;
	}
	return lo;
}
/** the entry that covers t */
export const entryAt = (tl: Timeline, t: number): Entry => tl.entries[entryIndex(tl, t)];

/**
 * A drive shift's base venue (§2.15): the drive view's own plan (D's drive.ts) decides when you wait at the rank, when a
 * passenger boards there and when you are out on a run; the routine's beats with those ids ('rank', 'board', 'out') play
 * them, and the Now line is the drive's ("Out on a run to Yaba"). The routine's own cycle is the stand-in with no plan.
 */
export function driveTimeline(r: Routine, seed: number, plan: DrivePlan, lines: { now: (t: number) => string; beat: (t: number) => string }): Timeline | null {
	const beat = (id: string) => r.cycle.find((b) => b.id === id) ?? null;
	const entries: Entry[] = [];
	let cycle = 0;
	for (const sg of plan.segs) {
		const id = lines.beat((sg.t0 + sg.t1) / 2);
		const b = beat(id);
		if (!b || sg.t1 <= sg.t0) continue;
		const last = entries[entries.length - 1];
		if (last && last.beat === b) { last.t1 = sg.t1; continue; }
		if (id === 'board') cycle++;
		entries.push({ t0: sg.t0, t1: sg.t1, beat: b, cycle });
	}
	if (!entries.length) return null;
	entries[0].t0 = 0;
	entries[entries.length - 1].t1 = plan.len;
	const visits: Visit[] = [];
	for (const e of entries) if (e.beat.them && e.beat.who !== 'coworker') visits.push({ cycle: e.cycle, arrive: e.t0, leave: e.t1 });
	return { key: r.key, seed, len: plan.len, close: plan.len, entries, events: [], visits, now: lines.now };
}
/** the world event running at t, if any */
export const eventAt = (tl: Timeline, t: number): WorldEvent | null => tl.events.find((e) => t >= e.t0 && t < e.t1) ?? null;

/**
 * Bubbles (§2.7): a beat that has lines uses one in about every second cycle, at least 8 s after the last one; them only
 * when someone is served in that beat, the co-worker only when the routine has one. Deterministic per entry.
 */
export function assignBubbles(tl: Timeline, lines: LinePool, coworker: boolean) {
	let last = -Infinity;
	tl.entries.forEach((e, i) => {
		e.bubble = undefined;
		const by = lines[e.beat.id];
		if (!by || e.t0 < last + 8) return;
		const who = (['them', 'you', 'coworker'] as Speaker[]).filter((s) => (by[s]?.length ?? 0) > 0 && (s !== 'them' || !!e.beat.them || !!e.beat.needsFront) && (s !== 'coworker' || coworker));
		if (!who.length) return;
		const h = hash32(`${tl.seed}:b:${i}`);
		if (h % 100 >= 55) return;
		const s = who[(h >>> 8) % who.length];
		const pool = by[s]!;
		e.bubble = { who: s, line: pool[(h >>> 16) % pool.length] };
		last = e.t0;
	});
}

// ---------------------------------------------------------------- the hook's words

/** the beat that stages a task's kind (§2.18): the current one when it hosts it, else the first that does, else the hold beat */
export function hostFor(r: Routine, kind: TaskKind, cur?: Beat | null): Beat {
	if (cur?.hosts?.includes(kind)) return cur;
	for (const b of [...r.cycle, ...(r.variants ?? []).map((v) => v.beat), ...r.open]) if (b.hosts?.includes(kind)) return b;
	return r.hold;
}
const PERSON = /\b(a|an) (customer|patient|guest|passenger|visitor|resident|client|caller|student|colleague|rider|driver|member of the public)\b/i;
/** "Serving a customer" with a name: "Serving Mama Nkechi" (§7.2) */
export const nowWith = (label: string, name?: string) => (name && PERSON.test(label) ? label.replace(PERSON, name) : label);

/** the screen-reader lines of the world events (§2.8) */
export const EVENT_SR: Partial<Record<EventKey, { start: string; end?: string }>> = {
	nepa: { start: 'NEPA took light. The generator is on.', end: 'Light is back.' },
	rush: { start: 'It is rush hour. The queue is long.' },
	network: { start: 'The network is down. Everyone waits.' },
	rain: { start: 'It starts to rain.' },
	boss: { start: 'The boss walks through.' },
	inspect: { start: 'An inspector walks through.' },
	jumuah: { start: "The office goes quiet for Jumu'ah." },
	birthday: { start: "A colleague's birthday. Everyone sings." },
	heat: { start: 'It is very hot today.' }
};

/**
 * Narration (§8.1): call it as time passes; it returns a sentence to queue, or null. Beat lines only when the beat's id
 * changes kind (not every loop), at most once every 30 s; a world event's start and end and the close always.
 */
export function narrator(tl: Timeline) {
	let lastBeat = '';
	let lastAt = -Infinity;
	let lastEv: WorldEvent | null = null;
	let closed = false;
	return (t: number): { text: string; prio: 'event' | 'beat' } | null => {
		const ev = eventAt(tl, t);
		if (ev !== lastEv) {
			const was = lastEv;
			lastEv = ev;
			if (ev && EVENT_SR[ev.key]) return { text: EVENT_SR[ev.key]!.start, prio: 'event' };
			if (!ev && was && EVENT_SR[was.key]?.end) return { text: EVENT_SR[was.key]!.end!, prio: 'event' };
		}
		const e = entryAt(tl, t);
		if (e.cycle === -2 && !closed) {
			closed = true;
			lastBeat = e.beat.id;
			lastAt = t;
			return e.beat.sr ? { text: e.beat.sr, prio: 'beat' } : null;
		}
		if (e.beat.id === lastBeat || !e.beat.sr || t - lastAt < 30) return null;
		lastBeat = e.beat.id;
		lastAt = t;
		return { text: e.beat.sr, prio: 'beat' };
	};
}

// ---------------------------------------------------------------- a session without 3D

export interface ShiftRef {
	phase: Phase;
	city: City;
	job: string;
	handle: string;
	startedAt: number;
	endsAt: number;
	lvl: number;
	hot?: boolean;
	/** the server's clock minus this device's (ms), from the last load: hosts without their own clock use it */
	skew?: number;
}
export interface Session {
	key: string;
	routine: Routine;
	tl: Timeline;
	shift: ShiftRef;
	/** seconds since the shift started at a server time */
	at(serverNow: number): number;
	entry(serverNow: number): Entry;
}
/** loads the shift's routine and lays out its timeline; null for a job with no routine (yet) */
export async function openSession(s: ShiftRef): Promise<Session | null> {
	const key = routineKey(s.phase, s.city, s.job);
	if (!key) return null;
	const r = await loadRoutine(key, s.lvl);
	if (!r) return null;
	const seed = routineSeed(s.handle, s.startedAt, key, s.lvl);
	let tl: Timeline | null = null;
	if (r.drive) {
		// a drive shift's base venue follows the drive view's plan (loaded here only: drive.ts reads the city's places)
		try {
			const D = await import('../drive.ts');
			const plan = D.drivePlan({ phase: s.phase, city: s.city, job: s.job, lvl: s.lvl, handle: s.handle, startedAt: s.startedAt, endsAt: s.endsAt });
			if (plan) tl = driveTimeline(r, seed, plan, { now: (t) => D.awayLine(plan, t), beat: (t) => D.driveBeat(plan, t) });
		} catch {
			tl = null;
		}
	}
	tl ??= timeline(r, seed, s.startedAt, s.endsAt, s.city, s.hot);
	const tl0 = tl;
	const at = (now: number) => Math.max(0, Math.min(tl0.len, (now - s.startedAt) / 1000));
	return { key, routine: r, tl: tl0, shift: s, at, entry: (now) => entryAt(tl0, at(now)) };
}
/** the card's Now line at a server time: the routine's own words for it, else the beat's label */
export const nowLine = (sess: Session, serverNow: number): string => sess.tl.now?.(sess.at(serverNow)) ?? sess.entry(serverNow).beat.now;
/**
 * The hook with no routine on the stage (3D off, the list view, WebGL lost): a no-op except now(), which the timeline
 * answers (§2.18). `serverNow` gives the server's clock.
 */
export function pureHook(sess: Session | null, serverNow: () => number): RoutineHook {
	return {
		hold() {},
		open() {},
		release() {},
		now: () => (sess ? nowLine(sess, serverNow()) : '')
	};
}
