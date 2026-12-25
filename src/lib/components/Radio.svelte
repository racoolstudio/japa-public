<script lang="ts">
	/**
	 * The radio's panel (owner, 15 Oct), from the 📻 button on the map and in interiors: play or pause, the next track, what
	 * is playing (its title, its artist, its licence and where it came from), the music's volume and the presenter's talk.
	 * Loaded on the first open. The music only ever starts from ▶ here (a tap: the engine plays inside it, as iPhones want);
	 * it plays on across pages, pauses with the tab hidden and holds in prayer halls and churches.
	 */
	import { onMount, tick } from 'svelte';
	import { devicePrefs } from '#lib/client/devicePrefs.svelte.ts';
	import { engine, radioState, setSound, soundLive, soundPrefs } from '#lib/client/sound.svelte.ts';
	import type { Engine } from '#lib/client/audio.ts';
	import { STATION, TRACKS } from '#lib/audio/tracks.ts';

	let { onclose }: { onclose: () => void } = $props();
	let eng = $state.raw<Engine | null>(null);
	let card = $state<HTMLElement | null>(null);
	let talkOn = $state(true);
	const prefs = $derived(devicePrefs.sound);
	const off = $derived(!prefs.on || prefs.music <= 0);
	const t = $derived(radioState.i >= 0 ? TRACKS[radioState.i % TRACKS.length] : null);
	const playing = $derived(radioState.on && !radioState.held);

	/** the panel lives on the body: over the map's overlays and a venue's drawer, whatever stacking its button sits in */
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
	function hook(e: Engine | null) {
		eng = e;
		if (e) talkOn = e.radio.talkOn();
	}
	onMount(() => {
		soundPrefs();
		void engine().then(hook);
		void tick().then(() => card?.focus({ preventScroll: true }));
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation();
				onclose();
			}
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	});
	/** ▶ / ⏸: inside the tap, so the phone lets the music start */
	function playPause() {
		if (!eng) return;
		if (radioState.on) eng.radio.pause();
		else eng.radio.play();
	}
	function turnOn() {
		setSound({ on: true, music: prefs.music > 0 ? prefs.music : 0.7 });
		void engine().then(hook);
	}
	function setVol(e: Event) {
		setSound({ music: Number((e.currentTarget as HTMLInputElement).value) / 100 });
	}
	function flipTalk() {
		talkOn = !talkOn;
		eng?.radio.setTalk(talkOn);
	}
</script>

<div class="radio" role="dialog" aria-label="Radio" tabindex="-1" use:portal bind:this={card} data-radio-panel data-playing={playing ? '1' : '0'}>
	<div class="head">
		<b class="st"><span aria-hidden="true">📻</span> {STATION}</b>
		<button type="button" class="x" aria-label="Close the radio" onclick={onclose}>✕</button>
	</div>
	{#if off || !soundLive()}
		<p class="small">Sound is off on this device.</p>
		<button type="button" class="btn sm primary" data-radio-on onclick={turnOn}>Turn sound on</button>
	{:else}
		<div class="now" aria-live="polite">
			{#if t}
				<p class="title" data-radio-title>{t.title}</p>
				<p class="tiny muted">{t.artist} · <a href={t.licenceUrl} target="_blank" rel="noopener noreferrer">{t.licence}</a> · <a href={t.url} target="_blank" rel="noopener noreferrer">source</a></p>
			{:else}
				<p class="small muted">Press play. Free music, every track listed in the credits.</p>
			{/if}
			{#if radioState.held === 'hall'}<p class="tiny hold" data-radio-held>Paused here: no music in a prayer hall or a church. It plays on when you leave.</p>{/if}
			{#if radioState.talk && playing}<p class="tiny talk" data-radio-talk><span aria-hidden="true">🎙️</span> “{radioState.talk}”</p>{/if}
		</div>
		<div class="ctl">
			<button type="button" class="btn primary play" disabled={!eng} aria-pressed={radioState.on} data-radio-play={radioState.on ? 'pause' : 'play'} data-sound="off" onclick={playPause}>{radioState.on ? '⏸ Pause' : '▶ Play'}</button>
			<button type="button" class="btn next" disabled={!eng} data-radio-next onclick={() => eng?.radio.next()}>⏭ Next</button>
		</div>
		<label class="vol tiny"><span>Volume</span><input type="range" min="0" max="100" step="5" value={Math.round(prefs.music * 100)} oninput={setVol} aria-label="Radio volume" data-radio-vol /></label>
		<button type="button" class="sw" role="switch" aria-checked={talkOn} onclick={flipTalk} data-radio-talksw>
			<span class="tiny">🎙️ Presenter between tracks</span><span class="track" aria-hidden="true"><i></i></span>
		</button>
	{/if}
	<a class="tiny credits" href="/credits">All sounds and music: credits ›</a>
</div>

<style>
	.radio { position: fixed; z-index: 60; pointer-events: auto; left: 12px; right: 12px; bottom: calc(var(--nav-h, 53px) + 10px); max-width: 420px; margin: 0 auto; display: grid; gap: 10px; padding: 12px 14px 14px; background: var(--card); color: var(--fg); border-radius: 18px; box-shadow: 0 14px 40px rgba(16, 24, 40, 0.32); outline: none; text-align: left; }
	@media (min-width: 900px) { .radio { left: auto; right: 16px; bottom: auto; top: calc(var(--hud-h, 56px) + 64px); width: 340px; } }
	.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.st { font: 700 1rem/1.2 var(--font-display, system-ui); }
	.x { appearance: none; border: 0; background: none; min-width: 44px; min-height: 44px; margin: -8px -8px -8px 0; font: inherit; color: var(--muted); cursor: pointer; }
	.now { display: grid; gap: 2px; min-height: 40px; }
	.now p { margin: 0; }
	.title { font-weight: 700; overflow-wrap: anywhere; }
	.hold { color: var(--money); }
	.talk { color: var(--muted); font-style: italic; }
	.ctl { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.ctl .btn { min-height: 44px; }
	.vol { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 10px; }
	.vol input { width: 100%; min-height: 44px; margin: 0; accent-color: var(--accent); }
	.sw { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 44px; padding: 0 2px; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; text-align: left; }
	.track { position: relative; flex: none; width: 36px; height: 22px; border-radius: 999px; background: #64748b; }
	.track i { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: left 0.15s; }
	.sw[aria-checked='true'] .track { background: var(--accent); }
	.sw[aria-checked='true'] .track i { left: 16px; }
	.sw:focus-visible, .x:focus-visible { outline: 3px solid var(--lagoon); outline-offset: 2px; }
	.credits { justify-self: start; min-height: 44px; display: inline-flex; align-items: center; color: var(--lagoon); font-weight: 600; }
	@media (prefers-reduced-motion: reduce) { .track i { transition: none; } }
</style>
