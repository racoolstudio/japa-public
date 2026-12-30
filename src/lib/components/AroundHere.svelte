<script lang="ts" module>
	import { ABROAD_FOOD, ABROAD_JOBS, ABROAD_LEISURE, ITEMS, NG_JOBS } from '#lib/game/config.ts';
	import { WARDROBE } from '#lib/game/avatar.ts';
	import { PLACES } from '#lib/game/places.ts';
	import { roadKm } from '#lib/game/location.ts';
	import { LOT_CATS, lotName, lotOffer, lotOpen, lotOpensText, lotsOf, type Lot } from '#lib/game/lots.ts';
	import type { City, PlayerState } from '#lib/game/types.ts';
	import type { PlaceActivity } from '#lib/sim/placeChat.ts';

	export type AroundFilter = 'food' | 'pharmacy' | 'clinic' | 'bank' | 'worship' | 'groom' | 'laundry' | 'shops' | 'homes' | 'jobs';
	export const AROUND_FILTERS: readonly { key: AroundFilter; label: string }[] = [
		{ key: 'food', label: '🍲 Food' },
		{ key: 'pharmacy', label: '💊 Pharmacy' },
		{ key: 'clinic', label: '🩺 Clinic' },
		{ key: 'bank', label: '🏦 Bank' },
		{ key: 'worship', label: '🙏 Worship' },
		{ key: 'groom', label: '💈 Barber and salon' },
		{ key: 'laundry', label: '🧺 Laundry' },
		{ key: 'shops', label: '🛍️ Shops' },
		{ key: 'homes', label: '🏠 Homes' },
		{ key: 'jobs', label: '📋 Jobs' }
	];
	/** "within 1.5 km first, then Further" (CITY-ALIVE-SPEC §8) */
	export const NEAR_KM = 1.5;

	const lc1 = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
	/**
	 * A lot's hours now, as the card and the rows say them (§2.6, §9 A): "Open till 21:00", "Closed · opens 08:00",
	 * "Open 24 hours" (a hotel); null for homes (no hours). Local time of the city (lots.ts lotOpensText).
	 */
	export function lotStatus(lot: Lot, now: number): { open: boolean; text: string; short: string } | null {
		if (LOT_CATS[lot.cat].residential) return null;
		const open = lotOpen(lot, now);
		const says = lotOpensText(lot, now);
		if (open) return { open, text: says, short: lc1(says) };
		return { open, text: `Closed · ${lc1(says)}`, short: `closed, ${lc1(says)}` };
	}

	export interface AroundRow {
		id: string;
		emoji: string;
		name: string;
		/** 'pharmacy', 'food', 'home' */
		kind: string;
		district: string;
		km: number;
		/** null: no hours (a venue, a home) */
		open: boolean | null;
		hours: string;
		lot: boolean;
		tags: Set<AroundFilter>;
	}
	const own = <T,>(t: Record<string, T> | undefined, k: string): T | undefined => (t && Object.hasOwn(t, k) ? t[k] : undefined);

	function venueTags(city: City, id: string, widgets: readonly string[]): Set<AroundFilter> {
		const t = new Set<AroundFilter>();
		if (id === 'home') return t.add('homes');
		const food = ABROAD_FOOD[city] ?? {};
		if (Object.values(food).some((f) => f.places.includes(id))) t.add('food');
		const lei = ABROAD_LEISURE[city] ?? {};
		for (const [k, l] of Object.entries(lei)) {
			if (!l.places.includes(id)) continue;
			if (k === 'checkup') t.add('clinic');
			if (k === 'worship' || k === 'church' || k === 'jumuah') t.add('worship');
			if (k === 'freshcut') t.add('groom');
		}
		if (widgets.includes('bank')) t.add('bank');
		if (widgets.includes('cars') || widgets.includes('jets') || Object.values(ITEMS).some((it) => it.shop.includes(id)) || Object.values(WARDROBE).some((w) => (w.shops ?? []).includes(id))) t.add('shops');
		if (Object.values(NG_JOBS).some((j) => j.city === city && j.place === id) || Object.values(ABROAD_JOBS[city] ?? {}).some((j) => j.place === id)) t.add('jobs');
		return t;
	}
	function lotTags(lot: Lot): Set<AroundFilter> {
		const t = new Set<AroundFilter>();
		const def = LOT_CATS[lot.cat];
		if (def.residential) return t.add('homes');
		let o: ReturnType<typeof lotOffer> | null = null;
		try {
			o = lotOffer(lot);
		} catch {
			o = null;
		}
		const c = lot.cat;
		if ((o?.eat.length ?? 0) > 0 || c === 'eatery' || c === 'grill') t.add('food');
		if (c === 'pharmacy') t.add('pharmacy');
		if (c === 'clinic') t.add('clinic');
		if (c === 'bank' || o?.widgets.includes('bank')) t.add('bank');
		if (c === 'church' || c === 'mosque') t.add('worship');
		if (c === 'barber' || c === 'salon') t.add('groom');
		if (c === 'laundry') t.add('laundry');
		if ((o?.buy.length ?? 0) > 0 || o?.clothesAt || o?.clothesFabric || o?.furnitureAt || ['kiosk', 'market', 'phone', 'tailor', 'carLot'].includes(c)) t.add('shops');
		if ((o?.jobs.length ?? 0) > 0) t.add('jobs');
		return t;
	}

	/**
	 * Every building of the city by road distance from where you stand: the venues (Home included) and the active lots.
	 * Pure; ~150 haversines.
	 */
	export function aroundRows(p: Pick<PlayerState, 'city' | 'at'>, now: number): AroundRow[] {
		const at = p.at ?? 'home';
		const km = (id: string) => {
			try {
				return id === at ? 0 : roadKm(p.city, at, id);
			} catch {
				return Infinity;
			}
		};
		const rows: AroundRow[] = [];
		for (const v of PLACES[p.city] ?? []) {
			const tags = venueTags(p.city, v.id, v.widgets ?? []);
			// a venue's own name says what it is ('Tech hub', 'Freedom Park'): its row shows the area only (gate)
			const kind = v.id === 'home' ? 'home' : 'place';
			rows.push({ id: v.id, emoji: v.emoji, name: v.name, kind, district: v.area, km: km(v.id), open: null, hours: '', lot: false, tags });
		}
		let lots: readonly Lot[] = [];
		try {
			lots = lotsOf(p.city);
		} catch {
			lots = [];
		}
		for (const lot of lots) {
			const def = LOT_CATS[lot.cat];
			const st = lotStatus(lot, now);
			const label = def.label[lot.city];
			rows.push({
				id: lot.id,
				emoji: def.emoji,
				name: def.residential ? `${label}, ${lot.district}` : lotName(lot),
				kind: label,
				district: lot.district,
				km: km(lot.id),
				open: st ? st.open : null,
				hours: st ? st.short : '',
				lot: true,
				tags: lotTags(lot)
			});
		}
		return rows.sort((a, b) => a.km - b.km || a.name.localeCompare(b.name));
	}
	/** the kind under the name, unless the name already says it ('Compound, Yaba' is not also 'Compound · Yaba') */
	export const kindShown = (r: AroundRow) => r.kind !== 'place' && !r.name.toLowerCase().startsWith(r.kind.toLowerCase());
	/** the count on the button: other places within 1.5 km of you (where you stand is 0 km and not counted) */
	export const nearCount = (rows: readonly AroundRow[]) => rows.filter((r) => r.km > 0 && r.km <= NEAR_KM).length;
	/** the row's whole sentence for a screen reader: "Divine Favour Pharmacy, pharmacy, Surulere, 0.6 km, open till 21:00" */
	export const rowLabel = (r: AroundRow) => [r.name, kindShown(r) ? r.kind.toLowerCase() : '', r.district, r.km === 0 ? 'you are here' : Number.isFinite(r.km) ? `${r.km.toFixed(1)} km` : '', r.hours].filter(Boolean).join(', ');

	/**
	 * The city's place-chat activity (PLACE-CHAT-SPEC §3.1): GET /api/place/activity, your own city only, empty for a
	 * player under 18, null while place chats are off or the call fails (then no chat words show anywhere). Kept 60 s per
	 * page and shared by Around here, the place card and the interior's chip.
	 */
	let actCache: { at: number; v: Promise<PlaceActivity | null> } | null = null;
	export function activityNow(): Promise<PlaceActivity | null> {
		if (actCache && Date.now() - actCache.at < 60_000) return actCache.v;
		const v = fetch('/api/place/activity', { headers: { accept: 'application/json' } })
			.then((r) => (r.ok ? (r.json() as Promise<PlaceActivity>) : null))
			.then((j) => (j && typeof j === 'object' && j.talk && Array.isArray(j.recent) ? j : null))
			.catch(() => null);
		actCache = { at: Date.now(), v };
		return v;
	}
	/** places where 2+ players posted in the last 30 minutes: 💬 in Around here */
	export async function talkingNow(): Promise<Set<string>> {
		const a = await activityNow();
		return new Set((a?.recent ?? []).filter((x): x is string => typeof x === 'string'));
	}
