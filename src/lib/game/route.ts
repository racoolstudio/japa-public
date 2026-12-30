/**
 * Trip routes on the 3D map (docs/SIM-SPEC.md §1.8): a graph of the city's real roads (rails for the train),
 * A* between the road points nearest two spots, then simplified (Douglas–Peucker) and smoothed (centripetal
 * Catmull–Rom). When there is no road near, A* fails or the road way is a silly detour, a straight line with
 * a gentle arc. Pure: no three.js, no DOM (idle slices come from the caller's scheduler, or none).
 */
import { roadTopAt, type Layout, type Road, type Vec2 } from '#lib/game/city3d.ts';

/** a point of a route: ground x, z and the height of the surface under it (bridge decks rise) */
export interface RoutePt {
	x: number;
	y: number;
	z: number;
}
export interface Route {
	pts: RoutePt[];
	/** arc length of pts at each point, and the total */
	cum: number[];
	len: number;
	/** the way went along the roads (false: the straight fallback) */
	road: boolean;
	/** why it is the straight fallback, for the dev hook */
	why?: 'no-graph' | 'no-road-near' | 'no-path' | 'detour';
}
export type GraphKind = 'road' | 'rail';

/** the graph: nodes on a 0.25 grid, undirected weighted edges */
export interface RoadGraph {
	kind: GraphKind;
	xs: number[];
	ys: number[];
	zs: number[];
	/** neighbours of each node, and the edge lengths beside them */
	adj: number[][];
	w: number[][];
	/** node ids per 2-unit cell, for nearest lookups */
	cells: Map<number, number[]>;
	/** edges (node pairs, flat) per 2-unit cell, for the nearest road point */
	ecells: Map<number, number[]>;
}

export const ROUTE = {
	snap: 0.25,
	junction: 0.4,
	tee: 0.6,
	/** a loose end that still leaves its part of the map cut off joins the nearest other part within this */
	bridge: 2,
	/** a road end within `bridge` of another road joins it when the way round by road is longer than loop × the gap + 1.5 */
	loop: 3,
	/** two roads' points this close join on the same terms (a junction the clipping took apart) */
	near: 0.9,
	reach: 8,
	simplify: 0.15,
	detour: 2.2,
	arc: 0.1,
	/** slice budget when built in idle time, ms */
	sliceMs: 40
};
const CELL = 2;
const cellKey = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);

