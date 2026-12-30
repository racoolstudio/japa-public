<script lang="ts">
	import { ABROAD_HOUSING, DESTS, MILESTONE_POINTS, NG_HOUSING, NG_JOBS } from '#lib/game/config.ts';
	import { fmtMoney as rawMoney, homeName } from '#lib/game/engine.ts';
	import { showCash } from '#lib/game/origins.ts';
	import { isNgCity, type Letter, type PlayerState } from '#lib/game/types.ts';
	import { momentCopy } from '#lib/game/letters.ts';
	import { keeperOf, landlordOf, tenureOf } from '#lib/game/houses.ts';
	import { cap1, deadline, lc1, placePhrase } from '#lib/components/houses/fmt.ts';
	import { itemOf } from '#lib/game/home.ts';
	import { PLACES } from '#lib/game/places.ts';
	import { buzz, inertOthers, moveFocus, toast } from '#lib/components/ui.ts';
	import { cardMe, shareSource, type CardMe, type ShareSource } from '#lib/share/share.ts';
	import ShareSheet from '#lib/components/ShareSheet.svelte';
	import { page } from '$app/state';
	import { tick as nextTick } from 'svelte';
	import { bed, sfx } from '#lib/client/sound.svelte.ts';
	// type only: the map and three.js load when a flight starts, not with every page
	import type { JourneyRoute } from '#lib/scene/globe.ts';
	import { CITY_NAMES } from '#lib/game/geo/cities.ts';

	/**
	 * Big moments (visa granted, landing, eviction, release, promotion...) arrive in tick logs that
	 * only reach the feed. This compares the player with the last state this browser saw and turns
	 * the jumps into a full-screen card, with a little confetti and a buzz.
	 *
	 * Letters (visa decisions, affidavits, boarding passes, the passport page, breaking news) are the
	 * source of truth for their moments: a new letters[0].id means a new card, whatever happened to
	 * the plan (a deception refusal deletes it). Those moments show the document itself, the post
	 * card painted on screen with its verdict stamped in a beat later, because players screenshot
	 * what they see. They carry Share and never close by themselves.
	 */
	let { player, now }: { player: PlayerState; now: number } = $props();
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? player.origin : 'NG');

	type Tone = 'good' | 'bad' | 'calm';
	/** flight: the landing letter first shows the plane flying this route on the world map (not with reduced motion); stay: waits for the player like a shareable card (news you must not miss) */
	type Moment = { key: string; tone: Tone; emoji: string; title: string; body: string; pts?: number; cta?: { href: string; label: string }; share?: ShareSource; flight?: JourneyRoute; stay?: boolean };
	/** letter: letters[0].id when the snap was taken (null: no letters yet; absent: a snap from before letters) */
	type Snap = { at: number; ms: string[]; visa: string | null; dest: string | null; city: string; phase: string; housing: string; rentDueAt: number; detainedUntil: number | null; job: string | null; jobLevel: number; passport: string; tut: boolean; hasOffer: boolean; letter?: string | null; bad?: number | null; lease?: string | null };

	let queue = $state<Moment[]>([]);
	const cur = $derived(queue[0] ?? null);
	let card = $state<HTMLElement | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;

	const snapOf = (p: PlayerState, at: number): Snap => ({
		at,
		ms: [...p.milestones],
		visa: p.plan?.visa ?? null,
		dest: p.plan?.dest ?? null,
		city: p.city,
		phase: p.phase,
		housing: p.housing,
		rentDueAt: p.rentDueAt,
		detainedUntil: p.detainedUntil,
		job: p.job,
		jobLevel: p.jobLevel,
		passport: p.passport,
		tut: !!p.cooldowns?.tutorialDone,
		hasOffer: !!p.plan?.hasOffer,
		letter: p.letters?.[0]?.id ?? null,
		bad: p.badTenantUntil ?? null,
		lease: p.leases?.[p.city] ? `${p.leases[p.city]!.landlord}|${p.leases[p.city]!.key}` : null
	});
	const key = (id: number) => `japa:snap:${id}`;
	function read(id: number): Snap | null {
		try {
			const s = localStorage.getItem(key(id));
			return s ? (JSON.parse(s) as Snap) : null;
		} catch {
			return null;
		}
	}
	function write(id: number, s: Snap) {
		try {
			localStorage.setItem(key(id), JSON.stringify(s));
		} catch {
			/* private mode: moments still show while the tab is open */
		}
	}
	let mem: Snap | null = null;

	const time = (t: number) => new Date(t).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });
	const houseTable = (p: PlayerState) => (p.phase === 'ng' ? NG_HOUSING : ABROAD_HOUSING[p.city]);
	/** the city's immigration office (PR and citizenship are applied for there), as a map place key */
	const office = (p: PlayerState) => PLACES[p.city]?.find((x) => x.widgets?.includes('status'))?.id ?? null;

	function milestoneMoment(k: string, p: PlayerState): Moment | null {
		const pts = MILESTONE_POINTS[k];
		const d = p.plan ? DESTS[p.plan.dest] : null;
		switch (k) {
			case 'visa':
				return { key: k, tone: 'good', emoji: '🛂', title: 'Visa GRANTED', body: `${d ? `${d.flag} ${d.visaName[p.plan!.route]}. ` : ''}Pack your bag. Buy the ticket at the Japa desk.`, pts, cta: { href: '/play/japa', label: 'Open the Japa desk' } };
			case 'landed': {
				const where = Object.values(DESTS).find((x) => x.city === p.city) ?? (p.plan ? DESTS[p.plan.dest] : null);
				return { key: k, tone: 'good', emoji: where?.flag ?? '✈️', title: `Welcome to ${where?.cityName ?? 'your new city'}`, body: `You made it. Your money is ${fmtMoney(p.cash + p.savings, p.currency)} now. First week: pick up a shift, sort transport, pay rent, call home.`, pts, cta: { href: '/play', label: 'See the city' } };
			}
			case 'offer':
				return { key: k, tone: 'good', emoji: '📩', title: 'You got the offer', body: 'Next: proof of funds, then the visa.', pts, cta: { href: '/play/japa', label: 'Open the Japa desk' } };
			case 'graduate':
				return { key: k, tone: 'good', emoji: '🎓', title: 'You graduated', body: 'Post-study work permit secured. Full-time shifts are open.', pts };
			case 'degree':
				return { key: k, tone: 'good', emoji: '🎓', title: 'B.Sc. done', body: 'The certificate is already in a frame at your mother\'s house.', pts };
			case 'pr':
				return { key: k, tone: 'good', emoji: '🪪', title: 'Permanent resident', body: 'You can stay for good. Keep your record clean: a third arrest still gets you removed. Citizenship is next, at the immigration office.', pts, ...(office(p) ? { cta: { href: `/play?open=${office(p)}`, label: 'Immigration office' } } : {}) };
			case 'citizen':
				return { key: k, tone: 'good', emoji: d?.flag ?? '🛂', title: 'Citizen!', body: `New passport. ${homeName(p)} is now "back home".`, pts };
			case 'jet':
				return { key: k, tone: 'good', emoji: '🛩️', title: 'Your own jet', body: 'The flex that ends arguments.', pts };
			case 'married':
				return { key: k, tone: 'good', emoji: '💒', title: 'Married!', body: 'Aso ebi everywhere. Your mother is finally quiet.', pts };
			case 'governor':
				return { key: k, tone: 'good', emoji: '🏛️', title: 'Governor', body: 'The city voted. Make the budget make sense.', pts };
			case 'ijgb':
				return { key: k, tone: 'good', emoji: '🇳🇬', title: 'I Just Got Back', body: `December in ${homeName(p)}. Everyone is your cousin.`, pts };
			case 'returnee':
				return { key: k, tone: 'calm', emoji: '🇳🇬', title: 'Home for good', body: `Final score ${p.score.toLocaleString()}. ${homeName(p)} did not change. You did.`, pts, cta: { href: '/play/me', label: 'See your story' } };
			case 'deported':
				return { key: k, tone: 'bad', emoji: '✈️', title: 'REMOVED', body: 'Two escorts, one middle seat, zero explanations. Your mother has already told the church. 🫠', pts };
			case 'arrested':
				// (court rule, 15 Oct) an arrest runs the justice path: its own screen carries the cell, bail and court date, not this card
				if (p.justice) return null;
				return { key: k, tone: 'bad', emoji: '🚓', title: 'Arrested', body: p.detainedUntil ? jailBody(p.detainedUntil) : 'Your record has one more line. 🚔', pts };
		}
		return null;
	}
	const jailBody = (until: number) => `In a cell until ${time(until)}. They took your belt, your charger and your confidence. Friends can bail you from your profile. 🚔`;

	/** the card for a new letter; `ms` is the milestone it stands for (its points move onto this card) */
	const LETTER_MS: Partial<Record<Letter['kind'], string>> = { granted: 'visa', landed: 'landed', deported: 'deported' };
	const TONE: Record<Letter['kind'], Tone> = { granted: 'good', landed: 'good', refused: 'bad', scammed: 'bad', deported: 'bad', turnedBack: 'bad', fx: 'bad', quit: 'bad', keys: 'good', bayo: 'bad' };
	const EMOJI: Record<Letter['kind'], string> = { granted: '🛂', landed: '✈️', refused: '❌', scammed: '🕴️', deported: '✈️', turnedBack: '🛬', fx: '📉', quit: '📜', keys: '🔑', bayo: '🧾' };
	function letterMoment(l: Letter, p: PlayerState, a: Snap): Moment {
		const copy = momentCopy(l);
		const flag = l.dest ? DESTS[l.dest].flag : '';
		const ms = LETTER_MS[l.kind];
		// the landing: from the Nigerian city you flew out of (where the last snap saw you) to where you live now
		const to = l.city ?? p.city;
		const from = isNgCity(a.city as PlayerState['city']) ? (a.city as PlayerState['city']) : (l.home ?? p.homeCity ?? 'lagos');
		const flight: JourneyRoute | undefined = l.kind === 'landed' && !isNgCity(to) && from !== to ? { from, to, kind: 'flown' } : undefined;
		const cta =
			l.kind === 'granted' ? { href: '/play/japa', label: 'Buy ticket' }
			: l.kind === 'refused' ? { href: '/play/japa', label: 'Japa desk' }
			: l.kind === 'landed' ? { href: '/play', label: 'See the city' }
			: undefined;
		return {
			key: `L:${l.id}`,
			tone: TONE[l.kind],
			// the title already carries the flag on a grant or a landing: the big emoji does not repeat it
			emoji: flag && !copy.title.includes(flag) && (l.kind === 'granted' || l.kind === 'landed') ? flag : EMOJI[l.kind],
			title: l.kind === 'refused' && flag && !copy.title.includes(flag) ? `${copy.title} ${flag}` : copy.title,
			body: copy.body,
			// points only when this is the milestone's first time (a second grant earns nothing new)
			pts: ms && !a.ms.includes(ms) && p.milestones.includes(ms) ? MILESTONE_POINTS[ms] : undefined,
			cta,
			share: { type: 'letter', letter: l, me: cardMe(p, page.data?.view?.fx) },
			...(flight ? { flight } : {})
		};
	}
	/** the letters that arrived since the snap, oldest first, at most three */
	function newLetters(a: Snap, p: PlayerState): Letter[] {
		const ls = p.letters ?? [];
		if (!ls.length || a.letter === ls[0].id) return [];
		let fresh: Letter[];
		if (a.letter === undefined) fresh = ls.filter((l) => l.at > a.at - 3_600_000); // a snap from before letters existed
		else if (a.letter === null) fresh = ls;
		else {
			const i = ls.findIndex((l) => l.id === a.letter);
			fresh = i >= 0 ? ls.slice(0, i) : ls;
		}
		return fresh.slice(0, 3).reverse();
	}

	/** milestones whose card waits for the new letters' cards (they follow from what the letters say) */
	const AFTER_LETTERS = new Set(['pr', 'citizen']);
	/** milestones that only deserve a toast */
	const SMALL: Record<string, string> = { english: '📚 IELTS band in hand.', firstPay: '💰 First pay. Keep going.', firstWinter: '❄️ First winter. Buy the coat.' };

	function diff(a: Snap, p: PlayerState, t: number): Moment[] {
		const out: Moment[] = [];
		const letters = newLetters(a, p);
		// a letter's card replaces its milestone's card (same news, plus Share)
		const covered = new Set(letters.map((l) => LETTER_MS[l.kind]).filter(Boolean));
		// a removal comes with a record: the boarding pass says it all, the record gets no card of its own
		const removed = letters.some((l) => l.kind === 'deported');
		if (removed) covered.add('arrested');
		// status that comes with the landing (Express Entry lands you a permanent resident) shows after the flight
		// and the arrival letter, not before them
		const later: Moment[] = [];
		for (const k of p.milestones) {
			if (a.ms.includes(k) || covered.has(k)) continue;
			const m = milestoneMoment(k, p);
			if (m) (AFTER_LETTERS.has(k) ? later : out).push(m);
			else if (SMALL[k]) toast('good', `${SMALL[k]} (+${MILESTONE_POINTS[k] ?? 0} pts)`);
		}
		// the deed fills the screen for your first house (and for Mummy's, and the one you bought off your own landlord);
		// a fourth house in a row is a toast: the deed waits on the letters strip, Share and all
		let hadKeys = a.ms.includes('firstHome');
		for (const l of letters) {
			if (l.kind === 'keys' && l.house?.how !== 'mummy' && l.house?.how !== 'fromLandlord') {
				if (hadKeys) {
					toast('good', `🔑 Keys: ${l.house?.name ?? 'another house'}. The deed is with your letters.`);
					continue;
				}
				hadKeys = true;
			}
			out.push(letterMoment(l, p, a));
		}
		out.push(...later);
		// before the engine wrote letters, a refusal was only visible on the plan
		if (!p.letters && a.visa !== 'refused' && p.plan?.visa === 'refused' && a.dest === p.plan.dest) {
			out.push({ key: 'refused', tone: 'bad', emoji: '❌', title: 'REFUSED', body: 'Not this time. Fix the weak spots on the Japa desk and apply again.', cta: { href: '/play/japa', label: 'Japa desk' } });
		}
		if (a.hasOffer === false && p.plan?.hasOffer && a.ms.includes('offer') && a.dest === p.plan.dest) toast('good', '📩 Offer in hand. Next: the visa.');
		// eviction (PROPERTY-SPEC §2.1): the quit notice ran out, mid-week or on a Saturday. Every eviction flags you on the
		// "Tenants of Concern" group (badTenantUntil), so a new flag is the sign; snaps from before leases fall back on housing
		const table = houseTable(p);
		const first = Object.keys(table)[0];
		const flagged = 'bad' in a ? !!p.badTenantUntil && p.badTenantUntil !== a.bad && p.badTenantUntil > t : p.rentDueAt > a.rentDueAt && a.housing !== p.housing && p.housing === first && (table[a.housing]?.rent ?? 0) > 0;
		if (flagged && a.city === p.city && a.phase === p.phase) {
			const was = table[a.housing]?.name;
			const L = landlordOf(p.held?.landlord ?? a.lease?.split('|')[0]);
			const own = tenureOf(p, p.city) === 'owned';
			const held = p.held && p.held.until > t ? p.held : null;
			const body = `${cap1(L.short)} took back ${was ? placePhrase(was) : 'your place'}. ${own ? 'Your own house was empty. You moved in. Landlord who?' : `You are now ${lc1(table[p.housing]?.name ?? table[first].name)}. The whole street saw the mattress.`}${held ? ` ${keeperOf(L)} is holding your ${lc1(itemOf(held.piece.key)?.name ?? 'thing')} "for the balance" of ${fmtMoney(held.owed, held.cur)}. Pay by ${deadline(held.until)} or it goes to the mechanic at the junction.` : ''}`;
			// it waits for you: an eviction that lands while you are on another screen must not close itself unseen
			out.push({ key: 'evicted', tone: 'bad', emoji: '🏚️', title: 'Evicted', body, cta: { href: '/play/houses?tab=rent', label: held ? `Redeem it · ${fmtMoney(held.owed, held.cur)}` : 'Find a place' }, stay: true });
		}
		if (a.detainedUntil && a.detainedUntil > a.at && t >= a.detainedUntil && !(p.detainedUntil && p.detainedUntil > t)) {
			out.push({ key: 'released', tone: 'calm', emoji: '🔓', title: 'Released', body: 'Bail sorted. You are out. Walk straight.' });
		}
		if (a.job && a.job === p.job && p.jobLevel > a.jobLevel && NG_JOBS[p.job]) {
			const j = NG_JOBS[p.job];
			out.push({ key: 'promoted', tone: 'good', emoji: '📈', title: 'Promoted', body: `${j.emoji} You are now ${j.levels[p.jobLevel - 1].title}. ${fmtMoney(j.levels[p.jobLevel - 1].pay, 'NGN')} a shift.` });
		}
		if (a.passport === 'pending' && p.passport === 'ok') {
			out.push({ key: 'passport', tone: 'good', emoji: '🛂', title: 'Passport ready', body: 'Green passport in hand. Now pick a country.', cta: { href: '/play/japa', label: 'Open the Japa desk' } });
		}
		if (!removed && !p.justice && p.detainedUntil && p.detainedUntil > t && p.detainedUntil !== a.detainedUntil && !out.some((m) => m.key === 'arrested')) {
			out.push({ key: 'arrested', tone: 'bad', emoji: '🚓', title: 'Arrested', body: jailBody(p.detainedUntil) });
		}
		if (a.phase === 'abroad' && p.phase === 'ng' && !out.some((m) => m.key === 'deported') && !letters.some((l) => l.kind === 'deported')) {
			out.push({ key: 'deported', tone: 'bad', emoji: '✈️', title: 'REMOVED', body: 'Two escorts, one middle seat, zero explanations. Your mother has already told the church. 🫠' });
		}
		if (!a.tut && p.cooldowns?.tutorialDone) toast('good', '🎉 First minute done. +10✨');
		return out;
	}

	$effect(() => {
		const p = player;
		const t = Math.max(now, Date.now());
		const before = mem ?? read(p.id);
		const snap = snapOf(p, t);
		if (before) {
			const found = diff(before, p, t);
			if (found.length) queue = [...queue, ...found.filter((m) => !queue.some((q) => q.key === m.key))];
		}
		mem = snap;
		write(p.id, snap);
	});

	// detention ends on the clock, not on a reload: re-check when it does
	let tick = $state(0);
	$effect(() => {
		const until = player.detainedUntil;
		void tick;
		if (!until || until <= Date.now()) return;
		const tm = setTimeout(() => {
			if (mem && mem.detainedUntil === until) {
				const found = diff(mem, player, Date.now());
				if (found.length) queue = [...queue, ...found];
				mem = { ...snapOf(player, Date.now()), detainedUntil: null };
				write(player.id, mem);
			}
			tick++;
		}, Math.min(until - Date.now() + 500, 2_000_000_000));
		return () => clearTimeout(tm);
	});

	function close() {
		queue = queue.slice(1);
		sharing = false;
		note = null;
		zoom = false;
	}
	/** the letter at reading size (it covers the card; a tap or Escape puts it back) */
	let zoom = $state(false);

	/**
	 * The take-off and landing: a landing letter opens on the world map, the plane flying your route, and the
	 * letter drops in when it touches down, or on Skip, or when the map takes too long (7 s to take off, 8 s in
	 * the air: a slow phone, the flat map's longer flight, no network). With reduced motion there is no
	 * flight: the letter comes straight away.
	 */
	let landedFor = $state<string | null>(null);
	let flyAt = $state(0);
	const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const inFlight = $derived(!!cur?.flight && landedFor !== cur.key && !calm());
	const destOf = (c: JourneyRoute['to']) => (Object.keys(DESTS) as (keyof typeof DESTS)[]).find((d) => DESTS[d].city === c) ?? null;
	let worldMap: Promise<typeof import('#lib/components/WorldMap.svelte')> | null = null;
	const loadMap = () =>
		(worldMap ??= import('#lib/components/WorldMap.svelte').catch((e) => {
			worldMap = null; // offline: the next flight may try again
			throw e;
		}));
	function touchDown(key: string) {
		if (landedFor === key || cur?.key !== key) return;
		landedFor = key;
		buzz([30, 60, 30]);
		// the Skip button that had focus is gone: hand focus to the letter's first button
		void nextTick().then(() => card?.querySelector<HTMLElement>('.go')?.focus());
	}
	$effect(() => {
		if (inFlight) flyAt = Date.now();
	});
	/**
	 * SOUND (owner, 15 Oct): the flight takes off (the engines, then the cabin's drone until it lands); a card comes with its
	 * jingle: the sax for a promotion, the steel drum for good news, a notice for the rest
	 */
	let heard = '';
	$effect(() => {
		const m = cur, flying = inFlight;
		const k = m ? `${m.key}|${flying ? 'fly' : 'card'}` : '';
		if (k === heard) return;
		heard = k;
		if (m && flying) {
			sfx('plane_takeoff');
			bed('flight', { id: 'amb_cabin', gain: 0.8 });
			return;
		}
		bed('flight', null);
		if (m) sfx(m.key === 'promoted' ? 'promotion' : m.tone === 'good' ? 'level_up' : 'notify');
	});
	/** the flight's deadlines, from the map's data-flying flag */
	function flightWatch(node: HTMLElement, key: string) {
		let t = setTimeout(() => touchDown(key), 7000);
		const mo = new MutationObserver(() => {
			if (node.querySelector('.wm')?.getAttribute('data-flying') !== '1') return;
			mo.disconnect();
			clearTimeout(t);
			t = setTimeout(() => touchDown(key), 8000);
		});
		mo.observe(node, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-flying'] });
		return {
			destroy() {
				clearTimeout(t);
				mo.disconnect();
			}
		};
	}

	/**
	 * The document on screen. The post card is painted without its verdict stamps; they come back as
	 * layers and are stamped onto it one by one (CSS, multiply, so the letter shows through). If the
	 * portrait was not drawn yet, the flat face is printed and the paper is repainted when it is. A
	 * story for Share is drawn while you read, so the tap hands it over at once.
	 */
	type Hero = { me: CardMe; story: Promise<Blob | null> | null };
	const heroes = new Map<string, Hero>();
	function hero(node: HTMLElement, m: Moment) {
		const src = m.share;
		if (!src || src.type !== 'letter') return;
		const letter = src.letter;
		const st: Hero = { me: { ...src.me }, story: null };
		heroes.set(m.key, st);
		let alive = true;
		let base: HTMLCanvasElement | null = null;
		const timers: ReturnType<typeof setTimeout>[] = [];
		const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
		const later = (fn: () => void, ms: number) => timers.push(setTimeout(() => alive && fn(), ms));
		const show = (c: HTMLCanvasElement) => {
			c.className = 'base';
			c.setAttribute('aria-hidden', 'true');
			if (base) base.replaceWith(c);
			else node.prepend(c);
			base = c;
		};
		(async () => {
			const kit = await import('#lib/share/cards.ts');
			const prerender = () => {
				st.story = kit.renderSource({ type: 'letter', letter, me: st.me }, 'story').catch(() => null);
			};
			const h = await kit.paintHero(letter, { ...st.me, faceMs: 300 });
			if (!alive) return;
			show(h.c);
			node.classList.add('ready');
			let end = 0;
			h.stamps.forEach((s, i) => {
				const c = s.c;
				c.className = 'st';
				c.setAttribute('aria-hidden', 'true');
				c.style.left = `${(s.cx / h.c.width) * 100}%`;
				c.style.top = `${(s.cy / h.c.height) * 100}%`;
				c.style.width = `${(c.width / h.c.width) * 100}%`;
				c.style.setProperty('--a', `${s.angle}rad`);
				c.style.setProperty('--o', String(s.alpha));
				const at = still ? 0 : 320 + i * 560;
				c.style.setProperty('--d', `${at}ms`);
				node.append(c);
				end = at + 400;
				// the thud: the paper jumps and the phone buzzes as the stamp lands
				if (!still)
					later(() => {
						node.classList.remove('hit');
						void node.offsetWidth;
						node.classList.add('hit');
						buzz(40);
					}, at + 230);
			});
			// no face yet: repaint the paper (not the stamps) as soon as the portrait is drawn
			const look = st.me.look;
			if (!h.face && look) {
				import('#lib/game/portrait.ts')
					.then((x) => x.portrait(look, 240))
					.then(async (url) => {
						if (!alive) return;
						st.me = { ...st.me, portrait: url };
						const again = await kit.paintHero(letter, { ...st.me, faceMs: 3000 });
						if (!alive) return;
						show(again.c);
						prerender();
					})
					.catch(() => {});
			}
			// the story for Share, drawn once the stamps have landed and the phone is idle
			later(() => {
				const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
				if (idle) idle(() => alive && !st.story && prerender(), { timeout: 2500 });
				else if (!st.story) prerender();
			}, end + 600);
		})().catch((e) => {
			console.error(e);
			if (alive) node.classList.add('failed');
		});
		return {
			destroy() {
				alive = false;
				timers.forEach(clearTimeout);
				heroes.delete(m.key);
			}
		};
	}

	// Share: hand over the story card (drawn while you read when there was time). If the browser
	// says the tap was too long ago, the preview opens with the picture ready and its own Share button.
	let sharing = $state(false);
	/** what Share did, said on the card itself: a toast would sit under the moment, unseen */
	let note = $state<{ tone: 'good' | 'bad'; text: string } | null>(null);
	let sheet = $state<ShareSource | null>(null);
	let sheetBlob = $state<Blob | null>(null);
	async function share(m: Moment) {
		if (!m.share || sharing) return;
		sharing = true;
		note = null;
		const st = heroes.get(m.key);
		const src: ShareSource = st && m.share.type === 'letter' ? { ...m.share, me: st.me } : m.share;
		try {
			const ready = st?.story ? await Promise.race([st.story, new Promise<null>((r) => setTimeout(() => r(null), 700))]) : null;
			const { outcome, blob } = await shareSource(src, 'story', ready ?? undefined);
			if (outcome === 'blocked') {
				sheetBlob = blob;
				sheet = src;
			} else if (outcome === 'downloaded') note = { tone: 'good', text: '📥 Saved. Post it from your gallery.' };
			else if (outcome === 'shared') note = { tone: 'good', text: 'Shared. Wahala don pass.' };
		} catch (e) {
			console.error(e);
			note = { tone: 'bad', text: 'Could not draw the picture. Tap Share again.' };
		} finally {
			sharing = false;
		}
	}
	$effect(() => {
		const m = cur;
		if (!m) return;
		buzz(m.tone === 'bad' ? [60, 60, 60] : m.tone === 'good' ? [20, 40, 20, 40, 80] : 30);
		const release = inertOthers(['.hudwrap', 'main', '.nav']);
		const restore = moveFocus(card?.querySelector<HTMLElement>('.go') ?? card);
		// a moment is a moment: it steps aside by itself so it never blocks the game for long,
		// except one you might share: that waits for you
		clearTimeout(timer);
		if (!m.share && !m.stay) timer = setTimeout(close, 7000);
		return () => {
			clearTimeout(timer);
			release();
			restore();
		};
	});
	function onKey(e: KeyboardEvent) {
		if (cur && !sheet && e.key === 'Escape') {
			e.stopImmediatePropagation();
			if (zoom) zoom = false;
			else close();
		}
	}
	/** a button to the page you are already on is no button */
	const here = (href: string) => {
		const u = new URL(href, page.url.href);
		return u.pathname === page.url.pathname && u.search === page.url.search;
	};
	const CONFETTI = Array.from({ length: 28 }, (_, i) => ({ x: (i * 37) % 100, d: (i % 7) * 0.12, c: ['#22b573', '#f59e0b', '#db2777', '#3b82f6', '#fff'][i % 5], r: (i * 53) % 360 }));
</script>

<svelte:window onkeydowncapture={onKey} />

<ShareSheet source={sheet} blob={sheetBlob} onclose={() => { sheet = null; sheetBlob = null; }} />

{#if cur}
	{#key cur.key}
		{@const m = cur}
		{@const doc = m.share?.type === 'letter'}
		{@const cta = m.cta && !here(m.cta.href) ? m.cta : null}
		<div class="moment t-{m.tone}" class:doc>
			<div class="mback" role="presentation" onclick={close}></div>
			{#if m.tone === 'good' && !inFlight}
				<div class="confetti" aria-hidden="true">
					{#each CONFETTI as c, i (i)}<i style="left: {c.x}%; animation-delay: {c.d}s; background: {c.c}; transform: rotate({c.r}deg)"></i>{/each}
				</div>
			{/if}
			{#if doc}
				<div class="dcard" role="alertdialog" aria-modal="true" aria-labelledby="moment-title" aria-describedby="moment-body" tabindex="-1" bind:this={card} data-flight={m.flight ? (inFlight ? 'flying' : 'landed') : undefined}>
					{#if inFlight && m.flight}
						{@const f = m.flight}
						<h2 id="moment-title" class="dtitle">✈️ {CITY_NAMES[f.from]} → {CITY_NAMES[f.to]}</h2>
						<div class="flightmap" use:flightWatch={m.key}>
							{#await loadMap() then { default: WorldMap }}
								<WorldMap mode="mini" route={f} highlight={destOf(f.to)} fly={flyAt} onlanded={() => setTimeout(() => touchDown(m.key), 1100)} label="Your flight from {CITY_NAMES[f.from]} to {CITY_NAMES[f.to]}" />
							{:catch}
								<!-- no map (offline): the 9 s timer still brings the letter -->
							{/await}
						</div>
						<p id="moment-body" class="dbody">Seatbelts on. Next stop: {CITY_NAMES[f.to]}.</p>
						<div class="row wrap-row dbtns">
							<button type="button" class="btn ghost go" onclick={() => touchDown(m.key)}>Skip ›</button>
						</div>
					{:else}
					<h2 id="moment-title" class="dtitle">{m.title}</h2>
					<!-- on a phone the letter's small print is a few pixels high: a tap opens it at reading size -->
					<button type="button" class="paperbtn" class:zoomed={zoom} onclick={() => (zoom = !zoom)} aria-label={zoom ? 'Close the full-size letter' : 'Your letter, as it will be shared. Tap to read it full size'} aria-expanded={zoom}>
						<div class="paper" use:hero={m} role="img" aria-label="Your letter, as it will be shared">
							<p class="printing" aria-hidden="true">Printing your letter…</p>
						</div>
						{#if zoom}<span class="zoomhint" aria-hidden="true">Tap to close</span>{:else}<span class="zoomtag" aria-hidden="true">🔍 Read</span>{/if}
					</button>
					<p id="moment-body" class="dbody">{m.body}</p>
					{#if m.pts}<span class="chip {m.pts > 0 ? 'good' : 'bad'}">{m.pts > 0 ? '+' : '−'}{Math.abs(m.pts)} pts</span>{/if}
					<div class="row wrap-row dbtns">
						<button type="button" class="btn primary go" onclick={() => share(m)} disabled={sharing} aria-busy={sharing}>{sharing ? 'Printing…' : '📤 Share'}</button>
						{#if cta}<a class="btn" href={cta.href} onclick={close}>{cta.label}</a>{/if}
						<button type="button" class="btn ghost" onclick={close}>Close</button>
					</div>
					<p class="tiny dnote {note?.tone ?? ''}" aria-live="polite">{note?.text ?? ''}</p>
					{#if queue.length > 1}<p class="tiny more">{queue.length - 1} more</p>{/if}
					{/if}
				</div>
			{:else}
				<div class="mcard" role="alertdialog" aria-modal="true" aria-labelledby="moment-title" aria-describedby="moment-body" tabindex="-1" bind:this={card}>
					<div class="emoji" aria-hidden="true">{m.emoji}</div>
					<h2 id="moment-title">{m.title}</h2>
					<p id="moment-body" class="small">{m.body}</p>
					{#if m.pts}<span class="chip {m.pts > 0 ? 'good' : 'bad'}">{m.pts > 0 ? '+' : '−'}{Math.abs(m.pts)} pts</span>{/if}
					<div class="row wrap-row" style="gap: 8px; justify-content: center; margin-top: 6px">
						{#if m.share}
							<button type="button" class="btn primary go" onclick={() => share(m)} disabled={sharing} aria-busy={sharing}>{sharing ? 'Printing…' : '📤 Share'}</button>
							{#if cta}<a class="btn" href={cta.href} onclick={close}>{cta.label}</a>{/if}
							<button type="button" class="btn ghost" onclick={close}>Close</button>
						{:else}
							{#if cta}<a class="btn primary go" href={cta.href} onclick={close}>{cta.label}</a>{/if}
							<button type="button" class="btn {cta ? '' : 'primary go'}" onclick={close}>{m.tone === 'bad' ? 'Okay' : 'Continue'}</button>
						{/if}
					</div>
					{#if m.share}<p class="tiny mnote {note?.tone ?? ''}" aria-live="polite">{note?.text ?? ''}</p>{/if}
					{#if queue.length > 1}<p class="tiny muted">{queue.length - 1} more</p>{/if}
				</div>
			{/if}
		</div>
	{/key}
{/if}

<style>
	.mback { position: absolute; inset: 0; }
	/* blurred as well as darkened: at any opacity short of solid, the page's words would still read through */
	.moment { position: fixed; inset: 0; z-index: 95; display: grid; place-items: center; padding: 16px; background: radial-gradient(circle at 50% 40%, rgba(34, 181, 115, 0.55), rgba(13, 18, 28, 0.9)); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); animation: mfade 0.2s ease-out; overflow: hidden; }
	.moment.t-bad { background: radial-gradient(circle at 50% 40%, rgba(229, 72, 77, 0.6), rgba(13, 18, 28, 0.92)); }
	.moment.t-calm { background: radial-gradient(circle at 50% 40%, rgba(59, 130, 246, 0.5), rgba(13, 18, 28, 0.9)); }
	.mcard { position: relative; width: min(380px, 100%); background: var(--card); color: var(--fg); border-radius: 22px; padding: 26px 20px 18px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45); animation: mpop 0.35s cubic-bezier(0.2, 1.4, 0.4, 1); }
	/* the title carries the mood; the words under it stay readable */
	.t-bad .mcard h2 { color: var(--bad); }
	.t-good .mcard h2 { color: color-mix(in srgb, var(--good) 80%, #000); }
	.emoji { font-size: 3.4rem; line-height: 1; animation: mbounce 0.9s ease-out; }
	.mcard h2 { font-size: 1.6rem; }

	/* the document moment: the letter itself, big, on a dark desk */
	/* nearly opaque: the game behind must not show through the words under the letter */
	.moment.doc { padding: 12px 16px; overflow-y: auto; background: radial-gradient(circle at 50% 40%, rgba(34, 181, 115, 0.3), rgba(34, 181, 115, 0) 62%), rgba(9, 13, 21, 0.97); }
	.moment.doc.t-bad { background: radial-gradient(circle at 50% 40%, rgba(229, 72, 77, 0.32), rgba(229, 72, 77, 0) 62%), rgba(9, 13, 21, 0.97); }
	.moment.doc.t-calm { background: radial-gradient(circle at 50% 40%, rgba(59, 130, 246, 0.3), rgba(59, 130, 246, 0) 62%), rgba(9, 13, 21, 0.97); }
	.dcard { position: relative; width: min(460px, 100%); display: flex; flex-direction: column; align-items: center; gap: 10px; color: #fff; text-align: center; outline: none; }
	.dtitle { font: 800 clamp(1.25rem, 5.2vw, 1.65rem) / 1.12 'Plus Jakarta Sans', system-ui, sans-serif; color: #fff; letter-spacing: 0.005em; text-wrap: balance; }
	.t-bad .dtitle { color: #fecaca; }
	.t-good .dtitle { color: #bbf7d0; }
	.paper { position: relative; width: min(100%, calc((100dvh - 268px) * 0.8)); min-width: min(100%, 240px); aspect-ratio: 4 / 5; border-radius: 10px; overflow: hidden; isolation: isolate; background: #1d2433; box-shadow: 0 28px 70px rgba(0, 0, 0, 0.55); animation: dropin 0.4s cubic-bezier(0.2, 1.15, 0.4, 1); }
	.paper :global(canvas.base) { display: block; width: 100%; height: 100%; }
	.paperbtn { position: relative; display: block; padding: 0; margin: 0; border: 0; background: none; color: inherit; font: inherit; cursor: zoom-in; width: min(100%, calc((100dvh - 268px) * 0.8)); min-width: min(100%, 240px); }
	.paperbtn .paper { width: 100%; min-width: 0; }
	.zoomtag { position: absolute; right: 8px; top: 8px; padding: 3px 8px; border-radius: 999px; background: rgba(13, 18, 28, 0.72); color: #fff; font: 700 0.72rem var(--font-body, inherit); pointer-events: none; }
	.paperbtn.zoomed { position: fixed; inset: 0; z-index: 3; width: auto; min-width: 0; overflow: auto; overscroll-behavior: contain; padding: 44px 12px 24px; background: rgba(9, 13, 21, 0.98); cursor: zoom-out; }
	/* about twice a phone's width: the letter's small print reads at 12-14 px */
	.paperbtn.zoomed .paper { width: min(1080px, max(720px, 190vw)); margin: 0 auto; animation: none; }
	.zoomhint { position: fixed; left: 50%; top: 10px; transform: translateX(-50%); z-index: 1; padding: 6px 14px; border-radius: 999px; background: rgba(13, 18, 28, 0.86); color: #fff; font: 700 0.8rem var(--font-body, inherit); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35); pointer-events: none; }
	.paper :global(canvas.st) { position: absolute; height: auto; transform: translate(-50%, -50%) rotate(var(--a)); opacity: 0; mix-blend-mode: multiply; pointer-events: none; animation: thunk 0.34s cubic-bezier(0.3, 1.4, 0.55, 1) var(--d) both; }
	.paper:global(.hit) { animation: thud 0.2s ease-out; }
	/* the flight: the same box as the letter, so nothing jumps when it lands */
	.flightmap { position: relative; width: min(100%, calc((100dvh - 268px) * 0.8)); min-width: min(100%, 240px); aspect-ratio: 4 / 5; border-radius: 10px; overflow: hidden; background: #e2f0fa; box-shadow: 0 28px 70px rgba(0, 0, 0, 0.55); }
	.printing { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; color: #cbd5e1; font-weight: 700; font-size: 0.9rem; }
	.paper:global(.ready) .printing { display: none; }
	.paper:global(.failed) .printing::after { content: ' (tap Share to try again)'; }
	.dbody { margin: 0; color: rgba(255, 255, 255, 0.88); font-size: 0.92rem; line-height: 1.42; max-width: 42ch; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
	.dbtns { gap: 8px; justify-content: center; }
	.dcard .btn:not(.primary) { background: rgba(255, 255, 255, 0.1); color: #fff; border-color: rgba(255, 255, 255, 0.28); }
	.more { margin: 0; color: rgba(255, 255, 255, 0.7); }
	.dnote, .mnote { margin: 0; min-height: 1.3em; font-weight: 700; }
	.dnote { color: #bbf7d0; }
	.dnote.bad { color: #fecaca; }
	.mnote { color: var(--good); }
	.mnote.bad { color: var(--bad); }

	.confetti { position: absolute; inset: 0; pointer-events: none; }
	.confetti i { position: absolute; top: -12px; width: 8px; height: 14px; border-radius: 2px; animation: mfall 2.4s ease-in forwards; }
	@keyframes mfade { from { opacity: 0; } }
	@keyframes mpop { from { transform: scale(0.8); opacity: 0; } }
	@keyframes dropin { from { transform: translateY(24px) rotate(-1.5deg) scale(0.96); opacity: 0; } }
	@keyframes thunk {
		0% { opacity: 0; transform: translate(-50%, -50%) rotate(var(--a)) scale(2.3); }
		60% { opacity: var(--o); }
		100% { opacity: var(--o); transform: translate(-50%, -50%) rotate(var(--a)) scale(1); }
	}
	@keyframes thud { 40% { transform: translateY(3px) scale(0.992); } }
	@keyframes mbounce { 0% { transform: scale(0.4); } 60% { transform: scale(1.2); } 100% { transform: none; } }
	@keyframes mfall { to { top: 105%; transform: rotate(540deg) translateX(30px); } }
	@media (prefers-reduced-motion: reduce) {
		.moment, .mcard, .emoji, .paper { animation: none; }
		.paper :global(canvas.st) { animation: none; opacity: var(--o); }
		.confetti { display: none; }
	}
</style>
