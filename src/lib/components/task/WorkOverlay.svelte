<script lang="ts">
	/**
	 * The shift view's HTML layer in one mount (docs/WORK-SPEC.md §7): the shift card, the task chip and the task panel,
	 * driven by one controller (src/lib/client/tasks.svelte.ts). VenueStage (R1), RoomEditor (the creator's room) and the
	 * /play map in the drive view (D's follow mode) mount it the same way:
	 *
	 *   <WorkOverlay bind:this={work} player={p} serverNow={view.now} active={shiftHere} hook={routineHook}
	 *     layout={{ cardTop: '60px', chipBottom: 'calc(25% + 62px)', side: wide ? '360px' : '0px' }}
	 *     onclockout={…} ontip={…} onend={…} onheights={…} />
	 *
	 * - `active`: the shift runs here (the card shows). After the shift goes (the natural end or Clock out) the card stays
	 *   4 s with what landed, from `p.lastShift` (§7.6), then goes.
	 * - The host's stage messages join the card's one live region through `say(text, 'action')` (§8.1); R1's beat lines
	 *   through `say(sr, 'beat', beatId)`, world events `say(sr, 'event')`, the close beat `say(sr, 'close')`.
	 * - Leaving with a task open (Map, Close, another spot) passes it: the overlay's own unmount does that; a host that
	 *   keeps it mounted calls `passOpen()`.
	 * - Everything works with 3D off: the hook is then absent and `nowLine` comes from the host's pure scheduler.
	 */
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { dev } from '$app/env';
	import type { PlayerState } from '#lib/game/types.ts';
	import type { RoutineHook } from '#lib/sim/contract.ts';
	import type { TaskFamily } from '#lib/game/tasks.ts';
	import { Work, endLine, loadDevicePrefs, type SayKind } from '#lib/client/tasks.svelte.ts';
	import ShiftCard from '#lib/components/ShiftCard.svelte';
	import TaskChip from '#lib/components/TaskChip.svelte';
	import type TaskPanelT from '#lib/components/TaskPanel.svelte';

	let {
		player,
		serverNow,
		active,
		hook = null,
		live = undefined,
		nowLine = undefined,
		layout = {},
		hideChip = false,
		reduced = false,
		busy = false,
		onclockout = undefined,
		ontip = undefined,
		onend = undefined,
		onheights = undefined,
		onfollow = undefined
	}: {
		player: PlayerState;
		/** `data.view.now`: the server's time at the last load (the clock offset for offers) */
		serverNow: number;
		active: boolean;
		/** the routine's hook, or a getter for one that comes up later (the room's) */
		hook?: RoutineHook | (() => RoutineHook | null) | null;
		/** the layout's `tasksLive`; default: page.data.tasksLive */
		live?: readonly string[] | null;
		/** the Now label without a hook (3D off: the pure scheduler) */
		nowLine?: (() => string) | undefined;
		/** where the pieces sit in the host: the card's top, the chip's bottom (phone and wide), a side panel's width; panelFixed:
		 *  the panel docks to the viewport's bottom (the room, whose stage can be shorter than the panel) */
		layout?: { cardTop?: string; chipBottom?: string; chipBottomWide?: string; side?: string; panelFixed?: boolean };
		/** the host hides the chip (the creator editing the room) */
		hideChip?: boolean;
		reduced?: boolean;
		/** the host is posting something: Clock out waits */
		busy?: boolean;
		/** the host's own Clock out; default: ?/act clockOut, then a reload */
		onclockout?: () => void | Promise<void>;
		ontip?: (t: { text: string; at: 'them' | 'you' | 'till' | 'floor' | 'queue' }) => void;
		/** the shift has gone and what landed is known (§7.6): the host floats `float` (not under reduced motion) */
		onend?: (e: { float: string; text: string }) => void;
		onheights?: (h: { card: number; chip: number; panel: number }) => void;
		/** drivers in the base venue (§2.15): "Follow on the map ›" on the card */
		onfollow?: () => void;
	} = $props();

	/** the OS setting too, when the host does not say (the room) */
	let osReduced = $state(false);
	const calm = $derived(reduced || osReduced);
	const liveKeys = $derived(live !== undefined ? live : ((page.data as { tasksLive?: string[] }).tasksLive ?? null));
	const work = new Work({
		player: () => player,
		live: () => liveKeys,
		hook: () => (typeof hook === 'function' ? hook() : hook),
		hidden: () => hideChip,
		serverNow: () => serverNow,
		ontip: (t) => ontip?.(t),
		reduced: () => calm
	});
	// a new load: the server clock offset again
	$effect(() => {
		void serverNow;
		untrack(() => work.resync());
	});

	let clock = $state(Date.now());
	/** the shift this view has shown (its end card can follow it) */
	let lastSid = $state(0);
	/** server time now (the controller keeps the offset of the last load) */
	const sNow = $derived(work.now());
	$effect(() => {
		if (active && player.shift) lastSid = player.shift.startedAt;
	});
	/** the family of the shift's job (the controller's words go with the shift; the end card still needs the word) */
	let lastFam: TaskFamily | null = null;
	$effect(() => {
		const f = work.words?.fam;
		if (f) lastFam = f;
	});
	/** the end card: what landed, for 4 s after the shift went (only when it went while this view was open) */
	let ended = $state<{ text: string; until: number } | null>(null);
	let endedFor = $state(0);
	$effect(() => {
		const p = player;
		const sid = lastSid;
		if (p.shift || !sid || untrack(() => endedFor) === sid) return;
		const l = p.lastShift;
		if (!l || l.at < sid) return;
		endedFor = sid;
		const e = endLine(p, lastFam);
		if (!e) return;
		ended = { text: e.text, until: Date.now() + 4000 };
		untrack(() => {
			work.speaker.say(e.sr, 'task');
			onend?.({ float: e.float, text: e.text });
		});
	});

	/**
	 * the card stays up from the moment the shift goes until the end card has had its 4 s: `ended` is set by the effect
	 * above, one flush after the data; `going` covers that flush, so the card never blinks out in between
	 */
	const going = $derived(!player.shift && !!lastSid && endedFor !== lastSid && (player.lastShift?.at ?? 0) >= lastSid);
	const showCard = $derived((active && !!player.shift) || !!ended || going);
	const shown = $derived(work.shown);
	const chip = $derived(active ? work.chip : null);
	const nowText = $derived.by(() => {
		void clock;
		return work.nowLine() || nowLine?.() || '';
	});

	/** the panel and its eleven kinds load when a chip first shows (or a task is open after a reload), not with /play (§2.1) */
	let TaskPanel = $state<typeof TaskPanelT | null>(null);
	$effect(() => {
		if (TaskPanel || !(chip || shown)) return;
		import('#lib/components/TaskPanel.svelte').then((m) => (TaskPanel = m.default)).catch(() => {});
	});

	let hCard = 0, hChip = 0, hPanel = 0;
	const report = () => onheights?.({ card: hCard, chip: hChip, panel: hPanel });

	async function clockOut() {
		const v = work.view;
		if (onclockout) await onclockout();
		else {
			const { applyAction, deserialize } = await import('$app/forms');
			const { invalidateAll } = await import('$app/navigation');
			const fd = new FormData();
			fd.set('type', 'clockOut');
			try {
				const res = await fetch('/play?/act', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } });
				const r = deserialize(await res.text());
				if (r.type === 'success' || r.type === 'failure') await applyAction(r);
			} catch {
				const { toast } = await import('#lib/components/ui.ts');
				toast('bad', 'No network. Tap to retry.');
			}
			await invalidateAll();
		}
		// the open task went with the shift (§7.9 E): the customer is served by the routine
		if (v) (typeof hook === 'function' ? hook() : hook)?.release('gone');
	}

	/** the task open on screen right now (plain, for the teardown): offer index, shift id, its end */
	let openTask: { i: number; sid: number; endsAt: number } | null = null;
	$effect(() => {
		const v = work.view;
		const sh = player.shift;
		openTask = v && !work.result && sh ? { i: v.i, sid: sh.startedAt, endsAt: sh.endsAt } : null;
	});

	onMount(() => {
		loadDevicePrefs();
		const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
		osReduced = !!mq?.matches;
		const onMq = () => (osReduced = !!mq?.matches);
		mq?.addEventListener?.('change', onMq);
		const iv = setInterval(() => {
			clock = Date.now();
			work.step(clock);
			if (ended && Date.now() > ended.until) ended = null;
			if (active) work.maybeOpenOnArrive();
		}, 1000);
		work.step(Date.now());
		// dev builds: the controller for probes and the e2e (offer, view, busy, status)
		const w = window as unknown as { __work?: Work };
		if (dev) w.__work = work;
		queueMicrotask(() => {
			if (active) work.maybeOpenOnArrive();
		});
		return () => {
			mq?.removeEventListener?.('change', onMq);
			if (dev && w.__work === work) delete w.__work;
			clearInterval(iv);
			// leaving the view with a task open passes it (§7.5); the shift itself runs on. Plain copies only here: the
			// component's deriveds are gone once it is torn down
			if (openTask && Date.now() < openTask.endsAt - 5000) void work.pass('leave', openTask.i, openTask.sid);
			work.destroy();
		};
	});

	/** a stage message for the card's live region (§8.1) */
	export function say(text: string, kind: SayKind = 'action', id = '') {
		work.speaker.say(text, kind, id);
	}
	/** the panel is open (a task or its result) */
	export function isOpen() {
		return !!work.shown;
	}
	/** pass the open task (another spot chip was tapped) */
	export function passOpen() {
		if (work.view && !work.result) void work.pass('spot');
		else if (work.result) work.closeResult();
	}
	/** the controller, for hosts that need more (the map's workbar line reads `chip`) */
	export function controller() {
		return work;
	}
