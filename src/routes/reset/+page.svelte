<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	let show = $state(false);
	let busy = $state(false);
	const token = $derived((form as { token?: string } | null)?.token || data.token);
</script>

<svelte:head>
	<title>New password · Japa</title>
	<meta name="robots" content="noindex" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="wrap page stack" style="max-width: 420px; padding-top: 40px">
	{#if token && !form?.dead}
		<h1>Choose a new password</h1>
		<p class="muted">For <b>@{data.handle}</b>. You will be logged in, and every other device will be logged out.</p>
		<form
			method="POST"
			class="stack card"
			use:enhance={() => {
				busy = true;
				return async ({ update }) => {
					await update({ reset: false });
					busy = false;
				};
			}}
		>
			<input type="hidden" name="token" value={token} />
			<div>
				<label for="password">New password</label>
				<input id="password" name="password" type={show ? 'text' : 'password'} minlength={data.min} autocomplete="new-password" required aria-invalid={form?.error ? true : undefined} aria-describedby={form?.error ? 'reset-error pw-hint' : 'pw-hint'} />
				<p class="tiny muted hint" id="pw-hint">At least {data.min} characters.</p>
				<label class="row tiny show"><input type="checkbox" bind:checked={show} /> Show password</label>
			</div>
			{#if form?.error}<div class="card danger small" role="alert" id="reset-error">{form.error}</div>{/if}
			<button class="btn primary block" disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
		</form>
	{:else}
		<h1>That link is dead.</h1>
		<p class="muted">Reset links last {data.minutes} minutes and work once, and a new request replaces the old link. Ask for a new one.</p>
		<a class="btn primary block" href="/forgot" data-reset-dead>Send me a new link</a>
	{/if}
	<a class="btn ghost" href="/login">Back to log in</a>
</div>

<style>
	.hint { margin-top: 4px; }
	.show { gap: 6px; margin-top: 6px; align-items: center; }
	.show input { width: auto; }
	[aria-invalid='true'] { border-color: var(--bad); }
</style>
