<script lang="ts">
	/**
	 * The one-time age question (Wave 0.3) as a sheet that opens anywhere in /play (japa:age): from the HUD banner, from
	 * the "Answer the age question" tap on a refused casino, JapaBet or night out, over the map or an interior. Answered,
	 * it closes and carries on with what the player was doing (the refused form is sent again) so nothing is lost.
	 */
	import { enhance } from '$app/forms';
	import Sheet from '#lib/components/Sheet.svelte';
	import { actDone, EV_AGE, type AgeDetail } from '#lib/components/deadEnds.ts';
	import { ageAnswered, lagosYear } from '#lib/game/engine.ts';
	import type { PlayerState } from '#lib/game/types.ts';

	let { player, now }: { player: PlayerState; now: number } = $props();
	let open = $state(false);
	let then = $state.raw<(() => void) | null>(null);
	let year = $state('');
	let busy = $state(false);
	/** the year that turns 18 this year also asks whether the birthday has passed */
	const borderline = $derived(/^\d{4}$/.test(year) && Number(year) === lagosYear(now) - 18);

	$effect(() => {
		const on = (e: Event) => {
			const cont = (e as CustomEvent<AgeDetail>).detail?.then ?? null;
			// answered since the toast was shown: nothing to ask, just carry on
			if (ageAnswered(player)) return cont?.();
			then = cont;
			open = true;
		};
		window.addEventListener(EV_AGE, on);
		return () => window.removeEventListener(EV_AGE, on);
	});
	function close() {
		open = false;
		then = null;
	}
	const done = async (ok: boolean) => {
		if (!ok) return;
		const cont = then;
		close();
		// the new answer is in the data by now: replay the tap that was refused
		if (cont) setTimeout(cont, 50);
	};
</script>

<Sheet title="🎂 One age question" {open} onclose={close}>
	<form method="POST" action="/play?/act" class="stack" style="gap: 10px" data-age-check data-age-sheet use:enhance={actDone({ busy: (b) => (busy = b), done })}>
		<input type="hidden" name="type" value="declareAge" />
		<label for="age-sheet-year" class="small">The casino, betting and the nights out are for 18 and over. What year were you born?</label>
		<div class="row" style="gap: 6px">
			<input id="age-sheet-year" name="year" bind:value={year} inputmode="numeric" autocomplete="bday-year" pattern={'[0-9]{4}'} maxlength="4" placeholder="1999" required style="width: 9ch" />
			<button class="btn primary" disabled={busy}>{then ? 'Save and carry on' : 'Save'}</button>
		</div>
		{#if borderline}<label class="tiny row" style="gap: 6px; min-height: 44px; align-items: center"><input type="checkbox" name="had18" value="1" /> I have had my 18th birthday this year</label>{/if}
		<p class="tiny muted">You answer once. We keep only whether you are 18 yet, never the year. Everything else in Japa is open to everyone.{#if then} Then you are straight back to what you were doing.{/if}</p>
	</form>
</Sheet>
