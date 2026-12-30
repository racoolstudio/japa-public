<script lang="ts" module>
	/**
	 * Whether this page may draw stills (room snapshots, catalogue icons) with the shared offscreen
	 * renderer. Not under automation (navigator.webdriver): the e2e suite runs on software WebGL, where
	 * one still blocks the page for seconds, and nothing there looks at the pixels. QA can force them
	 * with localStorage 'japa:stills' = 'on' (or turn them off anywhere with 'off').
	 */
	export function stillsOn(): boolean {
		const pref = stillsPref();
		if (pref) return pref === 'on';
		return typeof navigator === 'undefined' || !navigator.webdriver;
	}
	/** QA's explicit choice (localStorage 'japa:stills'), or null */
	export function stillsPref(): 'on' | 'off' | null {
		try {
			const pref = localStorage.getItem('japa:stills');
			if (pref === 'on' || pref === 'off') return pref;
		} catch {
			/* storage blocked */
		}
		return null;
	}
	/**
	 * run `fn` once nobody has touched the page for `quiet` ms (a tap or a key restarts the wait). A still on software WebGL
	 * blocks the page for seconds; under automation the profile's one still waits for a quiet moment, never mid-gesture.
	 */
	export function whenQuiet(fn: () => void, quiet = 3000): () => void {
		let last = performance.now(), timer = 0, done = false;
		const touch = () => { last = performance.now(); };
		const stop = () => { done = true; clearTimeout(timer); window.removeEventListener('pointerdown', touch, true); window.removeEventListener('keydown', touch, true); };
		const tick = () => {
			if (done) return;
			const wait = quiet - (performance.now() - last);
			if (wait > 0) { timer = window.setTimeout(tick, wait + 20); return; }
			stop();
			fn();
		};
		window.addEventListener('pointerdown', touch, true);
		window.addEventListener('keydown', touch, true);
		timer = window.setTimeout(tick, quiet);
		return stop;
	}
	/** run `fn` when the page is idle (or after `ms` at the latest) */
	export function whenIdle(fn: () => void, ms = 1500) {
		const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
		if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: ms });
		else setTimeout(fn, 200);
	}
</script>

<script lang="ts">
	/**
	 * A room at a glance (HOME-SPEC §6.1, §6.7, §7): a snapshot of the room (roomshot.roomThumb, drawn by
	 * the page's one shared offscreen renderer and cached by handle, city and rev), a Style chip, stat
	 * chips and one button. Used by the Home sheet, profiles and boards. Without WebGL (or under
	 * automation, see stillsOn) the snapshot is replaced by the room's pieces as emoji, so the card
	 * always says what is in the room.
	 */
	import type { Snippet } from 'svelte';
	import type { RoomView } from '#lib/game/homeTypes.ts';
	import { floorOf, itemOf, paintOf } from '#lib/game/home.ts';
	import { roomThumb } from '#lib/game/roomshot.ts';
	import { validRoomView } from '#lib/game/room.ts';

	interface Stat {
		label: string;
		/** 'good' | 'bad' tint */
		tone?: 'good' | 'bad';
		title?: string;
	}
	interface Props {
		/** the room; or leave it out and pass `handle` to fetch /api/room/[handle] */
		view?: RoomView | null;
		handle?: string;
		/** "Self-con, Yaba" */
		title?: string;
		sub?: string;
		stats?: Stat[];
		/** the button: a link */
		href?: string;
		cta?: string;
		winter?: boolean;
		/** extra rows under the chips (checklist progress, a legacy strip) */
		children?: Snippet;
		/**
		 * 'always': the real picture even under automation (one card on a page, e.g. a profile: update 3, the playtest saw
		 * the stand-in there); QA's 'japa:stills' = 'off' still turns it off. 'auto' (default): stillsOn()
		 */
		still?: 'auto' | 'always';
	}
	let { view = null, handle, title, sub, stats = [], href, cta, winter = false, children, still = 'auto' }: Props = $props();

	let fetched = $state<RoomView | null>(null);
	/** the fetch failed (logged out, rate-limited, gone): say nothing about the room, it is not empty */
	let missing = $state(false);
	const room = $derived(view ?? fetched);
	let src = $state<string | null>(null);
	let failed = $state(false);
	let shownKey = '';

	$effect(() => {
		if (view || !handle) return;
		let gone = false;
		fetch(`/api/room/${encodeURIComponent(handle)}`)
			.then((r) => (r.ok ? r.json() : null))
			.then((x) => {
				if (gone) return;
				const v = x ? validRoomView(x) : null;
				if (v) fetched = v;
				else missing = true;
			})
			.catch(() => {
				if (!gone) missing = true;
			});
		return () => {
			gone = true;
		};
	});

	// the picture is drawn only once the card is on screen (a sheet often opens with it scrolled away)
	let card = $state<HTMLElement | null>(null);
	let seen = $state(false);
	$effect(() => {
		if (!card || seen) return;
		const io = new IntersectionObserver((es) => {
			if (es.some((e) => e.isIntersecting)) {
				seen = true;
				io.disconnect();
			}
		}, { rootMargin: '80px' });
		io.observe(card);
		return () => io.disconnect();
	});

	$effect(() => {
		const r = room;
		if (!r || !seen) return;
		const key = `${r.handle}|${r.city}|${r.rev}|${r.paint}|${r.floor}|${r.pieces.length}`;
		if (key === shownKey) return;
		shownKey = key;
		if (still === 'always' ? stillsPref() === 'off' : !stillsOn()) {
			failed = true;
			return;
		}
		failed = false;
		// when the page is idle (under automation, 'always': once it has been left alone for 3 s); the newest room wins (a
		// slower, older picture never replaces it)
		stopQuiet?.();
		const later = stillsOn() ? whenIdle : (f: () => void) => void (stopQuiet = whenQuiet(f));
		later(() => {
			if (shownKey !== key) return;
			roomThumb(r, { winter })
				.then((u) => {
					if (shownKey === key) src = u;
				})
				.catch(() => {
					if (shownKey === key) failed = true;
				});
		});
	});

	/** a still waiting for a quiet page (automation): dropped when the card goes */
	let stopQuiet: (() => void) | null = null;
	$effect(() => () => stopQuiet?.());

	const emojis = $derived((room?.pieces ?? []).map((p) => itemOf(p.key)?.emoji ?? '').filter(Boolean).slice(0, 14));
	/** the stand-in's wall and floor take the room's own paint and floor colours */
	const wallC = $derived(paintOf(room?.paint)?.color ?? '#f3e9d2');
	const floorC = $derived(floorOf(room?.floor)?.color ?? '#c9a97a');
