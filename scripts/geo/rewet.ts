/**
 * Re-flags which bridge decks cross water (`bw` on roads and railways) in the built city files, from the
 * water areas stored in them, with the same test the build uses (lib.ts deckCrossesWater). No download.
 *
 *   pnpm tsx scripts/geo/rewet.ts [city...]        # all six by default; --dry prints the changes only
 *
 * The build (city.ts) applies the test to the raw OSM water; this applies it to the stored, simplified water,
 * so a rebuild may differ on a deck or two at a simplified bank.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { City } from '../../src/lib/game/types.ts';
import type { CityRaw } from '../../src/lib/game/geo/index.ts';
import { deckCrossesWater, pointInPoly, type P } from './lib.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'src/lib/game/geo');
const ALL: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const cities = (args.filter((a) => !a.startsWith('--')) as City[]).filter((c) => ALL.includes(c));

const pairs = (flat: number[], q: number): P[] => {
	const out: P[] = [];
	let x = 0, y = 0;
	for (let i = 0; i + 1 < flat.length; i += 2) {
		x += flat[i];
		y += flat[i + 1];
		out.push([x * q, y * q]);
	}
	return out;
};

for (const city of cities.length ? cities : ALL) {
	const file = path.join(OUT, `${city}.json`);
	const text = fs.readFileSync(file, 'utf8');
	const raw = JSON.parse(text) as CityRaw;
	const areas = raw.water.map((w) => {
		const rings = w.p.map((r) => pairs(r, raw.q));
		let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
		for (const [x, y] of rings[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
		return { rings, x0, y0, x1, y1 };
	});
	const wet = (p: P) => areas.some((a) => p[0] >= a.x0 && p[0] <= a.x1 && p[1] >= a.y0 && p[1] <= a.y1 && pointInPoly(p, a.rings));
	let before = 0, after = 0, decks = 0;
	const changed: string[] = [];
	for (const [kind, list] of [['road', raw.roads], ['rail', raw.rail]] as const) {
		for (const r of list as { n?: string; p: number[]; b?: number[]; bn?: string[]; bw?: number[] }[]) {
			if (!r.b?.length) continue;
			const pts = pairs(r.p, raw.q);
			const bw: number[] = [];
			for (let i = 0; i + 1 < r.b.length; i += 2) {
				const was = r.bw?.[i / 2] ? 1 : 0;
				const now = deckCrossesWater(pts, r.b[i], r.b[i + 1], wet) ? 1 : 0;
				decks++;
				before += was;
				after += now;
				bw.push(now);
				if (was !== now) {
					let len = 0;
					for (let j = r.b[i] + 1; j <= r.b[i + 1]; j++) len += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
					changed.push(`${was ? '−' : '+'} ${kind} ${r.bn?.[i / 2] || r.n || '(unnamed)'} (${Math.round(len)} m deck)`);
				}
			}
			if (bw.some(Boolean)) r.bw = bw;
			else delete r.bw;
		}
	}
	console.log(`${city}: ${decks} decks, over water ${before} → ${after}`);
	const named = changed.filter((c) => !c.includes('(unnamed)'));
	if (named.length) console.log(`  ${named.slice(0, 30).join('\n  ')}${named.length > 30 ? `\n  … ${named.length - 30} more named` : ''}`);
	if (!dry) {
		// same shape as the build writes (one line, trailing newline); only bw changes
		fs.writeFileSync(file, JSON.stringify(raw) + '\n');
	}
}
