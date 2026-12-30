<script lang="ts">
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Log in · Japa</title></svelte:head>

<div class="wrap page stack" style="max-width: 420px; padding: 60px 16px 96px">
	{#if data.token && !form?.dead}
		<h1>One tap to log in.</h1>
		<p class="muted">This link logs you in as <b>@{data.handle}</b>, once. Your password stays the same.</p>
		<form method="POST">
			<input type="hidden" name="token" value={data.token} />
			<button class="btn primary block">Log me in</button>
		</form>
	{:else}
		<h1>That link is dead.</h1>
		<p class="muted">Login links last {data.minutes} minutes and work once. Log in again from a network you used before, or wait an hour and try again.</p>
		<a class="btn primary" href="/login">Log in</a>
	{/if}
</div>
