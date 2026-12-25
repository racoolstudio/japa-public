/**
 * Grading (WORK-SPEC §3.2, §6.5 steps 3, 5-7; builder E): the answer-shape check that runs before any grade (E-M1), the
 * spot second try (E-M2), and, for the sim's task bots and task-rules, a search for an answer that earns a wanted grade.
 * Imports no DB and no env.
 */
import { OPT_ID, type Stars, type TaskKind, type TaskView } from '../../game/tasks.ts';
import type { Dealt } from './types.ts';

/** the kinds that take exactly one pick (reply and moments, crowd, fix, haggle, spot, route without stops, first alone) */
export function singlePick(view: TaskView): boolean {
	const k = view.kind;
	if (k === 'reply' || k === 'crowd' || k === 'fix' || k === 'haggle' || k === 'spot') return true;
	if (k === 'route') return !view.extra?.steps;
	if (k === 'first') return !view.extra?.pickTwo;
	return false;
}

/**
 * §6.5 step 3: is `picks` the shape this view takes? Every id must be one of the view's option ids (sort: alternating item
 * id, place id). Returns null when the shape is right, else why (for task-rules; the player only ever sees "Pick again.").
 */
export function shapeError(view: TaskView, picks: readonly string[]): string | null {
	if (!Array.isArray(picks) || picks.length < 1 || picks.length > 20) return '1 to 20 picks';
	if (picks.some((x) => typeof x !== 'string' || !OPT_ID.test(x))) return 'ids are ^[a-z0-9]{6}$';
	const ids = new Set(view.options.map((o) => o.id));
	const distinct = new Set(picks).size === picks.length;
	const k: TaskKind = view.kind;
	if (k === 'sort') {
		const places = new Set((view.extra?.places ?? []).map((x) => x.id));
		if (picks.length !== 2 * view.options.length) return `sort takes ${2 * view.options.length} ids`;
		const items = picks.filter((_, j) => j % 2 === 0), at = picks.filter((_, j) => j % 2 === 1);
		if (items.some((x) => !ids.has(x)) || new Set(items).size !== items.length || items.length !== ids.size) return 'sort: each item once';
		if (at.some((x) => !places.has(x))) return 'sort: each place one of extra.places';
		return null;
	}
	if (picks.some((x) => !ids.has(x))) return 'an id that is not an option';
	if (k === 'change' || k === 'order') return null;
	if (k === 'steps' || (k === 'route' && view.extra?.steps)) {
		const n = view.extra?.steps ?? 0;
		return picks.length === n && distinct ? null : `exactly ${n} distinct ids`;
	}
	if (k === 'first' && view.extra?.pickTwo) return picks.length === 2 && distinct ? null : 'exactly 2 distinct ids';
	if (picks.length !== 1) return 'exactly 1 id';
	if (k === 'spot' && view.extra?.tried && picks[0] === view.extra.tried) return 'not the row already tried';
	return null;
}

/** the grade of picks already mapped to the card's keys; `secondTry` (spot at L1-2 after a wrong first answer) caps at 1 */
export function gradeKeys(dealt: Dealt, keys: string[], secondTry = false): Stars {
	const s = dealt.grade(keys);
	const stars = (s === 0 || s === 1 || s === 2 || s === 3 ? s : 0) as Stars;
	return secondTry ? (stars === 3 ? 1 : 0) : stars;
}

/** the reaction line: the picked option's own (one-pick kinds) when the card gives one, else react[stars] */
export function reactionFor(view: TaskView, dealt: Dealt, keys: string[], stars: Stars): string {
	if (singlePick(view) && keys.length === 1) {
		const o = dealt.options.find((x) => x.key === keys[0]);
		if (o?.react) return o.react;
	}
	return dealt.react[stars] ?? '';
}

// ---------------------------------------------------------------- answers for a wanted grade (bots, task-rules)

function* perms<T>(a: T[], n: number, prefix: T[] = []): Generator<T[]> {
	if (prefix.length === n) {
		yield prefix;
		return;
	}
	for (const x of a) if (!prefix.includes(x)) yield* perms(a, n, [...prefix, x]);
}

/**
 * Candidate answers (as option ids, in the view's shape) for a view: every single pick, every ordered pair, every ordering
 * of steps (≤ 6! = 720), every sort assignment (≤ 3^5 = 243 with 5 items), and for change and order a set of answers built
 * around the right one (exact, doubled, one off, over by the smallest) plus every single tap. Bounded; used to look for a
 * wanted grade.
 */
