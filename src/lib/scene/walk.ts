/**
 * WALK MODE (owner, 14 Oct: "a POV and control like a normal mobile game, with a toggle"): the controller, the collision
 * grid and the third-person camera rig every interior shares (VenueStage: venues and lots; RoomStage: your room and a
 * friend's). Tap mode stays the default; WalkHud.svelte draws the toggle, the joystick and the action button and writes
 * the stick, the keys and the camera drags into `WalkInput`; the stage calls `update(dt)` once a frame.
 *
 *   grid      a 10 cm grid of where the figure's centre may stand: the floor the interior already calls walkable (a venue's
 *             free(), the room's walkGrid with its inner walls), minus everything solid between 12 cm and 1.7 m (the
 *             venue's own furniture, counters, shelves: its triangles rasterised once), grown by the figure's radius. Each
 *             cell also keeps the top of what stands there, so the camera keeps its sight line over it.
 *   bodies    the people: named NPCs, extras, the routine's cast, the congregation (circles, read live every step)
 *   movement  relative to the camera, the walk clip at its own pace (the run clip past 70 % of the stick or with Shift),
 *             turning towards the motion, sliding along walls in 5 cm sub-steps: never into a cell that is not walkable,
 *             never deeper into a person than it already is
 *   camera    behind and above the figure, smoothed (snaps under reduced motion), orbited by a drag, zoomed by a pinch or
 *             the wheel; it never goes behind a full wall (the stage's cut-away view follows the camera's side, so the
 *             walls it looks at are the full ones) and pulls in when something tall stands between it and the figure
 *
 * Walking changes nothing on the server: the action button runs the same spot or use the stage already has.
 * No allocation in update(): every vector it touches is made here.
 */
import type * as THREE_NS from 'three';
import type { Three } from '../game/toon.ts';
import type { Actor } from './actor.ts';
import { CLIP_SPEED } from '../game/character.ts';

// ---------------------------------------------------------------- the grid

/** a 10 cm walk grid: ok = the figure's centre may stand here; top = the top of what stands in the cell (dm) */
export interface WalkGrid {
	x0: number;
	z0: number;
	cell: number;
	w: number;
	d: number;
	ok: Uint8Array;
	top: Uint8Array;
}
export const CELL = 0.1;
/** the figure's radius on the floor (metres): a venue's aisles; a room's half-metre gaps between pieces take a slimmer one */
export const FIG_R = 0.2;
export const ROOM_R = 0.14;
/** solid between these heights blocks the body (rugs and mats below, lamps and fans above do not) */
const LO = 0.12, HI = 1.7;
/** circle offsets (in cells) a solid cell blocks round it: centres within `r` metres (centre to centre, half a cell more) */
const dilCache = new Map<number, [number, number][]>();
function dil(r: number): [number, number][] {
	let out = dilCache.get(r);
	if (out) return out;
	const rc = r / CELL + 0.5, n = Math.ceil(rc);
	out = [];
	for (let dz = -n; dz <= n; dz++) for (let dx = -n; dx <= n; dx++) if (dx * dx + dz * dz <= rc * rc) out.push([dx, dz]);
	dilCache.set(r, out);
	return out;
}

function makeGrid(x0: number, z0: number, W: number, D: number): WalkGrid & { base: Uint8Array; solid: Uint8Array } {
	const w = Math.max(1, Math.ceil(W / CELL - 1e-6)), d = Math.max(1, Math.ceil(D / CELL - 1e-6));
	return { x0, z0, cell: CELL, w, d, ok: new Uint8Array(w * d), top: new Uint8Array(w * d), base: new Uint8Array(w * d), solid: new Uint8Array(w * d) };
}
/** ok = floor here and nothing solid (or the grid's edge) within the figure's radius; then only what `from` reaches */
function finish(g: WalkGrid & { base: Uint8Array; solid: Uint8Array }, from: [number, number] | null, r = FIG_R): WalkGrid {
	const { w, d, base, solid, ok } = g;
	const DIL = dil(r);
	for (let z = 0; z < d; z++) {
		for (let x = 0; x < w; x++) {
			const i = z * w + x;
			if (!base[i] || solid[i]) { ok[i] = 0; continue; }
			let free = 1;
			for (const [dx, dz] of DIL) {
				const nx = x + dx, nz = z + dz;
				if (nx < 0 || nz < 0 || nx >= w || nz >= d) { free = 0; break; }
				if (solid[nz * w + nx]) { free = 0; break; }
			}
			ok[i] = free;
		}
	}
	// a pocket the way in does not reach (behind a counter, inside a ring of chairs) is not floor you can walk to
	if (from) {
		const s = nearestOk(g, from[0], from[1]);
		if (s >= 0) {
			const seen = new Uint8Array(w * d), q = new Int32Array(w * d);
			let head = 0, tail = 0;
			q[tail++] = s;
			seen[s] = 1;
			while (head < tail) {
				const c = q[head++], cx = c % w, cz = (c - cx) / w;
				if (cx > 0 && ok[c - 1] && !seen[c - 1]) { seen[c - 1] = 1; q[tail++] = c - 1; }
				if (cx < w - 1 && ok[c + 1] && !seen[c + 1]) { seen[c + 1] = 1; q[tail++] = c + 1; }
				if (cz > 0 && ok[c - w] && !seen[c - w]) { seen[c - w] = 1; q[tail++] = c - w; }
				if (cz < d - 1 && ok[c + w] && !seen[c + w]) { seen[c + w] = 1; q[tail++] = c + w; }
			}
			for (let i = 0; i < ok.length; i++) if (!seen[i]) ok[i] = 0;
		}
	}
	return { x0: g.x0, z0: g.z0, cell: g.cell, w, d, ok, top: g.top };
}
/** the walkable cell nearest a point (a ring search; -1: none) */
export function nearestOk(g: WalkGrid, x: number, z: number): number {
	const cx = Math.floor((x - g.x0) / g.cell), cz = Math.floor((z - g.z0) / g.cell);
	const R = Math.max(g.w, g.d);
	for (let r = 0; r <= R; r++) {
		let best = -1, bd = Infinity;
		for (let dz = -r; dz <= r; dz++) {
			for (let dx = -r; dx <= r; dx++) {
				if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
				const nx = cx + dx, nz = cz + dz;
				if (nx < 0 || nz < 0 || nx >= g.w || nz >= g.d || !g.ok[nz * g.w + nx]) continue;
				const dd = dx * dx + dz * dz;
				if (dd < bd) { bd = dd; best = nz * g.w + nx; }
			}
		}
		if (best >= 0) return best;
	}
	return -1;
}
export const okAt = (g: WalkGrid, x: number, z: number) => {
	const cx = Math.floor((x - g.x0) / g.cell), cz = Math.floor((z - g.z0) / g.cell);
	return cx >= 0 && cz >= 0 && cx < g.w && cz < g.d && g.ok[cz * g.w + cx] === 1;
};

