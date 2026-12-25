/**
 * Job tasks (docs/WORK-SPEC.md §3-§6): the shared types, constants and pure helpers for the client, the server and the
 * scripts. **No cards and no grades live here**: those are server-only (src/lib/server/tasks). Builder E owns this file;
 * it is frozen after t0 and changes go through the orchestrator (WORK-SPEC §12.1).
 *
 * Everything here is public. Offer times come from `hash32` (the browser must know when to show a chip); every roll that
 * pays (the deal, the generosity g, the haggle limit) is a server `secretRoll` and never appears here.
 */
import type { City, Currency, PlayerState } from './types.ts';
import { ABROAD_JOBS, NG_JOBS, SKILL_MAX_LEVEL, SKILL_POINTS_PER_LEVEL } from './config.ts';
import { hash32 } from './money.ts';

/** world events (§2.8); here so tasks.ts, the routine and the contract share one list from t0 */
export type EventKey = 'nepa' | 'rush' | 'winter' | 'network' | 'rain' | 'boss' | 'inspect' | 'jumuah' | 'birthday' | 'heat';
export const EVENT_KEYS: readonly EventKey[] = ['nepa', 'rush', 'winter', 'network', 'rain', 'boss', 'inspect', 'jumuah', 'birthday', 'heat'];
export type TaskKind = 'change' | 'order' | 'reply' | 'steps' | 'spot' | 'fix' | 'route' | 'crowd' | 'first' | 'sort' | 'haggle';
export const TASK_KINDS: readonly TaskKind[] = ['change', 'order', 'reply', 'steps', 'spot', 'fix', 'route', 'crowd', 'first', 'sort', 'haggle'];
export const isTaskKind = (x: unknown): x is TaskKind => typeof x === 'string' && (TASK_KINDS as readonly string[]).includes(x);
export type TaskFamily = 'riders' | 'pos' | 'traders' | 'waiters' | 'cooks' | 'stylist' | 'teacher' | 'lifeguard' | 'door'
	| 'djs' | 'presenters' | 'bankers' | 'creator' | 'accountants' | 'nurses' | 'carers' | 'lawyer' | 'tech' | 'civil'
	| 'contract' | 'ferry' | 'oil' | 'warehouse' | 'retail';
export const TASK_FAMILIES: readonly TaskFamily[] = ['riders', 'pos', 'traders', 'waiters', 'cooks', 'stylist', 'teacher', 'lifeguard', 'door', 'djs', 'presenters', 'bankers', 'creator', 'accountants', 'nurses', 'carers', 'lawyer', 'tech', 'civil', 'contract', 'ferry', 'oil', 'warehouse', 'retail'];
/** O7 (the default): the 9 most-played families launch with tasks; the other 15 ship with tasks off */
export const LAUNCH_FAMILIES: readonly TaskFamily[] = ['pos', 'riders', 'nurses', 'tech', 'accountants', 'traders', 'waiters', 'cooks', 'bankers'];
export type Stars = 0 | 1 | 2 | 3;
/** a shift's difficulty and the routine's level (§3.1) */
export type Level = 1 | 2 | 3 | 4 | 5;
/** option, place and pick ids: fresh per task, opaque */
export const OPT_ID = /^[a-z0-9]{6}$/;

