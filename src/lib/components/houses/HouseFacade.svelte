<script lang="ts">
	/**
	 * A house, drawn from the street (PROPERTY-SPEC §5.1 "snapshot"): the shell's shape by tier, the walls in your paint,
	 * the state of it (stains and cracks as condition falls), who is in it (a light on, a washing line, Mummy's pot plants,
	 * Uncle Dayo's generator, a padlock), THIS HOUSE IS NOT FOR SALE stencilled in red when signed, and the TO LET board
	 * while it is listed. SVG only: no WebGL, so a dashboard of eight houses costs nothing on a phone.
	 */
	import type { PropTier } from '#lib/game/property.ts';
	import type { PropUse } from '#lib/game/types.ts';

	let {
		tier = 'selfcon',
		paint = '#efece4',
		sign = false,
		toLet = false,
		condition = 90,
		use = 'vacant',
		label = ''
	}: { tier?: PropTier; paint?: string; sign?: boolean; toLet?: boolean; condition?: number; use?: PropUse | 'listing'; label?: string } = $props();

	const uid = $props.id();
	const shade = (hex: string, k: number) => {
		const m = /^#?([0-9a-f]{6})$/i.exec(hex);
		if (!m) return hex;
		const n = parseInt(m[1], 16);
		const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)));
		return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
	};
	const wall = $derived(/^#[0-9a-f]{6}$/i.test(paint) ? paint : '#efece4');
	const wallDark = $derived(shade(wall, 0.82));
	const worn = $derived(condition < 60);
	const cracked = $derived(condition < 35);
	const boarded = $derived(condition < 20);
	const glow = $derived(use === 'self' ? '#fde68a' : use === 'mummy' ? '#fef3c7' : '#9fb7c9');
	/** the building's box per tier */
	const B = $derived(tier === 'compound' ? { x: 22, y: 78, w: 276, h: 66 } : tier === 'flat' ? { x: 78, y: 34, w: 164, h: 110 } : { x: 92, y: 70, w: 136, h: 74 });
	const windows = $derived.by(() => {
		if (tier === 'compound') return [40, 78, 116, 186, 224, 262].map((x) => ({ x, y: 96, w: 24, h: 22 }));
		if (tier === 'flat') return [96, 134, 186, 214].flatMap((x, i) => [{ x: i < 2 ? x : x - 8, y: 50, w: 26, h: 24 }, { x: i < 2 ? x : x - 8, y: 98, w: 26, h: 22 }]).slice(0, 7);
		return [{ x: 108, y: 88, w: 30, h: 24 }, { x: 186, y: 88, w: 28, h: 24 }];
	});
	const door = $derived(tier === 'compound' ? { x: 148, y: 98, w: 24, h: 46 } : tier === 'flat' ? { x: 148, y: 104, w: 24, h: 40 } : { x: 150, y: 100, w: 20, h: 44 });
</script>

<svg class="facade" viewBox="0 0 320 180" role="img" aria-label={label || 'A house'} preserveAspectRatio="xMidYMid slice">
	<defs>
		<linearGradient id="sky-{uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe6f7" /><stop offset="1" stop-color="#f4f9fc" /></linearGradient>
	</defs>
	<rect width="320" height="180" fill="url(#sky-{uid})" />
	<!-- a palm and the neighbour's water tank: Lagos in two shapes -->
	<g opacity="0.55">
		<rect x="286" y="40" width="4" height="70" fill="#8a6a43" />
		<path d="M288 42 q-22 -6 -30 8 M288 42 q20 -8 28 6 M288 42 q-12 -16 -26 -14 M288 42 q14 -16 26 -12" stroke="#3f7d4a" stroke-width="5" fill="none" stroke-linecap="round" />
		<rect x="14" y="54" width="22" height="18" rx="3" fill="#1f2937" />
		<rect x="18" y="72" width="3" height="20" fill="#6b7280" /><rect x="29" y="72" width="3" height="20" fill="#6b7280" />
	</g>
	<!-- the road: laterite, a gutter -->
	<rect y="150" width="320" height="30" fill="#d9c49c" />
	<rect y="148" width="320" height="4" fill="#9c8a6a" />
	<!-- the building -->
	{#if tier === 'compound'}
		<!-- zinc roof, rusting where it always rusts -->
		<polygon points="12,80 160,56 308,80" fill="#9aa1a8" />
		{#each Array.from({ length: 24 }, (_, i) => i) as i (i)}<line x1={18 + i * 12} y1="80" x2={18 + i * 12 + (i < 12 ? 6 : -6)} y2={i < 12 ? 80 - (i * 12 + 6) * 0.16 : 80 - (290 - i * 12) * 0.16} stroke="#7d848b" stroke-width="1.2" />{/each}
		<path d="M60 74 l18 -3 l4 6 z M220 70 l24 4 l-6 5 z" fill="#a0592c" opacity="0.75" />
	{:else if tier === 'flat'}
		<rect x={B.x - 6} y={B.y - 8} width={B.w + 12} height="10" fill={wallDark} />
		<rect x={B.x + 120} y={B.y - 24} width="26" height="16" rx="2" fill="#1f2937" />
	{:else}
		<rect x={B.x - 6} y={B.y - 8} width={B.w + 12} height="10" fill={wallDark} />
	{/if}
	<rect x={B.x} y={B.y} width={B.w} height={B.h} fill={wall} stroke={wallDark} stroke-width="1.5" />
	{#if tier === 'flat'}
		<!-- the balcony between the floors, and the AC units every flat has -->
		<rect x={B.x - 4} y="84" width={B.w + 8} height="5" fill={wallDark} />
		{#each [B.x + 6, B.x + 30, B.x + 54, B.x + 78, B.x + 102, B.x + 126, B.x + 150] as x (x)}<rect {x} y="74" width="2" height="10" fill="#4b5563" />{/each}
		<rect x={B.x - 4} y="72" width={B.w + 8} height="2.5" fill="#4b5563" />
		<rect x={B.x + B.w - 30} y="56" width="18" height="12" rx="1.5" fill="#e5e7eb" stroke="#9ca3af" />
		<rect x={B.x + 6} y="108" width="18" height="12" rx="1.5" fill="#e5e7eb" stroke="#9ca3af" />
	{/if}
	{#if worn}
		<!-- rain stains under the roof and damp at the foot of the wall -->
		<path d="M{B.x + 10} {B.y} q4 18 0 30 q-3 -12 -6 -30 z M{B.x + B.w - 40} {B.y} q5 14 1 24 q-4 -10 -6 -24 z" fill="#8a7a5a" opacity="0.28" />
		<rect x={B.x} y={B.y + B.h - 10} width={B.w} height="10" fill="#6b5b3e" opacity="0.18" />
	{/if}
	{#if cracked}
		<path d="M{B.x + 40} {B.y + 8} l6 10 l-4 8 l8 12 l-3 9 M{B.x + B.w - 30} {B.y + 20} l-5 9 l6 7 l-4 10" stroke="#3f3a32" stroke-width="1.4" fill="none" opacity="0.7" />
	{/if}
	<!-- louvre windows: blades, or planks when nobody can live there -->
	{#each windows as w, i (i)}
		<rect x={w.x} y={w.y} width={w.w} height={w.h} fill={boarded ? '#7c5a36' : glow} stroke="#374151" stroke-width="1.2" />
		{#if boarded}
			<line x1={w.x - 2} y1={w.y + 4} x2={w.x + w.w + 2} y2={w.y + w.h - 6} stroke="#5b3f22" stroke-width="3" />
			<line x1={w.x - 2} y1={w.y + w.h - 4} x2={w.x + w.w + 2} y2={w.y + 6} stroke="#5b3f22" stroke-width="3" />
		{:else}
			{#each [0.22, 0.44, 0.66, 0.88] as k (k)}<line x1={w.x + 1} y1={w.y + w.h * k} x2={w.x + w.w - 1} y2={w.y + w.h * k} stroke="#4b5563" stroke-width="0.9" opacity="0.65" />{/each}
			{#if use === 'mummy' && i === 0}
				<!-- Mummy's curtains, flowered -->
				<path d="M{w.x} {w.y} q{w.w / 4} {w.h / 2} 0 {w.h} z M{w.x + w.w} {w.y} q{-w.w / 4} {w.h / 2} 0 {w.h} z" fill="#db2777" opacity="0.85" />
			{/if}
		{/if}
	{/each}
	<rect x={door.x} y={door.y} width={door.w} height={door.h} fill="#5b3a29" stroke="#2f1d14" stroke-width="1.2" />
	<circle cx={door.x + door.w - 5} cy={door.y + door.h / 2} r="1.6" fill="#fbbf24" />
	<!-- the front wall and the gate -->
	<rect x="8" y="126" width="304" height="24" fill="#e6dfcf" stroke="#b8ad95" stroke-width="1" />
	<rect x="8" y="122" width="304" height="5" fill="#cfc5ad" />
	<rect x="136" y="118" width="48" height="32" fill="#1f2937" />
	{#each [142, 150, 158, 166, 174] as x (x)}<line x1={x} y1="120" x2={x} y2="150" stroke="#4b5563" stroke-width="1.5" />{/each}
	{#if use === 'vacant'}
		<rect x="157" y="132" width="7" height="7" rx="1" fill="#d4a017" /><path d="M158.5 132 v-3 a2 2 0 0 1 4 0 v3" stroke="#a16207" stroke-width="1.3" fill="none" />
	{/if}
	{#if use === 'mummy'}
		{#each [22, 40, 270, 288] as x (x)}<g transform="translate({x} 112)"><rect x="-6" y="6" width="12" height="9" fill="#b45309" /><circle cx="-3" cy="2" r="5" fill="#16a34a" /><circle cx="3" cy="0" r="5" fill="#22c55e" /><circle cx="0" cy="-2" r="2.2" fill="#f472b6" /></g>{/each}
	{/if}
	{#if use === 'family'}
		<!-- Uncle Dayo's own generator, and his own opinions -->
		<g transform="translate(250 104)"><rect width="34" height="20" rx="2" fill="#dc2626" /><rect x="4" y="4" width="12" height="8" fill="#1f2937" /><circle cx="26" cy="10" r="4" fill="#1f2937" /><path d="M34 2 q8 -6 4 -14 q8 -2 6 -10" stroke="#9ca3af" stroke-width="3" fill="none" opacity="0.6" stroke-linecap="round" /></g>
	{/if}
	{#if use === 'let'}
		<!-- somebody lives here: the washing line -->
		<line x1="20" y1="104" x2="96" y2="108" stroke="#6b7280" stroke-width="1" />
		{#each [[30, '#2563eb'], [46, '#f59e0b'], [62, '#16a34a'], [78, '#e11d48']] as [x, c] (x)}<rect x={Number(x)} y={104 + (Number(x) - 20) * 0.05} width="10" height="13" fill={String(c)} />{/each}
	{/if}
	{#if sign}
		<!-- the stencil, in red, on the wall by the gate -->
		<g class="stencil" transform="rotate(-1.5 72 138)">
			<text x="72" y="135" text-anchor="middle">THIS HOUSE IS</text>
			<text x="72" y="146" text-anchor="middle">NOT FOR SALE</text>
		</g>
		<g class="stencil small" transform="rotate(1 248 140)"><text x="248" y="142" text-anchor="middle">BEWARE OF 419</text></g>
	{/if}
	{#if toLet}
		<!-- the agent's board, on a stick, leaning -->
		<g transform="rotate(4 298 112)">
			<rect x="296" y="88" width="3" height="60" fill="#7c5a36" />
			<rect x="244" y="70" width="70" height="40" rx="2" fill="#fff" stroke="#111827" stroke-width="1.5" />
			<text x="279" y="88" text-anchor="middle" class="tolet">TO LET</text>
			<text x="279" y="97" text-anchor="middle" class="tolet small">NO AGENT.</text>
			<text x="279" y="105" text-anchor="middle" class="tolet tiny">(THERE IS AN AGENT.)</text>
		</g>
	{/if}
</svg>

<style>
	.facade { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; border-radius: 12px; background: #e8f2f9; }
	.stencil text { font: 900 10.5px 'Courier New', ui-monospace, monospace; fill: #c4262c; letter-spacing: 0.6px; opacity: 0.92; }
	.stencil.small text { font-size: 7.5px; }
	.tolet { font: 900 13px var(--font-display, system-ui), sans-serif; fill: #c4262c; }
	.tolet.small { font: 800 6.5px var(--font-body, system-ui), sans-serif; fill: #111827; }
	.tolet.tiny { font: 600 5.2px var(--font-body, system-ui), sans-serif; fill: #374151; }
</style>
