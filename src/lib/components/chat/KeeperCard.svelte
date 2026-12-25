<script lang="ts">
	/**
	 * The keeper's card (PLACE-CHAT-SPEC §3.3), pinned under the rule line: a framed card, always tagged NPC, never a
	 * message, never counted. The server names the keeper (`room.keeper`); this card only picks today's line
	 * (placeChatCopy.ts, by channel and Lagos day). A venue that stands for a real organisation gets "💡 Japa tip" and a
	 * narrator line, no character. Shut: "🔒 Mama Kemi has gone home. Opens 07:00."
	 */
	import type { PlaceRoom } from '#lib/sim/placeChat.ts';
	import { PC, fill, keeperLine } from '#lib/game/placeChatCopy.ts';

	let { room, now = Date.now() }: { room: PlaceRoom; now?: number } = $props();

	const k = $derived(room.keeper);
	const tip = $derived(!k || k.tip);
	const who = $derived(k && !tip ? (k.name ?? k.role) : '');
	/** "Mama Kemi · keeper"; not "Pastor Kunle · pastor" (the title already says it) */
	const role = $derived(k && !tip && k.name && k.role && !k.name.toLowerCase().includes(k.role.toLowerCase()) ? k.role : '');
	const line = $derived(keeperLine(room, now));
	const home = $derived(!!k && !tip && k.home);
</script>

<figure class="keeper" class:tip data-keeper data-tip={tip ? '1' : undefined}>
	<figcaption class="sr-only">{tip ? 'A tip from Japa, not a player' : 'Keeper, not a player'}</figcaption>
	<p class="kh">
		{#if tip}
			<span class="kn">💡 Japa tip</span>
		{:else}
			<span aria-hidden="true">🗣️</span>
			<span class="kn">{who}</span>{#if role}<span class="kr"> · {role}</span>{/if}
			<span class="npc" aria-hidden="true">NPC</span>
		{/if}
	</p>
	{#if home}
		<p class="kl shut" data-keeper-home>{fill(PC.keeperHome, { name: who, opens: room.opensText ?? '' }).trim()}</p>
	{:else}
		<blockquote class="kl">“{line}”</blockquote>
	{/if}
</figure>

<style>
	.keeper { margin: 6px 0 4px; padding: 10px 12px; border-radius: 12px; background: color-mix(in srgb, var(--card) 92%, #f5e9c8); border: 1px solid color-mix(in srgb, #c9a227 35%, var(--line)); color: var(--bubble-fg, var(--fg)); display: grid; gap: 4px; }
	.keeper.tip { background: color-mix(in srgb, var(--card) 90%, #cfe8ff); border-color: color-mix(in srgb, #2f7de1 30%, var(--line)); }
	.kh { margin: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 0.85rem; min-width: 0; }
	.kn { font-weight: 700; overflow-wrap: anywhere; }
	.kr { color: var(--bubble-muted, var(--muted)); }
	.npc { margin-left: auto; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.06em; padding: 2px 6px; border-radius: 6px; border: 1px solid var(--line); color: var(--bubble-muted, var(--muted)); background: var(--card); }
	.kl { margin: 0; font-size: 0.9rem; line-height: 1.4; overflow-wrap: anywhere; }
	.kl.shut { font-weight: 600; }
</style>
