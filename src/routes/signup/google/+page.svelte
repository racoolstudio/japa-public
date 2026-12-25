<script lang="ts">
	import { enhance } from '$app/forms';
	import { dev } from '$app/env';
	import type { PageProps } from './$types';
	import { TRAITS, TRAIT_COUNT } from '#lib/game/config.ts';
	import { ORIGIN_LIST, ORIGINS, type OriginId } from '#lib/game/origins.ts';
	import LookEditor from '#lib/components/LookEditor.svelte';
	import { DEFAULT_LOOK, isFree, type Look } from '#lib/game/avatar.ts';
	let { data, form }: PageProps = $props();
	let picked = $state<string[]>(['hustler', 'sweetMouth']);
	let country = $state<OriginId>('NG');
	let startCity = $state('lagos');
	$effect(() => {
		const list = ORIGINS[country].cities;
		if (!list.some((c) => c.value === startCity)) startCity = list[0].value;
	});
	let look = $state<Look>({ ...DEFAULT_LOOK });
	const born = $derived.by(() => {
		const b = { ...look };
		for (const slot of ['top', 'bottom', 'shoes', 'hat', 'glasses', 'jewelry'] as const) if (!isFree(b[slot])) b[slot] = DEFAULT_LOOK[slot];
		return b;
	});
	function toggle(k: string) {
		if (picked.includes(k)) picked = picked.filter((x) => x !== k);
		else if (picked.length < TRAIT_COUNT) picked = [...picked, k];
		else picked = [...picked.slice(1), k];
	}
	// the same age question as /signup: only the year that turns 18 this (Lagos) year asks whether the birthday has passed
	const lagosYear = new Date(Date.now() + 3_600_000).getUTCFullYear();
	let year = $state('');
	$effect.pre(() => {
		if (form?.birthYear !== undefined) year = String(form.birthYear ?? '');
	});
	const borderline = $derived(Number(year) === lagosYear - 18 || !!(form as { askHad18?: boolean } | null | undefined)?.askHad18);
</script>

<svelte:head><title>Start a life with Google · Japa</title></svelte:head>

<div class="wrap page stack" style="max-width: 420px; padding-top: 40px">
	<a href="/" class="muted small back">← Japa</a>
	<h1>Start a life</h1>
	{#if data.paused || !data.who}
		<div class="card accent small" role="status" data-signups-paused><b>New sign-ups are paused.</b> If you already have an account, <a href="/login">log in</a> as usual. Check back soon.</div>
	{:else}
	<p class="muted">Google knows you as <b>{data.who.name || 'you'}</b> ({data.who.masked}). Pick a handle and answer one question. You do not choose how you are born. Nobody does.</p>
	<form method="POST" use:enhance class="stack card" data-google-signup>
		<div>
			<p class="small" style="margin: 0 0 6px"><b>Your look</b> <span class="tiny muted">first, because everybody will see it</span></p>
			<LookEditor bind:look size={300} big />
			{#each Object.entries(born) as [k, v] (k)}<input type="hidden" name={k} value={v} />{/each}
		</div>
		<div>
			<p class="small" style="margin: 0 0 6px"><b>Personality</b> <span class="tiny muted">pick {TRAIT_COUNT}</span></p>
			<div class="row wrap-row" style="gap: 6px">
				{#each Object.entries(TRAITS) as [k, t] (k)}
					<button type="button" class="btn sm {picked.includes(k) ? 'on' : ''}" title={t.blurb} aria-pressed={picked.includes(k)} onclick={() => toggle(k)}>{t.emoji} {t.name}</button>
				{/each}
			</div>
			{#each picked as k (k)}<input type="hidden" name="trait" value={k} />{/each}
		</div>
		<div>
			<label for="origin">Where are you from?</label>
			<select id="origin" name="origin" bind:value={country}>
				{#each ORIGIN_LIST as id (id)}
					<option value={id}>{ORIGINS[id].flag} {ORIGINS[id].name} · {ORIGINS[id].leave}</option>
				{/each}
			</select>
		</div>
		<div>
			<label for="city">Where are you starting?</label>
			<select id="city" name="city" bind:value={startCity}>
				{#each ORIGINS[country].cities as c (c.value)}
					<option value={c.value}>{ORIGINS[country].flag} {c.label}</option>
				{/each}
			</select>
		</div>
		<div>
			<label for="dream">The dream</label>
			<select id="dream" name="dream">
				<option value="uk">🇬🇧 London. Always said it.</option>
				<option value="ca">🇨🇦 Canada. "Just go and come."</option>
				<option value="us">🇺🇸 America. Houston, specifically.</option>
				<option value="stay">🇳🇬 Stay and build. (Everyone laughs.)</option>
			</select>
		</div>
		<div>
			<label for="handle">Handle</label>
			<input id="handle" name="handle" value={form?.handle ?? ''} placeholder="e.g. tunde_jr" autocomplete="username" required minlength="3" maxlength="16" pattern={'[A-Za-z0-9_]{3,16}'} title="3 to 16 letters, numbers or underscores" />
			<p class="tiny muted hint">3 to 16 letters, numbers or _. Everybody sees it.</p>
		</div>
		<div>
			<label for="birthYear">Year you were born</label>
			<input id="birthYear" name="birthYear" bind:value={year} inputmode="numeric" autocomplete="bday-year" placeholder="e.g. 1999" minlength="4" maxlength="4" pattern={'[0-9]{4}'} title="Four digits, like 1999" required={!dev} />
			<p class="tiny muted hint">Japa is 18+. We keep only whether you are 18, not the year.</p>
			{#if borderline}
				<label class="row tiny had18"><input type="checkbox" name="had18" value="1" /> I have had my 18th birthday this year</label>
			{/if}
		</div>
		{#if form?.error}<div class="card danger small" role="alert" id="signup-error">{form.error}</div>{/if}
		<button class="btn primary block">Be born</button>
		<p class="tiny muted">By starting a life you agree to the <a href="/terms">terms</a>. What we keep is in the <a href="/privacy">privacy page</a>.</p>
	</form>
	{/if}
</div>

<style>
	.hint { margin-top: 4px; }
	.had18 { gap: 6px; margin-top: 6px; align-items: center; }
	.had18 input { width: auto; }
</style>
