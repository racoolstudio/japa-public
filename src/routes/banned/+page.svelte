<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const when = (t: number) => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }) : '');
</script>

<svelte:head>
	<title>Account banned · Japa</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="wrap page stack" style="padding-top: 48px; padding-bottom: 48px" data-banned>
	<p class="emoji" aria-hidden="true">🚫</p>
	{#if data.ban}
		<h1>This account is banned</h1>
		<p>{data.ban.handle ? `@${data.ban.handle} was` : 'The account you tried to log in to was'} banned from Japa{data.ban.at ? ` on ${when(data.ban.at)}` : ''}. You cannot log in or play.</p>
		<section class="card danger stack" data-ban-reason>
			<h3>The reason</h3>
			<p>{data.ban.reason}</p>
		</section>
		<p>If you think this is a mistake, write to <a href="mailto:{data.support}" data-support>{data.support}</a> from the email address on the account. Say your handle and why you think the ban should be lifted.</p>
	{:else}
		<h1>Account banned</h1>
		<p>If your Japa account was banned, log in to see why. You cannot play while it is banned.</p>
		<p>Questions: <a href="mailto:{data.support}" data-support>{data.support}</a>.</p>
		<a class="btn" href="/login">Log in</a>
	{/if}
</div>

<style>
	.emoji { font-size: 3rem; margin: 0; }
	h1 { font-size: clamp(1.7rem, 7vw, 2.4rem); }
	.card p { overflow-wrap: anywhere; }
	p { overflow-wrap: anywhere; }
</style>
