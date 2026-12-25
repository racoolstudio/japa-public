import { expect, request as pwRequest, test, type APIRequestContext } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'node:path';
import { PASSWORD, ROOT, uniqueHandle } from './helpers';

/**
 * Security package "auth-ratelimit-mail-push" (docs/SECURITY-AUDIT.md), the parts the dev server can show. The dev
 * server runs RATE_LIMIT=off with no mail key, so the limiter, the mail caps, the crash guard and the production config
 * checks are proven by .qa/secfix/auth-ratelimit-mail-push/harness/test.ts (before/after, 63 checks); this spec drives
 * the real routes: the email check no longer freezes the server, and push alerts follow logins (INJ-2, AUTHZ-5).
 */

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const TRAITS = ['hustler', 'lazybone'];

const dbRows = (sql: string, ...args: unknown[]) => {
	const db = new Database(path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		return db.prepare(sql).all(...args) as Record<string, unknown>[];
	} finally {
		db.close();
	}
};
const subsOf = (handle: string) =>
	dbRows('SELECT p.endpoint AS endpoint, p.session_id AS sessionId FROM push_subs p JOIN users u ON u.id = p.user_id WHERE lower(u.handle) = lower(?) ORDER BY p.id', handle) as { endpoint: string; sessionId: string | null }[];

async function browser(): Promise<APIRequestContext> {
	// Accept: text/html makes form actions answer like a browser form post (303 + Location), not SvelteKit's JSON
	return pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { Origin: BASE, Accept: 'text/html' } });
}
const form = (o: Record<string, string | string[]>) => {
	const p = new URLSearchParams();
	for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
	return p.toString();
};
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

