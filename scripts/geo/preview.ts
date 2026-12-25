/**
 * 2D previews of the built geo data, to eyeball that the geography is right:
 *
 *   pnpm tsx scripts/geo/preview.ts [lagos ...] [world] [--out dir] [--box minX,minY,maxX,maxY] [--svg]
 *
 * Draws each city (map units, with the slab and the 360×300 box, real venue spots and their
 * spread-out game spots) and the world (flat map plus a globe with the japa routes) as SVG and
 * renders it to a JPEG with Playwright's Chromium (--svg keeps the SVG too; --box zooms in).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import type { City } from '../../src/lib/game/types.ts';
import { decodeCity, decodeWorld, globePoint, greatCircle, spreadVenues, VENUES, SLAB_MAP, type CityGeo, type CityRaw, type LonLat, type WorldRaw } from '../../src/lib/game/geo/index.ts';
import type { MapPt } from '../../src/lib/game/geo/transform.ts';
import { PLACES } from '../../src/lib/game/places.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GEO = path.join(ROOT, 'src/lib/game/geo');
const CITIES: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const OUTDIR = path.resolve(ROOT, outIdx >= 0 ? args[outIdx + 1] : '.qa/geo/geo-data/previews');
const picked = args.filter((a, i) => !a.startsWith('--') && (outIdx < 0 || i !== outIdx + 1) && (args.indexOf('--box') < 0 || i !== args.indexOf('--box') + 1));
const want = (k: string) => !picked.length || picked.includes(k);

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();
const d = (pts: MapPt[], close = false) => pts.map((p, i) => `${i ? 'L' : 'M'}${f1(p.x)} ${f1(p.y)}`).join('') + (close ? 'Z' : '');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const GREEN: Record<string, string> = { park: '#9fd28b', golf: '#b5e09c', reserve: '#8cc17a', wood: '#7fb36d', wetland: '#a8cfa0', grass: '#bfe0a8' };
const ROAD: Record<string, [string, number]> = { motorway: ['#e8875b', 2.2], trunk: ['#f0a35e', 1.9], primary: ['#f7d26b', 1.5], secondary: ['#fff6c8', 1.0] };

const boxIdx = args.indexOf('--box');
/** --box minX,minY,maxX,maxY: render only this part of the map (map units), bigger */
const ZOOM = boxIdx >= 0 ? args[boxIdx + 1].split(',').map(Number) : null;

