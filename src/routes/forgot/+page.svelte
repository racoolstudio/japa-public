<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	let { form }: PageProps = $props();
	let busy = $state(false);
</script>

<svelte:head>
	<title>Forgot password · Japa</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="wrap page stack" style="max-width: 420px; padding-top: 40px">
	<a href="/login" class="muted small back">← Log in</a>
	<h1>Forgot your password?</h1>
	<p class="muted">Type your handle, or the email you signed up with. We will email you a link to choose a new one.</p>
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
		<div>
			<label for="who">Handle or email</label>
			<input id="who" name="who" value={form?.who ?? ''} autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="254" aria-describedby={form?.sent ? 'forgot-sent' : form?.error ? 'forgot-error' : undefined} />
		</div>
		{#if form?.sent}<div class="card accent small" role="status" id="forgot-sent" data-forgot-sent>{form.sent}</div>{/if}
		{#if form?.error}<div class="card danger small" role="alert" id="forgot-error">{form.error}</div>{/if}
		<button class="btn primary block" disabled={busy}>{busy ? 'Sending…' : 'Send me a link'}</button>
		<p class="tiny muted">The link lasts 30 minutes and works once. A new request replaces the old link. If this was not you, ignore the email.</p>
	</form>
	<p class="small muted">Remembered it? <a href="/login">Log in</a></p>
</div>
