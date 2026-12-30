<script lang="ts">
	/**
	 * The Me page's 🔊 Sound card (owner, 15 Oct): this device's sound on or off, and the music (the radio), effects and
	 * ambience volumes. Kept on the device (devicePrefs.svelte.ts); applied at once (sound.svelte.ts setSound). Off means
	 * nothing at all: no sound, no download, no audio work.
	 */
	import { onMount } from 'svelte';
	import { devicePrefs, loadDevicePrefs, type SoundPrefs } from '#lib/client/devicePrefs.svelte.ts';
	import { setSound, sfx } from '#lib/client/sound.svelte.ts';

	onMount(loadDevicePrefs);
	const s = $derived(devicePrefs.sound);
	const ROWS: { key: 'music' | 'fx' | 'amb'; label: string; sub: string }[] = [
		{ key: 'fx', label: 'Effects', sub: 'Taps, money, doors, footsteps, engines' },
		{ key: 'amb', label: 'Ambience', sub: 'Markets, streets, offices, rain' },
		{ key: 'music', label: 'Music', sub: 'The 📻 radio, only when you start it' }
	];
	function vol(key: keyof Omit<SoundPrefs, 'on'>, e: Event) {
		setSound({ [key]: Number((e.currentTarget as HTMLInputElement).value) / 100 } as Partial<SoundPrefs>);
	}
</script>

<section class="card stack snd" style="gap: 8px" aria-labelledby="snd-h" data-me-sound>
	<h3 id="snd-h">🔊 Sound</h3>
	<button type="button" class="sw" role="switch" aria-label="Sound" aria-describedby="snd-d" aria-checked={s.on} onclick={() => setSound({ on: !s.on })} data-sound-master>
		<span class="swt"><b>Sound</b><span class="tiny muted" id="snd-d">Off: no sounds and nothing downloaded for them. This device only.</span></span>
		<span class="track" aria-hidden="true"><i></i></span><span class="st" aria-hidden="true">{s.on ? 'On' : 'Off'}</span>
	</button>
	{#each ROWS as r (r.key)}
		<label class="row-vol" class:dim={!s.on}>
			<span class="swt"><b class="small">{r.label}</b><span class="tiny muted">{r.sub}</span></span>
			<input type="range" min="0" max="100" step="5" value={Math.round(s[r.key] * 100)} disabled={!s.on} oninput={(e) => vol(r.key, e)} onchange={() => r.key === 'fx' && sfx('notify')} aria-label="{r.label} volume" data-sound-vol={r.key} />
			<span class="pct tiny" aria-hidden="true">{Math.round(s[r.key] * 100)} %</span>
		</label>
	{/each}
	<p class="tiny muted">Every sound and track is free to use (CC0 or public domain). <a href="/credits">Sound credits ›</a></p>
</section>

<style>
	.snd .sw { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 56px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg-2); color: var(--fg); font: inherit; text-align: left; cursor: pointer; }
	.snd .swt { flex: 1; min-width: 0; display: grid; gap: 2px; }
	.snd .track { position: relative; flex: none; width: 36px; height: 22px; border-radius: 999px; background: #64748b; }
	.snd .track i { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: left 0.15s; }
	.snd .sw[aria-checked='true'] .track { background: var(--accent); }
	.snd .sw[aria-checked='true'] .track i { left: 16px; }
	.snd .st { flex: none; min-width: 26px; font-weight: 700; font-size: 0.85rem; }
	.snd .sw:focus-visible { outline: 3px solid var(--lagoon); outline-offset: 2px; }
	.row-vol { display: grid; grid-template-columns: minmax(0, 1fr) minmax(110px, 42%) 40px; align-items: center; gap: 10px; min-height: 48px; padding: 0 2px; }
	.row-vol.dim { opacity: 0.55; }
	.row-vol input { width: 100%; min-height: 44px; margin: 0; accent-color: var(--accent); }
	.pct { text-align: right; font-variant-numeric: tabular-nums; color: var(--muted); }
	@media (prefers-reduced-motion: reduce) { .snd .track i { transition: none; } }
</style>