/** what the browser may see of an open task: labels and opaque ids, never a grade, a limit or a tip roll */
export interface TaskView {
	i: number;
	kind: TaskKind;
	moment?: true;
	event?: EventKey;
	/** "Count the change", ≤ 28 characters */
	title: string;
	/** role: customer | passenger | patient | caller | student | resident | guest | client | visitor | Oga */
	who: { name: string; emoji: string; role: string; npc?: string };
	/** ≤ 160 characters */
	prompt: string;
	/** ids match ^[a-z0-9]{6}$, fresh per task; mono = a code line; v = a `change` button's face value in minor units of
	 *  `extra.cur` (printed on the button anyway; change views only, task-rules check 5) */
	options: { id: string; label: string; emoji?: string; mono?: true; v?: number }[];
	extra?: {
		/** change: what is owed, minor units of `cur` */
		total?: number;
		cur?: Currency;
		/** haggle: your cost and her offer */
		cost?: number;
		offer?: number;
		/** sort: the places; their ids are fresh opaque ids like the options' (^[a-z0-9]{6}$), never a place key */
		places?: { id: string; label: string }[];
		/** haggle: the going rate shown in the prompt ("the next stall sells it at ₦3,500") */
		rate?: number;
		/** steps and stops: how many to number */
		steps?: number;
		/** first, from L4: pick two */
		pickTwo?: true;
		/** order and change: repeats allowed */
		multi?: true;
		/** the first three tasks ever: the reassurance line */
		firstTime?: true;
		/** a regular's opening line (§4.4); only after a 2- or 3-star result */
		recall?: string;
		/** spot at L1-2 after a wrong first answer: the option id already tried (the panel greys it) */
		tried?: string;
	};
	/** server time the task closes: endsAt − 5 s */
	until: number;
}
export interface TaskDone { i: number; k: TaskKind; s: Stars; tip: number; t: number }
export interface ShiftTasks {
	/** the only offer index that may open next (0 to 4; 4 = none left) */
	n: number;
	closedAt?: number;
	/** card, v, vh, reg and last are server-only: toClientState deletes them */
	open?: {
		i: number; card: string; v: number; at: number; until: number; view: TaskView;
		/** hash32 of JSON.stringify(view) at open; the answer re-derives the card and must match it */
		vh: number;
		/** the regular dealt into this card and your last stars with them, frozen at open */
		reg?: string; last?: Stars;
		/** spot at L1-2: 1 after a wrong first answer */
		tries?: 1;
	};
	/** answered tasks only */
	done: TaskDone[];
	stars: number;
	/** already capped, minor units of shift.cur */
	tips: number;
}
export interface TaskResult {
	i: number; stars: Stars; tip: number; cur: Currency; line: string;
	capped?: 'shift' | 'day';
	/** a repeat answer: the stored result */
	again?: true;
	/** spot at L1-2: the first answer was wrong; the task stays open for one more try */
	retry?: true;
	/** the task closed as a pass without a grade (a deploy changed the card, or it expired) */
	gone?: true;
}
export interface TaskAction { type: 'task'; op: 'open' | 'answer' | 'pass'; i: number; sid: number; picks?: string[] }
export interface PrefsAction { type: 'prefs'; tasks: boolean }
/** what a task call returns besides the usual ActResult fields: the view after `open`, the result after `answer` */
export interface TaskReply { view?: TaskView; task?: TaskResult }

export const TASK = {
	/** due times on a 720 s shift, scaled by len / 720 s */
	offersS: [90, 240, 390, 540],
	jitterS: 20,
	/** real seconds, never scaled: the gap after a close, the last open, the answer deadline, network grace */
	gapS: 20,
	lastOpenBeforeEndS: 45,
	endGuardS: 5,
	graceS: 2,
	tipRate: { 3: 0.01, 2: 0.005 } as Record<number, number>,
	/** [g, weight]; mean 0.75; at most ×2 */
	generosity: [[0, 35], [0.5, 20], [1, 25], [2, 20]] as const,
	/** tips are rounded half up to this many minor units: ₦10, 10p, 10¢ */
	tipUnit: { NGN: 1000, GBP: 10, CAD: 10, USD: 10 } as Record<string, number>,
	tipCapShift: 0.05,
	tippedPerDay: 40,
	starsPerCredit: 12,
	creditCap: (need: number, career: boolean) => (career ? 1 : Math.ceil(need * 0.1)),
	xpPer3Star: 0.05,
	momentShare: 0.2,
	seenRing: 40,
	firstTasksNote: 3,
	rate: { perMin: 8, burst: 4 },
	lateSettleS: 60
} as const;

type ShiftTimes = { startedAt: number; endsAt: number };

