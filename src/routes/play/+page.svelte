<script lang="ts">
	import type { PageProps } from './$types';
	import { page } from '$app/state';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { applyAction, deserialize, enhance } from '$app/forms';
	import { tick, untrack } from 'svelte';
	import ActForm from '#lib/components/ActForm.svelte';
	import Fold from '#lib/components/Fold.svelte';
	// the beginner guide (builder T): the first-day coach, "Show me around", trips that are visible for a few seconds
	import Coach from '#lib/components/Coach.svelte';
	import { coachSteps } from '#lib/game/guide.ts';
	import { requestTour } from '#lib/client/coach.svelte.ts';
	import { tellInstantOnce, tripsInstant, visibleMs } from '#lib/client/trips.svelte.ts';
	import { openEvent, openVibes } from '#lib/components/deadEnds.ts';
	import AvatarStage from '#lib/components/AvatarStage.svelte';
	import Billboard from '#lib/components/Billboard.svelte';
	import CityScene from '#lib/components/CityScene.svelte';
	import PlaceCard from '#lib/components/PlaceCard.svelte';
	import type VenueStageT from '#lib/components/VenueStage.svelte';
	import { autoRefusal, commuteQuote, modeShort, modeWord, nearestOf, needsAt, placeName, quoteTrips } from '#lib/game/location.ts';
	import { EV, tripMs, type ActResult, type GoMode, type Mode, type TripQuote, type TripResult } from '#lib/sim/contract.ts';
	import type { Action } from '#lib/game/types.ts';
	import Sheet from '#lib/components/Sheet.svelte';
	import Portrait from '#lib/components/Portrait.svelte';
	import RoomCard from '#lib/components/RoomCard.svelte';
	import { homePrice, itemOf, LEGACY_KEYS, type HomeItem } from '#lib/game/home.ts';
	import { checklist as roomChecklist, cookerOf, homeFx, roomView } from '#lib/game/room.ts';
	import { againIn } from '#lib/game/interiors.ts';
	import { isTyping, safe, shortcutsOn, toast } from '#lib/components/ui.ts';
	import { TIERS, WARDROBE, type Look } from '#lib/game/avatar.ts';
	import { aCareer, blessingOf, careerFamily, gambleRoom, carFlexPerDay, cgpaOf, fmtMoney as rawMoney, fromNaira, hasWinterCover, homeName, isAdult, landPlotValue, lagosDay, promoteAfter, skillLevel, studentShiftCap, termBreak } from '#lib/game/engine.ts';
	import { facedPlaces, originOf, showCash } from '#lib/game/origins.ts';
	import { degreeClass } from '#lib/game/config.ts';
	import {
		ABROAD, ABROAD_FOOD, ABROAD_HOUSING, ABROAD_JOBS, ABROAD_LEISURE, BETTING, GAMBLE, HUNT, openAt, REST, TIME, BILLBOARD_SLOTS, BUSINESSES, CAMPUS, CARS, CASINO, CRIME, CRIMES, CURRENCY, DAILY, DESTS, GOV, ITEMS, JETS, LAND, NG_CITY_INFO, NG_JOBS, NPCS, npcAround, PARTY, RADIO, SEA_PLOTS, SKILLS, STARTS, STUDY, TEST, TRAVEL, VISA, WORK_MIN_VIBES
	} from '#lib/game/config.ts';
	import { PLACES, type PlaceDef } from '#lib/game/places.ts';
	import { placeWith } from '#lib/game/phone.ts';
	import { NG_CITIES, isNgCity } from '#lib/game/types.ts';
	import { landlordOf, leaseQuote, residenceOf, satLabel, tenureOf } from '#lib/game/houses.ts';
	import { AREAS, PROPERTIES, PROPERTY } from '#lib/game/property.ts';
	import { cap1, countdown, deadline, leaveStakes, lc1, noticeParts, payable, shortHint, type HomePin } from '#lib/components/houses/fmt.ts';
	// CITY-ALIVE: every building is a place (a venue, a lot, a landmark); the lot card is the place card
	import Doorstep from '#lib/components/Doorstep.svelte';
	import AroundHere, { aroundRows, lotStatus, nearCount } from '#lib/components/AroundHere.svelte';
	// the job board loads when a lot with a board is opened (it is 10 KB of the map's first load otherwise, WORK-SPEC §10)
	import type JobBoardT from '#lib/components/JobBoard.svelte';
	import { bindHomes, isLotId, LOT, LOT_CATS, LOT_SERVICES, lotById, lotFlavour, lotKeeper, lotName, serviceFx, serviceName, servicePrice, type Lot } from '#lib/game/lots.ts';
	import { listingsFor } from '#lib/game/houses.ts';
	import { lagosWeek } from '#lib/game/money.ts';
	import { landmarksOf } from '#lib/game/geo/index.ts';
	import { offerAt, realSpot, type PlaceOffer } from '#lib/game/interiors.ts';
	import { roadKm } from '#lib/game/location.ts';
	// WORK-SPEC §7.7: the workbar's task line, the promotion credit, the switch confirm
	import { liveOffer } from '#lib/game/tasks.ts';
	import { isChatPlace } from '#lib/game/placeChat.ts';
	import { FOLLOW_EVENT, quitLine, requestOpenOnArrive, shiftWords, soonerText } from '#lib/client/shiftWords.ts';
	// WORK-SPEC §2.15: the five driving jobs play on the map (D's drive view); U mounts the shift card over it
	import { driveShift } from '#lib/game/driveCore.ts';
	// the shift card, chip and panel load when the drive view is followed (the /play first load carries none of it, §10)
	import type WorkOverlayT from '#lib/components/task/WorkOverlay.svelte';
	// SOUND (owner, 15 Oct): the 📻 radio on the map
	import RadioButton from '#lib/components/RadioButton.svelte';
	// the court: the controller is small; the justice screens load when a case exists
	import { justiceUi } from '#lib/client/justice.svelte.ts';
	import type JusticeT from '#lib/components/justice/Justice.svelte';
	import JusticeCard from '#lib/components/justice/JusticeCard.svelte';
	// the police desk in a station's place list (gc C)
	import PolicePanel from '#lib/components/PolicePanel.svelte';

	let { data }: PageProps = $props();
	const p = $derived(data.player);
	const v = $derived(data.view);
	const cur = $derived(p.currency);
	const ng = $derived(p.phase === 'ng');
	const born = $derived(originOf(p));
	/** home money outside Nigeria is still stored in naira and shown in that country's street money */
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? p.origin : 'NG');
	const places = $derived(facedPlaces(p.origin, PLACES[p.city]));
	const placePins = $derived(new Set(p.placePins ?? []));
	const placeVisits = $derived(p.placeVisits ?? {});
	const foods = $derived(ABROAD_FOOD[p.city]);
	const leisure = $derived(ABROAD_LEISURE[p.city]);
	const housing = $derived(ABROAD_HOUSING[p.city]);
	const job = $derived(p.job && ng ? NG_JOBS[p.job] : null);
	// the birth card: closable, and it steps aside once you have a job
	let welcomeClosed = $state(false);
	let blurbOpen = $state(false);
	const welcome = $derived(page.url.searchParams.get('welcome') === '1' && !welcomeClosed && !p.job);
	function closeWelcome() {
		welcomeClosed = true;
		const u = new URL(page.url.href);
		u.searchParams.delete('welcome');
		// after the router has started (this can run during hydration)
		setTimeout(() => {
			try {
				goto(u.pathname + u.search, { state: page.state, shallow: true, replace: true }).catch(() => {});
			} catch {
				/* router not ready: the card is closed anyway */
			}
		}, 0);
	}
	$effect(() => {
		// first action done: drop ?welcome=1 so a reload does not bring the card back
		if (p.job && page.url.searchParams.get('welcome') === '1' && !welcomeClosed) closeWelcome();
	});

	let open = $state<string | null>(page.url.searchParams.get('open'));
	let tabWanted = $state<string | null>(page.url.searchParams.get('tab'));
	/** a deep link asked for the list (?tab=<widget> or &list=1), not the room or the interior (CITY-ALIVE §4) */
	let listWanted = $state(!!page.url.searchParams.get('tab') || page.url.searchParams.get('list') === '1');
	const place = $derived<PlaceDef | null>(open ? (places.find((x) => x.id === open) ?? null) : null);
	// ----- lots (CITY-ALIVE §2, §3): a generic building of the map with a name, a keeper and things to do -----
	const lot = $derived<Lot | null>(open && isLotId(open) ? lotById(p.city, open) : null);
	const lotDef = $derived(lot ? LOT_CATS[lot.cat] : null);
	/** a house, compound, flats or tower: no inside, the doorstep (§3.3) */
	const lotRes = $derived(!!lotDef?.residential);
	const lotLabel = $derived(lot && lotDef ? lotDef.label[lot.city] : '');
	const lotTitle = $derived(lot && lotDef ? `${lotDef.emoji} ${lotRes ? `${lotLabel}, ${lot.district}` : lotName(lot)}` : '');
	/** what the open place offers this player (interiors.ts offerAt, CITY-ALIVE §6.3): one code path for venues and lots */
	const offer = $derived.by<PlaceOffer | null>(() => {
		if (!open || (!place && !lot) || lotRes) return null;
		try {
			return offerAt(p, open);
		} catch {
			return null;
		}
	});
	/** open or closed now, local time (§2.6) */
	const lotSt = $derived(lot ? lotStatus(lot, Math.max(v.now, Date.now())) : null);
	/** closed now: its rows are grey with "Opens 08:00"; Go still works, and the job board (a notice board) */
	const shut = $derived(!!lotSt && !lotSt.open);
	const shutLabel = $derived(shut && lotSt ? lotSt.text.replace(/^Closed · o/, 'O') : '');
	const keeper = $derived.by(() => {
		if (!lot || lotRes || shut) return null;
		try {
			const k = lotKeeper(lot, Math.max(v.now, Date.now()));
			return k && k.line ? { who: [k.title, k.name].filter(Boolean).join(' '), line: k.line } : null;
		} catch {
			return null;
		}
	});
	const own = <T,>(t: Record<string, T> | undefined, k: string): T | undefined => (t && Object.hasOwn(t, k) ? t[k] : undefined);
	/** [key, def] for the keys of `t` named in `keys`, in that order */
	const entriesOf = <T,>(t: Record<string, T> | undefined, keys: readonly string[]): [string, T][] => keys.flatMap((k) => (own(t, k) ? [[k, t![k]] as [string, T]] : []));
	/** each billboard place has its own board; elsewhere, the city's first one */
	const SLOT_AT: Record<string, string> = { airport: 'lagos_airport', danfo: 'lagos_danfo', shehu: 'abuja_shehu', aba: 'ph_aba', tube: 'london_tube', ttc: 'toronto_ttc', i10: 'houston_freeway' };
	const adSlot = $derived((place && SLOT_AT[place.id]) || (Object.keys(BILLBOARD_SLOTS).find((k) => BILLBOARD_SLOTS[k].city === p.city) ?? 'lagos_danfo'));
	// every city has a 'home' place: only this city's jobs (the Lagos creator job is not an Abuja job)
	const jobsHere = $derived(offer && ng ? entriesOf(NG_JOBS, offer.jobs) : []);
	const shiftsHere = $derived(offer && !ng ? entriesOf(ABROAD_JOBS[p.city], offer.shifts) : []);
	// a lot sells what its offer names (CITY-ALIVE §3.2): the same keys at the same prices; clothes by proxy
	const foodsHere = $derived(offer ? entriesOf(foods, offer.eat) : []);
	const leisureHere = $derived(offer ? entriesOf(leisure, offer.leisure) : []);
	const itemsHere = $derived(offer ? entriesOf(ITEMS, offer.buy) : []);
	const widgets = $derived(offer?.widgets ?? []);
	const clothesHere = $derived(offer ? entriesOf(WARDROBE, offer.clothes) : []);
	const crimesHere = $derived(offer ? entriesOf(CRIMES, offer.crimes) : []);
	/** the court holds your passport while a case runs or a warrant stands (justice.ts): no flights, no applications */
	const held = $derived(!!p.justice || !!p.warrant);
	/** the lot's paid services (§3.6), only where they have a price in your money */
	const servicesHere = $derived(offer ? offer.services.filter((u) => servicePrice(u, cur) !== null).map((u) => [u, { ...LOT_SERVICES[u], ...serviceName(u, lot?.cat) }] as const) : []);
	/** six lot services a Lagos day, all lots together (LOT.maxPerDay, on top of each service's cooldown; the server counts) */
	const errandsDone = $derived(p.cooldowns.lotDay === lagosDay(v.now) && (p.cooldowns.lotUses ?? 0) >= LOT.maxPerDay);
	/** the lot's job board sectors (§3.5) */
	const sectorsHere = $derived(offer?.sectors ?? []);
	const lagosHour = $derived(Math.floor(((v.now + 3_600_000) % 86_400_000) / 3_600_000));
	const npcsHere = $derived(offer ? entriesOf(NPCS[p.city], offer.npcs) : []);
	const gistedToday = (key: string) => (p.cooldowns[`npc:${key}`] ?? 0) === Math.floor((v.now + 3_600_000) / 86_400_000);

	let sendNaira = $state(50000);
	let stake = $state(5000);
	let betStake = $state(2000);
	let landCount = $state(1);
	let sprayAmount = $state(20000);
	const sendCost = $derived(Math.ceil(fromNaira(Math.floor(Number(sendNaira) || 0) * 100, cur, v.now) * (1 + ABROAD.sendFeePct)));
	const eventCost = $derived(p.pendingEvent ? Math.round(fromNaira(p.pendingEvent.askNaira * 100, cur, v.now) * (1 + ABROAD.sendFeePct)) : 0);
	const cooldownLeft = (key: string) => Math.max(0, (p.cooldowns[key] ?? 0) - v.now);
	const mins = (ms: number) => `${Math.ceil(ms / 60000)} min`;
	/** a stat change with its sign: +15, −8 */
	const sgn = (x: number) => (x > 0 ? `+${x}` : `−${Math.abs(x)}`);
	const passActive = $derived((p.cooldowns.passUntil ?? 0) > v.now);
	const canCareer = $derived(p.status !== 'student' && p.status !== 'none');
	// the engine's rule: 4 part-time shifts a week in term, no cap in a term break (engine.studentShiftCap)
	const onTermBreak = $derived(termBreak(p, v.now));
	const shiftCap = $derived(studentShiftCap(p, v.now));
	const destOf = $derived(p.plan ? DESTS[p.plan.dest] : null);
	const local = (naira: number) => fmtMoney(fromNaira(naira, cur, v.now), cur);
	// Wave 0.5: the Blessing card (any 7 days fill it, not in a row; nothing resets). The engine owns the card (blessingOf)
	const bless = $derived(blessingOf(p, v.now));
	// Wave 0.2: the casino and JapaBet share one daily loss cap and one cool-off; the cards say so, from config
	const gamble = $derived(gambleRoom(p, v.now));
	const detained = $derived(p.detainedUntil !== null && v.now < p.detainedUntil);
	// ----- rest: a nap now, and when the bar is full on its own -----
	const napGain = $derived(Math.min(Math.round(v.cap * REST.share), Math.max(0, Math.floor(v.cap - p.energy))));
	const napWait = $derived(cooldownLeft('rest'));
	/** the daily money hunt: looks left today (R1-40) */
	const looksLeft = $derived(HUNT.looksPerDay - (p.cooldowns.huntLookDay === lagosDay(v.now) ? (p.cooldowns.huntLooks ?? 0) : 0));
	const fullIn = $derived(p.energy >= v.cap - 1 ? 0 : ((v.cap - p.energy) / TIME.energyPerMin) * 60_000);
	const landValue = $derived(landPlotValue(p, v.now));

	// ----- the Home sheet's room card (HOME-SPEC §6.7): the same pure room.ts the server runs -----
	/** this city's room as the public sees it, its checklist and what it does for you (the server
	 *  migrated and synced the home before sending the player; same pure room.ts, same Lagos policy) */
	const myRoom = $derived.by(() => {
		try {
			const s = p;
			if (!s.rooms?.[s.city]) return null;
			const policy = data.policy?.key ?? null;
			const view = roomView(s, { now: v.now, policy });
			const cl = roomChecklist(s);
			const fx = homeFx(s, policy, v.now);
			const stats: { label: string; tone?: 'good' | 'bad' }[] = [];
			if (fx.energyCap) stats.push({ label: `+${fx.energyCap}⚡ cap`, tone: 'good' });
			if (fx.weeklyVibes) stats.push({ label: `+${Math.round(fx.weeklyVibes * 10) / 10}✨/wk`, tone: 'good' });
			if (fx.belleSlow) stats.push({ label: `hunger −${Math.round(fx.belleSlow * 100)}%` });
			if (fx.hygieneSlow) stats.push({ label: `clean +${Math.round(fx.hygieneSlow * 100)}%` });
			const here = s.pieces.filter((c) => c.city === s.city);
			const placedKeys = new Set(here.filter((c) => c.at).map((c) => c.key));
			const boxed = new Set((p.furniture ?? []).filter((k) => here.some((c) => c.key === k) && !placedKeys.has(k)));
			const inBoxes = here.filter((c) => !c.at).length;
			return { view, checklist: cl, stats, boxed, count: here.length, inBoxes, next: cl.steps.find((x) => !x.done)?.label ?? null };
		} catch {
			return null;
		}
	});
	/** where "Cook at home" cooks (update 3, real kitchens): null when there is no stove yet (the engine refuses then);
	 *  a host's stove or a corridor kitchen adds its kerosene to the price */
	const cooker = $derived.by(() => {
		try {
			return cookerOf(p, data.policy?.key ?? null, v.now);
		} catch {
			return null;
		}
	});
	/** just moved house (or city) on this page: the row you moved into and the teaser at the top of the sheet say "design it"
	 *  (the movers' toast has no button; nothing scrolls under your thumb) */
	let movedTo = $state<string | null>(null);
	let lastHome: string | null = null;
	$effect(() => {
		const k = `${p.city}:${p.housing}`;
		if (lastHome !== null && k !== lastHome) movedTo = k;
		lastHome = k;
	});
	/** the legacy quick buy (§5.7): the 13 old keys this country sells, not filtered by rank */
	const quickBuy = $derived(
		LEGACY_KEYS.map((k) => [k, itemOf(k)!, homePrice(itemOf(k)!, p.city, cur)] as const).filter((x): x is readonly [(typeof LEGACY_KEYS)[number], HomeItem, number] => x[2] !== null)
	);
	const quickFx = (f: HomeItem) => {
		const x = (p.phase === 'abroad' && f.fxAbroad) || f.fx;
		const out: string[] = [];
		if (x.sleep) out.push(`+${x.sleep}⚡ cap`);
		if (x.vibes) out.push(`+${x.vibes}✨/wk`);
		if (x.belleSlow) out.push('slower hunger');
		if (x.hs) out.push('stays cleaner');
		if (f.src) out.push(`${f.src.W} W of power`);
		return out.length ? ` · ${out.join(' · ')}` : '';
	};

	const badges = $derived<Record<string, boolean>>({
		...(job && job.city === p.city && p.energy >= job.energy ? { [job.place]: true } : {}),
		home: p.belle < 35 || p.hygiene < 30 || !bless.today,
		// only nag about IELTS once there is a plan, and about the airport once you can actually fly
		library: ng && !!p.plan && p.english < 60,
		airport: ng && p.plan?.visa === 'granted'
	});
	/** Home stays first; pinned places and regular stops then rise above the long city list. */
	const quick = $derived(
		places
			.map((place, index) => ({ place, index }))
			.sort((a, b) => {
				if (a.place.id === 'home') return -1;
				if (b.place.id === 'home') return 1;
				const pinDelta = Number(placePins.has(b.place.id)) - Number(placePins.has(a.place.id));
				if (pinDelta) return pinDelta;
				const visitDelta = (placeVisits[b.place.id] ?? 0) - (placeVisits[a.place.id] ?? 0);
				return visitDelta || a.index - b.index;
			})
			.map(({ place }) => place)
	);

	/**
	 * A tap on a place (its chip, its pill, its building, your own figure). Where you already are, it puts you straight
	 * in (C2): Home is your room (SIM-SPEC §3.6), any other place its interior (the view is 'stage' at once); elsewhere,
	 * the place card with the transport. In a cell or away for December, the sheet as before. The Home sheet (blessing,
	 * garage, rooms) stays a tap away on the Home menu chip and at /play?open=home.
	 */
	function select(k: string, from: 'map' | 'page' = 'page') {
		stageIntent = null;
		listWanted = false;
		landmark = null;
		// CITY-ALIVE §3.3, §4: the lot your home is bound to is Home; another player's home where you stand is their room
		const b = isLotId(k) ? homeLots.get(k) : undefined;
		if (b?.mine && b.residence) k = 'home';
		if (b && !b.mine && b.handle && k === here && !detained && !(onHoliday && !ng) && visitable(b.handle)) {
			open = null;
			void goto(roomOf(b.handle));
			return;
		}
		if (k === 'home' && here === 'home' && homeMenu) {
			open = null;
			void goto('/play/home');
			return;
		}
		// a stale tab (CITY-ALIVE §4, gate): "you are here" on page data older than 30 s asks the server first, so a move
		// made in another tab shows the card, never the wrong interior
		if (k === here && k !== 'home' && Date.now() - dataAt > 30_000) {
			open = null;
			void invalidateAll().then(() => {
				if (open === null) open = k;
				if (from === 'page') say(k);
			});
			return;
		}
		open = k;
		// the map says its own taps (CityScene's live line); the strip, Around here and the keys are said here
		if (from === 'page') say(k);
	}
	/** when the page last heard from the server (each load and each action's result) */
	let dataAt = Date.now();
	$effect(() => {
		void p;
		dataAt = Date.now();
	});
	/** the Home sheet itself while you are at home (a tap on Home puts you in the room) */
	function openHomeMenu() {
		stageIntent = null;
		listWanted = false;
		open = 'home';
	}
	/** another player's room (the room viewer) in this city */
	const roomOf = (handle: string) => `/u/${encodeURIComponent(handle)}/home?city=${p.city}`;
	/** their house takes visitors only when they live in it */
	const visitable = (handle: string) => others.some((o) => o.handle.toLowerCase() === handle.toLowerCase() && o.use === 'self');

	// ----- the selection, said out loud (CITY-ALIVE §8): "Selected Divine Favour Pharmacy. Pharmacy, 0.6 km, open." -----
	let announce = $state('');
	function say(k: string) {
		try {
			const km = k === here ? 0 : roadKm(p.city, here, k);
			const dist = `${km.toFixed(1)} km`;
			const l = isLotId(k) ? lotById(p.city, k) : null;
			if (l) {
				const def = LOT_CATS[l.cat];
				const st = lotStatus(l, Date.now());
				announce = `Selected ${def.residential ? `${def.label[l.city]}, ${l.district}` : lotName(l)}. ${def.label[l.city]}, ${dist}${st ? `, ${st.open ? 'open' : 'closed'}` : ''}.`;
				return;
			}
			const pl = places.find((x) => x.id === k);
			if (pl) announce = `Selected ${pl.name}. ${pl.area}, ${dist}.`;
		} catch {
			/* nothing to say */
		}
	}

	// ----- landmarks (CITY-ALIVE §3.4): an info card, the nearest venue as a link; no travel to the landmark itself -----
	let landmark = $state<string | null>(null);
	const LANDMARK_INFO: Record<string, { emoji: string; lines: [string, string] }> = {
		asoRock: { emoji: '⛰️', lines: ['Aso Villa is behind it. Nobody goes in.', 'The rock has watched every government come and go. It is not impressed.'] },
		towerBridge: { emoji: '🌉', lines: ['It lifts for tall ships. The buses wait.', 'Tourists photograph it. Londoners cross it, late for work.'] },
		cnTower: { emoji: '🗼', lines: ['You can see it from everywhere, so nobody gets lost downtown.', 'The lift to the top costs more than lunch. The view from the ground is free.'] }
	};
	const lm = $derived.by(() => {
		if (!landmark) return null;
		const l = landmarksOf(p.city).find((x) => x.name === landmark);
		if (!l) return null;
		const info = own(LANDMARK_INFO, l.kind) ?? { emoji: '📍', lines: ['A landmark.', 'You can see it from the road.'] as [string, string] };
		// the nearest venue with a real spot (not Home, not a billboard stop)
		const rad = Math.PI / 180;
		let near: PlaceDef | null = null;
		let best = Infinity;
		for (const x of places) {
			if (x.id === 'home' || (x.widgets ?? []).includes('billboard')) continue;
			const s = realSpot(p.city, x.id);
			if (!s) continue;
			const dLat = (s.lat - l.lat) * rad;
			const dLon = (s.lon - l.lon) * rad * Math.cos(l.lat * rad);
			const d = Math.hypot(dLat, dLon) * 6371;
			if (d < best) {
				best = d;
				near = x;
			}
		}
		return { name: l.name, ...info, near, km: best };
	});
	function onLandmark(name: string) {
		open = null;
		stageIntent = null;
		landmark = name;
		announce = `Selected ${name}.`;
	}

	// ----- Around here (CITY-ALIVE §8, §9 D): every building by distance, as real buttons -----
	let aroundOpen = $state(false);
	const around = $derived(aroundRows(p, v.now));
	const aroundN = $derived(nearCount(around));

	// ----- where you are, and what a tap on a place opens (SIM-SPEC §1.7, §2.8, §3.6) -----
	/** the place you are at: the server's truth (p.at), 'home' for an old save */
	const here = $derived(p.at ?? 'home');
	const onHoliday = $derived(!!v.onVacation);
	/** at home, free to go in: Home opens the room and the Home sheet has its own chip */
	const homeMenu = $derived(here === 'home' && !detained && !(onHoliday && !ng));
	/**
	 * What the open place shows: the interior when you are there ('stage'), the place card when you are not
	 * ('card'), the old sheet for Home at home, and while you are in a cell or away for December ('sheet').
	 */
	const view = $derived.by<'stage' | 'card' | 'sheet' | 'doorstep' | null>(() => {
		if (!open || (!place && !lot)) return null;
		// a house has no inside: its doorstep, wherever you are (it says why nobody travels from a cell)
		if (lotRes) return 'doorstep';
		if (detained || (onHoliday && !ng)) return 'sheet';
		if (open === here) return open === 'home' || listWanted ? 'sheet' : 'stage';
		return 'card';
	});
	/** the lot your home or another player's home is bound to (§3.3) */
	const binding = $derived.by(() => (lot ? (homeLots.get(lot.id) ?? null) : null));
	/** the doorstep travels only to a home you can stand at: theirs (to knock) or yours not lived in */
	const doorGo = $derived(view === 'doorstep' && !!binding && !(binding.mine && binding.residence) && open !== here);
	/** another player's home on this lot: their handle, look and sign (from /api/houses) */
	const doorOwner = $derived.by(() => {
		const h = binding && !binding.mine ? (binding.handle ?? '').toLowerCase() : '';
		const o = h ? others.find((x) => x.handle.toLowerCase() === h) : undefined;
		return o ? { handle: o.handle, look: o.look, sign: o.sign, use: o.use, kind: o.kind } : null;
	});
	/** your house on this lot, not where you live (where you live is Home) */
	const doorMine = $derived.by(() => {
		if (!binding?.mine || binding.residence) return null;
		const x = (p.props ?? []).find((y) => y.id === binding.propId);
		if (!x) return null;
		return { id: x.id, name: `Your ${TIER_WORD[PROPERTIES[x.key]?.tier ?? 'selfcon']}, ${AREAS[x.area]?.name ?? x.area}`, condition: Math.round(x.condition), tenant: x.units.find((u) => u.tenant)?.tenant?.name ?? null, use: x.use, listed: !!x.listing };
	});
	/** this week's houses for sale in the lot's area (the same five listings per city as the Houses app) */
	const saleNear = $derived.by(() => {
		if (!lot?.area || !isNgCity(p.city)) return 0;
		try {
			return listingsFor(p.city, lagosWeek(Math.max(v.now, Date.now()))).filter((x) => PROPERTIES[x.key]?.area === lot.area).length;
		} catch {
			return 0;
		}
	});
	const doorKm = $derived.by(() => {
		if (!lot || view !== 'doorstep') return null;
		try {
			return roadKm(p.city, here, lot.id);
		} catch {
			return null;
		}
	});
	/** the action the interior animates right away (after a go-and-do, or the shift view) */
	let stageIntent = $state<{ type: string; params: Record<string, string | number> } | null>(null);
	/** the transport the player picked on a card (remembered for the next card when it works there) */
	let pick = $state<Mode | null>(null);
	const quotes = $derived<TripQuote[]>((view === 'card' || doorGo) && open ? quoteTrips(p, open, Math.max(v.now, Date.now())) : []);
	const cardPick = $derived<Mode | null>(pick && quotes.some((q) => q.mode === pick && q.ok) ? pick : (quotes.find((q) => q.best)?.mode ?? quotes.find((q) => q.ok)?.mode ?? null));
	/** the hidden `go` field on the place's actions: the picked transport while you are not there */
	const goField = $derived<GoMode | null>(view === 'card' ? (cardPick ?? 'auto') : null);
	/**
	 * An action's form params, with `go` when it runs at a place you are not at (needsAt), and `to` (CITY-ALIVE §5.4) when
	 * the place you opened is one of the places it runs at: the trip goes to the shop you tapped, not the nearest seller.
	 */
	const g = (type: string, params: Record<string, string | number> = {}): Record<string, string | number> => {
		let at: string[] | null = null;
		try {
			at = needsAt(p, { type, ...params } as unknown as Action, Math.max(v.now, Date.now()));
		} catch {
			at = null;
		}
		// a phone action runs anywhere
		if (!at) return params;
		// the lot you opened does this but is closed now (gate, §5.4): its own trip, so the server says "closed", never a
		// trip to the nearest other seller (the rows are grey anyway; this is the stale-card case)
		if (shut && open && open !== here && goField) {
			let any: string[] | null = null;
			try {
				any = needsAt(p, { type, ...params } as unknown as Action);
			} catch {
				any = null;
			}
			if (any?.includes(open)) return { ...params, go: goField, to: open };
		}
		// not there: the picked transport first; there (or no card): where this tab thinks you are, so a stale tab is told (409)
		if (!at.includes(here) && goField) return { ...params, go: goField, ...(open && at.includes(open) ? { to: open } : {}) };
		return { ...params, at: here };
	};
	/** why nobody travels now: the engine's own words (SIM-SPEC §1.5) */
	const goBlocked = $derived.by<string | null>(() => {
		if (p.phase === 'done') return 'Your run is over. You came back for good.';
		if (detained) return `You are in a cell until ${new Date(p.detainedUntil ?? 0).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' })} Lagos time. Your legs are not.`;
		if (onHoliday) return `You are in ${homeName(p)} for December. ${cityLabel} can wait.`;
		return null;
	});
	/** PLACE-CHAT-SPEC §3.1: the card's chat words, only for a place with a chat and a player who may join place chats */
	const cardChat = $derived(open && isChatPlace(p.city, open) && isAdult(p, v.now) ? open : null);
	const cardTags = $derived.by<string[]>(() => {
		if (offer?.lot) {
			// a lot names what it sells (§9 A): "💊 Meds", "🛍️ Insurance", "📋 Job board"
			const t: string[] = servicesHere.map(([, s]) => `${s.emoji} ${s.name}`);
			for (const [, it] of itemsHere) t.push(`🛍️ ${it.name}`);
			for (const [, f] of foodsHere.slice(0, 2)) t.push(`🍲 ${f.name}`);
			for (const [key, l] of leisureHere.slice(0, 2)) t.push(`🎉 ${l.nameAt?.[lot?.id ?? ''] ?? (key === 'worship' && lot?.cat === 'mosque' ? 'Pray' : l.name)}`);
			if (clothesHere.length) t.push('👗 Clothes');
			const W: Partial<Record<string, string>> = { bank: '🏦 Bank', bet: '⚽ Bets', send: '💸 Send money', cars: '🚗 Cars', study: '📚 IELTS', police: '🚓 Police desk' };
			for (const w of widgets) if (W[w]) t.push(W[w]!);
			if (sectorsHere.length) t.push('📋 Job board');
			// a crime spot wears the 🕶️ tag first, so it is never cut off
			return crimesHere.length ? ['🕶️ Shady', ...t.slice(0, 5)] : t.slice(0, 6);
		}
		if (!place) return [];
		const t: string[] = [];
		if (jobsHere.length || shiftsHere.length) t.push('💼 Work');
		if (foodsHere.length) t.push('🍲 Food');
		if (leisureHere.length || widgets.some((w) => ['party', 'casino', 'bet', 'radio'].includes(w))) t.push('🎉 Fun');
		if (itemsHere.length || clothesHere.length || widgets.includes('cars') || widgets.includes('jets')) t.push('🛍️ Shop');
		if (crimesHere.length) t.unshift('🕶️ Shady');
		return t;
	});
	const peopleAt = (id: string) => (data as { counts?: Record<string, number> }).counts?.[id] ?? 0;

	// ----- trips (SIM-SPEC §1.8): the map plays them, then the interior opens -----
	let scene = $state<ReturnType<typeof CityScene> | null>(null);
	/** the bottom overlay stack's height: the map's OSM credit sits just above it (never under the workbar) */
	let ovBottomH = $state(0);
	let travelling = $state(false);
	/** results already handled (a Go we posted ourselves), so the form effect does not replay them */
	const handledT = new Set<number>();
	const fmtFare = (t: { fare: number; cur: TripResult['cur'] }) => (t.fare ? fmtMoney(t.fare, t.cur) : 'free');
	const tripLine = (t: TripResult) => `Travelling to ${placeName(p.city, t.to)} by ${modeWord(p, t.mode).replace(/^the /, '')}. ${fmtFare(t)}.`;
	const fire = (name: string, detail: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
	/** after a trip: the room for Home, else the interior (doing `intent` when the trip came with an action) */
	async function arrive(to: string, intent: { type: string; params: Record<string, string | number> } | null) {
		await new Promise((r) => setTimeout(r, 250));
		if (to === 'home') {
			// going Home lands you in the room (SIM-SPEC §3.6)
			await goto('/play/home');
			return;
		}
		// "Go and knock" (CITY-ALIVE §3.3): at their gate, their room opens
		const b = isLotId(to) ? homeLots.get(to) : undefined;
		if (b && !b.mine && b.handle && visitable(b.handle)) {
			if (p.at !== to) await invalidateAll();
			await goto(roomOf(b.handle));
			return;
		}
		if (p.at !== to) await invalidateAll();
		await tick();
		tabWanted = null;
		stageIntent = intent;
		open = to;
	}
	/** a trip is a short fade (the phone's Reduce motion, or Me, Trips: off); the first time in a tab it says why */
	function instantTrip() {
		const on = tripsInstant();
		if (on && tellInstantOnce()) toast('info', 'Trips are instant on this phone. Turn on animations in Me, under Trips, to watch the ride.');
		return on;
	}
	/** plays a trip that came back with an action (any button with `go`), then opens the interior with the action */
	async function playResult(f: ActResult) {
		// once per result (the form effect and the interior's own report can both bring it)
		if (handledT.has(f.t)) return;
		handledT.add(f.t);
		const t = { ...f.trip!, ms: visibleMs(f.trip!.ms) };
		travelling = true;
		open = null;
		fire(EV.trip, t);
		try {
			const out = await (scene?.playTrip(t, { reduced: instantTrip(), line: tripLine(t) }).done ?? Promise.resolve('none'));
			fire(EV.trip, null);
			if (out === 'back') return;
			const did = f.did && f.did.type !== 'go' ? f.did : null;
			await arrive(t.to, did);
		} finally {
			travelling = false;
		}
	}
	/** Go on the place card: the trip departs at once (optimistic) while the server is asked */
	async function goTo(q: TripQuote) {
		const to = open;
		if (!to || travelling) return;
		pick = q.mode;
		const t: TripResult = { from: here, to, city: p.city, mode: q.mode, km: q.km, fare: q.fare, cur: q.cur, energy: q.energy, at: Date.now(), ms: visibleMs(tripMs(q.mode, q.km)) };
		travelling = true;
		open = null;
		fire(EV.trip, t);
		const ctl = scene?.playTrip(t, { pending: true, reduced: instantTrip(), line: tripLine(t) }) ?? null;
		const body = new FormData();
		body.set('type', 'go');
		body.set('to', to);
		body.set('mode', q.mode);
		let ok = false;
		try {
			const res = await fetch('?/act', { method: 'POST', body, headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } });
			const result = deserialize(await res.text());
			const d = (result.type === 'success' || result.type === 'failure' ? result.data : null) as (ActResult & { at?: string }) | { error: string; t: number; at?: string } | null;
			if (d && typeof d.t === 'number') handledT.add(d.t);
			if (result.type === 'success') {
				ok = true;
				ctl?.confirm();
			} else {
				ctl?.refuse();
				if (result.type === 'error') toast('bad', `Server wahala (${result.status ?? 500}). Tap to retry.`, () => goTo(q));
			}
			// toasts (the trip line, or why not) come through the form result like any action
			if (result.type === 'success' || result.type === 'failure') await applyAction(result);
			else if (result.type === 'redirect') await goto(result.location);
			await invalidateAll();
		} catch {
			ctl?.refuse();
			toast('bad', 'No network. Tap to retry.', () => goTo(q));
		}
		const out = await (ctl?.done ?? Promise.resolve('none'));
		fire(EV.trip, null);
		travelling = false;
		if (ok && out !== 'back') await arrive(to, null);
	}
	// a result from any action form: a trip plays, then the interior; Clock in opens the shift view
	let lastFormT = 0;
	$effect(() => {
		const f = page.form as (ActResult & { error?: string }) | null;
		if (!f || typeof f.t !== 'number' || f.t === lastFormT) return;
		lastFormT = f.t;
		if (handledT.has(f.t)) return;
		// another tab moved you (SIM-SPEC §1.10): the server is the truth
		if (f.error) {
			if (typeof f.at === 'string' && f.at !== here) invalidateAll();
			return;
		}
		untrack(() => {
			if (f.trip) playResult(f);
			else if (f.did?.type === 'work' && f.at && f.at !== 'home') {
				// clocked in where you stand: the shift view (SIM-SPEC §2.9); a driver follows the vehicle (WORK-SPEC §2.15)
				if (driveShift(p, mapSkew)) follow();
				else {
					stageIntent = { type: 'work', params: {} };
					open = f.at;
				}
			} else if (f.did?.type === 'work' && f.at === 'home') {
				// a home job's shift view is the room (§2.9)
				goto('/play/home');
			} else if (f.did && view === 'stage' && f.at === open) stageIntent = f.did;
		});
	});
	/**
	 * The workbar's task line (WORK-SPEC §7.7): while an offer is live (or a task is open) the family's line, never "is
	 * waiting"; a tap opens the shift view with the panel open. No motion, no sound; nothing when tasks are off, the job has
	 * no tasks live, or the phone is ringing (the event card is up).
	 */
	let mapClock = $state(Date.now());
	let mapSkew = $state(0);
	$effect(() => {
		const n = v.now;
		untrack(() => (mapSkew = n - Date.now()));
	});
	$effect(() => {
		if (!p.shift) return;
		const iv = setInterval(() => (mapClock = Date.now()), 1000);
		return () => clearInterval(iv);
	});
	const offerLine = $derived.by(() => {
		const sh = p.shift;
		if (!sh || p.tasksOn === false || p.pendingEvent) return null;
		const w = shiftWords(p);
		const live = (data as { tasksLive?: string[] }).tasksLive ?? [];
		if (!w || !live.includes(w.key)) return null;
		if (!sh.tk?.open && liveOffer(sh, mapClock + mapSkew) === null) return null;
		return { emoji: w.chip.emoji, line: w.line };
	});
	function openOffer() {
		requestOpenOnArrive();
		watchShift();
	}
	/** "⭐ 1 shift sooner" on the job's workbar once a promotion credit is banked (§5.3) */
	const sooner = $derived(soonerText(p));
	/**
	 * The drive view (WORK-SPEC §2.15, §7.7): a driving shift (okada L1-4, abjKeke L1-2, the three delivery and rideshare jobs
	 * abroad) runs on the map, where CityScene drives its legs; "Watch your shift ›" follows the vehicle instead of opening the
	 * base venue, and the shift card, the task chip and the panel sit over the map. A drag stops following (CityScene says so);
	 * the workbar's button follows again. The overlay stays while a task panel is open, and 6 s after the shift ends for the
	 * end card.
	 */
	const drive = $derived(driveShift(p, mapSkew));
	let following = $state(false);
	let drivePanel = $state(false);
	let driveTail = $state(false);
	let JobBoardC = $state.raw<typeof JobBoardT | null>(null);
	let jobBoardP = false;
	$effect(() => {
		if (!sectorsHere.length || !lot || JobBoardC || jobBoardP) return;
		jobBoardP = true;
		void import('#lib/components/JobBoard.svelte').then((m) => (JobBoardC = m.default)).catch(() => { jobBoardP = false; });
	});
	let driveWork = $state<WorkOverlayT | null>(null);
	let DriveWorkC = $state.raw<typeof WorkOverlayT | null>(null);
	let driveWorkP = false;
	// the overlay's code is fetched as soon as a drive shift runs (ahead of "Watch your shift ›"), so its first sentence is not lost
	$effect(() => {
		if (!drive || DriveWorkC || driveWorkP) return;
		driveWorkP = true;
		void import('#lib/components/task/WorkOverlay.svelte').then((m) => (DriveWorkC = m.default)).catch(() => { driveWorkP = false; });
	});
	$effect(() => {
		if (drive || !following) return;
		untrack(() => {
			following = false;
			driveTail = true;
			setTimeout(() => (driveTail = false), 6000);
		});
	});
	const driveOverlay = $derived(following || drivePanel || driveTail);
	function follow() {
		open = null;
		stageIntent = null;
		following = true;
	}
	// "Follow on the map ›" from the base venue's card (requestFollow)
	$effect(() => {
		const on = () => {
			if (driveShift(p, mapSkew)) follow();
		};
		window.addEventListener(FOLLOW_EVENT, on);
		return () => window.removeEventListener(FOLLOW_EVENT, on);
	});
	/** "Watch your shift ›": the interior of your job's place, at the work slot; a driver follows the vehicle on the map */
	function watchShift() {
		// a home job (the creator) works in the room
		if (here === 'home') return void goto('/play/home');
		if (drive) return follow();
		stageIntent = { type: 'work', params: {} };
		open = here;
	}
	// the justice screens: code a case needs, so they load then, not on the map's first paint
	let JusticeC = $state.raw<typeof JusticeT | null>(null);
	let justiceLoading = false;
	$effect(() => {
		if ((p.justice || p.warrant || justiceUi.verdict) && !JusticeC && !justiceLoading) {
			justiceLoading = true;
			void import('#lib/components/justice/Justice.svelte').then((m) => (JusticeC = m.default)).catch(() => { justiceLoading = false; });
		}
	});
	// the venue stage (the interior: 3D, the spots, Walk mode) is code a place opening needs, not the map: it loads when a place
	// opens, and once the map has had a moment (so the first tap finds it), keeping /play's first load to the map
	let VenueStageC = $state.raw<typeof VenueStageT | null>(null);
	let venueMod: typeof import('#lib/components/VenueStage.svelte') | null = null;
	let venueP = false;
	function loadVenue() {
		if (VenueStageC || venueP) return;
		venueP = true;
		void import('#lib/components/VenueStage.svelte')
			.then((m) => {
				venueMod = m;
				VenueStageC = m.default;
			})
			.catch(() => {
				// (offline or a stale deploy: try again in a moment, and at once if a place is open)
				setTimeout(() => {
					venueP = false;
					if (view === 'stage' && open) loadVenue();
				}, 2000);
			});
	}
	$effect(() => {
		if (view === 'stage' && open) loadVenue();
	});
	$effect(() => {
		const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
		const t = ric ? ric(loadVenue, { timeout: 6000 }) : window.setTimeout(loadVenue, 4000);
		return () => (ric ? (window as unknown as { cancelIdleCallback(n: number): void }).cancelIdleCallback(t) : clearTimeout(t));
	});
	// the one venue renderer lives as long as this page (SIM-SPEC §9 rule 2)
	$effect(() => () => venueMod?.disposeVenueRenderer());
	// the venue opens and closes over the map (SIM-SPEC §10 EV.venue)
	let venueFired: string | null = null;
	$effect(() => {
		const pl = view === 'stage' ? open : null;
		if (pl === venueFired) return;
		venueFired = pl;
		fire(EV.venue, { place: pl });
	});
	function stageExit() {
		open = null;
		stageIntent = null;
	}
	function stageResult(r: ActResult | { error: string }) {
		if ('trip' in r && r.trip && typeof r.t === 'number') playResult(r);
	}
	/** a name on the map opens the profile sheet (SIM-SPEC §6.5) */
	const profile = (handle: string) => fire(EV.profile, { handle });

	// ----- work: say why Clock in will be refused, before the tap -----
	const lazy = $derived((p.traits ?? []).includes('lazybone'));
	const shiftEnergy = $derived(job ? Math.round(job.energy * (lazy ? 0.8 : 1)) : 0);
	const shiftPay = $derived(job ? (job.levels[p.jobLevel - 1]?.pay ?? job.levels[0].pay) : 0);
	/** where Clock in runs: your job's place (null: a home job, or a job in another city) */
	const workPlace = $derived.by<string | null>(() => {
		if (!job || job.city !== p.city) return null;
		try {
			const at = needsAt(p, { type: 'work' } as Action);
			return at?.length ? nearestOf(p, at) : null;
		} catch {
			return null;
		}
	});
	/**
	 * The commute (update 3): the workbar's Clock in shows the trip and its fare before it charges, by the cheapest
	 * sensible mode (never just the last ride-hail), and the button posts exactly that mode.
	 */
	const commute = $derived(workPlace && workPlace !== here ? commuteQuote(p, workPlace, Math.max(v.now, Date.now()), shiftEnergy) : null);
	/** the shift's pay as the workbar says it: '₦5,000', '₦5,000+' when tips vary */
	const pay = $derived(job ? `${fmtMoney(shiftPay, 'NGN')}${job.payVar ? '+' : ''}` : '');
	/** the owner's timed pay event on now (/admin/controls): said on the shift card, applied by the server at clock-in */
	const payEv = $derived(data.notice?.event ?? null);
	/** what the ride costs on the button: '₦440', '1.1 km' on foot, 'free' with a pass */
	const commuteCost = $derived(!commute ? '' : commute.mode === 'walk' ? `${commute.km.toFixed(1)} km` : commute.fare ? fmtMoney(commute.fare, commute.cur) : commute.pass ? 'free with your pass' : 'free');
	/** a fare over a third of the shift's pay asks for a second tap */
	const commuteDear = $derived(!!commute && commute.fare > shiftPay / 3);
	const workBlock = $derived.by(() => {
		if (!job) return null;
		if (job.city !== p.city) return `Your job is in ${NG_CITY_INFO[job.city].name}`;
		if (detained) return 'You are detained';
		if (p.pendingEvent) return 'Answer your phone first';
		if (p.shift) return 'Already on shift';
		if (p.vibes < WORK_MIN_VIBES) return `Vibes ${Math.floor(p.vibes)}, need ${WORK_MIN_VIBES} to face work`;
		if (job.minVibes && p.vibes < job.minVibes) return `${job.name} needs vibes ${job.minVibes}`;
		if (job.minVibes && p.hygiene < 25) return 'Bathe first';
		const e = shiftEnergy;
		if (p.energy < e) return `Need ${e}⚡, you have ${Math.floor(p.energy)}`;
		if (workPlace && workPlace !== here && !commute) {
			// no way there that leaves you the energy for the shift, or no way there at all
			const now = Math.max(v.now, Date.now());
			const any = commuteQuote(p, workPlace, now, 0);
			if (any) return `Need ${e + any.energy}⚡ with the trip, you have ${Math.floor(p.energy)}`;
			return autoRefusal(p, workPlace, now).split('. ')[0];
		}
		return null;
	});
	/** a work block the player can fix right there (fix3): low vibes open "Lift your vibes", a ringing phone opens the event */
	const workFix = $derived<'vibes' | 'event' | null>(!workBlock ? null : workBlock === 'Answer your phone first' ? 'event' : workBlock.startsWith('Vibes ') ? 'vibes' : null);
	const jobsHereNow = $derived(ng ? Object.entries(NG_JOBS).filter(([, j]) => j.city === p.city && !(j.needs?.length) && !j.minVibes).slice(0, 3) : []);

	// ----- buying: show what you are short, and confirm the big ones -----
	const shortBy = (cost: number, credit = 0) => Math.max(0, cost - credit - p.cash);
	const isBig = (cost: number, credit = 0) => cost - credit > p.cash * 0.25;
	// garage tiers by naira price, so a row says at a glance what class of car it is
	const TIER_NAMES = ['tokunbo', 'big boy', 'odogwu', 'billionaire'] as const;
	const carTier = (kobo: number) => (kobo < 5_000_000 * 100 ? 0 : kobo < 40_000_000 * 100 ? 1 : kobo < 300_000_000 * 100 ? 2 : 3);
	const carCredit = $derived(p.car ? Math.round(fromNaira(CARS[p.car].price, cur, v.now) * 0.6) : 0);
	const landCost = $derived(fromNaira(LAND.price * Math.max(1, Math.floor(Number(landCount) || 1)), cur, v.now));
	const jetCredit = $derived(p.jet ? Math.round(fromNaira(JETS[p.jet].price, cur, v.now) * 0.6) : 0);

	// ----- onboarding -----
	const cityLabel = $derived(isNgCity(p.city) ? NG_CITY_INFO[p.city].name : (Object.values(DESTS).find((d) => d.city === p.city)?.cityName ?? p.city));
	const cheapFoodPlace = $derived(Object.values(foods).sort((a, b) => a.price - b.price)[0]?.places[0] ?? 'home');
	const tutorial = $derived([
		{ done: !!p.job, text: 'Take a job', go: jobsHereNow[0]?.[1].place ?? null },
		{ done: p.shiftsWorked > 0, text: 'Finish a shift', go: job?.place ?? jobsHereNow[0]?.[1].place ?? null },
		{ done: !!p.cooldowns.ateOnce, text: 'Chop something', go: cheapFoodPlace },
		{ done: p.savings >= 10_000 * 100, text: 'Save ₦10,000 at the bank', go: placeWith(p.city, 'bank') }
	]);
	const tutorialLeft = $derived(ng && !p.cooldowns.tutorialDone);
	// the first-day coach (Coach.svelte): the steps share the checklist's ticks; a new player is one with no shift yet
	const coachList = $derived(coachSteps({ food: cheapFoodPlace, instant: tripsInstant() }));
	const coachNew = $derived(tutorialLeft && p.shiftsWorked === 0);
	const coachChecks = $derived({ job: !!p.job, shift: p.shiftsWorked > 0, ate: !!p.cooldowns.ateOnce, saved: p.savings >= 10_000 * 100 });
	const transportItem = $derived(p.city === 'houston' ? null : 'pass');
	const firstWeekAbroad = $derived(p.phase === 'abroad' && v.weeksAbroad < 1);
	let abroadHidden = $state(false);
	const abroadSteps = $derived([
		{ done: !!p.shift || p.weekShifts > 0, text: p.status === 'student' ? `Pick up a shift (max ${ABROAD.studentShiftCapPerWeek} a week on a student visa)` : 'Pick up a shift', go: Object.values(ABROAD_JOBS[p.city] ?? {}).find((j) => j.partTime)?.place ?? null },
		transportItem
			? { done: passActive, text: 'Get a transit pass', go: ITEMS.pass.shop.find((s) => places.some((x) => x.id === s)) ?? null }
			: { done: !!p.car, text: 'Get a car (Houston is not a walking city)', go: placeWith(p.city, 'cars') },
		...(ITEMS.coat.cities?.includes(p.city) ? [{ done: hasWinterCover(p), text: 'Buy a proper winter coat (or a puffer)', go: ITEMS.coat.shop.find((s) => places.some((x) => x.id === s)) ?? null }] : []),
		{ done: p.sentHomeNaira > 0, text: 'Send money home', go: placeWith(p.city, 'send') }
	]);

	// ----- the map: fade the cards while you drag, wheel the chip strip on desktop -----
	let dragging = $state(false);
	function mapDown(e: PointerEvent) {
		if ((e.target as HTMLElement).tagName === 'CANVAS') dragging = true;
	}
	$effect(() => {
		if (!dragging) return;
		const up = () => (dragging = false);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', up);
		return () => {
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', up);
		};
	});
	let strip = $state<HTMLElement | null>(null);
	$effect(() => {
		const el = strip;
		if (!el) return;
		const wheel = (e: WheelEvent) => {
			if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
			el.scrollLeft += e.deltaY;
			e.preventDefault();
		};
		el.addEventListener('wheel', wheel, { passive: false });
		return () => el.removeEventListener('wheel', wheel);
	});
	const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const nudge = (dir: number) => strip?.scrollBy({ left: dir * strip.clientWidth * 0.8, behavior: calm() ? 'auto' : 'smooth' });

	// ----- the boutique: try it on before you pay -----
	let tryOn = $state<string | null>(null);
	const tryLook = $derived.by<Partial<Look> | null>(() => {
		if (!tryOn || !p.avatar) return null;
		const it = WARDROBE[tryOn];
		if (!it) return null;
		const next: Partial<Look> = { ...p.avatar, [it.slot]: tryOn };
		if (it.slot === 'top' && !it.fabric) next.fabric = 'plain';
		return next;
	});
	$effect(() => {
		void open;
		tryOn = null;
	});

	// ----- parties: the input is naira; say what that is in your money -----
	const sprayLocal = $derived(cur === 'NGN' ? '' : `≈ ${fmtMoney(fromNaira((Number(sprayAmount) || 0) * 100, cur, v.now), cur)}`);
	// deep links: ?open=<place>&tab=<widget> from the phone, also when the map page is already mounted
	afterNavigate(({ from, to }) => {
		const q = to?.url.searchParams;
		const o = q?.get('open');
		if (!o || !q) return;
		// a navigation back to the same address (an action, a reload of the data) is not a new deep link: never let a
		// stale ?open= take you back to a place you already left (owner, 14 Oct: the mosque came back after a trip)
		if (from && from.url.search === to!.url.search) return;
		if (o === open && !q.has('tab') && !q.has('list')) return;
		open = o; tabWanted = q.get('tab') ?? null; listWanted = !!tabWanted || q.get('list') === '1'; landmark = null;
	});
	// the address bar follows the place you have open (a shallow replace: no reload, no data), so a copied link, a
	// reload or a later navigation opens what you are looking at now, not the first deep link of the visit
	$effect(() => {
		const want = open;
		setTimeout(() => {
			try {
				const u = new URL(location.href);
				if ((u.searchParams.get('open') ?? null) === (want ?? null)) return;
				if (want) u.searchParams.set('open', want);
				else u.searchParams.delete('open');
				u.searchParams.delete('tab');
				u.searchParams.delete('list');
				goto(u.pathname + u.search, { state: page.state, shallow: true, replace: true }).catch(() => {});
			} catch {
				/* router not ready yet: the next change syncs it */
			}
		}, 0);
	});
	function onOpenEvent(e: Event) {
		const d = (e as CustomEvent<{ place: string; tab: string | null }>).detail;
		if (d?.place) { open = d.place; tabWanted = d.tab; listWanted = !!d.tab; landmark = null; }
	}
	$effect(() => {
		window.addEventListener('japa:open', onOpenEvent);
		return () => window.removeEventListener('japa:open', onOpenEvent);
	});
	$effect(() => {
		const tab = tabWanted;
		if (!open || !tab) return;
		const t = setTimeout(() => document.getElementById(`widget-${tab}`)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }), 350);
		return () => clearTimeout(t);
	});
	function onKey(e: KeyboardEvent) {
		if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
		if (e.key === 'Escape') { open = null; landmark = null; aroundOpen = false; return; }
		if (!shortcutsOn()) return;
		if (e.key.toLowerCase() === 'h') { select('home'); return; }
		if (/^[1-9]$/.test(e.key)) {
			const target = quick[Number(e.key) - 1];
			if (target) select(target.id);
		}
	}
	const plotTaken = (col: number, row: number) => data.plots.find((pl) => pl.col === col && pl.row === row);
	const myBet = (fixture: number) => (p.bets ?? []).find((b) => b.fixture === fixture && b.resolvesAt > v.now);

	// ----- house pins on the map (PROPERTY-SPEC §5.2): yours, and verified owners' by area from /api/houses -----
	type OtherHouse = { handle: string; area: string; kind: string; use: string; title: string; sign: boolean; look: Look | null };
	let others = $state<OtherHouse[]>([]);
	const pinCity = $derived(p.city);
	$effect(() => {
		const c = pinCity;
		if (!isNgCity(c)) {
			others = [];
			return;
		}
		let alive = true;
		fetch(`/api/houses?city=${c}`).then((r) => (r.ok ? r.json() : [])).then((rows: OtherHouse[]) => { if (alive) others = Array.isArray(rows) ? rows.slice(0, 100) : []; }).catch(() => {});
		return () => { alive = false; };
	});
	const othersIn = (area: string) => others.filter((o) => o.area === area && o.handle.toLowerCase() !== p.handle.toLowerCase());
	const notMe = $derived(others.filter((o) => o.handle.toLowerCase() !== p.handle.toLowerCase()));
	/**
	 * Homes bound to residential lots (CITY-ALIVE §3.3, lots.ts bindHomes): yours by property id take the nearest lots of
	 * their area, then other players' (verified owners who show their house). Deterministic; the overflow stays on the pin.
	 */
	const homeLots = $derived.by(() => {
		try {
			const mine = (p.props ?? []).filter((x) => x.city === p.city).map((x) => ({ id: x.id, area: x.area, residence: p.residence?.[p.city] === x.id }));
			return bindHomes(p.city, mine, notMe.map((o) => ({ handle: o.handle, area: o.area })));
		} catch {
			return new Map<string, import('#lib/game/lotTypes.ts').HomeBinding>();
		}
	});
	const TIER_WORD = { compound: 'compound', selfcon: 'self-con', flat: 'flat' } as const;
	/** a pin on the map; `lot` when the home stands on a lot (the map draws it there, and a tap is a tap on that lot) */
	type LotPin = HomePin & { lot?: string };
	const homePins = $derived.by<LotPin[]>(() => {
		const mineLot = new Map<number, string>();
		/** other players' bound lots, per handle and area (a player may have several houses here: one pin per lot) */
		const theirLots = new Map<string, string[]>();
		const hk = (handle: string, area: string) => `${handle.toLowerCase()}|${area}`;
		for (const [id, b] of homeLots) {
			if (b.mine && typeof b.propId === 'number') mineLot.set(b.propId, id);
			else if (!b.mine && b.handle) {
				const k = hk(b.handle, lotById(p.city, id)?.area ?? '');
				theirLots.set(k, [...(theirLots.get(k) ?? []), id]);
			}
		}
		const mine: LotPin[] = (p.props ?? []).filter((x) => x.city === p.city).map((x) => ({ key: `p${x.id}`, area: x.area, name: `Your ${TIER_WORD[PROPERTIES[x.key]?.tier ?? 'selfcon']}`, mine: true, sign: x.sign, toLet: !!x.listing, ...(mineLot.has(x.id) ? { lot: mineLot.get(x.id) } : {}) }));
		const by = new Map<string, number>();
		const bound = new Set<string>();
		const theirs: LotPin[] = [];
		for (const o of notMe) {
			const l = theirLots.get(hk(o.handle, o.area))?.shift();
			if (l) {
				theirs.push({ key: `l:${l}`, area: o.area, name: `@${o.handle}`, mine: false, sign: o.sign, lot: l });
				bound.add(o.area);
			} else by.set(o.area, (by.get(o.area) ?? 0) + 1);
		}
		for (const [area, n] of by) theirs.push({ key: `a:${area}`, area, name: `${AREAS[area]?.name ?? area} · ${n}${bound.has(area) ? ' more' : ''} home${n === 1 ? '' : 's'}`, mine: false, count: n });
		return [...mine, ...theirs];
	});
	let homeArea = $state<string | null>(null);
	function openHome(h: HomePin) {
		if (h.mine) goto('/play/houses?tab=mine');
		else homeArea = h.area;
	}

	// ----- tenure on the Home sheet (PROPERTY-SPEC §5.2) -----
	const tenure = $derived(tenureOf(p, p.city));
	const leaseHere = $derived(p.leases?.[p.city] ?? null);
	const landlordHere = $derived(leaseHere ? landlordOf(leaseHere.landlord) : null);
	const residenceHere = $derived(residenceOf(p, p.city));
	const tenureLine = $derived.by(() => {
		if (residenceHere) {
			const dues = Math.round(((residenceHere.mark || 0) / (1 - PROPERTY.quickSale)) * PROPERTY.dues.weekly / 10_000) * 10_000;
			return `Owned · no rent · dues about ${fmtMoney(dues, 'NGN')}/wk${residenceHere.dues > 0 ? ` · ${fmtMoney(residenceHere.dues, 'NGN')} owed` : ''}`;
		}
		if (leaseHere && landlordHere) return `Rented from ${landlordHere.name} · ${fmtMoney(leaseHere.rent, leaseHere.cur)}/wk · ${leaseHere.paidUntil > p.rentDueAt ? `next rent ${satLabel(leaseHere.paidUntil)}` : `due ${satLabel(p.rentDueAt)}`}`;
		return "Staying at a friend's · no rent, no key, no say";
	});
	/** houses you own here and could move into (not the one you live in, not Mummy's) */
	const ownedHere = $derived((p.props ?? []).filter((x) => x.city === p.city && p.residence?.[p.city] !== x.id && x.use !== 'mummy'));
	const familyHere = $derived(ng && !!leaseHere && !leaseHere.notice && Object.values(PROPERTIES).some((d) => d.city === p.city && d.shell === leaseHere.key));
	/** what giving up the lease here puts at stake (the Home sheet's squat row and the travel widget's "give up my room") */
	const stakesHere = $derived(leaseHere ? leaveStakes({ ...leaseHere, city: p.city }, p.rentDueAt) : null);
	let giveUp = $state(false);
	/** a second hand for the quit-notice countdown, only while one is running */
	let clock = $state(Date.now());
	$effect(() => {
		if (!leaseHere?.notice && !p.held) return;
		const iv = setInterval(() => (clock = Date.now()), 1000);
		return () => clearInterval(iv);
	});
