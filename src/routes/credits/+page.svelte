<script lang="ts">
	/**
	 * Sound credits (owner, 15 Oct): every sound and track in the game, where it came from, who made it and its licence.
	 * The data is src/lib/audio/credits.ts, generated from .qa/audio/LICENCES.md's sources (credits.json) and the audio
	 * manifest. Public: linked from /privacy, the Me page and the radio.
	 */
	import { CREDIT_SOUNDS, CREDIT_SOURCES, CREDITS_CHECKED, type CreditSound } from '#lib/audio/credits.ts';
	import { TRACKS } from '#lib/audio/tracks.ts';
	// the radio plays on across pages: while it does, its button is here too (pause it without going back)
	import { radioState } from '#lib/client/sound.svelte.ts';
	import RadioButton from '#lib/components/RadioButton.svelte';

	const byKey = new Map(CREDIT_SOURCES.map((s) => [s.key, s]));
	const effects = CREDIT_SOUNDS.filter((s) => s.kind === 'sfx');
	const beds = CREDIT_SOUNDS.filter((s) => s.kind === 'amb');
	const music = TRACKS.map((t) => ({ t, row: CREDIT_SOUNDS.find((s) => s.id === t.id) ?? null }));
	const fromOf = (s: CreditSound) => s.sources.map((k) => byKey.get(k)).filter((x) => !!x);
	const date = new Date(`${CREDITS_CHECKED}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
</script>

<svelte:head><title>Sound credits · Japa</title></svelte:head>

<div class="wrap page stack" style="max-width: 720px; padding-top: 24px; padding-bottom: 80px" data-credits>
	<div class="top">
		<a href="/" class="muted small back">← Japa</a>
		{#if radioState.on}<RadioButton tone="light" />{/if}
	</div>
	<h1>Sound credits</h1>
	<p class="muted small">Every sound and every track in Japa is free to use: <b>CC0 1.0</b> (the author gave up their rights) or <b>public domain</b>. None of it needs a credit. Here they all are anyway, with where each came from. Licences checked {date}. Some sounds are edits or layers of these recordings (cut, filtered, pitched, mixed); none of them is ours.</p>

	<section class="card stack" id="music" aria-labelledby="music-h">
		<h2 id="music-h"><span aria-hidden="true">📻</span> Music on the radio</h2>
		<ul class="rows">
			{#each music as m (m.t.id)}
				<li data-credit={m.t.id}>
					<b>{m.t.title}</b> <span class="muted">· {m.t.artist}</span><br />
					<span class="tiny"><a href={m.t.licenceUrl} target="_blank" rel="noopener noreferrer">{m.t.licence}</a> · <a href={m.t.url} target="_blank" rel="noopener noreferrer">source</a></span>
				</li>
			{/each}
		</ul>
	</section>

	{#snippet table(title: string, id: string, list: readonly CreditSound[])}
		<section class="card stack" {id} aria-labelledby="{id}-h">
			<h2 id="{id}-h">{title}</h2>
			<ul class="rows">
				{#each list as s (s.id)}
					<li data-credit={s.id}>
						<b>{s.label}</b>{#if s.takes > 1}<span class="muted"> · {s.takes} takes</span>{/if}<br />
						<span class="tiny">
							{#each fromOf(s) as src, i (src.key)}{#if i > 0}; {/if}<a href={src.url} target="_blank" rel="noopener noreferrer">{src.title}</a> by {src.author} (<a href={src.licenceUrl} target="_blank" rel="noopener noreferrer">{src.licence.replace(/ \(.*\)$/, '')}</a>){/each}
						</span>
					</li>
				{/each}
			</ul>
		</section>
	{/snippet}
	{@render table('Sound effects', 'effects', effects)}
	{@render table('Ambience', 'ambience', beds)}

	<section class="card stack" id="sources" aria-labelledby="sources-h">
		<h2 id="sources-h">Where they came from</h2>
		<ul class="rows">
			{#each CREDIT_SOURCES as s (s.key)}
				<li data-source={s.key}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> <span class="muted">by {s.author}</span><br /><span class="tiny">{s.licence}</span></li>
			{/each}
		</ul>
		<p class="tiny muted">"Public domain" means the file's page on Wikimedia Commons marks it so. Kenney.nl and OpenGameArt.org items are CC0 1.0.</p>
	</section>

	<p class="tiny muted"><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/play/me">Your sound settings (Me)</a></p>
</div>

<style>
	.top { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; }
	.back { min-width: var(--tap); }
	h2 { font-size: 1.1rem; margin: 0; }
	.rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
	.rows li { line-height: 1.4; overflow-wrap: anywhere; }
	.rows a { color: var(--lagoon); }
</style>
