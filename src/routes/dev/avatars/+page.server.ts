import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageServerLoad } from './$types';

/** A gallery of avatar looks for visual QA. Development only. */
export const load: PageServerLoad = () => {
	if (!dev) error(404, 'Not found');
	return {};
};
