/**
 * 2D canvas primitives for share pictures (BLUEPRINT-GAPS §3.C, §3.D). Plain CanvasRenderingContext2D
 * only: no Three.js, no images from the network, no new fonts (the brand face is the one app.html
 * already loads; the "official" look uses system serif and mono stacks).
 *
 * Shared by the card kit (cards.ts) and, later, the room picture (game/roomshot.ts): `roundRect`,
 * `fit` and `FONT` keep the signatures roomshot uses today, so its local copies can become imports.
 *
 * Everything that looks hand-made (stamp ink, a thumbprint, a torn stub) takes a seeded random
 * source, so the same letter always prints the same picture.
 */

export type G = CanvasRenderingContext2D;

/** the brand face, loaded by app.html */
export const FONT = "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
/** the letter body: system serif, nothing downloaded */
export const SERIF = "Georgia, 'Times New Roman', Times, serif";
/** reference numbers and boarding-pass fields */
export const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, 'Courier New', monospace";

/** `${weight} ${size}px ${family}` and sets it */
export function font(g: G, weight: number | string, size: number, family = FONT) {
	g.font = `${weight} ${size}px ${family}`;
}

export function canvas(w: number, h: number): { c: HTMLCanvasElement; g: G } {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	const g = c.getContext('2d')!;
	g.textBaseline = 'alphabetic';
	return { c, g };
}

/** a seeded random source in [0, 1) (mulberry32), seeded from any string */
export function seeded(seed: string | number): () => number {
	let a = typeof seed === 'number' ? seed >>> 0 : 0;
	if (typeof seed === 'string') {
		a = 2166136261;
		for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
		a >>>= 0;
	}
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function roundRect(g: G, x: number, y: number, w: number, h: number, r: number) {
	const rr = Math.max(0, Math.min(r, w / 2, h / 2));
	g.beginPath();
	g.moveTo(x + rr, y);
	g.arcTo(x + w, y, x + w, y + h, rr);
	g.arcTo(x + w, y + h, x, y + h, rr);
	g.arcTo(x, y + h, x, y, rr);
	g.arcTo(x, y, x + w, y, rr);
	g.closePath();
}

/** shrinks the font until the one-line text fits in `max` px; sets g.font and returns the size */
export function fit(g: G, text: string, weight: number | string, size: number, max: number, family = FONT, min = 18) {
	let s = size;
	font(g, weight, s, family);
	while (s > min && g.measureText(text).width > max) {
		s -= 2;
		font(g, weight, s, family);
	}
	return s;
}

/** cuts one line to `max` px with an ellipsis (uses the current g.font) */
export function clip(g: G, text: string, max: number): string {
	if (g.measureText(text).width <= max) return text;
	let lo = 0, hi = text.length;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (g.measureText(text.slice(0, mid).trimEnd() + '…').width <= max) lo = mid;
		else hi = mid - 1;
	}
	return text.slice(0, lo).trimEnd() + '…';
}

/** always ends the line in "…", shortening it until it fits `max` px */
export function ellipsize(g: G, text: string, max: number): string {
	let t = text.trimEnd().replace(/[\s,.;:–-]+$/, '');
	while (t && g.measureText(t + '…').width > max) t = t.slice(0, -1).trimEnd();
	return t + '…';
}

/**
 * Word-wraps `text` to `max` px with the current g.font. At most `maxLines` lines: the last one
 * ends in "…" when text is left over. Explicit "\n" starts a new line.
 */
export function wrap(g: G, text: string, max: number, maxLines = Infinity): string[] {
	const all: string[] = [];
	for (const para of text.split('\n')) {
		const words = para.split(/\s+/).filter(Boolean);
		let line = '';
		for (let w of words) {
			// a single word longer than the line (a handle, a URL) is cut, not overflowed
			if (g.measureText(w).width > max) w = clip(g, w, max);
			const next = line ? `${line} ${w}` : w;
			if (!line || g.measureText(next).width <= max) line = next;
			else {
				all.push(line);
				line = w;
			}
		}
		all.push(line);
	}
	if (all.length <= maxLines) return all;
	const out = all.slice(0, maxLines);
	out[maxLines - 1] = ellipsize(g, out[maxLines - 1], max);
	return out;
}

export interface FitWrap {
	lines: string[];
	size: number;
	lineH: number;
	height: number;
}
/**
 * Wraps `text` into at most `maxLines` lines of `max` px, shrinking from `size` down to `min`
 * until it fits without an ellipsis (and, when given, until it is no taller than `maxH`). At the
 * minimum size the last line is cut with "…". Sets g.font to the chosen size.
 */
