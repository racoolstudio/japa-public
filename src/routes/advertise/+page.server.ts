import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db, schema, sqlite } from '#lib/server/db/index.ts';
import { worldStats } from '#lib/server/players.ts';
import { economy } from '#lib/server/social.ts';
import { allow, clientNetwork, memo, PUBLIC_TTL } from '#lib/server/ratelimit.ts';
import { validEmail } from '#lib/server/auth.ts';
import { AD, FIELD } from '#lib/server/publicLimits.ts';
import { BILLBOARD_SLOTS } from '#lib/game/config.ts';
import { notifyAdRequest } from '#lib/server/adRequests.ts';

// economy() parses every player's state: once a minute, not once per visitor
export const load: PageServerLoad = () => ({ stats: worldStats(), eco: memo('economy', PUBLIC_TTL.economy, economy) });

const pruneAdRequests = sqlite.prepare('DELETE FROM ad_requests WHERE id <= (SELECT id FROM ad_requests ORDER BY id DESC LIMIT 1 OFFSET ?)');

export const actions: Actions = {
	default: async ({ request, getClientAddress }) => {
		// per network (an IPv6 /64 is one network); no account needed here, so every field is bounded before it is stored
		if (!allow(`ad:${clientNetwork(getClientAddress())}`, AD.perNet.rate, AD.perNet.burst)) return fail(429, { error: 'Slow down.' });
		const f = await request.formData();
		const business = String(f.get('business') ?? '').trim().slice(0, FIELD.business);
		const email = String(f.get('email') ?? '').trim().toLowerCase();
		const slot = String(f.get('slot') ?? '');
		const message = String(f.get('message') ?? '').trim().slice(0, FIELD.adMessage);
		// validEmail: 254 characters at most, checked before any pattern; hasOwn, not `in` ('constructor' is in every object)
		if (!business || !validEmail(email) || !(Object.hasOwn(BILLBOARD_SLOTS, slot) || slot === 'stats')) return fail(400, { error: 'Fill in business, a real email and a slot.' });
		if (!allow('ad:site', AD.site.rate, AD.site.burst)) return fail(429, { error: 'Lots of requests right now. Try again in an hour.' });
		db.insert(schema.adRequests).values({ business, email, slot, message, createdAt: Date.now() }).run();
		// the table keeps the newest AD.keep requests; the moderator reads the newest 100
		pruneAdRequests.run(AD.keep);
		// the owner gets a note (ADMIN_NOTIFY_EMAIL, at most 20 a day; escaped, not awaited, never thrown): the request is saved either way
		notifyAdRequest({ business, email, slot, message });
		return { ok: true };
	}
};
