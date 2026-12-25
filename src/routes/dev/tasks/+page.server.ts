import { error, fail } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { Actions, PageServerLoad } from './$types';
import type { City, Currency } from '#lib/game/types.ts';
import { TASK_FAMILIES, TASK_JOBS, type Level, type Stars, type TaskFamily, type TaskView } from '#lib/game/tasks.ts';
import { ABROAD_JOBS, NG_JOBS } from '#lib/game/config.ts';
import type { CardDef } from '#lib/server/tasks/types.ts';

/**
 * /dev/tasks (WORK-SPEC §11.6, builder U): every card of a family at a level, dealt as the game deals it, in the real
 * task panel, with the grade of every answer and the 3-star answer worked out by trying every pick. Development only; it
 * writes nothing (the panel's final button grades here, on the page's own `grade` action, never through ?/act).
 * `?family=pos&level=1&city=lagos&seed=1`, and `&card=<id>&dock=1` for one card docked like the game (screenshots, e2e 9).
 */
const CUR: Record<City, Currency> = { lagos: 'NGN', abuja: 'NGN', ph: 'NGN', london: 'GBP', toronto: 'CAD', houston: 'USD' };
const SALT = 'dev-tasks';
const SINGLE = new Set(['reply', 'crowd', 'fix', 'haggle', 'spot']);

/** the job keys of a family in a city (Nigeria: the job's own city; abroad: `city:job`) */
function jobsOf(fam: TaskFamily | 'all', city: City): string[] {
	return Object.keys(TASK_JOBS).filter((k) => {
		if (fam !== 'all' && TASK_JOBS[k].family !== fam) return false;
		const c = k.indexOf(':');
		return c < 0 ? NG_JOBS[k]?.city === city : k.slice(0, c) === city;
	});
}
function placeOf(job: string, city: City): string {
	const c = job.indexOf(':');
	return c < 0 ? (NG_JOBS[job]?.place ?? 'home') : (ABROAD_JOBS[city]?.[job.slice(c + 1)]?.place ?? 'home');
}
function cityFor(card: CardDef, want: City): City {
	if (!card.cities?.length || card.cities.includes(want)) return want;
	return card.cities[0];
}
interface Dealt1 {
	view: TaskView;
	grade: (picks: string[]) => Stars;
	react: (picks: string[], stars: Stars) => string;
	limit?: number;
	job: string;
	city: City;
	reacts: [string, string, string, string];
}
/** one card dealt exactly as the game deals it (E's devDeal: the same view, fresh ids and order as act.ts) */
async function dealOne(card: CardDef, o: { seed: number; level: Level; city: City }): Promise<Dealt1> {
	const city = cityFor(card, o.city);
	const job = card.jobs?.find((j) => jobsOf('all', city).includes(j)) ?? card.jobs?.[0] ?? jobsOf(card.family, city)[0] ?? jobsOf(card.family, 'lagos')[0] ?? 'pos';
	const { devDeal } = await import('#lib/server/tasks/deal.ts');
	// a card written for a regular deals with that regular, as the game does (§6.6); others with a stranger
	const x = devDeal(card, { salt: SALT, seed: o.seed, city, cur: CUR[city], place: placeOf(job, city), lvl: o.level, job, until: Date.now() + 3_600_000, ...(card.regular ? { regular: { key: card.regular } } : {}) });
	const reacts = ([0, 1, 2, 3] as Stars[]).map((st) => x.react([], st)) as [string, string, string, string];
	return { view: x.view, grade: x.grade, react: x.react, limit: x.limit, job, city, reacts };
}

/** every pick of the right shape, small enough to try (§3.2 sizes): the 3-star answers and the grade of each single pick */
function grades(x: Dealt1): { single: Record<string, Stars> | null; best: string[][] } {
	const v = x.view;
	const g = (ids: string[]) => {
		try {
			return x.grade(ids);
		} catch {
			return 0 as Stars;
		}
	};
	const ids = v.options.map((o) => o.id);
	const steps = v.extra?.steps;
	if (SINGLE.has(v.kind) || (v.kind === 'route' && !steps) || (v.kind === 'first' && !v.extra?.pickTwo)) {
		const single: Record<string, Stars> = {};
		for (const id of ids) single[id] = g([id]);
		return { single, best: ids.filter((id) => single[id] === 3).map((id) => [id]) };
	}
	const best: string[][] = [];
	const push = (p: string[]) => {
		if (best.length < 3 && g(p) === 3) best.push(p);
	};
	if (v.kind === 'first') {
		for (const a of ids) for (const b of ids) if (a !== b) push([a, b]);
	} else if (v.kind === 'steps' || v.kind === 'route') {
		const n = steps ?? ids.length;
		const perm = (pre: string[], rest: string[]) => {
			if (best.length >= 3) return;
			if (pre.length === n) return push(pre);
			for (const id of rest) perm([...pre, id], rest.filter((y) => y !== id));
		};
		perm([], ids);
	} else if (v.kind === 'sort') {
		const places = v.extra?.places?.map((p) => p.id) ?? [];
		const walk = (k: number, acc: string[]) => {
			if (best.length >= 3) return;
			if (k === ids.length) return push(acc);
			for (const pl of places) walk(k + 1, [...acc, ids[k], pl]);
		};
		walk(0, []);
	} else if (v.kind === 'change' || v.kind === 'order') {
		// counts 0..2 per button (change: up to 3 of a note), smallest total first
		const max = v.kind === 'change' ? 3 : 2;
		const counts = new Array(ids.length).fill(0);
		let tries = 0;
		let short: string[] | null = null;
		const walk = (k: number) => {
			if (tries > 300_000) return;
			if (k === ids.length) {
				tries++;
				const p = ids.flatMap((id, j) => new Array(counts[j]).fill(id));
				if (p.length && p.length <= 20 && (!short || p.length < short.length) && g(p) === 3) short = p;
				return;
			}
			for (let c = 0; c <= max; c++) {
				counts[k] = c;
				walk(k + 1);
			}
			counts[k] = 0;
		};
		walk(0);
		if (short) best.push(short);
	}
	return { single: null, best };
}

