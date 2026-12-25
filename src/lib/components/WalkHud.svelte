<script lang="ts" module>
	/** the nearest thing to do in Walk mode: one big button (its main action, as the stage runs it today) and "…" */
	export interface WalkAction {
		/** stable id (the spot's, the piece's, 'door') */
		key: string;
		emoji: string;
		label: string;
		/** a small line under it: the price, what it does, why it is grey */
		sub?: string;
		disabled?: boolean;
		/** a second tap confirms (the card's "Yes, …") */
		armed?: boolean;
		run(): void;
		/** its other options (the spot's card) */
		more?: () => void;
	}
	/** where the pieces sit on the stage (CSS for each box) */
	export interface WalkLayout {
		/** the touch layer: the 3D view's box */
		touch: string;
		toggle: string;
		act: string;
		/** the paused line ('' : the stage shows its own) */
		line: string;
		hint: string;
		/** how far above the view's bottom-left corner the stick rests (px; default 90): clear of the stage's own buttons */
		rest?: number;
		/** "…" above the big button, not beside it (a narrow stage with its own buttons to the left) */
		stack?: boolean;
	}
</script>

<script lang="ts">
	/**
	 * WALK MODE's controls on a stage (owner, 14 Oct: "a POV and control like a normal mobile game, with a toggle"):
	 *   the toggle    🎮 Walk / 👆 Tap, remembered on this device (devicePrefs); the one-time "Try Walk mode" hint
	 *   the stick     the left 45 % of the 3D view: it appears under the thumb (Joystick.svelte), dead zone in the controller,
	 *                 walk near the middle, run near the edge; one finger per job, so a second finger can turn the camera
	 *   the camera    a drag anywhere else turns it (a mouse drags anywhere), two fingers pinch, a double tap puts it behind
	 *                 you, the wheel zooms; keys: WASD or the arrows, Shift runs, Q and E turn the view
	 *   the action    the nearest spot within about 1.2 m: one big button bottom-right, "…" for its other options
	 * The layer sits under every button of the stage (the labels, the header, the drawer, the cards), so it never takes a tap
	 * meant for them. Paused (on shift, the congregation) it says why and the stage behaves as in Tap mode.
	 */
	import type { WalkInput } from '#lib/scene/walk.ts';
	import Joystick from '#lib/components/Joystick.svelte';

	interface Props {
		/** the toggle shows (3D on, not the low tier) */
		can: boolean;
		on: boolean;
		/** the one-time "Try Walk mode" */
		hint?: boolean;
		/** Walk is on but the stage has the figure: the line saying why */
		paused?: string | null;
		input: WalkInput | null;
		action?: WalkAction | null;
		layout: WalkLayout;
		ontoggle: (on: boolean) => void;
		onhint?: () => void;
		/** keys are left alone while the focus is inside one of these (a list, a card) */
		keysOff?: string;
	}
	let { can, on, hint = false, paused = null, input, action = null, layout, ontoggle, onhint, keysOff = '' }: Props = $props();
	const active = $derived(can && on && !paused && !!input);

	const R = 56;
	let layerW = $state(0), layerH = $state(0);
	let stick = $state<{ id: number; cx: number; cy: number; kx: number; ky: number } | null>(null);
	/** where the stick rests (a faint ring) until a thumb comes: bottom-left of the view */
	const restX = $derived(R + 30), restY = $derived(Math.max(R + 10, layerH - (layout.rest ?? R + 34)));
	type P = { x: number; y: number; x0: number; y0: number; t0: number; role: 'stick' | 'cam' };
	const ptrs = new Map<number, P>();
	let pinchD = 0;
	let lastTap = { t: 0, x: 0, y: 0 };

	const camPtrs = () => [...ptrs.values()].filter((p) => p.role === 'cam');
	function release() {
		ptrs.clear();
		stick = null;
		pinchD = 0;
		if (input) {
			input.jx = input.jy = 0;
			input.kf = input.kb = input.kl = input.kr = input.krun = input.kq = input.ke = false;
			input.kick();
		}
	}
	$effect(() => {
		if (!active) release();
	});
	function knob(e: PointerEvent, el: HTMLElement) {
		if (!stick || !input) return;
		const r = el.getBoundingClientRect();
		let dx = e.clientX - r.left - stick.cx, dy = e.clientY - r.top - stick.cy;
		const l = Math.hypot(dx, dy);
		if (l > R) { dx *= R / l; dy *= R / l; }
		stick.kx = dx;
		stick.ky = dy;
		input.jx = dx / R;
		input.jy = -dy / R;
		input.kick();
	}
	function down(e: PointerEvent) {
		if (!active || !input) return;
		const el = e.currentTarget as HTMLElement;
		const r = el.getBoundingClientRect();
		const lx = e.clientX - r.left, ly = e.clientY - r.top;
		try { el.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
		e.preventDefault();
		if (e.pointerType !== 'mouse' && !stick && lx < r.width * 0.45) {
			// the stick's base under the thumb, kept whole on the view
			const cx = Math.max(R + 6, Math.min(r.width - R - 6, lx)), cy = Math.max(R + 6, Math.min(r.height - R - 6, ly));
			stick = { id: e.pointerId, cx, cy, kx: 0, ky: 0 };
			ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), role: 'stick' });
			knob(e, el);
			return;
		}
		ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), role: 'cam' });
		const cams = camPtrs();
		if (cams.length === 2) pinchD = Math.max(10, Math.hypot(cams[0].x - cams[1].x, cams[0].y - cams[1].y));
	}
	function move(e: PointerEvent) {
		const p = ptrs.get(e.pointerId);
		if (!p || !input) return;
		if (p.role === 'stick') {
			knob(e, e.currentTarget as HTMLElement);
		} else {
			const dx = e.clientX - p.x, dy = e.clientY - p.y;
			p.x = e.clientX;
			p.y = e.clientY;
			const cams = camPtrs();
			if (cams.length >= 2) {
				// two fingers: pinch (apart comes closer)
				const d = Math.max(10, Math.hypot(cams[0].x - cams[1].x, cams[0].y - cams[1].y));
				if (pinchD) input.zoom *= pinchD / d;
				pinchD = d;
			} else {
				input.dx += dx;
				input.dy += dy;
			}
			input.kick();
			return;
		}
		p.x = e.clientX;
		p.y = e.clientY;
	}
	function up(e: PointerEvent) {
		const p = ptrs.get(e.pointerId);
		if (!p) return;
		ptrs.delete(e.pointerId);
		if (p.role === 'stick') {
			stick = null;
			if (input) { input.jx = input.jy = 0; input.kick(); }
		} else if (camPtrs().length < 2) pinchD = 0;
		// a double tap (two short, still taps close together, on either side: a thumb that stays on the left can use it too):
		// the camera behind you again
		const now = performance.now();
		if (e.type === 'pointerup' && now - p.t0 < 260 && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 10) {
			if (now - lastTap.t < 340 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 48) {
				lastTap.t = 0;
				if (input) { input.recenter = true; input.kick(); }
			} else lastTap = { t: now, x: e.clientX, y: e.clientY };
		}
	}
	function wheel(e: WheelEvent) {
		if (!active || !input) return;
		e.preventDefault();
		input.zoom *= Math.exp(e.deltaY * 0.0012);
		input.kick();
	}

	// ------------------------------------------------------------ keys (capture: before the page's single-key shortcuts)
	const KEYS: Record<string, 'kf' | 'kb' | 'kl' | 'kr' | 'kq' | 'ke'> = { KeyW: 'kf', ArrowUp: 'kf', KeyS: 'kb', ArrowDown: 'kb', KeyA: 'kl', ArrowLeft: 'kl', KeyD: 'kr', ArrowRight: 'kr', KeyQ: 'kq', KeyE: 'ke' };
	const EDIT = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
	$effect(() => {
		if (!active) return;
		const inp = input!;
		const skip = (t: EventTarget | null) => {
			const el = t as Element | null;
			return !!el?.closest?.(keysOff ? `${EDIT}, ${keysOff}` : EDIT);
		};
		const kd = (e: KeyboardEvent) => {
			if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
			if (e.key === 'Shift') { inp.krun = true; inp.kick(); return; }
			const k = KEYS[e.code];
			if (!k || skip(e.target)) return;
			e.preventDefault();
			if (!inp[k]) { inp[k] = true; inp.kick(); }
		};
		const ku = (e: KeyboardEvent) => {
			if (e.key === 'Shift') { inp.krun = false; inp.kick(); return; }
			const k = KEYS[e.code];
			if (k && inp[k]) { inp[k] = false; inp.kick(); }
		};
		const blur = () => release();
		window.addEventListener('keydown', kd, true);
		window.addEventListener('keyup', ku, true);
		window.addEventListener('blur', blur);
		return () => {
			window.removeEventListener('keydown', kd, true);
			window.removeEventListener('keyup', ku, true);
			window.removeEventListener('blur', blur);
		};
	});
