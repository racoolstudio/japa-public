/**
 * An actor: a dressed figure (character.ts buildFigure: the Blender character or the procedural
 * avatar) that walks, turns, sits, lies, kneels, rides and holds things (docs/SIM-SPEC.md §2.1, §4).
 * Shared by VenueStage (interiors) and RoomStage (the living avatar at home).
 *
 *   root      the group the caller adds to its scene: x, z on the floor (y = the floor), turned by yaw
 *   body      inside root: the pose offsets (raised onto a seat, laid flat, lowered to kneel, the bob)
 *   figure    inside body: the character's or avatar's own root, facing +z, feet at y = 0
 *
 * Clips resolve through character.ts (a clip the kit lacks plays its CLIPS fallback); the pose a
 * clip needs (seat, lie, kneel, astride) is applied here with transforms, so the scene reads right
 * with the old kit, the new kit and the procedural avatar alike (§4.2):
 *   sleep, wake missing   the whole figure laid flat on the surface, head towards local -z
 *   pray missing          lowered by 25 % of the height, leaning 15° forward
 *   ride missing          sit, raised to the saddle
 *   procedural avatar     a 6 Hz bob while walking, lowered to sit, flat to sleep, still otherwise
 * A procedural figure built with its arms kept (character.ts keepArms, WORK-SPEC §2.4: your own figure on shift on the
 * low tier) turns them to one of five arm key poses per clip (contract CLIPS[clip].arm: rest, reach, carry, ear, write),
 * eased over 150 ms (a cut under reduced motion); its hand props hang from the arm's hand end. Two-hand props
 * (`hold('both')`, a carton, a tray) sit between the palms: the kit's grip.both point on the Chest bone, the two hand ends
 * of a procedural figure's arms, or in front of the waist on a one-mesh figure.
 * No allocation in update(): every vector it touches is made once here.
 */
import type * as THREE_NS from 'three';
import type { Three } from '../game/toon.ts';
import { CLIPS, KIT_POSE_DEFAULTS, type ArmPose, type SimClip } from '../sim/contract.ts';
import { CLIP_SPEED, kitPose, type Character, type Figure, type KitPose } from '../game/character.ts';

export type Pose = 'stand' | 'seat' | 'lie' | 'kneel' | 'astride';
export type Hand = 'L' | 'R' | 'both';
export type XZ = readonly [number, number];

export interface WalkOpts {
	/** metres a second (default 1.1) */
	speed?: number;
	/** snap to the end after this long (ms); the walk never takes longer */
	maxMs?: number;
	/** the clip to play on arrival (default: the resting clip) */
	then?: SimClip;
}
export interface PlaceOpts {
	/** surface height for the pose: the seat top, the mattress top, the saddle (world metres) */
	y?: number;
	/** tween there over this long (ms); 0 snaps */
	ms?: number;
	/** cross-fade the clip over this long (s) */
	fade?: number;
	/** play the clip once, then `then` */
	once?: boolean;
	then?: SimClip;
}
export interface Actor {
	root: THREE_NS.Group;
	figure: Figure;
	kind: 'kit' | 'avatar';
	/** the figure's standing height, world metres */
	height: number;
	/** the clip asked for last (it may be playing as its fallback) */
	readonly clip: SimClip;
	readonly pose: Pose;
	readonly yaw: number;
	/** walking, tweening or shaking (the caller keeps a 30 fps loop while true) */
	busy(): boolean;
	/** something animates (a clip plays on a kit figure): the caller keeps rendering */
	animates(): boolean;
	/** stand at (x, z) facing yaw, now */
	set(x: number, z: number, yaw?: number): void;
	/** walks along the points (the first may be where it stands); resolves on arrival or when stopped */
	walk(points: readonly XZ[], o?: WalkOpts): Promise<boolean>;
	/** stops a walk where it is (its promise resolves false) */
	stop(): void;
	/** turns to face a yaw (radians: 0 faces +z), over ms */
	face(yaw: number, ms?: number): void;
	/** turns to face a point */
	faceTo(x: number, z: number, ms?: number): void;
	/** plays a clip in its pose at (x, z, yaw): onto a seat, a bed, a saddle, kneeling, standing */
	place(clip: SimClip, x: number, z: number, yaw: number, o?: PlaceOpts): void;
	/** plays a clip where it is, with the pose it needs (a surface height for seats and beds) */
	play(clip: SimClip, o?: PlaceOpts): void;
	/** a prop in a hand, or between both (null takes it away); the caller owns and disposes the prop */
	hold(side: Hand, prop: THREE_NS.Object3D | null): void;
	/** the procedural arms' key pose now (null: no arms to pose) */
	readonly arms: ArmPose | null;
	/** reduced motion: arm poses cut instead of easing (the stage sets it) */
	still: boolean;
	/**
	 * SOUND (owner, 15 Oct): called at each footfall while it walks or runs, here (a walk to a spot, Tap mode) or steered
	 * (walk.ts, Walk mode); the stage sets it on your own figure only
	 */
	onStep: ((run: boolean) => void) | null;
	/** a 0.6 s head shake: a refusal */
	shake(): void;
	/** advances walking, tweens and the clip; returns true when it moved */
	update(dt: number): boolean;
	/** frees the figure (shared kit geometry stays) */
	dispose(): void;
}

