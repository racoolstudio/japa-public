import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageServerLoad } from './$types';

/**
 * The venue gallery (docs/SIM-SPEC.md §2.1, §2.11): every place's interior, its template, variant and stats. Development only.
 * ?now= sets the gallery's clock (an ISO time or ms since 1970): a Friday at 13:20 Lagos is Jumu'ah's khutbah, a Sunday
 * morning a church service (round 4 proofs and the e2e).
 */
export const load: PageServerLoad = ({ url }) => {
	if (!dev) error(404, 'Not found');
	const q = url.searchParams.get('now');
	const t = q === null ? NaN : /^\d+$/.test(q) ? Number(q) : Date.parse(q);
	return { now: Number.isFinite(t) ? t : Date.now() };
};
