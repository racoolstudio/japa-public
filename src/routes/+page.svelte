<script lang="ts">
	import Portrait from '#lib/components/Portrait.svelte';
	import type { PageProps } from './$types';
	import CityScene from '#lib/components/CityScene.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { PLACES } from '#lib/game/places.ts';
	import { shownCount, TRUST_PROMISE } from '#lib/game/config.ts';
	let { data }: PageProps = $props();
	const n = (x: number) => Math.round(x).toLocaleString();
	const go = () => goto(data.user ? '/play' : '/signup');
	// the landing map is the backdrop, not the menu: only a few landmarks get a label
	const SHOW = ['ojuelegba', 'airport', 'balogun', 'ekoHotel', 'marina'];
	const quiet = PLACES.lagos.map((p) => p.id).filter((id) => !SHOW.includes(id));
	const flag = (d: string) => (d === 'uk' ? '🇬🇧' : d === 'ca' ? '🇨🇦' : '🇺🇸');
	// Wave 0.4 (owner question 6): a count shows only at 50 or more; a small world is never "0 online" and never inflated
	const lives = $derived(shownCount(data.week.lives));
	const letters = $derived(shownCount(data.week.letters));
	const abroad = $derived(shownCount(data.stats.abroad));
	const homes = $derived(shownCount(data.homes));
	const owned = $derived(shownCount(data.owned));
	const reelShown = $derived(data.reel.slice(0, 3));
	const reelRest = $derived(data.reel.length - reelShown.length);
	const ogTitle = 'Japa: the emigration sim';
	const ogText = 'Hustle in Lagos, Abuja or PH. Pass the test, beat the embassy, land in London, Toronto or Houston. Then survive that too.';
	const ld = JSON.stringify({
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'WebSite',
				name: 'Japa',
				url: `${page.url.origin}/`,
				description: ogText
			},
			{
				'@type': 'VideoGame',
				name: 'Japa',
				url: `${page.url.origin}/`,
				description: ogText,
				genre: 'Life simulation',
				playMode: 'SinglePlayer',
				applicationCategory: 'Game',
				operatingSystem: 'Web',
				offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
			},
			{
				'@type': 'ItemList',
				name: 'Find your way around Japa',
				itemListElement: [
					{ '@type': 'ListItem', position: 1, name: 'How to play', url: `${page.url.origin}/how-to-play` },
					{ '@type': 'ListItem', position: 2, name: "What's your Japa score?", url: `${page.url.origin}/score` },
					{ '@type': 'ListItem', position: 3, name: 'Start a life', url: `${page.url.origin}/signup` },
					{ '@type': 'ListItem', position: 4, name: 'Log in', url: `${page.url.origin}/login` },
					{ '@type': 'ListItem', position: 5, name: 'The economy', url: `${page.url.origin}/economy` }
				]
			}
		]
	}).replace(/</g, '\\u003c');
</script>

<svelte:head>
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Japa" />
	<meta property="og:title" content={ogTitle} />
	<meta property="og:description" content={ogText} />
	<meta property="og:url" content="{page.url.origin}/" />
	<meta property="og:image" content="{page.url.origin}/og-japa.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="Japa, the emigration sim: hustle in Lagos, beat the embassy, survive abroad. A game." />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={ogTitle} />
	<meta name="twitter:description" content={ogText} />
	<meta name="twitter:image" content="{page.url.origin}/og-japa.png" />
	{@html `<script type="application/ld+json">${ld}</script>`}
</svelte:head>

