/**
 * Shared toon helpers: the 3-step gradient map, colour shading, the fabric prints, cached toon
 * materials and `bake()`, which merges a procedural model into at most three vertex-coloured
 * meshes (opaque toon, glass, emissive) with a fake ambient-occlusion term baked into the colours.
 * Moved out of avatar.ts (same output), which now imports them from here.
 * Three.js is always passed in, so this module never pulls it into a chunk by itself.
 */
import type * as THREE_NS from 'three';
import type { FabricKey } from './avatar.ts';

export type Three = typeof THREE_NS;
/** material kind used when merging: opaque toon (vertex colour), glass, emissive */
export type Mk = 'o' | 'g' | 'e';

/** canvas painters need a DOM; on the server (or in a Node smoke test) they return null */
export const hasCanvas = () => typeof document !== 'undefined';

const gradients = new WeakMap<object, THREE_NS.DataTexture>();
export function gradientMap(THREE: Three) {
	let g = gradients.get(THREE);
	if (!g) {
		g = new THREE.DataTexture(new Uint8Array([96, 178, 255]), 3, 1, THREE.RedFormat);
		g.minFilter = THREE.NearestFilter;
		g.magFilter = THREE.NearestFilter;
		g.generateMipmaps = false;
		g.needsUpdate = true;
		gradients.set(THREE, g);
	}
	return g;
}

const softGradients = new WeakMap<object, THREE_NS.DataTexture>();
/**
 * The soft ramp for skin (docs/SIM-SPEC.md §4.4): the same three bands as gradientMap, but each step
 * eases over 15 % of the light range (smoothstep), so a face's low-poly facets do not read as hard
 * edges. 64 texels, linear filtering.
 */
export function softGradientMap(THREE: Three) {
	let g = softGradients.get(THREE);
	if (!g) {
		const n = 64, bands = [96, 178, 255], edges = [1 / 3, 2 / 3], w = 0.15;
		const data = new Uint8Array(n);
		for (let i = 0; i < n; i++) {
			const t = (i + 0.5) / n;
			let v = bands[0];
			for (let e = 0; e < edges.length; e++) {
				const u = Math.min(1, Math.max(0, (t - (edges[e] - w / 2)) / w));
				v += (bands[e + 1] - bands[e]) * u * u * (3 - 2 * u);
			}
			data[i] = Math.round(v);
		}
		g = new THREE.DataTexture(data, n, 1, THREE.RedFormat);
		g.minFilter = THREE.LinearFilter;
		g.magFilter = THREE.LinearFilter;
		g.generateMipmaps = false;
		g.needsUpdate = true;
		softGradients.set(THREE, g);
	}
	return g;
}

export const shade = (h: string, f: number) => {
	const n = parseInt(h.slice(1), 16);
	const c = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 1 ? v + (255 - v) * (f - 1) : v * f)));
	return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
};
export const accent = (h: string) => {
	const n = parseInt(h.slice(1), 16);
	const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
	return `#${[b, r, g].map((v) => Math.max(40, v).toString(16).padStart(2, '0')).join('')}`;
};

/** base colours the fabric prints are drawn on (the wallpaper table in HOME-SPEC §3.3) */
export const FABRIC_BASE: Record<FabricKey, string> = { plain: '#c9a227', ankara: '#e0782b', adire: '#2f4b8a', asooke: '#7c2d12', stripes: '#0f766e' };

