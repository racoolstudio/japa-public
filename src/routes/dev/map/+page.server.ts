import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageServerLoad } from './$types';

/** /dev/map: the live 3D city map without an account, for visual QA. Development only. */
export const load: PageServerLoad = () => {
	if (!dev) error(404, 'Not found');
	return {};
};
