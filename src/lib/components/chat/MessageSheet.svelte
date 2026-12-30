<script lang="ts" module>
	import type { PlaceMessage } from '#lib/sim/placeChat.ts';
	/** what the away bar remembers of a message it showed (§2.5): no words, no audio */
	export interface AwayItem {
		id: number;
		handle: string;
		kind: 'text' | 'voice';
		at: number;
		expiresAt: number;
		seen: string;
		durationMs?: number;
	}
	export type SheetTarget = { mode: 'one'; m: PlaceMessage; from?: HTMLElement | null } | { mode: 'away'; items: AwayItem[]; from?: HTMLElement | null };
	/** "0:23" */
	export const mmss = (ms: number) => {
		const s = Math.max(0, Math.round(ms / 1000));
		return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
	};
</script>

<script lang="ts">
	/**
	 * The message sheet (PLACE-CHAT-SPEC §3.6, §3.7), opened by a bubble's ⋯ or a long press, and by the away bar's
	 * "Something wrong there? [Report]". Someone else's message: the eight reasons, child first, each a 48 px button
	 * that reports at once (two taps from the bubble, no confirm), then quiet Mute and Block. Your own: Delete for
	 * everyone. A report hides the message for you at once; the sheet then offers "Also block".
	 */
	import { tick } from 'svelte';
	import { CHAT_API } from '#lib/sim/contract.ts';
	import type { PlaceRefusal, ReportReason } from '#lib/sim/placeChat.ts';
	import { PC } from '#lib/game/placeChatCopy.ts';
	import { inertOthers, toast } from '#lib/components/ui.ts';
	import { bubbleTime, postJSON } from './chat.ts';

	let {
		target,
		c,
		onclose,
		onreported,
		onblocked,
		onunblocked,
		onmuted,
		ondeleted
	}: {
		target: SheetTarget | null;
		/** the room the thread showed (reports and unsends carry it in the body, never in a URL) */
		c: string;
		onclose: () => void;
		onreported?: (id: number) => void;
		onblocked?: (handle: string) => void;
		onunblocked?: (handle: string) => void;
		onmuted?: (handle: string) => void;
		ondeleted?: (id: number) => void;
	} = $props();

	type Stage = 'pick' | 'menu' | 'reported' | 'slow' | 'gone' | 'error';
	let stage = $state<Stage>('menu');
	let picked = $state<{ id: number; handle: string; kind: 'text' | 'voice'; seen: string; durationMs: number; body: string; mine: boolean } | null>(null);
	let why = $state<ReportReason | null>(null);
	let busy = $state(false);
	let note = $state('');
	let errText = $state('');
	let blockedNow = $state(false);
	let sheet = $state<HTMLElement | null>(null);
	let closeBtn = $state<HTMLButtonElement | null>(null);

	// a new target resets the sheet
	$effect(() => {
		const t = target;
		why = null;
		busy = false;
		note = '';
		errText = '';
		blockedNow = false;
		if (!t) return;
		if (t.mode === 'one') {
			const m = t.m;
			picked = { id: m.id, handle: m.handle, kind: m.kind, seen: m.seen, durationMs: m.voice?.durationMs ?? 0, body: m.kind === 'text' ? m.body : '', mine: m.mine };
			stage = 'menu';
		} else {
			picked = null;
			stage = 'pick';
		}
	});

	// a real modal: the page behind takes no taps or focus; focus goes back to the ⋯ (or the bar) that opened it
	$effect(() => {
		if (!target) return;
		const from = target.from ?? (document.activeElement as HTMLElement | null);
		const release = inertOthers(['.hudwrap', 'main', '.nav']);
		tick().then(() => closeBtn?.focus({ preventScroll: true }));
		return () => {
			release();
			queueMicrotask(() => {
				if (from && document.contains(from) && !from.closest('[inert]')) from.focus({ preventScroll: true });
			});
		};
	});
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onclose();
		}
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

	const title = $derived.by(() => {
		if (stage === 'pick') return 'Report something from there';
		if (!picked) return '';
		if (picked.mine) return picked.kind === 'voice' ? `Your voice note · ${mmss(picked.durationMs)}` : 'Your message';
		return picked.kind === 'voice' ? `Voice note from @${picked.handle} · ${mmss(picked.durationMs)}` : `Message from @${picked.handle}`;
	});

	function pick(it: AwayItem) {
		picked = { id: it.id, handle: it.handle, kind: it.kind, seen: it.seen, durationMs: it.durationMs ?? 0, body: '', mine: false };
		stage = 'menu';
		tick().then(() => sheet?.querySelector<HTMLElement>('[data-reason]')?.focus({ preventScroll: true }));
	}

	async function report(reason: ReportReason) {
		if (!picked || busy) return;
		busy = true;
		why = reason;
		const r = await postJSON<{ ok: true }>('/api/place/report', { c, id: picked.id, reason, seen: picked.seen || undefined });
		busy = false;
		if (r.ok) {
			stage = 'reported';
			onreported?.(picked.id);
		} else {
			const e = r.error as PlaceRefusal | null;
			if (e?.code === 'notFound') stage = 'gone';
			else if (e?.code === 'slow') {
				errText = e.error || PC.reportSlow;
				stage = 'slow';
			} else {
				errText = e?.error || 'No network. Try again.';
				stage = 'error';
			}
		}
		tick().then(() => sheet?.querySelector<HTMLElement>('[data-after] button')?.focus({ preventScroll: true }));
	}

	async function block() {
		if (!picked || busy) return;
		const h = picked.handle;
		busy = true;
		const r = await postJSON<{ ok: true }>(CHAT_API.block, { handle: h, on: true });
		busy = false;
		if (!r.ok) {
			note = r.error?.error || 'That did not work. Try again.';
			return;
		}
		blockedNow = true;
		onblocked?.(h);
		onclose();
		toast('info', `Blocked @${h}. Tap to undo.`, async () => {
			const u = await postJSON<{ ok: true }>(CHAT_API.block, { handle: h, on: false });
			if (u.ok) {
				onunblocked?.(h);
				toast('info', `Unblocked @${h}.`);
			}
		});
	}
	async function mute() {
		if (!picked || busy) return;
		const h = picked.handle;
		busy = true;
		const r = await postJSON<{ ok: true }>('/api/chat/mute-player', { handle: h, on: true });
		busy = false;
		if (!r.ok) {
			note = r.error?.error || 'That did not work. Try again.';
			return;
		}
		onmuted?.(h);
		onclose();
		toast('info', `Muted @${h}. They are not told.`);
	}
	async function unsend() {
		if (!picked || busy) return;
		const id = picked.id;
		busy = true;
		const r = await postJSON<{ ok: true }>('/api/place/unsend', { c, id });
		busy = false;
		if (r.ok || r.error?.code === 'notFound') {
			ondeleted?.(id);
			onclose();
			toast('good', PC.deleted);
		} else note = r.error?.error || 'No network. Try again.';
	}
	async function copy() {
		if (!picked) return;
		try {
			await navigator.clipboard.writeText(picked.body);
			note = PC.copied;
		} catch {
			note = 'Copying is not allowed here. Long-press the text instead.';
		}
	}
	const awayItems = $derived(target?.mode === 'away' ? target.items.filter((it) => it.expiresAt > Date.now()) : []);