const PI = Math.PI;
const TAU = PI * 2;
const wrap = (a: number) => {
	a = (a + PI) % TAU;
	return (a < 0 ? a + TAU : a) - PI;
};
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

/** procedural avatar proportions (avatar.ts: about 1.2 tall at scale 1, hips about half way) */
const AV_HIP = 0.5, AV_LIE_Z = 0.51, AV_LIE_Y = 0.07;
/** where a hand prop sits on the procedural avatar (no bones), as shares of its height */
const AV_HAND: Record<Hand, [number, number, number]> = { L: [0.2, 0.47, 0.08], R: [-0.2, 0.47, 0.08], both: [0, 0.4, 0.16] };
/** a procedural arm: shoulder pivot to the hand's centre (avatar.ts: the hand sphere at -0.27), the grip a little past it */
const ARM_HAND: [number, number, number] = [0, -0.29, 0.02];
/**
 * The arm key poses (WORK-SPEC §2.4) as Euler x, z on the shoulder pivots, per anatomical side (the figure faces +z, so its
 * right arm is the pivot at -x). x < 0 swings the arm forward and up; z turns it in (+ for the right arm, - for the left).
 */
const ARM_POSE: Record<ArmPose, { R: [number, number]; L: [number, number] }> = {
	rest: { R: [0, 0], L: [0, 0] },
	reach: { R: [-1.25, 0.12], L: [-0.35, -0.05] },
	carry: { R: [-0.95, 0.3], L: [-0.95, -0.3] },
	ear: { R: [-2.5, 0.35], L: [-0.2, 0] },
	write: { R: [-1.0, 0.35], L: [-1.3, -0.6] }
};

/**
 * Wraps a built figure as an actor. `scale` is the figure's build scale (1 = about 1.2 tall);
 * pass the same one given to buildFigure.
 */
