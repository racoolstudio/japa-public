/**
 * Real characters: rigged, animated people built in Blender from code (tools/blender), dressed
 * from the same Look and WARDROBE as the procedural avatar (avatar.ts).
 *
 * The kit is three GLBs and a manifest under /models/characters/:
 *   people-m.glb, people-f.glb  body (skin split into hideable regions), armature, every garment
 *                               fitted and skinned to that body, body jewellery, 8 animations
 *   people-head.glb             hair, hats, beards, glasses, earrings, eyes, lids, brows, mouths:
 *                               rigid parts hung from the head anchor (shared by both bodies)
 * Materials are named after a role ('top', 'hair', 'skin.torso_up', 'lip'...); tinted roles come
 * white and take the Look's colours here, fixed ones keep their colour. Face shapes are morph targets.
 *
 * KIT_REV 12 (style A, "premium cartoon"): the kit also ships a face map per body, tileable height maps for hair
 * and cloth and a `manifest.style` table (charstyle.ts loads them once per THREE and kit, shares them between
 * figures, and injects the shading terms into the toon and standard materials: warm shadow and rim, a soft sheen,
 * an edge shade on cloth, bumped hair). Without them (an older kit, a map that failed, `?kitstyle=off`) the
 * materials are exactly KIT_REV 11's.
 *
 * Like the old avatar, the figure faces +z with its feet at y = 0 and is about 1.2 tall at scale 1
 * (the woman a little shorter).
 *
 * Where it shows: the look builder (AvatarStage), portraits (portrait.ts) and the owner in rooms
 * (roomshot.ts, RoomStage). The procedural avatar (avatar.ts buildAvatar) is the automatic fallback,
 * decided by kitPolicy() (low-end device, software WebGL, 2G or data saver without the kit cached,
 * repeated failures), and still draws the map crowds.
 */
import type * as THREE_NS from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { dev } from '$app/env';
import { buildAvatar, HIJAB_DEFAULT, isWrap, lookKey, normalizeLook, SKIN, WARDROBE, HAIRSTYLES, FACES, EYES, BROWS, MOUTHS, BEARDS, FABRICS, type Look, type Body, type Slot } from './avatar.ts';
import { bake, fabricTexture, gradientMap, softGradientMap, shade, type Three } from './toon.ts';
import { patchStyle, skinTone, hairTone, startStyle, styleWanted, type PatchOpts, type StyleKit, type StyleLoader, type StyleManifest } from './charstyle.ts';
import { KIT_REV } from './kitrev.ts';
import { CLIPS, KIT_POSE_DEFAULTS, type SimClip } from '../sim/contract.ts';

export { KIT_REV };

export const KIT_BASE = '/models/characters/';
/**
 * Ground speed (units a second at scale 1) at which the walk and run clips' feet do not slide
 * (measured on the kit, char-tech review); scale with `scale`.
 * Note: never call skeleton.pose() or retarget the rig: pack.py folds the position dequantisation
 * into the inverse bind matrices, so the bind pose it would restore is a collapsed one.
 */
export const CLIP_SPEED: Record<'walk' | 'run', Record<Body, number>> = { walk: { m: 1.07, f: 1.01 }, run: { m: 2.55, f: 2.41 } };
/** every clip the sim knows (docs/SIM-SPEC.md §4.1); a kit without one plays its CLIPS fallback */
export const CLIP_NAMES = Object.keys(CLIPS) as readonly SimClip[];
export type ClipName = SimClip;
export const isClipName = (x: unknown): x is ClipName => typeof x === 'string' && x in CLIPS;

/** the kit's pose data (kit metres; the man is 1.72 m): the manifest's when it has them, else KIT_POSE_DEFAULTS */
export interface KitPose {
	seat: { y: number; depth: number };
	lie: { y: number; head: number; feet: number };
	ride: { y: number; hands: [number, number] };
	/** both: the two-hand grip on the Chest bone (WORK-SPEC §9.1; the manifest's from KIT 11, else the contract default) */
	grip: { L: [number, number, number]; R: [number, number, number]; both: [number, number, number] };
	/** KIT_REV 11: where a held thing sits in a bone's space (K: box, board, give, cup; `q` a quaternion x, y, z, w) */
	holds?: Record<string, { bone: string; at: [number, number, number]; q?: [number, number, number, number] }>;
}
export function kitPose(man?: { seat?: Partial<KitPose['seat']>; lie?: Partial<KitPose['lie']>; ride?: Partial<KitPose['ride']>; grip?: Partial<KitPose['grip']>; holds?: KitPose['holds'] } | null): KitPose {
	const d = KIT_POSE_DEFAULTS;
	return {
		seat: { ...d.seat, ...(man?.seat ?? {}) },
		lie: { ...d.lie, ...(man?.lie ?? {}) },
		ride: { y: man?.ride?.y ?? d.ride.y, hands: (man?.ride?.hands ?? d.ride.hands).slice(0, 2) as [number, number] },
		grip: { L: (man?.grip?.L ?? d.grip.L).slice(0, 3) as [number, number, number], R: (man?.grip?.R ?? d.grip.R).slice(0, 3) as [number, number, number], both: (man?.grip?.both ?? d.grip.both).slice(0, 3) as [number, number, number] },
		...(man?.holds ? { holds: man.holds } : {})
	};
}
/** the clip that actually plays for `name` when the kit has `has` (a missing one resolves through CLIPS[name].fallback) */
export const resolveClip = (name: ClipName, has: (n: string) => boolean): ClipName => (has(name) ? name : has(CLIPS[name].fallback) ? CLIPS[name].fallback : 'idle');
/** the missing clips whose fallback nods the head (docs/SIM-SPEC.md §4.2) */
const NOD_FALLBACK = new Set<ClipName>(['talk', 'browse', 'cook']);

export interface CharacterOpts {
	winter?: boolean;
	coat?: boolean;
	/** overall size; 1 = about 1.2 tall (the old avatar's height) */
	scale?: number;
	castShadow?: boolean;
	/** 'toon' matches the cel-shaded rooms, 'soft' is smooth lit shading */
	style?: 'toon' | 'soft';
	/** clip to start with (default idle, or shiver when cold) */
	clip?: ClipName;
	/**
	 * where in the clip to start, 0..1 (default: fixed by the look, so the same look always builds
	 * the same pose: portraits, share cards and screenshot tests come out identical)
	 */
	phase?: number;
	/** no shoes (a prayer hall): the feet show and the figure stands on them (lift 0); the prayer clips are made barefoot */
	barefoot?: boolean;
	/**
	 * KIT_REV 12 (style A): the stage's graphics tier. 'low' draws the style cheaper (hair without the normal
	 * perturbation, one texture fetch a pixel, no cloth weave); default 'high'. `?kitstyle=off` draws today's plain materials.
	 */
	tier?: 'low' | 'high';
}

export interface Character {
	root: THREE_NS.Group;
	mixer: THREE_NS.AnimationMixer;
	look: Look;
	clips: string[];
	/** plays a clip (a missing one resolves through CLIPS[name].fallback); returns the clip actually playing */
	play(name: ClipName | string, fade?: number): ClipName;
	/** plays a clip once (a cheer when a look is saved, `wake` after `sleep`), then goes to `then` (default: the resting clip) */
	playOnce(name: ClipName, fade?: number, then?: ClipName): ClipName;
	/** whether the kit's GLB has this clip */
	has(name: ClipName | string): boolean;
	/** the clip last asked for (it may be playing as its fallback: actor.ts poses the figure for it) */
	wanted: ClipName;
	/** this figure's mixer time scale (walk speed matching, §1.8) */
	setRate(k: number): void;
	/** the clip it rests in: idle, or shiver when cold */
	rest: ClipName;
	/** the kit's pose data for this body, kit metres (seat, lie, ride, grip; manifest.poses[sex], else the man's) */
	pose: KitPose;
	/**
	 * how far the shoes lift the figure (kit metres): the root stands on the soles. Pose data is measured
	 * barefoot with the root on the floor, so a seated, lying, kneeling or riding figure takes it off
	 * (actor.ts) or it floats by 1-3 cm over the seat, the mattress, the floor, the saddle.
	 */
	lift: number;
	/** world units per kit metre (the figure's scale) */
	unit: number;
	/** a bone by name (Hand_L, Hand_R, Head...) */
	bone(name: string): THREE_NS.Object3D | null;
	update(dt: number): void;
	/** the head anchor (the head kit hangs from it): portraits and close-ups aim at it */
	head: THREE_NS.Object3D | null;
	dispose(): void;
}

