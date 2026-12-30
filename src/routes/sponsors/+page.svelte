<script lang="ts">
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const n = (x: number) => Math.round(x).toLocaleString();
</script>

<svelte:head><title>Sponsors · Japa</title></svelte:head>

<div class="wrap page stack" style="padding-top: 24px">
	<a href="/" class="muted small back">← Japa</a>
	<h1>Sponsors</h1>
	<p class="muted small">The brands on the billboards right now. Every board shows its own views and taps, live from the database. <a href="/advertise">Book one</a>.</p>
	{#if data.sponsors.length}
		<div class="list">
			{#each data.sponsors as s (s.id)}
				<div class="item">
					{#if s.imageUrl}<img src={s.imageUrl} alt="" style="width: 56px; height: 36px; object-fit: cover; border-radius: 8px" />{/if}
					<div class="grow">
						<p><b>{s.advertiser}</b> <span class="tiny muted">{s.slotName}{s.city ? ` · ${s.city}` : ''}</span></p>
						<p class="tiny muted">{s.headline} · {n(s.views)} views · {n(s.clicks)} taps · until {new Date(s.activeUntil).toLocaleDateString()}</p>
					</div>
					<a class="btn sm" href="/ad/{s.id}" rel="nofollow sponsored">Visit</a>
				</div>
			{/each}
		</div>
	{:else}
		<div class="card"><p class="small muted">No boards are live right now. The city is waiting. <a href="/advertise">Be first</a>.</p></div>
	{/if}
</div>
