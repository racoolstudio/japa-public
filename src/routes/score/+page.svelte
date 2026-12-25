<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import type { PageProps } from './$types';
	import { questions, ORDER, COUNTRIES, NOTHING_SIR, NOTHING_SUB, MAX_TIES, jpi, route, chips, band, parseVs, caption, isCountry, cleanAnswers, refOk, DISCLAIMER, type Answers, type Country, type QKey, type Tie } from '#lib/score/jpi.ts';
	import type { ScoreData } from '#lib/share/share.ts';

	let { data }: PageProps = $props();

	// No imports from the game engine or Three.js here: this page is the cold-traffic entry on budget phones.
	const CC = Object.keys(COUNTRIES) as Country[];
	const DOTS = ORDER.length;
	let country = $state<Country>('ng');
	let ans = $state<Partial<Answers>>({});
	let pick = $state<Tie[]>([]);
	let vs = $state<number | null>(null);
	let name = $state('');
	let toast = $state('');
	let busy = $state(false);
	let format = $state<'story' | 'post'>('story');
	let ref = '';
	let restored = false;
	/** set once the page is hydrated: a tap before that lands on server HTML and does nothing (tests wait for it) */
	let ready = $state(false);

	const qs = $derived(questions(country));
	const firstMissing = $derived.by(() => {
		const i = ORDER.findIndex((q) => ans[q] === undefined);
		return i < 0 ? DOTS : i;
	});
	// the step lives in history (shallow routing), so the phone's back button goes back one question
	const want = $derived(Number((page.state as { step?: number }).step ?? 0) || 0);
	const step = $derived(Math.max(0, Math.min(want, firstMissing)));
	const full = $derived(firstMissing === DOTS ? (ans as Answers) : null);
	const done = $derived(step === DOTS && full !== null);
	const n = $derived(full ? jpi(full) : 0);
	const r = $derived(full ? route(full, country) : null);
	const ch = $derived(full ? chips(full, country) : null);
	const bd = $derived(band(n));
	// `via`, not `r`: the arrival was already counted here, signup only records where the player came from
	const playHref = $derived(r ? `/signup?from=score&dream=${r.dream}&jpi=${n}${ref ? `&via=${ref}` : ''}` : '/signup');

	/** Anonymous counters (BLUEPRINT-GAPS §13): a key only, no cookies, no answers, no IDs. */
	function ping(k: string) {
		try {
			void fetch('/api/metric', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k }), credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer', cache: 'no-store' }).catch(() => {});
		} catch {
			// offline or blocked: the quiz does not care
		}
	}
	const store = {
		get: (k: string) => {
			try {
				return localStorage.getItem(k) ?? '';
			} catch {
				return '';
			}
		},
		set: (k: string, v: string) => {
			try {
				localStorage.setItem(k, v);
			} catch {
				// private mode: fine
			}
		}
	};

	onMount(() => {
		const q = new URLSearchParams(location.search);
		vs = parseVs(q.get('vs'));
		const r0 = q.get('r') ?? '';
		if (refOk(r0)) {
			ref = r0;
			// one arrival per tab: a reload or Back must not count it again
			let seen = false;
			try {
				seen = sessionStorage.getItem(`japa:score:ref:${r0}`) === '1';
				sessionStorage.setItem(`japa:score:ref:${r0}`, '1');
			} catch {
				// storage blocked: count it, once per page load
			}
			if (!seen) ping(`ref:${r0}`);
		}
		const mq = matchMedia('(min-width: 960px)');
		wide = mq.matches;
		mq.addEventListener('change', (e) => (wide = e.matches));
		const saved = store.get('japa:score:cc');
		if (isCountry(saved)) country = saved;
		else {
			// en-GH, en-KE, en-ZA: start on the right currency
			const region = (navigator.languages ?? [navigator.language]).map((l) => l.split('-')[1]?.toLowerCase()).find((x) => isCountry(x));
			if (isCountry(region)) country = region;
		}
		name = store.get('japa:score:name').slice(0, 16);
		// a reload, or a tab the phone killed while you were in WhatsApp: pick up where you were
		try {
			const run = JSON.parse(sessionStorage.getItem('japa:score:run') ?? 'null') as { cc?: unknown; ans?: unknown } | null;
			if (run) {
				ans = cleanAnswers(run.ans);
				if (isCountry(run.cc)) country = run.cc;
			}
		} catch {
			// nothing saved, or storage blocked
		}
		restored = true;
		ready = true;
	});
	$effect(() => {
		const snapshot = JSON.stringify({ cc: country, ans });
		if (!restored) return;
		try {
			sessionStorage.setItem('japa:score:run', snapshot);
		} catch {
			// private mode: fine
		}
	});

	function setCountry(c: Country) {
		country = c;
		store.set('japa:score:cc', c);
	}

	let started = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	async function go(s: number) {
		await goto(location.pathname + location.search, { shallow: true, state: { step: s }, persistState: true });
		if (window.scrollY > 120) window.scrollTo({ top: 0 });
		// the tapped button is gone: put focus (and the screen reader) on the new question or the result
		await tick();
		document.querySelector<HTMLElement>('#qt, #result-title')?.focus({ preventScroll: true });
	}
	function answer<K extends QKey>(q: K, v: Answers[K]) {
		ans[q] = v;
		if (!started) {
			started = true;
			ping('score:start');
		}
		clearTimeout(timer);
		const next = ORDER.indexOf(q) + 1;
		// a beat so the tap shows as picked before the next card slides in
		timer = setTimeout(() => void go(next), 170);
	}
	function back() {
		clearTimeout(timer);
		if (step === 0) return;
		if (want === step) history.back();
		else void go(step - 1);
	}
	function retake() {
		ans = {};
		pick = [];
		void go(0);
	}

	// Q4 is the only multi-pick: copy the saved ties in whenever that card opens
	$effect(() => {
		if (step === 3) pick = untrack(() => [...(ans.ties ?? [])]);
	});
	function toggleTie(t: Tie) {
		if (pick.includes(t)) pick = pick.filter((x) => x !== t);
		else if (pick.length < MAX_TIES) pick = [...pick, t];
	}

	// one "done" per distinct result, not one per back-and-forward
	const sent = new Set<string>();
	$effect(() => {
		if (!done || !full) return;
		const sig = JSON.stringify([country, full]);
		if (sent.has(sig)) return;
		sent.add(sig);
		ping(`score:done:${country}`);
	});

	// the gauge counts up once per result
	let shown = $state(0);
	$effect(() => {
		if (!done) return;
		const target = n;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
			shown = target;
			return;
		}
		const t0 = performance.now();
		let raf = 0;
		const frame = (t: number) => {
			const k = Math.min(1, (t - t0) / 900);
			shown = Math.round(target * (1 - (1 - k) ** 3));
			if (k < 1) raf = requestAnimationFrame(frame);
		};
		shown = 0;
		raf = requestAnimationFrame(frame);
		return () => cancelAnimationFrame(raf);
	});

	// the gauge is the share card's: a 252° horseshoe open at the bottom, red to green, no needle
	const CX = 110;
	const CY = 100;
	const RAD = 86;
	const A0 = Math.PI * 0.8;
	const SWEEP = Math.PI * 1.4;
	const at = (v: number, rr = RAD) => {
		const a = A0 + (SWEEP * v) / 100;
		return `${(CX + rr * Math.cos(a)).toFixed(2)} ${(CY + rr * Math.sin(a)).toFixed(2)}`;
	};
	const arcTo = (v: number) => `M ${at(0)} A ${RAD} ${RAD} 0 ${(SWEEP * v) / 100 > Math.PI ? 1 : 0} 1 ${at(v)}`;
	const TRACK = arcTo(100);
	const TICKS = Array.from({ length: 11 }, (_, i) => `M ${at(i * 10, RAD - 16)} L ${at(i * 10, RAD - 22)}`).join(' ');

	let toastTimer: ReturnType<typeof setTimeout> | undefined;
	function say(t: string) {
		toast = t;
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => (toast = ''), 3200);
	}

	const cardData = (): ScoreData | null =>
		full && r && ch ? { jpi: n, band: bd.name, route: `${r.flag} ${r.name}`, strengths: ch.strengths.map((c) => `💪 ${c.text}`), wahala: `😬 ${ch.wahala.text}`, name: name.trim().slice(0, 16) || undefined, country, ...(vs !== null ? { vs } : {}) } : null;
	const cardKey = $derived(JSON.stringify([n, r?.key, country, name.trim(), format, vs]));
	// the last card drawn (the desktop preview, or a Share the sheet refused): the next Share reuses it
	let made: { blob: Blob; key: string } | null = null;
	async function makeCard(d: ScoreData, key: string, fmt: 'story' | 'post'): Promise<Blob> {
		if (made?.key === key) return made.blob;
		// the card kit (canvas code) is fetched here, never on page load
		const cards = await import('#lib/share/cards.ts');
		kitLoaded = true;
		const blob = await cards.renderScoreCard(d, fmt, location.host);
		made = { blob, key };
		return blob;
	}
	let blocked = $state(false);
	async function shareScore() {
		const data = cardData();
		if (!data || !r || busy) return;
		busy = true;
		try {
			const fmt = format;
			const [blob, kit] = await Promise.all([makeCard(data, cardKey, fmt), import('#lib/share/share.ts')]);
			const out = await kit.shareOrSave(blob, { filename: kit.filenameOf({ type: 'score', data }, blob.type), text: caption(n, r, location.origin), title: 'My Japa Score' });
			blocked = out === 'blocked';
			if (out === 'shared' || out === 'downloaded' || out === 'overlay') ping(`share:score:${fmt}`);
			if (out === 'downloaded') say('Card saved to your downloads. Post it, then paste the caption.');
			if (out === 'blocked') say('Your card is ready. Tap Share again.');
		} catch (e) {
			if ((e as Error)?.name !== 'AbortError') say('Could not make the card here. Screenshot this page instead 📸');
		} finally {
			busy = false;
		}
	}
	$effect(() => {
		void cardKey;
		blocked = false;
	});

	// desktop, once Share has fetched the kit: the real card stays beside the buttons and follows the
	// name and size. Before that tap the kit is never loaded (§6), and the sheet is the preview.
	let kitLoaded = $state(false);
	let wide = $state(false);
	let preview = $state('');
	$effect(() => {
		if (!done || !wide || !kitLoaded) return;
		const data = cardData();
		const key = cardKey;
		const fmt = format;
		if (!data) return;
		const t = setTimeout(async () => {
			try {
				const blob = await makeCard(data, key, fmt);
				if (key !== untrack(() => cardKey)) return;
				const old = untrack(() => preview);
				preview = URL.createObjectURL(blob);
				if (old) URL.revokeObjectURL(old);
			} catch {
				// no canvas here: the page itself is the card
			}
		}, 250);
		return () => clearTimeout(t);
	});
	onMount(() => () => {
		if (preview) URL.revokeObjectURL(preview);
	});

	async function copyCap() {
		if (!full || !r) return;
		const text = caption(n, r, location.origin);
		try {
			await navigator.clipboard.writeText(text);
			say('Caption copied.');
		} catch {
			say(text);
		}
	}

	async function challenge() {
		if (!full) return;
		const url = `${location.origin}/score?vs=${n}&r=s`;
		const text = `I got ${n} % on the Japa score. Beat it 👉`;
		// counted only when the link actually went somewhere (shared or copied), not on a cancelled sheet
		if (navigator.share) {
			try {
				await navigator.share({ title: 'Beat my Japa score', text, url });
				ping('share:score:link');
				return;
			} catch (e) {
				if ((e as Error)?.name === 'AbortError') return;
			}
		}
		try {
			await navigator.clipboard.writeText(`${text} ${url}`);
			ping('share:score:link');
			say('Challenge link copied. Send it to the friend who says they will japa first.');
		} catch {
			say(url);
		}
	}

	const OG_TITLE = "What's your Japa score?";
	const OG_TEXT = 'Five questions, fifty seconds: your Japa Probability Index, your best route out, and what the officer will laugh at. A game. No email, no sign-up.';