interface Manifest {
	version: number;
	files: Record<'m' | 'f' | 'head', string>;
	height: Record<Body, number>;
	headScale: number;
	regions: string[];
	hides: Record<string, string[]>;
	/** per body and shoe (measured at build time); older kits had one table for both bodies */
	lift: Record<string, number | Record<string, number>>;
	clips: Record<string, number>;
	uvRange: Record<'m' | 'f' | 'head', number>;
	tops: Record<string, Partial<Record<Body, string>>>;
	bottoms: Record<string, Partial<Record<Body, string>>>;
	shoes: Record<string, Partial<Record<Body, string>>>;
	jewelry: Record<string, Partial<Record<Body | 'head', string>>>;
	/** hats: a hairstyle's own version under each hat (curls), else hatted under any hat */
	hair: Record<string, { full: string[]; hatted: string[]; hats?: Record<string, string[]> }>;
	hats: Record<string, string[]>;
	beards: Record<string, string[]>;
	glasses: Record<string, string[]>;
	face: { eyeballs: string; eyes: Record<string, string>; brows: Record<string, string>; mouths: Record<string, string> };
	anchor: Record<Body, string>;
	body: Record<Body, string>;
	bytes?: Record<string, number>;
	tris?: Record<string, Record<string, number>>;
	/** per-body pose data (kit 6: the woman's seat is 3 cm lower than the man's) */
	poses?: Partial<Record<Body, { seat?: { y: number; depth: number }; lie?: { y: number; head: number; feet: number }; ride?: { y: number; hands: [number, number] }; grip?: { L: [number, number, number]; R: [number, number, number]; both?: [number, number, number] }; holds?: KitPose['holds'] }>>;
	/**
	 * KIT_REV 9: correctives for the prayer floor and sitting on it (shape keys 'sujud', 'julus', 'cross' on the long
	 * tops and bottoms): per key, the clips that turn it on and its weight over each clip's time ([seconds, weight],
	 * straight lines between)
	 */
	poseKeys?: Record<string, Record<string, [number, number][]>>;
	/** KIT_REV 9: props a clip holds, per body (props.book: the open book readSeated reads, carried by the left hand) */
	props?: Record<string, Partial<Record<Body, string>>>;
	/**
	 * KIT_REV 10: the head coverings worn in the hat slot (hijab, khimar), skinned to each body like the clothes, with
	 * shape keys: top_<top> (clear of that top), top_<top>~sit (seated, over that top), glasses, the face shapes, and pose
	 * correctives driven by poseKeys
	 */
	wraps?: Record<string, Partial<Record<Body, string>>>;
	/** KIT_REV 10: each pair of glasses with its arms ending under a covering's edge */
	glassesWrap?: Record<string, string[]>;
	/** manifest v2 pose data (optional: KIT_POSE_DEFAULTS until the new kit ships) */
	seat?: { y: number; depth: number };
	lie?: { y: number; head: number; feet: number };
	ride?: { y: number; hands: [number, number] };
	grip?: { L: [number, number, number]; R: [number, number, number]; both?: [number, number, number] };
	/** metres per UV unit on the garments (the weave maps repeat by it) */
	uvMetres?: number;
	/**
	 * KIT_REV 12 (style A): the maps and the per-tone numbers of the premium-cartoon look (charstyle.ts). Absent in an older
	 * kit, which draws as it always did
	 */
	style?: StyleManifest;
}

export interface CharacterKit {
	manifest: Manifest;
	head: Map<string, THREE_NS.Object3D>;
	body(sex: Body): Promise<GLTF>;
	/** style A's maps (null: an older kit, or `?kitstyle=off`) */
	style: StyleLoader | null;
}

type LoaderCtor = new () => { loadAsync(url: string): Promise<GLTF> };

/** reference height: the man is scaled to the old avatar's 1.2 at scale 1 */
const REF = 1.2;

const kits = new WeakMap<object, Map<string, Promise<CharacterKit>>>();
/** the body the first buildCharacter asked for: loadCharacterKit fetches it with the head */
const bodyHint = new WeakMap<object, Body>();

/** loads the manifest and the head kit (once per THREE and base URL); bodies load on first use, one fetch each */
export function loadCharacterKit(THREE: Three, GLTFLoader?: LoaderCtor, base = KIT_BASE): Promise<CharacterKit> {
	const byBase = kits.get(THREE) ?? new Map<string, Promise<CharacterKit>>();
	kits.set(THREE, byBase);
	let hit = byBase.get(base);
	if (hit) return hit;
	hit = (async () => {
		// the loader module, the manifest and (once the manifest names it) the head kit, in parallel
		// where they can be: on a slow line every round trip shows
		const loaderP = GLTFLoader ? Promise.resolve(GLTFLoader) : import('three/addons/loaders/GLTFLoader.js').then((m) => m.GLTFLoader as unknown as LoaderCtor);
		// ?v= the kit revision: a new kit never mixes with a cached old manifest (§4.3)
		const v = `?v=${KIT_REV}`;
		const res = await fetch(base + 'manifest.json' + v);
		if (!res.ok) throw new Error(`character kit: manifest ${res.status}`);
		const manifest = (await res.json()) as Manifest;
		const Loader = await loaderP;
		const load = async (key: 'm' | 'f' | 'head') => {
			const g = await new Loader().loadAsync(base + manifest.files[key] + v);
			const range = manifest.uvRange?.[key] ?? 1;
			g.scene.traverse((o) => {
				const m = o as THREE_NS.Mesh;
				if (!m.isMesh) return;
				unquantizeUv(THREE, m.geometry, range);
			});
			if (key !== 'head') mergeBody(THREE, g.scene, manifest.body?.[key]);
			return g;
		};
		// the body the first character needs loads alongside the head (one round trip, not two)
		const bodies = new Map<Body, Promise<GLTF>>();
		const body = (sex: Body) => {
			let b = bodies.get(sex);
			if (!b) {
				b = load(sex);
				bodies.set(sex, b);
				// a dropped download is forgotten, so the next character tries again
				b.catch(() => { if (bodies.get(sex) === b) bodies.delete(sex); });
			}
			return b;
		};
		// style A's maps (a few small PNGs, shared by every figure) come alongside the GLBs
		const style = manifest.style && styleWanted() ? startStyle(THREE, base, v, manifest.style) : null;
		const hint = bodyHint.get(THREE);
		if (hint) { void body(hint).catch(() => {}); void style?.ready(hint); }
		const headG = await load('head');
		const head = new Map<string, THREE_NS.Object3D>();
		for (const o of headG.scene.children) head.set(o.name, o);
		return { manifest, head, body, style };
	})();
	byBase.set(base, hit);
	hit.catch(() => byBase.delete(base));
	return hit;
}

/** morph attributes by name (three types them by the three standard names only) */
const morphsOf = (g: THREE_NS.BufferGeometry) => g.morphAttributes as unknown as Record<string, THREE_NS.BufferAttribute[]>;