/**
 * Rasterises the triangles of everything under `root` (but what `skip` says) into the grid: a sample every 5 cm across
 * each triangle marks `solid` where it is between LO and HI, and raises `top` to its height. Instanced meshes count each
 * instance. Runs once per interior (about 10-30 ms for a venue on a laptop).
 */
function rasterise(THREE: Three, roots: readonly THREE_NS.Object3D[], g: WalkGrid & { solid: Uint8Array }, skip?: (o: THREE_NS.Object3D) => boolean, solidToo = true) {
	const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
	const m4 = new THREE.Matrix4(), im = new THREE.Matrix4();
	const { w, d, x0, z0, solid, top } = g;
	const mark = (x: number, y: number, z: number) => {
		const cx = Math.floor((x - x0) / CELL), cz = Math.floor((z - z0) / CELL);
		if (cx < 0 || cz < 0 || cx >= w || cz >= d) return;
		const i = cz * w + cx;
		if (solidToo && y >= LO && y <= HI) solid[i] = 1;
		const t = Math.min(255, Math.ceil(y * 10));
		if (y > 0.05 && t > top[i]) top[i] = t;
	};
	const tri = (pa: THREE_NS.Vector3, pb: THREE_NS.Vector3, pc: THREE_NS.Vector3) => {
		const ymin = Math.min(pa.y, pb.y, pc.y), ymax = Math.max(pa.y, pb.y, pc.y);
		if (ymax < LO || ymin > HI || ymin > 3.2) return;
		const L = Math.max(Math.hypot(pb.x - pa.x, pb.z - pa.z, pb.y - pa.y), Math.hypot(pc.x - pa.x, pc.z - pa.z, pc.y - pa.y), Math.hypot(pc.x - pb.x, pc.z - pb.z, pc.y - pb.y));
		const n = Math.max(1, Math.min(120, Math.ceil(L / 0.05)));
		for (let i = 0; i <= n; i++) {
			for (let j = 0; i + j <= n; j++) {
				const u = i / n, v = j / n, k = 1 - u - v;
				mark(pa.x * k + pb.x * u + pc.x * v, pa.y * k + pb.y * u + pc.y * v, pa.z * k + pb.z * u + pc.z * v);
			}
		}
	};
	const mesh = (o: THREE_NS.Mesh, mw: THREE_NS.Matrix4) => {
		const geo = o.geometry;
		const P = geo?.getAttribute('position');
		if (!P) return;
		const I = geo.index;
		const n = I ? I.count : P.count;
		for (let t = 0; t + 2 < n; t += 3) {
			const ia = I ? I.getX(t) : t, ib = I ? I.getX(t + 1) : t + 1, ic = I ? I.getX(t + 2) : t + 2;
			a.fromBufferAttribute(P, ia).applyMatrix4(mw);
			b.fromBufferAttribute(P, ib).applyMatrix4(mw);
			c.fromBufferAttribute(P, ic).applyMatrix4(mw);
			tri(a, b, c);
		}
	};
	const visit = (o: THREE_NS.Object3D) => {
		if (!o.visible || skip?.(o)) return;
		const m = o as THREE_NS.Mesh;
		if (m.isMesh && !(o as THREE_NS.Object3D & { isSprite?: boolean }).isSprite) {
			const inst = o as THREE_NS.InstancedMesh;
			if (inst.isInstancedMesh) {
				for (let i = 0; i < inst.count; i++) {
					inst.getMatrixAt(i, im);
					mesh(m, m4.multiplyMatrices(o.matrixWorld, im));
				}
			} else mesh(m, o.matrixWorld);
		}
		for (const ch of o.children) visit(ch);
	};
	for (const r of roots) {
		r.updateMatrixWorld(true);
		visit(r);
	}
}

/**
 * A venue's walk grid: its floor (the handle's free(): inside the walls' inset, off the counters and the stage) minus
 * everything solid in its props (the furniture, the shelves, the till), reachable from `from` (the way in).
 */
