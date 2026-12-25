/**
 * Style A ("premium cartoon", KIT_REV 12): how character.ts draws the kit's second layer.
 *
 * The kit ships a few small maps (static/models/characters: a face map per body, tileable height maps for hair
 * and cloth) and a `manifest.style` table; the geometry is drawn correctly without any of it (KIT_REV 11 look),
 * so everything here is optional and fails soft: no `manifest.style`, a missing PNG or `?kitstyle=off` simply
 * leave today's materials in place.
 *
 *   face map  512 x 512 RGBA, one per body (linear data, flipY false): RGB x 1/0.6 multiplies the skin colour
 *             (lid creases, nostrils, lip line, cheeks, jaw shadow; a ramp row for palms, elbows and knees),
 *             A = the sheen mask, encoded as 0.5 + 0.5 * mask
 *   height maps  128 x 128 grey, tileable, repeated: hair, beards and the durag sample them triplanar in
 *             head-local metres (bump + cavities), cloth in UV metres (a knit or a twill weave)
 *
 * The shading terms are candidate A's own (.qa/look/A/view/view.js patchA, ported on three 0.186): a warm
 * shadow band and a warm rim so dark skin keeps its colour and its shape, a small soft highlight under the sun
 * masked by the face map, an edge shade on cloth, bumped and hollowed hair. They are injected with
 * onBeforeCompile into MeshToonMaterial (rooms: the kit's 'toon' style) and MeshStandardMaterial (the look
 * editor, portraits and the map: 'soft'); one program per kind (customProgramCacheKey), values per material.
 * Three.js is always passed in, so this module never pulls it into a chunk by itself.
 */
import type * as THREE_NS from 'three';
import type { Three } from './toon.ts';

type Body = 'm' | 'f';
type V3 = [number, number, number];

export interface SheenSpec { color: V3; shininess: number; lo: number; hi: number }
export interface SkinTone {
	paint: number;
	warm: V3;
	rim: V3;
	sheen: SheenSpec;
	lip: { mul: number; warm: V3; rim: V3; sheen: SheenSpec };
}
export interface StyleMap { file: string; size: number; period: number; bump: number; cavity: number; space: 'head' | 'uv' }
/** manifest.style as the kit's build writes it (tools/blender/style.py) */
export interface StyleManifest {
	name?: string;
	kitRev?: string;
	faceMap: Record<Body, string>;
	face: { neutral: number; size: number; sheenAlpha: [number, number] };
	maps: Record<string, StyleMap>;
	/** head kit object (hair, beards, the durag) or garment name -> the map it takes */
	parts: Record<string, string>;
	quant?: { head?: { c: V3; s: number } };
	skin: Record<string, SkinTone>;
	hair: { mix: [string, number]; rim: V3 };
	cloth: { edge: [number, number]; ramp?: string };
}

/** what the style layer holds once loaded: the shared height maps and one body's face map */
export interface StyleKit {
	m: StyleManifest;
	maps: Record<string, THREE_NS.Texture | undefined>;
	face: THREE_NS.Texture | null;
	/** 'low': cheaper shading (no normal perturbation on hair, no cloth weave) */
	lite: boolean;
}
export interface StyleLoader {
	m: StyleManifest;
	/** resolves once the shared maps and this body's face map are in (never rejects: a failure is a missing map) */
	ready(sex: Body): Promise<Omit<StyleKit, 'lite'>>;
}

/** `?kitstyle=off` (or localStorage 'japa:kitstyle' = off) draws the kit as KIT_REV 11 did: a quick way back if a phone struggles */
export function styleWanted(): boolean {
	if (typeof window === 'undefined') return true;
	let mode: string | null = null;
	try { mode = localStorage.getItem('japa:kitstyle'); } catch { /* storage blocked */ }
	try { mode = new URLSearchParams(location.search).get('kitstyle') ?? mode; } catch { /* no location */ }
	return !(mode === 'off' || mode === '0');
}

// ------------------------------------------------------------------------------------------------ loading

