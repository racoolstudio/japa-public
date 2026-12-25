<script lang="ts">
	/**
	 * A voice note's waveform (PLACE-CHAT-SPEC §4.5, §4.6, §10): one SVG, two paths of the same 64 bars (played and
	 * unplayed) and a clip rectangle for progress, so 60 bubbles are 60 small SVGs, not thousands of nodes. It is a
	 * slider: tap to seek, drag to scrub, arrows ±5 s, Home, End. With reduced motion progress moves with no easing.
	 */
	let {
		peaks,
		duration,
		current = 0,
		unplayed = false,
		seekable = true,
		label = 'Position',
		onseek,
		height = 44,
		live = false
	}: {
		/** 64 values 0..255 (fewer are drawn as given) */
		peaks: readonly number[];
		/** seconds */
		duration: number;
		/** seconds played */
		current?: number;
		/** theirs, not played yet: a darker waveform (with the dot and bold length, never colour alone) */
		unplayed?: boolean;
		/** false for a WebM whose Duration patch failed: tapping says so instead of seeking */
		seekable?: boolean;
		label?: string;
		/** seconds; absent: a picture, not a slider */
		onseek?: (sec: number) => void;
		height?: number;
		/** the recording bar's level: no slider, no clip */
		live?: boolean;
	} = $props();

	const uid = $props.id();
	const W = 256;
	const n = $derived(Math.max(1, peaks.length));
	const pitch = $derived(W / n);
	const bar = $derived(Math.max(1, pitch * 0.55));
	const d = $derived.by(() => {
		const max = Math.max(48, ...peaks);
		let out = '';
		for (let i = 0; i < peaks.length; i++) {
			const v = Math.max(0, Math.min(255, peaks[i] | 0)) / max;
			const h = Math.max(3, Math.round((3 + v * (height - 7)) * 10) / 10);
			const x = Math.round((i * pitch + (pitch - bar) / 2) * 100) / 100;
			const y = Math.round(((height - h) / 2) * 10) / 10;
			out += `M${x} ${y}h${bar.toFixed(2)}v${h}h-${bar.toFixed(2)}z`;
		}
		return out;
	});
	const frac = $derived(duration > 0 ? Math.max(0, Math.min(1, current / duration)) : 0);
	const secs = (s: number) => Math.max(0, Math.round(s));
	const text = $derived(`${secs(current)} seconds of ${secs(duration)}`);
	let note = $state('');
	let el = $state<HTMLDivElement | null>(null);
	let dragging = false;

	function at(e: PointerEvent): number {
		const r = el!.getBoundingClientRect();
		return Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))) * duration;
	}
	function go(sec: number) {
		if (!onseek) return;
		if (!seekable) {
			note = "Seeking isn't available for this note";
			return;
		}
		// never past the last tenth of a second: a seek to the very end plays nothing and runs on into the next note
		onseek(Math.max(0, Math.min(Math.max(0, duration - 0.1), sec)));
	}
	function down(e: PointerEvent) {
		if (!onseek || e.button > 0) return;
		dragging = true;
		try {
			el?.setPointerCapture(e.pointerId);
		} catch {
			/* fine */
		}
		go(at(e));
	}
	function move(e: PointerEvent) {
		if (dragging && seekable) go(at(e));
	}
	function up() {
		dragging = false;
	}
	function key(e: KeyboardEvent) {
		if (!onseek) return;
		const k = e.key;
		if (k === 'ArrowRight' || k === 'ArrowUp') go(current + 5);
		else if (k === 'ArrowLeft' || k === 'ArrowDown') go(current - 5);
		else if (k === 'Home') go(0);
		else if (k === 'End') go(duration);
		else return;
		e.preventDefault();
	}
</script>

{#if onseek && !live}
	<div
		class="wave"
		bind:this={el}
		role="slider"
		tabindex="0"
		aria-label={label}
		aria-valuemin={0}
		aria-valuemax={secs(duration)}
		aria-valuenow={secs(current)}
		aria-valuetext={seekable ? text : `${text}. Seeking isn't available for this note`}
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		onkeydown={key}
		style:height="{height}px"
		data-vn-wave
	>
		<svg viewBox="0 0 {W} {height}" preserveAspectRatio="none" aria-hidden="true" focusable="false">
			<defs><clipPath id="c{uid}"><rect x="0" y="0" width={W * frac} height={height} /></clipPath></defs>
			<path class="rest" class:unplayed d={d} />
			<path class="done" d={d} clip-path="url(#c{uid})" />
		</svg>
		{#if note}<span class="sr-only" role="status">{note}</span>{/if}
	</div>
{:else}
	<div class="wave pic" class:live style:height="{height}px" aria-hidden="true">
		<svg viewBox="0 0 {W} {height}" preserveAspectRatio="none" focusable="false">
			<path class="rest" class:unplayed class:livebar={live} d={d} />
		</svg>
	</div>
{/if}

<style>
	.wave { --vn-played: #128c4b; --vn-rest: #667781; --vn-unplayed: #3b4a54; position: relative; flex: 1; min-width: 0; touch-action: none; cursor: pointer; border-radius: 6px; display: block; }
	:global(:root[data-theme='dark']) .wave { --vn-played: #21c063; --vn-rest: #8696a0; --vn-unplayed: #d1d7db; }
	.wave.pic { cursor: default; }
	.wave:focus-visible { outline: 3px solid #2f7de1; outline-offset: 2px; }
	svg { display: block; width: 100%; height: 100%; overflow: visible; }
	.rest { fill: var(--vn-rest); }
	.rest.unplayed { fill: var(--vn-unplayed); }
	.rest.livebar { fill: var(--bad, #c4262c); }
	.done { fill: var(--vn-played); }
</style>
