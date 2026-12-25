<script lang="ts">
	import type { PageProps } from './$types';
	import { enhance } from '$app/forms';
	import Toasts from '#lib/components/Toasts.svelte';
	import ActForm from '#lib/components/ActForm.svelte';
	import AvatarStage from '#lib/components/AvatarStage.svelte';
	import RoomCard from '#lib/components/RoomCard.svelte';
	import { dripOf, normalizeLook } from '#lib/game/avatar.ts';
	import { CARS, NG_HOUSING, ABROAD_HOUSING, SKILLS, STARTS, BUSINESSES, CURRENCY, NG_CITY_INFO, PROPERTIES, PROP_TITLES, type SkillKey } from '#lib/game/config.ts';
	import HouseFacade from '#lib/components/houses/HouseFacade.svelte';
	let { data }: PageProps = $props();
	const t = $derived(data.them);
	const flag: Record<string, string> = { lagos: '🇳🇬', abuja: '🇳🇬', ph: '🇳🇬', london: '🇬🇧', toronto: '🇨🇦', houston: '🇺🇸' };
	// each city has its own table (ABROAD_HOUSING.lagos is NG_HOUSING); old Abuja/PH rows may still hold a Lagos key
	const housingName = $derived(ABROAD_HOUSING[t.city]?.[t.housing]?.name ?? NG_HOUSING[t.housing]?.name);
	const ABROAD_CITY: Record<string, string> = { london: 'London', toronto: 'Toronto', houston: 'Houston' };
	const cityName = $derived(NG_CITY_INFO[t.city as keyof typeof NG_CITY_INFO]?.name ?? ABROAD_CITY[t.city] ?? t.city);
	const STATUS: Record<string, string> = { student: 'student', graduate: 'graduate', worker: 'worker', pr: 'permanent resident', citizen: 'citizen' };
	/** the location chip: where they are, and as what (a raw "none" never shows) */
	const where = $derived(t.phase === 'done' ? 'returnee' : t.phase === 'abroad' && STATUS[t.status] ? `${STATUS[t.status]} · ${cityName}` : cityName);
	const MS_LABEL: Record<string, string> = { english: '📚 English', offer: '📩 Offer', visa: '🛂 Visa', landed: '✈️ Landed', firstPay: '💰 First pay', firstWinter: '❄️ First winter', graduate: '🎓 Graduate', pr: '🪪 PR', citizen: '🛂 Citizen', ijgb: '🇳🇬 IJGB', returnee: '🏠 Returnee', married: '💒 Married', governor: '🏛️ Governor', deported: '✈️ Deported', jet: '🛩️ Private jet', degree: '🎓 Degree', arrested: '🚓 Arrested', firstHome: '🔑 Own house', landlord: '🏘️ Landlord' };
	const sym = $derived(data.me ? CURRENCY[data.me.currency].symbol : '₦');
	const ogTitle = $derived(`@${t.handle} on Japa`);
	const ogText = $derived(`${STARTS[t.start].name}. ${t.phase === 'abroad' ? `Japa'd. Now ${t.status} abroad.` : t.phase === 'done' ? 'Went abroad and came back.' : `Still hustling in ${cityName}.`} Score ${t.score.toLocaleString()}.`);
	const isMe = $derived(data.me?.handle.toLowerCase() === t.handle.toLowerCase());
	const withMe = $derived(data.me?.partner?.handle.toLowerCase() === t.handle.toLowerCase() ? data.me?.partner : null);
	const houseTenants = $derived(data.houses.reduce((a, x) => a + x.letUnits, 0));
	const topSkills = $derived(Object.entries(t.skills ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 4));
</script>

<svelte:head>
	<title>{ogTitle}</title>
	<meta property="og:type" content="profile" />
	<meta property="og:site_name" content="Japa" />
	<meta property="og:title" content={ogTitle} />
	<meta property="og:description" content={ogText} />
	<meta property="og:url" content={data.share.url} />
	<meta property="og:image" content={data.share.image} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={ogTitle} />
	<meta name="twitter:description" content={ogText} />
	<meta name="twitter:image" content={data.share.image} />
</svelte:head>

<div class="wrap page stack" style="padding-top: 20px">
	{#if data.me}<a href="/play" class="muted small">← Back to the city</a>{:else}<a href="/" class="muted small">← Japa</a>{/if}
	<div class="card stack" style="gap: 6px">
		<div class="row between head">
			<h2>@{t.handle}</h2>
			<div class="row wrap-row" style="gap: 6px">
				{#if data.portfolio}<span class="chip accent">{data.portfolio.emoji} {data.portfolio.name}</span>{/if}
				<span class="chip" title="Drip: what their clothes say about their bank account">💧 {dripOf(normalizeLook(t.avatar))}</span>
				{#if data.verified}<span class="chip good">✓</span>{/if}
				{#if data.houses.length}<span class="chip" data-landlord-chip>{houseTenants ? `🏘️ Landlord · ${data.houses.length} house${data.houses.length === 1 ? '' : 's'} · ${houseTenants} tenant${houseTenants === 1 ? '' : 's'}` : `🔑 ${data.houses.length} house${data.houses.length === 1 ? '' : 's'}`}</span>{/if}
				<span class="chip accent"><span class="flag" aria-hidden="true">{flag[t.city]}</span> {where}</span>
			</div>
		</div>
		<div class="row" style="gap: 12px; align-items: flex-start">
			<AvatarStage look={t.avatar} winter={data.winter} coat={t.coat} size={128} label="" spin={true} />
			<div class="grow">
		<p class="small"><b>{STARTS[t.start].name}.</b> <span class="muted">{housingName ?? 'No fixed address'} · {t.car ? `drives a ${CARS[t.car].name}` : 'no car yet'}.{t.partner ? ` ${t.partner.status === 'married' ? 'Married to' : t.partner.status === 'engaged' ? 'Engaged to' : 'Dating'} @${t.partner.handle}.` : ''}{t.governorWeeks ? ' Former governor.' : ''}{t.record ? ` ${t.record} arrest${t.record === 1 ? '' : 's'} on record.` : ''}</span></p>
		<p class="tiny muted">Score {t.score.toLocaleString()} · {t.milestones.length} {t.milestones.length === 1 ? 'milestone' : 'milestones'}{t.japaAt ? ` · japa'd in ${((t.japaAt - t.createdAt) / 86_400_000).toFixed(1)} days` : ''}{(t.businesses ?? []).length ? ` · owns ${(t.businesses ?? []).map((b) => BUSINESSES[b]?.name).join(', ')}` : ''}{t.land ? ` · ${t.land} ${t.land === 1 ? 'plot' : 'plots'} in Epe` : ''}</p>
		{#if topSkills.length}<div class="row wrap-row">{#each topSkills as [k, v] (k)}<span class="chip">{SKILLS[k as SkillKey]?.emoji} {SKILLS[k as SkillKey]?.name} L{Math.floor(v / 8)}</span>{/each}</div>{/if}
			</div>
		</div>
		{#if t.milestones.length}
			<div class="row wrap-row ms" aria-label="Milestones">{#each t.milestones as m (m)}{#if MS_LABEL[m]}<span class="chip good">{MS_LABEL[m]}</span>{/if}{/each}</div>
		{/if}
	</div>

	{#if data.houses.length}
		<!-- their houses (PROPERTY-SPEC §5.2): area, kind, title and the stencil, never the money -->
		<div class="card stack" style="gap: 8px" data-houses-strip>
			<h3>🔑 {isMe ? 'Your' : 'Their'} houses</h3>
			<div class="strip">
				{#each data.houses as hs, i (i)}
					<div class="hs">
						<HouseFacade tier={PROPERTIES[hs.kind]?.tier} sign={hs.sign} toLet={false} use={hs.use} label="{hs.name}{hs.sign ? ', THIS HOUSE IS NOT FOR SALE' : ''}" />
						<p class="small"><b>{hs.name.split(',')[0]}</b></p>
						<p class="tiny muted">{hs.areaName}, {NG_CITY_INFO[hs.city as keyof typeof NG_CITY_INFO]?.name ?? hs.city} · {PROP_TITLES[hs.title]?.short ?? hs.title}{hs.use === 'mummy' ? ' · Mummy lives here' : hs.letUnits ? ` · ${hs.letUnits} let` : hs.use === 'self' ? ' · lives here' : ''}</p>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- their room: the best-looking thing in the game, one tap from the profile -->
	{#if data.me}
		<RoomCard still="always" handle={t.handle} title={housingName ?? 'Their room'} sub={cityName} href="/u/{t.handle}/home" cta={isMe ? 'See your room as visitors do' : `🏠 Visit @${t.handle}'s room`} />
	{:else}
		<a class="btn block" href="/u/{t.handle}/home">🏠 Visit @{t.handle}'s room</a>
	{/if}

	{#if !isMe && data.me}
		<div class="card stack" style="gap: 8px">
			<h3>Do something</h3>
			<!-- money first, one line each: the input takes the room, the button keeps its size -->
			<form method="POST" action="?/send" use:enhance class="money"><input type="hidden" name="to" value={t.handle} /><input name="amount" type="number" min="1" step="any" placeholder="Amount in {sym}" aria-label="Amount to send, in {data.me ? CURRENCY[data.me.currency].name : 'naira'}" required /><button class="btn sm">💸 Send</button></form>
			<form method="POST" action="?/social" use:enhance class="money ask"><input type="hidden" name="kind" value="askMoney" /><input type="hidden" name="handle" value={t.handle} /><input name="naira" type="number" min="1000" step="1000" placeholder="₦ to ask" aria-label="How much to ask for, in naira" required /><input name="note" placeholder="Reason (urgent)" aria-label="Reason for asking" maxlength="120" /><button class="btn sm">📲 Ask</button></form>
			<div class="row wrap-row">
				<a class="btn sm" href="/play/dm/{t.handle}">💬 Message</a>
				<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="knock" /><input type="hidden" name="handle" value={t.handle} /><button class="btn sm">🚪 Knock</button></form>
				<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="foodGift" /><input type="hidden" name="handle" value={t.handle} /><button class="btn sm">🍲 Send a plate (₦2,500)</button></form>
				{#if t.detained}<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="bail" /><input type="hidden" name="handle" value={t.handle} /><button class="btn sm primary">🔓 Bail them (₦100,000)</button></form>{/if}
			</div>
			<div class="row wrap-row">
				{#if !withMe}
					<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="ask" /><input type="hidden" name="handle" value={t.handle} /><input type="hidden" name="what" value="date" /><button class="btn sm">💘 Ask out</button></form>
				{:else if withMe.status === 'dating'}
					<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="ask" /><input type="hidden" name="handle" value={t.handle} /><input type="hidden" name="what" value="engage" /><button class="btn sm">💍 Propose</button></form>
				{:else if withMe.status === 'engaged'}
					<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="ask" /><input type="hidden" name="handle" value={t.handle} /><input type="hidden" name="what" value="marry" /><button class="btn sm primary">💒 Plan the wedding (₦2,000,000)</button></form>
				{/if}
				{#if withMe}
					<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="breakup" /><button class="btn sm ghost">💔 End it</button></form>
				{/if}
			</div>
			{#if t.phase === 'abroad'}
				<!-- a dark corner of the game, not the loudest thing on someone's page: a quiet line under the rest -->
				<div class="report-box">
					<p class="tiny muted"><b>🛂 Report to immigration.</b> Suspect they travelled on a borrowed bank statement? If it is true, 50 % they get deported and you collect a ₦200,000 bounty. If it is false, you pay ₦50,000 for wasting police time.</p>
					<div class="row"><ActForm action="?/social" type="report" params={{ kind: 'report', handle: t.handle }} cls="btn sm ghost report" label="Report @{t.handle}" confirmText="Tap again: ₦50,000 if false" /></div>
				</div>
			{/if}
		</div>
	{/if}

	{#if !data.me}
		<div class="card accent stack" style="gap: 8px">
			<p class="small"><b>This is @{t.handle}'s life.</b> Where is yours?</p>
			<div class="row wrap-row">
				<a class="btn primary" href="/signup">Start your own life</a>
				<a class="btn" href="/login">Log in</a>
			</div>
		</div>
	{/if}

	<div class="card stack" style="gap: 8px">
		<h3>🗣️ {isMe ? 'Your' : 'Their'} gist</h3>
		{#each data.posts as g (g.id)}
			<div class="item"><div class="grow"><p class="small">{g.body}</p><p class="tiny muted">{new Date(g.at).toLocaleString(undefined, { month: 'short', day: 'numeric' })} · ❤️ {g.likes}</p></div></div>
		{:else}
			<p class="tiny muted">Nothing posted yet.</p>
		{/each}
	</div>
</div>
<Toasts />

<style>
	/* reporting costs ₦50,000 when it is false: the button looks the part */
	:global(.btn.report) { border-color: var(--bad); color: var(--bad); }
	.money { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; align-items: center; }
	.money.ask { grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr) auto; }
	.money input { width: 100%; min-width: 0; }
	.report-box { display: grid; gap: 6px; border-top: 1px dashed var(--line); padding-top: 8px; margin-top: 2px; }
	.ms { gap: 6px; }
	.strip { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(150px, 46%); gap: 10px; overflow-x: auto; padding-bottom: 4px; }
	.hs { display: grid; gap: 4px; min-width: 0; }
	.hs p { margin: 0; overflow-wrap: anywhere; }
	/* a long handle and four chips: the chips drop under the name instead of running off the card */
	.head { flex-wrap: wrap; gap: 6px; }
	.head h2 { min-width: 0; overflow-wrap: anywhere; }
</style>
