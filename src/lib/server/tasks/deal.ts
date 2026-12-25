/**
 * Dealing (WORK-SPEC §3.4, §4.4, §6.6; builder E). Picks the card for an offer from secret rolls, builds the Dress, deals
 * it and turns the internal Dealt into the browser's TaskView (fresh opaque ids, shuffled order). The answer re-derives the
 * same view from the stored card id and `tk.open` (never `now`), so a grade, a limit or a tip roll never has to be stored.
 *
 * Imports no DB and no env: scripts/sim.ts and scripts/task-rules.ts import it by path.
 */
import type { City, PlayerState } from '../../game/types.ts';
import { ABROAD, ABROAD_JOBS, NG_JOBS, NPCS, npcAround } from '../../game/config.ts';
import { hash32 } from '../../game/money.ts';
import { localHour } from '../../game/location.ts';
import { hasBanned, neutralPlaceName } from '../../game/banned.ts';
import { kindsFor, LAUNCH_FAMILIES, shiftLevel, TASK, TASK_JOBS, taskFamily, taskJobKey, type Level, type Stars, type TaskFamily, type TaskKind, type TaskView } from '../../game/tasks.ts';
import type { CardDef, Dealt, Dress, Rand } from './types.ts';
import { CARDS } from './cards/index.ts';
import * as kit from './cards/_kit.ts';
import { GEN_VERSION } from './gen/index.ts';
import { NAMES_VERSION, pickName, pickPerson } from './names.ts';
import { freshIds, momentRoll, pick, shuffle, streamFor, sub } from './rand.ts';

type Shift = NonNullable<PlayerState['shift']>;

/** W's _kit.ts may export KIT_VERSION (its builders' version); it folds in like GEN_VERSION */
const KIT_VERSION = Number((kit as unknown as { KIT_VERSION?: number }).KIT_VERSION ?? 0) || 0;
/** the effective version (§6.3): v × 10 000 + (GEN_VERSION + KIT_VERSION) × 100 + NAMES_VERSION */
export const effectiveVersion = (c: CardDef): number => c.v * 10_000 + (GEN_VERSION + KIT_VERSION) * 100 + NAMES_VERSION;

const BY_ID = new Map<string, CardDef>();
for (const c of CARDS) if (!BY_ID.has(c.id)) BY_ID.set(c.id, c);
export const cardById = (id: string): CardDef | undefined => BY_ID.get(id);

/** a card id as a 6-character base-36 hash32 (the taskSeen ring, §6.4) */
export const seenHash = (id: string): string => hash32(id).toString(36).padStart(6, '0').slice(-6);

/** the place a job is worked at: where its regulars haunt */
export function jobPlace(p: Pick<PlayerState, 'phase' | 'city'>, job: string): string | null {
	if (p.phase === 'ng') return Object.hasOwn(NG_JOBS, job) ? NG_JOBS[job].place : null;
	const j = Object.hasOwn(ABROAD_JOBS[p.city] ?? {}, job) ? ABROAD_JOBS[p.city][job] : null;
	return j?.place ?? null;
}

/** NPCs who haunt `place` and are around at the local hour there, never one whose name is on the banned list (§3.3 row 32) */
export function regularsAround(city: City, place: string | null, at: number): string[] {
	if (!place) return [];
	const hour = localHour(city, at);
	return Object.entries(NPCS[city] ?? {}).filter(([, n]) => n.haunts.includes(place) && npcAround(n, hour) && !hasBanned(n.name)).map(([k]) => k);
}

/** engine.ts isWinter's rule (London and Toronto, November to February), here without importing the engine */
const winterAt = (at: number, city: City) => (city === 'london' || city === 'toronto') && ABROAD.winterMonths.includes(new Date(at).getUTCMonth());
/** may this card deal for this job, level and city? (`regular`: the regular chosen for this task, if any; `at`: the
 *  open's time, when known: a winter card deals only in winter, gate 14 Oct, review-play "Snow day" on 13 October) */
export function cardFits(c: CardDef, o: { family: TaskFamily; key: string; city: City; lvl: number; regular?: string | null; at?: number }): boolean {
	if (c.event === 'winter' && o.at !== undefined && !winterAt(o.at, o.city)) return false;
	if (c.family !== o.family && c.family !== 'all') return false;
	if (o.lvl < c.minLevel || o.lvl > (c.maxLevel ?? 5)) return false;
	if (c.cities && !c.cities.includes(o.city)) return false;
	if (c.jobs && !c.jobs.includes(o.key)) return false;
	if (c.regular && c.regular !== o.regular) return false;
	if (c.family === 'all' && !c.moment) return false;
	return true;
}

// ---------------------------------------------------------------- liveness (§3.4)

