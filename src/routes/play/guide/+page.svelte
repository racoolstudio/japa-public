<script lang="ts">
	import { GUIDE_SECTIONS } from '#lib/game/guide.ts';
</script>

<svelte:head><title>How to play · Japa</title></svelte:head>

<div class="stack guide" style="gap: 12px" data-guide>
	<div class="card accent stack" style="gap: 6px">
		<h1 class="h">📖 How to play</h1>
		<p class="small">You were born in Nigeria with ₦0 dreams and rent due on Saturday. Work, eat, save, stay out of trouble, and japa. Everything here takes a minute to read.</p>
		<div class="row wrap-row" style="gap: 8px">
			<a class="btn primary" href="/play?tour=1" data-guide-tour>👋 Show me around</a>
			<a class="btn" href="/play" data-guide-map>🏙️ Back to the map</a>
		</div>
	</div>

	<nav class="chips row wrap-row" aria-label="Sections" style="gap: 6px">
		{#each GUIDE_SECTIONS as s (s.id)}<a class="chip" href="#{s.id}">{s.icon} {s.title}</a>{/each}
	</nav>

	{#each GUIDE_SECTIONS as s (s.id)}
		<section class="card stack sec" id={s.id} aria-labelledby="g-{s.id}" data-guide-section={s.id} style="gap: 8px">
			<div class="pic" aria-hidden="true">{s.pic}</div>
			<h2 id="g-{s.id}">{s.icon} {s.title}</h2>
			{#if s.id === 'bars'}
				<div class="bars" aria-hidden="true">
					<span>⚡</span><div class="bar good"><i style="width: 80%"></i></div>
					<span>🍲</span><div class="bar good"><i style="width: 55%"></i></div>
					<span>✨</span><div class="bar info"><i style="width: 65%"></i></div>
					<span>🧼</span><div class="bar bad"><i style="width: 20%"></i></div>
				</div>
			{/if}
			{#each s.lines as l (l)}<p class="small">{l}</p>{/each}
		</section>
	{/each}

	<div class="card stack" style="gap: 8px">
		<p class="small">Still lost? The tour points at the real buttons, one step at a time, and you can stop it any time.</p>
		<div class="row wrap-row" style="gap: 8px">
			<a class="btn primary" href="/play?tour=1">👋 Show me around</a>
			<a class="btn" href="/play/me#trips">⚙️ Settings in Me</a>
		</div>
	</div>
</div>

<style>
	.h { font-size: 1.35rem; margin: 0; }
	.guide { padding-bottom: 12px; min-width: 0; }
	.chips { overflow-wrap: anywhere; }
	.chips .chip { text-decoration: none; color: var(--fg); min-height: 32px; display: inline-flex; align-items: center; }
	.sec { scroll-margin-top: calc(var(--hud-h, 56px) + 8px); }
	.pic { font-size: 1.6rem; line-height: 1.2; letter-spacing: 0.1em; padding: 8px 10px; border-radius: 12px; background: var(--bg-2); text-align: center; overflow-wrap: anywhere; }
	.bars { display: grid; grid-template-columns: 1.6rem 1fr; align-items: center; gap: 6px 8px; }
	.sec p { margin: 0; }
</style>