type AnyAttr = THREE_NS.BufferAttribute | THREE_NS.InterleavedBufferAttribute;
/** an attribute's raw values, item by item (pack.py pads positions and normals to 4 components, so they load interleaved) */
function rawOf(a: AnyAttr): { values: ArrayLike<number>; Ctor: new (n: number) => THREE_NS.TypedArray } {
	const ia = a as THREE_NS.InterleavedBufferAttribute;
	if (ia.isInterleavedBufferAttribute) {
		const src = ia.data.array, st = ia.data.stride, off = ia.offset, n = ia.itemSize;
		const Ctor = src.constructor as new (n: number) => THREE_NS.TypedArray;
		const out = new Ctor(ia.count * n);
		for (let i = 0; i < ia.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = src[i * st + off + c];
		return { values: out, Ctor };
	}
	const b = a as THREE_NS.BufferAttribute;
	return { values: b.array, Ctor: b.array.constructor as new (n: number) => THREE_NS.TypedArray };
}
const arrayCtorOf = (a: AnyAttr) => ((a as THREE_NS.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE_NS.InterleavedBufferAttribute).data.array.constructor : (a as THREE_NS.BufferAttribute).array.constructor);

/** a body region set: the triangles of the visible skin regions, one draw call */
interface BodyMesh { regions: { name: string; start: number; count: number }[]; byHidden: Map<string, THREE_NS.BufferGeometry> }

/**
 * The body ships one primitive per skin region (so clothes can hide what they cover). Drawn as is,
 * that is up to 12 draw calls a figure; merged here into one geometry whose index is cut per set of
 * hidden regions (cached), so a dressed body is one draw call with only the skin that shows.
 */
function mergeBody(THREE: Three, scene: THREE_NS.Object3D, name: string | undefined) {
	if (!name) return;
	const group = scene.getObjectByName(name);
	if (!group || (group as THREE_NS.Mesh).isMesh) return;
	const parts = group.children.filter((c) => (c as THREE_NS.SkinnedMesh).isSkinnedMesh) as THREE_NS.SkinnedMesh[];
	if (parts.length < 2) return;
	const regions: BodyMesh['regions'] = [];
	const idx: number[] = [];
	const first = parts[0];
	const g0 = first.geometry;
	const names = Object.keys(g0.attributes);
	let base = 0;
	const arrays: Record<string, number[]> = {};
	const morph: Record<string, number[][]> = {};
	for (const k of names) arrays[k] = [];
	const mnames = Object.keys(g0.morphAttributes);
	for (const k of mnames) morph[k] = morphsOf(g0)[k].map(() => []);
	for (const p of parts) {
		const g = p.geometry;
		// every region must carry the same attributes; if not, leave the body as it came
		if (Object.keys(g.attributes).sort().join() !== [...names].sort().join()) return;
		const n = g.attributes.position.count;
		for (const k of names) {
			const a = g.attributes[k] as AnyAttr;
			const a0 = g0.attributes[k] as AnyAttr;
			if (a.itemSize !== a0.itemSize || a.normalized !== a0.normalized || arrayCtorOf(a) !== arrayCtorOf(a0) || a.count !== n) return;
			const v = rawOf(a).values;
			for (let i = 0; i < v.length; i++) arrays[k].push(v[i]);
		}
		for (const k of mnames) {
			const list = (morphsOf(g)[k] ?? []) as AnyAttr[];
			if (list.length !== morph[k].length) return;
			list.forEach((a, j) => { const v = rawOf(a).values; for (let i = 0; i < v.length; i++) morph[k][j].push(v[i]); });
		}
		const start = idx.length;
		const ix = g.index;
		if (ix) for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + base);
		else for (let i = 0; i < n; i++) idx.push(i + base);
		const mat = (Array.isArray(p.material) ? p.material[0] : p.material) as THREE_NS.Material;
		regions.push({ name: mat.name, start, count: idx.length - start });
		base += n;
	}
	const geo = new THREE.BufferGeometry();
	for (const k of names) {
		const a0 = g0.attributes[k] as AnyAttr;
		const Ctor = arrayCtorOf(a0) as new (a: number[]) => THREE_NS.TypedArray;
		geo.setAttribute(k, new THREE.BufferAttribute(new Ctor(arrays[k]), a0.itemSize, a0.normalized));
	}
	for (const k of mnames) {
		morphsOf(geo)[k] = (morphsOf(g0)[k] as AnyAttr[]).map((a0, j) => {
			const Ctor = arrayCtorOf(a0) as new (a: number[]) => THREE_NS.TypedArray;
			const at = new THREE.BufferAttribute(new Ctor(morph[k][j]), a0.itemSize, a0.normalized);
			at.name = a0.name;
			return at;
		});
	}
	geo.morphTargetsRelative = g0.morphTargetsRelative;
	geo.setIndex(new THREE.BufferAttribute(base > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
	geo.userData.body = { regions, byHidden: new Map() } satisfies BodyMesh;
	geo.userData.uvDone = true;
	const mesh = new THREE.SkinnedMesh(geo, (Array.isArray(first.material) ? first.material[0] : first.material) as THREE_NS.Material);
	mesh.name = name + '_skin';
	mesh.position.copy(first.position);
	mesh.quaternion.copy(first.quaternion);
	mesh.scale.copy(first.scale);
	if (first.morphTargetDictionary) mesh.morphTargetDictionary = { ...first.morphTargetDictionary };
	mesh.updateMorphTargets();
	mesh.bind(first.skeleton, first.bindMatrix);
	for (const p of parts) p.removeFromParent();
	group.add(mesh);
}

/** the body geometry with only the regions that show (shared by every figure with the same hidden set) */
function bodyGeometry(THREE: Three, src: THREE_NS.BufferGeometry, hidden: Set<string>): THREE_NS.BufferGeometry {
	const b = src.userData.body as BodyMesh | undefined;
	if (!b) return src;
	const show = b.regions.filter((r) => !hidden.has(r.name.split('.')[1] ?? ''));
	const key = show.map((r) => r.name).join();
	let g = b.byHidden.get(key);
	if (g) return g;
	g = new THREE.BufferGeometry();
	for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a);
	for (const [k, list] of Object.entries(morphsOf(src))) morphsOf(g)[k] = list;
	g.morphTargetsRelative = src.morphTargetsRelative;
	const all = src.index!;
	const n = show.reduce((t, r) => t + r.count, 0);
	const out = all.array instanceof Uint32Array ? new Uint32Array(n) : new Uint16Array(n);
	let o = 0;
	for (const r of show) { out.set(all.array.subarray(r.start, r.start + r.count), o); o += r.count; }
	g.setIndex(new THREE.BufferAttribute(out, 1));
	g.userData.uvDone = true;
	b.byHidden.set(key, g);
	return g;
}

/** UVs ship as normalised shorts (pack.py); fabric prints want metres, so scale them back once */
function unquantizeUv(THREE: Three, geo: THREE_NS.BufferGeometry, range: number) {
	const uv = geo.getAttribute('uv') as THREE_NS.BufferAttribute | undefined;
	if (!uv || !uv.normalized || geo.userData.uvDone) return;
	const out = new Float32Array(uv.count * 2);
	for (let i = 0; i < uv.count; i++) {
		out[i * 2] = uv.getX(i) * range;
		out[i * 2 + 1] = uv.getY(i) * range;
	}
	geo.setAttribute('uv', new THREE.BufferAttribute(out, 2));
	geo.userData.uvDone = true;
}

// ---------------------------------------------------------------- colours

const hex2 = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mixHex = (a: string, b: string, t: number) => {
	const pa = hex2(a), pb = hex2(b);
	return '#' + pa.map((v, i) => Math.round(v * (1 - t) + pb[i] * t).toString(16).padStart(2, '0')).join('');
};
const lum = (h: string) => { const [r, g, b] = hex2(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
/**
 * lips follow the skin: a deeper, warmer shade of it on light skin; on the darkest tones a deeper
 * shade disappeared (no mouth at a distance), so there they are a touch lighter and rosier instead
 */
export const lipColor = (skin: string) => (lum(skin) < 0.2 ? mixHex(skin, '#8a4a46', 0.32) : mixHex(shade(skin, 0.72), '#6e2b2b', 0.3));

/** a curve's value at t: straight lines between its [t, value] points, held past its ends */
export function curveAt(pts: readonly (readonly [number, number])[], t: number): number {
	if (!pts.length) return 0;
	if (t <= pts[0][0]) return pts[0][1];
	for (let i = 1; i < pts.length; i++) {
		const [t1, v1] = pts[i];
		if (t <= t1) {
			const [t0, v0] = pts[i - 1];
			return t1 > t0 ? v0 + ((v1 - v0) * (t - t0)) / (t1 - t0) : v1;
		}
	}
	return pts[pts.length - 1][1];
}

/** tops that reach below the knee */
const LONG_TOPS = new Set(['gown', 'agbada', 'senator']);

/**
 * the hull bones (Skirt_F / Skirt_FL / Skirt_B / Skirt_BL) carry the front and back panels of skirts, robes
 * and long tops; no clip keys them, they follow the legs (the same rule as tools/blender/rig.py hull_angles):
 * the front panel swings with whichever thigh leads, the back panel with whichever trails (gravity holds a
 * panel down when both thighs go its way, until they come up to sit), and below the knee the panels hang
 * from the knees, pushed out by a shin. Angles in radians, forward positive; FL and BL relative to F and B.
 */
const HULL_LIFT = [0.5236, 1.2217] as const;
const HULL_KICK = 0.95993;
const HULL_SHIN = [0.4, 0.7] as const;
const ss = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};
/** kneeling: knees bent from [0] to [1], thighs within [3] to [2] of vertical; the back panel below the knee then follows the shins fully, up to [4] (radians: 55, 75, 15, 30, 105 deg) */
const HULL_KNEEL = [0.95993, 1.309, 0.261799, 0.523599, 1.832596] as const;
/** 1 kneeling (both knees bent past HULL_KNEEL[1], both thighs within HULL_KNEEL[2] of vertical), 0 in every other clip */
const kneelWeight = (tl: number, tr: number, kl: number, kr: number) =>
	ss(HULL_KNEEL[0], HULL_KNEEL[1], Math.min(-kl, -kr)) * ss(HULL_KNEEL[3], HULL_KNEEL[2], Math.max(Math.abs(tl), Math.abs(tr)));
export function hullAngles(tl: number, tr: number, kl: number, kr: number): [number, number, number, number] {
	const f0 = Math.max(tl, tr), b0 = Math.min(tl, tr);
	const F = Math.max(f0, 0) + Math.min(f0, 0) * ss(HULL_LIFT[0], HULL_LIFT[1], -f0);
	const B = Math.min(b0, 0) + Math.max(b0, 0) * ss(HULL_LIFT[0], HULL_LIFT[1], b0);
	const sl = tl + kl, sr = tr + kr;
	const FL = HULL_SHIN[0] * Math.max(Math.max(sl, sr), 0) - F;
	// kneeling (pray), the back panel below the knee follows the shins back over the floor (robes, gowns, long skirts)
	const kn = kneelWeight(tl, tr, kl, kr);
	const BL = Math.max((HULL_SHIN[1] + (1 - HULL_SHIN[1]) * kn) * Math.min(Math.min(sl, sr), 0), -(HULL_KICK + (HULL_KNEEL[4] - HULL_KICK) * kn)) - B;
	return [F, FL, B, BL];
}
const FABRIC_TOPS = new Set(Object.entries(WARDROBE).filter(([, w]) => w.slot === 'top' && w.fabric).map(([k]) => k));

/** what the figure actually wears once winter swaps are applied (the same rules as buildAvatar) */
export function resolveOutfit(look: Look, winter = false, coat = false) {
	const coatOn = winter && coat;
	const swapTop = coatOn && look.top !== 'puffer' && look.top !== 'designer';
	const top = swapTop ? 'puffer' : look.top;
	const shoes = coatOn ? 'boots' : look.shoes;
	const autoBeanie = coatOn && look.hat === 'none' && look.hair !== 'gele';
	const hat = autoBeanie ? 'beanie' : look.hat;
	const gele = look.hair === 'gele' && hat === 'none';
	const board = top === 'gown' && hat === 'none' && look.hair !== 'gele';
	// a hijab or a khimar (the hat slot): no hair, beard, earrings or neck chain under it
	const wrap = isWrap(hat);
	return { top, swapTop, shoes, hat, autoBeanie, gele, board, wrap, cold: winter && !coat };
}

// ---------------------------------------------------------------- build

/** the shoe lift for a body (per-body table from the build; older kits had one for both) */
function liftFor(man: Manifest, sex: Body, shoes: string) {
	const per = man.lift[sex];
	if (per && typeof per === 'object') return per[shoes] ?? 0;
	const flat = man.lift[shoes];
	return typeof flat === 'number' ? flat : 0;
}

/** a stable start phase per look, so the same look always builds the same pose */
const phaseOf = (key: string) => { let h = 2166136261; for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619); return ((h >>> 0) % 997) / 997; };

/**
 * Material tweaks, compiled once per kind (customProgramCacheKey):
 *   lining  open garments (skirts, robes, sleeves, hems) draw their inside darker, so the inside of a
 *           skirt or a sleeve reads as cloth in shade, not as a second outside
 *   rim     skin gets a soft warm rim (stronger on darker tones), so dark faces keep their shape
 */
function tweak(m: THREE_NS.Material, lining: boolean, rim: THREE_NS.Color | null) {
	if (!lining && !rim) return;
	m.customProgramCacheKey = () => `japa-ch|${lining ? 'l' : ''}|${rim ? 'r' : ''}`;
	m.onBeforeCompile = (sh) => {
		if (rim) {
			sh.uniforms.uRim = { value: rim };
			sh.fragmentShader = 'uniform vec3 uRim;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight += uRim * pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 2.5 );\n#include <opaque_fragment>');
		}
		if (lining) sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= gl_FrontFacing ? 1.0 : 0.55;');
	};
}

