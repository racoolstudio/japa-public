/**
 * Task ops inside withPlayer (WORK-SPEC §6.5; builder E): open, answer, pass and prefs, on a player the caller has already
 * ticked. A refusal throws a GameError (status 400; withPlayer rolls back what the op wrote). A close that must persist (an
 * expired or stale task) returns normally with `task.gone`. Task code never calls ctx.rng: every roll is a secretRoll keyed
 * by the task salt (§6.6), so the sim's casual gate cannot move.
 *
 * Imports no DB and no env: scripts/sim.ts and scripts/task-rules.ts call taskOp directly.
 */
import { GameError, isNgCity, type PlayerState } from '../../game/types.ts';
import { lagosDay, toNaira } from '../../game/money.ts';
import { commonRefusal } from '../../game/engine.ts';
import { liveOffer, offerWindow, shiftBase, shiftLevel, TASK, taskFamily, taskJobKey, tipFor, type PrefsAction, type ShiftTasks, type Stars, type TaskAction, type TaskReply, type TaskResult } from '../../game/tasks.ts';
import { dealOffer, effectiveVersion, generosity, isLive, rederive, seenHash, viewHash } from './deal.ts';
import { gradeKeys, reactionFor, shapeError } from './grade.ts';
import { streamFor, taskSalt } from './rand.ts';

/** what a task op needs of the engine ctx; the sim passes a copy with `taskSalt` (never `betSalt`, §6.15) */
export interface TaskCtx {
	now: number;
	taskSalt?: string;
	betSalt?: string;
	bumps?: string[];
}

export const TASK_TEXT = {
	over: 'That shift is over.',
	off: 'Tasks are off.',
	gone: 'That customer has gone. No wahala.',
	busy: 'One customer at a time.',
	shape: 'Pick again.',
	again: 'Already served.',
	retry: 'Look again.',
	slow: 'Too fast. Wait a moment.'
} as const;

type Shift = NonNullable<PlayerState['shift']>;
const bump = (ctx: TaskCtx, key: string) => ctx.bumps?.push(key);
const curOf = (p: PlayerState, sh: Shift) => sh.cur ?? p.currency;

/** §6.5 "Expiry, in every op": an open task past until + 2 s closes as a pass at `until` */
function expire(sh: Shift | null, now: number) {
	const tk = sh?.tk;
	if (!tk?.open || now <= tk.open.until + TASK.graceS * 1000) return;
	tk.closedAt = tk.open.until;
	tk.n = tk.open.i + 1;
	delete tk.open;
}
/** a pass of the open task (Not now, the switch, a stale re-derivation) */
function closeOpen(tk: ShiftTasks, now: number) {
	if (!tk.open) return;
	tk.n = tk.open.i + 1;
	tk.closedAt = now;
	delete tk.open;
}
const ensureTk = (sh: Shift): ShiftTasks => (sh.tk ??= { n: 0, done: [], stars: 0, tips: 0 });

/** may tasks deal for this shift at all? (§6.5 check 3: the switch, the job is live, a salt) */
function tasksOff(p: PlayerState, sh: Shift, ctx: TaskCtx): boolean {
	return p.tasksOn === false || !isLive(taskJobKey(p.phase, p.city, sh.job)) || !taskSalt(ctx);
}

export function taskOp(p: PlayerState, a: TaskAction | PrefsAction, ctx: TaskCtx): TaskReply {
	const now = ctx.now;
	if (a.type === 'prefs') return prefs(p, a, ctx);
	const sh = p.shift;
	expire(sh, now);
	if (a.op === 'pass') return pass(p, a, ctx);
	if (!sh || a.sid !== sh.startedAt) throw new GameError(a.op === 'open' ? TASK_TEXT.over : TASK_TEXT.gone);
	commonRefusal(p, now);
	return a.op === 'open' ? open(p, sh, a, ctx) : answer(p, sh, a, ctx);
}

function prefs(p: PlayerState, a: PrefsAction, ctx: TaskCtx): TaskReply {
	p.tasksOn = a.tasks;
	// turning tasks off mid-shift passes any open task (§6.5); nothing else changes
	if (!a.tasks && p.shift?.tk?.open) closeOpen(p.shift.tk, ctx.now);
	bump(ctx, a.tasks ? 'task:on' : 'task:off');
	return {};
}