</script>

{#if target}
	<div class="ms-wrap" use:portal>
		<div class="ms-backdrop" role="presentation" onclick={onclose}></div>
		<div class="ms" role="dialog" aria-modal="true" aria-labelledby="ms-title" tabindex="-1" bind:this={sheet} onkeydown={onKey} data-message-sheet>
			<div class="ms-grab" aria-hidden="true"></div>
			<div class="ms-head">
				<h2 id="ms-title">{title}</h2>
				<button type="button" class="ms-x" onclick={onclose} aria-label="Close" bind:this={closeBtn}>✕</button>
			</div>

			{#if stage === 'pick'}
				{#if awayItems.length}
					<p class="small muted">{PC.awayPick}</p>
					<ul class="picks">
						{#each awayItems as it (it.id)}
							<li><button type="button" class="big" onclick={() => pick(it)} data-pick={it.id}>@{it.handle} · {it.kind === 'voice' ? `voice note ${mmss(it.durationMs ?? 0)}` : 'message'} · {bubbleTime(it.at)}</button></li>
						{/each}
					</ul>
				{:else}
					<p class="small">{PC.awayNone}</p>
					<button type="button" class="big" onclick={onclose}>{PC.done}</button>
				{/if}
			{:else if picked && picked.mine}
				<div class="acts">
					<button type="button" class="big danger" disabled={busy} onclick={unsend} data-unsend>{PC.deleteForAll}</button>
					<button type="button" class="big" onclick={onclose}>{PC.cancel}</button>
				</div>
			{:else if picked && stage === 'menu'}
				{#if picked.kind === 'text' && picked.body}
					<button type="button" class="big" onclick={copy} data-copy>📋 {PC.copyText}</button>
				{/if}
				<p class="sub">{PC.reportIt}</p>
				<div class="reasons" role="group" aria-label="Report it: pick a reason">
					{#each PC.reasons as r (r.key)}
						<button type="button" class="big" disabled={busy} onclick={() => report(r.key)} data-reason={r.key}>{r.label}</button>
					{/each}
				</div>
				<div class="quiet" role="group" aria-label="Safety">
					<button type="button" class="q" disabled={busy} onclick={mute} data-mute>🙊 Mute @{picked.handle}</button>
					<button type="button" class="q bad" disabled={busy} onclick={block} data-block>🚫 Block @{picked.handle}</button>
				</div>
			{:else if picked && stage === 'reported'}
				<div class="after" data-after role="status">
					<p>{PC.reported}</p>
					{#if why === 'selfharm'}<p class="small">{PC.reportedHelp} <a href="/safety">{PC.help}</a></p>{/if}
					<div class="acts two">
						{#if !blockedNow}<button type="button" class="big danger" disabled={busy} onclick={block} data-also-block>{PC.alsoBlock} @{picked.handle}</button>{/if}
						<button type="button" class="big" onclick={onclose}>{PC.done}</button>
					</div>
				</div>
			{:else if picked && stage === 'slow'}
				<div class="after" data-after role="status">
					<p>{errText}</p>
					<div class="acts two">
						<button type="button" class="big danger" disabled={busy} onclick={block}>🚫 Block @{picked.handle}</button>
						<button type="button" class="big" onclick={onclose}>{PC.done}</button>
					</div>
				</div>
			{:else if stage === 'gone'}
				<div class="after" data-after role="status">
					<p>{PC.reportGone}</p>
					<div class="acts"><button type="button" class="big" onclick={onclose}>{PC.done}</button></div>
				</div>
			{:else if stage === 'error'}
				<div class="after" data-after role="alert">
					<p>{errText}</p>
					<div class="acts"><button type="button" class="big" onclick={() => (stage = 'menu')}>Try again</button></div>
				</div>
			{/if}
			{#if note}<p class="small note" role="status">{note}</p>{/if}
		</div>
	</div>
{/if}

<style>
	.ms-backdrop { position: fixed; inset: 0; z-index: 75; background: rgba(13, 18, 28, 0.5); }
	.ms { position: fixed; left: 0; right: 0; bottom: 0; z-index: 76; max-width: 520px; margin: 0 auto; max-height: calc(100dvh - 24px); overflow-y: auto; overscroll-behavior: contain; background: var(--card); color: var(--fg); border-radius: 22px 22px 0 0; padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); display: grid; gap: 8px; box-shadow: 0 -12px 40px rgba(16, 24, 40, 0.28); outline: none; }
	@media (min-width: 640px) { .ms { bottom: 50%; transform: translateY(50%); border-radius: 22px; } }
	.ms-grab { width: 40px; height: 5px; border-radius: 999px; background: var(--line); justify-self: center; }
	.ms-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
	.ms-head h2 { font-size: 1.05rem; margin: 10px 0 0; overflow-wrap: anywhere; min-width: 0; }
	.ms-x { flex: none; width: 44px; height: 44px; border: 0; border-radius: 50%; background: none; font: inherit; font-size: 1.1rem; color: var(--muted); cursor: pointer; }
	.sub { margin: 4px 0 0; font-weight: 700; font-size: 0.9rem; }
	.reasons, .picks { display: grid; gap: 6px; }
	.picks { list-style: none; margin: 0; padding: 0; }
	.big { width: 100%; min-height: 48px; padding: 8px 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg-2); color: inherit; font: inherit; font-weight: 600; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
	.big:hover, .big:focus-visible { background: color-mix(in srgb, var(--bg-2) 70%, var(--line)); }
	.big:focus-visible, .q:focus-visible, .ms-x:focus-visible { outline: 3px solid #2f7de1; outline-offset: 1px; }
	.big:disabled, .q:disabled { opacity: 0.6; cursor: default; }
	.big.danger { color: var(--bad); }
	.quiet { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px; border-top: 1px solid var(--line); padding-top: 4px; margin-top: 4px; }
	.q { appearance: none; background: none; border: 0; min-height: 44px; padding: 0 10px; border-radius: 10px; font: inherit; font-size: 0.875rem; font-weight: 600; color: var(--muted); cursor: pointer; overflow-wrap: anywhere; text-align: left; }
	.q:hover, .q:focus-visible { background: color-mix(in srgb, var(--bad) 8%, transparent); }
	.q.bad { color: var(--bad); }
	.after { display: grid; gap: 8px; }
	.after p { margin: 0; }
	.acts { display: grid; gap: 6px; }
	@media (min-width: 400px) { .acts.two { grid-template-columns: 1fr 1fr; } }
	.note { margin: 0; color: var(--muted); }
</style>