export function fitWrap(g: G, text: string, o: { weight?: number | string; size: number; min?: number; family?: string; max: number; maxLines: number; maxH?: number; lead?: number }): FitWrap {
	const lead = o.lead ?? 1.28;
	const min = o.min ?? 18;
	for (let s = o.size; ; s -= 2) {
		font(g, o.weight ?? 400, s, o.family ?? FONT);
		const all = wrap(g, text, o.max);
		const lineH = Math.round(s * lead);
		const lines = Math.min(all.length, o.maxLines);
		const fits = all.length <= o.maxLines && (!o.maxH || lines * lineH <= o.maxH);
		if (fits || s - 2 < min) {
			const cap = o.maxH ? Math.max(1, Math.min(o.maxLines, Math.floor(o.maxH / lineH))) : o.maxLines;
			const ls = fits ? all : wrap(g, text, o.max, cap);
			return { lines: ls, size: s, lineH, height: ls.length * lineH };
		}
	}
}

/** draws wrapped lines from the top-left (baseline = y + size) and returns the y under the block */
export function drawLines(g: G, lines: string[], x: number, y: number, lineH: number, size: number): number {
	lines.forEach((l, i) => fillK(g, l, x, y + size + i * lineH));
	return y + lines.length * lineH;
}

/** straight quotes to curly ones: 'study' → ‘study’, friend's → friend’s, "not available" → “not available” */
export const smart = (s: string) =>
	s.replace(/(^|[\s([{“‘—–-])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s([{“—–-])'/g, '$1‘').replace(/'/g, '’');

/**
 * fillText for the brand face, with two fixes canvas cannot ask the font for:
 * - at 36 px and up, a full stop, comma, semicolon or colon that ends a word is pulled 0.12em left
 *   (Plus Jakarta Sans gives them a wide left side bearing: "London ." looks detached);
 * - a digit followed by "x" is drawn as two runs, because the face's contextual alternates turn
 *   "12x" into "12×" (a handle like @ade_12xo). Shaping never crosses separate fillText calls.
 * Honours left, center and right align. Other faces go straight to fillText.
 */
export function fillK(g: G, text: string, x: number, y: number) {
	if (!g.font.includes('Jakarta')) return g.fillText(text, x, y);
	const m = /(\d+(?:\.\d+)?)px/.exec(g.font);
	const size = m ? Number(m[1]) : 0;
	// \u0001: a plain break; \u0002: a break that pulls the next run left
	let t = text.replace(/(\d)(?=[xX])/g, '$1\u0001');
	if (size >= 36) t = t.replace(/([.,;:])(?=\s|$|[”’")])/g, '\u0002$1');
	if (t === text) return g.fillText(text, x, y);
	const bits = t.split(/([\u0001\u0002])/);
	const k = size * 0.12;
	const runs: { s: string; pull: boolean; w: number }[] = [];
	for (let i = 0; i < bits.length; i += 2) if (bits[i]) runs.push({ s: bits[i], pull: bits[i - 1] === '\u0002', w: g.measureText(bits[i]).width });
	const total = runs.reduce((a, r) => a + r.w - (r.pull ? k : 0), 0);
	const align = g.textAlign;
	let cx = align === 'center' ? x - total / 2 : align === 'right' || align === 'end' ? x - total : x;
	g.textAlign = 'left';
	for (const r of runs) {
		if (r.pull) cx -= k;
		g.fillText(r.s, cx, y);
		cx += r.w;
	}
	g.textAlign = align;
}

/** text with letter spacing (canvas letterSpacing where supported, else per-glyph) */
export function spaced(g: G, text: string, x: number, y: number, spacing: number, align: 'left' | 'center' | 'right' = 'left') {
	const widths = [...text].map((ch) => g.measureText(ch).width);
	const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, widths.length - 1);
	let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
	const prev = g.textAlign;
	g.textAlign = 'left';
	[...text].forEach((ch, i) => {
		g.fillText(ch, cx, y);
		cx += widths[i] + spacing;
	});
	g.textAlign = prev;
	return total;
}

/**
 * A gradient painted as flat steps (`n` bands) instead of a smooth canvas gradient. Browsers dither
 * smooth gradients, and that noise makes a 1080×1920 PNG two or three times bigger; 64 flat steps
 * look the same on a phone and compress to almost nothing.
 */
export function stepGradient(g: G, x: number, y: number, w: number, h: number, from: string, to: string, n = 64) {
	const a = hex(from), b = hex(to);
	const bh = h / n;
	for (let i = 0; i < n; i++) {
		const t = n === 1 ? 0 : i / (n - 1);
		g.fillStyle = `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;
		g.fillRect(x, Math.floor(y + i * bh), w, Math.ceil(bh) + 1);
	}
}
/** a soft round glow as a few flat discs */
export function stepGlow(g: G, cx: number, cy: number, r: number, color: string, alpha = 0.12, n = 8) {
	g.save();
	g.fillStyle = color;
	for (let i = 0; i < n; i++) {
		g.globalAlpha = alpha / n;
		g.beginPath();
		g.arc(cx, cy, r * (1 - i / n), 0, Math.PI * 2);
		g.fill();
	}
	g.restore();
}
function hex(c: string): [number, number, number] {
	const h = c.replace('#', '');
	const v = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
	return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

/** faint banknote lines: ~`n` interfering sine waves across the box */
export function guilloche(g: G, x: number, y: number, w: number, h: number, color: string, alpha = 0.04, n = 40) {
	g.save();
	g.beginPath();
	g.rect(x, y, w, h);
	g.clip();
	g.globalAlpha = alpha;
	g.strokeStyle = color;
	g.lineWidth = 1.6;
	const step = 8;
	for (let i = 0; i < n; i++) {
		const base = y + (h * (i + 0.5)) / n;
		const a1 = 18 + (i % 5) * 4, a2 = 9 + (i % 3) * 3;
		const f1 = 0.011 + (i % 4) * 0.0012, f2 = 0.027;
		g.beginPath();
		for (let px = x - step; px <= x + w + step; px += step) {
			const py = base + a1 * Math.sin(px * f1 + i * 0.6) + a2 * Math.sin(px * f2 - i * 1.3);
			if (px === x - step) g.moveTo(px, py);
			else g.lineTo(px, py);
		}
		g.stroke();
	}
	g.restore();
}

/** a guilloche rosette (overlapping rotated ellipses), drawn behind seals and stamps */
export function rosette(g: G, cx: number, cy: number, r: number, color: string, alpha = 0.06, petals = 24) {
	g.save();
	g.globalAlpha = alpha;
	g.strokeStyle = color;
	g.lineWidth = 1.4;
	for (let i = 0; i < petals; i++) {
		g.beginPath();
		g.ellipse(cx, cy, r, r * 0.38, (i * Math.PI) / petals, 0, Math.PI * 2);
		g.stroke();
	}
	g.restore();
}

/** a diagonal repeated watermark across the box */
export function watermark(g: G, text: string, x: number, y: number, w: number, h: number, color: string, alpha = 0.06, size = 30, angle = -Math.PI / 7) {
	g.save();
	g.beginPath();
	g.rect(x, y, w, h);
	g.clip();
	g.globalAlpha = alpha;
	g.fillStyle = color;
	font(g, 700, size, FONT);
	g.textAlign = 'left';
	g.translate(x + w / 2, y + h / 2);
	g.rotate(angle);
	const unit = `${text}    ·    `;
	const uw = g.measureText(unit).width;
	const diag = Math.hypot(w, h);
	const rowH = size * 4.4;
	for (let ry = -diag / 2, row = 0; ry < diag / 2; ry += rowH, row++) {
		const off = (row % 2) * (uw / 2);
		for (let rx = -diag / 2 - uw + off; rx < diag / 2; rx += uw) g.fillText(unit, rx, ry);
	}
	g.restore();
}

/** text set on a circle, centred on `mid` (radians, 0 = 3 o'clock, −π/2 = top), reading clockwise */
export function textOnCircle(g: G, text: string, cx: number, cy: number, r: number, mid = -Math.PI / 2, fill = false) {
	const chars = [...text];
	const widths = chars.map((ch) => g.measureText(ch).width);
	const total = widths.reduce((a, b) => a + b, 0);
	// `fill` spreads the text around the whole ring; otherwise it keeps its natural spacing
	const gap = fill ? (Math.PI * 2 * r - total) / chars.length : 0;
	const span = (total + gap * chars.length) / r;
	let a = fill ? mid : mid - span / 2;
	g.save();
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	chars.forEach((ch, i) => {
		const da = (widths[i] + gap) / r;
		const at = a + da / 2;
		g.save();
		g.translate(cx + r * Math.cos(at), cy + r * Math.sin(at));
		g.rotate(at + Math.PI / 2);
		g.fillText(ch, 0, 0);
		g.restore();
		a += da;
	});
	g.restore();
}

/** a five-pointed star */
export function star(g: G, cx: number, cy: number, r: number, fillStyle: string) {
	g.beginPath();
	for (let i = 0; i < 10; i++) {
		const rr = i % 2 ? r * 0.42 : r;
		const a = -Math.PI / 2 + (i * Math.PI) / 5;
		const px = cx + rr * Math.cos(a), py = cy + rr * Math.sin(a);
		if (i) g.lineTo(px, py);
		else g.moveTo(px, py);
	}
	g.closePath();
	g.fillStyle = fillStyle;
	g.fill();
}

/** a folded paper plane flying up and to the right, centred on (cx, cy), about `s` px wide */
export function paperPlane(g: G, cx: number, cy: number, s: number, color: string) {
	const P = (x: number, y: number): [number, number] => [cx + x * s, cy + y * s];
	g.save();
	g.lineJoin = 'round';
	// far wing
	g.beginPath();
	g.moveTo(...P(0.5, -0.36));
	g.lineTo(...P(-0.5, 0.02));
	g.lineTo(...P(-0.06, 0.12));
	g.closePath();
	g.fillStyle = color;
	g.fill();
	// near wing, lighter
	g.beginPath();
	g.moveTo(...P(0.5, -0.36));
	g.lineTo(...P(-0.06, 0.12));
	g.lineTo(...P(0.06, 0.44));
	g.closePath();
	g.globalAlpha = 0.62;
	g.fill();
	// keel
	g.globalAlpha = 1;
	g.beginPath();
	g.moveTo(...P(0.5, -0.36));
	g.lineTo(...P(-0.06, 0.12));
	g.lineTo(...P(-0.04, 0.26));
	g.closePath();
	g.globalAlpha = 0.85;
	g.fill();
	g.restore();
}

/**
 * The fictional seal: two concentric rings, `text` set around the band between them, and in the
 * middle a paper plane under three stars. No crest, no animal, no leaf, no real coat of arms.
 */
export function seal(g: G, cx: number, cy: number, r: number, color: string, text = 'EMBASSY OF YOUR DREAMS • CONSULAR SECTION • ') {
	g.save();
	g.strokeStyle = color;
	g.fillStyle = color;
	g.lineWidth = Math.max(2, r * 0.045);
	g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
	g.lineWidth = Math.max(1, r * 0.02);
	g.beginPath(); g.arc(cx, cy, r * 0.93, 0, Math.PI * 2); g.stroke();
	g.lineWidth = Math.max(1.5, r * 0.03);
	g.beginPath(); g.arc(cx, cy, r * 0.66, 0, Math.PI * 2); g.stroke();
	// beaded inner ring
	for (let i = 0; i < 36; i++) {
		const a = (i / 36) * Math.PI * 2;
		g.beginPath();
		g.arc(cx + r * 0.6 * Math.cos(a), cy + r * 0.6 * Math.sin(a), Math.max(1, r * 0.018), 0, Math.PI * 2);
		g.fill();
	}
	font(g, 800, Math.max(8, Math.round(r * 0.15)), FONT);
	textOnCircle(g, text, cx, cy, r * 0.795, -Math.PI / 2, true);
	paperPlane(g, cx + r * 0.02, cy + r * 0.12, r * 0.62, color);
	for (let i = -1; i <= 1; i++) star(g, cx + i * r * 0.2, cy - r * 0.3 + Math.abs(i) * r * 0.06, r * 0.085, color);
	g.restore();
}

/** a closed outline whose points wobble by ±`j` px: the edge of a rubber stamp */
function roughRect(g: G, x: number, y: number, w: number, h: number, j: number, rnd: () => number) {
	const pts: [number, number][] = [];
	const step = 14;
	for (let px = x; px < x + w; px += step) pts.push([px, y]);
	for (let py = y; py < y + h; py += step) pts.push([x + w, py]);
	for (let px = x + w; px > x; px -= step) pts.push([px, y + h]);
	for (let py = y + h; py > y; py -= step) pts.push([x, py]);
	g.beginPath();
	pts.forEach(([px, py], i) => {
		const qx = px + (rnd() * 2 - 1) * j, qy = py + (rnd() * 2 - 1) * j;
		if (i) g.lineTo(qx, qy);
		else g.moveTo(qx, qy);
	});
	g.closePath();
}
function roughCircle(g: G, cx: number, cy: number, r: number, j: number, rnd: () => number) {
	const n = Math.max(24, Math.round(r / 4));
	g.beginPath();
	for (let i = 0; i <= n; i++) {
		const a = (i / n) * Math.PI * 2;
		const rr = r + (rnd() * 2 - 1) * j;
		if (i) g.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
		else g.moveTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
	}
	g.closePath();
}

/**
 * Real rubber-stamp ink on the layer just drawn (w × h): one side pressed lighter, a mottled
 * middle, a few long gaps where the rubber missed the paper, dry speckle and small holes, and a
 * few stray dots of ink outside the border.
 */
function wearInk(g: G, w: number, h: number, rnd: () => number, amount = 0.5, ink?: string) {
	g.save();
	g.globalCompositeOperation = 'destination-out';
	// uneven pressure: one end of the stamp printed lighter
	const left = rnd() < 0.5;
	const gr = g.createLinearGradient(left ? 0 : w, 0, left ? w * 0.6 : w * 0.4, h * 0.5);
	gr.addColorStop(0, 'rgba(0,0,0,0.42)');
	gr.addColorStop(1, 'rgba(0,0,0,0)');
	g.fillStyle = gr;
	g.fillRect(0, 0, w, h);
	g.fillStyle = '#000';
	// mottling: big soft blotches of thinner ink
	for (let i = 0; i < 7; i++) {
		g.globalAlpha = 0.08 + rnd() * 0.14;
		g.beginPath();
		g.ellipse(rnd() * w, rnd() * h, w * (0.06 + rnd() * 0.12), h * (0.12 + rnd() * 0.2), rnd() * Math.PI, 0, Math.PI * 2);
		g.fill();
	}
	// gaps: long thin streaks along the stamp where the rubber did not touch
	const streaks = 3 + Math.floor(rnd() * 4);
	for (let i = 0; i < streaks; i++) {
		g.globalAlpha = 0.55 + rnd() * 0.4;
		g.beginPath();
		g.ellipse(rnd() * w, rnd() * h, w * (0.06 + rnd() * 0.16), 0.8 + rnd() * 2.4, (rnd() - 0.5) * 0.1, 0, Math.PI * 2);
		g.fill();
	}
	// holes
	const n = Math.round(((w * h) / 900) * amount);
	for (let i = 0; i < n; i++) {
		g.globalAlpha = 0.25 + rnd() * 0.6;
		g.beginPath();
		g.ellipse(rnd() * w, rnd() * h, 0.6 + rnd() * 2.6, 0.4 + rnd() * 1.6, rnd() * Math.PI, 0, Math.PI * 2);
		g.fill();
	}
	// dry speckle
	const s = Math.round(((w * h) / 140) * amount);
	for (let i = 0; i < s; i++) {
		g.globalAlpha = 0.5 + rnd() * 0.5;
		const d = 0.8 + rnd() * 1.6;
		g.fillRect(rnd() * w, rnd() * h, d, d);
	}
	g.restore();
	if (!ink) return;
	// stray dots of ink that landed outside the border
	g.save();
	g.fillStyle = ink;
	for (let i = 0; i < 16; i++) {
		g.globalAlpha = 0.4 + rnd() * 0.5;
		const edge = rnd() < 0.5;
		const px = edge ? (rnd() < 0.5 ? 4 + rnd() * 16 : w - 4 - rnd() * 16) : rnd() * w;
		const py = edge ? rnd() * h : rnd() < 0.5 ? 4 + rnd() * 16 : h - 4 - rnd() * 16;
		g.beginPath();
		g.arc(px, py, 0.8 + rnd() * 1.8, 0, Math.PI * 2);
		g.fill();
	}
	g.restore();
}

/** a drawn layer (a stamp) to composite onto a card: its centre, rotation and ink box in card pixels */
export interface Layer {
	c: HTMLCanvasElement;
	cx: number;
	cy: number;
	angle: number;
	alpha: number;
	/** the inked box, without the layer's padding */
	w: number;
	h: number;
}
/** prints a layer like ink, not paint: the letter under it shows through */
export function place(g: G, s: Layer) {
	g.save();
	g.globalAlpha = s.alpha;
	g.globalCompositeOperation = 'multiply';
	g.translate(s.cx, s.cy);
	g.rotate(s.angle);
	g.drawImage(s.c, -s.c.width / 2, -s.c.height / 2);
	g.restore();
}
/** moves a layer so its rotated ink box stays `pad` px inside `box` */
export function keepInside(s: Layer, box: { x: number; y: number; w: number; h: number }, pad = 10): Layer {
	const cos = Math.abs(Math.cos(s.angle)), sin = Math.abs(Math.sin(s.angle));
	const hx = (s.w * cos + s.h * sin) / 2 + pad, hy = (s.w * sin + s.h * cos) / 2 + pad;
	const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
	return { ...s, cx: clamp(s.cx, box.x + hx, box.x + box.w - hx), cy: clamp(s.cy, box.y + hy, box.y + box.h - hy) };
}

export interface StampOpts {
	text: string;
	/** small line under the big word (a date, "Lagos Annex") */
	sub?: string;
	/** above the big word */
	top?: string;
	color: string;
	/** centre */
	cx: number;
	cy: number;
	/** box width; the word is fitted inside */
	w: number;
	h?: number;
	/** radians; default −8° */
	angle?: number;
	seed?: string | number;
	/** 0–1, how much of the ink is worn away */
	wear?: number;
	alpha?: number;
}
/**
 * A rubber stamp: rotated, a double border whose stroke wobbles ±1.5 px, the word in heavy caps,
 * and worn ink. Drawn on its own layer so the wear only eats the stamp, never the letter under it.
 */
export function stamp(g: G, o: StampOpts) {
	place(g, stampLayer(o));
}
export function stampLayer(o: StampOpts): Layer {
	const rnd = seeded(o.seed ?? o.text);
	const h = o.h ?? Math.round(o.w * 0.36);
	const pad = 24;
	const layer = canvas(Math.ceil(o.w + pad * 2), Math.ceil(h + pad * 2));
	const l = layer.g;
	const k = Math.max(1, o.w / 420);
	l.strokeStyle = o.color;
	l.fillStyle = o.color;
	l.lineJoin = 'round';
	l.lineWidth = 6 * k;
	roughRect(l, pad, pad, o.w, h, 1.5 * k, rnd);
	l.stroke();
	l.lineWidth = 2.5 * k;
	roughRect(l, pad + 11 * k, pad + 11 * k, o.w - 22 * k, h - 22 * k, 1.5 * k, rnd);
	l.stroke();
	l.textAlign = 'center';
	l.textBaseline = 'middle';
	const inner = o.w - 60 * k;
	const hasTop = !!o.top, hasSub = !!o.sub;
	const bigH = h - 40 * k - (hasTop ? h * 0.18 : 0) - (hasSub ? h * 0.18 : 0);
	const bigSize = Math.min(fit(l, o.text, 900, Math.round(bigH * 0.92), inner, FONT, 16), Math.round(bigH * 0.92));
	font(l, 900, bigSize, FONT);
	const midY = pad + h / 2 + (hasTop ? h * 0.06 : 0) - (hasSub ? h * 0.07 : 0);
	spaced(l, o.text, pad + o.w / 2, midY + bigSize * 0.04, Math.max(2, bigSize * 0.06), 'center');
	if (hasTop) {
		fit(l, o.top!, 800, Math.round(h * 0.13), inner, FONT, 10);
		l.fillText(o.top!, pad + o.w / 2, pad + 30 * k + h * 0.07);
	}
	if (hasSub) {
		fit(l, o.sub!, 700, Math.round(h * 0.12), inner, MONO, 10);
		l.fillText(o.sub!, pad + o.w / 2, pad + h - 30 * k - h * 0.06);
	}
	wearInk(l, layer.c.width, layer.c.height, rnd, o.wear ?? 0.55, o.color);
	return { c: layer.c, cx: o.cx, cy: o.cy, angle: o.angle ?? (-8 * Math.PI) / 180, alpha: o.alpha ?? 0.86, w: o.w, h };
}
export interface RoundStampOpts {
	/** the word in the middle */
	text: string;
	/** set around the ring */
	ring: string;
	color: string;
	cx: number;
	cy: number;
	r: number;
	angle?: number;
	seed?: string | number;
	alpha?: number;
	/** a small line under the word (a date) */
	sub?: string;
}
/** a round rubber stamp: two wobbly rings, words around the band, a word in the middle */
export function roundStamp(g: G, o: RoundStampOpts) {
	place(g, roundStampLayer(o));
}
export function roundStampLayer(o: RoundStampOpts): Layer {
	const rnd = seeded(o.seed ?? o.text + o.ring);
	const pad = 16;
	const S = Math.ceil(o.r * 2 + pad * 2);
	const layer = canvas(S, S);
	const l = layer.g;
	const c = S / 2;
	l.strokeStyle = o.color;
	l.fillStyle = o.color;
	l.lineWidth = Math.max(3, o.r * 0.05);
	roughCircle(l, c, c, o.r, 1.5, rnd);
	l.stroke();
	l.lineWidth = Math.max(1.5, o.r * 0.025);
	roughCircle(l, c, c, o.r * 0.7, 1.5, rnd);
	l.stroke();
	font(l, 800, Math.max(9, Math.round(o.r * 0.17)), FONT);
	textOnCircle(l, o.ring, c, c, o.r * 0.85, -Math.PI / 2, true);
	l.textAlign = 'center';
	l.textBaseline = 'middle';
	fit(l, o.text, 900, Math.round(o.r * 0.42), o.r * 1.2, FONT, 10);
	l.fillText(o.text, c, c - (o.sub ? o.r * 0.08 : 0));
	if (o.sub) {
		// a short sub (a country code) is set big enough to read
		const short = o.sub.length <= 3;
		fit(l, o.sub, short ? 900 : 700, Math.round(o.r * (short ? 0.24 : 0.14)), o.r * 1.1, short ? FONT : MONO, 8);
		l.fillText(o.sub, c, c + o.r * (short ? 0.34 : 0.3));
	}
	wearInk(l, S, S, rnd, 0.5, o.color);
	return { c: layer.c, cx: o.cx, cy: o.cy, angle: o.angle ?? (-12 * Math.PI) / 180, alpha: o.alpha ?? 0.85, w: o.r * 2, h: o.r * 2 };
}

/** an inked thumbprint: a whorl of broken ridges inside an oval */
export function thumbprint(g: G, cx: number, cy: number, rx: number, ry: number, color: string, seed: string | number = 'thumb') {
	const rnd = seeded(seed);
	g.save();
	g.beginPath();
	g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
	g.clip();
	g.strokeStyle = color;
	g.lineCap = 'round';
	g.globalAlpha = 0.78;
	const ridges = Math.round(Math.max(rx, ry) / 5.5);
	const ox = cx + rx * 0.08, oy = cy + ry * 0.12;
	for (let i = 1; i <= ridges + 4; i++) {
		const k = i / ridges;
		g.lineWidth = 2.2 + rnd() * 1.4;
		// each ridge is a few arcs with gaps, so it reads as ink, not as a target
		let a = rnd() * Math.PI * 2;
		const end = a + Math.PI * 2;
		while (a < end) {
			const len = 0.5 + rnd() * 1.6;
			g.beginPath();
			for (let t = a; t < Math.min(end, a + len); t += 0.08) {
				const wob = 1 + 0.035 * Math.sin(t * 5 + i);
				const px = ox + Math.cos(t) * rx * k * wob, py = oy + Math.sin(t) * ry * k * 0.92 * wob - (1 - k) * ry * 0.15;
				if (t === a) g.moveTo(px, py);
				else g.lineTo(px, py);
			}
			g.stroke();
			a += len + 0.08 + rnd() * 0.25;
		}
	}
	g.restore();
	// soft smudge around the edge
	g.save();
	const grad = g.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.7, cx, cy, Math.max(rx, ry) * 1.1);
	grad.addColorStop(0, 'rgba(0,0,0,0)');
	grad.addColorStop(1, color);
	g.globalAlpha = 0.12;
	g.fillStyle = grad;
	g.beginPath();
	g.ellipse(cx, cy, rx * 1.08, ry * 1.08, 0, 0, Math.PI * 2);
	g.fill();
	g.restore();
}

/**
 * Adds a jagged torn line from (x0, y0) to (x1, y1) to the current path (call between moveTo and
 * closePath). Teeth are `step` px apart and stick out up to `amp` px on either side.
 */
export function tornLine(g: G, x0: number, y0: number, x1: number, y1: number, amp: number, step: number, rnd: () => number) {
	const len = Math.hypot(x1 - x0, y1 - y0);
	const n = Math.max(2, Math.round(len / step));
	const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
	for (let i = 0; i <= n; i++) {
		const t = i / n;
		const d = i === 0 || i === n ? 0 : (rnd() * 2 - 1) * amp;
		g.lineTo(x0 + (x1 - x0) * t + nx * d, y0 + (y1 - y0) * t + ny * d);
	}
}

/** a row of perforation holes (a ticket stub) along a vertical line */
export function perforation(g: G, x: number, y0: number, y1: number, color: string, gap = 22, r = 5) {
	g.save();
	g.fillStyle = color;
	for (let y = y0 + gap / 2; y < y1; y += gap) {
		g.beginPath();
		g.arc(x, y, r, 0, Math.PI * 2);
		g.fill();
	}
	g.restore();
}

/** handwriting from the system's own cursive faces (nothing downloaded): an officer's hand and a lawyer's */
export const HANDS = ["'Snell Roundhand', 'Segoe Script', 'Brush Script MT', cursive", "'Bradley Hand', 'Segoe Print', 'Ink Free', 'Lucida Handwriting', cursive"] as const;

/**
 * A signature: `name` written in one of the HANDS, tilted, with a pen flourish under it; without a
 * name, a quick loopy scribble. Both are the same for the same seed.
 */
export function signature(g: G, x: number, y: number, w: number, color: string, seed: string | number = 'sig', name?: string, hand = 0) {
	const rnd = seeded(seed);
	g.save();
	g.strokeStyle = color;
	g.fillStyle = color;
	g.lineWidth = 3;
	g.lineCap = 'round';
	g.lineJoin = 'round';
	if (name) {
		g.translate(x, y);
		g.rotate(((-4 - rnd() * 3) * Math.PI) / 180);
		g.textAlign = 'left';
		g.textBaseline = 'alphabetic';
		const s = fit(g, name, hand ? 700 : 400, Math.round(w * (hand ? 0.22 : 0.27)), w, HANDS[hand], 18);
		g.fillText(name, 0, 0);
		const tw = g.measureText(name).width;
		// the flourish: back under the name from its last letter
		g.lineWidth = Math.max(1.6, s * 0.045);
		g.beginPath();
		g.moveTo(tw + 4, -s * 0.2);
		g.bezierCurveTo(tw + s * 0.5, s * 0.25, tw * 0.6, s * 0.38, -6, s * 0.3 + rnd() * 6);
		g.stroke();
		g.restore();
		return;
	}
	g.beginPath();
	g.moveTo(x, y);
	const loops = 7;
	for (let i = 0; i < loops; i++) {
		const x0 = x + (w * i) / loops, x1 = x + (w * (i + 1)) / loops;
		const up = 14 + rnd() * 26;
		g.bezierCurveTo(x0 + (x1 - x0) * 0.2, y - up, x0 + (x1 - x0) * 1.1, y - up * 0.8, x0 + (x1 - x0) * 0.55, y + 4 + rnd() * 8);
		g.bezierCurveTo(x0 + (x1 - x0) * 0.4, y + 10, x1, y + 4, x1, y - 2);
	}
	g.stroke();
	// the underline flourish
	g.lineWidth = 2;
	g.beginPath();
	g.moveTo(x - 6, y + 18);
	g.bezierCurveTo(x + w * 0.3, y + 30, x + w * 0.7, y + 4, x + w + 10, y + 14);
	g.stroke();
	g.restore();
}

/** waits for webfonts (the brand face) with a cap, so a slow font never blocks a share */
export async function fontsReady(ms = 900): Promise<void> {
	if (typeof document === 'undefined' || !document.fonts) return;
	const wait = (async () => {
		try {
			await document.fonts.ready;
			await Promise.all([
				document.fonts.load(`800 56px ${FONT}`),
				document.fonts.load(`700 32px ${FONT}`),
				document.fonts.load(`600 32px ${FONT}`)
			]);
		} catch {
			/* a font is a nicety */
		}
	})();
	await Promise.race([wait, new Promise((r) => setTimeout(r, ms))]);
}

/** loads an image (a blob: or data: URL, or a same-origin path); rejects after `ms` */
export function loadImage(src: string, ms = 2500): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		const t = setTimeout(() => reject(new Error('image timeout')), ms);
		img.onload = () => {
			clearTimeout(t);
			resolve(img);
		};
		img.onerror = () => {
			clearTimeout(t);
			reject(new Error('image failed'));
		};
		img.src = src;
	});
}

/** draws an image as a circle (cover-fit) with an optional ring */
export function circleImage(g: G, img: CanvasImageSource & { width: number; height: number }, cx: number, cy: number, r: number, bg?: string, ring?: string, ringW = 6) {
	g.save();
	g.beginPath();
	g.arc(cx, cy, r, 0, Math.PI * 2);
	g.closePath();
	if (bg) {
		g.fillStyle = bg;
		g.fill();
	}
	g.clip();
	const s = Math.max((2 * r) / img.width, (2 * r) / img.height);
	g.drawImage(img, cx - (img.width * s) / 2, cy - (img.height * s) / 2, img.width * s, img.height * s);
	g.restore();
	if (ring) {
		g.save();
		g.strokeStyle = ring;
		g.lineWidth = ringW;
		g.beginPath();
		g.arc(cx, cy, r, 0, Math.PI * 2);
		g.stroke();
		g.restore();
	}
}

export const MAX_PNG = 2 * 1024 * 1024;
/** PNG; JPEG at 0.92 when the PNG is over 2 MB */
export async function toBlob(c: HTMLCanvasElement): Promise<Blob> {
	const as = (type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('canvas is empty'))), type, q));
	const png = await as('image/png');
	if (png.size <= MAX_PNG) return png;
	return as('image/jpeg', 0.92);
}
