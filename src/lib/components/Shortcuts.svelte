<script lang="ts">
	import { goto } from '$app/navigation';
	import { inertOthers, isTyping, moveFocus, setShortcuts, shortcutsOn } from '#lib/components/ui.ts';

	let help = $state(false);
	let on = $state(true);
	let box = $state<HTMLElement | null>(null);
	let { onphone }: { onphone?: () => void } = $props();
	const ROUTES: Record<string, string> = { m: '/play', j: '/play/japa', e: '/play/me', g: '/play/gist', b: '/play/board', v: '/play/gov', d: '/play/home', k: '/play/houses' };
	const LIST = [
		['M', 'Open the map'],
		['1–9', 'Open a place (first nine in the strip)'],
		['H', 'Go home'],
		['Esc', 'Close the sheet'],
		['J', 'Japa desk'],
		['S', 'Open or close your stats (top bar)'],
		['E', 'Me: skills, assets, looks'],
		['G', 'Gist'],
		['P', 'Phone (messages, bank, jobs)'],
		['B', 'Rich List board'],
		['V', 'Government house'],
		['D', 'Design your room'],
		['K', 'Houses (rent, buy, let)'],
		['?', 'This list']
	];

	$effect(() => {
		on = shortcutsOn();
		const sync = (e: Event) => (on = (e as CustomEvent<boolean>).detail);
		window.addEventListener('japa:shortcuts', sync);
		return () => window.removeEventListener('japa:shortcuts', sync);
	});
	$effect(() => {
		if (!help) return;
		const release = inertOthers(['.hudwrap', 'main', '.nav']);
		const restore = moveFocus(box?.querySelector<HTMLElement>('button'));
		return () => {
			release();
			restore();
		};
	});

	function onKey(e: KeyboardEvent) {
		// a page that handled the key itself (e.g. an editor) wins
		if (e.key === 'Escape' && help) {
			help = false;
			return;
		}
		if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
		// '?' always works, so the list (and the switch to turn shortcuts back on) stays reachable
		if (e.key === '?') {
			help = !help;
			e.preventDefault();
			return;
		}
		if (!on) return;
		// S opens the full stats under the HUD pill (SIM-SPEC §7.2)
		if (e.key.toLowerCase() === 's') {
			e.preventDefault();
			window.dispatchEvent(new CustomEvent('japa:hud'));
			return;
		}
		if (e.key.toLowerCase() === 'p' && onphone) {
			e.preventDefault();
			onphone();
			return;
		}
		const to = ROUTES[e.key.toLowerCase()];
		if (to) {
			e.preventDefault();
			goto(to);
		}
	}
	function toggle() {
		setShortcuts(!on);
	}
</script>

<svelte:window onkeydown={onKey} />

<button type="button" class="keyhint" onclick={() => (help = true)} aria-label="Keyboard shortcuts">⌨️ ? shortcuts</button>

{#if help}
	<div class="backdrop" onclick={() => (help = false)} role="presentation"></div>
	<div class="card stack keys" role="dialog" aria-modal="true" aria-labelledby="keys-title" bind:this={box}>
		<div class="row between"><h3 id="keys-title">⌨️ Shortcuts</h3><button class="btn sm ghost" onclick={() => (help = false)} aria-label="Close">✕</button></div>
		<label class="row switch" style="gap: 8px; margin: 0; color: var(--fg)">
			<input type="checkbox" checked={on} onchange={toggle} style="width: auto; min-height: 0" />
			<span class="small">Single-key shortcuts {on ? 'on' : 'off'}</span>
		</label>
		<div class="grid2" style:opacity={on ? 1 : 0.5}>
			{#each LIST as [k, what] (k)}
				<div class="row" style="gap: 8px"><kbd>{k}</kbd><span class="small">{what}</span></div>
			{/each}
		</div>
		<p class="tiny muted">Desktop only. On a phone, your thumb is the shortcut.</p>
	</div>
{/if}

<style>
	.backdrop { position: fixed; inset: 0; background: rgba(29, 36, 51, 0.35); z-index: 60; }
	.keys { position: fixed; z-index: 61; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(460px, calc(100vw - 32px)); gap: 10px; }
	kbd { display: inline-block; min-width: 26px; text-align: center; padding: 2px 6px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg-2); font: 600 12px/1.4 var(--font-body, inherit); }
	/* a quiet hint, only where there is a keyboard and a mouse */
	/* above the map's corner, where the OpenStreetMap credit sits (it must stay readable) */
	.keyhint { display: none; position: fixed; right: 14px; bottom: 96px; z-index: 25; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.92); color: var(--muted); font: 600 0.72rem var(--font-body, inherit); padding: 5px 9px; border-radius: 999px; cursor: pointer; box-shadow: 0 4px 10px rgba(0, 0, 0, 0.12); }
	@media (min-width: 1024px) and (hover: hover) and (pointer: fine) {
		.keyhint { display: inline-block; }
	}
</style>
