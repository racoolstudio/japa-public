import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { tokenFresh } from '#lib/server/auth.ts';
import { safeNext } from '#lib/server/verify.ts';

const ownerOf = (token: string) => (token && tokenFresh(token) ? db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.verifyToken, token)).get() : undefined);

// GET only looks: mail scanners open links, so the token is spent by the button (POST), not by the visit.
// `next` is the page the player asked for the link from (safeNext: a path on this site, else /play).
export const load: PageServerLoad = ({ url, locals }) => {
	const token = url.searchParams.get('token') ?? '';
	return { token: ownerOf(token) ? token : '', next: safeNext(url.searchParams.get('next')), loggedIn: !!locals.user, verified: !!locals.user?.verified };
};

export const actions: Actions = {
	default: async ({ request }) => {
		const f = await request.formData();
		const token = String(f.get('token') ?? '');
		const next = safeNext(f.get('next'));
		const user = ownerOf(token);
		if (!user) return fail(400, { dead: true, next });
		db.update(schema.users).set({ verified: 1, verifyToken: null }).where(eq(schema.users.id, user.id)).run();
		return { verified: true, next };
	}
};