const isSafari = () => typeof navigator !== 'undefined' && /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
const isFirefox = () => typeof navigator !== 'undefined' && navigator.userAgent.indexOf('Firefox') > -1;
/** the way GLTFLoader decides it (Safari and old Firefox mishandle createImageBitmap's options) */
const bitmaps = () => typeof createImageBitmap === 'function' && !isSafari() && !(isFirefox() && Number(/Firefox\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0) < 98);

async function fetchBlob(url: string): Promise<Blob> {
	const r = await fetch(url);
	if (!r.ok) throw new Error(`character style: ${url} ${r.status}`);
	return r.blob();
}

/** a tileable grey map as one 8-bit channel with its mip chain (a quarter of the memory of RGBA) */
async function heightMap(THREE: Three, url: string): Promise<THREE_NS.Texture> {
	const blob = await fetchBlob(url);
	const src: ImageBitmap | HTMLImageElement = bitmaps() ? await createImageBitmap(blob) : await new Promise<HTMLImageElement>((res, rej) => {
		const img = new Image();
		const u = URL.createObjectURL(blob);
		img.onload = () => { URL.revokeObjectURL(u); res(img); };
		img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('character style: image')); };
		img.src = u;
	});
	const w = (src as ImageBitmap).width, h = (src as ImageBitmap).height;
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	const g = c.getContext('2d', { willReadFrequently: true })!;
	g.drawImage(src, 0, 0);
	if ('close' in src) src.close();
	const rgba = g.getImageData(0, 0, w, h).data;
	const grey = new Uint8Array(w * h);
	for (let i = 0; i < grey.length; i++) grey[i] = rgba[i * 4];
	const t = new THREE.DataTexture(grey, w, h, THREE.RedFormat, THREE.UnsignedByteType);
	t.colorSpace = THREE.NoColorSpace;
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.minFilter = THREE.LinearMipmapLinearFilter;
	t.magFilter = THREE.LinearFilter;
	t.generateMipmaps = true;
	t.unpackAlignment = 1;
	t.name = url.split('/').pop()?.split('?')[0] ?? 'height';
	t.needsUpdate = true;
	return t;
}

/** the face map: RGBA, linear, rows as the file has them (glTF UVs), clamped, mipmapped; `half` quarters its memory */
async function faceMap(THREE: Three, url: string, half: boolean): Promise<THREE_NS.Texture> {
	let t: THREE_NS.Texture;
	if (bitmaps()) {
		const blob = await fetchBlob(url);
		let bm = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
		if (half && bm.width >= 512) {
			// (a browser that ignores the resize options hands back the full size: kept as it is)
			const small = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: bm.width / 2, resizeHeight: bm.height / 2, resizeQuality: 'high' }).catch(() => null);
			if (small && small.width < bm.width) { bm.close(); bm = small; } else small?.close();
		}
		t = new THREE.Texture(bm);
	} else {
		t = await new THREE.TextureLoader().loadAsync(url);
	}
	t.colorSpace = THREE.NoColorSpace;
	t.flipY = false;
	t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
	t.minFilter = THREE.LinearMipmapLinearFilter;
	t.magFilter = THREE.LinearFilter;
	t.generateMipmaps = true;
	t.name = url.split('/').pop()?.split('?')[0] ?? 'face';
	t.needsUpdate = true;
	return t;
}

/** half-size face maps for the cheapest devices (2 GB or less); every other one gets the file as shipped */
const smallDevice = () => typeof navigator !== 'undefined' && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 2;

/**
 * Starts fetching the style's maps (the manifest is in): the shared height maps now, a body's face map when that
 * body is first asked for. Each file once per THREE and kit; nothing here ever rejects.
 */
export function startStyle(THREE: Three, base: string, v: string, m: StyleManifest): StyleLoader {
	const maps: Promise<Record<string, THREE_NS.Texture | undefined>> = (async () => {
		const out: Record<string, THREE_NS.Texture | undefined> = {};
		await Promise.all(Object.entries(m.maps ?? {}).map(async ([name, spec]) => {
			try { out[name] = await heightMap(THREE, base + spec.file + v); } catch { /* the weave or the coils are left out */ }
		}));
		return out;
	})();
	const faces = new Map<Body, Promise<THREE_NS.Texture | null>>();
	const face = (sex: Body) => {
		let p = faces.get(sex);
		if (!p) {
			const file = m.faceMap?.[sex];
			p = file ? faceMap(THREE, base + file + v, smallDevice()).catch(() => null) : Promise.resolve(null);
			faces.set(sex, p);
		}
		return p;
	};
	return { m, ready: async (sex) => { const [mp, f] = await Promise.all([maps, face(sex)]); return { m, maps: mp, face: f }; } };
}

