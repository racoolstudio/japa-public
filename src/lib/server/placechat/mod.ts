/**
 * Moderation, wired layer (docs/PLACE-CHAT-SPEC.md §7.5-§7.7, §6.5): admin actions, bans, the automatic pause, the daily
 * nudge and the fail-safe, feed lines, admin pushes, the admin page's password unlock. OWNED BY M. The decisions about cases
 * and held copies are the pure functions of cases.ts; this file adds what lives in japa.db (bans, the moderators' log,
 * users.voice_on) and the notices.
 *
 * IMPORT RULE: index.ts imports this file (moderationHourly), so nothing here may statically import gates.ts or thread.ts:
 * gates.ts registers its hourly pruner with index.ts at module top level, which would run before index.ts itself when
 * hooks.server.ts loads index.ts first. The fail-safe loads gates.ts with a dynamic import; the admin page and the report
 * route (leaf modules) import gates.ts and thread.ts themselves.
 *
 * Nothing here ever writes the words of a message into japa.db: mod_actions notes are the moderator's own words (the page
 * says so), case refs are random ids that mean nothing once the case is gone.
 */
import { createHash } from 'node:crypto';
import { dev } from '$app/env';
import { db as japaDb, sqlite } from '#lib/server/db/index.ts';
import { insertFeed } from '#lib/server/players.ts';
import { bump } from '#lib/server/db/metrics.ts';
import { banUntilText } from '#lib/server/chat.ts';
import type { BanReason, BanScope, ReportReason } from '#lib/sim/placeChat.ts';
import { placeHooks, placeStore } from './index.ts';
import { st, STATE, type PlaceHooks } from './store.ts';
import { dropIn } from './sweep.ts';
import { APPEAL, CASE_TEXT, REASON_WORDS, caseCode, closeAuthorCases, closeCase, eraseReporter, failSafeDue, fillText, getCase, nudgeDue, preserveMessages, setLegalHold, unhide, isReason } from './cases.ts';

const DAY = 86_400_000;

// ---------------------------------------------------------------- notices (§3.11, §7.6): no place, no words, no names

export const MOD_TEXT = {
	banVoice: 'Voice notes are off for you until {date}.',
	banPlace: "You can't post in place chats until {date}.",
	banChat: "You can't post in chats until {date}.",
	autoPause: 'Voice notes are paused for you for 24 hours while we look at some reports. Typing still works.',
	nudge: 'Place chat: {n} reports waiting.',
	failSafe: 'Place chat: voice notes paused, reports waiting.'
} as const;
export const banCode = (banId: number) => `B${banId}`;
const banLine = (scope: BanScope, until: number | null) => fillText(scope === 'voice' ? MOD_TEXT.banVoice : scope === 'place' ? MOD_TEXT.banPlace : MOD_TEXT.banChat, { date: banUntilText(until) });

// ---------------------------------------------------------------- admin pushes (recorded in dev so the e2e can see them)

const devPushes: { at: number; text: string }[] = [];
/** the content-free pushes sent to admins in this process (dev only; the e2e reads them from /admin/place) */
export const recentPushes = () => (dev ? devPushes.slice(-50) : []);
function pushOwner(text: string) {
	if (dev) {
		devPushes.push({ at: Date.now(), text });
		if (devPushes.length > 200) devPushes.splice(0, devPushes.length - 200);
	}
	placeHooks.pushAdmins?.(text);
}
/** the pure layer's callbacks with M's push (recorded in dev) */
export const modHooks = (): PlaceHooks => ({ ...placeHooks, pushAdmins: pushOwner });

// ---------------------------------------------------------------- the moderators' log (japa.db mod_actions)

export type ModAction =
	| 'remove' | 'keep' | 'ban' | 'unban' | 'underage' | 'legal' | 'unlegal' | 'preserve' | 'export' | 'handed'
	| 'room' | 'voice' | 'place' | 'failsafe' | 'erase' | 'appeal' | 'stepup' | 'stepup-fail' | 'google-link' | 'google-takeover';
