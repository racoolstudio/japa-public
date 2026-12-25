/** Geometry helpers for the geo build: simplification, clipping, areas, encoding. Plain [x, y] arrays. */

export type P = [number, number];

/** squared distance from p to segment ab */
export function segDist2(p: P, a: P, b: P): number {
	const dx = b[0] - a[0], dy = b[1] - a[1];
	const l2 = dx * dx + dy * dy;
	let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
	t = Math.max(0, Math.min(1, t));
	const x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1];
	return x * x + y * y;
}

/**
 * Douglas–Peucker on an open polyline. `keep` marks indices that must survive (bridge ends,
 * shared topology nodes). Iterative, so long coastlines do not blow the stack.
 */
export function simplifyLine(pts: P[], tol: number, keep?: Set<number>): P[] {
	const n = pts.length;
	if (n <= 2) return pts.slice();
	const mark = new Uint8Array(n);
	mark[0] = mark[n - 1] = 1;
	if (keep) for (const i of keep) if (i >= 0 && i < n) mark[i] = 1;
	const tol2 = tol * tol;
	// split at forced points first, then DP each piece
	const anchors: number[] = [];
	for (let i = 0; i < n; i++) if (mark[i]) anchors.push(i);
	const stack: [number, number][] = [];
	for (let i = 0; i + 1 < anchors.length; i++) stack.push([anchors[i], anchors[i + 1]]);
	while (stack.length) {
		const [a, b] = stack.pop()!;
		let best = -1, bi = -1;
		for (let i = a + 1; i < b; i++) {
			const d = segDist2(pts[i], pts[a], pts[b]);
			if (d > best) { best = d; bi = i; }
		}
		if (bi >= 0 && best > tol2) {
			mark[bi] = 1;
			stack.push([a, bi], [bi, b]);
		}
	}
	const out: P[] = [];
	for (let i = 0; i < n; i++) if (mark[i]) out.push(pts[i]);
	return out;
}

/** DP on a closed ring (first point may or may not repeat at the end); returns an open ring */
export function simplifyRing(ring: P[], tol: number): P[] {
	let r = ring;
	if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r = r.slice(0, -1);
	if (r.length <= 4) return r.slice();
	// anchor at the point farthest from the first, so the ring splits into two open lines
	let far = 0, fd = -1;
	for (let i = 1; i < r.length; i++) {
		const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2;
		if (d > fd) { fd = d; far = i; }
	}
	const a = simplifyLine(r.slice(0, far + 1), tol);
	const b = simplifyLine([...r.slice(far), r[0]], tol);
	return [...a, ...b.slice(1, -1)];
}

/** signed area (shoelace), positive for counter-clockwise in a y-up frame */
export function ringArea(r: P[]): number {
	let a = 0;
	for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
	return a / 2;
}

export function pointInRing(p: P, r: P[]): boolean {
	let inside = false;
	for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
		const a = r[i], b = r[j];
		if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
	}
	return inside;
}

/** even-odd point in polygon (outer + holes) */
export const pointInPoly = (p: P, rings: P[][]) => rings.reduce((acc, r) => (pointInRing(p, r) ? !acc : acc), false);

export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Sutherland–Hodgman against an axis-aligned rectangle (concave rings come out with edges along the box, which is fine for filling) */
export function clipRing(ring: P[], b: Rect): P[] {
	const edges: [(p: P) => boolean, (a: P, c: P) => P][] = [
		[(p) => p[0] >= b.x0, (a, c) => [b.x0, a[1] + ((c[1] - a[1]) * (b.x0 - a[0])) / (c[0] - a[0])]],
		[(p) => p[0] <= b.x1, (a, c) => [b.x1, a[1] + ((c[1] - a[1]) * (b.x1 - a[0])) / (c[0] - a[0])]],
		[(p) => p[1] >= b.y0, (a, c) => [a[0] + ((c[0] - a[0]) * (b.y0 - a[1])) / (c[1] - a[1]), b.y0]],
		[(p) => p[1] <= b.y1, (a, c) => [a[0] + ((c[0] - a[0]) * (b.y1 - a[1])) / (c[1] - a[1]), b.y1]]
	];
	let out = ring;
	for (const [inside, cut] of edges) {
		const src = out;
		out = [];
		for (let i = 0; i < src.length; i++) {
			const a = src[(i + src.length - 1) % src.length], c = src[i];
			if (inside(c)) {
				if (!inside(a)) out.push(cut(a, c));
				out.push(c);
			} else if (inside(a)) out.push(cut(a, c));
		}
		if (!out.length) break;
	}
	return out;
}

