/**
 * A tiny TopoJSON decoder: enough for world-atlas (quantised, delta-encoded arcs; Polygon and
 * MultiPolygon geometries). Arcs stay shared so neighbouring countries simplify identically.
 */
import type { P } from './lib.ts';

export interface Topology {
	type: 'Topology';
	transform?: { scale: [number, number]; translate: [number, number] };
	arcs: number[][][];
	objects: Record<string, { type: 'GeometryCollection'; geometries: TopoGeometry[] }>;
}

export interface TopoGeometry {
	type: 'Polygon' | 'MultiPolygon' | null;
	id?: string;
	properties?: { name?: string };
	arcs?: number[][] | number[][][];
}

/** every arc as absolute lon/lat points */
export function decodeArcs(t: Topology): P[][] {
	const tr = t.transform;
	return t.arcs.map((arc) => {
		let x = 0, y = 0;
		return arc.map(([a, b]) => {
			if (tr) {
				x += a;
				y += b;
				return [x * tr.scale[0] + tr.translate[0], y * tr.scale[1] + tr.translate[1]] as P;
			}
			return [a, b] as P;
		});
	});
}

/** polygons of a geometry as lists of rings, each ring a list of arc references (~i = arc i reversed) */
export function polygonsOf(g: TopoGeometry): number[][][] {
	if (g.type === 'Polygon') return [g.arcs as number[][]];
	if (g.type === 'MultiPolygon') return g.arcs as number[][][];
	return [];
}

/** stitches a ring of arc references into points (no closing duplicate) */
export function ringPoints(refs: number[], arcs: P[][]): P[] {
	const out: P[] = [];
	for (const ref of refs) {
		const a = ref < 0 ? arcs[~ref].slice().reverse() : arcs[ref];
		for (let i = out.length ? 1 : 0; i < a.length; i++) out.push(a[i]);
	}
	if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
	return out;
}
