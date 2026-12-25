<script lang="ts">
	/**
	 * The japa world map: a low-poly toon globe (three.js, loaded lazily, rendered on demand) with
	 * the six cities as pins, the player's journey as a great-circle arc and a plane that flies it,
	 * and live counts of where players are. Without WebGL (or with `flat`) it draws the same map
	 * flat, as an equirectangular SVG.
	 *
	 *   <WorldMap mode="full" route={journeyOf(p)} me={meOf(p)} highlight={p.plan?.dest} {stats} />
	 *   <WorldMap mode="mini" route={{ from: 'lagos', to: 'london', kind: 'planned' }} highlight="uk" />
	 *
	 * The parent gives it a height (it fills its box). Country shapes: Natural Earth (public domain).
	 */
	import { onMount, untrack } from 'svelte';
	import { DESTS, shownCount } from '#lib/game/config.ts';
	import { isNgCity, type City, type Dest } from '#lib/game/types.ts';
	import type { Country, WorldGeo } from '#lib/game/geo/index.ts';
	import { distanceKm, greatCircle, type LonLat } from '#lib/game/geo/sphere.ts';
	import { createGlobe, flagOf, lonLatOf, WORLD_CITIES, WORLD_PINS, type GlobeController, type GlobeTap, type JourneyRoute, type Projected, type WorldMe, type WorldStats } from '#lib/scene/globe.ts';
	import { isKin, KIN_BY_A2, KIN_GOLD, type Kin } from '#lib/scene/kin.ts';

	interface Props {
		/** full: the /play/world page (controls, counts, cards); mini: a small embedded map */
		mode?: 'full' | 'mini';
		/** a destination to colour strongly (the plan's, or the one being looked at) */
		highlight?: Dest | null;
		/** the journey arc: dashed while planned, solid once flown */
		route?: JourneyRoute | null;
		/** live counts (GET /api/world); the full map fetches and refreshes them itself */
		stats?: WorldStats | null;
		/** the viewer, for "you are here" and the city cards */
		me?: WorldMe | null;
		/** change it (Date.now()) to fly the plane along the route */
		fly?: number;
		/** a still plane on the route, this far along (0..1): for a boarding or flight screen */
		plane?: number | null;
		/** where the camera looks first */
		focus?: City | null;
		/** the flat map instead of the globe */
		flat?: boolean;
		/** drag and zoom (default: full mode only) */
		interactive?: boolean;
		/** refresh the counts every minute (default: full mode only) */
		poll?: boolean;
		/** the open city card (full mode) */
		selected?: City | null;
		/** an open gold country, by ISO alpha-2 (Ghana is GH) */
		kin?: string | null;
		onpick?: (city: City | null) => void;
		/** the plane touched down */
		onlanded?: () => void;
		/** the accessible name of the map */
		label?: string;
	}
	let {
		mode = 'full',
		highlight = null,
		route = null,
		stats = null,
		me = null,
		fly = 0,
		plane = null,
		focus = null,
		flat = false,
		interactive,
		poll,
		selected = $bindable(null),
		kin = $bindable(null),
		onpick,
		onlanded,
		label = 'World map'
	}: Props = $props();

	const full = $derived(mode === 'full');
	const canMove = $derived(interactive ?? mode === 'full');

	let stage = $state<HTMLDivElement | null>(null);
	let host = $state<HTMLDivElement | null>(null);
	let world = $state.raw<WorldGeo | null>(null);
	let view = $state<'loading' | 'globe' | 'flat'>('loading');
	let live = $state.raw<WorldStats | null>(untrack(() => stats));
	let tip = $state<{ text: string; x: number; y: number } | null>(null);
	let info = $state(false);
	let ngCard = $state(false);
	const kinCard = $derived<Kin | null>(full && kin ? (KIN_BY_A2[kin] ?? null) : null);
	/** the flat map by choice (the 2D button, or the `flat` prop) */
	let wantFlat = $state(untrack(() => flat));
	let size = $state({ w: 0, h: 0 });
	let reduced = false;
	let ctl: GlobeController | null = null;
	let gone = false;
	const labelEls = $state<Partial<Record<City | 'ng', HTMLElement>>>({});
	/** the counters and the buttons: labels keep off them */
	let liveEl = $state<HTMLElement | null>(null);
	let toolsEl = $state<HTMLElement | null>(null);

	// ---------------------------------------------------------------- numbers and words
	const nf = new Intl.NumberFormat('en-GB');
	const compact = new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 });
	const count = (c: City) => live?.cities[c]?.players ?? 0;
	const ngTotal = $derived(count('lagos') + count('abuja') + count('ph'));
	const AIRPORT: Record<string, string> = { lagos: 'airport', abuja: 'abjAirport', ph: 'phAirport' };
	const NG_LIST: City[] = ['lagos', 'abuja', 'ph'];

	/** which pins get a label: all of them on the full map; the journey (or the destinations) on a mini one */
	const labelled = $derived.by<City[]>(() => {
		if (full) return WORLD_CITIES;
		if (route && route.from !== route.to) return [route.from, route.to];
		return [me?.home ?? 'lagos', 'london', 'toronto', 'houston'];
	});

	function statusOf(c: City, m: WorldMe | null): string {
		if (!m) return '';
		const pin = WORLD_PINS[c];
		const here = m.city === c;
		if (here) {
			if (m.phase !== 'ng') {
				const days = m.landedAt ? Math.max(0, Math.floor((Date.now() - m.landedAt) / 86_400_000)) : null;
				return days === null ? 'You live here now.' : days === 0 ? 'You live here now. You landed today.' : `You live here now. You landed ${days} day${days === 1 ? '' : 's'} ago.`;
			}
			return c === m.home ? 'You live here. Home.' : `You are here for now. Home is ${WORLD_PINS[m.home].name}.`;
		}
		if (c === m.home) return m.phase === 'ng' ? `Home. You are in ${WORLD_PINS[m.city].name} for now.` : 'Home. Your people are still here, and they are still calling.';
		if (m.phase === 'ng' && pin.dest && pin.dest === m.dest) {
			const v = m.visa;
			if (v === 'granted') return m.ticket ? 'Your destination. Visa granted, ticket bought: time to fly.' : 'Your destination. Visa granted: buy the ticket.';
			if (v === 'applied' || v === 'processing') return 'Your destination. The visa is processing. Pray small.';
			if (v === 'interview') return 'Your destination. Interview day is coming.';
			if (v === 'refused') return 'Your destination. Refused this time: try again, or try another country.';
			return `Your destination. Work through the steps on your Japa desk.`;
		}
		if (m.phase === 'ng') return isNgCity(c) ? 'A flight or a night bus away.' : 'Not on your plan. Yet.';
		return isNgCity(c) ? 'Back home in Nigeria.' : 'Another country, another visa.';
	}
	function linksOf(c: City, m: WorldMe | null): { href: string; label: string; primary?: boolean }[] {
		if (!m) return [];
		const out: { href: string; label: string; primary?: boolean }[] = [];
		if (m.city === c) out.push({ href: '/play', label: '🗺️ Open the city map', primary: true });
		if (m.phase === 'ng' && isNgCity(c) && c !== m.city && AIRPORT[m.city]) out.push({ href: `/play?open=${AIRPORT[m.city]}&tab=travel`, label: '🚌 Travel there' });
		if (m.phase === 'ng' && WORLD_PINS[c].dest) out.push({ href: '/play/japa', label: '✈️ Japa desk', primary: WORLD_PINS[c].dest === m.dest && m.city !== c });
		return out;
	}
	const flightTime = (km: number) => {
		const m = Math.round(((km / 840 + 0.5) * 60) / 10) * 10;
		return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
	};
	const localTime = (tz: string) => {
		try {
			return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date());
		} catch {
			return '';
		}
	};
	const card = $derived.by(() => {
		const c = selected;
		if (!c || !full) return null;
		const pin = WORLD_PINS[c];
		const s = live?.cities[c];
		const from = me && me.city !== c ? me.city : null;
		const km = from ? Math.round(distanceKm(lonLatOf(from), lonLatOf(c))) : 0;
		return {
			c,
			pin,
			s,
			status: statusOf(c, me),
			links: linksOf(c, me),
			dist: from ? `${nf.format(km)} km from ${WORLD_PINS[from].name}, about ${flightTime(km)} by air` : '',
			time: localTime(pin.tz),
			dest: pin.dest ? DESTS[pin.dest] : null
		};
	});

	// ---------------------------------------------------------------- picking
	function pick(c: City | null, turn = true) {
		ngCard = false;
		info = false;
		kin = null;
		selected = c;
		onpick?.(c);
		if (c && turn && view === 'globe' && ctl && full) ctl.focus(c);
	}
	function openKin(a2: string) {
		if (!KIN_BY_A2[a2]) return;
		tip = null;
		info = false;
		ngCard = false;
		if (selected) {
			selected = null;
			onpick?.(null);
		}
		kin = a2;
	}
	function pickNigeria() {
		tip = null;
		kin = null;
		if (view === 'globe' && ctl) {
			ctl.focus([8.2, 8.6], { span: 7.5 });
			selected = null;
			if (!full) onpick?.('lagos');
			return;
		}
		if (full) {
			selected = null;
			ngCard = true;
		} else onpick?.('lagos');
	}
	let tipTimer: ReturnType<typeof setTimeout> | undefined;
	function onTap(hit: GlobeTap) {
		if (hit.kind === 'city') return pick(hit.city, false);
		if (hit.kind === 'country') return onCountry(hit.country, hit.x, hit.y);
		tip = null;
		if (full) {
			selected = null;
			ngCard = false;
			kin = null;
		}
	}
	function onCountry(c: Country, x: number, y: number) {
		if (full && isKin(c.a2)) return openKin(c.a2);
		showTip(c, x, y);
	}
	function showTip(c: Country, x: number, y: number) {
		const k = KIN_BY_A2[c.a2];
		const f = flagOf(c.a2);
		tip = { text: k ? `${k.flag} ${k.name} · ${k.word}` : `${f ? `${f} ` : ''}${c.name}`, x, y };
		clearTimeout(tipTimer);
		tipTimer = setTimeout(() => (tip = null), 2600);
	}

	// ---------------------------------------------------------------- labels over the map
	const projectFlat = (c: City): Projected => {
		const [lon, lat] = lonLatOf(c);
		const f = flatFrame;
		const x = (lon - f.x0) * f.s, by = (-lat - f.y0) * f.s;
		return { x, y: by - 7, by, front: x >= 0 && x <= size.w ? 1 : 0 };
	};
	type Box = { x0: number; x1: number; y0: number; y1: number };
	const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
	function placeLabels() {
		if (view === 'loading') return;
		const P = view === 'globe' && ctl ? ctl.project : projectFlat;
		const pts = {} as Record<City, Projected>;
		for (const c of WORLD_CITIES) pts[c] = P(c);
		// the three Nigerian cities sit a few degrees apart: one "Nigeria" label until you zoom in
		const ng = labelled.filter((c) => isNgCity(c) && pts[c].front > 0.1);
		let span = 0;
		for (const a of ng) for (const b of ng) span = Math.max(span, Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y));
		const clustered = ng.length > 1 && span < 78;
		// read every size first, then write (no layout thrash)
		const W = stage?.clientWidth ?? 0, H = stage?.clientHeight ?? 0;
		type Key = City | 'ng';
		const keys: Key[] = [...WORLD_CITIES, 'ng'];
		const size: Partial<Record<Key, { w: number; h: number }>> = {};
		for (const k of keys) size[k] = { w: labelEls[k]?.offsetWidth ?? 0, h: labelEls[k]?.offsetHeight ?? 26 };
		const blocks: Box[] = [];
		for (const el of [liveEl, toolsEl]) if (el && el.offsetWidth) blocks.push({ x0: el.offsetLeft - 4, x1: el.offsetLeft + el.offsetWidth + 4, y0: el.offsetTop - 4, y1: el.offsetTop + el.offsetHeight + 4 });
		const at: Partial<Record<Key, Projected>> = {};
		for (const c of WORLD_CITIES) {
			const p = pts[c];
			// on screen (a pin stands a little above the ground, so it peeks over the horizon a moment longer than the city itself)
			const inBox = p.y > -4 && p.by < H + 4 && p.x > -40 && p.x < W + 40;
			if (labelled.includes(c) && p.front > 0.1 && inBox && !(clustered && isNgCity(c))) at[c] = p;
		}
		if (clustered) {
			const x = ng.reduce((s, c) => s + pts[c].x, 0) / ng.length;
			const y = Math.min(...ng.map((c) => pts[c].y)), by = Math.max(...ng.map((c) => pts[c].by));
			if (y > -4 && by < H + 4) at.ng = { x, y, by, front: 1 };
		}
		// overlapping labels (two pins on the horizon, say): the more important one goes first
		const rank = (k: Key) => (k === selected ? 9 : k !== 'ng' && k === me?.city ? 8 : route && (k === route.from || k === route.to) ? 7 : k === 'ng' ? 6 : 0) + (at[k]?.front ?? 0);
		const placed: Box[] = [...blocks];
		const out: Partial<Record<Key, { x: number; y: number; side: 'up' | 'down'; o: number }>> = {};
		for (const k of keys.filter((k) => at[k]).sort((a, b) => rank(b) - rank(a))) {
			const p = at[k]!, sz = size[k]!;
			const half = sz.w / 2;
			const fitX = (x: number) => (W > sz.w + 12 ? Math.min(W - half - 6, Math.max(half + 6, x)) : x);
			const make = (side: 'up' | 'down', x0: number, lift = 0) => {
				const x = fitX(x0);
				const y = side === 'up' ? p.y - lift : p.by + 5 + lift;
				const box: Box = side === 'up' ? { x0: x - half - 3, x1: x + half + 3, y0: y - sz.h - 6, y1: y + 2 } : { x0: x - half - 3, x1: x + half + 3, y0: y - 2, y1: y + sz.h + 6 };
				return { side, x, y, box, inside: box.y0 >= -2 && box.y1 <= H + 2 };
			};
			// above the pin, else under it, each a little further out if need be; either one slid sideways off a
			// counter or button if that keeps it by its pin
			const tries: ReturnType<typeof make>[] = [];
			for (const side of ['up', 'down'] as const) {
				const t = make(side, p.x);
				tries.push(t, make(side, p.x, 12));
				for (const b of blocks) {
					if (!overlaps(t.box, b)) continue;
					const left = b.x0 - half - 4, right = b.x1 + half + 4;
					const nx = Math.abs(left - p.x) < Math.abs(right - p.x) ? left : right;
					if (Math.abs(nx - p.x) < half + 20) tries.push(make(side, nx));
				}
			}
			let pick = tries.find((t) => t.inside && !placed.some((q) => overlaps(t.box, q)));
			// the viewer's own city and the open card's city always keep a label
			if (!pick && rank(k) >= 8) pick = tries.find((t) => t.inside) ?? tries[0];
			if (!pick) continue;
			placed.push(pick.box);
			out[k] = { x: pick.x, y: pick.y, side: pick.side, o: k === 'ng' ? 1 : Math.min(1, Math.max(0.35, p.front * 3 + 0.4)) };
		}
		for (const k of keys) {
			const el = labelEls[k];
			if (!el) continue;
			const o = out[k];
			if (o) {
				el.style.transform = `translate(${o.x.toFixed(1)}px, ${o.y.toFixed(1)}px)`;
				el.dataset.side = o.side;
			}
			el.style.opacity = o ? String(o.o) : '0';
			el.dataset.show = o ? '1' : '0';
			el.tabIndex = o ? 0 : -1;
		}
		if (stage && view === 'globe' && ctl) {
			stage.style.setProperty('--globe-r', `${ctl.radiusPx().toFixed(1)}px`);
			const z = ctl.zoom();
			const inOk = z.d > z.min + 0.02, outOk = z.d < z.max - 0.02;
			if (inOk !== zoomState.inOk || outOk !== zoomState.outOk) zoomState = { inOk, outOk };
		}
	}

	// ---------------------------------------------------------------- the flat map
	const OCEAN = '#5fb4e6';
	const LAND = ['#a8d88b', '#b8df90', '#9ecf80', '#c3e49e', '#b0d683', '#97cb87'];
	const DEST_SOFT: Record<Dest, string> = { uk: '#f4b9b1', ca: '#f3b0b7', us: '#ffcda6' };
	const DEST_STRONG: Record<Dest, string> = { uk: '#ee6b5f', ca: '#ea5d6c', us: '#ff9b55' };
	const A2_DEST: Record<string, Dest> = { GB: 'uk', CA: 'ca', US: 'us' };
	const TOP = -84, BOTTOM = 58;
	const hash = (s: string) => {
		let h = 2166136261;
		for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
		return h >>> 0;
	};
	const flatFrame = $derived.by(() => {
		const w = Math.max(1, size.w), h = Math.max(1, size.h);
		// a narrow box shows the japa half of the world: Houston across to East Africa on a phone, the Americas to the Indian Ocean on a tablet
		const [lon0, lon1] = w / h < 1.1 ? [-100, 48] : w / h < 1.7 ? [-132, 62] : [-180, 180];
		const vw = lon1 - lon0, vh = BOTTOM - TOP;
		const s = Math.min(w / vw, h / vh);
		// the view box grows to fill the whole box: more sea around the map, never an empty band above and below it
		const bw = w / s, bh = h / s;
		const x0 = lon0 - (bw - vw) / 2, y0 = TOP - (bh - vh) / 2;
		return { x0, y0, bw, bh, s, vb: `${x0.toFixed(2)} ${y0.toFixed(2)} ${bw.toFixed(2)} ${bh.toFixed(2)}` };
	});
	const flatCountries = $derived.by(() => {
		if (!world || view !== 'flat') return [];
		return world.countries
			.filter((c) => c.a2 !== 'AQ')
			.map((c) => {
				const shifts = [0, ...(c.bbox[2] > 180 ? [-360] : []), ...(c.bbox[0] < -180 ? [360] : [])];
				let d = '';
				for (const poly of c.polygons) for (const ring of poly) for (const sh of shifts) d += `M${ring.map(([x, y]) => `${(x + sh).toFixed(2)} ${(-y).toFixed(2)}`).join('L')}Z`;
				const dest = A2_DEST[c.a2];
				const fill = c.a2 === 'NG' ? 'url(#wm-ng)' : dest ? (dest === highlight ? DEST_STRONG[dest] : DEST_SOFT[dest]) : isKin(c.a2) ? KIN_GOLD : c.a2 === 'GL' ? '#f4f8fc' : LAND[hash(c.a2 + c.name) % LAND.length];
				return { key: `${c.a2}-${c.name}`, d, fill, c };
			});
	});
	const pathOf = (pts: LonLat[]) => {
		let d = '';
		pts.forEach(([x, y], i) => {
			const jump = i > 0 && Math.abs(x - pts[i - 1][0]) > 180;
			d += `${i === 0 || jump ? 'M' : 'L'}${x.toFixed(2)} ${(-y).toFixed(2)}`;
		});
		return d;
	};
	const flatRoute = $derived(route && route.from !== route.to ? pathOf(greatCircle(lonLatOf(route.from), lonLatOf(route.to), 64)) : '');
	const flatCorridors = $derived.by(() => {
		if (!full || (me && !isNgCity(me.city))) return [];
		const home: City = route && isNgCity(route.from) ? route.from : (me?.home ?? 'lagos');
		return (['london', 'toronto', 'houston'] as City[]).filter((d) => !(route && route.to === d)).map((d) => pathOf(greatCircle(lonLatOf(home), lonLatOf(d), 48)));
	});
	let flatPlane = $state<{ x: number; y: number; a: number; k: number } | null>(null);
	function planeOnFlat(pts: LonLat[], k: number) {
		const f = k * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f));
		const a = pts[i], b = pts[i + 1];
		const x = a[0] + (b[0] - a[0]) * (f - i), y = a[1] + (b[1] - a[1]) * (f - i);
		return { x, y: -y, a: (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI, k };
	}
	function parkFlat(k: number | null) {
		const r = route;
		flatPlane = k === null || !r || r.from === r.to ? null : planeOnFlat(greatCircle(lonLatOf(r.from), lonLatOf(r.to), 120), Math.min(1, Math.max(0, k)));
	}
	function flyFlat(r: JourneyRoute): Promise<void> {
		const pts = greatCircle(lonLatOf(r.from), lonLatOf(r.to), 120);
		if (reduced) return Promise.resolve();
		const ms = 2200 + 14 * Math.sqrt(distanceKm(lonLatOf(r.from), lonLatOf(r.to))) * 10;
		const t0 = performance.now();
		return new Promise((resolve) => {
			const step = (now: number) => {
				if (gone) return resolve();
				const k = Math.min(1, (now - t0) / ms);
				const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
				flatPlane = planeOnFlat(pts, e);
				if (k < 1) requestAnimationFrame(step);
				else {
					flatPlane = null;
					resolve();
				}
			};
			requestAnimationFrame(step);
		});
	}

	// ---------------------------------------------------------------- life cycle
	function webglOk() {
		// asked once per page load: each probe is a WebGL context of its own, made and thrown away
		const w = window as Window & { __japaWebgl?: boolean };
		if (w.__japaWebgl !== undefined) return w.__japaWebgl;
		return (w.__japaWebgl = probeWebgl());
	}
	function probeWebgl() {
		try {
			const c = document.createElement('canvas');
			const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
			if (!gl) return false;
			gl.getExtension('WEBGL_lose_context')?.loseContext();
			return true;
		} catch {
			return false;
		}
	}
	function toFlat() {
		ctl?.dispose();
		ctl = null;
		view = 'flat';
	}
	async function toGlobe() {
		const w = world, h = host;
		if (!w || !h || ctl) return;
		try {
			const [THREE, { OrbitControls }] = await Promise.all([import('three'), import('three/addons/controls/OrbitControls.js')]);
			if (gone || ctl) return;
			ctl = createGlobe(
				{ THREE, OrbitControls },
				{
					host: h,
					world: w,
					mode,
					interactive: canMove,
					highlight,
					route,
					me: me?.city ?? null,
					focus,
					stats: live,
					reducedMotion: reduced,
					onRender: placeLabels,
					onTap,
					onLost: toFlat,
					onLanded: () => onlanded?.(),
					loadDetailed: mode === 'full' ? async () => (await import('#lib/game/geo/index.ts')).loadWorld('detailed') : undefined
				}
			);
			view = 'globe';
			ctl.requestRender();
		} catch (e) {
			console.warn('[world] no globe, drawing the flat map', e);
			toFlat();
		}
	}
	onMount(() => {
		reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
		const ro = new ResizeObserver(() => {
			if (!stage) return;
			size = { w: stage.clientWidth, h: stage.clientHeight };
		});
		if (stage) ro.observe(stage);
		(async () => {
			try {
				const geo = await import('#lib/game/geo/index.ts');
				const w = await geo.loadWorld('light');
				if (gone) return;
				world = w;
			} catch (e) {
				console.warn('[world] could not load the map data', e);
				return;
			}
			if (wantFlat || !webglOk()) view = 'flat';
			else await toGlobe();
		})();
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			if (info) info = false;
			else if (kin) kin = null;
			else if (selected || ngCard) pick(null, false);
		};
		window.addEventListener('keydown', onKey);
		return () => {
			gone = true;
			ro.disconnect();
			clearTimeout(tipTimer);
			window.removeEventListener('keydown', onKey);
			ctl?.dispose();
			ctl = null;
		};
	});

	// props → scene (once it exists)
	$effect(() => {
		const r = route;
		if (view === 'globe') untrack(() => ctl?.setRoute(r ?? null));
	});
	$effect(() => {
		const h = highlight;
		if (view === 'globe') untrack(() => ctl?.setHighlight(h ?? null));
	});
	$effect(() => {
		const c = me?.city ?? null;
		if (view === 'globe') untrack(() => ctl?.setMe(c));
	});
	$effect(() => {
		const s = live;
		if (view === 'globe') untrack(() => ctl?.setStats(s));
	});
	$effect(() => {
		if (stats) live = stats;
	});
	// a gold country from a tap or from the list under the map: turn the globe to face it
	$effect(() => {
		const a2 = kin;
		const v = view;
		if (!a2 || v !== 'globe') return;
		const k = KIN_BY_A2[a2];
		if (!k) return;
		untrack(() => {
			if (full && ctl) ctl.focus([k.lon, k.lat], { span: 18 });
		});
	});
	$effect(() => {
		const k = plane, v = view;
		void route;
		if (flying) return;
		if (v === 'globe') untrack(() => ctl?.park(k ?? null));
		else if (v === 'flat') untrack(() => parkFlat(k ?? null));
	});
	// the flat map's labels follow its size, the data and the flight
	$effect(() => {
		void size;
		void flatFrame;
		void labelled;
		if (view !== 'loading') untrack(() => (view === 'globe' ? ctl?.requestRender() : placeLabels()));
	});
	$effect(() => {
		wantFlat = flat;
	});
	// the globe can be switched off (2D button) and back on
	$effect(() => {
		const f = wantFlat;
		const v = untrack(() => view);
		if (v === 'loading') return;
		if (f && v === 'globe') toFlat();
		else if (!f && v === 'flat' && webglOk()) untrack(() => toGlobe());
	});
	let flownFor = 0;
	$effect(() => {
		const f = fly, v = view;
		if (!f || f === flownFor || v === 'loading') return;
		flownFor = f;
		untrack(() => flyNow());
	});
	let flying = $state(false);
	async function flyNow() {
		const r = route;
		if (!r || r.from === r.to || flying) return;
		flying = true;
		selected = null;
		try {
			if (view === 'globe' && ctl) await ctl.fly(r);
			else {
				await flyFlat(r);
				onlanded?.();
			}
		} finally {
			flying = false;
		}
	}
	$effect(() => {
		if (!(poll ?? mode === 'full')) return;
		let alive = true;
		const get = async () => {
			if (document.visibilityState !== 'visible') return;
			try {
				const r = await fetch('/api/world');
				if (r.ok && alive) live = (await r.json()) as WorldStats;
			} catch {
				// offline: keep the last counts
			}
		};
		if (!untrack(() => live)) get();
		const t = setInterval(get, 60_000);
		return () => {
			alive = false;
			clearInterval(t);
		};
	});
	let zoomState = $state({ inOk: true, outOk: true });
	function zoom(f: number) {
		if (!ctl) return;
		// zooming in heads for the open card's city, else yours
		ctl.zoomBy(f, selected ?? me?.city ?? route?.to ?? null);
		const z = ctl.zoom();
		const next = Math.min(z.max, Math.max(z.min, z.d * f));
		zoomState = { inOk: next > z.min + 0.01, outOk: next < z.max - 0.01 };
	}