/** a step-by-step build: each next() does a bounded chunk of work; the last returns the graph */
export function* graphSteps(layout: Layout, kind: GraphKind): Generator<undefined, RoadGraph, void> {
	const g: RoadGraph = { kind, xs: [], ys: [], zs: [], adj: [], w: [], cells: new Map(), ecells: new Map() };
	const snapIdx = new Map<string, number>();
	const addCell = (id: number) => {
		const k = cellKey(Math.floor(g.xs[id] / CELL), Math.floor(g.zs[id] / CELL));
		let a = g.cells.get(k);
		if (!a) g.cells.set(k, (a = []));
		a.push(id);
	};
	const node = (x: number, y: number, z: number) => {
		const sx = Math.round(x / ROUTE.snap), sz = Math.round(z / ROUTE.snap);
		const key = `${sx},${sz}`;
		let id = snapIdx.get(key);
		if (id === undefined) {
			id = g.xs.length;
			snapIdx.set(key, id);
			g.xs.push(sx * ROUTE.snap);
			g.ys.push(y);
			g.zs.push(sz * ROUTE.snap);
			g.adj.push([]);
			g.w.push([]);
			addCell(id);
		} else g.ys[id] = Math.max(g.ys[id], y);
		return id;
	};
	const link = (a: number, b: number) => {
		if (a === b || g.adj[a].includes(b)) return;
		const d = Math.hypot(g.xs[a] - g.xs[b], g.zs[a] - g.zs[b]);
		g.adj[a].push(b);
		g.w[a].push(d);
		g.adj[b].push(a);
		g.w[b].push(d);
	};
	const roads = layout.roads.filter((r) => r.kind === kind && r.pts.length > 1);
	/** the node ids along each road, in order */
	const chains: number[][] = [];
	let work = 0;
	for (const r of roads) {
		const ids: number[] = [];
		for (let i = 0; i < r.pts.length; i++) {
			const id = node(r.pts[i].x, roadTopAt(r, r.cum[i]), r.pts[i].z);
			if (ids.length && ids[ids.length - 1] !== id) link(ids[ids.length - 1], id);
			if (!ids.length || ids[ids.length - 1] !== id) ids.push(id);
		}
		chains.push(ids);
		if ((work += r.pts.length) > 1500) { work = 0; yield; }
	}
	// junctions: vertices of two roads within 0.4 of each other
	const roadOf = new Int32Array(g.xs.length).fill(-1);
	chains.forEach((ids, ri) => { for (const id of ids) roadOf[id] = roadOf[id] === -1 || roadOf[id] === ri ? ri : -2; });
	for (let id = 0; id < g.xs.length; id++) {
		const x = g.xs[id], z = g.zs[id];
		const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
		for (let dx = -1; dx <= 1; dx++)
			for (let dz = -1; dz <= 1; dz++) {
				for (const o of g.cells.get(cellKey(cx + dx, cz + dz)) ?? []) {
					if (o <= id || (roadOf[o] === roadOf[id] && roadOf[o] >= 0)) continue;
					if (Math.hypot(g.xs[o] - x, g.zs[o] - z) <= ROUTE.junction) link(id, o);
				}
			}
		if (++work > 3000) { work = 0; yield; }
	}
	// T-junctions: a road's end within 0.6 of another road's segment joins it there
	const segCells = new Map<number, [number, number, number][]>();
	chains.forEach((ids, ri) => {
		for (let i = 0; i + 1 < ids.length; i++) {
			const a = ids[i], b = ids[i + 1];
			const x0 = Math.floor(Math.min(g.xs[a], g.xs[b]) / CELL), x1 = Math.floor(Math.max(g.xs[a], g.xs[b]) / CELL);
			const z0 = Math.floor(Math.min(g.zs[a], g.zs[b]) / CELL), z1 = Math.floor(Math.max(g.zs[a], g.zs[b]) / CELL);
			for (let cx = x0; cx <= x1; cx++)
				for (let cz = z0; cz <= z1; cz++) {
					const k = cellKey(cx, cz);
					let s = segCells.get(k);
					if (!s) segCells.set(k, (s = []));
					s.push([ri, a, b]);
				}
		}
	});
	yield;
	chains.forEach((ids, ri) => {
		for (const end of [ids[0], ids[ids.length - 1]]) {
			if (end === undefined) continue;
			const x = g.xs[end], z = g.zs[end];
			let best: { a: number; b: number; t: number; d: number } | null = null;
			const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
			for (let dx = -1; dx <= 1; dx++)
				for (let dz = -1; dz <= 1; dz++)
					for (const [rj, a, b] of segCells.get(cellKey(cx + dx, cz + dz)) ?? []) {
						if (rj === ri || a === end || b === end) continue;
						const ux = g.xs[b] - g.xs[a], uz = g.zs[b] - g.zs[a];
						const l2 = ux * ux + uz * uz || 1;
						const t = Math.max(0, Math.min(1, ((x - g.xs[a]) * ux + (z - g.zs[a]) * uz) / l2));
						const d = Math.hypot(g.xs[a] + ux * t - x, g.zs[a] + uz * t - z);
						if (d <= ROUTE.tee && (!best || d < best.d)) best = { a, b, t, d };
					}
			if (!best) continue;
			const px = g.xs[best.a] + (g.xs[best.b] - g.xs[best.a]) * best.t, pz = g.zs[best.a] + (g.zs[best.b] - g.zs[best.a]) * best.t;
			const py = g.ys[best.a] + (g.ys[best.b] - g.ys[best.a]) * best.t;
			const mid = node(px, py, pz);
			link(best.a, mid);
			link(mid, best.b);
			link(end, mid);
		}
	});
	yield;
	// crossings: two roads that cross with no shared point join where they cross (not a deck over a road)
	const crossings: [number, number, number, number, number, number, number][] = [];
	for (const list of segCells.values()) {
		for (let i = 0; i < list.length; i++)
			for (let j = i + 1; j < list.length; j++) {
				const [ri, a, b] = list[i], [rj, c, d] = list[j];
				if (ri === rj || a === c || a === d || b === c || b === d) continue;
				const ax = g.xs[a], az = g.zs[a], bx = g.xs[b], bz = g.zs[b], cx = g.xs[c], cz = g.zs[c], dx = g.xs[d], dz = g.zs[d];
				const den = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx);
				if (Math.abs(den) < 1e-9) continue;
				const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / den;
				const u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / den;
				if (t <= 0.02 || t >= 0.98 || u <= 0.02 || u >= 0.98) continue;
				const y1 = g.ys[a] + (g.ys[b] - g.ys[a]) * t, y2 = g.ys[c] + (g.ys[d] - g.ys[c]) * u;
				if (Math.abs(y1 - y2) > 0.2) continue;
				crossings.push([a, b, c, d, ax + (bx - ax) * t, Math.max(y1, y2), az + (bz - az) * t]);
			}
		if (++work > 400) { work = 0; yield; }
	}
	for (const [a, b, c, d, x, y, z] of crossings) {
		const mid = node(x, y, z);
		for (const e of [a, b, c, d]) link(mid, e);
	}
	yield;
	// loose ends: the map's roads are clipped and merged (one road for two carriageways), which leaves gaps a little
	// wider than a junction; a road end whose part of the network is cut off joins the nearest other part (≤ 2)
	const parent = new Int32Array(g.xs.length).map((_, i) => i);
	const find = (i: number): number => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]];
		return i;
	};
	for (let a = 0; a < g.xs.length; a++) for (const b of g.adj[a]) parent[find(a)] = find(b);
	for (let id = 0; id < g.xs.length; id++) {
		if (g.adj[id].length !== 1) continue;
		const x = g.xs[id], z = g.zs[id];
		const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
		let best = -1, bd = ROUTE.bridge;
		for (let dx = -1; dx <= 1; dx++)
			for (let dz = -1; dz <= 1; dz++)
				for (const o of g.cells.get(cellKey(cx + dx, cz + dz)) ?? []) {
					if (find(o) === find(id) || Math.abs(g.ys[o] - g.ys[id]) > 0.2) continue;
					const d = Math.hypot(g.xs[o] - x, g.zs[o] - z);
					if (d < bd) { bd = d; best = o; }
				}
		if (best >= 0) {
			link(id, best);
			parent[find(id)] = find(best);
		}
		if (++work > 3000) { work = 0; yield; }
	}
	yield;
	// short gaps: only the big roads are kept, so a road often stops just short of the next one (London's south
	// bank). A road end still joins the nearest point of another road within ROUTE.bridge when the way round by
	// road is much longer than the gap (> ROUTE.loop × gap + 1.5), the gap is dry (no driving through a river
	// beside its bridge) and level (never up onto a deck). Rails keep only the cut-off join above.
	if (kind === 'road') {
		const chainOf = new Map<number, number>();
		chains.forEach((ids, ri) => { for (const e of [ids[0], ids[ids.length - 1]]) if (e !== undefined) chainOf.set(e, ri); });
		const dry = (x0: number, z0: number, x1: number, z1: number) => {
			const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.15);
			for (let k = 1; k < n; k++) if (layout.isWater({ x: x0 + ((x1 - x0) * k) / n, z: z0 + ((z1 - z0) * k) / n })) return false;
			return true;
		};
		/** is one of `to` (node → the rest of the way from it) within `limit` by road from `from`? */
		const within = (from: number, to: Map<number, number>, limit: number) => {
			const dist = new Map<number, number>([[from, 0]]);
			const open = [from];
			while (open.length) {
				let bi = 0;
				for (let i = 1; i < open.length; i++) if (dist.get(open[i])! < dist.get(open[bi])!) bi = i;
				const u = open[bi];
				open[bi] = open[open.length - 1];
				open.pop();
				const du = dist.get(u)!;
				const rest = to.get(u);
				if (rest !== undefined && du + rest <= limit) return true;
				for (let k = 0; k < g.adj[u].length; k++) {
					const v = g.adj[u][k], dv = du + g.w[u][k];
					if (dv > limit) continue;
					const old = dist.get(v);
					if (old === undefined) open.push(v);
					if (old === undefined || dv < old) dist.set(v, dv);
				}
			}
			return false;
		};
		for (const [end, ri] of chainOf) {
			if (g.adj[end].length !== 1) continue;
			const x = g.xs[end], y = g.ys[end], z = g.zs[end];
			const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
			let best: { a: number; b: number; t: number; d: number } | null = null;
			for (let dx = -1; dx <= 1; dx++)
				for (let dz = -1; dz <= 1; dz++)
					for (const [rj, a, b] of segCells.get(cellKey(cx + dx, cz + dz)) ?? []) {
						if (rj === ri || a === end || b === end) continue;
						const ux = g.xs[b] - g.xs[a], uz = g.zs[b] - g.zs[a];
						const l2 = ux * ux + uz * uz || 1;
						const t = Math.max(0, Math.min(1, ((x - g.xs[a]) * ux + (z - g.zs[a]) * uz) / l2));
						const d = Math.hypot(g.xs[a] + ux * t - x, g.zs[a] + uz * t - z);
						if (d >= ROUTE.bridge || (best && d >= best.d)) continue;
						if (Math.abs(g.ys[a] + (g.ys[b] - g.ys[a]) * t - y) > 0.2) continue;
						best = { a, b, t, d };
					}
			if (!best) continue;
			const { a, b, t, d } = best;
			const px = g.xs[a] + (g.xs[b] - g.xs[a]) * t, pz = g.zs[a] + (g.zs[b] - g.zs[a]) * t;
			if (!dry(x, z, px, pz)) continue;
			const to = new Map([[a, Math.hypot(g.xs[a] - px, g.zs[a] - pz)]]);
			to.set(b, Math.min(to.get(b) ?? Infinity, Math.hypot(g.xs[b] - px, g.zs[b] - pz)));
			if (within(end, to, ROUTE.loop * d + 1.5)) continue;
			const mid = node(px, g.ys[a] + (g.ys[b] - g.ys[a]) * t, pz);
			link(a, mid);
			link(mid, b);
			link(end, mid);
			if (++work > 40) { work = 0; yield; }
		}
		yield;
		// two roads that pass within ROUTE.near of each other at a bend (a junction the clipping took apart) join
		// at their nearest points, on the same terms
		const n0 = g.xs.length;
		for (let id = 0; id < n0; id++) {
			const x = g.xs[id], z = g.zs[id];
			const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
			let best = -1, bd = ROUTE.near;
			for (let dx = -1; dx <= 1; dx++)
				for (let dz = -1; dz <= 1; dz++)
					for (const o of g.cells.get(cellKey(cx + dx, cz + dz)) ?? []) {
						if (o <= id || g.adj[id].includes(o)) continue;
						if (o < roadOf.length && id < roadOf.length && roadOf[o] >= 0 && roadOf[o] === roadOf[id]) continue;
						if (Math.abs(g.ys[o] - g.ys[id]) > 0.2) continue;
						const d = Math.hypot(g.xs[o] - x, g.zs[o] - z);
						if (d < bd) { bd = d; best = o; }
					}
			if (best < 0 || !dry(x, z, g.xs[best], g.zs[best])) continue;
			if (within(id, new Map([[best, 0]]), ROUTE.loop * bd + 1.5)) continue;
			link(id, best);
			if (++work > 40) { work = 0; yield; }
		}
	}
	// every edge into the cells it passes, for the nearest road point
	for (let a = 0; a < g.xs.length; a++) {
		for (const b of g.adj[a]) {
			if (b < a) continue;
			const x0 = Math.floor(Math.min(g.xs[a], g.xs[b]) / CELL), x1 = Math.floor(Math.max(g.xs[a], g.xs[b]) / CELL);
			const z0 = Math.floor(Math.min(g.zs[a], g.zs[b]) / CELL), z1 = Math.floor(Math.max(g.zs[a], g.zs[b]) / CELL);
			for (let cx = x0; cx <= x1; cx++)
				for (let cz = z0; cz <= z1; cz++) {
					const k = cellKey(cx, cz);
					let e = g.ecells.get(k);
					if (!e) g.ecells.set(k, (e = []));
					e.push(a, b);
				}
		}
	}
	return g;
}