// ------------------------------------------------------------------------------------------------ shading

/** three's own perturbNormalArb with a height gradient passed in (bumpmap_pars_fragment has it only with a bump map) */
const PERTURB = `
vec3 jPerturb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
	vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
	vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
	vec3 R1 = cross( vSigmaY, surf_norm );
	vec3 R2 = cross( surf_norm, vSigmaX );
	float fDet = dot( vSigmaX, R1 ) * faceDirection;
	vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
	return normalize( abs( fDet ) * surf_norm - vGrad );
}`;

export interface PatchOpts {
	kind: 'toon' | 'soft';
	/** open garments draw their inside darker */
	lining?: boolean;
	/** skin: the face map's strength (it is on the material as `map`); 0..1 */
	paint?: number;
	/** the shadow band's multiplier (skin, lips) */
	warm?: V3;
	/** linear rim colour (skin, lips, hair) */
	rim?: THREE_NS.Color;
	/** a soft toon highlight under the key light, times a mask: the face map's alpha or 1 */
	sheen?: SheenSpec & { mask: 'alpha' | 'const' };
	/** cloth: 1 - x * pow(1 - |N.V|, y) on the lit colour */
	edge?: [number, number];
	/** hair, beards, the durag (space 'head') and woven cloth (space 'uv') */
	bump?: { tex: THREE_NS.Texture; period: number; scale: number; cavity: number; space: 'head' | 'uv'; uvMetres: number; head: { c: V3; s: number }; lite: boolean };
}

const flagKey = (o: PatchOpts) => [
	'jA', o.kind, o.lining ? 'l' : '', o.paint !== undefined ? 'p' : '', o.warm ? 'w' : '', o.rim ? 'r' : '', o.sheen ? 's' + o.sheen.mask : '', o.edge ? 'e' : '',
	o.bump ? 'b' + o.bump.space + (o.bump.lite ? 'L' : '') + (o.bump.scale > 0 ? 'n' : '') + (o.bump.cavity > 0 ? 'c' : '') : ''
].join('|');

/**
 * Injects style A's terms into a toon or standard material (programs shared by flag set; every value is a uniform
 * of this material). The material's `map` (when it has one, the skin's face map) is read as the contract says.
 */
