/**
 * Server side of Japa Home (HOME-SPEC §5.2, §5.3, §6.1, §6.7, §8), shared by the editor route
 * (/play/home), the room JSON endpoint (/api/room/[handle]) and the visit page (/u/[handle]/home).
 *
 * The player is loaded through players.ts withPlayer (tick + save in one transaction); its withDefaults
 * already ran migrateHome and syncHome (the engine integration), so `prepareHome` only re-checks the
 * shell. Every home action goes through the engine's one path (engine.ts actHome, also behind ?/act).
 * Prices, ids, effects and Style are always computed here; the client only sends intents.
 */
import { ABROAD_HOUSING, LAGOS_UTC_OFFSET_MS, ROUTES, STARTS } from '#lib/game/config.ts';
import { destCurrency, fxRate, homeCtxOf, localCost, type Ctx } from '#lib/game/engine.ts';
import { finishPrice, HOME_CATALOG, homePrice, itemOf, PAINT_CATALOG, FLOOR_CATALOG, RESALE, type HomeFinish, type HomeItem } from '#lib/game/home.ts';
import type { At, HomeOp, HomeState } from '#lib/game/homeTypes.ts';
import {
	applyHomeOps,
	checklist,
	CITY_NAME,
	housingKey,
	housingRoom,
	legacyView,
	power,
	rankOf,
	roomHints,
	roomView,
	soldAt,
	styleOf,
	draftView,
	syncHome,
	takeMigrationLog,
	type Checklist,
	type HomeCtx,
	type PowerInfo,
	type RoomHint,
	type StyleResult
} from '#lib/game/room.ts';
import { GameError, isNgCity, type LogLine, type PlayerState } from '#lib/game/types.ts';
import type { CatalogueEntry, EditorHome, FinishEntry, MinePiece } from '#lib/components/RoomEditor.svelte';

export type { CatalogueEntry, EditorHome, FinishEntry, MinePiece };

/** PlayerState carries the home fields (§2) since the engine integration; kept as an alias for the call sites. */
export type HomeP = PlayerState & HomeState;
export const asHome = (p: PlayerState): HomeP => p;

/**
 * Makes the home fields exist and match p.city / p.housing (§2.1, §2.2) before any room.ts call.
 * Deterministic (uses s.lastTickAt), so a read-only view that is never saved matches the next save.
 */
export function prepareHome(p: PlayerState): HomeP {
	const s = asHome(p);
	// players.ts withDefaults migrated (pieces=json:null included) and synced; this is a no-op unless the shell drifted
	syncHome(s, s.lastTickAt ?? s.createdAt ?? 0);
	return s;
}
/** Before a save: the derived v1 list (players.ts denorm also sets it). Returns the one-time migration lines, if the tick has not taken them. */
export function sealHome(s: HomeP): LogLine[] {
	s.furniture = legacyView(s);
	return takeMigrationLog(s);
}

/**
 * The room.ts context, from the engine's one helper (engine.ts homeCtxOf): this city's shops from p.city
 * after the tick (a deported player sees Lagos locks), the Lagos policy, net worth and fx at ctx.now.
 */
export function homeCtx(p: PlayerState, ctx: Pick<Ctx, 'now' | 'policy'>): HomeCtx {
	return homeCtxOf(p, ctx);
}

/**
 * Why the server would refuse `ops` right now (its own message), or null if it would take them.
 * A dry run: applyHomeOps validates on a clone and never touches `s`. Used for the locks the editor
 * shows that are not simple price or shop gates (painting over a feature wall), so they never drift.
 */
function refusal(s: HomeP, hctx: HomeCtx, ops: HomeOp[]): string | null {
	try {
		applyHomeOps(s, hctx, ops, null);
		return null;
	} catch (e) {
		if (e instanceof GameError) return e.message;
		throw e;
	}
}

// ---------------------------------------------------------------- what the editor can buy here

const RANK_NEED_NG = ['', 'Needs your own room', 'Needs a self-con', 'Needs a flat'];
const RANK_NEED_AB = ['', 'Needs your own room', 'Needs a private room', 'Needs a studio'];

