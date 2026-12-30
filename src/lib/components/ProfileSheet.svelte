<script lang="ts">
	/**
	 * The profile sheet (SIM-SPEC §6.5), opened by the window event `japa:profile` ({ handle }) from any handle or face:
	 * portrait, @handle, flag and city, a status line, partner and squad, then Message · View profile · Visit home ·
	 * Invite to squad · Block · Mute · Report. Your own handle shows only View profile and Change look.
	 * Mute (PLACE-CHAT-SPEC §3.7): their messages and voice notes go from rooms and place chats for you; DMs still work;
	 * they are not told. Whether you muted them comes from GET /api/chat/mutes, asked when the sheet opens.
	 * Mount it once per page (the play layout does); a second mount is harmless: only the first live listener answers.
	 */
	import Portrait from '#lib/components/Portrait.svelte';
	import ReportPicker from '#lib/components/chat/ReportPicker.svelte';
	import { CHAT_API, EV, type ProfileCard, type ProfileEvent } from '#lib/sim/contract.ts';
	import { getJSON, postJSON, refusalText } from '#lib/components/chat/chat.ts';
	import { inertOthers } from '#lib/components/ui.ts';
	import { NG_JOBS } from '#lib/game/config.ts';
	import { tick } from 'svelte';

	let handle = $state<string | null>(null);
	let card = $state<ProfileCard | null>(null);
	let missing = $state(false);
	let loading = $state(false);
	let reporting = $state(false);
	let note = $state('');
	let busy = $state(false);
	let sheet = $state<HTMLElement | null>(null);
	let closeBtn = $state<HTMLButtonElement | null>(null);
	let reqId = 0;
	/** null: not known (the mutes did not load); the Mute button waits for it */
	let muted = $state<boolean | null>(null);

	async function open(h: string) {
		const id = ++reqId;
		handle = h;
		card = null;
		missing = false;
		reporting = false;
		note = '';
		loading = true;
		muted = null;
		getJSON<{ handles: string[] }>('/api/chat/mutes').then((m) => {
			if (id === reqId && m.ok && Array.isArray(m.data?.handles)) muted = m.data.handles.some((x) => x.toLowerCase() === h.toLowerCase());
		});
		const r = await getJSON<ProfileCard>(`${CHAT_API.card}?h=${encodeURIComponent(h)}`);
		if (id !== reqId) return;
		loading = false;
		if (r.ok && r.data && typeof r.data.handle === 'string') card = r.data;
		else if (r.status === 404) missing = true;
	}
	function close() {
		handle = null;
		reqId++;
	}
	$effect(() => {
		const on = (e: Event) => {
			const d = (e as CustomEvent<ProfileEvent>).detail;
			if (!d?.handle) return;
			// one sheet answers, however many are mounted
			e.stopImmediatePropagation();
			open(String(d.handle).replace(/^@/, '').slice(0, 20));
		};
		window.addEventListener(EV.profile, on);
		return () => window.removeEventListener(EV.profile, on);
	});
	// a real modal: the page behind takes no taps or focus, and focus comes back on close
	$effect(() => {
		if (!handle) return;
		const release = inertOthers(['.hudwrap', 'main', '.nav']);
		const before = document.activeElement as HTMLElement | null;
		tick().then(() => closeBtn?.focus({ preventScroll: true }));
		return () => {
			release();
			queueMicrotask(() => {
				if (before && document.contains(before) && !before.closest('[inert]')) before.focus({ preventScroll: true });
			});
		};
	});
	/** move the sheet to <body>, so a page that goes inert behind it never takes the sheet with it */
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			close();
		}
		// keep Tab inside the sheet
		if (e.key === 'Tab' && sheet) {
			const f = [...sheet.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')];
			if (!f.length) return;
			const first = f[0];
			const last = f[f.length - 1];
			if (e.shiftKey && document.activeElement === first) {
				e.preventDefault();
				last.focus();
			} else if (!e.shiftKey && document.activeElement === last) {
				e.preventDefault();
				first.focus();
			}
		}
	}

	async function invite() {
		if (!card || busy) return;
		busy = true;
		const r = await postJSON<{ ok: true }>(CHAT_API.invite, { handle: card.handle });
		busy = false;
		if (r.ok) {
			note = `Invite sent to @${card.handle} 👥`;
			card = { ...card, canInvite: false };
		} else note = r.ok ? '' : refusalText(r.error, { handle: card.handle });
	}
	async function block(on: boolean) {
		if (!card || busy) return;
		busy = true;
		const r = await postJSON<{ ok: true }>(CHAT_API.block, { handle: card.handle, on });
		busy = false;
		if (r.ok) {
			note = on ? `Blocked @${card.handle}. They can't message you.` : `Unblocked @${card.handle}.`;
			card = { ...card, blocked: on, canDm: !on };
		} else note = r.ok ? '' : refusalText(r.error, { handle: card.handle });
	}
	async function mute(on: boolean) {
		if (!card || busy) return;
		busy = true;
		const r = await postJSON<{ ok: true }>('/api/chat/mute-player', { handle: card.handle, on });
		busy = false;
		if (r.ok) {
			muted = on;
			note = on ? `Muted @${card.handle}. Their messages are hidden for you in rooms and place chats. They are not told.` : `Unmuted @${card.handle}.`;
		} else note = refusalText(r.error, { handle: card.handle });
	}
	const flag: Record<string, string> = { lagos: '🇳🇬', abuja: '🇳🇬', ph: '🇳🇬', london: '🇬🇧', toronto: '🇨🇦', houston: '🇺🇸' };
	const CITY: Record<string, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' };
	const enc = (h: string) => encodeURIComponent(h);
	/**
	 * The status line under the city (update 3). The server says 'Apprentice · Lagos': a level title without its job,
	 * and the city the line above already shows. The job's name goes with its level ('Market trader · Apprentice');
	 * the city goes.
	 */
	function statusText(c: ProfileCard): string {
		const parts = c.status.split(' · ').map((x) => x.trim()).filter(Boolean);
		if (parts.length > 1 && parts[parts.length - 1] === CITY[c.city]) parts.pop();
		if (c.phase === 'done') return '🇳🇬 Returnee';
		const t = parts.join(' · ');
		if (!t) return '';
		if (/^Student\b/.test(t)) return `🎓 ${t}`;
		if (c.phase === 'ng' && parts.length === 1) {
			if (t === 'Hustling') return '💼 Hustling, no job yet';
			const jobs = [...new Set(Object.values(NG_JOBS).filter((j) => j.city === c.city && j.levels.some((l) => l.title === t)).map((j) => j.name))];
			if (jobs.length === 1 && jobs[0] !== t) return `💼 ${jobs[0]} · ${t}`;
		}
		return `💼 ${t}`;
	}
