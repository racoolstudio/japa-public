import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { createSession, HANDLE_RE, reservedHandle } from '#lib/server/auth.ts';
import { createPlayer } from '#lib/server/players.ts';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { inboxOwner, setEmailKey } from '#lib/server/emailKey.ts';
import { SIGNUP } from '#lib/server/publicLimits.ts';
import { dropPending, googleOn, pendingId } from '#lib/server/google.ts';
import { signupsOpen } from '#lib/server/gameSwitches.ts';
import { SIGNUPS_PAUSED } from '#lib/gameControls.ts';
import { dropPendingRow, linkSub, pendingOf, userOfSub } from '#lib/server/googleStore.ts';
import { maskEmail } from '#lib/server/verifyPure.ts';
import * as env from '$app/env/private';
import { dev } from '$app/env';
import { sql } from 'drizzle-orm';
import { adultFrom } from '#lib/game/engine.ts';
import { TRAITS, TRAIT_COUNT } from '#lib/game/config.ts';
import { parseOrigin } from '#lib/game/origins.ts';
import { DEFAULT_LOOK, isFree, normalizeLook } from '#lib/game/avatar.ts';

/**
 * /signup/google: a person Google just identified who has no account yet chooses a handle and answers the same one age
 * question as /signup (the same 18+ rules, the same checks, the same limits). The Google identity waits server side
 * (google_pending, 15 minutes); the page shows the name and a masked address, and nothing about it is in the URL. The
 * account is made verified (Google proved the address), with the Google id and no password.
 */
const DREAMS = ['uk', 'ca', 'us', 'stay'] as const;
const UNDER18_COOKIE = 'japa_u18';
const UNDER18 = 'Japa accounts are for people aged 18 and over. Come back when you are 18. The Japa score quiz is open to everyone.';

