<script lang="ts">
	import { onMount } from 'svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// the e2e waits for this before it types: a field filled before hydration is emptied again
	let mounted = $state(false);
	onMount(() => (mounted = true));
	const when = (t: number | null | undefined) =>
		t ? new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' }) : '–';
</script>

<svelte:head><title>Players · Japa admin</title></svelte:head>

<!-- links to a player do not preload on hover: opening a player's page is logged, so only a real open should count -->
<div class="wrap page stack" style="padding-top: 24px; padding-bottom: 48px" data-admin-players data-mounted={mounted} data-sveltekit-preload-data="off">
	<a href="/admin" class="muted small back" data-back-admin>← Admin</a>
	<h1>Players</h1>
	<p class="small muted">Find a player by handle or email (the start of it is enough, capitals do not matter; an email also finds the same inbox written with dots or a +tag). Opening a player's page is written in the moderators' log with who, whom and when. Every action on it asks you to confirm and to give a reason.</p>

	{#if data.erased}<p class="card accent small" role="status" data-notice="ok">The account was erased. The log keeps only a hash of its handle (starting {data.erased}).</p>{/if}

	<form method="GET" class="stack" role="search" aria-label="Find a player" data-search>
		<label for="q">Handle or email</label>
		<div class="row">
			<input id="q" name="q" type="search" value={data.q} placeholder="tunde, or tunde@example.com" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="80" />
			<button class="btn primary">Search</button>
		</div>
	</form>

	{#if data.limited}
		<p class="card danger small" role="alert" data-notice="error">Slow down a little, then search again.</p>
	{:else if data.tooShort}
		<p class="small muted" data-too-short>Type at least {data.min} characters.</p>
	{:else if data.q}
		<section class="stack" data-results aria-label="Results">
			<p class="small muted" data-result-count>{data.results.length === 0 ? 'Nobody matches' : data.results.length >= data.max ? `The newest ${data.max} matches` : `${data.results.length} ${data.results.length === 1 ? 'match' : 'matches'}`}, newest account first.</p>
			{#each data.results as r (r.id)}
				<a class="card hit-row" href="/admin/players/{r.id}" data-result={r.handle} data-user-id={r.id}>
					<span class="row between wrap-row">
						<b class="who">@{r.handle}</b>
						<span class="row wrap-row chips">
							{#if r.banned}<span class="chip bad">banned</span>{/if}
							{#if r.isAdmin}<span class="chip">admin</span>{/if}
							<span class="chip" class:good={r.verified}>{r.verified ? 'email checked' : 'email not checked'}</span>
						</span>
					</span>
					<span class="small muted mail">{r.email.includes('.') ? r.email : r.emailClaim ? `no mailable address (typed ${r.emailClaim})` : 'no mailable address'}</span>
					<span class="tiny muted">joined {when(r.createdAt)}{r.city ? ` · ${r.city}` : ''}</span>
				</a>
			{/each}
		</section>
	{/if}

	<section class="card stack" data-recent>
		<h3>Recent actions on players</h3>
		{#each data.recent as a (a.id)}
			<div class="act" data-action={a.action}>
				<p class="small"><b>{a.label}</b> · {a.target ? `@${a.target}` : 'an erased account'} <span class="tiny muted">by {a.admin ? `@${a.admin}` : 'the system'} · {when(a.at)}</span></p>
				{#if a.note}<p class="tiny muted">{a.note}</p>{/if}
			</div>
		{:else}
			<p class="tiny muted">Nothing yet.</p>
		{/each}
	</section>
</div>

<style>
	.hit-row { display: grid; gap: 4px; text-decoration: none; color: inherit; }
	.hit-row:hover { border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); }
	.who, .mail { overflow-wrap: anywhere; }
	.chips { gap: 6px; }
	.act { display: grid; gap: 4px; padding-bottom: 8px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
	.act:last-child { border-bottom: 0; padding-bottom: 0; }
	.act p { margin: 0; }
	[type='search'] { min-width: 0; }
</style>
