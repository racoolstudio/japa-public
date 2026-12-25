/**
 * The routine on the stage (docs/WORK-SPEC.md §2.2-2.8, §2.13, §2.18, §8.2): builder R1.
 *
 * VenueStage (and the creator's room) hands it the built venue, your actor and the shift's session (schedule.ts); it runs
 * the timeline on the stage:
 * - **your figure** walks between the routine's stations, holds its props and plays each beat's clip;
 * - **the cast**: a pool of one-mesh procedural customers (4 built on the high tier, 3 on the low; at most 3 / 2 on stage,
 *   the co-worker counted), who appear at `in`, queue at q2 and q1, are served at `front` (or wherever the beat's `them`
 *   says: a bed, a table) and walk out; a named regular in the room walks up once a shift;
 * - **bubbles** (one HTML bubble, never more), **world events** (NEPA's lights and generator, rush hour's longer queue),
 *   the **station dressing** (its own group, R2's venue3d buildDressing) and pooled **hand props**;
 * - **the hook** (contract RoutineHook): a task's panel holds the customer at `front` with "…", stages the beat that hosts
 *   its kind, and releases them with a thank-you (a hop after 3 stars) or the normal serve; nobody leaves unserved;
 * - **the comic strip** under reduced motion: still poses per beat, cuts instead of walks, no smoke, no hops.
 *
 * Holds never move the timeline: the queue keeps an *effective* schedule (a held customer stays at `front`; the ones
 * behind wait and are served briefly until it catches up). No allocation in the per-frame path; the cast is reconciled
 * against the schedule on a beat change and 4 times a second.
 */
import type * as THREE_NS from 'three';
import type { Three } from '../game/toon.ts';
import { CLIPS, type RoutineHook, type SimClip } from '../sim/contract.ts';
import type { EventKey, TaskKind } from '../game/tasks.ts';
import { buildFigure } from '../game/character.ts';
import { normalizeLook, randomLook, type Look } from '../game/avatar.ts';
import { hash32 } from '../game/money.ts';
import { createActor, disposeProp, gridPath, makeProp, type Actor, type Hand, type XZ } from './actor.ts';
import { releasePiece, setRunning, tickPiece } from './pieces.ts';
import type { VenueSlot } from './venue3d.ts';
import type { SlotName } from '../sim/contract.ts';
import { assignBubbles, entryAt, entryIndex, eventAt, EVENT_SR, hostFor, nowWith, type Session } from '../game/routine/schedule.ts';
import { TWO_HAND, type Beat, type Dressing, type Entry, type LinePool, type PropKey, type Routine, type Speaker } from '../game/routine/types.ts';

type V3Mod = typeof import('./venue3d.ts');
/** R2's venue3d.ts dressing builder (WORK-SPEC §2.6, §9.3), when it is there */
type BuildDressing = (THREE: Three, key: string, items: { kind: Dressing['kind']; name: string; x: number; z: number; yaw?: number; level?: number }[], o: { tier: 'high' | 'low' }) => THREE_NS.Group;

/** what the routine needs of a stage: a venue's VenueHandle as it is; the creator's room passes an adapter */
export interface RoutineHost {
	scene: THREE_NS.Scene;
	size: [number, number];
	free(x: number, z: number): boolean;
	clamp(x: number, z: number): [number, number];
	slot(name: SlotName, i?: number): VenueSlot | null;
	entry: { from: [number, number]; to: [number, number] };
	setNight(night: boolean): void;
	/** the host's own walk (the room's cells); absent: a straight line, else A* on a 0.5 m grid over `size` */
	path?(x0: number, z0: number, x1: number, z1: number): XZ[] | null;
}
export interface RoutineStageOpts {
	THREE: Three;
	h: RoutineHost;
	/** venue3d (its buildDressing); absent in the room */
	V?: V3Mod;
	/** stations the host resolves itself (the room: the ring light, a seat), over the routine's own */
	marks?: Record<string, { x: number; z: number; yaw: number | null; seat?: number; sx?: number; sz?: number }>;
	/** each beat as it starts (the room's REC and sparkle overlays) */
	onBeat?: (b: Beat, held: boolean) => void;
	/** a world event starts (its key) or ends (null): the stage's CSS rain (§2.8) */
	onEvent?: (ev: EventKey | null) => void;
	/** the stage's figures group (blobs and rings follow its actors) */
	figs: THREE_NS.Group;
	/** your actor (VenueStage owns it; it may be rebuilt, e.g. for work clothes) */
	me: () => Actor | null;
	sess: Session;
	lines: LinePool;
	tier: 'high' | 'low';
	reduced: boolean;
	/** the stage's figure scale */
	scale: number;
	/** customers come in wearing coats (isWinter, §2.4) */
	winter: boolean;
	/** how many routine figures may be on stage (the stage's figure budget left after you: §2.4) */
	maxCast: number;
	/** a named NPC's actor in the room (a regular), or null */
	npc: (key: string) => Actor | null;
	/** server time (ms) */
	serverNow: () => number;
	/** the one speech bubble (an aria-hidden element over the stage) */
	bubble: HTMLElement | null;
	/** world point → stage CSS px [x, y] */
	project: (x: number, y: number, z: number, out: [number, number]) => void;
	/** the free band: top and bottom (CSS px from the stage top) and the stage width */
	band: () => readonly [number, number, number];
	invalidate: () => void;
	/** the card's live region (U's queue, which throttles beats and mutes them while the panel is open): §8.1 */
	say?: (text: string, kind: 'event' | 'beat' | 'close', id?: string) => void;
}

export interface RoutineStage {
	hook: RoutineHook;
	/** advances everything; true when something moved */
	update(dt: number): boolean;
	/** someone walks, hops or a light fades: the stage keeps 30 fps (else 20 while loops play) */
	busy(): boolean;
	/** the player took your figure elsewhere (another spot, a tap on the floor) for about `ms`; then it walks back */
	away(ms: number): void;
	/** your figure is free again at once (the other spot's clip ended) */
	back(): void;
	/** an early clock-out: everyone finishes their walk out, nobody new comes, you stand idle (§2.3) */
	stop(): void;
	/** the box the camera frames (§2.14): the zone stations and `front`, plus 0.6 m; null until resolved */
	zone(): { x0: number; z0: number; x1: number; z1: number } | null;
	/** every station's box (the comic strip's one framing) */
	all(): { x0: number; z0: number; x1: number; z1: number } | null;
	/** the main station (your post) and its facing */
	post(): { x: number; z: number; yaw: number | null } | null;
	/** where the served customer stands */
	front(): { x: number; z: number } | null;
	/** the zone's stations (where you work), for the view that sees them best */
	spots(): { x: number; z: number; seat?: number }[];
	/** routine figures on stage */
	figures(): number;
	/** each routine figure on stage (the stage's blob shadows) */
	each(fn: (a: Actor) => void): void;
	/** moves the bubble over its speaker (after the camera or a figure moved) */
	placeBubble(): void;
	/** a bubble the host wants said (the creator's "The comments are mad!") */
	bubble(who: Speaker, text: string, ms?: number): void;
	/** what the routine adds to the frame (objects tagged userData.routine, your figure's arm meshes) */
	stats(): { calls: number; tris: number; cast: number; props: number; dressing: boolean; built: number; buildMs: number[]; pathMs: number; beat: string; t: number; held: boolean; event: EventKey | null; visible: { x: number; z: number; at: string | null; clip: string; eff?: number }[]; queue?: { id: number; arrive: number; leave: number; held: boolean; delayed: boolean; fig: number }[]; bubble?: { who: Speaker; text: string } | null };
	dispose(): void;
}

const PI = Math.PI;
/** customers walk at 0.9 m/s (care residents 0.5), capped at 8 s; you at 1.1 m/s, capped at 4 s (§2.5) */
const CUST_SPEED = 0.9, SLOW_SPEED = 0.5, CUST_MAX_MS = 8000, ME_SPEED = 1.1, ME_MAX_MS = 4000;
/** after a release: the serve beat lasts this long before the customer walks on (s) */
const SERVE_S = 3;
/** a pushed-back customer is served at least this long (s) */
const MIN_SERVE_S = 4;
/** a hidden pool figure may be rebuilt with a new look at most this often (ms) */
const REBUILD_MS = 15_000;

