<script lang="ts">
	import Portrait from '#lib/components/Portrait.svelte';
	import { openProfile } from '#lib/components/chat/chat.ts';
	import type { PageProps } from './$types';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { PLACES } from '#lib/game/places.ts';
	let { data }: PageProps = $props();
	const socialAction = $derived(`?/social${page.url.searchParams.get('c') ? `&c=${encodeURIComponent(page.url.searchParams.get('c') ?? '')}` : ''}`);
	const channels = ['all', 'lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
	const names: Record<string, string> = { all: '🌍 Everywhere', lagos: '🇳🇬 Lagos', abuja: '🇳🇬 Abuja', ph: '🇳🇬 PH', london: '🇬🇧 London', toronto: '🇨🇦 Toronto', houston: '🇺🇸 Houston' };
	const placeName = (city: string, id: string | null) => (id ? (PLACES[city as keyof typeof PLACES]?.find((p) => p.id === id)?.name ?? id) : null);
</script>

<div class="stack">
	<h1 class="sr-only">Gist · {names[data.channel] ?? data.channel}</h1>
	<nav class="tabs" aria-label="Gist by city">
		{#each channels as c (c)}<a class="btn sm {c === data.channel ? 'on' : ''}" href="/play/gist?c={c}" aria-current={c === data.channel ? 'page' : undefined} data-sveltekit-reset="false">{names[c]}</a>{/each}
	</nav>
	<form method="POST" action={socialAction} use:enhance class="card stack" style="gap: 6px">
		<input type="hidden" name="kind" value="post" />
		<textarea name="body" rows="2" maxlength="280" aria-label="Your gist" placeholder="What's the gist? 👀" required></textarea>
		<div class="row between"><span class="tiny muted">280 characters. Be kind, or at least funny.</span><button class="btn sm primary">Post</button></div>
	</form>
	{#each data.posts as g (g.id)}
		<div class="card post">
			<div class="head">
				<Portrait look={g.look} size={36} handle={g.handle} profile />
				<div class="who">
					<a class="hit name" href="/u/{g.handle}" title="@{g.handle}" onclick={(e) => openProfile(g.handle, e)}><b>@{g.handle}</b></a>
					<span class="tiny muted when">{new Date(g.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}{placeName(g.city, g.place) ? ` · at ${placeName(g.city, g.place)}` : ''}</span>
				</div>
			<form method="POST" action={socialAction} use:enhance><input type="hidden" name="kind" value="like" /><input type="hidden" name="post" value={g.id} /><button class="btn sm {g.liked ? 'on' : ''}" aria-pressed={g.liked} aria-label="Like @{g.handle}'s gist, {g.likes} {g.likes === 1 ? 'like' : 'likes'}">❤️ {g.likes}</button></form>
			</div>
			<p class="body">{g.body}</p>
		</div>
	{:else}
		<p class="tiny muted">No gist yet. Start one.</p>
	{/each}
</div>

<style>
	/* a post: face, name and time on one line with the like on the right; the gist under it, full width */
	.post { display: flex; flex-direction: column; gap: 8px; }
	.head { display: flex; align-items: center; gap: 10px; }
	.who { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
	.who .name { display: block; padding: 0; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-ligatures: no-contextual; text-decoration: none; }
	.who .when { overflow-wrap: anywhere; }
	.head form { flex: none; }
	.body { overflow-wrap: anywhere; }
</style>
