import type { PageServerLoad } from './$types';
import * as env from '$app/env/private';

/**
 * Link previews need an absolute og:image URL. The public ORIGIN wins when it is set; otherwise the
 * request's own origin (adapter-node builds it from ORIGIN or the proxy headers anyway).
 */
export const load: PageServerLoad = ({ url, setHeaders }) => {
	// the HTML carries the root layout's `user`, so no shared cache may keep it
	setHeaders({ 'cache-control': 'private, no-cache' });
	const fromEnv = (env.ORIGIN ?? '').replace(/\/+$/, '');
	const origin = /^https?:\/\/[^/]+$/.test(fromEnv) ? fromEnv : url.origin;
	return { origin };
};
