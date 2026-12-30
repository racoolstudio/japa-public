<script lang="ts">
	/**
	 * Two small charts for the Houses app. `lines`: the price index in naira (solid) with the same house in pounds over it
	 * (dashed), both from 1 at the first point (PROPERTY-SPEC §5.1 news strip). `bars`: a property's last Saturdays, money in
	 * above the line and money out below it (the 8-week ledger).
	 */
	let {
		naira = [],
		pounds = [],
		bars = [],
		height = 56,
		label = ''
	}: { naira?: number[]; pounds?: number[]; bars?: { inn: number; out: number }[]; height?: number; label?: string } = $props();

	const W = 240;
	const pad = 4;
	const path = (ys: number[], lo: number, hi: number) => {
		if (ys.length < 2) return '';
		const span = hi - lo || 1;
		return ys.map((y, i) => `${i ? 'L' : 'M'}${(pad + (i * (W - 2 * pad)) / (ys.length - 1)).toFixed(1)} ${(pad + (1 - (y - lo) / span) * (height - 2 * pad)).toFixed(1)}`).join(' ');
	};
	const range = $derived.by(() => {
		const all = [...naira, ...pounds].filter(Number.isFinite);
		if (!all.length) return { lo: 0.98, hi: 1.02 };
		const lo = Math.min(...all, 1), hi = Math.max(...all, 1);
		const m = Math.max(0.004, (hi - lo) * 0.12);
		return { lo: lo - m, hi: hi + m };
	});
	const base = $derived(pad + (1 - (1 - range.lo) / (range.hi - range.lo || 1)) * (height - 2 * pad));
	const maxBar = $derived(Math.max(1, ...bars.map((b) => Math.max(b.inn, b.out))));
</script>

{#if bars.length}
	<svg class="spark" viewBox="0 0 {W} {height}" role="img" aria-label={label || 'Money in and out, by Saturday'}>
		<line x1="0" x2={W} y1={height / 2} y2={height / 2} stroke="var(--line)" stroke-width="1" />
		{#each bars as b, i (i)}
			{@const bw = (W - 2 * pad) / Math.max(8, bars.length) - 4}
			{@const x = pad + i * ((W - 2 * pad) / Math.max(8, bars.length)) + 2}
			{@const hin = (b.inn / maxBar) * (height / 2 - 3)}
			{@const hout = (b.out / maxBar) * (height / 2 - 3)}
			<rect {x} y={height / 2 - hin} width={bw} height={Math.max(0, hin)} rx="2" fill="var(--good)" />
			<rect {x} y={height / 2} width={bw} height={Math.max(0, hout)} rx="2" fill="var(--bad)" opacity="0.75" />
		{/each}
	</svg>
{:else}
	<svg class="spark" viewBox="0 0 {W} {height}" role="img" aria-label={label || 'The price index, in naira and in pounds'}>
		<line x1="0" x2={W} y1={base} y2={base} stroke="var(--line)" stroke-width="1" stroke-dasharray="2 3" />
		{#if pounds.length > 1}<path d={path(pounds, range.lo, range.hi)} fill="none" stroke="var(--bad)" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round" />{/if}
		{#if naira.length > 1}<path d={path(naira, range.lo, range.hi)} fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />{/if}
	</svg>
{/if}

<style>
	.spark { display: block; width: 100%; height: auto; overflow: visible; }
</style>