/** builds the whole graph at once (scripts, checks, or when there is no idle time to wait for) */
export function buildGraph(layout: Layout, kind: GraphKind): RoadGraph {
	const it = graphSteps(layout, kind);
	for (;;) {
		const r = it.next();
		if (r.done) return r.value;
	}
}

type Idle = (cb: (d: { timeRemaining(): number; didTimeout?: boolean }) => void, o?: { timeout: number }) => number;
const graphs = new WeakMap<Layout, Partial<Record<GraphKind, { graph: RoadGraph | null; ready: Promise<RoadGraph> }>>>();

/**
 * The layout's graph, built once, lazily, in idle slices of at most 40 ms (requestIdleCallback where there is
 * one, else timers). Cached per layout; dropGraphs forgets it with the city scene.
 */
export function roadGraph(layout: Layout, kind: GraphKind): Promise<RoadGraph> {
	let byKind = graphs.get(layout);
	if (!byKind) graphs.set(layout, (byKind = {}));
	const have = byKind[kind];
	if (have) return have.ready;
	const entry: { graph: RoadGraph | null; ready: Promise<RoadGraph> } = { graph: null, ready: null as unknown as Promise<RoadGraph> };
	entry.ready = new Promise<RoadGraph>((resolve, reject) => {
		const it = graphSteps(layout, kind);
		const idle = (globalThis as { requestIdleCallback?: Idle }).requestIdleCallback;
		const slice = (deadline?: { timeRemaining(): number }) => {
			const t0 = Date.now();
			const budget = Math.min(ROUTE.sliceMs, Math.max(4, deadline ? deadline.timeRemaining() : ROUTE.sliceMs));
			try {
				for (;;) {
					const r = it.next();
					if (r.done) {
						entry.graph = r.value;
						resolve(r.value);
						return;
					}
					if (Date.now() - t0 >= budget) break;
				}
			} catch (e) {
				reject(e);
				return;
			}
			if (idle) idle(slice, { timeout: 500 });
			else setTimeout(slice, 16);
		};
		if (idle) idle(slice, { timeout: 500 });
		else setTimeout(slice, 0);
	});
	byKind[kind] = entry;
	return entry.ready;
}
/** the graph if it is built already (no waiting) */
export function graphNow(layout: Layout, kind: GraphKind): RoadGraph | null {
	return graphs.get(layout)?.[kind]?.graph ?? null;
}
/** forget a layout's graphs (the city scene is gone) */
export function dropGraphs(layout: Layout) {
	graphs.delete(layout);
}

