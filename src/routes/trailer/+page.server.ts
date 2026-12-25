import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageServerLoad } from './$types';

/** The trailer renderer is a development tool: it is not served in production builds. */
export const load: PageServerLoad = ({ url }) => {
	if (!dev) error(404, 'Not found');
	const w = Math.max(320, Math.min(2160, Number(url.searchParams.get('w') ?? 1080)));
	const h = Math.max(320, Math.min(2160, Number(url.searchParams.get('h') ?? 1920)));
	return { w, h };
};