</script>

{#if can}
	{#if active}
		<!-- the stick and the camera: under every button of the stage (aria-hidden: the keys and the list are the way in) -->
		<div class="wtouch" style={layout.touch} bind:clientWidth={layerW} bind:clientHeight={layerH} aria-hidden="true" data-walk-touch onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onwheel={wheel} oncontextmenu={(e) => e.preventDefault()}>
			<Joystick active={!!stick} x={stick ? stick.cx : restX} y={stick ? stick.cy : restY} kx={stick?.kx ?? 0} ky={stick?.ky ?? 0} r={R} run={!!stick && Math.hypot(stick.kx, stick.ky) > R * 0.75} />
		</div>
	{/if}
	<div class="wtoggle" role="group" aria-label="Controls" style={layout.toggle} data-walk={on ? 'walk' : 'tap'}>
		<button type="button" aria-pressed={on} title="Walk with the stick, or WASD and the arrows" data-walk-toggle="walk" onclick={() => ontoggle(true)}><span aria-hidden="true">🎮</span> Walk</button>
		<button type="button" aria-pressed={!on} title="Tap a spot to walk there" data-walk-toggle="tap" onclick={() => ontoggle(false)}><span aria-hidden="true">👆</span> Tap</button>
	</div>
	{#if hint && !on}
		<p class="whint" role="status" style={layout.hint} data-walk-hint>
			<span>Try Walk mode: move with a stick, like a game</span>
			<button type="button" class="wx" aria-label="Close the hint" onclick={() => onhint?.()}>✕</button>
		</p>
	{/if}
	{#if on && paused}
		{#if layout.line}<p class="wline" role="status" style={layout.line} data-walk-paused>{paused}</p>{/if}
	{:else if active && action}
		<div class="wact" class:stack={layout.stack} style={layout.act} data-walk-near={action.key}>
			{#if action.more}
				<button type="button" class="wmore" aria-label="More for {action.label}" title="Other options" onclick={() => action?.more?.()}>…</button>
			{/if}
			<button type="button" class="wgo" class:armed={action.armed} disabled={action.disabled} data-walk-act={action.key} onclick={() => action?.run()}>
				<span class="we" aria-hidden="true">{action.emoji}</span>
				<span class="wt"><span class="wl">{action.label}</span>{#if action.sub}<span class="ws">{action.sub}</span>{/if}</span>
			</button>
		</div>
	{/if}
{/if}

<style>
	.wtouch {
		position: absolute;
		z-index: 1;
		touch-action: none;
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
		cursor: grab;
	}
	.wtouch:active { cursor: grabbing; }
	.wtoggle {
		position: absolute;
		z-index: 5;
		display: flex;
		padding: 3px;
		gap: 2px;
		border-radius: 999px;
		background: rgba(15, 23, 42, 0.78);
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
	}
	.wtoggle button {
		min-width: 44px;
		min-height: 44px;
		padding: 0 12px;
		border: 0;
		border-radius: 999px;
		background: transparent;
		color: #e2e8f0;
		font: 700 0.82rem/1 var(--font-body, system-ui);
		cursor: pointer;
		white-space: nowrap;
	}
	.wtoggle button[aria-pressed='true'] { background: #f8fafc; color: #0f172a; }
	.wtoggle button:focus-visible, .wgo:focus-visible, .wmore:focus-visible, .wx:focus-visible { outline: 3px solid #22c55e; outline-offset: 2px; }
	.whint {
		position: absolute;
		z-index: 5;
		max-width: min(250px, calc(100% - 16px));
		margin: 0;
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 4px 4px 4px 12px;
		border-radius: 14px;
		background: #fef3c7;
		color: #78350f;
		font: 700 0.8rem/1.25 var(--font-body, system-ui);
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
	}
	.whint .wx { flex: none; min-width: 44px; min-height: 44px; border: 0; background: transparent; color: inherit; font-size: 0.95rem; cursor: pointer; }
	.wline {
		position: absolute;
		z-index: 5;
		margin: 0;
		padding: 8px 14px;
		border-radius: 999px;
		background: rgba(15, 23, 42, 0.9);
		color: #fef3c7;
		font: 700 0.85rem/1.2 var(--font-body, system-ui);
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
		pointer-events: none;
		white-space: nowrap;
		max-width: calc(100% - 24px);
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.wact {
		position: absolute;
		z-index: 5;
		display: flex;
		align-items: flex-end;
		gap: 8px;
	}
	.wact.stack { flex-direction: column; align-items: flex-end; }
	.wgo {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 64px;
		min-height: 64px;
		max-width: min(230px, 56vw);
		padding: 8px 16px 8px 12px;
		border: 3px solid rgba(255, 255, 255, 0.95);
		border-radius: 32px;
		background: #137d4b;
		color: #fff;
		font: 800 0.92rem/1.15 var(--font-body, system-ui);
		text-align: left;
		cursor: pointer;
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.4);
	}
	.wgo.armed { background: #c4262c; }
	.wgo:disabled { background: #475569; border-color: rgba(203, 213, 225, 0.7); cursor: default; }
	.wgo:active:not(:disabled) { filter: brightness(0.92); }
	.wgo .we { font-size: 1.6rem; line-height: 1; flex: none; }
	.wgo .wt { display: grid; min-width: 0; }
	.wgo .wl { overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	/* (the price and what it does: two lines before anything is cut) */
	.wgo .ws { font-size: 0.7rem; font-weight: 600; opacity: 0.88; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.wmore {
		flex: none;
		width: 44px;
		height: 44px;
		border: 0;
		border-radius: 50%;
		background: rgba(15, 23, 42, 0.85);
		color: #fff;
		font: 800 1.2rem/1 var(--font-body, system-ui);
		cursor: pointer;
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
	}
</style>
