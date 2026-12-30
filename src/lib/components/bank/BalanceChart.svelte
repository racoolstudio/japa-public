<script lang="ts">
	/**
	 * The statement's balance line: a step chart in plain SVG (no chart library). The balance holds until the next row moves
	 * it, so the line runs flat and then steps. `need` draws the proof-of-funds amount as a dashed line. Touch or move over
	 * it to read the balance at that moment. The labels are HTML over the picture, so their size is the page's, not the SVG's.
	 */
	import { dayLabel, hhmm, type Pt } from './statement.ts';

	let {
		pts,
		need = null,
		fmt,
		label
	}: { pts: Pt[]; need?: number | null; fmt: (v: number) => string; label: string } = $props();

	const W = 320;
	const H = 112;
	const padX = 6;
	const padTop = 8;
	const padBottom = 8;
	const t0 = $derived(pts[0]?.t ?? 0);
	const t1 = $derived(pts[pts.length - 1]?.t ?? 1);
	const top = $derived(Math.max(...pts.map((p) => p.v)));
	/** a requirement within reach of the line is drawn where it belongs; one far above it is pinned to the top edge, so the line stays readable */
	const needNear = $derived(need !== null && need > 0 && need <= top * 1.8);
	const range = $derived.by(() => {
		const vs = pts.map((p) => p.v);
		if (needNear && need !== null) vs.push(need);
		let lo = Math.min(...vs);
		let hi = Math.max(...vs);
		if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1 };
		if (hi === lo) {
			const m = Math.max(1, Math.abs(hi) * 0.1);
			return { lo: lo - m, hi: hi + m };
		}
		const m = (hi - lo) * 0.08;
		return { lo: lo - m, hi: hi + m };
	});
	const x = (t: number) => padX + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * padX);
	const y = (v: number) => padTop + (1 - (v - range.lo) / Math.max(1e-9, range.hi - range.lo)) * (H - padTop - padBottom);
	const line = $derived.by(() => {
		if (pts.length === 0) return '';
		let d = `M${x(pts[0].t).toFixed(1)} ${y(pts[0].v).toFixed(1)}`;
		for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i].t).toFixed(1)} V${y(pts[i].v).toFixed(1)}`;
		return d;
	});
	const area = $derived(line ? `${line} V${H - padBottom} H${x(pts[0].t).toFixed(1)} Z` : '');
	const needY = $derived(need !== null && need > 0 ? (needNear ? y(need) : 2) : null);
	const lo = $derived(Math.min(...pts.map((p) => p.v)));
	const hi = $derived(Math.max(...pts.map((p) => p.v)));

	// reading the balance at a moment: the last point at or before it
	let at = $state<number | null>(null);
	function valueAt(t: number) {
		let v = pts[0]?.v ?? 0;
		for (const p of pts) {
			if (p.t <= t) v = p.v;
			else break;
		}
		return v;
	}
	function move(e: PointerEvent) {
		const el = e.currentTarget as HTMLElement;
		const r = el.getBoundingClientRect();
		const f = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)));
		at = t0 + f * (t1 - t0);
	}
	const shown = $derived(at === null ? null : { t: at, v: valueAt(at) });
	const when = (t: number) => `${dayLabel(t)}, ${hhmm(t)}`;
</script>

<div class="chart" role="img" aria-label={label} onpointermove={move} onpointerdown={move} onpointerleave={() => (at = null)} onpointercancel={() => (at = null)} data-balance-chart>
	<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true" focusable="false">
		<defs>
			<linearGradient id="bal-fill" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="var(--accent)" stop-opacity="0.28" />
				<stop offset="1" stop-color="var(--accent)" stop-opacity="0.02" />
			</linearGradient>
		</defs>
		{#each [0.25, 0.5, 0.75] as f (f)}<line x1="0" x2={W} y1={padTop + f * (H - padTop - padBottom)} y2={padTop + f * (H - padTop - padBottom)} stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke" />{/each}
		{#if area}<path d={area} fill="url(#bal-fill)" />{/if}
		{#if needY !== null}<line x1="0" x2={W} y1={needY} y2={needY} stroke="var(--bad)" stroke-width="1.5" stroke-dasharray="5 4" vector-effect="non-scaling-stroke" />{/if}
		{#if line}<path d={line} fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />{/if}
		{#if shown}<line x1={x(shown.t)} x2={x(shown.t)} y1="0" y2={H} stroke="var(--fg)" stroke-width="1" stroke-opacity="0.45" vector-effect="non-scaling-stroke" />{/if}
	</svg>
	{#if shown}
		<span class="dot" style="left: {((shown.t - t0) / Math.max(1, t1 - t0)) * 100}%; top: {(y(shown.v) / H) * 100}%" aria-hidden="true"></span>
	{/if}
	<span class="lab top mono">{fmt(hi)}</span>
	{#if hi !== lo}<span class="lab bot mono">{fmt(lo)}</span>{/if}
	{#if need !== null && needY !== null}<span class="lab need" style="top: {needNear ? `calc(${(needY / H) * 100}% - 17px)` : '8px'}">{needNear ? '' : '▲ '}needed {fmt(need)}</span>{/if}
	{#if shown}
		<span class="tip" class:right={(shown.t - t0) / Math.max(1, t1 - t0) < 0.5} role="status">{when(shown.t)} · <b class="mono">{fmt(shown.v)}</b></span>
	{/if}
</div>

<style>
	.chart { position: relative; height: 112px; border-radius: 12px; background: var(--bg-2); border: 1px solid var(--line); touch-action: pan-y; overflow: hidden; }
	svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
	.lab { position: absolute; left: 8px; font-size: 0.75rem; line-height: 1; color: var(--muted); background: color-mix(in srgb, var(--bg-2) 78%, transparent); padding: 1px 3px; border-radius: 4px; pointer-events: none; }
	.lab.top { top: 4px; }
	.lab.bot { bottom: 4px; }
	.lab.need { right: 8px; left: auto; color: var(--bad); font-weight: 700; }
	.dot { position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--accent); border: 2px solid #fff; pointer-events: none; }
	.tip { position: absolute; top: 4px; font-size: 0.75rem; line-height: 1.25; background: var(--fg); color: #fff; padding: 3px 8px; border-radius: 8px; pointer-events: none; white-space: nowrap; }
	.tip.right { right: 6px; }
	.tip:not(.right) { left: 6px; }
</style>
