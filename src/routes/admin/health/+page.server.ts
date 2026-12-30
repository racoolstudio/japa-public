import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { BACKUP_STALE_HOURS, health } from '#lib/server/health.ts';
import { newAdRequestCount } from '#lib/server/adRequests.ts';
import { memo } from '#lib/server/ratelimit.ts';

/**
 * /admin/health: the owner's "is everything all right, and what is the money doing" page. Read only, so there is no form
 * and no action. Admins only (404 for everyone else, like /admin; the /admin gate in hooks.server.ts already asks for the
 * 12-hour password step-up). The numbers are gathered at most every 10 seconds, however often the page is refreshed.
 */
export const load: PageServerLoad = ({ locals }) => {
	if (!locals.user?.isAdmin) error(404, 'Not found');
	return { health: memo('admin-health', 10_000, () => health()), newAds: newAdRequestCount(), backupStaleHours: BACKUP_STALE_HOURS };
};