/** cards of `family` of `kind`, not written for one regular (a regular card cannot carry liveness) */
const pool = (family: TaskFamily, kind: TaskKind) => CARDS.filter((c) => c.family === family && c.kind === kind && !c.moment && !c.regular);
/** why a job is not live, or null when it is: its family is a launch family (O7), every kind it uses has ≥ 6 cards, and
 *  for every level and kind it uses there are ≥ 4 eligible cards after the city, job and level filters */
export function notLiveWhy(key: string): string | null {
	if (!Object.hasOwn(TASK_JOBS, key)) return 'not a job';
	const { family } = TASK_JOBS[key];
	if (!LAUNCH_FAMILIES.includes(family)) return `family ${family} is not in this round's launch set (O7)`;
	const city: City = key.includes(':') ? (key.split(':')[0] as City) : NG_JOBS[key]?.city ?? 'lagos';
	const used = new Set<TaskKind>();
	for (let lvl = 1; lvl <= 5; lvl++) for (const k of kindsFor(key, lvl)) used.add(k);
	for (const k of used) if (pool(family, k).length < 6) return `${family} has ${pool(family, k).length} ${k} cards (needs 6)`;
	for (let lvl = 1; lvl <= 5; lvl++)
		for (const k of kindsFor(key, lvl)) {
			const n = pool(family, k).filter((c) => cardFits(c, { family, key, city, lvl })).length;
			if (n < 4) return `L${lvl} ${k}: ${n} eligible cards (needs 4)`;
		}
	return null;
}
let liveCache: string[] | null = null;
/** the job keys with tasks on (§3.4), computed once per server start */
export function tasksLive(): string[] {
	if (!liveCache) liveCache = Object.keys(TASK_JOBS).filter((k) => notLiveWhy(k) === null);
	return liveCache;
}
export const isLive = (key: string | null): boolean => !!key && tasksLive().includes(key);

// ---------------------------------------------------------------- the Dress

/** the Dress for an offer: from the shift and the open (`at`, `reg`, `last`) only, never from `now` */
export function dressFor(p: PlayerState, sh: Shift, reg?: { key: string; last?: Stars }): Dress {
	const city = p.city;
	const key = taskJobKey(p.phase, city, sh.job) ?? sh.job;
	const npc = reg ? NPCS[city]?.[reg.key] : undefined;
	const place = jobPlace(p, sh.job) ?? p.at;
	return {
		city, cur: sh.cur ?? p.currency, place, placeName: neutralPlaceName(city, place), lvl: shiftLevel(p, sh), job: key,
		...(npc && reg ? { regular: { key: reg.key, name: npc.name, emoji: npc.emoji, ...(reg.last !== undefined ? { last: reg.last } : {}) } } : {}),
		name: (r: Rand, label: string) => pickName(city, r, label),
		person: (r: Rand, label: string) => pickPerson(city, r, label)
	};
}

// ---------------------------------------------------------------- the view

/** the browser's view of a dealt card: labels and fresh opaque ids only; `keyOf` maps ids back to the card's keys */
export function viewOf(card: CardDef, dealt: Dealt, r: Rand, o: { i: number; until: number; firstTime?: boolean }): { view: TaskView; keyOf: Map<string, string> } {
	const opts = dealt.keepOrder ? dealt.options.slice() : shuffle(r, 'opt:order', dealt.options);
	const places = dealt.places ?? [];
	const ids = freshIds(r, 'opt:id', opts.length + places.length);
	const keyOf = new Map<string, string>();
	const options = opts.map((x, j) => {
		keyOf.set(ids[j], x.key);
		return { id: ids[j], label: x.label, ...(x.emoji ? { emoji: x.emoji } : {}), ...(x.mono ? { mono: true as const } : {}), ...(card.kind === 'change' && typeof x.v === 'number' ? { v: x.v } : {}) };
	});
	const placeView = places.map((x, j) => {
		const id = ids[opts.length + j];
		keyOf.set(id, x.key);
		return { id, label: x.label };
	});
	const extra: NonNullable<TaskView['extra']> = {};
	for (const [k, v] of Object.entries(dealt.extra ?? {})) if (v !== undefined && k !== 'tried' && k !== 'places' && k !== 'firstTime') (extra as Record<string, unknown>)[k] = v;
	if (placeView.length) extra.places = placeView;
	if (o.firstTime) extra.firstTime = true;
	const view: TaskView = {
		i: o.i, kind: card.kind, ...(card.moment ? { moment: true as const } : {}), ...(card.event ? { event: card.event } : {}),
		title: dealt.title, who: dealt.who, prompt: dealt.prompt, options,
		...(Object.keys(extra).length ? { extra } : {}),
		until: o.until
	};
	return { view, keyOf };
}
/** the view hash: hash32 of the JSON without `extra.tried` (step 7 adds it after the open) */
export function viewHash(view: TaskView): number {
	if (!view.extra?.tried) return hash32(JSON.stringify(view));
	const { tried: _t, ...rest } = view.extra;
	void _t;
	const v: TaskView = { ...view, extra: rest };
	if (!Object.keys(rest).length) delete v.extra;
	return hash32(JSON.stringify(v));
}

