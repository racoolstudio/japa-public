/**
 * W's card kit (WORK-SPEC §3, §6.3; owner W): the per-kind builders W's card files call, and the dressing every card
 * shares (who is asking, the regular's recall line, money in the shift's currency, pronouns). Server-only.
 *
 * Every builder returns a CardDef whose `deal` is a pure function of the secret stream `r` and the Dress `d` (§6.3): no
 * `now`, no Math.random, no ctx.rng. Labels passed to `r` are fixed strings, so a re-derivation at answer time deals
 * exactly the same view (§6.5 step 4).
 *
 * Grades follow §3.2:
 * - choice kinds (reply, fix, crowd, route by choice, moments): the picked option's stars, exactly one 3-star option;
 * - spot: the odd row 3, any other 0 (the server's own second try at L1-2 caps it at 1, act.ts);
 * - first: right 3, the right second picked as first 1, else 0; from L4 (pickTwo) both right 3, first right 2, second right 1;
 * - steps and stops: all in order 3, one neighbouring swap 2, the first right 1, else 0;
 * - sort: all right 3, one wrong 2, two wrong 1, else 0;
 * - change: exact 3, exact with at least twice the notes needed 2, over by the smallest button 1, else 0;
 * - order: all right 3, one wrong or missing 2, two 1, else 0;
 * - haggle: the counters are cost (1), her offer (2), the best under the going rate (3), the going rate or more (0).
 */
import type { Currency } from '../../../game/types.ts';
import type { Level, Stars, TaskFamily, TaskKind, TaskView } from '../../../game/tasks.ts';
import { fmtMoney } from '../../../game/money.ts';
import type { CardDef, Dealt, DealtOption, Dress, Rand } from '../types.ts';
import { pick, shuffle } from '../rand.ts';
import { pron, type Person } from '../names.ts';
import { hasBanned } from '../../../game/banned.ts';

export type { CardDef, Dress, Rand };

/** bump whenever a builder's output or grade changes: E folds it into every card's effective version (§6.3) */
export const KIT_VERSION = 2;
export type React4 = [string, string, string, string];

/** what every card's deal needs: the meta of the CardDef */
export interface Meta {
	id: string;
	v?: number;
	family: CardDef['family'];
	kind?: TaskKind;
	minLevel?: Level;
	maxLevel?: Level;
	cities?: CardDef['cities'];
	jobs?: string[];
	regular?: string;
	moment?: true;
	event?: CardDef['event'];
}

// ---------------------------------------------------------------- the people

/** the named NPCs' genders, for pronouns when a regular is the customer (config NPCS has no gender) */
const NPC_G: Record<string, 'f' | 'm'> = {
	chioma: 'f', bros: 'm', mamaT: 'f', kelvin: 'm', pastor: 'm', djTunde: 'm', iya: 'f', coachB: 'm', madamK: 'f', agentJ: 'm',
	baba: 'm', nkechi: 'f', precious: 'f', demola: 'm', madamRonke: 'f', prophetEzekiel: 'm', babaAgba: 'm', chairman: 'm',
	honourable: 'm', hajia: 'f', drIsa: 'm', timi: 'm', imam: 'm', sam: 'm', dede: 'm', ngozi: 'f', engrT: 'm', burnaFan: 'm',
	mamaAba: 'f', shola: 'f', mrPatel: 'm', dami: 'f', auntyF: 'f', ola: 'm', priya: 'f', seun: 'm', pastorD: 'm', uche: 'm',
	bola: 'f', jamal: 'm', titi: 'f'
};

export interface Ctx {
	r: Rand;
	d: Dress;
	/** the person the card is about: the regular when one was chosen, else a customer from names.ts */
	p: Person;
	/** the regular's NPC key when the person is the regular */
	npc?: string;
	/** pronouns of p: she / he, She / He, her / his, Her / His, him / her */
	she: string; She: string; her: string; Her: string; him: string;
	/** herself / himself */
	self: string;
	/** money in the shift's currency: m(1500) = "₦1,500" (major units in, minor units handled) */
	m: (major: number) => string;
	/** the shift's place, neutral (never a brand) */
	place: string;
	/** Nigeria (lagos, abuja, ph) */
	ng: boolean;
	/** an integer in [lo, hi] from the stream */
	int: (label: string, lo: number, hi: number) => number;
	/** one entry of a list from the stream */
	one: <T>(label: string, list: readonly T[]) => T;
	/** another customer (not p), for cards with a second person */
	other: (label: string) => Person;
	/** n different people, none of them p (a queue, a register) */
	others: (label: string, n: number) => Person[];
}