const qLog = sqlite.prepare('INSERT INTO mod_actions (admin_user_id, action, target_user_id, case_ref, note, at) VALUES (?, ?, ?, ?, ?, ?)');
/** one row in the moderators' log (admin 0: the system). `note` is the moderator's own words, never a message's */
export function logAction(adminUserId: number, action: ModAction, targetUserId: number | null, caseRef: string | null, note: string | null, now: number): void {
	qLog.run(adminUserId, action, targetUserId, caseRef, note ? note.slice(0, 300) : null, now);
}
export interface LogRow {
	id: number;
	admin: string | null;
	action: string;
	target: string | null;
	caseRef: string | null;
	note: string | null;
	at: number;
}
/** the newest log rows for the place page; the 'player-view' rows (a look at a player's page, /admin/players) are listed on that player's own page and would only crowd this one out */
export function recentLog(limit = 100): LogRow[] {
	return sqlite
		.prepare(
			`SELECT a.id AS id, CASE WHEN a.admin_user_id = 0 THEN NULL ELSE ua.handle END AS admin, a.action AS action, ut.handle AS target, a.case_ref AS caseRef, a.note AS note, a.at AS at
			 FROM mod_actions a LEFT JOIN users ua ON ua.id = a.admin_user_id LEFT JOIN users ut ON ut.id = a.target_user_id
			 WHERE a.action != 'player-view' ORDER BY a.id DESC LIMIT ?`
		)
		.all(Math.max(1, Math.min(500, limit))) as LogRow[];
}

// ---------------------------------------------------------------- accounts

const qUser = sqlite.prepare('SELECT u.id AS id, u.handle AS handle, u.verified AS verified, u.created_at AS createdAt FROM users u WHERE u.id = ?');
const qUserByHandle = sqlite.prepare(
	'SELECT u.id AS id FROM users u WHERE lower(u.handle) = lower(@h) UNION SELECT p.user_id AS id FROM players p WHERE lower(p.handle) = lower(@h) LIMIT 1'
);
const qPlayerHandle = sqlite.prepare('SELECT handle FROM players WHERE user_id = ?');
export interface AccountLite {
	id: number;
	handle: string;
	verified: boolean;
	createdAt: number;
}
export function account(userId: number): AccountLite | null {
	const r = qUser.get(userId) as { id: number; handle: string; verified: number; createdAt: number } | undefined;
	if (!r) return null;
	const p = qPlayerHandle.get(userId) as { handle: string } | undefined;
	return { id: r.id, handle: p?.handle ?? r.handle, verified: r.verified === 1, createdAt: r.createdAt };
}
/** the account behind a handle (the current player's, or the account's own) */
export function accountByHandle(handle: string): AccountLite | null {
	const h = String(handle ?? '').replace(/^@/, '').trim().slice(0, 40);
	if (!h) return null;
	const r = qUserByHandle.get({ h }) as { id: number } | undefined;
	return r ? account(r.id) : null;
}
const qFeedPlayer = sqlite.prepare('SELECT id FROM players WHERE user_id = ?');
/** feed lines to the account's current player (placeHooks.feed does the same; this one is for japa.db-side notices) */
function feed(userId: number, lines: string[]) {
	const p = qFeedPlayer.get(userId) as { id: number } | undefined;
	if (!p || !lines.length) return;
	insertFeed(japaDb, p.id, lines.map((text) => ({ kind: 'event' as const, text })), Date.now());
}

// ---------------------------------------------------------------- bans (japa.db chat_bans)

