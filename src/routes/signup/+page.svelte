<script lang="ts">
	import { enhance } from '$app/forms';
	import { dev } from '$app/env';
	import type { PageProps } from './$types';
	import { TRAITS, TRAIT_COUNT, TRUST_PROMISE } from '#lib/game/config.ts';
	import { ORIGIN_LIST, ORIGINS, type OriginId } from '#lib/game/origins.ts';
	import LookEditor from '#lib/components/LookEditor.svelte';
	import GoogleButton from '#lib/components/GoogleButton.svelte';
	import { DEFAULT_LOOK, isFree, type Look } from '#lib/game/avatar.ts';
	let { data, form }: PageProps = $props();
	const DREAM_NAME: Record<string, string> = { uk: '🇬🇧 London', ca: '🇨🇦 Canada', us: '🇺🇸 Houston', stay: '🇳🇬 staying to build' };
	const pre = $derived(data.prefill);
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
	// Wave 0.3: the year you were born. Only the year that turns 18 this (Lagos) year asks whether the birthday has passed
	const lagosYear = new Date(Date.now() + 3_600_000).getUTCFullYear();
	let year = $state('');
	$effect.pre(() => {
		if (form?.birthYear !== undefined) year = String(form.birthYear ?? '');
	});
	const borderline = $derived(Number(year) === lagosYear - 18 || !!(form as { askHad18?: boolean } | null | undefined)?.askHad18);
	// which field the server's error is about, so it can be marked invalid
	const bad = $derived(!form?.error ? '' : /handle/i.test(form.error) ? 'handle' : /email|inbox/i.test(form.error) ? 'email' : /password/i.test(form.error) ? 'password' : /born|birthday|18/i.test(form.error) ? 'birthYear' : '');
	const described = (field: string, hint = '') => [hint, bad === field ? 'signup-error' : ''].filter(Boolean).join(' ') || undefined;
</script>

<svelte:head><title>Start a life · Japa</title></svelte:head>

