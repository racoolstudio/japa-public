<script lang="ts">
	/**
	 * Turning voice notes on (PLACE-CHAT-SPEC §3.8, §9.2): the notice at collection. Opened by the first press of 🎙️ or ▶
	 * while voice notes are off; it never starts a recording, so the browser's mic prompt can never break a hold.
	 *
	 * "Turn on" posts the switch (the server stores the time and the notice version) and, inside the same tap, resumes
	 * the page's one AudioContext and asks for the mic. On success every track stops at once (the mic light goes off) and
	 * a toast says "Mic ready. Hold 🎙️ to record." On a mic failure the help opens here; voice notes are on either way
	 * (listening needs no mic). A refusal (`age`, `verify`) shows inline with its fix. "Not now" closes; nothing reminds
	 * the player later.
	 */
	import VerifyButton from '#lib/components/VerifyButton.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import { toast } from '#lib/components/ui.ts';
	import type { PlaceRefusal } from '#lib/sim/placeChat.ts';
	import { micFailure, openMic, stopStream, type MicFailure } from '#lib/client/voice/mic.ts';
	import { micPolicyBlocked, recordBlock, resumeAudio, testLog } from '#lib/client/voice/support.ts';
	import { setVoiceOn } from '#lib/client/voice/upload.ts';
	import MicHelp from './MicHelp.svelte';

	let { open, onclose, ondone }: { open: boolean; onclose: () => void; ondone?: (on: boolean) => void } = $props();

	let busy = $state(false);
	let refusal = $state<PlaceRefusal | null>(null);
	let help = $state<MicFailure | null>(null);
	let on = $state(false);

	$effect(() => {
		if (open) {
			refusal = null;
			help = null;
			busy = false;
			on = false;
		}
	});

	function close() {
		if (on) ondone?.(true);
		onclose();
	}

	/** asks for the mic inside the tap; stops every track at once */
	function checkMic(): Promise<MicFailure | null> {
		if (recordBlock() !== null) return Promise.resolve(null);
		if (micPolicyBlocked()) return Promise.resolve('policy');
		return openMic().then(
			(s) => {
				stopStream(s);
				return null;
			},
			(e: unknown) => micFailure(e)
		);
	}

	async function turnOn() {
		if (busy) return;
		busy = true;
		refusal = null;
		help = null;
		// all three start inside the tap, before anything is awaited
		const post = setVoiceOn(true);
		resumeAudio();
		const mic = checkMic();
		const [r, failed] = await Promise.all([post, mic]);
		busy = false;
		if (!r.ok) {
			refusal = r.error;
			testLog(`sheet:refused:${r.error.code}`);
			return;
		}
		on = true;
		testLog('sheet:on');
		if (failed) {
			help = failed;
			return;
		}
		toast('good', recordBlock() === null ? 'Mic ready. Hold 🎙️ to record.' : 'Voice notes are on.');
		ondone?.(true);
		on = false;
		onclose();
	}

	async function tryMic() {
		help = null;
		resumeAudio();
		const failed = await checkMic();
		if (failed) {
			help = failed;
			return;
		}
		toast('good', 'Mic ready. Hold 🎙️ to record.');
		close();
	}
</script>

<Sheet title="🎙️ Voice notes" {open} onclose={close}>
	<div class="vsheet" data-voice-sheet>
		<p>Send and hear short voice notes (up to 60 seconds) in the chat of the place you're at.</p>
		<ul>
			<li>Hold 🎙️ to record. Let go to send. Slide left to cancel, up for hands-free.</li>
			<li>Anyone who comes to this place in the next 24 hours can hear yours. Then it is deleted. It is never in our backups, never sold or given to anyone, never turned into text.</li>
			<li>If someone reports it, a moderator listens. Reported notes are kept up to 14 days (30 for a child's safety), or longer if the law makes us keep it for the police, then deleted.</li>
			<li>Your handle is made up; your voice is not. Don't say your real name, school, address or number. Anyone who can play your note can keep a copy.</li>
			<li>Delete your voice notes any time. Turning this off deletes them too.</li>
		</ul>
		<p class="tiny muted">Turning this on is your consent; turning it off withdraws it. <a href="/economy#place-chats">What Japa records</a> · <a href="/safety">Where to get help</a></p>
		{#if refusal}
			<div class="refusal" role="alert" data-refusal={refusal.code}>
				<span class="grow">{refusal.error}</span>
				{#if refusal.code === 'verify'}
					<VerifyButton />
				{/if}
			</div>
		{/if}
		{#if help}
			<MicHelp kind={help} ontry={tryMic} />
			<button type="button" class="btn block big" onclick={close}>Done</button>
		{:else}
			<button type="button" class="btn primary block big" onclick={turnOn} disabled={busy} data-voice-on>{busy ? 'Turning on…' : 'Turn on voice notes and the mic'}</button>
			<button type="button" class="btn block big" onclick={close} data-voice-later>Not now</button>
		{/if}
	</div>
</Sheet>

<style>
	.vsheet { display: grid; gap: 10px; padding-bottom: calc(8px + env(safe-area-inset-bottom)); }
	.vsheet p { margin: 0; }
	.vsheet a { display: inline-block; padding: 12px 0; margin: -12px 0; font-weight: 600; }
	ul { margin: 0; padding-left: 1.2em; display: grid; gap: 6px; font-size: 0.9rem; line-height: 1.4; }
	.big { min-height: 48px; font-size: 1rem; }
	.refusal { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 6px 10px; border-radius: 12px; background: color-mix(in srgb, var(--bad) 12%, var(--card)); color: var(--bad); border: 1px solid color-mix(in srgb, var(--bad) 40%, var(--line)); font-size: 0.85rem; font-weight: 600; }
	.refusal .grow { flex: 1 1 160px; }
</style>