async function cards(): Promise<readonly CardDef[]> {
	const m = await import('#lib/server/tasks/cards/index.ts');
	return m.CARDS;
}

export const load: PageServerLoad = async ({ url }) => {
	if (!dev) error(404, 'Not found');
	const all = await cards();
	const families = [...new Set([...TASK_FAMILIES, ...all.map((c) => c.family)])];
	const family = (url.searchParams.get('family') ?? 'pos') as TaskFamily | 'all';
	const level = Math.max(1, Math.min(5, Number(url.searchParams.get('level') ?? 1) || 1)) as Level;
	const city = (url.searchParams.get('city') ?? 'lagos') as City;
	const seed = Math.max(0, Math.floor(Number(url.searchParams.get('seed') ?? 1) || 1));
	let only = url.searchParams.get('card');
	// `?longest=1&level=5`: the card with the most to read and tap at this level, any family (e2e 9 at 360 × 800)
	if (url.searchParams.get('longest') === '1') {
		let best: { id: string; size: number } | null = null;
		for (const c of all) {
			if (c.minLevel > level || (c.maxLevel ?? 5) < level) continue;
			try {
				const x = await dealOne(c, { seed, level, city: (c.cities?.[0] ?? city) as City });
				const size = x.view.options.length * 1000 + x.view.prompt.length + x.view.options.reduce((a, o) => a + o.label.length, 0) + (x.view.kind === 'order' ? 50_000 : 0);
				if (!best || size > best.size) best = { id: c.id, size };
			} catch {
				/* a card that does not deal at this level */
			}
		}
		only = best?.id ?? null;
	}
	const list = all.filter((c) => (only ? c.id === only : c.family === family && c.minLevel <= level && (c.maxLevel ?? 5) >= level));
	const rows = await Promise.all(list.map(async (card) => {
		try {
			const x = await dealOne(card, { seed, level, city });
			const gr = grades(x);
			return {
				id: card.id,
				kind: card.kind,
				family: card.family,
				levels: `${card.minLevel}${(card.maxLevel ?? 5) !== card.minLevel ? `–${card.maxLevel ?? 5}` : ''}`,
				cities: card.cities?.join(', ') ?? 'all',
				job: x.job,
				city: x.city,
				view: x.view,
				single: gr.single,
				best: gr.best,
				react: x.reacts,
				limit: x.limit ?? null,
				error: null as string | null
			};
		} catch (e) {
			return { id: card.id, kind: card.kind, family: card.family, levels: '', cities: '', job: '', city, view: null, single: null, best: [], react: null, limit: null, error: (e as Error).message };
		}
	}));
	return { families, family, level, city, seed, only, dock: url.searchParams.get('dock') === '1', rows, counts: Object.fromEntries(families.map((f) => [f, all.filter((c) => c.family === f).length])) };
};

export const actions: Actions = {
	/** grade a pick here (dev only; nothing is written) */
	grade: async ({ request }) => {
		if (!dev) error(404, 'Not found');
		const f = await request.formData();
		const id = String(f.get('card') ?? '');
		const card = (await cards()).find((c) => c.id === id);
		if (!card) return fail(400, { error: 'No such card.' });
		const level = Math.max(1, Math.min(5, Number(f.get('level') ?? 1) || 1)) as Level;
		const x = await dealOne(card, { seed: Number(f.get('seed') ?? 1) || 1, level, city: String(f.get('city') ?? 'lagos') as City });
		const picks = String(f.get('picks') ?? '').split(',').filter(Boolean);
		const ids = new Set([...x.view.options.map((o) => o.id), ...(x.view.extra?.places ?? []).map((p) => p.id)]);
		if (!picks.length || picks.some((p) => !ids.has(p))) return fail(400, { error: 'Pick again.' });
		const stars = x.grade(picks);
		// a sample tip on this page only (the game rolls it on the server, §5.2)
		const tip = stars === 3 ? (CUR[x.city] === 'NGN' ? 5000 : 50) : stars === 2 ? (CUR[x.city] === 'NGN' ? 2000 : 20) : 0;
		return { task: { i: 0, stars, tip, cur: CUR[x.city], line: x.react(picks, stars) } };
	}
};