/** the node nearest p within `reach` (null when none) */
export function nearestNode(g: RoadGraph, p: Vec2, reach = ROUTE.reach): number | null {
	const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
	const rings = Math.ceil(reach / CELL);
	let best = -1, bd = reach;
	for (let r = 0; r <= rings; r++) {
		for (let dx = -r; dx <= r; dx++)
			for (let dz = -r; dz <= r; dz++) {
				if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
				for (const id of g.cells.get(cellKey(cx + dx, cz + dz)) ?? []) {
					if (!g.adj[id].length) continue;
					const d = Math.hypot(g.xs[id] - p.x, g.zs[id] - p.z);
					if (d < bd) { bd = d; best = id; }
				}
			}
		// nothing in a nearer ring can beat a hit closer than this ring's inner edge
		if (best >= 0 && bd <= r * CELL) break;
	}
	return best >= 0 ? best : null;
}

/** the road point nearest p within `reach`: on edge a–b at t (null when none) */
export interface RoadPoint {
	a: number;
	b: number;
	t: number;
	x: number;
	y: number;
	z: number;
	d: number;
}
export function nearestEdge(g: RoadGraph, p: Vec2, reach = ROUTE.reach): RoadPoint | null {
	const cx = Math.floor(p.x / CELL), cz = Math.floor(p.z / CELL);
	const rings = Math.ceil(reach / CELL);
	let best = null as RoadPoint | null;
	for (let r = 0; r <= rings; r++) {
		for (let dx = -r; dx <= r; dx++)
			for (let dz = -r; dz <= r; dz++) {
				if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
				const e = g.ecells.get(cellKey(cx + dx, cz + dz));
				if (!e) continue;
				for (let i = 0; i < e.length; i += 2) {
					const a = e[i], b = e[i + 1];
					const ux = g.xs[b] - g.xs[a], uz = g.zs[b] - g.zs[a];
					const l2 = ux * ux + uz * uz || 1;
					const t = Math.max(0, Math.min(1, ((p.x - g.xs[a]) * ux + (p.z - g.zs[a]) * uz) / l2));
					const x = g.xs[a] + ux * t, z = g.zs[a] + uz * t;
					const d = Math.hypot(x - p.x, z - p.z);
					if (d <= reach && (!best || d < best.d)) best = { a, b, t, x, y: g.ys[a] + (g.ys[b] - g.ys[a]) * t, z, d };
				}
			}
		if (best && best.d <= r * CELL) break;
	}
	return best;
}

