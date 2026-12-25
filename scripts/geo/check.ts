/**
 * Sanity report on the built geo data: sizes, counts, the longest bridges, venue spots.
 *   pnpm tsx scripts/geo/check.ts [city ...]
 * Exits 1 if a file fails to decode or holds non-finite coordinates.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { City } from '../../src/lib/game/types.ts';
import { decodeCity, decodeWorld, isWater, spreadVenues, VENUES, type CityRaw, type WorldRaw } from '../../src/lib/game/geo/index.ts';
import type { MapPt } from '../../src/lib/game/geo/transform.ts';
import { PLACES } from '../../src/lib/game/places.ts';
import { deckCrossesWater, type P } from './lib.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GEO = path.join(ROOT, 'src/lib/game/geo');
const CITIES: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
const picked = process.argv.slice(2);
let bad = 0;

const len = (pts: MapPt[], a = 0, z = pts.length - 1) => {
	let l = 0;
	for (let i = a; i < z; i++) l += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
	return l;
};
const finite = (pts: MapPt[]) => pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

for (const f of ['world-light', 'world']) {
	const file = path.join(GEO, `${f}.json`);
	if (!fs.existsSync(file)) continue;
	const w = decodeWorld(JSON.parse(fs.readFileSync(file, 'utf8')) as WorldRaw);
	const pts = w.countries.reduce((s, c) => s + c.polygons.reduce((t, p) => t + p.reduce((u, r) => u + r.length, 0), 0), 0);
	console.log(`${f}: ${(fs.statSync(file).size / 1024).toFixed(1)} KB, ${w.countries.length} countries, ${pts} ring points, ${w.lines.length} arcs; NG ${w.byA2.NG?.name}, GB ${w.byA2.GB?.name}, CA ${w.byA2.CA?.name}, US ${w.byA2.US?.name}`);
}

for (const city of CITIES) {
	if (picked.length && !picked.includes(city)) continue;
	const file = path.join(GEO, `${city}.json`);
	if (!fs.existsSync(file)) { console.log(`${city}: missing`); bad++; continue; }
	const geo = decodeCity(JSON.parse(fs.readFileSync(file, 'utf8')) as CityRaw);
	const all = [...geo.water.flatMap((a) => a.rings), ...geo.green.flatMap((a) => a.rings), ...geo.roads.map((r) => r.pts), ...geo.rail.map((r) => r.pts), ...geo.rivers.map((r) => r.pts)];
	if (!all.every(finite)) { console.log(`${city}: NON-FINITE coordinates`); bad++; }
	const kinds = (xs: { kind: string }[]) => Object.entries(xs.reduce<Record<string, number>>((m, x) => ({ ...m, [x.kind]: (m[x.kind] ?? 0) + 1 }), {})).map(([k, n]) => `${k} ${n}`).join(', ');
	console.log(`\n${city}: ${(fs.statSync(file).size / 1024).toFixed(1)} KB, ${geo.mPerUnit} m/unit, OSM ${geo.fetched}`);
	console.log(`  water: ${kinds(geo.water)}`);
	console.log(`  green: ${kinds(geo.green)}`);
	console.log(`  roads: ${kinds(geo.roads.map((r) => ({ kind: r.cls })))}; rail ${geo.rail.length}; rivers ${geo.rivers.length}; airports ${geo.airports.map((a) => a.name).join(', ') || '-'}; labels ${geo.labels.length}`);
	// the build's test (lib.ts deckCrossesWater) again, on the decoded water: in metres, y flipped back to north
	const m = geo.mPerUnit;
	const wetM = (q: P) => isWater(geo, { x: q[0] / m, y: -q[1] / m });
	const crosses = (pts: MapPt[], a: number, z: number) => deckCrossesWater(pts.map((p) => [p.x * m, -p.y * m] as P), a, z, wetM);
	const bridges = geo.roads.flatMap((r) => r.bridges.map((br) => ({ name: br.name ?? `(${r.name ?? r.ref ?? r.cls})`, l: len(r.pts, br.from, br.to) * geo.mPerUnit, wet: !!br.overWater, wet2: crosses(r.pts, br.from, br.to) })));
	const disagree = bridges.filter((b) => b.wet !== b.wet2).length;
	if (disagree) console.log(`  (${disagree} bridges where the built overWater flag and the same test on the decoded water disagree: the build tests the raw OSM water, or the file was clipped)`);
	const longest = bridges.filter((b) => b.wet).sort((a, b) => b.l - a.l).slice(0, 10);
	console.log(`  bridges: ${bridges.length} (${bridges.filter((b) => b.wet).length} over water, ${bridges.filter((b) => !b.name.startsWith('(')).length} named); longest over water: ${longest.map((b) => `${b.name} ${(b.l / 1000).toFixed(1)} km`).join('; ')}`);
	const spread = spreadVenues(geo);
	const names = Object.fromEntries(PLACES[city].map((p) => [p.id, p.name]));
	const missing = PLACES[city].filter((p) => !VENUES[city]?.[p.id]).map((p) => p.id);
	if (missing.length) { console.log(`  NO VENUE for ${missing.join(', ')}`); bad++; }
	console.log(`  venues (id: real → game spot, moved, flags):`);
	for (const v of spread) {
		const src = VENUES[city][v.id];
		const wetReal = isWater(geo, { x: v.trueX, y: v.trueY });
		console.log(`    ${v.id.padEnd(16)} ${(names[v.id] ?? '').padEnd(24)} ${src.source.padEnd(6)} (${v.trueX}, ${v.trueY}) → (${v.x}, ${v.y})  moved ${v.moved}${v.offMap ? `  OFF SLAB ${v.km} km` : ''}${wetReal ? '  real spot on water' : ''}${isWater(geo, v) ? '  GAME SPOT IN WATER' : ''}`);
		if (isWater(geo, v)) bad++;
	}
}
process.exit(bad ? 1 : 0);
