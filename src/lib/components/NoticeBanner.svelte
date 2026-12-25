<script lang="ts">
	/**
	 * The owner's announcement and any pay event that is on, as slim strips at the top of /play (the HUD carries them). The text
	 * is plain text: Svelte escapes it, there is no HTML anywhere here. The link is checked again before it becomes an href (a
	 * path on Japa or https only). Each can be closed on this device; closing remembers the announcement's id (or the event's),
	 * so the next announcement shows again. Storage can be missing or throw: then the strip simply shows every time. The strips
	 * draw after mount, never in the server's HTML: the closed state lives in the browser, and the event's end is in the
	 * viewer's own time. `preview` is the admin page's "this is how players see it": no storage, no close button.
	 */
	import { onMount, untrack } from 'svelte';
	import { fmtMult, safeHref, type PublicNotice } from '#lib/gameControls.ts';

	let { notice, preview = false }: { notice: PublicNotice | null; preview?: boolean } = $props();

	const ANN_KEY = 'japa:announce-closed';
	const EV_KEY = 'japa:event-closed';
	let ready = $state(untrack(() => preview));
	let closedAnn = $state<string | null>(null);
	let closedEv = $state<string | null>(null);
	onMount(() => {
		if (!preview) {
			try {
				closedAnn = localStorage.getItem(ANN_KEY);
				closedEv = localStorage.getItem(EV_KEY);
			} catch {
				// no storage: shown each time
			}
		}
		ready = true;
	});
	function close(kind: 'ann' | 'ev', id: number) {
		if (kind === 'ann') closedAnn = String(id);
		else closedEv = String(id);
		try {
			localStorage.setItem(kind === 'ann' ? ANN_KEY : EV_KEY, String(id));
		} catch {
			// closed for this visit only
		}
	}

	const a = $derived(notice?.announcement ?? null);
	const ev = $derived(notice?.event ?? null);
	const showA = $derived(ready && !!a && (preview || closedAnn !== String(a.id)));
	const showE = $derived(ready && !!ev && (preview || closedEv !== String(ev.id)));
	const href = $derived(safeHref(a?.link));
	const external = $derived(!!href && !href.startsWith('/'));
	const until = $derived(ev ? new Date(ev.endsAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');
</script>

{#if showA && a}
	<div class="nb tone-{a.tone}" role="status" title={a.text} data-announcement data-tone={a.tone}>
		<p class="nt"><span class="ic" aria-hidden="true">{a.tone === 'celebration' ? '🎉' : a.tone === 'warning' ? '⚠️' : '📣'}</span> <span data-announcement-text>{a.text}</span></p>
		{#if href}<a class="go" {href} data-announcement-link target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>Open ›</a>{/if}
		{#if !preview}<button type="button" class="x" aria-label="Close this announcement" onclick={() => close('ann', a.id)} data-announcement-close>✕</button>{/if}
	</div>
{/if}
{#if showE && ev}
	<div class="nb tone-event" role="status" data-pay-event-banner>
		<p class="nt"><span class="ic" aria-hidden="true">💰</span> <b>{ev.name}</b>: shifts pay <b>{fmtMult(ev.mult)}</b> until {until}</p>
		{#if !preview}<button type="button" class="x" aria-label="Close the pay event notice" onclick={() => close('ev', ev.id)}>✕</button>{/if}
	</div>
{/if}

<style>
	.nb {
		max-width: 560px;
		margin: 6px auto 0;
		padding: 2px 0 2px 12px;
		display: flex;
		align-items: center;
		gap: 4px 8px;
		border-radius: 14px;
		border: 1px solid;
		pointer-events: auto;
		box-shadow: 0 4px 12px rgba(16, 24, 40, 0.1);
	}
	.nt {
		flex: 1 1 auto;
		min-width: 0;
		margin: 6px 0;
		padding: 0;
		font-size: 0.8125rem;
		font-weight: 600;
		line-height: 1.3;
		/* slim for a short line, and never cut: 200 characters is four lines on a phone */
		overflow-wrap: anywhere;
	}
	.go {
		flex: none;
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		padding: 0 4px;
		font-size: 0.8125rem;
		font-weight: 800;
		color: inherit;
		white-space: nowrap;
	}
	.x {
		appearance: none;
		flex: none;
		min-width: 44px;
		min-height: 44px;
		border: 0;
		background: none;
		font: inherit;
		color: inherit;
		cursor: pointer;
		border-radius: 999px;
	}
	.tone-info { color: var(--lagoon); background: color-mix(in srgb, var(--lagoon) 9%, #fff); border-color: color-mix(in srgb, var(--lagoon) 35%, var(--line)); }
	.tone-celebration { color: var(--good); background: color-mix(in srgb, var(--good) 9%, #fff); border-color: color-mix(in srgb, var(--good) 35%, var(--line)); }
	.tone-warning { color: #7a4b00; background: #fff4d6; border-color: #f0d78c; }
	.tone-event { color: var(--money); background: #fff8e6; border-color: #f0d78c; }
</style>
