/** Real coordinates for every place in places.ts: OSM name searches near an expected spot, or a hand-picked spot. */
import path from 'node:path';
import type { City } from '../../src/lib/game/types.ts';
import { cachePath, overpass, type OsmEl } from './overpass.ts';
import { VENUE_SPECS } from './venues-spec.ts';

export interface VenueOut {
	lat: number;
	lon: number;
	source: 'osm' | 'chosen';
	note: string;
	/** the OSM feature the coordinate came from (type/id) and its name */
	osm?: string;
	osmName?: string;
}

const ql = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

export function venueQuery(city: City): string {
	// area first, then the name regex over that small set: a bare case-insensitive regex on name
	// would scan every name on the planet
	const specs = Object.values(VENUE_SPECS[city]).filter((s) => s.osm);
	const parts = specs.map((s, i) => `nwr[name](around:${s.r ?? 2000},${s.near[0]},${s.near[1]})->.a${i};\nnwr.a${i}${s.filter ?? ''}["name"~"${ql(s.osm!)}",i]->.r${i};`);
	return `[out:json][timeout:180];\n${parts.join('\n')}\n(${specs.map((_, i) => `.r${i};`).join(' ')});\nout center tags;`;
}

const distM = (a: [number, number], b: [number, number]) => {
	const dy = (a[0] - b[0]) * 110_574, dx = (a[1] - b[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180);
	return Math.hypot(dx, dy);
};

const pos = (e: OsmEl): [number, number] | null => (e.type === 'node' ? [e.lat, e.lon] : e.center ? [e.center.lat, e.center.lon] : null);

/** the filter as a predicate over tags, for the client-side match: [k], [k=v] */
function tagTest(filter: string | undefined): (t: Record<string, string>) => boolean {
	if (!filter) return () => true;
	const m = [...filter.matchAll(/\[([^=\]]+)(?:=([^\]]+))?\]/g)];
	return (t) => m.every(([, k, v]) => (v ? t[k] === v : k in t));
}

export async function buildVenues(city: City, rawDir: string): Promise<{ venues: Record<string, VenueOut>; warnings: string[] }> {
	const q = venueQuery(city);
	const els = await overpass(q, cachePath(path.join(rawDir, city), 'venues', q));
	const venues: Record<string, VenueOut> = {};
	const warnings: string[] = [];
	for (const [id, s] of Object.entries(VENUE_SPECS[city])) {
		let best: { e: OsmEl; d: number; p: [number, number] } | null = null;
		if (s.osm) {
			const re = new RegExp(s.osm, 'i');
			const test = tagTest(s.filter);
			for (const e of els) {
				const name = e.tags?.name;
				const p = pos(e);
				if (!name || !p || !re.test(name) || !test(e.tags ?? {})) continue;
				// a street named after the place is not the place (unless a street is what we want)
				if (e.type === 'way' && e.tags?.highway && !s.filter?.includes('highway')) continue;
				const d = distM(p, s.near);
				if (d > (s.r ?? 2000) * 1.05) continue;
				// prefer areas and named features over bare nodes when they are about as close
				const score = d - (e.type !== 'node' ? 150 : 0);
				if (!best || score < best.d) best = { e, d: score, p };
			}
			if (!best) warnings.push(`${city}/${id}: no OSM match for /${s.osm}/; using the hand-picked spot`);
		}
		if (best) {
			venues[id] = {
				lat: +best.p[0].toFixed(5), lon: +best.p[1].toFixed(5),
				source: s.fictional ? 'chosen' : 'osm',
				note: s.note,
				osm: `${best.e.type}/${best.e.id}`,
				osmName: best.e.tags?.name
			};
		} else venues[id] = { lat: s.near[0], lon: s.near[1], source: 'chosen', note: s.note };
	}
	return { venues, warnings };
}

/**
 * The venues without Overpass (hm M: the raw cache is gone and a fresh fetch would move every OSM-matched place): a place
 * with no OSM search (a fictional or hand-picked one) is its spec's spot, exactly as the online build makes it; a matched
 * one keeps its built coordinate and OSM reference and takes the spec's note and source. A matched place never built
 * before falls back to its spot, with a warning to run the online build.
 */
export function localVenues(city: City, built: Record<string, VenueOut> | undefined): { venues: Record<string, VenueOut>; warnings: string[] } {
	const venues: Record<string, VenueOut> = {};
	const warnings: string[] = [];
	for (const [id, s] of Object.entries(VENUE_SPECS[city])) {
		const old = built?.[id];
		if (s.osm && old) venues[id] = { ...old, source: s.fictional ? 'chosen' : old.source, note: s.note };
		else {
			if (s.osm) warnings.push(`${city}/${id}: never matched in OSM; using the hand-picked spot (run the online build)`);
			venues[id] = { lat: s.near[0], lon: s.near[1], source: 'chosen', note: s.note };
		}
	}
	return { venues, warnings };
}
