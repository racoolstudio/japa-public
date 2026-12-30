<script lang="ts">
	/**
	 * A locked room's peek (SIM-SPEC §5.2, §6.2): the room name, its three newest messages blurred, the unlock line
	 * and "Japa desk ›". The server cuts the bodies; the blur is only for show.
	 */
	import { CHANNELS, type PeekData, type PublicChannel } from '#lib/sim/contract.ts';

	let { channel, peek, loading = false, onclose }: { channel: string; peek: PeekData | null; loading?: boolean; onclose?: () => void } = $props();
	const def = $derived(CHANNELS[channel as PublicChannel] ?? null);
	const name = $derived(peek?.name ?? def?.name ?? channel);
	const emoji = $derived(peek?.emoji ?? def?.emoji ?? '💬');
	const unlock = $derived(peek?.unlock || def?.unlock || 'Locked for now');
	// filler rows when the room is quiet, so the card still shows what you are missing
	const rows = $derived(
		peek?.messages.length
			? peek.messages
			: [
					{ handle: '••••••', body: 'Who else is waiting on their BRP? Mine is two weeks late…', at: 0 },
					{ handle: '•••••', body: 'Shift at the warehouse pays double on Sunday, come…', at: 0 }
				]
	);
</script>

<div class="peek card" data-peek={channel}>
	<div class="ph">
		<span class="em" aria-hidden="true">{emoji}</span>
		<div class="grow">
			<h2>{name} <span aria-hidden="true">🔒</span></h2>
			<p class="tiny muted">Locked room · a peek at what they are saying</p>
		</div>
		{#if onclose}<button class="btn sm ghost x" onclick={onclose} aria-label="Close the peek">✕</button>{/if}
	</div>
	<ul class="rows" aria-label="Recent messages, hidden until you join" aria-busy={loading}>
		{#each rows as m, i (i)}
			<li class="pr" data-peek-row>
				<b class="h">@{m.handle}</b>
				<span class="b" aria-hidden="true">{m.body}</span>
			</li>
		{/each}
	</ul>
	<p class="unlock"><span aria-hidden="true">🔒</span> {unlock}</p>
	<a class="btn primary block" href="/play/japa">Japa desk ›</a>
</div>

<style>
	.peek { display: grid; gap: 12px; }
	.ph { display: flex; align-items: center; gap: 10px; }
	.ph h2 { font-size: 1.15rem; }
	.em { font-size: 1.8rem; line-height: 1; width: 44px; height: 44px; display: grid; place-items: center; border-radius: 50%; background: var(--bg-2); flex: none; }
	.x { min-width: 44px; min-height: 44px; }
	.rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
	.pr { display: grid; gap: 2px; padding: 8px 12px; border-radius: 4px 14px 14px 14px; background: var(--bubble-theirs, #fff); border: 1px solid var(--line); max-width: 85%; min-width: 0; }
	.h { font-size: 0.78rem; }
	.b { filter: blur(3px); user-select: none; font-size: 0.9rem; overflow-wrap: anywhere; }
	.unlock { font-weight: 700; text-align: center; }
</style>