function citySvg(geo: CityGeo): string {
	const S = ZOOM ? { minX: ZOOM[0], minY: ZOOM[1], maxX: ZOOM[2], maxY: ZOOM[3] } : SLAB_MAP;
	const W = S.maxX - S.minX, H = S.maxY - S.minY;
	const out: string[] = [];
	const k = ZOOM ? Math.min(1300 / W, 1100 / H) : 3;
	out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${S.minX - 4} ${S.minY - 18} ${W + 8} ${H + 40}" width="${Math.round((W + 8) * k)}" height="${Math.round((H + 40) * k)}" font-family="Helvetica, Arial, sans-serif">`);
	out.push(`<rect x="${S.minX - 4}" y="${S.minY - 18}" width="${W + 8}" height="${H + 40}" fill="#1d2433"/>`);
	out.push(`<rect x="${S.minX}" y="${S.minY}" width="${W}" height="${H}" fill="#eae6d8"/>`);
	out.push(`<g clip-path="url(#slab)"><clipPath id="slab"><rect x="${S.minX}" y="${S.minY}" width="${W}" height="${H}"/></clipPath>`);
	for (const g of geo.green) out.push(`<path d="${g.rings.map((r) => d(r, true)).join('')}" fill="${GREEN[g.kind] ?? '#a7cc86'}" fill-rule="evenodd"/>`);
	for (const a of geo.airports) {
		out.push(`<path d="${a.rings.map((r) => d(r, true)).join('')}" fill="#d6d3cc" stroke="#a8a29e" stroke-width="0.3"/>`);
		for (const r of a.runways) out.push(`<path d="${d(r.pts)}" stroke="#6b7280" stroke-width="${Math.max(0.8, r.width)}" fill="none"/>`);
	}
	for (const w of geo.water) out.push(`<path d="${w.rings.map((r) => d(r, true)).join('')}" fill="${w.kind === 'sea' ? '#3f8fd0' : '#5aa6e0'}" fill-rule="evenodd"/>`);
	for (const r of geo.rivers) if (!r.hasArea) out.push(`<path d="${d(r.pts)}" stroke="#5aa6e0" stroke-width="${r.kind === 'river' ? 0.9 : 0.6}" fill="none"/>`);
	for (const r of geo.rail) out.push(`<path d="${d(r.pts)}" stroke="#57534e" stroke-width="0.6" stroke-dasharray="1.5 1" fill="none"/>`);
	const order = [...geo.roads].sort((a, b) => ROAD[b.cls][1] - ROAD[a.cls][1]);
	for (const r of [...order].reverse()) {
		const [col, w] = ROAD[r.cls];
		const tun = new Set<number>();
		for (const t of r.tunnels) for (let i = t.from; i < t.to; i++) tun.add(i);
		out.push(`<path d="${d(r.pts)}" stroke="#78716c" stroke-width="${w + 0.5}" fill="none" stroke-linejoin="round" ${tun.size === r.pts.length - 1 ? 'stroke-dasharray="1 1"' : ''}/>`);
		out.push(`<path d="${d(r.pts)}" stroke="${col}" stroke-width="${w}" fill="none" stroke-linejoin="round"/>`);
	}
	// bridges on top, outlined dark
	for (const r of geo.roads) for (const br of r.bridges) {
		const seg = r.pts.slice(br.from, br.to + 1);
		out.push(`<path d="${d(seg)}" stroke="#111827" stroke-width="${ROAD[r.cls][1] + 1.4}" fill="none"/><path d="${d(seg)}" stroke="#f9fafb" stroke-width="${ROAD[r.cls][1]}" fill="none"/>`);
	}
	for (const l of geo.labels.filter((l) => ['city', 'town', 'suburb', 'island', 'quarter'].includes(l.kind)).slice(0, 90)) {
		out.push(`<text x="${f1(l.x)}" y="${f1(l.y)}" font-size="${l.kind === 'suburb' || l.kind === 'quarter' ? 3.6 : 4.6}" fill="#44403c" text-anchor="middle" opacity="0.8">${esc(l.name)}</text>`);
	}
	// venues: real spot (red), game spot after spreading (black ring), joined
	const spread = spreadVenues(geo);
	const names = Object.fromEntries(PLACES[geo.city].map((p) => [p.id, p.name]));
	for (const v of spread) {
		out.push(`<line x1="${v.trueX}" y1="${v.trueY}" x2="${v.x}" y2="${v.y}" stroke="#111" stroke-width="0.4"/>`);
		out.push(`<circle cx="${v.trueX}" cy="${v.trueY}" r="1.6" fill="#dc2626"/>`);
		out.push(`<circle cx="${v.x}" cy="${v.y}" r="2.4" fill="none" stroke="#111" stroke-width="0.6"/>`);
		out.push(`<text x="${v.x + 3}" y="${v.y + 1.4}" font-size="4" font-weight="700" fill="#111" stroke="#fff" stroke-width="0.8" paint-order="stroke">${esc(names[v.id] ?? v.id)}${v.offMap ? ` → ${v.km} km` : ''}</text>`);
	}
	out.push(`</g>`);
	out.push(`<rect x="0" y="0" width="360" height="300" fill="none" stroke="#dc2626" stroke-width="0.6" stroke-dasharray="3 2"/>`);
	out.push(`<text x="${S.minX}" y="${S.minY - 6}" font-size="9" font-weight="700" fill="#fff">${esc(geo.name)} — ${geo.mPerUnit} m per map unit, slab ${(W * geo.mPerUnit / 1000).toFixed(1)} × ${(H * geo.mPerUnit / 1000).toFixed(1)} km</text>`);
	out.push(`<text x="${S.minX}" y="${S.maxY + 12}" font-size="6" fill="#cbd5e1">${esc(geo.attribution)} · red: real spot · ring: spread game spot · dashed red: the 360×300 box · white-cored: bridges</text>`);
	out.push(`</svg>`);
	return out.join('\n');
}

