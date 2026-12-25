<script lang="ts">
	/**
	 * The task panel (docs/WORK-SPEC.md §7.4, §7.5): a bottom sheet 49 % of the viewport high (at least 380 px; 445 px at
	 * 412 × 915), not modal: no backdrop, the card, Clock out and the stage band above stay usable. A `<section
	 * aria-labelledby>`; focus goes to its heading only after the player's own tap; Escape is "Not now".
	 *
	 * Heading row ("👵🏾 Mama Nkechi · Count the change" and Not now), the prompt at 17 px, a status line, the answer area
	 * (it scrolls inside the panel when a long card needs it) and a sticky final row (Undo where the kind has it, the
	 * final button bottom right). Tap selects; only the final button goes to the server. From 900 px the panel docks bottom
	 * right as a 380 px card. Every option has `data-opt`, the final button `data-final` (the e2e helper, dev builds:
	 * `window.__task.fill()` makes a valid pick with no knowledge of the answer).
	 */
	import { onMount, tick } from 'svelte';
	import { fly } from 'svelte/transition';
	import { dev } from '$app/env';
	import { capLine, FAMILY_TIP, tipWord, type TaskFamily } from '#lib/game/tasks.ts';
	import type { TaskPanelProps } from '#lib/sim/contract.ts';
	import { fmtMoney } from '#lib/game/money.ts';
	import { cap1, type Work } from '#lib/client/tasks.svelte.ts';
	import Choice from '#lib/components/task/Choice.svelte';
	import Tiles from '#lib/components/task/Tiles.svelte';
	import Notes from '#lib/components/task/Notes.svelte';
	import Steps from '#lib/components/task/Steps.svelte';
	import Sort from '#lib/components/task/Sort.svelte';
	import Haggle from '#lib/components/task/Haggle.svelte';
	import Result from '#lib/components/task/Result.svelte';

	let {
		view,
		onanswer,
		onpass,
		result = null,
		error = null,
		busy = false,
		ondone = undefined,
		onheight = undefined,
		work = null,
		reduced = false,
		docked = true,
		fixed = false,
		family = null,
		abroad = false
	}: TaskPanelProps & {
		/** the controller (WorkOverlay): the family's words, the first-time line, the tally, the live region, focus */
		work?: Work | null;
		reduced?: boolean;
		/** false: drawn in the page's flow (the /dev/tasks gallery), not as a bottom sheet */
		docked?: boolean;
		/** dock to the viewport's bottom, not the host's (the room) */
		fixed?: boolean;
		/** without a controller (the /dev/tasks gallery): the family's words for the result */
		family?: TaskFamily | null;
		abroad?: boolean;
	} = $props();

	const uid = $props.id();
	let el = $state<HTMLElement | null>(null);
	let bodyEl = $state<HTMLElement | null>(null);
	/** the answer area has rows below its fold (the "More ↓" cue) */
	let more = $state(false);
	function measureMore() {
		const b = bodyEl;
		more = !!b && b.scrollHeight - b.scrollTop - b.clientHeight > 8;
	}
	$effect(() => {
		const b = bodyEl;
		void view;
		void result;
		if (!b) return;
		const ro = new ResizeObserver(measureMore);
		ro.observe(b);
		for (const c of Array.from(b.children)) ro.observe(c);
		measureMore();
		return () => ro.disconnect();
	});
	let headEl = $state<HTMLElement | null>(null);
	let picks = $state<string[]>([]);
	let pickKey = '';
	// a new task (or a second look at a spot) starts with nothing picked; a refusal keeps the picks
	$effect(() => {
		const v = view;
		const k = v ? `${work?.sid ?? 0}:${v.i}:${v.title}:${v.extra?.tried ?? ''}` : '';
		if (k !== pickKey) {
			pickKey = k;
			picks = [];
		}
	});
	const setPicks = (p: string[]) => {
		picks = p;
		if (work) work.status = '';
		const s = statusOf(p);
		if (s) work?.speaker.say(s, 'status');
	};

	const kind = $derived(view?.kind ?? 'reply');
	const steps = $derived(view?.extra?.steps ?? 0);
	const comp = $derived.by(() => {
		if (!view) return null;
		switch (view.kind) {
			case 'change':
				return Notes;
			case 'order':
			case 'first':
			case 'spot':
				return Tiles;
			case 'steps':
				return Steps;
			case 'route':
				return steps ? Steps : Choice;
			case 'sort':
				return Sort;
			case 'haggle':
				return Haggle;
			default:
				return Choice;
		}
	});
	const ready = $derived.by(() => {
		if (!view) return false;
		const n = picks.length;
		switch (view.kind) {
			case 'change':
			case 'order':
				return n >= 1 && n <= 20;
			case 'steps':
				return n === (steps || view.options.length);
			case 'route':
				return steps ? n === steps : n === 1;
			case 'sort':
				return n === 2 * view.options.length;
			case 'first':
				return view.extra?.pickTwo ? n === 2 : n === 1;
			default:
				return n === 1;
		}
	});
	/** kinds that take several taps before the final button: their status line is always there */
	const multi = $derived(kind === 'change' || kind === 'order' || kind === 'sort' || kind === 'steps' || (kind === 'route' && !!steps));
	const hasUndo = $derived(kind === 'change' || kind === 'sort' || kind === 'steps' || (kind === 'route' && !!steps));
	function undo() {
		setPicks(kind === 'sort' ? picks.slice(0, -2) : picks.slice(0, -1));
	}
	const cur = $derived(view?.extra?.cur ?? work?.shift?.cur ?? 'NGN');
	/** the face value of a change button: `v`, else read from its label ("₦1,000", "£2", "50p", "25¢") */
	const valueOf = (id: string): number => {
		const o = view?.options.find((x) => x.id === id);
		if (!o) return 0;
		if (typeof o.v === 'number') return o.v;
		const t = o.label.replace(/[,\s]/g, '');
		const num = parseFloat(t.replace(/^[^\d.]+/, ''));
		if (!Number.isFinite(num)) return 0;
		return /[p¢]$/.test(t) ? Math.round(num) : Math.round(num * 100);
	};
	const given = $derived(kind === 'change' ? picks.reduce((a, id) => a + valueOf(id), 0) : 0);
	function statusOf(p: string[]): string {
		if (!view) return '';
		if (view.kind === 'change') {
			const g = p.reduce((a, id) => a + valueOf(id), 0);
			return p.length ? `Given ${fmtMoney(g, cur)}${view.extra?.total !== undefined ? ` of ${fmtMoney(view.extra.total, cur)}` : ''}` : '';
		}
		if (view.kind === 'order') {
			// (gate, 14 Oct) "two of each" orders: say how to make two before the first tap (review-play)
			if (!p.length) return 'Tap once for one, twice for two.';
			const counts = new Map<string, number>();
			for (const id of p) counts.set(id, (counts.get(id) ?? 0) + 1);
			return `On the order: ${[...counts].map(([id, n]) => `${view.options.find((o) => o.id === id)?.label ?? ''}${n > 1 ? ` ×${n}` : ''}`).join(', ')}`;
		}
		if (view.kind === 'steps' || (view.kind === 'route' && steps)) return p.length ? `${p.length} of ${steps || view.options.length} in order` : '';
		if (view.kind === 'sort') return p.length ? `${p.length / 2} of ${view.options.length} placed` : '';
		return '';
	}
	const status = $derived(error || work?.status || statusOf(picks));
	const finalLabel = $derived.by(() => {
		switch (kind) {
			case 'change':
				return picks.length ? `Give ${fmtMoney(given, cur)} ›` : 'Give ›';
			case 'order':
				return 'Serve ›';
			case 'steps':
			case 'sort':
				return 'Done ›';
			case 'route':
				return 'Go ›';
			case 'haggle':
				return 'Sell ›';
			case 'spot':
				return 'That one ›';
			case 'first':
				return view?.extra?.pickTwo ? 'These two ›' : 'That one ›';
			case 'crowd':
				return fam === 'djs' ? 'Play it ›' : 'Go with it ›';
			case 'fix':
				return 'Do it ›';
			default:
				return 'Say it ›';
		}
	});
	// result words in the family's voice
	const fam = $derived(work?.words?.fam ?? family ?? null);
	const isAbroad = $derived(work?.words ? work.words.abroad : abroad);
	const Word = $derived(work?.words?.Word ?? (fam ? cap1(tipWord(fam, isAbroad)) : 'Tip'));
	const thanks = $derived(fam ? ((isAbroad ? FAMILY_TIP[fam].thanks?.abroad : undefined) ?? FAMILY_TIP[fam].thanks?.ng ?? '') : '');
	const capText = $derived(result?.capped ? (fam ? capLine(fam, result.capped) : result.capped === 'shift' ? "That's the most for this shift" : "That's the most for today") : '');
	const total = $derived.by(() => {
		const tk = work?.shift?.tk;
		return result && tk?.done?.some((d) => d.i === result.i) ? (tk.tips ?? 0) : null;
	});
	const firstLine = $derived(work?.firstTimeLine() || 'Optional. Your pay is safe whatever you do. Tips and stars are extra.');

	function final() {
		if (!view || !ready || busy) return;
		onanswer([...picks]);
	}
	function onKey(e: KeyboardEvent) {
		work?.touch();
		if (e.key !== 'Escape') return;
		e.stopPropagation();
		e.preventDefault();
		if (result) ondone?.();
		else onpass();
	}

	// the player's own tap opened it: focus on the heading, once it is on screen (§8.1: never on its own)
	$effect(() => {
		const h = headEl;
		if (!h || !work?.wantFocus) return;
		work.wantFocus = false;
		tick().then(() => h.focus({ preventScroll: true }));
	});
	$effect(() => {
		const node = el;
		if (!node || !onheight) return;
		const ro = new ResizeObserver(() => onheight?.(Math.round(node.getBoundingClientRect().height)));
		ro.observe(node);
		return () => {
			ro.disconnect();
			onheight?.(0);
		};
	});

	// dev builds: a valid pick of the right shape, chosen with no knowledge of the answer (tests/e2e/22-work.spec.ts)
	onMount(() => {
		if (!dev) return;
		const w = window as unknown as { __task?: object };
		const api = {
			fill: () => {
				const v = view;
				if (!v || result) return false;
				const ids = v.options.filter((o) => o.id !== v.extra?.tried).map((o) => o.id);
				const n = v.extra?.steps ?? v.options.length;
				switch (v.kind) {
					case 'change':
					case 'order':
						setPicks(ids.slice(0, 1));
						break;
					case 'steps':
						setPicks(ids.slice(0, n));
						break;
					case 'route':
						setPicks(v.extra?.steps ? ids.slice(0, n) : ids.slice(0, 1));
						break;
					case 'sort':
						setPicks(v.options.flatMap((o) => [o.id, v.extra?.places?.[0]?.id ?? '']));
						break;
					case 'first':
						setPicks(ids.slice(0, v.extra?.pickTwo ? 2 : 1));
						break;
					default:
						setPicks(ids.slice(0, 1));
				}
				return true;
			},
			view: () => view,
			picks: () => [...picks]
		};
		w.__task = api;
		return () => {
			if (w.__task === api) delete w.__task;
		};
	});