export function ctx(r: Rand, d: Dress, opts: { useRegular?: boolean } = {}): Ctx {
	// a regular whose name is on the banned list (the NPC listed as "Burna fan", §3.3 row 32) is never the customer
	const reg = opts.useRegular !== false && d.regular && !hasBanned(d.regular.name) ? d.regular : undefined;
	const p: Person = reg ? { name: reg.name, emoji: reg.emoji, g: NPC_G[reg.key] ?? 'f' } : d.person(r, 'who');
	const pr = pron(p);
	return {
		r, d, p, npc: reg?.key,
		she: pr.she, She: pr.She, her: pr.her, Her: pr.Her, him: pr.him, self: p.g === 'f' ? 'herself' : 'himself',
		m: (major: number) => fmtMoney(Math.round(major * 100), d.cur),
		place: d.placeName,
		ng: d.city === 'lagos' || d.city === 'abuja' || d.city === 'ph',
		int: (label, lo, hi) => lo + pick(r, 'int:' + label, hi - lo + 1),
		one: (label, list) => list[pick(r, 'one:' + label, list.length)],
		other: (label) => {
			for (let k = 0; k < 6; k++) {
				const q = d.person(r, `other:${label}:${k}`);
				if (q.name !== p.name) return q;
			}
			return d.person(r, `other:${label}:x`);
		},
		others: (label, n) => {
			const out: Person[] = [];
			for (let k = 0; out.length < n && k < n * 8; k++) {
				const q = d.person(r, `others:${label}:${k}`);
				if (q.name !== p.name && !out.some((x) => x.name === q.name)) out.push(q);
			}
			return out;
		}
	};
}

/** a person with their pronouns, for a second person in a card (a rider, a colleague) */
export interface Who extends Person { she: string; She: string; her: string; Her: string; him: string; self: string }
export const withPron = (p: Person): Who => ({ ...p, ...pron(p), self: p.g === 'f' ? 'herself' : 'himself' });

/** the view's `who`: the regular (with npc) or the customer */
export const whoOf = (c: Ctx, role: string, emoji?: string): TaskView['who'] =>
	c.npc ? { name: c.p.name, emoji: c.p.emoji, role, npc: c.npc } : { name: c.p.name, emoji: emoji ?? c.p.emoji, role };

/** a role-only `who` (a ticket, a system, a crowd): never a regular */
export const nobody = (name: string, emoji: string, role: string): TaskView['who'] => ({ name, emoji, role });

/**
 * §4.4: a regular's opening line after a good result with them (2 or 3 stars); nothing after 0 or 1 (never a reminder of
 * a bad result). Family voice: Nigerian Pidgin at home, the city's own voice abroad.
 */
export function recall(c: Ctx, lines?: { three?: string; two?: string }): string | undefined {
	const last = c.d.regular?.last;
	if (!c.npc || (last !== 2 && last !== 3)) return undefined;
	if (last === 3) return lines?.three ?? (c.ng ? 'You did am correct last time. Do am again o.' : 'You were brilliant last time. Same again?');
	return lines?.two ?? (c.ng ? 'Last time was correct. Abeg, sharp sharp today.' : 'Last time was spot on. Quick one today?');
}

// ---------------------------------------------------------------- text

/** joins a list as "a, b and c" */
export const and = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);
/** a capital first letter */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- choice kinds

/** an option of a choice card: [label, stars, own reaction?, 'bribe'?] */
export type Opt = [string, Stars, string?, 'bribe'?];

export interface ChoiceBody {
	title: string;
	who: TaskView['who'];
	prompt: string;
	options: Opt[];
	react: React4;
	recall?: string;
}

const optKeys = (n: number) => Array.from({ length: n }, (_, k) => 'o' + k);

