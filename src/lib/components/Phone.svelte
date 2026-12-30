<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import ActForm from '#lib/components/ActForm.svelte';
	import Portrait from '#lib/components/Portrait.svelte';
	import BankStatement from '#lib/components/bank/BankStatement.svelte';
	import ShadyApp from '#lib/components/ShadyApp.svelte';
	import { phoneAppsFor, type PhoneApp } from '#lib/game/phone.ts';
	import { fmtMoney as rawMoney } from '#lib/game/engine.ts';
	import { showCash } from '#lib/game/origins.ts';
	import { CAMPUS, EMBASSY, ITEMS, NG_CITY_INFO, NG_JOBS } from '#lib/game/config.ts';
	import { PLACE_BY_ID } from '#lib/game/places.ts';
	import type { PlayerState } from '#lib/game/types.ts';
	import { isNgCity } from '#lib/game/types.ts';
	import { inertOthers, moveFocus, safe, setShortcuts, shortcutsOn } from '#lib/components/ui.ts';
	import { adOnScreen } from '#lib/components/adBeacon.ts';
	import { page } from '$app/state';
	import { UNREAD_EVENT, badgeText, openProfile } from '#lib/components/chat/chat.ts';
	import type { UnreadCounts } from '#lib/sim/contract.ts';
	import { quitLine } from '#lib/client/shiftWords.ts';

	let { player, open, onclose, start = null }: { player: PlayerState; open: boolean; onclose: () => void; /** a screen to open on (the visa desk's "your statement" link) */ start?: PhoneApp['screen'] | null } = $props();
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? player.origin : 'NG');

	type Data = {
		now: number;
		dms: { handle: string; city: string; at: number; look: import('#lib/game/avatar.ts').Look | null }[];
		squad: { name: string; code: string; members: { handle: string; city: string; score: number; lastTickAt: number }[] } | null;
		relations: { id: number; kind: string; handle: string }[];
		money: { id: number; naira: number; note: string; handle: string }[];
		abroad: { handle: string; city: string; lastTickAt: number }[];
		boards: { id: number; advertiser: string; headline: string; imageUrl: string | null; city: string }[];
		jobs: { key: string; name: string; emoji: string; place: string; pay: number; title: string; needs: string[] }[];
		nextDrop: number;
	};
	let data = $state<Data | null>(null);
	let screen = $state<PhoneApp['screen'] | null>(null);
	let title = $state('');
	/** the bank's printed statement is showing: Back and Escape close it before they leave the app */
	let bankCard = $state(false);
	let clock = $state('');
	const apps = $derived(phoneAppsFor(player.city));
	const ng = $derived(isNgCity(player.city));
	const badge = $derived((data?.relations.length ?? 0) + (data?.money.length ?? 0));
	/** the Messages tile: the same unread count as the nav's Chats tab (DMs + squad), a dot for requests */
	let freshUnread = $state<UnreadCounts | null>(null);
	const loadUnread = $derived((page.data as { chat?: UnreadCounts }).chat ?? null);
	$effect(() => {
		if (loadUnread) freshUnread = null;
	});
	const unread = $derived(freshUnread ?? loadUnread);
	$effect(() => {
		const on = (e: Event) => {
			const d = (e as CustomEvent<UnreadCounts>).detail;
			if (d && typeof d.total === 'number') freshUnread = d;
		};
		window.addEventListener(UNREAD_EVENT, on);
		return () => window.removeEventListener(UNREAD_EVENT, on);
	});
	/** the Houses tile: a quit notice running, or a piece the landlord is holding "for the balance" (PROPERTY-SPEC §2.1) */
	const housesBadge = $derived(Object.values(player.leases ?? {}).filter((l) => l?.notice && l.arrears > 0).length + (player.held && player.held.until > Date.now() ? 1 : 0));

	let loading = false;
	function load() {
		if (loading) return;
		loading = true;
		fetch('/api/phone').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) data = j; }).catch(() => {}).finally(() => (loading = false));
	}
	/** apply the action result in place: the phone sits on every /play page and must not navigate the host away from its query string */
	const stay = safe({ navigate: false, after: load });

	// jobs: real item names, where to buy them, and why you cannot take one yet
	const waived = $derived(player.uni?.done ? (CAMPUS.depts[player.uni.dept]?.waives ?? []) : []);
	const missingFor = (needs: string[]) => needs.filter((n) => !player.items.includes(n) && !waived.includes(n));
	const soldAt = (item: string) => (ITEMS[item]?.shop ?? []).map((id) => PLACE_BY_ID(player.city, id)?.name).filter(Boolean)[0] ?? '';
	const itemName = (k: string) => ITEMS[k]?.name ?? k;
	/** switching jobs names what you lose, as shifts (WORK-SPEC §5.3); no job switch on shift (§6.12) */
	const quits = $derived(player.job && Object.hasOwn(NG_JOBS, player.job) ? quitLine(player, NG_JOBS[player.job].name) : '');

	// a real modal: focus moves in, the page behind is inert, focus comes back on close
	let phoneEl = $state<HTMLElement | null>(null);
	let keysOn = $state(true);
	$effect(() => {
		if (!open) return;
		keysOn = shortcutsOn();
		const release = inertOthers(['.hudwrap', 'main', '.nav']);
		const restore = moveFocus(phoneEl?.querySelector<HTMLElement>('.app') ?? phoneEl);
		return () => {
			release();
			queueMicrotask(restore);
		};
	});
	function tickClock() {
		const d = new Date(Date.now() + 3_600_000);
		let h = d.getUTCHours();
		const ap = h >= 12 ? 'PM' : 'AM';
		h = h % 12 || 12;
		clock = `${h}:${String(d.getUTCMinutes()).padStart(2, '0')} ${ap}`;
	}
	$effect(() => {
		if (!open) return;
		tickClock();
		const iv = setInterval(tickClock, 15_000);
		load();
		return () => clearInterval(iv);
	});
	async function tap(app: PhoneApp) {
		// Messages is the inbox (SIM-SPEC §6.1), not a phone screen
		if (app.key === 'messages') {
			onclose();
			await goto('/play/chat');
			return;
		}
		if (app.screen) {
			screen = app.screen;
			title = app.name;
		} else if (app.href && app.external) {
			window.open(app.href(player.city), '_blank', 'noopener');
		} else if (app.href) {
			onclose();
			const href = app.href(player.city);
			await goto(href);
			// the map page may already be mounted (same route): tell it which sheet to open
			const u = new URL(href, location.origin);
			if (u.pathname === '/play' && u.searchParams.get('open')) window.dispatchEvent(new CustomEvent('japa:open', { detail: { place: u.searchParams.get('open'), tab: u.searchParams.get('tab') } }));
		}
	}
	function back() {
		if (screen === 'bank' && bankCard) {
			bankCard = false;
			return;
		}
		screen = null;
	}
	$effect(() => {
		if (!open || !start) return;
		screen = start;
		title = apps.find((a) => a.screen === start)?.name ?? '';
		bankCard = false;
	});
	function onKey(e: KeyboardEvent) {
		if (!open) return;
		const t = e.target as HTMLElement | null;
		const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
		if (e.key === 'Escape') {
			e.stopImmediatePropagation();
			if (screen) back();
			else onclose();
			return;
		}
		// swallow the page's single-letter shortcuts while the phone is up
		if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) e.stopImmediatePropagation();
	}
	$effect(() => {
		// capture phase, so the map and shortcut handlers underneath never see these keys
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	});
	const cityName = (c: string) => NG_CITY_INFO[c as keyof typeof NG_CITY_INFO]?.name ?? ({ london: 'London', toronto: 'Toronto', houston: 'Houston' } as Record<string, string>)[c] ?? c;
	const ago = (t: number) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
