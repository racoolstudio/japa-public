import { randomBytes } from 'node:crypto';
import { ensureColumn, sqlite } from './db/index.ts';
import { normalizeEmail } from './auth.ts';

/**
 * One account per inbox (ECON-3). users.email keeps the address as typed (lower-cased): that is where mail goes.
 * users.email_key holds the normalised form (normalizeEmail: lower-case, no +tag, Gmail dots folded, googlemail →
 * gmail) under a UNIQUE index, so name+1@gmail.example and n.a.m.e@googlemail.example are the same inbox to signup.
 *
 * The column lives here rather than in schema.ts so no other query depends on it: it is added on first use (signup
 * imports this module), and older rows are filled in once, oldest account first. Two old accounts that share an
 * inbox keep working; only the older one holds the key, so neither can be cloned again.
 */
ensureColumn('users', 'email_key', 'TEXT');
{
	const rows = sqlite.prepare('SELECT id, email FROM users WHERE email_key IS NULL ORDER BY id').all() as { id: number; email: string }[];
	if (rows.length) {
		const held = sqlite.prepare('SELECT 1 FROM users WHERE email_key = ?');
		const put = sqlite.prepare('UPDATE users SET email_key = ? WHERE id = ?');
		let clashes = 0;
		sqlite.transaction(() => {
			for (const r of rows) {
				const key = normalizeEmail(r.email);
				if (held.get(key)) clashes++;
				else put.run(key, r.id);
			}
		})();
		console.log(`[db] users.email_key filled for ${rows.length - clashes} account(s)${clashes ? `; ${clashes} older duplicate inbox(es) left without a key` : ''}`);
	}
}
sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users(email_key)');

export { normalizeEmail as emailKey };

/**
 * EMAIL-ENUM: signup answers the same whether or not an email already has an account here. When it has one, the new life
 * is still born and logged in, but the address stays with the account that owns it: the new account's users.email is a
 * placeholder no mail can go to (no dot in the domain, so validEmail refuses it), the address it typed is kept in
 * users.email_claim, and it can never verify. The owner gets a note instead. Logging in by email only finds verified
 * accounts (routes/login), so neither a fresh account nor such a claim can be told apart by trying to log in with the
 * address. One inbox still has one verified account (ECON-3): only verified accounts send money, vote or rank.
 */
ensureColumn('users', 'email_claim', 'TEXT');
/** a unique address that is not one: nothing is ever mailed to it */
export const placeholderEmail = () => `${randomBytes(12).toString('hex')}@claim`;
const claimStmt = sqlite.prepare('SELECT email_claim AS c FROM users WHERE id = ?');
/** the address an account typed at signup when that inbox already had an account, else null */
export function emailClaimOf(userId: number): string | null {
	return (claimStmt.get(userId) as { c: string | null } | undefined)?.c ?? null;
}
/** the note to an inbox's owner when a new life signs up with it (signup, and Resend from such a life) */
export function clashNote(ownerHandle: string, newHandle: string, origin: string): string {
	const login = `${origin}/login`;
	return `<p>Somebody started a new Japa life, @${newHandle}, with this email. This email already belongs to your account, @${ownerHandle}, so @${newHandle} cannot use it.</p><p>If it was you, log in as @${ownerHandle} here: <a href="${login}">${login}</a>. If not, ignore this: nothing changes for you.</p>`;
}
const setClaimStmt = sqlite.prepare('UPDATE users SET email_claim = ? WHERE id = ?');
/** inside the signup transaction (null: the account has a real address of its own, "Wrong email? Change it") */
export function setEmailClaim(userId: number, email: string | null) {
	setClaimStmt.run(email, userId);
}

const takenStmt = sqlite.prepare('SELECT handle, email FROM users WHERE email = ? OR email_key = ? LIMIT 1');
/** The account that already owns this inbox (by the address itself or its normalised key), if any, with the address it signed up with. */
export function inboxOwner(email: string): { handle: string; email: string } | undefined {
	return takenStmt.get(email, normalizeEmail(email)) as { handle: string; email: string } | undefined;
}

const setStmt = sqlite.prepare('UPDATE users SET email_key = ? WHERE id = ?');
/** Stores the key for a new account. Run it inside the signup transaction: a clash throws "UNIQUE constraint failed: users.email_key". */
export function setEmailKey(userId: number, email: string) {
	setStmt.run(normalizeEmail(email), userId);
}
