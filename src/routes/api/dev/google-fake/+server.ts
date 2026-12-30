import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dev } from '$app/env';
import { setFakeProvider } from '#lib/server/google.ts';

/**
 * Dev only (404 in production): POST /api/dev/google-fake { clientId, clientSecret, auth, token, jwks } points "Continue with
 * Google" at a fake provider the e2e spec runs on a local port; `{}` puts the real settings back. The fake provider's URLs
 * are never read in a production build.
 */
export const POST: RequestHandler = async ({ request }) => {
	if (!dev) error(404, 'Not found');
	const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
	const ok = ['clientId', 'clientSecret', 'auth', 'token', 'jwks'].every((k) => typeof b[k] === 'string' && (b[k] as string).length > 0);
	if (ok) setFakeProvider({ clientId: b.clientId as string, clientSecret: b.clientSecret as string, auth: b.auth as string, token: b.token as string, jwks: b.jwks as string });
	else setFakeProvider(null);
	return json({ fake: ok });
};