export interface BanView {
	id: number;
	userId: number;
	handle: string | null;
	scope: BanScope;
	reason: string;
	until: number | null;
	by: string | null;
	at: number;
}
const qActiveBans = sqlite.prepare(
	`SELECT b.id AS id, b.user_id AS userId, coalesce(p.handle, u.handle) AS handle, b.scope AS scope, b.reason AS reason, b.until AS until, ub.handle AS by, b.at AS at
	 FROM chat_bans b LEFT JOIN users u ON u.id = b.user_id LEFT JOIN players p ON p.user_id = b.user_id LEFT JOIN users ub ON ub.id = b.by_user_id
	 WHERE b.lifted_at IS NULL AND (b.until IS NULL OR b.until > ?) ORDER BY b.id DESC LIMIT 500`
);
export const activeBanList = (now: number): BanView[] => qActiveBans.all(now) as BanView[];
const qBansOf = sqlite.prepare('SELECT id, scope, reason, until FROM chat_bans WHERE user_id = ? AND lifted_at IS NULL AND (until IS NULL OR until > ?)');
export const bansOf = (userId: number, now: number) => qBansOf.all(userId, now) as { id: number; scope: BanScope; reason: string; until: number | null }[];
export const BAN_SCOPES: readonly BanScope[] = ['voice', 'place', 'chat'];
export const BAN_REASONS: readonly BanReason[] = ['spam', 'abuse', 'scam', 'sexual', 'child', 'underage', 'other', 'auto'];

/**
 * A ban (§7.5): scope voice, place or chat; until a time or until lifted (null); a reason. The author gets a feed line with
 * the appeal code (B + the ban id) unless `quiet` (a Remove sends one combined line). Logged.
 */
export function addBan(userId: number, scope: BanScope, until: number | null, reason: BanReason, byUserId: number | null, now: number, opts: { quiet?: boolean; caseRef?: string | null } = {}): number {
	const id = Number(sqlite.prepare('INSERT INTO chat_bans (user_id, scope, until, reason, by_user_id, at) VALUES (?, ?, ?, ?, ?, ?)').run(userId, scope, until, reason, byUserId, now).lastInsertRowid);
	logAction(byUserId ?? 0, 'ban', userId, opts.caseRef ?? banCode(id), `${scope} ${until === null ? 'until lifted' : `until ${new Date(until).toISOString()}`} (${reason})`, now);
	if (!opts.quiet) feed(userId, [`${banLine(scope, until)} ${fillText(APPEAL, { code: banCode(id) })}`]);
	return id;
}
export function liftBan(banId: number, byUserId: number, now: number): boolean {
	const r = sqlite.prepare('SELECT user_id AS userId FROM chat_bans WHERE id = ? AND lifted_at IS NULL').get(banId) as { userId: number } | undefined;
	if (!r) return false;
	sqlite.prepare('UPDATE chat_bans SET lifted_at = ? WHERE id = ?').run(now, banId);
	logAction(byUserId, 'unban', r.userId, banCode(banId), null, now);
	return true;
}
/** a ban by its appeal code (B12) */
export function banByCode(code: string): (BanView & { liftedAt: number | null }) | null {
	const m = /^B(\d{1,12})$/i.exec(String(code ?? '').trim());
	if (!m) return null;
	return (
		(sqlite
			.prepare(
				`SELECT b.id AS id, b.user_id AS userId, coalesce(p.handle, u.handle) AS handle, b.scope AS scope, b.reason AS reason, b.until AS until, ub.handle AS by, b.at AS at, b.lifted_at AS liftedAt
				 FROM chat_bans b LEFT JOIN users u ON u.id = b.user_id LEFT JOIN players p ON p.user_id = b.user_id LEFT JOIN users ub ON ub.id = b.by_user_id WHERE b.id = ?`
			)
			.get(Number(m[1])) as (BanView & { liftedAt: number | null }) | undefined) ?? null
	);
}

/**
 * The automatic pause (§7.7): a `voice` ban for 24 hours (by nobody, reason `auto`), a feed line (typing still works) and a
 * push. Not twice: an account already under an automatic pause is left as it is.
 */
