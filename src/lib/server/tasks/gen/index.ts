/**
 * Generators per kind (WORK-SPEC §3.2, §3.4; builder E). W's cards call these builders: a card supplies the words and the
 * small item lists; the builder draws the generated parts from the secret stream, lays out the options and writes the
 * grade, so every card of a kind grades by the same rule (§3.2) and every shape matches act.ts's check (§6.5 step 3).
 *
 * Bump GEN_VERSION whenever a builder's output or grading changes: it folds into every card's effective version (§6.3), so
 * a deploy that changes a generator retires open tasks cleanly ("That customer has gone. No wahala.").
 *
 * Every builder is pure: the same `r` and `d` give the same Dealt. Labels are scoped ('gen:…'), so a card's own draws
 * (r('price'), r('who')) never collide with a builder's.
 */
import type { Currency } from '../../../game/types.ts';
import type { Level, Stars, TaskView } from '../../../game/tasks.ts';
import { fmtMoney } from '../../../game/money.ts';
import type { Dealt, DealtOption, Dress, Rand } from '../types.ts';
import { pick, shuffle } from '../rand.ts';

export const GEN_VERSION = 2;

type Who = TaskView['who'];
type Reacts = [string, string, string, string];
type Extra = Dealt['extra'];
/** what every builder takes */
export interface Base { title: string; who: Who; prompt: string; react: Reacts; extra?: Extra }

const KEYS = 'abcdefghijklmnopqrstuvwxyz';
const keyOf = (i: number) => (i < 26 ? KEYS[i] : `k${i}`);
const lvlPick = (lvl: Level, l1: number, l3: number, l5: number) => (lvl < 3 ? l1 : lvl < 5 ? l3 : l5);

// ---------------------------------------------------------------- who and recall

/**
 * The person a card is about: the dealt regular when there is one (name, emoji, npc key), else a customer from this city's
 * names (names.ts). `role`: customer | passenger | patient | caller | student | resident | guest | client | visitor | Oga
 */
export function whoFor(r: Rand, d: Dress, role: string, label = 'who'): Who {
	if (d.regular) return { name: d.regular.name, emoji: d.regular.emoji, role, npc: d.regular.key };
	const p = d.person(r, label);
	return { name: p.name, emoji: p.emoji, role };
}
/**
 * A regular's recall line (§4.4): only after a 2- or 3-star result with them; never after 0 or 1 (no reminder of a bad
 * result). Put it in `extra.recall`. deal.ts strips any recall that breaks this rule.
 */
export function recallFor(d: Dress, lines: { 3: string; 2: string }): string | undefined {
	const last = d.regular?.last;
	return last === 3 ? lines[3] : last === 2 ? lines[2] : undefined;
}

// ---------------------------------------------------------------- money

