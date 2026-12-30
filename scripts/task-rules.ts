/**
 * Job tasks: the acceptance rules of WORK-SPEC §11.1 (builder E). Exits 0 when every check passes.
 *
 *   npx tsx scripts/task-rules.ts            every check
 *   SEEDS=50 npx tsx scripts/task-rules.ts   fewer seeds per card (the spec's run is 200)
 *   VERBOSE=1 …                               every failing card line, once each
 *
 * Pure: no DB, no env. It deals every registered card (and E's cards/_example.ts) through the real deal, view and answer
 * code (src/lib/server/tasks), with a fixed task salt.
 */
import { readFileSync } from 'node:fs';
import { act, newPlayer, tick, type Ctx } from '../src/lib/game/engine.ts';
import { ABROAD_JOBS, NG_JOBS, NPCS } from '../src/lib/game/config.ts';
import { CITY_CURRENCY } from '../src/lib/game/room.ts';
import { GameError, type City, type PlayerState } from '../src/lib/game/types.ts';
import { bannedIn, hasBanned, neutralPlaceName } from '../src/lib/game/banned.ts';
import {
	CHIP_BY_JOB, chipFor, creditFor, FAMILY_CHIP, FAMILY_TIP, kindsFor, LAUNCH_FAMILIES, liveOffer, offerDue, offerWindow, OPT_ID, TASK, TASK_FAMILIES, TASK_JOBS, TASK_KINDS,
	taskFamily, taskJobKey, tipFor, type Level, type Stars, type TaskFamily, type TaskKind, type TaskView
} from '../src/lib/game/tasks.ts';
import type { CardDef, Dealt } from '../src/lib/server/tasks/types.ts';
import { CARDS } from '../src/lib/server/tasks/cards/index.ts';
import EXAMPLES from '../src/lib/server/tasks/cards/_example.ts';
import { cardFits, dealCard, effectiveVersion, generosity, jobPlace, notLiveWhy, rederive, tasksLive, viewHash, type Deal } from '../src/lib/server/tasks/deal.ts';
import { answerFor, candidates, gradeKeys, shapeError, singlePick } from '../src/lib/server/tasks/grade.ts';
import { stripTaskSecrets, taskOp, TASK_TEXT } from '../src/lib/server/tasks/act.ts';
import { streamFor } from '../src/lib/server/tasks/rand.ts';
import { DENOMS, minNotes } from '../src/lib/server/tasks/gen/index.ts';
import { NAMES } from '../src/lib/server/tasks/names.ts';
import { taskMetricOk, TASK_OPS } from '../src/lib/server/tasks/metricKeys.ts';