export function createActor(THREE: Three, figure: Figure, scale = 1): Actor {
	const root = new THREE.Group();
	root.name = 'actor';
	const body = new THREE.Group();
	body.name = 'actor-body';
	root.add(body);
	body.add(figure.root);
	figure.root.position.set(0, 0, 0);
	figure.root.rotation.set(0, 0, 0);
	const ch: Character | null = figure.character;
	const kit = figure.kind === 'kit' && !!ch;
	const H = 1.2 * scale;
	const pose: KitPose = ch?.pose ?? kitPose(null);
	const unit = ch?.unit ?? (1.2 / 1.72) * scale;
	/** the shoes' lift (world): off for the poses measured barefoot from the floor (seat, astride, lie, kneel) */
	const lift = kit ? (ch!.lift ?? 0) * unit : 0;
	const sex = (ch?.look.body ?? 'm') as 'm' | 'f';
	const walkSpeed = CLIP_SPEED.walk[sex] * scale;
	const runSpeed = CLIP_SPEED.run[sex] * scale;
	const rest: SimClip = ch?.rest ?? 'idle';

	let clip: SimClip = rest;
	let curPose: Pose = 'stand';
	let yaw = 0;
	let surface = 0;

	// ------------------------------------------------------------ pose offsets
	/** body offsets for a pose: y, z and the tilt about x */
	const target = { y: 0, z: 0, rx: 0 };
	const offsetsFor = (p: Pose, c: SimClip, s: number) => {
		const real = kit && ch!.has(c);
		target.y = 0; target.z = 0; target.rx = 0;
		switch (p) {
			case 'stand':
				// a raised floor (a stage, an altar step)
				target.y = s;
				break;
			case 'seat':
				target.y = s - (kit ? pose.seat.y * unit + lift : AV_HIP * H);
				break;
			case 'astride':
				// the real ride clip sits on the saddle; its fallback is sit, raised to the saddle (§4.2)
				target.y = s - (kit ? (real ? pose.ride.y : pose.seat.y) * unit + lift : AV_HIP * H);
				break;
			case 'lie':
				if (real) target.y = s - lift;
				else {
					// idle laid flat: rotated -90° about x the feet go to z = 0 and the head to -z;
					// shifted so the pelvis is over the root, the back on the surface
					target.rx = -PI / 2;
					target.z = kit ? pose.lie.feet * unit : AV_LIE_Z * H;
					target.y = s + (kit ? pose.lie.y * unit * 0.6 : AV_LIE_Y * H);
				}
				break;
			case 'kneel':
				target.y = s - (real ? lift : 0);
				if (!real) { target.y = s - 0.25 * H; target.rx = 0.26; }
				break;
		}
		return target;
	};
	const applyBody = (y: number, z: number, rx: number) => {
		body.position.set(0, y, z);
		body.rotation.set(rx, 0, 0);
	};

	// ------------------------------------------------------------ tweens and walks
	interface Tw { x0: number; z0: number; y0: number; b0: [number, number, number]; x1: number; z1: number; b1: [number, number, number]; yaw0: number; yaw1: number; t: number; dur: number }
	const tw: Tw = { x0: 0, z0: 0, y0: 0, b0: [0, 0, 0], x1: 0, z1: 0, b1: [0, 0, 0], yaw0: 0, yaw1: 0, t: 0, dur: 0 };
	let tweening = false;
	let turn: { from: number; to: number; t: number; dur: number } | null = null;

	interface Walk { pts: XZ[]; seg: number; along: number; speed: number; left: number; then: SimClip; done: (ok: boolean) => void }
	let walking: Walk | null = null;
	/** metres walked since the last footfall (onStep) */
	let stepAcc = 0;
	let bob = 0;

	let shakeT = -1;
	let shakeAt = 0;
	const head = kit ? ch!.bone('Head') : null;
	const yAxis = new THREE.Vector3(0, 1, 0);
	const qShake = new THREE.Quaternion();

	const props: Record<Hand, THREE_NS.Object3D | null> = { L: null, R: null, both: null };

	// ------------------------------------------------------------ procedural arms (keepArms): key poses per clip
	/** the shoulder pivots by anatomical side (the figure faces +z: its right arm is the pivot at -x) */
	const armOf: Record<'L' | 'R', THREE_NS.Object3D | null> = { L: null, R: null };
	if (!kit) {
		for (const o of figure.root.children) {
			if (o.name !== 'armL' && o.name !== 'armR') continue;
			armOf[o.position.x < 0 ? 'R' : 'L'] = o;
		}
	}
	const hasArms = !!(armOf.L && armOf.R);
	/** each arm's resting z (avatar.ts tilts them out by 0.12) */
	const armZ0 = { L: armOf.L?.rotation.z ?? 0, R: armOf.R?.rotation.z ?? 0 };
	let armPose: ArmPose = 'rest';
	/** eased from `from` to the pose over 150 ms; k ≥ 1 is still */
	const armTw = { k: 1, from: { L: [0, 0], R: [0, 0] } as Record<'L' | 'R', [number, number]> };
	const setArms = (k: number) => {
		const e = ease(Math.min(1, k));
		for (const side of ['L', 'R'] as const) {
			const a = armOf[side];
			if (!a) continue;
			const to = ARM_POSE[armPose][side], f = armTw.from[side];
			a.rotation.x = f[0] + (to[0] - f[0]) * e;
			a.rotation.z = armZ0[side] + f[1] + (to[1] - f[1]) * e;
		}
	};
	const poseArms = (c: SimClip) => {
		if (!hasArms) return;
		// walking swings nothing: arms rest, or stay round a two-hand prop
		const want = walking ? (props.both ? 'carry' : 'rest') : (CLIPS[c]?.arm ?? 'rest');
		if (want === armPose && armTw.k >= 1) return;
		for (const side of ['L', 'R'] as const) {
			const a = armOf[side]!;
			armTw.from[side] = [a.rotation.x, a.rotation.z - armZ0[side]];
		}
		armPose = want;
		armTw.k = actor.still ? 1 : 0;
		setArms(armTw.k);
	};
	/** where the two hands meet in a pose, in the figure's own frame (unscaled): the two-hand prop's place */
	const eu = new THREE.Euler();
	const vh = new THREE.Vector3();
	const bothAt = (out: THREE_NS.Vector3) => {
		out.set(0, 0, 0);
		for (const side of ['L', 'R'] as const) {
			const a = armOf[side]!;
			const [rx, rz] = ARM_POSE.carry[side];
			eu.set(rx, 0, armZ0[side] + rz);
			vh.set(ARM_HAND[0], ARM_HAND[1], ARM_HAND[2]).applyEuler(eu).add(a.position);
			out.addScaledVector(vh, 0.5);
		}
		return out;
	};

	const startClip = (c: SimClip, o: PlaceOpts = {}) => {
		clip = c;
		if (ch) {
			if (o.once) ch.playOnce(c, o.fade ?? 0.25, o.then ?? rest);
			else ch.play(c, o.fade ?? 0.25);
			ch.setRate(1);
		}
		poseArms(c);
	};

	const finishWalk = (ok: boolean) => {
		const w = walking;
		if (!w) return;
		walking = null;
		bob = 0;
		body.position.y = target.y;
		if (ch) ch.setRate(1);
		if (ok) {
			const end = w.pts[w.pts.length - 1];
			root.position.x = end[0];
			root.position.z = end[1];
			startClip(w.then);
		} else startClip(rest);
		w.done(ok);
	};

	const actor: Actor = {
		root,
		figure,
		kind: kit ? 'kit' : 'avatar',
		height: H,
		get clip() { return clip; },
		get pose() { return curPose; },
		get yaw() { return yaw; },
		busy: () => !!walking || tweening || !!turn || shakeT >= 0 || armTw.k < 1,
		animates: () => kit || !!walking || tweening || !!turn || shakeT >= 0,
		set(x, z, y = yaw) {
			if (walking) finishWalk(false);
			tweening = false;
			turn = null;
			root.position.set(x, 0, z);
			yaw = y;
			root.rotation.y = yaw;
		},
		walk(points, o = {}) {
			if (walking) finishWalk(false);
			tweening = false;
			turn = null;
			// stand up first: walking is always upright
			curPose = 'stand';
			surface = 0;
			applyBody(0, 0, 0);
			target.y = 0;
			const pts: XZ[] = [[root.position.x, root.position.z], ...points];
			// drop points on top of each other
			const clean: XZ[] = [pts[0]];
			for (let i = 1; i < pts.length; i++) {
				const a = clean[clean.length - 1], b = pts[i];
				if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.01) clean.push(b);
			}
			const then = o.then ?? rest;
			if (clean.length < 2) {
				startClip(then);
				return Promise.resolve(true);
			}
			const speed = o.speed ?? 1.1;
			let len = 0;
			for (let i = 1; i < clean.length; i++) len += Math.hypot(clean[i][0] - clean[i - 1][0], clean[i][1] - clean[i - 1][1]);
			// a capped walk speeds up to make it in time, then snaps (VenueStage: at most 1.4 s)
			const maxS = o.maxMs ? o.maxMs / 1000 : Infinity;
			const v = Math.max(speed, len / maxS);
			return new Promise<boolean>((resolve) => {
				walking = { pts: clean, seg: 0, along: 0, speed: v, left: Math.min(maxS, len / v + 0.05), then, done: resolve };
				// carrying something in both hands, the walk is carryWalk (WORK-SPEC §9.1; walk until the kit has it)
				clip = v > walkSpeed * 1.8 ? 'run' : props.both ? 'carryWalk' : 'walk';
				poseArms(clip);
				if (ch) {
					ch.play(clip, 0.2);
					// feet match the ground (CLIP_SPEED is measured at scale 1)
					ch.setRate(v / (clip === 'run' ? runSpeed : walkSpeed));
				}
			});
		},
		stop() {
			if (walking) finishWalk(false);
		},
		face(y, ms = 250) {
			const to = wrap(y);
			if (ms <= 0) { turn = null; yaw = to; root.rotation.y = yaw; return; }
			turn = { from: yaw, to: yaw + wrap(to - yaw), t: 0, dur: ms / 1000 };
		},
		faceTo(x, z, ms = 250) {
			const dx = x - root.position.x, dz = z - root.position.z;
			if (Math.hypot(dx, dz) < 1e-3) return;
			actor.face(Math.atan2(dx, dz), ms);
		},
		place(c, x, z, y, o = {}) {
			if (walking) finishWalk(false);
			turn = null;
			const p = CLIPS[c].pose;
			surface = o.y ?? 0;
			curPose = p;
			const b = offsetsFor(p, c, surface);
			const ms = o.ms ?? 0;
			startClip(c, o);
			if (ms <= 0) {
				tweening = false;
				root.position.set(x, 0, z);
				yaw = wrap(y);
				root.rotation.y = yaw;
				applyBody(b.y, b.z, b.rx);
				return;
			}
			tw.x0 = root.position.x; tw.z0 = root.position.z;
			tw.b0[0] = body.position.y; tw.b0[1] = body.position.z; tw.b0[2] = body.rotation.x;
			tw.x1 = x; tw.z1 = z;
			tw.b1[0] = b.y; tw.b1[1] = b.z; tw.b1[2] = b.rx;
			tw.yaw0 = yaw; tw.yaw1 = yaw + wrap(y - yaw);
			tw.t = 0; tw.dur = ms / 1000;
			tweening = true;
		},
		play(c, o = {}) {
			actor.place(c, root.position.x, root.position.z, yaw, { ...o, y: o.y ?? (CLIPS[c].pose === curPose ? surface : 0) });
		},
		get arms() { return hasArms ? armPose : null; },
		still: false,
		onStep: null,
		hold(side, prop) {
			const old = props[side];
			if (old) old.removeFromParent();
			props[side] = prop;
			if (!prop) return;
			// a clipboard is built flat (face +y, page-up +z, K's holds.board convention); in a hand without the kit's own
			// frame for it, it stands up in front of the chest, the page towards you, tilted back
			const board = prop.userData.hold === 'board';
			prop.quaternion.identity();
			if (board) prop.rotation.set(-(PI / 2 - 0.5), 0, 0);
			if (kit) {
				// KIT_REV 11: a held thing with its own frame in a bone (the clipboard on the left palm in `write`)
				const hf = board ? pose.holds?.board : undefined;
				const hb = hf ? ch!.bone(hf.bone) : null;
				if (hf && hb) {
					prop.position.set(hf.at[0], hf.at[1], hf.at[2]);
					if (hf.q) prop.quaternion.set(hf.q[0], hf.q[1], hf.q[2], hf.q[3]);
					prop.scale.setScalar(1 / Math.max(1e-6, unit));
					hb.add(prop);
					return;
				}
				// the kit: one hand at the palm centre in the hand bone's space (manifest grip); both hands at grip.both on
				// the Chest bone (K, contract KIT_POSE_DEFAULTS.grip.both), where the palms meet in carry and carryWalk
				const bone = ch!.bone(side === 'L' ? 'Hand_L' : side === 'R' ? 'Hand_R' : 'Chest');
				if (bone) {
					const g = pose.grip[side] ?? KIT_POSE_DEFAULTS.grip.both;
					prop.position.set(g[0], g[1], g[2]);
					// props are built in world metres: undo the kit's scale under the bone
					prop.scale.setScalar(1 / Math.max(1e-6, unit));
					bone.add(prop);
					return;
				}
			}
			if (hasArms) {
				// procedural arms: one hand at its arm's hand end; both between the two hand ends of the carry pose
				if (side === 'both') {
					bothAt(prop.position);
					figure.root.add(prop);
				} else {
					prop.position.set(ARM_HAND[0], ARM_HAND[1], ARM_HAND[2]);
					armOf[side]!.add(prop);
				}
				// the figure's own scale is on its root: props are built in world metres
				prop.scale.setScalar(1 / Math.max(1e-6, scale));
				return;
			}
			const a = AV_HAND[side];
			prop.position.set(a[0] * H, a[1] * H, a[2] * H);
			prop.scale.setScalar(1);
			figure.root.parent!.add(prop);
		},
		shake() {
			shakeT = 0;
		},
		update(dt) {
			let moved = false;
			// undo last frame's shake before the mixer poses the head again
			if (head && shakeAt) { head.quaternion.multiply(qShake.setFromAxisAngle(yAxis, -shakeAt)); shakeAt = 0; }
			const w = walking;
			if (w) {
				moved = true;
				w.left -= dt;
				let step = w.speed * dt;
				// a footfall every step's length (0.42 of the height walking, 0.6 running)
				if (actor.onStep) {
					stepAcc += step;
					const stride = H * (clip === 'run' ? 0.6 : 0.42);
					if (stepAcc >= stride) {
						stepAcc %= stride;
						actor.onStep(clip === 'run');
					}
				}
				while (step > 0 && w.seg < w.pts.length - 1) {
					const a = w.pts[w.seg], b = w.pts[w.seg + 1];
					const sl = Math.hypot(b[0] - a[0], b[1] - a[1]);
					const room = sl - w.along;
					if (step < room) { w.along += step; step = 0; }
					else { step -= room; w.seg++; w.along = 0; }
				}
				if (w.seg >= w.pts.length - 1 || w.left <= 0) finishWalk(true);
				else {
					const a = w.pts[w.seg], b = w.pts[w.seg + 1];
					const sl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
					const k = w.along / sl;
					root.position.x = a[0] + (b[0] - a[0]) * k;
					root.position.z = a[1] + (b[1] - a[1]) * k;
					// turn towards the way it goes, quickly but not instantly
					const want = Math.atan2(b[0] - a[0], b[1] - a[1]);
					const d = wrap(want - yaw);
					yaw = wrap(yaw + Math.sign(d) * Math.min(Math.abs(d), 12 * dt));
					root.rotation.y = yaw;
					// the procedural avatar bobs at 6 Hz (0.03 at scale 1)
					if (!kit) {
						bob += dt;
						body.position.y = Math.abs(Math.sin(bob * PI * 6)) * 0.03 * scale;
					}
				}
			}
			if (tweening) {
				moved = true;
				tw.t += dt;
				const k = Math.min(1, tw.t / tw.dur), e = ease(k);
				root.position.x = tw.x0 + (tw.x1 - tw.x0) * e;
				root.position.z = tw.z0 + (tw.z1 - tw.z0) * e;
				yaw = tw.yaw0 + (tw.yaw1 - tw.yaw0) * e;
				root.rotation.y = yaw;
				applyBody(tw.b0[0] + (tw.b1[0] - tw.b0[0]) * e, tw.b0[1] + (tw.b1[1] - tw.b0[1]) * e, tw.b0[2] + (tw.b1[2] - tw.b0[2]) * e);
				if (k >= 1) { tweening = false; yaw = wrap(yaw); }
			}
			if (turn) {
				moved = true;
				turn.t += dt;
				const k = Math.min(1, turn.t / turn.dur);
				yaw = turn.from + (turn.to - turn.from) * ease(k);
				root.rotation.y = yaw;
				if (k >= 1) { yaw = wrap(yaw); turn = null; }
			}
			if (ch) ch.update(dt);
			if (armTw.k < 1) {
				moved = true;
				armTw.k = actor.still ? 1 : armTw.k + dt / 0.15;
				setArms(armTw.k);
			}
			if (shakeT >= 0) {
				moved = true;
				shakeT += dt;
				// ±12° twice in 0.6 s
				const k = Math.min(1, shakeT / 0.6);
				const a = 0.21 * Math.sin(k * TAU * 2) * (1 - k * 0.3);
				if (head) { shakeAt = a; head.quaternion.multiply(qShake.setFromAxisAngle(yAxis, a)); }
				else figure.root.rotation.y = a;
				if (k >= 1) { shakeT = -1; if (!head) figure.root.rotation.y = 0; }
			}
			return moved;
		},
		dispose() {
			if (walking) finishWalk(false);
			for (const s of ['L', 'R', 'both'] as const) { props[s]?.removeFromParent(); props[s] = null; }
			root.removeFromParent();
			figure.dispose();
		}
	};
	actor.set(0, 0, 0);
	if (ch) startClip(rest, { fade: 0 });
	return actor;
}