/** offer i's due time: startedAt + k × (90 s + 150 s × i + j_i), k = len / 720 s, j_i = ±20 s from a public hash (§4.1) */
export function offerDue(sh: ShiftTimes, i: number): number {
	const k = (sh.endsAt - sh.startedAt) / 720_000;
	const j = (hash32(sh.startedAt + ':' + i) % (2 * TASK.jitterS * 1000 + 1)) - TASK.jitterS * 1000;
	return Math.round(sh.startedAt + k * (TASK.offersS[0] * 1000 + (TASK.offersS[1] - TASK.offersS[0]) * 1000 * i + j));
}
/** offer i's window: start = max(due_i, closedAt + 20 s), end = endsAt − 45 s; null when start > end */
export function offerWindow(sh: ShiftTimes, i: number, closedAt?: number): { start: number; end: number } | null {
	if (!(i >= 0 && i <= 3)) return null;
	const start = Math.max(offerDue(sh, i), closedAt === undefined ? -Infinity : closedAt + TASK.gapS * 1000);
	const end = sh.endsAt - TASK.lastOpenBeforeEndS * 1000;
	return start > end ? null : { start, end };
}
/** tk.n (0 without tk) when n ≤ 3, no task is open and its window holds `now`; else null. Never any other index */
export function liveOffer(sh: PlayerState['shift'], now: number): number | null {
	if (!sh) return null;
	const n = sh.tk?.n ?? 0;
	if (n > 3 || sh.tk?.open) return null;
	const w = offerWindow(sh, n, sh.tk?.closedAt);
	return w && now >= w.start && now <= w.end ? n : null;
}
/** roundTo(base × rate × g, TASK.tipUnit[cur]), half up; 0 when g = 0 or stars < 2 */
export function tipFor(base: number, stars: Stars, g: number, cur: Currency): number {
	const rate = TASK.tipRate[stars] ?? 0;
	if (!(rate > 0) || !(g > 0) || !(base > 0)) return 0;
	const unit = TASK.tipUnit[cur] ?? 10;
	return Math.floor((base * rate * g) / unit + 0.5 + 1e-9) * unit;
}
/** shifts of promotion credit from banked stars: floor(stars / 12), capped per step (§5.3); never negative */
export function creditFor(jobStars: number, need: number, career: boolean): number {
	if (!(jobStars > 0) || !(need > 0)) return 0;
	return Math.max(0, Math.min(Math.floor(jobStars / TASK.starsPerCredit), TASK.creditCap(need, career)));
}

/** one job's kinds: from (default 1) and to (default 5) are levels; abroad the difficulty of §3.1 */
export interface JobKind { k: TaskKind; from?: Level; to?: Level }
const K = (k: TaskKind, from?: Level, to?: Level): JobKind => ({ k, ...(from ? { from } : {}), ...(to ? { to } : {}) });
const TRADER = [K('haggle'), K('change'), K('sort'), K('first', 4)];
const WAITER = [K('order'), K('reply'), K('first')];
const BANKER = [K('first'), K('reply'), K('spot'), K('change', 2)];
const ACCOUNTANT = [K('spot'), K('sort'), K('reply'), K('change', 3)];
const NURSE = [K('first'), K('steps'), K('reply'), K('spot', 3)];
const TECH = [K('spot'), K('reply'), K('fix'), K('steps', 3)];
const PRESENTER = [K('crowd'), K('reply'), K('route'), K('steps', 3)];
const DJ = [K('crowd'), K('steps'), K('reply')];
const DOOR = [K('spot'), K('reply'), K('first')];
const WAREHOUSE = [K('sort'), K('spot'), K('steps')];
const OIL_ABROAD = [K('fix'), K('spot'), K('steps')];
const RETAIL = [K('change'), K('spot'), K('reply'), K('sort', 3)];
const CARERS = [K('first'), K('reply'), K('steps')];
/**
 * every job's task family and kinds by level (§3.3), keyed like the routines: the Nigerian job key, or `city:job` abroad.
 * Kinds are listed in unlock order. Routine `hosts` must be one of these (venue-rules check 8).
 */
