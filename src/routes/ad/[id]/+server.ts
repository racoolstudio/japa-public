import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { recordClick, recordView } from '#lib/server/billboards.ts';
import { clientNetwork } from '#lib/server/ratelimit.ts';

// a logged-out viewer is their network (IPv6 by /64, DOS-3): rotating addresses inside one /64 must not count as new people
const viewer = (locals: App.Locals, ip: () => string) => (locals.user ? `u:${locals.user.id}` : `ip:${clientNetwork(ip())}`);

/** A tap on a board: counted once per viewer per day, then off to the advertiser. */
export const GET: RequestHandler = ({ params, locals, getClientAddress }) => {
	const id = Number(params.id);
	const ad = Number.isSafeInteger(id) && id > 0 ? db.select({ linkUrl: schema.billboards.linkUrl }).from(schema.billboards).where(eq(schema.billboards.id, id)).get() : undefined;
	// http(s) out, or a path on this site (player boards link to /u/<handle>); never //host or /\host
	if (!ad || !/^(https?:\/\/|\/(?![/\\]))/i.test(ad.linkUrl)) redirect(302, '/advertise');
	recordClick(id, viewer(locals, getClientAddress));
	redirect(302, ad.linkUrl, { external: true });
};

/** Impression beacon: the client posts here when a board is actually on screen. */
export const POST: RequestHandler = ({ params, locals, getClientAddress }) => {
	const counted = recordView(Number(params.id), viewer(locals, getClientAddress));
	return new Response(null, { status: counted ? 204 : 202 });
};