</script>

<script lang="ts">
	/**
	 * Around here (CITY-ALIVE-SPEC §8, §9 D): the accessible path to every building. The venues and lots of the city by
	 * distance from you, within 1.5 km first, then "Further"; category chips (aria-pressed) filter it, and the nearest open
	 * one is the first row of each filter. Every row is a real button and acts like a tap on that building (§4).
	 */
	import Sheet from '#lib/components/Sheet.svelte';

	let { rows, people = {}, onpick, onclose }: { rows: readonly AroundRow[]; people?: Record<string, number>; onpick: (id: string) => void; onclose: () => void } = $props();

	let filter = $state<AroundFilter | null>(null);
	const shown = $derived(filter ? rows.filter((r) => r.tags.has(filter!)) : rows);
	/** "Nearest open" is the first row of each filter (§8): a place with no hours counts as open; homes have no hours */
	const top = $derived(filter && filter !== 'homes' ? (shown.find((r) => r.open !== false) ?? null) : null);
	const rest = $derived(top ? shown.filter((r) => r !== top) : shown);
	/** players there now; "home" counts everybody in their own homes, never at yours */
	const here = (id: string) => (id !== 'home' && Object.hasOwn(people, id) ? people[id] : 0);
	const near = $derived(rest.filter((r) => r.km <= NEAR_KM));
	const far = $derived(rest.filter((r) => r.km > NEAR_KM));
	const countOf = (f: AroundFilter) => rows.filter((r) => r.tags.has(f)).length;
	/** 💬 after the people count: the sheet asks for the city's talk itself when it opens (no sorting by it) */
	let talking = $state<Set<string>>(new Set());
	$effect(() => {
		let live = true;
		talkingNow().then((ids) => {
			if (live) talking = ids;
		});
		return () => {
			live = false;
		};
	});
	const talk = (id: string) => id !== 'home' && talking.has(id);