/**
 * Clips a polyline to a rectangle (Liang–Barsky per segment). Returns the pieces inside, each with
 * the source index of every point (fractional where a point was cut), so per-vertex flags can follow.
 */
export function clipLine(pts: P[], b: Rect): { pts: P[]; src: number[] }[] {
	const out: { pts: P[]; src: number[] }[] = [];
	let cur: { pts: P[]; src: number[] } | null = null;
	for (let i = 0; i + 1 < pts.length; i++) {
		const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
		const dx = x1 - x0, dy = y1 - y0;
		let t0 = 0, t1 = 1;
		const p = [-dx, dx, -dy, dy], q = [x0 - b.x0, b.x1 - x0, y0 - b.y0, b.y1 - y0];
		let ok = true;
		for (let k = 0; k < 4; k++) {
			if (p[k] === 0) {
				if (q[k] < 0) { ok = false; break; }
			} else {
				const r = q[k] / p[k];
				if (p[k] < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; }
				else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
			}
		}
		if (!ok) { cur = null; continue; }
		const a: P = [x0 + dx * t0, y0 + dy * t0], c: P = [x0 + dx * t1, y0 + dy * t1];
		if (!cur || t0 > 0) {
			cur = { pts: [a], src: [i + t0] };
			out.push(cur);
		}
		cur.pts.push(c);
		cur.src.push(i + t1);
		if (t1 < 1) cur = null;
	}
	return out.filter((s) => s.pts.length >= 2);
}

export const lineLength = (pts: P[]) => {
	let l = 0;
	for (let i = 0; i + 1 < pts.length; i++) l += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
	return l;
};

/** inserts points so no segment is longer than `max` (keeps curvature when a squeezing transform is applied later) */
export function densify(pts: P[], max: number, closed = false): P[] {
	const out: P[] = [];
	const n = pts.length;
	for (let i = 0; i < (closed ? n : n - 1); i++) {
		const a = pts[i], b = pts[(i + 1) % n];
		out.push(a);
		const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
		const k = Math.floor(l / max);
		for (let j = 1; j <= k; j++) {
			const t = j / (k + 1);
			out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
		}
	}
	if (!closed && n) out.push(pts[n - 1]);
	return out;
}

/** quantise to integers of `q` units and delta-encode: [x0, y0, dx1, dy1, ...]; drops repeated points */
export function encode(pts: P[], q: number): number[] {
	const out: number[] = [];
	let px = 0, py = 0, first = true;
	for (const [x, y] of pts) {
		const ix = Math.round(x / q), iy = Math.round(y / q);
		if (!first && ix === px && iy === py) continue;
		out.push(first ? ix : ix - px, first ? iy : iy - py);
		px = ix;
		py = iy;
		first = false;
	}
	return out;
}

/** a good label point inside a polygon: grid search for the spot farthest from any edge */
export function labelPoint(rings: P[][], xScale = 1): P {
	const outer = rings[0];
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (const [x, y] of outer) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
	const edgeDist = (p: P) => {
		let d = Infinity;
		for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
			const a: P = [r[i][0] * xScale, r[i][1]], b: P = [r[j][0] * xScale, r[j][1]];
			d = Math.min(d, segDist2([p[0] * xScale, p[1]], a, b));
		}
		return Math.sqrt(d);
	};
	let best: P = [(x0 + x1) / 2, (y0 + y1) / 2], bd = -1;
	let cx = best[0], cy = best[1], w = x1 - x0, h = y1 - y0;
	for (let pass = 0; pass < 4; pass++) {
		const N = 16;
		for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
			const p: P = [cx - w / 2 + (w * i) / N, cy - h / 2 + (h * j) / N];
			if (!pointInPoly(p, rings)) continue;
			const d = edgeDist(p);
			if (d > bd) { bd = d; best = p; }
		}
		cx = best[0];
		cy = best[1];
		w /= 4;
		h /= 4;
	}
	return best;
}