/** The step-4 shop gates (room.ts shopGate), as a short label plus the server's message. */
function shopLock(p: PlayerState, hctx: HomeCtx, shops: readonly string[], needs: HomeItem['needs']): { lock: string; why: string } | null {
	if (needs?.cities && !needs.cities.includes(p.city)) return { lock: `Not sold in ${CITY_NAME[p.city]}`, why: 'Not sold in this city.' };
	if (hctx.placeIds && !shops.some((id) => hctx.placeIds!.includes(id))) {
		const s = soldAt(shops, p.city).slice(0, 2);
		return s.length
			? { lock: `Sold in ${CITY_NAME[s[0].city]}`, why: `Sold at ${s.map((x) => `${x.name} in ${x.area}`).join(' or ')} only.` }
			: { lock: 'Not sold here', why: 'Not sold in this city.' };
	}
	if (needs?.milestone && !p.milestones.includes(needs.milestone)) return { lock: 'Earn it first', why: 'You have not earned this one yet.' };
	if (needs?.minNetWorthNaira && (hctx.netWorthNaira ?? 0) < needs.minNetWorthNaira)
		return { lock: `Net worth ₦${needs.minNetWorthNaira >= 1e6 ? `${needs.minNetWorthNaira / 1e6}m` : needs.minNetWorthNaira.toLocaleString()}+`, why: `Security at the door looked at your shoes and said "you no fit enter". Net worth ₦${needs.minNetWorthNaira.toLocaleString()} and above, please.` };
	if (needs?.months && !needs.months.includes(new Date(hctx.now + LAGOS_UTC_OFFSET_MS).getUTCMonth())) return { lock: 'Not in season', why: 'Not in season.' };
	if (needs?.jet && !p.jet) return { lock: 'Jet owners only', why: 'You need a jet for this one.' };
	return null;
}

/** Phase-1 items sold in this country, with this city's availability and lock (room.ts buyGate order). */
export function catalogueFor(s: HomeP, hctx: HomeCtx): CatalogueEntry[] {
	const rank = rankOf(s.city, housingKey(s.city, s.housing));
	const out: CatalogueEntry[] = [];
	for (const [key, it] of Object.entries(HOME_CATALOG)) {
		if (it.ph !== 1 || it.earned) continue;
		const price = homePrice(it, s.city, s.currency);
		// priceless starters (mat, bucket, foodstuff) and things this country does not sell are not in the shop
		if (price === null || price <= 0) continue;
		if (it.needs?.cities && !it.needs.cities.includes(s.city)) continue;
		const here = soldAt(it.shops, s.city).find((x) => x.city === s.city) ?? null;
		const any = here ?? soldAt(it.shops, s.city)[0] ?? null;
		let lk = shopLock(s, hctx, it.shops, it.needs);
		if (!lk && rank < it.min)
			lk = {
				lock: rank === 0 ? RANK_NEED_NG[1] : (isNgCity(s.city) ? RANK_NEED_NG : RANK_NEED_AB)[it.min],
				why: rank === 0 ? 'You are squatting. Where will you put it? Get a room first.' : it.min === 3 ? 'That one needs a flat. Your room cannot carry this flex.' : 'That one needs a self-con or bigger.'
			};
		out.push({ key, price, soldHere: !!here, where: any ? `${any.name}, ${any.area}` : '', placeId: here?.id ?? null, lock: lk?.lock ?? null, why: lk?.why ?? null });
	}
	return out;
}

