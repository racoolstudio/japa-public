/**
 * Report cases and held copies (docs/PLACE-CHAT-SPEC.md §7.2-§7.4, §7.7, §6.2 step 3, §6.5). PURE LAYER (§5.7): every
 * function takes the store (or `{ dir, now }`) and the callbacks it needs; no $app, no japa.db, no players.ts, chat.ts or
 * push.ts. The wired side (mod.ts, the report route) gathers what japa.db knows (a reporter's weight, bans) and applies
 * what this file decides (an automatic pause is a japa.db ban).
 * OWNED BY M. The tables are in store.ts (STORE_SQL: pc_cases, pc_reports); held files go in data/placechat/held/<32 hex>.
 *
 * A case is opened by the first report on a message (or by a legal preservation) and records the account (`user_id`),
 * never a player id. A voice note's held copy is the live note decrypted and sealed again with a fresh random key
 * (`hold_key`, in place.db, never backed up), so it outlives the note's hourly key. Copies go only at their hold's end or a
 * decision, zero-filled before the unlink; nothing is ever evicted to make room (§7.2 step 3).
 */
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { REPORT_REASONS, type ReportReason, type VoiceFormat } from '../../sim/placeChat.ts';
import { heldPath, newFileName, openVoiceRow, seal, shred, unseal, writeFileAtomic } from './audio.ts';
import { getMessage, getVoiceByMessage, openStore, st, STATE, type MessageRow, type PlaceHooks, type PlaceStore } from './store.ts';

const DAY = 86_400_000;
const BATCH = 500;

// ---------------------------------------------------------------- words (feed lines carry no place, no words, no names)

export const APPEAL = 'Think we got this wrong? Email support@japa.example with code {code}.';
export const CASE_TEXT = {
	reporterRemoved: 'We looked at something you reported. It broke the rules and we removed it.',
	reporterKept: `We looked at something you reported. It didn't break the rules, so we left it. ${APPEAL}`,
	reporterExpired: 'Your report ran out before a moderator could look at it. Sorry. Report again if it happens again.',
	authorRemoved: 'A moderator removed one of your place-chat messages ({reason}).',
	push: 'Place chat: a report needs a look.'
} as const;
/** a report reason in the words of a feed line: "A moderator removed one of your place-chat messages (a scam)." */
export const REASON_WORDS: Record<ReportReason, string> = {
	child: "a child's safety",
	selfharm: 'self-harm',
	sexual: 'sexual content',
	abuse: 'bullying, threats or hate',
	scam: 'a scam',
	spam: 'spam',
	underage: 'under 18',
	other: 'against the rules'
};
export const fillText = (line: string, fill: Record<string, string | number>) => line.replace(/\{(\w+)\}/g, (_m, k: string) => (fill[k] === undefined ? '' : String(fill[k])));
export const isReason = (r: unknown): r is ReportReason => typeof r === 'string' && (REPORT_REASONS as readonly string[]).includes(r);

// ---------------------------------------------------------------- ids and codes

/** 31 characters, no B (ban codes are "B" + the ban id), no 0/O/1/I: easy to read out of an email */
const CODE_ABC = 'ACDEFGHJKLMNPQRSTUVWXYZ23456789';
/** a case id: 22 random characters (about 109 bits); its first 8 are the code a player quotes in an appeal (§7.6) */
export function newCaseId(): string {
	let out = '';
	while (out.length < 22) {
		for (const b of randomBytes(32)) {
			// rejection sampling: 248 = 8 × 31, so every character is equally likely
			if (b < 248 && out.length < 22) out += CODE_ABC[b % 31];
		}
	}
	return out;
}
export const caseCode = (caseId: string) => caseId.slice(0, 8);
/** a typed code, cleaned: upper case, no spaces or dashes; null when it cannot be a case code */
export function cleanCode(raw: unknown): string | null {
	const c = String(raw ?? '').toUpperCase().replace(/[\s-]/g, '');
	return /^[ACDEFGHJKLMNPQRSTUVWXYZ2-9]{8}$/.test(c) ? c : null;
}

// ---------------------------------------------------------------- rows

export interface CaseRow {
	id: string;
	messageId: number | null;
	channel: string | null;
	kind: 'text' | 'voice';
	authorUserId: number;
	authorHandle: string;
	openerUserId: number | null;
	body: string | null;
	context: string | null;
	sentAt: number;
	openedAt: number;
	reasons: string;
	reporters: number;
	weighted: number;
	urgent: number;
	hid: 'weighted' | 'solo' | null;
	holdFile: string | null;
	holdFormat: VoiceFormat | null;
	holdBytes: number | null;
	holdDurationMs: number | null;
	holdNote: string | null;
	holdUntil: number | null;
	legalUntil: number | null;
	legalNote: string | null;
	outcome: 'removed' | 'kept' | 'expired' | null;
	closedAt: number | null;
	closedBy: number | null;
	forgetAt: number | null;
}
const CASE_COLS =
	'c.id AS id, c.message_id AS messageId, c.channel AS channel, c.kind AS kind, c.author_user_id AS authorUserId, c.author_handle AS authorHandle, c.opener_user_id AS openerUserId, c.body AS body, c.context AS context, c.sent_at AS sentAt, c.opened_at AS openedAt, c.reasons AS reasons, c.reporters AS reporters, c.weighted AS weighted, c.urgent AS urgent, c.hid AS hid, c.hold_file AS holdFile, c.hold_format AS holdFormat, c.hold_bytes AS holdBytes, c.hold_duration_ms AS holdDurationMs, c.hold_note AS holdNote, c.hold_until AS holdUntil, c.legal_until AS legalUntil, c.legal_note AS legalNote, c.outcome AS outcome, c.closed_at AS closedAt, c.closed_by AS closedBy, c.forget_at AS forgetAt';

