/** The /admin step-up's decision, pure (scripts/admin-rules.ts checks it): see adminGate.ts. */
export const ADMIN_WINDOW_MS = 12 * 3_600_000;
/**
 * none: not an admin (the route's own 404 answers); ok: inside the window; stepup: an admin whose login is older and has not
 * confirmed its password since; verify: an account whose email is in ADMIN_EMAILS but not verified yet
 */
export type AdminGate = 'none' | 'ok' | 'stepup' | 'verify';

export interface GateFacts {
	/** the account is an admin now (the flag, or a verified ADMIN_EMAILS address) */
	admin: boolean;
	verified: boolean;
	/** the account's email is in ADMIN_EMAILS */
	listed: boolean;
	/** when this login began and when it last confirmed its password; null: there is no session row to read */
	loginAt: number | null;
	stepupAt: number | null;
	now: number;
}
export function gateDecision(f: GateFacts): AdminGate {
	if (!f.admin) return !f.verified && f.listed ? 'verify' : 'none';
	if (f.loginAt === null) return 'stepup';
	const last = Math.max(f.loginAt, f.stepupAt ?? 0);
	// a clock set back (last in the future) is not a fresh login: it counts as fresh only for what has really passed
	return f.now - last <= ADMIN_WINDOW_MS && last <= f.now + 60_000 ? 'ok' : 'stepup';
}
