/**
 * Builds the game's real-world map data (see docs/MAPS.md).
 *
 *   pnpm tsx scripts/geo/build.ts                 # everything: world, venues, six cities
 *   pnpm tsx scripts/geo/build.ts world lagos     # just these (also: venues, landmarks, abuja, ph, london, toronto, houston)
 *   pnpm tsx scripts/geo/build.ts --clean         # delete the raw downloads afterwards
 *   pnpm tsx scripts/geo/build.ts venues --offline   # the venues without Overpass: hand-picked spots from the spec,
 *                                                    # OSM-matched ones kept as built (venues.ts localVenues)
 *
 * Raw downloads are cached in .qa/geo/raw (gitignored) and fetched only when missing:
 *   - Natural Earth outlines from the world-atlas npm package on jsDelivr (public domain)
 *   - OpenStreetMap extracts from the public Overpass API (ODbL)
 * Outputs go to src/lib/game/geo/*.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { City } from '../../src/lib/game/types.ts';
import { buildWorld } from './world.ts';
import { buildCity, fetchCity, fetchedAt } from './city.ts';
import { buildVenues, localVenues, type VenueOut } from './venues.ts';
import { buildLandmarks } from './landmarks.ts';
import { BUILD } from './config.ts';
import { freeMB, USER_AGENT } from './overpass.ts';
import { CITY_TRANSFORMS } from '../../src/lib/game/geo/cities.ts';
import { project, SLAB_BOX } from '../../src/lib/game/geo/transform.ts';
import { PLACES } from '../../src/lib/game/places.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const RAW = path.join(ROOT, '.qa/geo/raw');
export const OUT = path.join(ROOT, 'src/lib/game/geo');
const CITIES: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
const WORLD_FILES = ['countries-110m.json', 'countries-50m.json'];

const args = process.argv.slice(2);
const clean = args.includes('--clean');
const offline = args.includes('--offline');
const picked = args.filter((a) => !a.startsWith('--'));
const want = (k: string) => !picked.length || picked.includes(k);

function checkDisk() {
	const free = freeMB(ROOT);
	if (free < 300) throw new Error(`only ${free.toFixed(0)} MB free; stopping (need 300 MB)`);
	return free;
}

const write = (name: string, data: unknown) => {
	const file = path.join(OUT, name);
	const text = JSON.stringify(data);
	fs.writeFileSync(file, text + '\n');
	console.log(`  wrote ${path.relative(ROOT, file)} (${(text.length / 1024).toFixed(1)} KB)`);
	return text.length;
};

async function fetchWorld() {
	const dir = path.join(RAW, 'world');
	fs.mkdirSync(dir, { recursive: true });
	for (const f of WORLD_FILES) {
		const file = path.join(dir, f);
		if (fs.existsSync(file)) continue;
		checkDisk();
		const url = `https://cdn.jsdelivr.net/npm/world-atlas@2/${f}`;
		console.log(`  fetching ${url}`);
		const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
		if (!res.ok) throw new Error(`${url}: ${res.status}`);
		fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
	}
}

/** rewrites the venue table at the end of docs/MAPS.md (between the venues markers) */
function venueTable(all: Partial<Record<City, Record<string, VenueOut>>>) {
	const doc = path.join(ROOT, 'docs/MAPS.md');
	if (!fs.existsSync(doc)) return;
	const text = fs.readFileSync(doc, 'utf8');
	const [a, b] = ['<!-- venues:start -->', '<!-- venues:end -->'];
	if (!text.includes(a) || !text.includes(b)) return;
	const rows: string[] = [];
	for (const city of CITIES) {
		const t = CITY_TRANSFORMS[city];
		for (const [id, v] of Object.entries(all[city] ?? {})) {
			const name = PLACES[city].find((p) => p.id === id)?.name ?? id;
			const m = project(t, v.lat, v.lon);
			const off = m.x < SLAB_BOX.minX || m.x > SLAB_BOX.maxX || m.y < SLAB_BOX.minY || m.y > SLAB_BOX.maxY;
			rows.push(`| ${city} | \`${id}\` | ${name} | ${v.lat.toFixed(5)}, ${v.lon.toFixed(5)} | ${m.x.toFixed(0)}, ${m.y.toFixed(0)}${off ? ' (off slab)' : ''} | ${v.source}${v.osm ? ` ([${v.osm}](https://www.openstreetmap.org/${v.osm}))` : ''} | ${v.note.replace(/\|/g, '/')} |`);
		}
	}
	const table = ['| City | Id | Name | lat, lon | Map x, y | Source | Note |', '| --- | --- | --- | --- | --- | --- | --- |', ...rows].join('\n');
	fs.writeFileSync(doc, text.slice(0, text.indexOf(a) + a.length) + '\n' + table + '\n' + text.slice(text.indexOf(b)));
	console.log('  updated the venue table in docs/MAPS.md');
}

async function main() {
	console.log(`geo build: ${checkDisk().toFixed(0)} MB free`);
	fs.mkdirSync(OUT, { recursive: true });

	if (want('world')) {
		console.log('world');
		await fetchWorld();
		const det = buildWorld(path.join(RAW, 'world', 'countries-50m.json'), BUILD.world.detailed);
		const lite = buildWorld(path.join(RAW, 'world', 'countries-110m.json'), BUILD.world.light);
		for (const s of [det.stats, lite.stats]) if (s.missing.length) console.warn('  no ISO code for', s.missing.join(', '));
		write('world.json', det.data);
		write('world-light.json', lite.data);
	}

	if (want('venues') || CITIES.some(want)) {
		console.log('venues');
		const file = path.join(OUT, 'venues.json');
		const all: Partial<Record<City, Record<string, VenueOut>>> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
		for (const city of CITIES) {
			if (!want('venues') && !want(city)) continue;
			checkDisk();
			const { venues, warnings } = offline ? localVenues(city, all[city]) : await buildVenues(city, RAW);
			all[city] = venues;
			for (const w of warnings) console.warn('  ' + w);
		}
		write('venues.json', Object.fromEntries(CITIES.filter((c) => all[c]).map((c) => [c, all[c]])));
		venueTable(all);
	}

	if (want('landmarks')) {
		console.log('landmarks');
		checkDisk();
		const { landmarks, warnings } = await buildLandmarks(RAW);
		for (const w of warnings) console.warn('  ' + w);
		write('landmarks.json', {
			attribution: '© OpenStreetMap contributors',
			licence: 'Derived from OpenStreetMap data, available under the Open Database License (ODbL 1.0): https://www.openstreetmap.org/copyright',
			...landmarks
		});
	}

	for (const city of CITIES) {
		if (!want(city)) continue;
		console.log(city);
		checkDisk();
		const conf = BUILD.cities[city];
		const raw = await fetchCity(city, conf, RAW);
		const { data, warnings } = buildCity(city, conf, raw, fetchedAt(city, conf, RAW));
		for (const w of warnings) console.warn('  ' + w);
		console.log(`  water ${data.water.length}, rivers ${data.rivers.length}, green ${data.green.length}, roads ${data.roads.length}, rail ${data.rail.length}, airports ${data.airports.length}, labels ${data.places.length}`);
		write(`${city}.json`, data);
	}

	if (clean) {
		fs.rmSync(RAW, { recursive: true, force: true });
		console.log('  deleted raw downloads');
	}
	console.log(`done: ${freeMB(ROOT).toFixed(0)} MB free`);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