/** change buttons per currency, minor units, largest first (§3.2: at most 9) */
export const DENOMS: Record<Currency, readonly number[]> = {
	NGN: [100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000],
	GBP: [2_000, 1_000, 500, 200, 100, 50, 20, 10, 5],
	CAD: [2_000, 1_000, 500, 200, 100, 25, 10, 5],
	USD: [2_000, 1_000, 500, 100, 25, 10, 5, 1]
};
/** prices step: ₦10, 5p, 5¢ (Canada has no penny), 1¢ */
export const PRICE_STEP: Record<Currency, number> = { NGN: 1_000, GBP: 5, CAD: 5, USD: 1 };
/** a button's label: "₦1,000", "£2", "50p", "C$5", "25¢", "$20" */
export function noteLabel(cur: Currency, v: number): string {
	if (cur === 'NGN') return fmtMoney(v, 'NGN');
	if (v < 100) return cur === 'GBP' ? `${v}p` : `${v}¢`;
	return cur === 'CAD' ? `C$${v / 100}` : cur === 'GBP' ? `£${v / 100}` : `$${v / 100}`;
}
/** money in a prompt: "₦3,500", "£7.35", "C$8.45", "US$12" (fmtMoney's own symbols) */
export const money = (cur: Currency, v: number): string => fmtMoney(v, cur);
/** a price in [min, max] (minor units) on the currency's step, from the stream */
export function priceIn(r: Rand, label: string, cur: Currency, min: number, max: number): number {
	const step = PRICE_STEP[cur];
	const lo = Math.ceil(min / step), hi = Math.floor(max / step);
	return (lo + pick(r, 'gen:price:' + label, Math.max(1, hi - lo + 1))) * step;
}
/** the smallest single note at or above `price` (what a customer hands over), else the sum of the largest notes that cover it */
export function payNote(cur: Currency, price: number): number {
	const notes = [...DENOMS[cur]].reverse();
	const one = notes.find((n) => n >= price);
	if (one !== undefined) return one;
	const big = DENOMS[cur][0];
	return Math.ceil(price / big) * big;
}
/** the fewest buttons that make `amount` exactly from `buttons` (Infinity when it cannot be made) */
export function minNotes(amount: number, buttons: readonly number[]): number {
	if (amount === 0) return 0;
	const g = buttons.reduce((a, b) => gcd(a, b), 0) || 1;
	if (amount % g) return Infinity;
	const n = amount / g;
	const best = new Array<number>(n + 1).fill(Infinity);
	best[0] = 0;
	const units = buttons.map((b) => b / g);
	for (let a = 1; a <= n; a++) for (const u of units) if (u <= a && best[a - u] + 1 < best[a]) best[a] = best[a - u] + 1;
	return best[n];
}
/** the fewest buttons as a list (largest first), for the bots and for task-rules */
export function makeChange(amount: number, buttons: readonly number[]): number[] | null {
	const sorted = [...buttons].sort((a, b) => b - a);
	const out: number[] = [];
	let left = amount;
	while (left > 0) {
		const b = sorted.find((x) => x <= left && minNotes(left - x, sorted) === minNotes(left, sorted) - 1);
		if (b === undefined) return null;
		out.push(b);
		left -= b;
	}
	return out;
}
function gcd(a: number, b: number): number {
	return b ? gcd(b, a % b) : a;
}

// ---------------------------------------------------------------- K1 change

/**
 * Count the change (K1). `owed`: what to hand over, minor units of d.cur, exactly makeable from the buttons. `avoid`: notes
 * she asked not to get (L5 "and no ₦50 notes"). Grades (§3.2): exact in under twice the fewest notes 3; exact with twice the
 * notes or more 2; exact but with a note she asked to avoid 1; over by no more than the smallest note the right change
 * uses 1 ("you dashed her ₦50"); short, or over by more 0. Picks: one button key per note handed over (repeats).
 */
export function change(_r: Rand, d: Dress, o: Base & { owed: number; avoid?: number[]; buttons?: number[] }): Dealt {
	const buttons = (o.buttons ?? [...DENOMS[d.cur]]).filter((v) => DENOMS[d.cur].includes(v));
	const allowed = buttons.filter((v) => !(o.avoid ?? []).includes(v));
	const fewest = minNotes(o.owed, allowed);
	if (!(o.owed > 0) || !Number.isFinite(fewest)) throw new Error(`change: ${o.owed} cannot be made from ${allowed.join(',')}`);
	const smallest = Math.min(...(makeChange(o.owed, allowed) ?? [PRICE_STEP[d.cur]]));
	const options: DealtOption[] = buttons.map((v) => ({ key: 'n' + v, label: noteLabel(d.cur, v), v }));
	const val = new Map(options.map((x) => [x.key, x.v!]));
	return {
		title: o.title, who: o.who, prompt: o.prompt, react: o.react, options, keepOrder: true,
		extra: { ...o.extra, total: o.owed, cur: d.cur, multi: true },
		grade(picks) {
			const sum = picks.reduce((a, k) => a + (val.get(k) ?? 0), 0);
			if (sum === o.owed) {
				if (picks.some((k) => (o.avoid ?? []).includes(val.get(k)!))) return 1;
				return picks.length >= 2 * fewest && picks.length > fewest ? 2 : 3;
			}
			return sum > o.owed && sum - o.owed <= smallest ? 1 : 0;
		}
	};
}

// ---------------------------------------------------------------- K3 reply, K6 fix, K7 route by choice, K8 crowd, moments