function worldSvg(raw: WorldRaw, title: string): string {
	const w = decodeWorld(raw);
	const X = (p: LonLat) => (p[0] + 180) * 4, Y = (p: LonLat) => (90 - p[1]) * 4;
	const ring = (r: LonLat[]) => r.map((p, i) => `${i ? 'L' : 'M'}${X(p).toFixed(1)} ${Y(p).toFixed(1)}`).join('') + 'Z';
	const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 1000" width="1440" height="1000" font-family="Helvetica, Arial, sans-serif">`, `<rect width="1440" height="1000" fill="#1d4e7a"/>`];
	const hi = new Set(['NG', 'GB', 'CA', 'US']);
	// rings can run past 180° (Russia's far east, Fiji): draw those a second time one lap to the west
	const twice = (svg: string, east: number) => (east > 180 ? svg + svg.replace('<path ', '<path transform="translate(-1440 0)" ') : svg);
	for (const c of w.countries) out.push(twice(`<path d="${c.polygons.flatMap((p) => p.map(ring)).join('')}" fill="${hi.has(c.a2) ? '#f3c33d' : '#a7cc86'}" fill-rule="evenodd"/>`, c.bbox[2]));
	for (const l of w.lines) if (l.kind !== 'cut') out.push(twice(`<path d="${l.pts.map((p, i) => `${i ? 'L' : 'M'}${X(p).toFixed(1)} ${Y(p).toFixed(1)}`).join('')}" stroke="${l.kind === 'coast' ? '#24543a' : '#ffffff'}" stroke-width="${l.kind === 'coast' ? 0.7 : 0.4}" fill="none"/>`, Math.max(...l.pts.map((p) => p[0]))));
	for (const c of w.countries) if (hi.has(c.a2) || ['FR', 'BR', 'IN', 'CN', 'AU', 'ZA', 'RU', 'GH'].includes(c.a2)) out.push(`<text x="${X(c.label)}" y="${Y(c.label)}" font-size="9" text-anchor="middle" fill="#1f2937">${c.a2}</text>`);
	// the japa routes from Lagos
	for (const to of ['london', 'toronto', 'houston'] as const) {
		const a = w.cities.lagos, b = w.cities[to];
		const gc = greatCircle([a.lon, a.lat], [b.lon, b.lat], 48);
		out.push(`<path d="${gc.map((p, i) => `${i ? 'L' : 'M'}${X(p).toFixed(1)} ${Y(p).toFixed(1)}`).join('')}" stroke="#dc2626" stroke-width="1.5" fill="none" stroke-dasharray="5 3"/>`);
	}
	for (const c of Object.values(w.cities)) out.push(`<circle cx="${X([c.lon, c.lat])}" cy="${Y([c.lon, c.lat])}" r="3" fill="#dc2626"/>`);
	// a globe inset centred on the Atlantic
	const R = 170, cx = 1240, cy = 800, centre: LonLat = [-30, 30];
	out.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="#2a6aa3" stroke="#fff" stroke-width="1"/>`);
	for (const c of w.countries) for (const p of c.polygons) {
		const r = p[0];
		const g = r.map((q) => globePoint(q, centre));
		if (!g.some((q) => q.visible)) continue;
		out.push(`<path d="${g.map((q, i) => `${i ? 'L' : 'M'}${(cx + q.x * R).toFixed(1)} ${(cy - q.y * R).toFixed(1)}`).join('')}Z" fill="${hi.has(c.a2) ? '#f3c33d' : '#a7cc86'}" stroke="#24543a" stroke-width="0.3" opacity="${g.every((q) => q.visible) ? 1 : 0.5}"/>`);
	}
	for (const to of ['london', 'toronto', 'houston'] as const) {
		const a = w.cities.lagos, b = w.cities[to];
		const g = greatCircle([a.lon, a.lat], [b.lon, b.lat], 48).map((q) => globePoint(q, centre));
		out.push(`<path d="${g.map((q, i) => `${i ? 'L' : 'M'}${(cx + q.x * R).toFixed(1)} ${(cy - q.y * R).toFixed(1)}`).join('')}" stroke="#dc2626" stroke-width="1.5" fill="none"/>`);
	}
	out.push(`<text x="12" y="24" font-size="18" font-weight="700" fill="#fff">${esc(title)} — ${w.countries.length} countries, ${w.lines.length} arcs · Natural Earth</text></svg>`);
	return out.join('\n');
}

async function main() {
	fs.mkdirSync(OUTDIR, { recursive: true });
	const jobs: { name: string; svg: string }[] = [];
	for (const city of CITIES) {
		if (!want(city)) continue;
		const file = path.join(GEO, `${city}.json`);
		if (!fs.existsSync(file)) { console.warn(`no ${city}.json`); continue; }
		const geo = decodeCity(JSON.parse(fs.readFileSync(file, 'utf8')) as CityRaw);
		jobs.push({ name: ZOOM ? `${city}-zoom` : city, svg: citySvg(geo) });
		if (!VENUES[city]) console.warn(`no venues for ${city}`);
	}
	if (want('world')) {
		for (const [f, title] of [['world-light', 'World (light, 1:110m)'], ['world', 'World (detailed, 1:50m)']]) {
			const file = path.join(GEO, `${f}.json`);
			if (fs.existsSync(file)) jobs.push({ name: f, svg: worldSvg(JSON.parse(fs.readFileSync(file, 'utf8')) as WorldRaw, title) });
		}
	}
	const browser = await chromium.launch();
	const page = await browser.newPage();
	for (const j of jobs) {
		if (args.includes('--svg')) fs.writeFileSync(path.join(OUTDIR, `${j.name}.svg`), j.svg);
		const m = j.svg.match(/width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"/)!;
		const [w, h] = [Math.ceil(+m[1]), Math.ceil(+m[2])];
		await page.setViewportSize({ width: w, height: h });
		await page.setContent(`<html><body style="margin:0">${j.svg}</body></html>`);
		const jpg = path.join(OUTDIR, `${j.name}.jpg`);
		await page.screenshot({ path: jpg, type: 'jpeg', quality: 80, fullPage: true });
		console.log(`  ${path.relative(ROOT, jpg)} (${(fs.statSync(jpg).size / 1024).toFixed(0)} KB)`);
	}
	await browser.close();
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