export function getCase(store: PlaceStore, caseId: string): CaseRow | null {
	if (typeof caseId !== 'string' || !/^[A-Z0-9]{22}$/.test(caseId)) return null;
	return (st(store, `SELECT ${CASE_COLS} FROM pc_cases c WHERE c.id = ?`).get(caseId) as CaseRow | undefined) ?? null;
}
/** the case an appeal code points at (the newest, should two ever share a prefix) */
export function caseByCode(store: PlaceStore, code: string): CaseRow | null {
	const c = cleanCode(code);
	if (!c) return null;
	return (st(store, `SELECT ${CASE_COLS} FROM pc_cases c WHERE c.id >= ? AND c.id < ? ORDER BY c.opened_at DESC LIMIT 1`).get(c, `${c}~`) as CaseRow | undefined) ?? null;
}
/** open cases, urgent first, then oldest (§7.5 queue) */
export function openCases(store: PlaceStore, limit = 200): CaseRow[] {
	return st(store, `SELECT ${CASE_COLS} FROM pc_cases c WHERE c.outcome IS NULL ORDER BY c.urgent DESC, c.opened_at ASC LIMIT ?`).all(Math.max(1, Math.min(1000, limit))) as CaseRow[];
}
/** recently closed cases (for the page's "Done" list and appeals), newest first */
export function closedCases(store: PlaceStore, limit = 50): CaseRow[] {
	return st(store, `SELECT ${CASE_COLS} FROM pc_cases c WHERE c.outcome IS NOT NULL ORDER BY c.closed_at DESC LIMIT ?`).all(Math.max(1, Math.min(500, limit))) as CaseRow[];
}
export const openCount = (store: PlaceStore): number => (st(store, 'SELECT count(*) AS n FROM pc_cases WHERE outcome IS NULL').get() as { n: number }).n;

export interface ReportRow {
	reporterUserId: number;
	reason: ReportReason;
	weight: number;
	solo: number;
	at: number;
}
export function reportsOf(store: PlaceStore, caseId: string): ReportRow[] {
	return st(store, 'SELECT reporter_user_id AS reporterUserId, reason, weight, solo, at FROM pc_reports WHERE case_id = ? ORDER BY at').all(caseId) as ReportRow[];
}
/** message ids this account reported (the thread and the audio GET leave them out for the reporter, §2.5, §5.5) */
export function reportedIds(store: PlaceStore, userId: number): Set<number> {
	const rows = st(store, 'SELECT DISTINCT c.message_id AS id FROM pc_reports r JOIN pc_cases c ON c.id = r.case_id WHERE r.reporter_user_id = ? AND c.message_id IS NOT NULL').all(userId) as { id: number }[];
	return new Set(rows.map((r) => r.id));
}
export function hasReported(store: PlaceStore, userId: number, messageId: number): boolean {
	return !!st(store, 'SELECT 1 FROM pc_reports r JOIN pc_cases c ON c.id = r.case_id WHERE r.reporter_user_id = ? AND c.message_id = ? LIMIT 1').get(userId, messageId);
}
/** an author's earlier upheld cases (removed), for the queue */
export const upheldCount = (store: PlaceStore, authorUserId: number): number =>
	(st(store, "SELECT count(*) AS n FROM pc_cases WHERE author_user_id = ? AND outcome = 'removed'").get(authorUserId) as { n: number }).n;
/**
 * §7.3: a reporter whose last five closed reports were mostly rejected (three or more `kept`) does not count toward hiding
 * until that changes. Reports that ran out (`expired`) are neither.
 */
export function reporterRejected(store: PlaceStore, userId: number): boolean {
	const rows = st(store, 'SELECT c.outcome AS outcome FROM pc_reports r JOIN pc_cases c ON c.id = r.case_id WHERE r.reporter_user_id = ? AND c.outcome IS NOT NULL ORDER BY c.closed_at DESC LIMIT 5').all(userId) as { outcome: string }[];
	return rows.filter((r) => r.outcome === 'kept').length >= 3;
}

// ---------------------------------------------------------------- the context snapshot (§7.2 step 3)