/** reply, fix, crowd, route by choice and moments: one pick, graded by the option's stars */
export function choice(meta: Meta, body: (c: Ctx) => ChoiceBody, o: { useRegular?: boolean } = {}): CardDef {
	const kind = meta.kind ?? 'reply';
	if (!['reply', 'fix', 'crowd', 'route'].includes(kind)) throw new Error(`${meta.id}: choice() takes reply, fix, crowd or route`);
	return def(meta, kind, (r, d) => {
		const b = body(ctx(r, d, o));
		const keys = optKeys(b.options.length);
		const options: DealtOption[] = b.options.map(([label, , react, tag], k) => ({ key: keys[k], label, ...(react ? { react } : {}), ...(tag ? { tag } : {}) }));
		const stars = new Map(keys.map((k, i) => [k, b.options[i][1]]));
		return {
			title: b.title, who: b.who, prompt: b.prompt, options,
			...(b.recall ? { extra: { recall: b.recall } } : {}),
			grade: (picks) => stars.get(picks[0]) ?? 0,
			react: b.react
		};
	});
}

/** spot: one odd row among 4-6; `keep` keeps the rows in the card's order (code, a ledger, a list); `mono` marks code */
export interface SpotBody {
	title: string;
	who: TaskView['who'];
	prompt: string;
	/** the rows; `odd` is the index of the one that is wrong */
	rows: string[];
	odd: number;
	react: React4;
	/** react of the odd row: why it was the one */
	why?: string;
	mono?: true;
	keep?: true;
	recall?: string;
}
export function spot(meta: Meta, body: (c: Ctx) => SpotBody, o: { useRegular?: boolean } = {}): CardDef {
	return def(meta, 'spot', (r, d) => {
		const b = body(ctx(r, d, o));
		const keys = optKeys(b.rows.length);
		return {
			title: b.title, who: b.who, prompt: b.prompt,
			options: b.rows.map((label, k) => ({ key: keys[k], label, ...(b.mono ? { mono: true as const } : {}), ...(k === b.odd && b.why ? { react: b.why } : {}) })),
			...(b.keep || b.mono ? { keepOrder: true as const } : {}),
			...(b.recall ? { extra: { recall: b.recall } } : {}),
			grade: (picks) => (picks[0] === keys[b.odd] ? 3 : 0),
			react: b.react
		};
	});
}

/** first: people with their rank (1 = first, 2 = the right second, 0 = later); from `pickTwoFrom` the player picks two */
export interface FirstBody {
	title: string;
	who: TaskView['who'];
	prompt: string;
	/** [label, rank, own reaction when picked first (single pick only)] */
	people: [string, 0 | 1 | 2, string?][];
	react: React4;
	recall?: string;
}
export function first(meta: Meta, body: (c: Ctx) => FirstBody, o: { useRegular?: boolean; pickTwoFrom?: Level } = {}): CardDef {
	const from = o.pickTwoFrom ?? 4;
	return def(meta, 'first', (r, d) => {
		const b = body(ctx(r, d, o));
		const keys = optKeys(b.people.length);
		const k1 = keys[b.people.findIndex((x) => x[1] === 1)];
		const k2 = keys[b.people.findIndex((x) => x[1] === 2)];
		const two = d.lvl >= from;
		return {
			title: b.title, who: b.who, prompt: b.prompt,
			options: b.people.map(([label, , react], k) => ({ key: keys[k], label, ...(react && !two ? { react } : {}) })),
			extra: { ...(two ? { pickTwo: true as const } : {}), ...(b.recall ? { recall: b.recall } : {}) },
			grade: (picks) => {
				if (!two) return picks[0] === k1 ? 3 : picks[0] === k2 ? 1 : 0;
				const a = picks[0] === k1, s = picks[1] === k2;
				return a && s ? 3 : a ? 2 : s ? 1 : 0;
			},
			react: b.react
		};
	});
}

