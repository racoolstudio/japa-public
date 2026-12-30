/**
 * Chat UI helpers shared by the inbox, threads, the nav badge and the profile sheet (SIM-SPEC §6).
 * Client-side only: formatting, grouping, the JSON calls and the window events between D's components.
 */
import { CHAT_API, CHAT_LIMITS, CHAT_REFUSAL_COPY, EV, type ChatError, type ChatRefusal, type ProfileEvent, type UnreadCounts, type WireMessage } from '#lib/sim/contract.ts';

/** window event: fresher unread counts (detail: UnreadCounts) from the inbox or a thread, for the nav badge */
export const UNREAD_EVENT = 'japa:unread';
export function shareUnread(u: UnreadCounts | null | undefined) {
	if (typeof window === 'undefined' || !u || typeof u.total !== 'number') return;
	window.dispatchEvent(new CustomEvent<UnreadCounts>(UNREAD_EVENT, { detail: u }));
}

/**
 * Message requests this browser has already shown (update 3: a new request gets one banner, then only the labelled count
 * on the Chats tab). Channel keys ('dm:3:9') are unique per pair, so one list serves every account on the device.
 * localStorage can be missing or throw (a private window): then the list lives as long as the page.
 */
const REQ_SEEN_KEY = 'japa:req-seen';
let reqSeenMem: string[] = [];
export function seenRequests(): Set<string> {
	const out = new Set(reqSeenMem);
	try {
		const a = JSON.parse(localStorage.getItem(REQ_SEEN_KEY) ?? '[]');
		if (Array.isArray(a)) for (const x of a) if (typeof x === 'string') out.add(x);
	} catch {
		/* no storage: the page's own list */
	}
	return out;
}
export function markRequestsSeen(channels: readonly string[]) {
	if (!channels.length) return;
	const all = [...new Set([...channels, ...seenRequests()])].slice(0, 100);
	reqSeenMem = all;
	try {
		localStorage.setItem(REQ_SEEN_KEY, JSON.stringify(all));
	} catch {
		/* no storage */
	}
}

/** the nav and Phone badge: "99+" past 99 */
export const badgeText = (n: number) => (n > 99 ? '99+' : String(n));

/**
 * A room or squad thread (/play/chat?c=…) or a DM (/play/dm/<handle>): full screen, no nav. The chat load's `view` wins:
 * `?c=squad` without a squad and an unknown key show the inbox or the make-a-squad card, which keep the nav.
 */
export function isThreadPage(url: { pathname: string; searchParams: { get(name: string): string | null } }, data?: { view?: unknown; squad?: unknown }) {
	if (url.pathname.startsWith('/play/dm/')) return true;
	if (url.pathname !== '/play/chat' || !url.searchParams.get('c')) return false;
	if (url.searchParams.get('c') === 'squad' && !data?.squad) return false;
	return data?.view !== 'inbox';
}

/** open the profile sheet for a handle (contract EV.profile); returns false so it can sit in an onclick */
export function openProfile(handle: string, e?: Event) {
	if (typeof window === 'undefined') return true;
	const mouse = e as MouseEvent | undefined;
	// a new tab or window still follows the plain link to /u/<handle>
	if (mouse && (mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.button === 1)) return true;
	e?.preventDefault();
	window.dispatchEvent(new CustomEvent<ProfileEvent>(EV.profile, { detail: { handle: handle.replace(/^@/, '') } }));
	return false;
}

const DAY = 86_400_000;
const startOfDay = (t: number) => {
	const d = new Date(t);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
};
const hm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const wd = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short' });
const dm = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** inbox row time: today "14:05", this week "Tue", older "6 Oct" */
export function rowTime(at: number, now = Date.now()) {
	const today = startOfDay(now);
	if (at >= today) return hm(at);
	if (at >= today - 6 * DAY) return wd(at);
	return dm(at);
}
/** bubble time: "14:05" */
export const bubbleTime = hm;
/** day separators: "Today", "Yesterday", "Tue 6 Oct" */
export function dayLabel(at: number, now = Date.now()) {
	const today = startOfDay(now);
	if (at >= today) return 'Today';
	if (at >= today - DAY) return 'Yesterday';
	return `${wd(at)} ${dm(at)}`;
}
export const sameDay = (a: number, b: number) => startOfDay(a) === startOfDay(b);

