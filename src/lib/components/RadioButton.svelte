<script lang="ts">
	/**
	 * The 📻 button (owner, 15 Oct: a radio on the map and in interiors): opens the radio's panel (Radio.svelte, loaded on
	 * the first open); while the radio plays it shows three little bars. The radio itself lives in the sound engine, so it
	 * plays on across pages and holds in prayer halls (sound.svelte.ts radioState).
	 */
	import { radioState } from '#lib/client/sound.svelte.ts';
	import type RadioT from '#lib/components/Radio.svelte';

	let { tone = 'dark' }: { tone?: 'dark' | 'light' } = $props();
	let open = $state(false);
	let Panel = $state.raw<typeof RadioT | null>(null);
	let btn = $state<HTMLButtonElement | null>(null);
	const live = $derived(radioState.on && !radioState.held);
	function toggle() {
		open = !open;
		if (open && !Panel)
			import('#lib/components/Radio.svelte')
				.then((m) => (Panel = m.default))
				.catch(() => (open = false));
	}
</script>

<button bind:this={btn} type="button" class="rb {tone}" class:live aria-label={live ? 'Radio, playing' : 'Radio'} aria-haspopup="dialog" aria-expanded={open} data-radio-btn={live ? 'on' : 'off'} onclick={toggle}>
	<span aria-hidden="true">📻</span>{#if live}<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>{/if}
</button>
{#if open && Panel}
	<Panel
		onclose={() => {
			open = false;
			btn?.focus({ preventScroll: true });
		}}
	/>
{/if}

<style>
	.rb { position: relative; pointer-events: auto; display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: 44px; min-height: 44px; padding: 0 10px; border: 0; border-radius: 999px; font: 700 1rem/1 var(--font-body, system-ui); cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25); }
	.rb.dark { background: rgba(15, 23, 42, 0.78); color: #f8fafc; }
	.rb.light { background: rgba(255, 255, 255, 0.96); color: #1b2333; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18); }
	.rb.live { outline: 2px solid #22c55e; outline-offset: -2px; }
	.rb:focus-visible { outline: 3px solid #22c55e; outline-offset: 2px; }
	.eq { display: inline-flex; align-items: flex-end; gap: 2px; height: 12px; }
	.eq i { display: block; width: 3px; height: 100%; background: #22c55e; border-radius: 1px; transform-origin: bottom; animation: eq 0.9s ease-in-out infinite; }
	.eq i:nth-child(2) { animation-delay: -0.3s; }
	.eq i:nth-child(3) { animation-delay: -0.6s; }
	@keyframes eq { 0%, 100% { transform: scaleY(0.35); } 50% { transform: scaleY(1); } }
	@media (prefers-reduced-motion: reduce) { .eq i { animation: none; transform: scaleY(0.7); } }
</style>