</script>

<div
	class="wm {mode}"
	class:is-flat={view === 'flat'}
	class:is-globe={view === 'globe'}
	bind:this={stage}
	data-view={view}
	data-route={route && route.from !== route.to ? `${route.from}-${route.to}` : ''}
		data-flying={flying ? '1' : '0'}
		data-kin={kin ?? ''}
		role="region"
		aria-label={label}
>
	<div class="halo" aria-hidden="true"></div>
	<div class="gl" bind:this={host}></div>

	{#if view === 'flat' && world}
		<svg class="flatmap" viewBox={flatFrame.vb} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Flat world map. Nigeria, gold countries that know japa, and the six cities of the game.">
			<defs>
				<linearGradient id="wm-ng" x1="0" x2="1" y1="0" y2="0">
					<stop offset="0" stop-color="#14a05a" /><stop offset="0.333" stop-color="#14a05a" />
					<stop offset="0.333" stop-color="#fbfdfb" /><stop offset="0.667" stop-color="#fbfdfb" />
					<stop offset="0.667" stop-color="#14a05a" /><stop offset="1" stop-color="#14a05a" />
				</linearGradient>
			</defs>
			<rect x={flatFrame.x0} y={flatFrame.y0} width={flatFrame.bw} height={flatFrame.bh} fill={OCEAN} />
			<g class="countries">
				{#each flatCountries as f (f.key)}
					<path
						d={f.d}
						fill={f.fill}
						fill-rule="evenodd"
						onclick={(e) => {
							const box = stage?.getBoundingClientRect();
							onCountry(f.c, e.clientX - (box?.left ?? 0), e.clientY - (box?.top ?? 0));
						}}
					><title>{f.c.name}</title></path>
				{/each}
			</g>
			{#each flatCorridors as d (d)}
				<path {d} class="corridor" />
			{/each}
			{#if flatRoute && route}
				<path d={flatRoute} class="route" class:planned={route.kind === 'planned' && !flatPlane} style="--c: {WORLD_PINS[route.to].color}" />
			{/if}
			{#each WORLD_CITIES as c (c)}
				{@const [lon, lat] = lonLatOf(c)}
				<circle cx={lon} cy={-lat} r={(me?.city === c ? 6 : 4.5) / flatFrame.s} fill={WORLD_PINS[c].color} stroke="#fff" stroke-width={1.6 / flatFrame.s} />
			{/each}
			{#if flatPlane}
				<g transform="translate({flatPlane.x} {flatPlane.y}) rotate({flatPlane.a}) scale({1 / flatFrame.s})">
					<path d="M9 0 L-6 -6 L-3 0 L-6 6 Z" fill="#fff" stroke="#1d2433" stroke-width="1.2" />
				</g>
			{/if}
		</svg>
	{/if}

	{#if view === 'loading'}
		<div class="loading" aria-live="polite"><span class="ball"></span><span>Loading the world…</span></div>
	{/if}

	<div class="labels" class:ready={view !== 'loading'}>
		{#each WORLD_CITIES as c (c)}
			{@const pin = WORLD_PINS[c]}
			<button
				type="button"
				class="pin"
				class:me={me?.city === c}
				class:on={selected === c}
				data-city={c}
				data-show="0"
				tabindex="-1"
				bind:this={labelEls[c]}
				style="--c: {pin.color}"
				aria-label="{pin.name}, {pin.country}{full && live ? `: ${count(c)} player${count(c) === 1 ? '' : 's'}` : ''}{me?.city === c ? '. You are here' : ''}"
				onclick={() => pick(c)}
			>
				<span class="fl" aria-hidden="true">{pin.flag}</span>{full ? pin.name : pin.short}{#if full && live}<b>{compact.format(count(c))}</b>{/if}
			</button>
		{/each}
		<button type="button" class="pin cluster" data-show="0" tabindex="-1" bind:this={labelEls.ng} aria-label="Nigeria: Lagos, Abuja and Port Harcourt{full && live ? `, ${ngTotal} players` : ''}" onclick={pickNigeria}>
			<span class="fl" aria-hidden="true">🇳🇬</span>Nigeria{#if full && live}<b>{compact.format(ngTotal)}</b>{/if}
		</button>
	</div>

	{#if tip}
		<div class="tip" style="transform: translate({tip.x}px, {tip.y}px)" role="status">{tip.text}</div>
	{/if}

	{#if full}
		{#if live}
			<div class="live" aria-label="Live counts" bind:this={liveEl}>
				<!-- Wave 0.4 (owner default 6): online counts show only at 50 or more -->
				{#if shownCount(live.online) !== null}<span class="chip"><i class="dot" aria-hidden="true"></i>{nf.format(live.online)} online</span>{/if}
				<span class="chip">✈️ {nf.format(live.japaWeek)} japa'd this week</span>
				<span class="chip"><i class="gold" aria-hidden="true"></i> They know japa</span>
			</div>
		{/if}
		<div class="tools" bind:this={toolsEl}>
			{#if view === 'globe'}
				<button type="button" class="tool" aria-label="Zoom in" disabled={!zoomState.inOk} onclick={() => zoom(0.72)}>+</button>
				<button type="button" class="tool" aria-label="Zoom out" disabled={!zoomState.outOk} onclick={() => zoom(1.38)}>−</button>
			{/if}
			{#if route && route.from !== route.to}
				<button type="button" class="tool wide" onclick={flyNow} disabled={flying || view === 'loading'} aria-label="Fly the route">✈️</button>
			{/if}
			{#if view !== 'loading'}
				<button type="button" class="tool small" aria-label={view === 'flat' ? 'Show the globe' : 'Show a flat map'} onclick={() => (wantFlat = view !== 'flat')}>{view === 'flat' ? '3D' : '2D'}</button>
			{/if}
			<button type="button" class="tool" aria-label="About this map" aria-expanded={info} onclick={() => (info = !info)}>i</button>
		</div>
		{#if info}
			<div class="info" role="dialog" aria-label="About this map">
				<p><b>The japa map.</b> {canMove ? 'Drag to spin the globe, pinch or scroll to zoom. ' : ''}Tap a pin for a city you can play. Gold countries know japa, or they have their own word for the same plan. The streets you walk are still in Nigeria.</p>
				<p class="tiny muted">Country shapes: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a> (public domain), via world-atlas. Dots are players; yellow ones were around in the last 10 minutes.</p>
				<button type="button" class="btn sm" onclick={() => (info = false)}>OK</button>
			</div>
		{/if}

		{#if card}
			<div class="cardwrap" role="dialog" aria-label="{card.pin.name}" data-card={card.c}>
				<div class="card citycard" style="--c: {card.pin.color}">
					<div class="head">
						<span class="big" aria-hidden="true">{card.pin.flag}</span>
						<div class="grow">
							<h3>{card.pin.name}</h3>
							<p class="tiny muted">{card.pin.country}{card.time ? ` · ${card.time} local time` : ''}</p>
						</div>
						<button type="button" class="x" aria-label="Close" onclick={() => pick(null, false)}>×</button>
					</div>
					{#if card.s}
						<div class="nums">
							<span><b>{nf.format(card.s.players)}</b> player{card.s.players === 1 ? '' : 's'}</span>
							{#if shownCount(card.s.online) !== null}<span><b>{nf.format(card.s.online)}</b> online now</span>{/if}
							{#if card.dest}<span><b>{nf.format(card.s.landedWeek)}</b> landed this week</span>{/if}
						</div>
					{/if}
					{#if card.status}<p class="small status">{card.status}</p>{/if}
					{#if card.dist}<p class="tiny muted">{card.dist}</p>{/if}
					{#if card.links.length}
						<div class="row wrap-row" style="gap: 6px; margin-top: 8px">
							{#each card.links as l (l.href)}
								<a class="btn sm" class:primary={l.primary} href={l.href}>{l.label}</a>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		{:else if ngCard}
			<div class="cardwrap" role="dialog" aria-label="Nigeria">
				<div class="card citycard" style="--c: #14a05a">
					<div class="head">
						<span class="big" aria-hidden="true">🇳🇬</span>
						<div class="grow"><h3>Nigeria</h3><p class="tiny muted">Where every japa starts</p></div>
						<button type="button" class="x" aria-label="Close" onclick={() => (ngCard = false)}>×</button>
					</div>
					{#each NG_LIST as c (c)}
						<button type="button" class="item ngrow" onclick={() => pick(c)}>
							<span class="grow">{WORLD_PINS[c].name}{me?.city === c ? ' · you' : ''}</span>
							<span class="tiny muted">{nf.format(count(c))} players</span>
						</button>
					{/each}
				</div>
			</div>
		{:else if kinCard}
			<div class="cardwrap" role="dialog" aria-label={kinCard.name} data-kin={kinCard.a2}>
				<div class="card citycard" style="--c: {KIN_GOLD}">
					<div class="head">
						<span class="big" aria-hidden="true">{kinCard.flag}</span>
						<div class="grow">
							<h3>{kinCard.name}</h3>
							<p class="tiny muted">{kinCard.city} · {kinCard.word}</p>
						</div>
						<button type="button" class="x" aria-label="Close" onclick={() => (kin = null)}>×</button>
					</div>
					<p class="small status">{kinCard.line}</p>
					<p class="tiny muted">A new life can start here. The money, the bus and the power cuts follow this country.</p>
				</div>
			</div>
		{/if}
	{/if}
</div>

<style>
	.wm {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 200px;
		overflow: hidden;
		container-type: inline-size;
		background: radial-gradient(120% 90% at 50% 40%, #f4fbff 0%, #e2f0fa 55%, #d6e7f4 100%);
		border-radius: inherit;
		user-select: none;
		-webkit-user-select: none;
		touch-action: pan-y;
	}
	.wm.full.is-globe { touch-action: none; }
	.halo {
		position: absolute;
		left: 50%;
		top: 50%;
		width: calc(var(--globe-r, 0px) * 2.5);
		height: calc(var(--globe-r, 0px) * 2.5);
		translate: -50% -50%;
		border-radius: 50%;
		background: radial-gradient(circle, rgba(255, 255, 255, 0.95) 38%, rgba(196, 230, 252, 0.7) 41%, rgba(196, 230, 252, 0) 62%);
		pointer-events: none;
		opacity: 0;
		transition: opacity 0.4s ease;
	}
	.is-globe .halo { opacity: 1; }
	.gl { position: absolute; inset: 0; }
	.gl :global(canvas) { display: block; width: 100% !important; height: 100% !important; outline: none; cursor: grab; }
	.gl :global(canvas:active) { cursor: grabbing; }
	.mini .gl :global(canvas) { cursor: pointer; }
	.flatmap { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
	.flatmap .countries path { stroke: #ffffff; stroke-opacity: 0.7; stroke-width: 0.6px; vector-effect: non-scaling-stroke; }
	.wm.full .flatmap .countries path { cursor: pointer; }
	.flatmap .corridor { fill: none; stroke: #fff; stroke-opacity: 0.75; stroke-width: 1.4px; stroke-dasharray: 3 4; vector-effect: non-scaling-stroke; }
	.flatmap .route { fill: none; stroke: var(--c); stroke-width: 3px; stroke-linecap: round; vector-effect: non-scaling-stroke; }
	.flatmap .route.planned { stroke-dasharray: 7 6; }

	.loading { position: absolute; inset: 0; display: grid; place-items: center; align-content: center; gap: 12px; color: var(--muted); font-size: 0.85rem; }
	.loading .ball { width: min(46vw, 220px); width: min(46cqw, 220px); aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #9fd6f3, #5fb4e6 60%, #4a9bd1); box-shadow: 0 0 0 14px rgba(255, 255, 255, 0.6); animation: breathe 1.6s ease-in-out infinite; }
	@keyframes breathe { 50% { transform: scale(0.97); opacity: 0.8; } }

	.labels { position: absolute; inset: 0; pointer-events: none; opacity: 0; transition: opacity 0.3s ease; }
	.labels.ready { opacity: 1; }
	.pin {
		position: absolute;
		left: 0;
		top: 0;
		translate: -50% -100%;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 3px 8px 3px 5px;
		min-height: 26px;
		border-radius: 999px;
		border: 0;
		background: rgba(255, 255, 255, 0.96);
		color: #1d2433;
		font: 700 0.74rem var(--font-body);
		white-space: nowrap;
		box-shadow: 0 3px 10px rgba(16, 24, 40, 0.18), inset 0 0 0 2px color-mix(in srgb, var(--c, #888) 70%, transparent);
		pointer-events: auto;
		cursor: pointer;
		transition: opacity 0.18s ease;
		will-change: transform;
	}
	.pin[data-show='0'] { pointer-events: none; }
	.pin::after { content: ''; position: absolute; left: 50%; bottom: -5px; translate: -50% 0; border: 5px solid transparent; border-bottom: 0; border-top-color: rgba(255, 255, 255, 0.96); }
	/* the pin is drawn 26 px tall; its tap zone is 46 px (SIM-SPEC §7.3) */
	.pin::before { content: ''; position: absolute; inset: -10px -4px; border-radius: 999px; }
	.mini .pin::before { inset: -11px -4px; }
	.pin .fl { font-size: 0.95rem; line-height: 1; }
	.pin b { margin-left: 2px; padding: 1px 6px; border-radius: 999px; background: var(--c, #1d2433); color: #fff; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
	.pin.me { background: var(--c); color: #fff; box-shadow: 0 4px 14px rgba(16, 24, 40, 0.28), inset 0 0 0 2px #fff; }
	.pin.me::after { border-top-color: var(--c); }
	/* pushed under its pin when there is no room above (data-side is set by placeLabels, hence :global) */
	.pin:global([data-side='down']) { translate: -50% 0; }
	.pin:global([data-side='down'])::after { bottom: auto; top: -5px; border: 5px solid transparent; border-top: 0; border-bottom-color: rgba(255, 255, 255, 0.96); }
	.pin.me:global([data-side='down'])::after { border-bottom-color: var(--c); }
	.pin.me b { background: #fff; color: var(--c); }
	.pin.on { outline: 3px solid color-mix(in srgb, var(--c) 45%, transparent); outline-offset: 1px; }
	.pin:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
	.pin.cluster { --c: #14a05a; }
	.mini .pin { min-height: 22px; padding: 2px 7px 2px 4px; font-size: 0.75rem; }

	.tip { position: absolute; left: 0; top: 0; translate: -50% calc(-100% - 10px); padding: 5px 10px; border-radius: 10px; background: #1d2433; color: #fff; font-size: 0.78rem; font-weight: 600; white-space: nowrap; pointer-events: none; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25); }

	.live { position: absolute; left: 10px; top: 10px; display: flex; flex-wrap: wrap; gap: 6px; pointer-events: none; max-width: calc(100% - 70px); }
	.live .chip { background: rgba(255, 255, 255, 0.94); border-color: transparent; box-shadow: 0 2px 8px rgba(16, 24, 40, 0.12); font-size: 0.72rem; }
	.live .dot { width: 8px; height: 8px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.25); }
	.live .gold { width: 8px; height: 8px; border-radius: 2px; background: #e2b340; box-shadow: 0 0 0 3px rgba(226, 179, 64, 0.35); display: inline-block; }

	.tools { position: absolute; right: 10px; top: 10px; display: flex; flex-direction: column; gap: 6px; }
	.tool { width: 44px; height: 44px; border-radius: 12px; border: 0; background: rgba(255, 255, 255, 0.95); color: #1d2433; font: 700 1.15rem var(--font-display); box-shadow: 0 2px 8px rgba(16, 24, 40, 0.15); cursor: pointer; display: grid; place-items: center; }
	.tool:disabled { opacity: 0.45; cursor: default; }
	.tool.small { font-size: 0.8rem; }
	.tool:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }

	.info { position: absolute; right: 58px; top: 10px; width: min(300px, calc(100% - 78px)); background: #fff; border-radius: 14px; padding: 12px; box-shadow: 0 10px 30px rgba(16, 24, 40, 0.2); font-size: 0.84rem; display: grid; gap: 8px; z-index: 3; }
	.info p { margin: 0; }
	.info .btn { justify-self: start; }

	.cardwrap { position: absolute; left: 10px; right: 10px; bottom: 10px; display: flex; justify-content: center; z-index: 2; pointer-events: none; }
	.citycard { pointer-events: auto; width: 100%; max-width: 420px; box-shadow: 0 12px 34px rgba(16, 24, 40, 0.22); border-top: 4px solid var(--c); padding: 12px 14px; animation: rise 0.18s ease-out; }
	@keyframes rise { from { transform: translateY(12px); opacity: 0; } }
	.citycard .head { display: flex; align-items: center; gap: 10px; }
	.citycard .big { font-size: 1.9rem; line-height: 1; }
	.citycard h3 { font-size: 1.15rem; }
	.citycard .x { width: 44px; height: 44px; margin: -8px -10px -8px 0; border: 0; background: transparent; font-size: 1.5rem; line-height: 1; color: var(--muted); cursor: pointer; border-radius: 10px; }
	.citycard .nums { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 8px; font-size: 0.82rem; color: var(--muted); }
	.citycard .nums b { color: var(--fg); font-family: var(--font-display); font-size: 1.05rem; }
	.citycard .status { margin: 8px 0 2px; font-weight: 600; }
	.citycard .tiny { margin: 2px 0 0; }
	.ngrow { width: 100%; border: 0; border-top: 1px solid var(--line); background: transparent; font: inherit; text-align: left; cursor: pointer; min-height: 44px; }
	.grow { flex: 1; min-width: 0; }

	@container (min-width: 760px) {
		.cardwrap { left: auto; right: 62px; top: 10px; bottom: auto; width: 340px; }
	}
	/* Safari before 16 has no container queries: the viewport stands in for the map's own width (the map fills the screen) */
	@supports not (container-type: inline-size) {
		@media (min-width: 760px) {
			.cardwrap { left: auto; right: 62px; top: 10px; bottom: auto; width: 340px; }
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.loading .ball, .citycard { animation: none; }
		.halo, .labels, .pin { transition: none; }
	}
</style>
