<script lang="ts">
	/**
	 * The thread composer (SIM-SPEC §6.4): an auto-growing textarea (1–5 lines) and a 44 px send button. Enter sends on
	 * a desktop; on a phone Enter is a new line. A refusal shows inline above the input (red, with its button) and the
	 * typed text stays. Without JavaScript the form still posts to ?/say.
	 */
	import VerifyButton from '#lib/components/VerifyButton.svelte';
	import { CHAT_LIMITS, type ChatError } from '#lib/sim/contract.ts';

	let {
		channel,
		label,
		value = $bindable(''),
		refusal = null,
		refusalText = '',
		disabled = false,
		action = '?/say',
		onsend,
		ontyping,
		ondismiss
	}: {
		channel: string;
		/** "Message @tunde", "Message Naija" */
		label: string;
		value?: string;
		refusal?: ChatError | null;
		refusalText?: string;
		disabled?: boolean;
		action?: string;
		/** the text to send (already trimmed, ≤ 240) */
		onsend: (body: string) => void;
		ontyping?: () => void;
		ondismiss?: () => void;
	} = $props();

	let ta = $state<HTMLTextAreaElement | null>(null);
	let coarse = $state(false);
	$effect(() => {
		const mq = window.matchMedia('(pointer: coarse)');
		coarse = mq.matches;
		const on = () => (coarse = mq.matches);
		mq.addEventListener('change', on);
		return () => mq.removeEventListener('change', on);
	});
	// grow with the text, one to five lines
	$effect(() => {
		void value;
		const el = ta;
		if (!el) return;
		el.style.height = 'auto';
		const cs = getComputedStyle(el);
		const line = parseFloat(cs.lineHeight) || 21.6;
		const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
		const max = line * 5 + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + border;
		const want = el.scrollHeight + border;
		el.style.height = `${Math.min(max, Math.max(44, want))}px`;
		el.style.overflowY = want > max ? 'auto' : 'hidden';
	});
	const left = $derived(CHAT_LIMITS.body - value.length);
	function submit(e?: Event) {
		e?.preventDefault();
		const body = value.trim().slice(0, CHAT_LIMITS.body);
		if (!body || disabled) {
			ta?.focus();
			return;
		}
		onsend(body);
		// keep the keyboard up, like a messenger
		ta?.focus({ preventScroll: true });
	}
	function keydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !coarse) submit(e);
	}
</script>

<div class="composer" data-composer>
	{#if refusal || refusalText}
		<div class="refusal" role="alert" data-refusal={refusal?.code ?? ''}>
			<span class="grow">{refusalText}</span>
			{#if refusal?.code === 'locked'}
				<a class="btn sm" href="/play/japa">Japa desk ›</a>
			{:else if refusal?.code === 'verify'}
				<VerifyButton />
			{/if}
			{#if ondismiss}<button type="button" class="btn sm ghost x" onclick={ondismiss} aria-label="Dismiss">✕</button>{/if}
		</div>
	{/if}
	<form method="POST" {action} class="cbar" onsubmit={submit}>
		<input type="hidden" name="channel" value={channel} />
		<textarea
			bind:this={ta}
			bind:value
			name="body"
			rows="1"
			maxlength={CHAT_LIMITS.body}
			aria-label={label}
			placeholder={label}
			autocomplete="off"
			enterkeyhint={coarse ? 'enter' : 'send'}
			oninput={() => ontyping?.()}
			onkeydown={keydown}
			{disabled}
		></textarea>
		<button class="send" aria-label="Send" disabled={disabled || !value.trim()}>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3.4 20.4 21 12 3.4 3.6l-.01 6.53L15 12 3.39 13.87z" /></svg>
		</button>
	</form>
	{#if left <= 30}<p class="left tiny" class:bad={left <= 0} aria-live="polite">{left} left</p>{/if}
</div>

<style>
	.composer { padding: 6px 8px calc(8px + env(safe-area-inset-bottom)); background: var(--chat-bar, var(--bg-2)); border-top: 1px solid var(--line); display: grid; gap: 6px; }
	.refusal { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 12px; background: color-mix(in srgb, var(--bad) 12%, var(--card)); color: var(--bad); border: 1px solid color-mix(in srgb, var(--bad) 40%, var(--line)); font-size: 0.85rem; font-weight: 600; }
	.refusal .btn { min-height: 44px; flex: none; }
	.refusal .x { min-width: 44px; color: var(--bad); }
	.cbar { display: flex; align-items: flex-end; gap: 8px; margin: 0; }
	textarea { flex: 1; min-width: 0; resize: none; border-radius: 22px; padding: 11px 16px; min-height: 44px; line-height: 1.35; font-size: 1rem; background: var(--card); overflow-y: hidden; display: block; }
	.send { flex: none; width: 44px; height: 44px; border-radius: 50%; border: 0; background: #128c4b; color: #fff; display: grid; place-items: center; cursor: pointer; }
	.send:disabled { opacity: 0.55; cursor: default; }
	.send:focus-visible { outline: 3px solid #2f7de1; outline-offset: 2px; }
	.left { text-align: right; color: var(--muted); margin: 0 52px 0 0; }
</style>