export function venueGrid(THREE: Three, o: { root: THREE_NS.Object3D; size: readonly [number, number]; free(x: number, z: number): boolean; from: [number, number] }): WalkGrid {
	const [W, D] = o.size;
	const g = makeGrid(-W / 2, -D / 2, W, D);
	// floor only where the whole cell is (its centre and its four corners): no step ends a few cm past free()'s edge
	const e = 1e-4;
	for (let z = 0; z < g.d; z++) {
		for (let x = 0; x < g.w; x++) {
			const ax = g.x0 + x * CELL, az = g.z0 + z * CELL;
			g.base[z * g.w + x] = o.free(ax + CELL / 2, az + CELL / 2) && o.free(ax + e, az + e) && o.free(ax + CELL - e, az + e) && o.free(ax + e, az + CELL - e) && o.free(ax + CELL - e, az + CELL - e) ? 1 : 0;
		}
	}
	// the walls and their cut-away stubs are the edge already; the spot rings and the floor are flat
	rasterise(THREE, [o.root], g, (x) => /^(wall|stub)\d$/.test(x.name) || x.name === 'rings' || x.name === 'floor');
	return finish(g, o.from);
}

/**
 * Your room's walk grid: the room's own walk cells (room.ts walkGrid: free and reachable from the door, 0.5 m) with the
 * inner walls between cells that have no step across, and the pieces' real shapes (rasterised from their meshes, which also
 * give the camera their heights), each grown by the figure's radius.
 */
export function roomGrid(THREE: Three | null, rg: { w: number; d: number; walk: Uint8Array; steps: Int32Array }, x0: number, z0: number, cellM: number, pieces: readonly THREE_NS.Object3D[] = [], from: [number, number] | null = null): WalkGrid {
	const k = Math.max(1, Math.round(cellM / CELL));
	const g = makeGrid(x0, z0, rg.w * cellM, rg.d * cellM);
	for (let z = 0; z < g.d; z++) {
		for (let x = 0; x < g.w; x++) {
			const c = Math.min(rg.d - 1, Math.floor(z / k)) * rg.w + Math.min(rg.w - 1, Math.floor(x / k));
			const on = rg.walk[c] === 1;
			g.base[z * g.w + x] = on ? 1 : 0;
			g.solid[z * g.w + x] = on ? 0 : 1;
		}
	}
	// an inner wall between two walkable cells (no step across): a line of solid on their shared edge
	for (let cz = 0; cz < rg.d; cz++) {
		for (let cx = 0; cx < rg.w; cx++) {
			const c = cz * rg.w + cx;
			if (!rg.walk[c]) continue;
			if (cx + 1 < rg.w && rg.walk[c + 1] && rg.steps[c * 4 + 1] !== c + 1) for (let i = 0; i < k; i++) g.solid[(cz * k + i) * g.w + (cx + 1) * k] = 1;
			if (cz + 1 < rg.d && rg.walk[c + rg.w] && rg.steps[c * 4 + 2] !== c + rg.w) for (let i = 0; i < k; i++) g.solid[(cz + 1) * k * g.w + cx * k + i] = 1;
		}
	}
	// the pieces' real shapes too: a counter or a bed reaches past its half-metre cell, and a lane beside it is only as wide as
	// what is left (low things, the rugs and mats, are walked over)
	if (THREE && pieces.length) rasterise(THREE, pieces, g, undefined, true);
	return finish(g, from, ROOM_R);
}

// ---------------------------------------------------------------- input

/** what WalkHud (the stick, the keys, the drags) hands the controller; it reads and clears the camera's share */
export interface WalkInput {
	/** the stick: x to the right, y forward, each -1..1 (0 when let go) */
	jx: number;
	jy: number;
	/** keys held: forward, back, left, right, run (Shift), orbit left (Q), orbit right (E) */
	kf: boolean;
	kb: boolean;
	kl: boolean;
	kr: boolean;
	krun: boolean;
	kq: boolean;
	ke: boolean;
	/** a camera drag since the last frame (px) */
	dx: number;
	dy: number;
	/** a pinch or the wheel since the last frame (multiplies the distance) */
	zoom: number;
	/** a double tap: the camera goes back behind you */
	recenter: boolean;
	/** something changed: the stage starts drawing */
	kick(): void;
}

/** the corners the stage's cut-away views look from (room3d CAM_DIRS: view i puts the camera on that side) */
const DIRS: readonly (readonly [number, number])[] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
const PI = Math.PI, TAU = PI * 2;
const wrap = (a: number) => {
	a = (a + PI) % TAU;
	return (a < 0 ? a + TAU : a) - PI;
};

