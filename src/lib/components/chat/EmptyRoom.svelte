<script lang="ts">
	/**
	 * An empty room (PLACE-CHAT-SPEC §3.5), under the rule line and the keeper's card: one line of the place's life
	 * ("Overheard", from the lot's own lines or a neutral pool for venues, changing hourly), the empty line, and, only
	 * if one exists in the city, "Busier now" naming the nearest chat place with people and talk. Never an NPC message,
	 * a fake count or a bot.
	 */
	import type { PlaceActivity, PlaceRoom } from '#lib/sim/placeChat.ts';
	import { PC, fill, overheard } from '#lib/game/placeChatCopy.ts';

	let {
		room,
		busier = null,
		mic = true,
		post = true,
		now = Date.now()
	}: {
		room: PlaceRoom;
		busier?: PlaceActivity['busier'];
		/** 🎙️ is offered here (voice on for the room and the page is a secure context): the line mentions it */
		mic?: boolean;
		/** posting works here now (not shut, not read-only): otherwise the line does not invite anyone to say something */
		post?: boolean;
		now?: number;
	} = $props();

	const heard = $derived(overheard(room, now));
	const km = $derived(busier ? (busier.km < 10 ? busier.km.toFixed(1) : String(Math.round(busier.km))) : '');
</script>

<div class="emptyroom" data-empty-room>
	<p class="heard"><span class="hl">Overheard:</span> “{heard}”</p>
	<p class="line">{!post ? PC.emptyQuiet : mic ? PC.empty : PC.emptyNoMic}</p>
	{#if busier && busier.id !== room.place}
		<a class="busier" href="/play?open={encodeURIComponent(busier.id)}" data-busier>
			<span class="bt">{fill(PC.busier, { emoji: busier.emoji, name: busier.name, km, n: busier.here })}</span>
			<span aria-hidden="true">›</span>
		</a>
	{/if}
</div>

<style>
	.emptyroom { margin: 8px 0; padding: 10px 12px; border-radius: 12px; background: color-mix(in srgb, var(--card) 85%, transparent); color: var(--bubble-fg, var(--fg)); display: grid; gap: 8px; font-size: 0.88rem; line-height: 1.4; }
	.heard { margin: 0; color: var(--bubble-muted, var(--muted)); font-style: italic; padding-bottom: 8px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
	.hl { font-style: normal; font-weight: 700; }
	.line { margin: 0; }
	.busier { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; padding: 6px 10px; border-radius: 10px; background: var(--bg-2); color: inherit; text-decoration: none; font-weight: 600; }
	.busier:focus-visible { outline: 3px solid #2f7de1; outline-offset: 1px; }
	.bt { min-width: 0; overflow-wrap: anywhere; }
</style>