export interface ContextLine {
	id: number;
	handle: string;
	at: number;
	kind: 'text' | 'voice';
	/** the text, or the caption ('' none) */
	text: string;
	/** a voice note's length (the audio itself is never in the context) */
	durationMs?: number;
	/** the reported message itself */
	reported?: true;
}
/** up to 10 messages before and 10 after the reported one in its room: text as written, voice as its length and caption */
export function contextOf(store: PlaceStore, m: MessageRow, now: number): ContextLine[] {
	const cols = 'm.id AS id, m.handle AS handle, m.at AS at, m.kind AS kind, m.body AS text, v.duration_ms AS durationMs';
	const from = 'FROM pc_messages m LEFT JOIN pc_voice v ON v.message_id = m.id WHERE m.channel = ? AND m.state IN (0, 1) AND m.expires_at > ?';
	const before = (st(store, `SELECT ${cols} ${from} AND m.id < ? ORDER BY m.id DESC LIMIT 10`).all(m.channel, now, m.id) as ContextLine[]).reverse();
	const after = st(store, `SELECT ${cols} ${from} AND m.id > ? ORDER BY m.id ASC LIMIT 10`).all(m.channel, now, m.id) as ContextLine[];
	const self = st(store, `SELECT ${cols} FROM pc_messages m LEFT JOIN pc_voice v ON v.message_id = m.id WHERE m.id = ?`).get(m.id) as ContextLine | undefined;
	const clean = (l: ContextLine): ContextLine => {
		const out: ContextLine = { id: l.id, handle: l.handle, at: l.at, kind: l.kind, text: l.text ?? '' };
		if (l.kind === 'voice' && typeof l.durationMs === 'number') out.durationMs = l.durationMs;
		return out;
	};
	return [...before.map(clean), ...(self ? [{ ...clean(self), reported: true as const }] : []), ...after.map(clean)];
}
/** "voice note 0:23" */
export const voiceLength = (ms: number) => {
	const s = Math.max(0, Math.round(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------------------------------------------------------------- held copies

const heldBytesNow = (store: PlaceStore): number => (st(store, 'SELECT coalesce(sum(hold_bytes), 0) AS n FROM pc_cases WHERE hold_file IS NOT NULL').get() as { n: number }).n;
const openerHeld = (store: PlaceStore, opener: number): number =>
	(st(store, 'SELECT coalesce(sum(hold_bytes), 0) AS n FROM pc_cases WHERE opener_user_id = ? AND outcome IS NULL AND hold_file IS NOT NULL').get(opener) as { n: number }).n;
const establishedReporters = (store: PlaceStore, caseId: string): number =>
	(st(store, 'SELECT count(*) AS n FROM pc_reports WHERE case_id = ? AND weight = 1').get(caseId) as { n: number }).n;

/**
 * May this case keep a copy of `bytes` more (§7.2 step 3)? Below 75 % of the held store every case may, except that one
 * opener's open cases hold at most 16 MiB between them; from 75 % only urgent cases (child, self-harm, a legal
 * preservation) or cases with 2 or more established reporters; never past the store's size.
 */
export function copyAllowed(store: PlaceStore, c: Pick<CaseRow, 'id' | 'urgent' | 'openerUserId' | 'legalUntil'>, bytes: number, now: number): 'ok' | 'store full' | 'opener limit' {
	const held = heldBytesNow(store);
	const max = store.caps.heldBytesMax;
	if (held + bytes > max) return 'store full';
	const urgent = !!c.urgent || (c.legalUntil ?? 0) > now;
	if (held + bytes > max * store.caps.heldSoftShare) return urgent || establishedReporters(store, c.id) >= 2 ? 'ok' : 'store full';
	if (!urgent && c.openerUserId !== null && openerHeld(store, c.openerUserId) + bytes > store.caps.heldPerOpener) return 'opener limit';
	return 'ok';
}

/**
 * Makes the held copy of a case's live voice note, if it has none and the store rules allow (§7.2 step 3): the live note
 * decrypted, sealed again with a fresh random key, written to held/<new random file>. Safe against two reports at once:
 * the row is only filled if it still has no copy (else the new file is shredded). Pushes the owner when the store passes
 * 75 %. Returns what happened.
 */
export async function ensureHeldCopy(store: PlaceStore, caseId: string, now: number, hooks: PlaceHooks = {}): Promise<'kept' | 'had' | 'none' | 'store full' | 'opener limit'> {
	const c = getCase(store, caseId);
	if (!c || c.kind !== 'voice' || c.messageId === null) return 'none';
	if (c.holdFile) return 'had';
	if (c.outcome !== null && !((c.legalUntil ?? 0) > now)) return 'none';
	const m = getMessage(store, c.messageId);
	const v = m ? getVoiceByMessage(store, m.id) : null;
	if (!m || !v || m.expiresAt <= now || (m.state !== STATE.shown && m.state !== STATE.hidden)) return 'none';
	const allowed = copyAllowed(store, c, v.bytes, now);
	if (allowed !== 'ok') {
		const changed = st(store, 'UPDATE pc_cases SET hold_note = ? WHERE id = ? AND hold_file IS NULL AND (hold_note IS NULL OR hold_note != ?)').run(allowed, caseId, allowed).changes;
		if (changed) hooks.pushAdmins?.(CASE_TEXT.push);
		return allowed;
	}
	const opened = await openVoiceRow(store, v, m);
	if (!opened) return 'none';
	const key = randomBytes(32);
	const file = newFileName();
	const path = heldPath(store.dir, file);
	let sealed: { ct: Buffer; iv: Buffer; tag: Buffer };
	try {
		sealed = seal(opened.plain, key);
	} finally {
		opened.plain.fill(0);
	}
	const before = heldBytesNow(store);
	try {
		writeFileAtomic(path, sealed.ct);
		const changed = st(store, 'UPDATE pc_cases SET hold_file = ?, hold_format = ?, hold_bytes = ?, hold_duration_ms = ?, hold_key = ?, hold_iv = ?, hold_tag = ?, hold_note = NULL WHERE id = ? AND hold_file IS NULL').run(
			file,
			v.format,
			sealed.ct.length,
			v.durationMs,
			key,
			sealed.iv,
			sealed.tag,
			caseId
		).changes;
		if (!changed) {
			shred(path);
			return 'had';
		}
	} catch (e) {
		shred(path);
		throw e;
	} finally {
		key.fill(0);
	}
	store.heldBytes = before + sealed.ct.length;
	const soft = store.caps.heldBytesMax * store.caps.heldSoftShare;
	if (before < soft && store.heldBytes >= soft) hooks.pushAdmins?.(CASE_TEXT.push);
	return 'kept';
}

/** a case's held copy, decrypted for the admin's player or an export; null when there is none or it fails its tag */
export async function openHeld(store: PlaceStore, caseId: string): Promise<{ plain: Buffer; format: VoiceFormat; durationMs: number } | null> {
	const r = st(store, 'SELECT hold_file AS file, hold_format AS format, hold_duration_ms AS durationMs, hold_key AS key, hold_iv AS iv, hold_tag AS tag FROM pc_cases WHERE id = ?').get(caseId) as
		| { file: string | null; format: VoiceFormat | null; durationMs: number | null; key: Buffer | null; iv: Buffer | null; tag: Buffer | null }
		| undefined;
	if (!r?.file || !r.key || !r.iv || !r.tag || !r.format) return null;
	let ct: Buffer;
	try {
		ct = await readFile(heldPath(store.dir, r.file));
	} catch {
		return null;
	}
	const plain = unseal(ct, r.key, r.iv, r.tag);
	r.key.fill(0);
	if (!plain) {
		console.warn('[placechat] a held copy failed its tag check');
		return null;
	}
	return { plain, format: r.format, durationMs: r.durationMs ?? 0 };
}

/** deletes a case's held copy now: the file zero-filled, then unlinked; every hold_* column nulled (§6.2 step 3) */
export function dropHeld(store: PlaceStore, caseId: string): boolean {
	const r = st(store, 'SELECT hold_file AS file, hold_bytes AS bytes FROM pc_cases WHERE id = ?').get(caseId) as { file: string | null; bytes: number | null } | undefined;
	if (!r?.file) return false;
	st(store, 'UPDATE pc_cases SET hold_file = NULL, hold_format = NULL, hold_bytes = NULL, hold_duration_ms = NULL, hold_key = NULL, hold_iv = NULL, hold_tag = NULL WHERE id = ?').run(caseId);
	shred(heldPath(store.dir, r.file));
	store.heldBytes = Math.max(0, store.heldBytes - (r.bytes ?? 0));
	return true;
}

// ---------------------------------------------------------------- reporting (§7.2-§7.4, §7.7)

export interface ReportIn {
	/** the reported message: the caller checked it exists, is in the reported room, is live and is not the reporter's */
	message: MessageRow;
	reporterUserId: number;
	reason: ReportReason;
	/** 1: an established reporter (§7.3; the wired side checks email, age and bans, and calls reporterRejected) */
	weight: 0 | 1;
	/** HMAC(boot key, the reporter's network): 16 bytes, no address (§7.2 step 4) */
	net: Buffer;
}
export interface ReportOut {
	caseId: string;
	/** this reporter had already reported this message: nothing changed (§7.2 step 2) */
	repeat: boolean;
	/** this report opened the case */
	opened: boolean;
	/** the case became urgent with this report */
	urgentNow: boolean;
	/** hidden for everyone by this report */
	hid: 'weighted' | 'solo' | null;
	/** a `child` report from an established reporter that was past a solo-hide limit (it still opened an urgent case) */
	soloLimited: boolean;
	/** the author's messages reached the automatic pause (§7.7): the wired side bans voice for 24 h */
	pause: boolean;
	/** a voice note's held copy */
	copy: 'kept' | 'had' | 'none' | 'store full' | 'opener limit' | 'text';
}

/**
 * A report (§7.2): opens or joins the message's case, adds the report with its weight and network, hides the message for
 * everyone when 3 established reporters agree (or one established `child` report within its limits), keeps a held copy of
 * a voice note, and says whether the author reached the automatic pause. The message disappears for the reporter at once
 * through reportedIds (thread and audio GET). Pushes the owner (no content) on an urgent case and an automatic hide.
 */
export async function addReport(ctx: { dir: string; now: number }, r: ReportIn, hooks: PlaceHooks = {}): Promise<ReportOut> {
	const store = openStore({ dir: ctx.dir });
	const now = ctx.now;
	const m = r.message;
	const caps = store.caps;
	const out: ReportOut = { caseId: '', repeat: false, opened: false, urgentNow: false, hid: null, soloLimited: false, pause: false, copy: m.kind === 'text' ? 'text' : 'none' };
	const prior = st(store, 'SELECT c.id AS id FROM pc_reports r JOIN pc_cases c ON c.id = r.case_id WHERE c.message_id = ? AND r.reporter_user_id = ? LIMIT 1').get(m.id, r.reporterUserId) as { id: string } | undefined;
	if (prior) return { ...out, caseId: prior.id, repeat: true };
	const counts = r.reason !== 'selfharm' ? 1 : 0;
	const urgentReason = r.reason === 'child' || r.reason === 'selfharm';
	store.db.transaction(() => {
		let c = st(store, `SELECT ${CASE_COLS} FROM pc_cases c WHERE c.message_id = ? AND c.outcome IS NULL ORDER BY c.opened_at DESC LIMIT 1`).get(m.id) as CaseRow | undefined;
		if (!c) {
			const id = newCaseId();
			const hold = now + (r.reason === 'child' ? caps.holdUrgentDays : caps.holdDays) * DAY;
			st(
				store,
				`INSERT INTO pc_cases (id, message_id, channel, kind, author_user_id, author_handle, opener_user_id, body, context, sent_at, opened_at, reasons, reporters, weighted, urgent, hold_until)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 0, 0, 0, ?)`
			).run(id, m.id, m.channel, m.kind, m.userId, m.handle, r.reporterUserId, m.body, JSON.stringify(contextOf(store, m, now)), m.at, now, hold);
			c = getCase(store, id)!;
			out.opened = true;
		}
		out.caseId = c.id;
		const reasons = safeCounts(c.reasons);
		reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
		const weighted = c.weighted + (r.weight && counts ? 1 : 0);
		const urgent = c.urgent || (urgentReason ? 1 : 0);
		out.urgentNow = !c.urgent && !!urgent;
		// a `child` report keeps the copy 30 days from the case's opening (self-harm is urgent for the owner, not longer kept)
		const holdUntil = r.reason === 'child' ? Math.max(c.holdUntil ?? 0, c.openedAt + caps.holdUrgentDays * DAY) : c.holdUntil;
		let solo = 0;
		let hid: CaseRow['hid'] = c.hid;
		const live = getMessage(store, m.id);
		const shown = live?.state === STATE.shown && live.expiresAt > now;
		if (weighted >= caps.hideAt && (shown || hid === 'solo')) hid = 'weighted';
		else if (shown && r.reason === 'child' && r.weight === 1) {
			// one established reporter's "A child may be at risk" hides at once, within limits (§7.4): at most 2 such hides a
			// day across all authors, and 1 per author per 24 hours, from the same reporter
			const today = (st(store, 'SELECT count(*) AS n FROM pc_reports WHERE reporter_user_id = ? AND solo = 1 AND at > ?').get(r.reporterUserId, now - DAY) as { n: number }).n;
			const sameAuthor = (
				st(store, 'SELECT count(*) AS n FROM pc_reports r JOIN pc_cases c ON c.id = r.case_id WHERE r.reporter_user_id = ? AND r.solo = 1 AND c.author_user_id = ? AND r.at > ?').get(
					r.reporterUserId,
					m.userId,
					now - caps.soloChildPerAuthorMs
				) as { n: number }
			).n;
			if (today < caps.soloChildPerDay && sameAuthor < 1) {
				solo = 1;
				hid = 'solo';
			} else out.soloLimited = true;
		}
		st(store, 'INSERT INTO pc_reports (case_id, reporter_user_id, reason, weight, solo, net, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(c.id, r.reporterUserId, r.reason, r.weight, solo, r.net, now);
		st(store, 'UPDATE pc_cases SET reasons = ?, reporters = reporters + 1, weighted = ?, urgent = ?, hold_until = ?, hid = ? WHERE id = ?').run(JSON.stringify(reasons), weighted, urgent, holdUntil, hid, c.id);
		if (hid && hid !== c.hid) {
			if (shown) st(store, 'UPDATE pc_messages SET state = ?, changed_at = ? WHERE id = ? AND state = ?').run(STATE.hidden, now, m.id, STATE.shown);
			out.hid = hid;
		}
	})();
	if (out.hid === 'weighted') out.pause = pauseDue(store, m.userId, now);
	if (out.urgentNow || out.hid) hooks.pushAdmins?.(CASE_TEXT.push);
	if (m.kind === 'voice') out.copy = await ensureHeldCopy(store, out.caseId, now, hooks);
	return out;
}
function safeCounts(json: string | null): Record<string, number> {
	try {
		const o = JSON.parse(json ?? '{}') as unknown;
		return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, number>) : {};
	} catch {
		return {};
	}
}

/**
 * The automatic pause (§7.7): three of the author's messages hidden for everyone through the weighted path (never a solo
 * child hide) within 24 hours, behind reports from at least 4 different established reporters on at least 2 networks. A
 * message counts as hidden at the time of its third weighted report.
 */
export function pauseDue(store: PlaceStore, authorUserId: number, now: number): boolean {
	const caps = store.caps;
	const cases = st(
		store,
		`SELECT c.id AS id, (SELECT r.at FROM pc_reports r WHERE r.case_id = c.id AND r.weight = 1 AND r.reason != 'selfharm' ORDER BY r.at LIMIT 1 OFFSET ?) AS hidAt
		 FROM pc_cases c WHERE c.author_user_id = ? AND c.hid = 'weighted'`
	).all(Math.max(0, caps.hideAt - 1), authorUserId) as { id: string; hidAt: number | null }[];
	const recent = cases.filter((c) => c.hidAt !== null && c.hidAt > now - caps.autoPauseMs);
	if (recent.length < caps.autoPauseHidden) return false;
	const reporters = new Set<number>();
	const nets = new Set<string>();
	for (const c of recent)
		for (const r of st(store, "SELECT reporter_user_id AS u, net FROM pc_reports WHERE case_id = ? AND weight = 1 AND reason != 'selfharm'").all(c.id) as { u: number; net: Buffer }[]) {
			reporters.add(r.u);
			nets.add(Buffer.from(r.net).toString('hex'));
		}
	return reporters.size >= caps.autoPauseReporters && nets.size >= caps.autoPauseNets;
}

// ---------------------------------------------------------------- decisions

/**
 * Closes a case (§7.5, §6.2): outcome, closed_at, closed_by, forget_at = max(closed_at + 180 days, legal_until). Unless a
 * legal hold runs, the held copy goes now (zero-filled) and the snapshot (channel, body, context) is nulled. Each reporter
 * not yet told gets their outcome line (no place, no words, no names). False when it was not open.
 */
export function closeCase(store: PlaceStore, caseId: string, outcome: 'removed' | 'kept' | 'expired', byUserId: number | null, now: number, hooks: PlaceHooks = {}): boolean {
	const c = getCase(store, caseId);
	if (!c || c.outcome !== null) return false;
	const forget = Math.max(now + store.caps.caseKeepDays * DAY, c.legalUntil ?? 0);
	const changed = st(store, 'UPDATE pc_cases SET outcome = ?, closed_at = ?, closed_by = ?, forget_at = ? WHERE id = ? AND outcome IS NULL').run(outcome, now, byUserId, forget, caseId).changes;
	if (!changed) return false;
	if (!((c.legalUntil ?? 0) > now)) {
		dropHeld(store, caseId);
		st(store, 'UPDATE pc_cases SET channel = NULL, body = NULL, context = NULL WHERE id = ?').run(caseId);
	}
	tellReporters(store, caseId, outcome, hooks);
	return true;
}
function tellReporters(store: PlaceStore, caseId: string, outcome: 'removed' | 'kept' | 'expired', hooks: PlaceHooks) {
	const line =
		outcome === 'removed' ? CASE_TEXT.reporterRemoved : outcome === 'kept' ? fillText(CASE_TEXT.reporterKept, { code: caseCode(caseId) }) : CASE_TEXT.reporterExpired;
	const rows = st(store, 'SELECT reporter_user_id AS u FROM pc_reports WHERE case_id = ? AND told = 0').all(caseId) as { u: number }[];
	st(store, 'UPDATE pc_reports SET told = 1 WHERE case_id = ?').run(caseId);
	for (const r of rows) {
		try {
			hooks.feed?.(r.u, [line]);
		} catch {
			// a feed failure never undoes the decision
		}
	}
}
/** a hidden live message shown again (Keep): state 0; false when it is not hidden or no longer live */
export function unhide(store: PlaceStore, messageId: number, now: number): boolean {
	return st(store, 'UPDATE pc_messages SET state = ?, changed_at = ? WHERE id = ? AND state = ? AND expires_at > ?').run(STATE.shown, now, messageId, STATE.hidden, now).changes > 0;
}
/** a legal hold to `until` (at most 365 days from now; §7.5), with its note; or released (until null) */
export function setLegalHold(store: PlaceStore, caseId: string, until: number | null, note: string | null, now: number): boolean {
	const c = getCase(store, caseId);
	if (!c) return false;
	const max = now + store.caps.legalMaxDays * DAY;
	const u = until === null ? null : Math.min(Math.max(until, now + 60_000), max);
	st(store, 'UPDATE pc_cases SET legal_until = ?, legal_note = ? WHERE id = ?').run(u, u === null ? null : note, caseId);
	// a closed case lives until max(closed_at + 180 days, legal_until)
	if (c.outcome !== null && c.closedAt !== null) st(store, 'UPDATE pc_cases SET forget_at = ? WHERE id = ?').run(Math.max(c.closedAt + store.caps.caseKeepDays * DAY, u ?? 0), caseId);
	return true;
}

/**
 * Preserve for a legal request (§7.5): a legal-hold case, urgent, with no opener, on each of the account's live messages
 * sent within the window (at most the last 24 hours), even though nobody reported them; a held copy for each voice note.
 * Returns the case ids (an existing open case on a message gets the hold instead of a second case).
 */
export async function preserveMessages(store: PlaceStore, authorUserId: number, windowMs: number, until: number, note: string, now: number, hooks: PlaceHooks = {}): Promise<string[]> {
	const w = Math.max(60_000, Math.min(store.caps.keepMs, windowMs));
	const rows = st(store, 'SELECT m.id AS id FROM pc_messages m WHERE m.user_id = ? AND m.at >= ? AND m.state IN (0, 1) AND m.expires_at > ? ORDER BY m.id').all(authorUserId, now - w, now) as { id: number }[];
	const ids: string[] = [];
	for (const { id } of rows) {
		const m = getMessage(store, id);
		if (!m) continue;
		let c = st(store, 'SELECT id FROM pc_cases WHERE message_id = ? AND outcome IS NULL LIMIT 1').get(id) as { id: string } | undefined;
		if (!c) {
			const cid = newCaseId();
			st(
				store,
				`INSERT INTO pc_cases (id, message_id, channel, kind, author_user_id, author_handle, opener_user_id, body, context, sent_at, opened_at, reasons, reporters, weighted, urgent, hold_until)
				 VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, '{}', 0, 0, 1, ?)`
			).run(cid, m.id, m.channel, m.kind, m.userId, m.handle, m.body, JSON.stringify(contextOf(store, m, now)), m.at, now, now + store.caps.holdUrgentDays * DAY);
			c = { id: cid };
		} else st(store, 'UPDATE pc_cases SET urgent = 1 WHERE id = ?').run(c.id);
		setLegalHold(store, c.id, until, note, now);
		if (m.kind === 'voice') await ensureHeldCopy(store, c.id, now, hooks);
		ids.push(c.id);
	}
	return ids;
}

/**
 * Treat as under 18 (§7.5): the account's open cases as author close `removed`, and their held copies go (a child's voice
 * should not be kept). A case under a legal hold stays open with its copy. Returns how many closed.
 */
export function closeAuthorCases(store: PlaceStore, authorUserId: number, byUserId: number, now: number, hooks: PlaceHooks = {}): number {
	const rows = st(store, 'SELECT id FROM pc_cases WHERE author_user_id = ? AND outcome IS NULL AND (legal_until IS NULL OR legal_until <= ?)').all(authorUserId, now) as { id: string }[];
	let n = 0;
	for (const r of rows) if (closeCase(store, r.id, 'removed', byUserId, now, hooks)) n++;
	return n;
}

/**
 * Erasure as a reporter (§6.5): the account's reports are deleted and it is no longer any case's opener; an open case
 * left with no reporter, not urgent and not under a legal hold, closes as `expired` (its copy goes). Cases where the
 * account is the author are untouched (their copy stays only while the case is open). Returns the reports deleted.
 */
export function eraseReporter(store: PlaceStore, userId: number, now: number, hooks: PlaceHooks = {}): number {
	const rows = st(store, 'SELECT r.case_id AS caseId, r.reason AS reason, r.weight AS weight FROM pc_reports r WHERE r.reporter_user_id = ?').all(userId) as { caseId: string; reason: ReportReason; weight: number }[];
	const touched = new Set<string>();
	store.db.transaction(() => {
		for (const r of rows) {
			const c = getCase(store, r.caseId);
			st(store, 'DELETE FROM pc_reports WHERE case_id = ? AND reporter_user_id = ?').run(r.caseId, userId);
			if (!c) continue;
			const reasons = safeCounts(c.reasons);
			if (reasons[r.reason]) reasons[r.reason]--;
			if (!reasons[r.reason]) delete reasons[r.reason];
			st(store, 'UPDATE pc_cases SET reasons = ?, reporters = max(0, reporters - 1), weighted = max(0, weighted - ?) WHERE id = ?').run(JSON.stringify(reasons), r.weight && r.reason !== 'selfharm' ? 1 : 0, r.caseId);
			touched.add(r.caseId);
		}
		st(store, 'UPDATE pc_cases SET opener_user_id = NULL WHERE opener_user_id = ?').run(userId);
	})();
	for (const id of touched) {
		const c = getCase(store, id);
		if (c && c.outcome === null && c.reporters === 0 && !c.urgent && !((c.legalUntil ?? 0) > now)) closeCase(store, id, 'expired', null, now, hooks);
	}
	return rows.length;
}

// ---------------------------------------------------------------- the owner's absence (§7.6), pure

/**
 * The fail-safe's decision (§7.6): 'urgent' when an open urgent case was opened failSafeUrgentMs (48 h) ago or more,
 * 'stale' when more than failSafeStale (20) open cases were opened failSafeStaleMs (7 days) ago or more, else null. The
 * wired side (mod.ts moderationHourly) then drops voice to `listen` if it is `on`, logs and pushes.
 */
export function failSafeDue(store: PlaceStore, now: number): 'urgent' | 'stale' | null {
	const caps = store.caps;
	if (st(store, 'SELECT 1 FROM pc_cases WHERE outcome IS NULL AND urgent = 1 AND opened_at <= ? LIMIT 1').get(now - caps.failSafeUrgentMs)) return 'urgent';
	const stale = (st(store, 'SELECT count(*) AS n FROM pc_cases WHERE outcome IS NULL AND opened_at <= ?').get(now - caps.failSafeStaleMs) as { n: number }).n;
	return stale > caps.failSafeStale ? 'stale' : null;
}
/** the daily nudge's decision (§7.6): how many cases wait, when any open case is over nudgeAfterMs (24 h) old; else 0 */
export function nudgeDue(store: PlaceStore, now: number): number {
	if (!st(store, 'SELECT 1 FROM pc_cases WHERE outcome IS NULL AND opened_at <= ? LIMIT 1').get(now - store.caps.nudgeAfterMs)) return 0;
	return openCount(store);
}

// ---------------------------------------------------------------- the sweep's step 3 (§6.2)

export interface CaseSweepCounts {
	/** held copies deleted (zero-filled, then unlinked) */
	holds: number;
	/** open cases closed as `expired` */
	closed: number;
	/** of those, cases nobody had looked at (phase-2 metric vn:expiredUnreviewed) */
	expiredUnreviewed: number;
	/** case rows deleted with their reports (forget_at passed, or the 545-day backstop) */
	forgotten: number;
}

/**
 * The sweep's step 3 (§6.2): held copies whose hold ended (zero-filled, unlinked, every hold_* column nulled); open cases
 * whose hold ended closed `expired` (channel, body, context nulled; reporters told through `hooks.feed`); closed cases
 * whose legal hold ended lose their snapshot; cases past forget_at, and any case opened over 545 days ago, deleted with
 * their pc_reports.
 */
export function sweepCases(ctx: { dir: string; now: number }, hooks: PlaceHooks = {}): CaseSweepCounts {
	const store = openStore({ dir: ctx.dir });
	const now = ctx.now;
	const out: CaseSweepCounts = { holds: 0, closed: 0, expiredUnreviewed: 0, forgotten: 0 };
	const noLegal = '(legal_until IS NULL OR legal_until <= ?)';
	// 1. held copies at their hold's end (open or closed), or of a closed case once its legal hold is over
	for (const r of st(store, `SELECT id FROM pc_cases WHERE hold_file IS NOT NULL AND ${noLegal} AND (hold_until <= ? OR outcome IS NOT NULL) LIMIT ${BATCH}`).all(now, now) as { id: string }[])
		if (dropHeld(store, r.id)) out.holds++;
	// 2. open cases whose hold ended: closed as expired, reporters told
	for (const r of st(store, `SELECT id FROM pc_cases WHERE outcome IS NULL AND hold_until <= ? AND ${noLegal} LIMIT ${BATCH}`).all(now, now) as { id: string }[]) {
		if (closeCase(store, r.id, 'expired', null, now, hooks)) {
			out.closed++;
			out.expiredUnreviewed++;
		}
	}
	// 3. closed cases whose legal hold is over keep no snapshot
	st(store, `UPDATE pc_cases SET channel = NULL, body = NULL, context = NULL WHERE outcome IS NOT NULL AND ${noLegal} AND (channel IS NOT NULL OR body IS NOT NULL OR context IS NOT NULL)`).run(now);
	// 4. forgotten: closed past forget_at, or opened over 545 days ago whatever its state (copies shredded first)
	const backstop = now - store.caps.caseMaxDays * DAY;
	const gone = st(store, `SELECT id FROM pc_cases WHERE (outcome IS NOT NULL AND forget_at <= ?) OR opened_at <= ? LIMIT ${BATCH}`).all(now, backstop) as { id: string }[];
	for (const r of gone) {
		dropHeld(store, r.id);
		store.db.transaction(() => {
			st(store, 'DELETE FROM pc_reports WHERE case_id = ?').run(r.id);
			st(store, 'DELETE FROM pc_cases WHERE id = ?').run(r.id);
		})();
		out.forgotten++;
	}
	return out;
}
