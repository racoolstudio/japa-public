/**
 * Japa Home furniture: every catalog piece built procedurally from primitives in the avatars'
 * chunky toon style, then baked by material kind into at most three meshes (opaque toon, glass,
 * emissive) plus one atlas-textured mesh, fabric parts and animated sub-parts ('spin', 'screen',
 * 'puff'). Pieces are in metres, centred on their footprint (cell = 0.5 m), y = 0 at the floor
 * (wall items: z = 0 at the wall surface; ceiling items: y = 0 at their lowest point), front +z.
 * Geometry is cached in an LRU of 120 templates keyed by key | tint | lod; placed copies share it.
 * Three.js is passed in (lazy-loaded by the caller); canvas painters need a DOM and fall back to
 * flat colours without one, so the scene graph also builds headlessly.
 */
import type * as THREE_NS from 'three';
import type { FabricKey } from '../game/avatar.ts';
import { itemOf, layerOf, type HomeItem } from '../game/home.ts';
import { accent, bake, basicMat, FABRIC_BASE, ghostMat, glassMat, hasCanvas, kindMat, mapMat, nylonMat, paintFabric, shade, toonMat, type Mk } from '../game/toon.ts';

type Three = typeof import('three');
type Obj = THREE_NS.Object3D;

export const CELL = 0.5;
export type PieceLod = 'high' | 'low';
/** per-copy context; only the parts a recipe reads go into its cache key */
export interface PieceCtx {
	/** piece id: varies book colours on a shelf */
	id?: number;
	/** window items: opening width, sill and head heights in metres */
	span?: number;
	sill?: number;
	top?: number;
	/** the framed degree's text, e.g. "B.Sc. Computer Science · Second class upper" */
	degree?: string;
	/** ceiling items: metres from the piece's base down to the floor (the mosquito net hangs to it) */
	drop?: number;
}
export interface PieceOpts {
	tint?: number;
	ghost?: boolean;
	/** false: bulbs, LEDs and screens off (NEPA took light); default on */
	powered?: boolean;
	lod?: PieceLod;
	ctx?: PieceCtx;
}

/** '#rrggbb' or 'fabric:<FabricKey>' (fabric prints become a textured sub-mesh) */
type Col = string;
/** an atlas tile name, a colour, a fabric token, a texture (kept as its own mesh) or null (o.c or white) */
type Tex = Tile | Col | THREE_NS.Texture | null;
export interface PartO {
	rx?: number; ry?: number; rz?: number;
	m?: Mk;
	/** skipped at low LOD */
	fine?: boolean;
	/** y is the part's centre instead of its bottom */
	cy?: boolean;
	/** rotate about the part's bottom instead of its centre */
	pb?: boolean;
	/** keep this part as its own named mesh (e.g. 'led', 'flame') */
	id?: string;
	mat?: 'nylon';
	s?: [number, number, number];
	seg?: number;
	arc?: number;
	open?: boolean;
	/** tint for planes and tiles */
	c?: Col;
	/** sub-rectangle of an atlas tile, in tile units [u0, v0, u1, v1] */
	sub?: [number, number, number, number];
	/** plane: a disc of radius w / 2 instead of a rectangle */
	round?: boolean;
	axis?: 'x' | 'z';
	folds?: number;
	amp?: number;
	/** row: vary the heights a little (books) */
	vary?: boolean;
	/** cyl with 4 segments: turn the cross-section to an axis-aligned square (scale it into a rectangle with s) */
	sq?: boolean;
	/** cyl: a superellipse cross-section of this exponent (4–8: a rounded rectangle; scale it with s); with folds/amp, the rim ripples */
	sqr?: number;
}

/** The recipe toolkit (HOME-SPEC §6.2). Lengths in metres; parts sit on y unless o.cy; rings (tor) are placed by their centre. */
export interface Kit {
	readonly low: boolean;
	box(w: number, h: number, d: number, c: Col, x?: number, y?: number, z?: number, o?: PartO): void;
	/** RoundedBoxGeometry(w, h, d, 2, r) when registered (setRoundedBox), else a plain box */
	rbox(w: number, h: number, d: number, r: number, c: Col, x?: number, y?: number, z?: number, o?: PartO): void;
	cyl(rt: number, rb: number, h: number, c: Col, x?: number, y?: number, z?: number, o?: PartO): void;
	sph(r: number, c: Col, x?: number, y?: number, z?: number, o?: PartO): void;
	tor(R: number, r: number, c: Col, x?: number, y?: number, z?: number, o?: PartO): void;
	legs(w: number, d: number, h: number, t: number, c: Col, inset?: number, x?: number, z?: number): void;
	slats(n: number, len: number, t: number, depth: number, c: Col, x: number, y0: number, y1: number, z: number, tilt: number, m?: Mk): void;
	plane(w: number, h: number, tex: Tex, x?: number, y?: number, z?: number, o?: PartO): void;
	/** an animated sub-part, kept unmerged; `at` is its pivot (parts inside are relative to it) */
	anim(name: 'spin' | 'screen' | 'puff' | 'door', build: (k: Kit) => void, at?: [number, number, number], axis?: 'y' | 'z'): void;
	// extensions
	/** a box whose faces all show an atlas tile */
	tbox(w: number, h: number, d: number, tile: Tile, x?: number, y?: number, z?: number, o?: PartO): void;
	/** n boxes with centres spread from a0 to a1 along x (or o.axis 'z'); colours cycle */
	row(n: number, w: number, h: number, d: number, c: Col | readonly Col[], a0: number, a1: number, y: number, z: number, o?: PartO): void;
	/** a loop of parts that counts as one primitive (crystals, bulbs, leaves) */
	many(n: number, fn: (i: number) => void): void;
	/** a sine-folded vertical panel (curtains, hangings, flags) */
	cloth(w: number, h: number, tex: Tex, x?: number, y?: number, z?: number, o?: PartO): void;
	/**
	 * a sub-assembly at (x, y, z) turned by ry about y: parts built inside are relative to it (a chair
	 * round a table, a desk row, a piece's own recipe inside a venue). Animated parts keep the transform.
	 */
	at(x: number, z: number, ry: number, build: (k: Kit) => void, y?: number): void;
}
export interface RC {
	k: Kit;
	three: Three;
	key: string;
	/** footprint in metres (wall items: D = 0) and height */
	W: number; D: number; H: number;
	/** resolved tint (hex or fabric token), or null when the item has no tints */
	T: Col | null;
	ctx: PieceCtx;
	seed: number;
}
export type Recipe = (r: RC) => void;

const PI = Math.PI;
const isFab = (c: Col) => c.startsWith('fabric:');
const fabOf = (c: Col) => c.slice(7) as FabricKey;
/** the flat colour behind a fabric token */
export const hexOf = (c: Col) => (isFab(c) ? FABRIC_BASE[fabOf(c)] ?? '#c9a227' : c);
const sh = (c: Col, f: number) => shade(hexOf(c), f);

let RB: (new (w: number, h: number, d: number, seg: number, r: number) => THREE_NS.BufferGeometry) | null = null;
/** registers the lazily imported RoundedBoxGeometry (three/addons); until then rbox draws plain boxes */
export function setRoundedBox(ctor: new (w: number, h: number, d: number, seg: number, r: number) => THREE_NS.BufferGeometry) {
	if (RB !== ctor) { RB = ctor; clearPieceCache(); }
}

// ---------------------------------------------------------------- atlas painters
// One 1024×512 atlas of 128² tiles holds every piece print, the fabric prints, the pastor's clock,
// the framed degree and the OCCUPIED plate, so a whole room needs one texture for all of them
// (HOME-SPEC §6.5: ≤ 8 textures) and each piece's prints merge into one draw call. Tiles are
// painted on first use; the clock tile is redrawn once a minute.

