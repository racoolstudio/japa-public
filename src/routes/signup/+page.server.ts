import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { createSession, HANDLE_RE, hashPassword, newToken, reservedHandle, validEmail } from '#lib/server/auth.ts';
import { createPlayer } from '#lib/server/players.ts';
import { sendMail } from '#lib/server/mail.ts';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { clashNote, emailKey, inboxOwner, placeholderEmail, setEmailClaim, setEmailKey } from '#lib/server/emailKey.ts';
import { inheritBan } from '#lib/server/gameBan.ts';
import { FIELD, METRIC, SIGNUP } from '#lib/server/publicLimits.ts';
import * as env from '$app/env/private';
import { dev } from '$app/env';
import { sql } from 'drizzle-orm';
import { adultFrom } from '#lib/game/engine.ts';
import { TRAITS, TRAIT_COUNT } from '#lib/game/config.ts';
import { parseOrigin } from '#lib/game/origins.ts';
import { DEFAULT_LOOK, isFree, normalizeLook } from '#lib/game/avatar.ts';
import { bump, refOk } from '#lib/server/db/metrics.ts';
import { GOOGLE_MESSAGES, googleOn } from '#lib/server/google.ts';
import { signupsOpen } from '#lib/server/gameSwitches.ts';
import { SIGNUPS_PAUSED } from '#lib/gameControls.ts';

const DREAMS = ['uk', 'ca', 'us', 'stay'] as const;
/**
 * Wave 0.3 (owner default 1): Japa accounts are 18+. Someone who says they are under 18 is told so and nothing is stored;
 * this cookie gives the same answer for an hour, so the form is not simply sent again with an older year.
 */
const UNDER18_COOKIE = 'japa_u18';
const UNDER18 = 'Japa accounts are for people aged 18 and over. Come back when you are 18. The Japa score quiz is open to everyone.';
type Dream = (typeof DREAMS)[number];
/** users.source: 'score', 'score:s', 'score:c-refused', 's' or 'c-refused'. Anything else is dropped. */
function sourceOk(v: unknown): string | null {
	if (typeof v !== 'string' || v.length > 24) return null;
	if (v === 'score') return v;
	const rest = v.startsWith('score:') ? v.slice(6) : v;
	return refOk(rest) ? v : null;
}