async function signupApi(ctx: APIRequestContext, handle: string, email?: string) {
	const res = await ctx.post('/signup', { headers: FORM, data: form({ handle, email: email ?? `${handle}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', trait: TRAITS, birthYear: '1994' }), maxRedirects: 0 });
	expect(res.status(), await res.text()).toBe(303);
	expect(res.headers().location).toContain('/play');
}
async function loginApi(ctx: APIRequestContext, handle: string) {
	const res = await ctx.post('/login', { headers: FORM, data: form({ who: handle, password: PASSWORD }), maxRedirects: 0 });
	expect(res.status(), await res.text()).toBe(303);
}
async function logoutApi(ctx: APIRequestContext, everywhere = false) {
	const res = await ctx.post('/logout', { headers: FORM, data: form(everywhere ? { everywhere: '1' } : {}), maxRedirects: 0 });
	expect(res.status()).toBe(303);
}
const endpoint = (tag: string) => `https://fcm.googleapis.com/fcm/send/e2e-sec-${tag}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
async function subscribe(ctx: APIRequestContext, ep: string) {
	const res = await ctx.post('/api/push/subscribe', { data: { endpoint: ep, keys: { p256dh: 'BPk' + 'q'.repeat(84), auth: 'abcdefghijklmnopqrstuv' } } });
	return { status: res.status(), body: await res.json().catch(() => null) };
}

test('a huge crafted email is answered at once and does not stall other players (EMAIL-REDOS)', async () => {
	const ctx = await browser();
	const evil = 'a@' + '.'.repeat(200_000) + '@';
	const t0 = Date.now();
	const post = ctx.post('/advertise', { headers: { ...FORM, Accept: 'application/json', 'x-sveltekit-action': 'true' }, data: form({ business: 'probe', email: evil, slot: 'stats', message: '' }) }).then((r) => ({ status: r.status(), ms: Date.now() - t0 }));
	await new Promise((r) => setTimeout(r, 30));
	const t1 = Date.now();
	const other = await ctx.get('/robots.txt').then((r) => ({ status: r.status(), ms: Date.now() - t1 }));
	const p = await post;
	expect(p.status).toBeLessThan(500);
	expect(p.ms).toBeLessThan(2_000);
	expect(other.status).toBe(200);
	expect(other.ms).toBeLessThan(1_000);
	await ctx.dispose();
});

test('push alerts follow the login: log out ends this device, log out everywhere ends all, a shared browser moves over (INJ-2, AUTHZ-5)', async () => {
	test.setTimeout(120_000);
	const a = uniqueHandle('spa');
	const b = uniqueHandle('spb');
	const phone = await browser();
	const laptop = await browser();
	await signupApi(phone, a);
	await loginApi(laptop, a);

	const e1 = endpoint('phone');
	const e2 = endpoint('laptop');
	expect((await subscribe(phone, e1)).status).toBe(200);
	expect((await subscribe(laptop, e2)).status).toBe(200);
	let rows = subsOf(a);
	expect(rows.map((r) => r.endpoint)).toEqual([e1, e2]);
	expect(rows.every((r) => !!r.sessionId)).toBe(true);
	expect(rows[0].sessionId).not.toBe(rows[1].sessionId);

	// the profile page still loads and knows this login has alerts on
	const me = await phone.get('/play/me');
	expect(me.status()).toBe(200);

	// log out here: only this device's alerts end
	await logoutApi(phone);
	expect(subsOf(a).map((r) => r.endpoint)).toEqual([e2]);

	// back in on the phone, alerts on again; then "log out everywhere" from the laptop ends both
	await loginApi(phone, a);
	expect((await subscribe(phone, e1)).status).toBe(200);
	expect(subsOf(a)).toHaveLength(2);
	await logoutApi(laptop, true);
	expect(subsOf(a)).toHaveLength(0);
	// and the phone's session died too
	const after = await phone.get('/play', { maxRedirects: 0 });
	expect(after.status()).toBe(303);

	// a shared browser: A turns alerts on, then B logs in on the same browser and turns them on: no 409, B owns it now
	const shared = await browser();
	await loginApi(shared, a);
	const e3 = endpoint('shared');
	expect((await subscribe(shared, e3)).status).toBe(200);
	await logoutApi(shared);
	expect(subsOf(a)).toHaveLength(0); // A's logout already ended it here
	await loginApi(shared, a);
	expect((await subscribe(shared, e3)).status).toBe(200);
	const other = await browser();
	await signupApi(other, b);
	const taken = await subscribe(other, e3);
	expect(taken.status).toBe(200);
	expect(taken.body).toEqual({ ok: true });
	expect(subsOf(a)).toHaveLength(0);
	expect(subsOf(b).map((r) => r.endpoint)).toEqual([e3]);

	// turning alerts off by endpoint works without a login (the logout page calls it on the way out)
	const anon = await browser();
	const off = await anon.post('/api/push/unsubscribe', { data: { endpoint: e3 } });
	expect(off.status()).toBe(200);
	expect(subsOf(b)).toHaveLength(0);
	const junk = await anon.post('/api/push/unsubscribe', { data: { endpoint: 'https://evil.example/x' } });
	expect(junk.status()).toBe(400);

	for (const c of [phone, laptop, shared, other, anon]) await c.dispose();
});

test('normal play: the dev cookie keeps its name and "Resend" still sends the verification mail', async () => {
	const ctx = await browser();
	const h = uniqueHandle('spv');
	const res = await ctx.post('/signup', { headers: FORM, data: form({ handle: h, email: `${h}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', trait: TRAITS, birthYear: '1994' }), maxRedirects: 0 });
	expect(res.status()).toBe(303);
	// plain http (dev): no __Host- prefix possible, the old name stays
	expect(res.headersArray().find((x) => x.name.toLowerCase() === 'set-cookie')?.value ?? '').toMatch(/^japa_sid=/);
	const resend = await ctx.post('/play?/resendVerify', { headers: { ...FORM, Accept: 'application/json', 'x-sveltekit-action': 'true' }, data: '' });
	expect(resend.status()).toBe(200);
	expect(await resend.text()).toContain('Verification email sent');
	await ctx.dispose();
});

test('email login opens once the address is verified; a life on a taken inbox answers like any other and cannot verify (EMAIL-ENUM)', async () => {
	test.setTimeout(120_000);
	const a = uniqueHandle('spe');
	const first = await browser();
	await signupApi(first, a);
	const loginAs = async (who: string) => {
		const ctx = await browser();
		const res = await ctx.post('/login', { headers: FORM, data: form({ who, password: PASSWORD }), maxRedirects: 0 });
		await ctx.dispose();
		return res.status();
	};
	// unverified: the handle works, the address does not (so a login try says nothing about whether it was taken)
	expect(await loginAs(a)).toBe(303);
	expect(await loginAs(`${a}@example.test`)).toBe(400);
	const token = (dbRows('SELECT verify_token AS t FROM users WHERE lower(handle) = lower(?)', a)[0]?.t as string) ?? '';
	expect(token.length).toBeGreaterThan(20);
	const verify = await first.post('/verify', { headers: FORM, data: form({ token }), maxRedirects: 0 });
	expect(verify.status()).toBeLessThan(400);
	expect(await loginAs(`${a}@example.test`)).toBe(303);

	// a second life on a +tag spelling of that inbox: the same 303 into the city as a free inbox ...
	const b = uniqueHandle('spf');
	const second = await browser();
	await signupApi(second, b, `${a}+again@example.test`);
	// ... the address stays with @a: @b's row has a placeholder no mail can reach and no verification link
	const row = dbRows('SELECT email, email_claim AS claim, verify_token AS t, verified FROM users WHERE lower(handle) = lower(?)', b)[0] as { email: string; claim: string; t: string | null; verified: number };
	expect(row.email).toMatch(/@claim$/);
	expect(row.claim).toBe(`${a}+again@example.test`);
	expect(row.t).toBeNull();
	expect(row.verified).toBe(0);
	// Resend answers exactly like a real one
	const resend = await second.post('/play?/resendVerify', { headers: { ...FORM, Accept: 'application/json', 'x-sveltekit-action': 'true' }, data: '' });
	expect(resend.status()).toBe(200);
	expect(await resend.text()).toContain('Verification email sent');
	expect(await loginAs(`${a}+again@example.test`)).toBe(400);
	expect(await loginAs(b)).toBe(303);
	await first.dispose();
	await second.dispose();
});