/** a small phone for calls (world metres; one box, the caller disposes it with disposeProp) */
export function phoneProp(THREE: Three): THREE_NS.Object3D {
	const m = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.075, 0.009), new THREE.MeshBasicMaterial({ color: 0x111827 }));
	m.name = 'prop-phone';
	return m;
}
/** a game controller (PS5) */
export function padProp(THREE: Three): THREE_NS.Object3D {
	const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.06), new THREE.MeshBasicMaterial({ color: 0xf1f5f9 }));
	m.name = 'prop-pad';
	return m;
}
/** a wooden stirring spoon (the cook sequence) */
export function spoonProp(THREE: Three): THREE_NS.Object3D {
	const g = new THREE.Group();
	const stick = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.24, 0.012), new THREE.MeshBasicMaterial({ color: 0xa16207 }));
	stick.position.set(0, -0.08, 0.02);
	g.add(stick);
	g.name = 'prop-spoon';
	return g;
}
/** an enamel bowl of food (the eat sequences): white with a blue rim, stew on top */
export function bowlProp(THREE: Three): THREE_NS.Object3D {
	const g = new THREE.Group();
	const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.05, 0.05, 12), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
	const food = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.01, 12), new THREE.MeshBasicMaterial({ color: 0xc2410c }));
	food.position.y = 0.022;
	g.add(bowl, food);
	g.name = 'prop-bowl';
	return g;
}
/** frees a prop made by phoneProp, padProp, spoonProp, bowlProp or makeProp (a shared material stays) */
export function disposeProp(o: THREE_NS.Object3D | null) {
	if (!o) return;
	o.removeFromParent();
	o.traverse((x) => {
		const m = x as THREE_NS.Mesh;
		if (!m.isMesh) return;
		m.geometry.dispose();
		const mat = m.material as THREE_NS.Material;
		if (!mat.userData?.shared) mat.dispose();
	});
}