/** generous culling spheres for skinned parts, from their rest pose (they move with the clip) */
const spheres = new WeakMap<THREE_NS.BufferGeometry, THREE_NS.Sphere>();

/** dresses a clone of the kit body in a Look, ready to animate */
export async function buildCharacter(THREE: Three, lookIn: Partial<Look> | null | undefined, opts: CharacterOpts = {}): Promise<Character> {
	const look = normalizeLook(lookIn);
	if (!bodyHint.has(THREE)) bodyHint.set(THREE, look.body);
	const kit = await loadCharacterKit(THREE);
	const man = kit.manifest;
	const sex = look.body;
	// (style A's maps load alongside the body: shared, so only the first figure of a body waits for them)
	const [gltf, { clone }, styleIn] = await Promise.all([kit.body(sex), import('three/addons/utils/SkeletonUtils.js'), kit.style ? kit.style.ready(sex) : Promise.resolve(null)]);
	const o = { ...resolveOutfit(look, opts.winter, opts.coat), ...(opts.barefoot ? { shoes: '' } : {}) };
	const style = opts.style ?? 'soft';
	const shadow = opts.castShadow ?? false;

	// which kit objects this look shows
	const want = new Set<string>([man.body[sex]]);
	const pick = (table: Record<string, Partial<Record<Body, string>>>, key: string) => {
		const n = table[key]?.[sex];
		if (n) want.add(n);
		else if (dev) console.warn(`character kit: no ${key} for body ${sex}`);
	};
	pick(man.tops, o.top);
	// shorts and a skirt under a robe, a gown or a senator kaftan are out of sight: not drawn (the
	// triangle budget), though their hidden skin stays hidden
	const covered = o.top === 'dress' || (LONG_TOPS.has(o.top) && (look.bottom === 'shorts' || look.bottom === 'skirt'));
	if (!covered) pick(man.bottoms, look.bottom);
	if (o.shoes) pick(man.shoes, o.shoes);
	// a hijab or a khimar (KIT_REV 10) comes with the body's kit; an older kit without one wears the gele instead
	const wrapName = o.wrap ? man.wraps?.[o.hat]?.[sex] : undefined;
	if (wrapName) want.add(wrapName);
	const geleFallback = o.wrap && !wrapName;
	// (under a covering the neck chain and the beads are out of sight: not drawn)
	if (look.jewelry === 'rolex' || ((look.jewelry === 'chain' || look.jewelry === 'beads') && !o.wrap)) pick(man.jewelry, look.jewelry);
	// the book readSeated holds: cloned with every figure (a few dozen triangles), drawn only while that clip plays
	const bookName = man.props?.book?.[sex];
	if (bookName) want.add(bookName);
	const hidden = new Set<string>();
	for (const k of [o.top, o.top === 'dress' ? '' : look.bottom, o.shoes]) for (const r of man.hides[k] ?? []) hidden.add(r);

	// clone only what is worn: lift the other parts out of the source for the (synchronous) clone,
	// then put every child list back exactly as it was (re-adding at the end reordered the kit)
	const lists = new Map<THREE_NS.Object3D, THREE_NS.Object3D[]>();
	const parked: THREE_NS.Object3D[] = [];
	gltf.scene.traverse((ob) => {
		const isPart = (ob as THREE_NS.Mesh).isMesh || (ob.type === 'Group' && ob.children.length > 0 && ob.children.every((c) => (c as THREE_NS.Mesh).isMesh));
		if (isPart && ob.parent && !want.has(ob.name) && !want.has(ob.parent.name)) parked.push(ob);
	});
	for (const ob of parked) {
		const p = ob.parent!;
		if (!lists.has(p)) lists.set(p, p.children.slice());
	}
	for (const ob of parked) ob.removeFromParent();
	let root: THREE_NS.Group;
	try {
		root = clone(gltf.scene) as THREE_NS.Group;
	} finally {
		for (const [p, list] of lists) {
			p.children.length = 0;
			for (const c of list) { p.children.push(c); c.parent = p; }
		}
	}
	const drop: THREE_NS.Object3D[] = [];
	root.traverse((ob) => {
		const mesh = ob as THREE_NS.Mesh;
		if (!mesh.isMesh) return;
		const part = mesh.parent && !(mesh.parent as THREE_NS.Bone).isBone && mesh.parent !== root && want.has(mesh.parent.name) ? mesh.parent.name : mesh.name;
		if (!want.has(part) && !want.has(mesh.parent?.name ?? '')) drop.push(mesh);
	});
	for (const d of drop) d.removeFromParent();
	// empty groups left behind
	const empties: THREE_NS.Object3D[] = [];
	root.traverse((ob) => { if (ob.type === 'Group' && ob !== root && ob.children.length === 0) empties.push(ob); });
	for (const e of empties) e.removeFromParent();

	// one skeleton for the whole figure: the clone gives every skinned part its own (4-10 bone
	// textures uploaded every frame); they all come from the kit's one skin, so they can share
	let skeleton: THREE_NS.Skeleton | null = null;
	root.traverse((ob) => {
		const sk = ob as THREE_NS.SkinnedMesh;
		if (!sk.isSkinnedMesh) return;
		if (!skeleton) skeleton = sk.skeleton;
		else if (sk.skeleton !== skeleton && sk.skeleton.bones.length === skeleton.bones.length) sk.bind(skeleton, sk.bindMatrix);
	});

	// materials, one set per character (textures are shared and cached)
	const owned: THREE_NS.Material[] = [];
	const cache = new Map<string, THREE_NS.Material>();
	const skin = SKIN[look.skin] ?? SKIN[3];
	const fab = look.fabric !== 'plain' && typeof document !== 'undefined' ? look.fabric : null;
	const topFabric = fab && FABRIC_TOPS.has(o.top) ? fab : null;
	const botFabric = fab && FABRIC_TOPS.has(o.top) && (look.bottom === 'iro' || look.bottom === 'skirt') ? fab : null;
	const topColor = o.swapTop ? '#334155' : look.topColor;
	// a warm rim on skin, stronger on the darker tones (they lost their shape against the light)
	const rimK = 0.05 + 0.2 * Math.max(0, 0.45 - lum(skin)) / 0.45;
	const rimColor = new THREE.Color(mixHex(skin, '#ffc89a', 0.6)).multiplyScalar(rimK);
	// KIT_REV 12 (style A, charstyle.ts): the face map, the height maps and the per-tone numbers; null (an older kit, a map
	// that did not load, ?kitstyle=off) draws as KIT_REV 11 did
	const stl: StyleKit | null = styleIn ? { ...styleIn, lite: opts.tier === 'low' } : null;
	const tone = stl ? skinTone(THREE, stl.m, skin) : null;
	const headBox = stl?.m.quant?.head ?? { c: [0, 0, 0] as [number, number, number], s: 1 };
	// closed parts draw their front only; open cloth keeps both sides (and a darker inside)
	const ONE_SIDED = new Set(['skin', 'lip', 'eye_white', 'iris', 'pupil']);
	const LINED = new Set(['top', 'robe', 'bottom', 'top_trim', 'bottom_trim', 'cloth_top', 'durag', 'stole', 'jersey', 'white', 'shirt_white', 'black', 'emb', 'hijab']);
	/** the roles style A edge-shades (a view-dependent darkening at the silhouette: folds read as form) */
	const CLOTH = new Set(['top', 'robe', 'bottom', 'top_trim', 'bottom_trim', 'hijab', 'cloth_top']);
	const make = (src: THREE_NS.Material, color: string | THREE_NS.Color | null, map: THREE_NS.Texture | null, vcol: boolean, st: Omit<PatchOpts, 'kind'> | null = null) => {
		const s = src as THREE_NS.MeshStandardMaterial;
		const base = color ? new THREE.Color(color) : s.color.clone();
		const role = roleOf(src.name);
		// a print or a weave takes the place of the colour; style A's face map multiplies it (the skin's own tone / 0.6)
		const tint = map && st?.paint === undefined ? new THREE.Color(0xffffff) : base;
		let m: THREE_NS.Material;
		if (role === 'catchlight') {
			// the eyes' catchlight: unlit, so no shading ever hides it (§4.4)
			m = new THREE.MeshBasicMaterial({ color: base, vertexColors: vcol });
		} else if (style === 'toon') {
			// skin and lips take the soft 3-band ramp (§4.4): the hard 2-band one read as facets on faces; style A draws every role with it
			const soft = role === 'skin' || role === 'lip' || !!stl;
			m = new THREE.MeshToonMaterial({ color: tint, map, gradientMap: soft ? softGradientMap(THREE) : gradientMap(THREE), vertexColors: vcol });
		} else {
			// the kit's own roughness (a satin durag, patent heels, glossy lenses), floored so nothing turns to chrome
			m = new THREE.MeshStandardMaterial({ color: tint, map, roughness: Math.max(0.2, s.roughness ?? 0.8), metalness: Math.min(0.6, s.metalness ?? 0), vertexColors: vcol });
		}
		m.name = src.name;
		const one = ONE_SIDED.has(role);
		m.side = one ? THREE.FrontSide : src.side;
		const lined = !one && src.side === THREE.DoubleSide && LINED.has(role);
		if (stl) {
			if (role !== 'catchlight') {
				const patch: PatchOpts = { kind: style === 'toon' ? 'toon' : 'soft', ...(st ?? {}), ...(CLOTH.has(role) ? { edge: stl.m.cloth.edge } : {}), ...(lined ? { lining: true } : {}) };
				if (patch.lining || patch.paint !== undefined || patch.warm || patch.rim || patch.sheen || patch.edge || patch.bump) patchStyle(THREE, m, patch);
			}
		} else tweak(m, lined, role === 'skin' && style === 'soft' ? rimColor : null);
		owned.push(m);
		return m;
	};
	const roleOf = (name: string) => name.split('.')[0].split('~')[0];
	/**
	 * the height map a part takes for a role, or undefined: hair, beards and the durag take theirs in head space (the cheap
	 * tier skips the normal perturbation); a tee's knit or jeans' twill in UV metres, where a cloth shows up close (the
	 * soft style's look editor and portraits: at a room's distance a weave is under a pixel)
	 */
	const bumpFor = (role: string, part: string): PatchOpts['bump'] | undefined => {
		const name = stl?.m.parts[part];
		const spec = name ? stl!.m.maps[name] : undefined;
		const tex = name ? stl!.maps[name] : undefined;
		if (!stl || !name || !spec || !tex) return undefined;
		if (spec.space === 'head') {
			if (role !== 'hair' && role !== 'durag') return undefined;
		} else if (!(role === 'top' || role === 'bottom') || style === 'toon' || stl.lite) return undefined;
		const scale = stl.lite && spec.space === 'head' ? 0 : spec.bump;
		if (scale <= 0 && spec.cavity <= 0) return undefined;
		return { tex, period: spec.period, scale, cavity: spec.cavity, space: spec.space, uvMetres: man.uvMetres ?? 0.32, head: headBox, lite: stl.lite };
	};
	/** skin, with style A's face map where the part has UVs (the body, the lids) */
	const skinMat = (src: THREE_NS.Material, uv: boolean) => {
		if (!stl || !tone) return make(src, skin, null, false);
		const face = uv ? stl.face : null;
		const patch: Omit<PatchOpts, 'kind'> = { warm: tone.warm, rim: new THREE.Color(...tone.rim), ...(face ? { paint: tone.paint, sheen: { ...tone.sheen, mask: 'alpha' as const } } : {}) };
		return make(src, face ? new THREE.Color(skin).multiplyScalar(1 / (stl.m.face.neutral || 0.6)) : skin, face, false, patch);
	};
	const matFor = (src: THREE_NS.Material, vcol: boolean, uv: boolean, part = ''): THREE_NS.Material | null => {
		const role = roleOf(src.name);
		const bump = bumpFor(role, part);
		const key = src.name + (vcol ? '|v' : '') + (uv ? '' : '|nouv') + (bump ? '|' + stl!.m.parts[part] : '');
		const hit = cache.get(key);
		if (hit) return hit;
		// a part without UVs (the slides' strap is 'top') takes the plain colour, not one pixel of a print
		const topFab = uv ? topFabric : null, botFab = uv ? botFabric : null;
		let m: THREE_NS.Material | null;
		switch (role) {
			case 'skin': {
				const region = src.name.split('.')[1];
				m = region && hidden.has(region) ? null : skinMat(src, uv);
				break;
			}
			case 'lip':
				m = stl && tone
					? make(src, new THREE.Color(lipColor(skin)).multiplyScalar(tone.lip.mul), null, vcol, { warm: tone.lip.warm, rim: new THREE.Color(...tone.lip.rim), sheen: { ...tone.lip.sheen, mask: 'const' } })
					: make(src, lipColor(skin), null, vcol);
				break;
			case 'hair':
				m = stl
					? make(src, hairTone(stl.m, look.hairColor), null, vcol, { rim: new THREE.Color(...stl.m.hair.rim), ...(bump ? { bump } : {}) })
					: make(src, look.hairColor, null, vcol);
				break;
			case 'brow': m = make(src, mixHex('#15100c', look.hairColor, 0.25), null, vcol); break;
			case 'stubble': m = make(src, mixHex(skin, look.hairColor, 0.55), null, vcol); break;
			case 'top': m = make(src, topFab ? null : topColor, topFab ? fabricTexture(THREE, topFab, look.topColor) : null, vcol, bump ? { bump } : null); break;
			case 'robe': m = make(src, topFab ? null : topColor, topFab ? fabricTexture(THREE, topFab, look.topColor, look.fabric === 'asooke' || look.fabric === 'stripes') : null, vcol); break;
			case 'top_trim': m = make(src, shade(topColor, 0.72), null, vcol); break;
			case 'emb': m = make(src, mixHex(shade(topColor, 1.35), '#e8c55a', 0.55), null, vcol); break;
			case 'bottom': {
				// style A brightened the denim a little (the twill's fade reads darker than the flat colour did)
				const denim = !!stl && !botFab && part.startsWith('bottom_jeans');
				m = make(src, botFab ? null : denim ? new THREE.Color(look.bottomColor).multiplyScalar(1.15) : look.bottomColor, botFab ? fabricTexture(THREE, botFab, look.bottomColor) : null, vcol, bump ? { bump } : null);
				break;
			}
			case 'bottom_trim': m = make(src, shade(look.bottomColor, 0.78), null, vcol); break;
			// the gele and the fila cap: woven aso-oke in the top's colour when the top itself is plain (a plain one
			// read as a chef's hat)
			case 'cloth_top': {
				const cf = topFab ?? (uv && typeof document !== 'undefined' ? 'asooke' : null);
				m = make(src, cf ? null : look.topColor, cf ? fabricTexture(THREE, cf, look.topColor) : null, vcol);
				break;
			}
			// the durag is its own satin in the hair colour (on the top's colour a white shirt made it a bandage); style A:
			// long soft ripples and a faint sheen
			case 'durag':
				m = make(src, look.hairColor, null, vcol, stl ? { ...(bump ? { bump } : {}), sheen: { color: [0.03, 0.03, 0.032], shininess: 40, lo: 0.25, hi: 0.8, mask: 'const' } } : null);
				break;
			case 'beanie': m = make(src, o.autoBeanie ? '#be123c' : '#334155', null, vcol); break;
			// the hijab and the khimar: the Look's own scarf colour, or a print in it
			case 'hijab': {
				const hc = look.hijabColor ?? HIJAB_DEFAULT;
				const hf = uv && typeof document !== 'undefined' && look.hijabFabric && look.hijabFabric !== 'plain' ? look.hijabFabric : null;
				m = make(src, hf ? null : hc, hf ? fabricTexture(THREE, hf, hc) : null, vcol);
				break;
			}
			default: m = make(src, null, null, vcol);
		}
		if (m) cache.set(key, m);
		return m;
	};
	const dress = (mesh: THREE_NS.Mesh, part = '') => {
		const vcol = !!mesh.geometry.getAttribute('color');
		// the merged body: only the skin regions that show, one draw call
		if (mesh.geometry.userData.body) {
			mesh.geometry = bodyGeometry(THREE, mesh.geometry, hidden);
			const src = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE_NS.Material;
			const key = 'skin|body';
			let m = cache.get(key);
			if (!m) { m = skinMat(src, !!mesh.geometry.getAttribute('uv')); cache.set(key, m); }
			mesh.material = m;
			mesh.castShadow = shadow;
			mesh.receiveShadow = false;
			return;
		}
		const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
		const uv = !!mesh.geometry.getAttribute('uv');
		const out = mats.map((m) => matFor(m, vcol, uv, part));
		if (out.some((m) => m === null)) {
			mesh.visible = false;
			return;
		}
		mesh.material = Array.isArray(mesh.material) ? (out as THREE_NS.Material[]) : out[0]!;
		mesh.castShadow = shadow;
		mesh.receiveShadow = false;
	};
	// morph targets: the face shape; 'tuck' (long bottoms inside boots); 'sit' (every garment drapes over
	// the lap and the seat, blended in with the sit clip; see syncSit)
	const sitMorphs: [THREE_NS.Mesh, number][] = [];
	// the floor correctives (KIT_REV 9, manifest.poseKeys): driven by the clips that turn them on, see syncSit
	const poseMorphs = new Map<string, [THREE_NS.Mesh, number][]>();
	const shape = (mesh: THREE_NS.Mesh) => {
		const dict = mesh.morphTargetDictionary;
		if (!dict || !mesh.morphTargetInfluences) return;
		for (const [k, i] of Object.entries(dict)) {
			if (k === 'tuck') mesh.morphTargetInfluences[i] = o.shoes === 'boots' ? 1 : 0;
			// a covering's keys (KIT_REV 10): clear of the top worn under it (and, seated, of that top's own seated shape),
			// over the glasses
			else if (k.includes('~')) {
				mesh.morphTargetInfluences[i] = 0;
				const [need, drv] = k.split('~');
				if (need === `top_${o.top}` && drv === 'sit') sitMorphs.push([mesh, i]);
			} else if (k.startsWith('top_')) mesh.morphTargetInfluences[i] = k === `top_${o.top}` ? 1 : 0;
			else if (k === 'glasses') mesh.morphTargetInfluences[i] = look.glasses !== 'noGlasses' ? 1 : 0;
			else if (k === 'sit') { mesh.morphTargetInfluences[i] = 0; sitMorphs.push([mesh, i]); }
			else if (man.poseKeys?.[k]) {
				mesh.morphTargetInfluences[i] = 0;
				if (!poseMorphs.has(k)) poseMorphs.set(k, []);
				poseMorphs.get(k)!.push([mesh, i]);
			} else mesh.morphTargetInfluences[i] = k === `face_${look.face}` ? 1 : 0;
		}
	};
	root.traverse((ob) => {
		const mesh = ob as THREE_NS.Mesh;
		if (!mesh.isMesh) return;
		// (the kit object a mesh belongs to: a garment's own name, which style A's maps are keyed by)
		dress(mesh, mesh.parent && !(mesh.parent as THREE_NS.Bone).isBone && mesh.parent !== root && want.has(mesh.parent.name) ? mesh.parent.name : mesh.name);
		shape(mesh);
	});

	// the head kit hangs from the anchor under the Head bone
	const anchor = findAnchor(root);
	const headParts: string[] = [man.face.eyeballs, man.face.eyes[look.eyes + (sex === 'f' ? '_f' : '')], man.face.brows[look.brows], man.face.mouths[look.mouth]];
	const hatted = o.hat !== 'none' || o.board;
	if (o.gele || geleFallback) headParts.push(...man.hair.gele.full);
	else if (wrapName) {
		// no hair under a covering (it hides every hairstyle whole: none can come through it)
	} else {
		const key = look.hair === 'gele' ? 'lowcut' : look.hair;
		const hv = man.hair[key];
		headParts.push(...((hatted ? (hv?.hats?.[o.hat !== 'none' ? o.hat : 'board'] ?? hv?.hatted) : hv?.full) ?? []));
	}
	if (o.hat !== 'none' && !o.wrap) headParts.push(...(man.hats[o.hat] ?? []));
	if (o.board) headParts.push(...(man.hats.board ?? []));
	if (sex === 'm' && look.beard !== 'none' && !o.wrap) headParts.push(...(man.beards[look.beard] ?? []));
	// (under a covering: the pair whose arms end under its edge)
	if (look.glasses !== 'noGlasses') headParts.push(...((wrapName ? man.glassesWrap?.[look.glasses] : undefined) ?? man.glasses[look.glasses] ?? []));
	if (look.jewelry === 'earrings' && man.jewelry.earrings?.head && !o.wrap) headParts.push(man.jewelry.earrings.head);
	const host: THREE_NS.Object3D = anchor ?? root;
	for (const name of headParts) {
		const src = name ? kit.head.get(name) : undefined;
		if (!src) {
			// a missing part would otherwise just not show (a bald head, no eyes)
			if (dev) console.warn(`character kit: head part ${name || '(none)'} missing for`, lookKey(look));
			continue;
		}
		const part = src.clone(true);
		part.traverse((ob) => {
			const mesh = ob as THREE_NS.Mesh;
			if (!mesh.isMesh) return;
			dress(mesh, name);
			shape(mesh);
		});
		host.add(part);
	}

	// stand on the shoes' soles; scale to the avatar's size
	root.position.y = liftFor(man, sex, o.shoes);
	const outer = new THREE.Group();
	outer.name = 'character';
	outer.add(root);
	const k = (REF / man.height.m) * (opts.scale ?? 1);
	outer.scale.setScalar(k);
	outer.userData.cold = o.cold;
	outer.userData.kind = 'kit';

	// animation
	const mixer = new THREE.AnimationMixer(root);
	const clips = new Map<string, THREE_NS.AnimationClip>();
	for (const c of gltf.animations) clips.set(c.name, c);
	const rest: ClipName = o.cold ? 'shiver' : 'idle';
	const has = (name: string) => clips.has(name);
	let current: THREE_NS.AnimationAction | null = null;
	let once: { action: THREE_NS.AnimationAction; until: number; fade: number; then: ClipName } | null = null;
	let time = 0;
	let wanted: ClipName = rest;
	let playing: ClipName = rest;
	const play = (nameIn: string, fade = 0.25): ClipName => {
		const name = (isClipName(nameIn) ? nameIn : 'idle') as ClipName;
		// a clip the kit does not have yet plays its fallback (§4.2); a non-sim clip name plays as is when present
		const real = isClipName(nameIn) ? resolveClip(name, has) : clips.has(nameIn) ? (nameIn as ClipName) : resolveClip('idle', has);
		wanted = name;
		const clip = clips.get(real);
		once = null;
		if (!clip) return playing;
		const next = mixer.clipAction(clip);
		playing = real;
		if (current === next) return real;
		next.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).play();
		if (current) current.crossFadeTo(next, fade, false);
		current = next;
		return real;
	};
	const playOnce = (name: ClipName, fade = 0.25, then: ClipName = rest): ClipName => {
		const real = play(name, fade);
		const clip = clips.get(real);
		// back to `then` a fade before the clip ends, so it never visibly restarts; a fallback runs the spec's length
		const len = has(name) ? (clip?.duration ?? CLIPS[name].seconds) : CLIPS[name].seconds;
		if (current) once = { action: current, until: time + Math.max(0.3, len - fade), fade, then };
		return real;
	};
	const head = root.getObjectByName('Head') ?? null;
	const qNod = new THREE.Quaternion();
	/** the nod applied last frame, undone before the mixer runs (a clip that does not key the head would keep it) */
	let nodAt = 0;
	/** every seated clip drives the 'sit' corrective (they share sit's legs: thighs, knees, shins, hip drop) */
	const SEATED = ['sit', 'sitEat', 'sitType', 'ride'];
	const sitWeight = () => {
		if (!sitMorphs.length) return 0;
		let w = 0;
		for (const n of SEATED) {
			const a = clips.get(n);
			if (!a) continue;
			const act = mixer.existingAction(a);
			if (act && act.isRunning()) w += act.getEffectiveWeight();
		}
		return Math.min(1, w);
	};
	// the legs' and the hull bones' rest rotations (taken before any clip plays), for syncSit
	const restOf = (n: string) => {
		const bone = root.getObjectByName(n);
		return bone ? { bone, rest: bone.quaternion.clone() } : null;
	};
	const hull = (['Skirt_F', 'Skirt_FL', 'Skirt_B', 'Skirt_BL'] as const).map(restOf);
	const legs = hull.every(Boolean) ? (['UpperLeg_L', 'UpperLeg_R', 'LowerLeg_L', 'LowerLeg_R'] as const).map(restOf) : [];
	const qRel = new THREE.Quaternion();
	const qHull = new THREE.Quaternion();
	const xAxis = new THREE.Vector3(1, 0, 0);
	const yAxis = new THREE.Vector3();
	/** a leg bone's forward swing about its own X axis (the hip hinge; for a shin the knee, bent < 0) */
	const swing = (t: (typeof legs)[number]) => {
		if (!t) return 0;
		qRel.copy(t.rest).invert().multiply(t.bone.quaternion);
		yAxis.set(0, 1, 0).applyQuaternion(qRel);
		return Math.atan2(yAxis.z, yAxis.y);
	};
	const book = bookName ? root.getObjectByName(bookName) ?? null : null;
	if (book) book.visible = false;
	const syncSit = () => {
		if (sitMorphs.length) {
			const w = sitWeight();
			for (const [m, i] of sitMorphs) m.morphTargetInfluences![i] = w;
		}
		// the floor correctives: each key's weight is its clips' curves at their own time, by the square of how much
		// each plays (a corrective fits its own pose only: through a cross-fade to another clip it eases out early)
		for (const [k, list] of poseMorphs) {
			let w = 0;
			for (const [name, pts] of Object.entries(man.poseKeys![k])) {
				const a = clips.get(name);
				const act = a ? mixer.existingAction(a) : null;
				if (act && act.isRunning()) { const e = act.getEffectiveWeight(); w += e * e * curveAt(pts, act.time); }
			}
			w = Math.min(1, w);
			for (const [m, i] of list) m.morphTargetInfluences![i] = w;
		}
		// the book shows while readSeated holds it (from half way into its fade)
		if (book) {
			const a = clips.get('readSeated');
			const act = a ? mixer.existingAction(a) : null;
			book.visible = !!act && act.isRunning() && act.getEffectiveWeight() > 0.5;
		}
		// the hull bones follow the legs every frame (after the mixer has posed them)
		if (legs.length === 4 && legs.every(Boolean)) {
			const a = hullAngles(swing(legs[0]), swing(legs[1]), swing(legs[2]), swing(legs[3]));
			hull.forEach((h, i) => h!.bone.quaternion.copy(h!.rest).multiply(qHull.setFromAxisAngle(xAxis, a[i])));
		}
	};
	const startClip = opts.clip ?? rest;
	play(startClip, 0);
	const phase = opts.phase ?? phaseOf(lookKey(look, opts.winter, opts.coat));
	mixer.update((clips.get(startClip)?.duration ?? 2) * (((phase % 1) + 1) % 1));
	syncSit();

	// culling: each skinned part gets a generous sphere from its rest pose (computed once per part,
	// shared by every figure); the head parts are rigid and cull by their own bounds
	root.updateMatrixWorld(true);
	root.traverse((ob) => {
		const sk = ob as THREE_NS.SkinnedMesh;
		if (!sk.isMesh) return;
		if (!sk.isSkinnedMesh) { sk.frustumCulled = true; return; }
		let sp = spheres.get(sk.geometry);
		if (!sp) {
			sk.computeBoundingSphere();
			sp = sk.boundingSphere!.clone();
			sp.radius = sp.radius * 1.25 + 0.45;
			spheres.set(sk.geometry, sp);
		}
		sk.boundingSphere = sp;
		sk.frustumCulled = true;
	});

	// cold breath when there is no coat
	const puffs: THREE_NS.Sprite[] = [];
	if (o.cold && typeof document !== 'undefined' && anchor) {
		for (const [i, x, y, z, size, alpha] of [[0, 0.02, -0.09, -0.14, 0.05, 0.45], [1, 0.08, -0.085, -0.2, 0.08, 0.5], [2, 0.15, -0.075, -0.25, 0.1, 0.4]] as const) {
			const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(THREE), transparent: true, opacity: alpha, depthWrite: false }));
			owned.push(sp.material);
			sp.position.set(x, y, -z);
			sp.scale.setScalar(size);
			sp.userData = { base: sp.position.clone(), phase: i / 3, size, alpha };
			anchor.add(sp);
			puffs.push(sp);
		}
	}
	return {
		root: outer,
		mixer,
		look,
		rest,
		head: anchor,
		clips: [...clips.keys()],
		play,
		playOnce,
		has,
		get wanted() { return wanted; },
		setRate(r: number) { mixer.timeScale = Number.isFinite(r) && r > 0 ? r : 1; },
		pose: kitPose(man.poses?.[sex] ?? man),
		lift: liftFor(man, sex, o.shoes),
		unit: k,
		bone: (n: string) => root.getObjectByName(n) ?? null,
		update(dt: number) {
			time += dt;
			if (head && nodAt) { head.quaternion.multiply(qNod.setFromAxisAngle(xAxis, -nodAt)); nodAt = 0; }
			mixer.update(dt);
			if (once && time >= once.until) {
				const f = once.fade, then = once.then;
				once = null;
				play(then, f);
			}
			// a talking, browsing or cooking clip the kit lacks: idle with a 0.6 Hz, 4° nod (§4.2)
			if (head && wanted !== playing && NOD_FALLBACK.has(wanted)) {
				nodAt = 0.0698 * Math.sin(time * Math.PI * 2 * 0.6);
				head.quaternion.multiply(qNod.setFromAxisAngle(xAxis, nodAt));
			}
			syncSit();
			for (const p of puffs) {
				const u = (time * 0.6 + (p.userData.phase as number)) % 1;
				const b = p.userData.base as THREE_NS.Vector3;
				p.position.set(b.x + u * 0.05, b.y + u * 0.03, b.z + u * 0.06);
				p.scale.setScalar((p.userData.size as number) * (0.6 + u));
				(p.material as THREE_NS.SpriteMaterial).opacity = (p.userData.alpha as number) * Math.sin(Math.PI * u);
			}
		},
		dispose() {
			mixer.stopAllAction();
			mixer.uncacheRoot(root);
			outer.removeFromParent();
			// geometry and textures are shared with the kit; materials and the skeleton are this character's
			for (const m of owned) m.dispose();
			const seen = new Set<THREE_NS.Skeleton>();
			root.traverse((ob) => {
				const sk = ob as THREE_NS.SkinnedMesh;
				if (sk.isSkinnedMesh && !seen.has(sk.skeleton)) { seen.add(sk.skeleton); sk.skeleton.dispose(); }
			});
		}
	};
}