<div class="landing">
	<!-- the card and the header come first in the DOM, so Tab reaches "Sign up" before the map's labels -->
	<div class="land-top">
		<div class="land-pill">
			<a class="brand" href="/">✈️ <b>Japa</b></a>
			<span class="spacer" aria-hidden="true"></span>
			{#if data.user}
				<a class="btn sm primary" href="/play">Continue</a>
			{:else}
				<a class="btn sm primary" href="/signup">Sign up</a>
				<a class="btn sm" href="/login">Log in</a>
			{/if}
		</div>
		<nav class="row wrap-row" aria-label="Find your way" style="justify-content: center; gap: 6px">
			<!-- the quiz is the light way in: no WebGL, no signup, five taps -->
			<a class="chip score-chip" href="/score" data-sveltekit-preload-data="tap">🎯 What's your Japa score?</a>
			<a class="chip" href="/how-to-play" style="background: #fff">📖 How to play</a>
			{#if data.governor}<a class="chip" href="/play/gov" style="background: #fff">🏛️ Gov @{data.governor.handle}</a>{/if}
			{#if lives !== null}<span class="chip" style="background: #fff" data-landing-lives>✨ {n(lives)} lives started this week</span>{/if}
			{#if letters !== null}<span class="chip" style="background: #fff" data-landing-letters>✉️ {n(letters)} embassy letters this week</span>{/if}
			{#if abroad !== null}<span class="chip" style="background: #fff">🌍 {n(abroad)} have japa'd</span>{/if}
			{#if homes !== null}<a class="chip" href="/economy#houses" style="background: #fff" data-landing-homes>🏠 {n(homes)} homes{owned !== null ? ` · ${n(owned)} owned` : ''}</a>{/if}
			<a class="chip" href="/economy" style="background: #fff">📊 Economy</a>
			<a class="chip" href="/sponsors" style="background: #fff">🤝 Sponsors</a>
		</nav>
		{#if data.policy}<div class="law" style="margin: 0 auto; max-width: 420px">{data.policy.banner}</div>{/if}
	</div>

	<div class="land-bottom">
		<div class="land-card">
			{#if data.faces.length}
				<div class="faces">
					{#each data.faces as f, i (f.handle)}<span style="margin-left: {i ? -10 : 0}px"><Portrait look={f.look} size={36} handle={f.handle} /></span>{/each}
					<span class="tiny muted">{data.stats.players >= 100 ? `${n(data.stats.players)} lives and counting` : 'Real players, real looks.'}</span>
				</div>
			{/if}
			<h1>Hustle. Japa. <span class="accent">Survive it.</span></h1>
			<p class="pitch">The emigration sim. Grind in Lagos, Abuja or PH, pass the test, beat the embassy, land in London, Toronto or Houston.</p>
			<ul class="tiles">
				<li><span aria-hidden="true">💼</span><b>Hustle</b><span>Shifts, side gigs, owambe</span></li>
				<li><span aria-hidden="true">🛂</span><b>Apply</b><span>IELTS, visa, embassy day</span></li>
				<li><span aria-hidden="true">❄️</span><b>Land</b><span>Winter, rent, black tax</span></li>
			</ul>
			{#if reelShown.length}
				<p class="tiny reel">✈️ <b>Japa'd this week:</b> {#each reelShown as r, i (r.handle)}{i ? ' · ' : ''}{flag(r.dest)} @{r.handle}{/each}{#if reelRest > 0}<span class="muted">{shownCount(reelRest) !== null ? ` and ${reelRest} more` : ' and others'}</span>{/if}</p>
			{/if}
			<div class="row">
				{#if data.user}
					<a class="btn primary grow" href="/play">Continue your life</a>
				{:else}
					<a class="btn primary grow" href="/signup">Sign up free</a>
					<a class="btn" href="/login">Log in</a>
				{/if}
			</div>
			<!-- Wave 0.6 (ROADMAP Addendum): the trust promise, word for word, on the landing page, the signup screen and /economy -->
			<ul class="promise" data-trust-promise aria-label="The Japa promise">
				{#each TRUST_PROMISE as line (line)}<li>✓ {line}</li>{/each}
			</ul>
			<p class="tiny muted" style="margin-top: 8px">£1 = ₦{n(data.fx.GBP)} today, weaker tomorrow. Next embassy day: {new Date(data.nextDrop).toLocaleString('en-GB', { weekday: 'long', hour: 'numeric', hour12: true, timeZone: 'Africa/Lagos' })}, Lagos time. Nothing here has real-world value. <a href="/advertise">Advertise</a></p>
			<p class="tiny muted" style="margin-top: 4px" data-landing-footer><a href="/how-to-play">How to play</a> · <a href="/score">Japa score</a> · <a href="/economy">Economy</a> · <a href="/terms">Terms</a> · <a href="/privacy">Privacy</a> · <a href="/safety">Safety</a> · <a href="mailto:support@japa.example">support@japa.example</a></p>
		</div>
	</div>

	<CityScene city="lagos" ads={data.billboards} plots={data.plots} hidden={quiet} onselect={go} />
</div>

<style>
	.landing { position: relative; height: 100dvh; overflow: hidden; background: #9fd083; }
	.landing :global(.scene) { position: absolute; inset: 0; }
	.land-top { position: absolute; z-index: 2; top: 0; left: 0; right: 0; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; pointer-events: none; }
	.land-top > * { pointer-events: auto; }
	.land-pill { margin: 0 auto; max-width: 560px; width: 100%; background: rgba(255,255,255,0.96); border-radius: 999px; box-shadow: 0 10px 30px rgba(16,24,40,0.18); padding: 6px 8px 6px 14px; display: flex; align-items: center; gap: 10px; }
	.land-pill .brand { text-decoration: none; font-family: var(--font-display); font-size: 1.1rem; }
	/* the spacer pushes the buttons to the pill's right end (":first-of-type" matched the brand link, so on a desktop
	   the buttons sat in the middle and half the pill was empty); it held the online count before Wave 0.4 */
	.land-pill .spacer { flex: 1 1 auto; }
	.promise { list-style: none; margin: 10px 0 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 10px; font-size: 0.7rem; line-height: 1.3; color: var(--muted); }
	.promise li { min-width: 0; }
	/* links in the chips read as chips, not as underlined text on a pill */
	.land-top a.chip { text-decoration: none; color: var(--fg); }
	.land-top a.chip.score-chip { color: #fff; }
	.land-bottom { position: absolute; z-index: 2; left: 0; right: 0; bottom: 0; padding: 12px; pointer-events: none; }
	.land-card { pointer-events: auto; margin: 0 auto; max-width: 560px; max-height: calc(100dvh - 132px); overflow-y: auto; overscroll-behavior: contain; background: rgba(255,255,255,0.97); border-radius: 20px; box-shadow: 0 16px 40px rgba(16,24,40,0.25); padding: 14px 16px calc(14px + env(safe-area-inset-bottom)); }
	.faces { display: flex; align-items: center; margin-bottom: 8px; }
	.faces .tiny { margin-left: 10px; }
	.land-card h1 { font-size: clamp(1.75rem, 7.4vw, 2.6rem); line-height: 1.05; margin-bottom: 6px; }
	.land-card h1 .accent { color: var(--accent); }
	.pitch { font-size: 0.95rem; margin-bottom: 10px; }
	.tiles { list-style: none; margin: 0 0 10px; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
	.tiles li { background: var(--bg-2); border: 1px solid var(--line); border-radius: 12px; padding: 8px; display: flex; flex-direction: column; gap: 1px; font-size: 0.72rem; color: var(--muted); line-height: 1.25; }
	.tiles li > span:first-child { font-size: 1.1rem; }
	.tiles b { color: var(--fg); font-size: 0.85rem; }
	.reel { margin-bottom: 10px; }
	.score-chip { background: #1d2433; color: #fff; border-color: transparent; text-decoration: none; padding: 5px 11px; font-size: 0.78rem; box-shadow: 0 6px 16px rgba(29, 36, 51, 0.3); }
	@media (max-height: 700px) { .tiles { display: none; } }
</style>