export interface WalkOpts {
	/** the walk grid (built on the first use; null: not ready, the figure stands) */
	grid(): WalkGrid | null;
	/** the people to keep out of: calls fn(x, z, radius) for each (no allocation) */
	bodies?: (fn: (x: number, z: number, r: number) => void) => void;
	/** the interior's inner box (walls' inside faces): the camera stays inside the walls standing full */
	box: { x0: number; x1: number; z0: number; z1: number };
	/** the cut-away view (0-3) the stage shows now, and its setter (the walls the camera looks at stand full) */
	view: number;
	setView(i: number): void;
	/** reduced motion: the camera snaps and nothing bobs */
	reduced: boolean;
	/** the figure may be steered now (not walking somewhere for an action, not in a sequence) */
	canSteer(): boolean;
	/** you took the figure: the stage lets go of what it was doing (a clip, a prayer place) */
	onSteer?(): void;
	/** starts the stage's loop */
	kick(): void;
	/** the figure's walk and run speeds, metres a second (default 1.45, 3.2) */
	speeds?: { walk: number; run: number };
	/** the camera's distance (default 3.6 m) */
	dist?: number;
}
export interface WalkCtl {
	input: WalkInput;
	cam: THREE_NS.PerspectiveCamera;
	/** the view the cut-away walls are on (follows the camera's side) */
	readonly view: number;
	/** the controller's own cost in the last update (ms; the stage's cut-away switch apart) */
	readonly lastMs: number;
	/** the figure steered now (or null) */
	setActor(a: Actor | null): void;
	/** walk mode on: the camera behind the figure, at once */
	enter(): void;
	/** walk mode off: the figure stops where it stands */
	leave(): void;
	/** the camera behind the figure (a double tap, or the stage after an action) */
	recenter(snap?: boolean): void;
	/** one frame: true when the figure or the camera moved */
	update(dt: number): boolean;
	/** something still moves or is held (the stage keeps its loop) */
	busy(): boolean;
	resize(w: number, h: number): void;
	/** probes: whether (x, z) is walkable floor clear of everyone, and the last frame's cost */
	check(x: number, z: number): { ok: boolean; pen: number };
	/** the controller's own cost per frame (EMA and worst since resetStats, ms; the stage's cut-away switches apart), the speed, the camera */
	stats(): { ms: number; max: number; views: number; viewMax: number; speed: number; steering: boolean; view: number; dist: number; yaw: number; pitch: number; clip: string | null };
	resetStats(): void;
	dispose(): void;
}

/**
 * The controller and the camera rig. One per stage; the figure comes with setActor (it may be rebuilt for work, or the
 * kit may arrive after the procedural avatar).
 */