function findAnchor(root: THREE_NS.Object3D): THREE_NS.Object3D | null {
	let hit: THREE_NS.Object3D | null = null;
	root.traverse((ob) => {
		if (!hit && ob.name.startsWith('head_anchor')) hit = ob;
	});
	return hit;
}

const puffs = new WeakMap<object, THREE_NS.CanvasTexture>();
function puffTexture(THREE: Three) {
	let t = puffs.get(THREE);
	if (!t) {
		const c = document.createElement('canvas');
		c.width = c.height = 64;
		const g = c.getContext('2d')!;
		const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
		grd.addColorStop(0, 'rgba(240,248,255,1)');
		grd.addColorStop(0.5, 'rgba(240,248,255,0.55)');
		grd.addColorStop(1, 'rgba(240,248,255,0)');
		g.fillStyle = grd;
		g.fillRect(0, 0, 64, 64);
		t = new THREE.CanvasTexture(c);
		t.colorSpace = THREE.SRGBColorSpace;
		puffs.set(THREE, t);
	}
	return t;
}

// ---------------------------------------------------------------- when to use the kit

/*
 * KIT_REV (kitrev.ts, re-exported above) is bumped when the kit's look changes: cached kit portraits are
 * keyed by it, and the "kit loaded before" flag (which lets a slow or data-saving connection still use a
 * kit the browser has) too.
 */