/** A* with a Euclidean heuristic over the graph; node ids from a to b, or null */
export function astar(g: RoadGraph, a: number, b: number): number[] | null {
	if (a === b) return [a];
	const n = g.xs.length;
	const gs = new Float64Array(n).fill(Infinity);
	const from = new Int32Array(n).fill(-1);
	const closed = new Uint8Array(n);
	const bx = g.xs[b], bz = g.zs[b];
	const h = (i: number) => Math.hypot(g.xs[i] - bx, g.zs[i] - bz);
	// a binary heap of [f, id]
	const heap: number[] = [];
	const push = (f: number, id: number) => {
		heap.push(f, id);
		let i = heap.length / 2 - 1;
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (heap[p * 2] <= heap[i * 2]) break;
			[heap[p * 2], heap[i * 2]] = [heap[i * 2], heap[p * 2]];
			[heap[p * 2 + 1], heap[i * 2 + 1]] = [heap[i * 2 + 1], heap[p * 2 + 1]];
			i = p;
		}
	};
	const pop = () => {
		const id = heap[1];
		const lf = heap.pop()!, li = heap.pop()!;
		// pop() took the last pair off the end: li is its f, lf its id (popped in reverse)
		if (heap.length) {
			heap[0] = li;
			heap[1] = lf;
			let i = 0;
			const m = heap.length / 2;
			for (;;) {
				const l = i * 2 + 1, r = l + 1;
				let s = i;
				if (l < m && heap[l * 2] < heap[s * 2]) s = l;
				if (r < m && heap[r * 2] < heap[s * 2]) s = r;
				if (s === i) break;
				[heap[s * 2], heap[i * 2]] = [heap[i * 2], heap[s * 2]];
				[heap[s * 2 + 1], heap[i * 2 + 1]] = [heap[i * 2 + 1], heap[s * 2 + 1]];
				i = s;
			}
		}
		return id;
	};
	gs[a] = 0;
	push(h(a), a);
	while (heap.length) {
		const cur = pop();
		if (cur === b) {
			const out = [b];
			let c = b;
			while (from[c] >= 0) out.push((c = from[c]));
			return out.reverse();
		}
		if (closed[cur]) continue;
		closed[cur] = 1;
		const adj = g.adj[cur], w = g.w[cur];
		for (let k = 0; k < adj.length; k++) {
			const nb = adj[k];
			if (closed[nb]) continue;
			const ng = gs[cur] + w[k];
			if (ng < gs[nb]) {
				gs[nb] = ng;
				from[nb] = cur;
				push(ng + h(nb), nb);
			}
		}
	}
	return null;
}