const FAB_TILES = ['fab:ankara', 'fab:adire', 'fab:asooke', 'fab:stripes', 'fab:plain'] as const;
const TILES = ['check', 'doily', 'raffia', 'calendar', 'flag', 'poster', 'painting', 'photos', 'adire', 'mirror', 'rug', 'rugAnkara', 'prayer', 'sticker', 'pages', 'cert', 'clock', 'degree', 'occupied', ...FAB_TILES] as const;
export type Tile = (typeof TILES)[number];
const isTile = (t: unknown): t is Tile => typeof t === 'string' && (TILES as readonly string[]).includes(t);
/** what a tile reads as from a distance; used when there is no canvas */
const TILE_FLAT: Record<Tile, string> = {
	check: '#8a8fb8', doily: '#f4f1ea', raffia: '#cfa862', calendar: '#efe9de', flag: '#5fae86', poster: '#e0782b', painting: '#c79a4a', photos: '#b48a6a',
	adire: '#3a5694', mirror: '#cfe3ee', rug: '#e9e4da', rugAnkara: '#d9822b', prayer: '#2f7a52', sticker: '#facc15', pages: '#f3ead2', cert: '#efe2c0',
	clock: '#fffdf6', degree: '#efe2c0', occupied: '#b91c1c',
	'fab:ankara': FABRIC_BASE.ankara, 'fab:adire': FABRIC_BASE.adire, 'fab:asooke': FABRIC_BASE.asooke, 'fab:stripes': FABRIC_BASE.stripes, 'fab:plain': FABRIC_BASE.plain
};
const TS = 128, AW = 1024, AH = 512, COLS = AW / TS, ROWS = AH / TS;
interface Atlas { tex: THREE_NS.CanvasTexture; g: CanvasRenderingContext2D; painted: Set<Tile> }
const atlases = new WeakMap<object, Atlas>();
/** the atlases alive, so the clock and the degree can repaint their tiles */
const liveAtlases = new Set<Atlas>();
function atlasOf(THREE: Three): Atlas | null {
	if (!hasCanvas()) return null;
	let a = atlases.get(THREE);
	if (!a) {
		const c = document.createElement('canvas');
		c.width = AW;
		c.height = AH;
		const g = c.getContext('2d');
		if (!g) return null;
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.generateMipmaps = false;
		tex.minFilter = THREE.LinearFilter;
		a = { tex, g, painted: new Set() };
		atlases.set(THREE, a);
		liveAtlases.add(a);
	}
	return a;
}
function tileRect(t: Tile): [number, number, number, number] {
	const i = TILES.indexOf(t), cx = i % COLS, cy = Math.floor(i / COLS), eu = 1.5 / AW, ev = 1.5 / AH;
	return [cx / COLS + eu, 1 - (cy + 1) / ROWS + ev, (cx + 1) / COLS - eu, 1 - cy / ROWS - ev];
}
function paintTile(a: Atlas, t: Tile, force = false) {
	if (a.painted.has(t) && !force) return;
	const i = TILES.indexOf(t);
	const g = a.g;
	g.save();
	g.translate((i % COLS) * TS, Math.floor(i / COLS) * TS);
	g.beginPath(); g.rect(0, 0, TS, TS); g.clip();
	g.clearRect(0, 0, TS, TS);
	TILE_PAINT[t](g);
	g.restore();
	a.painted.add(t);
	a.tex.needsUpdate = true;
}
/** a fabric print, 2×2 repeats per tile (the same density as fabricTexture's repeat of 2) */
const fabTile = (f: FabricKey) => (g: CanvasRenderingContext2D) => {
	for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { g.save(); g.translate(x * 64, y * 64); g.scale(0.5, 0.5); paintFabric(g, f, FABRIC_BASE[f]); g.restore(); }
};
const circle = (g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, PI * 2); g.fill(); };
const text = (g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, fill: string, weight = 700) => { g.fillStyle = fill; g.font = `${weight} ${px}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y); };
/** a tiny figure for photos, calendars and posters */
function bust(g: CanvasRenderingContext2D, x: number, y: number, s: number, skin: string, cloth: string, hat?: string) {
	g.fillStyle = cloth; g.beginPath(); g.ellipse(x, y + s * 1.25, s * 1.15, s * 0.8, 0, PI, 0); g.fill();
	g.fillRect(x - s * 1.15, y + s * 1.25, s * 2.3, s);
	circle(g, x, y, s * 0.62, skin);
	if (hat) { g.fillStyle = hat; g.beginPath(); g.ellipse(x, y - s * 0.5, s * 0.7, s * 0.38, 0, 0, PI * 2); g.fill(); }
}
const TILE_PAINT: Record<Tile, (g: CanvasRenderingContext2D) => void> = {
	check(g) { // Ghana-must-go: blue and red check on white
		g.fillStyle = '#f5f5f2'; g.fillRect(0, 0, TS, TS);
		g.globalAlpha = 0.55;
		for (let i = 0; i < TS; i += 32) { g.fillStyle = '#1e3a8a'; g.fillRect(i, 0, 14, TS); g.fillStyle = '#b91c1c'; g.fillRect(0, i + 16, TS, 12); }
		g.globalAlpha = 0.8; g.fillStyle = '#1e3a8a';
		for (let i = 0; i < TS; i += 32) { g.fillRect(i + 22, 0, 2, TS); g.fillRect(0, i + 4, TS, 2); }
		g.globalAlpha = 1;
	},
	doily(g) { // white lace on transparent: alpha-tested
		const c = TS / 2;
		for (let k = 0; k < 16; k++) { const a = (k / 16) * PI * 2; circle(g, c + Math.cos(a) * 52, c + Math.sin(a) * 52, 11, '#fbfaf6'); }
		circle(g, c, c, 54, '#fbfaf6');
		g.globalCompositeOperation = 'destination-out';
		for (const [r, n, s] of [[44, 16, 4], [32, 12, 4], [20, 8, 3.5]] as const) for (let k = 0; k < n; k++) { const a = (k / n) * PI * 2; circle(g, c + Math.cos(a) * r, c + Math.sin(a) * r, s, '#000'); }
		for (let k = 0; k < 16; k++) { const a = (k / 16) * PI * 2 + 0.2; circle(g, c + Math.cos(a) * 58, c + Math.sin(a) * 58, 3, '#000'); }
		g.globalCompositeOperation = 'source-over';
		circle(g, c, c, 8, '#efe9dc');
	},
	raffia(g) { // woven palm with two dyed bands
		g.fillStyle = '#d8b26a'; g.fillRect(0, 0, TS, TS);
		for (let y = 0; y < TS; y += 8) for (let x = 0; x < TS; x += 8) { g.fillStyle = (x / 8 + y / 8) % 2 ? '#c69a50' : '#e3c07c'; g.fillRect(x, y, 8, 8); }
		g.fillStyle = '#9b2c2c'; g.fillRect(0, 22, TS, 6); g.fillRect(0, 100, TS, 6);
		g.fillStyle = '#166534'; g.fillRect(0, 30, TS, 3); g.fillRect(0, 96, TS, 3);
	},
	calendar(g) { // a fictional councillor, smiling on every month
		g.fillStyle = '#fbf7ef'; g.fillRect(0, 0, TS, TS);
		g.fillStyle = '#0f7a3c'; g.fillRect(0, 0, TS, 62);
		bust(g, 40, 30, 15, '#6b3f1d', '#f4f1ea', '#7c2d12');
		text(g, 'HON.', 92, 16, 12, '#fde68a'); text(g, 'COUNCILLOR', 92, 30, 10, '#ffffff'); text(g, 'WARD 7', 92, 44, 10, '#fde68a');
		text(g, '2026', 64, 72, 12, '#b91c1c');
		g.fillStyle = '#d6d3cc';
		for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) g.fillRect(8 + c * 16.5, 82 + r * 9, 13, 7);
		g.fillStyle = '#b91c1c'; g.fillRect(8 + 6 * 16.5, 82, 13, 43);
	},
	flag(g) { g.fillStyle = '#008751'; g.fillRect(0, 0, TS, TS); g.fillStyle = '#ffffff'; g.fillRect(TS / 3, 0, TS / 3, TS); },
	poster(g) { // a sax silhouette on a sunset; everybody knows who
		const gr = g.createLinearGradient(0, 0, 0, TS); gr.addColorStop(0, '#f59e0b'); gr.addColorStop(1, '#b91c1c');
		g.fillStyle = gr; g.fillRect(0, 0, TS, TS);
		circle(g, 64, 50, 30, '#fde68a');
		g.fillStyle = '#111111';
		circle(g, 58, 34, 9, '#111111');
		g.beginPath(); g.moveTo(44, 46); g.lineTo(74, 46); g.lineTo(78, 100); g.lineTo(40, 100); g.fill();
		g.lineWidth = 6; g.strokeStyle = '#111111'; g.beginPath(); g.moveTo(66, 44); g.quadraticCurveTo(92, 70, 80, 88); g.quadraticCurveTo(72, 96, 84, 98); g.stroke();
		text(g, 'AFROBEAT', 64, 114, 16, '#fff7d6', 800);
	},
	painting(g) { // Lagos street: danfos, umbrellas, one okada against traffic
		const gr = g.createLinearGradient(0, 0, 0, 70); gr.addColorStop(0, '#7dd3fc'); gr.addColorStop(1, '#fde7b0');
		g.fillStyle = gr; g.fillRect(0, 0, TS, 70);
		for (const [x, w, h, c] of [[0, 26, 40, '#b45309'], [24, 22, 52, '#9a3412'], [44, 30, 36, '#a16207'], [72, 24, 48, '#7c2d12'], [94, 34, 42, '#92400e']] as const) { g.fillStyle = c; g.fillRect(x, 70 - h, w, h); }
		g.fillStyle = '#57534e'; g.fillRect(0, 70, TS, 58);
		for (const [x, y] of [[8, 78], [62, 92]] as const) { g.fillStyle = '#facc15'; g.fillRect(x, y, 46, 18); g.fillStyle = '#111827'; g.fillRect(x, y + 6, 46, 3); g.fillRect(x + 4, y + 2, 8, 4); g.fillRect(x + 16, y + 2, 8, 4); circle(g, x + 8, y + 19, 4, '#111'); circle(g, x + 38, y + 19, 4, '#111'); }
		for (const [x, c] of [[20, '#dc2626'], [52, '#2563eb'], [104, '#16a34a']] as const) { g.fillStyle = c; g.beginPath(); g.arc(x, 66, 11, PI, 0); g.fill(); }
		g.fillStyle = '#111'; g.fillRect(110, 104, 14, 4); circle(g, 112, 110, 3, '#111'); circle(g, 123, 110, 3, '#111'); circle(g, 117, 98, 3, '#6b3f1d');
	},
	photos(g) { // three family portraits side by side (frames use thirds)
		const bg = ['#a5b4fc', '#fcd34d', '#86efac'], cl = ['#7c2d12', '#be185d', '#1d4ed8'], hat = ['#7c2d12', '#be185d', undefined];
		for (let i = 0; i < 3; i++) {
			const x0 = (i * TS) / 3;
			g.fillStyle = bg[i]; g.fillRect(x0, 0, TS / 3, TS);
			bust(g, x0 + TS / 6, 52, 13, i === 2 ? '#8d5524' : '#6b3f1d', cl[i], hat[i]);
		}
	},
	adire(g) {
		g.fillStyle = '#23396b'; g.fillRect(0, 0, TS, TS);
		g.strokeStyle = '#e8eefc'; g.lineWidth = 3;
		for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) for (const r of [5, 11, 17]) { g.beginPath(); g.arc(22 + x * 42, 22 + y * 42, r, 0, PI * 2); g.stroke(); }
		g.globalAlpha = 0.35; g.lineWidth = 2;
		for (let i = 0; i < TS; i += 14) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 10, TS); g.stroke(); }
		g.globalAlpha = 1;
	},
	mirror(g) {
		const gr = g.createLinearGradient(0, 0, TS, TS); gr.addColorStop(0, '#f1f7fb'); gr.addColorStop(0.5, '#bcd3e0'); gr.addColorStop(1, '#e7f0f5');
		g.fillStyle = gr; g.fillRect(0, 0, TS, TS);
		g.fillStyle = 'rgba(255,255,255,.7)';
		g.beginPath(); g.moveTo(20, 0); g.lineTo(44, 0); g.lineTo(0, 60); g.lineTo(0, 30); g.fill();
		g.beginPath(); g.moveTo(70, 0); g.lineTo(80, 0); g.lineTo(0, 110); g.lineTo(0, 96); g.fill();
	},
	rug(g) { // neutral: multiplied by the piece's tint
		g.fillStyle = '#ffffff'; g.fillRect(0, 0, TS, TS);
		g.strokeStyle = '#9ca3af'; g.lineWidth = 6; g.strokeRect(8, 8, TS - 16, TS - 16);
		g.lineWidth = 2; g.strokeRect(16, 16, TS - 32, TS - 32);
		g.fillStyle = '#c7cbd1'; g.beginPath(); g.ellipse(64, 64, 30, 22, 0, 0, PI * 2); g.fill();
		g.fillStyle = '#e5e7eb'; g.beginPath(); g.ellipse(64, 64, 18, 12, 0, 0, PI * 2); g.fill();
		g.fillStyle = '#9ca3af'; for (const [x, y] of [[26, 26], [102, 26], [26, 102], [102, 102]] as const) { g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y); g.fill(); }
	},
	rugAnkara(g) {
		g.fillStyle = '#d9822b'; g.fillRect(0, 0, TS, TS);
		for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) { const cx = 21 + x * 43, cy = 21 + y * 43; circle(g, cx, cy, 17, '#0f766e'); circle(g, cx, cy, 11, '#fde047'); circle(g, cx, cy, 5, '#7c2d12'); }
		g.strokeStyle = '#1f2937'; g.lineWidth = 6; g.strokeRect(3, 3, TS - 6, TS - 6);
	},
	prayer(g) {
		g.fillStyle = '#1f6b47'; g.fillRect(0, 0, TS, TS);
		g.strokeStyle = '#e7c76a'; g.lineWidth = 4; g.strokeRect(8, 8, TS - 16, TS - 16);
		g.fillStyle = '#2f8a5f'; g.beginPath(); g.moveTo(30, 112); g.lineTo(30, 52); g.quadraticCurveTo(64, 10, 98, 52); g.lineTo(98, 112); g.fill();
		g.strokeStyle = '#e7c76a'; g.lineWidth = 3; g.stroke();
		circle(g, 64, 40, 5, '#e7c76a');
	},
	sticker(g) { // the generator's pride
		g.fillStyle = '#facc15'; g.fillRect(0, 0, TS, TS);
		g.fillStyle = '#111111'; g.fillRect(0, 0, TS, 10); g.fillRect(0, TS - 10, TS, 10);
		text(g, 'I BETTER', 64, 36, 20, '#111111', 900); text(g, 'PASS MY', 64, 64, 20, '#111111', 900); text(g, 'NEIGHBOUR', 64, 92, 18, '#b91c1c', 900);
	},
	pages(g) { // an open book: two pages of lines, Psalm 91
		g.fillStyle = '#f6eed8'; g.fillRect(0, 0, TS, TS);
		g.fillStyle = '#d9cdb0'; g.fillRect(62, 0, 4, TS);
		g.fillStyle = '#9a8f78';
		for (let y = 22; y < TS - 8; y += 7) { g.fillRect(8, y, 48, 2); g.fillRect(72, y, 48, 2); }
		text(g, 'PSALM 91', 32, 11, 10, '#7f1d1d');
	},
	cert(g) {
		g.fillStyle = '#f7efd8'; g.fillRect(0, 0, TS, TS);
		g.strokeStyle = '#b8892b'; g.lineWidth = 5; g.strokeRect(6, 6, TS - 12, TS - 12);
		text(g, 'CERTIFICATE', 64, 30, 13, '#7c2d12');
		g.fillStyle = '#a8a29e'; for (let y = 52; y < 92; y += 9) g.fillRect(24, y, 80, 3);
		circle(g, 96, 104, 10, '#b91c1c');
	},
	clock(g) { paintClock(g); },
	degree(g) { // the framed degree: department and class from the player's record
		g.fillStyle = '#f7efd8'; g.fillRect(0, 0, TS, TS);
		g.strokeStyle = '#b8892b'; g.lineWidth = 5; g.strokeRect(5, 5, TS - 10, TS - 10);
		circle(g, 64, 28, 12, '#0f7a3c'); circle(g, 64, 28, 6, '#facc15');
		text(g, 'FEDERAL UNIVERSITY', 64, 50, 9, '#7c2d12', 800);
		const [deg, cls] = degreeText.split(' · ');
		text(g, deg || 'B.Sc.', 64, 70, deg && deg.length > 22 ? 8 : 10, '#111827', 700);
		text(g, cls ?? '', 64, 86, 9, '#374151', 600);
		g.fillStyle = '#a8a29e'; g.fillRect(24, 104, 30, 2); g.fillRect(74, 104, 30, 2);
	},
	occupied(g) { // the shared toilet's plate: a red band across the middle of the tile (planes use sub [0, .34, 1, .66])
		g.fillStyle = '#b91c1c'; g.fillRect(0, 43, TS, 42);
		g.strokeStyle = '#fef2f2'; g.lineWidth = 2; g.strokeRect(3, 46, TS - 6, 36);
		text(g, 'OCCUPIED', 64, 65, 17, '#ffffff', 800);
	},
	'fab:ankara': fabTile('ankara'),
	'fab:adire': fabTile('adire'),
	'fab:asooke': fabTile('asooke'),
	'fab:stripes': fabTile('stripes'),
	'fab:plain': fabTile('plain')
};

/** the framed degree's text; the tile is repainted when it changes */
let degreeText = '';
function setDegree(sx: string) {
	if (sx === degreeText) return;
	degreeText = sx;
	for (const a of liveAtlases) if (a.painted.has('degree')) paintTile(a, 'degree', true);
}

/** the pastor's wall clock: one atlas tile, redrawn once a minute with the room city's time */
let clockAt = { hour: 10, minute: 10 };
function paintClock(g: CanvasRenderingContext2D) {
	const { hour, minute } = clockAt, c = TS / 2;
	circle(g, c, c, 62, '#fffdf6');
	g.fillStyle = '#7c2d12';
	for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2; g.fillRect(c + Math.sin(a) * 54 - 2, c - Math.cos(a) * 54 - 2, 4, 4); }
	bust(g, c, c - 12, 14, '#5b3417', '#1f2937');
	g.fillStyle = '#111'; g.fillRect(c - 9, c - 15, 7, 3); g.fillRect(c + 2, c - 15, 7, 3);
	text(g, "GOD'S TIME IS THE BEST", c, c + 34, 7, '#7c2d12', 800);
	const hand = (a: number, len: number, w: number) => { g.strokeStyle = '#111827'; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.sin(a) * len, c - Math.cos(a) * len); g.stroke(); };
	hand((((hour % 12) + minute / 60) / 12) * PI * 2, 30, 5);
	hand((minute / 60) * PI * 2, 44, 3);
	circle(g, c, c, 4, '#c9a227');
}
/** redraws the clock hands (call with the room city's local hour and minute) */
export function drawClock(hour: number, minute: number) {
	if (clockAt.hour === hour && clockAt.minute === minute) return;
	clockAt = { hour, minute };
	for (const a of liveAtlases) if (a.painted.has('clock')) paintTile(a, 'clock', true);
}

// ---------------------------------------------------------------- the kit

/** shared animated-part materials: the TV screen cycles colour, the puff fades */
const SCREEN_CYCLE = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#06b6d4'];
const animMats = new WeakMap<object, { screen: THREE_NS.MeshBasicMaterial; screenOff: THREE_NS.MeshBasicMaterial; puff: THREE_NS.MeshBasicMaterial }>();
function animMatsOf(THREE: Three) {
	let m = animMats.get(THREE);
	if (!m) {
		m = {
			screen: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(SCREEN_CYCLE[0]) }),
			screenOff: new THREE.MeshBasicMaterial({ color: 0x15171c }),
			puff: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false })
		};
		for (const x of Object.values(m)) x.userData.shared = true;
		animMats.set(THREE, m);
	}
	return m;
}

class KitImpl implements Kit {
	prims = 0;
	parts = 0;
	private quiet = 0;
	private parent: THREE_NS.Object3D;
	constructor(private T: Three, private root: THREE_NS.Group, readonly low: boolean, private atlas: Atlas | null) {
		this.parent = root;
	}
	private count() { if (!this.quiet) this.prims++; }
	private seg(n: number) { return this.low ? Math.max(Math.min(n, 5), Math.round(n * 0.5)) : n; }
	private skip(o?: PartO) { return !!o?.fine && this.low; }

	private place(mesh: THREE_NS.Mesh, h: number, x: number, y: number, z: number, o: PartO) {
		if (o.pb) mesh.geometry.translate(0, h / 2, 0);
		mesh.position.set(x, o.pb || o.cy ? y : y + h / 2, z);
		// tilt first (x, z), then turn about y: the natural order for furniture parts
		mesh.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ');
		if (o.s) mesh.scale.set(o.s[0], o.s[1], o.s[2]);
		this.parent.add(mesh);
		this.parts++;
	}
	/** colours a part: merged by kind, or kept as its own mesh (fabric, nylon, named) */
	private paint(mesh: THREE_NS.Mesh, c: Col, o: PartO) {
		const T = this.T, m = o.m ?? 'o', hex = hexOf(c);
		if (o.mat === 'nylon') { mesh.material = nylonMat(T); mesh.userData.keep = true; return; }
		if (isFab(c) && this.atlas) {
			const tile = `fab:${fabOf(c)}`;
			this.toAtlas(mesh, isTile(tile) ? tile : 'fab:plain', '#ffffff', [0, 0, 1, 1]);
			mesh.castShadow = true;
			return;
		}
		if (o.id) {
			mesh.name = o.id;
			mesh.material = m === 'e' ? basicMat(T, hex) : m === 'g' ? glassMat(T, hex) : toonMat(T, hex);
			mesh.userData.keep = true;
			mesh.userData.c = hex;
			return;
		}
		mesh.material = kindMat(T, m);
		mesh.userData.c = hex;
		mesh.userData.mk = m;
	}
	private mesh(geo: THREE_NS.BufferGeometry) { return new this.T.Mesh(geo, kindMat(this.T, 'o')); }
	/** maps a part's 0..1 UVs into an atlas tile and tints it through a colour attribute */
	private toAtlas(mesh: THREE_NS.Mesh, tile: Tile, tint: Col, s: [number, number, number, number]) {
		const T = this.T, a = this.atlas!, geo = mesh.geometry;
		paintTile(a, tile);
		const [u0, v0, u1, v1] = tileRect(tile);
		const uv = geo.getAttribute('uv');
		for (let i = 0; i < uv.count; i++) {
			const u = s[0] + (s[2] - s[0]) * uv.getX(i), v = s[1] + (s[3] - s[1]) * uv.getY(i);
			uv.setXY(i, u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);
		}
		const col = new T.Color(hexOf(tint)), n = geo.getAttribute('position').count;
		const arr = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
		geo.setAttribute('color', new T.BufferAttribute(arr, 3));
		mesh.material = mapMat(T, a.tex, { alphaTest: 0.5, offset: true, vc: true });
		mesh.userData.keep = true;
		mesh.userData.atlas = true;
	}

	box(w: number, h: number, d: number, c: Col, x = 0, y = 0, z = 0, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		const mesh = this.mesh(new this.T.BoxGeometry(w, h, d));
		this.paint(mesh, c, o);
		this.place(mesh, h, x, y, z, o);
	}
	rbox(w: number, h: number, d: number, r: number, c: Col, x = 0, y = 0, z = 0, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		// thin parts and low LOD round with one segment (108 triangles instead of 300): the bevel reads the same
		const seg = o.seg ?? (this.low || Math.min(w, h, d) < 0.3 ? 1 : 2);
		const geo = RB ? new RB(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2)) : new this.T.BoxGeometry(w, h, d);
		const mesh = this.mesh(geo);
		this.paint(mesh, c, o);
		this.place(mesh, h, x, y, z, o);
	}
	cyl(rt: number, rb: number, h: number, c: Col, x = 0, y = 0, z = 0, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		const geo = new this.T.CylinderGeometry(rt, rb, h, o.sq ? 4 : this.seg(o.seg ?? 12), 1, !!o.open);
		if (o.sq) geo.rotateY(PI / 4);
		if (o.sqr || o.folds) {
			// rounded-rectangle sections and fabric folds round the rim (the mosquito net)
			const p = geo.getAttribute('position'), e = o.sqr ? 2 / o.sqr : 1, amp = o.amp ?? 0.03, n = o.folds ?? 0;
			for (let i = 0; i < p.count; i++) {
				const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
				if (r < 1e-6) continue;
				const a = Math.atan2(z, x), c = Math.cos(a), sn = Math.sin(a), f = r * (1 + (n ? amp * Math.sin(a * n) : 0));
				p.setXYZ(i, Math.sign(c) * Math.pow(Math.abs(c), e) * f, p.getY(i), Math.sign(sn) * Math.pow(Math.abs(sn), e) * f);
			}
			geo.computeVertexNormals();
		}
		const mesh = this.mesh(geo);
		this.paint(mesh, c, o);
		this.place(mesh, h, x, y, z, o);
	}
	sph(r: number, c: Col, x = 0, y = 0, z = 0, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		const ws = this.seg(o.seg ?? 10), hs = Math.max(3, Math.round(ws * 0.7));
		const mesh = this.mesh(new this.T.SphereGeometry(r, ws, hs));
		this.paint(mesh, c, o);
		this.place(mesh, 2 * r * (o.s?.[1] ?? 1), x, y, z, { ...o, pb: false });
	}
	tor(R: number, r: number, c: Col, x = 0, y = 0, z = 0, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		const mesh = this.mesh(new this.T.TorusGeometry(R, r, Math.max(3, this.seg(4)), this.seg(o.seg ?? 20), o.arc ?? PI * 2));
		this.paint(mesh, c, o);
		this.place(mesh, 0, x, y, z, { ...o, cy: true, pb: false });
	}
	legs(w: number, d: number, h: number, t: number, c: Col, inset = 0, x = 0, z = 0) {
		this.count();
		this.quiet++;
		for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.box(t, h, t, c, x + sx * (w / 2 - t / 2 - inset), 0, z + sz * (d / 2 - t / 2 - inset));
		this.quiet--;
	}
	slats(n: number, len: number, t: number, depth: number, c: Col, x: number, y0: number, y1: number, z: number, tilt: number, m: Mk = 'o') {
		this.count();
		this.quiet++;
		for (let i = 0; i < n; i++) this.box(len, t, depth, c, x, n > 1 ? y0 + ((y1 - y0) * i) / (n - 1) : y0, z, { rx: tilt, m, cy: true });
		this.quiet--;
	}
	row(n: number, w: number, h: number, d: number, c: Col | readonly Col[], a0: number, a1: number, y: number, z: number, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		this.quiet++;
		const cs = typeof c === 'string' ? [c] : c;
		for (let i = 0; i < n; i++) {
			const a = n > 1 ? a0 + ((a1 - a0) * i) / (n - 1) : a0;
			const hh = o.vary ? h * (0.78 + 0.22 * (((i * 7) % 5) / 4)) : h;
			if (o.axis === 'z') this.box(w, hh, d, cs[i % cs.length], z, y, a, { ...o, fine: false });
			else this.box(w, hh, d, cs[i % cs.length], a, y, z, { ...o, fine: false });
		}
		this.quiet--;
	}
	many(n: number, fn: (i: number) => void) {
		this.count();
		this.quiet++;
		for (let i = 0; i < n; i++) fn(i);
		this.quiet--;
	}
	/** a textured (atlas) or flat part; `geo` already has 0..1 UVs */
	private textured(geo: THREE_NS.BufferGeometry, tex: Tex, h: number, x: number, y: number, z: number, o: PartO) {
		const T = this.T;
		const tint = o.c ?? '#ffffff';
		const mesh = this.mesh(geo);
		if (isTile(tex)) {
			if (this.atlas) {
				this.toAtlas(mesh, tex, tint, o.sub ?? [0, 0, 1, 1]);
			} else {
				// headless: the tile's average colour, multiplied by the tint
				const a = new T.Color(TILE_FLAT[tex]).multiply(new T.Color(hexOf(tint)));
				this.paint(mesh, `#${a.getHexString()}`, o);
			}
		} else if (tex && typeof tex === 'object') {
			mesh.material = toonMat(T, '#ffffff', tex);
			mesh.userData.keep = true;
		} else {
			this.paint(mesh, typeof tex === 'string' ? tex : tint, o);
		}
		this.place(mesh, h, x, y, z, o);
	}
	plane(w: number, h: number, tex: Tex, x = 0, y = 0, z = 0, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		const geo = o.round ? new this.T.CircleGeometry(w / 2, this.seg(20)) : new this.T.PlaneGeometry(w, h);
		this.textured(geo, tex, o.round ? w : h, x, y, z, o);
	}
	tbox(w: number, h: number, d: number, tile: Tile, x = 0, y = 0, z = 0, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		this.textured(new this.T.BoxGeometry(w, h, d), tile, h, x, y, z, o);
	}
	cloth(w: number, h: number, tex: Tex, x = 0, y = 0, z = 0, o: PartO = {}) {
		if (this.skip(o)) return;
		this.count();
		const folds = o.folds ?? 3, amp = o.amp ?? 0.03, n = this.low ? folds * 2 : folds * 4;
		const geo = new this.T.PlaneGeometry(w, h, n, 1);
		const p = geo.getAttribute('position');
		for (let i = 0; i < p.count; i++) p.setZ(i, amp * Math.sin(((p.getX(i) / w) + 0.5) * folds * PI * 2));
		geo.computeVertexNormals();
		this.textured(geo, tex, h, x, y, z, o);
	}
	at(x: number, z: number, ry: number, build: (k: Kit) => void, y = 0) {
		const g = new this.T.Group();
		g.position.set(x, y, z);
		g.rotation.y = ry;
		const prev = this.parent;
		prev.add(g);
		this.parent = g;
		try { build(this); } finally { this.parent = prev; }
		// animated groups made inside go up to the root (bake keeps only the root's direct anim children), keeping their place
		const anims = g.children.filter((c) => c.userData.anim);
		if (anims.length) {
			this.root.updateMatrixWorld(true);
			for (const c of anims) this.root.attach(c);
		}
	}
	anim(name: 'spin' | 'screen' | 'puff' | 'door', build: (k: Kit) => void, at: [number, number, number] = [0, 0, 0], axis: 'y' | 'z' = 'z') {
		const T = this.T;
		const g = new T.Group();
		const prev = this.parent;
		this.parent = g;
		build(this);
		this.parent = prev;
		const baked = bake(T, g, { ao: false, castShadow: false });
		baked.name = name;
		baked.userData.anim = name;
		baked.userData.axis = axis;
		baked.position.set(...at);
		const am = animMatsOf(T);
		baked.traverse((o) => {
			const mesh = o as THREE_NS.Mesh;
			if (!mesh.isMesh) return;
			if (name === 'screen' && mesh.userData.kind === 'e') mesh.material = am.screen;
			if (name === 'puff') mesh.material = am.puff;
		});
		// inside an at() block it goes under that block (at() lifts it to the root with its transform)
		prev.add(baked);
	}
}

/**
 * Joins the kept static parts of a baked piece that share a material (every atlas print, the
 * fabric panels of a curtain, the two nylon covers) into one mesh each, so a piece costs at most
 * three merged draw calls plus one per distinct texture. Named parts ('led', 'flame') and
 * animated groups stay as they are.
 */
function mergeKept(THREE: Three, g: THREE_NS.Group) {
	const groups = new Map<THREE_NS.Material, THREE_NS.Mesh[]>();
	for (const c of g.children) {
		const m = c as THREE_NS.Mesh;
		if (!m.isMesh || m.userData.kind || m.userData.anim || m.name || Array.isArray(m.material)) continue;
		const list = groups.get(m.material);
		if (list) list.push(m); else groups.set(m.material, [m]);
	}
	for (const [material, parts] of groups) {
		if (parts.length < 2) continue;
		const names = ['position', 'normal', 'uv', 'color'].filter((n) => parts.every((m) => m.geometry.getAttribute(n)));
		const out: Record<string, number[]> = Object.fromEntries(names.map((n) => [n, []]));
		for (const m of parts) {
			m.updateMatrix();
			const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
			geo.applyMatrix4(m.matrix);
			for (const n of names) {
				const a = geo.getAttribute(n), dst = out[n];
				for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) dst.push(a.getComponent(i, k));
			}
			geo.dispose();
			m.geometry.dispose();
			m.removeFromParent();
		}
		const geo = new THREE.BufferGeometry();
		for (const n of names) geo.setAttribute(n, new THREE.Float32BufferAttribute(out[n], n === 'uv' ? 2 : 3));
		geo.computeBoundingSphere();
		const mesh = new THREE.Mesh(geo, material);
		mesh.userData.keep = true;
		if (parts[0].userData.atlas) mesh.userData.atlas = true;
		mesh.castShadow = parts.some((p) => p.castShadow);
		mesh.receiveShadow = true;
		g.add(mesh);
	}
}

// ---------------------------------------------------------------- recipes

