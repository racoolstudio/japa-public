import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageLoad } from './$types';

/** /dev/world is a development-only gallery of the world map */
export const load: PageLoad = () => {
	if (!dev) error(404, 'Not found');
	return {};
};