/** Douglas–Peucker in 3D (the deck height counts), keeping the ends */
export function simplify(pts: RoutePt[], tol = ROUTE.simplify): RoutePt[] {
	if (pts.length < 3) return pts.slice();
	const keep = new Uint8Array(pts.length);
	keep[0] = keep[pts.length - 1] = 1;
	const stack: [number, number][] = [[0, pts.length - 1]];
	while (stack.length) {
		const [i, j] = stack.pop()!;
		const a = pts[i], b = pts[j];
		const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
		const l2 = ux * ux + uy * uy + uz * uz || 1;
		let best = -1, bd = tol;
		for (let k = i + 1; k < j; k++) {
			const p = pts[k];
			const t = Math.max(0, Math.min(1, ((p.x - a.x) * ux + (p.y - a.y) * uy + (p.z - a.z) * uz) / l2));
			const d = Math.hypot(a.x + ux * t - p.x, a.y + uy * t - p.y, a.z + uz * t - p.z);
			if (d > bd) { bd = d; best = k; }
		}
		if (best > 0) {
			keep[best] = 1;
			stack.push([i, best], [best, j]);
		}
	}
	return pts.filter((_, k) => keep[k]);
}

/** centripetal Catmull–Rom through the points, about one sample per `step` units */
export function smooth(pts: RoutePt[], step = 0.5): RoutePt[] {
	if (pts.length < 3) return pts.slice();
	const out: RoutePt[] = [pts[0]];
	const P = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))];
	const tj = (a: RoutePt, b: RoutePt) => Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)) || 1e-4;
	for (let i = 0; i + 1 < pts.length; i++) {
		const p0 = i === 0 ? mirror(pts[1], pts[0]) : P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = i + 2 >= pts.length ? mirror(pts[pts.length - 2], pts[pts.length - 1]) : P(i + 2);
		const t0 = 0, t1 = t0 + tj(p0, p1), t2 = t1 + tj(p1, p2), t3 = t2 + tj(p2, p3);
		const seg = Math.hypot(p2.x - p1.x, p2.z - p1.z);
		const n = Math.max(1, Math.min(24, Math.ceil(seg / step)));
		for (let s = 1; s <= n; s++) {
			const t = t1 + ((t2 - t1) * s) / n;
			out.push(barry(p0, p1, p2, p3, t0, t1, t2, t3, t));
		}
	}
	return out;
}
const mirror = (a: RoutePt, about: RoutePt): RoutePt => ({ x: 2 * about.x - a.x, y: 2 * about.y - a.y, z: 2 * about.z - a.z });
function lerpT(a: RoutePt, b: RoutePt, ta: number, tb: number, t: number): RoutePt {
	const k = tb - ta ? (t - ta) / (tb - ta) : 0;
	return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
}
function barry(p0: RoutePt, p1: RoutePt, p2: RoutePt, p3: RoutePt, t0: number, t1: number, t2: number, t3: number, t: number): RoutePt {
	const a1 = lerpT(p0, p1, t0, t1, t), a2 = lerpT(p1, p2, t1, t2, t), a3 = lerpT(p2, p3, t2, t3, t);
	const b1 = lerpT(a1, a2, t0, t2, t), b2 = lerpT(a2, a3, t1, t3, t);
	return lerpT(b1, b2, t1, t2, t);
}

