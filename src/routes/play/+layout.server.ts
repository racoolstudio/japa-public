import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { and, eq, gt } from 'drizzle-orm';
import { loadPlayer } from '#lib/server/players.ts';
import { energyCap, fxRate, isWinter, weeksAbroad } from '#lib/game/engine.ts';
import { lagosWeek } from '#lib/game/money.ts';
import { getBillboards } from '#lib/server/billboards.ts';
import { claimStipendIfGovernor, claimCabinetStipend, currentGovernor, currentPolicy, myPortfolio, mySquad } from '#lib/server/social.ts';
import { addFeed, asGift, toClientState } from '#lib/server/players.ts';
import { db, schema } from '#lib/server/db/index.ts';
import * as env from '$app/env/private';
import { unreadCounts } from '#lib/server/chat.ts';
import { tasksLive } from '#lib/server/tasks/deal.ts';
import { noticeFor, shiftTasksOn } from '#lib/server/gameSwitches.ts';
import { maskedFor } from '#lib/server/verify.ts';

/**
 * Every /play navigation and __data.json runs this, so it writes only when something is due (security review DOS-2):
 * loadPlayer skips the tick and the save when the player was ticked a moment ago, the stipends open a write only when this
 * player holds a seat whose allowance is unpaid this week, and the sea plots are read without the expired-plot DELETE
 * (rentPlot and the map both filter `until > now`).
 */
export const load: LayoutServerLoad = ({ locals, url }) => {
	if (!locals.user) redirect(303, `/login?next=${encodeURIComponent(url.pathname)}`);
	let player = loadPlayer(locals.user.id);
	if (!player) redirect(303, '/signup');
	const governor = currentGovernor();
	const week = lagosWeek();
	const govDue = !!governor && governor.handle.toLowerCase() === player.handle.toLowerCase() && (player.cooldowns?.stipendWeek ?? 0) < week;
	const cabinetDue = (player.cooldowns?.cabinetWeek ?? 0) < week && myPortfolio(player.id) !== null;
	if (govDue || cabinetDue) {
		// a stipend is a gift: it spends, it does not send (moneyRules.ts)
		const userId = locals.user.id;
		const stipend = asGift(() => [...(govDue ? claimStipendIfGovernor(userId) : []), ...(cabinetDue ? claimCabinetStipend(userId) : [])]);
		if (stipend.length) {
			addFeed(player.id, stipend, Date.now());
			player = loadPlayer(userId)!;
		}
	}
	const now = Date.now();
	// the embassy's surprises never reach the browser: toClientState deletes the pre-rolled decision, a fake offer,
	// a flagged statement and secret cooldowns outright (key names included)
	player = toClientState(player);
	return {
		player,
		view: {
			now,
			cap: energyCap(player),
			winter: isWinter(now, player.city),
			weeksAbroad: weeksAbroad(player, now),
			onVacation: player.vacationUntil !== null && now < player.vacationUntil,
			fx: { GBP: fxRate('GBP', now), CAD: fxRate('CAD', now), USD: fxRate('USD', now) },
			timeScale: Math.max(1, Number(env.TIME_SCALE ?? 1) || 1)
		},
		billboards: getBillboards(player.city),
		governor,
		// the governor's law only binds Lagos (the engine applies it only there), so only Lagos sees the banner
		policy: player.city === 'lagos' ? currentPolicy() : null,
		plots: player.city === 'lagos' ? db.select().from(schema.plots).where(and(eq(schema.plots.city, 'lagos'), gt(schema.plots.until, now))).all() : [],
		squad: mySquad(player.id),
		// SIM-SPEC §6.1, §8.3: the Chats tab's badge (DMs + squad; requests as a dot)
		chat: unreadCounts(player.id),
		// WORK-SPEC §3.4: the job keys with tasks on (computed once per server start from the cards); no secrets
		// (the owner's shift-tasks switch, /admin/controls: off means no job is live, so no task is offered)
		tasksLive: shiftTasksOn() ? tasksLive() : [],
		// the owner's announcement and any pay event on now (/admin/controls): the HUD's slim banner and the shift card
		notice: noticeFor(now),
		// an unverified player: the banner and the Me page show the address masked (ri•••@gmail.example), never the whole of it
		verify: locals.user.verified ? null : { masked: maskedFor(locals.user) }
	};
};