const P = {
	white: '#f4f4f0', cream: '#efe6d2', black: '#1d1f24', char: '#2b2d33', grey: '#6b7280', greyL: '#cfd4db', steel: '#a3aab5',
	gold: '#c9a227', brass: '#b8892b', leaf: '#2f7a45', leafD: '#1f5a33', terracotta: '#b65a3a', soil: '#3b2a20',
	woodL: '#c8a27a', woodM: '#9a6b43', woodD: '#7a4e2d', woodK: '#3b2a20', pillow: '#f7f3ea', bulb: '#fff3c4', warm: '#ffe2a0'
};
const BOOKS = [
	['#b91c1c', '#1d4ed8', '#f59e0b', '#15803d', '#7c3aed', '#f4f4f0'],
	['#0f766e', '#be185d', '#facc15', '#1f2937', '#ea580c', '#e5e7eb'],
	['#7c2d12', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2']
] as const;
const side = (i: number) => (i ? 1 : -1);

/** a frame and its print, 2 primitives; wall items stand off the wall at z = 0 */
function framed(k: Kit, w: number, h: number, tex: Tex, fc: Col, y0 = 0, x = 0, o: PartO = {}) {
	k.box(w, h, 0.03, fc, x, y0, 0.015);
	k.plane(w - 0.05, h - 0.05, tex, x, y0 + 0.025, 0.032, o);
}
function nail(k: Kit, y: number) {
	k.cyl(0.006, 0.006, 0.02, P.char, 0, y, 0.01, { rx: PI / 2, cy: true });
}
function rugPlane(k: Kit, W: number, D: number, top: Tex, base: Col, tint?: Col, fringe: Col = P.cream) {
	k.box(W, 0.008, D, base, 0, 0, 0);
	k.plane(W - 0.03, D - 0.03, top, 0, 0.0095, 0, { rx: -PI / 2, cy: true, c: tint });
	k.many(2, (i) => k.row(Math.max(4, Math.round(D / 0.11)), 0.07, 0.004, 0.035, fringe, -D / 2 + 0.03, D / 2 - 0.03, 0, side(i) * (W / 2 + 0.03), { axis: 'z' }));
	k.many(2, (i) => k.box(W, 0.01, 0.025, sh(base, 0.8), 0, 0, side(i) * (D / 2 - 0.012)));
	k.box(0.22, 0.012, 0.22, sh(base, 0.9), W / 2 - 0.13, 0.008, D / 2 - 0.13, { ry: PI / 4, rx: 0.12, fine: true });
}
/** a wire hung along a curve: thin cylinders between successive points */
function wire(k: Kit, pts: [number, number][], z: number, c: Col, r = 0.004) {
	k.many(pts.length - 1, (i) => {
		const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
		const len = Math.hypot(x1 - x0, y1 - y0);
		k.cyl(r, r, len, c, (x0 + x1) / 2, (y0 + y1) / 2, z, { rz: Math.atan2(y1 - y0, x1 - x0) - PI / 2, cy: true, seg: 5 });
	});
}
function screenTv(k: Kit, w: number, h: number, y: number, z: number) {
	k.box(w + 0.06, h + 0.06, 0.05, P.black, 0, y, z);
	k.anim('screen', (a) => a.plane(w, h, null, 0, 0, 0, { m: 'e', c: '#ffffff', cy: true }), [0, y + 0.03 + h / 2, z + 0.026]);
}
function pillowsOn(k: Kit, n: number, w: number, y: number, z: number, span: number, c: Col = P.pillow) {
	k.many(n, (i) => k.rbox(w, 0.11, 0.32, 0.05, c, n > 1 ? -span / 2 + (span * i) / (n - 1) : 0, y, z));
}

// ---------------------------------------------------------------- kitchens (update 3)

/** the kerosene stove's wooden stand: the burner's pot support ends up at cooking height (KERO_STAND + 0.28) */
const KERO_STAND = 0.42;
/** the green kerosene stove itself (tank, wick burner, the blue ring, three pot supports), its base at y = 0 */
function keroBody(k: Kit, s = 1) {
	k.cyl(0.15 * s, 0.16 * s, 0.12 * s, '#1e7a5a', 0, 0, 0);
	k.cyl(0.025 * s, 0.025 * s, 0.03 * s, P.char, 0.11 * s, 0.12 * s, 0.04 * s, { fine: true });
	k.cyl(0.095 * s, 0.1 * s, 0.1 * s, '#4b5563', 0, 0.12 * s, 0);
	k.tor(0.07 * s, 0.013 * s, '#60a5fa', 0, 0.226 * s, 0, { rx: PI / 2, m: 'e', id: 'flame' });
	k.many(3, (i) => { const a = (i / 3) * PI * 2; k.box(0.025 * s, 0.08 * s, 0.05 * s, P.char, Math.sin(a) * 0.11 * s, 0.2 * s, Math.cos(a) * 0.11 * s, { ry: a }); });
	k.tor(0.1 * s, 0.007, P.char, 0, 0.28 * s, 0, { rx: PI / 2, seg: 14 });
}
/** the corridor kitchen's bench: top height, and the two stoves' scale and centres along it (one cell, 0.5 m) */
const SHARED = { top: 0.52, s: 0.72, xs: [-0.115, 0.115] as const };
/**
 * A fridge cabinet open at the front behind its door (the door is an anim('door') part of the recipe): a solid back, two
 * sides, a top and a bottom round a 7 cm cavity, the lit back of the cavity, shelves and food on them (`inside`: over the
 * whole width, or only the right half for a two-door fridge). The door's back face sits at z + d/2 - 0.035.
 */
function fridgeShell(k: Kit, w: number, h: number, d: number, c: Col, x: number, y: number, z: number, whole: boolean) {
	const front = z + d / 2 - 0.035, cav = 0.07, back = d - 0.035 - cav, zc = front - cav / 2;
	k.rbox(w, h, back, 0.03, c, x, y, z - d / 2 + back / 2);
	k.many(2, (i) => k.box(0.02, h, cav, c, x + side(i) * (w / 2 - 0.01), y, zc));
	k.box(w, 0.02, cav, c, x, y + h - 0.02, zc);
	k.box(w, 0.02, cav, c, x, y, zc);
	const iw = whole ? w - 0.04 : w / 2 - 0.03, ix = whole ? x : x + w / 4;
	k.box(iw, h - 0.06, 0.004, '#dbeafe', ix, y + 0.03, front - cav + 0.003, { m: 'e' });
	k.many(2, (i) => k.box(iw, 0.012, cav - 0.012, '#f8fafc', ix, y + 0.55 + i * 0.45, zc));
	k.cyl(0.06, 0.055, 0.09, '#b91c1c', ix - iw / 4, y + 0.562, zc, { s: [1, 1, 0.45], fine: true });
	k.cyl(0.025, 0.025, 0.22, '#93c5fd', ix + iw / 4, y + 1.012, zc, { m: 'g', fine: true });
	k.cyl(0.03, 0.03, 0.07, '#facc15', ix - iw / 5, y + 1.012, zc, { fine: true });
	k.box(iw * 0.5, 0.06, cav - 0.02, '#fef3c7', ix, y + 0.1, zc, { fine: true });
}

interface FittedLayout { d: number; z0: number; top: number; fw: number; runL: number; runR: number; runW: number; runC: number; sx: number; hx: number; kx: number; kz: number }
/**
 * An abroad fitted kitchen along a run W metres long (1.5 in the rooms and studios, 2 in the basement, 3 in the Houston
 * flat): a fridge-freezer at the left end (W ≥ 1.5), then base units under a worktop with the sink, the kettle and the
 * electric hob over an oven towards the right. Shared by the floor recipe, its wall part and HOB.
 */
function fittedLayout(W: number, D: number): FittedLayout {
	const d = Math.min(0.6, D - 0.02), z0 = -D / 2 + d / 2 + 0.01, top = 0.9;
	const fw = W >= 1.45 ? 0.56 : 0;
	const runL = -W / 2 + fw, runR = W / 2, runW = runR - runL, runC = (runL + runR) / 2;
	const sx = runL + Math.min(0.8, Math.max(0.21, runW * 0.3));
	const hx = runR - (runW > 2 ? 0.75 : 0.27);
	const roomy = sx - runL > 0.5;
	return { d, z0, top, fw, runL, runR, runW, runC, sx, hx, kx: roomy ? runL + 0.17 : sx + 0.13, kz: roomy ? z0 : z0 - d / 2 + 0.1 };
}
function fittedBase({ k, W, D }: RC) {
	const L = fittedLayout(W, D), { d, z0, top } = L, fz = z0 + d / 2;
	if (L.fw) {
		// the fridge-freezer: steel, the freezer line, two bar handles
		const fx = -W / 2 + L.fw / 2;
		k.rbox(L.fw - 0.02, 1.78, d - 0.02, 0.03, '#d4d8de', fx, 0, z0);
		k.box(L.fw - 0.06, 0.01, 0.006, '#9ca3af', fx, 1.12, fz - 0.007);
		k.many(2, (i) => k.box(0.022, i ? 0.5 : 0.3, 0.025, P.steel, fx + L.fw / 2 - 0.09, i ? 0.5 : 1.24, fz + 0.005));
	}
	// base units: plinth, carcass, door fronts with bar handles, the worktop
	k.box(L.runW, 0.1, d - 0.06, P.char, L.runC, 0, z0 - 0.025);
	k.box(L.runW, top - 0.14, d - 0.03, '#eef2f6', L.runC, 0.1, z0 - 0.01);
	const n = Math.max(2, Math.round(L.runW / 0.5)), cw = L.runW / n;
	k.row(n, cw - 0.015, top - 0.17, 0.014, '#ffffff', L.runL + cw / 2, L.runR - cw / 2, 0.11, fz - 0.01);
	k.row(n, 0.14, 0.014, 0.02, P.steel, L.runL + cw / 2, L.runR - cw / 2, top - 0.15, fz + 0.005, { fine: true });
	k.box(L.runW + 0.01, 0.04, d + 0.02, '#d6d3d1', L.runC, top - 0.04, z0 + 0.005);
	// the sink: a steel bowl and drainer, a swan-neck tap
	k.box(0.4, 0.012, 0.36, P.steel, L.sx, top, z0 + 0.01);
	k.box(0.3, 0.004, 0.28, '#64748b', L.sx, top + 0.012, z0 + 0.01);
	k.cyl(0.012, 0.012, 0.26, P.steel, L.sx, top, z0 - d / 2 + 0.07, { seg: 8 });
	k.tor(0.06, 0.011, P.steel, L.sx, top + 0.26, z0 - d / 2 + 0.13, { arc: PI, ry: PI / 2, seg: 10, fine: true });
	// the oven under the hob: a dark glass door, a bar handle, the control strip
	k.box(0.54, 0.5, 0.014, '#111827', L.hx, 0.16, fz);
	k.box(0.42, 0.26, 0.004, '#334155', L.hx, 0.24, fz + 0.009, { m: 'g' });
	k.box(0.44, 0.02, 0.03, P.steel, L.hx, 0.6, fz + 0.02);
	k.box(0.54, 0.09, 0.014, '#1f2937', L.hx, 0.68, fz);
	k.row(4, 0.03, 0.03, 0.012, P.steel, L.hx - 0.18, L.hx + 0.18, 0.7, fz + 0.012, { fine: true });
	// the electric hob: black glass with four rings
	k.box(0.56, 0.008, 0.5, '#0b1220', L.hx, top, z0);
	k.many(4, (i) => k.tor(i % 2 ? 0.065 : 0.085, 0.006, '#7f1d1d', L.hx + (i % 2 ? 0.13 : -0.13), top + 0.009, z0 + (i < 2 ? -0.11 : 0.11), { rx: PI / 2, seg: 16 }));
	// the kettle (and a mug) on the worktop
	k.cyl(0.07, 0.085, 0.2, '#f8fafc', L.kx, top, L.kz, { seg: 12 });
	k.box(0.03, 0.16, 0.1, P.char, L.kx - 0.08, top + 0.04, L.kz, { fine: true });
	k.cyl(0.015, 0.02, 0.08, '#f8fafc', L.kx + 0.08, top + 0.1, L.kz, { rz: -0.9, fine: true });
	k.cyl(0.04, 0.04, 0.09, '#dc2626', L.kx + 0.02, top, L.kz + 0.15, { seg: 10, fine: true });
}
/** the Nigerian kitchen counter's run: cupboards from the left end, the gas cooker (cw wide), the cylinder's bay at the right end */
function ngCounterLayout(W: number) {
	const cw = 0.6, bay = 0.42, cx = W / 2 - bay - cw / 2;
	return { cw, bay, cx, runR: cx - cw / 2 };
}
/** the fitted kitchen's wall part: the splashback, wall cupboards over the run and a hood over the hob */
function fittedWall({ k, W, D }: RC) {
	const L = fittedLayout(W, D), zb = -D / 2;
	k.box(L.runW, 0.5, 0.012, '#e2e8f0', L.runC, L.top, zb + 0.06);
	const y0 = 1.42, ch = 0.55, cd = 0.32, zc = zb + 0.05 + cd / 2;
	const segs: [number, number][] = [[L.runL, L.hx - 0.33], [L.hx + 0.33, L.runR]].filter(([a, b]) => b - a > 0.25) as [number, number][];
	for (const [a, b] of segs) {
		const w = b - a, c = (a + b) / 2, n = Math.max(1, Math.round(w / 0.5));
		k.box(w, ch, cd, '#eef2f6', c, y0, zc);
		k.row(n, w / n - 0.015, ch - 0.03, 0.014, '#ffffff', a + w / n / 2, b - w / n / 2, y0 + 0.015, zc + cd / 2);
		k.row(n, 0.12, 0.014, 0.02, P.steel, a + w / n / 2, b - w / n / 2, y0 + 0.05, zc + cd / 2 + 0.01, { fine: true });
	}
	// the cooker hood
	k.box(0.58, 0.1, 0.42, P.steel, L.hx, 1.5, zb + 0.06 + 0.21);
	k.box(0.26, 0.42, 0.22, '#b8bec8', L.hx, 1.6, zb + 0.06 + 0.11);
}

export const PIECES: Record<string, Recipe> = {
	// ---------------------------------------------------------------- sleep
	mat: ({ k, W, D }) => {
		const L = D - 0.3, z0 = 0.12;
		k.tbox(W - 0.06, 0.02, L, 'raffia', 0, 0, z0);
		k.many(2, (i) => k.box(0.035, 0.026, L, P.woodD, side(i) * (W / 2 - 0.045), 0, z0));
		k.cyl(0.07, 0.07, W - 0.06, '#c79c55', 0, 0.07, -D / 2 + 0.1, { rz: PI / 2, cy: true });
		k.rbox(0.42, 0.1, 0.28, 0.04, P.pillow, -0.14, 0.02, -D / 2 + 0.38);
		k.box(0.42, 0.05, 0.3, 'fabric:ankara', 0.16, 0.02, 0.45, { ry: 0.25 });
		k.row(2, 0.09, 0.025, 0.24, '#2563eb', 0.28, 0.4, 0, D / 2 - 0.15, { fine: true });
	},
	airbed: ({ k, W, D }) => {
		k.rbox(W - 0.04, 0.22, D - 0.04, 0.07, '#3d4f6e', 0, 0, 0);
		k.many(4, (i) => k.cyl(0.035, 0.035, D - 0.5, '#4a5f82', -W / 2 + 0.2 + i * ((W - 0.4) / 3), 0.21, 0.12, { rx: PI / 2, cy: true, seg: 8 }));
		k.rbox(W - 0.1, 0.12, 0.32, 0.05, '#4a5f82', 0, 0.2, -D / 2 + 0.22);
		k.box(W * 0.7, 0.03, D * 0.45, '#e2e8f0', 0.06, 0.22, 0.3, { rz: 0.04 });
		k.box(0.12, 0.08, 0.1, P.char, W / 2 + 0.02, 0, -D / 2 + 0.1);
		k.cyl(0.01, 0.01, 0.4, P.char, W / 2 + 0.02, 0.06, -D / 2 + 0.32, { rx: PI / 2, cy: true, fine: true });
	},
	mattress: ({ k, W, D }) => {
		k.rbox(W - 0.06, 0.18, D - 0.06, 0.05, '#dfe7f2', 0, 0, 0);
		k.box(W - 0.05, 0.02, D - 0.05, '#c3cfdf', 0, 0.08, 0, { fine: true });
		k.box(W - 0.1, 0.014, D - 0.4, '#8fb8de', 0, 0.176, 0.13);
		pillowsOn(k, 2, 0.5, 0.18, -D / 2 + 0.25, 0.66);
		k.rbox(W - 0.14, 0.05, 0.42, 0.02, '#7c2d12', 0, 0.186, D / 2 - 0.32);
		k.box(0.07, 0.012, 0.14, P.black, W / 2 - 0.22, 0.19, 0.25, { ry: 0.3, fine: true });
	},
	bed: ({ k, W, D, T }) => {
		const t = T ?? P.woodD, dk = sh(t, 0.78);
		k.legs(W - 0.04, D - 0.1, 0.14, 0.08, dk, 0, 0, 0.05);
		k.box(W, 0.2, D - 0.12, t, 0, 0.12, 0.06);
		k.rbox(W - 0.12, 0.22, D - 0.24, 0.06, '#eef2f8', 0, 0.3, 0.08);
		k.box(W, 0.86, 0.08, t, 0, 0, -D / 2 + 0.04);
		k.box(W + 0.04, 0.05, 0.12, dk, 0, 0.86, -D / 2 + 0.04);
		k.box(W, 0.48, 0.06, t, 0, 0, D / 2 - 0.03);
		pillowsOn(k, 2, 0.62, 0.52, -D / 2 + 0.3, 0.84);
		k.box(W - 0.1, 0.06, D * 0.58, '#3b6fb6', 0, 0.51, 0.42);
		k.box(W - 0.08, 0.07, 0.16, '#5b8bd0', 0, 0.515, 0.42 - D * 0.29 + 0.08);
	},
	bedOrtho: ({ k, W, D, T }) => {
		const t = T ?? '#6b7280';
		k.legs(W - 0.1, D - 0.2, 0.1, 0.05, P.char, 0, 0, 0.08);
		k.rbox(W - 0.02, 0.3, D - 0.16, 0.05, t, 0, 0.08, 0.08);
		k.rbox(W - 0.12, 0.22, D - 0.3, 0.07, '#f3f4f6', 0, 0.34, 0.12);
		k.rbox(W + 0.06, 1.1, 0.14, 0.06, t, 0, 0, -D / 2 + 0.07);
		k.row(5, 0.014, 0.72, 0.01, sh(t, 0.7), -W / 2 + 0.25, W / 2 - 0.25, 0.3, -D / 2 + 0.145, { fine: true });
		k.box(W - 0.1, 0.06, D * 0.55, '#f8fafc', 0, 0.54, 0.42);
		k.box(W - 0.06, 0.07, 0.4, accent(hexOf(t)), 0, 0.55, D / 2 - 0.42);
		pillowsOn(k, 2, 0.62, 0.56, -D / 2 + 0.36, 0.84, '#ffffff');
		k.rbox(0.42, 0.14, 0.12, 0.05, t, 0, 0.6, -D / 2 + 0.56);
	},
	bedKing: ({ k, W, D, T }) => {
		const t = T ?? '#7c2d12';
		k.legs(W - 0.12, D - 0.2, 0.12, 0.07, P.gold, 0, 0, 0.1);
		k.rbox(W - 0.02, 0.32, D - 0.2, 0.06, t, 0, 0.1, 0.1);
		k.rbox(W - 0.14, 0.24, D - 0.34, 0.08, '#fbfaf7', 0, 0.38, 0.14);
		k.rbox(W + 0.2, 1.24, 0.18, 0.08, t, 0, 0, -D / 2 + 0.09);
		k.box(W + 0.24, 0.06, 0.2, P.gold, 0, 1.24, -D / 2 + 0.09);
		k.many(6, (i) => k.sph(0.026, sh(t, 0.6), ((i % 3) - 1) * 0.72, 0.72 + Math.floor(i / 3) * 0.3, -D / 2 + 0.185, { cy: true, fine: true, seg: 6 }));
		k.box(W - 0.12, 0.07, D * 0.52, '#f8f4e8', 0, 0.6, 0.46);
		k.box(W - 0.06, 0.08, 0.36, P.gold, 0, 0.61, D / 2 - 0.4);
		pillowsOn(k, 2, 0.72, 0.62, -D / 2 + 0.36, 1.0, '#ffffff');
		k.many(2, (i) => k.rbox(0.42, 0.18, 0.12, 0.05, t, side(i) * 0.3, 0.64, -D / 2 + 0.6));
	},
	net: ({ k, W, D, H, ctx }) => {
		// gathered on a ring at the hook, falling in folds round the bed to the floor (ctx.drop: the floor, below the base)
		const fl = -Math.max(0, ctx.drop ?? 0.8), skirt = fl + Math.min(1.55, H + Math.max(0, ctx.drop ?? 0.8) - 0.55), ring = H - 0.16;
		// the hem stops just above the mattress: down to the floor, two layers of white gauze read as a frosted box
		// that hid the bed
		const hem = fl + 0.5;
		const s: [number, number, number] = [W * 0.5, 1, D * 0.5];
		k.cyl(1, 1.07, skirt - hem, '#f4f7fb', 0, hem, 0, { open: true, seg: 48, sqr: 5, folds: 22, amp: 0.085, s, m: 'g' });
		k.cyl(0.12 / (W * 0.5), 1, ring - skirt, '#f4f7fb', 0, skirt, 0, { open: true, seg: 48, sqr: 5, folds: 22, amp: 0.07, s, m: 'g' });
		k.tor(0.12, 0.012, '#d1d5db', 0, ring, 0, { rx: PI / 2 });
		k.cyl(0.005, 0.005, H - ring, '#9ca3af', 0, ring, 0);
	},

	// ---------------------------------------------------------------- sit
	plasticChair: ({ k, T }) => {
		const t = T ?? P.white, dk = sh(t, 0.84);
		k.rbox(0.46, 0.04, 0.44, 0.02, t, 0, 0.4, 0.01);
		k.box(0.44, 0.03, 0.03, dk, 0, 0.385, 0.225, { fine: true });
		k.rbox(0.44, 0.36, 0.035, 0.015, t, 0, 0.44, -0.2, { rx: -0.16, pb: true });
		k.many(3, (i) => { const hh = 0.14 + i * 0.07; k.box(0.3, 0.028, 0.04, dk, 0, 0.44 + hh * Math.cos(0.16), -0.2 - hh * Math.sin(0.16), { rx: -0.16, cy: true, fine: true }); });
		k.many(4, (i) => { const sx = i % 2 ? 1 : -1, sz = i < 2 ? -1 : 1; k.cyl(0.02, 0.026, 0.42, t, sx * 0.2, 0, sz * 0.18, { pb: true, rz: sx * 0.1, rx: -sz * 0.08, seg: 8 }); });
		k.many(2, (i) => { const sx = side(i); k.rbox(0.05, 0.03, 0.38, 0.012, t, sx * 0.215, 0.62, -0.01); k.box(0.04, 0.2, 0.04, t, sx * 0.215, 0.42, 0.15); });
	},
	armchair: ({ k, W, D, T }) => {
		const t = T ?? '#7c2d12';
		k.legs(W - 0.16, D - 0.16, 0.1, 0.05, P.woodK);
		k.rbox(W - 0.08, 0.3, D - 0.1, 0.05, t, 0, 0.1, 0.02);
		k.rbox(W - 0.4, 0.12, D - 0.32, 0.05, t, 0, 0.38, 0.08);
		k.rbox(W - 0.08, 0.52, 0.2, 0.06, t, 0, 0.38, -D / 2 + 0.15);
		k.many(2, (i) => k.rbox(0.18, 0.28, D - 0.12, 0.06, t, side(i) * (W / 2 - 0.13), 0.38, 0.02));
		k.plane(0.46, 0.34, 'doily', 0, 0.56, -D / 2 + 0.253, { sub: [0, 0, 1, 0.75] });
		k.plane(0.46, 0.2, 'doily', 0, 0.902, -D / 2 + 0.15, { rx: -PI / 2, cy: true, sub: [0, 0.6, 1, 1] });
		k.many(2, (i) => k.plane(0.16, 0.24, 'doily', side(i) * (W / 2 - 0.13), 0.664, 0.12, { rx: -PI / 2, cy: true, fine: true }));
	},
	nylonSofa: ({ k, W, D }) => {
		const t = '#6b2418', cw = (W - 0.5) / 3;
		k.legs(W - 0.2, D - 0.2, 0.1, 0.06, P.woodK);
		k.rbox(W - 0.06, 0.28, D - 0.08, 0.05, t, 0, 0.1, 0.02);
		k.many(3, (i) => k.rbox(cw - 0.02, 0.12, D - 0.34, 0.05, t, (i - 1) * cw, 0.36, 0.08));
		k.many(3, (i) => k.rbox(cw - 0.02, 0.4, 0.2, 0.06, t, (i - 1) * cw, 0.42, -D / 2 + 0.18));
		k.box(W - 0.06, 0.5, 0.12, sh(t, 0.85), 0, 0.35, -D / 2 + 0.06);
		k.many(2, (i) => k.rbox(0.22, 0.32, D - 0.1, 0.08, t, side(i) * (W / 2 - 0.14), 0.36, 0.02));
		k.box(W - 0.04, 0.025, 0.02, P.gold, 0, 0.36, D / 2 - 0.05, { fine: true });
		k.plane(0.5, 0.36, 'doily', 0, 0.5, -D / 2 + 0.283, { sub: [0, 0, 1, 0.75] });
		// the nylon the shop wrapped it in: never removed
		k.box(W + 0.01, 0.37, D - 0.04, P.white, 0, 0.33, 0.03, { mat: 'nylon' });
		k.box(W + 0.01, 0.52, 0.18, P.white, 0, 0.35, -D / 2 + 0.1, { mat: 'nylon' });
	},
	sofa: ({ k, W, D, T }) => {
		const t = T ?? '#1d2433', cw = (W - 0.44) / 3;
		k.legs(W - 0.2, D - 0.2, 0.14, 0.045, P.woodM);
		k.rbox(W - 0.06, 0.24, D - 0.08, 0.04, t, 0, 0.14, 0.02);
		k.many(3, (i) => k.rbox(cw - 0.02, 0.13, D - 0.3, 0.05, t, (i - 1) * cw, 0.37, 0.08));
		k.many(3, (i) => k.rbox(cw - 0.02, 0.38, 0.2, 0.07, t, (i - 1) * cw, 0.45, -D / 2 + 0.2));
		k.box(W - 0.06, 0.45, 0.14, sh(t, 0.9), 0, 0.38, -D / 2 + 0.07);
		k.many(2, (i) => k.rbox(0.2, 0.28, D - 0.08, 0.05, t, side(i) * (W / 2 - 0.13), 0.36, 0.02));
		k.many(2, (i) => k.rbox(0.36, 0.3, 0.12, 0.06, accent(hexOf(t)), side(i) * 0.78, 0.47, -D / 2 + 0.34, { rz: -side(i) * 0.12 }));
		k.box(0.24, 0.3, 0.5, '#e7d7b8', W / 2 - 0.13, 0.42, 0.12, { fine: true });
	},
	dining: ({ k, T }) => {
		const t = T ?? P.woodD, dk = sh(t, 0.82);
		k.box(1.3, 0.05, 0.9, t, 0, 0.73, 0);
		k.legs(1.2, 0.8, 0.73, 0.07, dk);
		for (const [x, z] of [[-0.32, -0.62], [0.32, -0.62], [-0.32, 0.62], [0.32, 0.62]] as const) {
			const back = z < 0 ? -0.2 : 0.2;
			k.box(0.42, 0.04, 0.42, t, x, 0.44, z);
			k.box(0.42, 0.46, 0.04, dk, x, 0.48, z + back);
			k.legs(0.38, 0.38, 0.44, 0.035, dk, 0, x, z);
		}
		k.box(0.36, 0.008, 0.92, 'fabric:asooke', 0, 0.78, 0);
		k.cyl(0.14, 0.09, 0.07, '#f5f5f4', 0.3, 0.78, 0.12);
		k.many(3, (i) => k.sph(0.04, ['#dc2626', '#f59e0b', '#84cc16'][i], 0.3 + [-0.05, 0.05, 0][i], 0.86, 0.12 + [0.02, 0.02, -0.04][i], { cy: true, seg: 8, fine: true }));
	},

	// ---------------------------------------------------------------- store
	ghanaMustGo: ({ k }) => {
		k.tbox(0.46, 0.42, 0.34, 'check', 0, 0.02, 0);
		k.box(0.48, 0.04, 0.36, '#1e3a8a', 0, 0, 0);
		k.box(0.48, 0.03, 0.36, '#1e3a8a', 0, 0.42, 0);
		k.box(0.4, 0.012, 0.025, P.black, 0, 0.45, 0);
		k.many(2, (i) => k.tor(0.07, 0.012, '#1e3a8a', 0, 0.45, side(i) * 0.07, { arc: PI }));
		k.box(0.05, 0.07, 0.008, '#facc15', 0.15, 0.3, 0.172, { fine: true });
	},
	foodBox: ({ k, W }) => {
		k.rbox(W - 0.1, 0.26, 0.44, 0.05, '#1e3a5f', 0, 0, 0);
		k.box(W - 0.08, 0.025, 0.46, '#0f1d33', 0, 0.12, 0);
		k.many(2, (i) => k.box(0.04, 0.275, 0.46, '#c79c55', side(i) * 0.22, 0, 0));
		k.box(0.16, 0.04, 0.04, P.black, 0, 0.13, 0.235);
		k.sph(0.12, '#f5f5f0', -0.18, 0.26, -0.02, { s: [1.3, 0.55, 1] });
		k.box(0.22, 0.04, 0.07, '#8a5a2b', 0.18, 0.26, 0.02, { ry: 0.4 });
		k.box(0.08, 0.05, 0.005, '#ef4444', 0.32, 0.12, 0.222, { fine: true });
	},
	wardrobe: ({ k, W, D, T }) => {
		const t = T ?? P.woodD, dk = sh(t, 0.75), lt = sh(t, 1.08);
		k.box(W - 0.08, 0.08, D - 0.06, dk, 0, 0, 0);
		k.box(W - 0.04, 1.76, D - 0.04, t, 0, 0.08, 0);
		k.box(W, 0.06, D, dk, 0, 1.84, 0);
		k.many(2, (i) => k.box(W / 2 - 0.05, 1.68, 0.025, lt, side(i) * (W / 4 - 0.005), 0.12, D / 2 - 0.01));
		k.many(2, (i) => k.cyl(0.012, 0.012, 0.22, P.brass, side(i) * 0.06, 0.85, D / 2 + 0.015, { fine: true }));
		k.tbox(0.5, 0.3, 0.34, 'check', W / 2 - 0.32, 1.9, 0);
		k.box(0.42, 0.012, 0.03, P.black, W / 2 - 0.32, 2.2, 0, { fine: true });
	},
	slidingWardrobe: ({ k, W, D }) => {
		k.box(W - 0.02, 2.1, D - 0.04, '#ece8df', 0, 0, -0.01);
		k.many(2, (i) => k.box(W, 0.04, 0.05, P.steel, 0, i ? 2.04 : 0.02, D / 2 - 0.02));
		k.box(W / 2 + 0.02, 1.96, 0.025, '#d8d2c6', -W / 4 + 0.01, 0.07, D / 2 - 0.04);
		k.box(W / 2 + 0.02, 1.96, 0.025, P.char, W / 4 - 0.01, 0.07, D / 2 - 0.008);
		k.plane(W / 2 - 0.06, 1.88, 'mirror', W / 4 - 0.01, 0.11, D / 2 + 0.006);
		k.box(0.025, 0.5, 0.02, P.steel, -0.06, 0.8, D / 2 - 0.016, { fine: true });
	},
	bookshelf: ({ k, W, D, T, seed }) => {
		const t = T ?? P.woodM, dk = sh(t, 0.8), d = D - 0.12, z = -0.04, b = BOOKS[seed % 3];
		k.many(2, (i) => k.box(0.04, 1.8, d, t, side(i) * (W / 2 - 0.02), 0, z));
		k.box(W - 0.08, 1.74, 0.02, dk, 0, 0.03, z - d / 2 + 0.01);
		k.slats(5, W - 0.08, 0.03, d, t, 0, 0.045, 1.765, z, 0);
		k.row(9, 0.06, 0.3, 0.22, b, -W / 2 + 0.1, W / 2 - 0.32, 0.06, z + 0.02, { vary: true });
		k.row(8, 0.06, 0.28, 0.22, [...b.slice(2), ...b.slice(0, 2)], -W / 2 + 0.1, W / 2 - 0.12, 0.49, z + 0.02, { vary: true });
		k.row(6, 0.06, 0.28, 0.22, [...b.slice(4), ...b.slice(0, 4)], -W / 2 + 0.3, W / 2 - 0.1, 0.92, z + 0.02, { vary: true });
		k.many(3, (i) => k.box(0.3, 0.045, 0.22, ['#dc2626', '#1d4ed8', '#f59e0b'][i], -0.16, 1.36 + i * 0.047, z, { ry: i * 0.08 }));
		k.cyl(0.06, 0.05, 0.1, P.terracotta, 0.26, 1.36, z, { fine: true });
		k.sph(0.08, P.leaf, 0.26, 1.44, z, { fine: true, s: [1, 1.2, 1] });
	},
	shoeRack: ({ k, W, D }) => {
		const t = '#3b3f46';
		k.many(2, (i) => k.box(0.03, 0.6, D - 0.1, t, side(i) * (W / 2 - 0.03), 0, 0));
		k.slats(3, W - 0.08, 0.02, D - 0.14, P.grey, 0, 0.08, 0.5, 0, -0.18);
		k.row(6, 0.09, 0.07, 0.22, [P.white, P.white, '#1f2937', '#1f2937', '#dc2626', '#dc2626'], -W / 2 + 0.12, W / 2 - 0.12, 0.08, 0, { rx: -0.18 });
		k.row(6, 0.09, 0.06, 0.22, ['#7c2d12', '#7c2d12', '#2563eb', '#2563eb', '#f59e0b', '#f59e0b'], -W / 2 + 0.12, W / 2 - 0.12, 0.29, 0, { rx: -0.18 });
		k.row(4, 0.1, 0.03, 0.24, ['#111827', '#111827', '#16a34a', '#16a34a'], -W / 2 + 0.14, 0.12, 0.5, 0, { rx: -0.18 });
		k.row(2, 0.1, 0.06, 0.24, '#b45309', 0.22, 0.34, 0, D / 2 + 0.06, { fine: true });
	},
	centreTable: ({ k, W, D }) => {
		k.legs(W - 0.06, D - 0.06, 0.43, 0.03, P.gold);
		k.box(W, 0.02, D, '#bfe3ef', 0, 0.43, 0, { m: 'g' });
		k.box(W - 0.14, 0.02, D - 0.12, P.woodD, 0, 0.12, 0);
		k.plane(0.46, 0.34, 'doily', 0, 0.452, 0, { rx: -PI / 2, cy: true });
		k.cyl(0.11, 0.07, 0.06, '#f5f5f4', 0.06, 0.452, 0);
		k.many(3, (i) => k.sph(0.035, ['#dc2626', '#f59e0b', '#84cc16'][i], 0.06 + [-0.04, 0.04, 0][i], 0.49, [0.02, 0.02, -0.035][i], { cy: true, seg: 8 }));
		k.many(2, (i) => k.cyl(0.04, 0.04, 0.008, P.gold, -0.32 + i * 0.1, 0.452, 0.08, { fine: true }));
		k.box(0.24, 0.03, 0.17, '#1d4ed8', -0.22, 0.14, 0, { ry: 0.2, fine: true });
	},

	// ---------------------------------------------------------------- kitchen
	keroStove: ({ k }) => {
		// update 3: on its low wooden stand (cooking height), the pot support empty: the cooking sequence puts the pot on
		k.box(0.38, 0.035, 0.36, P.woodM, 0, KERO_STAND - 0.035, 0);
		k.legs(0.38, 0.36, KERO_STAND - 0.035, 0.035, P.woodD, 0.01);
		k.at(0, 0, 0, (kk) => keroBody(kk), KERO_STAND);
	},
	gasCooker: ({ k, W }) => {
		const x = -W / 2 + 0.31, cx = W / 2 - 0.17;
		k.box(0.6, 0.84, 0.48, '#e5e7eb', x, 0, 0);
		k.box(0.6, 0.02, 0.48, P.char, x, 0.84, 0);
		k.many(4, (i) => k.cyl(0.055, 0.06, 0.02, '#111827', x + (i % 2 ? 0.14 : -0.14), 0.86, i < 2 ? -0.1 : 0.1, { seg: 10 }));
		k.box(0.46, 0.34, 0.01, '#1f2937', x, 0.2, 0.245);
		k.box(0.4, 0.02, 0.03, P.steel, x, 0.58, 0.255);
		k.row(4, 0.035, 0.035, 0.02, P.char, x - 0.2, x + 0.2, 0.7, 0.25, { fine: true });
		k.cyl(0.14, 0.14, 0.6, '#c62828', cx, 0, 0.02);
		k.sph(0.14, '#c62828', cx, 0.53, 0.02, { s: [1, 0.45, 1] });
		k.cyl(0.03, 0.03, 0.06, '#9ca3af', cx, 0.64, 0.02);
		k.tor(0.07, 0.008, P.char, cx - 0.12, 0.62, 0.02, { arc: PI, fine: true });
	},
	fridge: ({ k }) => {
		k.box(0.42, 0.05, 0.4, P.char, 0, 0, 0);
		// update 3: an open-fronted cabinet (back, sides, top, bottom) behind a door hinged on the right, so the eat use
		// can open it: inside, a lit back, two shelves, a pot of stew, a bottle of water and a Peak tin
		fridgeShell(k, 0.48, 1.63, 0.46, '#f3f4f6', 0, 0.05, -0.01, true);
		k.anim('door', (kk) => {
			kk.rbox(0.48, 1.63, 0.035, 0.015, '#f3f4f6', -0.24, 0, 0.0175);
			kk.box(0.44, 0.01, 0.01, '#9ca3af', -0.24, 1.15, 0.038);
			kk.cyl(0.012, 0.012, 0.6, P.steel, -0.42, 0.45, 0.05);
			kk.cyl(0.012, 0.012, 0.28, P.steel, -0.42, 1.23, 0.05);
			kk.row(3, 0.014, 0.05, 0.006, ['#008751', '#ffffff', '#008751'], -0.18, -0.152, 0.9, 0.036, { fine: true });
			kk.box(0.03, 0.015, 0.006, '#22c55e', -0.11, 1.45, 0.036, { m: 'e' });
		}, [0.24, 0.05, 0.1875], 'y');
		k.cyl(0.07, 0.07, 0.2, '#b91c1c', 0.08, 1.68, 0, { fine: true });
		k.box(0.18, 0.06, 0.14, '#fef3c7', -0.1, 1.68, 0);
	},
	freezer: ({ k, W }) => {
		k.box(W - 0.08, 0.04, 0.42, P.char, 0, 0, 0);
		k.rbox(W - 0.04, 0.8, 0.48, 0.03, '#f3f4f6', 0, 0.04, 0);
		k.box(W - 0.02, 0.06, 0.5, '#e5e7eb', 0, 0.84, 0);
		k.box(0.3, 0.03, 0.03, P.char, 0, 0.8, 0.255);
		k.box(0.04, 0.015, 0.006, '#22c55e', W / 2 - 0.1, 0.72, 0.242, { m: 'e' });
		k.slats(4, 0.3, 0.012, 0.01, '#9ca3af', -W / 2 + 0.25, 0.12, 0.3, 0.242, 0);
		k.row(4, 0.12, 0.05, 0.16, '#dbeafe', -0.3, 0.1, 0.9, -0.05, { m: 'g' });
		k.cyl(0.1, 0.1, 0.2, '#2563eb', 0.3, 0.9, 0, { fine: true });
	},
	waterDrum: ({ k }) => {
		k.cyl(0.19, 0.19, 0.84, '#1d4ed8', -0.04, 0, -0.04, { seg: 14 });
		k.cyl(0.2, 0.2, 0.04, '#1e40af', -0.04, 0.84, -0.04, { seg: 14 });
		k.many(2, (i) => k.tor(0.195, 0.014, '#1e3a8a', -0.04, 0.25 + i * 0.35, -0.04, { rx: PI / 2 }));
		k.rbox(0.17, 0.27, 0.1, 0.02, '#facc15', 0.14, 0, 0.17, { ry: -0.3 });
		k.cyl(0.02, 0.02, 0.03, '#2563eb', 0.17, 0.27, 0.16);
		k.cyl(0.07, 0.05, 0.06, '#f59e0b', -0.04, 0.88, -0.04, { fine: true });
	},
	bucket: ({ k }) => {
		k.cyl(0.15, 0.12, 0.3, '#2563eb', -0.08, 0, -0.07, { seg: 14 });
		k.cyl(0.14, 0.14, 0.01, '#93c5fd', -0.08, 0.27, -0.07, { m: 'g', seg: 14 });
		k.tor(0.15, 0.006, P.steel, -0.08, 0.3, -0.07, { arc: PI });
		k.cyl(0.1, 0.08, 0.07, '#f59e0b', 0.13, 0, 0.14, { seg: 12 });
		k.box(0.08, 0.03, 0.05, '#facc15', 0.13, 0.05, 0.14, { fine: true });
		k.box(0.07, 0.025, 0.045, '#fde68a', 0.19, 0, -0.16, { ry: 0.4, fine: true });
	},

	// ---------------------------------------------------------------- power
	gen: ({ k }) => {
		const red = '#c62828', frame = '#1f2328';
		k.legs(0.48, 0.4, 0.5, 0.025, frame);
		k.many(2, (i) => k.box(0.48, 0.025, 0.025, frame, 0, 0.5, side(i) * 0.19));
		k.many(2, (i) => k.box(0.025, 0.025, 0.4, frame, side(i) * 0.23, 0.02, 0));
		k.rbox(0.36, 0.14, 0.28, 0.04, red, 0, 0.38, -0.02);
		k.cyl(0.025, 0.025, 0.03, P.black, 0.1, 0.52, -0.06);
		k.plane(0.2, 0.08, 'sticker', -0.04, 0.41, 0.121);
		k.box(0.22, 0.24, 0.22, '#4b5563', -0.06, 0.1, 0);
		k.cyl(0.1, 0.1, 0.18, red, 0.13, 0.22, 0, { rz: PI / 2, cy: true });
		k.cyl(0.045, 0.045, 0.16, '#2b2b2b', -0.17, 0.3, 0.1, { rz: PI / 2, cy: true });
		k.box(0.16, 0.1, 0.02, '#facc15', 0.1, 0.18, 0.2);
		k.row(2, 0.03, 0.04, 0.01, P.black, 0.06, 0.14, 0.21, 0.212, { fine: true });
		k.anim('puff', (a) => { a.sph(0.06, '#9ca3af', 0, 0, 0, { cy: true, seg: 8 }); a.sph(0.045, '#cbd5e1', -0.05, 0.1, 0.03, { cy: true, seg: 8 }); }, [-0.26, 0.36, 0.1]);
	},
	inverter: ({ k }) => {
		k.many(2, (i) => k.box(0.2, 0.22, 0.3, i ? '#1f2937' : '#374151', side(i) * 0.11, 0, 0));
		k.row(4, 0.03, 0.03, 0.03, ['#dc2626', P.black], -0.18, 0.18, 0.22, -0.08, { fine: true });
		k.rbox(0.42, 0.26, 0.26, 0.03, '#e5e7eb', 0, 0.26, 0.01);
		k.box(0.14, 0.06, 0.006, '#86efac', -0.08, 0.42, 0.142, { m: 'e' });
		k.slats(4, 0.1, 0.01, 0.006, '#9ca3af', 0.12, 0.32, 0.46, 0.142, 0);
		k.box(0.02, 0.02, 0.006, '#22c55e', 0.02, 0.36, 0.142, { m: 'e' });
		k.cyl(0.012, 0.012, 0.3, '#dc2626', 0.18, 0.1, 0.14, { rz: 0.4, cy: true, fine: true });
	},
	solar: ({ k }) => {
		k.box(0.36, 0.24, 0.24, '#1f2937', 0, 0, 0.1);
		k.rbox(0.34, 0.22, 0.16, 0.02, '#f8fafc', 0, 0.24, 0.12);
		k.box(0.12, 0.05, 0.006, '#86efac', -0.06, 0.38, 0.202, { m: 'e' });
		k.box(0.46, 0.52, 0.03, '#1e3a8a', 0, 0.04, -0.18, { rx: -0.32, pb: true });
		k.many(3, (i) => { const hh = 0.13 + i * 0.13; k.box(0.44, 0.008, 0.005, '#93c5fd', 0, 0.04 + hh * Math.cos(0.32), -0.18 - hh * Math.sin(0.32) + 0.016, { rx: -0.32, cy: true }); });
		k.box(0.48, 0.03, 0.06, P.steel, 0, 0.02, -0.18);
		k.sph(0.035, '#facc15', 0.12, 0.48, 0.2, { fine: true });
	},
	prepaidMeter: ({ k }) => {
		k.rbox(0.16, 0.24, 0.07, 0.015, '#e5e7eb', 0, 0, 0.035);
		k.box(0.11, 0.05, 0.004, '#a7f3d0', 0, 0.16, 0.072, { m: 'e' });
		k.many(3, (i) => k.row(3, 0.025, 0.018, 0.006, '#374151', -0.035, 0.035, 0.05 + i * 0.03, 0.072));
		k.box(0.014, 0.014, 0.006, '#22c55e', 0.06, 0.215, 0.072, { id: 'led', m: 'e' });
		k.cyl(0.008, 0.008, 0.6, P.char, -0.05, -0.6, 0.02);
	},

	// ---------------------------------------------------------------- cooling and heating
	fanStanding: ({ k }) => {
		k.cyl(0.17, 0.19, 0.05, '#e5e7eb', 0, 0, 0);
		k.row(3, 0.03, 0.02, 0.02, ['#3b82f6', '#9ca3af'], -0.05, 0.05, 0.05, 0.12, { fine: true });
		k.cyl(0.022, 0.022, 0.95, '#d1d5db', 0, 0.05, 0);
		k.cyl(0.03, 0.03, 0.08, '#9ca3af', 0, 0.9, 0);
		k.sph(0.08, '#e5e7eb', 0, 1.06, -0.05, { s: [1, 1, 1.3] });
		k.many(2, (i) => k.tor(0.21, 0.008, '#cbd5e1', 0, 1.14, 0.04 + i * 0.07));
		k.cyl(0.035, 0.035, 0.012, '#3b82f6', 0, 1.14, 0.118, { rx: PI / 2, cy: true });
		k.anim('spin', (a) => {
			a.cyl(0.04, 0.04, 0.03, '#e5e7eb', 0, 0, 0, { rx: PI / 2, cy: true });
			a.many(3, (i) => a.box(0.09, 0.17, 0.008, '#93c5fd', Math.sin(i * 2.094) * 0.1, Math.cos(i * 2.094) * 0.1, 0, { rz: -i * 2.094, cy: true, m: 'g' }));
		}, [0, 1.14, 0.075], 'z');
	},
	fanRechargeable: ({ k }) => {
		k.rbox(0.3, 0.09, 0.2, 0.03, '#f8fafc', 0, 0, 0);
		k.box(0.06, 0.02, 0.006, '#22c55e', -0.08, 0.05, 0.102, { m: 'e' });
		k.many(2, (i) => k.box(0.025, 0.24, 0.03, '#e5e7eb', side(i) * 0.13, 0.09, 0));
		k.tor(0.13, 0.016, '#f1f5f9', 0, 0.36, 0);
		k.cyl(0.045, 0.05, 0.06, '#e5e7eb', 0, 0.36, -0.03, { rx: PI / 2, cy: true });
		k.tor(0.05, 0.01, '#e5e7eb', 0, 0.5, 0, { arc: PI, fine: true });
		k.anim('spin', (a) => a.many(5, (i) => a.box(0.05, 0.11, 0.006, '#e0f2fe', Math.sin(i * 1.2566) * 0.06, Math.cos(i * 1.2566) * 0.06, 0, { rz: -i * 1.2566, cy: true, m: 'g' })), [0, 0.36, 0.01], 'z');
	},
	fanCeiling: ({ k, H }) => {
		k.cyl(0.07, 0.05, 0.04, P.white, 0, H - 0.04, 0);
		k.cyl(0.012, 0.012, H - 0.14, P.white, 0, 0.1, 0);
		k.cyl(0.1, 0.11, 0.08, P.white, 0, 0.02, 0);
		k.sph(0.06, '#fef9c3', 0, -0.03, 0, { s: [1, 0.6, 1] });
		k.cyl(0.003, 0.003, 0.12, P.brass, 0.06, -0.1, 0, { fine: true });
		k.anim('spin', (a) => {
			a.cyl(0.06, 0.06, 0.02, '#e5e7eb', 0, 0, 0, { cy: true });
			a.many(3, (i) => { const r = i * 2.094; a.box(0.46, 0.012, 0.11, P.woodD, Math.cos(r) * 0.3, 0, -Math.sin(r) * 0.3, { ry: r, rx: 0.08, cy: true }); });
		}, [0, 0.04, 0], 'y');
	},
	ac: ({ k, W }) => {
		k.rbox(W - 0.1, 0.28, 0.22, 0.05, '#f8fafc', 0, 0.02, 0.11);
		k.box(W - 0.14, 0.008, 0.008, '#cbd5e1', 0, 0.2, 0.222);
		k.slats(2, W - 0.2, 0.012, 0.05, '#e2e8f0', 0, 0.05, 0.08, 0.2, -0.5);
		k.box(0.02, 0.012, 0.004, '#38bdf8', W / 2 - 0.12, 0.24, 0.222, { m: 'e' });
		k.box(0.07, 0.03, 0.004, '#93c5fd', W / 2 - 0.2, 0.24, 0.222, { m: 'e', fine: true });
		k.cyl(0.008, 0.008, 0.9, '#e5e7eb', W / 2 - 0.12, -0.88, 0.02);
	},
	heater: ({ k }) => {
		k.many(2, (i) => k.box(0.05, 0.04, 0.12, P.char, 0, 0.12 + i * 0.32, 0.06));
		k.cyl(0.17, 0.17, 0.42, '#f8fafc', 0, 0.06, 0.19, { seg: 14 });
		k.sph(0.17, '#f8fafc', 0, 0.42, 0.19, { s: [1, 0.35, 1], seg: 14 });
		k.many(2, (i) => k.cyl(0.015, 0.015, 0.35, i ? '#dc2626' : '#2563eb', side(i) * 0.06, -0.29, 0.19));
		k.cyl(0.04, 0.04, 0.02, P.char, 0, 0.3, 0.36, { rx: PI / 2, cy: true });
		k.box(0.02, 0.02, 0.006, '#ef4444', 0.08, 0.36, 0.356, { m: 'e' });
	},
	spaceHeater: ({ k }) => {
		k.box(0.38, 0.04, 0.22, P.char, 0, 0, 0);
		k.rbox(0.34, 0.42, 0.18, 0.03, '#e5e7eb', 0, 0.04, 0);
		k.box(0.28, 0.26, 0.006, '#3b1d12', 0, 0.1, 0.09);
		k.slats(5, 0.26, 0.015, 0.01, '#ff7a2f', 0, 0.13, 0.33, 0.094, 0, 'e');
		k.cyl(0.025, 0.025, 0.02, P.char, 0.12, 0.4, 0.09, { rx: PI / 2, cy: true, fine: true });
		k.box(0.12, 0.02, 0.06, '#9ca3af', 0, 0.46, 0);
	},
	oilRadiator: ({ k }) => {
		k.row(7, 0.045, 0.5, 0.2, '#f3f4f6', -0.17, 0.13, 0.1, 0);
		k.box(0.36, 0.03, 0.08, '#e5e7eb', -0.02, 0.07, 0);
		k.many(4, (i) => k.cyl(0.025, 0.025, 0.02, P.char, (i % 2 ? 0.12 : -0.16), 0.025, i < 2 ? -0.12 : 0.12, { rz: PI / 2, cy: true, seg: 8 }));
		k.rbox(0.08, 0.16, 0.16, 0.02, '#e5e7eb', 0.2, 0.4, 0);
		k.cyl(0.02, 0.02, 0.02, '#ef4444', 0.24, 0.5, 0, { rz: PI / 2, cy: true, fine: true });
		k.cyl(0.005, 0.005, 0.35, P.char, 0.22, 0.2, 0.06, { rz: 0.5, cy: true, fine: true });
	},

	// ---------------------------------------------------------------- fun and work
	tv: ({ k, W, D }) => {
		k.box(W - 0.1, 0.42, D - 0.08, P.woodK, 0, 0.04, 0);
		k.legs(W - 0.16, D - 0.14, 0.04, 0.04, P.char);
		k.row(2, (W - 0.2) / 2 - 0.02, 0.3, 0.01, sh(P.woodK, 1.35), -(W - 0.2) / 4, (W - 0.2) / 4, 0.1, (D - 0.08) / 2 + 0.005);
		k.box(0.3, 0.025, 0.2, P.char, 0, 0.46, -0.05);
		k.box(0.06, 0.08, 0.04, P.char, 0, 0.485, -0.07);
		screenTv(k, 1.08, 0.58, 0.53, -0.07);
		k.box(0.26, 0.05, 0.18, P.char, 0.48, 0.46, 0.04);
		k.box(0.012, 0.012, 0.004, '#ef4444', 0.56, 0.48, 0.132, { m: 'e' });
		k.box(0.04, 0.015, 0.14, P.char, -0.46, 0.46, 0.08, { fine: true });
	},
	ps5: ({ k }) => {
		k.cyl(0.07, 0.07, 0.02, P.char, 0, 0, 0);
		k.box(0.09, 0.36, 0.24, P.black, 0, 0.02, 0);
		k.many(2, (i) => k.rbox(0.03, 0.4, 0.27, 0.014, P.white, side(i) * 0.06, 0.01, 0, { rz: -side(i) * 0.05 }));
		k.box(0.004, 0.3, 0.004, '#60a5fa', 0.046, 0.05, 0.121, { m: 'e' });
		k.box(0.15, 0.035, 0.08, P.white, 0.12, 0, 0.17, { ry: 0.3 });
		k.many(2, (i) => k.sph(0.025, P.char, 0.12 + side(i) * 0.065 * Math.cos(0.3), 0, 0.17 - side(i) * 0.065 * Math.sin(0.3), { seg: 8 }));
	},
	speaker: ({ k }) => {
		k.rbox(0.4, 0.82, 0.36, 0.03, P.black, 0, 0.04, 0);
		k.many(2, (i) => k.cyl(0.03, 0.03, 0.05, P.char, side(i) * 0.15, 0, -0.12, { rz: PI / 2, cy: true, fine: true }));
		k.cyl(0.13, 0.13, 0.03, '#2b2d33', 0, 0.3, 0.17, { rx: PI / 2, cy: true, seg: 16 });
		k.tor(0.145, 0.012, '#a855f7', 0, 0.3, 0.185, { m: 'e' });
		k.cyl(0.06, 0.06, 0.03, '#2b2d33', 0, 0.62, 0.17, { rx: PI / 2, cy: true });
		k.tor(0.07, 0.008, '#22d3ee', 0, 0.62, 0.185, { m: 'e' });
		k.box(0.2, 0.03, 0.06, P.char, 0, 0.86, 0);
		k.box(0.24, 0.03, 0.004, '#f472b6', 0, 0.76, 0.181, { m: 'e', fine: true });
	},
	desk: ({ k, W, D }) => {
		const zt = -D / 2 + 0.32;
		k.box(W - 0.1, 0.04, 0.6, P.woodL, 0, 0.71, zt);
		k.box(0.04, 0.71, 0.56, P.woodM, -W / 2 + 0.08, 0, zt);
		k.box(0.38, 0.71, 0.56, P.woodM, W / 2 - 0.24, 0, zt);
		k.slats(3, 0.34, 0.01, 0.006, P.woodK, W / 2 - 0.24, 0.18, 0.58, zt + 0.282, 0);
		k.box(0.34, 0.02, 0.23, '#cbd5e1', -0.1, 0.75, zt + 0.04);
		k.box(0.34, 0.23, 0.012, '#cbd5e1', -0.1, 0.76, zt - 0.075, { rx: -0.25, pb: true });
		k.plane(0.3, 0.19, null, -0.1, 0.78, zt - 0.067, { rx: -0.25, pb: true, m: 'e', c: '#93c5fd' });
		k.rbox(0.46, 0.07, 0.44, 0.03, '#1f2937', -0.1, 0.44, D / 2 - 0.3);
		k.rbox(0.42, 0.42, 0.06, 0.03, '#1f2937', -0.1, 0.52, D / 2 - 0.08, { rx: 0.1 });
		k.cyl(0.025, 0.025, 0.38, P.grey, -0.1, 0.06, D / 2 - 0.3);
		k.cyl(0.24, 0.24, 0.04, P.char, -0.1, 0.02, D / 2 - 0.3, { seg: 5 });
		k.many(3, (i) => k.box(0.24, 0.035, 0.17, ['#dc2626', '#1d4ed8', '#f59e0b'][i], 0.4, 0.75 + i * 0.036, zt, { ry: i * 0.1, fine: true }));
		k.cyl(0.035, 0.035, 0.09, '#f4f4f0', 0.18, 0.75, zt + 0.12, { fine: true });
	},
	ringLight: ({ k }) => {
		k.many(3, (i) => { const a = (i / 3) * PI * 2; k.cyl(0.01, 0.012, 0.62, P.char, Math.sin(a) * 0.17, 0, Math.cos(a) * 0.17, { pb: true, ry: a, rx: -0.28, seg: 6 }); });
		k.cyl(0.016, 0.016, 0.82, P.char, 0, 0.56, 0);
		k.tor(0.2, 0.026, '#fff7e6', 0, 1.36, 0.02, { m: 'e' });
		k.tor(0.2, 0.03, P.char, 0, 1.36, 0.0, { fine: true });
		k.box(0.08, 0.15, 0.012, P.black, 0, 1.29, 0.04);
		k.cyl(0.02, 0.02, 0.04, P.grey, 0, 1.12, 0.02, { rx: PI / 2, cy: true, fine: true });
	},

	// ---------------------------------------------------------------- decor
	plant: ({ k }) => {
		k.cyl(0.15, 0.14, 0.02, '#8a4a2f', 0, 0, 0);
		k.cyl(0.14, 0.11, 0.24, P.terracotta, 0, 0.02, 0);
		k.cyl(0.152, 0.152, 0.035, sh(P.terracotta, 1.1), 0, 0.235, 0);
		k.cyl(0.13, 0.13, 0.01, P.soil, 0, 0.262, 0);
		k.many(7, (i) => { const a = i * 0.9 + 0.3, r = i === 0 ? 0 : 0.055; k.box(0.07, 0.4 + ((i * 5) % 3) * 0.07, 0.016, i % 2 ? P.leaf : P.leafD, Math.sin(a) * r, 0.26, Math.cos(a) * r, { ry: a, rx: i === 0 ? 0 : 0.2, pb: true }); });
		k.many(7, (i) => { const a = i * 0.9 + 0.3, r = i === 0 ? 0 : 0.055, l = 0.4 + ((i * 5) % 3) * 0.07; k.box(0.074, l * 0.6, 0.012, '#c9c25a', Math.sin(a) * r, 0.26, Math.cos(a) * r, { ry: a, rx: i === 0 ? 0 : 0.2, pb: true, fine: true }); });
	},
	mirror: ({ k }) => {
		k.box(0.5, 0.04, 0.26, P.woodK, 0, 0, -0.02);
		k.box(0.46, 1.5, 0.035, P.gold, 0, 0.06, 0, { rx: -0.08, pb: true });
		k.plane(0.4, 1.42, 'mirror', 0, 0.1, 0.022, { rx: -0.08, pb: true });
		k.box(0.04, 1.2, 0.03, P.woodK, 0, 0.04, -0.12, { rx: 0.2, pb: true });
		k.box(0.07, 0.42, 0.012, '#be185d', 0.2, 1.05, 0.03, { rz: 0.12, rx: -0.08 });
	},
	curtains: ({ k, ctx, T }) => {
		const span = ctx.span ?? 1.5, sill = ctx.sill ?? 0.9, top = ctx.top ?? 2.1, t = T ?? 'fabric:ankara';
		const rodY = top + 0.12, len = rodY - sill + 0.15, pw = Math.max(0.3, span * 0.3), px = span / 2 - pw / 2 + 0.16;
		k.cyl(0.014, 0.014, span + 0.4, P.woodK, 0, rodY, 0.09, { rz: PI / 2, cy: true });
		k.many(2, (i) => k.sph(0.03, P.gold, side(i) * (span / 2 + 0.2), rodY, 0.09, { cy: true }));
		k.many(2, (i) => k.box(0.02, 0.05, 0.09, P.char, side(i) * (span / 2 + 0.1), rodY - 0.01, 0.045, { cy: true }));
		k.many(2, (i) => k.cloth(pw, len, t, side(i) * px, rodY - len, 0.075, { folds: 3, amp: 0.025 }));
		k.box(span + 0.32, 0.16, 0.02, t, 0, rodY - 0.12, 0.105);
		k.many(2, (i) => k.tor(0.06, 0.01, P.gold, side(i) * px, sill + 0.12, 0.1, { rx: PI / 2, s: [1.5, 1, 1], fine: true }));
	},

	// ---------------------------------------------------------------- wall
	shrine: ({ k }) => {
		framed(k, 0.36, 0.44, 'photos', P.gold, 0.08, -0.48, { sub: [0, 0.33, 1 / 3, 0.75] });
		framed(k, 0.46, 0.56, 'photos', P.woodK, 0.02, 0, { sub: [1 / 3, 0.33, 2 / 3, 0.75] });
		framed(k, 0.36, 0.44, 'photos', P.gold, 0.08, 0.48, { sub: [2 / 3, 0.33, 1, 0.75] });
		k.many(9, (i) => { const a = PI * (0.1 + 0.8 * (i / 8)); k.sph(0.022, ['#f472b6', '#facc15', '#f8fafc'][i % 3], -Math.cos(a) * 0.28, 0.5 + Math.sin(a) * 0.1, 0.04, { cy: true, seg: 6, fine: true }); });
	},
	calendar: ({ k }) => {
		k.box(0.34, 0.46, 0.006, '#fbf7ef', 0, 0, 0.003);
		k.plane(0.33, 0.45, 'calendar', 0, 0.005, 0.0065);
		k.cyl(0.008, 0.008, 0.3, P.char, 0, 0.455, 0.012, { rz: PI / 2, cy: true });
		k.many(2, (i) => k.box(0.004, 0.1, 0.003, '#a8a29e', side(i) * 0.035, 0.455, 0.004, { rz: side(i) * 0.7 }));
		k.cyl(0.006, 0.006, 0.02, P.char, 0, 0.52, 0.01, { rx: PI / 2, cy: true });
	},
	wallClock: ({ k }) => {
		const r = 0.16, cy = r + 0.015;
		k.cyl(r + 0.015, r + 0.015, 0.04, P.gold, 0, cy, 0.02, { rx: PI / 2, cy: true, seg: 20 });
		k.plane(2 * r, 2 * r, 'clock', 0, cy, 0.041, { round: true, cy: true });
		k.cyl(r, r, 0.006, '#e0f2fe', 0, cy, 0.046, { rx: PI / 2, cy: true, m: 'g', seg: 20, fine: true });
		k.box(0.012, 0.06, 0.012, P.gold, 0, 2 * r + 0.02, 0.02);
		k.box(0.04, 0.012, 0.012, P.gold, 0, 2 * r + 0.06, 0.02);
	},
	adire: ({ k, W }) => {
		k.cyl(0.015, 0.015, W - 0.04, P.woodD, 0, 0.96, 0.03, { rz: PI / 2, cy: true });
		k.many(2, (i) => k.sph(0.025, P.woodK, side(i) * (W / 2 - 0.02), 0.96, 0.03, { cy: true }));
		k.cloth(W - 0.16, 0.86, 'adire', 0, 0.08, 0.025, { folds: 3, amp: 0.012 });
		k.row(12, 0.012, 0.06, 0.004, '#e8eefc', -W / 2 + 0.1, W / 2 - 0.1, 0.03, 0.027, { fine: true });
		k.many(2, (i) => k.box(0.004, 0.16, 0.003, '#a8a29e', side(i) * 0.12, 0.97, 0.01, { rz: side(i) * 1.0 }));
	},
	painting: ({ k, W }) => {
		k.box(W - 0.06, 0.66, 0.04, P.woodK, 0, 0.04, 0.02);
		k.box(W - 0.14, 0.58, 0.004, P.cream, 0, 0.08, 0.042);
		k.plane(W - 0.2, 0.52, 'painting', 0, 0.11, 0.045);
		k.box(0.3, 0.025, 0.05, P.brass, 0, 0.74, 0.07);
		k.box(0.012, 0.06, 0.012, P.brass, 0, 0.7, 0.03);
		k.box(0.26, 0.006, 0.02, '#fff3c4', 0, 0.734, 0.07, { m: 'e' });
	},
	flag: ({ k, W }) => {
		k.many(2, (i) => k.box(0.03, 0.05, 0.06, P.char, side(i) * (W / 2 - 0.1), 0.52, 0.03));
		k.cyl(0.012, 0.012, W - 0.06, P.woodL, 0, 0.56, 0.06, { rz: PI / 2, cy: true });
		k.many(2, (i) => k.sph(0.02, P.gold, side(i) * (W / 2 - 0.03), 0.56, 0.06, { cy: true }));
		k.cloth(W - 0.3, 0.48, 'flag', 0, 0.07, 0.055, { folds: 2, amp: 0.02 });
		k.row(5, 0.006, 0.03, 0.006, P.char, -W / 2 + 0.18, W / 2 - 0.18, 0.54, 0.058, { fine: true });
	},
	afrobeatPoster: ({ k }) => {
		k.box(0.6, 0.8, 0.003, '#f5e6c8', 0, 0, 0.0015);
		k.plane(0.58, 0.78, 'poster', 0, 0.01, 0.0035);
		k.many(4, (i) => k.box(0.07, 0.025, 0.002, '#e5e7eb', (i % 2 ? 1 : -1) * 0.28, i < 2 ? 0.77 : 0.005, 0.005, { rz: (i % 2 ? -1 : 1) * 0.6, m: 'g' }));
		k.box(0.14, 0.06, 0.002, '#fde68a', 0.36, 0.08, 0.004, { rz: 0.15 });
		k.cyl(0.008, 0.008, 0.01, '#dc2626', 0.36, 0.13, 0.008, { rx: PI / 2, cy: true, fine: true });
	},

	// ---------------------------------------------------------------- rugs
	rug: ({ k, W, D, T }) => {
		const t = T ?? '#7c2d12';
		rugPlane(k, W, D, isFab(t) ? t : 'rug', sh(t, 0.7), isFab(t) ? undefined : t);
	},
	rugAnkara: ({ k, W, D }) => rugPlane(k, W, D, 'rugAnkara', '#7c2d12'),
	prayerMat: ({ k, W, D }) => {
		rugPlane(k, W, D, 'prayer', '#14532d', undefined, '#e7c76a');
		k.tor(0.05, 0.006, '#e7c76a', W / 2 - 0.15, 0.01, -D / 2 + 0.2, { rx: PI / 2, fine: true });
	},

	// ---------------------------------------------------------------- light
	lampRechargeable: ({ k }) => {
		k.rbox(0.14, 0.05, 0.14, 0.02, '#f8fafc', 0, 0, 0);
		k.cyl(0.03, 0.03, 0.15, '#fff1b8', 0, 0.05, 0, { m: 'e' });
		k.cyl(0.055, 0.055, 0.17, '#fefce8', 0, 0.045, 0, { m: 'g' });
		k.cyl(0.06, 0.065, 0.03, '#f8fafc', 0, 0.215, 0);
		k.tor(0.04, 0.007, '#9ca3af', 0, 0.245, 0, { arc: PI });
		k.box(0.08, 0.004, 0.05, '#1e3a8a', 0, 0.246, 0, { fine: true });
		k.box(0.02, 0.012, 0.004, '#22c55e', 0.04, 0.02, 0.071, { m: 'e', fine: true });
	},
	floorLamp: ({ k }) => {
		k.cyl(0.13, 0.15, 0.03, P.char, 0, 0, 0);
		k.cyl(0.012, 0.012, 1.3, P.brass, 0, 0.03, 0);
		k.cyl(0.12, 0.2, 0.26, '#f1e3c6', 0, 1.3, 0, { seg: 16 });
		k.cyl(0.11, 0.11, 0.004, P.warm, 0, 1.561, 0, { m: 'e', seg: 16 });
		k.cyl(0.19, 0.19, 0.004, P.warm, 0, 1.296, 0, { m: 'e', seg: 16 });
		k.sph(0.045, P.bulb, 0, 1.25, 0, { m: 'e' });
		k.box(0.03, 0.05, 0.02, P.char, 0, 0.8, 0.02, { fine: true });
	},
	fairyLights: ({ k, W }) => {
		const L = W - 0.1, n = 14, cols = ['#fde68a', '#f87171', '#86efac', '#93c5fd'];
		const yAt = (x: number) => { const u = ((x + L / 2) / (L / 2)) % 1; return 0.1 - 0.4 * u * (1 - u); };
		const pts: [number, number][] = [];
		for (let i = 0; i <= 10; i++) { const x = -L / 2 + (L * i) / 10; pts.push([x, i === 5 || i === 10 ? 0.1 : yAt(x)]); }
		wire(k, pts, 0.02, '#14532d');
		k.many(n, (i) => { const x = -L / 2 + (L * (i + 0.5)) / n; k.sph(0.022, cols[i % 4], x, yAt(x) - 0.02, 0.03, { m: 'e', cy: true, seg: 6 }); });
		k.many(3, (i) => k.box(0.02, 0.03, 0.03, P.char, (i - 1) * (L / 2), 0.09, 0.015));
		k.cyl(0.004, 0.004, 0.6, '#14532d', L / 2, -0.2, 0.02, { fine: true });
		k.box(0.04, 0.05, 0.03, P.white, L / 2, -0.55, 0.02, { fine: true });
	},
	chandelier: ({ k, H }) => {
		k.cyl(0.08, 0.06, 0.03, P.gold, 0, H - 0.03, 0);
		k.cyl(0.012, 0.012, 0.24, P.gold, 0, H - 0.27, 0);
		k.cyl(0.05, 0.03, 0.3, P.gold, 0, 0.13, 0);
		k.tor(0.34, 0.014, P.gold, 0, 0.3, 0, { rx: PI / 2, seg: 24 });
		k.tor(0.22, 0.012, P.gold, 0, 0.18, 0, { rx: PI / 2, seg: 20 });
		k.many(6, (i) => { const a = (i / 6) * PI * 2; k.box(0.34, 0.014, 0.014, P.gold, Math.cos(a) * 0.17, 0.3, -Math.sin(a) * 0.17, { ry: a, cy: true }); });
		k.many(6, (i) => { const a = (i / 6) * PI * 2 + 0.26; k.cyl(0.022, 0.026, 0.05, P.gold, Math.cos(a) * 0.34, 0.31, -Math.sin(a) * 0.34, { seg: 6 }); });
		k.many(6, (i) => { const a = (i / 6) * PI * 2 + 0.26; k.sph(0.035, P.bulb, Math.cos(a) * 0.34, 0.36, -Math.sin(a) * 0.34, { m: 'e', seg: 6 }); });
		k.many(24, (i) => { const outer = i < 14, n = outer ? 14 : 10, j = outer ? i : i - 14, a = (j / n) * PI * 2; const R = outer ? 0.34 : 0.22; k.sph(0.024, '#e0f2fe', Math.cos(a) * R, outer ? 0.2 : 0.08, -Math.sin(a) * R, { m: 'g', seg: 4, s: [1, 1.6, 1] }); });
		k.sph(0.05, '#e0f2fe', 0, 0, 0, { m: 'g', seg: 6, s: [1, 1.5, 1] });
	},

	// ---------------------------------------------------------------- culture
	bibleStool: ({ k }) => {
		k.cyl(0.17, 0.17, 0.04, P.woodD, 0, 0.36, 0, { seg: 14 });
		k.many(3, (i) => { const a = (i / 3) * PI * 2 + 0.5; k.cyl(0.018, 0.022, 0.37, P.woodK, Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12, { pb: true, ry: a, rx: -0.14, seg: 6 }); });
		k.tor(0.11, 0.008, P.woodK, 0, 0.14, 0, { rx: PI / 2, fine: true });
		k.box(0.3, 0.025, 0.22, '#1c1917', 0, 0.4, 0);
		k.many(2, (i) => k.box(0.14, 0.03, 0.2, '#f3ead2', side(i) * 0.072, 0.418, 0, { rz: -side(i) * 0.07 }));
		k.plane(0.28, 0.2, 'pages', 0, 0.453, 0, { rx: -PI / 2, cy: true });
		k.box(0.012, 0.004, 0.14, '#b91c1c', 0.01, 0.455, 0.12, { fine: true });
	},
	quranRehal: ({ k }) => {
		k.many(2, (i) => k.box(0.3, 0.34, 0.02, P.woodM, 0, 0, side(i) * 0.1, { rx: -side(i) * 0.55, pb: true }));
		k.row(3, 0.04, 0.04, 0.006, sh(P.woodM, 0.7), -0.08, 0.08, 0.1, -0.05, { fine: true });
		k.many(2, (i) => k.box(0.26, 0.02, 0.15, '#14532d', 0, 0.27, side(i) * 0.065, { rx: -side(i) * 0.5, cy: true }));
		k.many(2, (i) => k.plane(0.24, 0.14, 'pages', 0, 0.282, side(i) * 0.065, { rx: -PI / 2 - side(i) * 0.5, cy: true, sub: [i ? 0.5 : 0, 0, i ? 1 : 0.5, 1] }));
		k.tor(0.05, 0.006, '#e7c76a', 0.2, 0.006, 0.12, { rx: PI / 2, fine: true });
	},
	gradPhoto: ({ k, ctx }) => {
		if (ctx.degree) setDegree(ctx.degree);
		k.box(0.42, 0.34, 0.03, P.gold, 0, 0.04, 0.015);
		k.box(0.36, 0.28, 0.004, P.cream, 0, 0.07, 0.031);
		k.plane(0.3, 0.22, ctx.degree ? 'degree' : 'cert', 0, 0.1, 0.034, { sub: [0.08, 0.1, 0.92, 0.9] });
		k.box(0.14, 0.012, 0.14, '#111827', 0.15, 0.4, 0.05, { ry: 0.6, rx: 0.15 });
		k.cyl(0.04, 0.05, 0.04, '#111827', 0.15, 0.36, 0.05);
		k.box(0.004, 0.08, 0.004, '#facc15', 0.21, 0.32, 0.06, { fine: true });
	}
};

// phase 2 keys reuse the archetypes, so the 3D icon in the catalog never shows a crate
Object.assign(PIECES, {
	foam66: ({ k, W, D }) => {
		k.row(6, 0.14, 0.1, D - 0.04, P.woodL, -W / 2 + 0.1, W / 2 - 0.1, 0, 0);
		k.box(W - 0.02, 0.03, D - 0.02, '#b8925f', 0, 0.1, 0);
		k.rbox(W - 0.06, 0.2, D - 0.06, 0.05, '#f1e7c9', 0, 0.13, 0);
		k.box(W - 0.1, 0.014, D - 0.4, '#f9a8d4', 0, 0.325, 0.15);
		pillowsOn(k, 2, 0.6, 0.33, -D / 2 + 0.26, 0.8);
	},
	flatpackBed: (r) => {
		PIECES.bed({ ...r, T: '#efe9dd' });
		r.k.cyl(0.008, 0.008, 0.03, P.steel, r.W / 2 + 0.06, 0, r.D / 2 - 0.1, { fine: true });
	},
	sectional: ({ k, W, D, T }) => {
		const t = T ?? '#6b7280';
		k.legs(W - 0.1, 0.9, 0.12, 0.04, P.char, 0, 0, -D / 2 + 0.5);
		k.rbox(W - 0.04, 0.26, 0.96, 0.04, t, 0, 0.12, -D / 2 + 0.5);
		k.rbox(0.96, 0.26, D - 0.96, 0.04, t, W / 2 - 0.5, 0.12, 0.48);
		k.many(3, (i) => k.rbox((W - 1.2) / 3 - 0.02, 0.13, 0.66, 0.05, t, -W / 2 + 0.2 + ((W - 1.2) / 3) * (i + 0.5), 0.37, -D / 2 + 0.58));
		k.rbox(0.8, 0.13, D - 0.3, 0.05, t, W / 2 - 0.5, 0.37, 0.12);
		k.box(W - 0.04, 0.45, 0.16, sh(t, 0.9), 0, 0.38, -D / 2 + 0.08);
		k.rbox(0.2, 0.3, 0.94, 0.05, t, -W / 2 + 0.12, 0.36, -D / 2 + 0.5);
		k.many(3, (i) => k.rbox(0.36, 0.3, 0.12, 0.06, accent(hexOf(t)), -0.6 + i * 0.6, 0.47, -D / 2 + 0.3));
	},
	owambeChairs: ({ k }) => {
		k.many(2, (i) => {
			const x = side(i) * 0.25;
			k.box(0.42, 0.44, 0.42, '#f8f1dc', x, 0, 0);
			k.rbox(0.42, 0.52, 0.06, 0.03, '#f8f1dc', x, 0.44, -0.19);
			k.box(0.44, 0.12, 0.44, P.gold, x, 0.36, 0);
			k.tor(0.06, 0.02, P.gold, x, 0.62, -0.15, { s: [1.6, 1, 1] });
		});
		k.box(0.9, 0.012, 0.012, P.gold, 0, 0.3, 0.22, { fine: true });
		k.box(0.1, 0.1, 0.1, P.gold, 0, 0, 0, { fine: true });
		k.box(0.06, 0.06, 0.06, P.gold, 0, 0.1, 0, { fine: true });
		k.box(0.04, 0.04, 0.04, P.gold, 0, 0.16, 0, { fine: true });
	},
	beanBag: ({ k, T }) => {
		const t = T ?? '#0f766e';
		k.sph(0.46, t, 0, 0, 0.02, { s: [1, 0.55, 1], seg: 14 });
		k.sph(0.28, t, 0, 0.22, -0.18, { s: [1.2, 0.8, 0.7] });
		k.sph(0.2, sh(t, 0.85), 0, 0.3, 0.08, { s: [1.3, 0.3, 1] });
		k.box(0.08, 0.05, 0.005, P.white, 0.3, 0.12, 0.38, { ry: 0.6 });
		k.box(0.2, 0.012, 0.14, P.char, -0.3, 0, 0.36, { ry: 0.3 });
	},
	showglass: ({ k, W, D }) => {
		k.box(W, 1.7, D - 0.04, P.woodK, 0, 0.06, 0);
		k.box(W - 0.06, 0.06, D - 0.08, P.woodK, 0, 0, 0);
		k.box(W + 0.04, 0.06, D, P.gold, 0, 1.76, 0);
		k.slats(4, W - 0.1, 0.02, D - 0.12, '#e5e7eb', 0, 0.3, 1.5, 0, 0);
		k.many(3, (j) => k.many(5, (i) => k.cyl(0.1, 0.1, 0.012, ['#f8fafc', '#fde68a', '#bfdbfe'][j], -W / 2 + 0.2 + i * ((W - 0.4) / 4), 0.42 + j * 0.4, -0.08, { rx: PI / 2 - 0.2, cy: true, seg: 10 })));
		k.box(W - 0.08, 1.3, 0.01, '#dbeafe', 0, 0.26, D / 2 - 0.03, { m: 'g' });
		k.many(2, (i) => k.cyl(0.01, 0.01, 0.12, P.gold, side(i) * 0.04, 0.8, D / 2 - 0.01, { fine: true }));
	},
	fridgeDouble: ({ k, W }) => {
		k.box(W - 0.06, 0.05, 0.4, P.char, 0, 0, 0);
		// update 3: the right-hand door opens for the eat use (the left one, with the dispenser, stays shut)
		const hw = (W - 0.02) / 2;
		fridgeShell(k, W - 0.02, 1.74, 0.46, '#c7ccd3', 0, 0.05, -0.01, false);
		k.rbox(hw, 1.74, 0.035, 0.015, '#c7ccd3', -hw / 2, 0.05, 0.205);
		k.cyl(0.012, 0.012, 0.8, P.steel, -0.05, 0.6, 0.235);
		k.box(0.16, 0.26, 0.01, '#1f2937', -0.22, 0.9, 0.226);
		k.box(0.06, 0.02, 0.004, '#38bdf8', -0.22, 1.12, 0.232, { m: 'e' });
		k.anim('door', (kk) => {
			kk.rbox(hw, 1.74, 0.035, 0.015, '#c7ccd3', -hw / 2, 0, 0.0175);
			kk.cyl(0.012, 0.012, 0.8, P.steel, -hw + 0.04, 0.55, 0.05);
		}, [W / 2 - 0.01, 0.05, 0.1875], 'y');
	},
	mortar: ({ k }) => {
		k.cyl(0.13, 0.1, 0.12, P.woodD, 0, 0, 0);
		k.cyl(0.14, 0.12, 0.2, P.woodM, 0, 0.12, 0);
		k.cyl(0.12, 0.12, 0.01, '#f5f0e1', 0, 0.3, 0);
		k.cyl(0.03, 0.035, 0.6, P.woodL, 0.05, 0.12, 0.02, { rz: -0.35, pb: true });
		k.tor(0.13, 0.01, P.woodK, 0, 0.2, 0, { rx: PI / 2, fine: true });
	},
	airFryer: ({ k }) => {
		k.rbox(0.3, 0.32, 0.3, 0.06, P.black, 0, 0, 0);
		k.box(0.24, 0.12, 0.02, '#2b2d33', 0, 0.04, 0.15);
		k.box(0.08, 0.03, 0.06, P.char, 0, 0.09, 0.18);
		k.box(0.1, 0.04, 0.004, '#f97316', 0, 0.24, 0.152, { m: 'e' });
		k.slats(3, 0.16, 0.008, 0.01, P.char, 0, 0.3, 0.31, -0.05, 0);
	},
	genBig: ({ k, W, D }) => {
		k.box(W - 0.04, 0.08, D - 0.1, P.char, 0, 0, 0);
		k.rbox(W - 0.06, 1.06, D - 0.12, 0.03, '#1f6b4a', 0, 0.08, 0);
		k.slats(6, W - 0.3, 0.02, 0.02, '#14532d', 0, 0.3, 0.9, D / 2 - 0.05, 0);
		k.box(0.3, 0.2, 0.02, '#e5e7eb', -0.2, 0.7, D / 2 - 0.05);
		k.cyl(0.05, 0.05, 0.3, '#2b2b2b', W / 2 - 0.2, 1.1, -0.2);
		k.box(0.04, 0.02, 0.006, '#22c55e', -0.12, 0.78, D / 2 - 0.035, { m: 'e' });
		k.anim('puff', (a) => { a.sph(0.09, '#9ca3af', 0, 0, 0, { cy: true, seg: 8 }); a.sph(0.07, '#cbd5e1', 0.04, 0.12, 0, { cy: true, seg: 8 }); }, [W / 2 - 0.2, 1.48, -0.2]);
	},
	tvSmall: ({ k }) => {
		k.cyl(0.18, 0.18, 0.04, P.woodD, 0, 0.42, 0, { seg: 12 });
		k.many(3, (i) => { const a = (i / 3) * PI * 2; k.cyl(0.018, 0.022, 0.43, P.woodK, Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12, { pb: true, ry: a, rx: -0.12, seg: 6 }); });
		k.rbox(0.36, 0.3, 0.3, 0.03, '#2b2d33', 0, 0.46, -0.02);
		k.anim('screen', (a) => a.plane(0.28, 0.22, null, 0, 0, 0, { m: 'e', c: '#ffffff', cy: true }), [0, 0.61, 0.132]);
		k.many(2, (i) => k.cyl(0.004, 0.004, 0.3, P.steel, side(i) * 0.06, 0.76, -0.05, { rz: side(i) * -0.5, pb: true }));
	},
	tvWall: ({ k, W }) => {
		k.box(W - 0.1, 0.8, 0.04, P.black, 0, 0.1, 0.02);
		k.anim('screen', (a) => a.plane(W - 0.16, 0.74, null, 0, 0, 0, { m: 'e', c: '#ffffff', cy: true }), [0, 0.5, 0.041]);
		k.box(W * 0.6, 0.07, 0.08, P.char, 0, 0, 0.06);
		k.box(0.008, 0.008, 0.004, '#ef4444', W * 0.28, 0.03, 0.101, { m: 'e' });
		k.cyl(0.006, 0.006, 0.5, P.char, -W / 2 + 0.2, -0.45, 0.01, { fine: true });
	},
	ayo: ({ k }) => {
		k.cyl(0.12, 0.15, 0.32, P.woodD, 0, 0, 0, { seg: 10 });
		k.box(0.46, 0.08, 0.2, P.woodM, 0, 0.32, 0);
		k.many(12, (i) => k.sph(0.028, P.woodK, -0.175 + (i % 6) * 0.07, 0.385, i < 6 ? -0.045 : 0.045, { cy: true, seg: 6, s: [1, 0.4, 1] }));
		k.many(10, (i) => k.sph(0.01, '#d6d3d1', -0.175 + (i % 5) * 0.07, 0.39, (i % 2 ? -1 : 1) * 0.045, { cy: true, seg: 5, fine: true }));
		k.many(2, (i) => k.sph(0.035, P.woodK, side(i) * 0.25, 0.36, 0, { cy: true, seg: 6 }));
	},
	talkingDrum: ({ k }) => {
		k.cyl(0.07, 0.13, 0.3, P.woodM, 0, 0.32, 0, { rz: 0.2 });
		k.cyl(0.13, 0.07, 0.3, P.woodM, 0, 0.02, 0, { rz: 0.2 });
		k.many(10, (i) => { const a = (i / 10) * PI * 2; k.cyl(0.003, 0.003, 0.6, '#d6c7a1', Math.sin(a) * 0.12, 0.02, Math.cos(a) * 0.12, { pb: true, seg: 4 }); });
		k.cyl(0.006, 0.006, 0.3, P.woodK, 0.2, 0, 0.1, { rz: 0.9, pb: true });
		k.cyl(0.04, 0.04, 0.04, P.woodK, 0.2, 0, 0.1, { rz: PI / 2, cy: true });
	},
	plasticFlowers: ({ k }) => {
		k.cyl(0.07, 0.09, 0.22, '#e0f2fe', 0, 0, 0, { m: 'g' });
		k.cyl(0.06, 0.06, 0.02, '#bfdbfe', 0, 0.21, 0);
		k.many(5, (i) => k.cyl(0.005, 0.005, 0.25, '#15803d', Math.sin(i * 1.26) * 0.03, 0.2, Math.cos(i * 1.26) * 0.03, { pb: true, ry: i * 1.26, rx: 0.2, seg: 4 }));
		k.many(5, (i) => k.sph(0.045, ['#f472b6', '#facc15', '#ef4444', '#a855f7', '#fb923c'][i], Math.sin(i * 1.26) * 0.08, 0.44, Math.cos(i * 1.26) * 0.08, { cy: true, seg: 8 }));
		k.many(4, (i) => k.box(0.06, 0.012, 0.03, '#16a34a', Math.sin(i * 1.6) * 0.07, 0.33, Math.cos(i * 1.6) * 0.07, { ry: i * 1.6 }));
	},
	lastSupper: ({ k, W }) => {
		k.box(W - 0.1, 0.5, 0.03, P.gold, 0, 0.05, 0.015);
		k.plane(W - 0.16, 0.44, '#c9a26a', 0, 0.08, 0.031);
		k.box(W - 0.26, 0.05, 0.004, '#f5f5f4', 0, 0.16, 0.033);
		k.many(13, (i) => k.sph(0.018, '#8d5524', -0.36 + i * 0.06, 0.24, 0.034, { cy: true, seg: 6, s: [1, 1, 0.4] }));
		k.box(0.03, 0.03, 0.004, '#fde68a', 0, 0.3, 0.034, { fine: true });
	},
	mask: ({ k }) => {
		k.box(0.2, 0.34, 0.06, P.woodD, 0, 0.08, 0.03);
		k.many(2, (i) => k.box(0.05, 0.025, 0.02, P.woodK, side(i) * 0.05, 0.3, 0.065));
		k.box(0.04, 0.09, 0.03, sh(P.woodD, 1.1), 0, 0.2, 0.07);
		k.box(0.08, 0.03, 0.02, P.woodK, 0, 0.13, 0.065);
		k.row(7, 0.02, 0.14, 0.01, '#c79c55', -0.09, 0.09, -0.02, 0.05);
	},
	rugPersian: ({ k, W, D }) => rugPlane(k, W, D, 'rug', '#5b1414', '#b42318', '#efe6d2'),
	ledStrip: ({ k, W, T }) => {
		const t = T ?? '#a855f7';
		k.cyl(0.012, 0.012, W - 0.06, t, 0, 0.03, 0.015, { rz: PI / 2, cy: true, m: 'e', seg: 6 });
		k.many(2, (i) => k.box(0.03, 0.03, 0.02, P.white, side(i) * (W / 2 - 0.03), 0.015, 0.01));
		k.box(W - 0.04, 0.01, 0.002, t, 0, -0.01, 0.002, { m: 'e' });
		k.cyl(0.004, 0.004, 0.4, P.white, W / 2 - 0.03, -0.37, 0.01, { fine: true });
		k.box(0.05, 0.03, 0.02, P.char, W / 2 - 0.03, -0.42, 0.01);
	},
	visaFrame: ({ k }) => { framed(k, 0.3, 0.38, 'cert', P.woodK, 0.01); k.box(0.12, 0.08, 0.004, '#1e3a8a', 0, 0.26, 0.034); k.sph(0.015, '#b91c1c', 0.08, 0.1, 0.035, { seg: 6 }); nail(k, 0.42); },
	prFrame: ({ k }) => { framed(k, 0.3, 0.24, 'cert', P.char, 0.03); k.box(0.08, 0.1, 0.004, '#9ca3af', -0.07, 0.09, 0.034); k.many(3, (i) => k.box(0.1, 0.012, 0.004, '#64748b', 0.05, 0.11 + i * 0.03, 0.034)); nail(k, 0.3); },
	roomPlaque: ({ k }) => { k.box(0.3, 0.38, 0.03, P.woodD, 0, 0.01, 0.015); k.box(0.22, 0.2, 0.01, P.gold, 0, 0.12, 0.034); k.box(0.2, 0.05, 0.006, P.gold, 0, 0.05, 0.034); k.sph(0.03, '#fde68a', 0, 0.2, 0.045, { seg: 8 }); k.many(2, (i) => k.cyl(0.008, 0.008, 0.006, P.brass, side(i) * 0.12, 0.35, 0.031, { rx: PI / 2, cy: true })); },
	weddingPortrait: ({ k }) => { framed(k, 0.7, 0.62, 'photos', P.gold, 0.08, 0, { sub: [0, 0.33, 2 / 3, 0.75] }); k.many(10, (i) => k.sph(0.02, i % 2 ? '#f8fafc' : '#fbcfe8', -0.33 + i * 0.073, 0.72, 0.035, { cy: true, seg: 6 })); nail(k, 0.76); k.box(0.12, 0.04, 0.01, '#f8fafc', 0, 0.06, 0.035); },
	govPortrait: ({ k }) => { framed(k, 0.56, 0.72, 'photos', P.gold, 0.08, 0, { sub: [0, 0.33, 1 / 3, 0.75] }); k.box(0.34, 0.06, 0.006, P.gold, 0, 0.12, 0.035); k.box(0.62, 0.05, 0.05, P.gold, 0, 0.8, 0.025); nail(k, 0.86); },
	jetModel: ({ k }) => {
		k.box(0.24, 0.03, 0.16, P.woodK, 0, 0, 0);
		k.cyl(0.008, 0.008, 0.2, P.steel, 0, 0.03, 0, { rz: 0.2, pb: true });
		k.cyl(0.03, 0.025, 0.34, '#f8fafc', 0.04, 0.26, 0, { rz: PI / 2 - 0.15, cy: true });
		k.box(0.1, 0.008, 0.36, '#f8fafc', 0.04, 0.255, 0);
		k.box(0.06, 0.08, 0.008, '#008751', -0.12, 0.28, 0);
	},
	wfhDesk: (r) => {
		const { k, D } = r;
		PIECES.desk(r);
		k.many(2, (i) => { k.box(0.5, 0.3, 0.02, P.black, side(i) * 0.27 - 0.1, 0.9, -D / 2 + 0.12, { ry: -side(i) * 0.2 }); k.plane(0.46, 0.26, null, side(i) * 0.27 - 0.1, 0.92, -D / 2 + 0.132, { ry: -side(i) * 0.2, m: 'e', c: '#a5b4fc' }); });
		k.cyl(0.02, 0.02, 0.15, P.char, -0.1, 0.75, -D / 2 + 0.1);
	},
	clothesHorse: ({ k, W, D }) => {
		k.many(2, (i) => k.box(W - 0.06, 0.02, 0.02, P.white, 0, 0, side(i) * (D / 2 - 0.04), { rx: side(i) * 0.3, pb: true }));
		k.many(4, (i) => k.cyl(0.008, 0.008, 1.2, P.white, (i % 2 ? 1 : -1) * (W / 2 - 0.04), 0, (i < 2 ? -1 : 1) * (D / 2 - 0.04), { rx: (i < 2 ? 1 : -1) * 0.18, pb: true, seg: 5 }));
		k.slats(4, W - 0.06, 0.01, 0.01, P.white, 0, 0.4, 1.1, 0, 0);
		k.cloth(0.3, 0.4, '#2563eb', -0.25, 0.65, 0.02, { folds: 2, amp: 0.01 });
		k.cloth(0.24, 0.3, '#f472b6', 0.15, 0.78, 0.02, { folds: 2, amp: 0.01 });
		k.cloth(0.2, 0.2, '#f8fafc', 0.3, 0.88, -0.02, { folds: 1, amp: 0.01, fine: true });
	},
	dehumidifier: ({ k }) => {
		k.rbox(0.34, 0.56, 0.24, 0.04, '#f8fafc', 0, 0.02, 0);
		k.slats(5, 0.24, 0.01, 0.01, '#cbd5e1', 0, 0.36, 0.5, 0.122, 0);
		k.box(0.24, 0.18, 0.01, '#bae6fd', 0, 0.08, 0.122, { m: 'g' });
		k.box(0.03, 0.015, 0.004, '#38bdf8', 0.1, 0.3, 0.124, { m: 'e' });
		k.many(4, (i) => k.cyl(0.02, 0.02, 0.02, P.char, (i % 2 ? 1 : -1) * 0.12, 0, (i < 2 ? -1 : 1) * 0.08, { seg: 6 }));
	},
	blinds: ({ k, ctx }) => {
		const span = ctx.span ?? 1.5, sill = ctx.sill ?? 0.9, top = ctx.top ?? 2.1;
		k.box(span + 0.1, 0.06, 0.06, P.white, 0, top + 0.02, 0.05);
		k.slats(Math.max(6, Math.round((top - sill) / 0.06)), span + 0.04, 0.008, 0.05, '#f1f5f9', 0, sill + 0.4, top, 0.05, 0.25);
		k.box(span + 0.06, 0.02, 0.05, P.white, 0, sill + 0.36, 0.05);
		k.many(2, (i) => k.cyl(0.003, 0.003, top - sill - 0.36, '#e5e7eb', side(i) * span * 0.3, sill + 0.38, 0.05, { seg: 4 }));
		k.cyl(0.004, 0.004, 0.5, '#e5e7eb', span / 2 - 0.05, sill + 0.1, 0.07, { fine: true });
	}
} satisfies Record<string, Recipe>);

// ---------------------------------------------------------------- landlord and host props
// Keys come from ROOM_SHAPES[shape].fixed; they never move and are never sold. Item keys
// (foam66, tvSmall, sofa, bed, desk, flag ...) fall through to PIECES.

const FIXED_H: Record<string, number> = { counterSink: 0.9, counterHob: 1.8, counter: 1.8, fittedKitchen: 1.8, kitchenCounter: 0.95, kitchenette: 0.95, hostStove: 0.75, sharedKitchen: 0.95, island: 0.9, wc: 0.8, shower: 2.0, tap: 0.9, meterBox: 0.5, radiator: 0.6, baseboard: 0.2, furnace: 2.0, stairs: 2.1, wigStand: 1.3, clothesline: 1.7, analogMeter: 0.4, extensionBox: 0.1, slippers: 0.05, recliner: 1.0, bigTv: 1.3, suitcase: 0.7, julietRail: 1.0, acVent: 0.2, clotheslinePoles: 1.72 };
export const FIXED: Record<string, Recipe> = {
	counterSink: ({ k, W, D }) => {
		k.box(W, 0.86, D - 0.04, '#e8e2d6', 0, 0, -0.02);
		k.box(W + 0.02, 0.04, D, '#4b5563', 0, 0.86, 0);
		k.box(0.5, 0.02, 0.36, P.steel, W / 2 - 0.45, 0.9, 0);
		k.cyl(0.015, 0.015, 0.22, P.steel, W / 2 - 0.45, 0.9, -0.15);
		k.row(Math.max(2, Math.round(W / 0.5)), W / Math.max(2, Math.round(W / 0.5)) - 0.04, 0.7, 0.01, '#d6cfc0', -W / 2 + W / Math.max(2, Math.round(W / 0.5)) / 2, W / 2 - W / Math.max(2, Math.round(W / 0.5)) / 2, 0.1, D / 2 - 0.015);
		k.cyl(0.14, 0.14, 0.12, '#1d4ed8', -W / 2 + 0.3, 0.9, 0, { fine: true });
	},
	// update 3: the abroad counters (Toronto basement, London/Toronto studios) are fitted kitchens
	counter: (r) => fittedBase(r),
	counterHob: (r) => fittedBase(r),
	fittedKitchen: (r) => fittedBase(r),
	hostStove: ({ k }) => {
		// Tunde's kerosene stove on its stand by the door, his yellow kerosene keg beside it, a wooden spoon on the stand
		PIECES.keroStove({ k } as RC);
		// the keg under the stand, between its legs; the spoon across the stand's front corner
		k.rbox(0.13, 0.22, 0.09, 0.02, '#eab308', 0.04, 0, 0.02, { ry: -0.4 });
		k.box(0.05, 0.035, 0.025, '#ca8a04', 0.03, 0.22, 0.02, { ry: -0.4, fine: true });
		k.cyl(0.016, 0.016, 0.03, '#b91c1c', 0.07, 0.22, 0.0, { fine: true });
		k.box(0.18, 0.012, 0.028, P.woodL, 0.12, KERO_STAND, 0.13, { ry: 0.8, fine: true });
	},
	sharedKitchen: ({ k, D }) => {
		// the face-me-I-face-you corridor kitchen: a narrow bench against the wall between the neighbours' doors with two
		// kerosene stoves on it (the left one the neighbour's, its pot of stew lidded; the right one free: the cooking
		// sequence's pot goes there), jerrycans and an enamel basin on the shelf under it
		const bw = 0.48, bd = Math.min(0.44, D - 0.04), top = SHARED.top, bz = -D / 2 + bd / 2 + 0.02, [lx, rx] = SHARED.xs;
		k.box(bw, 0.035, bd, P.woodM, 0, top - 0.035, bz);
		k.legs(bw, bd, top - 0.035, 0.035, P.woodD, 0.01, 0, bz);
		k.box(bw - 0.05, 0.02, bd - 0.05, P.woodD, 0, 0.12, bz);
		for (const x of [lx, rx]) k.at(x, bz, 0, (kk) => keroBody(kk, SHARED.s), top);
		const py = top + 0.28 * SHARED.s + 0.003;
		k.cyl(0.09, 0.082, 0.1, '#9ca3af', lx, py, bz, { seg: 12 });
		k.cyl(0.092, 0.092, 0.01, P.grey, lx, py + 0.1, bz, { seg: 12 });
		k.sph(0.014, P.char, lx, py + 0.112, bz, { fine: true });
		k.rbox(0.11, 0.2, 0.08, 0.02, '#eab308', -0.1, 0.14, bz, { ry: 0.2 });
		k.rbox(0.11, 0.2, 0.08, 0.02, '#2563eb', 0.04, 0.14, bz + 0.03, { ry: -0.15, fine: true });
		k.cyl(0.1, 0.075, 0.07, '#f8fafc', 0.13, 0.14, bz - 0.04, { seg: 12, fine: true });
	},
	kitchenette: ({ k, W, D }) => {
		// a self-con kitchenette: a wooden table with enamel pots and a plate rack, the soot ring where a burner stands (yours:
		// buy a kerosene stove or a gas cooker), the water drum at the end, a basin and a jerrycan under the table. The
		// shelf of pots hangs on the wall behind (FIXED_WALL)
		const tw = 0.86, tx = -W / 2 + tw / 2 + 0.03, td = D - 0.1, z0 = -0.02, top = 0.74;
		k.box(tw, 0.035, td, P.woodM, tx, top - 0.035, z0);
		k.legs(tw, td, top - 0.035, 0.04, P.woodD, 0.03, tx, z0);
		k.box(tw - 0.1, 0.02, td - 0.1, P.woodD, tx, 0.16, z0);
		k.cyl(0.13, 0.13, 0.004, '#3f3a36', tx + 0.2, top, z0 + 0.03, { seg: 14 });
		k.cyl(0.12, 0.1, 0.1, '#f8fafc', tx - 0.24, top, z0 - 0.05, { seg: 12 });
		k.tor(0.12, 0.007, '#1d4ed8', tx - 0.24, top + 0.1, z0 - 0.05, { rx: PI / 2, seg: 12, fine: true });
		k.cyl(0.1, 0.085, 0.09, '#dc2626', tx - 0.24, top + 0.1, z0 - 0.05, { seg: 12 });
		k.box(0.22, 0.025, 0.12, '#16a34a', tx - 0.01, top, z0 - 0.11);
		k.many(3, (i) => k.cyl(0.075, 0.075, 0.01, i === 1 ? '#fde68a' : '#f8fafc', tx - 0.06 + i * 0.05, top + 0.1, z0 - 0.11, { rz: PI / 2, cy: true, seg: 12 }));
		k.cyl(0.15, 0.12, 0.08, '#e5e7eb', tx - 0.16, 0.18, z0, { seg: 12 });
		k.rbox(0.12, 0.22, 0.09, 0.02, '#eab308', tx + 0.24, 0, z0 + 0.06);
		const dx = W / 2 - 0.23;
		k.cyl(0.19, 0.19, 0.8, '#1d4ed8', dx, 0, z0, { seg: 14 });
		k.cyl(0.2, 0.2, 0.04, '#1e40af', dx, 0.8, z0, { seg: 14 });
		k.many(2, (i) => k.tor(0.195, 0.012, '#1e3a8a', dx, 0.22 + i * 0.32, z0, { rx: PI / 2 }));
		k.cyl(0.05, 0.04, 0.06, '#f59e0b', dx + 0.06, 0.84, z0 + 0.04, { fine: true });
	},
	kitchenCounter: ({ k, W, D }) => {
		// a Nigerian mini flat's kitchen: cupboards under a granite top, a steel sink, the plate rack and a blender on the top,
		// a free-standing gas cooker with its oven in the run, and the red cylinder in its bay at the end
		const d = D - 0.04, z0 = -0.02, top = 0.9, fz = z0 + d / 2;
		const L = ngCounterLayout(W), runW = L.runR + W / 2, rc = -W / 2 + runW / 2;
		k.box(runW, 0.08, d - 0.05, P.char, rc, 0, z0 - 0.025);
		k.box(runW, top - 0.12, d - 0.02, '#e8e2d6', rc, 0.08, z0 - 0.01);
		const n = Math.max(2, Math.round(runW / 0.48)), cw = runW / n;
		k.row(n, cw - 0.03, 0.66, 0.012, '#d6cfc0', -W / 2 + cw / 2, L.runR - cw / 2, 0.11, fz - 0.005);
		k.row(n, 0.025, 0.025, 0.02, P.brass, -W / 2 + cw / 2 + cw * 0.3, L.runR - cw / 2 + cw * 0.3, 0.66, fz + 0.005, { fine: true });
		k.box(runW + 0.02, 0.04, d + 0.03, '#374151', rc, top - 0.04, z0 + 0.01);
		const sx = -W / 2 + 0.5;
		k.box(0.5, 0.012, 0.38, P.steel, sx, top, z0);
		k.box(0.42, 0.004, 0.3, '#64748b', sx, top + 0.012, z0);
		k.cyl(0.014, 0.014, 0.26, P.steel, sx, top, z0 - d / 2 + 0.06, { seg: 8 });
		k.cyl(0.011, 0.011, 0.14, P.steel, sx, top + 0.25, z0 - d / 2 + 0.12, { rx: PI / 2, cy: true, seg: 8, fine: true });
		const px = sx + 0.52;
		k.box(0.34, 0.03, 0.2, '#e5e7eb', px, top, z0 - 0.06);
		k.many(4, (i) => k.cyl(0.1, 0.1, 0.012, i % 2 ? '#f8fafc' : '#fde68a', px - 0.12 + i * 0.08, top + 0.12, z0 - 0.06, { rz: PI / 2, cy: true, seg: 12 }));
		const bx = L.runR - 0.17;
		k.box(0.14, 0.1, 0.14, P.black, bx, top, z0 - 0.08);
		k.cyl(0.06, 0.05, 0.2, '#bfdbfe', bx, top + 0.1, z0 - 0.08, { m: 'g', seg: 10 });
		k.cyl(0.062, 0.062, 0.02, P.black, bx, top + 0.3, z0 - 0.08, { seg: 10 });
		const cx = L.cx;
		k.box(L.cw, 0.86, d, '#f4f4f0', cx, 0, z0);
		k.box(L.cw, 0.02, d, P.char, cx, 0.86, z0);
		k.many(4, (i) => k.cyl(0.055, 0.06, 0.02, '#111827', cx + (i % 2 ? 0.14 : -0.14), 0.88, z0 + (i < 2 ? -0.1 : 0.1), { seg: 10 }));
		k.box(0.48, 0.36, 0.01, '#1f2937', cx, 0.18, fz + 0.005);
		k.box(0.3, 0.16, 0.004, '#475569', cx, 0.27, fz + 0.011, { m: 'g' });
		k.box(0.42, 0.02, 0.03, P.steel, cx, 0.58, fz + 0.015);
		k.row(4, 0.035, 0.035, 0.02, P.char, cx - 0.2, cx + 0.2, 0.7, fz + 0.01, { fine: true });
		const gx = W / 2 - L.bay / 2;
		k.cyl(0.15, 0.15, 0.62, '#c62828', gx, 0, z0, { seg: 14 });
		k.sph(0.15, '#c62828', gx, 0.55, z0, { s: [1, 0.45, 1] });
		k.cyl(0.03, 0.03, 0.06, '#9ca3af', gx, 0.66, z0);
		k.tor(0.08, 0.008, P.char, gx - 0.12, 0.66, z0, { arc: PI, fine: true });
	},
	island: ({ k, W, D }) => {
		k.box(W - 0.04, 0.86, D - 0.04, '#d6d3d1', 0, 0, 0);
		k.box(W, 0.04, D, '#1f2937', 0, 0.86, 0);
		k.many(2, (i) => k.cyl(0.16, 0.16, 0.03, P.char, side(i) * W / 4, 0.62, D / 2 + 0.2));
		k.many(2, (i) => k.cyl(0.02, 0.02, 0.62, P.steel, side(i) * W / 4, 0, D / 2 + 0.2));
		k.cyl(0.1, 0.08, 0.08, '#f8fafc', 0.1, 0.9, 0, { fine: true });
	},
	wc: ({ k }) => {
		k.cyl(0.13, 0.16, 0.38, P.white, 0, 0, 0.05);
		k.cyl(0.19, 0.19, 0.04, '#f1f5f9', 0, 0.38, 0.05, { s: [1, 1, 1.25] });
		k.rbox(0.4, 0.38, 0.17, 0.03, P.white, 0, 0.38, -0.3);
		k.box(0.06, 0.02, 0.03, P.steel, 0.12, 0.72, -0.21);
		k.cyl(0.06, 0.06, 0.1, '#f472b6', 0.3, 0, -0.3, { fine: true });
	},
	shower: ({ k, W, D }) => {
		k.box(W, 0.06, D, '#e2e8f0', 0, 0, 0);
		k.box(W, 1.9, 0.01, '#dbeafe', 0, 0.06, D / 2, { m: 'g' });
		k.cyl(0.012, 0.012, 1.6, P.steel, -W / 2 + 0.1, 0.06, -D / 2 + 0.06);
		k.cyl(0.07, 0.07, 0.02, P.steel, -W / 2 + 0.18, 1.7, -D / 2 + 0.1, { rx: 0.6 });
		k.cyl(0.03, 0.03, 0.01, P.char, 0, 0.061, 0);
	},
	tap: ({ k }) => {
		k.cyl(0.02, 0.02, 0.8, P.steel, 0, 0, -0.18);
		k.cyl(0.015, 0.015, 0.14, P.steel, 0, 0.78, -0.12, { rx: PI / 2, cy: true });
		k.box(0.05, 0.03, 0.03, '#dc2626', 0, 0.8, -0.18);
		k.cyl(0.15, 0.12, 0.3, '#2563eb', 0, 0, 0.05);
		k.cyl(0.14, 0.14, 0.01, '#93c5fd', 0, 0.28, 0.05, { m: 'g' });
	},
	meterBox: ({ k }) => {
		k.box(0.3, 0.4, 0.12, '#d6d3d1', 0, 0.1, -0.17);
		k.box(0.2, 0.08, 0.005, '#111827', 0, 0.36, -0.108);
		k.cyl(0.05, 0.05, 0.005, '#f8fafc', 0, 0.22, -0.108, { rx: PI / 2, cy: true });
		k.box(0.014, 0.014, 0.006, '#22c55e', 0.1, 0.44, -0.108, { id: 'led', m: 'e' });
		k.cyl(0.01, 0.01, 0.1, P.char, -0.08, 0, -0.2);
	},
	analogMeter: (r) => FIXED.meterBox(r),
	extensionBox: ({ k }) => {
		k.rbox(0.36, 0.05, 0.1, 0.015, P.white, 0, 0, 0);
		k.row(4, 0.04, 0.006, 0.04, P.char, -0.12, 0.12, 0.05, 0);
		k.box(0.012, 0.012, 0.006, '#ef4444', 0.16, 0.03, 0.05, { m: 'e' });
		k.cyl(0.005, 0.005, 0.5, P.char, -0.2, 0.01, -0.2, { rz: PI / 2, ry: 0.8, cy: true });
		k.box(0.06, 0.04, 0.04, P.char, 0.05, 0.05, 0);
	},
	slippers: ({ k }) => {
		k.many(2, (i) => k.box(0.09, 0.02, 0.24, '#1d4ed8', side(i) * 0.06, 0, 0, { ry: side(i) * 0.15 }));
		k.many(2, (i) => k.box(0.09, 0.03, 0.04, '#f8fafc', side(i) * 0.06, 0.02, 0.04, { ry: side(i) * 0.15 }));
		k.many(2, (i) => k.box(0.09, 0.02, 0.24, '#16a34a', 0.22 + side(i) * 0.06, 0, 0.05, { ry: 0.4 }));
		k.box(0.1, 0.015, 0.06, '#7c2d12', -0.2, 0, 0.1, { fine: true });
		k.box(0.05, 0.015, 0.05, '#facc15', -0.24, 0, -0.1, { fine: true });
	},
	clothesline: ({ k, W }) => {
		const L = Math.max(W, 1);
		k.many(2, (i) => k.box(0.03, 0.06, 0.06, P.char, side(i) * (L / 2 - 0.02), 1.64, 0.03));
		k.cyl(0.004, 0.004, L, '#e5e7eb', 0, 1.62, 0.12, { rz: PI / 2, cy: true });
		k.cloth(0.34, 0.5, '#1d4ed8', -L / 4, 1.12, 0.12, { folds: 2, amp: 0.015 });
		k.cloth(0.3, 0.42, 'fabric:ankara', L / 6, 1.2, 0.12, { folds: 2, amp: 0.015 });
		k.cloth(0.2, 0.26, '#f8fafc', L / 2 - 0.25, 1.36, 0.12, { folds: 1, amp: 0.01 });
	},
	wigStand: ({ k }) => {
		k.cyl(0.1, 0.12, 0.03, P.char, 0, 0, 0);
		k.cyl(0.012, 0.012, 1.0, P.steel, 0, 0.03, 0);
		k.sph(0.1, '#e7c9a9', 0, 1.0, 0, { s: [0.85, 1.1, 0.9] });
		k.sph(0.12, '#1c1917', 0, 1.06, -0.02, { s: [1, 1.1, 1] });
		k.box(0.12, 0.3, 0.06, '#1c1917', 0, 0.86, -0.06, { fine: true });
	},
	radiator: ({ k, W }) => {
		k.row(Math.max(4, Math.round(W / 0.07)), 0.05, 0.56, 0.08, '#f8fafc', -W / 2 + 0.05, W / 2 - 0.05, 0.08, -0.15);
		k.box(W - 0.06, 0.03, 0.06, '#e5e7eb', 0, 0.62, -0.15);
		k.many(2, (i) => k.box(0.03, 0.08, 0.03, P.char, side(i) * (W / 2 - 0.1), 0, -0.2));
		k.cyl(0.02, 0.02, 0.06, '#e5e7eb', W / 2 - 0.03, 0.06, -0.15, { rz: PI / 2, cy: true });
		k.cyl(0.015, 0.015, 0.06, P.char, -W / 2 + 0.04, 0.06, -0.15, { fine: true });
	},
	baseboard: ({ k, W, D }) => {
		const L = Math.max(W, D), along = D > W;
		k.box(along ? 0.08 : L, 0.18, along ? L : 0.08, '#f1f5f9', 0, 0.02, 0);
		k.box(along ? 0.085 : L - 0.04, 0.03, along ? L - 0.04 : 0.085, '#cbd5e1', 0, 0.14, 0);
		k.box(along ? 0.08 : L, 0.02, along ? L : 0.08, P.char, 0, 0, 0);
		k.box(0.06, 0.06, 0.06, '#e5e7eb', along ? 0 : L / 2 - 0.05, 0.2, along ? L / 2 - 0.05 : 0);
		k.box(0.012, 0.012, 0.004, '#ef4444', along ? 0.043 : L / 2 - 0.05, 0.22, along ? L / 2 - 0.05 : 0.043, { m: 'e' });
	},
	acVent: ({ k }) => {
		// the central-air supply register high on the wall (a ceiling grille would float with no ceiling drawn)
		k.box(0.56, 0.2, 0.025, '#f1f5f9', 0, 0, 0.0125);
		k.box(0.5, 0.15, 0.01, '#475569', 0, 0.025, 0.026);
		k.slats(6, 0.5, 0.012, 0.03, '#e5e7eb', 0, 0.04, 0.16, 0.035, -0.5);
		k.box(0.04, 0.03, 0.02, '#94a3b8', 0.2, 0.2, 0.012, { fine: true });
	},
	clotheslinePoles: ({ k, W }) => {
		// a line down the corridor on two sticks set in paint buckets, washing on it
		const L = Math.max(W, 1), px = L / 2 - 0.3;
		k.many(2, (i) => k.cyl(0.016, 0.02, 1.72, '#7c5a33', side(i) * px, 0, 0, { seg: 6 }));
		k.many(2, (i) => k.cyl(0.1, 0.085, 0.2, i ? '#e5e7eb' : '#1d4ed8', side(i) * px, 0, 0, { seg: 10 }));
		k.cyl(0.004, 0.004, 2 * px, '#e5e7eb', 0, 1.66, 0, { rz: PI / 2, cy: true });
		k.cloth(0.34, 0.5, '#1d4ed8', -px / 2, 1.16, 0, { folds: 2, amp: 0.015 });
		k.cloth(0.3, 0.42, 'fabric:ankara', px / 3, 1.24, 0, { folds: 2, amp: 0.015 });
		k.cloth(0.2, 0.26, '#f8fafc', px - 0.25, 1.4, 0, { folds: 1, amp: 0.01 });
	},
	furnace: ({ k, W, D }) => {
		k.box(W - 0.04, 2.0, D - 0.04, '#d6d3d1', 0, 0, 0);
		k.box(W - 0.2, 1.8, 0.02, '#a8a29e', 0, 0.1, D / 2 - 0.01);
		k.box(0.36, 0.12, 0.004, '#facc15', 0, 1.4, D / 2 + 0.002);
		k.box(0.3, 0.02, 0.004, '#b91c1c', 0, 1.42, D / 2 + 0.004);
		k.cyl(0.02, 0.02, 0.1, P.steel, W / 2 - 0.2, 1.0, D / 2, { rx: PI / 2, cy: true });
	},
	stairs: ({ k, W, D }) => {
		const n = 8, step = D / n;
		k.many(n, (i) => k.box(W - 0.06, (i + 1) * (2.0 / n), step, '#a8754a', 0, 0, -D / 2 + step * (i + 0.5)));
		k.many(n, (i) => k.box(W - 0.04, 0.02, step + 0.01, '#8a5a35', 0, (i + 1) * (2.0 / n), -D / 2 + step * (i + 0.5)));
		// the handrail on the open side, 0.9 m over the nosings, stopping under the 2.1 m basement ceiling
		const sl = 2.0 / D, z1 = (2.0 - 0.9) / sl - D / 2, xr = -W / 2 + 0.02, run = z1 + D / 2;
		k.cyl(0.02, 0.02, Math.hypot(run, run * sl), P.woodK, xr, 0.9 + (sl * run) / 2, -D / 2 + run / 2, { rx: Math.atan2(1, sl), cy: true });
		k.many(4, (i) => { const z = -D / 2 + ((i + 0.5) / 4) * run; k.cyl(0.012, 0.012, 0.9, P.woodK, xr, sl * (z + D / 2), z); });
		k.box(0.3, 0.02, 0.2, '#7c2d12', 0, 0.26, D / 2 - 0.12, { fine: true });
	},
	recliner: ({ k, W, D }) => {
		k.rbox(W - 0.08, 0.36, D - 0.1, 0.06, '#5b3a29', 0, 0.06, 0.02);
		k.rbox(W - 0.08, 0.6, 0.24, 0.08, '#5b3a29', 0, 0.36, -D / 2 + 0.16, { rx: -0.25 });
		k.many(2, (i) => k.rbox(0.18, 0.26, D - 0.14, 0.06, '#4a2f20', side(i) * (W / 2 - 0.12), 0.36, 0.02));
		k.box(W - 0.4, 0.06, 0.3, '#5b3a29', 0, 0.22, D / 2 + 0.06, { rx: 0.3 });
		k.box(0.04, 0.06, 0.12, P.steel, W / 2 - 0.03, 0.3, 0.2, { fine: true });
	},
	bigTv: ({ k, W }) => {
		k.box(Math.max(1, W - 0.1), 0.45, 0.4, P.woodK, 0, 0, 0);
		screenTv(k, Math.min(1.4, W - 0.2), 0.78, 0.5, -0.06);
		k.box(0.6, 0.06, 0.1, P.char, 0, 0.45, 0.08);
		k.box(0.2, 0.05, 0.16, P.char, -0.4, 0.45, 0.06);
	},
	suitcase: ({ k }) => {
		k.rbox(0.42, 0.6, 0.26, 0.04, '#1e3a5f', 0, 0.04, 0);
		k.many(2, (i) => k.cyl(0.03, 0.03, 0.03, P.char, side(i) * 0.15, 0, 0.1, { rz: PI / 2, cy: true }));
		k.box(0.04, 0.2, 0.02, P.char, 0, 0.64, -0.06);
		k.box(0.18, 0.02, 0.02, P.char, 0, 0.84, -0.06);
		k.box(0.06, 0.08, 0.005, '#facc15', 0.12, 0.4, 0.132);
	},
	julietRail: ({ k, W }) => {
		k.box(W, 0.03, 0.03, '#111827', 0, 0.97, 0.06);
		k.box(W, 0.02, 0.02, '#111827', 0, 0.1, 0.06);
		k.row(Math.max(5, Math.round(W / 0.1)), 0.012, 0.87, 0.012, '#111827', -W / 2 + 0.05, W / 2 - 0.05, 0.1, 0.06);
		k.many(2, (i) => k.box(0.03, 1.0, 0.03, '#111827', side(i) * W / 2, 0, 0.06));
		k.box(0.04, 0.04, 0.06, '#111827', 0, 0.95, 0.03, { fine: true });
	}
};

// ---------------------------------------------------------------- build, cache, state

/** an unknown key: a taped carton, so a bad RoomView never throws */
const crate: Recipe = ({ k, W, D, H }) => {
	const w = Math.max(0.3, W - 0.06), d = Math.max(0.3, D - 0.06), h = Math.max(0.2, Math.min(H, 0.6));
	k.box(w, h, d, '#c8a27a', 0, 0, 0);
	k.box(w + 0.004, 0.012, 0.06, '#d6c08a', 0, h - 0.006, 0);
	k.box(0.06, h + 0.004, d + 0.004, '#d6c08a', 0, 0, 0);
	k.box(0.12, 0.08, 0.004, '#f8fafc', w / 4, h / 2, d / 2 + 0.002);
	k.box(0.1, 0.02, 0.004, '#dc2626', w / 4, h / 2 + 0.02, d / 2 + 0.004);
};

interface Tpl { proto: THREE_NS.Group; refs: number; dead: boolean }
const LRU_MAX = 120;
const lru = new Map<string, Tpl>();
const owner = new WeakMap<Obj, Tpl>();
function freeTpl(t: Tpl) {
	t.proto.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) m.geometry.dispose(); });
}
function template(ck: string, make: () => THREE_NS.Group): Tpl {
	const hit = lru.get(ck);
	if (hit) { lru.delete(ck); lru.set(ck, hit); return hit; }
	const t: Tpl = { proto: make(), refs: 0, dead: false };
	lru.set(ck, t);
	while (lru.size > LRU_MAX) {
		const first = lru.entries().next().value!;
		lru.delete(first[0]);
		first[1].dead = true;
		if (!first[1].refs) freeTpl(first[1]);
	}
	return t;
}
/** drops every cached template that nothing on screen still uses */
export function clearPieceCache() {
	for (const [k, t] of lru) { t.dead = true; if (!t.refs) freeTpl(t); lru.delete(k); }
}
/** frees the piece textures (atlas, clock, degrees); call when the last room view goes away */
export function disposePieceTextures(THREE: Three) {
	const a = atlases.get(THREE);
	if (a) { a.tex.dispose(); liveAtlases.delete(a); }
	atlases.delete(THREE);
}
/** call when a piece leaves the scene: its geometry is freed once evicted and unused */
export function releasePiece(obj: Obj) {
	const t = owner.get(obj);
	if (!t) return;
	owner.delete(obj);
	t.refs--;
	if (t.dead && t.refs <= 0) freeTpl(t);
}
export const pieceCacheSize = () => lru.size;

