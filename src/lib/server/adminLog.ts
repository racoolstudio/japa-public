import { sqlite } from './db/index.ts';

/**
 * One row in the moderators' log (mod_actions) for an admin action that is not a place-chat one: who (admin user id, 0 for
 * the system), what (a short word such as 'ad-status' or 'password-reset'), which account it touched, a reference, and a
 * note holding the before and after in plain words ("new -> replied"). Never a password, a token or the words of a message.
 * placechat/mod.ts logAction does the same for the place-chat actions, with its own typed list of words; this one takes any
 * word so a new admin tool does not have to edit that list.
 */
const q = sqlite.prepare('INSERT INTO mod_actions (admin_user_id, action, target_user_id, case_ref, note, at) VALUES (?, ?, ?, ?, ?, ?)');

export function logAdmin(adminUserId: number, action: string, targetUserId: number | null, caseRef: string | null, note: string | null, now = Date.now()): void {
	q.run(adminUserId, action.slice(0, 40), targetUserId, caseRef ? caseRef.slice(0, 60) : null, note ? note.slice(0, 300) : null, now);
}