/** Every paint and floor with its price at this rank and whether the landlord allows it (room.ts finishGate). */
export function finishesFor(s: HomeP, hctx: HomeCtx): FinishEntry[] {
	const room = s.rooms[s.city]!;
	const rank = rankOf(s.city, room.housing);
	const hr = housingRoom(s.city, room.housing);
	const abroad = !isNgCity(s.city);
	const out: FinishEntry[] = [];
	const one = (part: 'paint' | 'floor', key: string, f: HomeFinish & { feature?: true }) => {
		const isDefault = key === (part === 'floor' ? hr.floor : hr.paint);
		const owned = isDefault || room.owned.includes(key);
		let price = owned ? 0 : finishPrice(f, s.city, s.currency, rank);
		let lk: { lock: string; why: string } | null = null;
		if (price === null) {
			// another country's landlord finish or product: not shown
			if (homePrice(f, s.city, s.currency) === null) return;
			price = null;
		}
		if (rank === 0) lk = { lock: 'Not your room', why: "It's not your room to paint." };
		else if (part === 'floor' && abroad && rank < 3) lk = { lock: 'Landlord said no', why: 'Landlord said no. Deposit.' };
		else if (part === 'paint' && abroad && rank === 1 && key !== 'peelStick') lk = { lock: 'Landlord said no', why: 'Landlord said no. Deposit.' };
		else if (price !== null && price > 0) lk = shopLock(s, hctx, f.shops, f.needs);
		out.push({ key, part, feature: !!f.feature, name: f.name, color: f.color, price, owned, lock: lk?.lock ?? null, why: lk?.why ?? null, style: f.style, set: f.set });
	};
	for (const [key, f] of Object.entries(PAINT_CATALOG)) one('paint', key, f);
	for (const [key, f] of Object.entries(FLOOR_CATALOG)) one('floor', key, f);
	return out;
}

// ---------------------------------------------------------------- the editor's snapshot

export function editorHome(s: HomeP, hctx: HomeCtx): EditorHome {
	const now = hctx.now;
	const room = s.rooms[s.city]!;
	const hk = housingKey(s.city, room.housing);
	const view = roomView(s, { now, policy: hctx.policy ?? null })!;
	const hdef = ABROAD_HOUSING[s.city][hk] ?? Object.values(ABROAD_HOUSING[s.city])[0];
	const pieces: MinePiece[] = s.pieces
		.filter((c) => c.city === s.city)
		.map((c) => {
			const it = itemOf(c.key);
			const sell = it && c.paid > 0 ? Math.round(c.paid * RESALE[it.tier]) : 0;
			const m: MinePiece = { id: c.id, key: c.key, at: c.at ? ([...c.at] as At) : null, sell };
			if (c.tint !== undefined) m.tint = c.tint;
			return m;
		});
	let pof: number | null = null;
	if (s.plan) {
		const route = ROUTES[s.plan.dest]?.[s.plan.route];
		if (route && route.proofOfFunds > 0) pof = localCost(s, route.proofOfFunds, destCurrency(s.plan.dest), now);
	}
	const blocked =
		s.phase === 'done'
			? 'This life is finished. Start a new one from your profile.'
			: s.vacationUntil && now < s.vacationUntil
				? 'You are in Lagos for December. Your room will wait.'
				: s.detainedUntil && now < s.detainedUntil
					? 'You are detained.'
					: null;
	// the run is over or the player is on holiday: the server refuses every home action, moves included (detained players may still move things)
	const readOnly = s.phase === 'done' || (!!s.vacationUntil && now < s.vacationUntil);
	// painting over the feature wall: the server's own answer (an abroad landlord can refuse even that)
	const clearFeature = room.feature && !readOnly ? refusal(s, hctx, [{ op: 'finish', part: 'feature', key: room.paint }]) : null;
	const dv = draftView(s, s.city);
	return {
		t: now,
		handle: s.handle,
		city: s.city,
		housing: hk,
		housingName: hdef.name,
		rank: rankOf(s.city, hk),
		phase: s.phase,
		currency: s.currency,
		cash: s.cash,
		fx: fxRate(s.currency, now),
		room: { ...room, owned: [...room.owned], feature: room.feature ? { ...room.feature } : null },
		pieces,
		view,
		baseCap: hdef.energyCap + (STARTS[s.start]?.energyCapBonus ?? 0),
		baseVibes: hdef.weeklyVibes,
		policy: hctx.policy ?? null,
		checklist: checklist(s),
		catalogue: catalogueFor(s, hctx),
		finishes: finishesFor(s, hctx),
		pof,
		blocked,
		readOnly,
		clearFeature,
		power: power(s, hctx.policy ?? null, now),
		style: styleOf(dv),
		hints: roomHints(dv)
	};
}
