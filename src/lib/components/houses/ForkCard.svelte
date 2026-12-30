<script lang="ts">
	/**
	 * "Japa or Landlord? SAME MONEY. CHOOSE." (PROPERTY-SPEC §0.2 surprise 6, §4.5): your plan at today's rate, set against
	 * the best listing in your Nigerian city that costs no more, and the rest as a car. On the Japa desk and the Houses Buy
	 * tab. Share opens the card kit (ShareSource fork).
	 */
	import ShareSheet from '#lib/components/ShareSheet.svelte';
	import { fmtMoney } from '#lib/game/money.ts';
	import type { ForkQuote } from '#lib/game/houses.ts';
	import type { CardMe, ShareSource } from '#lib/share/share.ts';

	let { fork, me, compact = false }: { fork: ForkQuote; me: CardMe; compact?: boolean } = $props();
	const naira = (x: number) => fmtMoney(x, 'NGN');
	let sharing = $state<ShareSource | null>(null);
	const visa = $derived(fork.visa.replace(/^a /, '').replace(/^./, (c) => c.toUpperCase()));
	function share() {
		sharing = {
			type: 'fork',
			me,
			data: { visa: fork.visa, dest: fork.dest, city: fork.city, totalNaira: fork.totalNaira, parts: fork.parts.map((x) => ({ label: x.label, naira: x.naira })), listing: fork.listing ? { name: fork.listing.name, total: fork.listing.total } : null, car: fork.car ? { name: fork.car.name, price: fork.car.price } : null, restNaira: fork.restNaira, line: fork.line }
		};
	}
</script>

<section class="card fork stack" data-fork>
	<div class="row between" style="align-items: flex-start">
		<div>
			<h3>✈️ Japa or Landlord? 🔑</h3>
			<p class="tiny muted">{naira(fork.totalNaira)} at today's rate. The naira decides the price; you decide the rest.</p>
		</div>
		<button type="button" class="btn sm" onclick={share} data-fork-share>Share</button>
	</div>
	<div class="sides">
		<div class="side pass">
			<p class="tag">BOARDING PASS</p>
			<p class="big">{visa}</p>
			{#if !compact}
				<ul>
					{#each fork.parts as x (x.key)}<li><span>{x.label}</span><b class="mono">{naira(x.naira)}</b></li>{/each}
				</ul>
			{/if}
			<p class="tot"><span>All of it</span><b class="mono">{naira(fork.totalNaira)}</b></p>
		</div>
		<div class="or" aria-hidden="true">OR</div>
		<div class="side keys">
			<p class="tag">KEYS</p>
			<p class="big">{fork.listing?.name ?? 'A plot of land and a long story'}</p>
			<ul>
				{#if fork.listing}<li><span>All in, this week</span><b class="mono">{naira(fork.listing.total)}</b></li>{/if}
				{#if fork.car}<li><span>+ {fork.car.name}</span><b class="mono">{naira(fork.car.price)}</b></li>{/if}
				{#if fork.restNaira > 0}<li><span>+ change</span><b class="mono">{naira(fork.restNaira)}</b></li>{/if}
			</ul>
		</div>
	</div>
	<p class="verdict">SAME MONEY. CHOOSE.</p>
</section>

<ShareSheet source={sharing} onclose={() => (sharing = null)} />

<style>
	.fork { gap: 10px; background: linear-gradient(135deg, #0b1324, #3a1d12); color: #fff; border: 0; }
	.fork .muted { color: #cbd5e1; }
	.fork .btn { background: rgba(255, 255, 255, 0.12); color: #fff; border-color: rgba(255, 255, 255, 0.25); }
	.sides { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: stretch; }
	.side { border-radius: 12px; padding: 10px; display: flex; flex-direction: column; gap: 6px; color: #14181f; min-width: 0; }
	.pass { background: #fbfaf6; border-top: 8px solid #b3242a; }
	.keys { background: #f1ecd9; border-top: 8px solid #1d6b45; }
	.tag { font: 800 0.75rem var(--font-body); letter-spacing: 0.12em; color: #667085; margin: 0; }
	.big { font: 700 0.95rem/1.15 var(--font-display); margin: 0; overflow-wrap: anywhere; }
	ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
	li, .tot { display: flex; justify-content: space-between; gap: 6px; font-size: 0.72rem; }
	li span { color: #475467; overflow-wrap: anywhere; }
	.tot { margin-top: auto; border-top: 1px dashed #cbd5e1; padding-top: 5px; font-weight: 700; }
	.or { align-self: center; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: #fde68a; color: #1b1410; font: 800 0.8rem var(--font-display); }
	.verdict { text-align: center; font: 700 1.25rem var(--font-display); letter-spacing: 0.02em; color: #fde68a; margin: 0; }
	/* a phone: each amount under its label, so neither column wraps mid-word */
	@media (max-width: 520px) {
		li, .tot { display: grid; gap: 0; }
		.sides { gap: 6px; }
		.side { padding: 8px; }
		.or { width: 28px; height: 28px; font-size: 0.72rem; }
	}
	@media (max-width: 340px) {
		.sides { grid-template-columns: 1fr; }
		.or { justify-self: center; }
	}
</style>
