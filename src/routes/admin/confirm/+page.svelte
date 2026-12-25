<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	import VerifyButton from '#lib/components/VerifyButton.svelte';
	let { data, form }: PageProps = $props();
	let busy = $state(false);
</script>

<div class="wrap page stack" style="max-width: 420px; padding: 60px 16px 96px" data-admin-confirm>
	{#if data.mode === 'verify'}
		<h1>Verify your email to open admin</h1>
		<p class="muted">Admin opens once the email on this account is verified. We send the link to <b class="mono">{data.masked}</b>.</p>
		<VerifyButton block />
	{:else if data.mode === 'google'}
		<h1>Sign in with Google again to open admin</h1>
		<p class="muted">This account has no password. A fresh Google sign-in opens admin for 12 hours.</p>
		{#if data.gerr}<p class="small bad" role="alert" data-admin-error>{data.gerr}</p>{/if}
		<a class="btn primary block" style="min-height: 48px; display: flex; align-items: center; justify-content: center" href="/auth/google/start?stepup=1&next={encodeURIComponent(data.next)}" data-admin-google>Sign in with Google again</a>
	{:else}
		<h1>Confirm your password to open admin</h1>
		<form
			method="POST"
			class="stack"
			use:enhance={() => {
				busy = true;
				return async ({ update }) => {
					await update({ reset: true });
					busy = false;
				};
			}}
		>
			<input type="hidden" name="next" value={form?.next ?? data.next} />
			<label class="stack" style="gap: 4px"><span class="small">Password</span><input type="password" name="password" autocomplete="current-password" required maxlength="1024" data-admin-password /></label>
			<button class="btn primary block" disabled={busy} data-admin-confirm-btn>Confirm</button>
			{#if form?.error}<p class="small bad" role="alert" data-admin-error>{form.error}</p>{/if}
		</form>
	{/if}
</div>
