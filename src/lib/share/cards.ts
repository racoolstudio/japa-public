/**
 * The share-card kit (BLUEPRINT-GAPS §3.C, §3.D, §5): decision letters, the affidavit, boarding
 * passes, the passport page, breaking news, the Japa Rich List cover and the /score result, each in
 * two formats. 2D canvas only: no Three.js here (the footer face comes from portrait.ts, imported
 * lazily and skipped on /score), nothing uploaded, nothing new downloaded.
 *
 *   renderCard(letter, me, format)     → Promise<Blob>   every Letter kind
 *   renderForbesCard(data, me, format) → Promise<Blob>   the board's own row
 *   renderScoreCard(data, format)      → Promise<Blob>   the /score result (no portrait, no WebGL)
 *   renderSource(src, format)          → Promise<Blob>   any ShareSource
 *
 * story = 1080×1920 with every word inside the Stories safe zone (y 250–1600); post = 1080×1350.
 * Both share one 1080×1350 layout: a story is the post's layout placed at y 250 on a taller backdrop.
 * PNG, or JPEG 0.92 when the PNG is over 2 MB.
 *
 * Every authority is fictional ("of Your Dreams"), the seal is a drawn roundel with a paper plane,
 * and every card says it is a game and not a document. Load with import() when Share is tapped.
 */
import type { City, Currency, Dest, Letter, NgCity, Route, Status } from '#lib/game/types.ts';
import type { Look } from '#lib/game/avatar.ts';
import { CARD_SIZE, hostOf, type CardFormat, type CardKind, type CardMe, type ForbesData, type ForkData, type ScoreData, type ShareSource, type SignData } from './share.ts';
import {
	FONT, HANDS, MONO, SERIF, canvas, circleImage, clip, fillK, fit, fitWrap, font, fontsReady, guilloche, keepInside, loadImage, paperPlane, place, roundRect,
	roundStampLayer, rosette, seal, seeded, signature, smart, spaced, stampLayer, stepGlow, stepGradient, thumbprint, toBlob, tornLine, watermark, wrap,
	type G, type Layer
} from './canvas.ts';

const W = 1080;
/** the shared layout's height; a story places it at y = SAFE_TOP */
const BOX_H = 1350;
const SAFE_TOP = 250;
const M = 44;
const FOOT_H = 150;

// ---------------------------------------------------------------- small local tables
// (copied from config.ts so the kit stays small and /score never pulls in the game config)

