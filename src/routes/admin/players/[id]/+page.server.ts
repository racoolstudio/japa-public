import { error, fail, redirect, type Cookies } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import * as env from '$app/env/private';
import { allow } from '#lib/server/ratelimit.ts';
import { adminGate } from '#lib/server/adminGate.ts';
import { SUPPORT_EMAIL } from '#lib/server/gameBan.ts';
import { LIMITS } from '#lib/server/adminPlayers.ts';
import { banPlayer, eraseAccount, fixCash, logoutEverywhere, logView, playerView, sendReset, unbanPlayer, type Result } from '#lib/server/adminPlayers.ts';

/**
 * /admin/players/<user id>: one player. Their account, their game, their chat restrictions, the reports against them, the
 * admin actions on them, and the actions: ban and unban from the game, log out everywhere, send a password reset, fix cash,
 * erase the account. Each needs the confirm button ("Yes, ...") and a reason, checked here and not only in the browser, and
 * each is a row in mod_actions with before and after. Opening this page is itself logged (who, whom, when). Admins only (404
 * for everyone else); the 12-hour step-up has already run in hooks.server.ts. No "make admin" exists here: admin is server-only.
 */
const guard = (locals: App.Locals, cookies: Cookies) => {
	if (!locals.user?.isAdmin) error(404, 'Not found');
	// the 12-hour step-up again, here and not only in hooks.server.ts (which decides by route and decoded path): a stale login
	// can neither read a player nor act on one, whatever the spelling of the address
	if (adminGate(locals.user, cookies) !== 'ok') error(403, 'Confirm your password to open admin.');
	return locals.user;
};
const idOf = (raw: string | undefined): number => (/^\d{1,9}$/.test(raw ?? '') ? Number(raw) : 0);

export const load: PageServerLoad = ({ locals, params, cookies }) => {
	const admin = guard(locals, cookies);
	const id = idOf(params.id);
	const view = id ? playerView(id) : null;
	if (!view) error(404, 'No such player');
	logView(admin.id, id);
	return { view, support: SUPPORT_EMAIL, reasonMin: LIMITS.reasonMin, reasonMax: LIMITS.reasonMax };
};

const text = (f: FormData, k: string, max = 300) => String(f.get(k) ?? '').slice(0, max);
const verdict = (which: string, r: Result) => ('error' in r ? fail(400, { error: r.error, which }) : { ok: r.ok, which });

/** one action: the admin, the player from the address, the form; a slow-down so a stuck key cannot write a hundred rows */
function act(which: string, run: (admin: number, id: number, f: FormData, confirm: boolean) => Result | Promise<Result> | ReturnType<typeof eraseAccount>) {
	return async ({ request, locals, params, cookies }: { request: Request; locals: App.Locals; params: { id: string }; cookies: Cookies }) => {
		const admin = guard(locals, cookies);
		if (!allow(`admp:act:${admin.id}`, 0.5, 10)) return fail(429, { error: 'Slow down a little, then try again.', which });
		const id = idOf(params.id);
		if (!id) error(404, 'No such player');
		const f = await request.formData();
		const r = await run(admin.id, id, f, f.get('confirm') === 'yes');
		if (which === 'erase' && 'ref' in r) redirect(303, `/admin/players?erased=${r.ref.slice(7, 15)}`);
		return verdict(which, r as Result);
	};
}

export const actions: Actions = {
	ban: act('ban', (a, id, f, c) => banPlayer(a, id, text(f, 'reason'), c)),
	unban: act('unban', (a, id, f, c) => unbanPlayer(a, id, text(f, 'reason'), c)),
	logout: act('logout', (a, id, f, c) => logoutEverywhere(a, id, text(f, 'reason'), c)),
	reset: act('reset', (a, id, f, c) => sendReset(a, id, text(f, 'reason'), c, env.ORIGIN ?? 'http://localhost:5173')),
	cash: act('cash', (a, id, f, c) => fixCash(a, id, text(f, 'amount', 24), text(f, 'cur', 8), text(f, 'reason'), c)),
	erase: act('erase', (a, id, f, c) => eraseAccount(a, id, text(f, 'typed', 40), text(f, 'reason'), c))
};
