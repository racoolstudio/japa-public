<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import type { PageProps } from './$types';
	import VerifyButton from '#lib/components/VerifyButton.svelte';
	let { data, form }: PageProps = $props();
	/** where the link was asked for from: a path on this site (the server checked it), else the game */
	const back = $derived(form?.next ?? data.next);
	// verified: a moment to read it, then back to the page the player came from
	onMount(() => {
		if (!form?.verified) return;
		const t = setTimeout(() => void goto(back), 1500);
		return () => clearTimeout(t);
	});
</script>

<div class="wrap page stack" style="max-width: 420px; padding: 60px 16px 96px">
	{#if form?.verified}
		<h1>Verified.</h1>
		<p class="muted">Your score now counts. Taking you back.</p>
	{:else if data.token && !form?.dead}
		<h1>One tap to verify.</h1>
		<p class="muted">Confirm this email is yours so your score counts on the leaderboards.</p>
		<form method="POST">
			<input type="hidden" name="token" value={data.token} />
			<input type="hidden" name="next" value={data.next} />
			<button class="btn primary block">Verify my email</button>
		</form>
	{:else if data.verified}
		<h1>You are verified already.</h1>
		<p class="muted">This link has done its job. Nothing more to do.</p>
	{:else}
		<h1>That link is dead.</h1>
		<p class="muted">Links last 24 hours, and a new one makes the old one stop working. Ask for a new one.</p>
		{#if data.loggedIn}
			<VerifyButton block label="Send a new link" />
		{:else}
			<a class="btn primary block" href="/login?next={encodeURIComponent('/play/me')}" data-verify-login>Log in to send a new link</a>
		{/if}
	{/if}
	<a class="btn ghost" href={form?.verified ? back : '/play'}>{form?.verified ? 'Back to where you were' : 'Back to the game'}</a>
</div>
