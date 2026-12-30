import { fail, redirect, type Actions } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { actions as playActions, HOME_GLOBAL } from '../actions.ts';
import { addFeed, withPlayer } from '#lib/server/players.ts';
import { allow } from '#lib/server/ratelimit.ts';
import { HOME } from '#lib/game/home.ts';
import { HomeError, parseHomeAction, roomView } from '#lib/game/room.ts';
import { actHome } from '#lib/game/engine.ts';
import { GameError, type LogLine } from '#lib/game/types.ts';
import { editorHome, homeCtx, prepareHome, sealHome, type EditorHome } from './home.server.ts';

/**
 * /play/home: the room designer (HOME-SPEC §6.7). The load migrates and syncs the home inside the
 * players.ts transaction (tick + save), so the editor always starts from the saved room.
 */
export const load: PageServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/login?next=${encodeURIComponent(url.pathname)}`);
	const r = withPlayer(locals.user.id, (p, ctx) => {
		const s = prepareHome(p);
		const logs = sealHome(s);
		return { home: editorHome(s, homeCtx(p, ctx)), logs };
	});
	if (r.result.logs.length) addFeed(r.p.id, r.result.logs, Date.now());
	return { home: r.result.home, notes: r.result.logs };
};

/** A fresh snapshot after a refused edit (the refused transaction rolled back). Best effort: if even the
 * reload is refused (detained, mid-move, a bad save), the player still gets the refusal message, never a 500. */
function freshHome(userId: number): EditorHome | null {
	try {
		return withPlayer(userId, (p, ctx) => {
			const s = prepareHome(p);
			sealHome(s);
			return editorHome(s, homeCtx(p, ctx));
		}).result;
	} catch (e) {
		if (e instanceof GameError || e instanceof HomeError) return null;
		throw e;
	}
}

export const actions: Actions = {
	...playActions,
	/**
	 * The editor's one endpoint (§5.2): a single `json` field of at most 4,096 characters holding a
	 * homeEdit, homeSell, homeTidy or japaSale. Its own rate-limit bucket (2/s, burst 8), so editing
	 * never eats into ?/act. 400 for a refused plan, 409 with the fresh room for a stale `rev`.
	 */
	home: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		// DOS-7: the editor save shares the all-accounts home bucket with ?/act, so many accounts cannot queue room work together
		if (!allow(`home:${user.id}`, 2, 8) || !allow(HOME_GLOBAL.key, HOME_GLOBAL.rate, HOME_GLOBAL.burst)) return fail(429, { error: 'Too fast. Even Lagos has traffic.', t: Date.now() });
		// refuse a big body before parsing it: 4,096 characters of json (at most 3 bytes each) plus the multipart frame
		const len = Number(request.headers.get('content-length') ?? 0);
		if (len > HOME.ops.jsonChars * 3 + 1024) return fail(400, { error: 'Bad plan.', t: Date.now() });
		let raw: FormDataEntryValue | null = null;
		try {
			const f = await request.formData();
			const keys = [...f.keys()];
			if (keys.length === 1 && keys[0] === 'json') raw = f.get('json');
		} catch {
			raw = null;
		}
		if (typeof raw !== 'string' || raw.length > HOME.ops.jsonChars) return fail(400, { error: 'Bad plan.', t: Date.now() });
		let action;
		try {
			action = parseHomeAction(raw);
		} catch (e) {
			if (e instanceof GameError) return fail(400, { error: e.message, t: Date.now() });
			throw e;
		}
		// the legacy quick buy stays on ?/act (§5.2)
		if (action.type === 'buyFurniture') return fail(400, { error: 'Bad plan.', t: Date.now() });
		try {
			const r = withPlayer(user.id, (p, ctx) => {
				const s = prepareHome(p);
				// the engine's one home path (also behind ?/act): validate on a clone, commit, cap and score
				const { logs, ids } = actHome(s, action, ctx);
				logs.push(...sealHome(s));
				const hctx = homeCtx(p, ctx);
				return { logs: logs as LogLine[], ids, home: editorHome(s, hctx), room: roomView(s, { now: ctx.now, policy: hctx.policy }) };
			});
			addFeed(r.p.id, r.result.logs, Date.now());
			return { ok: true, logs: [...r.logs, ...r.result.logs], ids: r.result.ids, room: r.result.room, home: r.result.home, t: Date.now() };
		} catch (e) {
			if (e instanceof HomeError && e.status === 409) {
				const home = freshHome(user.id);
				return fail(409, { error: e.message, room: home?.view ?? null, home, t: Date.now() });
			}
			if (e instanceof GameError || e instanceof HomeError) {
				const home = freshHome(user.id);
				return fail(400, { error: e.message, room: home?.view ?? null, home, t: Date.now() });
			}
			throw e;
		}
	}
};
