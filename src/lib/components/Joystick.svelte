<script lang="ts">
	/**
	 * WALK MODE's stick (owner, 14 Oct): the base appears where the left thumb touches, the knob follows it to the edge;
	 * past 70 % of the way it runs (the ring lights). At rest a faint ring shows where it lives. Drawing only: WalkHud owns
	 * the pointers. aria-hidden: the keys (WASD, the arrows) and the All actions list are the accessible way.
	 */
	let { active = false, x = 0, y = 0, kx = 0, ky = 0, r = 56, run = false }: { active?: boolean; x?: number; y?: number; kx?: number; ky?: number; r?: number; run?: boolean } = $props();
</script>

<div class="stick" class:active class:run style="--r: {r}px; transform: translate({Math.round(x)}px, {Math.round(y)}px)" aria-hidden="true" data-stick={active ? (run ? 'run' : 'walk') : 'rest'}>
	<div class="base"></div>
	<div class="knob" style="transform: translate({Math.round(kx)}px, {Math.round(ky)}px)"></div>
</div>

<style>
	.stick {
		position: absolute;
		left: 0;
		top: 0;
		width: 0;
		height: 0;
		pointer-events: none;
		z-index: 2;
	}
	.base {
		position: absolute;
		left: calc(var(--r) * -1);
		top: calc(var(--r) * -1);
		width: calc(var(--r) * 2);
		height: calc(var(--r) * 2);
		border-radius: 50%;
		border: 2px solid rgba(255, 255, 255, 0.55);
		background: radial-gradient(circle, rgba(15, 23, 42, 0.18), rgba(15, 23, 42, 0.42));
		box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
		opacity: 0.45;
		transition: opacity 0.15s, border-color 0.15s;
	}
	.knob {
		position: absolute;
		left: -26px;
		top: -26px;
		width: 52px;
		height: 52px;
		border-radius: 50%;
		background: rgba(248, 250, 252, 0.9);
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
		opacity: 0.5;
	}
	.active .base { opacity: 1; }
	.active .knob { opacity: 1; }
	.run .base { border-color: #fbbf24; box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.35), 0 2px 10px rgba(0, 0, 0, 0.25); }
	@media (prefers-reduced-motion: reduce) {
		.base { transition: none; }
	}
</style>