/** arc lengths of a route's points */
export function withLengths(pts: RoutePt[], road: boolean, why?: Route['why']): Route {
	const cum = [0];
	for (let i = 0; i + 1 < pts.length; i++) cum.push(cum[i] + Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y, pts[i + 1].z - pts[i].z));
	return { pts, cum, len: cum[cum.length - 1], road, ...(why ? { why } : {}) };
}

/** a straight line from a to b bowed sideways by 10 % of its length (the fallback) */
export function arcRoute(a: Vec2, b: Vec2, why?: Route['why']): Route {
	const dx = b.x - a.x, dz = b.z - a.z;
	const L = Math.hypot(dx, dz);
	const n = Math.max(2, Math.min(40, Math.ceil(L / 0.6)));
	const pts: RoutePt[] = [];
	// the bow: perpendicular, its height 10 % of the length at the middle (a parabola)
	const px = L ? -dz / L : 0, pz = L ? dx / L : 0;
	for (let i = 0; i <= n; i++) {
		const t = i / n;
		const bow = 4 * t * (1 - t) * ROUTE.arc * L;
		pts.push({ x: a.x + dx * t + px * bow, y: 0, z: a.z + dz * t + pz * bow });
	}
	return withLengths(pts, false, why);
}

/** a building's footprint on the ground (world units): its centre, its turn about y, its half width and half depth */
export interface Footprint { x: number; z: number; rot: number; hx: number; hz: number }
/** does the segment p→q pass through footprint f (shrunk by `m`, so a line along its side does not count) */
export function crossesFootprint(f: Footprint, p: Vec2, q: Vec2, m = 0.05): boolean {
	const c = Math.cos(f.rot), s = Math.sin(f.rot);
	const ax = (p.x - f.x) * c - (p.z - f.z) * s, az = (p.x - f.x) * s + (p.z - f.z) * c;
	const bx = (q.x - f.x) * c - (q.z - f.z) * s, bz = (q.x - f.x) * s + (q.z - f.z) * c;
	let t0 = 0, t1 = 1;
	for (const [pa, pb, h] of [[ax, bx, f.hx - m], [az, bz, f.hz - m]]) {
		const d = pb - pa;
		if (Math.abs(d) < 1e-9) {
			if (pa < -h || pa > h) return false;
			continue;
		}
		let u0 = (-h - pa) / d, u1 = (h - pa) / d;
		if (u0 > u1) [u0, u1] = [u1, u0];
		t0 = Math.max(t0, u0);
		t1 = Math.min(t1, u1);
		if (t0 > t1) return false;
	}
	return true;
}
/**
 * The way round a building from p to q (CITY-ALIVE §7.4: a lot's door may face away from its nearest road): the corners
 * of its footprint grown by `pad` it has to pass, the shorter way; none when the straight line is clear.
 */
export function aroundFootprint(f: Footprint, p: Vec2, q: Vec2, pad = 0.35): Vec2[] {
	if (!crossesFootprint(f, p, q)) return [];
	const c = Math.cos(f.rot), s = Math.sin(f.rot);
	const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => {
		const lx = u * (f.hx + pad), lz = v * (f.hz + pad);
		return { x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c };
	});
	// the shortest way over p, the four corners and q, never through the building (six points: a plain Dijkstra)
	const pts = [p, q, ...corners];
	const dist = pts.map((_, i) => (i === 0 ? 0 : Infinity)), from = pts.map(() => -1), done = pts.map(() => false);
	for (;;) {
		let u = -1;
		for (let i = 0; i < pts.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
		if (u < 0 || u === 1) break;
		done[u] = true;
		for (let v = 0; v < pts.length; v++) {
			if (done[v] || crossesFootprint(f, pts[u], pts[v])) continue;
			const d = dist[u] + Math.hypot(pts[v].x - pts[u].x, pts[v].z - pts[u].z);
			if (d < dist[v]) { dist[v] = d; from[v] = u; }
		}
	}
	const via: Vec2[] = [];
	for (let i = from[1]; i > 1; i = from[i]) via.unshift(pts[i]);
	return via;
}

/**
 * The way from a to b on the graph: [a, road entry, …, road exit, b], simplified and smoothed; or the arc fallback.
 * `onGraph`: only the part on the graph, [entry, …, exit] (a train runs on its rails, never across the ground to a pin).
 * `from` / `to`: the footprint of the building a or b is the door of (a lot): the walk between the road and the door goes
 * round it, never through it.
 */