/** "active 5 min ago" for a DM header (null: hidden) */
export function activeAgo(lastSeen: number | null | undefined, now = Date.now()) {
	if (lastSeen == null) return '';
	const m = Math.max(0, Math.round((now - lastSeen) / 60_000));
	if (m < 2) return 'active now';
	if (m < 60) return `active ${m} min ago`;
	const h = Math.round(m / 60);
	if (h < 24) return `active ${h} h ago`;
	const d = Math.round(h / 24);
	return d <= 30 ? `active ${d} d ago` : 'active a while ago';
}

/** a bubble in a thread: a server message, or one of mine still on its way (or refused) */
export interface Bubble extends WireMessage {
	/** client-side id while it is on its way (negative ids never clash with the server's) */
	tmp?: number;
	pending?: boolean;
	failed?: ChatError | null;
}

/** where each bubble sits in its group: consecutive messages from one sender within 5 minutes, on the same day */
export function groupFlags(list: Bubble[], i: number) {
	const m = list[i];
	const prev = list[i - 1];
	const next = list[i + 1];
	const joins = (a: Bubble | undefined, b: Bubble | undefined) =>
		!!a && !!b && a.userId === b.userId && a.kind !== 'squadInvite' && b.kind !== 'squadInvite' && Math.abs(b.at - a.at) <= CHAT_LIMITS.groupGapMs && sameDay(a.at, b.at);
	return { first: !joins(prev, m), last: !joins(m, next), newDay: !prev || !sameDay(prev.at, m.at) };
}

/** merge server rows into a thread: no duplicates, oldest first, the optimistic ones stay at the end */
export function mergeMessages(have: Bubble[], rows: WireMessage[]): Bubble[] {
	const seen = new Set(have.filter((m) => !m.tmp).map((m) => m.id));
	const fresh = rows.filter((r) => !seen.has(r.id));
	if (!fresh.length) return have;
	const real = [...have.filter((m) => !m.tmp), ...fresh].sort((a, b) => a.id - b.id);
	return [...real, ...have.filter((m) => m.tmp)];
}

export type Json<T> = { ok: true; data: T; status: number } | { ok: false; status: number; error: ChatError | null };

function asChatError(j: unknown, status: number): ChatError | null {
	if (j && typeof j === 'object' && 'error' in j && typeof (j as ChatError).error === 'string') {
		const e = j as ChatError;
		return { error: e.error, code: (e.code ?? (status === 429 ? 'slow' : status === 403 ? 'locked' : 'empty')) as ChatRefusal, retryMs: e.retryMs };
	}
	return null;
}

/** GET a chat or players endpoint; never throws */
export async function getJSON<T>(url: string, signal?: AbortSignal): Promise<Json<T>> {
	try {
		const r = await fetch(url, { signal, headers: { accept: 'application/json' } });
		const j = await r.json().catch(() => null);
		if (r.ok) return { ok: true, data: j as T, status: r.status };
		return { ok: false, status: r.status, error: asChatError(j, r.status) };
	} catch {
		return { ok: false, status: 0, error: null };
	}
}

/** POST JSON (the server checks Origin and content-type); never throws */
export async function postJSON<T>(url: string, body: unknown): Promise<Json<T>> {
	try {
		const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
		const j = await r.json().catch(() => null);
		if (r.ok) return { ok: true, data: j as T, status: r.status };
		return { ok: false, status: r.status, error: asChatError(j, r.status) };
	} catch {
		return { ok: false, status: 0, error: null };
	}
}

/** the copy for a refusal: the server's own text when it sent one, else the contract copy */
export function refusalText(e: ChatError | null, fill: { handle?: string; unlock?: string } = {}) {
	if (!e) return 'No network. Tap Retry.';
	if (e.error) return e.error;
	const s = Math.max(1, Math.ceil((e.retryMs ?? 3000) / 1000));
	return CHAT_REFUSAL_COPY[e.code].replace('{handle}', fill.handle ?? '').replace('{unlock}', fill.unlock ?? '').replace('{s}', String(s));
}

export { CHAT_API, CHAT_LIMITS };