/** steps and stops: `steps` in the right order; `decoys` are extra rows that are never right (stops behind you) */
export interface StepsBody {
	title: string;
	who: TaskView['who'];
	prompt: string;
	steps: string[];
	decoys?: string[];
	react: React4;
	recall?: string;
}
/** grade a tap order against the right order (§3.2 K4) */
export function gradeOrder(picks: readonly string[], right: readonly string[]): Stars {
	if (picks.length !== right.length) return 0;
	const wrong = right.map((k, i) => (picks[i] === k ? -1 : i)).filter((i) => i >= 0);
	if (!wrong.length) return 3;
	if (wrong.length === 2 && wrong[1] === wrong[0] + 1 && picks[wrong[0]] === right[wrong[1]] && picks[wrong[1]] === right[wrong[0]]) return 2;
	return picks[0] === right[0] ? 1 : 0;
}
export function steps(meta: Meta, body: (c: Ctx) => StepsBody, o: { useRegular?: boolean } = {}): CardDef {
	const kind = meta.kind ?? 'steps';
	if (kind !== 'steps' && kind !== 'route') throw new Error(`${meta.id}: steps() takes steps or route (stops)`);
	return def(meta, kind, (r, d) => {
		const b = body(ctx(r, d, o));
		const right = b.steps.map((_, k) => 's' + k);
		const all = [...b.steps.map((label, k) => ({ key: right[k], label })), ...(b.decoys ?? []).map((label, k) => ({ key: 'x' + k, label }))];
		// the shown order: shuffled, and never already the right order
		let shown = shuffle(r, 'steps', all);
		// (gate, 14 Oct; atk steps.ts: rotating a right-order shuffle made "rotate right" score 3 stars 31 % of the time on
		// 3-step cards) shuffle again under a new label instead; the rotation is only the last resort
		const inOrder = (xs: typeof all) => xs.slice(0, right.length).every((x, i) => x.key === right[i]);
		for (let k = 1; k < 24 && inOrder(shown); k++) shown = shuffle(r, 'steps~' + k, all);
		if (inOrder(shown)) shown = [...shown.slice(1), shown[0]];
		return {
			title: b.title, who: b.who, prompt: b.prompt, options: shown, keepOrder: true,
			extra: { steps: right.length, ...(b.recall ? { recall: b.recall } : {}) },
			grade: (picks) => gradeOrder(picks, right),
			react: b.react
		};
	});
}

/** sort: tap an item, then its place */
export interface SortBody {
	title: string;
	who: TaskView['who'];
	prompt: string;
	places: string[];
	/** [label, index of its place] */
	items: [string, number][];
	react: React4;
	recall?: string;
}
export function sort(meta: Meta, body: (c: Ctx) => SortBody, o: { useRegular?: boolean } = {}): CardDef {
	return def(meta, 'sort', (r, d) => {
		const b = body(ctx(r, d, o));
		const items = b.items.map(([label], k) => ({ key: 'i' + k, label }));
		const places = b.places.map((label, k) => ({ key: 'p' + k, label }));
		const right = new Map(b.items.map(([, at], k) => ['i' + k, 'p' + at]));
		return {
			title: b.title, who: b.who, prompt: b.prompt, options: items, places,
			...(b.recall ? { extra: { recall: b.recall } } : {}),
			grade: (picks) => {
				let wrong = 0;
				for (let k = 0; k < picks.length; k += 2) if (right.get(picks[k]) !== picks[k + 1]) wrong++;
				return wrong === 0 ? 3 : wrong === 1 ? 2 : wrong === 2 ? 1 : 0;
			},
			react: b.react
		};
	});
}

// ---------------------------------------------------------------- money kinds

/** the buttons per currency (§3.2), minor units */
export const DENOMS: Record<Currency, number[]> = {
	NGN: [100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000],
	GBP: [2000, 1000, 500, 200, 100, 50, 20, 10, 5],
	CAD: [2000, 1000, 500, 200, 100, 25, 10, 5],
	USD: [2000, 1000, 500, 100, 25, 10, 5, 1]
};
/** a button's face: ₦1,000; £5; 50p; C$2; 25¢; $1; 1¢ */
export function face(minor: number, cur: Currency): string {
	if (cur === 'GBP' && minor < 100) return minor + 'p';
	if ((cur === 'CAD' || cur === 'USD') && minor < 100) return minor + '¢';
	return fmtMoney(minor, cur);
}
/** the fewest notes and coins that make `minor` from `denoms` (greedy works for every set here), or null */
export function fewest(minor: number, denoms: readonly number[]): number | null {
	let left = minor, n = 0;
	for (const v of denoms) { n += Math.floor(left / v); left %= v; }
	return left === 0 ? n : null;
}
/** the smallest step a price may take in each currency (§3.2: ₦10; prices in 5p; cash in 5¢; 1¢) */
export const STEP: Record<Currency, number> = { NGN: 1000, GBP: 5, CAD: 5, USD: 1 };

