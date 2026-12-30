<script lang="ts">
	import type { PageProps } from './$types';
	import { page } from '$app/state';
	import RoomEditor from '#lib/components/RoomEditor.svelte';
	import { tenureOf } from '#lib/game/houses.ts';

	let { data }: PageProps = $props();
	// read once: the editor owns its tabs after that (the URL stays /play/home)
	const startTab = page.url.searchParams.get('tab');
</script>

<svelte:head><title>Your room · Japa</title></svelte:head>

<RoomEditor home={data.home} notes={data.notes} tab={startTab} tenure={tenureOf(data.player, data.player.city)} />
