import type { PageServerLoad } from './$types';
import { BAN_COOKIE, parseBanCookie, SUPPORT_EMAIL } from '#lib/server/gameBan.ts';

/**
 * /banned: where a banned account lands when it logs in (auth.ts createSession sends it here, by every way in). The reason
 * comes in a 15-minute cookie set by that refused login, so only someone who just proved the password sees it; anyone else
 * gets the neutral page. The cookie is display-only: it grants nothing and is never trusted for anything but this page's own text.
 */
export const load: PageServerLoad = ({ cookies }) => {
	const ban = parseBanCookie(cookies.get(BAN_COOKIE));
	return { ban, support: SUPPORT_EMAIL };
};