// ------------------------------------------------------------------ work props (WORK-SPEC §9.2)

/** the work props a routine hands out (routine/types.ts PropKey) */
export type WorkProp = 'pos' | 'cash' | 'nylon' | 'carton' | 'tray' | 'cup' | 'plate' | 'bowl' | 'spoon' | 'clipboard' | 'file' | 'files' | 'mic' | 'ticket' | 'mirror' | 'torch' | 'phone' | 'kettle' | 'tripodPhone';
/** the carton's tints (§9.2): cardboard, crate red, toolbox red, sack beige, parcel brown */
export const CARTON_TINT = { cardboard: '#b08050', crate: '#b91c1c', toolbox: '#dc2626', sack: '#d6c7a1', parcel: '#8b5a2b' } as const;
const propMats = new WeakMap<object, THREE_NS.MeshBasicMaterial>();
/** one vertex-coloured basic material per THREE for every work prop (never disposed with a prop) */
function propMat(THREE: Three) {
	let m = propMats.get(THREE);
	if (!m) {
		m = new THREE.MeshBasicMaterial({ vertexColors: true });
		m.userData.shared = true;
		propMats.set(THREE, m);
	}
	return m;
}
type Part = [THREE_NS.BufferGeometry, string, number, number, number, number?, number?, number?];
/** parts (geometry, colour, x, y, z, rotation x, y, z) baked into one vertex-coloured mesh: one draw call a prop */
function oneMesh(THREE: Three, name: string, parts: Part[]): THREE_NS.Mesh {
	const col = new THREE.Color();
	const m4 = new THREE.Matrix4();
	const q = new THREE.Quaternion();
	const e = new THREE.Euler();
	const one = new THREE.Vector3(1, 1, 1);
	const pos: number[] = [], nor: number[] = [], cs: number[] = [];
	for (const [g0, c, x, y, z, rx = 0, ry = 0, rz = 0] of parts) {
		const g = g0.index ? g0.toNonIndexed() : g0;
		m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
		g.applyMatrix4(m4);
		col.set(c);
		const P = g.getAttribute('position'), N = g.getAttribute('normal');
		for (let i = 0; i < P.count; i++) {
			pos.push(P.getX(i), P.getY(i), P.getZ(i));
			nor.push(N ? N.getX(i) : 0, N ? N.getY(i) : 1, N ? N.getZ(i) : 0);
			cs.push(col.r, col.g, col.b);
		}
		if (g !== g0) g.dispose();
		g0.dispose();
	}
	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
	geo.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
	geo.computeBoundingSphere();
	const mesh = new THREE.Mesh(geo, propMat(THREE));
	mesh.name = `prop-${name}`;
	mesh.castShadow = false;
	return mesh;
}
/**
 * A work prop (§9.2), built in world metres around the grip point (a hand, or between both hands for the carton, the tray
 * and a stack of files): one mesh, one draw call, 2 to 100 triangles. `tint` recolours the carton (CARTON_TINT) or the cup.
 * Free it with disposeProp.
 */