export function* candidates(view: TaskView, keyOf: Map<string, string>, dealt: Dealt): Generator<string[]> {
	const ids = view.options.map((o) => o.id);
	const k = view.kind;
	if (k === 'sort') {
		const places = (view.extra?.places ?? []).map((x) => x.id);
		const n = ids.length;
		const total = places.length ** n;
		for (let m = 0; m < Math.min(total, 5000); m++) {
			const out: string[] = [];
			let x = m;
			for (const id of ids) {
				out.push(id, places[x % places.length]);
				x = Math.floor(x / places.length);
			}
			yield out;
		}
		return;
	}
	if (k === 'steps' || (k === 'route' && view.extra?.steps)) {
		yield* perms(ids, view.extra?.steps ?? ids.length);
		return;
	}
	if (k === 'first' && view.extra?.pickTwo) {
		yield* perms(ids, 2);
		return;
	}
	if (k === 'change') {
		const val = new Map(view.options.map((o) => [o.id, o.v ?? 0]));
		const total = view.extra?.total ?? 0;
		const byVal = [...val.entries()].sort((a, b) => b[1] - a[1]);
		const make = (amount: number, skip?: number): string[] | null => {
			// fewest pieces by DP over the gcd unit (the denominations here are small)
			const vals = byVal.filter(([, v]) => v > 0 && v !== skip);
			const g = vals.reduce((a, [, v]) => gcdN(a, v), 0) || 1;
			if (amount < 0 || amount % g) return null;
			const n = amount / g;
			if (n > 200_000) return null;
			const best = new Array<number>(n + 1).fill(Infinity), via = new Array<number>(n + 1).fill(-1);
			best[0] = 0;
			for (let a = 1; a <= n; a++) for (let j = 0; j < vals.length; j++) {
				const u = vals[j][1] / g;
				if (u <= a && best[a - u] + 1 < best[a]) {
					best[a] = best[a - u] + 1;
					via[a] = j;
				}
			}
			if (!Number.isFinite(best[n])) return null;
			const out: string[] = [];
			for (let a = n; a > 0; a -= vals[via[a]][1] / g) out.push(vals[via[a]][0]);
			return out;
		};
		const exact = make(total);
		if (exact) {
			yield exact;
			// the same total in more pieces: split the largest piece into the smallest notes that make it
			for (const [id, v] of byVal) {
				const alt = make(total, v);
				if (alt && alt.length > exact.length) yield alt;
				void id;
			}
			const smallest = byVal[byVal.length - 1];
			for (const [id] of byVal) yield [...exact, id];
			yield [...exact, smallest[0]];
			if (exact.length > 1) yield exact.slice(1);
		}
		for (const id of ids) yield [id];
		return;
	}
	if (k === 'order') {
		// every tile 0, 1 or 2 times (a third tap clears it): at most 3^9 = 19,683 answers, fewest taps first
		const n = ids.length;
		const vecs: number[][] = [];
		for (let m = 0; m < 3 ** n; m++) {
			const v: number[] = [];
			let x = m;
			for (let j = 0; j < n; j++) {
				v.push(x % 3);
				x = Math.floor(x / 3);
			}
			if (v.some((c) => c > 0)) vecs.push(v);
		}
		vecs.sort((a, b) => a.reduce((s, c) => s + c, 0) - b.reduce((s, c) => s + c, 0));
		for (const v of vecs) yield v.flatMap((c, j) => Array<string>(c).fill(ids[j]));
		return;
	}
	for (const id of ids) yield [id];
}
function gcdN(a: number, b: number): number {
	return b ? gcdN(b, a % b) : a;
}

/**
 * An answer (option ids) whose grade is exactly `want`, or the closest grade below it, else the best found. The sim's task
 * policies use it (§6.15): "the policy picks the option with the wanted grade".
 */
export function answerFor(view: TaskView, keyOf: Map<string, string>, dealt: Dealt, want: Stars): { picks: string[]; stars: Stars } | null {
	let fallback: { picks: string[]; stars: Stars } | null = null;
	let n = 0;
	for (const picks of candidates(view, keyOf, dealt)) {
		if (++n > 25_000) break;
		if (shapeError(view, picks)) continue;
		const s = gradeKeys(dealt, picks.map((x) => keyOf.get(x)!));
		if (s === want) return { picks, stars: s };
		if (s < want && (!fallback || s > fallback.stars || fallback.stars > want)) fallback = { picks, stars: s };
		else if (!fallback) fallback = { picks, stars: s };
	}
	return fallback;
}