export interface ChangeBody {
	title: string;
	who: TaskView['who'];
	prompt: string;
	/** what you hand over, minor units of d.cur */
	total: number;
	react: React4;
	/** buttons not offered this time (a "no ₦50 notes" ask, L5) */
	without?: number[];
	recall?: string;
}
export function change(meta: Meta, body: (c: Ctx) => ChangeBody, o: { useRegular?: boolean } = {}): CardDef {
	return def(meta, 'change', (r, d) => {
		const b = body(ctx(r, d, o));
		const denoms = DENOMS[d.cur].filter((v) => !(b.without ?? []).includes(v));
		const need = fewest(b.total, denoms);
		if (need === null || need > 12) throw new Error(`${meta.id}: ${b.total} cannot be made in 12 pieces from ${denoms.join(',')}`);
		const keys = denoms.map((_, k) => 'd' + k);
		const value = new Map(keys.map((k, i) => [k, denoms[i]]));
		const smallest = denoms[denoms.length - 1];
		return {
			title: b.title, who: b.who, prompt: b.prompt,
			options: denoms.map((v, k) => ({ key: keys[k], label: face(v, d.cur), v })),
			keepOrder: true,
			extra: { total: b.total, cur: d.cur, multi: true, ...(b.recall ? { recall: b.recall } : {}) },
			grade: (picks) => {
				const sum = picks.reduce((s, k) => s + (value.get(k) ?? 0), 0);
				if (sum === b.total) return picks.length >= 2 * need ? 2 : 3;
				return sum === b.total + smallest ? 1 : 0;
			},
			react: b.react
		};
	});
}

/** order: tiles; the order wants some of them once or twice */
export interface OrderBody {
	title: string;
	who: TaskView['who'];
	prompt: string;
	tiles: string[];
	/** tile index → how many (1 or 2) */
	want: Record<number, 1 | 2>;
	react: React4;
	recall?: string;
}
export function order(meta: Meta, body: (c: Ctx) => OrderBody, o: { useRegular?: boolean } = {}): CardDef {
	return def(meta, 'order', (r, d) => {
		const b = body(ctx(r, d, o));
		const keys = b.tiles.map((_, k) => 't' + k);
		return {
			title: b.title, who: b.who, prompt: b.prompt,
			options: b.tiles.map((label, k) => ({ key: keys[k], label })),
			extra: { multi: true, ...(b.recall ? { recall: b.recall } : {}) },
			grade: (picks) => {
				const got = new Map<string, number>();
				for (const k of picks) got.set(k, (got.get(k) ?? 0) + 1);
				let off = 0;
				keys.forEach((k, i) => { if ((got.get(k) ?? 0) !== (b.want[i] ?? 0)) off++; });
				return off === 0 ? 3 : off === 1 ? 2 : off === 2 ? 1 : 0;
			},
			react: b.react
		};
	});
}

/**
 * haggle (§3.2 K11): her offer, your cost and the going rate are on the screen. Four counters: cost (1 star), her offer
 * (2), the best counter under the going rate (3), the going rate or more (0, she walks). Her secret limit is drawn in
 * [p3, p4) and only picks the reaction line.
 */