const fabricCache = new Map<string, THREE_NS.CanvasTexture>();
/** a repeating fabric print drawn on a canvas (browser only: guard with hasCanvas()) */
export function fabricTexture(THREE: Three, fabric: FabricKey, base: string, vertical = false) {
	const key = `${fabric}|${base}|${vertical ? 'v' : 'h'}`;
	const hit = fabricCache.get(key);
	if (hit) return hit;
	const c = document.createElement('canvas');
	c.width = c.height = 128;
	paintFabric(c.getContext('2d')!, fabric, base);
	const t = new THREE.CanvasTexture(c);
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.repeat.set(2, 2);
	if (vertical) { t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; }
	t.colorSpace = THREE.SRGBColorSpace;
	fabricCache.set(key, t);
	return t;
}
/** one 128² repeat of a fabric print at the context's origin (the piece atlas draws it 2×2 into a tile) */
export function paintFabric(g: CanvasRenderingContext2D, fabric: FabricKey, base: string) {
	const a1 = accent(base), a2 = shade(base, 1.55), dark = shade(base, 0.45);
	if (fabric === 'ankara') {
		g.fillStyle = base; g.fillRect(0, 0, 128, 128);
		for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
			const cx = x * 64 + 32 + (y % 2) * 0, cy = y * 64 + 32;
			g.fillStyle = a1; g.beginPath(); g.arc(cx, cy, 24, 0, Math.PI * 2); g.fill();
			g.fillStyle = a2; g.beginPath(); g.arc(cx, cy, 15, 0, Math.PI * 2); g.fill();
			g.fillStyle = dark; g.beginPath(); g.arc(cx, cy, 7, 0, Math.PI * 2); g.fill();
			g.fillStyle = a2;
			g.beginPath(); g.moveTo(x * 64, y * 64); g.lineTo(x * 64 + 8, y * 64); g.lineTo(x * 64, y * 64 + 8); g.fill();
		}
	} else if (fabric === 'adire') {
		g.fillStyle = shade(base, 0.55); g.fillRect(0, 0, 128, 128);
		g.strokeStyle = '#e8eefc'; g.lineWidth = 3;
		for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
			const cx = x * 64 + 32, cy = y * 64 + 32;
			for (const r of [6, 13, 20]) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); }
		}
		g.lineWidth = 2;
		for (let i = 0; i < 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 8, 128); g.globalAlpha = 0.35; g.stroke(); g.globalAlpha = 1; }
	} else if (fabric === 'asooke') {
		for (let y = 0; y < 128; y += 16) {
			g.fillStyle = base; g.fillRect(0, y, 128, 10);
			g.fillStyle = '#d4af37'; g.fillRect(0, y + 10, 128, 3);
			g.fillStyle = dark; g.fillRect(0, y + 13, 128, 3);
		}
	} else if (fabric === 'stripes') {
		for (let x = 0; x < 128; x += 16) { g.fillStyle = base; g.fillRect(x, 0, 10, 128); g.fillStyle = a2; g.fillRect(x + 10, 0, 6, 128); }
	} else {
		g.fillStyle = base; g.fillRect(0, 0, 128, 128);
	}
}

// ---------------------------------------------------------------- cached materials
// Shared materials carry userData.shared so a scene's dispose() leaves them alone.

type MatCache = Map<string, THREE_NS.Material>;
const mats = new WeakMap<object, MatCache>();
function cacheOf(THREE: Three) {
	let m = mats.get(THREE);
	if (!m) { m = new Map(); mats.set(THREE, m); }
	return m;
}
function cached<T extends THREE_NS.Material>(THREE: Three, key: string, make: () => T): T {
	const c = cacheOf(THREE);
	let m = c.get(key) as T | undefined;
	if (!m) { m = make(); m.userData.shared = true; c.set(key, m); }
	return m;
}