const SEEDS = Number(process.env.SEEDS ?? 200);
const SALT = 'task-rules-salt';
/** Wednesday 7 Oct 2026, 10:00 Lagos */
const T0 = Date.UTC(2026, 9, 7, 9);
let fails = 0;
let checks = 0;
const ok = (cond: boolean, what: string) => {
	checks++;
	if (!cond) fails++;
	console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`);
};
/** many small checks folded into one line: the first few failures are named */
function tally(what: string) {
	const bad: string[] = [];
	let n = 0;
	return {
		check(cond: boolean, why: string) {
			n++;
			if (!cond && bad.length < 400) bad.push(why);
		},
		done(extra = '') {
			ok(!bad.length, `${what}: ${n} checks${extra}${bad.length ? ` · ${bad.length} failed: ${bad.slice(0, 6).join(' | ')}` : ''}`);
			// VERBOSE=1: every failure, one a line, without repeats (for the words builder)
			if (process.env.VERBOSE && bad.length) for (const b of [...new Set(bad.map((x) => x.replace(/\/\d+:/, ':')))]) console.log(`       - ${b}`);
		}
	};
}
const section = (s: string) => console.log(`\n== ${s}`);
/** §5.8.8: the pressure words (the chip and reward words have their own check in section 7) */
const PRESSURE = /\b(hurry|is waiting|waiting for you|missed|angry)\b/i;

// ---------------------------------------------------------------- players and shifts by job key

const NG_KEYS = Object.keys(NG_JOBS);
const ABROAD_KEYS = (['london', 'toronto', 'houston'] as City[]).flatMap((c) => Object.keys(ABROAD_JOBS[c]).map((j) => `${c}:${j}`));
const ALL_KEYS = [...NG_KEYS, ...ABROAD_KEYS];
const cityOf = (key: string): City => (key.includes(':') ? (key.split(':')[0] as City) : NG_JOBS[key].city);
const jobOf = (key: string) => (key.includes(':') ? key.split(':')[1] : key);

function playerFor(key: string, lvl: Level, t = T0, id = 42): PlayerState {
	const p = { id, ...newPlayer(id, 'wkE_rules', 'uncle', t) } as PlayerState;
	const city = cityOf(key), job = jobOf(key);
	if (key.includes(':')) {
		Object.assign(p, { phase: 'abroad', city, currency: CITY_CURRENCY[city], status: 'worker' });
		p.skills = { ...p.skills, [ABROAD_JOBS[city][job].skill]: 16 * (lvl - 1) };
		p.at = ABROAD_JOBS[city][job].place;
	} else {
		Object.assign(p, { city, job, jobLevel: lvl, currency: 'NGN' });
		p.at = NG_JOBS[job].place;
	}
	p.vibes = 80;
	p.hygiene = 80;
	p.energy = 100;
	return p;
}
function shiftFor(p: PlayerState, key: string, lvl: Level, t = T0, lenMs = 720_000): NonNullable<PlayerState['shift']> {
	const city = cityOf(key), job = jobOf(key);
	const pay = key.includes(':') ? ABROAD_JOBS[city][job].pay : NG_JOBS[job].levels[lvl - 1].pay;
	return { job, startedAt: t, endsAt: t + lenMs, pay, partTime: key.includes(':') ? ABROAD_JOBS[city][job].partTime : false, cur: p.currency, base: pay, lvl };
}
/** the job keys and levels a card can deal for */
function slotsFor(c: CardDef): { key: string; lvl: Level }[] {
	const out: { key: string; lvl: Level }[] = [];
	for (const key of ALL_KEYS) {
		const fam = TASK_JOBS[key]?.family;
		if (!fam) continue;
		for (let lvl = c.minLevel; lvl <= (c.maxLevel ?? 5); lvl++) {
			if (!cardFits(c, { family: fam, key, city: cityOf(key), lvl, regular: c.regular ?? null })) continue;
			if (!c.moment && !kindsFor(key, lvl).includes(c.kind)) continue;
			out.push({ key, lvl: lvl as Level });
		}
	}
	return out;
}
/** an NPC who haunts the job's place (any hour), for generic cards dealt with a regular */
function someRegular(p: PlayerState, key: string): string | null {
	const place = jobPlace(p, jobOf(key));
	const hit = Object.entries(NPCS[p.city] ?? {}).find(([, n]) => place && n.haunts.includes(place) && !hasBanned(n.name));
	return hit ? hit[0] : null;
}
interface Dealt1 { p: PlayerState; sh: NonNullable<PlayerState['shift']>; key: string; lvl: Level; i: number; d: Deal; reg?: { key: string; last?: Stars } }
/** deal card c for seed s: a job and level it fits, offer i = s % 4, a regular on some seeds */
function dealSeed(c: CardDef, s: number, slots: { key: string; lvl: Level }[]): Dealt1 {
	const { key, lvl } = slots[s % slots.length];
	const t = T0 + s * 7_919_000;
	const p = playerFor(key, lvl, t);
	const sh = shiftFor(p, key, lvl, t);
	p.shift = sh;
	const i = s % 4;
	const regKey = c.regular ?? (s % 3 === 0 ? someRegular(p, key) : null);
	const reg = regKey ? { key: regKey, last: (s % 4) as Stars } : undefined;
	const d = dealCard(p, sh, i, c, streamFor(SALT, p.id, sh.startedAt, i), { at: t + 100_000, reg, until: sh.endsAt - TASK.endGuardS * 1000, firstTime: s % 5 === 0 });
	return { p, sh, key, lvl, i, d, reg };
}
/** what act.ts writes at open, for a dealt card */
function openState(x: Dealt1, c: CardDef) {
	x.sh.tk = { n: x.i, done: [], stars: 0, tips: 0, open: { i: x.i, card: c.id, v: effectiveVersion(c), at: T0 + (x.sh.startedAt - T0) + 100_000, until: x.sh.endsAt - TASK.endGuardS * 1000, view: x.d.view, vh: viewHash(x.d.view), ...(x.d.reg ? { reg: x.d.reg } : {}), ...(x.d.last !== undefined ? { last: x.d.last } : {}) } };
}

/** every card the rules deal: the registry plus E's examples (ids must not clash) */
const ALL_CARDS: CardDef[] = [...CARDS, ...EXAMPLES];
const ALLOWED = {
	view: new Set(['i', 'kind', 'moment', 'event', 'title', 'who', 'prompt', 'options', 'extra', 'until']),
	who: new Set(['name', 'emoji', 'role', 'npc']),
	option: new Set(['id', 'label', 'emoji', 'mono', 'v']),
	extra: new Set(['total', 'cur', 'cost', 'offer', 'places', 'rate', 'steps', 'pickTwo', 'multi', 'firstTime', 'recall', 'tried'])
};
/** a price printed on a haggle counter: "₦3,400", "£3.40", "C$8.45", "$12" (+ words after) → minor units */
const priceOf = (label: string): number => {
	const m = /[\d][\d,]*(?:\.\d+)?/.exec(label);
	return m ? Math.round(Number(m[0].replace(/,/g, '')) * 100) : NaN;
};

// ================================================================ 1. coverage
section('1. coverage');
{
	ok(ALL_KEYS.length === 65, `65 jobs: ${NG_KEYS.length} Nigerian + ${ABROAD_KEYS.length} abroad`);
	const t = tally('every job maps to a family (taskFamily) with ≥ 3 kinds from level 1 and its §3.3 kinds');
	for (const key of ALL_KEYS) {
		const fam = key.includes(':') ? taskFamily('abroad', cityOf(key), jobOf(key)) : taskFamily('ng', cityOf(key), key);
		t.check(!!fam && fam === TASK_JOBS[key]?.family, `${key}: family ${fam}`);
		t.check(kindsFor(key, 1).length >= 3, `${key}: ${kindsFor(key, 1).length} kinds at L1`);
		t.check(taskJobKey(key.includes(':') ? 'abroad' : 'ng', cityOf(key), jobOf(key)) === key, `${key}: taskJobKey`);
	}
	ok(Object.keys(TASK_JOBS).length === 65 && Object.keys(TASK_JOBS).every((k) => ALL_KEYS.includes(k)), 'TASK_JOBS has exactly the 65 job keys');
	t.done();
	// §3.4's kinds per family
	const KINDS: Record<TaskFamily, TaskKind[]> = {
		riders: ['route', 'change', 'reply', 'steps', 'fix', 'sort'], pos: ['change', 'spot', 'reply', 'first'], traders: ['haggle', 'change', 'sort', 'first'],
		waiters: ['order', 'reply', 'first'], cooks: ['order', 'steps', 'fix', 'change', 'crowd', 'reply'], stylist: ['steps', 'reply', 'fix', 'order'],
		teacher: ['reply', 'spot', 'first', 'crowd'], lifeguard: ['first', 'spot', 'reply', 'steps'], door: ['spot', 'reply', 'first'], djs: ['crowd', 'steps', 'reply'],
		presenters: ['crowd', 'reply', 'route', 'steps'], bankers: ['first', 'reply', 'spot', 'change'], creator: ['crowd', 'reply', 'steps', 'spot'],
		accountants: ['spot', 'sort', 'reply', 'change'], nurses: ['first', 'steps', 'reply', 'spot'], carers: ['first', 'reply', 'steps'], lawyer: ['reply', 'spot', 'steps'],
		tech: ['spot', 'reply', 'fix', 'steps'], civil: ['first', 'sort', 'spot', 'reply'], contract: ['reply', 'haggle', 'first'], ferry: ['first', 'change', 'steps', 'route', 'fix'],
		oil: ['fix', 'spot', 'steps', 'first'], warehouse: ['sort', 'spot', 'steps'], retail: ['change', 'spot', 'reply', 'sort']
	};
	const f = tally("every family's kinds over its jobs and levels match §3.4");
	for (const fam of TASK_FAMILIES) {
		const got = new Set<TaskKind>();
		for (const key of ALL_KEYS.filter((k) => TASK_JOBS[k].family === fam)) for (let l = 1; l <= 5; l++) for (const k of kindsFor(key, l)) got.add(k);
		const want = new Set(KINDS[fam]);
		f.check(got.size === want.size && [...got].every((k) => want.has(k)), `${fam}: ${[...got].join(',')} vs §3.4 ${[...want].join(',')}`);
	}
	f.done();
	ok(TASK_FAMILIES.length === 24 && TASK_FAMILIES.every((x) => FAMILY_CHIP[x]?.line && FAMILY_CHIP[x].verb && FAMILY_CHIP[x].emoji), 'every family has a FAMILY_CHIP (emoji, line, verb)');
	ok(TASK_FAMILIES.every((x) => FAMILY_TIP[x] && ['customer', 'sale', 'crowd', 'employer'].includes(FAMILY_TIP[x].giver) && FAMILY_TIP[x].word.ng && ['them', 'you', 'till', 'floor'].includes(FAMILY_TIP[x].float)), 'every family has a FAMILY_TIP (giver, word, float)');
	ok(ALL_KEYS.every((k) => !!chipFor(k)) && Object.keys(CHIP_BY_JOB).every((k) => ALL_KEYS.includes(k)), 'chipFor gives every job a chip line');
	// §5.2: abroad, no patient or supermarket customer hands over cash; nurses and carers are rewarded by the employer
	ok(['nurses', 'carers', 'retail', 'warehouse', 'door', 'bankers', 'accountants', 'tech', 'oil', 'civil', 'teacher', 'lawyer'].every((x) => FAMILY_TIP[x as TaskFamily].giver === 'employer'), 'employer-given families (§5.2): nurses, carers, retail, offices, door, civil, teacher, lawyer');
}

// ================================================================ 2. volume and liveness
section('2. volume and liveness');
{
	const ids = ALL_CARDS.map((c) => c.id);
	ok(new Set(ids).size === ids.length, `card ids unique (${ids.length} incl. ${EXAMPLES.length} examples)`);
	ok(ids.every((x) => /^[a-z0-9.]{1,32}$/.test(x)), 'card ids ≤ 32 characters of [a-z0-9.]');
	console.log(`     ${CARDS.length} cards registered; by family: ${TASK_FAMILIES.map((f) => `${f} ${CARDS.filter((c) => c.family === f).length}`).filter((x) => !x.endsWith(' 0')).join(', ') || 'none'}`);
	for (const fam of LAUNCH_FAMILIES) {
		const kinds = new Set<TaskKind>();
		for (const key of ALL_KEYS.filter((k) => TASK_JOBS[k].family === fam)) for (let l = 1; l <= 5; l++) for (const k of kindsFor(key, l)) kinds.add(k);
		const short = [...kinds].map((k) => [k, CARDS.filter((c) => c.family === fam && c.kind === k && !c.moment && !c.regular).length] as const).filter(([, n]) => n < 6);
		ok(!short.length, `launch family ${fam}: ≥ 6 cards a kind${short.length ? ` (short: ${short.map(([k, n]) => `${k} ${n}`).join(', ')})` : ''}`);
	}
	const moments = CARDS.filter((c) => c.moment);
	const perCity = (['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'] as City[]).map((c) => [c, moments.filter((m) => !m.cities || m.cities.includes(c)).length] as const);
	ok(moments.length >= 30 && perCity.every(([, n]) => n >= 5), `moments: ${moments.length} (≥ 30), per city ${perCity.map(([c, n]) => `${c} ${n}`).join(', ')} (≥ 5 each)`);
	ok(moments.every((m) => m.kind === 'reply'), 'every moment is kind reply');
	// (gate, 14 Oct) a winter card deals only in its city's winter (review-play: "Snow day" in Toronto on 13 October)
	{
		const winter = ALL_CARDS.filter((m) => m.event === 'winter');
		const fitsAt = (m: CardDef, city: City, at: number) => cardFits(m, { family: m.family === 'all' ? 'pos' : m.family, key: m.jobs?.[0] ?? 'pos', city, lvl: m.minLevel, at });
		const jul = Date.UTC(2026, 6, 15, 12), jan = Date.UTC(2027, 0, 15, 12), oct = Date.UTC(2026, 9, 13, 12);
		const bad = winter.filter((m) => (m.cities ?? ['london', 'toronto']).some((city) => fitsAt(m, city, jul) || fitsAt(m, city, oct) || !fitsAt(m, city, jan)));
		ok(winter.length > 0 && !bad.length, `winter cards deal only in winter: ${winter.length} cards${bad.length ? ` · out of season: ${bad.map((m) => m.id).join(', ')}` : ''}`);
	}
	const live = tasksLive();
	console.log(`     tasksLive (${live.length}): ${live.join(', ') || 'none'}`);
	for (const k of ALL_KEYS.filter((x) => !live.includes(x))) console.log(`     not live ${k}: ${notLiveWhy(k)}`);
	const launchJobs = ALL_KEYS.filter((k) => LAUNCH_FAMILIES.includes(TASK_JOBS[k].family));
	ok(launchJobs.every((k) => live.includes(k)), `every job of the 9 launch families is live (${launchJobs.filter((k) => live.includes(k)).length} of ${launchJobs.length})`);
	ok(live.every((k) => LAUNCH_FAMILIES.includes(TASK_JOBS[k].family)), 'no job outside the launch families is live (O7)');
}

// ================================================================ 3-6, 9: every card, every seed
section(`3-6, 9. every card × ${SEEDS} seeds`);
{
	const det = tally('3. determinism: the same view and grades twice, ids unique ^[a-z0-9]{6}$, new ids per offer and per shift, re-derived vh equal');
	const grades = tally('4. grades: a reachable 3-star answer; one 3-star choice; change makeable; haggle counters and limit; prayer = 1');
	const secret = tally('5. no secret in the view: only TaskView keys; no card id, limit, grade, tag, react or key');
	const text = tally('6. text: lengths (title 28, prompt 160, option 60, reaction 90), no banned name, bribes grade 0');
	const shapes = tally('9. every invalid shape is refused with "Pick again." and grade is never called');
	let dealtN = 0;
	/** (gate, 14 Oct) where the 3-star haggle counter lands, per card: never one fixed button (atk blind.ts) */
	const haggleAt: Record<string, number[]> = {};
	for (const c of ALL_CARDS) {
		const slots = slotsFor(c);
		if (!slots.length) {
			det.check(false, `${c.id}: fits no job and level`);
			continue;
		}
		for (let s = 0; s < SEEDS; s++) {
			let x: Dealt1;
			try {
				x = dealSeed(c, s, slots);
			} catch (e) {
				det.check(false, `${c.id} seed ${s}: deal threw ${(e as Error).message}`);
				continue;
			}
			dealtN++;
			try {
				checkSeed(c, s, x);
			} catch (e) {
				det.check(false, `${c.id} seed ${s}: threw ${(e as Error).message}`);
			}
		}
	}
	function checkSeed(c: CardDef, s: number, x: Dealt1) {
		{
			const { d } = x;
			const v = d.view;
			// 3. determinism
			const again = dealCard(x.p, x.sh, x.i, c, streamFor(SALT, x.p.id, x.sh.startedAt, x.i), { at: x.sh.startedAt + 100_000, reg: x.reg, until: x.sh.endsAt - TASK.endGuardS * 1000, firstTime: s % 5 === 0 });
			det.check(JSON.stringify(again.view) === JSON.stringify(v), `${c.id}/${s}: view differs on a second deal`);
			const ids = [...v.options.map((o) => o.id), ...(v.extra?.places ?? []).map((o) => o.id)];
			det.check(new Set(ids).size === ids.length && ids.every((id) => OPT_ID.test(id)), `${c.id}/${s}: ids ${ids.join(',')}`);
			let k = 0;
			for (const picks of candidates(v, d.keyOf, d.dealt)) {
				if (++k > 40) break;
				if (shapeError(v, picks)) continue;
				const a1 = gradeKeys(d.dealt, picks.map((id) => d.keyOf.get(id)!));
				const a2 = gradeKeys(again.dealt, picks.map((id) => again.keyOf.get(id)!));
				det.check(a1 === a2, `${c.id}/${s}: grade ${a1} vs ${a2}`);
			}
			const other = dealCard(x.p, x.sh, (x.i + 1) % 4, c, streamFor(SALT, x.p.id, x.sh.startedAt, (x.i + 1) % 4), { at: x.sh.startedAt + 100_000, reg: x.reg, until: x.sh.endsAt - 5000 });
			const later = dealCard(x.p, { ...x.sh, startedAt: x.sh.startedAt + 1 }, x.i, c, streamFor(SALT, x.p.id, x.sh.startedAt + 1, x.i), { at: x.sh.startedAt + 100_000, reg: x.reg, until: x.sh.endsAt - 5000 });
			const idsOf = (dd: Deal) => dd.view.options.map((o) => o.id).join(',');
			det.check(idsOf(other) !== idsOf(d) && idsOf(later) !== idsOf(d), `${c.id}/${s}: ids repeat across offers or shifts`);
			openState(x, c);
			// the answer's re-derivation from tk.open (registered cards only: rederive finds cards in the registry)
			if (CARDS.includes(c)) {
				const re = rederive(x.p, x.sh, SALT);
				det.check(!!re && viewHash(re.view) === x.sh.tk!.open!.vh, `${c.id}/${s}: re-derived view hash differs`);
			}
			// 4. grades
			const best = answerFor(v, d.keyOf, d.dealt, 3);
			grades.check(best?.stars === 3, `${c.id}/${s}: no 3-star answer (best ${best?.stars})`);
			if (singlePick(v)) {
				const threes = v.options.filter((o) => gradeKeys(d.dealt, [d.keyOf.get(o.id)!]) === 3).length;
				grades.check(threes === 1, `${c.id}/${s}: ${threes} 3-star options`);
			}
			if (v.kind === 'first' && v.extra?.pickTwo) {
				let pairs = 0;
				for (const a of v.options) for (const b of v.options) if (a !== b && gradeKeys(d.dealt, [d.keyOf.get(a.id)!, d.keyOf.get(b.id)!]) === 3) pairs++;
				grades.check(pairs === 1, `${c.id}/${s}: ${pairs} 3-star pairs`);
			}
			if (v.kind === 'change') {
				const vals = v.options.map((o) => o.v ?? NaN);
				const cur = v.extra?.cur;
				grades.check(!!cur && v.options.length <= 9 && vals.every((n) => DENOMS[cur!].includes(n)), `${c.id}/${s}: change buttons ${vals.join(',')} (${cur})`);
				grades.check(Number.isFinite(minNotes(v.extra?.total ?? -1, vals)), `${c.id}/${s}: ${v.extra?.total} cannot be made`);
			}
			if (v.kind === 'haggle') {
				const val = (o: TaskView['options'][number]) => priceOf(o.label);
				const g = (o: TaskView['options'][number]) => gradeKeys(d.dealt, [d.keyOf.get(o.id)!]);
				// (gate, 14 Oct) p4 is the counter just above the 3-star one, when the deal shows one (a counter set may end
				// on the 3-star counter: loss, cost, offer, best); every counter above p3 is at or above the rate and grades 0
				const byPrice = v.options.slice().sort((a, b) => val(a) - val(b));
				const k3 = byPrice.findIndex((o) => g(o) === 3);
				const p3 = byPrice[k3], p4 = byPrice[k3 + 1];
				const rate = v.extra?.rate ?? NaN;
				const lim = d.dealt.limit ?? NaN;
				const above = k3 >= 0 ? byPrice.slice(k3 + 1) : [];
				grades.check(!!p3 && val(p3) < rate && above.every((o) => g(o) === 0 && val(o) >= rate) && lim >= val(p3) && (!p4 || lim < val(p4)), `${c.id}/${s}: haggle p3 ${p3 && val(p3)} rate ${rate} p4 ${p4 && val(p4)} limit ${lim}`);
				if (k3 >= 0) {
					const pos = (haggleAt[c.id] ??= [0, 0, 0, 0, 0, 0]);
					pos[v.options.indexOf(p3)]++;
				}
			}
			for (const o of d.dealt.options) {
				if (/\bpray(s|ed|ing|er)?\b/i.test(o.label) && singlePick(v)) grades.check(d.dealt.grade([o.key]) === 1, `${c.id}/${s}: prayer option "${o.label}" grades ${d.dealt.grade([o.key])}`);
			}
			// 5. secrecy
			const json = JSON.stringify(v);
			secret.check(Object.keys(v).every((key) => ALLOWED.view.has(key)) && Object.keys(v.who).every((key) => ALLOWED.who.has(key)), `${c.id}/${s}: view keys ${Object.keys(v).join(',')}`);
			secret.check(v.options.every((o) => Object.keys(o).every((key) => ALLOWED.option.has(key)) && (o.v === undefined || v.kind === 'change')), `${c.id}/${s}: option keys`);
			secret.check(Object.keys(v.extra ?? {}).every((key) => ALLOWED.extra.has(key)), `${c.id}/${s}: extra keys ${Object.keys(v.extra ?? {}).join(',')}`);
			secret.check(!json.includes(c.id) && !/"(limit|grade|tag|react|key|g)"/.test(json), `${c.id}/${s}: a secret in the view JSON`);
			if (d.dealt.limit !== undefined) secret.check(!new RegExp(`[:\\[,]${d.dealt.limit}[,\\]}]`).test(json), `${c.id}/${s}: the haggle limit appears in the view`);
			// 6. text
			const reacts = [...d.dealt.react, ...d.dealt.options.map((o) => o.react).filter((r): r is string => !!r)];
			text.check(v.title.length <= 28, `${c.id}: title ${v.title.length} "${v.title}"`);
			text.check(v.prompt.length <= 160, `${c.id}/${s}: prompt ${v.prompt.length}`);
			text.check(v.options.every((o) => o.label.length <= 60), `${c.id}/${s}: option over 60: ${v.options.filter((o) => o.label.length > 60).map((o) => o.label).join(' | ')}`);
			text.check(reacts.every((r) => r.length <= 90 && r.length > 0), `${c.id}/${s}: reaction over 90 or empty: ${reacts.filter((r) => r.length > 90 || !r).join(' | ')}`);
			text.check(!reacts.some((r) => /\b(wrong|failed|missed)\b/i.test(r)), `${c.id}: a reaction says wrong/failed/missed`);
			const words = [v.title, v.prompt, v.who.name, ...v.options.map((o) => o.label), ...(v.extra?.places ?? []).map((o) => o.label), v.extra?.recall ?? '', ...reacts];
			const banned = words.map(bannedIn).filter(Boolean);
			text.check(!banned.length, `${c.id}/${s}: banned ${banned.join(',')}`);
			for (const o of d.dealt.options) if (o.tag === 'bribe') text.check(d.dealt.grade([o.key]) === 0, `${c.id}: a bribe grades ${d.dealt.grade([o.key])}`);
			if (singlePick(v)) for (const o of d.dealt.options) if (d.dealt.grade([o.key]) === 3) text.check(o.tag !== 'bribe', `${c.id}: a 3-star bribe`);
			text.check(!v.extra?.recall || (!!x.d.reg && (x.d.last === 2 || x.d.last === 3)), `${c.id}/${s}: a recall without a 2- or 3-star regular`);
			// (gate, 14 Oct) the heading is "who · title": a title that repeats the name reads twice (review-play)
			text.check(v.title !== v.who.name, `${c.id}: the title repeats the name "${v.title}"`);
			// (gate, 14 Oct) §5.8.8 in the card's own voice too: no pressure words in a title, or in a prompt outside quotes
			const narration = v.prompt.replace(/'[^']*'(?=[\s.,:;!?)]|$)|"[^"]*"|“[^”]*”/g, ' ');
			text.check(!PRESSURE.test(v.title) && !PRESSURE.test(narration), `${c.id}: a pressure word in the title or narration: "${v.title}" / "${narration}"`);
			// 9. shapes before grading: through the real answer path, with a spy on grade
			if (s < Math.min(SEEDS, 60)) {
				let calls = 0;
				const orig = c.deal;
				c.deal = (r, dd) => {
					const out: Dealt = orig(r, dd);
					const gr = out.grade;
					return { ...out, grade: (p: string[]) => (calls++, gr(p)) };
				};
				try {
					const bad: string[][] = [[], ['zzzzzz'], ['ABCDEF'], Array.from({ length: 21 }, () => v.options[0].id)];
					const all = v.options.map((o) => o.id);
					const twice = [all[0], all[0]];
					const multi = v.kind === 'change' || v.kind === 'order';
					if (!multi) bad.push(twice);
					if ((singlePick(v) && all.length > 1) || (v.kind === 'first' && v.extra?.pickTwo && all.length > 2) || ((v.kind === 'steps' || (v.kind === 'route' && v.extra?.steps)) && all.length !== v.extra?.steps) || v.kind === 'sort') bad.push(all);
					if (v.kind === 'sort') {
						const places = (v.extra?.places ?? []).map((x) => x.id);
						const full = all.flatMap((id) => [id, places[0]]);
						bad.push(full.slice(0, -2), [...full.slice(0, -2), all[0], places[0]], full.map((id, j) => (j === 0 ? places[0] : id)), full.map((id, j) => (j === 1 ? all[0] : id)));
					}
					for (const picks of bad) {
						let msg = '';
						try {
							taskOp(x.p, { type: 'task', op: 'answer', i: x.i, sid: x.sh.startedAt, picks }, { now: x.sh.startedAt + 120_000, taskSalt: SALT, bumps: [] });
						} catch (e) {
							msg = e instanceof GameError ? e.message : `threw ${(e as Error).message}`;
						}
						shapes.check(msg === TASK_TEXT.shape, `${c.id}/${s} ${v.kind}: [${picks.slice(0, 4).join(',')}${picks.length > 4 ? '…' : ''}] gave "${msg}"`);
					}
					shapes.check(calls === 0, `${c.id}/${s}: grade called ${calls} times for invalid shapes`);
				} finally {
					c.deal = orig;
				}
			}
		}
	}
	det.done(` (${dealtN} deals)`);
	// (gate, 14 Oct; atk) the 3-star haggle counter is not one fixed button: it takes at least 2 positions, each ≥ 20 %
	for (const [id, pos] of Object.entries(haggleAt)) {
		const n = pos.reduce((a, b) => a + b, 0);
		grades.check(n < 10 || pos.filter((x) => x / n >= 0.2).length >= 2, `${id}: the 3-star counter sits at buttons ${pos.map((x, k) => (x ? `${k + 1}:${x}` : '')).filter(Boolean).join(' ')} of ${n} deals`);
	}
	grades.done();
	secret.done();
	text.done();
	shapes.done();
	// stripTaskSecrets (toClientState's part)
	const x = dealSeed(ALL_CARDS[0], 0, slotsFor(ALL_CARDS[0]));
	openState(x, ALL_CARDS[0]);
	x.sh.tk!.open!.reg = 'bros';
	x.sh.tk!.open!.last = 3;
	x.p.taskSeen = { pos: ['abc123'] };
	const c = stripTaskSecrets(structuredClone(x.p));
	const o = c.shift?.tk?.open as Record<string, unknown> | undefined;
	ok(!!o && ['card', 'v', 'vh', 'reg', 'last'].every((k) => !(k in o)) && !('taskSeen' in c) && !!o.view, '5. toClientState (stripTaskSecrets) removes open.card, v, vh, reg, last and taskSeen, keeps the view');
	ok(readFileSync(new URL('../src/lib/server/players.ts', import.meta.url), 'utf8').includes('stripTaskSecrets(c);'), '5. players.ts toClientState calls stripTaskSecrets');
}

// ================================================================ 6. text outside the cards
section('6. text outside the cards');
{
	ok(!hasBanned('Peak season, innit.') && !hasBanned('Bolt the door') && hasBanned('Peak Milk') && hasBanned('on Bolt') && hasBanned('Tim\nHortons') && !hasBanned('NEPA took the light') && hasBanned('H-E-B shift'), 'hasBanned: passes "Peak season, innit." and "Bolt the door" and NEPA; flags "Peak Milk", "on Bolt", "Tim\\nHortons", "H-E-B"');
	const lines = TASK_FAMILIES.flatMap((f) => [FAMILY_CHIP[f].line, FAMILY_CHIP[f].verb, FAMILY_TIP[f].word.ng, FAMILY_TIP[f].word.abroad ?? '', FAMILY_TIP[f].thanks?.ng ?? '', FAMILY_TIP[f].thanks?.abroad ?? '', FAMILY_TIP[f].capShift ?? '', FAMILY_TIP[f].capDay ?? '']);
	lines.push(...Object.values(CHIP_BY_JOB).flatMap((c) => [c.line, c.verb]));
	ok(!lines.some(hasBanned) && !lines.some((l) => /\b(hurry|is waiting|waiting for you|missed|angry)\b/i.test(l)), `chip and reward words: no banned name, no pressure words (${lines.filter(Boolean).length} lines)`);
	const names = Object.values(NAMES).flat().map((n) => n.name);
	ok(!names.some(hasBanned), `names.ts: no banned name in ${names.length} names`);
	const places = ALL_KEYS.map((k) => neutralPlaceName(cityOf(k), jobPlace({ phase: k.includes(':') ? 'abroad' : 'ng', city: cityOf(k) }, jobOf(k)) ?? 'home'));
	ok(!places.some(hasBanned), `neutralPlaceName: every workplace name is clean (${[...new Set(places)].length} names: ${[...new Set(places)].filter((n) => /the /.test(n)).join(', ')})`);
}

// ================================================================ 7. maths
section('7. maths');
{
	ok(tipFor(500_000, 3, 0.5, 'NGN') === 3_000 && tipFor(500_000, 3, 1, 'NGN') === 5_000 && tipFor(500_000, 3, 2, 'NGN') === 10_000 && tipFor(500_000, 3, 0, 'NGN') === 0, 'POS L1 ₦5,000: a 3-star tip is ₦0 / 30 / 50 / 100 (§5.5)');
	ok(tipFor(9_200, 3, 0.5, 'GBP') === 50 && tipFor(9_200, 3, 1, 'GBP') === 90 && tipFor(9_200, 3, 2, 'GBP') === 180, 'London care £92: £0.50 / 0.90 / 1.80 (rounded to 10p, half up)');
	ok(tipFor(500_000, 2, 1, 'NGN') === 3_000 && tipFor(500_000, 1, 2, 'NGN') === 0 && tipFor(500_000, 0, 2, 'NGN') === 0, '2 stars: 0.5 %, rounded (₦25 → ₦30); 1 or 0 stars: nothing');
	const mean = TASK.generosity.reduce((a, [g, w]) => a + g * w, 0) / TASK.generosity.reduce((a, [, w]) => a + w, 0);
	ok(Math.abs(mean - 0.75) < 1e-9 && Math.max(...TASK.generosity.map(([g]) => g)) === 2, `generosity: mean ${mean}, at most ×2`);
	const counts = new Map<number, number>();
	for (let k = 0; k < 100_000; k++) counts.set(generosity(k / 100_000), (counts.get(generosity(k / 100_000)) ?? 0) + 1);
	ok(counts.get(0) === 35_000 && counts.get(0.5) === 20_000 && counts.get(1) === 25_000 && counts.get(2) === 20_000, `generosity(roll) splits [0,1) as 35/20/25/20 (${[...counts.entries()].map(([g, n]) => `${g}:${n}`).join(' ')})`);
	ok(TASK.tipCapShift === 0.05 && TASK.tippedPerDay === 40 && TASK.starsPerCredit === 12, 'caps: 5 % of base a shift, 40 tipped tasks a Lagos day, 12 stars a credit');
	const career = [6, 12, 20, 30].map((need) => creditFor(1_000, need, true));
	const other = [8, 20, 40, 70].map((need) => creditFor(1_000, need, false));
	ok(career.join() === '1,1,1,1' && other.join() === '1,2,4,7' && creditFor(11, 8, false) === 0 && creditFor(12, 8, false) === 1 && creditFor(0, 6, true) === 0 && creditFor(-5, 6, true) === 0, `creditFor: career caps ${career.join('/')}, others ${other.join('/')} (§5.3)`);
	// the promotion tables of §5.5, through the engine (a shift a tick, 12 stars or none)
	const ladder = (job: string, stars: number) => {
		const p = playerFor(job, 1);
		p.job = job;
		p.jobLevel = 1;
		const at: number[] = [];
		let t = T0;
		for (let n = 1; n <= 200 && p.jobLevel < 5; n++) {
			p.vibes = 80;
			p.hygiene = 80;
			p.shift = { job, startedAt: t, endsAt: t + 720_000, pay: 500_000, partTime: false, cur: 'NGN', base: 500_000, lvl: p.jobLevel as Level, ...(stars ? { tk: { n: 4, done: [{ i: 0, k: 'reply' as TaskKind, s: 3 as Stars, tip: 0, t }], stars, tips: 0 } } : {}) };
			p.lastTickAt = t + 719_999;
			const lvl = p.jobLevel;
			tick(p, { now: t + 720_001, rng: () => 0.99, timeScale: 1 });
			if (p.jobLevel > lvl) at.push(n);
			t += 800_000;
		}
		return at.join(',');
	};
	const tech0 = ladder('techbro', 0), tech12 = ladder('techbro', 12), pos0 = ladder('pos', 0), pos12 = ladder('pos', 12);
	ok(tech0 === '6,18,38,68' && tech12 === '5,16,35,64' && pos0 === '8,28,68,138' && pos12 === '7,25,61,124', `promotion shifts (§5.5): techbro never ${tech0} / 12★ ${tech12}; pos never ${pos0} / 12★ ${pos12}`);
	let dueOk = true, endOk = true, startOk = true;
	for (let k = 0; k < 10_000; k++) {
		const startedAt = Math.floor(1.7e12 + Math.random() * 1e11);
		const sh = { startedAt, endsAt: startedAt + 720_000 };
		for (let i = 0; i < 4; i++) {
			const due = offerDue(sh, i) - startedAt;
			if (!(due >= 70_000 && due <= 560_000)) dueOk = false;
			const w = offerWindow(sh, i);
			if (!w || w.end !== sh.endsAt - 45_000) endOk = false;
			if (w && w.start !== offerDue(sh, i)) startOk = false;
		}
	}
	ok(dueOk, 'offerDue: 10,000 random startedAt, every due in [70 s, 560 s] of a 720 s shift');
	ok(endOk && startOk, 'offerWindow: starts at the due time (no close yet), ends at endsAt − 45 s');
	const sh0 = { job: 'pos', startedAt: T0, endsAt: T0 + 720_000, pay: 1, partTime: false };
	const w1 = offerWindow(sh0, 1, offerDue(sh0, 1) + 10_000)!;
	ok(w1.start === offerDue(sh0, 1) + 30_000, 'a close 10 s after the next due pushes it to closedAt + 20 s');
	let liveOk = true;
	for (let k = 0; k < 20_000; k++) {
		const n = k % 5;
		const sh = { ...sh0, tk: { n, done: [], stars: 0, tips: 0, ...(k % 7 === 0 ? { closedAt: T0 + (k % 600) * 1000 } : {}) } };
		const got = liveOffer(sh, T0 + (k % 720) * 1000);
		if (got !== null && got !== n) liveOk = false;
	}
	ok(liveOk, 'liveOffer never returns an index other than tk.n');
	const fast = { startedAt: T0, endsAt: T0 + 360 };
	ok([0, 1, 2, 3].every((i) => offerWindow(fast, i) === null), 'a 360 ms shift (TIME_SCALE 2000) has no offer');
}

// ================================================================ 8. speed
section('8. server op speed');
{
	const live = tasksLive();
	const key = live[0] ?? null;
	if (!key) ok(false, '8. no live job to time (needs W cards)');
	else {
		const times: number[] = [];
		for (let k = 0; k < 1_000; k++) {
			const lvl = ((k % 5) + 1) as Level;
			const t = T0 + k * 3_600_000;
			const p = playerFor(key, lvl, t, 1000 + k);
			const sh = shiftFor(p, key, lvl, t);
			p.shift = sh;
			const now = offerDue(sh, 0) + 5_000;
			const ctx = { now, taskSalt: SALT, bumps: [] as string[] };
			const a = performance.now();
			const r = taskOp(p, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, ctx);
			const b = performance.now();
			const d = rederive(p, sh, SALT)!;
			const ans = answerFor(r.view!, d.keyOf, d.dealt, 3)!;
			const c = performance.now();
			taskOp(p, { type: 'task', op: 'answer', i: 0, sid: sh.startedAt, picks: ans.picks }, { ...ctx, now: now + 9_000 });
			const e = performance.now();
			times.push(b - a + (e - c));
		}
		times.sort((a, b) => a - b);
		const p95 = times[Math.floor(times.length * 0.95)];
		ok(p95 <= 15, `open + answer in memory (${key}): p50 ${times[500].toFixed(2)} ms, p95 ${p95.toFixed(2)} ms (≤ 15)`);
	}
}

// ================================================================ 10. metrics
section('10. metrics');
{
	const keys = [...TASK_OPS.map((o) => `task:${o}`), ...[0, 1, 2, 3].flatMap((s) => TASK_KINDS.map((k) => `task:k${s}:${k}`)), ...ALL_CARDS.flatMap((c) => [`task:c3:${c.id}`, `task:cn:${c.id}`])];
	const bad = keys.filter((k) => !taskMetricOk(k));
	ok(!bad.length, `every task metric key passes (${keys.length} keys)${bad.length ? `: ${bad.slice(0, 5).join(', ')}` : ''}`);
	ok(!taskMetricOk('task:k4:change') && !taskMetricOk('task:open:x') && !taskMetricOk('task:c3:' + 'a'.repeat(33)) && !taskMetricOk('task:nope') && !taskMetricOk('task:c3:BAD'), 'and refuses the shapes it should');
	const src = readFileSync(new URL('../src/lib/server/db/metrics.ts', import.meta.url), 'utf8');
	ok(src.includes("if (a === 'task') return taskMetricOk(k);"), 'metrics.ts metricKeyOk delegates task: keys to taskMetricOk');
	// the keys the real ops bump (a pos L1 shift: open, answer, pass, the switch)
	const live = tasksLive()[0];
	if (live) {
		const p = playerFor(live, 1);
		const sh = shiftFor(p, live, 1);
		p.shift = sh;
		const bumps: string[] = [];
		const now = offerDue(sh, 0) + 3_000;
		const r = taskOp(p, { type: 'task', op: 'open', i: 0, sid: sh.startedAt }, { now, taskSalt: SALT, bumps });
		const d = rederive(p, sh, SALT)!;
		taskOp(p, { type: 'task', op: 'answer', i: 0, sid: sh.startedAt, picks: answerFor(r.view!, d.keyOf, d.dealt, 3)!.picks }, { now: now + 5_000, taskSalt: SALT, bumps });
		taskOp(p, { type: 'task', op: 'pass', i: 1, sid: sh.startedAt }, { now: offerDue(sh, 1) + 1_000, taskSalt: SALT, bumps });
		taskOp(p, { type: 'prefs', tasks: false }, { now, bumps });
		taskOp(p, { type: 'prefs', tasks: true }, { now, bumps });
		ok(bumps.length >= 6 && bumps.every((k) => taskMetricOk(k)), `bumps from real ops pass: ${bumps.join(', ')}`);
	}
}

// ================================================================ engine: a clock-in writes base, lvl, hot
section('engine fields');
{
	const p = playerFor('okada', 1);
	act(p, { type: 'work' }, { now: T0, rng: () => 0.9, timeScale: 1, anywhere: true } as Ctx);
	ok(!!p.shift && p.shift.base === 400_000 && p.shift.lvl === 1 && p.shift.hot === true && p.shift.pay > p.shift.base!, `okada L1, a 0.9 roll: base ₦4,000 (pay ₦${(p.shift?.pay ?? 0) / 100}), lvl 1, hot`);
	const q = playerFor('london:retail', 3);
	act(q, { type: 'work', job: 'retail' }, { now: T0, rng: () => 0.5, timeScale: 1, anywhere: true } as Ctx);
	ok(!!q.shift && q.shift.lvl === 3 && q.shift.base === q.shift.pay && !q.shift.hot, `london:retail with skill level 4: lvl ${q.shift?.lvl} (3), base = pay`);
}

console.log(`\n${checks - fails} of ${checks} checks ok${fails ? `, ${fails} FAILED` : ''}`);
process.exit(fails ? 1 : 0);
