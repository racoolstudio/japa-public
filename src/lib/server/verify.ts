/**
 * Email verification helpers (the verify banner, the Me page, /verify): the masked address a page shows, the safe
 * return path of the link, and the correction of a wrong address before it is verified. Server only.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from './db/index.ts';
import { newToken, normalizeEmail, validEmail } from './auth.ts';
import { clashNote, emailClaimOf, emailKey, inboxOwner, placeholderEmail, setEmailClaim, setEmailKey } from './emailKey.ts';
import { sendMail } from './mail.ts';
import { maskEmail, safeNext, verifyLinkFor } from './verifyPure.ts';
import { allow } from './ratelimit.ts';
import { SIGNUP } from './publicLimits.ts';

export { maskEmail, safeNext, verifyLinkFor } from './verifyPure.ts';

/** the address mail goes to for this account, masked: a life on a taken inbox shows what it typed (its claim) */
export function maskedFor(user: { id: number; email: string }): string {
	return maskEmail(emailClaimOf(user.id) ?? user.email);
}

export type ChangeEmail = { ok: true; masked: string } | { ok: false; error: string; status: number };

/**
 * "Wrong email? Change it": an account that has NOT verified takes a new address, with signup's rules (a deliverable
 * address, one account per inbox, the same answer whether or not the inbox is taken: EMAIL-ENUM, the owner of a taken
 * inbox gets the clash note and this life keeps a placeholder it can never verify). Rate limits per account and per
 * network. A verified email is never changed here. The new address gets a new link; the old link dies with the old token.
 */
export function changeUnverifiedEmail(user: { id: number; handle: string; email: string; verified: boolean }, rawEmail: unknown, net: string, origin: string, next?: string): ChangeEmail {
	if (user.verified) return { ok: false, error: 'A verified email cannot be changed here.', status: 400 };
	if (!allow(`email-change:${user.id}`, 1 / 60, 6)) return { ok: false, error: 'Too many changes. Wait a few minutes.', status: 429 };
	if (!allow(`email-change-net:${net}`, 0.2, 12)) return { ok: false, error: 'Slow down.', status: 429 };
	const email = String(rawEmail ?? '').trim().toLowerCase();
	if (!validEmail(email)) return { ok: false, error: 'That email does not look right.', status: 400 };
	const current = emailClaimOf(user.id) ?? user.email.toLowerCase();
	if (normalizeEmail(current) === normalizeEmail(email)) return { ok: false, error: 'That is the email on this account already. Send the link to it instead.', status: 400 };
	const made = db.transaction(() => {
		const row = db.select({ verified: schema.users.verified }).from(schema.users).where(eq(schema.users.id, user.id)).get();
		if (!row || row.verified === 1) return null;
		const owner = inboxOwner(email);
		const token = owner ? null : newToken();
		const address = owner ? placeholderEmail() : email;
		db.update(schema.users).set({ email: address, verifyToken: token }).where(eq(schema.users.id, user.id)).run();
		setEmailKey(user.id, address);
		setEmailClaim(user.id, owner ? email : null);
		return { owner, token };
	});
	if (!made) return { ok: false, error: 'A verified email cannot be changed here.', status: 400 };
	if (made.owner) {
		if (allow(`signup-clash:${emailKey(email)}`, SIGNUP.clashMail.rate, SIGNUP.clashMail.burst)) void sendMail(made.owner.email, 'Someone tried to sign up with your email', clashNote(made.owner.handle, user.handle, origin), { kind: 'notice' }).catch(() => {});
	} else {
		const link = verifyLinkFor(origin, made.token!, next);
		void sendMail(email, 'Verify your Japa account', `<p>Welcome, @${user.handle}. Verify your email so your score counts on the leaderboards.</p><p><a href="${link}">${link}</a></p>`, { kind: 'verify' }).catch(() => {});
	}
	return { ok: true, masked: maskEmail(email) };
}