</script>

<svelte:window onkeydown={onKey} />

{#snippet todoList()}
	<!-- the first-minute checklist folds to a 44 px pill on a phone (F's Fold; the pill carries the title) -->
	<Fold key="first-minute" cls="card stack checklist" icon="✅" title="First minute in {cityLabel}" meta="{tutorial.filter((s) => s.done).length}/{tutorial.length} · +10✨">
		{@render todoChips()}
	</Fold>
{/snippet}
{#snippet todoChips()}
	<div class="row wrap-row" style="gap: 6px">
		{#each tutorial as st (st.text)}
			{#if st.done || !st.go}<span class="chip {st.done ? 'good' : ''}">{st.done ? '✓' : '○'} {st.text}</span>
			{:else}<button type="button" class="chip todo" onclick={() => select(st.go!)}>○ {st.text} ›</button>{/if}
		{/each}
		<!-- the first-day coach (Coach.svelte) starts again from here -->
		<button type="button" class="chip todo" data-coach-start onclick={requestTour}>👋 Show me around ›</button>
	</div>
{/snippet}

<h1 class="sr-only">{cityLabel}: the city map</h1>
<p class="sr-only" aria-live="polite" data-announce>{announce}</p>
<div class="cityview" class:dragging class:following onpointerdown={mapDown} role="presentation" style="--ov-bottom-h: {ovBottomH}px">
	<CityScene bind:this={scene} at={here} paused={view === 'stage'} city={p.city} origin={p.origin ?? 'NG'} {badges} selected={open} ads={data.billboards} car={p.car ? { model: CARS[p.car].model, tint: CARS[p.car].tint, id: p.car } : null} jet={p.jet} plots={data.plots} avatar={p.avatar} winter={v.winter} coat={hasWinterCover(p)} handle={p.handle} homes={homePins} onhome={openHome} onselect={(k) => select(k, 'map')} onlandmark={onLandmark} counts={(data as { counts?: Record<string, number> }).counts ?? {}} driving={drive} follow={following} onfollowchange={(on) => (following = on)} onsay={(text, kind, id) => driveWork?.say(text, kind, id)} />
	{#if driveOverlay && view !== 'stage' && DriveWorkC}
		<!-- the drive view's shift card, task chip and panel (WORK-SPEC §2.15, §7.7), over the map while you follow your run -->
		<div class="driveov">
			<DriveWorkC
				bind:this={driveWork}
				player={p}
				serverNow={v.now}
				active={!!drive}
				hook={() => scene?.driveHook() ?? null}
				nowLine={() => scene?.drive().now ?? ''}
				hideChip={!!p.pendingEvent && !following}
				layout={{ cardTop: 'calc(var(--hud-h, 56px) + 8px)', chipBottom: `${ovBottomH + 8}px`, chipBottomWide: `${ovBottomH + 8}px` }}
				onheights={(h) => (drivePanel = h.panel > 0)}
			/>
		</div>
	{/if}

	<div class="ov top" style="padding-top: calc(var(--hud-h, 128px) + 6px)">
		<!-- every building as a list of real buttons (CITY-ALIVE §8): the accessible way to every place on the map -->
		<div class="aroundbar">
			<RadioButton tone="light" />
			<button type="button" class="btn sm aroundbtn" data-around-btn aria-haspopup="dialog" onclick={() => { open = null; landmark = null; aroundOpen = true; }}>🏙️ Around here{aroundN ? ` (${aroundN})` : ''}</button>
		</div>
		{#if data.policy && ng}
			<div class="law">{data.policy.banner}</div>
		{/if}
		{#if welcome}
			<div class="card accent stack onboard" style="gap: 6px">
				<div class="row between" style="align-items: flex-start"><h2>You were born: {STARTS[p.start].name}</h2><button type="button" class="btn sm ghost x" onclick={closeWelcome} aria-label="Close the welcome card">✕</button></div>
				<!-- the start story: three lines on a phone, the rest a tap away (it was cut mid-number at two) -->
				<button type="button" class="small blurb" class:open={blurbOpen} title={STARTS[p.start].blurb} aria-expanded={blurbOpen} onclick={() => (blurbOpen = !blurbOpen)}>{STARTS[p.start].blurb}</button>
				<p class="tiny muted hint">Drag the map. Tap a place. Rent is due every Saturday. Everything costs something.</p>
				{#if tutorialLeft}<div class="checklist inner">{@render todoList()}</div>{/if}
			</div>
		{/if}
		{#if p.phase === 'done'}
			<div class="card accent stack" style="gap: 8px">
				<h2>🇳🇬 Returnee</h2>
				<p class="small">You came back for good. Final score <b class="money">{p.score.toLocaleString()}</b>.</p>
				<p class="tiny muted">{p.japaAt && p.finishedAt ? `${Math.max(0, Math.round((p.finishedAt - p.japaAt) / (7 * 86_400_000)))} weeks abroad · ` : ''}earned {fmtMoney(p.totalEarned, cur)} · sent home ₦{Math.round(p.sentHomeNaira).toLocaleString()} · {p.milestones.length} milestones</p>
				<div class="row"><a class="btn primary" href="/play/me">Your story</a><a class="btn" href="/u/{p.handle}">Share your profile</a></div>
			</div>
		{/if}
		{#if p.justice || p.warrant}
			<!-- the court (owner, 15 Oct): one line on the map, the full screen one tap away -->
			<JusticeCard player={p} serverNow={v.now} />
		{:else if detained}
			<div class="card danger"><h3>🚓 Detained</h3><p class="small">No work until {new Date(p.detainedUntil ?? 0).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' })} Lagos time. Somebody is arranging bail. Reflect on your choices.</p></div>
		{/if}
		{#if p.pendingEvent}
			<Fold key="event" cls="card danger stack" tone="bad" icon={ng ? '🛵' : '📱'} title={ng ? `${cityLabel} wahala` : 'Message from home'} meta={ng ? 'choose' : 'black tax'} nudge>
				<p class="small">{p.pendingEvent.text}</p>
				<div class="row wrap-row">
					{#each p.pendingEvent.options as o (o.key)}
						<ActForm type="resolveEvent" params={{ choice: o.key }} cls="btn {o.key === 'send' || o.key === 'pay' ? 'primary' : ''}" label={o.key === 'send' ? `${o.label} (${fmtMoney(eventCost, cur)})` : o.label} />
					{/each}
				</div>
			</Fold>
		{/if}
		{#if tutorialLeft && !welcome}
			{@render todoList()}
		{/if}
		{#if firstWeekAbroad && !abroadHidden && !v.onVacation}
			<Fold key="first-week" cls="card stack checklist" icon="🧳" title="First week in {cityLabel}" meta="{abroadSteps.filter((s) => s.done).length}/{abroadSteps.length}">
				<div class="row between" style="justify-content: flex-end"><button type="button" class="btn sm ghost x" onclick={() => (abroadHidden = true)} aria-label="Hide the first-week list">✕</button></div>
				<p class="tiny muted">Rent is {fmtMoney(housing[p.housing]?.rent ?? 0, cur)} a week, in {CURRENCY[cur].name}, every Saturday.{p.status === 'student' ? ` Student visa: ${ABROAD.studentShiftCapPerWeek} part-time shifts a week in term (no cap in a term break), no full-time work until you graduate.` : ''}</p>
				<div class="row wrap-row" style="gap: 6px">
					{#each abroadSteps as st (st.text)}
						{#if st.done || !st.go}<span class="chip {st.done ? 'good' : ''}">{st.done ? '✓' : '○'} {st.text}</span>
						{:else}<button type="button" class="chip todo" onclick={() => select(st.go!)}>○ {st.text} ›</button>{/if}
					{/each}
				</div>
			</Fold>
		{/if}
		{#if homeArea}
			<!-- other players' houses in an area (PROPERTY-SPEC §5.2): verified owners who show them; no money -->
			<div class="card stack areacard" style="gap: 6px" data-area-card={homeArea}>
				<div class="row between"><h3>🏘️ Houses in {AREAS[homeArea]?.name ?? homeArea}</h3><button type="button" class="btn sm ghost x" onclick={() => (homeArea = null)} aria-label="Close the houses list">✕</button></div>
				<div class="list">
					{#each othersIn(homeArea).slice(0, 12) as o, i (`${o.handle}:${i}`)}
						<div class="item">
							<Portrait look={o.look} size={28} handle={o.handle} />
							<div class="grow"><p class="small"><a href="/u/{o.handle}">@{o.handle}</a> <span class="tiny muted">· {PROPERTIES[o.kind]?.name.split(',')[0] ?? 'a house'}{o.sign ? ' · NOT FOR SALE' : ''}</span></p></div>
							{#if o.use === 'self'}<a class="btn sm" href="/u/{o.handle}/home?city={p.city}">Visit</a>{:else}<span class="tiny muted">{o.use === 'let' ? 'Let to tenants. No visitors.' : o.use === 'mummy' ? "Mummy's house. Knock first." : 'Locked up.'}</span>{/if}
						</div>
					{/each}
				</div>
			</div>
		{/if}
		{#if v.onVacation}
			<div class="card accent"><h3>🇳🇬 I Just Got Back</h3><p class="small">December in {homeName(p)}, spraying {CURRENCY[cur].name}. No shifts until {new Date(p.vacationUntil ?? 0).toLocaleString('en-NG', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' })} Lagos time. Energy refills faster. Everyone is your cousin.</p></div>
		{/if}
	</div>

	<div class="ov bottom" bind:clientHeight={ovBottomH}>
		{#if p.shift}
			<!-- the workbar's shift row hides while you follow your run on the map (WORK-SPEC §2.15): the card is up there -->
			{#if !following}
			<div class="workbar">
				<div class="grow">
					<p class="small"><b>On shift</b> <span class="chip" style="margin-left: 4px">{ng ? NG_JOBS[p.shift.job]?.name : ABROAD_JOBS[p.city]?.[p.shift.job]?.name}</span></p>
					<p class="tiny">{fmtMoney(p.shift.pay, cur)} lands at {new Date(p.shift.endsAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}. Leaving early cuts pay.{#if p.shift.ev}{' '}<span class="chip evchip" data-pay-event-shift>💰 ×{p.shift.ev} pay event</span>{/if}</p>
					<div class="bar good" style="margin-top: 6px"><i style="width: {Math.min(100, ((v.now - p.shift.startedAt) / Math.max(1, p.shift.endsAt - p.shift.startedAt)) * 100)}%"></i></div>
					{#if offerLine}
						<button type="button" class="offerline" data-offer-line onclick={openOffer}><span aria-hidden="true">{offerLine.emoji}</span> {offerLine.line}</button>
					{/if}
				</div>
				<div class="stack shiftbtns">
					<button type="button" class="btn sm primary" data-watch-shift onclick={watchShift}>{drive ? 'Follow your run ›' : 'Watch your shift ›'}</button>
					<ActForm type="clockOut" cls="btn sm" label="Clock out" confirmText="Tap again: early pay cut" />
				</div>
			</div>
			{/if}
		{:else if ng && (!job || job.city !== p.city)}
			<div class="workbar jobs">
				{#if job}
					<p class="small"><b>Your {job.name} job is in {NG_CITY_INFO[job.city].name}.</b> <span class="tiny">Go back, or take a job here.</span></p>
				{/if}
				<div class="jobrow">
					{#if !job}<p class="small jobslbl"><b>Jobs near you</b><span class="tiny">no experience needed</span></p>{/if}
					{#each jobsHereNow as [key, j] (key)}
						<ActForm type="takeJob" params={{ key }} cls="btn sm primary" label="{j.emoji} {j.name} · {fmtMoney(j.levels[0].pay, 'NGN')}" confirmText={job ? quitLine(p, job.name) : ''} />
					{/each}
				</div>
			</div>
		{:else if ng && job}
			{@const target = promoteAfter(p.job, p.jobLevel)}
			<div class="workbar job">
				<div class="row between" style="gap: 8px">
					<p class="small jobtitle"><b>{job.emoji} {job.levels[p.jobLevel - 1].title}</b>{#if job.levels[p.jobLevel - 1].title !== job.name}{' '}<span class="tiny">· {job.name}</span>{/if}</p>
					<span class="chip">L{p.jobLevel}</span>
				</div>
				<div class="row" style="gap: 8px">
					<div class="bar info grow" title="Shifts to promotion"><i style="width: {target === Infinity ? 100 : Math.min(100, (p.jobShifts / target) * 100)}%"></i></div>
					<span class="tiny" style="white-space: nowrap">{target === Infinity ? 'top level' : `${p.jobShifts}/${target} to promotion`}{sooner && target !== Infinity ? ` · ${sooner}` : ''} · {SKILLS[job.skill].emoji} L{skillLevel(p, job.skill)}</span>
				</div>
				{#if payEv}<p class="tiny evline" data-pay-event-line>💰 {payEv.name}: this shift pays ×{payEv.mult}</p>{/if}
				<!-- from anywhere: the trip to work plays first (go and do, SIM-SPEC §0.3); the button names the ride and its
				     fare before anything is charged, and posts that mode (update 3) -->
				{#if workFix}
					<button type="button" class="btn primary block clockin" data-work-fix={workFix} onclick={() => (workFix === 'vibes' ? openVibes() : openEvent())}>{workBlock} · <b>{workFix === 'vibes' ? 'Lift them' : 'Answer it'} ›</b></button>
				{:else}
					<ActForm
						type="work"
						params={commute ? { go: commute.mode } : workPlace ? { at: here } : { go: 'auto' }}
						cls="btn primary block clockin"
						disabled={!!workBlock}
						title={workBlock ?? (commute ? `${commute.emoji} ${modeShort(p, commute.mode)} to ${placeName(p.city, workPlace ?? '')}: ${commuteCost}, about ${commute.minutes} min${commute.energy ? `, −${commute.energy}⚡` : ''}. The shift pays ${pay}.` : undefined)}
						confirmText={commute && commuteDear ? `Tap again: ${fmtMoney(commute.fare, commute.cur)} ${modeShort(p, commute.mode).toLowerCase()} for a ${fmtMoney(shiftPay, 'NGN')} shift` : ''}
					>
						{#if workBlock}{workBlock}
						{:else if commute}<span class="ci" data-commute={commute.mode}><span class="ci-main">Clock in · {commute.emoji}&nbsp;{modeShort(p, commute.mode)} {commuteCost} → {placeName(p.city, workPlace ?? '')}</span><span class="ci-sub">Shift pays {pay} · −{shiftEnergy}⚡{commute.energy ? ` · trip −${commute.energy}⚡` : ''} · {commute.minutes} min away</span></span>
						{:else}Clock in · {pay}{' '}<span class="chip energy">−{shiftEnergy}⚡</span>{/if}
					</ActForm>
				{/if}
			</div>
		{/if}
		<div class="striprow">
			<button type="button" class="btn sm nudge" onclick={() => nudge(-1)} aria-label="Scroll places left">‹</button>
			<div class="tabs" bind:this={strip}>
				{#if detained}<button type="button" class="btn sm cellchip" data-cell-chip onclick={() => select(here)}>🚓 In a cell</button>{/if}
				{#each quick as pl (pl.id)}
					<div class="place-chip">
						<!-- the place you are at wears a pin (hidden from its name, so "<emoji> <name>" still finds the chip) -->
						<button class="btn sm {open === pl.id ? 'on' : ''}" class:here={pl.id === here && !detained} data-place={pl.id} data-here={pl.id === here ? '1' : undefined} onclick={() => select(pl.id)}>{#if pl.id === here && !detained}<span class="pin" aria-hidden="true">📍</span>{/if}{pl.emoji} {pl.name}{#if badges[pl.id]}<i class="dot"></i>{/if}</button>
						<form method="POST" action="?/placePref" use:enhance>
							<input type="hidden" name="place" value={pl.id} />
							<input type="hidden" name="op" value="pin" />
							<button type="submit" class="place-star" aria-label={placePins.has(pl.id) ? `Unpin ${pl.name}` : `Pin ${pl.name}`} aria-pressed={placePins.has(pl.id)} title={`${placePins.has(pl.id) ? 'Pinned' : 'Pin'} ${pl.name}${placeVisits[pl.id] ? ` · visited ${placeVisits[pl.id]} times` : ''}`}>{placePins.has(pl.id) ? '★' : '☆'}</button>
						</form>
					</div>
					{#if pl.id === 'home' && homeMenu}
						<!-- at home, Home puts you in your room; the Home sheet (blessing, garage, rooms, rent) is here -->
						<button type="button" class="btn sm {open === 'home' ? 'on' : ''}" data-home-menu onclick={openHomeMenu}>📋 Home menu{#if !bless.today}<i class="dot"></i>{/if}</button>
					{/if}
				{/each}
			</div>
			<button type="button" class="btn sm nudge" onclick={() => nudge(1)} aria-label="Scroll places right">›</button>
		</div>
	</div>
</div>

{#snippet buyBtn(type: string, key: string, cost: number, owned: boolean, ownedLabel: string, credit: number)}
	{#if owned}
		<ActForm {type} params={{ key }} cls="btn sm" label={ownedLabel} disabled={true} />
	{:else if shut && (type === 'buy' || type === 'buyCloth')}
		<ActForm {type} params={g(type, { key })} cls="btn sm" label={shutLabel} disabled={true} />
	{:else if shortBy(cost, credit) > 0}
		<ActForm {type} params={g(type, { key })} cls="btn sm need" label="Need {fmtMoney(shortBy(cost, credit), cur)} more" disabled={true} title="Costs {fmtMoney(cost, cur)}{credit ? ` (trade-in ${fmtMoney(credit, cur)})` : ''}. You have {fmtMoney(p.cash, cur)} in cash." />
	{:else}
		<ActForm {type} params={g(type, { key })} cls="btn sm primary" label="Buy" confirmText={isBig(cost, credit) ? `Tap again: ${fmtMoney(cost - credit, cur)}` : ''} />
	{/if}
{/snippet}

<!-- the place's actions: the old sheet's content, shown by the place card, the interior's drawer and the Home sheet -->
{#snippet placeList()}
	{#if place || (lot && !lotRes)}
		{#if place}
			<div class="row between" style="margin: 0 0 12px; gap: 8px">
				<p class="tiny muted grow"><b>{place.area}</b> · {place.blurb}</p>
				<ActForm type="hunt" params={g('hunt', { place: place.id })} cls="btn sm" label={p.huntDay === lagosDay(v.now) ? '🔍 Found today' : looksLeft > 0 ? `🔍 Look around · ${looksLeft} left` : '🔍 No looks left'} disabled={p.huntDay === lagosDay(v.now) || looksLeft <= 0 || detained} />
			</div>
		{:else if lot && view !== 'card'}
			<!-- a lot (CITY-ALIVE §9 A): what it is, where, and its hours (the card says them on top); the hunt stays at the venues (§0.3.7) -->
			<p class="tiny muted lothead" data-lot-head={lot.cat}><b>{lotLabel}</b> · {lot.district}{#if lotSt}{' · '}<span class:bad={shut}>{lotSt.text}</span>{/if}</p>
		{/if}

		<!-- the room, first thing in the Home sheet (the full card is further down) -->
		{#if widgets.includes('furniture') && !myRoom && here === 'home'}
			<a class="btn primary block" href="/play/home" style="margin: 0 0 14px" data-enter-room>🛋️ Enter your room</a>
		{:else if widgets.includes('furniture') && myRoom}
			{@const fresh = movedTo === `${p.city}:${p.housing}`}
			<a class="roomteaser" class:fresh href="/play/home" data-room-teaser data-moved={fresh || undefined} data-sveltekit-preload-data="false">
				<span class="emo" aria-hidden="true">{#each (myRoom.view?.pieces ?? []).slice(0, 4) as pc (pc.id)}{itemOf(pc.key)?.emoji ?? ''}{/each}</span>
				<span class="grow">
					<b class="small">{fresh ? `🚚 New room: design it · Style ${myRoom.view?.style ?? 0}` : `🛋️ Your room · Style ${myRoom.view?.style ?? 0}`}</b>
					<span class="tiny muted">{myRoom.inBoxes ? `${myRoom.inBoxes} in boxes · ` : ''}First room {myRoom.checklist.done}/{myRoom.checklist.steps.length}{myRoom.next ? ` · next: ${myRoom.next.toLowerCase()}` : ''}</span>
				</span>
				<span class="btn sm primary">{here === 'home' ? '🛋️ Enter your room' : '✏️ Design'}</span>
			</a>
		{/if}

		<!-- jobs (Lagos careers) -->
		{#if jobsHere.length}
			<h3 style="margin-bottom: 6px">💼 Work here</h3>
			<div class="list" style="margin-bottom: 16px">
				{#each jobsHere as [key, j] (key)}
					{@const missing = (j.needs ?? []).filter((n) => !p.items.includes(n) && !(p.uni?.done ? (CAMPUS.depts[p.uni.dept]?.waives ?? []) : []).includes(n))}
					{@const mine = p.job === key}
					<div class="item" style="align-items: flex-start">
						<div class="grow">
							<p><b>{j.emoji} {j.name}</b> {#if mine}<span class="chip good" style="margin-left: 4px">your job · L{p.jobLevel}</span>{/if}</p>
							<p class="tiny muted">{j.levels[0].title} {fmtMoney(j.levels[0].pay, 'NGN')} → {j.levels[4].title} {fmtMoney(j.levels[4].pay, 'NGN')} · {j.energy}⚡{j.minVibes ? ` · vibes ${j.minVibes}+` : ''} · {SKILLS[j.skill].emoji} {SKILLS[j.skill].name}{j.exportable ? ' · exportable' : ''}</p>
							<p class="tiny muted">{j.blurb}</p>
							{#if missing.length}<p class="tiny bad">Needs: {missing.map((m) => ITEMS[m].name).join(', ')}</p>{/if}
						</div>
						{#if mine}
							<div class="stack" style="gap: 4px">
								<ActForm type="work" params={g('work')} cls="btn sm primary" label={p.shift ? 'On shift' : 'Clock in'} disabled={detained || !!p.shift} />
								<ActForm type="quitJob" cls="btn sm ghost" label="Resign" confirmText="Tap again: resign" disabled={!!p.shift} />
							</div>
						{:else}
							<!-- WORK-SPEC §6.12: no job switch on shift; a switch names what it costs (§5.3) -->
							<ActForm type="takeJob" params={{ key }} cls="btn sm" label="Take job" disabled={missing.length > 0 || detained || !!p.shift} title={p.shift ? 'Clock out first' : undefined} confirmText={job ? quitLine(p, job.name) : ''} />
						{/if}
					</div>
				{/each}
			</div>
		{/if}

		<!-- shifts (abroad) -->
		{#if shiftsHere.length}
			<div class="row between" style="margin-bottom: 6px">
				<h3>💼 Shifts</h3>
				{#if p.status === 'student'}<span class="chip {p.weekShifts >= shiftCap ? 'bad' : onTermBreak ? 'good' : ''}">{onTermBreak ? `Term break · ${p.weekShifts} this week, no cap` : `${p.weekShifts}/${shiftCap} this week`}</span>{/if}
			</div>
			{#if payEv}<p class="tiny evline" data-pay-event-line>💰 {payEv.name}: shifts pay ×{payEv.mult}</p>{/if}
			<p class="tiny muted" style="margin-bottom: 6px">
				{#if p.city === 'houston'}{p.car ? 'You drive. Gas is cheap.' : 'No car: the bus or ride-hail to work.'}{:else}{passActive ? 'Transit pass active: buses and trains are free.' : 'A transit pass makes buses and trains free.'}{/if}
			</p>
			<div class="list" style="margin-bottom: 16px">
				{#each shiftsHere as [key, j] (key)}
					{@const locked = !j.partTime && (!canCareer || j.career !== careerFamily(p.job))}
					{@const capped = j.partTime && p.status === 'student' && p.weekShifts >= shiftCap}
					<div class="item">
						<div class="grow">
							<p><b>{j.name}</b> <span class="chip" style="margin-left: 4px">{j.partTime ? 'part-time' : 'career'}</span></p>
							<p class="tiny muted">{fmtMoney(j.pay, cur)}{j.payVar ? `–${fmtMoney(j.pay + j.payVar, cur)}` : ''} · {j.energy}⚡ · {j.blurb}</p>
							{#if locked}<p class="tiny bad">{p.status === 'student' ? 'Not on a student visa.' : `Needs ${aCareer(j.career)} background.`}</p>{/if}
						</div>
						<ActForm type="work" params={g('work', { job: key })} cls="btn sm primary" label={p.shift ? 'On shift' : 'Clock in'} disabled={locked || capped || v.onVacation || detained || !!p.shift} />
					</div>
				{/each}
			</div>
		{/if}

		<!-- food -->
		{#if foodsHere.length}
			<h3 style="margin-bottom: 6px">🍲 Chop</h3>
			<div class="grid2" style="margin-bottom: 16px">
				{#each foodsHere as [key, f] (key)}
					{#if key === 'cook' && !cooker}
						<!-- no stove in this home yet: the room page has "Buy a kerosene stove" and "Eat out" -->
						<a class="btn" href="/play/home" data-no-stove><span style="text-align: left; line-height: 1.2"><span style="display: block">🍳 No stove yet</span><span class="tiny muted">Buy one, or eat out ›</span></span></a>
					{:else}
						{@const fee = key === 'cook' ? (cooker?.fee ?? 0) : 0}
						<ActForm type="eat" params={g('eat', { key })} cls="btn" disabled={p.phase === 'done' || shut} title={shut ? shutLabel : key === 'cook' && cooker ? `On ${cooker.name}${fee ? `: ${fmtMoney(fee, cur)} of kerosene included` : ''}` : undefined}>
							<span style="text-align: left; line-height: 1.2"><span style="display: block">{f.name}</span><span class="tiny muted">{fmtMoney(f.price + fee, cur)} · {sgn(f.belle)}🍲{f.vibes ? ` ${sgn(f.vibes)}✨` : ''}{f.energy ? ` ${sgn(f.energy)}⚡` : ''}</span></span>
						</ActForm>
					{/if}
				{/each}
			</div>
		{/if}

		<!-- people here -->
		{#if npcsHere.length || (data.people.length && place && ['buka', 'quilox', 'balogun', 'wuse', 'jabi', 'phMall', 'peckham', 'brampton', 'alief'].includes(place.id))}
			<h3 style="margin-bottom: 6px">👥 People here</h3>
			<div class="list" style="margin-bottom: 16px">
				{#each npcsHere as [key, n] (key)}
					{@const around = npcAround(n, lagosHour)}
					<div class="item" style={around ? '' : 'opacity: 0.55'}>
						<div class="grow">
							<p><b>{n.emoji} {n.name}</b> <span class="tiny muted">{n.job}</span></p>
							<p class="tiny muted">{around ? `Here now · ${n.vibes >= 0 ? '+' : ''}${n.vibes}✨${n.skill ? ` · ${SKILLS[n.skill].emoji} +1` : ''}` : `Around ${n.hours[0]}:00–${n.hours[1]}:00`}</p>
						</div>
						<ActForm type="gist" params={g('gist', { npc: key })} cls="btn sm" label={gistedToday(key) ? 'Gisted' : 'Gist'} disabled={!around || gistedToday(key) || p.phase === 'done' || detained} />
					</div>
				{/each}
				{#if data.people.length && place && ['buka', 'quilox', 'balogun', 'wuse', 'jabi', 'phMall', 'peckham', 'brampton', 'alief'].includes(place.id)}
					<div class="item">
						<div class="grow">
							<p class="small"><b>Players around</b> <span class="tiny muted">active in the last 10 min</span></p>
							<div class="row wrap-row" style="gap: 6px; margin-top: 4px">
								{#each data.people as who (who.handle)}<button type="button" class="chip row who" style="gap: 6px; padding-left: 3px" data-handle={who.handle} onclick={() => profile(who.handle)}><Portrait look={who.avatar} size={24} handle={who.handle} winter={v.winter} />@{who.handle}</button>{/each}
							</div>
						</div>
					</div>
				{/if}
			</div>
		{/if}

		<!-- things to do -->
		{#if leisureHere.length}
			<h3 style="margin-bottom: 6px">🎉 Things to do</h3>
			<div class="list" style="margin-bottom: 16px">
				{#each leisureHere as [key, l] (key)}
					{@const left = l.cooldownMs ? cooldownLeft(key) : 0}
					<div class="item">
						<div class="grow">
							<p><b>{l.nameAt?.[open ?? ''] ?? (key === 'worship' && lot?.cat === 'mosque' ? 'Pray' : l.name)}</b> {#if l.skill}<span class="chip" style="margin-left: 4px">{SKILLS[l.skill].emoji} {SKILLS[l.skill].name}</span>{/if}</p>
							<p class="tiny muted">{l.price ? fmtMoney(l.price, cur) : 'free'} · {sgn(l.vibes)}✨{l.energy ? ` ${sgn(l.energy)}⚡` : ''}{l.pressure ? ` ${sgn(l.pressure)}📞` : ''}{l.hygiene ? ` ${sgn(l.hygiene)}🧼` : ''}{l.belle ? ` ${sgn(l.belle)}🍲` : ''} · {l.blurb}</p>
						</div>
						<ActForm type="leisure" params={g('leisure', { key })} cls="btn sm" label={shut ? shutLabel : !openAt(l.hours, lagosHour) ? `Tonight from ${l.hours?.[0]}:00` : left > 0 ? againIn(left) : 'Go'} disabled={shut || left > 0 || p.phase === 'done' || !openAt(l.hours, lagosHour) || (detained && key !== 'call' && key !== 'bathe')} />
					</div>
				{/each}
			</div>
		{/if}

		<!-- boutique -->
		{#if clothesHere.length}
			<div id="widget-boutique"></div>
			<h3 style="margin-bottom: 6px">👗 Boutique</h3>
			{#if tryLook && tryOn}
				<div class="tryon card">
					<AvatarStage look={tryLook} winter={v.winter} coat={hasWinterCover(p)} size={150} label="Drag to spin" />
					<div class="grow stack" style="gap: 6px">
						<p class="small"><b>{WARDROBE[tryOn].emoji} {WARDROBE[tryOn].name}</b></p>
						<p class="tiny muted">On you, in the mirror. {local(WARDROBE[tryOn].price)}.</p>
						<button type="button" class="btn sm ghost" onclick={() => (tryOn = null)}>Take it off</button>
					</div>
				</div>
			{/if}
			<div class="list" style="margin-bottom: 16px">
				{#each clothesHere as [key, it] (key)}
					{@const mine = (p.wardrobe ?? []).includes(key)}
					<div class="item">
						<div class="grow">
							<p><b>{it.emoji} {it.name}</b> <span class="chip" style="margin-left: 4px; background: {TIERS[it.tier].color}; color: #fff">{TIERS[it.tier].name}</span></p>
							<p class="tiny muted">{local(it.price)} · 💧 +{it.drip} · {it.blurb}{it.needs?.minNetWorthNaira ? ` Door policy: net worth ₦${it.needs.minNetWorthNaira.toLocaleString()}+.` : ''}</p>
						</div>
						{#if p.avatar}<button type="button" class="btn sm ghost" aria-pressed={tryOn === key} onclick={() => (tryOn = tryOn === key ? null : key)}>{tryOn === key ? 'Trying' : 'Try on'}</button>{/if}
						{#if mine}<a class="btn sm" href="/play/me#look">Wear</a>{:else}{@render buyBtn('buyCloth', key, fromNaira(it.price, cur, v.now), false, '', 0)}{/if}
					</div>
				{/each}
			</div>
		{/if}

		<!-- shady business -->
		{#if crimesHere.length}
			<h3 style="margin-bottom: 6px">🕶️ Shady business</h3>
			<div class="list" style="margin-bottom: 16px">
				{#each crimesHere as [key, c] (key)}
					{@const risk = Math.round(Math.max(0.05, c.caught - Math.min(0.15, CRIME.hustleLuckPerLevel * skillLevel(p, 'hustle'))) * 100)}
					<div class="item">
						<div class="grow">
							<p><b>{c.emoji} {c.name}</b> <span class="chip" style="margin-left: 4px" data-shady-tag>🕶️ Shady</span> <span class="chip bad" style="margin-left: 4px">{risk} % caught</span></p>
							<p class="tiny muted">{c.abroad ? fmtMoney(c.min, cur) : local(c.min)} to {c.abroad ? fmtMoney(c.max, cur) : local(c.max)} · −{c.energy}⚡ · if caught: a night in the cell, then court. Guilty means jail, a {c.abroad ? fmtMoney(c.fine, cur) : local(c.fine)} fine and a record{!ng ? ', and a conviction abroad ends in deportation' : ''} · {c.blurb}</p>
						</div>
						<ActForm type="steal" params={g('steal', { key })} cls="btn sm" label={shut ? shutLabel : 'Do it'} confirmText="Tap again. Your mother is watching." disabled={detained || !!p.justice || p.phase === 'done' || shut} />
					</div>
				{/each}
			</div>
		{/if}

		<!-- shop -->
		{#if itemsHere.length}
			<h3 style="margin-bottom: 6px">🛍️ Shop</h3>
			<div class="list" style="margin-bottom: 16px">
				{#each itemsHere as [key, it] (key)}
					{@const owned = key === 'pass' ? passActive : p.items.includes(key)}
					<div class="item">
						<div class="grow"><p><b>{it.name}</b></p><p class="tiny muted">{fmtMoney(it.price, cur)} · {it.blurb}</p></div>
						{@render buyBtn('buy', key, it.price, owned, key === 'pass' ? 'Active' : 'Owned', 0)}
					</div>
				{/each}
			</div>
		{/if}

		<!-- a lot's services (CITY-ALIVE §3.6): the only new paid things; a shared cooldown, a daily cap, all checked on the server -->
		{#if servicesHere.length && lot}
			<div id="widget-service"></div>
			<h3 style="margin-bottom: 6px">🧾 Services</h3>
			<div class="list" style="margin-bottom: 16px">
				{#each servicesHere as [use, s] (use)}
					{@const price = servicePrice(use, cur) ?? 0}
					{@const fx = serviceFx(use, p.city)}
					{@const left = cooldownLeft(s.cooldownKey)}
					<div class="item" data-service={use}>
						<div class="grow">
							<p><b>{s.emoji} {s.name}</b></p>
							<p class="tiny muted">{fmtMoney(price, cur)}{fx.energy ? ` · ${sgn(fx.energy)}⚡` : ''}{fx.hygiene ? ` ${sgn(fx.hygiene)}🧼` : ''}{fx.belle ? ` ${sgn(fx.belle)}🍲` : ''}{fx.vibes ? ` ${sgn(fx.vibes)}✨` : ''}{s.cooldownKey === 'checkup' ? ' · one check-up a day, here or at a hospital' : ` · once every ${Math.round(s.cooldownMs / 3_600_000)} h`}</p>
						</div>
						<ActForm
							type="lotUse"
							params={g('lotUse', { lot: lot.id, use })}
							cls="btn sm {shut || left > 0 || shortBy(price) > 0 ? '' : 'primary'}"
							label={shut ? shutLabel : left > 0 ? againIn(left) : errandsDone ? 'Done for today' : shortBy(price) > 0 ? `Need ${fmtMoney(shortBy(price), cur)} more` : 'Buy'}
							disabled={shut || left > 0 || errandsDone || shortBy(price) > 0 || detained || p.phase === 'done'}
							title={shortBy(price) > 0 ? `Costs ${fmtMoney(price, cur)}. You have ${fmtMoney(p.cash, cur)} in cash; savings never pay.` : undefined}
						/>
					</div>
				{/each}
			</div>
		{/if}

		<!-- a lot's job board (§3.5): a notice board, open when the lot is closed -->
		{#if sectorsHere.length && lot}
			<div id="widget-jobs"></div>
			{#if JobBoardC}<JobBoardC {p} sectors={sectorsHere} now={Math.max(v.now, Date.now())} blocked={detained ? 'In a cell' : v.onVacation ? 'Away for December' : p.phase === 'done' ? 'Your run is over' : null} />{/if}
		{/if}

		<!-- widgets (a closed lot's are grey: a disabled fieldset turns off every button and field in it; gate) -->
		<fieldset class="shutset" disabled={shut} data-shut={shut || undefined}>
		{#if shut && widgets.length}<p class="tiny bad" style="margin: 0 0 8px">{lotSt?.text}. These open then.</p>{/if}
		{#if widgets.includes('daily')}
			<div class="card stack" style="gap: 6px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>🎁 Blessing card</h3><span class="chip">{bless.slots}/{DAILY.maxStreak}</span></div>
				<p class="tiny muted">{bless.today ? 'Next slot' : 'Today'}: {fmtMoney(bless.amount, cur)} and +20⚡. Any 7 days fill the card, not in a row. Nothing resets.</p>
				<ActForm type="daily" cls="btn primary" label={bless.today ? 'Collected today' : 'Collect'} disabled={bless.today} />
			</div>
		{/if}

		{#if widgets.includes('home')}
			{@const capBonus = Math.max(0, v.cap - (housing[p.housing]?.energyCap ?? 0))}
			<div id="widget-rest"></div>
			<div class="card stack" style="gap: 6px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>😴 Rest</h3><span class="chip">⚡ {Math.floor(p.energy)}/{v.cap}</span></div>
				<p class="tiny muted">{#if p.energy >= v.cap - 1}You are full of energy. Go and use it.{:else if p.belle < TIME.hungryBelow}Too hungry to recharge. Eat first, then the bar fills again.{:else}Full on its own in about {fullIn > 90 * 60_000 ? `${Math.round(fullIn / 3_600_000)} h` : mins(fullIn)}. A nap gives {Math.round(v.cap * REST.share)}⚡ now, then the next one is {Math.round(REST.cooldownMs / 3_600_000)} h away. A better room and bed nap better.{/if}</p>
				<ActForm type="rest" params={g('rest')} cls="btn primary" label={napWait > 0 ? `Next nap in ${napWait > 90 * 60_000 ? `${Math.ceil(napWait / 3_600_000)} h` : mins(napWait)}` : `Take a nap · +${napGain}⚡`} disabled={napWait > 0 || napGain < 1 || p.belle < TIME.hungryBelow || !!p.shift || p.phase === 'done'} />
			</div>
			<div id="widget-housing"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>🏠 Housing</h3><span class="chip" title="House {housing[p.housing]?.energyCap ?? 0} + start {STARTS[p.start].energyCapBonus} + furniture {capBonus - STARTS[p.start].energyCapBonus}">cap {v.cap}⚡</span></div>
				<p class="small"><b>{housing[p.housing]?.name}</b></p>
				<!-- tenure (PROPERTY-SPEC §5.2): a rented home is never yours; a home you buy is -->
				<p class="small tenure" data-tenure={tenure}>{tenureLine}</p>
				{#if leaseHere?.notice && leaseHere.arrears > 0}
					<div class="noticebar" data-notice={p.city}>
						<p class="small grow"><b>📜 Quit notice.</b> {landlordHere ? cap1(landlordHere.short) : 'The landlord'} takes it back in <b class="mono">{countdown(leaseHere.notice.until - clock)}</b>, on {deadline(leaseHere.notice.until)}. Pay {fmtMoney(leaseHere.arrears, leaseHere.cur)}{noticeParts(leaseHere.arrears, leaseHere.cur) ? `: ${noticeParts(leaseHere.arrears, leaseHere.cur)}` : ''}.{#if payable(p) < leaseHere.arrears}{' '}<span class="bad">{shortHint(p)}</span>{/if}</p>
						<ActForm type="payArrears" params={{ city: p.city }} cls="btn sm primary" label="Pay {fmtMoney(leaseHere.arrears, leaseHere.cur)}" disabled={payable(p) < leaseHere.arrears} />
					</div>
				{/if}
				{#if p.held && p.held.until > clock}
					<a class="tiny heldline" href="/play/houses?tab=rent" data-held-line>📦 Your {lc1(itemOf(p.held.piece.key)?.name ?? 'thing')} is held "for the balance" of {fmtMoney(p.held.owed, p.held.cur)}. Redeem it by {deadline(p.held.until)} ›</a>
				{/if}
				<p class="tiny muted" data-rent-rule>{#if tenure === 'owned'}No landlord. Estate dues come out on Saturday, 00:00 Lagos time.{:else if tenure === 'rented'}Rent is due Saturday 00:00 Lagos time. Miss it and the landlord gives you {ng ? 'three' : 'seven'} days. Then the landlord takes it back.{:else}No rent, no key, no notice. Rent a place and the landlord wants it every Saturday, 00:00 Lagos time.{/if}</p>
				<div class="list">
					{#each Object.entries(housing) as [key, h] (key)}
						{@const q = h.rent ? leaseQuote(p, p.city, key, 'verified', v.now) : null}
						<div class="item">
							<div class="grow"><p><b>{h.name}</b></p><p class="tiny muted">{key === p.housing && residenceHere ? 'Yours · no rent' : h.rent ? `${fmtMoney(h.rent, cur)}/wk` : 'free'}{#if q && key !== p.housing}{' · '}<b class="total">Total today {fmtMoney(q.totalLocal, cur)}</b>{/if} · cap {h.energyCap + capBonus}⚡ · {h.weeklyVibes >= 0 ? '+' : '−'}{Math.abs(h.weeklyVibes)}✨/wk · {h.blurb}</p></div>
							{#if key === p.housing}{@const fresh = movedTo === `${p.city}:${p.housing}`}<a class="btn sm" class:primary={fresh} href="/play/home" data-design data-moved={fresh || undefined}>{fresh ? '✏️ Design it' : 'Design'}</a>{/if}
							{#if key === p.housing}
								<ActForm type="move" params={{ key }} cls="btn sm" label="Here" disabled={true} />
							{:else if !h.rent && leaseHere}
								<!-- the squat row ends your lease: two taps, and what it costs you -->
								<ActForm type="endLease" params={{ city: p.city }} cls="btn sm" label="Give notice" confirmText={stakesHere?.atRisk ? `Tap again: risk ${fmtMoney(stakesHere.atRisk, leaseHere.cur)} of prepaid rent` : 'Tap again: hand back the keys'} disabled={leaseHere.arrears > 0} title={leaseHere.arrears > 0 ? 'Clear the arrears first' : stakesHere?.text} />
							{:else if !h.rent}
								<ActForm type="move" params={{ key }} cls="btn sm" label="Move out" confirmText="Tap again: lock up and go" />
							{:else if leaseHere && leaseHere.arrears > 0}
								<ActForm type="move" params={{ key }} cls="btn sm" label="Clear arrears first" disabled={true} />
							{:else if q && p.cash < q.totalLocal}
								<ActForm type="move" params={{ key }} cls="btn sm" label="Need {fmtMoney(q.totalLocal - p.cash, cur)} more" disabled={true} title="Total today {fmtMoney(q.totalLocal, cur)}: {q.weeks} weeks upfront, {ng ? 'agency, legal and caution' : 'and a deposit'}. You have {fmtMoney(p.cash, cur)} in cash." />
							{:else}
								<!-- a big move (over a quarter of your cash) takes two taps and names the sum -->
								<ActForm type="move" params={{ key }} cls="btn sm" label="Move" confirmText={q && isBig(q.totalLocal) ? `Tap again: pay ${fmtMoney(q.totalLocal, cur)}` : ''} title={q ? `${q.weeks} weeks upfront, ${ng ? 'agency, legal and caution' : 'and a deposit'}: ${fmtMoney(q.totalLocal, cur)} today` : undefined} />
							{/if}
						</div>
					{/each}
					{#each ownedHere as x (x.id)}
						<div class="item" data-own-home={x.id}>
							<div class="grow"><p><b>🏠 Your {PROPERTIES[x.key]?.name ?? 'house'}</b></p><p class="tiny muted">No rent. Your finishes come back when you move in.{x.use === 'family' ? ' Uncle Dayo is in it.' : x.use === 'let' ? ' Let to tenants.' : ''}</p></div>
							<ActForm type="moveIn" params={{ prop: x.id }} cls="btn sm primary" label="Move in" disabled={x.use === 'mummy' || !!x.units[0]?.tenant} />
						</div>
					{/each}
				</div>
				<div class="row wrap-row" style="gap: 8px">
					{#if familyHere}<a class="btn sm" href="/play/houses?tab=rent#family" data-buy-this>🤝 Buy this place from {landlordHere?.short ?? 'your landlord'}</a>{/if}
					<a class="btn sm" href="/play/houses" data-houses-link>🔑 Houses</a>
				</div>
			</div>
			{#if ng && p.start === 'uncle' && !p.borrowed}
				<div class="card accent stack" style="gap: 8px; margin-bottom: 12px">
					<h3>📞 Uncle in Canada</h3>
					<p class="small">He said he would support. Once. {fmtMoney(VISA.borrowAmount, 'NGN')}, and +10 family pressure for life.</p>
					<ActForm type="borrow" cls="btn primary" label="Ask Uncle" />
				</div>
			{/if}
		{/if}

		{#if widgets.includes('bank')}
			<div id="widget-bank"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<h3>🏦 Bank</h3>
				<p class="small">Cash <b class="money">{fmtMoney(p.cash, cur)}</b> · Savings <b class="money">{fmtMoney(p.savings, cur)}</b></p>
				<p class="tiny muted">Only savings count as proof of funds. Rent comes from cash first, then savings.</p>
				<div class="grid2">
					<form method="POST" action="?/act" use:enhance={safe()} class="stack" style="gap: 6px"><input type="hidden" name="type" value="deposit" /><input name="amount" type="number" min="1" step="any" placeholder="Save" aria-label="Deposit amount" /><button class="btn sm">Deposit</button></form>
					<form method="POST" action="?/act" use:enhance={safe()} class="stack" style="gap: 6px"><input type="hidden" name="type" value="withdraw" /><input name="amount" type="number" min="1" step="any" placeholder="Withdraw" aria-label="Withdraw amount" /><button class="btn sm">Withdraw</button></form>
				</div>
				<h3 style="margin-top: 6px">🏢 Businesses</h3>
				<p class="tiny muted">Passive income every Saturday. Managers chop a little; that is already in the number. They are in Naija, but you can own one from anywhere.</p>
				<div class="list">
					{#each Object.entries(BUSINESSES) as [key, b] (key)}
						{@const owned = (p.businesses ?? []).includes(key)}
						<div class="item">
							<div class="grow"><p><b>{b.emoji} {b.name}</b></p><p class="tiny muted">{local(b.price)} · +{local(b.weekly)}/wk · {b.blurb}</p></div>
							{@render buyBtn('buyBusiness', key, fromNaira(b.price, cur, v.now), owned, 'Owned', 0)}
						</div>
					{/each}
				</div>
				<h3 style="margin-top: 6px">🌴 Land in Epe</h3>
				<p class="tiny muted">{local(LAND.price)} a plot, grows {Math.round(LAND.weeklyGrowth * 100)} % a week from when you buy. You own {p.land ?? 0}. {p.land ? `A plot sells for ${local(landValue)} today after the ${Math.round(LAND.sellFee * 100)} % agent fee.` : `Selling costs a ${Math.round(LAND.sellFee * 100)} % agent fee.`} Omo onile not included. You can buy from abroad too; everybody's uncle does.</p>
				<div class="row">
					<input type="number" min="1" max="20" bind:value={landCount} aria-label="Plots" style="max-width: 90px" />
					<ActForm type="buyLand" params={g('buyLand', { count: landCount })} cls="btn sm {shortBy(landCost) > 0 ? 'need' : 'primary'}" label={shortBy(landCost) > 0 ? `Need ${fmtMoney(shortBy(landCost), cur)} more` : 'Buy'} disabled={shortBy(landCost) > 0} confirmText={isBig(landCost) ? `Tap again: ${fmtMoney(landCost, cur)}` : ''} />
					<ActForm type="sellLand" params={g('sellLand', { count: landCount })} cls="btn sm" label="Sell" disabled={(p.land ?? 0) < 1} />
				</div>
			</div>
		{/if}

		{#if widgets.includes('campus') && ng}
			<div id="widget-campus"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>🎓 Campus</h3>{#if p.uni}<span class="chip {p.uni.done ? 'good' : ''}">{p.uni.done ? `B.Sc. ${CAMPUS.depts[p.uni.dept]?.name}` : `${CAMPUS.depts[p.uni.dept]?.name} · ${p.uni.semester}/${CAMPUS.semesters}`}</span>{/if}</div>
				{#if !p.uni}
					<p class="tiny muted">A degree in {CAMPUS.semesters} semesters. Graduates earn {Math.round(CAMPUS.gradPayBonus * 100)} % more per shift, start jobs at level 2 and get +{CAMPUS.gradVisaBonus} at the embassy. Acceptance fee {fmtMoney(CAMPUS.acceptanceFee, 'NGN')}.</p>
					<div class="list">
						{#each Object.entries(CAMPUS.depts) as [key, d] (key)}
							<div class="item"><div class="grow"><p><b>{d.emoji} {d.name}</b></p><p class="tiny muted">Grows {SKILLS[d.skill].emoji} {SKILLS[d.skill].name}</p></div><ActForm type="enrol" params={g('enrol', { dept: key })} cls="btn sm" label="Enrol" /></div>
						{/each}
					</div>
				{:else if p.uni.done}
					<p class="small">CGPA <b>{cgpaOf(p).toFixed(2)}</b> · {degreeClass(cgpaOf(p))}. The certificate is in a frame at your mother's house.</p>
				{:else}
					{@const lectureWait = cooldownLeft('lecture')}
					<div><div class="row between tiny muted"><span>Semester {p.uni.semester} lectures</span><span>{p.uni.lectures}/{CAMPUS.lecturesPerSemester}</span></div><div class="bar info"><i style="width: {(p.uni.lectures / CAMPUS.lecturesPerSemester) * 100}%"></i></div></div>
					{#if p.uni.grades.length}<p class="tiny muted">CGPA so far {cgpaOf(p).toFixed(2)} · {degreeClass(cgpaOf(p))}</p>{/if}
					<div class="row">
						<ActForm type="lecture" params={g('lecture')} cls="btn grow" label={lectureWait > 0 && p.uni.lectures < CAMPUS.lecturesPerSemester ? `Next lecture in ${lectureWait > 90 * 60_000 ? `${Math.ceil(lectureWait / 3_600_000)} h` : mins(lectureWait)}` : `Attend lecture · −${CAMPUS.lectureEnergy}⚡`} disabled={p.uni.lectures >= CAMPUS.lecturesPerSemester || lectureWait > 0} />
						<ActForm type="exam" params={g('exam')} cls="btn primary grow" label="Sit exam · {fmtMoney(CAMPUS.examFee, 'NGN')}" disabled={p.uni.lectures < CAMPUS.lecturesPerSemester} />
					</div>
					<p class="tiny muted">One lecture every {Math.round(CAMPUS.lectureGapMs / 3_600_000)} hours: a degree takes weeks, not an afternoon. Good vibes and the matching skill lift your grade. Bookworms get a head start.</p>
				{/if}
			</div>
		{/if}

		{#if widgets.includes('study')}
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>📚 IELTS</h3><span class="chip {p.english >= 60 ? 'good' : ''}">{p.english ? `band ${(p.english / 10).toFixed(1)}` : 'no score yet'}</span></div>
				<div><div class="row between tiny muted"><span>Readiness</span><span>{p.englishProgress}%</span></div><div class="bar info"><i style="width: {p.englishProgress}%"></i></div></div>
				<div class="row">
					<ActForm type="study" params={g('study')} cls="btn grow" label={shut ? shutLabel : `Study · ${fmtMoney(STUDY.price, 'NGN')} · −${STUDY.energy}⚡`} disabled={shut} />
					<ActForm type="sitTest" params={g('sitTest')} cls="btn primary grow" label={shut ? shutLabel : `Sit IELTS · ${fmtMoney(TEST.price, 'NGN')}`} disabled={shut || p.englishProgress < TEST.minProgress} />
				</div>
				<p class="tiny muted">Real fee: <span class="real">{TEST.realPrice}</span>. Readiness above 70 % usually gets you 6.0+.</p>
			</div>
		{/if}

		{#if widgets.includes('japa')}
			<div class="card accent stack" style="gap: 8px; margin-bottom: 12px">
				<h3>✈️ Japa desk</h3>
				<p class="tiny muted">{born.id === 'NG' ? 'Passport, plan, offer, proof of funds, visa, ticket. And the hustles everybody whispers about.' : `At home you say ${born.leave}. Passport, plan, offer, proof of funds, visa, ticket.`}</p>
				<a class="btn primary" href="/play/japa">Open the Japa desk</a>
			</div>
		{/if}

		{#if widgets.includes('travel') && ng && born.id === 'NG'}
			<div id="widget-travel"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<h3>🛫 Fly within Nigeria</h3>
				<p class="tiny muted">Your home and job stay where they are, and so does the rent: every room you keep pays on Saturday. Careers are city-bound; you can take another one where you land.</p>
				{#if held}<p class="tiny bad" data-passport-held>🛂 Your passport is with the court. No flights until the case is behind you.</p>{/if}
				{#if leaseHere}
					<label class="giveup" data-give-up>
						<input type="checkbox" bind:checked={giveUp} disabled={leaseHere.arrears > 0} />
						<span class="tiny"><b>Give up my room in {cityLabel}</b> when I leave.{#if leaseHere.arrears > 0}{' '}Clear the {fmtMoney(leaseHere.arrears, leaseHere.cur)} arrears first.{:else if stakesHere?.text}{' '}{stakesHere.text}{:else}{' '}No rent here while you are away.{/if}</span>
					</label>
				{/if}
				{#each NG_CITIES.filter((c) => c !== p.city) as c (c)}
					{@const up: Record<string, number> = giveUp && leaseHere && !(leaseHere.arrears > 0) ? { giveUp: 1 } : {}}
					<div class="card" style="padding: 10px" data-travel-to={c}>
						<p class="small"><b>{NG_CITY_INFO[c].name}</b> <span class="tiny muted">{NG_CITY_INFO[c].code}</span></p>
						<div class="row wrap-row" style="margin-top: 6px">
							<ActForm type="travel" params={g('travel', { to: c, mode: 'bus', ...up })} cls="btn sm" label="{TRAVEL.bus.emoji} Night bus {fmtMoney(TRAVEL.bus.price, 'NGN')}" disabled={held} />
							<ActForm type="travel" params={g('travel', { to: c, mode: 'economy', ...up })} cls="btn sm" label="{TRAVEL.economy.emoji} Economy {fmtMoney(TRAVEL.economy.price, 'NGN')}" disabled={held} />
							<ActForm type="travel" params={g('travel', { to: c, mode: 'business', ...up })} cls="btn sm" label="{TRAVEL.business.emoji} Business {fmtMoney(TRAVEL.business.price, 'NGN')}" disabled={held} />
							<ActForm type="travel" params={g('travel', { to: c, mode: 'first', ...up })} cls="btn sm" label="{TRAVEL.first.emoji} First {fmtMoney(TRAVEL.first.price, 'NGN')}" disabled={held} />
							{#if p.jet}<ActForm type="travel" params={g('travel', { to: c, mode: 'jet', ...up })} cls="btn sm primary" label="{TRAVEL.jet.emoji} Your jet" disabled={held} />{/if}
						</div>
					</div>
				{/each}
			</div>
		{/if}

		{#if widgets.includes('jets')}
			<div id="widget-jets"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>🛩️ Private hangar</h3>{#if p.jet}<span class="chip good">{JETS[p.jet].emoji} {JETS[p.jet].name}</span>{/if}</div>
				<p class="tiny muted">For when the Range is no longer enough. Free intercity travel, a weekly bill that would fund a hospital, and a flex that ends arguments.</p>
				<div class="list">
					{#each Object.entries(JETS) as [key, j] (key)}
						<div class="item">
							<div class="grow"><p><b>{j.emoji} {j.name}</b></p><p class="tiny muted">{local(j.price)} · {local(j.upkeep)}/wk · +{j.flex}✨/wk</p></div>
							{@render buyBtn('buyJet', key, fromNaira(j.price, cur, v.now), p.jet === key, 'Yours', jetCredit)}
						</div>
					{/each}
				</div>
			</div>
		{/if}

		{#if widgets.includes('furniture')}
			<div id="widget-furniture"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>🛋️ Your room</h3><span class="chip">{myRoom?.count ?? (p.furniture ?? []).length} {(myRoom?.count ?? 0) === 1 ? 'thing' : 'things'}{#if myRoom?.inBoxes} · {myRoom.inBoxes} boxed{/if}</span></div>
				{#if myRoom}
					<RoomCard view={myRoom.view} title={housing[p.housing]?.name} stats={myRoom.stats} href="/play/home" cta="Design your room" winter={v.winter}>
						<div class="stack" style="gap: 4px" data-checklist={myRoom.checklist.done}>
							<div class="row between tiny muted"><span>First room checklist</span><span>{myRoom.checklist.done}/{myRoom.checklist.steps.length}{myRoom.checklist.rewarded ? ' · +10✨ paid' : ''}</span></div>
							<div class="bar good"><i style="width: {(myRoom.checklist.done / myRoom.checklist.steps.length) * 100}%"></i></div>
							{#if myRoom.next}<p class="tiny muted">Next: {myRoom.next}</p>{/if}
						</div>
					</RoomCard>
				{:else}
					<a class="btn primary" href="/play/home">Design your room</a>
				{/if}
				<div class="room">
					{#each (p.furniture ?? []) as f (f)}<span class="piece" class:boxed={myRoom?.boxed.has(f)} title={itemOf(f)?.name ?? f}>{itemOf(f)?.emoji ?? '📦'}</span>{:else}{#if !myRoom?.count}<span class="tiny muted">Empty. A mat on the floor and a charger.</span>{/if}{/each}
				</div>
				<p class="tiny muted">Only what is placed in this city's room counts: your best bed raises your energy cap, and the rest changes hunger, hygiene and weekly vibes. You need a room first, not a couch.</p>
				<div class="list">
					{#each quickBuy as [key, f, price] (key)}
						{@const owned = (p.furniture ?? []).includes(key)}
						<div class="item">
							<div class="grow"><p><b>{f.emoji} {f.name}</b></p><p class="tiny muted">{fmtMoney(price, cur)} · {f.blurb}{quickFx(f)}</p></div>
							<ActForm type="buyFurniture" params={{ key }} cls="btn sm {owned ? '' : 'primary'}" label={owned ? 'Owned' : 'Buy'} disabled={owned} />
						</div>
					{/each}
				</div>
			</div>
		{/if}

		{#if widgets.includes('cars')}
			<div id="widget-cars"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>🚗 Garage</h3>{#if p.car}<span class="chip good">{CARS[p.car].emoji} {CARS[p.car].name}</span>{/if}</div>
				{#if p.car}
					<p class="tiny muted">"{CARS[p.car].nick}." Upkeep {local(CARS[p.car].upkeep)}/week, +{carFlexPerDay(CARS[p.car].flex)}✨ every day it is fuelled. Trade-in value 60 %.</p>
					<ActForm type="sellCar" cls="btn sm ghost" label="Sell it" confirmText="Tap again to sell at 60 %" />
				{:else}
					<p class="tiny muted">No car. {p.city === 'houston' ? 'In Houston that is a problem.' : 'Danfo and ride-hail for now.'}</p>
				{/if}
				<div class="list">
					{#each Object.entries(CARS) as [key, c] (key)}
						<div class="item">
							<div class="grow"><p><b>{c.emoji} {c.name}</b> <span class="chip tier t{carTier(c.price)}">{TIER_NAMES[carTier(c.price)]}</span> <span class="muted tiny">"{c.nick}"</span></p><p class="tiny muted">{local(c.price)} · {local(c.upkeep)}/wk · +{carFlexPerDay(c.flex)}✨/day</p></div>
							{@render buyBtn('buyCar', key, fromNaira(c.price, cur, v.now), p.car === key, 'Yours', carCredit)}
						</div>
					{/each}
				</div>
			</div>
		{/if}

		{#if widgets.includes('party') && place}
			<div id="widget-party"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<h3>🎉 Owambe</h3>
				{#each data.parties.filter((x) => x.place === place.id || true) as party (party.id)}
					<div class="card" style="padding: 10px">
						<div class="row between"><p class="small"><b>@{party.hostHandle}</b>'s party</p><span class="chip accent">pot {local(party.pot)}</span></div>
						<p class="tiny muted">Until {new Date(party.until).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}. Sprayed {local(party.sprayed)} so far.</p>
						<div class="row wrap-row" style="margin-top: 6px">
							{#if party.hostId === p.id}
								<form method="POST" action="?/social" use:enhance={safe()} class="row" style="gap: 6px"><input type="hidden" name="kind" value="spray" /><input type="hidden" name="party" value={party.id} />{#if goField && here !== party.place}<input type="hidden" name="go" value={goField} />{/if}<span class="naira"><input name="spray" type="number" min="1000" step="1000" bind:value={sprayAmount} style="max-width: 120px" aria-label="Spray more, in naira" /></span><button class="btn sm primary">💸 Spray more</button>{#if sprayLocal}<span class="tiny muted">{sprayLocal}</span>{/if}</form>
							{:else}
								<form method="POST" action="?/social" use:enhance={safe()}><input type="hidden" name="kind" value="attend" /><input type="hidden" name="party" value={party.id} />{#if goField && here !== party.place}<input type="hidden" name="go" value={goField} />{/if}<button class="btn sm primary">🕺 Attend & pick money</button></form>
							{/if}
						</div>
					</div>
				{:else}
					<p class="tiny muted">No party on right now. Throw one.</p>
				{/each}
				<form method="POST" action="?/social" use:enhance={safe()} class="stack" style="gap: 6px">
					<input type="hidden" name="kind" value="party" /><input type="hidden" name="place" value={place.id} />{#if goField && here !== place.id}<input type="hidden" name="go" value={goField} />{/if}
					<p class="tiny muted">Hall {local(PARTY.hostFee)} plus whatever you put in the pot (min ₦{Math.round(PARTY.minSpray / 100).toLocaleString()}{cur === 'NGN' ? '' : ` ≈ ${local(PARTY.minSpray)}`}). Guests pick 5–20 % of the pot each, {PARTY.hours} hours. You get the gist, the vibes, and the photos.</p>
					<div class="row"><span class="naira grow"><input name="spray" type="number" min="1000" step="1000" bind:value={sprayAmount} aria-label="Spray money, in naira" /></span><button class="btn primary">Throw a party</button></div>
					<p class="tiny muted">Spray is in naira{sprayLocal ? `: ₦${(Number(sprayAmount) || 0).toLocaleString()} ${sprayLocal}` : ''}.</p>
				</form>
			</div>
		{/if}

		{#if widgets.includes('radio')}
			<div id="widget-radio"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<h3>📻 Now playing</h3>
				{#each data.radio as r (r.id)}
					<div class="item"><div class="grow"><p class="small">🎵 <b>{r.song}</b></p><p class="tiny muted">requested by @{r.handle} · {new Date(r.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</p></div></div>
				{:else}
					<p class="tiny muted">Dead air. Request something.</p>
				{/each}
				<form method="POST" action="?/social" use:enhance={safe()} class="row" style="gap: 6px">
					<input type="hidden" name="kind" value="song" />
					<input name="song" maxlength="80" placeholder="Artist – song" aria-label="Song request: artist and title" required />
					<button class="btn sm primary">Request · {local(RADIO.requestFee)}</button>
				</form>
			</div>
		{/if}

		{#if widgets.includes('police')}
			<PolicePanel player={p} now={v.now} {g} {shut} />
		{/if}

		{#if widgets.includes('status')}
			<div id="widget-status"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>{destOf?.flag} Status</h3><span class="chip">{p.status} · week {v.weeksAbroad}</span></div>
				<p class="tiny muted">
					{#if p.status === 'student'}Graduate after {ABROAD.graduateAfterWeeks} weeks. PR needs {ABROAD.prAfterWeeks} weeks and {fmtMoney(ABROAD.prSavings[cur], cur)} saved; the fee is {fmtMoney(ABROAD.prFee[cur], cur)}.{:else if p.status === 'graduate' || p.status === 'worker'}PR after {ABROAD.prAfterWeeks} weeks with {fmtMoney(ABROAD.prSavings[cur], cur)} in savings. The fee, {fmtMoney(ABROAD.prFee[cur], cur)}, comes out of them.{:else if p.status === 'pr'}Citizenship after {ABROAD.citizenAfterWeeks} weeks: pass the {ABROAD.citizenTest.names[cur] || 'citizenship test'}, then {fmtMoney(ABROAD.citizenFee[cur], cur)}.{#if p.cooldowns.citizenTestPassed} Test passed.{/if}{:else}You are a citizen. {homeName(p)} is now "back home".{/if}
				</p>
				{#if p.tainted}<p class="tiny bad">Your proof of funds was borrowed. If somebody reports you and immigration looks again, you are on the next flight home.</p>{/if}
				<div class="stack" style="gap: 8px">
					{#if p.status === 'graduate' || p.status === 'worker'}<ActForm type="applyPr" params={g('applyPr')} cls="btn" label="Apply for PR" disabled={held} />{/if}
					{#if p.status === 'pr'}<ActForm type="applyCitizenship" params={g('applyCitizenship')} cls="btn" label="Apply for citizenship" disabled={held} />{/if}
					<ActForm type="ijgb" cls="btn" label="Fly to {homeName(p)} for December · {fmtMoney(ABROAD.ijgbTicket[cur], cur)}" disabled={v.onVacation} />
					<ActForm type="returnHome" cls="btn ghost" label="Come back for good" confirmText="Tap again to end the run" />
				</div>
			</div>
		{/if}

		{#if widgets.includes('send')}
			<div id="widget-send"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<h3>💸 Send money home</h3>
				<p class="tiny muted">2 % fee. Lowers family pressure. To send to a real player, use their profile.</p>
				<div class="row">
					<input type="number" min="1000" step="1000" bind:value={sendNaira} aria-label="Naira amount" />
					<ActForm type="sendHome" params={{ naira: sendNaira }} cls="btn primary" label="Send · {fmtMoney(sendCost, cur)}" />
				</div>
			</div>
		{/if}

		{#snippet gambleLimits()}
			<p class="tiny muted" data-gamble-limits>18+ · at most {local(GAMBLE.dailyLossCap)} down a day across the casino and JapaBet ({local(gamble.leftNaira)} left today) · a {GAMBLE.coolOffMs / 60_000}-minute pause after {GAMBLE.coolOffAfter} losses in a row.{#if gamble.coolUntil} <b>Paused until {new Date(gamble.coolUntil).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' })}, Lagos time.</b>{/if}</p>
		{/snippet}
		{#if widgets.includes('casino')}
			<div id="widget-casino"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<h3>🎰 Roulette</h3>
				<p class="tiny muted">{Math.round(CASINO.winChance * 100)} % to double your stake. Between {local(CASINO.minStake)} and {local(CASINO.maxStake)}. The house edge is the whole business.</p>
				{@render gambleLimits()}
				<div class="row">
					<input type="number" min="1" step="any" bind:value={stake} aria-label="Stake" />
					<ActForm type="casino" params={g('casino', { stake })} cls="btn primary" label="Spin" />
				</div>
			</div>
		{/if}

		{#if widgets.includes('bet')}
			<div id="widget-bet"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<h3>⚽ Today's fixtures · Eko League</h3>
				<p class="tiny muted">Kick-off at {BETTING.kickoffs.map((h) => `${h}:00`).join(' and ')} Lagos time. Bets settle after the final whistle. Max {local(BETTING.maxStake)}.</p>
				{@render gambleLimits()}
				{#each data.fixtures as f (f.fixture)}
					{@const mine = myBet(f.fixture)}
					<div class="card" style="padding: 10px">
						<div class="row between"><p class="small"><b>{f.home}</b> v <b>{f.away}</b></p><span class="chip" title="Lagos time (WAT)">{new Date(f.kickoff).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' })} WAT</span></div>
						{#if mine}
							<p class="tiny good">You have {fmtMoney(mine.stake, cur)} on {mine.pick} at {mine.odds.toFixed(1)}.</p>
						{:else if v.now >= f.kickoff}
							<p class="tiny muted">Kicked off. Bets closed.</p>
						{:else}
							<div class="row" style="margin-top: 6px">
								<input type="number" min="1" step="any" bind:value={betStake} aria-label="Bet stake" style="max-width: 110px" />
								<ActForm type="bet" params={{ fixture: f.fixture, pick: 'home', stake: betStake }} cls="btn sm" label="Home {f.odds.home.toFixed(1)}" />
								<ActForm type="bet" params={{ fixture: f.fixture, pick: 'draw', stake: betStake }} cls="btn sm" label="Draw {f.odds.draw.toFixed(1)}" />
								<ActForm type="bet" params={{ fixture: f.fixture, pick: 'away', stake: betStake }} cls="btn sm" label="Away {f.odds.away.toFixed(1)}" />
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}

		{#if widgets.includes('gov')}
			<div id="widget-gov"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>🏛️ {GOV.name}</h3>{#if data.governor}<span class="chip accent">Gov @{data.governor.handle}</span>{/if}</div>
				{#if data.governor}<p class="tiny muted">This week's governor promised: "{data.governor.manifesto}"</p>{:else}<p class="tiny muted">No governor yet. The seat is empty and the budget is missing.</p>{/if}
				<p class="tiny muted">Votes close Saturday midnight Lagos time. The winner governs next week and collects {local(GOV.stipend)} "security vote".</p>
				<a class="btn sm" href="/play/gov">Open the State House</a>
			</div>
		{/if}

		{#if widgets.includes('plots')}
			<div id="widget-plots"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<h3>🌊 Sea plots</h3>
				<p class="tiny muted">Rent a plot on the lagoon for {local(SEA_PLOTS.price)} a week. Your name goes on the water. {SEA_PLOTS.maxPerPlayer} per person. Eko Atlantic started like this.</p>
				<div style="display: grid; grid-template-columns: repeat({SEA_PLOTS.cols}, 1fr); gap: 6px">
					{#each Array(SEA_PLOTS.rows) as _, row (row)}
						{#each Array(SEA_PLOTS.cols) as _, col (col)}
							{@const t = plotTaken(col, row)}
							{#if t}
								<div class="chip" style="justify-content: center; background: {t.handle === p.handle ? 'var(--accent)' : '#3f9fd6'}; color: #fff; border: 0; font-size: 0.62rem; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; display: block; text-align: center; min-height: 40px; line-height: 32px" title="@{t.handle}">@{t.handle}</div>
							{:else}
								<form method="POST" action="?/social" use:enhance={safe()} style="display: contents"><input type="hidden" name="kind" value="plot" /><input type="hidden" name="col" value={col} /><input type="hidden" name="row" value={row} /><button class="btn sm" style="width: 100%; min-height: 40px; padding: 2px; font-size: 0.7rem" aria-label="Rent sea plot {String.fromCharCode(65 + row)}{col + 1}">{String.fromCharCode(65 + row)}{col + 1}</button></form>
							{/if}
						{/each}
					{/each}
				</div>
			</div>
		{/if}

		{#if widgets.includes('gist') && place}
			<div id="widget-gist"></div>
			<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)">
				<div class="row between"><h3>🗣️ Gist</h3><a class="tiny" href="/play/gist">All gist</a></div>
				<form method="POST" action="?/social" use:enhance={safe()} class="stack" style="gap: 6px">
					<input type="hidden" name="kind" value="post" />
					<input type="hidden" name="place" value={place.id} />
					<textarea name="body" rows="2" maxlength="280" placeholder="What's the gist at {place.name}? 👀" aria-label="Your gist at {place.name}"></textarea>
					<button class="btn sm primary" style="align-self: flex-end">Post</button>
				</form>
				{#each data.gist as g (g.id)}
					<div class="item"><div class="grow"><p class="small"><b>@{g.handle}</b> <span class="tiny muted">{new Date(g.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span></p><p class="small">{g.body}</p></div>
						<form method="POST" action="?/social" use:enhance={safe()}><input type="hidden" name="kind" value="like" /><input type="hidden" name="post" value={g.id} /><button class="btn sm {g.liked ? 'on' : ''}">❤️ {g.likes}</button></form></div>
				{:else}
					<p class="tiny muted">Quiet. Be the first to talk.</p>
				{/each}
			</div>
		{/if}

		{#if widgets.includes('billboard')}
			<div id="widget-billboard"></div>
			<div style="margin-bottom: 12px">
				<Billboard slotKey={adSlot} ad={data.billboards[adSlot] ?? null} />
				<p class="tiny muted" style="margin-top: 8px">Two prices. Businesses pay real money (<a href="/advertise" target="_blank" rel="noopener">rate card</a>). You pay game money: <b>{local(BILLBOARD_SLOTS[adSlot].priceNaira * 100 * 100)} a week</b> from your cash.</p>
				<form method="POST" action="?/social" use:enhance={safe()} class="row" style="gap: 6px; margin-top: 8px">
					<input type="hidden" name="kind" value="bookAd" /><input type="hidden" name="slot" value={adSlot} />
					<input name="headline" maxlength="60" placeholder="Your headline" aria-label="Billboard headline" required />
					<button class="btn sm primary">Book a week</button>
				</form>
			</div>
		{/if}
		</fieldset>
	{/if}
{/snippet}

{#if view === 'stage' && (place || lot) && open}
	{#if VenueStageC}
		<VenueStageC player={p} place={open} now={v.now} winter={v.winter} coat={hasWinterCover(p)} intent={stageIntent} people={(data as { here?: { handle: string; look: Look | null }[] }).here ?? []} list={placeList} onresult={stageResult} onexit={stageExit} />
	{/if}
{:else if view === 'card' && (place || lot) && open}
	<!-- the lot card is the place card (CITY-ALIVE §9 A): its hours and its keeper's line on top -->
	<PlaceCard
		title={place ? `${place.emoji} ${place.name}` : lotTitle}
		area={place ? place.area : `${lotLabel} · ${lot?.district ?? ''}`}
		blurb={place?.blurb ?? ''}
		status={lotSt}
		{keeper}
		{quotes}
		picked={cardPick}
		modeWord={(m) => modeWord(p, m)}
		tags={cardTags}
		chat={cardChat}
		people={peopleAt(open)}
		onShift={!!p.shift}
		blocked={goBlocked}
		home={open === 'home'}
		refusal={quotes.length && !quotes.some((q) => q.ok) ? autoRefusal(p, open, Math.max(v.now, Date.now())) : ''}
		onpick={(m) => (pick = m)}
		ongo={goTo}
		onclose={() => (open = null)}
		list={placeList}
	/>
{:else if view === 'doorstep' && lot && open}
	<!-- a house has no inside: the doorstep (§3.3, §9 C) -->
	<Doorstep
		title={lotTitle}
		where="{lot.district}{open === here ? ' · you are here' : doorKm !== null ? ` · ${doorKm.toFixed(1)} km` : ''}"
		line={lotFlavour(lot)}
		{ng}
		area={lot.area}
		areaName={lot.area ? (AREAS[lot.area]?.name ?? '') : ''}
		sale={saleNear}
		owner={doorOwner}
		mine={doorMine}
		{quotes}
		picked={cardPick}
		blocked={goBlocked}
		refusal={quotes.length && !quotes.some((q) => q.ok) ? autoRefusal(p, open, Math.max(v.now, Date.now())) : ''}
		onShift={!!p.shift}
		onpick={(m) => (pick = m)}
		ongo={goTo}
		onclose={() => (open = null)}
	/>
{:else if lm}
	<!-- a landmark (§3.4): an info card; the nearest venue is one tap away -->
	<Sheet title="{lm.emoji} {lm.name}" open={true} onclose={() => (landmark = null)}>
		<div class="stack lmcard" style="gap: 10px" data-landmark={lm.name}>
			<p class="small">{lm.lines[0]}</p>
			<p class="small muted">{lm.lines[1]}</p>
			{#if lm.near}
				{@const nearId = lm.near.id}
				<button type="button" class="btn block lmnear" data-landmark-near={nearId} onclick={() => select(nearId)}>{lm.near.emoji} Nearest place: {lm.near.name} ›</button>
			{/if}
		</div>
	</Sheet>
{:else}
	<Sheet title={place ? `${place.emoji} ${place.name}` : lot ? lotTitle : ''} open={view === 'sheet'} onclose={() => (open = null)}>
		{@render placeList()}
	</Sheet>
{/if}
{#if JusticeC && (p.justice || p.warrant || justiceUi.verdict)}<JusticeC player={p} serverNow={v.now} timeScale={v.timeScale} />{/if}
{#if ng}
	<Coach handle={p.handle} steps={coachList} eligible={coachNew} checks={coachChecks} bottom={following ? 0 : ovBottomH} hidden={!!open || travelling || aroundOpen || !!landmark || following} />
{/if}
{#if aroundOpen}
	<AroundHere rows={around} people={(data as { counts?: Record<string, number> }).counts ?? {}} onpick={(id) => { aroundOpen = false; select(id); }} onclose={() => (aroundOpen = false)} />
{/if}

<style>
	/* ----- overlays: compact cards, fade while the map is dragged ----- */
	.cityview > .ov > :global(*) { transition: opacity 0.18s ease; }
	.cityview.dragging > .ov > :global(*) { opacity: 0.2; }
	.onboard h2 { font-size: 1.1rem; }
	.onboard .blurb { margin: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; min-height: 44px; }
	/* the ✕ keeps its small look; its target is 44 px (SIM-SPEC §7.3) */
	.x { min-height: 44px; min-width: 44px; padding: 2px 8px; margin: -10px -10px -6px 0; }
	.checklist .chip { font-size: 0.7rem; }
	.checklist.inner { display: flex; flex-direction: column; gap: 4px; border-top: 1px solid color-mix(in srgb, var(--accent) 30%, var(--line)); padding-top: 6px; }
	@media (max-width: 480px) {
		.blurb:not(.open) { display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
		.onboard .hint { display: none; }
	}
	.chip.todo { cursor: pointer; font: inherit; font-size: 0.7rem; font-weight: 600; color: var(--fg); border-color: color-mix(in srgb, var(--accent) 50%, var(--line)); background: color-mix(in srgb, var(--accent) 10%, var(--card)); }

	/* ----- the work bar: one clear row per thing, the button gets the full width ----- */
	.workbar.jobs { flex-direction: column; align-items: stretch; gap: 6px; }
	.jobrow { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; align-items: center; }
	.jobslbl { flex: 0 0 auto; line-height: 1.1; }
	.jobslbl .tiny { display: block; }
	.workbar.jobs { padding: 8px 10px; }
	.jobrow :global(.btn) { flex: 0 0 auto; }
	.workbar.job { flex-direction: column; align-items: stretch; gap: 6px; }
	.jobtitle { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.workbar.job .bar { margin: 0; }
	.chip.tier { font-size: 0.62rem; padding: 0 6px; vertical-align: 1px; text-transform: uppercase; letter-spacing: 0.04em; font-weight: 700; }
	.chip.tier.t1 { color: #1e40af; border-color: #bfdbfe; background: #eff6ff; }
	.chip.tier.t2 { color: #7c2d12; border-color: #fed7aa; background: #fff7ed; }
	.chip.tier.t3 { color: #713f12; border-color: #fde68a; background: #fefce8; }
	.chip.energy { background: rgba(255, 255, 255, 0.25) !important; color: inherit !important; padding: 1px 7px; }
	/* Clock in from a distance: the ride and its fare on the first line, what the shift pays under it */
	.workbar :global(.btn.clockin) { white-space: normal; line-height: 1.2; padding-top: 6px; padding-bottom: 6px; }
	.ci { display: flex; flex-direction: column; align-items: center; gap: 1px; min-width: 0; max-width: 100%; }
	.ci-main { font-weight: 700; overflow-wrap: anywhere; text-align: center; }
	.ci-sub { font-size: 0.72rem; font-weight: 600; opacity: 0.85; font-variant-numeric: tabular-nums; }

	/* ----- the place strip: the place you are at wears a pin; a cell replaces it ----- */
	.tabs .btn.here { box-shadow: inset 0 0 0 2px var(--accent); }
	.tabs .pin { margin-right: 1px; }
	.place-chip { display: inline-flex; align-items: stretch; flex: 0 0 auto; }
	.place-chip > .btn { border-top-right-radius: 0; border-bottom-right-radius: 0; }
	.place-star { display: inline-flex; align-items: center; justify-content: center; width: 44px; min-height: 44px; align-self: stretch; padding: 0; border: 1px solid var(--line); border-left: 0; border-radius: 0 8px 8px 0; background: var(--bg-2); color: var(--muted); font: inherit; font-size: 1rem; cursor: pointer; }
	.place-star[aria-pressed='true'] { color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, var(--bg-2)); }
	.place-star:focus-visible { position: relative; z-index: 1; outline: 3px solid var(--lagoon); outline-offset: 2px; }
	.tabs .cellchip { background: var(--bad, #ef5a6f); color: #fff; border-color: transparent; }
	.shiftbtns { gap: 6px; flex: 0 0 auto; }
	/* the workbar's task line (WORK-SPEC §7.7): a plain button, still, no badge */
	.offerline {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		min-height: 44px;
		margin-top: 6px;
		padding: 6px 10px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--bg-2);
		color: var(--fg);
		font: inherit;
		font-size: 0.82rem;
		font-weight: 700;
		text-align: left;
		cursor: pointer;
		overflow-wrap: anywhere;
	}
	.offerline:focus-visible { outline: 3px solid var(--lagoon); outline-offset: 2px; }
	/* the drive view (WORK-SPEC §2.15): the shift card, chip and panel over the map; the top cards step aside while following */
	.driveov { position: absolute; inset: 0; z-index: 6; pointer-events: none; }
	.driveov :global([data-shift]), .driveov :global([data-task-chip]), .driveov :global([data-task-panel]) { pointer-events: auto; }
	.cityview.following > :global(.ov.top) { display: none; }
	.chip.who { font: inherit; font-size: 0.78rem; cursor: pointer; }
	/* ----- the place strip ----- */
	.striprow { display: flex; align-items: center; gap: 6px; }
	.striprow .tabs { flex: 1; min-width: 0; scroll-behavior: smooth; }
	.nudge { display: none; flex: 0 0 auto; min-width: 34px; background: rgba(255, 255, 255, 0.95); border-color: transparent; box-shadow: 0 4px 10px rgba(0, 0, 0, 0.18); }
	@media (min-width: 1024px) and (hover: hover) and (pointer: fine) {
		.nudge { display: inline-flex; }
	}

	/* ----- buying ----- */
	:global(.btn.need) { background: var(--bg-2); color: var(--muted); border-style: dashed; opacity: 0.9; font-size: 0.78rem; }
	.naira { position: relative; display: inline-flex; }
	.naira::before { content: '₦'; position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--muted); font-weight: 700; pointer-events: none; }
	.naira input { padding-left: 24px; }
	.tryon { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 12px; padding: 8px 12px; margin-bottom: 10px; background: var(--card); }

	/* ----- desktop: the map column on the left, sheets dock on the right ----- */
	@media (min-width: 1100px) {
		.cityview > .ov { margin-left: 16px; }
		:global(.hud.float > .wrap) { margin-left: 16px !important; }
	}

	/* ----- short screens (phones in landscape): HUD left, cards right, no page scroll ----- */
	@media (max-height: 500px) and (orientation: landscape) {
		.cityview { min-height: 0; }
		.cityview > .ov.top { left: auto; right: 0; margin: 0; width: min(46%, 420px); padding-top: 8px !important; max-height: calc(100% - 64px); overflow-y: auto; }
		:global(.hud.float > .wrap) { max-width: min(50%, 420px) !important; margin: 6px 0 0 8px !important; }
		:global(.hud.float .fx), :global(.hud.float .stat .lbl) { display: none; }
		.cityview > .ov.bottom { max-width: none; padding-bottom: 6px; }
		.workbar.job .row:nth-child(2) { display: none; }
		.cityview > .ov.bottom > .workbar { max-width: 480px; }
		.workbar.job { flex-direction: row; align-items: center; }
		.workbar.job > .row:first-child { flex: 1; min-width: 0; }
		.workbar.job :global(.btn.block) { width: auto; min-height: 36px; }
		.onboard p { display: none; }
	}
	/* a piece in a box at this home (the Home sheet's strip) */
	.room .piece.boxed { opacity: 0.45; filter: grayscale(0.6); }
	.areacard { max-height: 46vh; overflow: auto; }
	/* ----- CITY-ALIVE: Around here, a lot's head line, the landmark card ----- */
	.aroundbar { display: flex; justify-content: flex-end; gap: 8px; pointer-events: none; }
	.aroundbtn { pointer-events: auto; min-height: 44px; background: rgba(255, 255, 255, 0.96); color: #1b2333; border-color: transparent; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18); font-weight: 700; }
	.lothead { margin: 0 0 12px; }
	/* the widgets' wrapper: no frame; disabled (a closed lot) greys every button in it */
	.shutset { border: 0; padding: 0; margin: 0; min-width: 0; }
	.shutset[disabled] :global(.btn) { opacity: 0.55; }
	.lmnear { justify-content: flex-start; white-space: normal; text-align: left; }
	.tenure { padding: 6px 10px; border-radius: 10px; background: var(--card); border: 1px solid var(--line); }
	.noticebar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 8px 10px; border-radius: 12px; background: color-mix(in srgb, var(--bad) 10%, var(--card)); border: 1px solid color-mix(in srgb, var(--bad) 45%, var(--line)); }
	.heldline { display: block; color: var(--bad); font-weight: 600; text-decoration: none; padding: 4px 0; }
	.giveup { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border-radius: 10px; background: var(--card); border: 1px solid var(--line); cursor: pointer; margin: 0; }
	.giveup input[type='checkbox'] { width: 20px; height: 20px; min-height: 0; padding: 0; margin: 1px 0 0; flex: none; accent-color: var(--accent); }
	.giveup span { flex: 1; min-width: 0; }
	.total { color: var(--fg); }
	.roomteaser { display: flex; align-items: center; gap: 10px; margin: 0 0 14px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg-2); color: inherit; text-decoration: none; }
	.roomteaser .grow { display: flex; flex-direction: column; min-width: 0; }
	.roomteaser .emo { flex: 0 0 auto; display: grid; place-items: center; min-width: 48px; height: 48px; padding: 0 6px; border-radius: 10px; background: #1b2333; font-size: 18px; letter-spacing: 1px; }
	.roomteaser .btn { flex: 0 0 auto; pointer-events: none; }
	/* a narrow phone: the text gets the row, the button goes under it (never squeezed to 70 px) */
	@media (max-width: 419px) {
		.roomteaser { flex-wrap: wrap; }
		.roomteaser .grow { flex: 1 1 140px; }
		.roomteaser .btn { flex: 1 1 100%; }
	}
	.roomteaser.fresh { border: 2px solid var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--bg-2)); animation: teaser-in 0.9s ease-out 2; }
	@keyframes teaser-in { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 60%, transparent); } 100% { box-shadow: 0 0 0 12px transparent; } }
	@media (prefers-reduced-motion: reduce) { .roomteaser.fresh { animation: none; } }
	/* the owner's pay event (/admin/controls) on the shift card */
	.evline { margin: 0 0 6px; color: var(--money); font-weight: 700; }
	.evchip { color: var(--money); background: #fff8e6; border-color: #f0d78c; }
</style>