export function applyAutoPause(authorUserId: number, now: number): number | null {
	const has = sqlite.prepare("SELECT 1 FROM chat_bans WHERE user_id = ? AND scope = 'voice' AND reason = 'auto' AND lifted_at IS NULL AND (until IS NULL OR until > ?) LIMIT 1").get(authorUserId, now);
	if (has) return null;
	const until = now + placeStore().caps.autoPauseMs;
	const id = addBan(authorUserId, 'voice', until, 'auto', null, now, { quiet: true });
	feed(authorUserId, [`${MOD_TEXT.autoPause} ${fillText(APPEAL, { code: banCode(id) })}`]);
	pushOwner(CASE_TEXT.push);
	return id;
}

// ---------------------------------------------------------------- decisions on a case (§7.5)

/** the reason most reports gave, for the author's line */
function topReason(reasonsJson: string): ReportReason {
	let best: ReportReason = 'other';
	let n = 0;
	try {
		for (const [k, v] of Object.entries(JSON.parse(reasonsJson) as Record<string, number>)) if (isReason(k) && v > n) [best, n] = [k, v];
	} catch {
		// a bad row: 'other'
	}
	return best;
}

/**
 * Remove (§7.5): the live message, if it still exists, loses its words and its file now (zero-filled, state 2); the case
 * closes `removed` (the held copy goes unless a legal hold runs); optionally a ban. The author's line names the reason,
 * the ban if any, and the appeal code; reporters get their outcome line.
 */
export function removeCase(caseId: string, adminUserId: number, now: number, opts: { reason?: ReportReason; ban?: { scope: BanScope; days: number | null; reason: BanReason } } = {}): boolean {
	const store = placeStore();
	const c = getCase(store, caseId);
	if (!c || c.outcome !== null) return false;
	if (c.messageId !== null) dropIn(store, [c.messageId], STATE.removed as 2, now);
	closeCase(store, caseId, 'removed', adminUserId, now, modHooks());
	logAction(adminUserId, 'remove', c.authorUserId, caseId, null, now);
	bump('vn:remove', now);
	const lines = [fillText(CASE_TEXT.authorRemoved, { reason: REASON_WORDS[opts.reason ?? topReason(c.reasons)] })];
	if (opts.ban) {
		const until = opts.ban.days === null ? null : now + opts.ban.days * DAY;
		addBan(c.authorUserId, opts.ban.scope, until, opts.ban.reason, adminUserId, now, { quiet: true, caseRef: caseId });
		lines.push(banLine(opts.ban.scope, until));
	}
	lines.push(fillText(APPEAL, { code: caseCode(caseId) }));
	feed(c.authorUserId, [lines.join(' ')]);
	return true;
}
/** Keep (§7.5): a hidden live message is shown again; the case closes `kept` (the held copy goes unless a legal hold runs) */
export function keepCase(caseId: string, adminUserId: number, now: number): boolean {
	const store = placeStore();
	const c = getCase(store, caseId);
	if (!c || c.outcome !== null) return false;
	if (c.messageId !== null) unhide(store, c.messageId, now);
	closeCase(store, caseId, 'kept', adminUserId, now, modHooks());
	logAction(adminUserId, 'keep', c.authorUserId, caseId, null, now);
	return true;
}

/**
 * Treat as under 18 (§7.5): a `chat` ban until lifted with reason `underage` (fails every place-chat age check and leaves
 * the account out of "here" lists); voice notes off; every live place-chat message and note from the account deleted now;
 * the held copies of its own notes deleted, those cases closed `removed` (unless a legal hold applies).
 */
