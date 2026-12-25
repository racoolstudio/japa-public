import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	// the email stays on the server: every page's data is sent to the browser (and could be cached)
	const u = locals.user;
	return { user: u ? { id: u.id, handle: u.handle, verified: u.verified, isAdmin: u.isAdmin } : null };
};