function makeTemplate(THREE: Three, recipe: Recipe, r: Omit<RC, 'k' | 'three'>, lod: PieceLod) {
	const root = new THREE.Group();
	const kit = new KitImpl(THREE, root, lod === 'low', atlasOf(THREE));
	recipe({ ...r, k: kit, three: THREE });
	const out = bake(THREE, root, { castShadow: true });
	mergeKept(THREE, out);
	out.userData.prims = kit.prims;
	out.userData.parts = kit.parts;
	return out;
}
function instantiate(THREE: Three, tpl: Tpl, data: Record<string, unknown>, opts: PieceOpts) {
	const obj = tpl.proto.clone();
	tpl.refs++;
	owner.set(obj, tpl);
	Object.assign(obj.userData, data);
	obj.userData.powered = opts.powered !== false;
	obj.userData.ghost = !!opts.ghost;
	if (opts.powered === false || opts.ghost) refresh(THREE, obj);
	for (const c of obj.children) if (c.userData.anim === 'puff') c.visible = false;
	return obj;
}

/** footprint (metres), height and layer of an item, as buildPiece lays it out */
export function pieceDims(key: string, ctx: PieceCtx = {}) {
	const it: HomeItem | undefined = itemOf(key);
	const layer = it ? layerOf(it) : 'floor';
	const fp = it?.fp ?? [1, 1];
	let W = fp[0] * CELL, D = fp[1] * CELL;
	if (layer === 'window') { W = ctx.span ?? 1.5; D = 0; }
	else if (layer === 'utility') { W = 0.3; D = 0; }
	return { W, D, H: it?.h ?? 0.5, layer, fp };
}

