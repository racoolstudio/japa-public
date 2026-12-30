import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dev } from '$app/env';
import { devResetLink } from '#lib/server/passwordReset.ts';

/** Dev only (404 in production): GET /api/dev/reset-link?handle=ada → { link }, the newest reset link made for that handle, so the e2e can open it (mail goes to the server log). */
export const GET: RequestHandler = ({ url }) => {
	if (!dev) error(404, 'Not found');
	return json({ link: devResetLink(url.searchParams.get('handle') ?? '') });
};
