/**
 * Where each city's made-up map sits on the game slab (map x -30..390, y -30..330). The origin only
 * puts the city in the right part of the world (prayer times, the qibla) and the scale sets how far
 * apart places are; changing either means running scripts/geo/invent.ts and scripts/lots/build.ts again.
 *
 * The few places beyond the slab (Abuja's airport and Gwagwalada, Port Harcourt's
 * airport at Omagwa, London's Tilbury warehouse) sit off the slab and are pulled to its edge.
 */
import type { City } from '../types';
import { boxToBBox, SLAB_BOX, type GeoTransform } from './transform';

const T = (lat0: number, lon0: number, mPerUnit: number): GeoTransform => ({ lat0, lon0, mPerUnit, cx: 180, cy: 150 });

export const CITY_TRANSFORMS: Record<City, GeoTransform> = {
	lagos: T(6.524, 3.4277, 74),
	abuja: T(9.045, 7.45, 50),
	ph: T(4.828, 6.985, 55),
	london: T(51.46, 0, 60),
	toronto: T(43.69, -79.511, 115),
	houston: T(29.8, -95.551, 130)
};

/** the lat/lon box [south, west, north, east] each city's slab shows */
export const CITY_BBOX = Object.fromEntries(Object.entries(CITY_TRANSFORMS).map(([c, t]) => [c, boxToBBox(t, SLAB_BOX)])) as Record<City, [number, number, number, number]>;

export const CITY_NAMES: Record<City, string> = {
	lagos: 'Lagos',
	abuja: 'Abuja',
	ph: 'Port Harcourt',
	london: 'London',
	toronto: 'Toronto',
	houston: 'Houston'
};
