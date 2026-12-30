import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { destroyAllSessions, destroySession } from '#lib/server/auth.ts';

export const load: PageServerLoad = ({ locals }) => {
	if (!locals.user) redirect(303, '/');
	return { handle: locals.user.handle };
};

export const actions: Actions = {
	// everywhere=1 also ends every other device's session (lost phone, shared laptop)
	default: async ({ cookies, locals, request }) => {
		const everywhere = (await request.formData().catch(() => null))?.get('everywhere') === '1';
		if (everywhere && locals.user) destroyAllSessions(locals.user.id, cookies);
		else destroySession(cookies);
		redirect(303, '/');
	}
};