const OK_KEY = 'japa:kit:ok', FAIL_KEY = 'japa:kit:fail', MODE_KEY = 'japa:kit';

export interface KitVerdict {
	use: boolean;
	/** the kit loaded on this browser before (so it is most likely in the HTTP cache) */
	cached: boolean;
	reason: 'ok' | 'server' | 'off' | 'low-end' | 'slow-net' | 'save-data' | 'failed' | 'software-gl';
}
const sget = (st: () => Storage, k: string) => { try { return st().getItem(k); } catch { return null; } };
const sset = (st: () => Storage, k: string, v: string) => { try { st().setItem(k, v); } catch { /* storage blocked */ } };

/**
 * Whether to show the Blender characters or the procedural avatar (the automatic fallback): not
 * on a low-end device or a software-rendered WebGL (noteRenderer), not on a 2G or data-saving
 * connection unless the kit is already here, and not after it failed twice this session. ?kit=off / ?kit=on (or localStorage 'japa:kit') force it.
 */
export function kitPolicy(): KitVerdict {
	if (typeof window === 'undefined' || typeof navigator === 'undefined') return { use: false, cached: false, reason: 'server' };
	let mode = sget(() => localStorage, MODE_KEY);
	try { mode = new URLSearchParams(location.search).get('kit') ?? mode; } catch { /* no location */ }
	const cached = sget(() => localStorage, OK_KEY) === KIT_REV;
	if (mode === 'off' || mode === '0') return { use: false, cached, reason: 'off' };
	if (mode === 'on' || mode === '1') return { use: true, cached, reason: 'ok' };
	if (Number(sget(() => sessionStorage, FAIL_KEY) ?? 0) >= 2) return { use: false, cached, reason: 'failed' };
	if (softwareGl) return { use: false, cached, reason: 'software-gl' };
	const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } };
	if ((n.deviceMemory ?? 8) <= 2 || (n.hardwareConcurrency ?? 8) <= 2) return { use: false, cached, reason: 'low-end' };
	if (!cached && n.connection?.saveData) return { use: false, cached, reason: 'save-data' };
	if (!cached && /(^|-)2g$/.test(n.connection?.effectiveType ?? '')) return { use: false, cached, reason: 'slow-net' };
	return { use: true, cached, reason: 'ok' };
}
let softwareGl = false;
/**
 * Call with each WebGL renderer that will show characters: on a software rasteriser (SwiftShader,
 * llvmpipe: a blocklisted GPU or a headless browser) an always-animating skinned figure makes the
 * whole page crawl, so the session stays on the procedural avatar.
 */
