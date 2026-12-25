<script lang="ts">
	/** /play/dm/<handle> (SIM-SPEC §6.4): a DM thread, full screen. The URL stays: push notifications point here. */
	import type { PageProps } from './$types';
	import Thread from '#lib/components/chat/Thread.svelte';
	import type { ProfileCard, WireMessage } from '#lib/sim/contract.ts';
	import type { Look } from '#lib/game/avatar.ts';

	let { data }: PageProps = $props();
	/** the load's shape (builder A, §8.3), read loosely so an older server (other: a handle string) still renders */
	type DmLoad = {
		channel: string;
		other: ProfileCard | string;
		otherLook?: Look | null;
		messages?: WireMessage[];
		state?: 'ok' | 'request' | 'new';
		blocked?: boolean;
		lastRead?: number | null;
		muted?: boolean | null;
		user?: { id: number; handle: string } | null;
		player: { handle: string };
		squad?: unknown;
	};
	const d = $derived(data as unknown as DmLoad);
	const other = $derived<ProfileCard>(
		typeof d.other === 'string'
			? { handle: d.other, look: d.otherLook ?? null, city: 'lagos', phase: 'ng', status: '', partner: null, squad: null, me: false, blocked: !!d.blocked, canDm: true, canInvite: false, homeVisible: true, lastSeen: null }
			: d.other
	);
	const me = $derived({ id: d.user?.id ?? -1, handle: d.player.handle });
	// "You blocked them" comes from their card; when they blocked you, a send is refused inline (`blocked`)
</script>

<svelte:head><title>@{other.handle} · Chats · Japa</title></svelte:head>

{#key d.channel}
	<Thread
		channel={d.channel}
		kind="dm"
		title="@{other.handle}"
		{other}
		messages={d.messages ?? []}
		{me}
		dmState={d.state ?? 'ok'}
		blocked={other.blocked}
		lastRead={d.lastRead ?? null}
		muted={d.muted ?? null}
		inSquad={!!d.squad}
	/>
{/key}