export const TASK_JOBS: Record<string, { family: TaskFamily; kinds: readonly JobKind[] }> = {
	okada: { family: 'riders', kinds: [K('route', 1, 4), K('change'), K('reply'), K('fix', 5), K('sort', 5)] },
	pos: { family: 'pos', kinds: [K('change'), K('spot'), K('reply'), K('first', 3)] },
	trader: { family: 'traders', kinds: TRADER },
	waiter: { family: 'waiters', kinds: WAITER },
	chef: { family: 'cooks', kinds: [K('order'), K('steps'), K('fix'), K('crowd', 5)] },
	stylist: { family: 'stylist', kinds: [K('steps'), K('reply'), K('fix'), K('order', 3)] },
	teacher: { family: 'teacher', kinds: [K('reply'), K('spot'), K('first'), K('crowd', 3)] },
	lifeguard: { family: 'lifeguard', kinds: [K('first'), K('spot'), K('reply'), K('steps', 3)] },
	bouncer: { family: 'door', kinds: [K('spot'), K('first'), K('reply')] },
	dj: { family: 'djs', kinds: DJ },
	presenter: { family: 'presenters', kinds: PRESENTER },
	banker: { family: 'bankers', kinds: BANKER },
	creator: { family: 'creator', kinds: [K('crowd'), K('reply'), K('steps'), K('spot', 4)] },
	accountant: { family: 'accountants', kinds: ACCOUNTANT },
	nurse: { family: 'nurses', kinds: NURSE },
	lawyer: { family: 'lawyer', kinds: [K('reply'), K('spot'), K('steps')] },
	techbro: { family: 'tech', kinds: TECH },
	abjKeke: { family: 'riders', kinds: [K('route'), K('change'), K('reply'), K('fix', 3), K('sort', 4)] },
	abjTrader: { family: 'traders', kinds: TRADER },
	abjTea: { family: 'cooks', kinds: [K('order'), K('change'), K('steps'), K('reply', 3)] },
	abjCivil: { family: 'civil', kinds: [K('first'), K('sort'), K('spot'), K('reply')] },
	abjContract: { family: 'contract', kinds: [K('reply'), K('haggle'), K('first')] },
	abjWaiter: { family: 'waiters', kinds: WAITER },
	abjBanker: { family: 'bankers', kinds: BANKER },
	abjAccountant: { family: 'accountants', kinds: ACCOUNTANT },
	abjNurse: { family: 'nurses', kinds: NURSE },
	abjTech: { family: 'tech', kinds: TECH },
	abjPresenter: { family: 'presenters', kinds: PRESENTER },
	phTrader: { family: 'traders', kinds: TRADER },
	phFerry: { family: 'ferry', kinds: [K('first'), K('change'), K('steps'), K('route', 3), K('fix', 4)] },
	phBole: { family: 'cooks', kinds: [K('order'), K('steps'), K('change')] },
	phSecurity: { family: 'door', kinds: DOOR },
	phWaiter: { family: 'waiters', kinds: WAITER },
	phDj: { family: 'djs', kinds: DJ },
	phOil: { family: 'oil', kinds: [K('fix'), K('spot'), K('steps'), K('first', 4)] },
	phNurse: { family: 'nurses', kinds: NURSE },
	phTech: { family: 'tech', kinds: TECH },
	phAccountant: { family: 'accountants', kinds: ACCOUNTANT },
	'london:warehouse': { family: 'warehouse', kinds: WAREHOUSE },
	'london:care': { family: 'carers', kinds: CARERS },
	'london:delivery': { family: 'riders', kinds: [K('route'), K('reply'), K('steps')] },
	'london:retail': { family: 'retail', kinds: RETAIL },
	'london:security': { family: 'door', kinds: DOOR },
	'london:techbro': { family: 'tech', kinds: TECH },
	'london:nurse': { family: 'nurses', kinds: NURSE },
	'london:accountant': { family: 'accountants', kinds: ACCOUNTANT },
	'london:oil': { family: 'oil', kinds: OIL_ABROAD },
	'toronto:warehouse': { family: 'warehouse', kinds: WAREHOUSE },
	'toronto:timmies': { family: 'cooks', kinds: [K('order'), K('change'), K('steps')] },
	'toronto:uber': { family: 'riders', kinds: [K('route'), K('reply'), K('steps')] },
	'toronto:security': { family: 'door', kinds: DOOR },
	'toronto:psw': { family: 'carers', kinds: [K('first'), K('steps'), K('reply')] },
	'toronto:techbro': { family: 'tech', kinds: TECH },
	'toronto:nurse': { family: 'nurses', kinds: NURSE },
	'toronto:accountant': { family: 'accountants', kinds: ACCOUNTANT },
	'toronto:oil': { family: 'oil', kinds: OIL_ABROAD },
	'houston:warehouse': { family: 'warehouse', kinds: WAREHOUSE },
	'houston:uber': { family: 'riders', kinds: [K('route'), K('reply'), K('fix')] },
	'houston:retail': { family: 'retail', kinds: RETAIL },
	'houston:security': { family: 'door', kinds: DOOR },
	'houston:cna': { family: 'carers', kinds: [K('first'), K('steps'), K('reply')] },
	'houston:techbro': { family: 'tech', kinds: TECH },
	'houston:nurse': { family: 'nurses', kinds: NURSE },
	'houston:accountant': { family: 'accountants', kinds: ACCOUNTANT },
	'houston:oil': { family: 'oil', kinds: OIL_ABROAD }
};
/** the job key tasks and routines share: the Nigerian job key in phase 'ng', `city:job` abroad; null when the life is over */
export function taskJobKey(phase: PlayerState['phase'], city: City, job: string): string | null {
	if (phase === 'done' || !job) return null;
	return phase === 'ng' ? job : `${city}:${job}`;
}
export function taskFamily(phase: PlayerState['phase'], city: City, job: string): TaskFamily | null {
	const key = taskJobKey(phase, city, job);
	return (key && Object.hasOwn(TASK_JOBS, key) && TASK_JOBS[key].family) || null;
}
/** the kinds a job uses at a level, in unlock order */
export function kindsFor(key: string, lvl: number): TaskKind[] {
	const j = Object.hasOwn(TASK_JOBS, key) ? TASK_JOBS[key] : null;
	return j ? j.kinds.filter((x) => lvl >= (x.from ?? 1) && lvl <= (x.to ?? 5)).map((x) => x.k) : [];
}
const clampLevel = (n: number): Level => Math.max(1, Math.min(5, Math.floor(Number.isFinite(n) ? n : 1))) as Level;
/** Nigeria: the job level; abroad: min(5, 1 + floor(skill level / 2)) */
export function taskLevel(p: PlayerState, job: string): Level {
	if (p.phase === 'ng') return clampLevel(p.job === job ? p.jobLevel : 1);
	const def = Object.hasOwn(ABROAD_JOBS[p.city] ?? {}, job) ? ABROAD_JOBS[p.city][job] : null;
	if (!def) return 1;
	const sl = Math.min(SKILL_MAX_LEVEL, Math.floor((p.skills?.[def.skill] ?? 0) / SKILL_POINTS_PER_LEVEL));
	return clampLevel(1 + Math.floor(sl / 2));
}
/** the shift's level (§13: an old shift without `lvl` uses the job level now) */
export const shiftLevel = (p: PlayerState, sh: NonNullable<PlayerState['shift']>): Level => sh.lvl ?? taskLevel(p, sh.job);
/** the tip base (§5.2: a shift without `base` uses `pay`) */
export const shiftBase = (sh: NonNullable<PlayerState['shift']>): number => sh.base ?? sh.pay;
/** Nigerian jobs exist in NG_JOBS; abroad in ABROAD_JOBS[city]. A key outside both is not a job */
export const isJobKey = (key: string): boolean => {
	const c = key.indexOf(':');
	if (c < 0) return Object.hasOwn(NG_JOBS, key);
	const city = key.slice(0, c) as City, job = key.slice(c + 1);
	return Object.hasOwn(ABROAD_JOBS, city) && Object.hasOwn(ABROAD_JOBS[city], job);
};