export function patchStyle(THREE: Three, m: THREE_NS.Material, o: PatchOpts) {
	const key = flagKey(o);
	m.customProgramCacheKey = () => key;
	m.onBeforeCompile = (sh) => {
		const U = sh.uniforms;
		let vs = sh.vertexShader, fs = sh.fragmentShader;
		let head = '';
		let mapExtra = '\n\tfloat sheenMask = 1.0;\n';
		if (o.warm && o.kind === 'toon') {
			// the toon ramp's dark band turns warm (a red terminator instead of a grey one), fading out by the mid band
			U.uWarm = { value: new THREE.Vector3(...o.warm) };
			head += 'uniform vec3 uWarm;\n';
			fs = fs.replace('#include <gradientmap_pars_fragment>', THREE.ShaderChunk.gradientmap_pars_fragment.replace(
				'return vec3( texture2D( gradientMap, coord ).r );',
				'float g_ = texture2D( gradientMap, coord ).r;\n\t\treturn vec3( g_ ) * mix( uWarm, vec3( 1.0 ), smoothstep( 0.37647, 1.0, g_ ) );'
			));
		} else if (o.warm) {
			U.uWarm = { value: new THREE.Vector3(...o.warm) };
			head += 'uniform vec3 uWarm;\n';
		}
		if (o.paint !== undefined) {
			// mix( the tone, the tone x the map / 0.6, strength ): the colour uniform is the tone / 0.6
			U.uPaint = { value: o.paint };
			head += 'uniform float uPaint;\n';
			mapExtra += '#ifdef USE_MAP\n\tdiffuseColor.rgb = mix( diffuse * 0.6, diffuseColor.rgb, uPaint );\n#endif\n';
		}
		if (o.sheen) {
			U.uSheenCol = { value: new THREE.Color(...o.sheen.color) };
			U.uSheenLo = { value: o.sheen.lo };
			U.uSheenHi = { value: o.sheen.hi };
			U.uShin = { value: o.sheen.shininess };
			head += 'uniform vec3 uSheenCol;\nuniform float uSheenLo, uSheenHi, uShin;\n';
			// the map's alpha is the mask, encoded 0.5 + 0.5 * mask (so a premultiplying browser cannot band the colour)
			if (o.sheen.mask === 'alpha') mapExtra += '#ifdef USE_MAP\n\tsheenMask = clamp( ( sampledDiffuseColor.a - 0.5 ) * 2.0, 0.0, 1.0 );\n\tdiffuseColor.a = opacity;\n#endif\n';
		}
		const b = o.bump;
		if (b) {
			U.uH = { value: b.tex };
			U.uBump = { value: b.scale };
			U.uCav = { value: b.cavity };
			head += 'uniform sampler2D uH;\nuniform float uBump, uCav;\n';
			if (b.space === 'head') {
				U.uPeriod = { value: b.period };
				U.uQc = { value: new THREE.Vector3(...b.head.c) };
				U.uQs = { value: b.head.s };
				// head-local metres: the head kit is quantised in one box (position = c + s * the stored value)
				vs = 'varying vec3 vObjPos;\nvarying vec3 vObjN;\nuniform vec3 uQc;\nuniform float uQs;\n' + vs
					.replace('#include <morphnormal_vertex>', '#include <morphnormal_vertex>\n\tvObjN = objectNormal;')
					.replace('#include <morphtarget_vertex>', '#include <morphtarget_vertex>\n\tvObjPos = uQc + uQs * transformed;');
				head += 'uniform float uPeriod;\nvarying vec3 vObjPos;\nvarying vec3 vObjN;\n';
				head += b.lite
					? `float jH() {
	vec3 n = abs( vObjN ); vec3 p = vObjPos / uPeriod;
	vec2 q = ( n.x > n.y && n.x > n.z ) ? p.yz : ( n.y > n.z ? p.xz : p.xy );
	return texture2D( uH, q ).r;
}\n`
					: `float jH() {
	vec3 w = pow( abs( normalize( vObjN ) ), vec3( 4.0 ) ); w /= ( w.x + w.y + w.z );
	vec3 p = vObjPos / uPeriod;
	return texture2D( uH, p.yz ).r * w.x + texture2D( uH, p.xz ).r * w.y + texture2D( uH, p.xy ).r * w.z;
}\n`;
			} else {
				U.uUvK = { value: b.uvMetres / b.period };
				vs = 'varying vec2 vJUv;\n' + vs.replace('#include <uv_vertex>', '#include <uv_vertex>\n\tvJUv = uv;');
				head += 'uniform float uUvK;\nvarying vec2 vJUv;\nfloat jH() { return texture2D( uH, vJUv * uUvK ).r; }\n';
			}
			if (b.scale > 0) head += PERTURB;
			mapExtra += 'float aH = jH();\n';
		}
		fs = fs.replace('#include <map_fragment>', '#include <map_fragment>' + mapExtra);
		if (b) {
			if (b.cavity > 0) fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb *= mix( 1.0 - uCav, 1.0, aH );');
			if (b.scale > 0) fs = fs.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n\tnormal = jPerturb( - vViewPosition, normal, vec2( dFdx( aH ), dFdy( aH ) ) * uBump, faceDirection );');
		}
		let post = '';
		if (o.warm && o.kind === 'soft') {
			// no ramp to tint here: the shadow side is where the key light's share of the diffuse light is small
			post += `\t{ float jd = dot( reflectedLight.directDiffuse, vec3( 0.2126, 0.7152, 0.0722 ) );
\t\tfloat ji = dot( reflectedLight.indirectDiffuse, vec3( 0.2126, 0.7152, 0.0722 ) );
\t\toutgoingLight *= mix( uWarm, vec3( 1.0 ), smoothstep( 0.12, 0.6, jd / ( jd + ji + 0.0001 ) ) ); }\n`;
		}
		const needV = !!(o.sheen || o.edge || o.rim);
		if (needV) post += '\tvec3 jV = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( vViewPosition );\n';
		if (o.sheen) {
			post += `#if NUM_DIR_LIGHTS > 0
\tvec3 jHv = normalize( directionalLights[ 0 ].direction + jV );
\tfloat jSp = pow( max( dot( normal, jHv ), 0.0 ), uShin );
\toutgoingLight += uSheenCol * smoothstep( uSheenLo, uSheenHi, jSp ) * sheenMask;
#endif\n`;
		}
		if (o.edge) {
			U.uEdge = { value: new THREE.Vector2(...o.edge) };
			head += 'uniform vec2 uEdge;\n';
			post += '\toutgoingLight *= 1.0 - uEdge.x * pow( 1.0 - abs( dot( normal, jV ) ), uEdge.y );\n';
		}
		if (o.rim) {
			U.uRim = { value: o.rim };
			head += 'uniform vec3 uRim;\n';
			post += '\toutgoingLight += uRim * pow( 1.0 - saturate( dot( normal, jV ) ), 2.5 );\n';
		}
		if (post) fs = fs.replace('#include <opaque_fragment>', post + '#include <opaque_fragment>');
		if (o.lining) fs = fs.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb *= gl_FrontFacing ? 1.0 : 0.55;');
		sh.vertexShader = vs;
		sh.fragmentShader = head + '\n' + fs;
	};
	if (o.bump) (m.userData.styleTextures ??= []).push(o.bump.tex);
}