export interface ChoiceOpt {
	label: string;
	stars: Stars;
	/** this option's own reaction (≤ 90 characters), instead of react[stars] */
	react?: string;
	emoji?: string;
	mono?: true;
	/** a bribe: must be 0 stars and its reaction must show it failing (§3.5.3) */
	tag?: 'bribe';
	/** shown only from this level (reply: 3 options at L1-2, 4 from L3) */
	from?: Level;
	key?: string;
}
/** pick one (reply, fix, route by choice, crowd, moments; haggle and spot have their own builders). Stars are the option's */
export function choice(_r: Rand, d: Dress, o: Base & { options: ChoiceOpt[]; keepOrder?: true }): Dealt {
	const shown = o.options.filter((x) => (x.from ?? 1) <= d.lvl);
	const options: DealtOption[] = shown.map((x, i) => ({ key: x.key ?? keyOf(i), label: x.label, ...(x.emoji ? { emoji: x.emoji } : {}), ...(x.mono ? { mono: true as const } : {}), ...(x.tag ? { tag: x.tag } : {}), ...(x.react ? { react: x.react } : {}) }));
	const stars = new Map(options.map((x, i) => [x.key, shown[i].stars]));
	return {
		title: o.title, who: o.who, prompt: o.prompt, react: o.react, options, ...(o.keepOrder ? { keepOrder: true as const } : {}), ...(o.extra ? { extra: o.extra } : {}),
		grade: (picks) => stars.get(picks[0]) ?? 0
	};
}

// ---------------------------------------------------------------- K5 spot

/**
 * Spot the odd one (K5): exactly one row is `odd`. Right first time 3, else 0 (act.ts gives L1-2 one more try, capped at
 * 1 star). Rows by level (§3.2): 4 at L1-2, 5 at L3-4, 6 at L5, drawn from `rows` (the odd one always kept); `n` overrides.
 * Code lines and ledgers keep their order (`keepOrder`); other rows are shuffled by act.ts.
 */
export function spot(r: Rand, d: Dress, o: Base & { rows: { label: string; odd?: true; mono?: true; emoji?: string }[]; keepOrder?: true; n?: number }): Dealt {
	const oddAt = o.rows.findIndex((x) => x.odd);
	if (oddAt < 0 || o.rows.filter((x) => x.odd).length !== 1) throw new Error('spot: exactly one odd row');
	const n = Math.min(o.rows.length, o.n ?? lvlPick(d.lvl, 4, 5, 6));
	const others = o.rows.map((_, i) => i).filter((i) => i !== oddAt);
	const keep = new Set([oddAt, ...shuffle(r, 'gen:spot', others).slice(0, n - 1)]);
	const rows = o.rows.map((x, i) => ({ x, i })).filter(({ i }) => keep.has(i));
	const options: DealtOption[] = rows.map(({ x }, j) => ({ key: keyOf(j), label: x.label, ...(x.mono ? { mono: true as const } : {}), ...(x.emoji ? { emoji: x.emoji } : {}) }));
	const odd = options[rows.findIndex(({ i }) => i === oddAt)].key;
	return {
		title: o.title, who: o.who, prompt: o.prompt, react: o.react, options, ...(o.keepOrder ? { keepOrder: true as const } : {}), ...(o.extra ? { extra: o.extra } : {}),
		grade: (picks) => (picks[0] === odd ? 3 : 0)
	};
}

// ---------------------------------------------------------------- K9 first

/**
 * Who goes first (K9). `rank` 1 is the right first, 2 the right second. One pick (L1-3): `stars` when given, else rank 1 → 3,
 * rank 2 → 1, others 0. From L4 (`pickTwo`, default d.lvl ≥ 4): both right 3, first right 2, second right 1, else 0.
 * In a customer-given family the reward comes from the queue, never from the person put first (§5.2; act.ts).
 */