/** the chip line per family: "A customer wants cash", "A passenger is waving", "A patient is at the window" */
export const FAMILY_CHIP: Record<TaskFamily, { emoji: string; line: string; verb: string }> = {
	riders: { emoji: '🛵', line: 'A passenger is waving', verb: 'Pick up' },
	pos: { emoji: '🧾', line: 'A customer wants cash', verb: 'Serve' },
	traders: { emoji: '🧺', line: 'A customer is pricing your goods', verb: 'Serve' },
	waiters: { emoji: '🍽️', line: 'A table is calling you', verb: 'Go' },
	cooks: { emoji: '🍲', line: 'An order just came in', verb: 'Cook' },
	stylist: { emoji: '💇🏾‍♀️', line: 'A client is in the chair', verb: 'Start' },
	teacher: { emoji: '✋🏾', line: 'A student has a question', verb: 'Answer' },
	lifeguard: { emoji: '🛟', line: 'Something on the water', verb: 'Look' },
	door: { emoji: '🚪', line: 'Someone is at the door', verb: 'Check' },
	djs: { emoji: '🎧', line: 'The floor wants something', verb: 'Play' },
	presenters: { emoji: '📻', line: 'A caller is on the line', verb: 'Answer' },
	bankers: { emoji: '🏦', line: 'A customer is at the counter', verb: 'Serve' },
	creator: { emoji: '🤳🏾', line: 'Your phone just buzzed', verb: 'Look' },
	accountants: { emoji: '💼', line: 'Oga needs you', verb: 'Go' },
	nurses: { emoji: '🩺', line: 'A patient is at the window', verb: 'See' },
	carers: { emoji: '🛎️', line: 'A resident rang the bell', verb: 'Go' },
	lawyer: { emoji: '⚖️', line: 'Your matter is called', verb: 'Rise' },
	tech: { emoji: '💻', line: 'A ticket just came in', verb: 'Open' },
	civil: { emoji: '📁', line: 'A file landed on your desk', verb: 'Open' },
	contract: { emoji: '📞', line: 'A lead came through', verb: 'Go' },
	ferry: { emoji: '⛴️', line: 'Passengers at the jetty', verb: 'Go' },
	oil: { emoji: '🛢️', line: 'The control room called', verb: 'Go' },
	warehouse: { emoji: '📦', line: 'A tote just came down', verb: 'Pick' },
	retail: { emoji: '🛒', line: 'A customer is at your till', verb: 'Serve' }
};
/** jobs whose chip reads differently from their family's (food delivery is a rider job with no passenger) */
export const CHIP_BY_JOB: Record<string, { emoji: string; line: string; verb: string }> = {
	'london:delivery': { emoji: '🛍️', line: 'An order is ready', verb: 'Collect' },
	'toronto:uber': { emoji: '🛍️', line: 'An order is ready', verb: 'Collect' },
	// (gate, 14 Oct) a car, not the scooter (review-play hou-uber.json)
	'houston:uber': { emoji: '🚗', line: 'A passenger is waving', verb: 'Pick up' }
};
/** the chip for a job key (taskJobKey), or null when the job has no tasks family */
export function chipFor(key: string): { emoji: string; line: string; verb: string } | null {
	if (Object.hasOwn(CHIP_BY_JOB, key)) return CHIP_BY_JOB[key];
	return Object.hasOwn(TASK_JOBS, key) ? FAMILY_CHIP[TASK_JOBS[key].family] : null;
}

