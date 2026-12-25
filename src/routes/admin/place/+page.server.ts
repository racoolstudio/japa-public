import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { eq } from 'drizzle-orm';
import { db, schema } from '#lib/server/db/index.ts';
import { checkPassword, MAX_PASSWORD, sessionIdOf } from '#lib/server/auth.ts';
import { allow } from '#lib/server/ratelimit.ts';
import { placeKey, placeOfKey } from '#lib/game/placeChat.ts';
import { PLACE_SWITCHES, REPORT_REASONS, VOICE_SWITCHES, type BanReason, type BanScope, type PlaceSwitch, type ReportReason, type VoiceSwitch } from '#lib/sim/placeChat.ts';
import { placeNow, placeStore } from '#lib/server/placechat/index.ts';
import { placeSwitch, setSwitch, voiceSwitch } from '#lib/server/placechat/gates.ts';
import { placeLabel } from '#lib/server/placechat/thread.ts';
import { getMessage } from '#lib/server/placechat/store.ts';
import { caseByCode, caseCode, closedCases, getCase, openCases, reportsOf, upheldCount, type CaseRow, type ContextLine } from '#lib/server/placechat/cases.ts';
import {
	BAN_REASONS,
	BAN_SCOPES,
	account,
	accountByHandle,
	activeBanList,
	addBan,
	appealAnswered,
	banByCode,
	bansOf,
	eraseAccount,
	handedOver,
	keepCase,
	legalHold,
	liftBan,
	lockSession,
	logAction,
	preserve,
	recentLog,
	recentPushes,
	releaseLegal,
	removeCase,
	sessionUnlocked,
	setRoom,
	switchedRooms,
	treatUnderage,
	unlockSession
} from '#lib/server/placechat/mod.ts';

/**
 * /admin/place (PLACE-CHAT-SPEC §7.5): the owner's review page. Admins only (404 for everyone else, like /admin); form
 * actions under SvelteKit's CSRF check. The owner cannot browse live place chats: only what was reported or preserved.
 * Playing a held copy, Export and Preserve need the password again (30 minutes, memory only). Every action is logged in
 * mod_actions, which is backed up: never the words of a message.
 */
const guard = (locals: App.Locals) => {
	if (!locals.user?.isAdmin) error(404, 'Not found');
	return locals.user;
};
const DAY = 86_400_000;
const TABS = ['queue', 'done', 'bans', 'rooms', 'switches', 'tools', 'log'] as const;
type Tab = (typeof TABS)[number];

function parseContext(json: string | null): ContextLine[] {
	if (!json) return [];
	try {
		const a = JSON.parse(json) as unknown;
		return Array.isArray(a) ? (a as ContextLine[]).slice(0, 21) : [];
	} catch {
		return [];
	}
}
function reasonCounts(json: string): { reason: ReportReason; n: number }[] {
	try {
		const o = JSON.parse(json) as Record<string, number>;
		return REPORT_REASONS.filter((r) => (o[r] ?? 0) > 0).map((r) => ({ reason: r, n: o[r] }));
	} catch {
		return [];
	}
}
/** what the page shows about one case */
function caseView(c: CaseRow, now: number) {
	const store = placeStore();
	const k = c.channel ? placeOfKey(c.channel) : null;
	const place = k ? { ...placeLabel(k.city, k.place), city: k.city } : null;
	const author = account(c.authorUserId);
	const live = c.messageId !== null ? getMessage(store, c.messageId) : null;
	const liveNow = !!live && live.expiresAt > now && (live.state === 0 || live.state === 1);
	const reports = reportsOf(store, c.id).map((r) => ({ handle: account(r.reporterUserId)?.handle ?? `#${r.reporterUserId}`, reason: r.reason, weight: r.weight, solo: r.solo, at: r.at }));
	const reasons = reasonCounts(c.reasons);
	const keepUntil = Math.max(c.holdUntil ?? 0, c.legalUntil ?? 0);
	return {
		id: c.id,
		code: caseCode(c.id),
		kind: c.kind,
		place,
		sentAt: c.sentAt,
		openedAt: c.openedAt,
		author: author
			? { handle: author.handle, ageDays: Math.max(0, Math.floor((now - author.createdAt) / DAY)), verified: author.verified, upheld: upheldCount(store, c.authorUserId), bans: bansOf(c.authorUserId, now).map((b) => ({ id: b.id, scope: b.scope, reason: b.reason, until: b.until })) }
			: { handle: c.authorHandle, ageDays: null, verified: false, upheld: 0, bans: [] },
		context: parseContext(c.context),
		body: c.body,
		reasons,
		child: reasons.some((r) => r.reason === 'child'),
		reports,
		weighted: c.weighted,
		urgent: !!c.urgent,
		hid: c.hid,
		liveNow,
		hiddenNow: live?.state === 1,
		copy: !!c.holdFile,
		copyMs: c.holdDurationMs,
		holdNote: c.holdNote,
		copyGoesInDays: c.holdFile ? Math.max(0, Math.ceil((keepUntil - now) / DAY)) : null,
		legalUntil: c.legalUntil,
		legalNote: c.legalNote,
		outcome: c.outcome,
		closedAt: c.closedAt
	};
}
export type CaseView = ReturnType<typeof caseView>;