</script>

<svelte:head>
	<title>What's your Japa score? · Japa</title>
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Japa" />
	<meta property="og:title" content={OG_TITLE} />
	<meta property="og:description" content={OG_TEXT} />
	<meta property="og:url" content="{data.origin}/score" />
	<meta property="og:image" content="{data.origin}/og-score.png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="A gauge reading 62 %: the Japa Probability Index. A game, not immigration advice." />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={OG_TITLE} />
	<meta name="twitter:description" content={OG_TEXT} />
	<meta name="twitter:image" content="{data.origin}/og-score.png" />
</svelte:head>

<div class="score" data-ready={ready ? 'true' : undefined} data-sveltekit-preload-data="false" data-sveltekit-preload-code="false">
	<header class="top">
		<a class="brand" href="/">✈️ <b>Japa</b></a>
		<span class="tag">Japa score</span>
		{#if !done}<span class="count" aria-hidden="true">{step + 1}/{DOTS}</span>{/if}
	</header>

	<main class="layout" class:done>
		<section class="hero" class:compact={step > 0 || done} class:solo={vs === null || done} class:gone={done}>
			{#if vs !== null && !done}
				<p class="vs" role="status">Your friend got <b>{vs} %</b>. Beat it.</p>
			{/if}
			<h1>What's your <span>Japa score?</span></h1>
			<p class="lede">Five questions. Your Japa Probability Index, your best route out, and the thing the officer will laugh at. No email, no sign-up.</p>
			<!-- a wide screen has the room: what the five questions get you, under the headline -->
			<ul class="gets" aria-label="What you get">
				<li><span aria-hidden="true">🎯</span><p><b>Your Japa Probability Index</b>A number from 0 to 100, and what is holding it down.</p></li>
				<li><span aria-hidden="true">🛫</span><p><b>Your best route out</b>Study, work or the lottery, for the country you are leaving.</p></li>
				<li><span aria-hidden="true">📤</span><p><b>A card to post</b>The officer's verdict, sized for your story. Dare a friend to beat it.</p></li>
			</ul>
		</section>

		<section class="panel">
			{#if !done}
				<div class="card q" aria-live="polite">
					<div class="dots" role="progressbar" aria-label="Question {step + 1} of {DOTS}" aria-valuemin="1" aria-valuemax={DOTS} aria-valuenow={step + 1}>
						{#each ORDER as q, i (q)}<i class:on={i === step} class:past={i < step}></i>{/each}
					</div>

					{#key step}
						<div class="slide">
							{#if step === 0}
								<div class="from">
									<span class="lbl" id="from-lbl">Japa-ing from:</span>
									<div class="ccs" role="radiogroup" aria-labelledby="from-lbl">
										{#each CC as c (c)}
											<button type="button" class="cc" role="radio" aria-checked={country === c} onclick={() => setCountry(c)}><span aria-hidden="true">{COUNTRIES[c].flag}</span> {COUNTRIES[c].name}</button>
										{/each}
									</div>
								</div>
							{/if}

							{#if step === 0}
								<h2 id="qt" tabindex="-1">{qs.savings.title}</h2>
								<div class="opts" role="group" aria-labelledby="qt">
									{#each qs.savings.opts as o (o.k)}
										<button type="button" class="opt" aria-pressed={ans.savings === o.k} onclick={() => answer('savings', o.k)}>
											<span class="e" aria-hidden="true">{o.e}</span><span class="t"><b>{o.label}</b><small class="cur">{o.sub}</small></span>
										</button>
									{/each}
								</div>
							{:else if step === 1}
								<h2 id="qt" tabindex="-1">{qs.english.title}</h2>
								<div class="opts" role="group" aria-labelledby="qt">
									{#each qs.english.opts as o (o.k)}
										<button type="button" class="opt" aria-pressed={ans.english === o.k} onclick={() => answer('english', o.k)}><span class="e" aria-hidden="true">{o.e}</span><span class="t"><b>{o.label}</b><small class="quip">{o.sub}</small></span></button>
									{/each}
								</div>
							{:else if step === 2}
								<h2 id="qt" tabindex="-1">{qs.work.title}</h2>
								<div class="opts" role="group" aria-labelledby="qt">
									{#each qs.work.opts as o (o.k)}
										<button type="button" class="opt" aria-pressed={ans.work === o.k} onclick={() => answer('work', o.k)}><span class="e" aria-hidden="true">{o.e}</span><span class="t"><b>{o.label}</b><small class="quip">{o.sub}</small></span></button>
									{/each}
								</div>
							{:else if step === 3}
								<h2 id="qt" tabindex="-1">{qs.ties.title}</h2>
								<p class="hint">Pick up to {MAX_TIES}. The officer reads this part twice.</p>
								<div class="opts" role="group" aria-labelledby="qt">
									{#each qs.ties.opts as o (o.k)}
										<button type="button" class="opt" aria-pressed={pick.includes(o.k)} disabled={!pick.includes(o.k) && pick.length >= MAX_TIES} onclick={() => toggleTie(o.k)}>
											<span class="e" aria-hidden="true">{o.e}</span><span class="t"><b>{o.label}</b><small class="quip">{o.sub}</small></span><span class="tick" aria-hidden="true">{pick.includes(o.k) ? '✓' : ''}</span>
										</button>
									{/each}
									<button type="button" class="opt nothing" aria-pressed={ans.ties !== undefined && ans.ties.length === 0 && pick.length === 0} onclick={() => { pick = []; answer('ties', []); }}><span class="e" aria-hidden="true">🤷</span><span class="t"><b>{NOTHING_SIR}</b><small class="quip">{NOTHING_SUB}</small></span></button>
								</div>
								<button type="button" class="btn primary block next" disabled={!pick.length} onclick={() => answer('ties', [...pick])}>{pick.length ? `That's all (${pick.length})` : 'Pick at least one'}</button>
							{:else if step === 4}
								<h2 id="qt" tabindex="-1">{qs.age.title}</h2>
								<div class="opts" role="group" aria-labelledby="qt">
									{#each qs.age.opts as o (o.k)}
										<button type="button" class="opt" aria-pressed={ans.age === o.k} onclick={() => answer('age', o.k)}><span class="e" aria-hidden="true">{o.e}</span><span class="t"><b>{o.label}</b><small class="quip">{o.sub}</small></span></button>
									{/each}
								</div>
							{/if}
						</div>
					{/key}

					<div class="qnav">
						{#if step > 0}<button type="button" class="btn ghost sm" onclick={back}>← Back</button>{:else}<span class="tiny muted">Tap an answer. Takes about a minute.</span>{/if}
					</div>
				</div>
			{:else if full && r && ch}
				<div class="result" data-jpi={n} data-route={r.key}>
					<!-- the screenshot: the same look as the share card, and it carries the link -->
					<div class="sheet">
						<h2 class="kicker" id="result-title" tabindex="-1">Japa Probability Index</h2>
						<p class="who">{name.trim() ? `${name.trim().slice(0, 16)}'s score` : 'My Japa Score'} · Japa-ing from <span aria-hidden="true">{COUNTRIES[country].flag}</span> {COUNTRIES[country].name}</p>
						<div class="gauge">
							<svg viewBox="0 0 220 162" aria-hidden="true">
								<defs>
									<linearGradient id="jpi-grad" gradientUnits="userSpaceOnUse" x1={CX - RAD} y1="0" x2={CX + RAD} y2="0">
										<stop offset="0" stop-color="#ef4444" />
										<stop offset="0.5" stop-color="#facc15" />
										<stop offset="1" stop-color="#22c55e" />
									</linearGradient>
								</defs>
								<path class="track" d={TRACK} />
								<path class="ticks" d={TICKS} />
								<path class="fill" d={arcTo(Math.max(0.5, shown))} />
							</svg>
							<p class="num" aria-hidden="true"><b>{shown}</b><span>%</span></p>
						</div>
						<p class="sr-only">Your Japa score is {n} %. {bd.name}.</p>
						<!-- words never split at their hyphens: "Uncle-in-Canada" stays on one line -->
						<p class="band">{#each bd.name.split(' ') as w, i (i)}{i ? ' ' : ''}<span>{w}</span>{/each}</p>
						<p class="url" aria-hidden="true">{page.url.host}/score</p>
						{#if vs !== null}
							<p class="vsr">
								{#if n > vs}You beat your friend by {n - vs}. Send it back to them 😏{:else if n === vs}Same as your friend: {vs} %. Japa together? 🤝{:else}Your friend wins by {vs - n}. The village people are laughing 🫠{/if}
							</p>
						{/if}

						<div class="route">
							<p class="tiny lbl">Recommended route</p>
							<p class="rname"><span aria-hidden="true">{r.flag}</span> {r.name}</p>
							<p class="small why">{r.why}</p>
						</div>

						<ul class="chips" aria-label="Strengths and wahala">
							{#each ch.strengths as c (c.q)}<li class="good">💪 {c.text}</li>{/each}
							<li class="bad">😬 {ch.wahala.text}</li>
						</ul>
						<p class="disclaimer">{DISCLAIMER}</p>
					</div>

					<div class="share card">
						<div class="cardrow" class:with-preview={wide && preview}>
							{#if wide && preview}
								<figure class="preview" class:post={format === 'post'}>
									<img src={preview} alt="Your share card: {n} %, {bd.name}" width="1080" height={format === 'post' ? 1350 : 1920} />
								</figure>
							{/if}
							<div class="fields">
								<label for="card-name">Name on your card <span class="muted">(optional, stays on this phone)</span></label>
								<input id="card-name" maxlength="16" autocomplete="off" placeholder="e.g. Tunde" bind:value={name} oninput={() => store.set('japa:score:name', name)} />
								<div class="fmt" role="radiogroup" aria-label="Card size">
									<button type="button" role="radio" aria-checked={format === 'story'} onclick={() => (format = 'story')}>Story 9:16</button>
									<button type="button" role="radio" aria-checked={format === 'post'} onclick={() => (format = 'post')}>Post 4:5</button>
								</div>
								<button type="button" class="btn primary block big" disabled={busy} onclick={shareScore}>{busy ? 'Making your card…' : blocked ? 'Card ready · Share' : 'Share my score'}</button>
							</div>
						</div>
						<button type="button" class="linkish" onclick={copyCap}>Copy caption</button>
						<a class="btn block big play" href={playHref}>Play it for real →</a>
						<div class="row2">
							<button type="button" class="btn" onclick={challenge}>Challenge a friend</button>
							<button type="button" class="btn" onclick={retake}>Retake</button>
						</div>
					</div>
				</div>
			{/if}
		</section>
	</main>

	<footer class="foot">
		{#if !done}<p class="disclaimer">{DISCLAIMER}</p>{/if}
		<p class="tiny muted">Japa is a game, not a visa assessment. Your answers stay on this phone; we only count, with no cookies and no names, how many quizzes get finished in each country.</p>
	</footer>

	{#if toast}<p class="toast-pill" role="status">{toast}</p>{/if}
</div>

<style>
	.score { min-height: 100dvh; display: flex; flex-direction: column; background: radial-gradient(120% 60% at 50% 0%, #d9f2e3 0%, var(--bg) 60%); }
	.top { display: flex; align-items: center; gap: 10px; padding: 10px 16px; max-width: 1080px; width: 100%; margin: 0 auto; }
	.brand { text-decoration: none; font-family: var(--font-display); font-size: 1.1rem; display: inline-flex; align-items: center; gap: 4px; min-height: 40px; }
	.tag { font-size: 0.72rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent); background: #fff; border: 1px solid var(--line); border-radius: 999px; padding: 3px 9px; }
	.count { margin-left: auto; font-weight: 700; font-size: 0.85rem; color: var(--muted); font-variant-numeric: tabular-nums; }

	.layout { flex: 1; width: 100%; max-width: 1080px; margin: 0 auto; padding: 0 16px; display: grid; gap: 14px; align-content: start; }
	.hero h1 { font-size: clamp(1.9rem, 8.4vw, 3.6rem); line-height: 1.02; }
	.hero h1 span { color: var(--accent); }
	.lede { margin-top: 8px; color: var(--muted); font-size: 0.95rem; max-width: 34em; }
	.hero.compact h1, .hero.compact .lede { display: none; }
	.gets { display: none; }
	.hero.compact.solo { display: none; }
	.vs { display: inline-block; margin-bottom: 10px; background: #1d2433; color: #fff; border-radius: 999px; padding: 8px 14px; font-weight: 700; font-size: 0.95rem; box-shadow: 0 8px 20px rgba(29, 36, 51, 0.25); }
	.vs b { color: #7ee0a8; }

	.card { border-radius: 22px; box-shadow: 0 18px 40px rgba(16, 24, 40, 0.12); padding: 16px; }
	.dots { display: flex; gap: 6px; margin-bottom: 14px; }
	.dots i { height: 8px; flex: 1; border-radius: 999px; background: var(--line); transition: background 0.2s; }
	.dots i.past { background: color-mix(in srgb, var(--accent) 45%, var(--line)); }
	.dots i.on { background: var(--accent); }
	.slide { animation: slide 0.22s ease-out; }
	@keyframes slide { from { transform: translateX(18px); opacity: 0; } to { transform: none; opacity: 1; } }

	.from { margin-bottom: 14px; }
	.from .lbl { display: block; font-size: 0.78rem; font-weight: 700; color: var(--muted); margin-bottom: 6px; }
	.ccs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
	.cc { appearance: none; font: inherit; font-size: 0.74rem; font-weight: 700; color: var(--fg); background: var(--bg-2); border: 1.5px solid var(--line); border-radius: 12px; padding: 6px 4px; min-height: 44px; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; line-height: 1.1; text-align: center; }
	.cc span { font-size: 1.15rem; }
	.cc[aria-checked='true'] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, #fff); color: color-mix(in srgb, var(--accent) 80%, #000); }

	h2 { font-size: clamp(1.35rem, 5.6vw, 1.7rem); line-height: 1.12; margin-bottom: 12px; }
	h2:focus { outline: none; }
	.hint { color: var(--muted); font-size: 0.85rem; margin: -6px 0 10px; }
	.opts { display: grid; gap: 8px; }
	.opt { appearance: none; font: inherit; color: var(--fg); text-align: left; display: flex; align-items: center; gap: 12px; width: 100%; min-height: 58px; padding: 10px 14px; background: #fff; border: 2px solid var(--line); border-radius: 16px; cursor: pointer; transition: border-color 0.12s, background 0.12s, transform 0.05s; box-shadow: 0 2px 0 var(--line); }
	/* hover only where there is a mouse: on phones a tap leaves :hover stuck on the next card in the same spot */
	@media (hover: hover) { .opt:not(:disabled):hover { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); } }
	.opt:active { transform: translateY(1px); box-shadow: none; }
	.opt[aria-pressed='true'] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, #fff); box-shadow: 0 2px 0 color-mix(in srgb, var(--accent) 60%, #000); }
	.opt:disabled { opacity: 0.45; cursor: not-allowed; }
	.opt:focus-visible, .cc:focus-visible, .fmt button:focus-visible { outline: 3px solid color-mix(in srgb, var(--accent) 55%, transparent); outline-offset: 2px; }
	.opt .e { font-size: 1.5rem; line-height: 1; width: 1.6rem; text-align: center; flex: none; }
	.opt .t { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
	.opt b { font-size: 1.02rem; line-height: 1.2; }
	.opt .cur { color: var(--money); font-weight: 700; font-size: 0.84rem; font-variant-numeric: tabular-nums; }
	.opt .tick { font-weight: 800; color: var(--accent); width: 1em; }
	.opt.nothing { border-style: dashed; }
	.next { margin-top: 10px; min-height: 52px; font-size: 1rem; }
	.qnav { margin-top: 12px; min-height: 40px; display: flex; align-items: center; }

	.opt .quip { color: var(--muted); font-size: 0.8rem; font-weight: 600; line-height: 1.25; }
	.opt[aria-pressed='true'] .quip { color: color-mix(in srgb, var(--accent) 70%, #000); }

	/* the result: the share card's look (dark green, red-to-green horseshoe, the band name as the headline) */
	.result { display: flex; flex-direction: column; gap: 14px; }
	.sheet { position: relative; overflow: hidden; text-align: center; color: #fff; border-radius: 24px; padding: 18px 16px 16px; background: radial-gradient(90% 50% at 50% 30%, rgba(34, 197, 94, 0.18), transparent 70%), linear-gradient(170deg, #04261a 0%, #0b4a2f 55%, #137d4b 100%); box-shadow: 0 18px 40px rgba(4, 38, 26, 0.35); }
	.kicker { font-family: var(--font-body); margin: 0; font-size: 0.8rem; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase; color: #fff; }
	.kicker:focus { outline: none; }
	.who { margin: 4px 0 0; font-size: 0.85rem; font-weight: 600; color: #bbf7d0; }
	.gauge { position: relative; max-width: 270px; margin: 6px auto 0; }
	.gauge svg { display: block; width: 100%; height: auto; }
	.gauge path { fill: none; }
	.gauge .track { stroke: rgba(255, 255, 255, 0.14); stroke-width: 16; stroke-linecap: round; }
	.gauge .fill { stroke: url(#jpi-grad); stroke-width: 16; stroke-linecap: round; }
	.gauge .ticks { stroke: rgba(255, 255, 255, 0.35); stroke-width: 1.2; }
	.num { position: absolute; left: 0; right: 0; top: 61.7%; transform: translateY(-50%); margin: 0; display: flex; justify-content: center; align-items: baseline; gap: 3px; pointer-events: none; }
	.num b { font-family: var(--font-body); font-weight: 800; font-size: 4.4rem; line-height: 1; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
	.num span { font-family: var(--font-body); font-size: 1.7rem; font-weight: 800; }
	.band { margin: -14px auto 0; max-width: 15em; font-family: var(--font-body); font-weight: 800; font-size: clamp(1.75rem, 7.6vw, 2.3rem); line-height: 1.05; letter-spacing: -0.01em; color: #bbf7d0; text-wrap: balance; }
	.band span { white-space: nowrap; }
	.url { margin: 8px 0 0; font-size: 0.82rem; font-weight: 800; letter-spacing: 0.02em; color: rgba(255, 255, 255, 0.75); }
	.vsr { margin: 10px auto 0; display: inline-block; padding: 6px 12px; border-radius: 999px; background: rgba(255, 255, 255, 0.12); font-weight: 700; font-size: 0.92rem; }
	.route { margin-top: 14px; padding: 12px 14px; border-radius: 16px; background: rgba(255, 255, 255, 0.1); text-align: left; }
	.route .lbl { margin: 0; text-transform: uppercase; letter-spacing: 0.14em; font-weight: 800; color: #bbf7d0; }
	.rname { font-family: var(--font-body); font-weight: 800; font-size: 1.22rem; line-height: 1.2; margin: 4px 0; }
	.why { margin: 0; color: rgba(255, 255, 255, 0.78); }
	.chips { list-style: none; margin: 12px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; text-align: left; }
	.chips li { padding: 7px 12px; border-radius: 14px; font-weight: 700; font-size: 0.88rem; line-height: 1.3; }
	.chips .good { background: rgba(187, 247, 208, 0.95); color: #064e3b; }
	.chips .bad { background: rgba(254, 215, 170, 0.95); color: #7c2d12; }
	.sheet .disclaimer { margin: 14px 0 0; font-size: 0.74rem; line-height: 1.4; font-weight: 600; color: rgba(255, 255, 255, 0.72); text-align: center; }

	.share { display: flex; flex-direction: column; gap: 8px; text-align: left; background: #fff; border: 0; border-radius: 22px; padding: 16px; box-shadow: 0 18px 40px rgba(16, 24, 40, 0.1); }
	.share label { margin: 0; }
	.fields { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
	.cardrow.with-preview { display: grid; grid-template-columns: 118px minmax(0, 1fr); gap: 14px; align-items: start; }
	.preview { margin: 0; width: 100%; aspect-ratio: 9 / 16; border-radius: 10px; overflow: hidden; box-shadow: 0 8px 20px rgba(4, 38, 26, 0.3); background: #04261a; }
	.preview.post { aspect-ratio: 4 / 5; }
	.preview img { display: block; width: 100%; height: 100%; object-fit: cover; }
	.fmt { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
	.fmt button { appearance: none; font: inherit; font-size: 0.85rem; font-weight: 700; min-height: 40px; border-radius: 10px; border: 1.5px solid var(--line); background: var(--bg-2); color: var(--muted); cursor: pointer; }
	.fmt button[aria-checked='true'] { border-color: var(--fg); color: var(--fg); background: #fff; }
	.linkish { appearance: none; background: none; border: 0; font: inherit; font-size: 0.85rem; font-weight: 700; color: var(--accent); text-decoration: underline; cursor: pointer; min-height: 36px; align-self: center; margin-top: -4px; }
	.big { min-height: 54px; font-size: 1.05rem; border-radius: 14px; }
	.play { background: #1d2433; color: #fff; border-color: transparent; }
	.row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.row2 .btn { white-space: nowrap; padding-inline: 8px; }
	.foot .disclaimer { font-size: 0.78rem; line-height: 1.4; color: var(--muted); background: #fff8e6; border: 1px solid #f1dfae; border-radius: 12px; padding: 8px 10px; text-align: left; }

	.foot { width: 100%; max-width: 1080px; margin: 0 auto; padding: 14px 16px calc(18px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 8px; }
	.foot .disclaimer { margin: 0; }
	.toast-pill { position: fixed; left: 50%; bottom: calc(18px + env(safe-area-inset-bottom)); transform: translateX(-50%); width: max-content; max-width: calc(100% - 32px); background: #1d2433; color: #fff; padding: 10px 14px; border-radius: 14px; font-size: 0.88rem; font-weight: 600; box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3); z-index: 50; overflow-wrap: anywhere; animation: slide 0.18s ease-out; }

	@media (min-width: 960px) {
		.layout { grid-template-columns: minmax(0, 1fr) 470px; gap: 48px; align-items: start; padding-top: 40px; }
		.hero { position: sticky; top: 40px; padding-top: 24px; }
		.hero.compact, .hero.compact.solo, .hero.compact h1, .hero.compact .lede { display: block; }
		/* the result takes both columns: the sheet on the left, the live card and the buttons on the right */
		.layout.done { grid-template-columns: minmax(0, 1fr); padding-top: 24px; }
		.hero.compact.solo.gone { display: none; }
		.share { position: sticky; top: 24px; }
		.result { display: grid; grid-template-columns: minmax(0, 540px) 380px; justify-content: center; align-items: start; gap: 28px; }
		.sheet { padding: 26px 28px 22px; }
		.gauge { max-width: 320px; }
		.num b { font-size: 5.2rem; }
		.band { font-size: 2.5rem; }
		.hero h1 { font-size: 4rem; }
		.lede { font-size: 1.1rem; margin-top: 14px; }
		.gets { display: grid; gap: 12px; list-style: none; margin: 28px 0 0; padding: 0; max-width: 30em; }
		.gets li { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; border-radius: 14px; background: rgba(255, 255, 255, 0.7); border: 1px solid var(--line); }
		.gets li > span { font-size: 1.5rem; line-height: 1; }
		.gets p { margin: 0; font-size: 0.9rem; color: var(--muted); }
		.gets b { display: block; color: var(--fg); font-size: 1rem; }
		.foot { padding-top: 28px; }
	}
	@media (max-width: 959px) {
		.foot .disclaimer { font-size: 0.74rem; }
	}
</style>