export function makeProp(THREE: Three, key: WorkProp, tint?: string): THREE_NS.Mesh {
	const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
	const C = (r0: number, r1: number, h: number, n: number) => new THREE.CylinderGeometry(r0, r1, h, n, 1);
	const Q = (w: number, h: number) => new THREE.PlaneGeometry(w, h);
	const PI2 = Math.PI / 2;
	switch (key) {
		case 'pos':
			// a 7 × 14 × 3 cm terminal held upright, its screen towards the customer
			return oneMesh(THREE, key, [[B(0.07, 0.14, 0.03), '#1f2937', 0, 0, 0], [Q(0.055, 0.045), '#86efac', 0, 0.035, 0.0155]]);
		case 'cash':
			return oneMesh(THREE, key, [[B(0.15, 0.03, 0.07), tint ?? '#a8955a', 0, 0, 0]]);
		case 'nylon':
			// a black nylon bag hanging from the hand, its handle loop up
			return oneMesh(THREE, key, [[B(0.24, 0.24, 0.1), '#111827', 0, -0.17, 0], [B(0.2, 0.06, 0.08), '#1f2937', 0, -0.04, 0], [new THREE.TorusGeometry(0.045, 0.008, 4, 8, Math.PI), '#111827', 0, -0.01, 0]]);
		case 'carton':
			// 40 cm wide: it fills the gap between the palms (contract grip.bothSpan); its origin is its bottom's middle,
			// where the hands hold it (grip.both, K's 19:17 amendment)
			return oneMesh(THREE, key, [[B(0.4, 0.28, 0.3), tint ?? CARTON_TINT.cardboard, 0, 0.14, 0]]);
		case 'tray': {
			const cup = tint ?? '#f8fafc';
			return oneMesh(THREE, key, [[C(0.18, 0.18, 0.015, 16), '#9ca3af', 0, 0.008, 0], [C(0.035, 0.03, 0.09, 6), cup, -0.06, 0.06, 0.03], [C(0.035, 0.03, 0.09, 6), cup, 0.06, 0.06, -0.03]]);
		}
		case 'cup':
			return oneMesh(THREE, key, [[C(0.035, 0.03, 0.09, 10), tint ?? '#f8fafc', 0, 0.02, 0.02]]);
		case 'plate':
			return oneMesh(THREE, key, [[C(0.11, 0.08, 0.02, 12), '#f8fafc', 0, 0, 0.05], [C(0.08, 0.08, 0.008, 10), '#9a3412', 0, 0.013, 0.05]]);
		case 'bowl':
			return oneMesh(THREE, key, [[C(0.075, 0.05, 0.05, 12), '#f8fafc', 0, 0, 0.04], [C(0.066, 0.066, 0.01, 12), '#c2410c', 0, 0.022, 0.04]]);
		case 'spoon':
			return oneMesh(THREE, key, [[B(0.016, 0.24, 0.012), '#a16207', 0, -0.08, 0.02]]);
		case 'clipboard': {
			// flat: face +y, page-up +z (K's holds.board); actor.hold stands it up in a hand without the kit's frame
			const m = oneMesh(THREE, key, [[B(0.23, 0.012, 0.32), '#92400e', 0, 0, 0], [Q(0.2, 0.27), '#f8fafc', 0, 0.0065, -0.01, -PI2]]);
			m.userData.hold = 'board';
			return m;
		}
		case 'file':
			return oneMesh(THREE, key, [[B(0.24, 0.32, 0.02), '#e8c87a', 0, 0, 0.03, -0.3]]);
		case 'files':
			return oneMesh(THREE, key, [[B(0.32, 0.03, 0.24), '#e8c87a', 0, 0.015, 0], [B(0.32, 0.03, 0.24), '#d4b264', 0.01, 0.045, 0], [B(0.32, 0.03, 0.24), '#e8c87a', -0.01, 0.075, 0]]);
		case 'mic':
			return oneMesh(THREE, key, [[C(0.015, 0.012, 0.15, 8), '#111827', 0, 0, 0.02], [new THREE.SphereGeometry(0.03, 8, 6), '#6b7280', 0, 0.09, 0.02]]);
		case 'ticket':
			return oneMesh(THREE, key, [[B(0.06, 0.09, 0.002), '#f8fafc', 0, 0, 0.02]]);
		case 'mirror':
			return oneMesh(THREE, key, [[C(0.07, 0.07, 0.01, 16), '#cbd5e1', 0, 0.1, 0.02, PI2], [B(0.025, 0.1, 0.012), '#be185d', 0, 0, 0.02]]);
		case 'torch':
			return oneMesh(THREE, key, [[B(0.035, 0.12, 0.03), '#1f2937', 0, 0, 0.02], [Q(0.03, 0.025), '#fde047', 0, 0.061, 0.02, -PI2]]);
		case 'phone':
			return oneMesh(THREE, key, [[B(0.035, 0.075, 0.009), '#111827', 0, 0, 0]]);
		case 'kettle':
			return oneMesh(THREE, key, [[C(0.07, 0.085, 0.15, 12), tint ?? '#cbd5e1', 0, -0.05, 0.05], [C(0.012, 0.016, 0.1, 6), tint ?? '#cbd5e1', 0, -0.04, 0.15, PI2 * 0.6], [B(0.02, 0.06, 0.02), '#1f2937', 0, 0.05, 0.05]]);
		case 'tripodPhone':
			// stands on the floor (its root at the feet): a thin pole and the phone at eye height
			return oneMesh(THREE, key, [[B(0.014, 1.3, 0.014), '#1f2937', 0, 0.65, 0], [B(0.075, 0.035, 0.009), '#111827', 0, 1.32, 0]]);
	}
}

