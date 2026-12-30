/**
 * The owner's game controls (/admin/controls): the announcement banner, maintenance mode, the sign-up and Google switches,
 * shift tasks, and timed pay events. Every setting is a row of `app_flags` (key `ctl:*`, the value a word or a small JSON),
 * read through this one module: the rows are read at most every few seconds (TTL_MS) however many requests ask, and a
 * change made here shows at once in this process. Nothing here is a code constant the owner would need a deploy to move.
 *
 * Every change is one transaction: the row and its `mod_actions` entry (who, what, when, before and after in words), so a
 * setting never changes without a line in the moderators' log. A row that cannot be read (damaged JSON) counts as "not set",
 * which is the safe default for each control (no banner, no maintenance, sign-ups open, no event): the game never breaks on it.
 *
 * Server only. The plain rules (limits, the Lagos clock, what a link may be) live in src/lib/gameControls.ts.
 */
import { sqlite } from './db/index.ts';
import { adminEmails } from './auth.ts';
import { CONTROLS, DAY_MS, HOUR_MS, TONES, cleanLink, cleanText, fmtMult, lagosStamp, lagosToMs, safeHref, spanWords, textLength, type PublicNotice, type Tone } from '../gameControls.ts';

/** how long a read of the rows is kept before it is read again */
export const TTL_MS = 3000;

export interface Announcement {
	id: number;
	text: string;
	link: string | null;
	tone: Tone;
	startsAt: number;
	endsAt: number | null;
	by: number;
	at: number;
}
export interface Maintenance {
	on: boolean;
	message: string;
	/** switches itself off at this moment (null: stays until the owner turns it off) */
	until: number | null;
	since: number;
	by: number;
}
export interface GameEvent {
	id: number;
	name: string;
	mult: number;
	startsAt: number;
	endsAt: number;
	cancelledAt: number | null;
	by: number;
}
export type EventStatus = 'upcoming' | 'live' | 'ended' | 'cancelled';
export type SwitchKey = 'signups' | 'google' | 'shifts';
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

interface Snap {
	announce: Announcement | null;
	maint: Maintenance | null;
	signups: boolean;
	google: boolean;
	shifts: boolean;
	events: GameEvent[];
}

// ---------------------------------------------------------------- reading

const qAll = sqlite.prepare("SELECT key, value FROM app_flags WHERE key LIKE 'ctl:%'");
const qSet = sqlite.prepare('INSERT INTO app_flags (key, value, at, by_user_id) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, at = excluded.at, by_user_id = excluded.by_user_id');
const qDel = sqlite.prepare('DELETE FROM app_flags WHERE key = ?');
const qLog = sqlite.prepare('INSERT INTO mod_actions (admin_user_id, action, target_user_id, case_ref, note, at) VALUES (?, ?, NULL, NULL, ?, ?)');

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const fin = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x: unknown): string | null => (typeof x === 'string' ? x : null);
function json(v: string | undefined): unknown {
	if (v === undefined) return null;
	try {
		return JSON.parse(v);
	} catch {
		return null;
	}
}
const tone = (x: unknown): Tone => ((TONES as readonly unknown[]).includes(x) ? (x as Tone) : 'info');

