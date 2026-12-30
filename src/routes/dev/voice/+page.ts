import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageLoad } from './$types';

/** /dev/voice (PLACE-CHAT-SPEC §5.7, §12.7): every voice bubble state from fixtures and a recorder playground. Dev only. */
export const load: PageLoad = () => {
	if (!dev) error(404, 'Not found');
	return {};
};
