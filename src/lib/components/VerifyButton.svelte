<script lang="ts">
	/**
	 * "Send link": the one verify button, the same wherever a refusal says "verify your email" (the banner, the Me page, the
	 * chat composers, the boards, the voice sheet, admin). A tap calls the resendVerify action; it says what came back, in
	 * the server's words when it refused, and turns into "Send again" a minute after a send. The cooldown follows the player
	 * from page to page (sessionStorage); nothing else is kept.
	 */
	import { onMount } from 'svelte';
	import { COOLDOWN_MS, SENT_TEXT, lastSent, noteSent, requestLink } from '#lib/client/verify.ts';

	/** `inline`: the button and its note are the parent's own flex items (the banner lays them out) */
	let { block = false, inline = false, label = 'Send link' }: { block?: boolean; inline?: boolean; label?: string } = $props();
	let busy = $state(false);
	/** when the last send or refusal was (the cooldown runs from it) */
	let at = $state(0);
	let now = $state(Date.now());
	let note = $state<{ text: string; ok: boolean } | null>(null);
	const left = $derived(Math.max(0, Math.ceil((at + COOLDOWN_MS - now) / 1000)));

	onMount(() => {
		const t = lastSent();
		if (t && Date.now() - t < 60 * 60_000) {
			at = t;
			note = { text: SENT_TEXT, ok: true };
		}
		const iv = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(iv);
	});

	async function send() {
		if (busy || left > 0) return;
		busy = true;
		note = null;
		const r = await requestLink();
		busy = false;
		now = Date.now();
		note = { text: r.text, ok: r.ok };
		// a refusal waits a minute too: the server's own cap would only say no again
		if (r.ok || !/^No network/.test(r.text)) at = now;
		if (r.ok && r.text === SENT_TEXT) noteSent(now);
	}
</script>

<div class="vb" class:block class:inline data-verify-send>
	<button type="button" class="btn primary vbtn" class:block disabled={busy || left > 0} onclick={send} data-verify-btn>
		{busy ? 'Sending…' : left > 0 ? 'Sent' : at > 0 && note ? 'Send again' : label}
	</button>
	<p class="vnote small {note && !note.ok ? 'bad' : ''}" role={note && !note.ok ? 'alert' : 'status'} aria-live="polite" data-verify-note>{note?.text ?? ''}</p>
</div>

<style>
	.vb { display: grid; gap: 6px; min-width: 0; }
	.vb.block { width: 100%; }
	.vb.inline { display: contents; }
	.vb.inline .vnote { order: 3; flex: 1 0 100%; }
	.vb.inline .vbtn { order: 1; }
	.vbtn { min-height: 48px; padding: 0 20px; font-size: 1rem; font-weight: 700; }
	.vnote { margin: 0; line-height: 1.35; overflow-wrap: anywhere; }
	.vnote:empty { display: none; }
</style>
