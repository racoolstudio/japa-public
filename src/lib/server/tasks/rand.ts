/**
 * The secret stream (WORK-SPEC §6.6; builder E). Every roll a task makes is `secretRoll(salt, prefix + ':' + label)` with
 * the prefix `task:${p.id}:${startedAt}:${i}`: fixed labels, so opening the same offer again deals the same card and
 * nothing can be rerolled. The salt is `ctx.taskSalt ?? ctx.betSalt`; with neither, tasks are off. Task code never calls
 * `ctx.rng` (the casual sim gate stays bit-identical, §5.7).
 */
import { secretRoll } from '../../game/money.ts';
import type { Rand } from './types.ts';

/** the task salt, or null: tasks are off without one */
export const taskSalt = (ctx: { taskSalt?: string; betSalt?: string }): string | null => ctx.taskSalt ?? ctx.betSalt ?? null;
/** the stream for offer `i` of the shift that started at `startedAt` */
export function streamFor(salt: string, playerId: number, startedAt: number, i: number): Rand {
	const prefix = `task:${playerId}:${startedAt}:${i}`;
	return (label: string) => secretRoll(salt, prefix + ':' + label);
}
/** one roll at clock-in time, not stored: is offer 2 of this shift a moment (< TASK.momentShare)? */
export const momentRoll = (salt: string, playerId: number, startedAt: number): number => secretRoll(salt, `task:${playerId}:${startedAt}:moment`);
/** an integer in [0, n) from a stream label */
export const pick = (r: Rand, label: string, n: number): number => Math.min(n - 1, Math.floor(r(label) * n));
/** a stream scoped under a sub-label: sub(r, 'gen')('0') === r('gen:0') */
export const sub = (r: Rand, scope: string): Rand => (label: string) => r(scope + ':' + label);
/** a deterministic shuffle (Fisher-Yates) of a copy, driven by labels scope:0, scope:1 ... */
export function shuffle<T>(r: Rand, scope: string, list: readonly T[]): T[] {
	const a = list.slice();
	for (let k = a.length - 1; k > 0; k--) {
		const j = pick(r, `${scope}:${k}`, k + 1);
		[a[k], a[j]] = [a[j], a[k]];
	}
	return a;
}
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** `n` distinct fresh ids matching ^[a-z0-9]{6}$ from the stream (labels scope:k:c); distinct by construction (retries a clash) */
export function freshIds(r: Rand, scope: string, n: number): string[] {
	const out: string[] = [];
	for (let k = 0; out.length < n; k++) {
		let id = '';
		for (let c = 0; c < 6; c++) id += ID_CHARS[pick(r, `${scope}:${k}:${c}`, ID_CHARS.length)];
		if (!out.includes(id)) out.push(id);
	}
	return out;
}