/**
 * Builds a placed copy of a catalog item: a Group centred on its footprint (y = 0 floor, front +z)
 * with userData { key, fp, h, layer }. Geometry is shared with every other copy of the same
 * key | tint | lod. Call releasePiece(obj) when it leaves the scene.
 */
export function buildPiece(THREE: Three, key: string, opts: PieceOpts = {}): THREE_NS.Group {
	const it = itemOf(key);
	const lod = opts.lod ?? 'high', ctx = opts.ctx ?? {};
	const tints = it?.tints;
	const ti = tints?.length ? Math.max(0, Math.min(tints.length - 1, Math.trunc(opts.tint ?? 0) || 0)) : 0;
	const T = tints?.length ? tints[ti] : null;
	const { W, D, H, layer, fp } = pieceDims(key, ctx);
	const seed = key === 'bookshelf' ? Math.abs(Math.trunc(ctx.id ?? 0)) % 3 : 0;
	let extra = '';
	if (layer === 'window') extra = `${W.toFixed(2)}|${(ctx.sill ?? 0.9).toFixed(2)}|${(ctx.top ?? 2.1).toFixed(2)}`;
	else if (key === 'bookshelf') extra = String(seed);
	else if (key === 'gradPhoto' && ctx.degree) extra = ctx.degree;
	else if (key === 'net') extra = (ctx.drop ?? 0.8).toFixed(2);
	const ck = `${key}|${ti}|${lod}|${RB ? 'r' : 'b'}|${extra}`;
	const recipe = Object.hasOwn(PIECES, key) ? PIECES[key] : crate;
	const tpl = template(ck, () => makeTemplate(THREE, recipe, { key, W, D, H, T, ctx, seed }, lod));
	return instantiate(THREE, tpl, { key, fp: [fp[0], fp[1]], h: H, layer, tint: ti, ck }, opts);
}