export function treatUnderage(userId: number, adminUserId: number, now: number): { banId: number; dropped: number; closed: number } {
	const store = placeStore();
	const banId = addBan(userId, 'chat', null, 'underage', adminUserId, now, { quiet: true });
	sqlite.prepare('UPDATE users SET voice_on = 0 WHERE id = ?').run(userId);
	const ids = (st(store, 'SELECT id FROM pc_messages WHERE user_id = ? AND state IN (0, 1)').all(userId) as { id: number }[]).map((r) => r.id);
	const dropped = dropIn(store, ids, STATE.removed as 2, now);
	const closed = closeAuthorCases(store, userId, adminUserId, now, modHooks());
	logAction(adminUserId, 'underage', userId, banCode(banId), `${dropped} messages deleted, ${closed} cases closed`, now);
	feed(userId, [`${banLine('chat', null)} ${fillText(APPEAL, { code: banCode(banId) })}`]);
	return { banId, dropped, closed };
}

/** a legal hold to a date (at most 365 days, §7.5) with a required note; logged */
export function legalHold(caseId: string, adminUserId: number, until: number, note: string, now: number): boolean {
	const store = placeStore();
	const c = getCase(store, caseId);
	if (!c || !note.trim()) return false;
	setLegalHold(store, caseId, until, note.trim().slice(0, 300), now);
	logAction(adminUserId, 'legal', c.authorUserId, caseId, note.trim(), now);
	return true;
}
export function releaseLegal(caseId: string, adminUserId: number, now: number): boolean {
	const store = placeStore();
	const c = getCase(store, caseId);
	if (!c || c.legalUntil === null) return false;
	setLegalHold(store, caseId, null, null, now);
	logAction(adminUserId, 'unlegal', c.authorUserId, caseId, null, now);
	return true;
}

/**
 * Preserve for a legal request (§7.5): a law-enforcement reference, a handle and a window (at most the last 24 hours)
 * open legal-hold cases, urgent, with held copies, on that account's live messages in the window. Logged with the reference.
 */
export async function preserve(handle: string, reference: string, windowMs: number, until: number, adminUserId: number, now: number): Promise<{ account: AccountLite; cases: string[] } | null> {
	const a = accountByHandle(handle);
	if (!a || !reference.trim()) return null;
	const store = placeStore();
	const ids = await preserveMessages(store, a.id, windowMs, until, `Preserved for ${reference.trim().slice(0, 120)}`, now, modHooks());
	logAction(adminUserId, 'preserve', a.id, ids[0] ?? null, `ref ${reference.trim().slice(0, 120)}; ${ids.length} messages; window ${Math.round(windowMs / 60_000)} min`, now);
	return { account: a, cases: ids };
}

/** "Handed over and deleted": the owner's record that an export went to the police and the copy was deleted (§7.5) */
export function handedOver(caseId: string, reference: string, adminUserId: number, now: number): boolean {
	const c = getCase(placeStore(), caseId);
	if (!c) return false;
	logAction(adminUserId, 'handed', c.authorUserId, caseId, reference.trim().slice(0, 120) || null, now);
	return true;
}

/**
 * Erase by handle (§6.5): every live place-chat message and note the account sent deleted now (as `forget`); its reports
 * deleted and its open cases as reporter closed where no one else reported; cases where it is the author keep their held
 * copy only while open. Logged. Answer the request within one month (UK GDPR, NDPA s.34).
 */
export function eraseAccount(handle: string, adminUserId: number, now: number): { account: AccountLite; dropped: number; reports: number } | null {
	const a = accountByHandle(handle);
	if (!a) return null;
	const store = placeStore();
	const ids = (st(store, 'SELECT id FROM pc_messages WHERE user_id = ? AND state IN (0, 1)').all(a.id) as { id: number }[]).map((r) => r.id);
	const dropped = dropIn(store, ids, STATE.unsent as 3, now);
	const reports = eraseReporter(store, a.id, now, modHooks());
	logAction(adminUserId, 'erase', a.id, null, `${dropped} messages, ${reports} reports`, now);
	return { account: a, dropped, reports };
}

/** "Appeal answered": the email for a code was answered, and how (kept or reversed), so the log shows it (§7.6) */
export function appealAnswered(code: string, how: 'kept' | 'reversed', adminUserId: number, now: number): boolean {
	const c = String(code ?? '').trim().toUpperCase();
	if (!c) return false;
	logAction(adminUserId, 'appeal', null, c.slice(0, 22), how, now);
	return true;
}