export const load: PageServerLoad = ({ locals, url, getClientAddress }) => {
	if (locals.user) redirect(303, '/play');
	// prefill from the /score result: /signup?from=score&dream=ca&jpi=62 (and `via`, the link that brought them to the quiz)
	const q = url.searchParams;
	const r = q.get('r');
	if (refOk(r) && allow(`metric:${clientNetwork(getClientAddress())}`, METRIC.perNet.rate, METRIC.perNet.burst)) bump(`ref:${r}`);
	const dreamQ = q.get('dream');
	const dream = (DREAMS as readonly string[]).includes(dreamQ ?? '') ? (dreamQ as Dream) : null;
	const fromScore = q.get('from') === 'score';
	const jpiN = Number(q.get('jpi'));
	const jpi = fromScore && Number.isInteger(jpiN) && jpiN >= 3 && jpiN <= 97 ? jpiN : null;
	const via = q.get('via');
	const source = fromScore ? (refOk(via) ? `score:${via}` : 'score') : refOk(r) ? r : null;
	return { paused: !signupsOpen(), prefill: { dream, jpi, source }, google: googleOn(), googleError: Object.hasOwn(GOOGLE_MESSAGES, q.get('g') ?? '') ? GOOGLE_MESSAGES[q.get('g') ?? ''] : '' };
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		// the owner's sign-ups switch: refused before any work (no hash, no row, no mail)
		if (!signupsOpen()) return fail(503, { error: SIGNUPS_PAUSED, handle: '', email: '', birthYear: '' });
		// per network (an IPv6 /64 is one network), then the whole site: each signup is an argon2 hash and a row on disk
		const net = clientNetwork(getClientAddress());
		if (!allow(`signup:${net}`, SIGNUP.perNet.rate, SIGNUP.perNet.burst)) return fail(429, { error: 'Slow down.', handle: '', email: '', birthYear: '' });
		const f = await request.formData();
		const rawHandle = String(f.get('handle') ?? '').trim();
		const rawEmail = String(f.get('email') ?? '').trim().toLowerCase();
		const password = String(f.get('password') ?? '');
		const born = parseOrigin(String(f.get('origin') ?? 'NG'));
		const cityRaw = String(f.get('city') ?? 'lagos');
		const city = (born === 'NG' && ['lagos', 'abuja', 'ph'].includes(cityRaw) ? cityRaw : 'lagos') as 'lagos' | 'abuja' | 'ph';
		// what the form shows back is bounded too (a 500 KB paste is not sent back to the browser)
		const handle = rawHandle.slice(0, 32);
		const email = rawEmail.slice(0, FIELD.email);
		// the year is sent back on a refusal like handle and email, never stored (Wave 0.3: only the moment 18 arrives is kept)
		const yearRaw = String(f.get('birthYear') ?? '').trim().slice(0, 8);
		const birthYear = /^\d{1,4}$/.test(yearRaw) ? yearRaw : '';
		const back = { handle, email, birthYear };
		if (cookies.get(UNDER18_COOKIE)) return fail(400, { error: UNDER18, ...back });
		if (!HANDLE_RE.test(rawHandle)) return fail(400, { error: 'Handle: 3 to 16 letters, numbers or underscores.', ...back });
		if (reservedHandle(rawHandle)) return fail(400, { error: 'That handle is kept for the Japa team. Pick another one.', ...back });
		// validEmail checks the length before any pattern (no ReDoS, nothing longer than 254 is ever stored)
		if (!validEmail(rawEmail)) return fail(400, { error: 'That email does not look right.', ...back });
		if (password.length < FIELD.password.min) return fail(400, { error: `Password: at least ${FIELD.password.min} characters.`, ...back });
		if (password.length > FIELD.password.max) return fail(400, { error: `Password: at most ${FIELD.password.max} characters.`, ...back });
		// Object.hasOwn: TRAITS['constructor'] and TRAITS['toString'] are truthy on any plain object
		const traitPick = [...new Set(f.getAll('trait').map(String).filter((t) => Object.hasOwn(TRAITS, t)))];
		if (traitPick.length !== TRAIT_COUNT) return fail(400, { error: `Pick exactly ${TRAIT_COUNT} traits.`, ...back });
		// Wave 0.3, the age question (owner default 1: 18+; under-18s cannot save, so no account and nothing stored).
		// Dev only: a form with no year (the e2e helpers before the field existed) makes an account that has not answered
		// yet; the engine keeps the casino, betting and adult nights shut for it until it answers from the HUD.
		const age = !yearRaw && dev ? undefined : adultFrom(Number(yearRaw), f.get('had18') === '1' ? true : undefined, Date.now());
		if (age === null) return fail(400, { error: 'Year you were born: four digits, like 1999.', ...back });
		if (age === 'ask') return fail(400, { error: 'Have you had your 18th birthday this year? Tick the box to say so.', ...back, askHad18: true });
		if (age && !age.adult) {
			cookies.set(UNDER18_COOKIE, '1', { path: '/signup', httpOnly: true, sameSite: 'lax', secure: !dev && !/^http:\/\//i.test(env.ORIGIN ?? ''), maxAge: 3600 });
			return fail(400, { error: UNDER18, handle, email, birthYear: '' });
		}
		// handles are public anyway
		const handleTaken = db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.handle}) = lower(${handle})`).get();
		if (handleTaken) return fail(400, { error: 'That handle is already living here. Pick another one.', ...back });
		const now = Date.now();
		const source = sourceOk(f.get('source'));
		const dreamRaw = String(f.get('dream') ?? 'uk');
		const dream = (['uk', 'ca', 'us', 'stay'].includes(dreamRaw) ? dreamRaw : null) as 'uk' | 'ca' | 'us' | 'stay' | null;
		const traits = traitPick.slice(0, TRAIT_COUNT);
		const raw: Record<string, unknown> = {};
		for (const k of ['body', 'face', 'eyes', 'brows', 'mouth', 'hair', 'hairColor', 'beard', 'top', 'topColor', 'fabric', 'bottom', 'bottomColor', 'shoes', 'hat', 'glasses', 'jewelry', 'hijabColor', 'hijabFabric']) raw[k] = String(f.get(k) ?? '');
		raw.skin = Number(f.get('skin') ?? 3);
		const look = normalizeLook(raw);
		// everyone is born in free clothes; the wardrobe is earned
		for (const slot of ['top', 'bottom', 'shoes', 'hat', 'glasses', 'jewelry'] as const) if (!isFree(look[slot])) look[slot] = DEFAULT_LOOK[slot];
		// the site-wide ceiling only once every check has passed: posts that were going to be refused anyway (a taken
		// handle, a bad field) used to empty it for free, and then real newcomers were turned away
		if (!allow('signup:site', SIGNUP.site.rate, SIGNUP.site.burst)) return fail(429, { error: 'Lots of people are moving in right now. Try again in a minute.', ...back });
		// Hash first (the only await), then check and insert in one synchronous transaction: two parallel
		// signups for 'Ada' and 'ADA' (or one email) can no longer both pass the checks above while the
		// other one hashes. The UNIQUE indexes stay the last line; their error is the same 400, never a 500.
		const passwordHash = await hashPassword(password);
		const taken = { error: 'That handle is already living here. Pick another one.', ...back };
		const carry = age ? { adultAt: age.adultAt } : null;
		/**
		 * EMAIL-ENUM: the answer is the same whether or not this inbox already has a life here (one account per inbox,
		 * ECON-3: name+tag@ and Gmail's dotted spellings are the same inbox). A taken inbox still gets its new life, logged
		 * in, but under a placeholder address it can never verify (emailKey.ts), and the owner gets a note.
		 */
		let made: { userId: number; owner: { handle: string; email: string } | null; verifyToken: string | null } | null;
		try {
			made = db.transaction(() => {
				if (db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.handle}) = lower(${handle})`).get()) return null;
				const owner = inboxOwner(email) ?? null;
				const verifyToken = owner ? null : newToken();
				const address = owner ? placeholderEmail() : email;
				const user = db.insert(schema.users).values({ email: address, handle, passwordHash, verified: 0, verifyToken, createdAt: now, lastSeenAt: now, source }).returning({ id: schema.users.id }).get();
				setEmailKey(user.id, address);
				if (owner) setEmailClaim(user.id, email);
				// the inbox of a banned account: this life is banned too, and createSession below sends the person to /banned (gameBan.ts)
				if (owner) inheritBan(user.id, owner.email, now);
				createPlayer(user.id, handle, city, dream, traits, look, null, carry, born);
				return { userId: user.id, owner, verifyToken };
			});
		} catch (e) {
			// a parallel signup took the handle (or, very rarely, the inbox key) between the check and the insert
			if (e instanceof Error && /UNIQUE constraint failed/.test(e.message)) return fail(400, taken);
			throw e;
		}
		if (!made) return fail(400, taken);
		if (source?.startsWith('score')) bump('score:signup');
		createSession(made.userId, cookies);
		const origin = env.ORIGIN ?? 'http://localhost:5173';
		// never awaited and never thrown: a mail outage must not crash the process (CRASH-1), nor show in the answer
		if (made.owner) {
			if (allow(`signup-clash:${emailKey(email)}`, SIGNUP.clashMail.rate, SIGNUP.clashMail.burst))
				// to the address the account signed up with (a +tag spelling is not always the same mailbox outside Gmail)
				void sendMail(made.owner.email, 'Someone tried to sign up with your email', clashNote(made.owner.handle, handle, origin), { kind: 'notice' }).catch(() => {});
		} else {
			const link = `${origin}/verify?token=${made.verifyToken}`;
			void sendMail(email, 'Verify your Japa account', `<p>Welcome, @${handle}. Verify your email so your score counts on the leaderboards.</p><p><a href="${link}">${link}</a></p>`, { kind: 'welcome', net }).catch(() => {});
		}
		redirect(303, '/play?welcome=1');
	}
};