export function createWalk(THREE: Three, o: WalkOpts): WalkCtl {
	const cam = new THREE.PerspectiveCamera(60, 1, 0.05, 80);
	cam.name = 'walk-cam';
	const WALK = o.speeds?.walk ?? 1.45, RUN = o.speeds?.run ?? 3.2;
	const input: WalkInput = { jx: 0, jy: 0, kf: false, kb: false, kl: false, kr: false, krun: false, kq: false, ke: false, dx: 0, dy: 0, zoom: 1, recenter: false, kick: () => o.kick() };
	let actor: Actor | null = null;
	let view = o.view;
	// the camera: yaw (the side it is on: offset (sin a, cos a)), pitch, distance; wanted and current
	/** the camera's resting pitch (rad): enough floor ahead, little of the open top above the far wall */
	const PITCH0 = 0.55;
	let aWant = 0, aCur = 0, pWant = PITCH0, pCur = PITCH0, dWant = o.dist ?? 3.6, dCur = dWant;
	/** the pitch the camera sits at after something tall is looked over (never below the wanted one), and what allowed() last asked for */
	let pEff = PITCH0, limT = dCur, limP = PITCH0;
	const tgt = new THREE.Vector3();
	let tgtSet = false;
	/** the figure's velocity (m/s, world) */
	let vx = 0, vz = 0;
	let steering = false;
	/** pushing into a wall or a person head on: the figure stands facing it (no running on the spot) until you turn or let go */
	let bump = false, bumpN = 0;
	let clipNow: 'walk' | 'run' | null = null;
	let bob = 0;
	/** metres covered since the last footfall (the actor's onStep: SOUND, owner 15 Oct) */
	let stepAcc = 0;
	let ms = 0, maxMs = 0;
	/** the cut-away switches this frame (ms), their count and worst since resetStats */
	let swMs = 0, swMax = 0, views = 0, lastMs = 0;
	let aspect = 1;
	const look = new THREE.Vector3();

	// ------------------------------------------------------------ collision
	let qx = 0, qz = 0, worst = 0, wdx = 0, wdz = 0;
	const visitPen = (bx: number, bz: number, br: number) => {
		const dx = qx - bx, dz = qz - bz, need = br + FIG_R;
		const d2 = dx * dx + dz * dz;
		if (d2 >= need * need) return;
		const p = need - Math.sqrt(d2);
		if (p > worst) { worst = p; wdx = dx; wdz = dz; }
	};
	const penAt = (x: number, z: number) => {
		if (!o.bodies) return 0;
		qx = x; qz = z; worst = 0; wdx = wdz = 0;
		o.bodies(visitPen);
		return worst;
	};
	/** a step to (x, z) is allowed: walkable floor, and no deeper into anyone than now */
	let penNow = 0;
	const can = (g: WalkGrid, x: number, z: number) => okAt(g, x, z) && penAt(x, z) <= penNow + 1e-4;
	/** the step (sx, sz) would end in a person: the same step turned along the circle round them (into tgx, tgz), if that is free */
	let tgx = 0, tgz = 0;
	const roundPerson = (g: WalkGrid, x: number, z: number, sx: number, sz: number) => {
		penAt(x + sx, z + sz);
		const d2 = wdx * wdx + wdz * wdz;
		if (worst <= 0 || d2 < 1e-8) return false;
		// across the line from them to you, the way you were heading (head on: the same side every frame)
		let px = -wdz, pz = wdx;
		const dot = px * sx + pz * sz;
		if (dot < -1e-9 || (Math.abs(dot) <= 1e-9 && px < 0)) { px = -px; pz = -pz; }
		const k = Math.hypot(sx, sz) / Math.sqrt(d2);
		tgx = px * k;
		tgz = pz * k;
		return can(g, x + tgx, z + tgz);
	};

	// ------------------------------------------------------------ the camera
	const figH = () => actor?.height ?? 1.62;
	const box = o.box;
	/**
	 * Where the camera may sit (limT metres from the target, at pitch limP): inside the walls standing full in this view,
	 * and clear of anything tall between it and the figure. A tall thing is looked over (the pitch rises, up to PMAX) before
	 * the camera comes in; it only shortens when even that cannot clear it, and a wall's pull-in keeps the distance by going
	 * up, so the screen is never filled by the back of the head.
	 */
	const PMAX = 1.2, TMIN = 2.0, TANMAX = Math.tan(PMAX);
	const allowed = (g: WalkGrid | null, tx: number, ty: number, tz: number, a: number, p: number, want: number) => {
		const sa = Math.sin(a), ca = Math.cos(a);
		const cx = DIRS[view][0], cz = DIRS[view][1];
		const M = 0.25;
		// the horizontal reach the walls standing full leave: the west one when the camera is on the east side, and so on
		let rw = Infinity;
		if (sa < -1e-4 && cx > 0) rw = Math.min(rw, (box.x0 + M - tx) / sa);
		if (sa > 1e-4 && cx < 0) rw = Math.min(rw, (box.x1 - M - tx) / sa);
		if (ca < -1e-4 && cz > 0) rw = Math.min(rw, (box.z0 + M - tz) / ca);
		if (ca > 1e-4 && cz < 0) rw = Math.min(rw, (box.z1 - M - tz) / ca);
		if (rw < 0.2) rw = 0.2;
		let pp = p, blockAt = 0;
		// something tall between: the sight line from the target to the camera passes over its top
		if (g) {
			const reach = Math.min(rw, want * Math.cos(p));
			let need = 0;
			for (let r = 0.3; r < reach; r += 0.1) {
				const ix = Math.floor((tx + sa * r - g.x0) / g.cell), iz = Math.floor((tz + ca * r - g.z0) / g.cell);
				if (ix < 0 || iz < 0 || ix >= g.w || iz >= g.d) continue;
				const top = g.top[iz * g.w + ix] / 10;
				if (top <= ty - 0.06) continue;
				const k = (top - ty + 0.06) / r;
				if (k > need) need = k;
				if (k > TANMAX && !blockAt) blockAt = r;
			}
			if (need > Math.tan(pp)) pp = Math.min(PMAX, Math.atan(need));
		}
		// a wall leaves less room than the camera wants: keep a good distance by going up instead of in
		const tm = Math.min(want, TMIN);
		if (rw < tm * Math.cos(pp)) pp = Math.max(pp, Math.min(PMAX, Math.acos(Math.max(0, Math.min(1, rw / tm)))));
		let h = Math.min(want * Math.cos(pp), rw);
		// still blocked at the steepest pitch: in front of it
		if (blockAt) h = Math.min(h, Math.max(0.2, blockAt - 0.25));
		limP = pp;
		limT = Math.max(0.9, Math.min(want, h / Math.cos(pp)));
	};
	/** the cut-away view nearest the camera's side (a little stickiness: no flicker on the line between two) */
	const snapView = () => {
		const ox = Math.sin(aCur), oz = Math.cos(aCur);
		let best = view, bd = (DIRS[view][0] * ox + DIRS[view][1] * oz) / Math.SQRT2 + 0.08;
		for (let i = 0; i < 4; i++) { const d = (DIRS[i][0] * ox + DIRS[i][1] * oz) / Math.SQRT2; if (d > bd) { bd = d; best = i; } }
		if (best === view) return;
		// the stage's own cut-away switch (the turn button's work, a few times a minute at most): timed apart
		const s0 = performance.now();
		view = best;
		o.setView(best);
		const sw = performance.now() - s0;
		swMs += sw;
		views++;
		if (sw > swMax) swMax = sw;
	};
	const placeCam = () => {
		const ty = tgt.y;
		const ox = Math.sin(aCur) * Math.cos(pEff), oy = Math.sin(pEff), oz = Math.cos(aCur) * Math.cos(pEff);
		cam.position.set(tgt.x + ox * dCur, ty + oy * dCur, tgt.z + oz * dCur);
		// a portrait phone looks a little over the figure: it sits in the lower middle, clear of the stick and the button
		look.set(tgt.x, ty + (aspect < 1 ? 0.32 : 0.18) * figH(), tgt.z);
		cam.lookAt(look);
	};

	const ctl: WalkCtl = {
		input,
		cam,
		get view() { return view; },
		get lastMs() { return lastMs; },
		setActor(a) {
			if (a === actor) return;
			actor = a;
			steering = false;
			clipNow = null;
			vx = vz = 0;
		},
		enter() {
			tgtSet = false;
			const a = actor;
			// facing away from the middle of the room (the figure came in by the door and turned to the picture): it turns to
			// face in, so the first view looks at the room and not at the door
			if (a && a.pose === 'stand' && !a.busy() && Number.isFinite(box.x0 + box.x1 + box.z0 + box.z1)) {
				const x = a.root.position.x, z = a.root.position.z, dx = (box.x0 + box.x1) / 2 - x, dz = (box.z0 + box.z1) / 2 - z, l = Math.hypot(dx, dz);
				if (l > 1 && (Math.sin(a.yaw) * dx + Math.cos(a.yaw) * dz) / l < 0.3) a.set(x, z, Math.atan2(dx, dz));
			}
			ctl.recenter(true);
		},
		leave() {
			input.jx = input.jy = 0;
			input.kf = input.kb = input.kl = input.kr = input.krun = input.kq = input.ke = false;
			input.dx = input.dy = 0;
			input.zoom = 1;
			if (steering && actor) actor.play(actor.figure.character?.rest ?? 'idle');
			steering = false;
			clipNow = null;
			vx = vz = 0;
		},
		recenter(snap = false) {
			if (!actor) return;
			// behind the figure: it faces yaw (0 = +z), the camera sits on the other side
			aWant = wrap(actor.yaw + PI);
			pWant = PITCH0;
			if (snap || o.reduced) { aCur = aWant; pCur = pWant; pEff = pWant; }
			o.kick();
		},
		update(dt) {
			const t0 = performance.now();
			swMs = 0;
			const g = o.grid();
			let moved = false;
			const a = actor;
			// -------------------------------------------------------- the camera's share of the input
			if (input.dx || input.dy) {
				aWant = wrap(aWant - input.dx * 0.0085);
				pWant = Math.max(0.12, Math.min(1.05, pWant + input.dy * 0.006));
				input.dx = input.dy = 0;
			}
			// Q turns the view to the left, E to the right
			if (input.kq) aWant = wrap(aWant + 1.9 * dt);
			if (input.ke) aWant = wrap(aWant - 1.9 * dt);
			if (input.zoom !== 1) { dWant = Math.max(2.2, Math.min(6, dWant * input.zoom)); input.zoom = 1; }
			if (input.recenter) { input.recenter = false; ctl.recenter(); }
			// -------------------------------------------------------- the stick and the keys: where to go, how fast
			let jx = input.jx, jy = input.jy, run = input.krun;
			const kx = (input.kr ? 1 : 0) - (input.kl ? 1 : 0), ky = (input.kf ? 1 : 0) - (input.kb ? 1 : 0);
			// the keys walk at a full walk (0.74 of the stick), Shift runs
			if (kx || ky) { const l = Math.hypot(kx, ky), s = input.krun ? 1 : 0.74; jx = (kx / l) * s; jy = (ky / l) * s; }
			let m = Math.hypot(jx, jy);
			if (m > 1) { jx /= m; jy /= m; m = 1; }
			let speed = 0;
			if (m >= 0.15) {
				run = run || m > 0.75;
				speed = run ? RUN : WALK * (0.55 + 0.45 * Math.min(1, (m - 0.15) / 0.6));
			}
			const steer = !!a && !!g && o.canSteer();
			// the camera's floor axes: forward is away from it, right is to its right
			const fx = -Math.sin(aCur), fz = -Math.cos(aCur), rx = -fz, rz = fx;
			let wx = 0, wz = 0;
			if (speed > 0 && steer) { const l = m || 1; wx = ((rx * jx + fx * jy) / l) * speed; wz = ((rz * jx + fz * jy) / l) * speed; }
			// head on into a wall or a person: stand facing it until you turn away, the way clears, or you let go
			if (speed === 0) { bump = false; bumpN = 0; }
			else if (bump && a && g && steer && (wx || wz)) {
				const l = Math.hypot(wx, wz), ex = (wx / l) * 0.06, ez = (wz / l) * 0.06, x = a.root.position.x, z = a.root.position.z;
				penNow = penAt(x, z);
				if (can(g, x + ex, z + ez) || (Math.abs(ex) > 1e-5 && can(g, x + ex, z)) || (Math.abs(ez) > 1e-5 && can(g, x, z + ez))) { bump = false; bumpN = 0; }
				else { wx = 0; wz = 0; }
			}
			// a little inertia (none under reduced motion: it starts and stops at once)
			const k = o.reduced ? 1 : 1 - Math.exp(-dt * 12);
			vx += (wx - vx) * k;
			vz += (wz - vz) * k;
			if (!steer) { vx = vz = 0; }
			const v = Math.hypot(vx, vz);
			if (a && g && steer && v > 0.02) {
				if (!steering) {
					steering = true;
					o.onSteer?.();
					// out of a seat or off a bed onto the floor: the nearest walkable spot, standing
					if (!okAt(g, a.root.position.x, a.root.position.z)) {
						const c = nearestOk(g, a.root.position.x, a.root.position.z);
						if (c >= 0) a.set(g.x0 + ((c % g.w) + 0.5) * g.cell, g.z0 + (Math.floor(c / g.w) + 0.5) * g.cell, a.yaw);
					}
				}
				let x = a.root.position.x, z = a.root.position.z;
				const x0 = x, z0 = z;
				const total = v * dt, n = Math.max(1, Math.ceil(total / 0.05));
				const sx = (vx * dt) / n, sz = (vz * dt) / n;
				let blocked = 0;
				for (let i = 0; i < n; i++) {
					penNow = penAt(x, z);
					if (can(g, x + sx, z + sz)) { x += sx; z += sz; }
					else if (Math.abs(sx) > 1e-5 && can(g, x + sx, z)) { x += sx; blocked++; }
					else if (Math.abs(sz) > 1e-5 && can(g, x, z + sz)) { z += sz; blocked++; }
					// into a person: round them, not dead stop
					else if (roundPerson(g, x, z, sx, sz)) { x += tgx; z += tgz; blocked++; }
					// the rest of the frame's steps all fail too
					else { blocked += 2 * (n - i); break; }
				}
				const want = Math.atan2(vx, vz);
				// a wall or a person straight ahead: the speed goes (two frames of it and you stand facing it)
				if (blocked >= n * 2) {
					vx *= 0.3;
					vz *= 0.3;
					if (++bumpN >= 2) { bump = true; vx = vz = 0; }
				} else bumpN = 0;
				// turn towards the motion, quickly but not at once
				const d = wrap(want - a.yaw);
				const yaw = o.reduced ? want : wrap(a.yaw + Math.sign(d) * Math.min(Math.abs(d), 11 * dt));
				const clip: 'walk' | 'run' = v > (WALK + RUN) / 2 ? 'run' : 'walk';
				if (clip !== clipNow || a.clip !== clip) {
					clipNow = clip;
					a.play(clip, { fade: 0.18 });
				}
				a.set(x, z, yaw);
				// a footfall every step's length of ground really covered (a slide along a wall counts less)
				if (a.onStep) {
					stepAcc += Math.hypot(x - x0, z - z0);
					const stride = a.height * (clip === 'run' ? 0.6 : 0.42);
					if (stepAcc >= stride) {
						stepAcc %= stride;
						a.onStep(clip === 'run');
					}
				}
				const ch = a.figure.character;
				if (ch) {
					const sex = ch.look.body === 'f' ? 'f' : 'm';
					const scale = a.height / 1.2;
					// the pace of the feet follows what the frame actually covered (a slide along a wall is slower than the stick)
					const ve = dt > 1e-4 ? Math.min(v, Math.hypot(x - x0, z - z0) / dt) : v;
					ch.setRate(Math.max(0.5, Math.min(1.6, ve / (CLIP_SPEED[clip][sex] * scale))));
				} else if (!o.reduced) {
					// the procedural figure has no walk clip: it bobs (6 Hz at a walk)
					bob += dt * (v / WALK);
					const body = a.root.children[0];
					if (body) body.position.y = Math.abs(Math.sin(bob * PI * 6)) * 0.03 * (a.height / 1.2);
				}
				moved = true;
			} else if (steering && !steer) {
				// the stage took the figure (an action walks it there, a sequence plays): it is the stage's now
				steering = false;
				clipNow = null;
			} else if (steering && a && v <= 0.02) {
				// let go: stand
				steering = false;
				clipNow = null;
				vx = vz = 0;
				a.play(a.figure.character?.rest ?? 'idle', { fade: 0.25 });
				moved = true;
			}
			// -------------------------------------------------------- the camera follows
			if (a) {
				const px = a.root.position.x, pz = a.root.position.z, py = figH() * 0.6;
				const kt = !tgtSet || o.reduced ? 1 : 1 - Math.exp(-dt * 10);
				const ka = !tgtSet || o.reduced ? 1 : 1 - Math.exp(-dt * 12);
				const dx = px - tgt.x, dy = py - tgt.y, dz = pz - tgt.z;
				const da = wrap(aWant - aCur), dp = pWant - pCur;
				if (!tgtSet || Math.abs(dx) > 1e-4 || Math.abs(dz) > 1e-4 || Math.abs(dy) > 1e-4 || Math.abs(da) > 1e-4 || Math.abs(dp) > 1e-4) {
					tgt.x += dx * kt; tgt.y += dy * kt; tgt.z += dz * kt;
					aCur = wrap(aCur + da * ka);
					pCur += dp * ka;
					moved = true;
				}
				tgtSet = true;
				snapView();
				allowed(g, tgt.x, tgt.y, tgt.z, aCur, pCur, dWant);
				// in at once against a wall (up at once over something tall), out again gently
				const dn = limT < dCur || o.reduced ? limT : dCur + (limT - dCur) * (1 - Math.exp(-dt * 4));
				const pn = limP > pEff || o.reduced ? limP : pEff + (limP - pEff) * (1 - Math.exp(-dt * 4));
				if (Math.abs(dn - dCur) > 1e-4 || Math.abs(pn - pEff) > 1e-4) moved = true;
				dCur = dn;
				pEff = pn;
				placeCam();
			}
			const spent = (lastMs = performance.now() - t0 - swMs);
			ms = ms ? ms * 0.9 + spent * 0.1 : spent;
			if (spent > maxMs) maxMs = spent;
			return moved;
		},
		busy() {
			const held = !!(input.jx || input.jy || input.kf || input.kb || input.kl || input.kr || input.kq || input.ke || input.dx || input.dy || input.zoom !== 1 || input.recenter);
			if (held || steering) return true;
			if (!actor) return false;
			return Math.abs(wrap(aWant - aCur)) > 1e-3 || Math.abs(pWant - pCur) > 1e-3 || Math.abs(limT - dCur) > 1e-3 || Math.abs(limP - pEff) > 1e-3 || Math.abs(actor.root.position.x - tgt.x) > 1e-3 || Math.abs(actor.root.position.z - tgt.z) > 1e-3;
		},
		resize(w, h) {
			aspect = w / Math.max(1, h);
			// a portrait phone sees more of the room with a taller view; landscape a normal one
			cam.fov = aspect < 1 ? Math.min(78, 60 + (1 - aspect) * 30) : 55;
			cam.aspect = aspect;
			cam.updateProjectionMatrix();
		},
		check(x, z) {
			const g = o.grid();
			return { ok: !!g && okAt(g, x, z), pen: penAt(x, z) };
		},
		stats: () => ({ ms: Math.round(ms * 1000) / 1000, max: Math.round(maxMs * 1000) / 1000, views, viewMax: Math.round(swMax * 1000) / 1000, speed: Math.round(Math.hypot(vx, vz) * 100) / 100, steering, view, dist: Math.round(dCur * 100) / 100, yaw: Math.round(aCur * 1000) / 1000, pitch: Math.round(pEff * 1000) / 1000, clip: actor?.clip ?? null }),
		resetStats() {
			ms = 0;
			maxMs = 0;
			swMax = 0;
			views = 0;
		},
		dispose() {
			actor = null;
		}
	};
	return ctl;
}