/** fixed-prop keys in room.ts that reuse a recipe under another name */
const FIXED_ALIAS: Record<string, string> = {
	hostFoam: 'foam66', hostTvStool: 'tvSmall', hostSofa: 'sofa', roommateBed: 'bed', roommateDesk: 'desk', roommateSuitcase: 'suitcase',
	kitchenIsland: 'island', meterOld: 'meterBox', baseboardHeater: 'baseboard',
	landlordFan: 'fanCeiling', roommateFlag: 'flag', neighbourSlippers: 'slippers'
};
/** a landlord or host prop from ROOM_SHAPES[shape].fixed, laid out on its unrotated `fp` cells (the caller turns it) */
export function buildFixed(THREE: Three, key: string, fp: readonly [number, number], opts: PieceOpts = {}): THREE_NS.Group {
	const lod = opts.lod ?? 'high';
	const k2 = Object.hasOwn(FIXED_ALIAS, key) ? FIXED_ALIAS[key] : key;
	const recipe = Object.hasOwn(FIXED, k2) ? FIXED[k2] : Object.hasOwn(PIECES, k2) ? PIECES[k2] : crate;
	const it = itemOf(k2);
	const W = Math.max(fp[0], 1) * CELL, D = Math.max(fp[1], 1) * CELL, H = FIXED_H[k2] ?? it?.h ?? 0.8;
	const T = it?.tints?.length ? it.tints[0] : null;
	const ck = `fixed|${k2}|${fp[0]}x${fp[1]}|${lod}|${RB ? 'r' : 'b'}`;
	const tpl = template(ck, () => makeTemplate(THREE, recipe, { key: k2, W, D, H, T, ctx: opts.ctx ?? {}, seed: 1 }, lod));
	return instantiate(THREE, tpl, { key, fp: [fp[0], fp[1]], h: H, layer: 'floor', fixed: true, ck }, opts);
}
/**
 * Wall parts of kitchen fixed props (update 3): the shelf over the self-con table, the abroad wall cupboards and hood.
 * Built on the same footprint as the prop (back at -D/2 against its wall) but as a separate object, so room3d shows it with
 * that wall like any wall item: on a wall cut away for the camera it would float.
 */
