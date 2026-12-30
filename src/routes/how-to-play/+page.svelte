<script lang="ts">
	import { GUIDE_SECTIONS } from '#lib/game/guide.ts';

	const steps = GUIDE_SECTIONS.map((s, i) => ({
		'@type': 'HowToStep',
		position: i + 1,
		name: s.title,
		text: s.lines.join(' ')
	}));
	const ld = JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'HowTo',
		name: 'How to play Japa',
		description: 'How the emigration sim works, from the four bars to the visa path.',
		step: steps
	}).replace(/</g, '\\u003c');
</script>

<svelte:head>
	{@html `<script type="application/ld+json">${ld}</script>`}
</svelte:head>

<div class="wrap page stack guide" style="padding-top: 20px; gap: 12px">
	<header class="top">
		<a class="brand" href="/">✈️ <b>Japa</b></a>
		<nav class="links" aria-label="Find your way">
			<a href="/score">Japa score</a>
			<a href="/signup">Sign up</a>
			<a href="/login">Log in</a>
		</nav>
	</header>

	<div class="card accent stack" style="gap: 6px">
		<h1 class="h">How to play Japa</h1>
		<p class="small">You are born in Nigeria with rent due on Saturday. Work, eat, save, stay out of trouble, and try to japa. This page is the whole idea. The game itself starts when you sign up.</p>
		<div class="row wrap-row" style="gap: 8px">
			<a class="btn primary" href="/signup">Sign up free</a>
			<a class="btn" href="/score">What's your Japa score?</a>
		</div>
	</div>

	<nav class="chips row wrap-row" aria-label="Sections" style="gap: 6px">
		{#each GUIDE_SECTIONS as s (s.id)}<a class="chip" href="#{s.id}">{s.icon} {s.title}</a>{/each}
	</nav>

	{#each GUIDE_SECTIONS as s (s.id)}
		<section class="card stack sec" id={s.id} aria-labelledby="g-{s.id}" style="gap: 8px">
			<div class="pic" aria-hidden="true">{s.pic}</div>
			<h2 id="g-{s.id}">{s.icon} {s.title}</h2>
			{#each s.lines as l (l)}<p class="small">{l}</p>{/each}
		</section>
	{/each}

	<div class="card stack" style="gap: 8px">
		<p class="small">Ready? Sign up and the map walks you through the first day. You can skip that tour any time.</p>
		<div class="row wrap-row" style="gap: 8px">
			<a class="btn primary" href="/signup">Start a life</a>
			<a class="btn" href="/">Back to Japa</a>
		</div>
		<p class="tiny muted"><a href="/">Home</a> · <a href="/score">Japa score</a> · <a href="/economy">Economy</a> · <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · <a href="/safety">Safety</a></p>
	</div>
</div>

<style>
	.h { font-size: 1.5rem; margin: 0; }
	.guide { padding-bottom: 24px; min-width: 0; max-width: 640px; }
	.top { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
	.brand { text-decoration: none; font-family: var(--font-display); font-size: 1.15rem; color: var(--fg); }
	.links { display: flex; gap: 12px; margin-left: auto; flex-wrap: wrap; }
	.links a { font-weight: 700; font-size: 0.9rem; }
	.chips { overflow-wrap: anywhere; }
	.chips .chip { text-decoration: none; color: var(--fg); min-height: 44px; display: inline-flex; align-items: center; }
	.sec { scroll-margin-top: 12px; }
	.pic { font-size: 1.6rem; line-height: 1.2; letter-spacing: 0.1em; padding: 8px 10px; border-radius: 12px; background: var(--bg-2); text-align: center; overflow-wrap: anywhere; }
	.sec p { margin: 0; }
	.sec h2 { margin: 0; font-size: 1.15rem; }
</style>
