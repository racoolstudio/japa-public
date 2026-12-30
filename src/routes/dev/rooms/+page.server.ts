import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import type { PageServerLoad } from './$types';
import { ABROAD_HOUSING } from '#lib/game/config.ts';
import { normalizeLook, type Look } from '#lib/game/avatar.ts';
import { PLACES } from '#lib/game/places.ts';
import { isNgCity, type City } from '#lib/game/types.ts';
import type { HomeOp, RoomView } from '#lib/game/homeTypes.ts';
import { applyHomeChange, applyHomeOps, CITY_CURRENCY, CITY_ORDER, HomeError, initHome, rankOf, roomView, type HomePlayer } from '#lib/game/room.ts';

/**
 * Visual QA for the 3D rooms (HOME-SPEC §6.1, §11 acceptance 1). Development only.
 * Every one of the 24 housings is built from a synthetic player through room.ts itself: initHome,
 * then the §11.4 balance kit for its rank bought one piece at a time with applyHomeOps (auto-placed,
 * so every rule the server runs applies), then roomView, the same public view a visitor gets.
 * Pieces the rules refuse are listed under the card instead of failing the page.
 */

const HOUR = 3_600_000;
type Kit = { items: string[]; paint?: string; floor?: string; feature?: string };
/** the §11.4 balance kits, by Nigeria/abroad and rank */
const NG_KITS: Kit[] = [
	{ items: ['lampRechargeable', 'fanStanding', 'plant', 'flag', 'bibleStool'] },
	{ items: ['mattress', 'fanStanding', 'net', 'lampRechargeable', 'curtains', 'calendar', 'plant', 'gen', 'fridge'] },
	{ items: ['bed', 'sofa', 'tv', 'fridge', 'gasCooker', 'wardrobe', 'inverter', 'rug', 'painting', 'plasticChair', 'plasticChair', 'plasticChair', 'plasticChair', 'wallClock', 'curtains', 'fanStanding'], paint: 'terracotta' },
	{ items: ['bedKing', 'chandelier', 'solar', 'ac', 'tvWall', 'rugPersian', 'sofa', 'dining', 'wardrobe', 'fridge', 'gasCooker', 'curtains', 'floorLamp', 'painting', 'plant'], paint: 'cream', feature: 'goldDamask', floor: 'marble' }
];
const AB_KITS = (city: City): Kit[] => {
	const warm = city === 'houston' ? 'fanStanding' : 'spaceHeater';
	const heat = city === 'houston' ? 'ac' : 'oilRadiator';
	return [
		{ items: ['plant', 'flag', warm, 'prayerMat', 'afrobeatPoster'] },
		{ items: ['airbed', heat, 'plant', 'flag', 'curtains', 'floorLamp'], feature: 'peelStick' },
		{ items: ['bed', 'desk', 'wardrobe', 'floorLamp', 'plant', 'painting', 'rug', 'curtains', 'ringLight', heat] },
		{ items: ['bed', 'sofa', 'tv', 'dining', city === 'houston' ? 'ac' : 'oilRadiator', 'fanStanding', 'painting', 'rug', 'plant', 'floorLamp', 'curtains', 'fridge'] }
	];
};
const LOOKS: Partial<Look>[] = [
	{},
	{ body: 'f', hair: 'braids', top: 'buba', fabric: 'ankara', topColor: '#14b8a6', bottom: 'iro', bottomColor: '#14b8a6', shoes: 'slides' },
	{ top: 'senator', fabric: 'adire', topColor: '#2f7de1', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', hair: 'waves', beard: 'goatee' },
	{ body: 'f', hair: 'puff', top: 'hoodie', topColor: '#8b5cf6', bottom: 'joggers', shoes: 'sneakers' },
	{ top: 'jersey', bottom: 'joggers', bottomColor: '#1d2433', shoes: 'jordans', hair: 'afro' },
	{ body: 'f', hair: 'gele', top: 'dress', fabric: 'ankara', topColor: '#f59e0b', shoes: 'heels', jewelry: 'earrings' }
];

export interface DevRoom {
	city: City;
	housing: string;
	name: string;
	rank: number;
	view: RoomView;
	/** kit pieces the rules refused, with the reason */
	skipped: string[];
	ms: number;
}

function furnish(city: City, housing: string, i: number, now: number): DevRoom {
	const t0 = performance.now();
	const ng = isNgCity(city);
	const p = {
		handle: `${city}_${housing}`.slice(0, 20),
		city,
		housing,
		phase: ng ? 'ng' : 'abroad',
		currency: CITY_CURRENCY[city],
		cash: 1_000_000_000_000,
		savings: 0,
		vibes: 50,
		milestones: [],
		homes: ng ? { [city]: housing } : {},
		jet: null,
		detainedUntil: null,
		vacationUntil: null,
		cooldowns: {},
		rentDueAt: now + 3 * 24 * HOUR,
		avatar: normalizeLook(LOOKS[i % LOOKS.length]),
		uni: null
	} as unknown as HomePlayer & { handle: string; avatar: Look; uni: null };
	initHome(p, now);
	const ctx = { now, placeIds: PLACES[city].map((x) => x.id), netWorthNaira: 1e12 };
	const rank = rankOf(city, housing);
	const kit = (ng ? NG_KITS : AB_KITS(city))[rank];
	const skipped: string[] = [];
	const run = (op: HomeOp, what: string) => {
		try {
			applyHomeChange(p, applyHomeOps(p, ctx, [op], null));
		} catch (e) {
			skipped.push(`${what}: ${e instanceof HomeError ? e.message : String(e)}`);
		}
	};
	kit.items.forEach((key, n) => run({ op: 'buy', tmp: -1 - n, key }, key));
	if (kit.paint) run({ op: 'finish', part: 'paint', key: kit.paint }, `paint ${kit.paint}`);
	if (kit.feature) run({ op: 'finish', part: 'feature', key: kit.feature, wall: 0 }, `feature ${kit.feature}`);
	if (kit.floor) run({ op: 'finish', part: 'floor', key: kit.floor }, `floor ${kit.floor}`);
	const view = roomView(p, { now });
	if (!view) throw error(500, `no room for ${city}/${housing}`);
	return { city, housing, name: ABROAD_HOUSING[city][housing].name, rank, view, skipped, ms: Math.round(performance.now() - t0) };
}

// built once per server start (the dev server reloads this module when room.ts changes)
let built: { at: number; rooms: DevRoom[] } | null = null;

export const load: PageServerLoad = () => {
	if (!dev) error(404, 'Not found');
	if (!built) {
		const now = Date.now();
		let i = 0;
		const rooms: DevRoom[] = [];
		for (const city of CITY_ORDER) for (const housing of Object.keys(ABROAD_HOUSING[city])) rooms.push(furnish(city, housing, i++, now));
		built = { at: now, rooms };
	}
	return { rooms: built.rooms, builtAt: built.at };
};