export const FIXED_WALL: Record<string, Recipe> = {
	kitchenette: ({ k, W, D }) => {
		const tw = 0.86, tx = -W / 2 + tw / 2 + 0.03, zb = -D / 2 + 0.16, y = 1.32;
		k.box(tw, 0.03, 0.2, P.woodM, tx, y, zb);
		k.many(2, (i) => k.box(0.03, 0.14, 0.16, P.woodD, tx + side(i) * (tw / 2 - 0.08), y - 0.14, zb - 0.02));
		k.cyl(0.11, 0.1, 0.12, '#9ca3af', tx - 0.26, y + 0.03, zb, { seg: 12 });
		k.cyl(0.085, 0.075, 0.1, '#1f2937', tx - 0.04, y + 0.03, zb, { seg: 12 });
		k.many(3, (i) => k.cyl(0.032, 0.028, 0.08, ['#f8fafc', '#2563eb', '#16a34a'][i], tx + 0.12 + i * 0.075, y + 0.03, zb, { seg: 8 }));
		k.cyl(0.042, 0.042, 0.12, '#15803d', tx + 0.36, y + 0.03, zb, { seg: 10, fine: true });
	},
	fittedKitchen: (r) => fittedWall(r),
	counter: (r) => fittedWall(r),
	counterHob: (r) => fittedWall(r)
};
/** a kitchen prop's wall part (FIXED_WALL), laid out like buildFixed; null when the key has none */
export function buildFixedWall(THREE: Three, key: string, fp: readonly [number, number], opts: PieceOpts = {}): THREE_NS.Group | null {
	const k2 = Object.hasOwn(FIXED_ALIAS, key) ? FIXED_ALIAS[key] : key;
	if (!Object.hasOwn(FIXED_WALL, k2)) return null;
	const lod = opts.lod ?? 'high';
	const W = Math.max(fp[0], 1) * CELL, D = Math.max(fp[1], 1) * CELL;
	const ck = `fixedw|${k2}|${fp[0]}x${fp[1]}|${lod}|${RB ? 'r' : 'b'}`;
	const tpl = template(ck, () => makeTemplate(THREE, FIXED_WALL[k2], { key: k2, W, D, H: 2, T: null, ctx: opts.ctx ?? {}, seed: 1 }, lod));
	return instantiate(THREE, tpl, { key, fp: [fp[0], fp[1]], h: 2, layer: 'wall', fixed: true, ck }, opts);
}
/** the top of a kitchen prop's wall part (metres), for showing it with its wall */
export const FIXED_WALL_TOP = 2.05;