export function routeOn(g: RoadGraph | null, a: Vec2, b: Vec2, o: { onGraph?: boolean; from?: Footprint | null; to?: Footprint | null } = {}): Route {
	if (!g) return arcRoute(a, b, 'no-graph');
	const s = nearestEdge(g, a), e = nearestEdge(g, b);
	if (!s || !e) return arcRoute(a, b, 'no-road-near');
	// the road entry and exit join the graph for this search only (two nodes on the end, taken off after)
	const S = g.xs.length, E = S + 1;
	const touched: number[] = [];
	const addNode = (pt: { x: number; y: number; z: number }) => {
		g.xs.push(pt.x);
		g.ys.push(pt.y);
		g.zs.push(pt.z);
		g.adj.push([]);
		g.w.push([]);
	};
	const join = (n: number, m: number) => {
		const d = Math.hypot(g.xs[n] - g.xs[m], g.zs[n] - g.zs[m]);
		g.adj[n].push(m);
		g.w[n].push(d);
		g.adj[m].push(n);
		g.w[m].push(d);
		touched.push(m);
	};
	addNode(s);
	addNode(e);
	join(S, s.a);
	join(S, s.b);
	join(E, e.a);
	join(E, e.b);
	// both on one edge: straight along it
	if ((s.a === e.a && s.b === e.b) || (s.a === e.b && s.b === e.a)) {
		g.adj[S].push(E);
		g.w[S].push(Math.hypot(s.x - e.x, s.z - e.z));
	}
	let ids: number[] | null = null;
	try {
		ids = astar(g, S, E);
	} finally {
		// back as it was: the cached graph is shared
		for (const m of touched) {
			for (let i = g.adj[m].length - 1; i >= 0; i--) {
				if (g.adj[m][i] === S || g.adj[m][i] === E) {
					g.adj[m].splice(i, 1);
					g.w[m].splice(i, 1);
				}
			}
		}
		g.xs.length = g.ys.length = g.zs.length = S;
		g.adj.length = g.w.length = S;
	}
	if (!ids) return arcRoute(a, b, 'no-path');
	const pts = ids.map((i) => (i === S ? { x: s.x, y: s.y, z: s.z } : i === E ? { x: e.x, y: e.y, z: e.z } : { x: g.xs[i], y: g.ys[i], z: g.zs[i] }));
	const ground = (v: Vec2): RoutePt => ({ x: v.x, y: 0, z: v.z });
	const raw: RoutePt[] =
		o.onGraph && pts.length >= 2
			? pts
			: [
					ground(a),
					...(o.from && pts.length ? aroundFootprint(o.from, a, pts[0]).map(ground) : []),
					...pts,
					...(o.to && pts.length ? aroundFootprint(o.to, pts[pts.length - 1], b).map(ground) : []),
					ground(b)
				];
	const straight = Math.hypot(b.x - a.x, b.z - a.z);
	let len = 0;
	for (let i = 0; i + 1 < raw.length; i++) len += Math.hypot(raw[i + 1].x - raw[i].x, raw[i + 1].z - raw[i].z);
	if (straight > 0.5 && len > ROUTE.detour * straight) return arcRoute(a, b, 'detour');
	return withLengths(smooth(simplify(raw)), true);
}

/** is there a rail line within reach of both ends (the train runs on it), per the built rail graph */
export function railReaches(g: RoadGraph | null, a: Vec2, b: Vec2): boolean {
	return !!g && nearestEdge(g, a) !== null && nearestEdge(g, b) !== null;
}

/** the point and heading at arc length s along a route (into `out`, no allocation) */
export function pointAt(r: Route, s: number, out: { x: number; y: number; z: number; yaw: number }) {
	const c = Math.max(0, Math.min(r.len, s));
	let lo = 0, hi = r.pts.length - 2;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (r.cum[mid] <= c) lo = mid;
		else hi = mid - 1;
	}
	const i = Math.max(0, lo);
	const a = r.pts[i], b = r.pts[i + 1] ?? r.pts[i];
	const l = r.cum[i + 1] - r.cum[i] || 1;
	const k = Math.max(0, Math.min(1, (c - r.cum[i]) / l));
	out.x = a.x + (b.x - a.x) * k;
	out.y = a.y + (b.y - a.y) * k;
	out.z = a.z + (b.z - a.z) * k;
	if (b !== a && (Math.abs(b.x - a.x) > 1e-6 || Math.abs(b.z - a.z) > 1e-6)) out.yaw = Math.atan2(b.x - a.x, b.z - a.z);
	return out;
}

/** a road's own type, re-exported for callers that only import this module */
export type { Road };
