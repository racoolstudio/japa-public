/**
 * Accounts and "Continue with Google": which account a Google identity is, and the sign-up that is waiting for a handle.
 * users.google_sub (the id token's `sub`, unique) is the key. An account whose email is the same inbox (the same
 * normaliser as signup: no +tag, Gmail dots folded, googlemail = gmail) and is VERIFIED is linked at once. One that is
 * not verified is TAKEN OVER: Google has just proven who owns that address, so it is linked and verified, its password is
 * cleared and every session it had is ended, so nobody who pre-registered somebody else's email keeps a way in.
 * A new person goes to /signup/google; their Google identity waits in google_pending (15 minutes), never in a URL.
 */
import { randomBytes } from 'node:crypto';
import { sqlite } from './db/index.ts';
import { emailKey } from './emailKey.ts';
import { logAction } from './placechat/mod.ts';
import { PENDING_MS } from './google.ts';
import type { IdClaims } from './googleToken.ts';

sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users(google_sub)');
sqlite.exec('CREATE TABLE IF NOT EXISTS google_pending (id TEXT PRIMARY KEY, sub TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL)');

const qBySub = sqlite.prepare('SELECT id FROM users WHERE google_sub = ?');
const qByKey = sqlite.prepare('SELECT id, verified, google_sub AS sub FROM users WHERE email_key = ?');
const qLink = sqlite.prepare('UPDATE users SET google_sub = ? WHERE id = ?');
const qTake = sqlite.prepare("UPDATE users SET google_sub = ?, verified = 1, verify_token = NULL, password_hash = '', email_claim = NULL WHERE id = ?");
const qSessions = sqlite.prepare('DELETE FROM sessions WHERE user_id = ?');
const qPush = sqlite.prepare('DELETE FROM push_subs WHERE user_id = ?');

export type GoogleOutcome =
	| { kind: 'login'; userId: number; how: 'known' | 'linked' | 'taken' }
	| { kind: 'new'; pendingId: string }
	| { kind: 'conflict' };

export function resolveGoogle(c: IdClaims, now = Date.now()): GoogleOutcome {
	const known = qBySub.get(c.sub) as { id: number } | undefined;
	if (known) return { kind: 'login', userId: known.id, how: 'known' };
	const held = qByKey.get(emailKey(c.email)) as { id: number; verified: number; sub: string | null } | undefined;
	if (held) {
		// the inbox belongs to an account that already answers to a different Google identity: not ours to move
		if (held.sub && held.sub !== c.sub) return { kind: 'conflict' };
		if (held.verified === 1) {
			qLink.run(c.sub, held.id);
			logAction(0, 'google-link', held.id, null, 'linked to a Google sign-in', now);
			return { kind: 'login', userId: held.id, how: 'linked' };
		}
		sqlite.transaction(() => {
			qTake.run(c.sub, held.id);
			qSessions.run(held.id);
			qPush.run(held.id);
		})();
		logAction(0, 'google-takeover', held.id, null, 'unverified account linked and verified by Google; password cleared, sessions ended', now);
		console.warn(`[auth] unverified account ${held.id} claimed by its Google owner: password cleared, sessions ended`);
		return { kind: 'login', userId: held.id, how: 'taken' };
	}
	const id = randomBytes(24).toString('base64url');
	sqlite.prepare('DELETE FROM google_pending WHERE created_at < ?').run(now - PENDING_MS);
	sqlite.prepare('INSERT INTO google_pending (id, sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)').run(id, c.sub, c.email, c.name, now);
	return { kind: 'new', pendingId: id };
}

export interface Pending {
	id: string;
	sub: string;
	email: string;
	name: string;
}
export function pendingOf(id: string | null, now = Date.now()): Pending | null {
	if (!id) return null;
	const r = sqlite.prepare('SELECT id, sub, email, name, created_at AS at FROM google_pending WHERE id = ?').get(id) as (Pending & { at: number }) | undefined;
	return r && now - r.at <= PENDING_MS ? { id: r.id, sub: r.sub, email: r.email, name: r.name } : null;
}
export const dropPendingRow = (id: string): void => void sqlite.prepare('DELETE FROM google_pending WHERE id = ?').run(id);
/** the user that this Google identity already is (a second tab finished the sign-up first) */
export const userOfSub = (sub: string): number | null => (qBySub.get(sub) as { id: number } | undefined)?.id ?? null;
/** a logged-in account's Google id, or null for one that signs in with a password */
export const subOfUser = (userId: number): string | null => (sqlite.prepare('SELECT google_sub AS s FROM users WHERE id = ?').get(userId) as { s: string | null } | undefined)?.s ?? null;
export const linkSub = (userId: number, sub: string): void => void qLink.run(sub, userId);
