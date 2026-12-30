<script lang="ts">
	/**
	 * The one slim banner an unverified player sees at the top of /play (the HUD carries it): "Verify your email · ri•••@gmail.example"
	 * and a big "Send link". It can be closed, and then stays closed for the rest of that day on this device. No badge, no
	 * counter, nothing that comes back by itself.
	 */
	import VerifyButton from './VerifyButton.svelte';
	import { closeToday } from '#lib/client/verify.ts';

	let { masked, onclose }: { masked: string; onclose: () => void } = $props();
	function close() {
		closeToday();
		onclose();
	}
</script>

<div class="vbanner" role="region" aria-label="Verify your email" data-verify-banner>
	<p class="vtxt">Verify your email · <b class="mono">{masked}</b></p>
	<VerifyButton inline />
	<button type="button" class="vx" aria-label="Close for today" onclick={close} data-verify-close>✕</button>
</div>

<style>
	.vbanner {
		max-width: 560px;
		margin: 6px auto 0;
		padding: 4px 0 4px 12px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 8px;
		border-radius: 14px;
		background: #fff7e0;
		border: 1px solid #f0d78c;
		color: #4a3a07;
		pointer-events: auto;
	}
	.vtxt { order: 0; flex: 1 1 150px; min-width: 0; margin: 0; font-size: 0.9rem; line-height: 1.3; overflow-wrap: anywhere; }
	.vx { order: 2; appearance: none; flex: none; min-width: 44px; min-height: 44px; border: 0; background: none; font: inherit; color: inherit; cursor: pointer; border-radius: 999px; }
	.vbanner :global(.vnote) { padding: 0 12px 6px 0; }
	.vbanner :global(.vbtn) { min-height: 44px; padding: 0 16px; }
</style>
