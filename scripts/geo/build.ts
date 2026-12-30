/**
 * Builds the world map (see docs/MAPS.md): Natural Earth outlines (public domain) from the world-atlas npm package.
 *
 *   pnpm tsx scripts/geo/build.ts [--clean]     # --clean deletes the raw downloads afterwards
 *
 * Raw downloads are cached in .qa/geo/raw (gitignored) and fetched only when missing. Writes world.json and
 * world-light.json in src/lib/game/geo. The six cities are made up and drawn by scripts/geo/invent.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWorld } from './world.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RAW = path.join(ROOT, '.qa/geo/raw');
const OUT = path.join(ROOT, 'src/lib/game/geo');

const write = (name: string, data: unknown) => {
	const text = JSON.stringify(data);
	fs.writeFileSync(path.join(OUT, name), text + '\n');
	console.log(`  wrote ${name} (${(text.length / 1024).toFixed(1)} KB)`);
};

async function main() {
	fs.mkdirSync(RAW, { recursive: true });
	for (const f of ['countries-110m.json', 'countries-50m.json']) {
		const file = path.join(RAW, f);
		if (fs.existsSync(file)) continue;
		const url = `https://cdn.jsdelivr.net/npm/world-atlas@2/${f}`;
		console.log(`  fetching ${url}`);
		const res = await fetch(url);
		if (!res.ok) throw new Error(`${url}: ${res.status}`);
		fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
	}
	const det = buildWorld(path.join(RAW, 'countries-50m.json'), { q: 100, tol: 0.03, minArea: 0.015 });
	const lite = buildWorld(path.join(RAW, 'countries-110m.json'), { q: 20, tol: 0.1, minArea: 0.05 });
	for (const s of [det.stats, lite.stats]) if (s.missing.length) console.warn('  no ISO code for', s.missing.join(', '));
	write('world.json', det.data);
	write('world-light.json', lite.data);
	if (process.argv.includes('--clean')) fs.rmSync(RAW, { recursive: true, force: true });
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
