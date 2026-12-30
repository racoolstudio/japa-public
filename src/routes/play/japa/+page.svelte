<script lang="ts">
	import type { PageProps } from './$types';
	import ActForm from '#lib/components/ActForm.svelte';
	import { fmtMoney as rawMoney, homeName, lagosDate, localCost } from '#lib/game/engine.ts';
	import { showCash } from '#lib/game/origins.ts';
	import { PLACES } from '#lib/game/places.ts';
	import { DESTS, EMBASSY, HUSTLES, INTERVIEW_QUESTIONS, NG_JOBS, PASSPORT, ROUTES } from '#lib/game/config.ts';
	import type { Dest, Route } from '#lib/game/types.ts';
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import LetterStrip from '#lib/components/LetterStrip.svelte';
	import { cardMe } from '#lib/share/share.ts';
	import { japaSaleValue } from '#lib/game/room.ts';
	import WorldMap from '#lib/components/WorldMap.svelte';
	import ForkCard from '#lib/components/houses/ForkCard.svelte';
	import { AREAS, PROPERTIES, PROPERTY } from '#lib/game/property.ts';
	import { pofCheck } from '#lib/game/funds.ts';
	import { journeyOf, lonLatOf, meOf, WORLD_PINS, type JourneyRoute, type WorldMe } from '#lib/scene/globe.ts';
	import { distanceKm } from '#lib/game/geo/sphere.ts';

	let { data }: PageProps = $props();
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? data.player.origin : 'NG');
	const p = $derived(data.player);
	/** the court holds the passport while a case runs or a warrant stands (justice.ts passportHeld): no applications, no ticket, no flight */
	const held = $derived(!!p.justice || !!p.warrant);
	/** abroad, PR and citizenship are applied for at the city's immigration office (a map place) */
	const office = $derived(PLACES[p.city]?.find((x) => x.widgets?.includes('status')) ?? null);
	const NEXT_STEP: Partial<Record<string, string>> = {
		student: 'graduate, then apply for permanent residence at the immigration office.',
		graduate: 'permanent residence. Apply at the immigration office once you have the weeks and the savings.',
		worker: 'permanent residence. Apply at the immigration office once you have the weeks and the savings.',
		pr: 'citizenship. Pass the test and apply at the immigration office.'
	};
	/** the last line before the flight, for the city you leave */
	const GOODBYE: Record<string, string> = { lagos: 'Say goodbye to the danfo.', abuja: 'Say goodbye to the green taxis and the empty roads.', ph: 'Say goodbye to the soot.' };
	const v = $derived(data.view);
	const ts = $derived(Math.max(1, v.timeScale ?? 1));
	/** your Nigerian houses (all of them are in phase 1) */
	const myProps = $derived(p.phase === 'ng' ? (p.props ?? []) : []);
	const plan = $derived(p.plan);
	const route = $derived(plan ? ROUTES[plan.dest][plan.route] : null);
	const dest = $derived(plan ? DESTS[plan.dest] : null);
	const cost = (minor: number, d: Dest) => fmtMoney(localCost(p, minor, DESTS[d].currency, v.now), p.currency);
	// route prices are whole pounds/dollars: no ".00"
	const foreign = (minor: number, d: Dest) => fmtMoney(minor, DESTS[d].currency).replace(/\.00$/, '');

	let now = $state(Date.now());
	let refreshedFor = 0;
	onMount(() => {
		const iv = setInterval(() => {
			now = Date.now();
			// when a wait expires, pull the decision from the server once
			const due = [p.plan?.visaReadyAt, p.plan?.nextDrawAt].filter((t): t is number => typeof t === 'number');
			const expired = due.find((t) => t <= now);
			if (expired && expired !== refreshedFor) {
				refreshedFor = expired;
				invalidateAll();
			}
		}, 1000);
		return () => clearInterval(iv);
	});
	const countdown = (t: number | null) => {
		if (!t) return '';
		const ms = Math.max(0, t - now);
		const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), s = Math.floor((ms % 60_000) / 1000);
		return h > 0 ? `${h}h ${m}m` : `${m}m ${s}s`;
	};

	const englishOk = $derived(route ? route.minEnglish === 0 || p.english >= route.minEnglish : false);
	const pofLocal = $derived(plan && route ? localCost(p, route.proofOfFunds, DESTS[plan.dest].currency, v.now) : 0);
	/**
	 * Proof of funds as the officer will read it (funds.ts): the savings, how long they have been held (the UK), and whether a
	 * deposit your pay and sales do not explain would flag the statement. The server's `now` plus what has passed since the
	 * page loaded, so the hold counts up on screen and the Apply button wakes when it completes.
	 */
	const loadedAt = $derived.by(() => {
		void v.now;
		return Date.now();
	});
	const serverNow = $derived(v.now + Math.max(0, now - loadedAt));
	const pof = $derived(p.phase === 'ng' && plan && route && route.proofOfFunds > 0 ? pofCheck(p, plan, serverNow, ts) : null);
	const pofOk = $derived(route ? route.proofOfFunds === 0 || (pof ? !pof.blocked : p.savings >= pofLocal || !!plan?.pofWaived) : false);
	/** the plain sentence about an unexplained deposit (the last line of `missing`), and the rest */
	const pofLump = $derived(pof?.lump ? (pof.missing[pof.missing.length - 1] ?? null) : null);
	const pofGaps = $derived(pof ? (pof.lump ? pof.missing.slice(0, -1) : pof.missing) : []);
	/** how long until the hold completes: days when it is a day or more, else hours and minutes, else minutes and seconds */
	const waitText = (ms: number) => {
		const m = Math.max(0, Math.round(ms / 60_000));
		if (ms >= 2 * 86_400_000) return `${Math.floor(ms / 86_400_000)} days ${Math.round((ms % 86_400_000) / 3_600_000)} h`;
		return ms >= 3_600_000 ? `${Math.floor(m / 60)} h ${m % 60} min` : countdown(now + ms);
	};
	const pofReadyIn = $derived(pof?.readyAt ? waitText(pof.readyAt - serverNow) : '');
	/** one short line under the Apply button when it is greyed out: what is left to do (the full words are in the step above) */
	const pofWhy = $derived.by(() => {
		if (!pof || !pof.blocked) return '';
		const to = pof.have < pof.need ? `save ${fmtMoney(pof.need - pof.have, p.currency)} more${pof.holdDays > 0 ? `, then hold it ${pof.holdDays} ${pof.holdDays === 1 ? 'day' : 'days'}` : ''}` : `${pof.heldDays} of ${pof.holdDays} days held${pofReadyIn ? `, ready in ${pofReadyIn}` : ''}`;
		return `Not yet: ${to}.`;
	});
	const openStatement = () => window.dispatchEvent(new CustomEvent('japa:phone', { detail: { screen: 'bank' } }));
	const depositOk = $derived(route ? route.deposit === 0 || !!plan?.depositPaid : false);
	const exportOk = $derived(route?.needsExportLevel ? !!p.job && !!NG_JOBS[p.job]?.exportable && p.jobLevel >= route.needsExportLevel : true);
	const stepState = (done: boolean, active: boolean) => (done ? 'done' : active ? 'now' : '');
	const q = $derived(plan?.interviewQ ? INTERVIEW_QUESTIONS[plan.interviewQ] : null);
	const routes: Route[] = ['study', 'work'];
	// number only the steps this route has, so a work route reads 1, 2, 3… not ✓, ✓, 2, 4
	const steps = $derived(
		route
			? [route.minEnglish > 0 && 'english', route.needsExportLevel && 'export', 'offer', route.deposit > 0 && 'deposit', route.proofOfFunds > 0 && 'pof', 'visa', 'ticket', 'fly'].filter((x): x is string => !!x)
			: []
	);
	const no = (k: string) => steps.indexOf(k) + 1;
	/** what a route asks for, checked against you */
	const needs = (d: Dest, r: Route) => {
		const rd = ROUTES[d][r];
		const out: { label: string; ok: boolean }[] = [];
		if (rd.minEnglish) out.push({ label: `English ${(rd.minEnglish / 10).toFixed(1)}`, ok: p.english >= rd.minEnglish });
		if (rd.needsExportLevel) out.push({ label: `Tech, nursing or accounting L${rd.needsExportLevel}`, ok: !!p.job && !!NG_JOBS[p.job]?.exportable && p.jobLevel >= rd.needsExportLevel });
		if (rd.proofOfFunds) out.push({ label: `${foreign(rd.proofOfFunds, d)} saved`, ok: p.savings >= localCost(p, rd.proofOfFunds, DESTS[d].currency, v.now) });
		return out;
	};
	// Japa Home (HOME-SPEC §5.3 japaSale): what selling every Nigerian piece would add to your cash, once the visa is in
	const saleValue = $derived(p.phase === 'ng' && plan?.visa === 'granted' ? japaSaleValue(p, { fx: (c) => v.fx?.[c as 'GBP' | 'CAD' | 'USD'] ?? 1 }) : 0);
	const saleCount = $derived(p.phase === 'ng' ? (p.pieces ?? []).filter((c) => (c.city === 'lagos' || c.city === 'abuja' || c.city === 'ph') && c.paid > 0).length : 0);
	// the desk's little world map: your planned route (or the three destinations before you pick one).
	// Keyed on strings so a form action that swaps in an equal player does not touch the globe.
	const routeKey = $derived.by(() => {
		const r = p.phase === 'ng' ? journeyOf(p) : null;
		return r && r.from !== r.to ? `${r.from}|${r.to}|${r.kind}` : '';
	});
	const deskRoute = $derived.by<JourneyRoute | null>(() => {
		if (!routeKey) return null;
		const [from, to, kind] = routeKey.split('|') as [JourneyRoute['from'], JourneyRoute['to'], JourneyRoute['kind']];
		return { from, to, kind };
	});
	const meKey = $derived(JSON.stringify(meOf(p)));
	const deskMe = $derived(JSON.parse(meKey) as WorldMe);
	// the globe (three.js, the world outline, its shaders) is built once the map is on screen and the page has
	// settled (idle, a second after it opened, and nothing over it: a moment card makes the page inert), so the
	// button you came for answers first on a slow phone
	let mapBox = $state<HTMLElement | null>(null);
	let mapOn = $state(false);
	$effect(() => {
		const el = mapBox;
		if (!el || mapOn) return;
		type Idle = (cb: () => void, o?: { timeout: number }) => number;
		const ric = (globalThis as { requestIdleCallback?: Idle }).requestIdleCallback;
		let idle = 0, t: ReturnType<typeof setTimeout> | undefined;
		const opened = performance.now();
		const io = new IntersectionObserver((es) => {
			if (!es.some((e) => e.isIntersecting)) return;
			io.disconnect();
			const wait = (ms: number) => {
				t = setTimeout(() => {
					if (ric) idle = ric(go, { timeout: 1500 });
					else go();
				}, ms);
			};
			const go = () => {
				if (el.closest('[inert]')) wait(700);
				else mapOn = true;
			};
			wait(Math.max(0, 1000 - (performance.now() - opened)));
		}, { rootMargin: '200px' });
		io.observe(el);
		return () => {
			io.disconnect();
			clearTimeout(t);
			if (idle) (globalThis as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(idle);
		};
	});
	const routeKm = $derived(deskRoute ? new Intl.NumberFormat('en-GB').format(Math.round(distanceKm(lonLatOf(deskRoute.from), lonLatOf(deskRoute.to)) / 10) * 10) : '');
	const costs = (d: Dest, r: Route) => {
		const rd = ROUTES[d][r];
		return [rd.deposit && `deposit ${foreign(rd.deposit, d)}`, `visa ${foreign(rd.visaFee, d)}`, `ticket ${foreign(rd.ticket, d)}`, `${Math.round(rd.baseOdds * 100)} % base odds`].filter(Boolean).join(' · ');
	};
</script>

{#snippet deskMap()}
	<!-- a glance at the journey: the map (and the link under it) opens the world map -->
	<div class="deskmap stack" style="gap: 6px" data-desk-map={deskRoute ? `${deskRoute.from}-${deskRoute.to}` : ''}>
		<div class="mapbox" bind:this={mapBox}>
			<div class="mapin" inert>
				{#if mapOn}<WorldMap mode="mini" route={deskRoute} me={deskMe} highlight={plan?.dest ?? null} label="Your japa route" />{/if}
			</div>
			<!-- the whole map is a tap target; the text link below is the one for keyboards and screen readers -->
			<a class="maptap" href="/play/world" tabindex="-1" aria-hidden="true"></a>
		</div>
		<div class="row between mapfoot">
			<span class="tiny muted">{#if deskRoute}{WORLD_PINS[deskRoute.from].name} → {WORLD_PINS[deskRoute.to].name} · about {routeKm} km{:else}Three cities. Pick a route below.{/if}</span>
			<a class="tiny maplink" href="/play/world">🌍 World map ›</a>
		</div>
	</div>
{/snippet}

{#snippet yourLetters()}
	{#if p.letters?.length}
		<div class="card stack" style="gap: 6px" id="letters">
			<div class="row between"><h3>✉️ Your letters</h3><span class="tiny muted">tap one to share</span></div>
			<LetterStrip letters={p.letters} me={cardMe(p, v.fx)} />
		</div>
	{/if}
{/snippet}

{#snippet myHouses()}
	<!-- your houses before you fly (PROPERTY-SPEC §5.2): sell now, or keep it and decide from abroad. The options are said once, not per house -->
	{#if myProps.length}
		{@const mummyHouse = myProps.some((y) => y.use === 'mummy')}
		{@const unlet = myProps.some((y) => y.use !== 'let' && y.use !== 'mummy')}
		<div class="card stack" style="gap: 6px" data-desk-houses>
			<h3>🏠 Your {myProps.length === 1 ? 'house' : `${myProps.length} houses`} when you japa</h3>
			<p class="tiny muted">Sell before you fly and the money lands in your cash at today's quick-sale price. Or keep it: a house you keep stays yours, locked up, and Mummy has the spare key.{unlet ? ' From abroad you can:' : ''}</p>
			{#if unlet}
				<ul class="tiny after">
					<li><b>Let it</b> through Trust Me Estates (10 % of everything, receipts) or Uncle Bayo ("transport money", honesty unknown). Rent lands every Saturday as "Alert don land".</li>
					{#if !mummyHouse}<li><b>Move Mummy in</b>: family pressure ×0.9, and her "landlord increased rent" call never comes again.</li>{/if}
					<li><b>Leave it locked</b>: no rent, the rats move in, condition falls a point a week.</li>
				</ul>
			{/if}
			<p class="tiny muted">A house in your name helps at the embassy (+{PROPERTY.visa.deed}, +{PROPERTY.visa.cofo} with a C of O). In pounds it will go down. Diaspora investing.</p>
		</div>
	{/if}
	{#each myProps as x (x.id)}
		{@const wet = v.now - x.boughtAt < PROPERTY.minHoldMs / ts}
		<div class="card stack" style="gap: 8px" data-desk-house={x.id}>
			<div class="row between" style="gap: 8px"><h3>🏠 Your house in {AREAS[x.area]?.name ?? x.city}</h3><span class="chip">{fmtMoney(x.mark, 'NGN')} today</span></div>
			<p class="tiny muted">{PROPERTIES[x.key]?.name ?? 'Your house'} · {x.use === 'let' ? `let to tenants: their rent follows you abroad${x.manager === 'family' ? ', through Uncle Bayo' : ''}` : x.use === 'mummy' ? 'Mummy lives here. She is not moving.' : x.use === 'family' ? 'Uncle Dayo lives here, with his generator.' : p.residence?.[x.city] === x.id ? 'you live here: it is locked up when you fly' : 'empty: locked up'}.</p>
			<div class="row wrap-row" style="gap: 8px">
				{#if wet}<ActForm type="sellHome" params={{ prop: x.id }} cls="btn sm" label="The ink is still wet" disabled={true} />
				{:else if x.title === 'receipt'}<ActForm type="sellHome" params={{ prop: x.id }} cls="btn sm" label="Receipt only: perfect it first" disabled={true} />
				{:else if x.titleReadyAt !== null}<ActForm type="sellHome" params={{ prop: x.id }} cls="btn sm" label="At the Deeds Office" disabled={true} />
				{:else}<ActForm type="sellHome" params={{ prop: x.id }} cls="btn sm" label="Sell before you fly · {fmtMoney(x.mark, 'NGN')}" confirmText="Tap again: sell it for {fmtMoney(x.mark, 'NGN')}" />{/if}
				<a class="btn sm ghost" href="/play/houses?tab=mine">Manage in Houses</a>
			</div>
		</div>
	{/each}
{/snippet}

<div class="stack">
	<h1 class="sr-only">Japa desk</h1>
	{#if p.phase !== 'ng'}
		<!-- the plan is gone once you land: name the country from where you live now -->
		{@const here = DESTS[(Object.keys(DESTS) as Dest[]).find((d) => DESTS[d].city === p.city) ?? 'uk']}
		<div class="card accent stack" style="gap: 8px">
			{#if p.phase === 'done'}
				<h2>🇳🇬 You came back</h2>
				<p class="small muted">The desk is closed. Your japa story is written. Start a new life from Me if you want another go.</p>
			{:else}
				<h2>{here.flag} You are in {here.cityName}</h2>
				<p class="small muted">The desk is closed. You did it. Now survive it.{p.status !== 'none' ? ` You are here as a ${{ student: 'student', graduate: 'graduate', worker: 'worker', pr: 'permanent resident', citizen: 'citizen' }[p.status]}.` : ''}</p>
				{#if office && NEXT_STEP[p.status]}<p class="small"><b>Next:</b> {NEXT_STEP[p.status]}</p>{/if}
			{/if}
			<div class="row wrap-row" style="gap: 8px">
				{#if p.phase !== 'done' && office}<a class="btn sm primary" href="/play?open={office.id}">{office.emoji} {office.name}</a><a class="btn sm" href="/play">Back to the city</a>
				{:else}<a class="btn sm primary" href="/play">Back to the city</a>{/if}
				<a class="btn sm" href="/play/me">Your story</a><a class="btn sm" href="/play/world">🌍 World map</a>
			</div>
		</div>
		{@render yourLetters()}
	{/if}
	{#if p.phase === 'ng'}
		<div class="card stack" style="gap: 6px">
			<div class="row between"><h3>📘 International passport</h3><span class="chip {p.passport === 'ok' ? 'good' : p.passport === 'pending' ? '' : 'bad'}">{p.passport === 'ok' ? 'in hand' : p.passport === 'pending' ? `ready in ${countdown(p.passportReadyAt)}` : 'none'}</span></div>
			{#if p.passport === 'ok'}
				<p class="tiny muted">In hand. Every embassy will ask for it.</p>
			{:else if p.passport === 'pending'}
				<p class="tiny muted">Form submitted. NIS is printing it; it is yours when the timer ends. Real life: <span class="real">{PASSPORT.realBlurb}</span></p>
			{:else}
				<p class="tiny muted">No passport, no visa. {fmtMoney(PASSPORT.price, 'NGN')} at NIS, about {PASSPORT.waitMs / 3_600_000} hours. Real life: <span class="real">{PASSPORT.realBlurb}</span></p>
			{/if}
			{#if p.passport === 'none'}<ActForm type="applyPassport" cls="btn sm primary" label="Apply at NIS · {fmtMoney(PASSPORT.price, 'NGN')}" disabled={held} />{/if}
			{#if held}<p class="tiny bad" data-passport-held>🛂 The court is holding your passport while a case runs or a warrant stands. No applications, no ticket, no flight until it is behind you.</p>{/if}
		</div>
		{#if Object.values(p.bans ?? {}).some((t) => t > now)}
			<div class="card danger"><h3>🚫 Banned</h3><p class="small">{Object.entries(p.bans ?? {}).filter(([, t]) => t > now).map(([d, t]) => `${DESTS[d as Dest].name} until ${new Date(t).toLocaleDateString()}`).join(' · ')}. Fake documents follow you.</p></div>
		{/if}
	{/if}
	{#if p.phase === 'ng' && plan && route && dest}
		<div class="card accent stack" style="gap: 8px">
			<div class="row between">
				<h2>{dest.flag} {dest.name} · {plan.route}</h2>
				<ActForm type="dropPlan" cls="btn sm ghost" label="Drop" confirmText="Tap again: offers are lost" />
			</div>
			{@render deskMap()}
			<p class="small muted">{route.blurb}</p>
		</div>
		{@render yourLetters()}

		<div class="card stepper">
			{#if route.minEnglish > 0}
				<div class="step {stepState(englishOk, !englishOk)}">
					<div class="dot">{englishOk ? '✓' : no('english')}</div>
					<div>
						<p><b>English band {(route.minEnglish / 10).toFixed(1)}+</b> <span class="muted tiny">yours: {p.english ? (p.english / 10).toFixed(1) : 'none'}</span></p>
						{#if !englishOk}<p class="tiny muted">Study and sit the IELTS in the city.</p>{/if}
					</div>
				</div>
			{/if}
			{#if route.needsExportLevel}
				<div class="step {stepState(exportOk, englishOk && !exportOk)}">
					<div class="dot">{exportOk ? '✓' : no('export')}</div>
					<div>
						<p><b>Exportable career, level {route.needsExportLevel}+</b> <span class="muted tiny">{p.job ? `${NG_JOBS[p.job].name} L${p.jobLevel}` : 'no job'}</span></p>
						{#if !exportOk}<p class="tiny muted">Tech, nursing or accounting. Work shifts to level up.</p>{/if}
					</div>
				</div>
			{/if}

			<div class="step {stepState(plan.hasOffer, englishOk && exportOk && !plan.hasOffer)}">
				<div class="dot">{plan.hasOffer ? '✓' : no('offer')}</div>
				<div class="stack" style="gap: 6px">
					<p><b>{dest.offerName[plan.route]}</b></p>
					{#if plan.hasOffer}
						<p class="tiny good">{plan.offerApps || plan.draws ? `Received after ${plan.offerApps || plan.draws} ${route.pool ? 'draw' : 'application'}${(plan.offerApps || plan.draws) === 1 ? '' : 's'}.` : 'Received through an agent.'}</p>
					{:else if route.pool}
						{#if plan.inPool}
							<p class="tiny">In the pool. {route.pool.name} #{plan.draws + 1} in <b class="mono">{countdown(plan.nextDrawAt)}</b>. {Math.round(route.pool.odds * 100)} % per draw.</p>
						{:else}
							<p class="tiny muted">{plan.dest === 'us' ? `Find an employer to sponsor you (${Math.round(route.offerOdds * 100)} % per application), then a lottery every ${route.pool.intervalMs / 3_600_000} h.` : `Enter the pool. Draws every ${route.pool.intervalMs / 3_600_000} h, ${Math.round(route.pool.odds * 100)} % each.`}</p>
							<ActForm type="enterPool" cls="btn sm primary" label={plan.dest === 'us' ? 'Apply to employers' : 'Enter the pool'} disabled={!englishOk || !exportOk} />
						{/if}
					{:else}
						<p class="tiny muted">{Math.round(route.offerOdds * 100)} % per application · {route.offerFee ? cost(route.offerFee, plan.dest) : 'free'} · 10⚡ {plan.offerApps ? `· ${plan.offerApps} tried` : ''}</p>
						<ActForm type="applyOffer" cls="btn sm primary" label={plan.route === 'study' ? 'Apply to a school' : 'Apply for a job'} disabled={!englishOk || !exportOk} />
					{/if}
				</div>
			</div>

			{#if route.deposit > 0}
				<div class="step {stepState(!!plan.depositPaid, plan.hasOffer && !plan.depositPaid)}">
					<div class="dot">{plan.depositPaid ? '✓' : no('deposit')}</div>
					<div class="stack" style="gap: 6px">
						<p><b>Tuition deposit</b> <span class="muted tiny">{foreign(route.deposit, plan.dest)} = {cost(route.deposit, plan.dest)}</span></p>
						{#if !plan.depositPaid}<ActForm type="payDeposit" cls="btn sm primary" label="Pay deposit · {cost(route.deposit, plan.dest)}" disabled={!plan.hasOffer} />{/if}
					</div>
				</div>
			{/if}

			{#if route.proofOfFunds > 0}
				<div class="step {pofLump && pofOk ? 'warn' : stepState(pofOk, plan.hasOffer && depositOk && !pofOk)}" data-pof-step>
					<div class="dot">{pofOk ? (pofLump ? '!' : '✓') : no('pof')}</div>
					<div class="stack" style="gap: 6px">
						<p><b>Proof of funds in savings</b> <span class="muted tiny">{foreign(route.proofOfFunds, plan.dest)} = {fmtMoney(pofLocal, p.currency)}</span></p>
						<div class="bar good" aria-hidden="true"><i style="width: {Math.min(100, (p.savings / pofLocal) * 100)}%"></i></div>
						<p class="tiny muted" data-pof-have>You have {fmtMoney(p.savings, p.currency)} saved. Real figure: <span class="real">{route.realProofOfFunds}</span>. The naira target grows every day.</p>
						{#if pof && pof.rule === 'hold' && !pof.waived}
							<div class="stack" style="gap: 4px" data-pof-hold data-pof-held={pof.heldDays} data-pof-hold-days={pof.holdDays}>
								<div class="row between" style="gap: 8px"><p class="small"><b>Held {pof.heldDays} of {pof.holdDays} days</b></p>{#if pofReadyIn && pof.heldDays < pof.holdDays}<span class="tiny muted">ready in <span class="mono">{pofReadyIn}</span></span>{/if}</div>
								<div class="bar {pof.heldDays >= pof.holdDays ? 'good' : 'info'}" aria-hidden="true"><i style="width: {Math.min(100, (pof.heldDays / Math.max(0.1, pof.holdDays)) * 100)}%"></i></div>
							</div>
						{/if}
						{#each pofGaps as line, i (i)}<p class="tiny bad" data-pof-missing>{line}</p>{/each}
						{#if pof?.lump}<p class="tiny bad" data-pof-lump-line>⚠️ Flagged: {fmtMoney(pof.lump.amount, p.currency)} that other players sent you went into savings. It leaves the statement on {lagosDate(pof.lump.clearsAt)}.</p>{/if}
						{#if pof}
							<p class="tiny muted">{pof.ruleText}</p>
							<p class="tiny muted">{pof.realText}</p>
							<button type="button" class="btn sm ghost" onclick={openStatement} data-open-statement>🏦 See your statement</button>
						{/if}
						{#if plan.pofWaived}<p class="tiny bad">A "loan" statement is standing in for your savings. Pray nobody checks twice.</p>{/if}
					</div>
				</div>
			{/if}

			<div class="step {stepState(plan.visa === 'granted', plan.hasOffer && depositOk && pofOk && plan.visa !== 'granted')}">
				<div class="dot">{plan.visa === 'granted' ? '✓' : no('visa')}</div>
				<div class="stack" style="gap: 6px">
					<p><b>{dest.visaName[plan.route]}</b> <span class="muted tiny">{foreign(route.visaFee, plan.dest)} = {cost(route.visaFee, plan.dest)}</span></p>
					<p class="tiny muted">Real fee: <span class="real">{route.realVisaFee}</span></p>
					{#if plan.visa === 'none' || plan.visa === 'refused'}
						{#if data.odds}
							<p class="tiny">Your odds: <b>{Math.round(data.odds.odds * 100)} %</b> <span class="muted">({data.odds.parts.map((x) => `${x.label} ${x.delta > 0 ? '+' : ''}${x.delta}`).join(', ')})</span></p>
						{/if}
						{#if plan.visa === 'refused'}<p class="tiny bad">Refused last time. The fee is gone. Apply again when you are ready.</p>{/if}
						{#if pofLump && !pof?.blocked}
							<div class="card danger stack" style="gap: 4px; padding: 10px" role="alert" data-pof-lump>
								<p class="small"><b>⚠️ Your statement will be flagged.</b></p>
								<p class="tiny">{pofLump}</p>
								<p class="tiny">Apply now and the fee is gone, the visa is refused for deception, and the plan, the offer and the deposit go with it. Wait until it leaves the statement. Saving more, taking it out or sending it back now does not remove it. Next time, send a gift back before you save.</p>
							</div>
						{/if}
						<ActForm type="applyVisa" cls="btn sm primary" label="Apply · {cost(route.visaFee, plan.dest)} · 15⚡" disabled={held || !plan.hasOffer || !depositOk || !pofOk || p.passport !== 'ok'} confirmText={pofLump ? 'Tap again: the statement is flagged and the visa will be refused' : ''} />
						{#if pofWhy && plan.hasOffer && depositOk}<p class="tiny bad" data-visa-blocked>{pofWhy}</p>{/if}
						{#if p.passport !== 'ok'}<p class="tiny bad">Passport first.</p>{/if}
					{:else if plan.visa === 'applied' || plan.visa === 'processing'}
						<p class="tiny">{plan.visa === 'processing' ? 'Administrative processing. ' : ''}{route.interview ? 'Interview' : 'Decision'} in <b class="mono">{countdown(plan.visaReadyAt)}</b>. We will ping you if notifications are on. Embassy days are {EMBASSY.names.join(' and ')}, {EMBASSY.hour} am Lagos: everybody hears together.</p>
					{:else if plan.visa === 'interview' && q}
						<div class="card stack" style="gap: 8px; background: var(--bg-2)">
							<p class="small"><b>Officer:</b> "{q.q}"</p>
							{#each q.options as o (o.key)}
								<ActForm type="answerInterview" params={{ choice: o.key }} cls="btn sm" label={o.label} />
							{/each}
						</div>
					{/if}
				</div>
			</div>

			<div class="step {stepState(plan.ticket, plan.visa === 'granted' && !plan.ticket)}">
				<div class="dot">{plan.ticket ? '✓' : no('ticket')}</div>
				<div class="stack" style="gap: 6px">
					<p><b>One-way ticket</b> <span class="muted tiny">{foreign(route.ticket, plan.dest)} = {cost(route.ticket, plan.dest)}</span></p>
					{#if !plan.ticket}<ActForm type="buyTicket" cls="btn sm primary" label="Buy ticket" disabled={held || plan.visa !== 'granted'} />{/if}
				</div>
			</div>

			<div class="step {stepState(false, plan.ticket)}">
				<div class="dot">{no('fly')}</div>
				<div class="stack" style="gap: 6px">
					<p><b>Fly to {dest.cityName}</b></p>
					<p class="tiny muted">Your naira converts at today's rate. {GOODBYE[p.homeCity ?? 'lagos'] ?? GOODBYE.lagos}</p>
					<ActForm type="fly" params={{ go: 'auto' }} cls="btn primary" label="✈️ Japa" disabled={held || !plan.ticket || !!p.shift} confirmText="Tap again to fly. No way back." />
					{#if plan.ticket && p.shift}<p class="tiny bad">You are on shift. Clock out first; the airport will wait.</p>{/if}
				</div>
			</div>
			{#if plan.visa === 'granted' && saleValue > 0}
				<!-- the japa sale: two taps, then every sellable piece in your Nigerian rooms goes to the Aboki with a wheelbarrow -->
				<div class="card sale stack" style="gap: 6px" data-japa-sale={saleValue}>
					<div class="row between"><h3>🛒 Japa sale</h3><span class="chip good">adds {fmtMoney(saleValue, 'NGN')}</span></div>
					<p class="tiny muted">Selling up adds {fmtMoney(saleValue, 'NGN')} to your cash. Proof of funds counts savings only. {saleCount} {saleCount === 1 ? 'thing goes' : 'things go'}; the mat, the bucket and anything you earned stay with your family.</p>
					<ActForm type="japaSale" cls="btn sm" label="Sell up · {fmtMoney(saleValue, 'NGN')}" confirmText="Tap again: sell your Nigerian things for {fmtMoney(saleValue, 'NGN')}" />
				</div>
			{/if}
		</div>
		{@render myHouses()}
		<!-- Japa or Landlord? SAME MONEY. CHOOSE. (PROPERTY-SPEC §4.5): the plan at today's rate against this week's listings -->
		{#if data.fork}<ForkCard fork={data.fork} me={cardMe(p, v.fx)} />{/if}
	{:else if p.phase === 'ng'}
		<div class="card stack" style="gap: 8px">
			<h2>Japa desk</h2>
			{#if p.phase === 'ng'}{@render deskMap()}{/if}
			<p class="small muted">Pick a country and a route. One plan at a time. Game prices are about a fifth of real life; the real figures are shown crossed out because they are the joke.</p>
		</div>
		{#if p.phase === 'ng'}{@render yourLetters()}{@render myHouses()}{/if}
	{/if}

	{#if p.phase === 'ng'}
		{#snippet routeCards()}
			{#each Object.entries(DESTS) as [d, info] (d)}
				<div class="card stack" style="gap: 10px">
					<h3>{info.flag} {info.name} <span class="muted tiny">· {info.cityName}</span></h3>
					{#each routes as r (r)}
						{@const rd = ROUTES[d as Dest][r]}
						{@const active = plan?.dest === d && plan?.route === r}
						{@const banned = (p.bans?.[d as Dest] ?? 0) > now}
						<div class="item" style="align-items: flex-start">
							<div class="grow stack" style="gap: 4px">
								<p><b>{r === 'study' ? 'Study' : 'Work'}</b> <span class="muted tiny">{info.visaName[r]}</span></p>
								<p class="tiny muted">{rd.blurb}</p>
								{#if needs(d as Dest, r).length}
									<div class="row wrap-row" style="gap: 4px">
										{#each needs(d as Dest, r) as n (n.label)}<span class="chip {n.ok ? 'good' : 'bad'}"><span aria-hidden="true">{n.ok ? '✓' : '✗'}</span> {n.label}<span class="sr-only">{n.ok ? ': you have it' : ': not yet'}</span></span>{/each}
									</div>
								{/if}
								<p class="tiny">{costs(d as Dest, r)}</p>
							</div>
							<ActForm type="choosePlan" params={{ dest: d, route: r }} cls="btn sm {active || banned ? '' : 'primary'}" label={active ? 'Current' : banned ? `Banned · ${countdown(p.bans?.[d as Dest] ?? null)}` : 'Choose'} disabled={active || banned} confirmText={plan && !active ? 'Tap again: drops current plan' : ''} />
						</div>
					{/each}
				</div>
			{/each}
		{/snippet}
		{#if plan}
			<details class="card change">
				<summary><b>Change plan</b> <span class="tiny muted">6 routes · choosing one drops this plan</span></summary>
				<div class="stack" style="margin-top: 10px">{@render routeCards()}</div>
			</details>
		{:else}
			{@render routeCards()}
		{/if}
		<div class="card stack" id="hustles" style="gap: 8px; border-color: color-mix(in srgb, var(--bad) 40%, var(--line))">
			<div class="row between"><h3>🕴️ The hustles</h3><span class="chip bad">at your own risk</span></div>
			<p class="tiny muted">Every shortcut {homeName(p)} will offer you before you japa. The odds are printed because nobody prints them in real life. Fake documents get you refused and banned from that country for a week.</p>
			<div class="list">
				{#each Object.entries(HUSTLES) as [key, h] (key)}
					<div class="item" style="align-items: flex-start">
						<div class="grow">
							<p><b>{h.emoji} {h.name}</b></p>
							<p class="tiny muted">{h.blurb}</p>
							<p class="tiny">{fmtMoney(h.price, 'NGN')} · {h.outcomes.map((o) => `${o.w}% ${o.kind === 'vanish' ? 'he vanishes' : o.kind === 'nothing' ? 'nothing happens' : o.kind === 'fakeOffer' ? 'fake offer' : o.kind === 'pofCaught' ? 'flagged' : o.kind === 'testBan' ? 'results withheld' : 'works'}`).join(' · ')}</p>
						</div>
						<ActForm type="hustle" params={{ key }} cls="btn sm" label="Pay" confirmText="Tap again. No refunds." />
					</div>
				{/each}
			</div>
		</div>
		<div class="card" style="border-style: dashed; box-shadow: none">
			<h3>🎰 Diversity Visa lottery</h3>
			<p class="tiny muted">Nigeria is not eligible. Has not been since 2015. Yes, really.</p>
		</div>
	{/if}
</div>

<style>
	.mapbox { position: relative; height: clamp(200px, 50vw, 240px); border-radius: 14px; overflow: hidden; background: #e2f0fa; box-shadow: inset 0 0 0 1px var(--line); }
	.mapin { position: absolute; inset: 0; }
	.maptap { position: absolute; inset: 0; }
	.mapfoot { gap: 8px; align-items: center; }
	.maplink { font-weight: 700; color: var(--accent); text-decoration: none; white-space: nowrap; padding: 8px 0; }
	.maplink:hover { text-decoration: underline; }
	.after { margin: 0; padding-left: 18px; display: grid; gap: 4px; }
	.step.warn .dot { background: var(--bad); color: #fff; border-color: transparent; }
	.change summary { cursor: pointer; min-height: 40px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; list-style: none; }
	.change summary::-webkit-details-marker { display: none; }
	.change summary::before { content: '▸'; color: var(--muted); }
	.change[open] summary::before { content: '▾'; }
	.change > .stack :global(.card) { box-shadow: none; background: var(--bg-2); }
</style>
