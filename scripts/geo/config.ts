/** Build tuning for scripts/geo/build.ts: simplification tolerances, size thresholds, what is kept where. */
import type { City } from '../../src/lib/game/types.ts';
import { CITY_BBOX, CITY_NAMES, CITY_TRANSFORMS } from '../../src/lib/game/geo/cities.ts';
import type { CityConfig } from './city.ts';
import type { WorldOpts } from './world.ts';

const PLACE_KINDS = ['city', 'town', 'suburb', 'quarter', 'neighbourhood', 'village', 'island'];

const base = (city: City, o: Partial<CityConfig> = {}): CityConfig => {
	const m = CITY_TRANSFORMS[city].mPerUnit;
	return {
		name: CITY_NAMES[city],
		bbox: CITY_BBOX[city],
		transform: CITY_TRANSFORMS[city],
		// about a third of a map unit for outlines, so shapes hold at the 2D map's zoom
		tol: { water: m * 0.3, green: m * 0.45, major: m * 0.25, minor: m * 0.35, rail: m * 0.35, river: m * 0.35 },
		// roughly 3 × 3 map units of water, 6 × 6 of green
		minArea: { water: (m * 3) ** 2, green: (m * 6) ** 2 },
		minor: { lat: CITY_TRANSFORMS[city].lat0, lon: CITY_TRANSFORMS[city].lon0, r: Infinity },
		minRoad: m * 6,
		placeKinds: PLACE_KINDS,
		maxLabels: 180,
		...o
	};
};

export const BUILD: { world: { detailed: WorldOpts; light: WorldOpts }; cities: Record<City, CityConfig> } = {
	world: {
		detailed: { q: 100, tol: 0.03, minArea: 0.015 },
		light: { q: 20, tol: 0.1, minArea: 0.05 }
	},
	cities: {
		lagos: base('lagos'),
		abuja: base('abuja'),
		ph: base('ph', { streams: 'creek' }),
		london: base('london', { minor: { lat: 51.49, lon: -0.06, r: 9000 } }),
		toronto: base('toronto', { minor: { lat: 43.67, lon: -79.4, r: 12000 } }),
		houston: base('houston', { streams: 'bayou', minor: { lat: 29.75, lon: -95.42, r: 14000 } })
	}
};
