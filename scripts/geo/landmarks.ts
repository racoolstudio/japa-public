/**
 * The cities' signature structures (not places you can visit): the CN Tower, Tower Bridge and Aso Rock.
 * Their coordinates come from OpenStreetMap: one small Overpass query for all of them, matched by name
 * near a known spot, preferring the feature that is the structure itself (the tower, the bridge, the
 * rock) over anything else that carries the name. Output: src/lib/game/geo/landmarks.json, read by
 * map.ts (via geo/index.ts LANDMARKS) and drawn by city3d / scene/city.ts.
 */
import path from 'node:path';
import type { City } from '../../src/lib/game/types.ts';
import { cachePath, overpass, type OsmEl } from './overpass.ts';

export type LandmarkKind = 'cnTower' | 'towerBridge' | 'asoRock';

export interface LandmarkSpec {
	kind: LandmarkKind;
	/** the name shown in the game */
	name: string;
	/** where to look (a rough position from general knowledge) and how far, in metres */
	near: [number, number];
	r: number;
	/** OSM name, as a case-insensitive regex */
	osm: string;
	/** higher is better: how much a feature's tags say it is the structure itself */
	rank: (t: Record<string, string>) => number;
}

export const LANDMARK_SPECS: Partial<Record<City, LandmarkSpec[]>> = {
	abuja: [
		{
			kind: 'asoRock', name: 'Aso Rock', near: [9.0836, 7.535], r: 6000, osm: '^Aso (Rock|Hill)$',
			// the rock itself (a peak or a rock outcrop) rather than the villa or a road named after it
			rank: (t) => (t.natural === 'peak' || t.natural === 'rock' || t.natural === 'bare_rock' || t.natural === 'hill' ? 3 : t.natural ? 2 : t.place === 'locality' ? 1 : 0)
		}
	],
	london: [
		{
			kind: 'towerBridge', name: 'Tower Bridge', near: [51.5055, -0.0754], r: 1500, osm: '^Tower Bridge$',
			// the bridge structure (man_made=bridge, the outline of the whole bridge) over the road that crosses it
			rank: (t) => (t.man_made === 'bridge' ? 3 : t.bridge && t.highway ? 2 : t.tourism ? 1 : 0)
		}
	],
	toronto: [
		{
			kind: 'cnTower', name: 'CN Tower', near: [43.6426, -79.3871], r: 1500, osm: '^CN Tower$',
			rank: (t) => (t.man_made === 'tower' || t['tower:type'] ? 3 : t.building ? 2 : t.tourism ? 1 : 0)
		}
	]
};

export interface LandmarkOut {
	kind: LandmarkKind;
	name: string;
	lat: number;
	lon: number;
	/** the OSM feature (type/id) the coordinate came from, and its name there */
	osm: string;
	osmName: string;
}

const ql = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

export function landmarkQuery(): string {
	const specs = Object.values(LANDMARK_SPECS).flat();
	const parts = specs.map((s) => `  nwr["name"~"${ql(s.osm)}",i](around:${s.r},${s.near[0]},${s.near[1]});`);
	return `[out:json][timeout:60];\n(\n${parts.join('\n')}\n);\nout center tags;`;
}

const distM = (a: [number, number], b: [number, number]) => {
	const dy = (a[0] - b[0]) * 110_574, dx = (a[1] - b[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180);
	return Math.hypot(dx, dy);
};
const pos = (e: OsmEl): [number, number] | null => (e.type === 'node' ? [e.lat, e.lon] : e.center ? [e.center.lat, e.center.lon] : null);

/** one query for every landmark (cached in rawDir like the rest of the build) */
export async function buildLandmarks(rawDir: string): Promise<{ landmarks: Partial<Record<City, LandmarkOut[]>>; warnings: string[] }> {
	const q = landmarkQuery();
	const els = await overpass(q, cachePath(path.join(rawDir, 'landmarks'), 'landmarks', q));
	const landmarks: Partial<Record<City, LandmarkOut[]>> = {};
	const warnings: string[] = [];
	for (const [city, specs] of Object.entries(LANDMARK_SPECS) as [City, LandmarkSpec[]][]) {
		for (const s of specs) {
			const re = new RegExp(s.osm, 'i');
			let best: { e: OsmEl; p: [number, number]; rank: number; d: number } | null = null;
			for (const e of els) {
				const p = pos(e);
				if (!p || !e.tags?.name || !re.test(e.tags.name)) continue;
				const d = distM(p, s.near);
				if (d > s.r * 1.05) continue;
				const rank = s.rank(e.tags);
				if (!best || rank > best.rank || (rank === best.rank && d < best.d)) best = { e, p, rank, d };
			}
			if (!best) {
				warnings.push(`${city}/${s.kind}: no OSM match for /${s.osm}/ within ${s.r} m; left out`);
				continue;
			}
			(landmarks[city] ??= []).push({ kind: s.kind, name: s.name, lat: +best.p[0].toFixed(5), lon: +best.p[1].toFixed(5), osm: `${best.e.type}/${best.e.id}`, osmName: best.e.tags!.name });
		}
	}
	return { landmarks, warnings };
}
