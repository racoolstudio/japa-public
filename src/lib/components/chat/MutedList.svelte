<script lang="ts">
	/**
	 * The people you muted (PLACE-CHAT-SPEC §3.7, §3.9), with Unmute on 44 px rows: from the thread's ⋮ → Muted people
	 * and the Me card. Muting hides a person's messages and voice notes in rooms and place chats; they are not told.
	 */
	import { getJSON, postJSON, refusalText } from './chat.ts';

	let { onchange }: { onchange?: (handles: string[]) => void } = $props();

	let handles = $state<string[] | null>(null);
	let failed = $state(false);
	let note = $state('');
	let busy = $state<string | null>(null);

	async function load() {
		const r = await getJSON<{ handles: string[] }>('/api/chat/mutes');
		if (r.ok && Array.isArray(r.data?.handles)) {
			handles = r.data.handles;
			failed = false;
			onchange?.(handles);
		} else failed = true;
	}
	$effect(() => {
		load();
	});
	async function unmute(h: string) {
		if (busy) return;
		busy = h;
		note = '';
		const r = await postJSON<{ ok: true }>('/api/chat/mute-player', { handle: h, on: false });
		busy = null;
		if (r.ok) {
			handles = (handles ?? []).filter((x) => x !== h);
			note = `Unmuted @${h}.`;
			onchange?.(handles);
		} else note = refusalText(r.error);
	}
</script>

<div class="muted-list" data-muted-list>
	{#if handles === null}
		<p class="tiny muted">{failed ? 'That did not load. Try again in a moment.' : 'Loading…'}</p>
	{:else if !handles.length}
		<p class="small muted">You haven't muted anyone.</p>
	{:else}
		<ul>
			{#each handles as h (h)}
				<li>
					<span class="h">@{h}</span>
					<button type="button" class="btn sm" disabled={busy === h} onclick={() => unmute(h)} aria-label="Unmute @{h}">Unmute</button>
				</li>
			{/each}
		</ul>
	{/if}
	{#if note}<p class="tiny" role="status">{note}</p>{/if}
</div>

<style>
	.muted-list { display: grid; gap: 6px; }
	ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
	li { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; }
	.h { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
	.btn { min-height: 44px; min-width: 44px; flex: none; }
</style>