/**
 * Where the cooking sequence's pot sits on a cooker, in the piece's own frame (centred on its unrotated footprint W × D,
 * front +z, y up): the front-left burner, the ring, the hob. `pot: false` (the air fryer) shows only the steam;
 * `electric`: a hob ring glows under the pot instead of flames (the fitted kitchens abroad).
 */
export function hobOf(key: string, W: number, D: number): { at: [number, number, number]; pot: boolean; electric?: true } | null {
	switch (key) {
		case 'keroStove': return { at: [0, KERO_STAND + 0.285, 0], pot: true };
		case 'hostStove': return { at: [0, KERO_STAND + 0.285, 0], pot: true };
		case 'sharedKitchen': { const bd = Math.min(0.44, D - 0.04); return { at: [SHARED.xs[1], SHARED.top + 0.28 * SHARED.s + 0.003, -D / 2 + bd / 2 + 0.02], pot: true }; }
		case 'gasCooker': return { at: [-W / 2 + 0.31 - 0.14, 0.87, 0.1], pot: true };
		case 'kitchenCounter': { const L = ngCounterLayout(W); return { at: [L.cx - 0.14, 0.89, 0.08], pot: true }; }
		case 'fittedKitchen': case 'counter': case 'counterHob': { const L = fittedLayout(W, D); return { at: [L.hx - 0.13, L.top + 0.01, L.z0 + 0.11], pot: true, electric: true }; }
		case 'island': case 'kitchenIsland': return { at: [-W / 4, 0.9, 0], pot: true, electric: true };
		case 'airFryer': return { at: [0, 0.32, 0], pot: false };
		default: return null;
	}
}
/** opens a piece's door (the fridges' anim('door') part) by k, 0 shut to 1 open (about 100°) */
export function setDoor(obj: Obj, k: number) {
	for (const c of obj.children) if (c.userData.anim === 'door') c.rotation.y = Math.max(0, Math.min(1, k)) * 1.75;
}

/** any recipe (door and window props, shell details), cached under `ck` like a piece */
export function buildRecipe(THREE: Three, ck: string, recipe: Recipe, dims: { W: number; D: number; H: number; T?: Col | null; ctx?: PieceCtx }, opts: PieceOpts = {}): THREE_NS.Group {
	const lod = opts.lod ?? 'high';
	const tpl = template(`rcp|${ck}|${lod}|${RB ? 'r' : 'b'}`, () => makeTemplate(THREE, recipe, { key: ck, W: dims.W, D: dims.D, H: dims.H, T: dims.T ?? null, ctx: dims.ctx ?? {}, seed: 0 }, lod));
	return instantiate(THREE, tpl, { key: ck }, opts);
}

// ---------------------------------------------------------------- power, ghosts, animation

const baseMat = new WeakMap<THREE_NS.Mesh, THREE_NS.Material | THREE_NS.Material[]>();
/** re-derives every material of a placed piece from its powered and ghost flags */
function refresh(THREE: Three, obj: Obj) {
	const on = obj.userData.powered !== false, ghost = !!obj.userData.ghost;
	const am = animMatsOf(THREE);
	obj.traverse((o) => {
		const m = o as THREE_NS.Mesh;
		if (!m.isMesh) return;
		if (!baseMat.has(m)) baseMat.set(m, m.material);
		let mat = baseMat.get(m) as THREE_NS.Material;
		if (m.parent?.userData.anim === 'screen' && m.userData.kind === 'e') mat = on ? am.screen : am.screenOff;
		else if (m.userData.kind === 'e') mat = kindMat(THREE, 'e', on);
		else if (m.name === 'led') mat = basicMat(THREE, on ? ((m.userData.c as string | undefined) ?? '#22c55e') : '#ef4444');
		m.material = ghost ? ghostMat(THREE, mat) : mat;
		if (ghost) m.castShadow = false;
	});
}
/** bulbs, LEDs and screens on or off (a meter LED turns red when off). Self-powered items stay on: pass true. */
export function setPowered(THREE: Three, obj: Obj, on: boolean) {
	if ((obj.userData.powered !== false) === on) return;
	obj.userData.powered = on;
	refresh(THREE, obj);
}
export function setGhost(THREE: Three, obj: Obj, ghost: boolean) {
	if (!!obj.userData.ghost === ghost) return;
	obj.userData.ghost = ghost;
	refresh(THREE, obj);
}
/** shows the generator's exhaust puff (it is running) */
export function setRunning(obj: Obj, on: boolean) {
	obj.userData.running = on;
	for (const c of obj.children) if (c.userData.anim === 'puff') c.visible = on;
}
/** advances a piece's own animation: fan blades spin while powered, the puff drifts up */
export function tickPiece(obj: Obj, t: number) {
	const on = obj.userData.powered !== false;
	for (const c of obj.children) {
		const a = c.userData.anim;
		if (a === 'spin' && on) {
			if (c.userData.axis === 'y') c.rotation.y = -t * 7; else c.rotation.z = -t * 11;
		} else if (a === 'puff' && c.visible) {
			const u = (t * 0.7) % 1;
			if (c.userData.y0 === undefined) c.userData.y0 = c.position.y;
			c.position.y = (c.userData.y0 as number) + u * 0.3;
			c.scale.setScalar(0.6 + u * 0.9);
		}
	}
}
/**
 * The TV screens colour-cycle (one shared material). WORK-SPEC §2.8: no flashing anywhere, so the colour changes at most
 * once a second (it changed 6 times a second before), and never under reduced motion (the first colour stays).
 */
let calmScreens: MediaQueryList | null | undefined;
export function tickScreens(THREE: Three, t: number) {
	if (calmScreens === undefined) calmScreens = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
	const i = calmScreens?.matches ? 0 : Math.floor(t) % SCREEN_CYCLE.length;
	const mat = animMatsOf(THREE).screen;
	if (mat.userData.cycle !== i) {
		mat.userData.cycle = i;
		mat.color.set(SCREEN_CYCLE[i]);
	}
}
/** true when the piece is only merged meshes (no anim, fabric or atlas parts), so copies can be instanced */
export function instanceable(obj: Obj) {
	return obj.children.every((c) => (c as THREE_NS.Mesh).isMesh && !!c.userData.kind);
}
/** triangles and draw calls of a built piece or scene (instanced meshes count every instance) */
export function sceneStats(root: Obj) {
	let tris = 0, calls = 0;
	root.traverseVisible((o) => {
		const m = o as THREE_NS.Mesh;
		if (!m.isMesh || o.layers.mask === 2) return;
		const g = m.geometry;
		const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
		const inst = (m as unknown as THREE_NS.InstancedMesh).isInstancedMesh ? (m as unknown as THREE_NS.InstancedMesh).count : 1;
		tris += n * inst;
		calls++;
	});
	return { tris: Math.round(tris), calls };
}