interface Mark { x: number; z: number; yaw: number | null; seat?: number; floor?: number; sx?: number; sz?: number }
interface Eff { id: number; cycle: number; arrive: number; leave: number; arrive0: number; leave0: number; delayed: boolean; held: boolean; npc?: string; regular?: string }
interface Hold { at: number; end: number | null; outcome: 'good' | 'ok' | 'gone' | null; npc?: string; kind: 'task' | 'away'; name?: string; host: Beat }
interface Want { st: string; clip: SimClip; since: number; hold?: { R?: PropKey } }
interface Fig {
	a: Actor;
	/** the effective visit it plays (-1 = free, -2 = the co-worker) */
	eff: number;
	/** the station it is at or walking to (null: hidden) */
	at: string | null;
	clip: SimClip | null;
	/** walking out: hide on arrival */
	leaving: boolean;
	walking: boolean;
	prop: THREE_NS.Object3D | null;
	propKey: PropKey | null;
	hop: number;
	built: number;
	rebuilding: boolean;
	/** a regular's own actor (the stage's NPC): not pooled, walks back to its place */
	npcHome?: { x: number; z: number; yaw: number };
}

export async function createRoutineStage(o: RoutineStageOpts): Promise<RoutineStage> {
	const { THREE, h, sess } = o;
	const r: Routine = sess.routine;
	const tl = sess.tl;
	const lvl = Math.max(1, Math.min(5, Math.round(sess.shift.lvl))) as 1 | 2 | 3 | 4 | 5;
	let disposed = false;
	let stopped = false;
	const tNow = () => sess.at(o.serverNow());
	const nowMs = () => performance.now();

	// ------------------------------------------------------------ stations
	const marks = new Map<string, Mark>();
	function resolve(name: string, depth = 0): Mark | null {
		const hit = marks.get(name);
		if (hit) return hit;
		const given = o.marks?.[name];
		if (given) { const m = { ...given }; marks.set(name, m); return m; }
		const st = r.stations[name];
		if (!st || depth > 4) return null;
		let m: Mark | null = null;
		if (st.slot) {
			const sl = h.slot(st.slot, st.i ?? 0);
			if (sl) m = { x: sl.ax, z: sl.az, yaw: st.yaw ?? sl.yaw, seat: st.seat ?? sl.seat, floor: st.floor ?? sl.floor, sx: sl.x, sz: sl.z };
		} else if (st.from) {
			const b = resolve(st.from, depth + 1);
			if (b) {
				const [ox, oz] = st.off ?? [0, 0];
				const y = b.yaw ?? 0, c = Math.cos(y), s = Math.sin(y);
				m = { x: b.x + ox * c + oz * s, z: b.z - ox * s + oz * c, yaw: st.yaw ?? b.yaw, seat: st.seat, floor: st.floor };
			}
		} else if (st.at) m = { x: st.at[0], z: st.at[1], yaw: st.yaw ?? null, seat: st.seat, floor: st.floor };
		if (!m) return null;
		// a standing point off the free floor is pulled onto it (a seat stays where the chair is)
		if (m.seat === undefined && !h.free(m.x, m.z)) [m.x, m.z] = h.clamp(m.x, m.z);
		marks.set(name, m);
		return m;
	}
	for (const k of Object.keys(r.stations)) resolve(k);
	const mainSt = r.zone[0] ?? r.hold.at;
	// the bubbles of this shift (deterministic per entry, §2.7)
	assignBubbles(tl, o.lines, !!r.cast.coworker);
	const frontM = resolve('front');
	const inM = resolve('in') ?? { x: h.entry.to[0], z: h.entry.to[1], yaw: PI };
	if (inM && !marks.has('in')) marks.set('in', inM);
	const qMarks = ['q1', 'q2'].filter((k) => marks.has(k));

	// ------------------------------------------------------------ paths (worked out once, in idle slices: §2.5)
	const paths = new Map<string, XZ[]>();
	let pathMs = 0;
	const [W, D] = h.size;
	const cell = 0.5, gw = Math.round(W / cell), gd = Math.round(D / cell);
	const cellOf = (x: number, z: number): [number, number] => [Math.max(0, Math.min(gw - 1, Math.floor((x + W / 2) / cell))), Math.max(0, Math.min(gd - 1, Math.floor((z + D / 2) / cell)))];
	const freeCell = (cx: number, cz: number) => h.free(-W / 2 + (cx + 0.5) * cell, -D / 2 + (cz + 0.5) * cell);
	/** a walk on the free floor: straight when it can be, round a counter when it has to (VenueStage's rule) */
	function route(a: Mark, b: Mark): XZ[] {
		const t0 = nowMs();
		if (h.path) { const p = h.path(a.x, a.z, b.x, b.z); pathMs += nowMs() - t0; return p ?? [[b.x, b.z]]; }
		const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25);
		let clear = true;
		for (let i = 1; i < n; i++) { const k = i / n; if (!h.free(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k)) { clear = false; break; } }
		let out: XZ[] = [[b.x, b.z]];
		if (!clear) {
			const p = gridPath(gw, gd, freeCell, cellOf(a.x, a.z), cellOf(b.x, b.z));
			if (p) out = [...p.slice(0, -1).map(([cx, cz]) => [-W / 2 + (cx + 0.5) * cell, -D / 2 + (cz + 0.5) * cell] as XZ), [b.x, b.z]];
		}
		pathMs += nowMs() - t0;
		return out;
	}
	function pathOf(from: string, to: string): XZ[] {
		const key = `${from}>${to}`;
		let p = paths.get(key);
		if (!p) {
			const a = marks.get(from), b = marks.get(to);
			p = a && b ? route(a, b) : b ? [[b.x, b.z]] : [];
			paths.set(key, p);
		}
		return p;
	}
	const lenOf = (from: { x: number; z: number }, pts: readonly XZ[]) => {
		let L = 0, x = from.x, z = from.z;
		for (const [px, pz] of pts) { L += Math.hypot(px - x, pz - z); x = px; z = pz; }
		return L;
	};
	// the pairs the shift uses: the queue, the served stations in order, your stations in order
	const pairs: [string, string][] = [];
	const seq: string[] = ['in', ...[...qMarks].reverse(), 'front'];
	for (let i = 1; i < seq.length; i++) pairs.push([seq[i - 1], seq[i]]);
	pairs.push(['in', 'front'], ['front', 'in']);
	const cyc = [...r.open, ...r.cycle, ...r.close];
	for (let i = 1; i < cyc.length; i++) {
		if (cyc[i - 1].at !== cyc[i].at) pairs.push([cyc[i - 1].at, cyc[i].at]);
		const a = cyc[i - 1].them?.at, b = cyc[i].them?.at;
		if (a && b && a !== b) pairs.push([a, b]);
	}
	const idle = (fn: () => void) => {
		const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
		if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 50 });
		else setTimeout(fn, 16);
	};
	await new Promise<void>((done) => {
		let i = 0;
		const slice = () => {
			if (disposed) return done();
			const t0 = nowMs();
			while (i < pairs.length && nowMs() - t0 < 8) { pathOf(pairs[i][0], pairs[i][1]); i++; }
			if (i < pairs.length) idle(slice);
			else done();
		};
		slice();
	});

	// ------------------------------------------------------------ dressing (its own group, §2.6, §9.3)
	const routineGroup = new THREE.Group();
	routineGroup.name = 'routine';
	routineGroup.userData.routine = true;
	h.scene.add(routineGroup);
	let dress: THREE_NS.Group | null = null;
	const staticProps: THREE_NS.Object3D[] = [];
	const items = (r.dress ?? []).filter((d) => !d.level || lvl >= d.level);
	const placeOf = (at: Dressing['at']) => (typeof at === 'string' ? marks.get(at) ?? resolve(at) : { x: at[0], z: at[1], yaw: null });
	const pieceItems: { kind: Dressing['kind']; name: string; x: number; z: number; yaw?: number; level?: number }[] = [];
	for (const d of items) {
		const p = placeOf(d.at);
		if (!p) continue;
		if (d.kind === 'prop') {
			// a prop standing on a table (a second POS terminal)
			const m = makeProp(THREE, d.name as PropKey);
			// a prop on a table top; the phone on its tripod stands on the floor
			m.position.set(p.x, d.name === 'tripodPhone' ? 0 : 0.76, p.z);
			m.rotation.y = d.yaw ?? 0;
			m.userData.routine = true;
			routineGroup.add(m);
			staticProps.push(m);
		} else pieceItems.push({ kind: d.kind, name: d.name, x: p.x, z: p.z, yaw: d.yaw ?? p.yaw ?? undefined, level: d.level });
	}
	// NEPA's generator by the door (§2.8, §9.3): standing there all shift, running only while the light is off
	const nepaOk = r.events.includes('nepa') && (sess.shift.city === 'lagos' || sess.shift.city === 'abuja' || sess.shift.city === 'ph');
	if (nepaOk && inM) {
		const door = h.slot('door');
		const gx = door ? door.ax + 0.9 : inM.x - 0.8, gz = door ? door.az - 0.5 : inM.z - 0.6;
		const [cx, cz] = h.clamp(gx, gz);
		pieceItems.push({ kind: 'piece', name: 'gen', x: cx, z: cz, yaw: 0 });
	}
	const bd = (o.V as unknown as { buildDressing?: BuildDressing } | undefined)?.buildDressing;
	if (bd && pieceItems.length) {
		try {
			dress = bd(THREE, `${r.key}:${lvl}`, pieceItems, { tier: o.tier });
			dress.traverse((x) => { x.userData.routine = true; });
			routineGroup.add(dress);
		} catch { dress = null; }
	}
	/** the smoke and the fans of the dressing (pieces' anim parts): shown and turned only while the generator runs */
	const puffs: THREE_NS.Object3D[] = [];
	/** the pieces with moving parts (pieces.ts tickPiece looks at an object's own children) */
	const animated = new Set<THREE_NS.Object3D>();
	dress?.traverse((x) => {
		if (x.userData.anim && x.parent) animated.add(x.parent);
		if (x.userData.anim === 'puff') { puffs.push(x); x.visible = false; }
	});
	if (r.night) h.setNight(true);

	// ------------------------------------------------------------ moving parts (§2.6, §9.3): the venue's named movers, the
	// bank's ticket screen, the care home's call bell. Each is one transform or one material change; under reduced motion
	// they jump (the belt's boxes step, the boat is at the jetty or gone, the bell is on or off)
	const belt = h.scene.getObjectByName('mover:belt');
	const boat = h.scene.getObjectByName('mover:boat');
	const onair = h.scene.getObjectByName('mover:onair');
	const belt0 = belt ? belt.position.x : 0, boat0 = boat ? boat.position.x : 0;
	/** the belt's 8 boxes are 0.857 m apart (venue3d MOVERS: x -3.5 to 2.5) */
	const BELT_GAP = 6 / 7;
	let ticket: { mesh: THREE_NS.Mesh; mat: THREE_NS.MeshBasicMaterial; tex: THREE_NS.CanvasTexture; ctx: CanvasRenderingContext2D; n: number; at: number } | null = null;
	const tMesh = dress?.getObjectByName('ticket') as THREE_NS.Mesh | undefined;
	if (tMesh?.isMesh && typeof document !== 'undefined') {
		// the one new texture the budget allows (§10): 128 × 64, "Now serving A047", redrawn at most once a second
		const c = document.createElement('canvas');
		c.width = 128; c.height = 64;
		const ctx = c.getContext('2d');
		if (ctx) {
			const tex = new THREE.CanvasTexture(c);
			tex.colorSpace = THREE.SRGBColorSpace;
			const mat = (tMesh.material as THREE_NS.MeshBasicMaterial).clone();
			mat.map = tex;
			mat.vertexColors = false;
			mat.color.set('#ffffff');
			tMesh.material = mat;
			ticket = { mesh: tMesh, mat, tex, ctx, n: -1, at: 0 };
		}
	}
	const drawTicket = (n: number) => {
		if (!ticket || ticket.n === n || nowMs() - ticket.at < 1000) return;
		const g = ticket.ctx;
		g.fillStyle = '#0b1f3a'; g.fillRect(0, 0, 128, 64);
		g.fillStyle = '#93c5fd'; g.font = '600 13px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('Now serving', 64, 22);
		g.fillStyle = '#fde047'; g.font = '800 26px system-ui, sans-serif'; g.fillText(`A${String(n % 1000).padStart(3, '0')}`, 64, 52);
		ticket.tex.needsUpdate = true;
		ticket.n = n;
		ticket.at = nowMs();
	};
	let bell: { mesh: THREE_NS.Mesh; mat: THREE_NS.MeshBasicMaterial; k: number; to: number } | null = null;
	const bMesh = dress?.getObjectByName('callBell') as THREE_NS.Mesh | undefined;
	if (bMesh?.isMesh) {
		const mat = (bMesh.material as THREE_NS.MeshBasicMaterial).clone();
		mat.transparent = true;
		mat.opacity = 0.15;
		bMesh.material = mat;
		bell = { mesh: bMesh, mat, k: 0, to: 0 };
	}
	/** the boat: 0 at the jetty, 1 away (the beat says which: sail and cross beats take it out) */
	let boatK = 0, boatTo = 0;
	/** the movers by the time: the belt slides 0.35 m/s; the boat sails out and back over 10 s with the beats */
	function moveParts(dt: number, t: number) {
		let moved = false;
		if (belt && !stopped) {
			const x = o.reduced ? belt0 + (Math.floor(t / 3) % 2) * (BELT_GAP / 2) : belt0 + ((t * 0.35) % BELT_GAP);
			if (x !== belt.position.x) { belt.position.x = x; moved = true; }
		}
		if (boat && !boat.userData.ride) {
			// out with the sailing beats, back for loading: 10 s each way, gone while away (at the jetty or gone when still).
			// a player's cruise sets userData.ride and sails the same boat itself
			const to = stopped ? 0 : boatTo;
			if (boatK !== to) { boatK = o.reduced ? to : boatK + Math.sign(to - boatK) * Math.min(Math.abs(to - boatK), dt / 10); moved = true; }
			const e = boatK * boatK * (3 - 2 * boatK);
			const away = boatK >= 0.999;
			const x = boat0 + (o.reduced ? 0 : e * 8);
			if (boat.visible === away || x !== boat.position.x) { boat.visible = !away; boat.position.x = x; moved = true; }
		}
		if (bell && bell.k !== bell.to) {
			bell.k = o.reduced ? bell.to : bell.k + Math.sign(bell.to - bell.k) * Math.min(Math.abs(bell.to - bell.k), dt);
			bell.mat.opacity = 0.15 + 0.85 * bell.k;
			moved = true;
		}
		return moved;
	}
	/** the beat's say over the parts: ON AIR off in music breaks, the bell lit while a resident waits, the next ticket */
	function partsForBeat(b: Beat, cycle: number) {
		if (onair) onair.visible = !/music|break|song|^ads?$/i.test(b.id);
		if (boat) boatTo = /sail|cross|away|trip/i.test(b.id) ? 1 : 0;
		if (bell) bell.to = /bell/i.test(b.id) ? 1 : 0;
		if (ticket) drawTicket(47 + Math.max(0, cycle));
	}

	// ------------------------------------------------------------ the cast: a pool of one-mesh figures (§2.4)
	const poolN = o.tier === 'high' ? 4 : 3;
	const tierCap = o.tier === 'high' ? 3 : 2;
	const cap = Math.max(0, Math.min(tierCap, o.maxCast));
	const hasCo = !!r.cast.coworker && cap > 0;
	const custCap = Math.max(0, Math.min(r.cast.customers + 1, cap - (hasCo ? 1 : 0)));
	const figs: Fig[] = [];
	let co: Fig | null = null;
	const buildMs: number[] = [];
	let gen = 0;
	const tag = (x: THREE_NS.Object3D) => x.traverse((m) => { m.userData.routine = true; });
	const lookFor = (n: number): Look => normalizeLook(randomLook(seededRnd(hash32(`${tl.seed}:look:${n}`))));
	const slow = r.key === 'london:care';
	async function newFig(look: Partial<Look>): Promise<Actor> {
		const t0 = nowMs();
		const f = await buildFigure(THREE, look, { scale: o.scale, winter: o.winter, coat: o.winter, style: 'toon', castShadow: false, kit: false, lod: 'low', merge: true });
		const a = createActor(THREE, f, o.scale);
		a.still = o.reduced;
		tag(a.root);
		a.root.visible = false;
		o.figs.add(a.root);
		buildMs.push(Math.round((nowMs() - t0) * 100) / 100);
		return a;
	}
	const free = (f: Fig) => { f.eff = -1; f.at = null; f.clip = null; f.leaving = false; f.walking = false; setFigProp(f, null); f.a.stop(); f.a.root.visible = false; };
	// one figure per idle frame
	for (let i = 0; i < poolN + (hasCo ? 1 : 0) && !disposed; i++) {
		await new Promise<void>((res) => idle(() => res()));
		if (disposed) break;
		if (hasCo && i === poolN) {
			const c = r.cast.coworker!;
			const a = await newFig({ ...lookFor(900 + lvl), ...c.look });
			co = { a, eff: -2, at: null, clip: null, leaving: false, walking: false, prop: null, propKey: null, hop: -1, built: nowMs(), rebuilding: false };
		} else {
			const a = await newFig(lookFor(gen++));
			figs.push({ a, eff: -1, at: null, clip: null, leaving: false, walking: false, prop: null, propKey: null, hop: -1, built: nowMs(), rebuilding: false });
		}
	}
	if (disposed) return deadStage();

	// ------------------------------------------------------------ hand props, pooled per view (§2.6)
	const propPool = new Map<PropKey, THREE_NS.Mesh[]>();
	const propsOut = new Set<THREE_NS.Object3D>();
	function takeProp(k: PropKey): THREE_NS.Mesh {
		const list = propPool.get(k) ?? [];
		propPool.set(k, list);
		let m = list.find((x) => !propsOut.has(x));
		if (!m) {
			m = makeProp(THREE, k);
			m.userData.routine = true;
			list.push(m);
		}
		propsOut.add(m);
		m.visible = true;
		return m;
	}
	function giveProp(m: THREE_NS.Object3D | null) {
		if (!m) return;
		m.removeFromParent();
		propsOut.delete(m);
	}
	function setFigProp(f: Fig, k: PropKey | null) {
		if (f.propKey === k) return;
		if (f.prop) { f.a.hold(TWO_HAND.has(f.propKey!) ? 'both' : 'R', null); giveProp(f.prop); }
		f.prop = null;
		f.propKey = k;
		if (k) { f.prop = takeProp(k); f.a.hold(TWO_HAND.has(k) ? 'both' : 'R', f.prop); }
	}
	/** your figure's props now (R, L, both) */
	const myProps: Record<Hand, { k: PropKey; m: THREE_NS.Object3D } | null> = { L: null, R: null, both: null };
	let meRef: Actor | null = null;
	function setMyProps(want: { R?: PropKey; L?: PropKey } | undefined) {
		const me = o.me();
		if (me !== meRef) {
			// a new figure (work clothes): its props are re-hung
			for (const s of ['L', 'R', 'both'] as const) { giveProp(myProps[s]?.m ?? null); myProps[s] = null; }
			meRef = me;
		}
		if (!me) return;
		const R = want?.R ?? null, L = want?.L ?? null;
		const two = R && TWO_HAND.has(R) ? R : L && TWO_HAND.has(L) ? L : null;
		const next: Record<Hand, PropKey | null> = { both: two, R: R && R !== two ? R : null, L: L && L !== two ? L : null };
		for (const s of ['both', 'R', 'L'] as const) {
			if ((myProps[s]?.k ?? null) === next[s]) continue;
			if (myProps[s]) { me.hold(s, null); giveProp(myProps[s]!.m); myProps[s] = null; }
			const k = next[s];
			if (k) { const m = takeProp(k); me.hold(s, m); myProps[s] = { k, m }; }
		}
	}

	// ------------------------------------------------------------ the effective schedule (holds: §2.18)
	const holds: Hold[] = [];
	let effs: Eff[] = [];
	function recompute() {
		const base: Eff[] = tl.visits.map((v, i) => ({ id: i, cycle: v.cycle, arrive: v.arrive, leave: v.leave, arrive0: v.arrive, leave0: v.leave, delayed: false, held: false, ...(v.regular ? { regular: v.regular } : {}) }));
		let k = 0;
		for (const H of holds) {
			const end = H.end === null ? Infinity : H.end + SERVE_S;
			const serving = base.find((e) => e.arrive <= H.at && H.at < e.leave && !e.held);
			if (H.npc) {
				// a regular dealt into the task walks to the counter; the waiting customer steps back (§2.18)
				const ps: Eff = { id: 10_000 + k++, cycle: -1, arrive: H.at, leave: end, arrive0: H.at, leave0: end, delayed: true, held: true, npc: H.npc };
				if (serving) { serving.arrive = end; serving.delayed = true; }
				base.push(ps);
			} else {
				const target = serving ?? base.filter((e) => e.arrive > H.at && !e.held).sort((a, b) => a.arrive - b.arrive)[0];
				if (target) {
					target.arrive = Math.min(target.arrive, H.at);
					target.leave = end;
					target.delayed = true;
					target.held = true;
				}
			}
		}
		base.sort((a, b) => a.arrive - b.arrive || a.id - b.id);
		// the queue behind a hold waits, then is served briefly until it is back on the timeline
		let freeAt = -Infinity;
		for (const e of base) {
			if (e.arrive < freeAt) {
				const late = freeAt - e.arrive;
				e.arrive = freeAt;
				if (!e.held) e.leave = e.arrive + Math.max(MIN_SERVE_S, e.leave0 - e.arrive0 - late);
				e.delayed = true;
			}
			freeAt = Math.max(freeAt, e.leave);
		}
		effs = base;
	}
	recompute();
	const activeHold = () => (holds.length && (holds[holds.length - 1].end === null || tNow() < holds[holds.length - 1].end! + SERVE_S) ? holds[holds.length - 1] : null);

	/** where a visit's person is wanted at t (null: not on stage) */
	const want: Want = { st: '', clip: 'idle', since: 0 };
	function desire(e: Eff, t: number, queueCap: number): Want | null {
		if (t >= e.leave || stopped) return null;
		if (t >= e.arrive) {
			if (e.held || e.delayed) { want.st = 'front'; want.clip = 'idle'; want.since = e.arrive; want.hold = undefined; return want; }
			// on the timeline: the cycle's latest beat with `them`
			let best: Entry | null = null;
			for (let i = entryIdx; i >= 0; i--) {
				const en = tl.entries[i];
				if (en.cycle !== e.cycle) { if (en.cycle < e.cycle && en.cycle >= 0) break; continue; }
				if (en.t0 <= t && en.beat.them && en.beat.who !== 'coworker') { best = en; break; }
			}
			if (best) { want.st = best.beat.them!.at; want.clip = best.beat.them!.clip; want.since = best.t0; want.hold = best.beat.them!.hold; return want; }
			want.st = 'front'; want.clip = 'idle'; want.since = e.arrive; want.hold = undefined;
			return want;
		}
		// waiting: their place in the queue (q1 first), or walking in from `in` just in time when there is no queue
		let rank = 0;
		for (const x of effs) if (x !== e && x.arrive > t && (x.arrive < e.arrive || (x.arrive === e.arrive && x.id < e.id))) rank++;
		if (rank < queueCap) { want.st = qMarks[rank]; want.clip = 'idle'; want.since = t; want.hold = undefined; return want; }
		if (rank === 0 && frontM && inM) {
			const walkS = Math.min(CUST_MAX_MS / 1000, lenOf(inM, pathOf('in', 'front')) / (slow ? SLOW_SPEED : CUST_SPEED));
			if (t >= e.arrive - walkS) { want.st = 'front'; want.clip = 'idle'; want.since = e.arrive - walkS; want.hold = undefined; return want; }
		}
		return null;
	}

	// ------------------------------------------------------------ driving a figure to a station
	function seatY(m: Mark, clip: SimClip): number {
		const pose = CLIPS[clip].pose;
		if (pose === 'seat' || pose === 'astride' || pose === 'lie') return m.seat ?? 0;
		return m.floor ?? 0;
	}
	function placeAt(a: Actor, st: string, clip: SimClip, m: Mark, ms: number, faceTo?: Mark | null) {
		const pose = CLIPS[clip].pose;
		const seated = (pose === 'seat' || pose === 'astride' || pose === 'lie') && m.seat !== undefined;
		const x = seated && m.sx !== undefined ? m.sx : m.x, z = seated && m.sz !== undefined ? m.sz : m.z;
		const yaw = m.yaw ?? (faceTo ? Math.atan2(faceTo.x - x, faceTo.z - z) : a.yaw);
		a.place(clip, x, z, yaw, { y: seatY(m, clip), ms, once: !CLIPS[clip].loop, then: 'idle' });
		if (o.reduced) still(a, clip);
	}
	/** the comic strip (§8.2): the clip's key pose at 40 %, held */
	function still(a: Actor, clip: SimClip) {
		const ch = a.figure.character;
		if (!ch) return;
		ch.update(0.3);
		ch.update(CLIPS[clip].seconds * 0.4);
		ch.setRate(0);
	}
	function walkTo(f: Fig, st: string, then: SimClip, speed: number, maxMs: number) {
		const m = marks.get(st);
		if (!m) return;
		const from = f.at && marks.has(f.at) ? f.at : null;
		const pts = from ? pathOf(from, st) : route({ x: f.a.root.position.x, z: f.a.root.position.z, yaw: null }, m);
		f.at = st;
		f.clip = then;
		if (o.reduced) { placeAt(f.a, st, then, m, 0, frontM); return; }
		f.walking = true;
		void f.a.walk(pts, { speed, maxMs, then: 'idle' }).then((ok) => {
			f.walking = false;
			if (!ok || disposed || f.at !== st) return;
			if (f.leaving) { free(f); o.invalidate(); return; }
			placeAt(f.a, st, f.clip ?? then, m, 250, st === 'front' ? marks.get(mainSt) : frontM);
			o.invalidate();
		});
	}
	function drive(f: Fig, w: Want, first: boolean) {
		const m = marks.get(w.st);
		if (!m) return;
		if (w.st === 'in') {
			// walking out (a leave beat): vanish at the way in
			if (f.at !== 'in' && !f.leaving) { f.leaving = true; if (first || o.reduced) { free(f); return; } walkTo(f, 'in', 'idle', slow ? SLOW_SPEED : CUST_SPEED, CUST_MAX_MS); }
			return;
		}
		if (f.at !== w.st) {
			setFigProp(f, null);
			if (first || !f.a.root.visible || o.reduced) {
				// reopening the view, or the comic strip: people are already at their marks
				const appear = !f.a.root.visible && !first && !o.reduced && inM;
				f.a.root.visible = true;
				if (appear) {
					f.a.set(inM!.x, inM!.z, inM!.yaw ?? PI);
					f.at = 'in';
					if (o.winter && !o.reduced) {
						// winter: a second's shiver at the door first (§2.4)
						const st = w.st, clip = w.clip;
						f.a.play('shiver');
						f.at = 'in~';
						f.clip = clip;
						setTimeout(() => { if (!disposed && f.at === 'in~') walkTo(f, st, clip, slow ? SLOW_SPEED : CUST_SPEED, CUST_MAX_MS); }, 1000);
						return;
					}
					walkTo(f, w.st, w.clip, slow ? SLOW_SPEED : CUST_SPEED, CUST_MAX_MS);
				} else {
					f.at = w.st;
					f.clip = w.clip;
					placeAt(f.a, w.st, w.clip, m, 0, w.st === 'front' ? marks.get(mainSt) : frontM);
				}
			} else walkTo(f, w.st, w.clip, slow ? SLOW_SPEED : CUST_SPEED, CUST_MAX_MS);
			return;
		}
		if (!f.walking && f.clip !== w.clip) {
			f.clip = w.clip;
			placeAt(f.a, w.st, w.clip, m, 200, w.st === 'front' ? marks.get(mainSt) : frontM);
		}
		if (!f.walking) setFigProp(f, w.hold?.R ?? null);
	}

	// ------------------------------------------------------------ the reconcile: who is where, now
	let entryIdx = 0;
	let firstPass = true;
	const seenIds = new Set<number>();
	let lastRec = 0;
	/** a task moment's event, played at once (§2.8): it replaces the seeded one of the same kind */
	let momentEv: { key: EventKey; t0: number; t1: number } | null = null;
	const evNow = () => {
		if (stopped) return null;
		const t = tNow();
		if (momentEv && t >= momentEv.t0 && t < momentEv.t1) return momentEv;
		const e = eventAt(tl, t);
		return e && e.key !== playedEvent ? e : null;
	};
	function reconcile() {
		const t = tNow();
		const ev = evNow();
		const queueCap = Math.max(0, Math.min(qMarks.length, custCap - 1 + (ev?.key === 'rush' ? 1 : 0)));
		let onStage = 0;
		for (const f of figs) if (f.a.root.visible || f.walking) onStage++;
		let room = custCap - onStage;
		const seen = seenIds;
		seen.clear();
		// the people already out there first (keep their figures), then newcomers in queue order
		for (const f of figs) {
			if (f.eff < 0 || f.leaving) continue;
			const e = effs.find((x) => x.id === f.eff);
			const w = e ? desire(e, t, queueCap) : null;
			seen.add(f.eff);
			if (!w) {
				// gone: walk out (a figure still standing), or vanish when the view just opened
				if (f.a.root.visible && !firstPass && !o.reduced && f.at !== 'in') { f.leaving = true; setFigProp(f, null); walkTo(f, 'in', 'idle', slow ? SLOW_SPEED : CUST_SPEED, CUST_MAX_MS); }
				else free(f);
				continue;
			}
			if (e?.npc) continue;
			drive(f, w, firstPass);
		}
		for (const e of effs) {
			// (a customer pushed back behind a hold still queues: its timeline arrival counts)
			if (seen.has(e.id) || e.leave <= t - 1 || Math.min(e.arrive, e.arrive0) > t + 30) continue;
			const w = desire(e, t, queueCap);
			if (!w) continue;
			const npcKey = e.npc ?? (e.regular && o.npc(e.regular) ? e.regular : null);
			if (npcKey) { driveNpc(e, npcKey, w); continue; }
			if (room <= 0) continue;
			const f = figs.find((x) => x.eff === -1 && !x.rebuilding && !x.a.root.visible);
			if (!f) continue;
			f.eff = e.id;
			f.leaving = false;
			room--;
			drive(f, w, firstPass);
		}
		// regulars whose visit is over walk back to their place
		for (const [key, n] of npcFigs) {
			const e = effs.find((x) => x.id === n.eff);
			if (!e || t >= e.leave) {
				if (!n.walking && n.npcHome && Math.hypot(n.a.root.position.x - n.npcHome.x, n.a.root.position.z - n.npcHome.z) > 0.05) {
					n.walking = true;
					const home = n.npcHome;
					void n.a.walk(route({ x: n.a.root.position.x, z: n.a.root.position.z, yaw: null }, { x: home.x, z: home.z, yaw: home.yaw }), { speed: CUST_SPEED, maxMs: CUST_MAX_MS, then: 'talk' }).then(() => { n.walking = false; n.a.face(home.yaw, 250); });
				}
				npcFigs.delete(key);
			}
		}
		// the co-worker: their beat (who: coworker) or their own station
		if (co) {
			const en = tl.entries[entryIdx];
			const c = r.cast.coworker!;
			const w: Want = en && en.beat.who === 'coworker' && en.beat.them ? { st: en.beat.them.at, clip: en.beat.them.clip, since: en.t0, hold: en.beat.them.hold } : { st: c.at, clip: c.clip, since: 0 };
			if (!stopped) drive(co, w, firstPass);
		}
		firstPass = false;
		lastRec = nowMs();
	}
	/** a regular's own actor (the stage's NPC) walks up to be served */
	const npcFigs = new Map<string, Fig>();
	function driveNpc(e: Eff, key: string, w: Want) {
		const a = o.npc(key);
		if (!a) return;
		let n = npcFigs.get(key);
		if (!n) {
			n = { a, eff: e.id, at: null, clip: null, leaving: false, walking: false, prop: null, propKey: null, hop: -1, built: 0, rebuilding: false, npcHome: { x: a.root.position.x, z: a.root.position.z, yaw: a.yaw } };
			npcFigs.set(key, n);
		}
		n.eff = e.id;
		if (w.st === 'in') return;
		const m = marks.get(w.st);
		if (!m) return;
		if (n.at !== w.st && !n.walking) {
			n.at = w.st;
			if (o.reduced || firstPass) { placeAt(a, w.st, w.clip, m, 0, marks.get(mainSt)); return; }
			n.walking = true;
			void a.walk(route({ x: a.root.position.x, z: a.root.position.z, yaw: null }, m), { speed: CUST_SPEED, maxMs: CUST_MAX_MS }).then(() => { n!.walking = false; if (!disposed) placeAt(a, w.st, 'idle', m, 250, marks.get(mainSt)); o.invalidate(); });
		}
	}

	// ------------------------------------------------------------ your figure
	let away = 0;
	let myKey = '';
	let myWalk = false;
	/** the beat your figure plays now: a task's host beat while held, the serve after a release, else the timeline's */
	function myBeat(t: number): { b: Beat; serving: boolean } {
		const H = activeHold();
		if (H) return { b: H.host, serving: H.end !== null };
		return { b: entryAt(tl, t).beat, serving: false };
	}
	function driveMe(force = false) {
		const me = o.me();
		if (!me || stopped) return;
		if (away && nowMs() < away) return;
		if (away) { away = 0; force = true; const H = holds.find((x) => x.kind === 'away' && x.end === null); if (H) endHold(H, 'gone'); }
		const t = tNow();
		const { b } = myBeat(t);
		const m = marks.get(b.at);
		if (!m) return;
		const key = `${b.id}|${b.at}|${b.clip}|${me.figure.root.uuid}`;
		if (key === myKey && !force) return;
		const newBeat = !myKey.startsWith(`${b.id}|`);
		const firstLook = !myKey;
		myKey = key;
		if (newBeat || force) o.onBeat?.(b, !!activeHold());
		setMyProps(b.hold);
		const face = b.needsFront || activeHold() ? frontM : null;
		// a beat at the station 'gone' (a driver out on a run, §2.15): you walk out of the frame and your post stays empty
		const gone = b.at === 'gone';
		if (!gone) showMe(me, true);
		const far = Math.hypot(me.root.position.x - m.x, me.root.position.z - m.z) > 0.08;
		// (opening the view while you are out on a run: the post is simply empty, no walk out)
		if (far && !o.reduced && me.root.visible && !(gone && firstLook)) {
			myWalk = true;
			const k = key;
			// from a station you stand at, the path worked out at view open (§2.5: nothing searches paths on the frame path)
			const at = meAt ? marks.get(meAt) : undefined;
			const pts = at && Math.hypot(me.root.position.x - at.x, me.root.position.z - at.z) < 0.3 ? pathOf(meAt!, b.at) : route({ x: me.root.position.x, z: me.root.position.z, yaw: null }, m);
			meAt = b.at;
			void me.walk(pts, { speed: ME_SPEED, maxMs: ME_MAX_MS }).then(() => {
				myWalk = false;
				if (disposed || myKey !== k) return;
				placeAt(me, b.at, b.clip, m, 250, face);
				if (gone) showMe(me, false);
				o.invalidate();
			});
		} else {
			meAt = b.at;
			placeAt(me, b.at, b.clip, m, o.reduced ? 0 : 250, face);
			if (gone) showMe(me, false);
		}
	}
	/** the station your figure stands at (its walks from there use the cached paths) */
	let meAt: string | null = null;
	/** your figure out of the frame (and its ring and shadow: the stage reads userData.gone) or back */
	function showMe(me: Actor, on: boolean) {
		if (me.root.visible === on && !!me.root.userData.gone === !on) return;
		me.root.visible = on;
		me.root.userData.gone = !on;
		o.invalidate();
	}

	// ------------------------------------------------------------ bubbles (§2.7)
	const bub = { who: null as Speaker | null, a: null as Actor | null, text: '', until: 0, w: 0, h: 0, held: false };
	let lastBubbleAt = -Infinity;
	const pt: [number, number] = [0, 0];
	function speakerActor(s: Speaker): Actor | null {
		if (s === 'you') return o.me();
		if (s === 'coworker') return co?.a.root.visible ? co.a : null;
		// them: whoever is at `front` (or the served person's station)
		const t = tNow();
		const e = effs.find((x) => x.arrive <= t && t < x.leave);
		if (!e) return null;
		if (e.npc) return o.npc(e.npc);
		const f = figs.find((x) => x.eff === e.id && x.a.root.visible);
		return f?.a ?? null;
	}
	function say(s: Speaker, text: string, ms: number, held = false) {
		const a = speakerActor(s);
		if (!a || !o.bubble || !text) return;
		bub.who = s; bub.a = a; bub.text = text; bub.held = held;
		bub.until = held ? Infinity : nowMs() + ms * (o.reduced ? 1.5 : 1);
		o.bubble.textContent = text;
		o.bubble.dataset.who = s;
		bub.w = o.bubble.offsetWidth; bub.h = o.bubble.offsetHeight;
		o.bubble.style.visibility = 'visible';
		lastBubbleAt = nowMs();
		placeBubble();
	}
	function hush() {
		bub.who = null; bub.a = null; bub.held = false; bub.until = 0;
		if (o.bubble) o.bubble.style.visibility = 'hidden';
	}
	function placeBubble() {
		if (!bub.a || !o.bubble) return;
		const a = bub.a;
		if (!a.root.visible) { hush(); return; }
		const top = a.pose === 'lie' ? 0.9 : a.pose === 'seat' || a.pose === 'kneel' ? a.height * 0.85 : a.height + 0.12;
		o.project(a.root.position.x, top, a.root.position.z, pt);
		const [bt, bb, bw] = o.band();
		const w = bub.w || 120, hh = bub.h || 40;
		const sx = pt[0];
		let x = Math.max(8 + w / 2, Math.min(bw - 8 - w / 2, sx));
		let y = Math.max(bt + hh + 4, Math.min(bb - 4, pt[1] - 6));
		// someone else's bubble never sits on your figure: it slides to their side of you, else above your head
		const me = o.me();
		if (me && a !== me) {
			o.project(me.root.position.x, me.pose === 'seat' ? me.height * 0.85 : me.height + 0.05, me.root.position.z, pt);
			const hx = pt[0], hy = pt[1];
			o.project(me.root.position.x, 0, me.root.position.z, pt);
			const fy = pt[1], half = Math.max(14, (fy - hy) * 0.3);
			const hits = (cx: number, cy: number) => cx - w / 2 < hx + half && cx + w / 2 > hx - half && cy - hh < fy && cy > hy;
			if (hits(x, y)) {
				const side = sx >= hx ? Math.max(8 + w / 2, Math.min(bw - 8 - w / 2, hx + half + 6 + w / 2)) : Math.max(8 + w / 2, Math.min(bw - 8 - w / 2, hx - half - 6 - w / 2));
				if (!hits(side, y)) x = side;
				else y = Math.max(bt + hh + 4, hy - 6);
			}
		}
		o.bubble.style.transform = `translate(${Math.round(x - w / 2)}px, ${Math.round(y - hh)}px)`;
	}
	const pickLine = (id: string, s: Speaker, salt: string): string | null => {
		const pool = o.lines[id]?.[s];
		if (!pool?.length) return null;
		return pool[hash32(`${tl.seed}:${salt}`) % pool.length];
	};
	const bubbleMs = (text: string) => Math.min(4000, 2500 + text.length * 30);

	// ------------------------------------------------------------ world events (§2.8)
	let evKey: EventKey | null = null;
	let evStart = 0;
	let power = 1, powerTo = 1, powerFrom = 1, powerT = 1;
	const setPower = (k: number) => { (h as unknown as { setPower?: (k: number) => void }).setPower?.(k); };
	function powerTween(to: number) {
		powerFrom = power; powerTo = to; powerT = o.reduced ? 1 : 0;
		if (o.reduced) { power = to; setPower(to); }
	}
	let genOn = false;
	function onEvent(ev: EventKey | null) {
		const was = evKey;
		evKey = ev;
		evStart = nowMs();
		o.onEvent?.(ev);
		if (ev && EVENT_SR[ev]) o.say?.(EVENT_SR[ev]!.start, 'event');
		else if (!ev && was && EVENT_SR[was]?.end) o.say?.(EVENT_SR[was]!.end!, 'event');
		if (was === 'nepa' && ev !== 'nepa') {
			powerTween(1);
			genOn = false;
			if (dress) setRunning(dress, false);
			for (const p of puffs) p.visible = false;
			sayEvent('@nepaBack', `nb:${tl.seed}`, 0);
		}
		if (ev === 'nepa') {
			powerTween(0.3);
			sayEvent('@nepa', `n:${tl.seed}`, 1200);
		}
		if (ev === 'rush') {
			sayEvent('@rush', `r:${tl.seed}`, 4000);
		}
	}
	let playedEvent: EventKey | null = null;
	/** an event's bubble: the served customer's line when someone is served, else yours (or the co-worker's) */
	function sayEvent(id: string, salt: string, delay: number) {
		setTimeout(() => {
			if (disposed || stopped) return;
			for (const who of ['them', 'you', 'coworker'] as Speaker[]) {
				const line = pickLine(id, who, salt);
				if (line && speakerActor(who)) { say(who, line, 3000); return; }
			}
		}, o.reduced ? 0 : delay);
	}

	// ------------------------------------------------------------ holds (the hook)
	function startHold(kind: Hold['kind'], o2: { npc?: string; name?: string; kindTask?: TaskKind } = {}) {
		const t = tNow();
		const cur = tl.entries[entryIdx]?.beat ?? null;
		const host = o2.kindTask ? hostFor(r, o2.kindTask, cur) : cur?.needsFront ? cur : r.hold;
		const H: Hold = { at: t, end: null, outcome: null, kind, host, ...(o2.npc ? { npc: o2.npc } : {}), ...(o2.name ? { name: o2.name } : {}) };
		holds.push(H);
		recompute();
		reconcile();
		driveMe(true);
		// the customer waits with "…"
		const dots = pickLine('@hold', 'them', `h:${holds.length}`) ?? '…';
		setTimeout(() => { if (!disposed && H.end === null) say('them', dots, 0, true); }, o.reduced ? 0 : 900);
		o.invalidate();
		return H;
	}
	function endHold(H: Hold, outcome: 'good' | 'ok' | 'gone') {
		if (H.end !== null) return;
		H.end = tNow();
		H.outcome = outcome;
		recompute();
		if (bub.held) hush();
		// good: a thank-you and a 0.2 m hop; ok: a thank-you; gone: your normal serve beat (§2.18)
		const line = outcome === 'gone' ? null : pickLine(outcome === 'good' ? '@good' : '@ok', 'them', `${outcome}:${holds.length}`);
		if (line) say('them', line, 2800);
		if (outcome === 'good' && !o.reduced) {
			const t = tNow();
			const e = effs.find((x) => x.held && x.arrive <= t && t < x.leave);
			const f = e ? figs.find((x) => x.eff === e.id) ?? (e.npc ? npcFigs.get(e.npc) : undefined) : undefined;
			if (f) f.hop = 0;
		}
		driveMe(true);
		reconcile();
		o.invalidate();
	}
	const hook: RoutineHook = {
		hold() {
			if (stopped) return;
			const H = activeHold();
			if (H && H.end === null) return;
			startHold('task');
		},
		open(view) {
			if (stopped) return;
			// a regular dealt into the task walks up if they are here; at most 2 regular visits a shift (§2.4): the timeline's
			// one and one task's
			const npcKey = view.who?.npc && o.npc(view.who.npc) && !holds.some((x) => x.npc) ? view.who.npc : undefined;
			const name = (view.who as { name?: string } | undefined)?.name;
			let H = activeHold();
			if (H && H.end === null && H.kind === 'task') {
				H.host = hostFor(r, view.kind, tl.entries[entryIdx]?.beat ?? null);
				if (name) H.name = name;
				if (npcKey && !H.npc) { H.npc = npcKey; recompute(); reconcile(); }
				driveMe(true);
			} else H = startHold('task', { npc: npcKey, name, kindTask: view.kind });
			// a moment that names an event plays it now, once a shift (§2.8)
			if (view.event && !playedEvent && r.events.includes(view.event) && (view.event !== 'nepa' || nepaOk)) {
				playedEvent = view.event;
				const t = tNow();
				momentEv = { key: view.event, t0: t, t1: Math.min(tl.len - 30, t + 60) };
			}
		},
		release(outcome) {
			const H = [...holds].reverse().find((x) => x.kind === 'task' && x.end === null);
			if (H) endHold(H, outcome);
		},
		now() {
			if (stopped) return '';
			const t = tNow();
			const H = activeHold();
			// held: "Serving Mama Nkechi" (§7.2); the host beat's own label when no name came with the task
			if (H) return H.name ? (nowWith(H.host.now, H.name) !== H.host.now ? nowWith(H.host.now, H.name) : nowWith(r.hold.now, H.name)) : H.host.now;
			return tl.now?.(t) ?? entryAt(tl, t).beat.now;
		}
	};

	// ------------------------------------------------------------ the frame
	let lastIdx = -1;
	let lastEv: EventKey | null = null;
	function update(dt: number): boolean {
		if (disposed) return false;
		let moved = false;
		const t = tNow();
		const idx = stopped ? entryIdx : entryIndex(tl, t);
		const ev = evNow()?.key ?? null;
		if (ev !== lastEv) { lastEv = ev; onEvent(ev); }
		if (idx !== lastIdx) {
			entryIdx = idx;
			lastIdx = idx;
			driveMe();
			reconcile();
			const en = tl.entries[idx];
			if (en) partsForBeat(en.beat, en.cycle);
			// the card's live region: the beat's sentence (U's queue keeps one a 30 s, on a change), the close always
			if (en?.beat.sr && !stopped) o.say?.(en.beat.sr, en.cycle === -2 ? 'close' : 'beat', en.beat.id);
			if (en?.bubble && nowMs() - lastBubbleAt > 6000 && !activeHold()) {
				const b = en.bubble;
				setTimeout(() => { if (!disposed && entryIdx === idx) say(b.who, b.line, bubbleMs(b.line)); }, o.reduced ? 0 : 500);
			}
			moved = true;
		} else if (nowMs() - lastRec > 250) {
			reconcile();
			driveMe();
		}
		// NEPA's lights: down to 30 % over 1 s; after 4 s the generator, 80 %; back to full when light returns
		if (evKey === 'nepa' && !genOn && nowMs() - evStart > 4000) {
			genOn = true;
			powerTween(0.8);
			if (!o.reduced) { if (dress) setRunning(dress, true); for (const p of puffs) p.visible = true; }
		}
		if (powerT < 1) {
			powerT = Math.min(1, powerT + dt);
			power = powerFrom + (powerTo - powerFrom) * powerT;
			setPower(power);
			moved = true;
		}
		if (genOn && !o.reduced) { if (dress) tickPiece(dress, nowMs() / 1000); for (const a of animated) tickPiece(a, nowMs() / 1000); }
		if (moveParts(dt, t)) moved = true;
		for (const f of figs) {
			if (!f.a.root.visible) continue;
			if (f.a.update(dt)) moved = true;
			if (f.hop >= 0) {
				f.hop += dt / 0.3;
				f.a.root.position.y = f.hop >= 1 ? 0 : Math.sin(Math.min(1, f.hop) * PI) * 0.2;
				if (f.hop >= 1) f.hop = -1;
				moved = true;
			}
		}
		if (co?.a.root.visible && co.a.update(dt)) moved = true;
		for (const n of npcFigs.values()) if (n.hop >= 0) {
			n.hop += dt / 0.3;
			n.a.root.position.y = n.hop >= 1 ? 0 : Math.sin(Math.min(1, n.hop) * PI) * 0.2;
			if (n.hop >= 1) n.hop = -1;
			moved = true;
		}
		if (bub.who && nowMs() > bub.until) hush();
		maybeRebuild();
		return moved;
	}
	/** at most once every 15 s one hidden pool figure gets a new seeded look; the old one goes in the same step (§2.4) */
	let lastRebuild = nowMs();
	function maybeRebuild() {
		if (nowMs() - lastRebuild < REBUILD_MS || o.reduced) return;
		const f = figs.find((x) => x.eff === -1 && !x.a.root.visible && !x.rebuilding && nowMs() - x.built > REBUILD_MS);
		if (!f) return;
		lastRebuild = nowMs();
		f.rebuilding = true;
		idle(async () => {
			if (disposed) return;
			const a = await newFig(lookFor(gen++));
			if (disposed) { a.dispose(); return; }
			const old = f.a;
			f.a = a;
			f.built = nowMs();
			f.rebuilding = false;
			old.dispose();
		});
	}

	function box(names: string[]) {
		let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
		for (const n of names) {
			const m = marks.get(n);
			if (!m) continue;
			x0 = Math.min(x0, m.x); x1 = Math.max(x1, m.x); z0 = Math.min(z0, m.z); z1 = Math.max(z1, m.z);
		}
		if (!Number.isFinite(x0)) return null;
		return { x0: x0 - 0.6, z0: z0 - 0.6, x1: x1 + 0.6, z1: z1 + 0.6 };
	}
	const zoneBox = box([...r.zone, 'front']);
	// the ferry's boat sails in the routine's sail beats: its berth is part of the work zone (the camera keeps it in frame)
	if (zoneBox && boat) {
		zoneBox.x0 = Math.min(zoneBox.x0, boat.position.x - 2.2); zoneBox.x1 = Math.max(zoneBox.x1, boat.position.x + 2.2);
		zoneBox.z0 = Math.min(zoneBox.z0, boat.position.z - 0.9); zoneBox.z1 = Math.max(zoneBox.z1, boat.position.z + 0.9);
	}
	const allBox = box([...marks.keys()].filter((k) => k !== 'in'));

	function deadStage(): RoutineStage {
		return { hook: { hold() {}, open() {}, release() {}, now: () => '' }, update: () => false, busy: () => false, away() {}, back() {}, stop() {}, zone: () => null, all: () => null, post: () => null, front: () => null, spots: () => [], figures: () => 0, each() {}, placeBubble() {}, bubble() {}, stats: () => ({ calls: 0, tris: 0, cast: 0, props: 0, dressing: false, built: 0, buildMs: [], pathMs: 0, beat: '', t: 0, held: false, event: null, visible: [] }), dispose() {} };
	}

	// the first look: everyone already at their marks for the beat the timeline is on (§2.1)
	entryIdx = entryIndex(tl, tNow());
	reconcile();
	driveMe(true);
	o.invalidate();

	return {
		hook,
		update,
		busy: () => myWalk || figs.some((f) => f.walking || f.hop >= 0) || !!co?.walking || powerT < 1 || [...npcFigs.values()].some((n) => n.walking || n.hop >= 0),
		away(ms) {
			if (stopped) return;
			away = nowMs() + ms;
			const me0 = o.me();
			if (me0) showMe(me0, true);
			myKey = '';
			setMyProps(undefined);
			// the customer at the counter waits for you (§2.13): nobody leaves unserved
			const t = tNow();
			if (!holds.some((x) => x.end === null) && effs.some((e) => e.arrive <= t && t < e.leave)) startHold('away');
		},
		back() { if (away) away = 1; },
		stop() {
			if (stopped) return;
			stopped = true;
			hush();
			o.onEvent?.(null);
			for (const H of holds) if (H.end === null) { H.end = tNow(); H.outcome = 'gone'; }
			// people finish their walk out; nobody new comes; you stand idle where you are
			for (const f of figs) if (f.a.root.visible && !f.leaving) { f.leaving = true; setFigProp(f, null); if (o.reduced) free(f); else walkTo(f, 'in', 'idle', CUST_SPEED, CUST_MAX_MS); }
			if (co?.a.root.visible) { co.leaving = true; setFigProp(co, null); }
			setMyProps(undefined);
			const me = o.me();
			if (me) showMe(me, true);
			if (me && !me.busy()) me.play(me.figure.character?.rest ?? 'idle', { y: 0 });
			powerTween(1);
			o.invalidate();
		},
		zone: () => zoneBox,
		all: () => allBox,
		post: () => { const m = marks.get(mainSt); return m ? { x: m.x, z: m.z, yaw: m.yaw } : null; },
		front: () => (frontM ? { x: frontM.x, z: frontM.z } : null),
		spots: () => r.zone.filter((k) => k !== 'front' && marks.has(k)).map((k) => { const m = marks.get(k)!; return { x: m.seat !== undefined && m.sx !== undefined ? m.sx : m.x, z: m.seat !== undefined && m.sz !== undefined ? m.sz : m.z, ...(m.seat !== undefined ? { seat: m.seat } : {}) }; }),
		figures: () => figs.filter((f) => f.a.root.visible).length + (co?.a.root.visible ? 1 : 0),
		each(fn) {
			for (const f of figs) if (f.a.root.visible) fn(f.a);
			if (co?.a.root.visible) fn(co.a);
		},
		placeBubble,
		bubble: (who, text, ms = 3000) => say(who, text, ms),
		stats() {
			let calls = 0, tris = 0;
			const count = (root: THREE_NS.Object3D) => root.traverseVisible((x) => {
				const m = x as THREE_NS.Mesh;
				if (!m.isMesh || !m.userData.routine) return;
				const g = m.geometry;
				calls++;
				tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
			});
			count(routineGroup);
			for (const f of figs) count(f.a.root);
			if (co) count(co.a.root);
			const me = o.me();
			if (me) me.root.traverseVisible((x) => {
				const m = x as THREE_NS.Mesh;
				if (!m.isMesh) return;
				let p: THREE_NS.Object3D | null = m;
				while (p && !p.userData.arm && !p.userData.routine) p = p.parent;
				if (!p) return;
				calls++;
				tris += (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;
			});
			const t = tNow();
			return {
				calls, tris: Math.round(tris), cast: figs.filter((f) => f.a.root.visible).length + (co?.a.root.visible ? 1 : 0), props: propsOut.size, dressing: !!dress, built: figs.length + (co ? 1 : 0), buildMs: [...buildMs], pathMs: Math.round(pathMs * 100) / 100,
				beat: activeHold()?.host.id ?? entryAt(tl, t).beat.id, t: Math.round(t * 10) / 10, held: !!activeHold(), event: evKey,
				visible: [...figs, ...(co ? [co] : [])].filter((f) => f.a.root.visible).map((f) => ({ x: +f.a.root.position.x.toFixed(2), z: +f.a.root.position.z.toFixed(2), at: f.at, clip: f.a.clip, eff: f.eff })),
				queue: effs.filter((e) => e.leave > t - 2 && e.arrive < t + 40).map((e) => ({ id: e.id, arrive: +e.arrive.toFixed(1), leave: +e.leave.toFixed(1), held: e.held, delayed: e.delayed, fig: figs.findIndex((f) => f.eff === e.id) })),
				bubble: bub.who ? { who: bub.who, text: bub.text } : null
			};
		},
		dispose() {
			disposed = true;
			hush();
			setMyProps(undefined);
			const me0 = o.me();
			if (me0?.root.userData.gone) { me0.root.visible = true; me0.root.userData.gone = false; }
			if (power !== 1) setPower(1);
			for (const f of figs) { setFigProp(f, null); f.a.dispose(); }
			if (co) { setFigProp(co, null); co.a.dispose(); }
			for (const n of npcFigs.values()) if (n.npcHome) n.a.place('talk', n.npcHome.x, n.npcHome.z, n.npcHome.yaw);
			npcFigs.clear();
			for (const list of propPool.values()) for (const m of list) disposeProp(m);
			propPool.clear();
			for (const m of staticProps) disposeProp(m);
			// the movers stand where they always stood off shift
			if (belt) belt.position.x = belt0;
			if (boat) { boat.position.x = boat0; boat.visible = true; }
			if (onair) onair.visible = true;
			if (ticket) { ticket.tex.dispose(); ticket.mat.dispose(); }
			if (bell) bell.mat.dispose();
			// (the dressing's geometry is venue3d's cache: released, freed with the venue caches)
			if (dress) releasePiece(dress);
			routineGroup.removeFromParent();
		}
	};
}

/** mulberry32 */
function seededRnd(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
