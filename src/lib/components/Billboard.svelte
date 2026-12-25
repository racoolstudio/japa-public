<script lang="ts">
	import { BILLBOARD_SLOTS } from '#lib/game/config.ts';
	import type { Billboard } from '#lib/server/billboards.ts';
	import { adOnScreen } from '#lib/components/adBeacon.ts';
	let { slotKey, ad }: { slotKey: string; ad: Billboard | null } = $props();
	const meta = $derived(BILLBOARD_SLOTS[slotKey]);
</script>

{#if ad}
	<a class="billboard" href="/ad/{ad.id}" target="_blank" rel="noopener sponsored" use:adOnScreen={ad.id}>
		{#if ad.imageUrl}<img src={ad.imageUrl} alt="" />{/if}
		<div class="grow">
			<div class="tag">Sponsored · {meta.name}</div>
			<b>{ad.headline}</b>
			<p class="muted small">{ad.advertiser}</p>
		</div>
	</a>
{:else}
	<a class="billboard" href="/advertise">
		<div class="grow">
			<div class="tag">{meta.name}</div>
			<b>Your ad here</b>
			<p class="muted small">Business rate: ₦{meta.priceNaira.toLocaleString()} a week, real money. Real players, real taps.</p>
		</div>
	</a>
{/if}