/** deal.ts strips a recall that §4.4 forbids: only for the regular in the view, after 2 or 3 stars with them */
function cleanRecall(dealt: Dealt, keptReg: boolean, last: Stars | undefined): Dealt {
	if (!dealt.extra?.recall) return dealt;
	if (keptReg && (last === 2 || last === 3)) return dealt;
	const { recall: _r, ...rest } = dealt.extra;
	void _r;
	return { ...dealt, extra: rest };
}

// ---------------------------------------------------------------- dealing an offer

export interface Deal {
	card: CardDef;
	dealt: Dealt;
	view: TaskView;
	keyOf: Map<string, string>;
	/** the regular chosen for this task and your last stars with them: frozen in tk.open whether or not the card made
	 *  them the customer (a card may name them in its text only), so the answer re-deals the same words (§6.6) */
	reg?: string;
	last?: Stars;
}
const GEN = (r: Rand) => sub(r, 'gen');

/** the kinds this offer may use (§4.4): the job's kinds at this level, not the last answered kind (when another is
 *  possible), preferring kinds not yet used this shift */
function kindChoices(kinds: TaskKind[], done: { k: TaskKind }[]): TaskKind[] {
	if (kinds.length <= 1) return kinds;
	const last = done.length ? done[done.length - 1].k : null;
	const notLast = kinds.filter((k) => k !== last);
	const fresh = notLast.filter((k) => !done.some((d) => d.k === k));
	return fresh.length ? fresh : notLast.length ? notLast : kinds;
}

/**
 * Deals offer `i` of the shift at `at` (the open's time) with the secret stream of (player, shift, i). Null when nothing
 * can deal (no family, no card): the caller refuses with "Tasks are off.".
 */
export function dealOffer(p: PlayerState, sh: Shift, i: number, at: number, salt: string): Deal | null {
	const family = taskFamily(p.phase, p.city, sh.job);
	const key = taskJobKey(p.phase, p.city, sh.job);
	if (!family || !key) return null;
	const lvl = shiftLevel(p, sh);
	const r = streamFor(salt, p.id, sh.startedAt, i);
	const city = p.city;
	// a regular for about 1 task in 4: an NPC who haunts the place and is around at the local hour of the open
	const around = regularsAround(city, jobPlace(p, sh.job), at);
	const regular = around.length && r('reg') < 0.25 ? around[pick(r, 'regpick', around.length)] : null;
	const fits = (c: CardDef) => cardFits(c, { family, key, city, lvl, regular, at });
	// offer 2 is a moment in 1 shift in 5 (one roll per shift, keyed at clock-in)
	let cands: CardDef[] = [];
	if (i === 2 && momentRoll(salt, p.id, sh.startedAt) < TASK.momentShare) cands = CARDS.filter((c) => c.moment && c.kind === 'reply' && fits(c));
	if (!cands.length) {
		const kinds = kindsFor(key, lvl).filter((k) => CARDS.some((c) => !c.moment && c.kind === k && fits(c)));
		const choices = kindChoices(kinds, sh.tk?.done ?? []);
		if (!choices.length) return null;
		const kind = choices[pick(r, 'kind', choices.length)];
		cands = CARDS.filter((c) => !c.moment && c.kind === kind && fits(c));
	}
	if (!cands.length) return null;
	// least recently seen first (§3.4): never seen beats seen; then the oldest sighting; ties by the deal roll
	const ring = p.taskSeen?.[family] ?? [];
	const age = (c: CardDef) => ring.lastIndexOf(seenHash(c.id));
	const best = Math.min(...cands.map(age));
	const tied = cands.filter((c) => age(c) === best).sort((a, b) => (a.id < b.id ? -1 : 1));
	const at0 = pick(r, 'deal', tied.length);
	const o = { at, reg: regular ? { key: regular, last: p.taskRegulars?.[regular] } : undefined, until: sh.endsAt - TASK.endGuardS * 1000, firstTime: (p.taskLife?.done ?? 0) < TASK.firstTasksNote };
	// a card whose deal throws (content that cannot be dealt for this draw) is skipped for the next tied one, never a 500
	for (let k = 0; k < tied.length; k++) {
		try {
			return dealCard(p, sh, i, tied[(at0 + k) % tied.length], r, o);
		} catch {
			// next card
		}
	}
	return null;
}