// ------------------------------------------------------------------------------------------------ the per-tone numbers

const hex2 = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h: string) => { const [r, g, b] = hex2(h); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
const mixRgb = (a: string, b: string, t: number) => {
	const pa = hex2(a), pb = hex2(b);
	return '#' + pa.map((v, i) => Math.round(v * (1 - t) + pb[i] * t).toString(16).padStart(2, '0')).join('');
};

/** a tone's table row from the manifest, or A's own formulas (tools/blender/style.py) when the kit has no row for it */
export function skinTone(THREE: Three, m: StyleManifest, skin: string): SkinTone {
	const hit = m.skin?.[skin];
	if (hit) return hit;
	const dark = Math.max(0, 0.45 - lum(skin));
	const rimK = (0.05 + 0.2 * dark / 0.45);
	const rim = (k: number): V3 => { const c = new THREE.Color(mixRgb(skin, '#ffc89a', 0.6)).multiplyScalar(k); return [c.r, c.g, c.b]; };
	const sun = new THREE.Color(0xfffaf0);
	const sheen = (c: V3, k: number): V3 => { const s = new THREE.Color(...c).multiply(sun).multiplyScalar(k); return [s.r, s.g, s.b]; };
	return {
		paint: 0.5 + 0.5 * Math.min(1, Math.max(0, (0.45 - lum(skin)) / 0.3)),
		warm: [1.28, 0.93, 0.82],
		rim: rim(rimK * 1.35),
		sheen: { color: sheen([1.0, 0.84, 0.68], 0.13), shininess: 48, lo: 0.3, hi: 0.85 },
		lip: { mul: 1.06, warm: [1.2, 0.95, 0.9], rim: rim(rimK), sheen: { color: sheen([1.0, 0.92, 0.88], 0.3), shininess: 28, lo: 0.3, hi: 0.7 } }
	};
}

/** hair colour as the style draws it: the very dark ones lift toward a warm brown so the coils and the sheen show (dyed colours stay as chosen) */
export function hairTone(m: StyleManifest, hair: string): string {
	const [to, t] = m.hair?.mix ?? ['#3a2a20', 0.25];
	const dark = Math.min(1, Math.max(0, (0.3 - lum(hair)) / 0.22));
	return mixRgb(hair, to, t * dark);
}