</script>

<div class="work" style="--work-card-top: {layout.cardTop ?? '60px'}; --work-chip-bottom: {layout.chipBottom ?? 'calc(25% + 62px)'}; --work-chip-bottom-wide: {layout.chipBottomWide ?? '66px'}; --work-side: {layout.side ?? '0px'}">
	{#if showCard}
		<ShiftCard
			{player}
			now={sNow}
			nowLine={() => nowText}
			collapsed={!!shown}
			live={work.jobLive}
			onfollow={onfollow}
			work={player.shift ? work : null}
			ended={!player.shift ? (ended?.text ?? null) : null}
			{busy}
			onclockout={clockOut}
			onheight={(h) => { hCard = h; report(); }}
		/>
	{/if}
	{#if chip}
		<TaskChip line={chip.line} emoji={chip.emoji} busy={work.busy === 'open'} reduced={calm} onopen={() => work.open(true)} onpass={() => work.pass('chip')} onheight={(h) => { hChip = h; report(); }} />
	{/if}
	{#if active && shown && TaskPanel}
		<TaskPanel
			view={shown.view}
			result={shown.kind === 'result' ? shown.result : null}
			error={work.status || null}
			busy={!!work.busy}
			onanswer={(picks) => work.answer(picks)}
			onpass={() => work.pass('panel')}
			ondone={() => work.closeResult()}
			{work}
			reduced={calm}
			fixed={!!layout.panelFixed}
			onheight={(h) => { hPanel = h; report(); }}
		/>
	{/if}
</div>

<style>
	.work { display: contents; }
</style>