</script>

<div class="rcard" bind:this={card} data-room-card data-style={room?.style ?? ''} data-shape={room?.shape ?? ''}>
	<div class="shot" class:empty={!src}>
		{#if src}
			<img {src} alt={title ? `${title}: a 3D picture of the room` : 'The room in 3D'} width="320" height="200" />
		{:else if missing && !room}
			<div class="na" role="img" aria-label="The room picture is not available right now"><span aria-hidden="true">🏠</span></div>
		{:else if failed}
			<div class="emo" style="--wall: {wallC}; --floor: {floorC}" aria-label="What is in the room">{#each emojis as e, i (i)}<span>{e}</span>{:else}<span class="tiny muted">An empty room.</span>{/each}</div>
		{:else}
			<div class="wait" aria-hidden="true"></div>
		{/if}
		{#if room}<span class="style" title="Style: how good the room looks (0 to 100)">Style {room.style}</span>{/if}
	</div>
	<div class="body">
		{#if title}<p class="small"><b>{title}</b>{#if sub}<span class="muted"> · {sub}</span>{/if}</p>{/if}
		{#if stats.length}
			<div class="chips">
				{#each stats as s, i (i)}<span class="chip {s.tone ?? ''}" title={s.title}>{s.label}</span>{/each}
			</div>
		{/if}
		{@render children?.()}
		{#if href && cta}<a class="btn primary block" {href} data-sveltekit-preload-data="false">{cta}</a>{/if}
	</div>
</div>

<style>
	.rcard {
		border: 1px solid var(--line);
		border-radius: 14px;
		overflow: hidden;
		background: var(--card);
	}
	.shot {
		position: relative;
		aspect-ratio: 16 / 10;
		/* the stage's and the share picture's navy: sky-blue walls still read against it */
		background: linear-gradient(180deg, #0f172a, #1e293b);
	}
	.shot img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.wait {
		position: absolute;
		inset: 0;
		background: linear-gradient(100deg, transparent 30%, rgba(255, 255, 255, 0.08) 50%, transparent 70%) #1b2333;
		background-size: 200% 100%;
		animation: shimmer 1.4s linear infinite;
	}
	@keyframes shimmer {
		from {
			background-position: 150% 0;
		}
		to {
			background-position: -50% 0;
		}
	}
	.na {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		font-size: 34px;
		opacity: 0.5;
	}
	.emo {
		position: absolute;
		inset: 0;
		display: flex;
		flex-wrap: wrap;
		align-content: flex-end;
		gap: 6px;
		padding: 12px;
		font-size: 26px;
		/* a corner of the room: two walls meeting over the floor, in the room's own colours */
		background:
			linear-gradient(180deg, rgba(0, 0, 0, 0.12), transparent 18%) 0 0 / 100% 55% no-repeat,
			linear-gradient(90deg, color-mix(in srgb, var(--wall) 82%, #000) 0 50%, var(--wall) 50% 100%) 0 0 / 100% 55% no-repeat,
			repeating-linear-gradient(90deg, transparent 0 46px, rgba(0, 0, 0, 0.07) 46px 48px) 0 55% / 100% 45% no-repeat,
			linear-gradient(180deg, color-mix(in srgb, var(--floor) 85%, #000), var(--floor)) 0 55% / 100% 45% no-repeat;
	}
	.style {
		position: absolute;
		left: 8px;
		top: 8px;
		padding: 3px 9px;
		border-radius: 999px;
		background: rgba(15, 23, 42, 0.8);
		color: #fff;
		font-size: 0.74rem;
		font-weight: 700;
	}
	.body {
		padding: 10px 12px 12px;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
</style>