/** a cached toon material in one flat colour, or white over a texture (userData.flat keeps the colour for merging) */
export function toonMat(THREE: Three, hex: string, map?: THREE_NS.Texture | null) {
	return cached(THREE, `toon|${hex}|${map ? map.uuid : ''}`, () => {
		const m = new THREE.MeshToonMaterial({ color: map ? 0xffffff : new THREE.Color(hex), map: map ?? null, gradientMap: gradientMap(THREE) });
		m.userData.flat = hex;
		return m;
	});
}
/** the three merged materials: vertex-coloured toon, glass (toon, opacity .35, no depth write), emissive (unlit) */
export function kindMat(THREE: Three, kind: Mk, on = true): THREE_NS.Material {
	if (kind === 'g') return cached(THREE, 'k|g', () => new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradientMap(THREE), transparent: true, opacity: 0.35, depthWrite: false }));
	if (kind === 'e') return cached(THREE, `k|e|${on ? 1 : 0}`, () => new THREE.MeshBasicMaterial({ vertexColors: true, color: on ? 0xffffff : 0x3b3b40 }));
	return cached(THREE, 'k|o', () => new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: gradientMap(THREE) }));
}
/** the ghost (try-before-you-buy) version of a material: see-through, no depth write */
export function ghostMat(THREE: Three, m: THREE_NS.Material) {
	return cached(THREE, `ghost|${m.uuid}`, () => {
		const g = m.clone();
		g.transparent = true;
		g.opacity = Math.min(g.opacity, 0.5);
		g.depthWrite = false;
		return g;
	});
}
/** a cached unlit colour (bulbs, LEDs, flames kept as their own mesh) */
export function basicMat(THREE: Three, hex: string, opacity = 1) {
	return cached(THREE, `basic|${hex}|${opacity}`, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex), transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }));
}
/** a cached see-through toon colour (glass parts kept as their own mesh) */
export function glassMat(THREE: Three, hex: string, opacity = 0.35) {
	return cached(THREE, `glass|${hex}|${opacity}`, () => new THREE.MeshToonMaterial({ color: new THREE.Color(hex), gradientMap: gradientMap(THREE), transparent: true, opacity, depthWrite: false }));
}
/** a cached textured toon material with vertex colours (atlases tinted per part) */
export function mapMat(THREE: Three, map: THREE_NS.Texture, o: { alphaTest?: number; offset?: boolean; vc?: boolean } = {}) {
	return cached(THREE, `map|${map.uuid}|${o.alphaTest ?? 0}|${o.offset ? 1 : 0}|${o.vc ? 1 : 0}`, () => {
		const m = new THREE.MeshToonMaterial({ map, vertexColors: !!o.vc, gradientMap: gradientMap(THREE), alphaTest: o.alphaTest ?? 0 });
		if (o.offset) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1; }
		return m;
	});
}
/** a glossy see-through plastic for the sofa's nylon cover */
export function nylonMat(THREE: Three) {
	return cached(THREE, 'nylon', () => new THREE.MeshPhongMaterial({ color: 0xf4f7fb, specular: 0xffffff, shininess: 90, transparent: true, opacity: 0.28, depthWrite: false }));
}
/** frees every cached material (call when the last 3D view on the page goes away) */
export function disposeToonCache(THREE: Three) {
	const c = mats.get(THREE);
	if (c) {
		for (const m of c.values()) m.dispose();
		c.clear();
	}
	// the gradient map and the fabric prints are textures on the GPU too
	gradients.get(THREE)?.dispose();
	gradients.delete(THREE);
	softGradients.get(THREE)?.dispose();
	softGradients.delete(THREE);
	for (const t of fabricCache.values()) t.dispose();
	fabricCache.clear();
}

// ---------------------------------------------------------------- bake

export interface BakeOpts {
	/** bake the fake AO term into opaque colours (default true) */
	ao?: boolean;
	castShadow?: boolean;
}

/**
 * Merges every plain mesh under `group` into at most three meshes, one per material kind
 * (mesh.userData.mk: 'o' opaque toon, 'g' glass, 'e' emissive; default 'o'). Each part's colour
 * comes from mesh.userData.c, the material's flat colour, or its colour, and becomes a vertex
 * colour. Opaque parts get the fake AO from HOME-SPEC §6.2:
 *   c × (0.80 + 0.20·(n.y·0.5 + 0.5)) × min(1, 0.84 + y / 0.5)
 * Direct children marked userData.keep (textured planes) or userData.anim (spin / screen / puff
 * groups) are moved across unmerged with their transforms. Source geometries are disposed.
 */
