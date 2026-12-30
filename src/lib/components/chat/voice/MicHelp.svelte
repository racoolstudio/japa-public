<script lang="ts">
	/**
	 * When the mic does not work (PLACE-CHAT-SPEC §4.2.8): one inline message with its fix and "Try again" (44 px). The
	 * client never predicts the prompt (`permissions.query` is unreliable on phones); it explains the result. A tab opened
	 * before the deploy keeps the old `microphone=()` policy until a full load: Chrome can tell, and gets "Reload".
	 */
	import type { MicFailure } from '#lib/client/voice/mic.ts';
	import { platform } from '#lib/client/voice/support.ts';

	let { kind, ontry, ondismiss }: { kind: MicFailure | 'noRecorder' | 'broken'; ontry?: () => void; ondismiss?: () => void } = $props();

	const where = $derived(platform());
	const text = $derived.by(() => {
		if (kind === 'policy') return 'Reload Japa to use your mic.';
		if (kind === 'notFound') return 'No microphone found on this device.';
		if (kind === 'busy') return "Your mic is busy (a call?). Try again when it's free.";
		if (kind === 'noRecorder') return "This browser can't record voice notes. You can still listen and type.";
		if (kind === 'broken' || kind === 'other') return "That recording didn't work. Try again.";
		// denied
		if (where === 'iphoneSafari') return "Japa can't use your mic. In Safari, tap the page menu (aA) → Website Settings → Microphone → Allow. Then try again.";
		if (where === 'iphoneApp') return "Japa can't use your mic. Open the Settings app → Apps → Safari → Microphone → Ask. Then try again.";
		if (where === 'android') return "Japa can't use your mic. Tap the icon left of the address → Permissions → Microphone → Allow. Then try again.";
		return "Japa can't use your mic. Allow the microphone for this site in your browser's settings. Then try again.";
	});
	const retry = $derived(kind !== 'notFound' && kind !== 'noRecorder' && kind !== 'policy');
</script>

<div class="mic-help" role="alert" data-mic-help={kind}>
	<p class="grow">{text}</p>
	<div class="acts">
		{#if kind === 'policy'}
			<button type="button" class="btn sm" onclick={() => location.reload()}>Reload</button>
		{:else if retry && ontry}
			<button type="button" class="btn sm" onclick={() => ontry?.()}>Try again</button>
		{/if}
		{#if ondismiss}<button type="button" class="btn sm ghost x" onclick={() => ondismiss?.()} aria-label="Dismiss">✕</button>{/if}
	</div>
</div>

<style>
	.mic-help { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; padding: 6px 10px; border-radius: 12px; background: color-mix(in srgb, var(--bad) 10%, var(--card)); color: var(--fg); border: 1px solid color-mix(in srgb, var(--bad) 35%, var(--line)); font-size: 0.85rem; font-weight: 600; }
	.grow { flex: 1 1 180px; min-width: 0; margin: 0; }
	.acts { display: flex; gap: 6px; margin-left: auto; }
	.acts .btn { min-height: 44px; min-width: 44px; }
	.x { color: var(--bad); }
</style>
