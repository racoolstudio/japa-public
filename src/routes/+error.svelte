<script lang="ts">
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { CHUNK_ERROR, lastChunkReload, RELOAD_GUARD_MS, reloadOnce } from '../hooks.client.ts';

	const status = $derived(page.status);
	// a lazy chunk that is gone after a deploy or a dev reload (SIM-SPEC §7.1): reload once, then show this card
	const chunk = $derived(CHUNK_ERROR.test(page.error?.message ?? ''));
	let reloading = $state(false);
	onMount(() => {
		if (!chunk) return;
		const last = lastChunkReload();
		if (!last || Date.now() - last >= RELOAD_GUARD_MS) reloading = reloadOnce(page.url.href);
	});
	const loggedIn = $derived(!!page.data?.user);
	// SvelteKit's stock messages say nothing a player can use; our own (error(404, 'Nobody called @x')) do
	const custom = $derived(
		chunk ? 'Japa was updated while you played. Try again to load the new version.' : page.error?.message && !['Not Found', 'Internal Error'].includes(page.error.message) ? page.error.message : ''
	);
	const title = $derived(status === 404 ? 'Wrong turn.' : status >= 500 ? 'Something broke.' : 'No way through.');
	const blurb = $derived(
		status === 404
			? 'This street is not on the map. Even the danfo driver does not know it.'
			: status >= 500
				? 'NEPA took light on our side. Your game is saved. Try again in a minute.'
				: 'That did not work out. Go back and try another road.'
	);
</script>

<svelte:head><title>{title} · Japa</title></svelte:head>

<div data-error-card={reloading ? 'reloading' : status} class="wrap page stack err">
	<span class="code mono">{status}</span>
	<h1>{title}</h1>
	<p class="muted">{blurb}</p>
	{#if custom}<div class="card small">{custom}</div>{/if}
	<a class="btn primary block" href={loggedIn ? '/play' : '/'}>{loggedIn ? 'Back to the city' : 'Back to Japa'}</a>
	{#if status >= 500}<button class="btn ghost block" onclick={() => location.reload()}>Try again</button>{/if}
</div>

<style>
	.err {
		max-width: 420px;
		padding: 18vh 16px 96px;
		text-align: center;
	}
	.code {
		font-size: 3.2rem;
		font-weight: 800;
		line-height: 1;
		color: var(--accent);
		opacity: 0.85;
	}
</style>
