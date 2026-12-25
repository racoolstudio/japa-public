<script lang="ts">
	/**
	 * "Lift your vibes": the real ways the engine raises vibes, with their cost and effect, each a button that does it here
	 * (the same eat / leisure actions the place cards post) or takes you to the place card, whose Go does the trip. Opened
	 * (japa:vibes) by the HUD's "too low for work" banner and by the workbar's "Vibes N, need 30 to face work" button.
	 * Numbers come from ABROAD_FOOD and ABROAD_LEISURE (config.ts) for the city you are in; nothing is invented here:
	 * a nap gives energy, not mood, so it is not listed.
	 */
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Sheet from '#lib/components/Sheet.svelte';
	import { actDone, askAge, EV_VIBES, openVibes } from '#lib/components/deadEnds.ts';
	import { ABROAD_FOOD, ABROAD_LEISURE, inWindow, openAt, WORK_MIN_VIBES } from '#lib/game/config.ts';
	import { ageAnswered, fmtMoney as rawMoney, isAdult } from '#lib/game/engine.ts';
	import { showCash } from '#lib/game/origins.ts';
	import { needsAt, nearestOf, placeName } from '#lib/game/location.ts';
	import type { Action, PlayerState } from '#lib/game/types.ts';

	let { player, now }: { player: PlayerState; now: number } = $props();
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? player.origin : 'NG');
	let open = $state(false);
	let busy = $state(false);

	type Row = {
		id: string;
		kind: 'eat' | 'leisure';
		key: string;
		name: string;
		price: number;
		vibes: number;
		cost: string;
		where: string;
		/** the place to open when it needs a trip (null: do it here or from anywhere) */
		target: string | null;
		/** a night out the player has not answered the age question for */
		askAge: boolean;
		/** why the button is grey (null: it works) */
		why: string | null;
		section: 'free' | 'eat' | 'out';
	};
	const sgn = (x: number) => (x > 0 ? `+${x}` : `−${Math.abs(x)}`);
	const wait = (ms: number) => (ms > 90 * 60_000 ? `${Math.ceil(ms / 3_600_000)} h` : `${Math.max(1, Math.ceil(ms / 60_000))} min`);

	const rows = $derived.by<Row[]>(() => {
		const t = Math.max(now, Date.now());
		const city = player.city;
		const lagosHour = Math.floor(((t + 3_600_000) % 86_400_000) / 3_600_000);
		const cell = !!player.detainedUntil && player.detainedUntil > t;
		const reach = (a: Action): { target: string | null; here: boolean; closed: boolean } => {
			let at: string[] | null = null;
			try {
				at = needsAt(player, a, t);
			} catch {
				at = null;
			}
			if (!at) return { target: null, here: true, closed: false };
			if (!at.length) return { target: null, here: false, closed: true };
			if (at.includes(player.at)) return { target: null, here: true, closed: false };
			return { target: nearestOf(player, at), here: false, closed: false };
		};
		const out: Row[] = [];
		for (const [key, f] of Object.entries(ABROAD_FOOD[city] ?? {})) {
			if (key === 'cook' || f.vibes < 3) continue;
			const r = reach({ type: 'eat', key } as Action);
			const why = player.cash < f.price ? `Need ${fmtMoney(f.price, player.currency)}` : r.closed ? 'Closed now' : r.target && cell ? 'In a cell' : null;
			out.push({ id: `eat:${key}`, kind: 'eat', key, name: f.name, price: f.price, vibes: f.vibes, cost: `${fmtMoney(f.price, player.currency)} · ${sgn(f.vibes)}✨ ${sgn(f.belle)}🍲`, where: r.target ? placeName(city, r.target) : 'here', target: r.target, askAge: false, why, section: 'eat' });
		}
		for (const [key, l] of Object.entries(ABROAD_LEISURE[city] ?? {})) {
			if (l.vibes <= 0 || key === 'bathe' || !inWindow(l.window, t)) continue;
			if (l.adult && ageAnswered(player) && !isAdult(player, t)) continue;
			const needAge = !!l.adult && !ageAnswered(player);
			const r = reach({ type: 'leisure', key } as Action);
			const left = l.cooldownMs ? (player.cooldowns[key] ?? 0) - t : 0;
			const e = Math.max(0, -l.energy);
			const why = needAge ? null : left > 0 ? `Again in ${wait(left)}` : !openAt(l.hours, lagosHour) ? `Tonight from ${l.hours?.[0]}:00` : player.cash < l.price ? `Need ${fmtMoney(l.price, player.currency)}` : player.energy < e ? `Need ${e}⚡` : r.closed ? 'Closed now' : r.target && cell ? 'In a cell' : null;
			const bits = [l.price ? fmtMoney(l.price, player.currency) : 'free', `${sgn(l.vibes)}✨`, l.energy ? `${sgn(l.energy)}⚡` : '', l.pressure ? `${sgn(l.pressure)}📞` : ''].filter(Boolean);
			out.push({ id: `leisure:${key}`, kind: 'leisure', key, name: l.nameAt?.[player.at] ?? l.name, price: l.price, vibes: l.vibes, cost: bits.join(' · '), where: key === 'call' ? 'from anywhere' : r.target ? placeName(city, r.target) : 'here', target: r.target, askAge: needAge, why, section: l.price === 0 ? 'free' : 'out' });
		}
		// what works now first, then the most vibes, then the cheapest
		const best = (a: Row, b: Row) => Number(!!a.why) - Number(!!b.why) || b.vibes - a.vibes || a.price - b.price;
		const pick = (s: Row['section'], n: number, min: number) => out.filter((x) => x.section === s && x.vibes >= min).sort(best).slice(0, n);
		// "call home" is always on the list: it works from anywhere and takes the pressure off too
		const free = pick('free', 99, 1);
		const top = free.slice(0, 4);
		const call = free.find((x) => x.key === 'call');
		if (call && !top.includes(call)) top[top.length - 1] = call;
		return [...top, ...pick('eat', 3, 3), ...pick('out', 4, 10)];
	});
	const sections: { id: Row['section']; title: string }[] = [
		{ id: 'free', title: 'Free: call home, pray, a bit of gist' },
		{ id: 'eat', title: 'Eat something nice' },
		{ id: 'out', title: 'Go out' }
	];
	const gap = $derived(Math.max(0, WORK_MIN_VIBES - Math.floor(player.vibes)));

	$effect(() => {
		const on = () => (open = true);
		window.addEventListener(EV_VIBES, on);
		return () => window.removeEventListener(EV_VIBES, on);
	});
	function close() {
		open = false;
	}
	/** a place that needs a trip: the existing place card and its Go */
	function goPlace(id: string) {
		close();
		if (page.route.id === '/play') window.dispatchEvent(new CustomEvent('japa:open', { detail: { place: id, tab: null } }));
		else void goto(`/play?open=${id}`);
	}
	function answerAge() {
		close();
		// back to this list once it is answered
		askAge(openVibes);
	}
	const done = async (ok: boolean) => {
		if (ok) close();
	};