export function bake(THREE: Three, group: THREE_NS.Group, opts: BakeOpts = {}): THREE_NS.Group {
	const ao = opts.ao ?? true;
	group.updateMatrixWorld(true);
	const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
	const rel = new THREE.Matrix4();
	const nm = new THREE.Matrix3();
	const out = new THREE.Group();
	out.name = group.name;
	Object.assign(out.userData, group.userData);
	const kept: THREE_NS.Object3D[] = [];
	const merged: THREE_NS.Mesh[] = [];
	for (const child of group.children) {
		if (child.userData.keep || child.userData.anim) { kept.push(child); continue; }
		child.traverse((o) => {
			const mesh = o as THREE_NS.Mesh;
			if (!mesh.isMesh) return;
			if (mesh.userData.keep) { kept.push(mesh); return; }
			merged.push(mesh);
		});
	}
	// two passes: count the vertices per kind, then write transformed, de-indexed vertices straight
	// into typed arrays (no per-part clone / toNonIndexed / applyMatrix4: this is the hot path of a
	// cold room build)
	const kinds = merged.map((mesh) => {
		const mat = mesh.material as THREE_NS.MeshBasicMaterial;
		return (mesh.userData.mk as Mk | undefined) ?? (mat.type === 'MeshBasicMaterial' ? 'e' : mat.transparent ? 'g' : 'o');
	});
	const count: Record<Mk, number> = { o: 0, g: 0, e: 0 };
	merged.forEach((m, i) => (count[kinds[i]] += m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count));
	const buf = {} as Record<Mk, { pos: Float32Array; nor: Float32Array; col: Float32Array; at: number }>;
	for (const k of ['o', 'g', 'e'] as const) buf[k] = { pos: new Float32Array(count[k] * 3), nor: new Float32Array(count[k] * 3), col: new Float32Array(count[k] * 3), at: 0 };
	const c = new THREE.Color();
	merged.forEach((mesh, mi) => {
		const mat = mesh.material as THREE_NS.MeshBasicMaterial;
		const kind = kinds[mi];
		c.set((mesh.userData.c as string | undefined) ?? (mat.userData?.flat as string | undefined) ?? '#ffffff');
		if (!mesh.userData.c && !mat.userData?.flat && mat.color) c.copy(mat.color);
		rel.multiplyMatrices(inv, mesh.matrixWorld);
		nm.getNormalMatrix(rel);
		const m = rel.elements, q = nm.elements;
		const g = mesh.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), I = g.index;
		const n = I ? I.count : P.count;
		const b = buf[kind];
		const doAo = kind === 'o' && ao;
		for (let k = 0; k < n; k++) {
			const i = I ? I.getX(k) : k;
			const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
			const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
			let nx = 0, ny = 1, nz = 0;
			if (N) {
				const a = N.getX(i), bb = N.getY(i), cc = N.getZ(i);
				nx = q[0] * a + q[3] * bb + q[6] * cc; ny = q[1] * a + q[4] * bb + q[7] * cc; nz = q[2] * a + q[5] * bb + q[8] * cc;
				const l = Math.hypot(nx, ny, nz) || 1;
				nx /= l; ny /= l; nz /= l;
			}
			const o = b.at * 3;
			b.pos[o] = wx; b.pos[o + 1] = wy; b.pos[o + 2] = wz;
			b.nor[o] = nx; b.nor[o + 1] = ny; b.nor[o + 2] = nz;
			const f = doAo ? (0.8 + 0.2 * (ny * 0.5 + 0.5)) * Math.min(1, 0.84 + wy / 0.5) : 1;
			b.col[o] = c.r * f; b.col[o + 1] = c.g * f; b.col[o + 2] = c.b * f;
			b.at++;
		}
		g.dispose();
	});
	for (const kind of ['o', 'g', 'e'] as const) {
		const b = buf[kind];
		if (!b.at) continue;
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
		geo.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3));
		geo.setAttribute('color', new THREE.BufferAttribute(b.col, 3));
		geo.computeBoundingBox();
		geo.computeBoundingSphere();
		const mesh = new THREE.Mesh(geo, kindMat(THREE, kind));
		mesh.name = kind;
		mesh.userData.kind = kind;
		mesh.castShadow = kind === 'o' && (opts.castShadow ?? true);
		mesh.receiveShadow = kind === 'o';
		out.add(mesh);
	}
	for (const k of kept) {
		k.removeFromParent();
		rel.multiplyMatrices(inv, k.matrixWorld);
		rel.decompose(k.position, k.quaternion, k.scale);
		out.add(k);
	}
	return out;
}
