/**
 * A ban from the game (the owner's /admin/players). Different from a chat ban (chat_bans: the player still plays): a banned
 * account cannot log in or play. Its sessions end when the ban is made, and auth.ts refuses the account at every way in:
 * createSession (password login, the emailed login link, Continue with Google, the reset link) sends the person to /banned
 * with their reason, and userFromCookies treats a banned account as logged out even if a session row somehow survives.
 *
 * Its own small table, made here the way passwordReset.ts makes its own, so nothing in db/ has to change. One row per banned
 * account; an unban deletes the row (the moderators' log, mod_actions, keeps who banned or unbanned, when and why).
 * The reason is shown to the player on the ban page, so the admin screen says so.
 */
import { sqlite } from './db/index.ts';
import { logAdmin } from './adminLog.ts';

/** where a banned player is told to write */
export const SUPPORT_EMAIL = 'support@japa.example';
/** the short-lived cookie that carries a banned person's reason from the refused login to /banned (display only: it grants nothing) */
export const BAN_COOKIE = 'japa_banned';
export const BAN_COOKIE_MAX_AGE = 900;

sqlite.exec('CREATE TABLE IF NOT EXISTS game_bans (user_id INTEGER PRIMARY KEY, reason TEXT NOT NULL, by_user_id INTEGER NOT NULL, at INTEGER NOT NULL)');

export interface GameBan {
	userId: number;
	handle: string;
	reason: string;
	byUserId: number;
	at: number;
}

const qBan = sqlite.prepare('SELECT b.user_id AS userId, coalesce(u.handle, \'\') AS handle, b.reason AS reason, b.by_user_id AS byUserId, b.at AS at FROM game_bans b LEFT JOIN users u ON u.id = b.user_id WHERE b.user_id = ?');
const qIs = sqlite.prepare('SELECT 1 FROM game_bans WHERE user_id = ?');
const qPut = sqlite.prepare('INSERT OR IGNORE INTO game_bans (user_id, reason, by_user_id, at) VALUES (?, ?, ?, ?)');
const qDrop = sqlite.prepare('DELETE FROM game_bans WHERE user_id = ?');

/** the ban on this account, or null */
export const gameBanOf = (userId: number): GameBan | null => (qBan.get(userId) as GameBan | undefined) ?? null;
/** one primary-key lookup: asked on every request (userFromCookies) and by every way in (createSession) */
export const isBanned = (userId: number): boolean => !!qIs.get(userId);
/** bans the account; false when it already is banned (nothing changes then) */
export const putBan = (userId: number, reason: string, byUserId: number, now: number): boolean => qPut.run(userId, reason, byUserId, now).changes > 0;
/** lifts the ban; false when there was none */
export const dropBan = (userId: number): boolean => qDrop.run(userId).changes > 0;

const qOwnerBanned = sqlite.prepare('SELECT 1 FROM game_bans b JOIN users u ON u.id = b.user_id WHERE u.email = ? LIMIT 1');
/** what a new account made on a banned person's inbox is told */
export const INHERITED_REASON = 'This email address belongs to a banned account.';
/**
 * Signup on the inbox of a banned account (routes/signup, inside its transaction): signup never refuses a taken inbox (EMAIL-ENUM),
 * it gives the new life a placeholder address, so a banned person could simply sign up again with the same address, or its +tag
 * or dotted spelling. That new account is banned too, by the system (admin 0), and createSession then sends the person to /banned.
 * `ownerEmail` is the address the existing account signed up with (emailKey.ts inboxOwner). The one thing it tells a stranger who
 * types someone else's address is that the address belongs to a banned account.
 */
export function inheritBan(userId: number, ownerEmail: string, now: number): boolean {
	if (!qOwnerBanned.get(ownerEmail)) return false;
	if (!putBan(userId, INHERITED_REASON, 0, now)) return false;
	logAdmin(0, 'game-ban', userId, null, `not banned -> banned at signup: ${INHERITED_REASON}`, now);
	return true;
}

/** what the cookie holds: the handle, the reason and the day, as JSON. Only the person who just proved the password is sent it. */
export const banCookieValue = (b: Pick<GameBan, 'handle' | 'reason' | 'at'>): string => JSON.stringify({ h: b.handle.slice(0, 20), r: b.reason.slice(0, 300), a: b.at });
/** reads the cookie back, defensively: it is user-editable, so it only ever fills the page's own text */
export function parseBanCookie(raw: string | undefined): { handle: string; reason: string; at: number } | null {
	if (!raw) return null;
	try {
		const j = JSON.parse(raw) as { h?: unknown; r?: unknown; a?: unknown };
		if (typeof j.r !== 'string' || !j.r.trim()) return null;
		return { handle: typeof j.h === 'string' ? j.h.slice(0, 20) : '', reason: j.r.slice(0, 300), at: typeof j.a === 'number' && Number.isFinite(j.a) ? j.a : 0 };
	} catch {
		return null;
	}
}