function open(p: PlayerState, sh: Shift, a: TaskAction, ctx: TaskCtx): TaskReply {
	const now = ctx.now;
	const salt = taskSalt(ctx);
	if (!salt || tasksOff(p, sh, ctx)) throw new GameError(TASK_TEXT.off);
	const tk = sh.tk;
	// a reload or a second tab: the same view, unchanged
	if (tk?.open) {
		if (tk.open.i === a.i) return { view: tk.open.view };
		throw new GameError(TASK_TEXT.busy);
	}
	const n = tk?.n ?? 0;
	if (a.i !== n || a.i > 3) throw new GameError(TASK_TEXT.gone);
	const w = offerWindow(sh, a.i, tk?.closedAt);
	if (!w || now < w.start - TASK.graceS * 1000 || now > w.end) throw new GameError(TASK_TEXT.gone);
	const deal = dealOffer(p, sh, a.i, now, salt);
	if (!deal) throw new GameError(TASK_TEXT.off);
	const t = ensureTk(sh);
	t.open = {
		i: a.i, card: deal.card.id, v: effectiveVersion(deal.card), at: now, until: sh.endsAt - TASK.endGuardS * 1000, view: deal.view, vh: viewHash(deal.view),
		...(deal.reg ? { reg: deal.reg } : {}), ...(deal.last !== undefined ? { last: deal.last } : {})
	};
	// least recently seen (§3.4): recorded at open, so a passed card counts as seen; this family and the previous one only
	const family = taskFamily(p.phase, p.city, sh.job)!;
	const seen = p.taskSeen ?? {};
	const ring = (seen[family] ?? []).filter((h) => h !== seenHash(deal.card.id));
	ring.push(seenHash(deal.card.id));
	const kept: NonNullable<PlayerState['taskSeen']> = { [family]: ring.slice(-TASK.seenRing) };
	const prev = Object.keys(seen).find((f) => f !== family) as keyof typeof seen | undefined;
	if (prev && seen[prev]) kept[prev] = seen[prev];
	p.taskSeen = kept;
	bump(ctx, 'task:open');
	return { view: deal.view };
}

