/**
 * Grants (or removes) /admin for one account, straight in SQLite. Only a verified email can be made admin:
 * anyone can type any address at signup, so ADMIN_EMAILS alone is not proof.
 *   pnpm exec tsx scripts/make-admin.ts <handle or email>          make admin
 *   pnpm exec tsx scripts/make-admin.ts <handle or email> --revoke remove admin
 * Uses DATABASE_URL (default ./data/japa.db).
 */
import Database from 'better-sqlite3';

const [who, flag] = process.argv.slice(2);
if (!who) throw new Error('usage: pnpm exec tsx scripts/make-admin.ts <handle or email> [--revoke]');
const revoke = flag === '--revoke';
const db = new Database(process.env.DATABASE_URL ?? './data/japa.db');
const user = db.prepare('select id, handle, email, verified from users where lower(handle) = lower(?) or lower(email) = lower(?)').get(who, who) as
	| { id: number; handle: string; email: string; verified: number }
	| undefined;
if (!user) throw new Error(`no account for "${who}"`);
if (!revoke && !user.verified) throw new Error(`@${user.handle} has not verified ${user.email} yet. Verify first, then run this again.`);
db.prepare('update users set is_admin = ? where id = ?').run(revoke ? 0 : 1, user.id);
console.log(`${revoke ? 'revoked admin from' : 'made admin:'} @${user.handle} <${user.email}>`);