// ------------------------------------------------------------------ paths on a grid

/**
 * A* over a grid of free cells, 4-neighbour, then smoothed by line of sight (string pulling).
 * `free(x, z)` says whether a cell can be walked; returns cell centres from start to goal
 * (start excluded), or null when the goal cannot be reached. Bounded at `limit` expansions.
 */
export function gridPath(w: number, d: number, free: (x: number, z: number) => boolean, from: XZ, to: XZ, limit = 4000): [number, number][] | null {
	const sx = from[0], sz = from[1], gx = to[0], gz = to[1];
	if (sx === gx && sz === gz) return [];
	if (gx < 0 || gz < 0 || gx >= w || gz >= d || !free(gx, gz)) return null;
	const key = (x: number, z: number) => z * w + x;
	const g = new Map<number, number>();
	const came = new Map<number, number>();
	const open: [number, number, number][] = [[Math.abs(gx - sx) + Math.abs(gz - sz), sx, sz]];
	g.set(key(sx, sz), 0);
	let n = 0;
	while (open.length && n++ < limit) {
		// small grids: a linear scan for the best is fine
		let bi = 0;
		for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
		const [, x, z] = open[bi];
		open.splice(bi, 1);
		if (x === gx && z === gz) break;
		const gc = g.get(key(x, z))!;
		for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
			const nx = x + dx, nz = z + dz;
			if (nx < 0 || nz < 0 || nx >= w || nz >= d || !free(nx, nz)) continue;
			const k = key(nx, nz), ng = gc + 1;
			if (g.has(k) && g.get(k)! <= ng) continue;
			g.set(k, ng);
			came.set(k, key(x, z));
			open.push([ng + Math.abs(gx - nx) + Math.abs(gz - nz), nx, nz]);
		}
	}
	if (!came.has(key(gx, gz))) return null;
	const cells: [number, number][] = [];
	for (let k = key(gx, gz); k !== key(sx, sz); k = came.get(k)!) cells.push([k % w, Math.floor(k / w)]);
	cells.reverse();
	// string pulling: skip cells while the straight line between stays on free cells
	const sight = (a: XZ, b: XZ) => {
		const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 3);
		for (let i = 1; i < steps; i++) {
			const t = i / steps;
			if (!free(Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t))) return false;
		}
		return true;
	};
	const out: [number, number][] = [];
	let anchor: XZ = [sx, sz];
	for (let i = 0; i < cells.length; i++) {
		const next = cells[i + 1];
		if (next && sight(anchor, next)) continue;
		out.push(cells[i]);
		anchor = cells[i];
	}
	return out;
}
