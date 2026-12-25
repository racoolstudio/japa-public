<script lang="ts">
	import { page } from '$app/state';
	import type { ToastDetail } from '#lib/components/ui.ts';
	import { requestLink } from '#lib/client/verify.ts';
	import { sfx } from '#lib/client/sound.svelte.ts';
	import { askAge, openEvent } from '#lib/components/deadEnds.ts';
	/** SOUND (owner, 15 Oct): a new toast's sound: an error, a done, a notice (money has its own, from the HUD's cash) */
	const SOUND: Record<string, string> = { bad: 'error', good: 'toast', info: 'notify', event: 'notify' };

	type Toast = { id: number; kind: string; text: string; count: number; retry?: () => void; act?: string };
	/** on screen at once; the rest wait their turn instead of being dropped */
	const MAX = 3;
	let shown = $state.raw<Toast[]>([]);
	let queue: Toast[] = [];
	const timers = new Map<number, ReturnType<typeof setTimeout>>();
	let seq = 0;
	let lastT = 0;

	/** successes go after a few seconds; errors stay long enough to read (or until tapped) */
	const life = (kind: string) => (kind === 'bad' ? 10_000 : 5_000);

	function arm(t: Toast) {
		clearTimeout(timers.get(t.id));
		timers.set(t.id, setTimeout(() => dismiss(t.id), life(t.kind)));
	}
	function dismiss(id: number) {
		clearTimeout(timers.get(id));
		timers.delete(id);
		let next = shown.filter((x) => x.id !== id);
		while (next.length < MAX && queue.length) {
			const q = queue.shift()!;
			arm(q);
			next = [...next, q];
		}
		shown = next;
	}
	/**
	 * A refusal that says "Verify your email ..." is never a dead end: tapping its toast sends the link (the answer comes
	 * as the next toast, honestly: sent, already sent, or refused). The same call as the banner's button.
	 */
	const VERIFY_ASK = /^Verify your email/;
	/**
	 * Two more refusals that are never a dead end (fix3). "Answer the one-time age question first" (the casino, JapaBet,
	 * a night out) opens the age question right there and, once it is answered, sends the refused form again so the
	 * player is back in what they were doing. "Your phone is ringing" opens the pending event (an interior has no card).
	 */
	const AGE_ASK = /Answer the one-time age question first/;
	const PHONE_ASK = /^(Your phone is ringing|Deal with your phone first|Uncle Bayo is waiting by the phone)/;
	/** the last form sent from this page, in the capture phase: what an age refusal replays once the question is answered */
	let lastSent: { form: HTMLFormElement; submitter: HTMLElement | null; at: number } | null = null;
	$effect(() => {
		const on = (e: Event) => {
			const se = e as SubmitEvent;
			const f = se.target;
			if (!(f instanceof HTMLFormElement) || f.closest('[data-age-sheet], [data-event-sheet], [data-vibes-sheet]')) return;
			lastSent = { form: f, submitter: se.submitter, at: Date.now() };
		};
		document.addEventListener('submit', on, true);
		return () => document.removeEventListener('submit', on, true);
	});
	function add(kind: string, text: string, retry?: () => void) {
		let act: string | undefined;
		if (VERIFY_ASK.test(text) && !retry) {
			retry = () => {
				void requestLink().then((r) => add(r.ok ? 'good' : 'bad', r.text));
			};
			text = `${text} Tap to send the link.`;
		} else if (AGE_ASK.test(text) && !retry) {
			const sent = lastSent && Date.now() - lastSent.at < 60_000 && lastSent.form.isConnected ? lastSent : null;
			retry = () => askAge(sent ? () => sent.form.isConnected && sent.form.requestSubmit(sent.submitter ?? undefined) : undefined);
			text = text.replace(/:? tap the bar at the top, then 🎂 Age check\.$/, '.');
			act = 'Answer the age question';
		} else if (PHONE_ASK.test(text) && !retry) {
			retry = openEvent;
			act = 'Answer your phone';
		}
		// the same toast again (e.g. three taps on a refused button) becomes one toast with a ×N count
		const on = shown.find((x) => x.text === text && x.kind === kind);
		if (on) {
			const upd = { ...on, count: on.count + 1, retry: retry ?? on.retry };
			arm(upd);
			shown = shown.map((x) => (x.id === on.id ? upd : x));
			return;
		}
		const waiting = queue.find((x) => x.text === text && x.kind === kind);
		if (waiting) {
			waiting.count++;
			waiting.retry = retry ?? waiting.retry;
			return;
		}
		const t: Toast = { id: ++seq, kind, text, count: 1, retry, act };
		if (SOUND[kind]) sfx(SOUND[kind], { delay: 0.05 });
		if (shown.length < MAX) {
			arm(t);
			shown = [...shown, t];
		} else queue.push(t);
	}
	function tap(t: Toast) {
		dismiss(t.id);
		t.retry?.();
	}

	$effect(() => {
		const f = page.form as { t?: number; error?: string; logs?: { kind: string; text: string }[] } | null;
		if (!f || !f.t || f.t === lastT) return;
		lastT = f.t;
		if (f.error) add('bad', f.error);
		for (const l of f.logs ?? []) add(l.kind, l.text);
	});
	$effect(() => {
		const on = (e: Event) => {
			const d = (e as CustomEvent<ToastDetail>).detail;
			if (d?.text) add(d.kind, d.text, d.retry);
		};
		window.addEventListener('japa:toast', on);
		return () => {
			window.removeEventListener('japa:toast', on);
			for (const t of timers.values()) clearTimeout(t);
		};
	});
</script>

<div class="toasts" aria-live="polite">
	{#each shown as t (t.id)}
		<button type="button" class="toast {t.kind}" class:retry={!!t.retry} style="text-align: left; font: inherit; cursor: pointer" onclick={() => tap(t)}>{t.text}{#if t.act}<b class="act"> {t.act} ›</b>{/if}{#if t.count > 1}<b class="count"> ×{t.count}</b>{/if}</button>
	{/each}
</div>

<style>
	.count { color: var(--muted); font-variant-numeric: tabular-nums; }
	.act { color: var(--lagoon); white-space: nowrap; }
	.retry { border-left-color: var(--bad); font-weight: 600; }
	/* while a bottom sheet is up, sit over the dimmed HUD so the sheet's ✕ and first rows stay tappable */
	:global(body.sheet-open .toasts) { top: 8px !important; }
	:global(body.sheet-open .toasts .toast:nth-child(n + 3)) { display: none; }
	@media (min-width: 1100px) {
		/* the sheet is a side panel there: keep toasts in the map column */
		:global(body.sheet-open .toasts) { right: 440px; top: calc(var(--hud-h, 110px) + 8px) !important; }
		:global(body.sheet-open .toasts .toast:nth-child(n + 3)) { display: block; }
	}
</style>