const SYM: Record<Currency, string> = { NGN: '₦', GBP: '£', CAD: 'C$', USD: '$' };
function money(minor: number, cur: Currency = 'NGN'): string {
	const major = minor / 100;
	const sign = major < 0 ? '−' : '';
	const abs = Math.abs(major);
	if (cur === 'NGN') return `${sign}₦${Math.round(abs).toLocaleString('en-NG')}`;
	const whole = Math.round(Math.abs(minor)) % 100 === 0;
	return `${sign}${SYM[cur]}${abs.toLocaleString('en-GB', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}
const DEST: Record<Dest, { name: string; flag: string; city: string; code: string; visa: Record<Route, string> }> = {
	uk: { name: 'United Kingdom', flag: '🇬🇧', city: 'London', code: 'LHR', visa: { study: 'Student visa', work: 'Skilled Worker visa' } },
	ca: { name: 'Canada', flag: '🇨🇦', city: 'Toronto', code: 'YYZ', visa: { study: 'Study permit', work: 'Express Entry PR' } },
	us: { name: 'United States', flag: '🇺🇸', city: 'Houston', code: 'IAH', visa: { study: 'F-1 visa', work: 'H-1B visa' } }
};
const CITY: Record<City, { name: string; code: string; dest?: Dest }> = {
	lagos: { name: 'Lagos', code: 'LOS' },
	abuja: { name: 'Abuja', code: 'ABV' },
	ph: { name: 'Port Harcourt', code: 'PHC' },
	london: { name: 'London', code: 'LHR', dest: 'uk' },
	toronto: { name: 'Toronto', code: 'YYZ', dest: 'ca' },
	houston: { name: 'Houston', code: 'IAH', dest: 'us' }
};
const HOME_LINE: Record<NgCity, string> = { lagos: 'Third Mainland Bridge', abuja: 'Wuse Market', ph: 'Port Harcourt soot' };
/** LEASE.noticeFee: Barrister O. Notice, Esq. at home, an "admin fee" abroad (the Quit card splits the sum owed with it) */
const NOTICE_FEE: Record<Currency, number> = { NGN: 500_000, GBP: 5_000, CAD: 5_000, USD: 5_000 };
/** PROPERTY.audit.lawyer: the Lawyer of Your Dreams, ₦50,000 */
const LAWYER_FEE = 5_000_000;
/** every card says it is a game; the house papers say which paper they are not */
const PAPER_FOOT: Partial<Record<Letter['kind'], string>> = { quit: 'Not a real notice. Made in Japa, a game.', keys: 'Not a real title. Made in Japa, a game.', bayo: 'Not a real audit. Made in Japa, a game.' };
const STATUS_WORD: Record<Status, string> = { none: 'VISITOR', student: 'STUDENT', graduate: 'GRADUATE', worker: 'WORKER', pr: 'PERMANENT RESIDENT', citizen: 'CITIZEN' };
const COUNTRY: Record<string, { flag: string; name: string }> = {
	ng: { flag: '🇳🇬', name: 'Nigeria' },
	gh: { flag: '🇬🇭', name: 'Ghana' },
	ke: { flag: '🇰🇪', name: 'Kenya' },
	za: { flag: '🇿🇦', name: 'South Africa' }
};

const lagosDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
/** "00:00": a notice runs out at a time, not on a day (a 3-day notice served Saturday 00:00 ends Tuesday 00:00) */
const lagosTime = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
const shortDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }).toUpperCase();
function sworn(t: number) {
	const d = new Date(t);
	const day = Number(d.toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'Africa/Lagos' }));
	const th = day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th';
	return `${day}${th} day of ${d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' })}`;
}
const pct = (o: number | undefined) => (o === undefined ? null : Math.round(o <= 1 ? o * 100 : o));
const sentence = (s: string) => {
	const t = s.trim();
	return /[.!?…"”')]$/.test(t) ? t : `${t}.`;
};
const unquote = (s: string) => s.trim().replace(/^["“']+|["”']+$/g, '');
/** "That {story}": lower-cases a leading article or pronoun, never a name ("Agent Emeka's…") */
const COMMON = new Set(['The', 'A', 'An', 'His', 'Her', 'Their', 'Your', 'You', 'It', 'He', 'She', 'They', 'We', 'My', 'This', 'That', 'Nothing', 'No', 'Results', 'Data', 'Money']);
const lowerFirst = (s: string) => {
	const t = s.trim();
	const w = t.split(/[\s,.:;'’]/)[0];
	return COMMON.has(w) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
};
const at = (h: string) => `@${h}`;
const destOf = (l: Letter): Dest | undefined => l.dest ?? (l.city ? CITY[l.city].dest : undefined);
/** the card names no real authority: a stray "CBN" becomes the house style */
const fictional = (s: string) => s.replace(/\b(the )?CBN\b|Central Bank of Nigeria/g, 'Central Bank of Your Dreams');
/** a trailing emoji, split off so it can sit outside a closing quote */
const EMOJI_END = /\s*((?:[\u{1F000}-\u{1FAFF}☀-➿⬀-⯿️‍]|\p{Regional_Indicator})+)\s*$/u;
const splitEmoji = (s: string): [string, string] => {
	const m = EMOJI_END.exec(s);
	return m ? [s.slice(0, m.index).trim(), m[1]] : [s.trim(), ''];
};

// ---------------------------------------------------------------- themes

interface Theme {
	a: string;
	b: string;
	accent: string;
}
const THEMES: Record<CardKind, Theme> = {
	granted: { a: '#062b1c', b: '#0f6a42', accent: '#86efac' },
	refused: { a: '#22080b', b: '#6e161c', accent: '#fecaca' },
	scammed: { a: '#1d140b', b: '#5b3a1a', accent: '#fde68a' },
	deported: { a: '#081127', b: '#1d3a78', accent: '#bfdbfe' },
	turnedBack: { a: '#0d1022', b: '#3b2a63', accent: '#ddd6fe' },
	landed: { a: '#160c2e', b: '#4a2a86', accent: '#e9d5ff' },
	fx: { a: '#07070a', b: '#3d0a10', accent: '#fca5a5' },
	quit: { a: '#121614', b: '#2f3a33', accent: '#fca5a5' },
	keys: { a: '#0b2116', b: '#1d5a3c', accent: '#fde68a' },
	bayo: { a: '#0b141a', b: '#123d36', accent: '#86efac' },
	forbes: { a: '#0b0b0c', b: '#3a2f12', accent: '#fde047' },
	score: { a: '#04261a', b: '#137d4b', accent: '#bbf7d0' },
	room: { a: '#0f172a', b: '#1e293b', accent: '#86efac' },
	fork: { a: '#0b1324', b: '#3a1d12', accent: '#fde68a' },
	sign: { a: '#1a1410', b: '#5a2a1c', accent: '#fca5a5' },
	brag: { a: '#062b1c', b: '#0b3d28', accent: '#86efac' }
};

// ---------------------------------------------------------------- the frame

interface Frame {
	c: HTMLCanvasElement;
	g: G;
	H: number;
	/** where the 1080×1350 layout starts */
	oy: number;
	story: boolean;
	theme: Theme;
	rnd: () => number;
	/** set for a Moment's hero picture: the verdict stamps are kept here (to be stamped on screen) instead of printed */
	hold?: Layer[];
}
function frame(format: CardFormat, kind: CardKind, seed: string, hold?: Layer[]): Frame {
	const H = CARD_SIZE[format].h;
	const { c, g } = canvas(W, H);
	const story = format === 'story';
	const oy = story ? SAFE_TOP : 0;
	const theme = THEMES[kind];
	const rnd = seeded(seed);
	stepGradient(g, 0, 0, W, H, theme.a, theme.b, 72);
	stepGlow(g, W * 0.5, oy + 520, 900, '#ffffff', 0.1, 14);
	// the bands the app's buttons cover on a story: flight paths and paper planes, no words
	if (story) {
		flightBand(g, 0, SAFE_TOP, theme, rnd);
		flightBand(g, SAFE_TOP + BOX_H, H - SAFE_TOP - BOX_H, theme, rnd);
	}
	return { c, g, H, oy, story, theme, rnd, hold };
}
/** prints a stamp; a verdict stamp on a Moment's hero is held back so the Moment can stamp it in */
function stampOn(f: Frame, s: Layer, verdict = true) {
	if (verdict && f.hold) f.hold.push(s);
	else place(f.g, s);
}
function flightBand(g: G, y: number, h: number, t: Theme, rnd: () => number) {
	g.save();
	g.strokeStyle = t.accent;
	g.globalAlpha = 0.22;
	g.lineWidth = 3;
	g.setLineDash([2, 16]);
	g.lineCap = 'round';
	for (let i = 0; i < 2; i++) {
		const y0 = y + h * (0.35 + i * 0.35);
		g.beginPath();
		g.moveTo(-40, y0 + 40);
		g.bezierCurveTo(W * 0.3, y0 - 60 - rnd() * 40, W * 0.6, y0 + 50, W + 40, y0 - 30);
		g.stroke();
	}
	g.setLineDash([]);
	g.globalAlpha = 0.3;
	for (let i = 0; i < 3; i++) paperPlane(g, 140 + i * 380 + rnd() * 80, y + h * (0.3 + rnd() * 0.4), 54 + rnd() * 30, t.accent);
	g.restore();
}

/** the paper rectangle above the footer */
const paperBox = (f: Frame) => ({ x: M, y: f.oy + 26, w: W - 2 * M, h: BOX_H - 26 - FOOT_H - 18 });
type Box = ReturnType<typeof paperBox>;

function paper(g: G, P: Box, fill: string, ink: string, wm = true, radius = 10) {
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.38)';
	g.shadowBlur = 36;
	g.shadowOffsetY = 14;
	g.fillStyle = fill;
	roundRect(g, P.x, P.y, P.w, P.h, radius);
	g.fill();
	g.restore();
	g.save();
	roundRect(g, P.x, P.y, P.w, P.h, radius);
	g.clip();
	guilloche(g, P.x, P.y, P.w, P.h, ink, 0.05, 40);
	if (wm) watermark(g, 'SPECIMEN · NOT A REAL DOCUMENT · JAPA', P.x, P.y, P.w, P.h, ink, 0.06, 26);
	g.restore();
}

// ---------------------------------------------------------------- the face and the footer

type Face = Promise<HTMLImageElement | null>;
function faceOf(me: CardMe | null, size: number, ms: number): Face {
	if (!me) return Promise.resolve(null);
	const job = (async () => {
		const url = me.portrait ?? (me.look ? await import('#lib/game/portrait.ts').then((m) => m.portrait(me.look, size)) : null);
		return url ? loadImage(url, ms) : null;
	})();
	// a slow first portrait never holds the share up for long
	return Promise.race([job, new Promise<null>((r) => setTimeout(() => r(null), ms))]).catch(() => null);
}

const SKIN = ['#f1c7a1', '#d9a074', '#b97a4b', '#8d5524', '#6b3f1d', '#4a2a14', '#3b2314'];
const HEX = /^#[0-9a-f]{6}$/i;
/**
 * The face when the portrait is not drawn yet (WebGL still loading, or none at all): a flat
 * head-and-shoulders in the player's own Look colours (skin, hair, top), never a letter.
 */
function flatFace(g: G, look: Partial<Look> | null | undefined, cx: number, cy: number, r: number) {
	const l = look ?? {};
	const skin = SKIN[typeof l.skin === 'number' ? Math.max(0, Math.min(SKIN.length - 1, Math.floor(l.skin))) : 3];
	const hairC = l.hairColor && HEX.test(l.hairColor) ? l.hairColor : '#15100c';
	const top = l.topColor && HEX.test(l.topColor) ? l.topColor : '#22b573';
	const hair = l.hair ?? 'lowcut';
	const TAU = Math.PI * 2;
	const oval = (x: number, y: number, rx: number, ry: number, fill: string, a0 = 0, a1 = TAU) => {
		g.fillStyle = fill;
		g.beginPath();
		g.ellipse(x, y, rx, ry, 0, a0, a1);
		g.fill();
	};
	g.save();
	g.beginPath();
	g.arc(cx, cy, r, 0, TAU);
	g.fillStyle = '#e9eef5';
	g.fill();
	g.clip();
	g.globalAlpha = 0.28;
	g.fill();
	g.fillStyle = top;
	g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
	g.globalAlpha = 1;
	// long hair falls behind the shoulders
	if (/long|braids|locs|ponytail|cornrows/.test(hair)) {
		g.fillStyle = hairC;
		roundRect(g, cx - r * 0.46, cy - r * 0.5, r * 0.92, r * 1.08, r * 0.3);
		g.fill();
	}
	oval(cx, cy + r * 1.02, r * 0.86, r * 0.56, top);
	g.fillStyle = skin;
	g.fillRect(cx - r * 0.14, cy + r * 0.2, r * 0.28, r * 0.3);
	oval(cx, cy - r * 0.06, r * 0.4, r * 0.46, skin);
	if (hair === 'afro' || hair === 'puff' || hair === 'gele') oval(cx, cy - r * 0.44, r * 0.56, r * 0.34, hair === 'gele' ? top : hairC);
	else if (hair !== 'bald') oval(cx, cy - r * 0.26, r * 0.43, r * 0.32, hairC, Math.PI, TAU);
	if (l.beard && l.beard !== 'none') oval(cx, cy + r * 0.2, r * 0.3, r * 0.2, hairC, 0, Math.PI);
	for (const s of [-1, 1]) {
		oval(cx + s * r * 0.16, cy - r * 0.04, r * 0.09, r * 0.11, '#ffffff');
		oval(cx + s * r * 0.15, cy - r * 0.02, r * 0.05, r * 0.06, '#1d1a17');
	}
	g.strokeStyle = '#7a2e2e';
	g.lineWidth = Math.max(2, r * 0.05);
	g.lineCap = 'round';
	g.beginPath();
	g.arc(cx, cy + r * 0.1, r * 0.13, 0.2 * Math.PI, 0.8 * Math.PI);
	g.stroke();
	g.restore();
	g.save();
	g.strokeStyle = '#ffffff';
	g.lineWidth = 5;
	g.beginPath();
	g.arc(cx, cy, r, 0, TAU);
	g.stroke();
	g.restore();
}

const DISCLAIMER = 'Not a travel document. Made in Japa, a game.';
/**
 * The footer every card shares: the face (none on the cover and the quiz card, whose face or flag
 * is already the picture), the "it is a game" line, a short {host}/score anybody can type, and the
 * japa mark. The ?r= referral stays in the caption's link. Resolves to whether the portrait was used.
 */
async function footer(f: Frame, me: CardMe | null, face: Face | null, line = DISCLAIMER): Promise<boolean> {
	const g = f.g;
	const cy = f.oy + BOX_H - FOOT_H / 2 - 6;
	const r = 60, cx = M + r;
	let tx = M + 4;
	let used = false;
	if (face) {
		const img = await face;
		if (img) circleImage(g, img, cx, cy, r, '#e9eef5', '#ffffff', 5);
		else flatFace(g, me?.look, cx, cy, r);
		used = !!img;
		tx = cx + r + 26;
	}
	const right = W - M;
	g.textAlign = 'right';
	g.textBaseline = 'alphabetic';
	font(g, 800, 66, FONT);
	g.fillStyle = '#ffffff';
	g.fillText('japa', right, cy + 22);
	const markW = g.measureText('japa').width;
	paperPlane(g, right - markW * 0.12, cy - 38, 30, f.theme.accent);
	const maxW = right - markW - 28 - tx;
	g.textAlign = 'left';
	g.fillStyle = 'rgba(255,255,255,0.92)';
	fit(g, line, 600, 27, maxW, FONT, 16);
	g.fillText(clip(g, line, maxW), tx, cy - 12);
	const url = `${hostOf(me?.host)}/score`;
	g.fillStyle = f.theme.accent;
	fit(g, url, 800, 42, maxW, FONT, 18);
	g.fillText(clip(g, url, maxW), tx, cy + 38);
	return used;
}

// ---------------------------------------------------------------- flowing text blocks

interface Block {
	h: (s: number) => number;
	draw: (y: number, s: number) => void;
	/** space above, scaled */
	gap?: number;
	/** takes up to this much of the spare room before it becomes air between blocks */
	grow?: number;
}
/**
 * Lays blocks out top to bottom between `top` and `bottom`, shrinking everything together until
 * it fits (down to `minS`); spare room becomes a little air between blocks.
 */
function flow(g: G, blocks: Block[], top: number, bottom: number, minS = 0.6, maxAir = 26, maxS = 1): { s: number; ys: number[]; hs: number[] } {
	const total = (s: number) => blocks.reduce((a, b, i) => a + b.h(s) + (i ? (b.gap ?? 0) * s : 0), 0);
	let s = maxS;
	while (s > minS && total(s) > bottom - top) s = Math.round((s - 0.04) * 100) / 100;
	let spare = Math.max(0, bottom - top - total(s));
	const extra = blocks.map((b) => {
		const e = Math.min(spare, b.grow ?? 0);
		spare -= e;
		return e;
	});
	const air = blocks.length > 1 ? Math.min(maxAir, spare / (blocks.length - 1)) : 0;
	g.save();
	g.beginPath();
	g.rect(0, top - 4, W, bottom - top + 8);
	g.clip();
	let y = top;
	const ys: number[] = [];
	blocks.forEach((b, i) => {
		if (i) y += (b.gap ?? 0) * s + air;
		ys.push(y);
		b.draw(y, s);
		y += b.h(s) + extra[i];
	});
	g.restore();
	return { s, ys, hs: blocks.map((b, i) => b.h(s) + extra[i]) };
}
/** room in a flow for a stamp printed over it afterwards; it grows into spare room first */
const slot = (h: number, grow = 0): Block => ({ gap: 4, h: (s) => h * s, draw: () => {}, grow });
interface TextOpts {
	x: number;
	w: number;
	size: number;
	weight?: number | string;
	family?: string;
	color: string;
	maxLines?: number;
	lead?: number;
	align?: 'left' | 'center';
	gap?: number;
	/** a hanging label ("1.") left of the text */
	hang?: { text: string; w: number; color?: string; weight?: number | string };
}
function textBlock(g: G, raw: string, o: TextOpts): Block {
	const text = smart(raw);
	const lay = (s: number) => {
		const size = Math.round(o.size * s);
		font(g, o.weight ?? 400, size, o.family ?? SERIF);
		const w = o.w - (o.hang ? o.hang.w * s : 0);
		const lines = wrap(g, text, w, o.maxLines ?? 4);
		const lineH = Math.round(size * (o.lead ?? 1.3));
		return { size, lines, lineH, w };
	};
	return {
		gap: o.gap,
		h: (s) => {
			const l = lay(s);
			return l.lines.length * l.lineH;
		},
		draw: (y, s) => {
			const l = lay(s);
			g.fillStyle = o.color;
			g.textBaseline = 'alphabetic';
			const x0 = o.x + (o.hang ? o.hang.w * s : 0);
			g.textAlign = o.align === 'center' ? 'center' : 'left';
			l.lines.forEach((line, i) => fillK(g, line, o.align === 'center' ? o.x + o.w / 2 : x0, y + l.size * 0.95 + i * l.lineH));
			if (o.hang) {
				font(g, o.hang.weight ?? 700, l.size, o.family ?? SERIF);
				g.fillStyle = o.hang.color ?? o.color;
				g.textAlign = 'left';
				g.fillText(o.hang.text, o.x, y + l.size * 0.95);
			}
			g.textAlign = 'left';
		}
	};
}
/** a field: small caps label over a value */
function field(g: G, label: string, raw: string, x: number, y: number, w: number, ink: string, muted: string, size = 30, family = SERIF, weight: number | string = 700) {
	const value = smart(raw);
	g.textAlign = 'left';
	g.textBaseline = 'alphabetic';
	g.fillStyle = muted;
	font(g, 700, 17, FONT);
	spaced(g, label.toUpperCase(), x, y + 17, 2);
	g.fillStyle = ink;
	fit(g, value, weight, size, w, family, 16);
	fillK(g, clip(g, value, w), x, y + 17 + 14 + size);
}
function rule(g: G, x: number, y: number, w: number, color: string, double = true) {
	g.save();
	g.fillStyle = color;
	g.fillRect(x, y, w, 2.5);
	if (double) g.fillRect(x, y + 6, w, 1);
	g.restore();
}

// ---------------------------------------------------------------- granted and refused

const NAVY = '#1f3566';
const BIRO = '#1d3a8a';
const deg = (d: number) => (d * Math.PI) / 180;
function drawDecision(f: Frame, l: Letter, me: CardMe) {
	const g = f.g;
	const P = paperBox(f);
	const ink = '#1d2420', muted = '#5c665f';
	const granted = l.kind === 'granted';
	paper(g, P, '#f7f3e8', '#3b4a40');
	// a fine double border, like a certificate
	g.save();
	g.strokeStyle = 'rgba(31,53,102,0.45)';
	g.lineWidth = 2;
	g.strokeRect(P.x + 16, P.y + 16, P.w - 32, P.h - 32);
	g.lineWidth = 1;
	g.strokeRect(P.x + 22, P.y + 22, P.w - 44, P.h - 44);
	g.restore();
	const L = P.x + 56, R = P.x + P.w - 56, TW = R - L;
	// letterhead
	const sr = 74, scx = L + sr, scy = P.y + 52 + sr;
	rosette(g, scx, scy, sr * 1.55, NAVY, 0.07, 28);
	seal(g, scx, scy, sr, NAVY);
	const hx = scx + sr + 30, hw = R - hx;
	g.fillStyle = NAVY;
	g.textAlign = 'left';
	fit(g, 'EMBASSY OF YOUR DREAMS', 700, 46, hw, SERIF, 24);
	g.fillText('EMBASSY OF YOUR DREAMS', hx, P.y + 104);
	g.fillStyle = muted;
	fit(g, 'Consular Section · Lagos Annex · Visa Decision Unit', 'italic 400', 24, hw, SERIF, 14);
	g.fillText('Consular Section · Lagos Annex · Visa Decision Unit', hx, P.y + 142);
	g.fillStyle = ink;
	font(g, 600, 21, MONO);
	g.fillText(clip(g, `Ref: ${l.id}`, hw * 0.58), hx, P.y + 184);
	g.textAlign = 'right';
	g.fillText(clip(g, `Lagos, ${lagosDate(l.at)}`, hw * 0.42), R, P.y + 184);
	g.textAlign = 'left';
	rule(g, L, P.y + 218, TW, NAVY);
	// fields
	const d = destOf(l);
	const D = d ? DEST[d] : null;
	const fy = P.y + 244;
	const odds = pct(l.odds);
	field(g, 'Applicant', `${at(me.handle)}`, L, fy, TW * 0.46, ink, muted);
	field(g, 'Attempt', l.attempt ? String(l.attempt) : '1', L + TW * 0.5, fy, TW * 0.18, ink, muted);
	field(g, 'Odds on the day', odds === null ? '—' : `${odds} %`, L + TW * 0.7, fy, TW * 0.3, ink, muted);
	const visa = D ? `${D.flag} ${l.route ? D.visa[l.route] : 'Visa'} · ${D.name}` : 'Visa';
	field(g, 'Category', visa, L, fy + 84, TW, ink, muted);
	rule(g, L, fy + 172, TW, NAVY, false);
	// body: the verdict stamp gets a slot between the reasons (or the remarks) and what follows
	const top = fy + 198;
	const sigTop = P.y + P.h - 182;
	const SLOT = 160;
	const blocks: Block[] = [textBlock(g, 'Dear Applicant,', { x: L, w: TW, size: 30, color: ink, maxLines: 1 })];
	const city = l.city ? CITY[l.city].name : D?.city ?? 'your new city';
	let si = 0;
	if (granted) {
		blocks.push(textBlock(g, 'I am pleased to tell you that your application has been granted.', { x: L, w: TW, size: 30, color: ink, maxLines: 2, gap: 10 }));
		// a typed "Remarks:" and the officer's own note under it, in blue biro
		blocks.push(textBlock(g, 'Remarks:', { x: L, w: TW, size: 25, weight: 700, color: ink, maxLines: 1, gap: 18 }));
		const note = textBlock(g, l.note || 'Strong point: pure grace.', { x: L + 22, w: TW - 44, size: 37, weight: 700, family: HANDS[1], color: BIRO, maxLines: 3, lead: 1.14, gap: 4 });
		blocks.push({
			gap: note.gap,
			h: note.h,
			draw: (y, s) => {
				g.save();
				g.translate(L, y);
				g.rotate(deg(-1.2));
				g.translate(-L, -y);
				note.draw(y, s);
				g.restore();
			}
		});
		si = blocks.push(slot(SLOT, 90)) - 1;
		const home = l.home ? HOME_LINE[l.home] : 'Third Mainland Bridge';
		// no ticket is bought at the grant (the desk sells it next), so never "Flight booked"
		blocks.push(textBlock(g, `Next stop: ${city}. Goodbye, ${home}!`, { x: L, w: TW, size: 44, weight: 700, color: '#0f5132', maxLines: 2, gap: 4, lead: 1.18 }));
		blocks.push(textBlock(g, 'Conditions: call your mother when you land. Do not laminate this letter.', { x: L, w: TW, size: 23, weight: 'italic 400', color: muted, maxLines: 2, gap: 14 }));
	} else {
		blocks.push(textBlock(g, l.deception ? 'I have refused your application for deception because:' : 'I have refused your application because:', { x: L, w: TW, size: 30, color: ink, maxLines: 2, gap: 8 }));
		const reasons = (l.reasons?.length ? l.reasons : [{ official: 'Refused.', joke: 'The officer was having a bad day. Now you are too.' }]).slice(0, 3);
		reasons.forEach((r, i) => {
			const primary = i === 0;
			// the same rule twice reads like a form letter: a repeated rule prints its joke alone
			const same = !primary && r.official.trim() === reasons[i - 1].official.trim();
			if (!same) blocks.push(textBlock(g, sentence(r.official), { x: L, w: TW, size: primary ? 27 : 24, weight: 700, color: ink, maxLines: 2, gap: primary ? 18 : 14, hang: { text: `${i + 1}.`, w: 40 } }));
			blocks.push(textBlock(g, `“${unquote(r.joke)}”`, { x: L, w: TW, size: primary ? 30 : 25, weight: 'italic 400', color: primary ? '#7a1418' : '#4a3a3a', maxLines: primary ? 4 : 3, gap: same ? 14 : 4, hang: { text: same ? `${i + 1}.` : '', w: 40, weight: 700, color: ink } }));
		});
		si = blocks.push(slot(SLOT, 90)) - 1;
		const fee = l.amount !== undefined ? money(l.amount, l.cur ?? 'NGN') : null;
		const nairaMinor = l.naira ?? (l.amount !== undefined && l.cur && l.cur !== 'NGN' && me.fx?.[l.cur] ? Math.round(l.amount * me.fx[l.cur]!) : undefined);
		const feeText = fee ? `Your fee of ${fee}${l.cur && l.cur !== 'NGN' && nairaMinor !== undefined ? ` (${money(nairaMinor, 'NGN')})` : ''} will not be refunded.` : 'Your fee will not be refunded.';
		// deception: the plan is void, as the feed and the Moment say (letters.ts feeLine)
		const again = l.deception && l.until ? `Your application, offer and any deposit are void. You may reapply after ${lagosDate(l.until)}.` : 'You may reapply. We look forward to it.';
		blocks.push(textBlock(g, `${feeText} It has been used to buy the officer's lunch. ${again}`, { x: L, w: TW, size: 25, color: ink, maxLines: 4, gap: 4 }));
	}
	const { s, ys, hs } = flow(g, blocks, top, sigTop - 10, 0.6);
	// signature, name, title
	signature(g, L + 4, sigTop + 66, 260, BIRO, l.id, 'B. Strict', 0);
	g.fillStyle = ink;
	g.textAlign = 'left';
	font(g, 700, 26, SERIF);
	g.fillText('Officer B. Strict', L, sigTop + 112);
	g.fillStyle = muted;
	fit(g, 'Entry Clearance Officer of Your Dreams', 'italic 400', 22, TW * 0.5, SERIF, 14);
	g.fillText('Entry Clearance Officer of Your Dreams', L, sigTop + 142);
	// the verdict: the loudest thing on the letter, stamped across the body, the text showing through
	const k = Math.max(0.8, Math.min(1, s + 0.12));
	const next = l.reasons?.[0]?.key === 'next';
	const inner = { x: P.x + 26, y: top - 16, w: P.w - 52, h: sigTop + 40 - (top - 16) };
	stampOn(f, keepInside(stampLayer({
		text: granted ? 'GRANTED' : next ? 'NEXT!' : 'REFUSED',
		// two lines only, so the word is as big as the stamp allows and less of it lies on the text
		top: `EMBASSY OF YOUR DREAMS · ${shortDate(l.at)}`,
		color: granted ? '#137d4b' : '#c0262d',
		cx: L + TW / 2 + 18,
		cy: ys[si] + hs[si] / 2,
		w: Math.round(700 * k),
		h: Math.round(250 * k),
		angle: deg(-5),
		seed: l.id,
		alpha: 0.9,
		wear: 0.6
	}), inner, 4));
	// banned for deception: a round stamp in the space by the signature
	if (l.deception && l.until) {
		const box = { x: L + TW * 0.48, y: sigTop - 24, w: R + 30 - (L + TW * 0.48), h: P.y + P.h - 26 - (sigTop - 24) };
		stampOn(f, keepInside(roundStampLayer({ text: 'BANNED', ring: `DECEPTION • UNTIL ${shortDate(l.until)} • `, sub: d ? d.toUpperCase() : undefined, color: '#c0262d', cx: R - 120, cy: sigTop + 80, r: 86, angle: deg(12), seed: `${l.id}:ban` }), box, 4));
	}
}

// ---------------------------------------------------------------- scammed: the affidavit

function drawAffidavit(f: Frame, l: Letter, me: CardMe) {
	const g = f.g;
	const P = paperBox(f);
	const ink = '#22201a', muted = '#6b6252';
	paper(g, P, '#f3ead3', '#6b5a3a');
	// a legal pad: faint blue rules and a red margin
	g.save();
	g.strokeStyle = 'rgba(70,110,170,0.16)';
	g.lineWidth = 1.5;
	for (let y = P.y + 430; y < P.y + P.h - 20; y += 44) {
		g.beginPath();
		g.moveTo(P.x + 10, y);
		g.lineTo(P.x + P.w - 10, y);
		g.stroke();
	}
	g.strokeStyle = 'rgba(200,40,40,0.35)';
	g.lineWidth = 2;
	g.beginPath();
	g.moveTo(P.x + 92, P.y + 400);
	g.lineTo(P.x + 92, P.y + P.h);
	g.stroke();
	g.restore();
	const L = P.x + 120, R = P.x + P.w - 60, TW = R - L;
	const cx = P.x + P.w / 2;
	// heading: the court's seal on the left, the court in the middle, the loss circled on the right
	seal(g, P.x + 116, P.y + 116, 66, '#5a3d1a', 'HIGH COURT OF YOUR DREAMS • OJUELEGBA DIVISION • ');
	// the court block is centred on the page, like the title under it, between the seal and the circled loss
	const px = R - 118, hcx = cx, hwid = 2 * (Math.min(cx - (P.x + 182), px - 132 - cx) - 14);
	g.textAlign = 'center';
	g.fillStyle = muted;
	fit(g, 'IN THE HIGH COURT', 700, 28, hwid, SERIF, 16);
	g.fillText('IN THE HIGH COURT', hcx, P.y + 82);
	fit(g, 'OF YOUR DREAMS', 700, 28, hwid, SERIF, 16);
	g.fillText('OF YOUR DREAMS', hcx, P.y + 116);
	font(g, 600, 19, MONO);
	g.fillText(clip(g, 'Ojuelegba Division', hwid), hcx, P.y + 150);
	fit(g, `Suit No. ${l.id}`, 600, 19, hwid, MONO, 13);
	g.fillText(clip(g, `Suit No. ${l.id}`, hwid), hcx, P.y + 176);
	g.fillStyle = ink;
	fit(g, 'AFFIDAVIT OF LOSS', 900, 70, P.w - 120, SERIF, 30);
	g.fillText('AFFIDAVIT OF LOSS', cx, P.y + 256);
	g.fillStyle = muted;
	fit(g, '(of money, of hope)', 'italic 400', 34, P.w - 120, SERIF, 18);
	g.fillText('(of money, of hope)', cx, P.y + 302);
	g.textAlign = 'left';
	// the amount, circled in red biro
	const price = l.amount !== undefined ? money(-Math.abs(l.amount), l.cur ?? 'NGN') : '−everything';
	g.save();
	g.translate(px, P.y + 116);
	g.rotate(deg(7));
	g.fillStyle = '#c0262d';
	g.textAlign = 'center';
	fit(g, price, 'italic 800', 46, 212, FONT, 22);
	g.fillText(price, 0, 16);
	g.strokeStyle = '#c0262d';
	g.lineWidth = 3.5;
	g.beginPath();
	g.ellipse(0, 0, 132, 54, 0, 0.2, Math.PI * 2 + 0.5);
	g.stroke();
	g.restore();
	rule(g, P.x + 40, P.y + 330, P.w - 80, '#5a3d1a');
	// the oath
	const who = l.who ? `“${unquote(l.who)}”` : 'an agent';
	const story = l.story ? sentence(lowerFirst(l.story)) : 'he is no longer picking up.';
	const back = l.back ?? 'selling chin-chin';
	const blocks: Block[] = [
		textBlock(g, `I, ${at(me.handle)}, of no fixed visa, do solemnly swear:`, { x: L, w: TW, size: 31, weight: 700, color: ink, maxLines: 2 }),
		textBlock(g, `That I paid ${l.amount !== undefined ? money(Math.abs(l.amount), l.cur ?? 'NGN') : 'money'} to ${who}.`, { x: L, w: TW, size: 30, color: ink, maxLines: 2, gap: 20, hang: { text: '1.', w: 44 } }),
		textBlock(g, `That ${story}`, { x: L, w: TW, size: 30, color: ink, maxLines: 5, gap: 14, hang: { text: '2.', w: 44 } }),
		textBlock(g, `That I am back to ${sentence(back)}`, { x: L, w: TW, size: 30, color: ink, maxLines: 2, gap: 14, hang: { text: '3.', w: 44 } }),
		textBlock(g, `Sworn at Ojuelegba this ${sworn(l.at)}.`, { x: L, w: TW, size: 25, weight: 'italic 400', color: muted, maxLines: 2, gap: 24 })
	];
	const sigTop = P.y + P.h - 230;
	flow(g, blocks, P.y + 362, sigTop - 6, 0.62, 30, 1.14);
	// thumb, commissioner, stamp
	thumbprint(g, P.x + 190, sigTop + 112, 58, 78, '#2b2f6b', l.id);
	g.fillStyle = muted;
	g.textAlign = 'center';
	font(g, 600, 17, MONO);
	g.fillText('DEPONENT’S RIGHT THUMB', P.x + 190, sigTop + 218);
	// the commissioner signs in a different hand from the visa officer
	signature(g, cx - 140, sigTop + 122, 250, BIRO, `${l.id}:c`, 'T. A. Ojo', 1);
	g.fillStyle = ink;
	fit(g, 'Commissioner for Oaths', 700, 24, 330, SERIF, 14);
	g.fillText('Commissioner for Oaths', cx - 10, sigTop + 178);
	g.fillStyle = muted;
	fit(g, 'of Your Dreams', 'italic 400', 22, 330, SERIF, 14);
	g.fillText('of Your Dreams', cx - 10, sigTop + 206);
	g.textAlign = 'left';
	stampOn(f, roundStampLayer({ text: 'SWORN', ring: 'COMMISSIONER FOR OATHS OF YOUR DREAMS • ', sub: shortDate(l.at), color: '#283c8f', cx: R - 96, cy: sigTop + 100, r: 96, seed: l.id }));
}

// ---------------------------------------------------------------- deported / turned back: the boarding pass

function barcode(g: G, x: number, y: number, w: number, h: number, color: string, rnd: () => number) {
	g.save();
	g.fillStyle = color;
	let px = x;
	while (px < x + w) {
		const bw = 2 + Math.floor(rnd() * 3) * 2;
		if (rnd() > 0.38) g.fillRect(px, y, Math.min(bw, x + w - px), h);
		px += bw + 2 + Math.floor(rnd() * 3);
	}
	g.restore();
}

function drawPass(f: Frame, l: Letter, me: CardMe) {
	const g = f.g;
	const back = l.kind === 'turnedBack';
	const rnd = seeded(l.id);
	const x = 84, w = W - 168, y = f.oy + 30, h = BOX_H - 30 - FOOT_H - 26;
	const stubH = 228;
	const py = y + h - stubH;
	const nr = 26;
	const ink = '#14181f', muted = '#667085';
	const band = back ? '#4c2a85' : '#b3242a';
	const bandH = 132;
	// the pass, notched at the perforation and torn along the bottom of the stub
	const shape = () => {
		g.beginPath();
		g.moveTo(x + 28, y);
		g.lineTo(x + w - 28, y);
		g.arcTo(x + w, y, x + w, y + 28, 28);
		g.lineTo(x + w, py - nr);
		g.arc(x + w, py, nr, -Math.PI / 2, Math.PI / 2, true);
		g.lineTo(x + w, y + h);
		tornLine(g, x + w, y + h, x, y + h, 7, 16, seeded(`${l.id}:torn`));
		g.lineTo(x, py + nr);
		g.arc(x, py, nr, Math.PI / 2, -Math.PI / 2, true);
		g.lineTo(x, y + 28);
		g.arcTo(x, y, x + 28, y, 28);
		g.closePath();
	};
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.42)';
	g.shadowBlur = 40;
	g.shadowOffsetY = 16;
	g.fillStyle = '#fbfaf6';
	shape();
	g.fill();
	g.restore();
	g.save();
	shape();
	g.clip();
	guilloche(g, x, y, w, h, '#64748b', 0.05, 30);
	watermark(g, 'NOT A REAL TICKET · JAPA', x, y, w, h, '#334155', 0.05, 24);
	// header band
	g.fillStyle = band;
	g.fillRect(x, y, w, bandH);
	g.restore();
	const L = x + 48, R = x + w - 48, TW = R - L;
	g.fillStyle = '#ffffff';
	g.textAlign = 'left';
	const title = back ? 'RETURN BOARDING PASS' : 'REMOVAL DIRECTIONS';
	fit(g, title, 900, 50, TW - 130, FONT, 24);
	g.fillText(title, L, y + 66);
	g.globalAlpha = 0.85;
	fit(g, 'Border of Your Dreams · One way · No refunds', 600, 25, TW - 130, FONT, 14);
	g.fillText('Border of Your Dreams · One way · No refunds', L, y + 104);
	g.globalAlpha = 1;
	paperPlane(g, R - 52, y + 66, 96, '#ffffff');
	// FROM → TO, the codes in the brand face (a mono "O" reads as a zero)
	const d = destOf(l);
	const from = l.city ? CITY[l.city] : d ? { name: DEST[d].city, code: DEST[d].code } : { name: 'Abroad', code: '???' };
	const home = l.home ? CITY[l.home] : CITY.lagos;
	const ry = y + bandH + 44;
	g.fillStyle = muted;
	font(g, 700, 18, FONT);
	spaced(g, 'FROM', L, ry, 3);
	spaced(g, 'TO', R, ry, 3, 'right');
	g.fillStyle = ink;
	font(g, 800, 112, FONT);
	g.fillText(from.code, L - 4, ry + 106);
	const toW = g.measureText(home.code).width;
	g.textAlign = 'right';
	g.fillText(home.code, R + 4, ry + 106);
	g.fillStyle = muted;
	font(g, 600, 26, FONT);
	g.fillText(home.name, R, ry + 144);
	g.textAlign = 'left';
	g.fillText(from.name, L, ry + 144);
	// the flight line between the codes
	font(g, 800, 112, FONT);
	const lx0 = L + g.measureText(from.code).width + 34, lx1 = R - toW - 34, ly = ry + 66;
	g.save();
	g.strokeStyle = band;
	g.lineWidth = 4;
	g.setLineDash([3, 12]);
	g.lineCap = 'round';
	g.beginPath();
	g.moveTo(lx0, ly);
	g.lineTo(lx1, ly);
	g.stroke();
	g.restore();
	paperPlane(g, (lx0 + lx1) / 2, ly - 2, 58, band);
	// fields
	const fy = ry + 176;
	const rowH = 80;
	const colW = TW / 2 - 16;
	const banned = l.until ? shortDate(l.until) : '—';
	const stayed = l.weeks !== undefined ? `${l.weeks} week${l.weeks === 1 ? '' : 's'}${l.weeks <= 2 ? ' (that is it)' : ''}` : 'Not long';
	const cells: [string, string][] = back
		? [['Passenger', `${at(me.handle)}`], ['Stayed', '0 minutes'], ['Seat', 'The same one'], ['Escort', '1 (he did not smile)'], ['Bags', 'Never unpacked'], ['Banned until', banned]]
		: [['Passenger', `${at(me.handle)}`], ['Stayed', stayed], ['Seat', '34E (by the toilet)'], ['Escort', '2 (they did not talk)'], ['Bags', '1 (they kept the other)'], ['Banned until', banned]];
	cells.forEach(([k, v], i) => field(g, k, v, L + (i % 2) * (colW + 32), fy + Math.floor(i / 2) * rowH, colW, ink, muted, 30, FONT, 800));
	// reason or the desk exchange, never smaller than 28 px
	const qy = fy + 3 * rowH + 4;
	g.fillStyle = '#e5e7eb';
	g.fillRect(L, qy, TW, 2);
	g.fillStyle = muted;
	font(g, 700, 17, FONT);
	spaced(g, back ? 'AT THE DESK' : 'REASON', L, qy + 34, 2);
	const quoteBottom = py - 86;
	if (back) {
		const q = l.quote?.q ?? 'Purpose of visit?';
		const a = l.quote?.a ?? 'Study… and work small.';
		flow(g, [
			textBlock(g, `Officer: “${unquote(q)}”`, { x: L, w: TW, size: 36, weight: 'italic 400', color: ink, maxLines: 2 }),
			textBlock(g, `You: “${unquote(a)}”`, { x: L, w: TW, size: 36, weight: 'italic 700', color: band, maxLines: 2, gap: 8 })
		], qy + 46, quoteBottom, 0.9, 8);
	} else {
		const why = l.who ? sentence(l.who) : 'Immigration had questions. You had answers they did not like.';
		flow(g, [textBlock(g, why, { x: L, w: TW, size: 32, weight: 'italic 400', color: ink, maxLines: 4, lead: 1.22 })], qy + 46, quoteBottom, 0.88);
	}
	barcode(g, L, py - 72, TW, 46, ink, rnd);
	// the stub
	g.save();
	g.strokeStyle = '#cbd5e1';
	g.lineWidth = 3;
	g.setLineDash([10, 12]);
	g.beginPath();
	g.moveTo(x + nr + 8, py);
	g.lineTo(x + w - nr - 8, py);
	g.stroke();
	g.restore();
	g.fillStyle = muted;
	font(g, 700, 17, FONT);
	spaced(g, 'STUB · KEEP FOR YOUR RECORDS', L, py + 42, 2);
	g.fillStyle = ink;
	fit(g, `${from.code} → ${home.code}`, 800, 72, TW * 0.42, FONT, 40);
	g.fillText(`${from.code} → ${home.code}`, L - 2, py + 122);
	g.fillStyle = muted;
	const stubLine = back ? 'SEAT: SAME · GATE: SHAME' : 'DEPORTEE ECONOMY · SEAT 34E';
	fit(g, stubLine, 700, 24, TW * 0.44, FONT, 14);
	g.fillText(stubLine, L, py + 166);
	// the stamp across the stub
	stampOn(f, keepInside(stampLayer({
		text: back ? 'REFUSED ENTRY' : 'REMOVED',
		top: 'BORDER OF YOUR DREAMS',
		sub: `${shortDate(l.at)} · ${from.code}`,
		color: '#c0262d',
		cx: R - (back ? 210 : 180),
		cy: py + 112,
		w: back ? 420 : 370,
		h: 156,
		angle: deg(-8),
		seed: l.id,
		wear: 0.6
	}), { x: L + TW * 0.45, y: py - 40, w: R + 34 - (L + TW * 0.45), h: stubH + 34 }, 2));
}

// ---------------------------------------------------------------- landed: the passport page

function drawLanded(f: Frame, l: Letter, me: CardMe) {
	const g = f.g;
	const d = destOf(l);
	const city = l.city ? CITY[l.city] : d ? { name: DEST[d].city, code: DEST[d].code } : { name: 'abroad', code: '???' };
	const home = l.home ? CITY[l.home] : CITY.lagos;
	// headline
	g.fillStyle = '#ffffff';
	const head = smart(l.line ? splitEmoji(l.line)[0] : `Landed in ${city.name}.`);
	const hw = fitWrap(g, head, { weight: 800, size: 50, min: 26, family: FONT, max: W - 2 * M - 20, maxLines: 3, maxH: 140, lead: 1.12 });
	g.textAlign = 'left';
	hw.lines.forEach((ln, i) => fillK(g, ln, M + 10, f.oy + 40 + hw.size + i * hw.lineH));
	// the page
	const P = { x: 70, y: f.oy + 196, w: W - 140, h: 690 };
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.4)';
	g.shadowBlur = 36;
	g.shadowOffsetY = 14;
	g.fillStyle = '#eef0e4';
	roundRect(g, P.x, P.y, P.w, P.h, 18);
	g.fill();
	g.restore();
	g.save();
	roundRect(g, P.x, P.y, P.w, P.h, 18);
	g.clip();
	guilloche(g, P.x, P.y, P.w, P.h, '#6b5b95', 0.09, 46);
	rosette(g, P.x + P.w * 0.62, P.y + P.h * 0.55, 250, '#6b5b95', 0.08, 36);
	// the binding
	g.fillStyle = '#3c285a';
	for (let i = 0; i < 7; i++) {
		g.globalAlpha = 0.035;
		g.fillRect(P.x, P.y, 70 - i * 10, P.h);
	}
	g.globalAlpha = 1;
	g.restore();
	g.fillStyle = '#5d5378';
	font(g, 700, 22, MONO);
	g.textAlign = 'left';
	spaced(g, 'VISAS · ENTRIES', P.x + 60, P.y + 52, 4);
	g.textAlign = 'right';
	g.fillText('07', P.x + P.w - 40, P.y + 52);
	g.textAlign = 'left';
	const status = STATUS_WORD[l.status ?? (l.route === 'study' ? 'student' : l.dest === 'ca' && l.route === 'work' ? 'pr' : 'worker')];
	const purple = '#5b2a86';
	place(g, roundStampLayer({ text: home.code, ring: `DEPARTED • ${home.name.toUpperCase()} • ${shortDate(l.at)} • `, sub: 'ONE WAY', color: '#6d28d9', cx: P.x + P.w - 210, cy: P.y + 430, r: 128, angle: deg(12), seed: `${l.id}:dep`, alpha: 0.82 }));
	place(g, stampLayer({ top: 'BORDER OF YOUR', text: 'DREAMS', sub: 'CLEARED', color: '#7e22ce', cx: P.x + 260, cy: P.y + 540, w: 280, h: 150, angle: deg(9), seed: `${l.id}:d`, alpha: 0.8 }));
	signature(g, P.x + 500, P.y + 640, 220, '#3b2a63', `${l.id}:s`, 'B. Strict', 0);
	// the arrival stamp is the news: stamped last, on top
	stampOn(f, stampLayer({ top: `ARRIVED · ${city.code} · LEAVE TO ENTER`, text: status, sub: `${shortDate(l.at)} · ${city.name.toUpperCase()}`, color: purple, cx: P.x + 330, cy: P.y + 230, w: 500, h: 210, angle: deg(-6), seed: l.id, alpha: 0.9 }));
	// stats under the page
	const s = l.stats;
	const cells: [string, string][] = [
		[s ? String(s.days) : '—', s && s.days === 1 ? 'DAY IT TOOK' : 'DAYS IT TOOK'],
		[s ? String(s.apps) : '—', s && s.apps === 1 ? 'APPLICATION' : 'APPLICATIONS'],
		[s ? String(s.refusals) : '—', s && s.refusals === 1 ? 'REFUSAL' : 'REFUSALS'],
		[s ? money(s.spent, 'NGN') : l.amount !== undefined ? money(l.amount, l.cur ?? 'NGN') : '—', 'SPENT GETTING OUT']
	];
	const sy = P.y + P.h + 30, cw = (W - 140 - 20) / 2, ch = 108;
	cells.forEach(([v, k], i) => {
		const cx = 70 + (i % 2) * (cw + 20), cy = sy + Math.floor(i / 2) * (ch + 14);
		g.fillStyle = 'rgba(255,255,255,0.1)';
		roundRect(g, cx, cy, cw, ch, 18);
		g.fill();
		g.fillStyle = '#ffffff';
		g.textAlign = 'left';
		fit(g, v, 800, 48, cw - 48, FONT, 20);
		g.fillText(v, cx + 24, cy + 58);
		g.fillStyle = f.theme.accent;
		font(g, 700, 18, FONT);
		spaced(g, k, cx + 24, cy + 90, 2);
	});
}

// ---------------------------------------------------------------- quit: the notice on the iron door (PROPERTY-SPEC §4.5)

/** a photocopied A4 taped to a painted iron door, in red biro: Barrister O. Notice, Esq. for the landlord */
function drawQuit(f: Frame, l: Letter, me: CardMe) {
	const g = f.g;
	const oy = f.oy;
	const rnd = seeded(`${l.id}:door`);
	const red = '#c0262d', ink = '#1b1b1b', muted = '#545454';
	// the door: green gloss over iron, two raised panels, rivets and a padlock hasp
	const D = { x: 24, y: oy + 10, w: W - 48, h: BOX_H - FOOT_H - 18 };
	g.save();
	g.fillStyle = '#2e4a3d';
	roundRect(g, D.x, D.y, D.w, D.h, 8);
	g.fill();
	g.clip();
	for (let i = 0; i < 260; i++) {
		g.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + rnd() * 0.05})`;
		g.fillRect(D.x + rnd() * D.w, D.y + rnd() * D.h, 2 + rnd() * 30, 1 + rnd() * 2);
	}
	for (const [px, ph] of [[D.y + 40, D.h * 0.44], [D.y + 60 + D.h * 0.44, D.h * 0.44 - 60]] as const) {
		g.strokeStyle = 'rgba(0,0,0,0.35)';
		g.lineWidth = 6;
		g.strokeRect(D.x + 50, px, D.w - 100, ph);
		g.strokeStyle = 'rgba(255,255,255,0.08)';
		g.lineWidth = 2;
		g.strokeRect(D.x + 56, px + 6, D.w - 112, ph - 12);
	}
	g.fillStyle = 'rgba(0,0,0,0.45)';
	for (let y = D.y + 26; y < D.y + D.h; y += 64)
		for (const x of [D.x + 22, D.x + D.w - 22]) {
			g.beginPath();
			g.arc(x, y, 5, 0, Math.PI * 2);
			g.fill();
		}
	g.fillStyle = '#8a8f8c';
	roundRect(g, D.x + D.w - 70, D.y + D.h * 0.52, 34, 90, 6);
	g.fill();
	g.restore();
	// the A4, slightly crooked, grey with photocopy grain
	const P = { x: 120, y: oy + 70, w: W - 240, h: BOX_H - FOOT_H - 150 };
	const tilt = deg(-1.6 + rnd() * 1.2);
	g.save();
	g.translate(P.x + P.w / 2, P.y + P.h / 2);
	g.rotate(tilt);
	g.translate(-(P.x + P.w / 2), -(P.y + P.h / 2));
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.45)';
	g.shadowBlur = 24;
	g.shadowOffsetY = 10;
	g.fillStyle = '#eceae3';
	g.fillRect(P.x, P.y, P.w, P.h);
	g.restore();
	g.save();
	g.beginPath();
	g.rect(P.x, P.y, P.w, P.h);
	g.clip();
	const grain = seeded(`${l.id}:grain`);
	for (let i = 0; i < 900; i++) {
		g.fillStyle = `rgba(0,0,0,${0.03 + grain() * 0.08})`;
		g.fillRect(P.x + grain() * P.w, P.y + grain() * P.h, 1 + grain() * 2, 1 + grain() * 2);
	}
	// a photocopier's dark edge
	g.fillStyle = 'rgba(0,0,0,0.07)';
	g.fillRect(P.x, P.y, 14, P.h);
	watermark(g, 'SPECIMEN · NOT A REAL NOTICE · JAPA', P.x, P.y, P.w, P.h, '#333333', 0.05, 26);
	g.restore();
	const L = P.x + 56, R = P.x + P.w - 56, TW = R - L, cx = P.x + P.w / 2;
	g.textAlign = 'center';
	g.fillStyle = muted;
	fit(g, 'CHAMBERS OF YOUR DREAMS', 700, 22, TW, MONO, 14);
	g.fillText('CHAMBERS OF YOUR DREAMS', cx, P.y + 64);
	font(g, 500, 18, MONO);
	g.fillText(clip(g, `Ref: ${l.id}`, TW), cx, P.y + 92);
	g.fillStyle = ink;
	fit(g, 'NOTICE TO QUIT', 900, 66, TW, SERIF, 30);
	g.fillText('NOTICE TO QUIT', cx, P.y + 168);
	rule(g, L, P.y + 190, TW, ink);
	g.textAlign = 'left';
	const n = l.notice;
	const until = n?.until ?? l.until ?? l.at;
	const unit = n?.unit ?? 'ROOM AND PARLOUR';
	const landlord = n?.landlord ?? 'The Landlord';
	// the sum, explained: the rent missed plus the barrister who wrote this
	const qcur = l.cur ?? 'NGN';
	const owedAll = n?.arrears ?? l.amount ?? 0;
	const fee = Math.min(owedAll, NOTICE_FEE[qcur] ?? 0);
	const sumLine = owedAll > fee && fee > 0 ? `being ${money(owedAll - fee, qcur)} in rent and ${money(fee, qcur)} ${qcur === 'NGN' ? 'for the Barrister who wrote this notice' : 'in "admin fees"'},` : '';
	const blocks: Block[] = [
		textBlock(g, `To: ${at(me.handle)}, Occupier`, { x: L, w: TW, size: 27, weight: 700, family: MONO, color: ink, maxLines: 1 }),
		textBlock(g, `TAKE NOTICE that you, ${at(me.handle)}, are required to QUIT and DELIVER UP possession of the ${unit} which you hold of ${landlord} on or before ${lagosTime(until)} on ${lagosDate(until)},`, { x: L, w: TW, size: 29, family: MONO, color: ink, maxLines: 6, gap: 22, lead: 1.32 }),
		...(sumLine ? [textBlock(g, sumLine, { x: L, w: TW, size: 27, family: MONO, color: ink, maxLines: 3, gap: 16, lead: 1.3 })] : []),
		textBlock(g, 'FAILING WHICH the landlord shall proceed to the High Court of Your Dreams, which will adjourn.', { x: L, w: TW, size: 29, weight: 700, family: MONO, color: ink, maxLines: 4, gap: 16, lead: 1.32 }),
		textBlock(g, `Dated this ${sworn(l.at)}.`, { x: L, w: TW, size: 24, weight: 'italic 400', family: SERIF, color: muted, maxLines: 2, gap: 22 })
	];
	const sigTop = P.y + P.h - 250;
	flow(g, blocks, P.y + 222, sigTop - 10, 0.6, 28, 1.05);
	// the barrister signs; the landlord's name is printed under it
	signature(g, L, sigTop + 92, 300, ink, `${l.id}:b`, 'O. Notice', 2);
	g.fillStyle = ink;
	fit(g, 'Barrister O. Notice, Esq.', 700, 25, 380, SERIF, 14);
	g.fillText('Barrister O. Notice, Esq.', L, sigTop + 142);
	g.fillStyle = muted;
	fit(g, `for: ${landlord}`, 'italic 400', 22, 380, SERIF, 13);
	g.fillText(clip(g, `for: ${landlord}`, 380), L, sigTop + 172);
	// red biro: the amount by the date, underlined twice, and a scrawl under the signature
	const owed = money(n?.arrears ?? l.amount ?? 0, l.cur ?? 'NGN');
	g.save();
	g.translate(R - 160, sigTop - 26);
	g.rotate(deg(-5));
	g.fillStyle = red;
	g.textAlign = 'center';
	fit(g, `${owed} OWED`, 'italic 800', 44, 310, HANDS[1], 20);
	g.fillText(`${owed} OWED`, 0, 0);
	g.strokeStyle = red;
	g.lineWidth = 3.5;
	g.lineCap = 'round';
	for (const dy of [14, 24]) {
		g.beginPath();
		g.moveTo(-150, dy);
		g.quadraticCurveTo(0, dy + 6, 150, dy - 4);
		g.stroke();
	}
	g.restore();
	g.save();
	g.translate(L + 4, sigTop + 214);
	g.rotate(deg(-3));
	g.fillStyle = red;
	fit(g, 'PAY OR PACK!!', 'italic 700', 30, 300, HANDS[1], 16);
	g.fillText('PAY OR PACK!!', 0, 0);
	g.restore();
	g.restore();
	// tape at the top corners, over the paper and the door
	g.save();
	g.fillStyle = 'rgba(236,226,190,0.72)';
	for (const [x, y, a] of [[P.x - 10, P.y - 6, -0.6], [P.x + P.w - 120, P.y - 14, 0.5]] as const) {
		g.save();
		g.translate(x + 65, y + 18);
		g.rotate(a);
		g.fillRect(-65, -18, 130, 36);
		g.restore();
	}
	g.restore();
	stampOn(f, stampLayer({ text: 'QUIT', sub: `BY ${shortDate(until)}`, color: red, cx: R - 130, cy: sigTop + 118, w: 290, h: 140, seed: l.id, angle: deg(9) }));
}

// ---------------------------------------------------------------- keys: the deed (PROPERTY-SPEC §4.5)

const PAPER_TITLE: Record<string, string> = { receipt: 'RECEIPT', deed: 'DEED OF ASSIGNMENT', cofo: 'CERTIFICATE OF OCCUPANCY' };
/** a flat house in two colours, with a door and a window: the deed's sketch of the property */
function houseSketch(g: G, cx: number, base: number, w: number, ink: string, wall: string) {
	const h = w * 0.62;
	g.save();
	g.lineWidth = 4;
	g.strokeStyle = ink;
	g.fillStyle = wall;
	g.beginPath();
	g.rect(cx - w / 2, base - h, w, h);
	g.fill();
	g.stroke();
	g.beginPath();
	g.moveTo(cx - w / 2 - 22, base - h + 2);
	g.lineTo(cx, base - h - w * 0.42);
	g.lineTo(cx + w / 2 + 22, base - h + 2);
	g.closePath();
	g.fillStyle = '#8a3b2a';
	g.fill();
	g.stroke();
	g.fillStyle = ink;
	g.fillRect(cx - w * 0.09, base - h * 0.56, w * 0.18, h * 0.56);
	g.strokeRect(cx + w * 0.2, base - h * 0.7, w * 0.2, h * 0.24);
	g.strokeRect(cx - w * 0.4, base - h * 0.7, w * 0.2, h * 0.24);
	g.restore();
}
/** two keys on a ring, drawn in brass */
function keysGlyph(g: G, x: number, y: number, s: number, rot: number) {
	g.save();
	g.translate(x, y);
	g.rotate(rot);
	g.strokeStyle = '#8a6a1f';
	g.fillStyle = '#c9a43a';
	g.lineWidth = 5 * s;
	g.beginPath();
	g.arc(0, 0, 30 * s, 0, Math.PI * 2);
	g.stroke();
	for (const [a, len] of [[0.5, 120], [-0.35, 100]] as const) {
		g.save();
		g.rotate(a);
		g.beginPath();
		g.arc(0, 52 * s, 20 * s, 0, Math.PI * 2);
		g.fill();
		g.stroke();
		g.fillRect(-6 * s, 70 * s, 12 * s, len * s);
		g.fillRect(6 * s, (70 + len - 34) * s, 16 * s, 10 * s);
		g.fillRect(6 * s, (70 + len - 16) * s, 22 * s, 10 * s);
		g.restore();
	}
	g.restore();
}
/** the Keys card: a deed on cream legal paper, stamped by the Deeds Office of Your Dreams (Mummy's: a red-biro headline) */
function drawKeys(f: Frame, l: Letter, me: CardMe) {
	const g = f.g;
	const P = paperBox(f);
	const ink = '#1f2a22', muted = '#5d6455', green = '#1d6b45', red = '#c0262d';
	const h = l.house;
	paper(g, P, '#f1ecd9', '#3c5a3a');
	const L = P.x + 70, R = P.x + P.w - 70, TW = R - L, cx = P.x + P.w / 2;
	seal(g, P.x + 112, P.y + 108, 62, green, 'DEEDS OFFICE OF YOUR DREAMS • REGISTRY • ');
	g.textAlign = 'center';
	g.fillStyle = muted;
	fit(g, 'DEEDS OFFICE OF YOUR DREAMS', 700, 24, P.w - 360, MONO, 14);
	g.fillText('DEEDS OFFICE OF YOUR DREAMS', cx + 40, P.y + 84);
	fit(g, `Reg. No. ${l.id}`, 500, 19, P.w - 360, MONO, 12);
	g.fillText(clip(g, `Reg. No. ${l.id}`, P.w - 360), cx + 40, P.y + 114);
	const title = PAPER_TITLE[h?.title ?? 'deed'] ?? 'DEED OF ASSIGNMENT';
	g.fillStyle = ink;
	fit(g, title, 900, 62, P.w - 120, SERIF, 28);
	g.fillText(title, cx, P.y + 210);
	rule(g, P.x + 40, P.y + 236, P.w - 80, green);
	g.textAlign = 'left';
	// the property, sketched, with its name and area beside it
	houseSketch(g, L + 110, P.y + 430, 190, ink, '#e6d9b8');
	const name = h?.name ?? 'A house';
	field(g, 'Property', name, L + 250, P.y + 282, TW - 250, ink, muted, 34);
	field(g, 'Area', `${h?.area ?? ''}${h?.city ? `, ${CITY[h.city].name}` : ''}`, L + 250, P.y + 372, TW - 250, ink, muted, 30);
	const how = h?.how ?? 'bought';
	const vendor = how === 'fromLandlord' ? 'your own landlord, at "family price"' : 'a family with fourteen branches';
	const paid = l.rentPaid ?? 0;
	const para = (t: string, maxLines: number, gap = 16) => textBlock(g, t, { x: L, w: TW, size: 28, family: SERIF, color: ink, maxLines, gap });
	const blocks: Block[] =
		how === 'mummy'
			? [
					para(`THIS MEMORANDUM is made between ${at(me.handle)}, the Owner, and Mummy, the Occupier (rent: none; opinions: many).`, 3, 0),
					para("WHEREAS Mummy's landlord increased her rent one time too many,", 3),
					para('NOW THIS PAPER WITNESSES that Mummy shall occupy the property, rearrange the kitchen, and never again receive a quit notice.', 5)
				]
			: [
					para(`THIS DEED is made between the Vendor, ${vendor}, and ${at(me.handle)}, the Purchaser, of no fixed landlord.`, 3, 0),
					// a first home bought before a single rent payment needs no WHEREAS
					...(paid > 0 ? [para(`WHEREAS the Purchaser has paid landlords ${money(paid)} in rent and advances to get here,`, 3)] : []),
					para(`NOW THIS DEED WITNESSES that the property is assigned to the Purchaser, with the gate, the gateman, and the omo onile's opinions.${l.amount ? ` Consideration: ${money(l.amount)}, with agency and the lawyer.` : ''}`, 5)
				];
	const sigTop = P.y + P.h - 210;
	flow(g, blocks, P.y + 470, sigTop - 8, 0.6, 26, 1.05);
	signature(g, L, sigTop + 92, 300, BIRO, `${l.id}:r`, 'A. Registrar', 1);
	g.fillStyle = ink;
	fit(g, 'Registrar of Deeds of Your Dreams', 700, 23, 420, SERIF, 13);
	g.fillText('Registrar of Deeds of Your Dreams', L, sigTop + 142);
	keysGlyph(g, cx + 40, sigTop + 40, 0.9, deg(-18));
	if (how === 'mummy' || how === 'fromLandlord') {
		const scrawl = how === 'mummy' ? 'I MOVED MY MOTHER IN!!' : 'THE PEN SHOOK';
		g.save();
		g.translate(R - 170, P.y + 452);
		g.rotate(deg(-6));
		g.fillStyle = red;
		g.textAlign = 'center';
		fit(g, scrawl, 'italic 800', 40, 360, HANDS[1], 18);
		g.fillText(scrawl, 0, 0);
		g.restore();
	}
	stampOn(f, stampLayer({ text: 'REGISTERED', sub: shortDate(l.at), color: green, cx: R - 130, cy: sigTop + 96, w: 300, h: 130, seed: l.id, angle: deg(-8) }));
}

// ---------------------------------------------------------------- bayo: two WhatsApp columns (PROPERTY-SPEC §4.5)

/** Uncle Bayo's WhatsApp photo of "the new roof": blue sky, a roof, and a goat standing on it (surprise 7: the same goat since March) */
function goatPhoto(g: G, x: number, y: number, w: number, h: number) {
	g.save();
	g.fillStyle = '#202c33';
	roundRect(g, x, y, w, h, 16);
	g.fill();
	const px = x + 10, py = y + 10, pw = w - 20, ph = h - 56;
	g.save();
	roundRect(g, px, py, pw, ph, 10);
	g.clip();
	const sky = g.createLinearGradient(0, py, 0, py + ph);
	sky.addColorStop(0, '#7cc0ea');
	sky.addColorStop(1, '#cfe8f6');
	g.fillStyle = sky;
	g.fillRect(px, py, pw, ph);
	// the roof: corrugated zinc
	const ry = py + ph * 0.62;
	g.fillStyle = '#9aa3ab';
	g.beginPath();
	g.moveTo(px - 10, py + ph);
	g.lineTo(px + pw * 0.18, ry);
	g.lineTo(px + pw * 0.82, ry);
	g.lineTo(px + pw + 10, py + ph);
	g.closePath();
	g.fill();
	g.strokeStyle = 'rgba(0,0,0,0.18)';
	g.lineWidth = 3;
	for (let i = 1; i < 14; i++) {
		const t = i / 14;
		g.beginPath();
		g.moveTo(px + pw * (0.18 + 0.64 * t), ry);
		g.lineTo(px - 10 + (pw + 20) * t, py + ph);
		g.stroke();
	}
	// the goat: white body, dark legs, a horn, standing on the ridge as if it paid for the roof
	const gx = px + pw * 0.48, gy = ry - 2;
	g.fillStyle = '#3b3b3b';
	for (const dx of [-26, -14, 14, 26]) g.fillRect(gx + dx - 3, gy - 30, 6, 30);
	g.fillStyle = '#f4f1ea';
	g.beginPath();
	g.ellipse(gx, gy - 44, 40, 22, 0, 0, Math.PI * 2);
	g.fill();
	g.beginPath();
	g.ellipse(gx + 44, gy - 66, 15, 12, -0.5, 0, Math.PI * 2);
	g.fill();
	g.fillRect(gx + 26, gy - 66, 14, 22);
	g.strokeStyle = '#6b5a45';
	g.lineWidth = 4;
	g.lineCap = 'round';
	g.beginPath();
	g.moveTo(gx + 40, gy - 76);
	g.quadraticCurveTo(gx + 34, gy - 96, gx + 24, gy - 92);
	g.stroke();
	g.fillStyle = '#1b1b1b';
	g.beginPath();
	g.arc(gx + 50, gy - 68, 2.5, 0, Math.PI * 2);
	g.fill();
	// the beard that makes it a goat, and a tail that does not care
	g.fillStyle = '#d9d2c3';
	g.beginPath();
	g.moveTo(gx + 46, gy - 58);
	g.lineTo(gx + 54, gy - 58);
	g.lineTo(gx + 49, gy - 44);
	g.closePath();
	g.fill();
	g.beginPath();
	g.moveTo(gx - 38, gy - 52);
	g.lineTo(gx - 50, gy - 64);
	g.lineTo(gx - 40, gy - 46);
	g.closePath();
	g.fill();
	g.restore();
	// the caption, and a green tick drawn as lines (not a font glyph)
	g.fillStyle = '#e9edef';
	font(g, 500, 24, FONT);
	g.textAlign = 'left';
	g.fillText('New roof', x + 18, y + h - 18);
	const tx = x + 18 + g.measureText('New roof ').width;
	g.fillStyle = '#22a35a';
	roundRect(g, tx, y + h - 40, 26, 26, 5);
	g.fill();
	g.strokeStyle = '#ffffff';
	g.lineWidth = 3.5;
	g.lineCap = 'round';
	g.beginPath();
	g.moveTo(tx + 6, y + h - 27);
	g.lineTo(tx + 11, y + h - 21);
	g.lineTo(tx + 20, y + h - 33);
	g.stroke();
	g.fillStyle = '#8696a0';
	g.textAlign = 'right';
	font(g, 500, 17, FONT);
	g.fillText('07:14', x + w - 14, y + h - 18);
	g.restore();
}

/** "UNCLE BAYO SAYS" against "THE LAWYER FOUND": his chat bubbles on the left, the lawyer's paper on the right */
function drawBayo(f: Frame, l: Letter, me: CardMe) {
	const g = f.g;
	const oy = f.oy;
	const b = l.bayo ?? { said: 0, found: 0, weeks: 4 };
	const L = M + 10, R = W - M - 10, TW = R - L;
	const top = oy + 40, bottom = oy + BOX_H - FOOT_H - 24;
	g.textAlign = 'center';
	g.fillStyle = '#ffffff';
	fit(g, 'AUDIT OF UNCLE', 900, 76, TW, SERIF, 30);
	g.fillText('AUDIT OF UNCLE', W / 2, top + 66);
	g.fillStyle = f.theme.accent;
	font(g, 700, 22, FONT);
	spaced(g, `${b.weeks} WEEKS · ${at(me.handle).toUpperCase()}'S HOUSE`, W / 2, top + 108, 3, 'center');
	const colW = (TW - 30) / 2, colTop = top + 150, colH = bottom - colTop;
	// left: the WhatsApp chat
	g.save();
	g.fillStyle = '#0b141a';
	roundRect(g, L, colTop, colW, colH, 22);
	g.fill();
	g.fillStyle = '#1f2c34';
	roundRect(g, L, colTop, colW, 92, 22);
	g.fill();
	g.fillRect(L, colTop + 60, colW, 32);
	// the chat header: his initials in a disc, his name, "online" (he is always online when rent is due)
	g.fillStyle = '#6b7c85';
	g.beginPath();
	g.arc(L + 52, colTop + 46, 26, 0, Math.PI * 2);
	g.fill();
	g.fillStyle = '#e9edef';
	g.textAlign = 'center';
	font(g, 800, 22, FONT);
	g.fillText('UB', L + 52, colTop + 54);
	g.textAlign = 'left';
	fit(g, 'UNCLE BAYO SAYS', 800, 28, colW - 120, FONT, 16);
	g.fillText('UNCLE BAYO SAYS', L + 92, colTop + 44);
	g.fillStyle = '#8696a0';
	font(g, 500, 19, FONT);
	g.fillText(clip(g, 'Uncle Bayo · online', colW - 120), L + 92, colTop + 72);
	// his messages come IN: incoming bubbles on the left, each with its time
	const gap0 = Math.max(0, b.found - b.said);
	const child = me.look?.body === 'f' ? 'my daughter' : 'my son';
	const bubbles = [`Rent collected these ${b.weeks} weeks: ${money(b.said)}`, 'Tenants dey owe small small', 'Roof dey leak. I will send photo', `Total: ${money(b.said)}. God bless you ${child}`];
	const times = ['07:12', '07:13', '07:13', '21:48'];
	// the photo he sent of the new roof: the same goat as in March (only when money went missing)
	const photoH = gap0 > 0 ? 230 : 0;
	let by = colTop + 116;
	bubbles.forEach((t, k) => {
		font(g, 500, 26, FONT);
		const lines = wrap(g, t, colW - 100, 3);
		const bh = lines.length * 34 + 44;
		if (by + bh > colTop + colH - 20) return;
		g.fillStyle = '#202c33';
		roundRect(g, L + 22, by, colW - 60, bh, 16);
		g.fill();
		// the tail, top left: a message to you, not from you
		g.beginPath();
		g.moveTo(L + 22, by + 16);
		g.lineTo(L + 8, by);
		g.lineTo(L + 36, by);
		g.closePath();
		g.fill();
		g.fillStyle = '#e9edef';
		font(g, 500, 26, FONT);
		lines.forEach((ln, i) => g.fillText(ln, L + 40, by + 36 + i * 34));
		g.fillStyle = '#8696a0';
		g.textAlign = 'right';
		font(g, 500, 17, FONT);
		g.fillText(times[k], L + colW - 52, by + bh - 12);
		g.textAlign = 'left';
		by += bh + 14;
		if (k === 2 && photoH && by + photoH <= colTop + colH - 20) {
			goatPhoto(g, L + 22, by, colW - 60, photoH - 14);
			by += photoH;
		}
	});
	g.restore();
	// right: the lawyer's paper
	const RX = L + colW + 30;
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.38)';
	g.shadowBlur = 26;
	g.fillStyle = '#f6f2e6';
	roundRect(g, RX, colTop, colW, colH, 10);
	g.fill();
	g.restore();
	g.fillStyle = '#1f2a22';
	g.textAlign = 'left';
	fit(g, 'THE LAWYER FOUND', 900, 32, colW - 50, SERIF, 16);
	g.fillText('THE LAWYER FOUND', RX + 26, colTop + 58);
	rule(g, RX + 26, colTop + 78, colW - 52, '#1f2a22');
	field(g, 'Collected', money(b.found), RX + 26, colTop + 108, colW - 52, '#1f2a22', '#5d6455', 44);
	field(g, 'Reported', money(b.said), RX + 26, colTop + 218, colW - 52, '#1f2a22', '#5d6455', 36);
	const gap = Math.max(0, b.found - b.said);
	if (gap) {
		field(g, 'Missing', money(gap), RX + 26, colTop + 318, colW - 52, '#c0262d', '#5d6455', 44);
		if (gap < LAWYER_FEE) {
			g.fillStyle = '#5d6455';
			font(g, 'italic 500', 22, SERIF);
			wrap(g, 'The lawyer cost more than Uncle took. Family business.', colW - 52, 3).forEach((ln, i) => g.fillText(ln, RX + 26, colTop + 442 + i * 28));
		}
	} else {
		// an honest uncle: the verdict, and what you owe him now
		field(g, 'Verdict', 'CLEARED', RX + 26, colTop + 318, colW - 52, '#1d6b45', '#5d6455', 44);
		g.fillStyle = '#1f2a22';
		font(g, 'italic 600', 24, SERIF);
		wrap(g, 'You owe Uncle an apology.', colW - 52, 2).forEach((ln, i) => g.fillText(ln, RX + 26, colTop + 442 + i * 30));
	}
	if (b.camry) {
		// a Camry, in profile, captioned
		const cy = colTop + colH - 170, x0 = RX + 50, w = colW - 100;
		g.save();
		g.fillStyle = '#9ca3af';
		roundRect(g, x0, cy, w, 60, 18);
		g.fill();
		roundRect(g, x0 + w * 0.22, cy - 40, w * 0.5, 50, 16);
		g.fill();
		g.fillStyle = '#1f2937';
		for (const wx of [x0 + w * 0.22, x0 + w * 0.78]) {
			g.beginPath();
			g.arc(wx, cy + 62, 24, 0, Math.PI * 2);
			g.fill();
		}
		g.fillStyle = '#c0262d';
		g.textAlign = 'center';
		fit(g, '"God did."', 'italic 800', 34, w, HANDS[1], 16);
		g.fillText('"God did."', x0 + w / 2, cy + 130);
		g.restore();
	}
	stampOn(f, stampLayer({ text: 'AUDITED', sub: shortDate(l.at), color: '#c0262d', cx: RX + colW / 2, cy: colTop + 580, w: 300, h: 130, seed: l.id, angle: deg(-9) }));
}