export const load: PageServerLoad = ({ cookies, locals }) => {
	if (!googleOn()) error(404, 'Not found');
	if (locals.user) redirect(303, '/play');
	// the owner's sign-ups switch (/admin/controls): this page is how a new person arrives, so it says so
	if (!signupsOpen()) return { paused: true as const, who: null };
	const p = pendingOf(pendingId(cookies));
	if (!p) redirect(303, '/login?g=expired');
	return { paused: false as const, who: { name: p.name, masked: maskEmail(p.email) } };
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		if (!googleOn()) error(404, 'Not found');
		if (!signupsOpen()) return fail(503, { error: SIGNUPS_PAUSED, handle: '', birthYear: '' });
		const net = clientNetwork(getClientAddress());
		if (!allow(`signup:${net}`, SIGNUP.perNet.rate, SIGNUP.perNet.burst)) return fail(429, { error: 'Slow down.', handle: '', birthYear: '' });
		const pend = pendingOf(pendingId(cookies));
		if (!pend) redirect(303, '/login?g=expired');
		const f = await request.formData();
		const rawHandle = String(f.get('handle') ?? '').trim();
		const handle = rawHandle.slice(0, 32);
		const born = parseOrigin(String(f.get('origin') ?? 'NG'));
		const cityRaw = String(f.get('city') ?? 'lagos');
		const city = (born === 'NG' && ['lagos', 'abuja', 'ph'].includes(cityRaw) ? cityRaw : 'lagos') as 'lagos' | 'abuja' | 'ph';
		const yearRaw = String(f.get('birthYear') ?? '').trim().slice(0, 8);
		const birthYear = /^\d{1,4}$/.test(yearRaw) ? yearRaw : '';
		const back = { handle, birthYear };
		if (cookies.get(UNDER18_COOKIE)) return fail(400, { error: UNDER18, ...back });
		if (!HANDLE_RE.test(rawHandle)) return fail(400, { error: 'Handle: 3 to 16 letters, numbers or underscores.', ...back });
		if (reservedHandle(rawHandle)) return fail(400, { error: 'That handle is kept for the Japa team. Pick another one.', ...back });
		const traitPick = [...new Set(f.getAll('trait').map(String).filter((t) => Object.hasOwn(TRAITS, t)))];
		if (traitPick.length !== TRAIT_COUNT) return fail(400, { error: `Pick exactly ${TRAIT_COUNT} traits.`, ...back });
		// the same age question as signup (Wave 0.3): only the moment 18 arrives is kept, never the year
		const age = !yearRaw && dev ? undefined : adultFrom(Number(yearRaw), f.get('had18') === '1' ? true : undefined, Date.now());
		if (age === null) return fail(400, { error: 'Year you were born: four digits, like 1999.', ...back });
		if (age === 'ask') return fail(400, { error: 'Have you had your 18th birthday this year? Tick the box to say so.', ...back, askHad18: true });
		if (age && !age.adult) {
			cookies.set(UNDER18_COOKIE, '1', { path: '/signup', httpOnly: true, sameSite: 'lax', secure: !dev && !/^http:\/\//i.test(env.ORIGIN ?? ''), maxAge: 3600 });
			dropPending(cookies);
			dropPendingRow(pend.id);
			return fail(400, { error: UNDER18, handle, birthYear: '' });
		}
		if (db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.handle}) = lower(${handle})`).get()) return fail(400, { error: 'That handle is already living here. Pick another one.', ...back });
		const dreamRaw = String(f.get('dream') ?? 'uk');
		const dream = (DREAMS as readonly string[]).includes(dreamRaw) ? (dreamRaw as (typeof DREAMS)[number]) : null;
		const raw: Record<string, unknown> = {};
		for (const k of ['body', 'face', 'eyes', 'brows', 'mouth', 'hair', 'hairColor', 'beard', 'top', 'topColor', 'fabric', 'bottom', 'bottomColor', 'shoes', 'hat', 'glasses', 'jewelry', 'hijabColor', 'hijabFabric']) raw[k] = String(f.get(k) ?? '');
		raw.skin = Number(f.get('skin') ?? 3);
		const look = normalizeLook(raw);
		for (const slot of ['top', 'bottom', 'shoes', 'hat', 'glasses', 'jewelry'] as const) if (!isFree(look[slot])) look[slot] = DEFAULT_LOOK[slot];
		if (!allow('signup:site', SIGNUP.site.rate, SIGNUP.site.burst)) return fail(429, { error: 'Lots of people are moving in right now. Try again in a minute.', ...back });
		const now = Date.now();
		const carry = age ? { adultAt: age.adultAt } : null;
		let userId: number | null = null;
		try {
			userId = db.transaction(() => {
				if (db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.handle}) = lower(${handle})`).get()) return null;
				// the inbox became somebody's while this form was open: the sign-in must start again (it will link them)
				if (inboxOwner(pend.email)) return -1;
				const user = db.insert(schema.users).values({ email: pend.email, handle, passwordHash: '', verified: 1, verifyToken: null, createdAt: now, lastSeenAt: now, source: 'google' }).returning({ id: schema.users.id }).get();
				setEmailKey(user.id, pend.email);
				linkSub(user.id, pend.sub);
				createPlayer(user.id, handle, city, dream, traitPick.slice(0, TRAIT_COUNT), look, null, carry, born);
				return user.id;
			});
		} catch (e) {
			if (e instanceof Error && /UNIQUE constraint failed: users\.(google_sub|handle)/.test(e.message)) {
				const sub = userOfSub(pend.sub);
				if (sub) {
					dropPending(cookies);
					dropPendingRow(pend.id);
					createSession(sub, cookies);
					redirect(303, '/play');
				}
				return fail(400, { error: 'That handle is already living here. Pick another one.', ...back });
			}
			throw e;
		}
		if (userId === null) return fail(400, { error: 'That handle is already living here. Pick another one.', ...back });
		if (userId < 0) {
			dropPending(cookies);
			dropPendingRow(pend.id);
			redirect(303, '/login?g=failed');
		}
		dropPending(cookies);
		dropPendingRow(pend.id);
		createSession(userId, cookies);
		redirect(303, '/play?welcome=1');
	}
};