export const load: PageServerLoad = ({ locals, cookies, url }) => {
	const user = guard(locals);
	const now = placeNow();
	const store = placeStore();
	const tab: Tab = (TABS as readonly string[]).includes(url.searchParams.get('tab') ?? '') ? (url.searchParams.get('tab') as Tab) : 'queue';
	const raw = url.searchParams.get('code')?.trim() ?? '';
	let found: { kind: 'case'; case: CaseView } | { kind: 'ban'; ban: NonNullable<ReturnType<typeof banByCode>> } | { kind: 'none'; code: string } | null = null;
	if (raw) {
		const ban = banByCode(raw);
		const c = ban ? null : caseByCode(store, raw);
		found = ban ? { kind: 'ban', ban } : c ? { kind: 'case', case: caseView(c, now) } : { kind: 'none', code: raw.slice(0, 24) };
	}
	const open = openCases(store, 200);
	return {
		me: user.handle,
		tab,
		now,
		unlockedUntil: sessionUnlocked(sessionIdOf(cookies), now),
		found,
		queue: tab === 'queue' ? open.map((c) => caseView(c, now)) : [],
		openCount: open.length,
		urgentCount: open.filter((c) => c.urgent).length,
		done: tab === 'done' ? closedCases(store, 50).map((c) => caseView(c, now)) : [],
		bans: tab === 'bans' ? activeBanList(now) : [],
		rooms: tab === 'rooms' ? switchedRooms() : [],
		log: tab === 'log' ? recentLog(150) : [],
		switches: { voice: voiceSwitch(), place: placeSwitch(), ceiling: (VOICE_SWITCHES as readonly string[]).includes(process.env.JAPA_VOICE ?? '') ? (process.env.JAPA_VOICE as VoiceSwitch) : null },
		store: { heldBytes: store.heldBytes, heldMax: store.caps.heldBytesMax, liveBytes: store.liveBytes, liveMax: store.caps.liveBytesMax, sweptAt: store.sweptAt },
		pushes: recentPushes()
	};
};

// ---------------------------------------------------------------- actions

const text = (f: FormData, k: string, max = 300) => String(f.get(k) ?? '').trim().slice(0, max);
/** the case named in the form, open or closed */
const formCase = (f: FormData) => getCase(placeStore(), text(f, 'caseId', 40));
const GONE = 'That case is gone (closed cases go after 180 days).';
const LOCKED = 'Enter your password again first (Unlock, at the top).';
/** a date field (yyyy-mm-dd) as the end of that day in Lagos, at most `maxDays` from now */
function untilDate(raw: string, now: number, maxDays: number): number | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
	if (!m) return null;
	const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59) - 3_600_000; // 23:59 Lagos (UTC+1)
	if (!Number.isFinite(t) || t <= now) return null;
	return Math.min(t, now + maxDays * DAY);
}
const durations: Record<string, number | null> = { '1': 1, '7': 7, '30': 30, lifted: null };