export function noteRenderer(renderer: { getContext(): WebGLRenderingContext | WebGL2RenderingContext }) {
	if (softwareGl) return;
	try {
		const gl = renderer.getContext();
		const ext = gl.getExtension('WEBGL_debug_renderer_info');
		const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
		if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)) softwareGl = true;
	} catch { /* no context: nothing to learn */ }
}
/** a character built: the kit is here (most likely cached from now on) */
export function noteKitOk() { if (typeof window !== 'undefined' && sget(() => localStorage, OK_KEY) !== KIT_REV) sset(() => localStorage, OK_KEY, KIT_REV); }
/** the kit failed to load or build; twice in a session and this session stays on the procedural avatar */
export function noteKitFailed() { if (typeof window !== 'undefined') sset(() => sessionStorage, FAIL_KEY, String(Number(sget(() => sessionStorage, FAIL_KEY) ?? 0) + 1)); }

export class KitTimeout extends Error {}

/** bodies that have built a character on this THREE (the kit is here for them: building is instant) */
const readyBodies = new WeakMap<object, Set<Body>>();
/** a wait that timed out while the kit was still loading: further stills do not wait for it again */
const slowKit = new WeakSet<object>();

/** buildCharacter with a deadline; a character that arrives after it is disposed, not leaked */
export function buildCharacterWithin(THREE: Three, look: Partial<Look> | null | undefined, opts: CharacterOpts, ms: number): Promise<Character> {
	const sex = normalizeLook(look).body;
	return new Promise((resolve, reject) => {
		let late = false;
		const t = setTimeout(() => { late = true; slowKit.add(THREE); reject(new KitTimeout('character kit: too slow')); }, ms);
		buildCharacter(THREE, look, opts).then(
			(ch) => {
				noteKitOk();
				const set = readyBodies.get(THREE) ?? new Set<Body>();
				set.add(sex);
				readyBodies.set(THREE, set);
				if (late) ch.dispose();
				else { clearTimeout(t); resolve(ch); }
			},
			(e) => { noteKitFailed(); if (!late) { clearTimeout(t); reject(e); } }
		);
	});
}
/** whether a character of this body builds at once (its part of the kit has loaded) */
export const kitReadyFor = (THREE: Three, sex: Body) => !!readyBodies.get(THREE)?.has(sex);