/** deals one card for offer `i` (the open, and the answer's re-derivation with the stored reg, last, until, firstTime) */
export function dealCard(p: PlayerState, sh: Shift, i: number, card: CardDef, r: Rand, o: { at: number; reg?: { key: string; last?: Stars }; until: number; firstTime?: boolean }): Deal {
	const d = dressFor(p, sh, o.reg);
	let dealt = card.deal(GEN(r), d);
	// the regular is the customer only when the card made them `who`; a recall needs that and a 2- or 3-star last time
	const asWho = !!o.reg && dealt.who.npc === o.reg.key;
	dealt = cleanRecall(dealt, asWho, o.reg?.last);
	if (!asWho && dealt.who.npc) dealt = { ...dealt, who: { name: dealt.who.name, emoji: dealt.who.emoji, role: dealt.who.role } };
	const { view, keyOf } = viewOf(card, dealt, r, { i, until: o.until, firstTime: o.firstTime });
	return { card, dealt, view, keyOf, ...(o.reg ? { reg: o.reg.key, ...(o.reg.last !== undefined ? { last: o.reg.last } : {}) } : {}) };
}

/**
 * The answer's re-derivation (§6.5 step 4): the stored card, dealt again from the same stream with the Dress from the
 * shift and tk.open. Null when the card is gone or its effective version changed; the caller compares the view hash.
 */
export function rederive(p: PlayerState, sh: Shift, salt: string): Deal | null {
	const open = sh.tk?.open;
	if (!open) return null;
	const card = cardById(open.card);
	if (!card || effectiveVersion(card) !== open.v) return null;
	const r = streamFor(salt, p.id, sh.startedAt, open.i);
	try {
		return dealCard(p, sh, open.i, card, r, { at: open.at, reg: open.reg ? { key: open.reg, last: open.last } : undefined, until: open.until, firstTime: !!open.view.extra?.firstTime });
	} catch {
		return null;
	}
}

/** the generosity roll g (§5.2): [0, 35 %], [×0.5, 20 %], [×1, 25 %], [×2, 20 %] */
export function generosity(roll: number): number {
	const total = TASK.generosity.reduce((a, [, w]) => a + w, 0);
	let x = roll * total;
	for (const [g, w] of TASK.generosity) {
		if (x < w) return g;
		x -= w;
	}
	return TASK.generosity[TASK.generosity.length - 1][0];
}

/**
 * For U's /dev/tasks gallery (dev builds only): one card dealt into exactly the view act.ts would send (fresh ids, shuffled
 * order, `v`, places; firstTime off), with the grade and the reaction act.ts would give for picks in view ids.
 */
export function devDeal(card: CardDef, o: { salt: string; seed: number; city: City; cur: PlayerState['currency']; place: string; lvl: Level; job: string; i?: number; until?: number; regular?: { key: string; last?: Stars } }): { view: TaskView; keyOf: Record<string, string>; grade: (picks: string[]) => Stars; react: (picks: string[], stars: Stars) => string; limit?: number } {
	const i = o.i ?? 0;
	const r = streamFor(o.salt, 0, o.seed, i);
	const npc = o.regular ? NPCS[o.city]?.[o.regular.key] : undefined;
	const d: Dress = {
		city: o.city, cur: o.cur, place: o.place, placeName: neutralPlaceName(o.city, o.place), lvl: o.lvl, job: o.job,
		...(npc && o.regular ? { regular: { key: o.regular.key, name: npc.name, emoji: npc.emoji, ...(o.regular.last !== undefined ? { last: o.regular.last } : {}) } } : {}),
		name: (rr: Rand, label: string) => pickName(o.city, rr, label),
		person: (rr: Rand, label: string) => pickPerson(o.city, rr, label)
	};
	let dealt = card.deal(GEN(r), d);
	const asWho = !!o.regular && dealt.who.npc === o.regular.key;
	dealt = cleanRecall(dealt, asWho, o.regular?.last);
	const { view, keyOf } = viewOf(card, dealt, r, { i, until: o.until ?? 0 });
	const keys = (picks: string[]) => picks.map((id) => keyOf.get(id) ?? '');
	const single = (k: string) => k === 'reply' || k === 'crowd' || k === 'fix' || k === 'haggle' || k === 'spot' || (k === 'route' && !view.extra?.steps) || (k === 'first' && !view.extra?.pickTwo);
	return {
		view,
		keyOf: Object.fromEntries(keyOf),
		grade: (picks) => {
			const s = dealt.grade(keys(picks));
			return (s === 1 || s === 2 || s === 3 ? s : 0) as Stars;
		},
		react: (picks, stars) => (single(view.kind) && picks.length === 1 ? dealt.options.find((x) => x.key === keys(picks)[0])?.react : undefined) ?? dealt.react[stars],
		...(dealt.limit !== undefined ? { limit: dealt.limit } : {})
	};
}

/** levels as a type guard for scripts */
export const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];