<div class="wrap page stack" style="max-width: 420px; padding-top: 40px">
	<a href="/" class="muted small back">← Japa</a>
	<h1>Start a life</h1>
	<p class="muted">You do not choose how you are born. Nobody does.</p>
	{#if data.googleError}<div class="card danger small" role="alert" data-google-error>{data.googleError}</div>{/if}
	{#if data.paused}
		<div class="card accent small" role="status" data-signups-paused><b>New sign-ups are paused.</b> If you already have an account, <a href="/login">log in</a> as usual. Check back soon.</div>
	{/if}
	{#if data.google && !data.paused}
		<GoogleButton next="/play?welcome=1" />
		<p class="or tiny muted" aria-hidden="true"><span>or with an email</span></p>
	{/if}
	{#if pre.jpi !== null && !data.paused}
		<p class="card accent small from-score" role="status">🎯 You scored <b>{pre.jpi} %</b> on the Japa score.{#if pre.dream}{' '}The dream is set to <b>{DREAM_NAME[pre.dream]}</b>.{/if} Now live it.</p>
	{/if}
	{#if !data.paused}
	<form method="POST" use:enhance class="stack card">
		<div>
			<p class="small" style="margin: 0 0 6px"><b>Your look</b> <span class="tiny muted">first, because everybody will see it</span></p>
			<LookEditor bind:look size={300} big />
			<!-- try-ons stay on the stage: you are born in the free version of each piece (the server does the same) -->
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
			<p class="tiny muted" style="margin-top: 6px">{picked.map((k) => TRAITS[k].blurb).join(' ')}</p>
		</div>
		<div>
			<label for="origin">Where are you from?</label>
			<select id="origin" name="origin" bind:value={country}>
				{#each ORIGIN_LIST as id (id)}
					<option value={id}>{ORIGINS[id].flag} {ORIGINS[id].name} · {ORIGINS[id].leave}</option>
				{/each}
			</select>
			<p class="tiny muted hint">The money, the bus and the power cuts follow this country.</p>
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
				<option value="uk" selected={pre.dream === 'uk'}>🇬🇧 London. Always said it.</option>
				<option value="ca" selected={pre.dream === 'ca'}>🇨🇦 Canada. "Just go and come."</option>
				<option value="us" selected={pre.dream === 'us'}>🇺🇸 America. Houston, specifically.</option>
				<option value="stay" selected={pre.dream === 'stay'}>🇳🇬 Stay and build. (Everyone laughs.)</option>
			</select>
		</div>
		<p class="small" style="margin: 4px 0 -4px"><b>Your account</b></p>
		<div>
			<label for="handle">Handle</label>
			<input id="handle" name="handle" defaultValue={form?.handle ?? ''} placeholder="e.g. tunde_jr" autocomplete="username" required minlength="3" maxlength="16" pattern={'[A-Za-z0-9_]{3,16}'} title="3 to 16 letters, numbers or underscores" aria-invalid={bad === 'handle' || undefined} aria-describedby={described('handle', 'handle-hint')} />
			<p class="tiny muted hint" id="handle-hint">3 to 16 letters, numbers or _. Everybody sees it.</p>
		</div>
		<div><label for="email">Email</label><input id="email" name="email" type="email" defaultValue={form?.email ?? ''} placeholder="you@example.com" autocomplete="email" required aria-invalid={bad === 'email' || undefined} aria-describedby={described('email')} /></div>
		<div>
			<label for="password">Password</label>
			<input id="password" name="password" type="password" minlength="8" autocomplete="new-password" required aria-invalid={bad === 'password' || undefined} aria-describedby={described('password', 'password-hint')} />
			<p class="tiny muted hint" id="password-hint">At least 8 characters.</p>
		</div>
		<div>
			<label for="birthYear">Year you were born</label>
			<input id="birthYear" name="birthYear" bind:value={year} inputmode="numeric" autocomplete="bday-year" placeholder="e.g. 1999" minlength="4" maxlength="4" pattern={'[0-9]{4}'} title="Four digits, like 1999" required={!dev} aria-invalid={bad === 'birthYear' || undefined} aria-describedby={described('birthYear', 'birthYear-hint')} />
			<p class="tiny muted hint" id="birthYear-hint">Japa is 18+. We keep only whether you are 18, not the year.</p>
			{#if borderline}
				<label class="row tiny had18"><input type="checkbox" name="had18" value="1" /> I have had my 18th birthday this year</label>
			{/if}
		</div>
		{#if pre.source}<input type="hidden" name="source" value={pre.source} />{/if}
		<!-- the error sits by the button you just tapped, not 800px up the page -->
		{#if form?.error}<div class="card danger small" role="alert" id="signup-error">{form.error}</div>{/if}
		<button class="btn primary block">Be born</button>
		<p class="tiny muted">Nothing here has real-world value. Not the naira, not the visa, definitely not the uncle. By being born you agree to the <a href="/terms">terms</a>; what we keep is on the <a href="/privacy">privacy page</a>.</p>
		<ul class="tiny muted promise" data-trust-promise aria-label="Our promise">
			{#each TRUST_PROMISE as line (line)}<li>{line}</li>{/each}
		</ul>
	</form>
	{/if}
	<p class="small muted">Already alive? <a href="/login">Log in</a></p>
	<p class="tiny muted"><a href="/how-to-play">How to play</a> · <a href="/score">Japa score</a></p>
</div>

<style>
	.hint { margin-top: 4px; }
	.or { display: flex; align-items: center; gap: 10px; margin: 0; }
	.or::before, .or::after { content: ''; flex: 1; height: 1px; background: var(--line); }
	.had18 { gap: 6px; margin-top: 6px; align-items: center; }
	.had18 input { width: auto; }
	.promise { margin: 0; padding-left: 18px; display: grid; gap: 2px; }
	[aria-invalid='true'] { border-color: var(--bad); }
</style>