</script>

<Sheet title="🏙️ Around here" open={true} {onclose}>
	<div class="around" data-around>
		<div class="chips" role="group" aria-label="Show only">
			{#each AROUND_FILTERS as f (f.key)}
				{@const n = countOf(f.key)}
				{#if n}
					<button type="button" class="btn sm chipbtn {filter === f.key ? 'on' : ''}" aria-pressed={filter === f.key} data-filter={f.key} onclick={() => (filter = filter === f.key ? null : f.key)}>{f.label}</button>
				{/if}
			{/each}
		</div>
		{#snippet rowBtn(r: AroundRow)}
			<li>
				<button type="button" class="placerow" data-around-row={r.id} data-lot={r.lot ? '1' : undefined} aria-label="{rowLabel(r)}{here(r.id) ? `, ${here(r.id)} player${here(r.id) === 1 ? '' : 's'} here` : ''}{talk(r.id) ? ', people are talking there' : ''}" onclick={() => onpick(r.id)}>
					<span class="emo" aria-hidden="true">{r.emoji}</span>
					<span class="txt" aria-hidden="true">
						<span class="nm">{r.name}</span>
						<span class="sub">{kindShown(r) ? `${r.kind[0].toUpperCase()}${r.kind.slice(1)} · ` : ''}{r.district}</span>
					</span>
					<span class="meta" aria-hidden="true">
						<span class="km">{r.km === 0 ? 'You are here' : Number.isFinite(r.km) ? `${r.km.toFixed(1)} km` : ''}</span>
						{#if r.open !== null}<span class="st" class:shut={!r.open}>{r.open ? 'Open' : 'Closed'}</span>{/if}
						{#if here(r.id) || talk(r.id)}<span class="st">{#if here(r.id)}👥 {here(r.id)}{/if}{#if talk(r.id)} <span data-talk>💬</span>{/if}</span>{/if}
					</span>
				</button>
			</li>
		{/snippet}
		{#if top}
			<h3 class="sec first" data-nearest-open>Nearest open</h3>
			<ul class="rows">{@render rowBtn(top)}</ul>
		{/if}
		{#if near.length}
			<h3 class="sec">Within {NEAR_KM} km</h3>
			<ul class="rows">{#each near as r (r.id)}{@render rowBtn(r)}{/each}</ul>
		{/if}
		{#if far.length}
			<h3 class="sec">Further</h3>
			<ul class="rows">{#each far as r (r.id)}{@render rowBtn(r)}{/each}</ul>
		{/if}
		{#if !shown.length}<p class="tiny muted">Nothing like that in this city.</p>{/if}
	</div>
</Sheet>

<style>
	.around {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}
	/* the chips stay on top while the rows scroll (§9 D); they scroll sideways on a narrow phone, never the page */
	.chips {
		position: sticky;
		top: -4px;
		z-index: 2;
		display: flex;
		gap: 6px;
		overflow-x: auto;
		scrollbar-width: none;
		padding: 4px 0 8px;
		margin: 0 -4px;
		padding-left: 4px;
		padding-right: 4px;
		background: var(--bg);
	}
	.chips::-webkit-scrollbar {
		display: none;
	}
	.chipbtn {
		flex: 0 0 auto;
		min-height: 44px;
		white-space: nowrap;
	}
	.sec {
		margin: 8px 0 2px;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.placerow {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 64px;
		padding: 8px 10px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--card);
		color: var(--fg);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.placerow:focus-visible {
		outline: 3px solid var(--accent);
		outline-offset: 1px;
	}
	.emo {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 10px;
		background: var(--bg-2);
		font-size: 20px;
	}
	.txt {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.nm {
		font-weight: 700;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sub {
		font-size: 0.75rem;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sec.first {
		color: var(--fg);
	}
	.meta {
		flex: 0 0 auto;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 2px;
		font-variant-numeric: tabular-nums;
	}
	.km {
		font-weight: 700;
		font-size: 0.85rem;
	}
	.st {
		font-size: 0.7rem;
		color: var(--good, #1f9d55);
		font-weight: 600;
	}
	.st.shut {
		color: var(--muted);
	}
</style>