</script>

{#if open}
	<div class="phone-backdrop" onclick={onclose} role="presentation"></div>
	<div class="phone-wrap">
		<button class="btn sm phone-close" onclick={onclose}>✕ Close</button>
		<div class="phone" role="dialog" aria-modal="true" aria-labelledby="phone-title" bind:this={phoneEl}>
			<h2 id="phone-title" class="sr">Phone</h2>
			<div class="status"><span>{clock}</span><span class="notch"></span><span>••• 4G ▮▮▮</span></div>
			{#if !screen}
				<div class="home">
					<div class="clock">{clock.replace(/ [AP]M$/, '')}<div class="date">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' })} · {cityName(player.city)}</div></div>
					<div class="grid">
						{#each apps as app (app.key)}
							<button class="app" onclick={() => tap(app)}>
								<span class="tile" style="background: {app.bg}">{app.emoji}{#if app.key === 'family' && badge}<i class="dot">{badge}</i>{/if}{#if app.key === 'messages' && unread?.total}<i class="dot" data-messages-badge>{badgeText(unread.total)}</i>{:else if app.key === 'messages' && unread?.requests}<i class="dot pip" data-messages-dot aria-label="message requests"></i>{/if}{#if app.key === 'houses' && housesBadge}<i class="dot" data-houses-badge>{housesBadge}</i>{/if}</span>
								<span class="lbl">{app.name}{#if app.external} ↗{/if}{#if app.sub}<small>{app.sub}</small>{/if}</span>
							</button>
						{/each}
						{#each data?.boards ?? [] as b (b.id)}
							<a class="app" href="/ad/{b.id}" target="_blank" rel="nofollow sponsored" use:adOnScreen={b.id}>
								<span class="tile" style="background: #fff; color: #1d2433">{#if b.imageUrl}<img src={b.imageUrl} alt="" />{:else}📣{/if}<i class="new">NEW</i></span>
								<span class="lbl">{b.advertiser}</span>
							</a>
						{/each}
					</div>
					<div class="dock"><span class="tiny">Sponsored apps come from live billboards. <a href="/advertise" style="color: #fff">Book one</a></span></div>
				</div>
			{:else}
				<div class="screen">
					<div class="shead"><button class="back" onclick={back} aria-label="Back">‹</button><h3>{title}</h3></div>
					<div class="sbody">
						{#if screen === 'contacts'}
							<div class="list">
								{#if player.partner}<a class="item" href="/u/{player.partner.handle}" onclick={(e) => { onclose(); openProfile(player.partner!.handle, e); }}><span class="av">💘</span><div class="grow"><p><b>@{player.partner.handle}</b></p><p class="tiny muted">{player.partner.status}</p></div></a>{/if}
								{#each data?.squad?.members ?? [] as m (m.handle)}
									{#if m.handle !== player.handle}<a class="item" href="/u/{m.handle}" onclick={(e) => { onclose(); openProfile(m.handle, e); }}><span class="av">👥</span><div class="grow"><p><b>@{m.handle}</b></p><p class="tiny muted">{data?.squad?.name} · {cityName(m.city)} · {ago(m.lastTickAt)}</p></div></a>{/if}
								{/each}
								{#each data?.dms ?? [] as d (d.handle)}
									<a class="item" href="/u/{d.handle}" onclick={(e) => { onclose(); openProfile(d.handle, e); }}><Portrait look={d.look} size={38} handle={d.handle} /><div class="grow"><p><b>@{d.handle}</b></p><p class="tiny muted">{cityName(d.city)}</p></div></a>
								{/each}
								{#if !player.partner && !data?.squad && !data?.dms.length}<p class="tiny muted">Empty. Join a squad in Chat, or knock on somebody's door.</p>{/if}
							</div>
						{:else if screen === 'jobs'}
							{#if ng}
								<p class="tiny muted">{player.job ? `Current: ${data?.jobs.find((j) => j.key === player.job)?.name ?? player.job} · level ${player.jobLevel}` : 'No job yet. Pick one; your shift is at that place.'}</p>
								<div class="list">
									{#each data?.jobs ?? [] as j (j.key)}
										{@const missing = missingFor(j.needs)}
										{@const minVibes = NG_JOBS[j.key]?.minVibes ?? 0}
										<div class="item"><span class="av">{j.emoji}</span><div class="grow"><p><b>{j.name}</b> <span class="tiny muted">{PLACE_BY_ID(player.city, j.place)?.name ?? j.place}</span></p><p class="tiny muted">{j.title !== j.name ? `${j.title} · ` : ''}{fmtMoney(j.pay, 'NGN')}/shift{minVibes ? ` · vibes ${minVibes}+ to work` : ''}</p>{#if missing.length}<p class="tiny bad">Needs {missing.map((m) => `${itemName(m)}${soldAt(m) ? ` (${soldAt(m)})` : ''}`).join(', ')}</p>{/if}</div>{#if player.job === j.key}<span class="chip good">yours</span>{:else}<ActForm type="takeJob" params={{ key: j.key }} cls="btn sm" label={missing.length ? 'Locked' : 'Take'} confirmText={quits} disabled={missing.length > 0 || !!player.shift} title={player.shift ? 'Clock out first' : missing.length ? `Needs ${missing.map(itemName).join(', ')}` : undefined} />{/if}</div>
									{/each}
								</div>
							{:else}
								<p class="small">Abroad you pick up shifts at the places on the map: warehouses, care homes, shops, and your career if you brought one.</p>
								<a class="btn primary block" href="/play" onclick={onclose}>Open the map</a>
							{/if}
						{:else if screen === 'bank'}
							<BankStatement {player} {stay} bind:cardOpen={bankCard} {onclose} />
						{:else if screen === 'family'}
							{#if player.partner}<p class="small">{player.partner.status === 'married' ? '💒 Married to' : player.partner.status === 'engaged' ? '💍 Engaged to' : '💘 Dating'} <a href="/u/{player.partner.handle}" onclick={onclose}>@{player.partner.handle}</a></p>{:else}<p class="tiny muted">Single. Ask someone out from their profile.</p>{/if}
							{#each data?.relations ?? [] as r (r.id)}
								<div class="item"><div class="grow"><p class="small"><b>@{r.handle}</b> wants to {r.kind === 'date' ? 'date you' : r.kind === 'engage' ? 'put a ring on it' : 'marry you'}.</p></div><form method="POST" action="?/social" use:enhance={stay} class="row" style="gap: 4px"><input type="hidden" name="kind" value="answer" /><input type="hidden" name="relation" value={r.id} /><button class="btn sm primary" name="accept" value="1">Yes</button><button class="btn sm" name="accept" value="0">No</button></form></div>
							{/each}
							{#each data?.money ?? [] as m (m.id)}
								<div class="item"><div class="grow"><p class="small"><b>@{m.handle}</b> asks for ₦{m.naira.toLocaleString()}</p><p class="tiny muted">"{m.note}"</p></div><form method="POST" action="?/social" use:enhance={stay} class="row" style="gap: 4px"><input type="hidden" name="kind" value="answerMoney" /><input type="hidden" name="request" value={m.id} /><button class="btn sm primary" name="send" value="1">Send</button><button class="btn sm" name="send" value="0">Managing</button></form></div>
							{/each}
							{#if !data?.relations.length && !data?.money.length}<p class="tiny muted">No requests. The group chat is quiet. Suspicious.</p>{/if}
						{:else if screen === 'embassy'}
							<div class="card" style="padding: 10px"><p class="small"><b>Next embassy day</b></p><p>{data ? new Date(data.nextDrop).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', hour12: true, timeZone: 'Africa/Lagos' }) : '…'} Lagos time</p><p class="tiny muted">{EMBASSY.names.join(' and ')}, {EMBASSY.hour} am. Every pending decision drops at once.</p></div>
							{#if player.plan}<p class="small">Your plan: <b>{player.plan.dest.toUpperCase()}</b> · {player.plan.route} · visa {player.plan.visa}</p>{:else}<p class="tiny muted">No plan yet. Pick a country at the Japa desk.</p>{/if}
							<a class="btn primary block" href="/play/japa" onclick={onclose}>Open the Japa desk</a>
						{:else if screen === 'police'}
							<p class="tiny muted">Suspect somebody travelled on a borrowed bank statement? Open their profile and report. True report: ₦200,000 bounty. False: ₦50,000 fine.</p>
							<div class="list">
								{#each data?.abroad ?? [] as a (a.handle)}
									<a class="item" href="/u/{a.handle}" onclick={onclose}><span class="av">🛂</span><div class="grow"><p><b>@{a.handle}</b></p><p class="tiny muted">{cityName(a.city)} · seen {ago(a.lastTickAt)}</p></div><span class="chip">Report</span></a>
								{:else}
									<p class="tiny muted">Nobody abroad yet. Be the first; then watch your back.</p>
								{/each}
							</div>
						{:else if screen === 'shady'}
							<ShadyApp {player} {onclose} />
						{:else if screen === 'settings'}
							<div class="list">
								<a class="item" href="/play/me" onclick={onclose}><span class="av">🔔</span><div class="grow"><p><b>Notifications</b></p><p class="tiny muted">Energy full, decisions, DMs</p></div></a>
								<a class="item" href="/play/me" onclick={onclose}><span class="av">🧍</span><div class="grow"><p><b>Your look</b></p><p class="tiny muted">Body, hair, outfit</p></div></a>
								<a class="item" href="/sponsors" onclick={onclose}><span class="av">🤝</span><div class="grow"><p><b>Sponsors</b></p><p class="tiny muted">Who is on the billboards</p></div></a>
							</div>
							<!-- owner decision 5: verified owners' houses are on the map by default; this is the opt-out (houseSettings) -->
							<form method="POST" action="?/act" use:enhance={stay} class="item" style="margin: 0" data-house-pins>
								<input type="hidden" name="type" value="houseSettings" />
								<input type="hidden" name="hide" value={player.hideHouses ? 'false' : 'true'} />
								<span class="av">📍</span>
								<label class="grow" style="margin: 0; cursor: pointer; color: inherit" for="house-pins"><b style="color: #1d2433">Show my houses on the map and my profile</b><br /><span class="tiny muted">{(player.props ?? []).length ? 'Pins, the stencil and the TO LET board. Never the money.' : 'When you own one. Never the money.'}</span></label>
								<input id="house-pins" type="checkbox" checked={!player.hideHouses} onchange={(e) => e.currentTarget.form?.requestSubmit()} style="width: auto; min-height: 0" />
							</form>
							<label class="item" style="margin: 0; cursor: pointer"><span class="av">⌨️</span><span class="grow"><b style="color: #1d2433">Keyboard shortcuts</b><br /><span class="tiny muted">Single keys like J, S, 1–9 on desktop</span></span><input type="checkbox" checked={keysOn} onchange={(e) => { keysOn = e.currentTarget.checked; setShortcuts(keysOn); }} style="width: auto; min-height: 0" /></label>
							<form method="POST" action="/logout" style="margin-top: 10px"><button class="btn ghost block">Log out</button></form>
							<p class="tiny muted" style="text-align: center">Japa · nothing here has real-world value.</p>
						{/if}
					</div>
				</div>
			{/if}
			<div class="homebar"><button onclick={screen ? back : onclose} aria-label="Home"></button></div>
		</div>
	</div>
{/if}

<style>
	.phone-backdrop { position: fixed; inset: 0; background: rgba(13, 18, 28, 0.55); backdrop-filter: blur(6px); z-index: 70; }
	.phone-wrap { position: fixed; inset: 0; z-index: 71; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; pointer-events: none; }
	.phone-close { pointer-events: auto; align-self: flex-end; margin-right: 16px; background: #fff; }
	.phone { pointer-events: auto; position: relative; width: min(392px, 100vw - 20px); height: min(800px, 100dvh - 70px); border-radius: 46px; background: #0b1020; padding: 10px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5), inset 0 0 0 2px #2b3144; display: flex; flex-direction: column; overflow: hidden; color: #fff; font-family: var(--font-body, inherit); }
	.status { display: flex; justify-content: space-between; align-items: center; padding: 8px 18px 0; font-size: 0.78rem; font-weight: 700; }
	.notch { width: 110px; height: 26px; background: #000; border-radius: 999px; }
	.home { flex: 1; min-height: 0; border-radius: 36px; background: linear-gradient(170deg, #1d2b6b 0%, #4c1d95 35%, #db2777 70%, #f59e0b 100%); margin-top: 8px; padding: 18px 14px 28px; display: flex; flex-direction: column; overflow: auto; }
	.clock { font-family: var(--font-display, inherit); font-size: 2.6rem; font-weight: 700; line-height: 1; }
	.clock .date { font-size: 0.8rem; font-weight: 600; opacity: 0.9; margin: 6px 0 12px; }
	.grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 8px; padding-bottom: 8px; }
	.app { background: none; border: 0; padding: 0; color: #fff; display: flex; flex-direction: column; align-items: center; gap: 6px; cursor: pointer; text-decoration: none; font: inherit; }
	.tile { position: relative; width: 56px; height: 56px; border-radius: 17px; display: grid; place-items: center; font-size: 1.75rem; box-shadow: 0 6px 16px rgba(0, 0, 0, 0.25); }
	.tile img { width: 100%; height: 100%; object-fit: cover; border-radius: inherit; } /* rounded without clipping the NEW badge */
	.lbl { font-size: 0.72rem; font-weight: 600; text-align: center; line-height: 1.15; max-width: 100%; overflow-wrap: anywhere; }
	.lbl small { display: block; font-size: 0.75rem; font-weight: 600; opacity: 0.8; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
	.dot { position: absolute; top: -6px; right: -6px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px; background: #ef4444; color: #fff; font-size: 0.75rem; font-weight: 800; font-style: normal; display: grid; place-items: center; border: 2px solid rgba(255,255,255,0.9); }
	.dot.pip { min-width: 14px; width: 14px; height: 14px; padding: 0; top: -3px; right: -3px; background: #25d366; }
	.new { position: absolute; top: -8px; right: -8px; background: #f43f5e; color: #fff; font-size: 0.68rem; font-weight: 800; font-style: normal; padding: 2px 6px; border-radius: 999px; letter-spacing: 0.04em; }
	.dock { margin-top: auto; padding-top: 14px; text-align: center; opacity: 0.85; }
	.screen { flex: 1; border-radius: 36px; background: #f3f5f9; color: var(--fg, #1d2433); margin-top: 8px; display: flex; flex-direction: column; overflow: hidden; }
	.shead { display: flex; align-items: center; gap: 8px; padding: 14px 16px 8px; }
	.shead h3 { margin: 0; font-size: 1.4rem; }
	/* a 44 px thumb target; the negative margins keep the header where it was */
	.back { background: none; border: 0; font-size: 1.9rem; line-height: 1; color: #2f7de1; cursor: pointer; padding: 0; min-width: 44px; min-height: 44px; margin: -8px -6px -8px -10px; display: grid; place-items: center; }
	.sbody { flex: 1; overflow: auto; padding: 4px 14px 16px; display: flex; flex-direction: column; gap: 8px; }
	.sbody .item { display: flex; align-items: center; gap: 10px; background: #fff; border-radius: 14px; padding: 10px 12px; text-decoration: none; color: inherit; }
	.sbody .item p { margin: 0; }
	.sbody .list { display: flex; flex-direction: column; gap: 6px; }
	.av { width: 38px; height: 38px; border-radius: 50%; background: #e8eef7; display: grid; place-items: center; font-size: 1.1rem; flex: none; }
	.homebar { height: 22px; display: grid; place-items: center; }
	/* the bar is 5px; the button around it is a 44px tap target */
	.homebar button { width: 160px; height: 44px; margin: -11px 0; display: grid; place-items: center; background: transparent; border: 0; padding: 0; cursor: pointer; position: relative; z-index: 1; }
	.homebar button::before { content: ''; width: 120px; height: 5px; border-radius: 999px; background: #c7cbd6; }
</style>
