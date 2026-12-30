/**
 * The /admin step-up: an admin's login must be under 12 hours old, or have confirmed its password within them, before any
 * /admin page, form action or the held-copy player answers. hooks.server.ts asks `adminGate` for every /admin request, so no
 * page, action or endpoint can forget it, and nothing under /admin runs with a stale session, by GET or by a direct POST.
 * Everybody who is not an admin still gets the pages' own 404, exactly as before ('none' here lets the request through to
 * it). Sessions have no start time and never slide, so a login began SESSION_MS before its expiry; `sessions.stepup_at`
 * (added by ensureColumn) holds the last password confirmation.
 */
import type { Cookies } from '@sveltejs/kit';
import { sqlite } from './db/index.ts';
import { adminEmails, SESSION_MS, sessionIdOf, type SessionUser } from './auth.ts';
import { gateDecision, type AdminGate } from './adminWindow.ts';
import { allow, clearBucket, hasToken, spendToken } from './ratelimit.ts';
import { STEPUP } from './publicLimits.ts';

export { ADMIN_WINDOW_MS, type AdminGate } from './adminWindow.ts';

const qSession = sqlite.prepare('SELECT expires_at AS e, stepup_at AS s FROM sessions WHERE id = ?');
const qStep = sqlite.prepare('UPDATE sessions SET stepup_at = ? WHERE id = ?');

export function adminGate(user: SessionUser | null, cookies: Cookies, now = Date.now()): AdminGate {
	if (!user) return 'none';
	const id = user.isAdmin ? sessionIdOf(cookies) : null;
	const row = id ? (qSession.get(id) as { e: number; s: number | null } | undefined) : undefined;
	return gateDecision({
		admin: user.isAdmin,
		verified: user.verified,
		listed: adminEmails().includes(user.email.toLowerCase()),
		loginAt: row ? row.e - SESSION_MS : null,
		stepupAt: row?.s ?? null,
		now
	});
}

/**
 * The step-up's limits, like login's: attempts per network, wrong passwords per account and per account and network (five
 * at once, then one every two minutes). `locked` is asked before the slow password check; `spend` takes a token from both
 * failure buckets before it (so parallel guesses cannot all pass on one token); a right password `clear`s them.
 */
export const stepUpLimits = (userId: number, net: string) => {
	const acct = `stepup-fail:u${userId}`;
	const here = `${acct}:${net}`;
	return {
		locked: (): boolean => !allow(`stepup:${net}`, STEPUP.perNet.rate, STEPUP.perNet.burst) || !hasToken(acct, STEPUP.fails.rate, STEPUP.fails.burst) || !hasToken(here, STEPUP.fails.rate, STEPUP.fails.burst),
		spend: (): void => {
			spendToken(acct, STEPUP.fails.rate, STEPUP.fails.burst);
			spendToken(here, STEPUP.fails.rate, STEPUP.fails.burst);
		},
		clear: (): void => {
			clearBucket(acct);
			clearBucket(here);
		}
	};
};

/** this login confirmed its password now */
export function recordStepUp(sessionId: string, now = Date.now()): void {
	qStep.run(now, sessionId);
}