export function first(_r: Rand, d: Dress, o: Base & { people: { label: string; emoji?: string; rank?: number; stars?: Stars; react?: string }[]; pickTwo?: boolean }): Dealt {
	const two = o.pickTwo ?? d.lvl >= 4;
	const options: DealtOption[] = o.people.map((x, i) => ({ key: keyOf(i), label: x.label, ...(x.emoji ? { emoji: x.emoji } : {}), ...(!two && x.react ? { react: x.react } : {}) }));
	const k1 = options[o.people.findIndex((x) => x.rank === 1)]?.key;
	const k2 = options[o.people.findIndex((x) => x.rank === 2)]?.key;
	if (!k1 || (two && !k2)) throw new Error('first: rank 1 (and rank 2 for pickTwo) needed');
	const single = new Map(options.map((x, i) => [x.key, o.people[i].stars ?? (o.people[i].rank === 1 ? 3 : o.people[i].rank === 2 ? 1 : 0)] as const));
	return {
		title: o.title, who: o.who, prompt: o.prompt, react: o.react, options,
		extra: { ...o.extra, ...(two ? { pickTwo: true as const } : {}) },
		grade(picks) {
			if (!two) return (single.get(picks[0]) ?? 0) as Stars;
			if (picks[0] === k1 && picks[1] === k2) return 3;
			if (picks[0] === k1) return 2;
			return picks[1] === k2 ? 1 : 0;
		}
	};
}

// ---------------------------------------------------------------- K4 steps, K7 stops

/**
 * Steps in order (K4), or the next stops in order (K7 `route` with stops: same builder). `steps` in the right order; act.ts
 * shuffles them. All in order 3; one neighbouring swap 2; the first step right 1; else 0. Level sizes are the card's (§3.2:
 * L1 3, L3 4, L5 5): pass the list for this level.
 */
export function steps(_r: Rand, _d: Dress, o: Base & { steps: string[] }): Dealt {
	if (o.steps.length < 2) throw new Error('steps: at least 2');
	const options: DealtOption[] = o.steps.map((label, i) => ({ key: keyOf(i), label }));
	const right = options.map((x) => x.key);
	return {
		title: o.title, who: o.who, prompt: o.prompt, react: o.react, options,
		extra: { ...o.extra, steps: right.length },
		grade(picks) {
			if (picks.every((k, i) => k === right[i])) return 3;
			for (let i = 0; i + 1 < right.length; i++) {
				const sw = right.slice();
				[sw[i], sw[i + 1]] = [sw[i + 1], sw[i]];
				if (picks.every((k, j) => k === sw[j])) return 2;
			}
			return picks[0] === right[0] ? 1 : 0;
		}
	};
}
export const stops = steps;

// ---------------------------------------------------------------- K2 order

export interface MenuItem { key: string; label: string; emoji?: string }
/**
 * Serve the order (K2). `menu`: the tiles (6 at L1-2, 8 at L3-4, 9 at L5 by default, always including the wanted items);
 * `want`: item key → how many. Picks: one item key per tap (a second tap is ×2). Mistakes = the sum over items of
 * |served − wanted|: none 3, one 2, two 1, more 0.
 */
export function order(r: Rand, d: Dress, o: Base & { menu: MenuItem[]; want: Record<string, number>; tiles?: number }): Dealt {
	const wanted = Object.keys(o.want).filter((k) => o.want[k] > 0);
	if (!wanted.length || wanted.some((k) => !o.menu.some((m) => m.key === k))) throw new Error('order: every wanted item must be on the menu');
	const n = Math.max(wanted.length, Math.min(o.menu.length, o.tiles ?? lvlPick(d.lvl, 6, 8, 9)));
	const extra = shuffle(r, 'gen:order', o.menu.filter((m) => !wanted.includes(m.key))).slice(0, n - wanted.length).map((m) => m.key);
	const show = new Set([...wanted, ...extra]);
	const options: DealtOption[] = o.menu.filter((m) => show.has(m.key)).map((m) => ({ key: m.key, label: m.label, ...(m.emoji ? { emoji: m.emoji } : {}) }));
	return {
		title: o.title, who: o.who, prompt: o.prompt, react: o.react, options, keepOrder: true,
		extra: { ...o.extra, multi: true },
		grade(picks) {
			const got = new Map<string, number>();
			for (const k of picks) got.set(k, (got.get(k) ?? 0) + 1);
			let miss = 0;
			for (const m of options) miss += Math.abs((got.get(m.key) ?? 0) - (o.want[m.key] ?? 0));
			return miss === 0 ? 3 : miss === 1 ? 2 : miss === 2 ? 1 : 0;
		}
	};
}
/** draw an order: `n` different items from `menu` (L1 2, L3 3, L5 4 by default), each ×1, or ×2 with chance `double` */
export function drawOrder(r: Rand, d: Dress, menu: MenuItem[], o: { n?: number; double?: number } = {}): Record<string, number> {
	const n = Math.min(menu.length, o.n ?? lvlPick(d.lvl, 2, 3, 4));
	const out: Record<string, number> = {};
	for (const [j, m] of shuffle(r, 'gen:want', menu).slice(0, n).entries()) out[m.key] = r(`gen:want:x2:${j}`) < (o.double ?? 0.25) ? 2 : 1;
	return out;
}