export const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

/**
 * Does the deck pts[from]..pts[to] of a road cross water? (`wet` tests a point, coordinates in metres.)
 * Sampled every `step` metres, a deck crosses water when some run of wet samples on it
 *  - has water on both sides of the deck (`side` metres left and right) somewhere along it: a river or a
 *    lagoon runs under the deck, where a flyover beside a shore or a lagoon's edge has land on one side, and
 *  - has dry ground before and after it along the road (looking up to `reach` metres past the deck's ends),
 *    or the road itself ends there (a long bridge is sometimes split between two roads), so a deck that only
 *    dips into the water at one end is no crossing; a run of `longRun` metres or more counts either way when
 *    a quarter of it has water on both sides.
 * Narrow water (one or two wet samples between dry ones: a creek, a bayou under a 300 m deck) counts without
 * the side test, which a sliver of a simplified bayou cannot pass.
 */
export function deckCrossesWater(pts: P[], from: number, to: number, wet: (p: P) => boolean, o: { step?: number; side?: number; reach?: number; longRun?: number } = {}): boolean {
	const step = o.step ?? 8, side = o.side ?? 7, reach = o.reach ?? 60, longRun = o.longRun ?? 150;
	// cumulative arc lengths, and a point at arc length s with the road's direction there
	const cum = [0];
	for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
	const total = cum[cum.length - 1];
	const at = (s: number): { p: P; dx: number; dy: number } => {
		let i = 1;
		while (i < pts.length - 1 && cum[i] < s) i++;
		const a = pts[i - 1], b = pts[i], L = cum[i] - cum[i - 1] || 1;
		const k = Math.min(1, Math.max(0, (s - cum[i - 1]) / L));
		return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], dx: (b[0] - a[0]) / L, dy: (b[1] - a[1]) / L };
	};
	const s0 = cum[from], s1 = cum[to];
	if (!(s1 > s0)) return false;
	const e0 = Math.max(0, s0 - reach), e1 = Math.min(total, s1 + reach);
	const ss: number[] = [];
	for (let s = e0; s < e1; s += step) ss.push(s);
	ss.push(e1);
	const w = ss.map((s) => wet(at(s).p));
	const onDeck = (k: number) => ss[k] >= s0 - 1e-6 && ss[k] <= s1 + 1e-6;
	for (let k = 0; k < ss.length; ) {
		if (!w[k]) { k++; continue; }
		// a run of wet samples (it may start or end a little off the deck: simplified banks), touching the deck
		let z = k;
		while (z + 1 < ss.length && w[z + 1]) z++;
		let touches = false;
		for (let j = k; j <= z && !touches; j++) touches = onDeck(j);
		if (touches) {
			const len = ss[z] - ss[k];
			const before = k > 0 ? !w[k - 1] : ss[k] <= 1e-6;
			const after = z + 1 < ss.length ? !w[z + 1] : ss[z] >= total - 1e-6;
			// narrow water (a creek, a bayou) between dry ground both ways: crossed
			if (before && after && z - k <= 1) return true;
			if ((before && after) || len >= longRun) {
				// water under the deck, wet on both sides: somewhere in a run with dry ground at both ends, at a
				// quarter of the samples of a long run that has none (it could be a road along a shore)
				let under = 0;
				for (let j = k; j <= z; j++) {
					const m = at(ss[j]);
					if (wet([m.p[0] - m.dy * side, m.p[1] + m.dx * side]) && wet([m.p[0] + m.dy * side, m.p[1] - m.dx * side])) under++;
				}
				if (under >= (before && after ? 1 : Math.ceil((z - k + 1) / 4))) return true;
			}
		}
		k = z + 1;
	}
	return false;
}
