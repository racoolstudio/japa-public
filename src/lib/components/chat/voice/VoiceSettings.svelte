<script lang="ts">
	/**
	 * The rows of the Me page card "💬 Chat and voice notes" (PLACE-CHAT-SPEC §3.9). U mounts it in phase 2 inside its own
 * card and heading, after "🔔 Notifications"; it takes no required props and fetches what it needs itself.
	 *
	 * | Voice notes | On / Off (server: it is consent). Off asks one question, then deletes your live voice notes. |
	 * | Play the next one | On / Off (this device) |
	 * | Sounds between voice notes | On / Off (this device) |
	 * | Muted people | U's list, with Unmute |
	 * | Delete everything I said in place chats | one question, then the server deletes every live message and note |
	 * | Data | "A 1-minute voice note is about 190 KB." |
	 *
	 * Turning on opens the turn-on sheet (the notice at collection); nothing here turns voice notes on without it.
	 */
	import MutedList from '../MutedList.svelte';
	import VoiceSheet from './VoiceSheet.svelte';
	import { getPlayNext, getSounds, setPlayNext, setSounds, VN_CHANGED } from '#lib/client/voice/support.ts';
	import { forgetAll, getVoiceOn, setVoiceOn } from '#lib/client/voice/upload.ts';

	let { voice = null }: { /** the player's own switch if the page knows it; otherwise the card asks the server */ voice?: boolean | null } = $props();

	let on = $state<boolean | null>(null);
	let next = $state(true);
	let sounds = $state(true);
	let asking = $state<'off' | 'forget' | null>(null);
	let busy = $state(false);
	let note = $state('');
	let sheet = $state(false);

	$effect(() => {
		next = getPlayNext();
		sounds = getSounds();
		if (voice !== null) on = voice;
		else
			void getVoiceOn().then((v) => {
				if (on === null) on = v;
			});
		const changed = (e: Event) => {
			const d = (e as CustomEvent<{ on?: boolean }>).detail;
			if (typeof d?.on === 'boolean') on = d.on;
		};
		window.addEventListener(VN_CHANGED, changed);
		return () => window.removeEventListener(VN_CHANGED, changed);
	});

	function flip() {
		note = '';
		if (on) asking = 'off';
		else sheet = true;
	}
	async function turnOff() {
		busy = true;
		const r = await setVoiceOn(false);
		busy = false;
		asking = null;
		if (r.ok) {
			on = false;
			note = r.deleted ? `Voice notes are off. ${r.deleted === 1 ? '1 voice note' : `${r.deleted} voice notes`} deleted.` : 'Voice notes are off.';
		} else note = r.error.error;
	}
	async function forget() {
		busy = true;
		const r = await forgetAll();
		busy = false;
		asking = null;
		note = r.ok ? (r.deleted ? `Deleted ${r.deleted === 1 ? '1 message' : `${r.deleted} messages`}.` : 'Nothing to delete.') : r.error.error;
	}
</script>

<div class="stack vset" style="gap: 8px" data-voice-settings>

	<div class="row between line">
		<span id="vset-voice">Voice notes</span>
		<button type="button" class="btn sm vsw" class:on={on === true} role="switch" aria-checked={on === true} aria-labelledby="vset-voice" onclick={flip} disabled={on === null || busy} data-voice-switch>{on === null ? '…' : on ? 'On' : 'Off'}</button>
	</div>
	{#if asking === 'off'}
		<div class="ask" role="group" aria-label="Turn off voice notes?">
			<p class="small">Your voice notes from the last 24 hours will be deleted too.</p>
			<p class="tiny muted">Copies kept for a report stay until a moderator is done.</p>
			<div class="row"><button type="button" class="btn sm danger" onclick={turnOff} disabled={busy} data-voice-off>Turn off</button><button type="button" class="btn sm" onclick={() => (asking = null)}>Cancel</button></div>
		</div>
	{/if}

	<label class="row between line"><span>Play the next one</span><input type="checkbox" class="sw" bind:checked={next} onchange={() => setPlayNext(next)} /></label>
	<label class="row between line"><span>Sounds between voice notes</span><input type="checkbox" class="sw" bind:checked={sounds} onchange={() => setSounds(sounds)} /></label>

	<details class="muted-people">
		<summary><span>🙊 Muted people</span><span class="chev" aria-hidden="true">›</span></summary>
		<MutedList />
	</details>

	<div class="stack" style="gap: 6px">
		<button type="button" class="btn sm ghost bad" onclick={() => (asking = asking === 'forget' ? null : 'forget')} data-forget>🗑 Delete everything I said in place chats</button>
		{#if asking === 'forget'}
			<div class="ask" role="group" aria-label="Delete everything?">
				<p class="small">Delete all your place-chat messages and voice notes now? This can't be undone.</p>
				<div class="row"><button type="button" class="btn sm danger" onclick={forget} disabled={busy} data-forget-yes>Delete</button><button type="button" class="btn sm" onclick={() => (asking = null)}>Cancel</button></div>
			</div>
		{/if}
	</div>

	{#if note}<p class="small" role="status">{note}</p>{/if}
	<p class="tiny muted">A 1-minute voice note is about 190 KB. Nothing downloads until you tap play.</p>
</div>

<VoiceSheet open={sheet} onclose={() => (sheet = false)} ondone={(v) => (on = v)} />

<style>
	.line { min-height: 44px; gap: 10px; margin: 0; font-size: 0.95rem; font-weight: 600; color: var(--fg); }
	label.line { cursor: pointer; }
	.sw { width: 22px; height: 22px; margin: 0 11px; accent-color: #128c4b; }
	/* a pill that reads like the switches under it: green and filled only when on, plain grey when off */
	.vsw { min-width: 64px; color: var(--muted); }
	.vsw.on { background: #128c4b; border-color: #128c4b; color: #fff; }
	.ask { display: grid; gap: 6px; padding: 8px 10px; border-radius: 12px; background: var(--bg-2); border: 1px solid var(--line); }
	.ask .row { gap: 8px; }
	.bad { color: var(--bad); justify-content: flex-start; }
	.muted-people summary { min-height: 44px; display: flex; align-items: center; justify-content: space-between; cursor: pointer; font-weight: 600; list-style: none; }
	.muted-people summary::-webkit-details-marker { display: none; }
	.chev { font-size: 1.3rem; color: var(--muted); transition: transform 0.15s ease; }
	.muted-people[open] .chev { transform: rotate(90deg); }
	@media (prefers-reduced-motion: reduce) { .chev { transition: none; } }
</style>
