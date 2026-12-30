import webpush from 'web-push';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { and, desc, eq, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import * as env from '$app/env/private';
import { db, ensureColumn, schema, sqlite } from './db';
import { noticePush } from '#lib/game/houses.ts';
import type { PlayerState } from '#lib/game/types.ts';
import { pruneLedger } from './ledger.ts';

// INJ-2: each subscription remembers the session that turned it on, so logging out of that session ends its alerts.
// Rows from before this column have no session and could never be removed by "log out here": the deploy that adds the
// column also logs everyone out (the __Host- cookie), so drop them once; players switch alerts on again on Me.
if (ensureColumn('push_subs', 'session_id', 'TEXT')) sqlite.exec('DELETE FROM push_subs WHERE session_id IS NULL');
sqlite.exec('CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id)');
sqlite.exec('CREATE INDEX IF NOT EXISTS push_subs_session ON push_subs(session_id)');

type VapidKeys = { publicKey: string; privateKey: string };
const B64URL_KEY = /^[A-Za-z0-9_-]+$/;
const keyBytes = (k: string) => (B64URL_KEY.test(k) ? Buffer.from(k, 'base64url').length : -1);

/**
 * What web-push would throw on, as one readable line, or null (CRASH-3). configProblems() makes it fatal in production
 * so the operator sees "VAPID_SUBJECT must start with mailto: ..." instead of a crash loop from inside web-push.
 */
export function vapidProblem(subject: string, publicKey?: string, privateKey?: string): string | null {
	let u: URL | null = null;
	try {
		u = new URL(subject);
	} catch {
		u = null;
	}
	if (!u || (u.protocol !== 'mailto:' && u.protocol !== 'https:'))
		return `VAPID_SUBJECT must start with mailto: or https: (e.g. mailto:you@yourdomain.com), not "${String(subject).slice(0, 60)}".`;
	if (!!publicKey !== !!privateKey) return 'Set both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY, or neither (then data/vapid.json is used).';
	if (publicKey && keyBytes(publicKey) !== 65) return 'VAPID_PUBLIC_KEY must be URL-safe base64 (no "=") of 65 bytes, as web-push generate-vapid-keys prints it.';
	if (privateKey && keyBytes(privateKey) !== 32) return 'VAPID_PRIVATE_KEY must be URL-safe base64 (no "=") of 32 bytes, as web-push generate-vapid-keys prints it.';
	return null;
}

let keys: VapidKeys | null = null;
let pushOff: string | null = null;

/**
 * The VAPID key pair, set up once. null when push cannot work (a bad setting, a corrupt or unreadable data/vapid.json):
 * that is logged once as "[push] disabled: ..." and the game runs without alerts instead of failing to boot (CRASH-3).
 */
export function vapid(): VapidKeys | null {
	if (keys) return keys;
	if (pushOff) return null;
	const subject = env.VAPID_SUBJECT || 'mailto:admin@example.com';
	try {
		const problem = vapidProblem(subject, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
		if (problem) throw new Error(problem);
		let k: VapidKeys;
		if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
			k = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
		} else {
			const file = './data/vapid.json';
			if (existsSync(file)) {
				let saved: Partial<VapidKeys> | null;
				try {
					saved = JSON.parse(readFileSync(file, 'utf8')) as Partial<VapidKeys> | null;
				} catch (e) {
					throw new Error(`data/vapid.json cannot be read (${(e as Error)?.message ?? e})`);
				}
				k = { publicKey: String(saved?.publicKey ?? ''), privateKey: String(saved?.privateKey ?? '') };
				const bad = vapidProblem(subject, k.publicKey, k.privateKey);
				if (bad) throw new Error(`data/vapid.json does not hold a usable key pair (${bad})`);
			} else {
				k = webpush.generateVAPIDKeys();
				mkdirSync('./data', { recursive: true });
				writeFileSync(file, JSON.stringify(k), { mode: 0o600 });
				console.log('[push] generated VAPID keys into data/vapid.json. Put them in .env for production.');
			}
		}
		webpush.setVapidDetails(subject, k.publicKey, k.privateKey);
		keys = k;
		return k;
	} catch (e) {
		pushOff = (e as Error)?.message ?? String(e);
		console.error(`[push] disabled: ${pushOff}`);
		return null;
	}
}

// Real browsers only ever hand out endpoints on these push services. Anything else is the server being asked to POST somewhere it should not.
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com'];
const PUSH_HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com'];
export const MAX_SUBS_PER_USER = 5;
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export function validPushEndpoint(endpoint: string) {
	if (endpoint.length > 1024) return false;
	let u: URL;
	try {
		u = new URL(endpoint);
	} catch {
		return false;
	}
	if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false;
	const host = u.hostname.toLowerCase();
	return PUSH_HOSTS.includes(host) || PUSH_HOST_SUFFIXES.some((s) => host.endsWith(s));
}

export function validSubscription(sub: unknown): sub is { endpoint: string; keys: { p256dh: string; auth: string } } {
	const s = sub as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
	const { p256dh, auth } = s?.keys ?? {};
	return (
		typeof s?.endpoint === 'string' &&
		validPushEndpoint(s.endpoint) &&
		typeof p256dh === 'string' &&
		p256dh.length <= 128 &&
		B64URL.test(p256dh) &&
		typeof auth === 'string' &&
		auth.length <= 64 &&
		B64URL.test(auth)
	);
}

/**
 * Binds a browser's subscription to this user and this session (INJ-2, AUTHZ-5). Only the browser that holds a
 * subscription knows its endpoint and keys, so presenting them proves it: an endpoint bound to another account moves
 * to this one (the next person on a shared browser), and the old account stops getting alerts there. Keeps the newest
 * few per user.
 */
export function saveSubscription(userId: number, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, sessionId: string | null): 'ok' {
	const existing = db.select({ id: schema.pushSubs.id }).from(schema.pushSubs).where(eq(schema.pushSubs.endpoint, sub.endpoint)).get();
	if (existing) {
		db.update(schema.pushSubs).set({ userId, sessionId, p256dh: sub.keys.p256dh, auth: sub.keys.auth }).where(eq(schema.pushSubs.id, existing.id)).run();
	} else {
		db.insert(schema.pushSubs).values({ userId, sessionId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, createdAt: Date.now() }).run();
	}
	const mine = db.select({ id: schema.pushSubs.id }).from(schema.pushSubs).where(eq(schema.pushSubs.userId, userId)).orderBy(desc(schema.pushSubs.id)).all();
	for (const old of mine.slice(MAX_SUBS_PER_USER)) db.delete(schema.pushSubs).where(eq(schema.pushSubs.id, old.id)).run();
	return 'ok';
}

/** "Turn alerts off" on this browser: the endpoint is the proof (only that browser knows it). Returns how many rows went. */
export function removeSubscription(endpoint: string): number {
	return db.delete(schema.pushSubs).where(eq(schema.pushSubs.endpoint, endpoint)).run().changes;
}
/** Log out here: the alerts this session turned on stop. */
export function forgetPushForSession(sessionId: string): number {
	return db.delete(schema.pushSubs).where(eq(schema.pushSubs.sessionId, sessionId)).run().changes;
}
/** Log out everywhere / new password: no device keeps this account's alerts, except `keepSession`'s (the device that changed the password). */
export function forgetPushForUser(userId: number, keepSession?: string | null): number {
	const others = keepSession ? or(isNull(schema.pushSubs.sessionId), ne(schema.pushSubs.sessionId, keepSession)) : undefined;
	return db.delete(schema.pushSubs).where(others ? and(eq(schema.pushSubs.userId, userId), others) : eq(schema.pushSubs.userId, userId)).run().changes;
}
/** A rotated session (password change) keeps this device's alerts. */
export function movePushToSession(from: string, to: string): number {
	return db.update(schema.pushSubs).set({ sessionId: to }).where(eq(schema.pushSubs.sessionId, from)).run().changes;
}

export async function notifyUser(userId: number, payload: { title: string; body: string; url?: string }) {
	if (!vapid()) return;
	const subs = db.select().from(schema.pushSubs).where(eq(schema.pushSubs.userId, userId)).all();
	await Promise.all(
		subs.map(async (s) => {
			// rows saved before endpoints were checked: drop instead of sending
			if (!validPushEndpoint(s.endpoint)) {
				db.delete(schema.pushSubs).where(eq(schema.pushSubs.id, s.id)).run();
				return;
			}
			try {
				await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
			} catch (e) {
				const status = (e as { statusCode?: number }).statusCode;
				if (status === 404 || status === 410) db.delete(schema.pushSubs).where(eq(schema.pushSubs.id, s.id)).run();
				else console.error('[push] send failed', status);
			}
		})
	);
}

let started = false;
export function startScheduler() {
	if (started) return;
	started = true;
	vapid(); // logs "[push] disabled: ..." once if push cannot work; the scheduler's sends then do nothing
	const run = async () => {
		const now = Date.now();
		// the bank statement keeps 180 days (ledger.ts; at most once an hour, in batches)
		pruneLedger(now);
		const active = now - 7 * 86_400_000;
		const energy = db
			.select({ id: schema.players.id, userId: schema.players.userId, city: schema.players.city })
			.from(schema.players)
			.where(and(isNotNull(schema.players.energyFullAt), lte(schema.players.energyFullAt, now), eq(schema.players.energyNotified, 0), sql`${schema.players.lastTickAt} > ${active}`))
			.limit(200)
			.all();
		for (const p of energy) {
			db.update(schema.players).set({ energyNotified: 1 }).where(eq(schema.players.id, p.id)).run();
			await notifyUser(p.userId, { title: 'Energy full', body: p.city === 'lagos' ? 'Lagos is waiting. Go and hustle.' : 'Shifts are available. Rent is not going to pay itself.', url: '/play' });
		}
		const decisions = db
			.select({ id: schema.players.id, userId: schema.players.userId })
			.from(schema.players)
			.where(and(isNotNull(schema.players.decisionAt), lte(schema.players.decisionAt, now), eq(schema.players.decisionNotified, 0)))
			.limit(200)
			.all();
		for (const p of decisions) {
			db.update(schema.players).set({ decisionNotified: 1 }).where(eq(schema.players.id, p.id)).run();
			await notifyUser(p.userId, { title: 'Something finished', body: 'A shift ended, a decision landed, or a passport is ready. Open the app.', url: '/play' });
		}
		// Japa Houses (PROPERTY-SPEC §1.5): 24 h (÷ TIME_SCALE) before a quit notice ends, once per notice
		const notices = db
			.select({ id: schema.players.id, userId: schema.players.userId, state: schema.players.state })
			.from(schema.players)
			.where(and(isNotNull(schema.players.noticeAt), lte(schema.players.noticeAt, now), eq(schema.players.noticeNotified, 0), sql`${schema.players.lastTickAt} > ${active}`))
			.limit(200)
			.all();
		for (const p of notices) {
			db.update(schema.players).set({ noticeNotified: 1 }).where(eq(schema.players.id, p.id)).run();
			let push: { title: string; body: string } | null = null;
			try {
				push = noticePush(JSON.parse(p.state) as PlayerState);
			} catch {
				/* a bad row: the generic line below */
			}
			await notifyUser(p.userId, { ...(push ?? { title: 'Quit notice', body: 'Quit notice: your landlord takes the room back in 24 hours. Pay what you owe.' }), url: '/play/houses?tab=rent' });
		}
	};
	const timer = setInterval(() => run().catch((e) => console.error('[scheduler]', e)), 60_000);
	// let docker stop / deploys end the process at once instead of waiting out the grace period
	process.once('sveltekit:shutdown', () => clearInterval(timer));
}
