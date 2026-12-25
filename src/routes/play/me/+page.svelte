<script lang="ts">
	import type { PageProps } from './$types';
	import { enhance } from '$app/forms';
	import ActForm from '#lib/components/ActForm.svelte';
	import VerifyButton from '#lib/components/VerifyButton.svelte';
	import { assetsNaira, fmtMoney as rawMoney, hasWinterCover, homeName, netWorthNaira, toNaira } from '#lib/game/engine.ts';
	import { showCash } from '#lib/game/origins.ts';
	import { BUSINESSES, CARS, MILESTONE_POINTS, SKILLS, STARTS, TAX, TRAITS, type SkillKey } from '#lib/game/config.ts';
	import LookEditor from '#lib/components/LookEditor.svelte';
	import { describeLook, dripOf, lookKey, normalizeLook, type Look } from '#lib/game/avatar.ts';
	import { PLACE_BY_ID } from '#lib/game/places.ts';
	import { fromNaira } from '#lib/game/engine.ts';
	import { untrack } from 'svelte';
	import { skillLevel, taxFreeLeft, insured } from '#lib/game/engine.ts';
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast, safe } from '#lib/components/ui.ts';
	import Portrait from '#lib/components/Portrait.svelte';
	import LetterStrip from '#lib/components/LetterStrip.svelte';
	import BragShelf from '#lib/components/BragShelf.svelte';
	import { cardMe } from '#lib/share/share.ts';
	import { version } from '$app/env';
	import { updatedLabel } from '#lib/game/whatsnew.ts';
	import { devicePrefs, loadDevicePrefs, setNarrate, setTasksPref, setWorkClothes } from '#lib/client/tasks.svelte.ts';
	// PLACE-CHAT-SPEC §3.9 (phase 2): the "💬 Chat and voice notes" card, C's VoiceSettings
	import VoiceSettings from '#lib/components/chat/voice/VoiceSettings.svelte';
	// SOUND (owner, 15 Oct): this device's sound and the volumes
	import SoundSettings from '#lib/components/SoundSettings.svelte';
	import { isAdult } from '#lib/game/engine.ts';
	// the beginner guide (builder T): Trips (the ride on the map) and the way back to the tour
	import { loadTripPrefs, osReducesMotion, setTripAnim, tripPrefs, tripsInstant } from '#lib/client/trips.svelte.ts';
	let tripsReady = $state(false);
	onMount(() => {
		loadTripPrefs();
		tripsReady = true;
	});
	const tripsOn = $derived(tripsReady ? !tripsInstant() : true);
	const tripsForced = $derived(tripsReady && tripPrefs.mode === 'auto' && osReducesMotion());

	let { data }: PageProps = $props();
	const p = $derived(data.player);
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? p.origin : 'NG');
	const u = $derived(data.user!);
	let emailErr = $state('');

	let pushState = $state<'unknown' | 'unsupported' | 'off' | 'on' | 'denied'>('unknown');
	const coat = $derived(hasWinterCover(p));
	const local = (nairaMinor: number) => fmtMoney(fromNaira(nairaMinor, p.currency, data.view.now), p.currency);
	const houseCount = $derived((p.props ?? []).length);
	/** Σ mark: the quick-sale value the server refreshed on the last tick (net worth reads the same) */
	const houseNaira = $derived((p.props ?? []).reduce((a, x) => a + toNaira(x.mark ?? 0, x.cur ?? 'NGN', data.view.now), 0));
	const cashNaira = $derived(toNaira(p.cash + p.savings, p.currency, data.view.now));
	let look = $state<Look>(normalizeLook(null));
	// resync only when the saved look itself changes (after Save), not on every data refresh
	const savedKey = $derived(lookKey(normalizeLook(p.avatar)));
	$effect(() => {
		void savedKey;
		look = untrack(() => normalizeLook(p.avatar));
	});
	const lookParams = $derived({ ...look } as Record<string, string | number>);
	const localPrice = (kobo: number) => fmtMoney(fromNaira(kobo, p.currency, data.view.now), p.currency);
	const soldAt = (shops: string[]) => shops.map((id) => PLACE_BY_ID(p.city, id)?.name).filter(Boolean).slice(0, 2).join(', ');
	/** the chat card shows to a player who may join place chats, while place chats are not switched off (the activity
	 * answers 503 then); asked once when the page opens */
	let placeChats = $state(false);
	onMount(() => {
		if (!isAdult(p, data.view.now)) return;
		let live = true;
		fetch('/api/place/activity', { headers: { accept: 'application/json' } })
			.then((r) => {
				if (live) placeChats = r.ok;
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	});
	onMount(async () => {
		if (!data.pushKey) {
			pushState = 'unsupported';
			return;
		}
		if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
			pushState = 'unsupported';
			return;
		}
		if (Notification.permission === 'denied') {
			pushState = 'denied';
			return;
		}
		const reg = await navigator.serviceWorker.ready;
		const sub = await reg.pushManager.getSubscription();
		pushState = sub && data.pushHere ? 'on' : 'off';
	});
	const b64 = (s: string) => {
		const pad = '='.repeat((4 - (s.length % 4)) % 4);
		const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
		return Uint8Array.from(raw, (c) => c.charCodeAt(0));
	};
	async function enablePush() {
		const perm = await Notification.requestPermission();
		if (perm !== 'granted') {
			pushState = 'denied';
			return;
		}
		const reg = await navigator.serviceWorker.ready;
		const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(data.pushKey) });
		const res = await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) }).catch(() => null);
		if (!res?.ok) {
			const body = (await res?.json().catch(() => null)) as { error?: string } | null;
			await sub.unsubscribe().catch(() => {});
			pushState = 'off';
			toast('bad', body?.error ?? 'Could not turn on alerts. Try again.');
			return;
		}
		pushState = 'on';
		invalidateAll();
	}
	async function disablePush() {
		const reg = await navigator.serviceWorker.ready;
		const sub = await reg.pushManager.getSubscription();
		await fetch('/api/push/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub?.endpoint ?? '' }) }).catch(() => null);
		await sub?.unsubscribe().catch(() => {});
		pushState = 'off';
		toast('good', 'Alerts off on this browser.');
		invalidateAll();
	}
	// ----- Work (WORK-SPEC §7.7): tasks on shift (the server's switch), narrate and work clothes (this device); your own totals -----
	onMount(loadDevicePrefs);
	let tasksBusy = $state(false);
	let tasksLocal = $state<boolean | null>(null);
	const tasksOn = $derived(tasksLocal ?? p.tasksOn !== false);
	async function flipTasks() {
		if (tasksBusy) return;
		const on = !tasksOn;
		tasksBusy = true;
		tasksLocal = on;
		const r = await setTasksPref(on);
		if (!r.ok) toast('bad', r.error === 'offline' ? 'No network. Tap to retry.' : r.error);
		else if (!on) toast('good', 'Tasks off. Your pay is the same.');
		await invalidateAll();
		tasksLocal = null;
		tasksBusy = false;
	}
	const life = $derived(p.taskLife ?? null);
	const labels: Record<string, string> = { english: 'English', offer: 'Offer', visa: 'Visa', landed: 'Landed', firstPay: 'First pay', firstWinter: 'First winter', graduate: 'Graduate', pr: 'PR', citizen: 'Citizen', ijgb: 'IJGB', returnee: 'Returnee', married: 'Married', governor: 'Governor', deported: 'Deported', jet: 'Private jet', degree: 'Degree', arrested: 'Arrested', evicted: 'Evicted', firstHome: 'First home', landlord: 'Landlord' };
</script>

<div class="stack">
	<h1 class="sr-only">Me · @{p.handle}</h1>
	{#if !u.verified}
		<!-- the account section opens with this: verifying is one button, and a wrong address can be corrected -->
		<div class="card stack" style="gap: 10px; border-color: #f0d78c; background: #fff7e0" data-verify-row>
			<div class="stack" style="gap: 2px">
				<h3>Verify your email</h3>
				<p class="small">{data.verify ? `We sent a link to ${data.verify.masked}.` : 'We sent you a link.'} Tap it, then come back. Your score counts on the boards once you do.</p>
			</div>
			<VerifyButton block />
			<details class="wrong" data-wrong-email>
				<summary class="small">Wrong email? Change it</summary>
				<form
					method="POST"
					action="?/changeEmail"
					class="stack"
					style="gap: 8px; margin-top: 8px"
					use:enhance={() => async ({ result, update }) => {
						emailErr = result.type === 'failure' ? String((result.data as { error?: string } | undefined)?.error ?? 'Could not change it.') : '';
						await update({ reset: result.type === 'success' });
						if (result.type === 'success') await invalidateAll();
					}}
				>
					<label class="small stack" style="gap: 4px">Your correct email<input type="email" name="email" autocomplete="email" inputmode="email" required maxlength="254" placeholder="you@example.com" /></label>
					<input type="hidden" name="next" value="/play/me" />
					<button class="btn block" data-change-email>Change it and send a link</button>
					{#if emailErr}<p class="small bad" role="alert" data-email-error>{emailErr}</p>{/if}
				</form>
			</details>
		</div>
	{/if}
	<div class="card stack" style="gap: 6px">
		<div class="row between" style="flex-wrap: wrap; row-gap: 6px">
			<div class="row" style="gap: 10px; min-width: 0"><Portrait look={p.avatar} size={44} winter={data.view.winter} {coat} /><h2 style="overflow-wrap: anywhere; min-width: 0">@{p.handle}</h2></div>
			<span class="chip {u.verified ? 'good' : ''}">{u.verified ? '✓ verified' : 'unverified'}</span>
		</div>
		<p class="small"><b>{STARTS[p.start].name}.</b> <span class="muted">{STARTS[p.start].blurb}</span></p>
	</div>

	<div class="kpi">
		<div class="card"><b>{p.score.toLocaleString()}</b><span class="tiny muted">score</span></div>
		<div class="card" title="Cash and savings {local(cashNaira)} · car, jet, businesses, land, houses and clothes {local(assetsNaira(p, data.view.now))}{p.loan ? ` · loan −${local(p.loan.owed)}` : ''}"><b class="mono" style="font-size: 1rem">{local(netWorthNaira(p, data.view.now))}</b><span class="tiny muted" style="display: block">net worth</span><span class="tiny muted" style="display: block; margin-top: 2px">💵 {local(cashNaira)}</span><span class="tiny muted" style="display: block">🚗 {local(assetsNaira(p, data.view.now))}</span>{#if p.loan}<span class="tiny bad" style="display: block">🧾 −{local(p.loan.owed)} loan</span>{/if}</div>
		<div class="card"><b>{p.shiftsWorked}</b><span class="tiny muted">shifts</span></div>
	</div>
	<div class="kpi">
		<div class="card"><b class="mono" style="font-size: 1rem">{fmtMoney(p.totalEarned, p.currency)}</b><span class="tiny muted">earned</span></div>
		<div class="card"><b class="mono" style="font-size: 1rem">₦{p.sentHomeNaira.toLocaleString()}</b><span class="tiny muted">sent home</span></div>
		<div class="card"><b>{p.japaAt ? `${((p.japaAt - p.createdAt) / 86_400_000).toFixed(1)}d` : '—'}</b><span class="tiny muted">to japa</span></div>
	</div>

	<BragShelf player={p} fx={data.view.fx} />

	<div class="card stack" style="gap: 8px">
		<h3>🏅 Milestones</h3>
		<div class="row wrap-row">
			{#each Object.keys(MILESTONE_POINTS) as m (m)}
				<span class="chip {p.milestones.includes(m) ? 'good' : 'locked'}">{p.milestones.includes(m) ? '✓ ' : ''}{labels[m]} · {MILESTONE_POINTS[m]}</span>
			{/each}
		</div>
	</div>

	<div class="card stack" style="gap: 8px">
		<div class="row between" id="look"><h3>🧍 Your look</h3><span class="chip">{describeLook(look)} · 💧 {dripOf(look)}</span></div>
		<LookEditor bind:look winter={data.view.winter} {coat} owned={p.wardrobe ?? []} price={localPrice} {soldAt}>
			<ActForm type="setAvatar" params={lookParams} cls="btn primary" label="Save look" />
		</LookEditor>
		{#if data.view.winter}
			<p class="tiny {coat ? 'good' : 'bad'}">{coat ? '🧥 Winter. You are in your coat and beanie. Warm, and it shows.' : `🥶 Winter, and you are still in your ${homeName(p)} clothes. Buy a proper coat in the city; the shivering is costing you energy.`}</p>
		{/if}
		<p class="tiny muted">Your avatar stands outside your home on the map, on your profile and next to your name everywhere. Street clothes come from Oja Nla, premium from Cowrie Court, luxury from The Palm Arc Hotel (security checks your net worth). Drip shows on your profile.</p>
	</div>

	<div class="card stack" style="gap: 8px">
		<h3>🎯 Skills</h3>
		<div class="grid2">
			{#each Object.entries(SKILLS) as [k, sk] (k)}
				{@const lvl = skillLevel(p, k as SkillKey)}
				{@const pts = p.skills?.[k] ?? 0}
				<div><div class="row between tiny"><span>{sk.emoji} {sk.name}</span><span class="muted">L{lvl}</span></div><div class="bar info"><i style="width: {((pts % 8) / 8) * 100}%"></i></div></div>
			{/each}
		</div>
		<p class="tiny muted">Every shift and activity adds a point to its skill. Each level adds 3 % to pay in jobs that use it.</p>
	</div>

	<section class="card stack work" style="gap: 8px" aria-labelledby="work-h" data-me-work>
		<h3 id="work-h">💼 Work</h3>
		<button type="button" class="sw" role="switch" aria-label="Tasks on shift" aria-describedby="me-tasks-d" aria-checked={tasksOn} disabled={tasksBusy} onclick={flipTasks} data-me-tasks>
			<span class="swt"><b>Tasks on shift</b><span class="tiny muted" id="me-tasks-d">Short optional tasks while you work. Your pay is the same either way.</span></span>
			<span class="track" aria-hidden="true"><i></i></span><span class="st" aria-hidden="true">{tasksOn ? 'On' : 'Off'}</span>
		</button>
		<button type="button" class="sw" role="switch" aria-label="Narrate shift" aria-describedby="me-narr-d" aria-checked={devicePrefs.narrate} onclick={() => setNarrate(!devicePrefs.narrate)} data-me-narrate>
			<span class="swt"><b>Narrate shift</b><span class="tiny muted" id="me-narr-d">For screen readers: what your figure is doing, now and then. This device only.</span></span>
			<span class="track" aria-hidden="true"><i></i></span><span class="st" aria-hidden="true">{devicePrefs.narrate ? 'On' : 'Off'}</span>
		</button>
		<button type="button" class="sw" role="switch" aria-label="Work clothes on shift" aria-describedby="me-clothes-d" aria-checked={devicePrefs.clothes} onclick={() => setWorkClothes(!devicePrefs.clothes)} data-me-clothes>
			<span class="swt"><b>Work clothes on shift</b><span class="tiny muted" id="me-clothes-d">Scrubs, aprons and uniforms at your post. This device only.</span></span>
			<span class="track" aria-hidden="true"><i></i></span><span class="st" aria-hidden="true">{devicePrefs.clothes ? 'On' : 'Off'}</span>
		</button>
		{#if life && life.done > 0}
			<p class="small" data-me-tasklife>Tasks done {life.done.toLocaleString()} · <span aria-hidden="true">⭐</span><span class="sr-only">stars</span> {life.stars.toLocaleString()} · tips {local(life.tipsNaira)} this life</p>
		{/if}
	</section>

	<section class="card stack work" style="gap: 8px" id="trips" aria-labelledby="trips-h" data-me-trips>
		<h3 id="trips-h">🛵 Trips and the guide</h3>
		<button type="button" class="sw" role="switch" aria-label="Animate trips" aria-describedby="me-trips-d" aria-checked={tripsOn} onclick={() => setTripAnim(!tripsOn)} data-me-trip-anim>
			<span class="swt"><b>Animate trips</b><span class="tiny muted" id="me-trips-d">Watch the keke, danfo or okada ride across the map for a few seconds. Off: you arrive after a short fade. This device only.{tripsForced ? ' Your phone has Reduce motion on, so trips are instant until you switch this on.' : ''}</span></span>
			<span class="track" aria-hidden="true"><i></i></span><span class="st" aria-hidden="true">{tripsOn ? 'On' : 'Off'}</span>
		</button>
		<div class="row wrap-row" style="gap: 8px">
			<a class="btn" href="/play/guide" data-me-guide>📖 How to play</a>
			<a class="btn" href="/play?tour=1" data-me-tour>👋 Show me around</a>
		</div>
	</section>

	<SoundSettings />

	<div class="card stack" style="gap: 8px">
		<h3>🧬 Personality</h3>
		{#if p.traits?.length}
			<div class="row wrap-row" style="gap: 6px">{#each p.traits as k (k)}<span class="chip accent" title={TRAITS[k]?.blurb}>{TRAITS[k]?.emoji} {TRAITS[k]?.name}</span>{/each}</div>
			<p class="tiny muted">{p.traits.map((k) => TRAITS[k]?.blurb).join(' ')}</p>
		{:else}
			<p class="tiny muted">Born before personalities were invented. Lucky you.</p>
		{/if}
		{#if p.record}<p class="tiny bad">🚔 Criminal record: {p.record} arrest{p.record === 1 ? '' : 's'}.{p.phase === 'abroad' ? ' Immigration reads these.' : ''}</p>{/if}
		{#if p.phase !== 'done'}<p class="tiny muted">💸 {fmtMoney(taxFreeLeft(p), p.currency)} more is tax-free this week; after that {(p.phase === 'ng' ? TAX.ng.rate : TAX.abroad.rate) * 100} % comes off every shift. Paid so far: {fmtMoney(p.taxPaid ?? 0, p.currency)}.</p>{/if}
		{#if insured(p, Date.now())}<p class="tiny good">🛡️ Health insurance active until {new Date(p.insuranceUntil ?? 0).toLocaleDateString()}.</p>{/if}
	</div>

	<div class="card stack" style="gap: 8px">
		<h3>💘 Family</h3>
		{#if p.partner}
			<p class="small">{p.partner.status === 'married' ? '💒 Married to' : p.partner.status === 'engaged' ? '💍 Engaged to' : '💘 Dating'} <a href="/u/{p.partner.handle}"><b>@{p.partner.handle}</b></a> since {new Date(p.partner.since).toLocaleDateString()}.</p>
		{:else}
			<p class="tiny muted">Single. Visit a player's profile to ask them out. {p.phase === 'abroad' ? 'The diaspora' : homeName(p)} is small, the group chat is smaller.</p>
		{/if}
		{#each data.requests as r (r.id)}
			<div class="item">
				<div class="grow"><p class="small"><b>@{r.handle}</b> wants to {r.kind === 'date' ? 'date you' : r.kind === 'engage' ? 'put a ring on it' : 'marry you'}.</p></div>
				<form method="POST" action="?/social" use:enhance class="row" style="gap: 6px">
					<input type="hidden" name="kind" value="answer" /><input type="hidden" name="relation" value={r.id} />
					<button class="btn sm primary" name="accept" value="1">Yes</button><button class="btn sm" name="accept" value="0">No</button>
				</form>
			</div>
		{/each}
	</div>

	{#if data.moneyRequests.length}
		<div class="card danger stack" style="gap: 8px">
			<h3>📲 People asking you for money</h3>
			{#each data.moneyRequests as r (r.id)}
				<div class="item">
					<div class="grow"><p class="small"><a href="/u/{r.handle}"><b>@{r.handle}</b></a> wants ₦{r.naira.toLocaleString()}</p><p class="tiny muted">"{r.note}"</p></div>
					<form method="POST" action="?/social" use:enhance class="row" style="gap: 6px">
						<input type="hidden" name="kind" value="answerMoney" /><input type="hidden" name="request" value={r.id} />
						<button class="btn sm primary" name="send" value="1">Send</button><button class="btn sm" name="send" value="0">"Managing too"</button>
					</form>
				</div>
			{/each}
		</div>
	{/if}

	<div class="card stack" style="gap: 8px">
		<h3>🏠 Assets</h3>
		{#if p.loan}<p class="tiny bad">Microfinance loan: ₦{Math.round(p.loan.owed / 100).toLocaleString()} owed, ₦{Math.round(p.loan.weekly / 100).toLocaleString()} every Saturday.</p>{/if}
		<p class="small">{p.car ? `${CARS[p.car].emoji} ${CARS[p.car].name} ("${CARS[p.car].nick}")` : '🚶 No car'} · {(p.businesses ?? []).length ? (p.businesses ?? []).map((b) => `${BUSINESSES[b].emoji} ${BUSINESSES[b].name}`).join(', ') : 'no businesses'} · {p.land ?? 0} plots of land</p>
		<!-- Japa Houses (PROPERTY-SPEC §5.2): the houses at today's quick-sale value (the mark the server refreshes) -->
		<a class="row between houses" href="/play/houses?tab={houseCount ? 'mine' : 'buy'}" data-me-houses={houseCount}>
			<span class="small">🔑 Houses: <b>{houseCount}</b>{houseCount ? ` · ${local(houseNaira)}` : ' · every landlord started as a tenant'}{(p.props ?? []).some((x) => x.use === 'mummy') ? ' · Mummy has a house' : ''}</span>
			<span class="tiny muted">Houses ›</span>
		</a>
		{#if data.squad}
			<p class="small">👥 Squad <b>{data.squad.name}</b> · code <code>{data.squad.code}</code> · {data.squad.members.length} member{data.squad.members.length === 1 ? '' : 's'}</p>
		{/if}
	</div>

	<div class="card stack" style="gap: 8px">
		<h3>🔔 Notifications</h3>
		{#if pushState === 'on'}<p class="tiny good">On. We ping you when energy is full and when the embassy decides.</p><button class="btn sm ghost" onclick={disablePush}>Turn off</button>
		{:else if pushState === 'unsupported'}<p class="tiny muted">Your browser does not support push. On iPhone, add Japa to your home screen first.</p>
		{:else if pushState === 'denied'}<p class="tiny bad">Blocked in browser settings.</p>
		{:else}<button class="btn sm primary" onclick={enablePush} disabled={pushState === 'unknown'}>Turn on</button>{/if}
	</div>

	{#if placeChats}
		<div class="card stack" style="gap: 8px" data-me-chat>
			<h3>💬 Chat and voice notes</h3>
			<VoiceSettings />
		</div>
	{/if}

	<div class="card stack" style="gap: 8px" id="send">
		<h3>💸 Send money to a player</h3>
		<p class="tiny muted">In your currency, converted at today's rate, 2 % fee. Abroad players sending naira home to friends: this is the diaspora economy.</p>
		<form method="POST" action="?/send" use:enhance class="row">
			<input name="to" aria-label="Send to (handle)" placeholder="@handle" required autocapitalize="off" style="flex: 1; min-width: 0" />
			<input name="amount" type="number" min="1" step="any" aria-label="Amount in {p.currency === 'NGN' ? 'naira' : p.currency}" placeholder="Amount" required style="flex: 1; min-width: 0" />
			<button class="btn primary">Send</button>
		</form>
	</div>

	<div class="card stack" style="gap: 8px">
		<h3>📜 Your story</h3>
		{#if p.letters?.length}
			<div class="stack" style="gap: 4px" id="letters">
				<p class="tiny muted">Your letters, affidavits and boarding passes. Tap one to share it.</p>
				<LetterStrip letters={p.letters} me={cardMe(p, data.view.fx)} />
			</div>
		{/if}
		<div class="feed">
			{#each data.feed as line (line.id)}
				<div class="line {line.kind}"><span class="tiny muted mono">{new Date(line.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span><br />{line.text}</div>
			{:else}
				<p class="tiny muted">Nothing yet. Go and do something.</p>
			{/each}
		</div>
	</div>

	<div class="card stack" style="gap: 8px">
		<h3>🔐 Account</h3>
		{#if data.viaGoogle}
			<!-- no password to change: Google is the way in (a password is not offered here) -->
			<p class="small" data-google-account>Signed in with Google. This account has no password, so nothing to change: you log in with <b>Continue with Google</b>. Lost a phone? <a href="/logout">Log out everywhere</a>.</p>
		{:else}
			<form method="POST" action="?/password" use:enhance={safe({ reset: true })} class="stack" style="gap: 6px">
				<input name="current" type="password" autocomplete="current-password" aria-label="Current password" placeholder="Current password" required />
				<input name="next" type="password" autocomplete="new-password" minlength="8" aria-label="New password" placeholder="New password (8+ characters)" required />
				<button class="btn sm">Change password</button>
			</form>
			<p class="tiny muted">Changing it logs out every other device. Lost a phone? <a href="/logout">Log out everywhere</a>.</p>
		{/if}
		<p class="tiny muted"><a href="/terms">Terms</a> · <a href="/privacy">Privacy: what we keep, and how to delete your account</a> · <a href="/credits">Sound credits</a></p>
	</div>

	{#if houseCount && p.phase !== 'done'}<p class="tiny muted" data-startover-houses>Starting over? Your {houseCount === 1 ? 'house stays' : `${houseCount} houses stay`} in the old life. The family has already shared {houseCount === 1 ? 'it' : 'them'}.</p>{/if}
	<div class="row between">
		{#if p.phase === 'done'}
			<ActForm type="" action="?/newLife" cls="btn primary" label="Start a new life" confirmText="Tap again: new life, old score gone" />
		{:else}
			<ActForm type="" action="?/newLife" params={{ sure: 1 }} cls="btn ghost sm" label="Start over" confirmText={houseCount ? `Tap again: your ${houseCount === 1 ? 'house stays' : `${houseCount} houses stay`} in the old life` : 'Tap again: this life ends, score gone'} title={houseCount ? `Your ${houseCount === 1 ? 'house stays' : `${houseCount} houses stay`} in the old life. The family has already shared ${houseCount === 1 ? 'it' : 'them'}.` : 'Begin again in your birth city. Your look, squad and sea plots come with you.'} />
		{/if}
		<form method="POST" action="/logout"><button class="btn ghost sm">Log out</button></form>
	</div>

	<!-- which build this is (update 3: "how will I know the update is live"): the build's own time, in Lagos time -->
	<p class="tiny muted version" data-version={version}>
		Japa · updated {updatedLabel(version)} Lagos time{' '}
		<button type="button" class="linkish" onclick={() => window.dispatchEvent(new CustomEvent('japa:whatsnew'))}>What's new ›</button>
	</p>
</div>

<style>
	/* not yet earned: readable (full opacity, muted ink), just quieter than the earned ones */
	.chip.locked { color: var(--muted); background: transparent; border-style: dashed; }
	.version { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 0 6px; text-align: center; margin: 4px 0 0; }
	.version .linkish { appearance: none; background: none; border: 0; padding: 0 6px; min-height: 44px; font: inherit; font-weight: 700; color: var(--lagoon); cursor: pointer; }
	.houses { text-decoration: none; color: inherit; padding: 8px 10px; border-radius: 10px; background: var(--bg-2); border: 1px solid var(--line); }
	/* Work: three switches, 44 px and up, on and off in words as well as the knob */
	.work .sw { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 56px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg-2); color: var(--fg); font: inherit; text-align: left; cursor: pointer; }
	.work .sw:disabled { opacity: 0.6; }
	.work .swt { flex: 1; min-width: 0; display: grid; gap: 2px; }
	.work .track { position: relative; flex: none; width: 36px; height: 22px; border-radius: 999px; background: #64748b; }
	.work .track i { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: left 0.15s; }
	.work .sw[aria-checked='true'] .track { background: var(--accent); }
	.work .sw[aria-checked='true'] .track i { left: 16px; }
	.work .st { flex: none; min-width: 26px; font-weight: 700; font-size: 0.85rem; }
	.work .sw:focus-visible { outline: 3px solid var(--lagoon); outline-offset: 2px; }
	@media (prefers-reduced-motion: reduce) { .work .track i { transition: none; } }
</style>
