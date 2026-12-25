/**
 * Where each city's real map sits on the game slab. The slab (map x -30..390, y -30..330)
 * shows exactly the lat/lon box below; scripts/geo/build.ts fetches and clips to it, and
 * the loader projects with the same transform, so changing a scale here means a rebuild.
 *
 * Scales were picked so each city's cluster of places fills the 360×300 box at a true,
 * undistorted scale; the few places beyond it (Abuja's airport and Gwagwalada, Port Harcourt's
 * airport at Omagwa, London's Tilbury warehouse) sit off the slab and are pulled to its edge.
 */
import type { City } from '../types';
import { boxToBBox, SLAB_BOX, type GeoTransform } from './transform';

const T = (lat0: number, lon0: number, mPerUnit: number): GeoTransform => ({ lat0, lon0, mPerUnit, cx: 180, cy: 150 });

export const CITY_TRANSFORMS: Record<City, GeoTransform> = {
	// Ikeja (north-west) to Lekki (east), the Atlantic along the bottom: 31 × 27 km
	lagos: T(6.524, 3.4277, 74),
	// Jabi, Wuse, CBD, Maitama and Lugbe: 21 × 18 km
	abuja: T(9.045, 7.45, 50),
	// Choba to the Old Township waterfront and the creeks: 23 × 20 km
	ph: T(4.828, 6.985, 55),
	// the West End to Dagenham, Shoreditch to Croydon: 25 × 22 km
	london: T(51.46, 0, 60),
	// Brampton to Scarborough, the lake along the bottom: 48 × 41 km
	toronto: T(43.69, -79.511, 115),
	// Katy to the Gulf Freeway, Alief to Greenspoint: 55 × 47 km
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