// ---------------------------------------------------------------- the collision probe (dev, .qa/walk/W/probe)

export interface ProbeResult {
	moves: number;
	frames: number;
	/** steps that ended off the walk grid, inside someone, off the interior's own floor, or with solid in the body band */
	badGrid: number;
	badBody: number;
	badFloor: number;
	badSolid: number;
	/** how much of the floor the moves reached (distinct 10 cm cells) and how far they went (m) */
	cells: number;
	metres: number;
	/** the controller's update: worst, 99th percentile and mean ms (this machine, no throttling unless the probe set one;
	 * the stage's cut-away switches apart: how many and the worst, ms) */
	maxMs: number;
	p99Ms: number;
	meanMs: number;
	views: number;
	viewMaxMs: number;
	first: { x: number; z: number; why: string } | null;
}
/**
 * Random stick moves (a direction, a strength, 4 to 30 frames at 30 fps, now and then a turn of the camera or a let-go),
 * checking every frame that the figure stands on walkable grid, clear of everyone, on the interior's own floor
 * (`free`, independent of the grid), and, after each move, that no solid geometry crosses the body band at its centre or
 * 10 cm round it (rays against the interior's meshes, independent of the grid's rasteriser).
 */
export function probeWalk(THREE: Three, w: WalkCtl, a: Actor, o: { moves: number; seed?: number; free?(x: number, z: number): boolean; roots?: readonly THREE_NS.Object3D[]; skip?: (x: THREE_NS.Object3D) => boolean }): ProbeResult {
	let s = (o.seed ?? 1) >>> 0;
	const rnd = () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const meshes: THREE_NS.Object3D[] = [];
	const collect = (x: THREE_NS.Object3D) => {
		if (!x.visible || o.skip?.(x)) return;
		if ((x as THREE_NS.Mesh).isMesh) meshes.push(x);
		for (const c of x.children) collect(c);
	};
	for (const r of o.roots ?? []) collect(r);
	const ray = new THREE.Raycaster();
	const from = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
	const hits: THREE_NS.Intersection[] = [];
	const solidAt = (x: number, z: number) => {
		for (let k = -1; k < 8; k++) {
			const ang = (k / 8) * Math.PI * 2, rr = k < 0 ? 0 : 0.1;
			from.set(x + Math.sin(ang) * rr, HI, z + Math.cos(ang) * rr);
			ray.set(from, down);
			ray.far = HI - LO;
			hits.length = 0;
			ray.intersectObjects(meshes, false, hits);
			if (hits.length) return true;
		}
		return false;
	};
	const out: ProbeResult = { moves: o.moves, frames: 0, badGrid: 0, badBody: 0, badFloor: 0, badSolid: 0, cells: 0, metres: 0, maxMs: 0, p99Ms: 0, meanMs: 0, views: 0, viewMaxMs: 0, first: null };
	const costs: number[] = [];
	const seen = new Set<number>();
	const inp = w.input;
	let sum = 0;
	const bad = (x: number, z: number, why: string) => { if (!out.first) out.first = { x: +x.toFixed(3), z: +z.toFixed(3), why }; };
	for (let m = 0; m < o.moves; m++) {
		const ang = rnd() * Math.PI * 2, mag = rnd() < 0.12 ? 0 : 0.2 + rnd() * 0.8;
		inp.jx = Math.sin(ang) * mag;
		inp.jy = Math.cos(ang) * mag;
		if (rnd() < 0.15) inp.dx += (rnd() - 0.5) * 300;
		const n = 4 + Math.floor(rnd() * 27);
		for (let f = 0; f < n; f++) {
			const x0 = a.root.position.x, z0 = a.root.position.z;
			const t0 = performance.now();
			const v0 = w.view;
			w.update(1 / 30);
			const raw = performance.now() - t0, dt = w.lastMs;
			if (w.view !== v0) { out.views++; if (raw - dt > out.viewMaxMs) out.viewMaxMs = raw - dt; }
			costs.push(dt);
			a.update(1 / 30);
			sum += dt;
			if (dt > out.maxMs) out.maxMs = dt;
			out.frames++;
			const x = a.root.position.x, z = a.root.position.z;
			out.metres += Math.hypot(x - x0, z - z0);
			const c = w.check(x, z);
			if (!c.ok) { out.badGrid++; bad(x, z, 'grid'); }
			if (c.pen > 0.02) { out.badBody++; bad(x, z, `body ${c.pen.toFixed(3)}`); }
			if (o.free && !o.free(x, z)) { out.badFloor++; bad(x, z, 'floor'); }
			seen.add(Math.round(x * 10) * 100_000 + Math.round(z * 10));
		}
		if (o.roots && solidAt(a.root.position.x, a.root.position.z)) { out.badSolid++; bad(a.root.position.x, a.root.position.z, 'solid'); }
	}
	inp.jx = inp.jy = 0;
	w.update(1 / 30);
	out.cells = seen.size;
	out.metres = Math.round(out.metres * 10) / 10;
	out.meanMs = Math.round((sum / Math.max(1, out.frames)) * 1000) / 1000;
	out.maxMs = Math.round(out.maxMs * 1000) / 1000;
	costs.sort((x, y) => x - y);
	out.p99Ms = Math.round((costs[Math.floor(costs.length * 0.99)] ?? 0) * 1000) / 1000;
	out.viewMaxMs = Math.round(out.viewMaxMs * 1000) / 1000;
	return out;
}