function parseAnnouncement(v: unknown): Announcement | null {
	if (!isObj(v)) return null;
	const id = fin(v.id);
	const startsAt = fin(v.startsAt);
	const text = cleanText(str(v.text) ?? '');
	if (id === null || startsAt === null || !text) return null;
	// a link is checked again here: a damaged row can never put a javascript: address in front of a player
	return { id, text: Array.from(text).slice(0, CONTROLS.announceMax).join(''), link: safeHref(str(v.link)), tone: tone(v.tone), startsAt, endsAt: fin(v.endsAt), by: fin(v.by) ?? 0, at: fin(v.at) ?? startsAt };
}
function parseMaintenance(v: unknown): Maintenance | null {
	if (!isObj(v) || v.on !== true) return null;
	return { on: true, message: cleanText(str(v.message) ?? '').slice(0, CONTROLS.maintMessageMax), until: fin(v.until), since: fin(v.since) ?? 0, by: fin(v.by) ?? 0 };
}
function parseEvents(v: unknown): GameEvent[] {
	if (!Array.isArray(v)) return [];
	const out: GameEvent[] = [];
	for (const e of v) {
		if (!isObj(e)) continue;
		const id = fin(e.id);
		const mult = fin(e.mult);
		const startsAt = fin(e.startsAt);
		const endsAt = fin(e.endsAt);
		if (id === null || mult === null || startsAt === null || endsAt === null || endsAt <= startsAt) continue;
		// an out-of-range multiplier in a damaged row counts for nothing rather than for what it says
		if (mult < CONTROLS.eventMinMult || mult > CONTROLS.eventMaxMult) continue;
		out.push({ id, name: cleanText(str(e.name) ?? '').slice(0, CONTROLS.eventNameMax) || 'Pay boost', mult, startsAt, endsAt, cancelledAt: fin(e.cancelledAt), by: fin(e.by) ?? 0 });
	}
	return out;
}
function read(): Snap {
	const rows = new Map((qAll.all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
	const on = (k: string) => rows.get(k) !== 'off';
	return {
		announce: parseAnnouncement(json(rows.get('ctl:announce'))),
		maint: parseMaintenance(json(rows.get('ctl:maint'))),
		signups: on('ctl:signups'),
		google: on('ctl:google'),
		shifts: on('ctl:shifts'),
		events: parseEvents(json(rows.get('ctl:events')))
	};
}

let cache: { at: number; snap: Snap } | null = null;
function snap(): Snap {
	const t = Date.now();
	// a clock that went backwards re-reads too
	if (cache && t - cache.at >= 0 && t - cache.at < TTL_MS) return cache.snap;
	cache = { at: t, snap: read() };
	return cache.snap;
}

// ---------------------------------------------------------------- what the rest of the game asks

/** the announcement on the air now: started, not ended */
export function announcementNow(now = Date.now()): Announcement | null {
	const a = snap().announce;
	return a && a.startsAt <= now && (a.endsAt === null || now < a.endsAt) ? a : null;
}
/** maintenance in force now (on, and its auto-off time not reached) */
export function maintenanceNow(now = Date.now()): { message: string; until: number | null; since: number } | null {
	const m = snap().maint;
	return m && (m.until === null || now < m.until) ? { message: m.message, until: m.until, since: m.since } : null;
}
export const signupsOpen = (): boolean => snap().signups;
/** the owner's Google switch; the env settings (client id and secret) are checked separately, in google.ts */
export const googleSwitchOn = (): boolean => snap().google;
export const shiftTasksOn = (): boolean => snap().shifts;

const qAdmin = sqlite.prepare('SELECT is_admin AS a, email AS email, verified AS v FROM users WHERE id = ?');
/**
 * May this Google sign-in go on? With the owner's Google switch on, yes. Off, only an account that is an admin's: an admin whose
 * only way in is Google (no password) is never locked out by the switch. `userId` is the account this Google identity is
 * already linked to (null: a new person, or an inbox not linked yet), who is turned away while it is off.
 */
export function googleSignInAllowed(userId: number | null): boolean {
	if (snap().google) return true;
	const r = userId === null ? undefined : (qAdmin.get(userId) as { a: number; email: string; v: number } | undefined);
	return !!r && (r.a === 1 || (r.v === 1 && adminEmails().includes(r.email.toLowerCase())));
}

export function eventStatus(e: GameEvent, now = Date.now()): EventStatus {
	return e.cancelledAt !== null ? 'cancelled' : now >= e.endsAt ? 'ended' : now >= e.startsAt ? 'live' : 'upcoming';
}
/** the pay event running now (events never overlap; if damaged rows say otherwise, the larger one) */
export function eventNow(now = Date.now()): GameEvent | null {
	let best: GameEvent | null = null;
	for (const e of snap().events) if (eventStatus(e, now) === 'live' && (!best || e.mult > best.mult)) best = e;
	return best;
}
/**
 * The multiplier for shift pay set at clock-in, or undefined when no event is on: ctxNow() puts it on the engine's Ctx only
 * then, so with no event the engine runs exactly as it always did.
 */
export const payMult = (now = Date.now()): number | undefined => eventNow(now)?.mult;

/** what every /play page carries: the banner and the pay event, for this moment */
export function noticeFor(now = Date.now()): PublicNotice {
	const a = announcementNow(now);
	const e = eventNow(now);
	return {
		announcement: a ? { id: a.id, text: a.text, link: a.link, tone: a.tone } : null,
		event: e ? { id: e.id, name: e.name, mult: e.mult, endsAt: e.endsAt } : null
	};
}

// ---------------------------------------------------------------- writing

const short = (s: string, n = 70) => (Array.from(s).length > n ? `${Array.from(s).slice(0, n - 1).join('')}…` : s);
/** one change = the row (or its removal) and its line in the moderators' log, together */
function commit(by: number, action: string, note: string, now: number, write: () => void): void {
	sqlite.transaction(() => {
		write();
		qLog.run(by, action, note.slice(0, 300), now);
	})();
	cache = null;
}
const putFlag = (key: string, value: string, by: number, now: number) => qSet.run(key, value, now, by);

const describeAnnouncement = (a: Announcement | null) => (a ? `"${short(a.text, 60)}" (${a.tone}, ${lagosStamp(a.startsAt)} to ${a.endsAt === null ? 'until cleared' : lagosStamp(a.endsAt)} Lagos)` : 'none');

export interface AnnouncementInput {
	text: string;
	link: string;
	tone: string;
	/** Lagos time from a datetime-local field; empty: now */
	start: string;
	/** Lagos time; empty: until the owner clears it */
	end: string;
}
/** publish an announcement (it replaces the one before) */
export function publishAnnouncement(by: number, f: AnnouncementInput, now = Date.now()): Result<{ announcement: Announcement }> {
	const text = cleanText(f.text);
	if (!text) return { ok: false, error: 'Write what players should read.' };
	if (textLength(text) > CONTROLS.announceMax) return { ok: false, error: `At most ${CONTROLS.announceMax} characters (that is ${textLength(text)}).` };
	const link = cleanLink(f.link);
	if (!link.ok) return { ok: false, error: 'The link must be a path on Japa (like /play/board) or an address that starts with https://.' };
	if (!(TONES as readonly string[]).includes(f.tone)) return { ok: false, error: 'Pick a tone: info, celebration or warning.' };
	let startsAt = now;
	if (f.start.trim()) {
		const s = lagosToMs(f.start);
		if (s === null) return { ok: false, error: 'The start time is not a date and time.' };
		// a start in the past (a form left open) means now
		startsAt = Math.max(s, now);
		if (startsAt > now + CONTROLS.announceAheadDays * DAY_MS) return { ok: false, error: `Start at most ${CONTROLS.announceAheadDays} days from now.` };
	}
	let endsAt: number | null = null;
	if (f.end.trim()) {
		const e = lagosToMs(f.end);
		if (e === null) return { ok: false, error: 'The end time is not a date and time.' };
		if (e <= Math.max(now, startsAt)) return { ok: false, error: 'The end must be after the start, and in the future.' };
		if (e - startsAt > CONTROLS.announceSpanDays * DAY_MS) return { ok: false, error: `An announcement can run for at most ${CONTROLS.announceSpanDays} days.` };
		endsAt = e;
	}
	const before = read().announce;
	// a new id every time, so a player who closed the last one still sees this one
	const id = Math.max(now, (before?.id ?? 0) + 1);
	const announcement: Announcement = { id, text, link: link.link, tone: f.tone as Tone, startsAt, endsAt, by, at: now };
	commit(by, 'announcement', `set: ${describeAnnouncement(announcement)}${link.link ? ` link ${link.link}` : ''}; before: ${describeAnnouncement(before)}`, now, () => putFlag('ctl:announce', JSON.stringify(announcement), by, now));
	return { ok: true, announcement };
}
/** take the announcement down */
export function clearAnnouncement(by: number, now = Date.now()): Result {
	const before = read().announce;
	if (!before) return { ok: false, error: 'There is no announcement to clear.' };
	commit(by, 'announcement', `cleared: ${describeAnnouncement(before)}`, now, () => void qDel.run('ctl:announce'));
	return { ok: true };
}

const describeMaint = (m: Maintenance | null, now: number) => (m && (m.until === null || now < m.until) ? `on${m.until === null ? '' : `, off by itself ${lagosStamp(m.until)} Lagos`}${m.message ? `, "${short(m.message, 50)}"` : ''}` : 'off');
export interface MaintenanceInput {
	message: string;
	/** minutes from now, from the select ('' or '0': until the owner turns it off) */
	minutes: string;
	/** Lagos time; wins over `minutes` when filled */
	until: string;
}
export function setMaintenanceOn(by: number, f: MaintenanceInput, now = Date.now()): Result<{ until: number | null }> {
	const message = cleanText(f.message);
	if (textLength(message) > CONTROLS.maintMessageMax) return { ok: false, error: `The message: at most ${CONTROLS.maintMessageMax} characters.` };
	let until: number | null = null;
	if (f.until.trim()) {
		const u = lagosToMs(f.until);
		if (u === null) return { ok: false, error: 'The switch-off time is not a date and time.' };
		if (u <= now) return { ok: false, error: 'The switch-off time has already passed.' };
		until = u;
	} else if (f.minutes.trim() && f.minutes.trim() !== '0') {
		const m = Number(f.minutes);
		if (!Number.isFinite(m) || m < 1) return { ok: false, error: 'Pick how long, or "Until I turn it off".' };
		until = now + Math.round(m) * 60_000;
	}
	if (until !== null && until - now > CONTROLS.maintMaxHours * HOUR_MS) return { ok: false, error: `Maintenance can switch itself off at most ${CONTROLS.maintMaxHours / 24} days ahead.` };
	const before = read().maint;
	const m: Maintenance = { on: true, message, until, since: now, by };
	commit(by, 'maintenance', `${describeMaint(m, now)}; before: ${describeMaint(before, now)}`, now, () => putFlag('ctl:maint', JSON.stringify(m), by, now));
	return { ok: true, until };
}
export function setMaintenanceOff(by: number, now = Date.now()): Result {
	const before = read().maint;
	if (!before) return { ok: false, error: 'Maintenance is not on.' };
	commit(by, 'maintenance', `off; before: ${describeMaint(before, now)}`, now, () => void qDel.run('ctl:maint'));
	return { ok: true };
}

const SWITCH_ACTION: Record<SwitchKey, string> = { signups: 'signups', google: 'google', shifts: 'shift-tasks' };
const SWITCH_WORDS: Record<SwitchKey, string> = { signups: 'new sign-ups', google: 'Google sign-in', shifts: 'shift tasks' };
export function setGameSwitch(by: number, key: SwitchKey, on: boolean, now = Date.now()): Result<{ changed: boolean }> {
	const before = read()[key];
	if (before === on) return { ok: true, changed: false };
	commit(by, SWITCH_ACTION[key], `${SWITCH_WORDS[key]}: ${before ? 'on' : 'off'} -> ${on ? 'on' : 'off'}`, now, () => putFlag(`ctl:${key}`, on ? 'on' : 'off', by, now));
	return { ok: true, changed: true };
}

// ---------------------------------------------------------------- timed pay events

const describeEvent = (e: GameEvent) => `"${short(e.name, 40)}" ${fmtMult(e.mult)}, ${lagosStamp(e.startsAt)} to ${lagosStamp(e.endsAt)} Lagos (${spanWords(e.endsAt - e.startsAt)})`;
export interface EventInput {
	name: string;
	mult: string;
	/** Lagos time; empty: starts now */
	start: string;
	hours: string;
}
/** events are kept 30 days after they end (the owner's history), 30 at most */
const keepEvents = (list: GameEvent[], now: number) => list.filter((e) => e.endsAt > now - 30 * DAY_MS).slice(-30);
export function addEvent(by: number, f: EventInput, now = Date.now()): Result<{ event: GameEvent }> {
	const name = cleanText(f.name) || 'Pay boost';
	if (textLength(name) > CONTROLS.eventNameMax) return { ok: false, error: `The name: at most ${CONTROLS.eventNameMax} characters.` };
	const raw = Number(f.mult);
	if (!f.mult.trim() || !Number.isFinite(raw) || raw < CONTROLS.eventMinMult - 1e-9 || raw > CONTROLS.eventMaxMult + 1e-9) return { ok: false, error: `The multiplier is from ${CONTROLS.eventMinMult} to ${CONTROLS.eventMaxMult} (2 is double pay).` };
	const mult = Math.round(raw * 100) / 100;
	const hours = Number(f.hours);
	if (!f.hours.trim() || !Number.isFinite(hours) || hours < CONTROLS.eventMinHours || hours > CONTROLS.eventMaxHours) return { ok: false, error: `An event lasts ${CONTROLS.eventMinHours} to ${CONTROLS.eventMaxHours} hours.` };
	let startsAt = now;
	if (f.start.trim()) {
		const s = lagosToMs(f.start);
		if (s === null) return { ok: false, error: 'The start time is not a date and time.' };
		if (s < now - 5 * 60_000) return { ok: false, error: 'That start time has passed. Leave it empty to start now.' };
		startsAt = Math.max(s, now);
		if (startsAt > now + CONTROLS.eventAheadDays * DAY_MS) return { ok: false, error: `An event can start at most ${CONTROLS.eventAheadDays} days from now.` };
	}
	const endsAt = startsAt + Math.round(hours * HOUR_MS);
	const list = read().events;
	const clash = list.find((e) => e.cancelledAt === null && e.endsAt > startsAt && e.startsAt < endsAt);
	if (clash) return { ok: false, error: `That overlaps "${clash.name}" (${lagosStamp(clash.startsAt)} to ${lagosStamp(clash.endsAt)} Lagos). Events never stack: cancel it first, or pick another time.` };
	const event: GameEvent = { id: Math.max(now, ...list.map((e) => e.id + 1)), name, mult, startsAt, endsAt, cancelledAt: null, by };
	commit(by, 'pay-event', `added: ${describeEvent(event)}`, now, () => putFlag('ctl:events', JSON.stringify(keepEvents([...list, event], now)), by, now));
	return { ok: true, event };
}
/** cancel an event that is live or still to come; shifts already clocked in keep the pay they were promised */
export function cancelEvent(by: number, id: number, now = Date.now()): Result<{ event: GameEvent; wasLive: boolean }> {
	const list = read().events;
	const e = list.find((x) => x.id === id);
	if (!e) return { ok: false, error: 'That event is gone.' };
	const st = eventStatus(e, now);
	if (st === 'cancelled' || st === 'ended') return { ok: false, error: st === 'ended' ? 'That event is already over.' : 'That event is already cancelled.' };
	const next = list.map((x) => (x.id === id ? { ...x, cancelledAt: now } : x));
	commit(by, 'pay-event', `cancelled (${st}): ${describeEvent(e)}`, now, () => putFlag('ctl:events', JSON.stringify(keepEvents(next, now)), by, now));
	return { ok: true, event: e, wasLive: st === 'live' };
}

// ---------------------------------------------------------------- what the admin page shows

export interface EventRow extends GameEvent {
	status: EventStatus;
}
export interface ControlsView {
	now: number;
	announcement: (Announcement & { state: 'live' | 'scheduled' | 'ended' }) | null;
	maintenance: { state: 'off' | 'on' | 'ended'; message: string; until: number | null; since: number };
	signups: boolean;
	google: boolean;
	shifts: boolean;
	events: EventRow[];
	/** the last changes made here, newest first */
	log: { id: number; admin: string | null; action: string; note: string | null; at: number }[];
}
const CONTROL_ACTIONS = ['announcement', 'maintenance', 'signups', 'google', 'shift-tasks', 'pay-event'];
const qRecent = sqlite.prepare(
	`SELECT a.id AS id, ua.handle AS admin, a.action AS action, a.note AS note, a.at AS at FROM mod_actions a LEFT JOIN users ua ON ua.id = a.admin_user_id
	 WHERE a.action IN (${CONTROL_ACTIONS.map(() => '?').join(', ')}) ORDER BY a.id DESC LIMIT ?`
);
export function controlsView(now = Date.now()): ControlsView {
	// read fresh: the admin sees what is stored, not what the cache of a few seconds ago held
	cache = null;
	const s = snap();
	const a = s.announce;
	const m = s.maint;
	return {
		now,
		announcement: a ? { ...a, state: a.startsAt > now ? 'scheduled' : a.endsAt !== null && now >= a.endsAt ? 'ended' : 'live' } : null,
		maintenance: m ? { state: m.until !== null && now >= m.until ? 'ended' : 'on', message: m.message, until: m.until, since: m.since } : { state: 'off', message: '', until: null, since: 0 },
		signups: s.signups,
		google: s.google,
		shifts: s.shifts,
		events: [...s.events].sort((x, y) => y.startsAt - x.startsAt).map((e) => ({ ...e, status: eventStatus(e, now) })),
		log: qRecent.all(...CONTROL_ACTIONS, 25) as ControlsView['log']
	};
}
