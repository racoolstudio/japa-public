<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	import GoogleButton from '#lib/components/GoogleButton.svelte';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Log in · Japa</title></svelte:head>

<div class="wrap page stack" style="max-width: 420px; padding-top: 40px">
	<a href="/" class="muted small back">← Japa</a>
	<h1>Welcome back</h1>
	{#if data.googleError}<div class="card danger small" role="alert" data-google-error>{data.googleError}</div>{/if}
	{#if data.google}
		<GoogleButton next={data.next} />
		<p class="or tiny muted" aria-hidden="true"><span>or</span></p>
	{/if}
	<form method="POST" use:enhance class="stack card">
		<div>
			<label for="who">Handle or email</label><input id="who" name="who" defaultValue={form?.who ?? ''} autocomplete="username" required aria-invalid={form?.error ? true : undefined} aria-describedby={form?.error ? 'login-error who-hint' : 'who-hint'} />
			<p class="tiny muted hint" id="who-hint">Your email works once it is verified. Until then, use your handle.</p>
		</div>
		<div><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required aria-invalid={form?.error ? true : undefined} aria-describedby={form?.error ? 'login-error' : undefined} /></div>
		{#if form?.error}<div class="card danger small" role="alert" id="login-error">{form.error}</div>{/if}
		{#if (form as { google?: boolean } | null)?.google && data.google}<GoogleButton next={data.next} />{/if}
		<button class="btn primary block">Log in</button>
		<p class="small" style="margin: 0; text-align: center"><a href="/forgot" data-forgot-link>Forgot password?</a></p>
	</form>
	<p class="small muted">New here? <a href="/signup">Start a life</a></p>
	<p class="tiny muted"><a href="/how-to-play">How to play</a> · <a href="/score">Japa score</a></p>
	<p class="tiny muted"><a href="/terms">Terms</a> · <a href="/privacy">Privacy</a></p>
</div>

<style>
	[aria-invalid='true'] { border-color: var(--bad); }
	.hint { margin-top: 4px; }
	.or { display: flex; align-items: center; gap: 10px; margin: 0; }
	.or::before, .or::after { content: ''; flex: 1; height: 1px; background: var(--line); }
</style>