</script>

{#if handle}
	<div class="pf-wrap" use:portal>
		<div class="pf-backdrop" role="presentation" onclick={close}></div>
		<div class="pf" role="dialog" aria-modal="true" aria-labelledby="pf-title" tabindex="-1" bind:this={sheet} onkeydown={onKey} data-profile-sheet={handle}>
			<div class="pf-grab" aria-hidden="true"></div>
			<button class="btn sm ghost pf-x" onclick={close} aria-label="Close" bind:this={closeBtn}>✕</button>
			<div class="pf-head">
				<Portrait look={card?.look ?? null} size={96} handle={handle} />
				<div class="pf-id">
					<h2 id="pf-title">@{card?.handle ?? handle}</h2>
					{#if card}
						<p class="small"><span class="flag" aria-hidden="true">{flag[card.city] ?? '🌍'}</span> {CITY[card.city] ?? card.city}</p>
						{#if statusText(card)}<p class="small muted" data-status>{statusText(card)}</p>{/if}
						{#if card.partner}<p class="tiny">💘 with <b>@{card.partner}</b></p>{/if}
						{#if card.squad}<p class="tiny">👥 {card.squad}</p>{/if}
					{:else if missing}
						<p class="small muted">Nobody called @{handle} lives here.</p>
					{:else if loading}
						<p class="small muted" aria-live="polite">Loading…</p>
					{/if}
				</div>
			</div>

			{#if reporting && card}
				<ReportPicker handle={card.handle} ondone={(sent) => { if (!sent) reporting = false; }} />
			{:else if card?.me}
				<div class="pf-acts">
					<a class="btn block" href="/u/{enc(card.handle)}" onclick={close}>👤 View profile</a>
					<a class="btn block" href="/play/me#look" onclick={close}>👗 Change look</a>
				</div>
			{:else if !missing}
				<div class="pf-acts">
					{#if !card || card.canDm}
						<a class="btn primary block" href="/play/dm/{enc(card?.handle ?? handle)}" onclick={close}>💬 Message</a>
					{:else if !card.blocked}
						<p class="small muted">@{card.handle} is not taking messages from you.</p>
					{/if}
					<a class="btn block" href="/u/{enc(card?.handle ?? handle)}" onclick={close}>👤 View profile</a>
					{#if card?.homeVisible}
						<a class="btn block" href="/u/{enc(card.handle)}/home" onclick={close}>🏠 Visit home</a>
					{/if}
					{#if card?.canInvite}
						<button type="button" class="btn block" disabled={busy} onclick={invite}>👥 Invite to squad</button>
					{/if}
				</div>
				{#if card}
					<!-- safety stays to hand but quiet: plain text under a line, never as loud as Message (update 3) -->
					<div class="pf-safe" role="group" aria-label="Safety">
						<button type="button" class="quiet" class:on={card.blocked} disabled={busy} aria-label="{card.blocked ? 'Unblock' : 'Block'} @{card.handle}" onclick={() => block(!card!.blocked)}>{card.blocked ? 'Unblock' : 'Block'}</button>
						<span class="sep" aria-hidden="true">·</span>
						<button type="button" class="quiet" class:on={!!muted} disabled={busy || muted === null} aria-label="{muted ? 'Unmute' : 'Mute'} @{card.handle}" onclick={() => mute(!muted)} data-mute>{muted ? '🙊 Unmute' : '🙊 Mute'}</button>
						<span class="sep" aria-hidden="true">·</span>
						<button type="button" class="quiet" aria-label="Report @{card.handle}" onclick={() => (reporting = true)}>Report</button>
					</div>
				{/if}
			{/if}
			{#if note}<p class="small pf-note" role="status">{note}</p>{/if}
		</div>
	</div>
{/if}

<style>
	.pf-backdrop { position: fixed; inset: 0; z-index: 75; background: rgba(13, 18, 28, 0.5); }
	.pf { position: fixed; left: 0; right: 0; bottom: 0; z-index: 76; max-width: 520px; margin: 0 auto; max-height: calc(100dvh - 24px); overflow-y: auto; overscroll-behavior: contain; background: var(--card); color: var(--fg); border-radius: 22px 22px 0 0; padding: 10px 16px calc(16px + env(safe-area-inset-bottom)); display: grid; gap: 14px; box-shadow: 0 -12px 40px rgba(16, 24, 40, 0.28); outline: none; }
	@media (min-width: 640px) { .pf { bottom: 50%; transform: translateY(50%); border-radius: 22px; } }
	.pf-grab { width: 40px; height: 5px; border-radius: 999px; background: var(--line); justify-self: center; }
	.pf-x { position: absolute; top: 8px; right: 8px; min-width: 44px; min-height: 44px; }
	.pf-head { display: flex; align-items: center; gap: 14px; padding-right: 44px; min-width: 0; }
	.pf-id { display: grid; gap: 2px; min-width: 0; }
	.pf-id h2 { font-size: 1.3rem; overflow-wrap: anywhere; }
	.pf-acts { display: grid; gap: 8px; }
	.pf-acts .btn { min-height: 44px; }
	@media (min-width: 640px) { .pf-acts { grid-template-columns: 1fr 1fr; } .pf-acts .btn.primary { grid-column: 1 / -1; } }
	.pf-safe { display: flex; align-items: center; justify-content: center; gap: 4px; border-top: 1px solid var(--line); padding-top: 4px; margin-top: -4px; }
	.quiet { appearance: none; background: none; border: 0; min-height: 44px; min-width: 64px; padding: 0 14px; border-radius: 10px; font: inherit; font-size: 0.875rem; font-weight: 600; color: var(--muted); cursor: pointer; }
	.quiet:hover, .quiet:focus-visible { color: var(--bad); background: color-mix(in srgb, var(--bad) 8%, transparent); }
	.quiet.on { color: var(--bad); }
	.quiet:disabled { opacity: 0.6; cursor: default; }
	.sep { color: var(--line); }
	.pf-note { text-align: center; }
</style>