// ---------------------------------------------------------------- fork: Japa or Landlord? (PROPERTY-SPEC §4.5)

/** a car in profile, flat: the fork card's "and a Corolla" */
function carGlyph(g: G, x: number, y: number, w: number, body: string) {
	g.save();
	g.fillStyle = body;
	roundRect(g, x, y, w, w * 0.22, w * 0.07);
	g.fill();
	roundRect(g, x + w * 0.2, y - w * 0.14, w * 0.5, w * 0.18, w * 0.06);
	g.fill();
	g.fillStyle = 'rgba(255,255,255,0.75)';
	roundRect(g, x + w * 0.26, y - w * 0.1, w * 0.18, w * 0.1, w * 0.02);
	g.fill();
	roundRect(g, x + w * 0.47, y - w * 0.1, w * 0.18, w * 0.1, w * 0.02);
	g.fill();
	g.fillStyle = '#111827';
	for (const k of [0.22, 0.78]) {
		g.beginPath();
		g.arc(x + w * k, y + w * 0.22, w * 0.085, 0, Math.PI * 2);
		g.fill();
	}
	g.restore();
}
/** Boarding pass on the left, the keys on the right, the same money under both: SAME MONEY. CHOOSE. */
function drawFork(f: Frame, d: ForkData, me: CardMe) {
	const g = f.g;
	const oy = f.oy;
	const L = M + 6, R = W - M - 6, TW = R - L;
	const home = CITY[d.city] ?? CITY.lagos;
	const dest = DEST[d.dest] ?? DEST.uk;
	g.textAlign = 'center';
	g.fillStyle = '#ffffff';
	fit(g, 'JAPA OR LANDLORD?', 900, 84, TW, FONT, 40);
	g.fillText('JAPA OR LANDLORD?', W / 2, oy + 100);
	g.fillStyle = f.theme.accent;
	const amount = `${money(d.totalNaira)} at today's rate`;
	fit(g, amount, 800, 42, TW, FONT, 22);
	g.fillText(amount, W / 2, oy + 156);
	const top = oy + 196, colW = (TW - 36) / 2, colH = 760;
	const ink = '#14181f', muted = '#667085';
	// left: the boarding pass
	const LX = L;
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.42)';
	g.shadowBlur = 30;
	g.shadowOffsetY = 12;
	g.fillStyle = '#fbfaf6';
	roundRect(g, LX, top, colW, colH, 22);
	g.fill();
	g.restore();
	g.save();
	roundRect(g, LX, top, colW, colH, 22);
	g.clip();
	g.fillStyle = '#b3242a';
	g.fillRect(LX, top, colW, 112);
	g.restore();
	g.fillStyle = '#ffffff';
	g.textAlign = 'left';
	fit(g, 'BOARDING PASS', 900, 36, colW - 120, FONT, 18);
	g.fillText('BOARDING PASS', LX + 30, top + 52);
	g.globalAlpha = 0.9;
	fit(g, `${home.code} → ${dest.code} · one way`, 700, 26, colW - 120, FONT, 14);
	g.fillText(`${home.code} → ${dest.code} · one way`, LX + 30, top + 88);
	g.globalAlpha = 1;
	paperPlane(g, LX + colW - 56, top + 56, 64, '#ffffff');
	g.fillStyle = ink;
	const visa = d.visa.replace(/^a /, '').replace(/^./, (c) => c.toUpperCase());
	const vw = fitWrap(g, visa, { weight: 800, size: 40, min: 24, family: FONT, max: colW - 60, maxLines: 2, lead: 1.1 });
	vw.lines.forEach((ln, i) => g.fillText(ln, LX + 30, top + 168 + i * vw.lineH));
	let y = top + 168 + vw.lines.length * vw.lineH + 18;
	for (const part of d.parts.slice(0, 5)) {
		g.fillStyle = muted;
		fit(g, part.label, 600, 26, colW * 0.55, FONT, 16);
		g.fillText(clip(g, part.label, colW * 0.55), LX + 30, y);
		g.fillStyle = ink;
		g.textAlign = 'right';
		fit(g, money(part.naira), 800, 28, colW * 0.4, FONT, 16);
		g.fillText(money(part.naira), LX + colW - 30, y);
		g.textAlign = 'left';
		y += 52;
	}
	g.fillStyle = '#e5e7eb';
	g.fillRect(LX + 30, top + colH - 150, colW - 60, 2);
	barcode(g, LX + 30, top + colH - 120, colW - 60, 58, ink, seeded(`fork:${me.handle}:${d.totalNaira}`));
	g.fillStyle = muted;
	font(g, 700, 18, FONT);
	spaced(g, `PASSENGER ${at(me.handle).toUpperCase()}`, LX + 30, top + colH - 30, 2);
	// right: the keys
	const RX = L + colW + 36;
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.42)';
	g.shadowBlur = 30;
	g.shadowOffsetY = 12;
	g.fillStyle = '#f1ecd9';
	roundRect(g, RX, top, colW, colH, 22);
	g.fill();
	g.restore();
	g.save();
	roundRect(g, RX, top, colW, colH, 22);
	g.clip();
	g.fillStyle = '#1d6b45';
	g.fillRect(RX, top, colW, 112);
	g.restore();
	g.fillStyle = '#ffffff';
	fit(g, 'KEYS', 900, 36, colW - 120, FONT, 18);
	g.fillText('KEYS', RX + 30, top + 52);
	g.globalAlpha = 0.9;
	fit(g, `${home.name} · yours`, 700, 26, colW - 120, FONT, 14);
	g.fillText(clip(g, `${home.name} · yours`, colW - 120), RX + 30, top + 88);
	g.globalAlpha = 1;
	keysGlyph(g, RX + colW - 70, top + 34, 0.55, deg(-20));
	houseSketch(g, RX + colW / 2, top + 330, colW * 0.46, ink, '#e6d9b8');
	g.fillStyle = ink;
	const homeName = d.listing?.name ?? 'A plot of land and a long story';
	const hw = fitWrap(g, homeName, { weight: 800, size: 36, min: 22, family: FONT, max: colW - 60, maxLines: 2, lead: 1.1 });
	hw.lines.forEach((ln, i) => g.fillText(ln, RX + 30, top + 400 + i * hw.lineH));
	let ry = top + 400 + hw.lines.length * hw.lineH + 10;
	if (d.listing) {
		g.fillStyle = muted;
		fit(g, `${money(d.listing.total)} all in`, 700, 28, colW - 60, FONT, 16);
		g.fillText(`${money(d.listing.total)} all in`, RX + 30, ry);
		ry += 60;
	}
	if (d.car) {
		carGlyph(g, RX + 30, ry + 22, 150, '#64748b');
		g.fillStyle = ink;
		fit(g, `+ ${d.car.name}`, 800, 30, colW - 220, FONT, 16);
		g.fillText(clip(g, `+ ${d.car.name}`, colW - 220), RX + 196, ry + 30);
		g.fillStyle = muted;
		fit(g, money(d.car.price), 700, 24, colW - 220, FONT, 14);
		g.fillText(money(d.car.price), RX + 196, ry + 64);
		ry += 110;
	}
	if (d.restNaira > 0) {
		g.fillStyle = muted;
		fit(g, `+ ${money(d.restNaira)} change`, 700, 26, colW - 60, FONT, 14);
		g.fillText(`+ ${money(d.restNaira)} change`, RX + 30, Math.min(ry + 10, top + colH - 40));
	}
	// OR, in the gap
	g.save();
	g.fillStyle = f.theme.accent;
	g.beginPath();
	g.arc(W / 2, top + colH / 2, 46, 0, Math.PI * 2);
	g.fill();
	g.fillStyle = '#1b1410';
	g.textAlign = 'center';
	font(g, 900, 38, FONT);
	g.fillText('OR', W / 2, top + colH / 2 + 14);
	g.restore();
	// the verdict
	g.textAlign = 'center';
	g.fillStyle = '#ffffff';
	fit(g, 'SAME MONEY. CHOOSE.', 900, 76, TW, FONT, 36);
	g.fillText('SAME MONEY. CHOOSE.', W / 2, top + colH + 104);
	g.textAlign = 'left';
}

