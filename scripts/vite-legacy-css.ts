/**
 * Build-time fallbacks for CSS that Safari 15.0 to 16.1 lacks (docs/HOSTING.md "Supported browsers"): a browser that does
 * not know a unit or a function drops the whole declaration, so the property falls back to nothing at all. Before each such
 * declaration this puts one the old browser can read; a browser that knows the new value takes the later one.
 *   - `100dvh` (Safari 15.4): the same declaration in `vh`;
 *   - `color-mix(in srgb, A p%, B)` (Safari 16.2) whose colours are our own tokens (src/app.css :root), hex colours or
 *     `transparent`: the colour mixed here, at build time, as a plain `#rrggbb` or `rgba()`; one with a colour it cannot
 *     know (a `var()` set by the page at run time) is left as it is.
 * Production builds only (the dev server serves the CSS untouched).
 */
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

type Rgba = [number, number, number, number];
const hex = (h: string): Rgba | null => {
	const m = /^#([0-9a-f]{3,8})$/i.exec(h.trim());
	if (!m) return null;
	let s = m[1];
	if (s.length === 3 || s.length === 4) s = [...s].map((c) => c + c).join('');
	if (s.length !== 6 && s.length !== 8) return null;
	return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), s.length === 8 ? parseInt(s.slice(6, 8), 16) / 255 : 1];
};
const tokens = (css: string): Map<string, string> => {
	const out = new Map<string, string>();
	const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
	for (const m of root.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{3,8})\b/gi)) out.set(m[1], m[2]);
	return out;
};
/** colour-mix in srgb, premultiplied, as CSS Color 5 does it */
const mix = (a: Rgba, pa: number, b: Rgba): Rgba => {
	const pb = 1 - pa;
	const alpha = a[3] * pa + b[3] * pb;
	if (alpha <= 0) return [0, 0, 0, 0];
	const ch = (i: number) => (a[i] * a[3] * pa + b[i] * b[3] * pb) / alpha;
	return [ch(0), ch(1), ch(2), alpha];
};
const show = (c: Rgba): string => {
	const [r, g, b] = c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))));
	if (c[3] >= 0.999) return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
	return `rgba(${r}, ${g}, ${b}, ${Math.round(c[3] * 1000) / 1000})`;
};

export function legacyCss(appCss = 'src/app.css'): Plugin {
	let vars = new Map<string, string>();
	const colour = (s: string): Rgba | null => {
		s = s.trim();
		if (s === 'transparent') return [0, 0, 0, 0];
		const v = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)$/.exec(s);
		if (v) {
			const t = vars.get(v[1]);
			return hex(t ?? v[2] ?? '');
		}
		return hex(s);
	};
	const MIX = /color-mix\(\s*in srgb\s*,\s*(var\([^)]*\)|#[0-9a-f]{3,8}|transparent)\s+(\d+(?:\.\d+)?)%\s*,\s*(var\([^)]*\)|#[0-9a-f]{3,8}|transparent)\s*\)/gi;
	/** the value with every colour-mix replaced, or null when one cannot be (or there is none) */
	const fallbackMix = (value: string): string | null => {
		if (!/color-mix\(/i.test(value)) return null;
		let ok = true;
		const out = value.replace(MIX, (_m, a: string, p: string, b: string) => {
			const ca = colour(a), cb = colour(b);
			if (!ca || !cb) {
				ok = false;
				return _m;
			}
			return show(mix(ca, Number(p) / 100, cb));
		});
		return ok && !/color-mix\(/i.test(out) ? out : null;
	};
	const DECL = /(^|[;{}\s])([a-z-]+)\s*:\s*([^;{}]*?)(\s*!important)?\s*(?=[;}])/gi;
	return {
		name: 'japa-legacy-css',
		apply: 'build',
		enforce: 'pre',
		buildStart() {
			try {
				vars = tokens(readFileSync(appCss, 'utf8'));
			} catch {
				vars = new Map();
			}
		},
		transform(code, id) {
			const file = id.split('?')[0];
			if (!/\.css$/.test(file) && !/[?&]lang\.css/.test(id)) return null;
			if (!/\d(?:dvh|svh|lvh)\b|color-mix\(/i.test(code)) return null;
			const out = code.replace(DECL, (whole: string, pre: string, prop: string, value: string, imp = '') => {
				if (prop.startsWith('--')) return whole;
				const fall: string[] = [];
				if (/\d(?:dvh|svh|lvh)\b/i.test(value)) fall.push(value.replace(/(\d(?:\.\d+)?)(?:dvh|svh|lvh)\b/gi, '$1vh'));
				const mixed = fallbackMix(fall[0] ?? value);
				if (mixed) fall[0] = mixed;
				if (!fall.length) return whole;
				return `${pre}${prop}: ${fall[0]}${imp}; ${prop}: ${value}${imp}`;
			});
			return out === code ? null : { code: out, map: null };
		}
	};
}