</script>

<Sheet title="Lift your vibes" {open} onclose={close}>
	<div class="stack" style="gap: 10px" data-vibes-sheet>
		<p class="small"><b>✨ Vibes {Math.floor(player.vibes)}.</b> {gap > 0 ? `Work needs ${WORK_MIN_VIBES}: ${gap} to go.` : `You are over the ${WORK_MIN_VIBES} that work needs.`} These are the ways to lift them, with what each costs.</p>
		{#each sections as s (s.id)}
			{@const list = rows.filter((r) => r.section === s.id)}
			{#if list.length}
				<h3 style="margin: 4px 0 0">{s.title}</h3>
				<div class="list">
					{#each list as r (r.id)}
						<div class="item" data-vibes-row={r.key}>
							<div class="grow">
								<p><b>{r.name}</b>{#if player.vibes + r.vibes >= WORK_MIN_VIBES && gap > 0}{' '}<span class="chip good">gets you to work</span>{/if}</p>
								<p class="tiny muted">{r.cost} · {r.where}</p>
							</div>
							{#if r.askAge}
								<button type="button" class="btn sm" onclick={answerAge} data-vibes-age>Answer the age question</button>
							{:else if r.target}
								<button type="button" class="btn sm primary" disabled={!!r.why} title={r.why ?? undefined} onclick={() => r.target && goPlace(r.target)} data-vibes-go={r.target}>{r.why ?? 'Go ›'}</button>
							{:else}
								<form method="POST" action="/play?/act" style="display: contents" use:enhance={actDone({ busy: (b) => (busy = b), done })}>
									<input type="hidden" name="type" value={r.kind} />
									<input type="hidden" name="key" value={r.key} />
									<button class="btn sm primary" disabled={!!r.why || busy} title={r.why ?? undefined} data-vibes-do={r.key}>{r.why ?? (r.kind === 'eat' ? 'Eat' : 'Do it')}</button>
								</form>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		{/each}
		{#if (player.hygiene ?? 70) < 25}<p class="tiny muted">Your hygiene is low, so vibes are falling twice as fast. Bathe at home first.</p>{/if}
		<p class="tiny muted">A nap gives energy, not mood. Family pressure above 80 drains vibes, so calling home helps twice.</p>
	</div>
</Sheet>
