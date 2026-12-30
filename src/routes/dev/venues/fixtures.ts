/**
 * One lot of each category per city for the venue gallery and scripts/venue-rules.ts (docs/CITY-ALIVE-SPEC.md §6, §12.4):
 * the registry's own lot when it has one, else a hand-made fixture (before the registry ships, or a category a city's
 * registry does not carry). Fixtures are registered with interiors.ts useFixtureLots, never on /play.
 */
import venuesData from '#lib/game/geo/venues.json';
import { LOT_CAT_KEYS, LOT_CATS, lotsOf, type Lot, type LotCat } from '#lib/game/lots.ts';
import type { City } from '#lib/game/types.ts';

const CITIES: readonly City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
/** categories a city does not have (spec §2.3 quotas at zero) */
const NONE: Partial<Record<City, readonly LotCat[]>> = {
	lagos: [],
	abuja: ['hotel'],
	ph: ['hotel', 'tower'],
	london: ['grill', 'phone', 'hotel'],
	toronto: ['phone', 'hotel'],
	houston: ['phone', 'hotel']
};
const DISTRICT: Record<City, string> = { lagos: 'Yaba', abuja: 'Wuse', ph: 'Rumuola', london: 'Peckham', toronto: 'Brampton', houston: 'Alief' };
const MODEL: Record<string, string> = { suburban: 'suburban/building-type-a.glb', commercial: 'commercial/building-c.glb', tall: 'tall/building-skyscraper-a.glb' };
const VENUES = venuesData as unknown as Record<string, Record<string, { lat: number; lon: number }>>;

/** a hand-made lot: an id the regex accepts and no registry id can take ('f' then the city, the category, 'x') */
export function fixtureLot(city: City, cat: LotCat): Lot {
	const ci = CITIES.indexOf(city), ki = LOT_CAT_KEYS.indexOf(cat);
	const first = Object.values(VENUES[city] ?? {})[0] ?? { lat: 6.5, lon: 3.35 };
	const kit = LOT_CATS[cat].kits[0];
	return {
		id: `b-f${ci}${ki.toString(36).padStart(2, '0')}x`,
		city,
		x: 100 + ki * 4,
		y: 100 + ci * 4,
		lat: first.lat + ki * 0.0004,
		lon: first.lon + ci * 0.0004,
		w: 1.2,
		d: 1.0,
		rot: 0,
		h: 1.4,
		model: MODEL[kit] ?? MODEL.commercial,
		cat,
		district: DISTRICT[city],
		area: null,
		front: true,
		core: cat === 'officeTower' || cat === 'bank',
		hq: false,
		door: { x: 100 + ki * 4, y: 100.3 + ci * 4 }
	};
}
/** one lot per category with an interior, per city: the registry's first, else a fixture; and the fixtures used */
export function galleryLots(): { lots: Lot[]; fixtures: Lot[] } {
	const lots: Lot[] = [], fixtures: Lot[] = [];
	for (const city of CITIES) {
		const reg = lotsOf(city);
		for (const cat of LOT_CAT_KEYS) {
			if (!LOT_CATS[cat].interior || (NONE[city] ?? []).includes(cat)) continue;
			const real = reg.find((l) => l.cat === cat);
			if (real) lots.push(real);
			else {
				const f = fixtureLot(city, cat);
				lots.push(f);
				fixtures.push(f);
			}
		}
	}
	return { lots, fixtures };
}