// ---------------------------------------------------------------- sign: THIS HOUSE IS NOT FOR SALE (PROPERTY-SPEC §0.2 item 9)

/** a block wall by a gate, the red stencil on it, a drip or two; your handle painted small as the owner */
function drawSign(f: Frame, d: SignData, me: CardMe) {
	const g = f.g;
	const oy = f.oy;
	const rnd = seeded(`sign:${me.handle}:${d.name}`);
	const red = '#c4262c';
	// the wall: cement blocks, a coping on top, a gate post on the right
	const X = 24, Y = oy + 40, WW = W - 48, WH = BOX_H - FOOT_H - 70;
	g.save();
	g.fillStyle = '#d8d1c2';
	roundRect(g, X, Y, WW, WH, 10);
	g.fill();
	g.clip();
	const bh = 92, bw = 210;
	for (let r = 0; r * bh < WH; r++)
		for (let c = -1; c * bw < WW + bw; c++) {
			const bx = X + c * bw + (r % 2 ? bw / 2 : 0), by = Y + r * bh;
			g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.05})`;
			g.fillRect(bx + 4, by + 4, bw - 8, bh - 8);
		}
	g.strokeStyle = 'rgba(80,70,55,0.35)';
	g.lineWidth = 3;
	for (let r = 0; r * bh < WH; r++) {
		g.beginPath();
		g.moveTo(X, Y + r * bh);
		g.lineTo(X + WW, Y + r * bh);
		g.stroke();
		for (let c = -1; c * bw < WW + bw; c++) {
			const bx = X + c * bw + (r % 2 ? bw / 2 : 0);
			g.beginPath();
			g.moveTo(bx, Y + r * bh);
			g.lineTo(bx, Y + (r + 1) * bh);
			g.stroke();
		}
	}
	// grime at the foot of the wall
	for (let i = 0; i < 120; i++) {
		g.fillStyle = `rgba(90,70,40,${0.04 + rnd() * 0.08})`;
		g.fillRect(X + rnd() * WW, Y + WH - 90 + rnd() * 90, 6 + rnd() * 40, 2 + rnd() * 10);
	}
	g.fillStyle = '#b9b09d';
	g.fillRect(X, Y, WW, 26);
	g.restore();
	// the stencil: each line drawn on its own layer with the stencil's bridges cut through the letters, then
	// sprayed onto the wall; paint runs down from the bottom of the letters
	const STENCIL = `"Courier New", ${MONO}`;
	const spray = (text: string, size: number, min: number, cx: number, baseline: number, maxW: number) => {
		fit(g, text, 900, size, maxW, STENCIL, min);
		const tw = Math.ceil(g.measureText(text).width);
		const fs = Number(/(\d+)px/.exec(g.font)?.[1] ?? size);
		const L2 = canvas(tw + 20, Math.ceil(fs * 1.3));
		const l = L2.g;
		l.font = g.font;
		l.fillStyle = red;
		l.textBaseline = 'alphabetic';
		l.fillText(text, 10, Math.round(fs * 1.02));
		l.globalCompositeOperation = 'destination-out';
		l.fillRect(0, Math.round(fs * 0.6), tw + 20, Math.max(3, Math.round(fs * 0.035)));
		g.save();
		g.globalAlpha = 0.92;
		g.drawImage(L2.c, cx - tw / 2 - 10, baseline - Math.round(fs * 1.02));
		g.restore();
		g.fillStyle = red;
		for (let i = 0; i < Math.max(2, Math.round(tw / 160)); i++) {
			const x = cx - tw / 2 + 8 + rnd() * (tw - 16), len = 14 + rnd() * 46;
			g.fillRect(x, baseline - 2, 4, len);
			g.beginPath();
			g.arc(x + 2, baseline - 2 + len, 4, 0, Math.PI * 2);
			g.fill();
		}
	};
	g.save();
	g.translate(W / 2, Y + 360);
	g.rotate(deg(-2.2));
	['THIS HOUSE', 'IS NOT', 'FOR SALE'].forEach((ln, i) => spray(ln, 150, 60, 0, i * 160 - 140, WW - 120));
	spray('BEWARE OF 419', 70, 30, 0, 3 * 160 - 110, WW - 200);
	g.restore();
	// the owner, in a smaller hand
	g.save();
	g.translate(X + WW - 60, Y + WH - 70);
	g.rotate(deg(-3));
	g.fillStyle = red;
	g.textAlign = 'right';
	const owner = `OWNER: ${at(me.handle).toUpperCase()}. ${d.area.toUpperCase()}.`;
	fit(g, owner, 'italic 800', 44, WW - 140, HANDS[1], 20);
	g.fillText(clip(g, owner, WW - 140), 0, 0);
	g.restore();
}

// ---------------------------------------------------------------- fx: breaking news

function drawFx(f: Frame, l: Letter, me: CardMe) {
	const g = f.g;
	const oy = f.oy;
	const L = M + 10, R = W - M - 10, TW = R - L;
	// channel bar
	g.fillStyle = '#d61f26';
	roundRect(g, L, oy + 44, 250, 64, 8);
	g.fill();
	g.fillStyle = '#ffffff';
	font(g, 900, 36, FONT);
	g.textAlign = 'left';
	spaced(g, 'BREAKING', L + 22, oy + 90, 3);
	g.fillStyle = 'rgba(255,255,255,0.85)';
	fit(g, 'JAPA 24 · News of Your Dreams', 700, 28, TW - 300, FONT, 14);
	g.fillText('JAPA 24 · News of Your Dreams', L + 274, oy + 88);
	g.fillStyle = '#ef4444';
	g.beginPath();
	g.arc(R - 12, oy + 78, 10, 0, Math.PI * 2);
	g.fill();
	// headline, the money panel and the anchor's quote, centred (a little high) between the bar and the ticker
	const ty = oy + BOX_H - FOOT_H - 92;
	const head = smart(fictional(l.who || 'Central Bank of Your Dreams floats the naira'));
	const hw = fitWrap(g, head, { weight: 900, size: 92, min: 44, family: FONT, max: TW, maxLines: 3, maxH: 300, lead: 1.04 });
	// the anchor's quote; a trailing emoji sits after the closing quote mark, not inside it
	const [said, emo] = l.line ? splitEmoji(l.line) : ['', ''];
	const q = said ? fitWrap(g, smart(`“${unquote(said)}”${emo ? ` ${emo}` : ''}`), { weight: 'italic 600', size: 36, min: 22, family: FONT, max: TW, maxLines: 4, maxH: 190, lead: 1.25 }) : null;
	const total = hw.height + 50 + 300 + (q ? 50 + q.height : 0);
	const top = oy + 140 + Math.max(0, (ty - 30 - (oy + 140) - total) * 0.4);
	g.fillStyle = '#ffffff';
	font(g, 900, hw.size, FONT);
	hw.lines.forEach((ln, i) => fillK(g, ln, L, top + hw.size * 0.92 + i * hw.lineH));
	// the money, before and after
	const ext = l as Letter & { before?: number; after?: number };
	const cur = l.cur ?? 'GBP';
	const py = top + hw.height + 50;
	g.fillStyle = 'rgba(255,255,255,0.08)';
	roundRect(g, L, py, TW, 300, 22);
	g.fill();
	g.fillStyle = f.theme.accent;
	font(g, 700, 20, FONT);
	spaced(g, 'MY PROOF OF FUNDS', L + 30, py + 46, 3);
	if (ext.before !== undefined && ext.after !== undefined) {
		const half = (TW - 60) / 2 - 40;
		g.fillStyle = 'rgba(255,255,255,0.7)';
		fit(g, money(ext.before, cur), 800, 70, half, FONT, 28);
		const bw = g.measureText(money(ext.before, cur)).width;
		g.fillText(money(ext.before, cur), L + 30, py + 150);
		g.fillRect(L + 26, py + 128, bw + 8, 5);
		font(g, 600, 24, FONT);
		g.fillText('at breakfast', L + 30, py + 196);
		g.fillStyle = '#ffffff';
		font(g, 800, 64, FONT);
		g.fillText('→', L + 30 + half + 4, py + 146);
		g.fillStyle = '#f87171';
		fit(g, money(ext.after, cur), 900, 80, half, FONT, 28);
		g.fillText(money(ext.after, cur), L + 30 + half + 80, py + 154);
		font(g, 600, 24, FONT);
		g.fillText('at lunch', L + 30 + half + 80, py + 196);
	} else {
		const loss = l.amount !== undefined ? money(-Math.abs(l.amount), cur) : '−a lot';
		g.fillStyle = '#f87171';
		fit(g, loss, 900, 120, TW - 60, FONT, 40);
		g.fillText(loss, L + 30, py + 172);
		g.fillStyle = 'rgba(255,255,255,0.75)';
		font(g, 600, 26, FONT);
		g.fillText('before lunch. I did nothing.', L + 30, py + 220);
	}
	// a falling line
	const cx0 = L + 30, cx1 = R - 30, cy0 = py + 236, cy1 = py + 284;
	g.save();
	g.strokeStyle = '#f87171';
	g.lineWidth = 4;
	g.lineJoin = 'round';
	g.beginPath();
	const rnd = seeded(l.id);
	for (let i = 0; i <= 24; i++) {
		const t = i / 24;
		const yy = cy0 + (cy1 - cy0) * Math.pow(t, 1.6) + (rnd() - 0.5) * 14;
		if (i) g.lineTo(cx0 + (cx1 - cx0) * t, yy);
		else g.moveTo(cx0, yy);
	}
	g.stroke();
	g.restore();
	// the caption as the anchor's quote
	if (q) {
		g.fillStyle = 'rgba(255,255,255,0.92)';
		font(g, 'italic 600', q.size, FONT);
		q.lines.forEach((ln, i) => fillK(g, ln, L, py + 350 + q.size * 0.92 + i * q.lineH));
	}
	// ticker
	g.fillStyle = '#facc15';
	g.fillRect(0, ty, W, 62);
	g.fillStyle = '#d61f26';
	g.fillRect(0, ty, 150, 62);
	g.fillStyle = '#ffffff';
	font(g, 900, 26, FONT);
	g.fillText('LIVE', 40, ty + 41);
	g.fillStyle = '#111111';
	font(g, 800, 26, FONT);
	g.save();
	g.beginPath();
	g.rect(150, ty, W - 150, 62);
	g.clip();
	// the payoff first: the ticker runs off the edge of the screen
	fillK(g, `${at(me.handle)} IS FINE (NOT FINE) · NAIRA ▼ · MY POF ▼ · UNCLE: “I told you” ▲ · MY VIBES ▼`, 172, ty + 41);
	g.restore();
	// the ticker runs on past the edge of the screen; fade it out instead of cutting a word
	for (let i = 0; i < 8; i++) {
		g.fillStyle = '#facc15';
		g.globalAlpha = (i + 1) / 8;
		g.fillRect(W - 120 + i * 15, ty, 15, 62);
	}
	g.globalAlpha = 1;
}

// ---------------------------------------------------------------- forbes: the magazine cover

async function drawForbes(f: Frame, d: ForbesData, me: CardMe, big: Face) {
	const g = f.g;
	const P = { x: M, y: f.oy + 26, w: W - 2 * M, h: BOX_H - 26 - FOOT_H - 18 };
	const bandH = 170;
	const bandY = P.y + P.h - bandH;
	g.save();
	g.shadowColor = 'rgba(0,0,0,0.45)';
	g.shadowBlur = 36;
	g.shadowOffsetY = 14;
	g.fillStyle = '#f2ece0';
	g.fillRect(P.x, P.y, P.w, P.h);
	g.restore();
	g.save();
	g.beginPath();
	g.rect(P.x, P.y, P.w, P.h);
	g.clip();
	// a gold sunburst behind the cover star
	const cx = P.x + P.w * 0.66, cy = bandY - 300;
	stepGlow(g, cx, cy, 620, '#facc15', 0.5, 10);
	g.globalAlpha = 0.18;
	g.fillStyle = '#d97706';
	for (let i = 0; i < 24; i++) {
		const a0 = (i / 24) * Math.PI * 2, a1 = a0 + Math.PI / 48;
		g.beginPath();
		g.moveTo(cx, cy);
		g.lineTo(cx + 1400 * Math.cos(a0), cy + 1400 * Math.sin(a0));
		g.lineTo(cx + 1400 * Math.cos(a1), cy + 1400 * Math.sin(a1));
		g.closePath();
		g.fill();
	}
	g.globalAlpha = 1;
	// the cover star stands on the name band, so the cut at the shoulders is hidden behind it
	const img = await big;
	const s = 600;
	if (img) g.drawImage(img, cx - s / 2, bandY - s + 4, s, s);
	else flatFace(g, me.look, cx, bandY - 250, 240);
	g.fillStyle = '#111111';
	g.fillRect(P.x, bandY, P.w, bandH);
	g.restore();
	// masthead
	const L = P.x + 40, R = P.x + P.w - 40;
	g.fillStyle = '#111111';
	g.textAlign = 'left';
	font(g, 800, 30, FONT);
	spaced(g, 'JAPA', L + 4, P.y + 64, 10);
	fit(g, 'RICH LIST', 900, 200, P.w - 80, SERIF, 80);
	g.fillText('RICH LIST', L - 4, P.y + 236);
	g.fillStyle = '#b91c1c';
	g.fillRect(L, P.y + 258, P.w - 80, 46);
	g.fillStyle = '#ffffff';
	// the same number the board shows on your row
	const strap = `THE DIASPORA MONEY ISSUE${d.score !== undefined ? ` · SCORE ${d.score.toLocaleString('en-NG')}` : ''}`;
	fit(g, strap, 800, 22, P.w - 110, FONT, 12);
	g.fillText(strap, L + 16, P.y + 289);
	// the rank and the cover lines, in the column left of the cover star, shrunk together to fit above the band
	const colW = 390;
	const rank = String(d.rank);
	const blocks: Block[] = [
		{
			h: (s) => 230 * s,
			draw: (y, s) => {
				// the "#" set small at the top left of the numeral, touching it
				g.fillStyle = '#111111';
				g.textAlign = 'left';
				font(g, 900, Math.round(76 * s), SERIF);
				const hashW = g.measureText('#').width;
				const rs = fit(g, rank, 900, Math.round(220 * s), colW - hashW - 8, SERIF, 40);
				g.fillText(rank, L + hashW + 6, y + 196 * s);
				font(g, 900, Math.round(Math.min(76 * s, rs * 0.42)), SERIF);
				g.fillText('#', L, y + 196 * s - rs * 0.36);
			}
		}
	];
	// the car's nickname keeps its quotes and gets its own line, so it is never cut or split
	const m = /^(.*?)\s*\(\s*["“](.+?)["”]\s*\)\s*$/.exec(d.car);
	const car = d.nick ? d.car : m ? m[1] : d.car;
	const nick = d.nick ?? m?.[2];
	const lines: [string, string, string?][] = [['NET WORTH', d.netWorth], ['SENT HOME', d.sentHome], ['DRIVES', car, nick], ['LIVES IN', `${d.flag} ${d.city}`], ...(d.houses ? [['HOUSES', d.houses.replace(/^Houses:\s*/, '')] as [string, string]] : [])];
	for (const [k, v, sub] of lines) {
		const val = textBlock(g, v, { x: L, w: colW, size: 40, weight: 800, family: FONT, color: '#111111', maxLines: 2, lead: 1.08 });
		const subH = (s: number) => (sub ? 40 * s : 0);
		blocks.push({
			gap: 22,
			h: (s) => 30 * s + val.h(s) + subH(s),
			draw: (y, s) => {
				g.fillStyle = '#b91c1c';
				g.textAlign = 'left';
				font(g, 800, Math.round(20 * s), FONT);
				spaced(g, k, L, y + 20 * s, 3);
				val.draw(y + 30 * s, s);
				if (sub) {
					g.fillStyle = '#7c2d12';
					const t = `“${sub}”`;
					fit(g, t, 'italic 800', Math.round(32 * s), colW, FONT, 16);
					g.fillText(t, L, y + 30 * s + val.h(s) + 32 * s);
				}
			}
		});
	}
	flow(g, blocks, P.y + 330, bandY - 22, 0.55, 30);
	// the name band
	g.fillStyle = '#ffffff';
	fit(g, `${at(me.handle)}`, 900, 72, P.w - 80 - 190, FONT, 30);
	fillK(g, at(me.handle), L, bandY + 86);
	g.fillStyle = '#d6d3d1';
	fit(g, '“Mummy, I have made it (in a game).”', 'italic 600', 28, P.w - 80 - 190, SERIF, 14);
	g.fillText('“Mummy, I have made it (in a game).”', L, bandY + 134);
	g.fillStyle = '#ffffff';
	g.fillRect(R - 160, bandY + 30, 160, 100);
	barcode(g, R - 150, bandY + 40, 140, 62, '#111111', seeded(me.handle));
	g.fillStyle = '#111111';
	g.textAlign = 'center';
	fit(g, 'NOT FOR SALE', 700, 15, 140, MONO, 10);
	g.fillText('NOT FOR SALE', R - 80, bandY + 122);
	g.textAlign = 'left';
}

// ---------------------------------------------------------------- score: the /score result

const asList = (x: string[] | string | undefined) => (Array.isArray(x) ? x : x ? [x] : []).filter(Boolean);
function chipRow(g: G, items: { text: string; bg: string; fg: string }[], x: number, y: number, maxW: number, maxRows = 3): number {
	let cx = x, cy = y;
	const h = 60, gap = 14;
	let rows = 1;
	for (const it of items) {
		font(g, 700, 26, FONT);
		const t = clip(g, it.text, maxW - 48);
		const w = g.measureText(t).width + 48;
		if (cx + w > x + maxW && cx > x) {
			if (rows >= maxRows) break;
			cx = x;
			cy += h + gap;
			rows++;
		}
		g.fillStyle = it.bg;
		roundRect(g, cx, cy, w, h, h / 2);
		g.fill();
		g.fillStyle = it.fg;
		g.fillText(t, cx + 24, cy + 40);
		cx += w + gap;
	}
	return cy + h;
}

function drawScore(f: Frame, d: ScoreData) {
	const g = f.g;
	const oy = f.oy;
	const L = M + 20, R = W - M - 20, TW = R - L, cx = W / 2;
	const jpi = Math.max(0, Math.min(100, Math.round(d.jpi)));
	g.textAlign = 'center';
	g.fillStyle = 'rgba(255,255,255,0.85)';
	font(g, 800, 26, FONT);
	spaced(g, 'JAPA PROBABILITY INDEX', cx, oy + 70, 5, 'center');
	const c = d.country ? COUNTRY[d.country.toLowerCase()] : undefined;
	const who = d.name?.trim() ? `${d.name.trim().slice(0, 16)}’s score` : 'My Japa Score';
	const sub = `${who}${c ? ` · Japa-ing from ${c.flag} ${c.name}` : ''}`;
	g.fillStyle = f.theme.accent;
	fit(g, sub, 600, 30, TW, FONT, 16);
	g.fillText(clip(g, sub, TW), cx, oy + 114);
	// the band is the joke, so it is the headline
	g.fillStyle = '#ffffff';
	const band = smart(d.band);
	const bh = fitWrap(g, band, { weight: 900, size: 86, min: 40, family: FONT, max: TW, maxLines: 2, maxH: 190, lead: 1.06 });
	const by = oy + 150 + Math.max(0, (190 - bh.height) / 2);
	bh.lines.forEach((ln, i) => fillK(g, ln, cx, by + bh.size * 0.9 + i * bh.lineH));
	// the gauge
	const gy = oy + 592, r = 200;
	const a0 = Math.PI * 0.8, a1 = Math.PI * 2.2;
	const aEnd = a0 + ((a1 - a0) * Math.max(3, jpi)) / 100;
	g.save();
	g.lineCap = 'round';
	g.lineWidth = 40;
	g.strokeStyle = 'rgba(255,255,255,0.14)';
	g.beginPath();
	g.arc(cx, gy, r, a0, a1);
	g.stroke();
	const grad = g.createLinearGradient(cx - r, 0, cx + r, 0);
	grad.addColorStop(0, '#ef4444');
	grad.addColorStop(0.5, '#facc15');
	grad.addColorStop(1, '#22c55e');
	g.strokeStyle = grad;
	g.beginPath();
	g.arc(cx, gy, r, a0, aEnd);
	g.stroke();
	// the needle's knob sits on the end of the coloured arc
	g.fillStyle = '#ffffff';
	g.beginPath();
	g.arc(cx + r * Math.cos(aEnd), gy + r * Math.sin(aEnd), 14, 0, Math.PI * 2);
	g.fill();
	g.restore();
	g.fillStyle = '#ffffff';
	g.textAlign = 'center';
	font(g, 900, 150, FONT);
	const nw = g.measureText(String(jpi)).width;
	g.fillText(String(jpi), cx - 26, gy + 52);
	font(g, 800, 64, FONT);
	g.textAlign = 'left';
	g.fillText('%', cx - 26 + nw / 2 + 6, gy + 46);
	g.textAlign = 'center';
	// a challenge result: both scores, which is the picture friends send back
	let ry = oy + 770;
	if (typeof d.vs === 'number') {
		const vs = Math.max(0, Math.min(100, Math.round(d.vs)));
		const line = `Me ${jpi} %  ·  my friend ${vs} %`;
		font(g, 800, 36, FONT);
		const pw = Math.min(TW, g.measureText(line).width + 64);
		g.fillStyle = '#ffffff';
		roundRect(g, cx - pw / 2, oy + 750, pw, 64, 32);
		g.fill();
		g.fillStyle = '#064e3b';
		fit(g, line, 800, 36, pw - 48, FONT, 18);
		g.fillText(line, cx, oy + 795);
		const diff = jpi - vs;
		const verdict = diff > 0 ? `I won by ${diff}. Send it back 😏` : diff === 0 ? 'Same score. Japa together? 🤝' : `My friend wins by ${-diff}. The village people are laughing 🫠`;
		g.fillStyle = f.theme.accent;
		fit(g, verdict, 700, 28, TW, FONT, 16);
		g.fillText(verdict, cx, oy + 852);
		ry = oy + 876;
	}
	// route: the box grows with a two-line route
	const rt = fitWrap(g, smart(d.route), { weight: 800, size: 40, min: 22, family: FONT, max: TW - 60, maxLines: 2, maxH: 92, lead: 1.12 });
	const boxH = Math.max(140, 64 + rt.height + 22);
	g.fillStyle = 'rgba(255,255,255,0.1)';
	roundRect(g, L, ry, TW, boxH, 24);
	g.fill();
	g.fillStyle = f.theme.accent;
	font(g, 700, 20, FONT);
	g.textAlign = 'left';
	spaced(g, 'RECOMMENDED ROUTE', L + 30, ry + 44, 3);
	g.fillStyle = '#ffffff';
	font(g, 800, rt.size, FONT);
	rt.lines.forEach((ln, i) => fillK(g, ln, L + 30, ry + 58 + rt.size * 0.92 + i * rt.lineH));
	// chips
	const chips = [
		...asList(d.strengths).map((t) => ({ text: smart(t), bg: 'rgba(187,247,208,0.95)', fg: '#064e3b' })),
		...asList(d.wahala).map((t) => ({ text: smart(t), bg: 'rgba(254,215,170,0.95)', fg: '#7c2d12' }))
	];
	const cy0 = ry + boxH + 22;
	const room = oy + BOX_H - FOOT_H - 6 - cy0;
	chipRow(g, chips, L, cy0, TW, Math.max(1, Math.min(3, Math.floor((room + 14) / 74))));
	g.textAlign = 'left';
}

// ---------------------------------------------------------------- the public API

const DRAW: Record<Letter['kind'], (f: Frame, l: Letter, me: CardMe) => void> = {
	granted: drawDecision,
	refused: drawDecision,
	scammed: drawAffidavit,
	deported: drawPass,
	turnedBack: drawPass,
	landed: drawLanded,
	fx: drawFx,
	quit: drawQuit,
	keys: drawKeys,
	bayo: drawBayo
};

async function paintLetter(letter: Letter, me: CardMe, format: CardFormat, hold?: Layer[]): Promise<{ c: HTMLCanvasElement; face: boolean }> {
	const face = faceOf(me, 240, me.faceMs ?? 2500);
	await fontsReady();
	const f = frame(format, letter.kind, letter.id, hold);
	DRAW[letter.kind](f, letter, me);
	return { c: f.c, face: await footer(f, me, face, PAPER_FOOT[letter.kind]) };
}
async function paintForbes(data: ForbesData, me: CardMe, format: CardFormat): Promise<HTMLCanvasElement> {
	const big = faceOf(me, 600, Math.max(4000, me.faceMs ?? 0));
	await fontsReady();
	const f = frame(format, 'forbes', `forbes:${me.handle}:${data.rank}`);
	await drawForbes(f, data, me, big);
	// the cover star is the face: the footer does not repeat it
	await footer(f, me, null);
	return f.c;
}
/** the two house cards that are not letters: the fork and the sign (a footer with your face, like a letter) */
async function paintHouse(src: Extract<ShareSource, { type: 'fork' | 'sign' }>, format: CardFormat): Promise<HTMLCanvasElement> {
	const face = faceOf(src.me, 240, src.me.faceMs ?? 2500);
	await fontsReady();
	const f = frame(format, src.type, `${src.type}:${src.me.handle}:${src.data.line}`);
	if (src.type === 'fork') drawFork(f, src.data, src.me);
	else drawSign(f, src.data, src.me);
	await footer(f, src.me, face, src.type === 'fork' ? 'Not financial advice. Made in Japa, a game.' : 'Not a real listing. Made in Japa, a game.');
	return f.c;
}
async function paintScore(data: ScoreData, format: CardFormat, host?: string): Promise<HTMLCanvasElement> {
	await fontsReady();
	const f = frame(format, 'score', `score:${data.jpi}:${data.route}:${data.vs ?? ''}`);
	drawScore(f, data);
	await footer(f, { handle: '', host }, null, 'For fun. Not immigration advice. Japa is a game.');
	return f.c;
}

/** the letter, affidavit, boarding pass, passport page or news card for `letter` */
export async function renderCard(letter: Letter, me: CardMe, format: CardFormat): Promise<Blob> {
	return toBlob((await paintLetter(letter, me, format)).c);
}

/** the Japa Rich List cover for your own row on the board */
export async function renderForbesCard(data: ForbesData, me: CardMe, format: CardFormat): Promise<Blob> {
	return toBlob(await paintForbes(data, me, format));
}

/** the /score result. No portrait and no WebGL */
export async function renderScoreCard(data: ScoreData, format: CardFormat, host?: string): Promise<Blob> {
	return toBlob(await paintScore(data, format, host));
}

/** the drawn canvas, before encoding (for timing and for callers that want a preview) */
export async function paintSource(src: ShareSource, format: CardFormat): Promise<HTMLCanvasElement> {
	if (src.type === 'score') return paintScore(src.data, format, src.host);
	if (src.type === 'forbes') return paintForbes(src.data, src.me, format);
	if (src.type === 'fork' || src.type === 'sign') return paintHouse(src, format);
	if (src.type === 'brag') return import('./bragCard.ts').then((m) => m.paintBrag(src.data, src.me, format));
	return (await paintLetter(src.letter, src.me, format)).c;
}

export async function renderSource(src: ShareSource, format: CardFormat): Promise<Blob> {
	return toBlob(await paintSource(src, format));
}

/**
 * A Moment's hero: the post (4:5) card for `letter`, drawn without its verdict stamps, which come
 * back as layers (in 1080×1350 card pixels) so the Moment can stamp them on screen one by one.
 * `face` is false when the portrait was not ready and the flat face was printed instead.
 */
export interface Hero {
	c: HTMLCanvasElement;
	stamps: Layer[];
	face: boolean;
}
export async function paintHero(letter: Letter, me: CardMe): Promise<Hero> {
	const stamps: Layer[] = [];
	const { c, face } = await paintLetter(letter, me, 'post', stamps);
	return { c, stamps, face };
}