// ---------------------------------------------------------------- K10 sort

/**
 * Put it in its place (K10). Picks alternate item key, place key; each item once (act.ts checks the shape). Items are drawn
 * from `items` (L1 3, L3 4, L5 5 by default; `n` overrides). All right 3, one wrong 2, two 1, else 0.
 */
export function sort(r: Rand, d: Dress, o: Base & { places: { key: string; label: string }[]; items: { label: string; place: string; emoji?: string }[]; n?: number }): Dealt {
	if (o.items.some((x) => !o.places.some((p) => p.key === x.place))) throw new Error('sort: every item needs one of the places');
	const n = Math.min(o.items.length, o.n ?? lvlPick(d.lvl, 3, 4, 5));
	const drawn = shuffle(r, 'gen:sort', o.items).slice(0, n);
	const options: DealtOption[] = drawn.map((x, i) => ({ key: keyOf(i), label: x.label, ...(x.emoji ? { emoji: x.emoji } : {}) }));
	const home = new Map(options.map((x, i) => [x.key, drawn[i].place]));
	return {
		title: o.title, who: o.who, prompt: o.prompt, react: o.react, options, places: o.places, ...(o.extra ? { extra: o.extra } : {}),
		grade(picks) {
			let wrong = 0;
			for (let i = 0; i + 1 < picks.length; i += 2) if (home.get(picks[i]) !== picks[i + 1]) wrong++;
			return wrong === 0 ? 3 : wrong === 1 ? 2 : wrong === 2 ? 1 : 0;
		}
	};
}

// ---------------------------------------------------------------- K11 haggle

/**
 * Haggle (K11), graded from the screen (§3.2): the four counters are your cost (1), her offer (2), the highest under the
 * going rate (3) and one at or above it (0, she walks). Her secret limit is drawn in [p3, rate) ⊂ [p3, p4); it only picks the 3-star
 * line: `react[3]` when it sits in the lower half ("She pays, grumbling"), `smile` in the upper half. Needs
 * cost < offer < rate − gap. `gap` (minor units) sets how close the counters sit: wider at L1, narrower at L5.
 */
export function haggle(r: Rand, d: Dress, o: Base & { cost: number; offer: number; rate: number; smile?: string; gap?: number }): Dealt & { limit: number } {
	const step = d.cur === 'NGN' ? 10_000 : 50;
	const gap = o.gap ?? step;
	const p1 = o.cost, p2 = o.offer, p3 = o.rate - gap, p4 = o.rate + step * lvlPick(d.lvl, 3, 2, 1);
	if (!(p1 < p2 && p2 < p3 && p3 < o.rate && o.rate <= p4)) throw new Error(`haggle: need cost < offer < rate − gap ≤ rate ≤ p4 (${p1}, ${p2}, ${p3}, ${o.rate}, ${p4})`);
	// below the going rate too, so she never "would have paid" more than the next stall asks
	const span = Math.max(1, Math.round((o.rate - p3) / PRICE_STEP[d.cur]));
	const limit = p3 + pick(r, 'gen:limit', span) * PRICE_STEP[d.cur];
	const upper = limit - p3 >= (o.rate - p3) / 2;
	const counters: [string, number, Stars][] = [['c', p1, 1], ['o', p2, 2], ['h', p3, 3], ['w', p4, 0]];
	const options: DealtOption[] = counters.map(([key, v]) => ({ key, label: money(d.cur, v) }));
	const stars = new Map(counters.map(([k, , s]) => [k, s]));
	const react: Reacts = [o.react[0], o.react[1], o.react[2], upper && o.smile ? o.smile : o.react[3]];
	return {
		title: o.title, who: o.who, prompt: o.prompt, react, options, limit,
		extra: { ...o.extra, cost: o.cost, offer: o.offer, rate: o.rate, cur: d.cur },
		grade: (picks) => stars.get(picks[0]) ?? 0
	};
}