function answer(p: PlayerState, sh: Shift, a: TaskAction, ctx: TaskCtx): TaskReply {
	const now = ctx.now;
	const cur = curOf(p, sh);
	const tk = sh.tk;
	// 1. a repeat answer: the stored result (retries are idempotent)
	const prior = tk?.done.find((x) => x.i === a.i);
	if (prior) return { task: { i: a.i, stars: prior.s, tip: prior.tip, cur, line: TASK_TEXT.again, again: true } };
	// 2. this offer's task is open and in time
	const o = tk?.open;
	if (!tk || !o || o.i !== a.i || now > o.until + TASK.graceS * 1000) throw new GameError(TASK_TEXT.gone);
	const salt = taskSalt(ctx);
	if (!salt) throw new GameError(TASK_TEXT.off);
	// 3. the shape, before any grade (E-M1): a wrong shape keeps the task open and grades nothing
	const picks = a.picks ?? [];
	if (shapeError(o.view, picks)) throw new GameError(TASK_TEXT.shape);
	// 4. re-derive and compare: a deploy that changed the card, a generator or the names closes it as a pass (status 200)
	const d = rederive(p, sh, salt);
	if (!d || viewHash(d.view) !== o.vh) {
		closeOpen(tk, now);
		bump(ctx, 'task:stale');
		return { task: { i: a.i, stars: 0, tip: 0, cur, line: TASK_TEXT.gone, gone: true } };
	}
	// 5-6. picks back to the card's keys, then the grade
	const keys = picks.map((id) => d.keyOf.get(id)!);
	const lvl = shiftLevel(p, sh);
	const second = o.view.kind === 'spot' && o.tries === 1;
	let stars = gradeKeys(d.dealt, keys, second);
	// 7. spot's second try at L1-2 (E-M2): a wrong first answer keeps the task open, that row greyed
	if (o.view.kind === 'spot' && lvl <= 2 && !o.tries && stars === 0) {
		o.tries = 1;
		o.view = { ...o.view, extra: { ...(o.view.extra ?? {}), tried: picks[0] } };
		bump(ctx, 'task:retry');
		return { task: { i: a.i, stars: 0, tip: 0, cur, line: TASK_TEXT.retry, retry: true } };
	}
	stars = Math.max(0, Math.min(3, stars)) as Stars;
	// 8. the giver's generosity, then the tip (rounded to ₦10 / 10p / 10¢)
	const r = streamFor(salt, p.id, sh.startedAt, a.i);
	const g = generosity(r('tip'));
	const base = shiftBase(sh);
	let tip = tipFor(base, stars, g, cur);
	let capped: TaskResult['capped'];
	// 9. the day cap (40 tipped tasks a Lagos day: a task counts at 2 or 3 stars), then the shift cap (5 % of base)
	const day = lagosDay(now);
	const td = p.tipDay?.day === day ? { ...p.tipDay } : { day, n: 0 };
	if (stars >= 2) {
		if (td.n >= TASK.tippedPerDay) {
			if (tip > 0) {
				capped = 'day';
				bump(ctx, 'task:capDay');
			}
			tip = 0;
		} else td.n += 1;
	}
	const unit = TASK.tipUnit[cur] ?? 10;
	const room = Math.max(0, Math.floor((base * TASK.tipCapShift - tk.tips) / unit) * unit);
	if (tip > room) {
		tip = room;
		capped = 'shift';
		bump(ctx, 'task:capShift');
	}
	// 10. record it
	tk.done.push({ i: a.i, k: o.view.kind, s: stars, tip, t: now });
	tk.stars += stars;
	tk.tips += tip;
	if (stars >= 2 || p.tipDay) p.tipDay = td;
	// a regular remembers only a task where they were the customer
	if (o.reg && o.view.who.npc === o.reg) p.taskRegulars = { ...(p.taskRegulars ?? {}), [o.reg]: stars };
	const life = p.taskLife ?? { done: 0, stars: 0, tipsNaira: 0 };
	p.taskLife = { done: life.done + 1, stars: life.stars + stars, tipsNaira: life.tipsNaira + (tip > 0 ? toNaira(tip, cur, now) : 0) };
	// 11. the next offer waits 20 s
	tk.n = a.i + 1;
	tk.closedAt = now;
	delete tk.open;
	// 12. metrics: pass rate and 3-star rate per kind and per card
	bump(ctx, 'task:answer');
	bump(ctx, `task:k${stars}:${o.view.kind}`);
	bump(ctx, stars === 3 ? `task:c3:${o.card}` : `task:cn:${o.card}`);
	const line = reactionFor(o.view, d.dealt, keys, stars);
	return { task: { i: a.i, stars, tip, cur, line, ...(capped ? { capped } : {}) } };
}

function pass(p: PlayerState, a: TaskAction, ctx: TaskCtx): TaskReply {
	const sh = p.shift;
	if (!sh || a.sid !== sh.startedAt) return {};
	const tk = sh.tk;
	if (tk?.open) {
		if (tk.open.i !== a.i) return {};
		closeOpen(tk, ctx.now);
		bump(ctx, 'task:pass');
		return {};
	}
	// the chip's ✕ before opening: only the next offer, any time before it opens (an early pass only skips that offer;
	// it never brings the next one forward: its window still starts at its own due time or 20 s after this close)
	const n = tk?.n ?? 0;
	if (a.i !== n || a.i > 3) return {};
	const t = ensureTk(sh);
	t.n = a.i + 1;
	t.closedAt = ctx.now;
	bump(ctx, 'task:pass');
	return {};
}

/**
 * toClientState's part (§6.4): deletes an open task's card id, version, view hash and frozen regular, and the whole
 * taskSeen (a card id, or the newest taskSeen entry, which is the card just dealt, would let a scraper build an answer
 * table). Key names included. Mutates the copy it is given.
 */
export function stripTaskSecrets(c: PlayerState): PlayerState {
	const open = c.shift?.tk?.open as Record<string, unknown> | undefined;
	if (open) for (const k of ['card', 'v', 'vh', 'reg', 'last']) delete open[k];
	delete c.taskSeen;
	return c;
}

/** the offer a page should show now (liveOffer) when tasks are on for this player; null otherwise. For /play loads */
export function offerNow(p: PlayerState, now: number): number | null {
	if (!p.shift || p.tasksOn === false || !isLive(taskJobKey(p.phase, p.city, p.shift.job))) return null;
	return liveOffer(p.shift, now);
}
/** Nigeria only banks stars (§5.3); exported for the Me page and the switch confirm */
export const banksStars = (p: Pick<PlayerState, 'city'>) => isNgCity(p.city);
