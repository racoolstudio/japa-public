import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageServerLoad } from './$types';

/** The Blender character kit in a lineup, next to the procedural avatars. Development only. */
export const load: PageServerLoad = () => {
	if (!dev) error(404, 'Not found');
	return {};
};