</script>

{#if view}
	<!-- the keys and taps listened to here are delegated from the buttons inside: Escape is "Not now", any touch keeps a
	     result up for 8 s more; every control inside is a real button -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<section
		class="tpanel"
		class:docked
		class:fixed
		bind:this={el}
		aria-labelledby="{uid}-h"
		data-task-panel
		data-kind={view.kind}
		data-steps={view.extra?.steps}
		data-pick-two={view.extra?.pickTwo || undefined}
		data-result={result ? 'shown' : undefined}
		onkeydown={onKey}
		onpointerdown={() => work?.touch()}
		transition:fly|global={{ y: docked ? 40 : 0, duration: reduced || !docked ? 0 : 200 }}
	>
		<div class="head">
			<h2 id="{uid}-h" tabindex="-1" bind:this={headEl}>
				{#if view.who.emoji}<span class="hem" aria-hidden="true">{view.who.emoji}</span>{/if}{view.who.name ? `${view.who.name} · ${view.title}` : view.title}
			</h2>
			{#if !result}
				<button type="button" class="btn sm nn" onclick={onpass} disabled={busy} data-not-now>Not now</button>
			{/if}
		</div>
		{#if !result}
			<p class="prompt">{view.prompt}</p>
			<!-- (gate, 14 Oct) the first-time line sits under the prompt, out of the answer area: in the answer area it pushed
			     the answer row under the final row on a new player's first task (review-play, pos-3panel0) -->
			{#if view.extra?.firstTime}<p class="firstline" data-first-time>{firstLine}</p>{/if}
		{/if}
		{#if !result && (status || multi)}
			<!-- multi-tap kinds keep the line's room, so nothing moves under the thumb when the running total appears -->
			<p class="status" data-status>{status || ' '}</p>
		{/if}
		<div class="body" bind:this={bodyEl} onscroll={measureMore}>
			{#if result}
				<Result r={result} word={Word} {total} {thanks} cap={capText} {reduced} moment={!!view.moment} />
			{:else}
				{#if view.extra?.recall}<p class="note recall">{view.extra.recall}</p>{/if}
				{#if comp}
					{@const C = comp}
					<C {view} {picks} {setPicks} disabled={busy} />
				{/if}
			{/if}
		</div>
		{#if more && !result}
			<!-- (gate, 14 Oct) rows hidden under the final row get a cue (review-play: the answer row was out of sight): a fade
			     over the answer area's last rows, and "More ↓" in the final row's free middle, over nothing -->
			<div class="more" aria-hidden="true"></div>
		{/if}
		<div class="foot">
			{#if result}
				<span></span>
				<button type="button" class="btn primary fin" onclick={() => ondone?.()} data-final data-ok>OK</button>
			{:else}
				{#if hasUndo}
					<button type="button" class="btn undo" onclick={undo} disabled={!picks.length || busy} data-undo>Undo</button>
				{:else}<span></span>{/if}
				{#if more}<span class="morecue" aria-hidden="true">More ↓</span>{/if}
				<button type="button" class="btn primary fin" onclick={final} disabled={!ready || busy} aria-busy={busy} data-final>{finalLabel}</button>
			{/if}
		</div>
	</section>
{/if}

<style>
	.tpanel {
		container: tpanel / inline-size;
		display: flex;
		flex-direction: column;
		background: var(--card, #fff);
		color: var(--fg, #1d2433);
		font: 400 1rem/1.4 var(--font-body, system-ui);
		-webkit-user-select: text;
		user-select: text;
	}
	.tpanel.docked {
		position: absolute;
		left: 0;
		right: var(--work-side, 0px);
		bottom: 0;
		z-index: 9;
		height: max(380px, 49vh);
		height: max(380px, 49dvh);
		border-radius: 20px 20px 0 0;
		box-shadow: 0 -10px 30px rgba(0, 0, 0, 0.35);
	}
	.tpanel.docked.fixed { position: fixed; z-index: 60; right: 0; }
	.tpanel:not(.docked) { border: 1px solid var(--line, #e3e8ef); border-radius: 20px; min-height: 380px; }
	@media (min-width: 900px) {
		.tpanel.docked { left: auto; right: calc(12px + var(--work-side, 0px)); bottom: 12px; width: 380px; height: min(560px, calc(100% - 140px)); border-radius: 20px; }
	}
	.head { display: flex; align-items: center; gap: 8px; padding: 10px 12px 0 16px; }
	.head h2 { flex: 1; min-width: 0; margin: 0; font: 700 1rem/1.3 var(--font-body, system-ui); overflow-wrap: anywhere; outline: none; }
	.head h2:focus-visible { outline: 3px solid #22c55e; outline-offset: 2px; border-radius: 6px; }
	.nn { flex: none; }
	.hem { margin-right: 6px; }
	.prompt { margin: 6px 16px 0; font-size: 1.0625rem; line-height: 1.4; overflow-wrap: anywhere; }
	.status { margin: 6px 16px 0; min-height: 1.3em; font-size: 0.875rem; line-height: 1.3; font-weight: 700; color: var(--accent, #137d4b); }
	.body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 12px 16px; }
	.firstline { margin: 4px 16px 0; font-size: 0.8125rem; line-height: 1.3; color: var(--muted, #5b6472); }
	.more { flex: none; height: 28px; margin: -28px 0 0; position: relative; z-index: 1; pointer-events: none; background: linear-gradient(to bottom, transparent, var(--card, #fff)); }
	.morecue { flex: none; font-size: 0.8125rem; font-weight: 700; color: var(--muted, #5b6472); white-space: nowrap; }
	.note { margin: 0 0 10px; padding: 8px 10px; border-radius: 10px; font-size: 0.875rem; background: var(--bg-2, #f6f8fb); border: 1px solid var(--line, #e3e8ef); }
	.note.recall { font-style: italic; }
	.foot {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 16px calc(12px + env(safe-area-inset-bottom));
		border-top: 1px solid var(--line, #e3e8ef);
		background: var(--card, #fff);
	}
	.tpanel:not(.docked) .foot { border-radius: 0 0 20px 20px; }
	.fin { min-height: 48px; min-width: 120px; font-size: 1rem; font-weight: 800; }
	.undo { min-height: 48px; }
	.btn:focus-visible { outline: 3px solid #22c55e; outline-offset: 2px; }
	/* every answer button (the kinds' components use these classes) */
	.tpanel :global(.topt) {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 56px;
		padding: 8px 12px;
		border: 1px solid var(--line, #e3e8ef);
		border-radius: 12px;
		background: var(--bg-2, #f6f8fb);
		color: var(--fg, #1d2433);
		font: 600 1rem/1.25 var(--font-body, system-ui);
		text-align: left;
		cursor: pointer;
		-webkit-user-select: none;
		user-select: none;
	}
	.tpanel :global(.topt .ol) { flex: 1; min-width: 0; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
	.tpanel :global(.topt .ol.mono) { font: 500 0.875rem/1.35 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: pre-wrap; }
	.tpanel :global(.topt .oe) { flex: none; font-size: 1.2rem; line-height: 1; }
	.tpanel :global(.topt .ck) { flex: none; min-width: 1.2em; font-weight: 800; text-align: right; }
	.tpanel :global(.topt.on) { outline: 2px solid var(--accent, #137d4b); outline-offset: -2px; background: color-mix(in srgb, var(--accent, #137d4b) 10%, var(--card, #fff)); }
	.tpanel :global(.topt:disabled) { opacity: 0.55; cursor: not-allowed; }
	/* the row a wrong spot answer tried: greyed and struck through, "(not this one)" for readers */
	.tpanel :global(.topt.no) { text-decoration: line-through; }
	.tpanel :global(.topt:focus-visible) { outline: 3px solid #22c55e; outline-offset: 2px; }
	.tpanel :global(.sr-only) { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
</style>