export interface HaggleBody {
	title: string;
	who: TaskView['who'];
	prompt: string;
	/** major units of d.cur */
	cost: number;
	offer: number;
	rate: number;
	/** the 3-star counter, under the rate; defaults to rate − one price step of the goods */
	best: number;
	/** the counter at or above the rate (she walks); defaults to rate */
	over?: number;
	/** labels: [cost, offer, best, over] (each gets the price prepended) */
	say?: [string, string, string, string];
	/** one price step (the loss counter sits a step under cost, the high one two over `over`); defaults to rate − best */
	step?: number;
	/** the loss counter's label and reaction (0 stars: sold under cost) */
	sayLoss?: string;
	lossReact?: string;
	react: React4;
	/** reaction lines for a 3-star sale: [limit near p3 (grumbling), limit near p4 (smiling)] */
	paid?: [string, string];
	recall?: string;
}
export function haggle(meta: Meta, body: (c: Ctx) => HaggleBody, o: { useRegular?: boolean } = {}): CardDef {
	return def(meta, 'haggle', (r, d) => {
		const c = ctx(r, d, o);
		const b = body(c);
		const over = b.over ?? b.rate;
		const p = [b.cost, b.offer, b.best, over];
		if (!(b.cost < b.offer && b.offer < b.best && b.best < b.rate && over >= b.rate)) throw new Error(`${meta.id}: counters out of order ${p.join(' ')} rate ${b.rate}`);
		const say = b.say ?? ['', '', '', ''];
		const lim = b.best + (over - b.best) * r('limit');
		const near3 = lim - b.best < (over - b.best) / 2;
		const react: React4 = [...b.react];
		if (b.paid) react[3] = near3 ? b.paid[0] : b.paid[1];
		// (gate, 14 Oct; atk blind.ts: the 3-star counter was always the third button) one of three counter sets per deal, so
		// the 3-star counter lands 2nd, 3rd or 4th: [cost, offer, best, over], [offer, best, over, over + 2 steps] or
		// [cost − a step (a loss, 0), cost, offer, best]. The best counter is always the highest under the going rate and
		// the next one up (when shown) is at or above it, so the grade never depends on the limit
		const step = b.step ?? b.rate - b.best;
		const base: { key: string; price: number; stars: Stars; say: string; react?: string }[] = p.map((x, k) => ({ key: 'c' + k, price: x, stars: ([1, 2, 3, 0] as Stars[])[k], say: say[k] }));
		const shape = step > 0 && b.cost - step > 0 ? pick(r, 'shape', 3) : 0;
		const shown =
			shape === 1 ? [base[1], base[2], base[3], { key: 'c5', price: over + 2 * step, stars: 0 as Stars, say: '' }]
			: shape === 2 ? [{ key: 'c4', price: b.cost - step, stars: 0 as Stars, say: b.sayLoss ?? '', react: b.lossReact ?? 'Under what it cost you. A happy buyer and a lighter purse.' }, base[0], base[1], base[2]]
			: base;
		return {
			title: b.title, who: b.who, prompt: b.prompt,
			// low to high, as a trader thinks of them
			options: shown.slice().sort((a, b) => a.price - b.price).map((x) => ({ key: x.key, label: (c.m(x.price) + (x.say ? ' ' + x.say : '')).trim(), ...(x.react ? { react: x.react } : {}) })),
			keepOrder: true,
			extra: { cost: Math.round(b.cost * 100), offer: Math.round(b.offer * 100), rate: Math.round(b.rate * 100), cur: d.cur, ...(b.recall ? { recall: b.recall } : {}) },
			grade: (picks) => shown.find((x) => x.key === picks[0])?.stars ?? 0,
			react,
			limit: Math.round(lim * 100)
		};
	});
}

// ---------------------------------------------------------------- the CardDef

function def(meta: Meta, kind: TaskKind, deal: (r: Rand, d: Dress) => Dealt): CardDef {
	return {
		id: meta.id,
		v: meta.v ?? 1,
		family: meta.family,
		kind,
		minLevel: meta.minLevel ?? 1,
		...(meta.maxLevel ? { maxLevel: meta.maxLevel } : {}),
		...(meta.cities ? { cities: meta.cities } : {}),
		...(meta.jobs ? { jobs: meta.jobs } : {}),
		...(meta.regular ? { regular: meta.regular } : {}),
		...(meta.moment ? { moment: true as const } : {}),
		...(meta.event ? { event: meta.event } : {}),
		deal
	};
}

/** a family's cards: fills in `family` */
export const fam = (family: TaskFamily | 'all') => (m: Omit<Meta, 'family'>): Meta => ({ ...m, family });