export const actions: Actions = {
	unlock: async ({ request, locals, cookies }) => {
		const user = guard(locals);
		const f = await request.formData();
		const pw = String(f.get('password') ?? '');
		if (!allow(`placeunlock:${user.id}`, 5 / 600, 5)) return fail(429, { error: 'Too many tries. Wait a few minutes.' });
		const sid = sessionIdOf(cookies);
		const row = db.select({ h: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, user.id)).get();
		if (!sid || !row || !pw || pw.length > MAX_PASSWORD || !(await checkPassword(row.h, pw))) return fail(400, { error: 'That password is wrong.' });
		unlockSession(sid, placeNow());
		return { ok: 'Unlocked for 30 minutes.' };
	},
	lock: async ({ locals, cookies }) => {
		guard(locals);
		lockSession(sessionIdOf(cookies));
		return { ok: 'Locked.' };
	},
	remove: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const c = formCase(f);
		if (!c) return fail(400, { error: GONE });
		const now = placeNow();
		const reason = (REPORT_REASONS as readonly string[]).includes(text(f, 'reason', 20)) ? (text(f, 'reason', 20) as ReportReason) : undefined;
		const scope = text(f, 'banScope', 10) as BanScope;
		const ban = (BAN_SCOPES as readonly string[]).includes(scope) && Object.hasOwn(durations, text(f, 'banFor', 10))
			? { scope, days: durations[text(f, 'banFor', 10)], reason: (BAN_REASONS as readonly string[]).includes(text(f, 'banReason', 20)) ? (text(f, 'banReason', 20) as BanReason) : 'other' }
			: undefined;
		if (!removeCase(c.id, user.id, now, { reason, ban })) return fail(400, { error: 'That case is already closed.' });
		return { ok: `Removed. Case ${caseCode(c.id)} closed.` };
	},
	keep: async ({ request, locals }) => {
		const user = guard(locals);
		const c = formCase(await request.formData());
		if (!c) return fail(400, { error: GONE });
		if (!keepCase(c.id, user.id, placeNow())) return fail(400, { error: 'That case is already closed.' });
		return { ok: `Kept. Case ${caseCode(c.id)} closed.` };
	},
	ban: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const now = placeNow();
		const c = f.get('caseId') ? formCase(f) : null;
		const who = c ? account(c.authorUserId) : accountByHandle(text(f, 'handle', 40));
		if (!who) return fail(400, { error: 'No account with that handle.' });
		const scope = text(f, 'scope', 10) as BanScope;
		const forKey = text(f, 'for', 10);
		const reason = text(f, 'reason', 20) as BanReason;
		if (!(BAN_SCOPES as readonly string[]).includes(scope) || !Object.hasOwn(durations, forKey) || !(BAN_REASONS as readonly string[]).includes(reason) || reason === 'auto' || reason === 'underage')
			return fail(400, { error: 'Pick a scope, a length and a reason.' });
		const days = durations[forKey];
		const id = addBan(who.id, scope, days === null ? null : now + days * DAY, reason, user.id, now, { caseRef: c?.id ?? null });
		return { ok: `Banned @${who.handle} (${scope}). Appeal code B${id}.` };
	},
	lift: async ({ request, locals }) => {
		const user = guard(locals);
		const id = Number(text(await request.formData(), 'banId', 12));
		if (!Number.isSafeInteger(id) || !liftBan(id, user.id, placeNow())) return fail(400, { error: 'That ban is already over.' });
		return { ok: `Ban B${id} lifted.` };
	},
	underage: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const c = f.get('caseId') ? formCase(f) : null;
		const who = c ? account(c.authorUserId) : accountByHandle(text(f, 'handle', 40));
		if (!who) return fail(400, { error: 'No account with that handle.' });
		if (f.get('confirm') !== 'yes') return fail(400, { error: 'Tick the box to confirm.' });
		const r = treatUnderage(who.id, user.id, placeNow());
		return { ok: `@${who.handle} is treated as under 18: ${r.dropped} messages deleted, ${r.closed} cases closed. Appeal code B${r.banId}.` };
	},
	legal: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const c = formCase(f);
		if (!c) return fail(400, { error: GONE });
		const now = placeNow();
		const note = text(f, 'note');
		const until = untilDate(text(f, 'until', 10), now, placeStore().caps.legalMaxDays);
		if (!note) return fail(400, { error: 'A legal hold needs a note: what, and the report reference once filed.' });
		if (!until) return fail(400, { error: 'Pick a date after today (at most 365 days).' });
		legalHold(c.id, user.id, until, note, now);
		return { ok: `Legal hold on ${caseCode(c.id)} until ${new Date(until).toISOString().slice(0, 10)}.` };
	},
	unlegal: async ({ request, locals }) => {
		const user = guard(locals);
		const c = formCase(await request.formData());
		if (!c) return fail(400, { error: GONE });
		if (!releaseLegal(c.id, user.id, placeNow())) return fail(400, { error: 'No legal hold on that case.' });
		return { ok: `Legal hold on ${caseCode(c.id)} released.` };
	},
	preserve: async ({ request, locals, cookies }) => {
		const user = guard(locals);
		const now = placeNow();
		if (!sessionUnlocked(sessionIdOf(cookies), now)) return fail(403, { error: LOCKED });
		const f = await request.formData();
		const ref = text(f, 'reference', 120);
		const mins = Number(text(f, 'minutes', 6));
		const until = untilDate(text(f, 'until', 10), now, placeStore().caps.legalMaxDays);
		if (!ref) return fail(400, { error: 'Preserving needs the law-enforcement reference.' });
		if (!Number.isFinite(mins) || mins < 1 || mins > 1440) return fail(400, { error: 'The window is 1 to 1,440 minutes (the last 24 hours at most).' });
		if (!until) return fail(400, { error: 'Pick a keep-until date after today (at most 365 days).' });
		const r = await preserve(text(f, 'handle', 40), ref, mins * 60_000, until, user.id, now);
		if (!r) return fail(400, { error: 'No account with that handle.' });
		return { ok: `Preserved ${r.cases.length} live message${r.cases.length === 1 ? '' : 's'} from @${r.account.handle}${r.cases.length ? `: ${r.cases.map(caseCode).join(', ')}` : ''}.` };
	},
	handed: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const c = formCase(f);
		if (!c) return fail(400, { error: GONE });
		handedOver(c.id, text(f, 'reference', 120), user.id, placeNow());
		return { ok: `Recorded: ${caseCode(c.id)} handed over and the copy deleted.` };
	},
	room: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const c = placeKey(text(f, 'channel', 40));
		if (!c) return fail(400, { error: 'A room is written place:<city>:<place id>, e.g. place:lagos:buka.' });
		const voice = text(f, 'voice', 4) === 'off' ? 'off' : 'on';
		const tx = text(f, 'text', 10) === 'readonly' ? 'readonly' : 'on';
		setRoom(c, voice, tx, text(f, 'note'), user.id, placeNow());
		return { ok: `${c}: voice ${voice}, text ${tx}.` };
	},
	global: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const now = placeNow();
		const key = text(f, 'key', 6);
		const value = text(f, 'value', 10);
		if (key === 'voice' && (VOICE_SWITCHES as readonly string[]).includes(value)) setSwitch('voice', value as VoiceSwitch, user.id, now);
		else if (key === 'place' && (PLACE_SWITCHES as readonly string[]).includes(value)) setSwitch('place', value as PlaceSwitch, user.id, now);
		else return fail(400, { error: 'Pick a switch and a value.' });
		logAction(user.id, key as 'voice' | 'place', null, null, value, now);
		const effective = key === 'voice' ? voiceSwitch() : placeSwitch();
		return { ok: effective === value ? `${key} is ${value}.` : `${key} set to ${value}, but JAPA_VOICE holds it at ${effective}.` };
	},
	erase: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		if (f.get('confirm') !== 'yes') return fail(400, { error: 'Tick the box to confirm.' });
		const r = eraseAccount(text(f, 'handle', 40), user.id, placeNow());
		if (!r) return fail(400, { error: 'No account with that handle.' });
		return { ok: `Erased @${r.account.handle}'s place chats: ${r.dropped} messages and ${r.reports} reports.` };
	},
	appeal: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const how = text(f, 'how', 10);
		if (how !== 'kept' && how !== 'reversed') return fail(400, { error: 'Kept or reversed?' });
		if (!appealAnswered(text(f, 'code', 24), how, user.id, placeNow())) return fail(400, { error: 'Which code?' });
		return { ok: 'Appeal recorded.' };
	}
};