// ---------------------------------------------------------------- rooms (japa.db place_rooms)

export interface RoomRow {
	channel: string;
	voice: 'on' | 'off';
	text: 'on' | 'readonly';
	note: string | null;
	changedBy: string | null;
	changedAt: number;
}
export const switchedRooms = (): RoomRow[] =>
	sqlite.prepare('SELECT r.channel AS channel, r.voice AS voice, r.text AS text, r.note AS note, u.handle AS changedBy, r.changed_at AS changedAt FROM place_rooms r LEFT JOIN users u ON u.id = r.changed_by ORDER BY r.changed_at DESC').all() as RoomRow[];
/**
 * A room's switches (§7.5): voice off or on, text read-only or on, with a note. A row exists only while a room is switched:
 * back to both on, the row goes (a row is a record that a place was talked about, in the backups).
 */
export function setRoom(channel: string, voice: 'on' | 'off', text: 'on' | 'readonly', note: string, adminUserId: number, now: number): void {
	if (voice === 'on' && text === 'on') sqlite.prepare('DELETE FROM place_rooms WHERE channel = ?').run(channel);
	else
		sqlite
			.prepare('INSERT INTO place_rooms (channel, voice, text, note, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (channel) DO UPDATE SET voice = excluded.voice, text = excluded.text, note = excluded.note, changed_by = excluded.changed_by, changed_at = excluded.changed_at')
			.run(channel, voice, text, note.trim().slice(0, 300) || null, adminUserId, now);
	logAction(adminUserId, 'room', null, null, `${channel}: voice ${voice}, text ${text}`, now);
}

// ---------------------------------------------------------------- the password unlock (§7.5), memory only

const unlocks = new Map<string, number>();
const sessionKey = (sessionId: string) => createHash('sha256').update(`placechat-unlock:${sessionId}`).digest('base64url');
/** playing a held copy, Export and Preserve need the password again: unlocked for 30 minutes for this session */
export function unlockSession(sessionId: string, now: number): void {
	for (const [k, until] of unlocks) if (until <= now) unlocks.delete(k);
	unlocks.set(sessionKey(sessionId), now + placeStore().caps.adminUnlockMs);
}
export function sessionUnlocked(sessionId: string | null, now: number): number | null {
	if (!sessionId) return null;
	const until = unlocks.get(sessionKey(sessionId));
	return until && until > now ? until : null;
}
export function lockSession(sessionId: string | null): void {
	if (sessionId) unlocks.delete(sessionKey(sessionId));
}

// ---------------------------------------------------------------- the owner's absence (§7.6), from the sweep's hourly step

let nudgedAt = 0;
/** the sweep's hourly moderation checks: the daily nudge and the fail-safe (index.ts calls this; errors are logged) */
export function moderationHourly(now: number): void {
	void hourly(now).catch((e: unknown) => console.warn(`[placechat] moderation checks failed: ${(e as Error).message}`));
}
async function hourly(now: number): Promise<void> {
	const store = placeStore();
	// a daily nudge, no content, once any open case is over 24 hours old
	const waiting = nudgeDue(store, now);
	if (waiting && now - nudgedAt >= DAY) {
		nudgedAt = now;
		pushOwner(fillText(MOD_TEXT.nudge, { n: waiting }));
	}
	// the fail-safe: an urgent case waiting 48 hours, or more than 20 open cases over 7 days old, drops voice to `listen`
	const due = failSafeDue(store, now);
	if (!due) return;
	const gates = await import('./gates.ts');
	if (gates.voiceSwitch() !== 'on') return;
	gates.setSwitch('voice', 'listen', null, now);
	logAction(0, 'failsafe', null, null, due === 'urgent' ? 'an urgent report waited 48 hours' : 'more than 20 reports over 7 days old', now);
	pushOwner(MOD_TEXT.failSafe);
}
