import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ageCase, placeAdultOf, placeKey, placeOfKey } from '#lib/game/placeChat.ts';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { bump } from '#lib/server/db/metrics.ts';
import { PlaceError, placeError, placeGuard } from '#lib/server/placechat/http.ts';
import { placeNow, placeStore } from '#lib/server/placechat/index.ts';
import { activeBans, establishedMs, keyOf, placeSwitch, underageBan, whoAt } from '#lib/server/placechat/gates.ts';
import { hidesAccount, placeLabel } from '#lib/server/placechat/thread.ts';
import { getMessage, netTagOf, seenValid, STATE } from '#lib/server/placechat/store.ts';
import { addReport, hasReported, isReason, reporterRejected } from '#lib/server/placechat/cases.ts';
import { applyAutoPause, modHooks } from '#lib/server/placechat/mod.ts';
import { body, str, who } from '../../chat/http.ts';

/** after 5 reports in an hour (the limit shared with /api/chat/report), §3.6 */
const TOO_MANY = "You've sent a lot of reports this hour. Block them for now, and we'll look at what you've sent.";

/**
 * POST /api/place/report { c, id, reason, seen? } → { ok: true } (PLACE-CHAT-SPEC §7.2-§7.4, §7.7). The reporter is 18+
 * (and not treated as under 18); the message exists in `c`, is live and is not theirs; they are at the place and can see it,
 * or hold a valid `seen` token for it (a player who was harassed and left can still report what was on their screen). A
 * repeat changes nothing. The first report opens a case (with a held copy of a voice note); the message disappears for the
 * reporter at once; established reporters can hide it for everyone (§7.4); three weighted hides from 4 reporters on 2
 * networks pause the author's voice notes for 24 hours (§7.7). 5 an hour on the live site, shared with chat reports.
 */
export const POST: RequestHandler = ({ request, url, locals, getClientAddress }) =>
	placeGuard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const now = placeNow();
		if (placeSwitch() === 'off') throw placeError('full', 'full.place');
		const me = whoAt(w.user);
		if (!me) throw placeError('away', 'away.nowhere');
		const bans = activeBans(me.userId, now);
		const age = { adultAt: me.adultAt, underage: underageBan(bans) };
		if (!placeAdultOf(age, now)) throw placeError('age', ageCase(age, now) ?? 'age');
		const c = placeKey(str(b.c, 40));
		if (!c) throw placeError('locked');
		const id = typeof b.id === 'number' ? b.id : Number(str(b.id, 20));
		if (!Number.isSafeInteger(id) || id <= 0) throw placeError('notFound');
		if (!isReason(b.reason)) throw new PlaceError('empty', 'Pick a reason.');
		const store = placeStore();
		const m = getMessage(store, id);
		// expired, unsent, removed or never there: "That has already gone." (an expired note cannot be reported, §7.2 step 7)
		if (!m || m.channel !== c || m.expiresAt <= now || (m.state !== STATE.shown && m.state !== STATE.hidden)) throw placeError('notFound');
		if (m.userId === me.userId) throw placeError('self');
		if (hasReported(store, me.userId, m.id)) return json({ ok: true });
		const here = keyOf(me, now) === c;
		const sees = here && m.state === STATE.shown && !hidesAccount(me.playerId, m.userId);
		if (!sees && !seenValid(store, b.seen, me.userId, m.id, m.expiresAt)) {
			if (!here) {
				const k = placeOfKey(c);
				throw placeError('away', 'away', { place: k ? placeLabel(k.city, k.place).name : 'that place' });
			}
			throw placeError('notFound');
		}
		if (!allow(`chatreport:${w.user.id}`, 5 / 3600, 5)) throw new PlaceError('slow', TOO_MANY, 720_000);
		// §7.3: a checked email, 7 days old (÷ TIME_SCALE), no active `chat` ban, not mostly rejected lately
		const established = me.verified && now - me.createdAt >= establishedMs() && !bans.some((x) => x.scope === 'chat') && !reporterRejected(store, me.userId);
		const res = await addReport(
			{ dir: store.dir, now },
			{ message: m, reporterUserId: me.userId, reason: b.reason, weight: established ? 1 : 0, net: netTagOf(store, clientNetwork(getClientAddress())) },
			modHooks()
		);
		if (res.pause) applyAutoPause(m.userId, now);
		// phase-2 metric keys (S adds them to metrics.ts; until then bump() counts nothing): counts only, never who or where
		if (!res.repeat) bump('vn:report', now);
		if (res.hid) bump('vn:hide', now);
		return json({ ok: true });
	});