/** who gives the reward and what it is called (§5.2); `float` = where the "+" rises. The giver is never the person
 *  whose request the task decided; in `first` tasks a 'customer' giver becomes the queue */
export const FAMILY_TIP: Record<TaskFamily, {
	giver: 'customer' | 'sale' | 'crowd' | 'employer';
	word: { ng: string; abroad?: string };
	float: 'them' | 'you' | 'till' | 'floor';
	/** the giver's thanks when g = 0 (no money line) */
	thanks?: { ng: string; abroad?: string };
	/** the cap lines in the family's words (§5.2); absent: "That's the most for this shift" / "That's the most for today" */
	capShift?: string;
	capDay?: string;
}> = {
	riders: { giver: 'customer', word: { ng: 'dash', abroad: 'tip' }, float: 'them', thanks: { ng: '"God bless you, driver."', abroad: '"Cheers, thanks."' } },
	pos: { giver: 'customer', word: { ng: 'dash' }, float: 'them', thanks: { ng: '"God bless you, my dear."' } },
	traders: { giver: 'sale', word: { ng: 'profit' }, float: 'till', thanks: { ng: 'She says she will come back. She will.' } },
	waiters: { giver: 'customer', word: { ng: 'tip' }, float: 'them', thanks: { ng: '"Thank you o. Correct service."' }, capShift: 'Tip jar is full for this shift', capDay: 'Tip jar is full for today' },
	cooks: { giver: 'customer', word: { ng: 'dash', abroad: 'tip jar' }, float: 'them', thanks: { ng: '"Your food sweet o."', abroad: '"Thanks, have a good one."' } },
	stylist: { giver: 'customer', word: { ng: 'tip' }, float: 'them', thanks: { ng: '"My hair is giving. Thank you!"' } },
	teacher: { giver: 'employer', word: { ng: 'marking allowance' }, float: 'you', thanks: { ng: 'The head of department nods.' } },
	lifeguard: { giver: 'employer', word: { ng: "the owner's dash" }, float: 'you', thanks: { ng: 'The beach owner gives you a thumbs up.' } },
	door: { giver: 'employer', word: { ng: "manager's bonus" }, float: 'you', thanks: { ng: 'The manager nods.' } },
	djs: { giver: 'crowd', word: { ng: 'spray' }, float: 'floor', thanks: { ng: 'The floor screams for you.' } },
	presenters: { giver: 'employer', word: { ng: "station's bonus" }, float: 'you', thanks: { ng: 'The producer gives you a thumbs up.' } },
	bankers: { giver: 'employer', word: { ng: 'spot bonus' }, float: 'you', thanks: { ng: 'Your manager nods.' } },
	creator: { giver: 'employer', word: { ng: 'brand-deal bonus' }, float: 'you', thanks: { ng: 'The likes are coming in.' } },
	accountants: { giver: 'employer', word: { ng: 'spot bonus' }, float: 'you', thanks: { ng: 'The partner nods.', abroad: 'Your manager says "nice catch".' } },
	nurses: { giver: 'employer', word: { ng: 'recognition bonus' }, float: 'you', thanks: { ng: 'Matron nods.', abroad: 'The ward manager nods.' }, capShift: "Matron says that's enough for one shift", capDay: "Matron says that's enough for today" },
	carers: { giver: 'employer', word: { ng: 'recognition bonus' }, float: 'you', thanks: { ng: 'The care manager nods.' }, capShift: "The manager says that's enough for one shift", capDay: "The manager says that's enough for today" },
	lawyer: { giver: 'employer', word: { ng: "chambers' bonus" }, float: 'you', thanks: { ng: 'The head of chambers nods.' } },
	tech: { giver: 'employer', word: { ng: 'spot bonus' }, float: 'you', thanks: { ng: 'Your lead reacts with a 🔥.' } },
	civil: { giver: 'employer', word: { ng: 'duty allowance' }, float: 'you', thanks: { ng: 'The Director nods.' } },
	contract: { giver: 'employer', word: { ng: "Chairman's dash" }, float: 'you', thanks: { ng: 'The Chairman says "well done".' } },
	ferry: { giver: 'customer', word: { ng: 'dash' }, float: 'them', thanks: { ng: '"Thank you, captain."' } },
	oil: { giver: 'employer', word: { ng: 'spot bonus' }, float: 'you', thanks: { ng: 'The supervisor nods.' } },
	warehouse: { giver: 'employer', word: { ng: 'team bonus' }, float: 'you', thanks: { ng: 'The team lead nods.' } },
	retail: { giver: 'employer', word: { ng: 'team bonus' }, float: 'you', thanks: { ng: 'The supervisor nods.' } }
};
/** the reward's word for this city: "dash" in Nigeria, "tip" abroad for riders */
export const tipWord = (f: TaskFamily, abroad: boolean): string => (abroad ? FAMILY_TIP[f].word.abroad : undefined) ?? FAMILY_TIP[f].word.ng;
/** the cap line in the family's words */
export const capLine = (f: TaskFamily, which: 'shift' | 'day'): string =>
	(which === 'shift' ? FAMILY_TIP[f].capShift : FAMILY_TIP[f].capDay) ?? (which === 'shift' ? "That's the most for this shift" : "That's the most for today");
/** every family has an entry; task-rules checks it */