export interface Figure {
	root: THREE_NS.Object3D;
	kind: 'kit' | 'avatar';
	character: Character | null;
	dispose(): void;
}

/** frees a procedural avatar's own geometry and materials (shared textures such as the jersey stay cached) */
export function disposeAvatar(fig: THREE_NS.Object3D) {
	fig.removeFromParent();
	fig.traverse((o) => {
		const m = o as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void; userData?: { shared?: boolean } } | { dispose(): void; userData?: { shared?: boolean } }[] };
		m.geometry?.dispose();
		// a baked figure uses the shared kind materials (toon.ts): those stay
		for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) if (!x.userData?.shared) x.dispose();
	});
}

/**
 * A dressed figure for a still or a stage: the Blender character when the policy allows it and it
 * arrives within `wait` ms, otherwise the procedural avatar (buildAvatar), which always works.
 */
export async function buildFigure(THREE: Three, look: Partial<Look> | null | undefined, opts: CharacterOpts & { wait?: number; kit?: boolean; lod?: 'high' | 'low'; merge?: boolean; keepArms?: boolean } = {}): Promise<Figure> {
	const policy = kitPolicy();
	// once a wait has timed out, stills that follow (a board of faces) do not each wait again while
	// the kit is still on its way: they take the procedural avatar until it is here
	const skip = slowKit.has(THREE) && !kitReadyFor(THREE, normalizeLook(look).body);
	if (skip) loadCharacterKit(THREE).then((k) => k.body(normalizeLook(look).body)).then(() => slowKit.delete(THREE), () => {});
	if (opts.kit !== false && policy.use && !skip) {
		try {
			const ch = await buildCharacterWithin(THREE, look, opts, opts.wait ?? (policy.cached ? 5000 : 3000));
			return { root: ch.root, kind: 'kit', character: ch, dispose: () => ch.dispose() };
		} catch { /* the procedural avatar below */ }
	}
	const raw = buildAvatar(THREE, look, { winter: opts.winter, coat: opts.coat, scale: opts.scale, castShadow: opts.castShadow ?? false, lod: opts.lod, ...(opts.barefoot ? { barefoot: true } : {}) });
	// merge: the full avatar's ~30 parts baked into at most three meshes plus its printed fabric (a stage of several figures)
	const fig = opts.merge && opts.lod !== 'low' ? mergeAvatar(THREE, raw, !!opts.keepArms) : raw;
	fig.userData.kind = 'avatar';
	return { root: fig, kind: 'avatar', character: null, dispose: () => disposeAvatar(fig) };
}

/**
 * bakes a procedural avatar (roomshot.standOwner's way): prints and textured parts stay, the rest becomes ≤ 3 vertex-coloured
 * meshes. keepArms (WORK-SPEC §2.4, your own figure on shift on the low tier): the `armL` and `armR` shoulder pivots stay
 * out of the body's bake, each baked on its own into one mesh under a pivot of the same name and place, so actor.ts can
 * turn them to its arm key poses (+2 draw calls)
 */
function mergeAvatar(THREE: Three, raw: THREE_NS.Group, keepArms = false): THREE_NS.Group {
	const mats = new Set<THREE_NS.Material>();
	const scale = raw.scale.x;
	raw.scale.setScalar(1);
	const arms: THREE_NS.Group[] = [];
	if (keepArms) {
		raw.updateMatrixWorld(true);
		for (const name of ['armL', 'armR']) {
			const p = raw.getObjectByName(name);
			if (!p || p.parent !== raw) continue;
			p.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) mats.add(m.material as THREE_NS.Material); });
			// baked in the pivot's own frame, then hung from a pivot at the shoulder like the original
			const baked = bake(THREE, p as THREE_NS.Group, { ao: false, castShadow: false });
			raw.remove(p);
			baked.name = name;
			baked.position.copy(p.position);
			baked.rotation.copy(p.rotation);
			baked.userData.arm = name === 'armL' ? 'L' : 'R';
			arms.push(baked);
		}
	}
	raw.traverse((o) => {
		const m = o as THREE_NS.Mesh;
		if (!m.isMesh) return;
		const mat = m.material as THREE_NS.MeshToonMaterial;
		mats.add(mat);
		if (mat.map) m.userData.keep = true;
		else if (mat.type === 'MeshBasicMaterial') m.userData.mk = 'o';
	});
	const fig = bake(THREE, raw, { ao: false, castShadow: false });
	const used = new Set<THREE_NS.Material>();
	fig.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) used.add(m.material as THREE_NS.Material); });
	for (const a of arms) a.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) used.add(m.material as THREE_NS.Material); });
	for (const m of mats) if (!used.has(m)) m.dispose();
	for (const a of arms) fig.add(a);
	fig.scale.setScalar(scale);
	fig.userData.cold = raw.userData.cold;
	return fig;
}

// ---------------------------------------------------------------- coverage

export interface Coverage {
	covered: Record<string, string[]>;
	missing: Record<string, string[]>;
	notes: string[];
}

/** which Look options the kit covers (pass the loaded manifest, or get the build's own list) */
export function characterCoverage(manifest?: Pick<Manifest, 'tops' | 'bottoms' | 'shoes' | 'hats' | 'glasses' | 'jewelry' | 'hair' | 'beards' | 'face' | 'wraps'>): Coverage {
	const covered: Record<string, string[]> = {};
	const missing: Record<string, string[]> = {};
	const check = (name: string, keys: string[], has: (k: string) => boolean) => {
		covered[name] = keys.filter(has);
		missing[name] = keys.filter((k) => !has(k));
	};
	const slotKeys = (s: Slot) => Object.entries(WARDROBE).filter(([, w]) => w.slot === s).map(([k]) => k);
	const bodies = (k: string): Body[] => (WARDROBE[k]?.body ? [WARDROBE[k].body!] : ['m', 'f']);
	const m = manifest;
	const inTable = (t: Record<string, Partial<Record<Body, string>>> | undefined, k: string) => !!t && bodies(k).every((b) => !!t[k]?.[b]);
	check('top', slotKeys('top'), (k) => (m ? inTable(m.tops, k) : true));
	check('bottom', slotKeys('bottom'), (k) => (m ? inTable(m.bottoms, k) : true));
	check('shoes', slotKeys('shoes'), (k) => (m ? inTable(m.shoes, k) : true));
	check('hat', slotKeys('hat'), (k) => k === 'none' || (m ? (isWrap(k) ? inTable(m.wraps, k) : !!m.hats[k]) : true));
	check('glasses', slotKeys('glasses'), (k) => k === 'noGlasses' || (m ? !!m.glasses[k] : true));
	check('jewelry', slotKeys('jewelry'), (k) => k === 'noJewelry' || (m ? !!(k === 'earrings' ? m.jewelry.earrings?.head : inTable(m.jewelry, k)) : true));
	check('hair', Object.keys(HAIRSTYLES), (k) => (m ? !!m.hair[k] : true));
	check('beard', Object.keys(BEARDS), (k) => k === 'none' || (m ? !!m.beards[k] : true));
	check('eyes', Object.keys(EYES), (k) => (m ? !!m.face.eyes[k] && !!m.face.eyes[k + '_f'] : true));
	check('brows', Object.keys(BROWS), (k) => (m ? !!m.face.brows[k] : true));
	check('mouth', Object.keys(MOUTHS), (k) => (m ? !!m.face.mouths[k] : true));
	check('face', Object.keys(FACES), () => true);
	check('fabric', Object.keys(FABRICS), () => true);
	check('skin', SKIN.map((_, i) => String(i)), () => true);
	return {
		covered,
		missing,
		notes: [
			'face shapes are morph targets (round is the base); hair and hats need none (the morphs stay below the eyes)',
			'skin, hair, top and bottom colours are tints; fabric prints come from toon.ts fabricTexture on UVs laid out in metres',
			'the Super Eagles jersey keeps its own green and white (like the old avatar); the cap, bucket hat, crown and shoes keep theirs',
			'winter: the coat swaps in the puffer, boots and (without a hat or gele) a red beanie; without a coat the figure shivers and breathes out puffs',
			'a hat squashes volume hair (afro, puff, curls, bun, waves, cornrows) to a short cap; locs, braids, long weave, ponytail and durag stay; a hat takes the gele off',
			'the hijab and the khimar are skinned to the body (hat slot): no hair, beard, earrings or neck chain under them, their own colour or print (hijabColor, hijabFabric), shaped clear of the top worn under them and corrected in the poses that need it'
		]
	};
}
