<script lang="ts">
	import '../app.css';
	import type { LayoutProps } from './$types';
	import { page } from '$app/state';
	import { SCREEN_TITLES, isPrivatePath, publicPage } from '#lib/seo.ts';

	let { children }: LayoutProps = $props();
	import { onMount } from 'svelte';
	import { unsubscribePushOnLogout } from '#lib/logoutPush.ts';
	onMount(() => {
		document.documentElement.dataset.ready = '1';
		const b = document.getElementById('boot');
		if (b) b.style.display = 'none';
		// every "Log out" also turns this browser's alerts off (INJ-2)
		return unsubscribePushOnLogout();
	});
	// the first <title> in the document is the one search uses, so this layout owns it
	const seo = $derived.by(() => {
		const path = page.url.pathname;
		const id = page.route.id ?? '';
		const pub = publicPage(path);
		const handle = page.params.handle;
		let title = pub?.title;
		if (!title && id === '/u/[handle]' && handle) title = `@${handle} on Japa`;
		if (!title && id === '/play/dm/[handle]' && handle) title = `@${handle} · Chats · Japa`;
		if (!title && id === '/u/[handle]/home' && handle) title = `@${handle}'s room · Japa`;
		if (!title && SCREEN_TITLES[id]) title = `${SCREEN_TITLES[id]} · Japa`;
		if (!title) title = 'Japa';
		const description = pub?.description ?? (id === '/u/[handle]' && handle ? `@${handle} on Japa, the emigration sim. A life in Lagos, or already abroad.` : 'Japa, the emigration sim. Hustle in Lagos, face the embassy, land in London, Toronto or Houston.');
		const index = !!pub || id === '/u/[handle]';
		const canonical = `${page.url.origin}${path}`;
		return { title, description, index, canonical, private: isPrivatePath(path) };
	});
</script>

<svelte:head>
	<title>{seo.title}</title>
	<link rel="icon" href="/favicon.png" />
	<meta name="description" content={seo.description} />
	<link rel="canonical" href={seo.canonical} />
	{#if !seo.index || seo.private}<meta name="robots" content="noindex" />{/if}
</svelte:head>

{@render children()}
