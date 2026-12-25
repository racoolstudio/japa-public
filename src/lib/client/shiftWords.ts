/**
 * The words and calls of the shift that the /play page, the job board and the phone need on the first load (docs/WORK-SPEC.md
 * §5.3, §7.7): the workbar's task line, the promotion-credit text, the switch confirm, and the two requests the shift view
 * answers. Pure and small: the controller, the card and the panel (tasks.svelte.ts, WorkOverlay) load when a shift view
 * shows. tasks.svelte.ts re-exports this file.
 */
import { chipFor, creditFor, taskFamily, taskJobKey, tipWord } from '#lib/game/tasks.ts';
import { NG_JOBS } from '#lib/game/config.ts';
import { promoteAfter } from '#lib/game/engine.ts';
import type { PlayerState } from '#lib/game/types.ts';

export const cap1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** the job key, family, chip and reward words of the shift running now (null: no tasks family) */
export function shiftWords(p: Pick<PlayerState, 'phase' | 'city' | 'shift'>) {
	const sh = p.shift;
	if (!sh) return null;
	const key = taskJobKey(p.phase, p.city, sh.job);
	const fam = taskFamily(p.phase, p.city, sh.job);
	if (!key || !fam) return null;
	const chip = chipFor(key);
	if (!chip) return null;
	const abroad = p.phase !== 'ng';
	const word = tipWord(fam, abroad);
	return { key, fam, chip, word, Word: cap1(word), abroad, line: `${chip.line} · ${chip.verb} ›` };
}

// ================================================================ promotion credit words (§5.3)

/** banked stars as shifts of promotion credit for the job you hold in Nigeria (0 abroad or with none) */
export function creditNow(p: Pick<PlayerState, 'phase' | 'job' | 'jobLevel' | 'jobStars'>): number {
	if (p.phase !== 'ng' || !p.job) return 0;
	const need = promoteAfter(p.job, p.jobLevel ?? 1);
	if (!Number.isFinite(need)) return 0;
	const career = !!(Object.hasOwn(NG_JOBS, p.job) && NG_JOBS[p.job].exportable);
	return creditFor(p.jobStars ?? 0, need, career);
}
/** "⭐ 1 shift sooner" once a credit is banked (§5.3: never a meter, never a star count) */
export function soonerText(p: Pick<PlayerState, 'phase' | 'job' | 'jobLevel' | 'jobStars'>): string {
	const c = creditNow(p);
	return c > 0 ? `⭐ ${c} shift${c === 1 ? '' : 's'} sooner` : '';
}
/** the switch confirm (§5.3): "Quit POS agent? You lose 5/8 shifts to promotion and your ⭐ 1 shift sooner." */
export function quitLine(p: Pick<PlayerState, 'phase' | 'job' | 'jobLevel' | 'jobShifts' | 'jobStars'>, name: string): string {
	const lvl = p.jobLevel ?? 1;
	const need = promoteAfter(p.job, lvl);
	if (!Number.isFinite(need)) return `Quit ${name}? You leave level ${lvl}, the top.`;
	const parts: string[] = [];
	if ((p.jobShifts ?? 0) > 0) parts.push(`${p.jobShifts}/${need} shifts to promotion`);
	const c = creditNow(p);
	if (c > 0) parts.push(`your ⭐ ${c} shift${c === 1 ? '' : 's'} sooner`);
	return parts.length ? `Quit ${name}? You lose ${parts.join(' and ')}.` : `Quit ${name}?`;
}

/**
 * "Follow on the map ›" (§2.15): a driver in the base venue asks the /play page to close the venue and follow the vehicle;
 * the page listens for this event (U wires it in +page.svelte)
 */
export const FOLLOW_EVENT = 'japa:follow';
export function requestFollow() {
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(FOLLOW_EVENT));
}

/** set by the map's workbar line (§7.7): the next shift view to mount opens the live offer at once */
let openOnArrive = 0;
export function requestOpenOnArrive() {
	openOnArrive = Date.now();
}

/** the shift view's mount reads this (tasks.svelte.ts `maybeOpenOnArrive`): when the workbar's line was tapped, or 0 */
export const openOnArriveAt = () => openOnArrive;
export const clearOpenOnArrive = () => {
	openOnArrive = 0;
};
