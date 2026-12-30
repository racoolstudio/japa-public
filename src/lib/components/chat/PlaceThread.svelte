<script lang="ts" module>
	import type { PlaceActivity } from '#lib/sim/placeChat.ts';
	/** the activity's "busier" pointer, cached 60 s per page (§3.1, §3.5) */
	let busierCache: { at: number; v: PlaceActivity['busier'] } | null = null;
	async function busierOf(): Promise<PlaceActivity['busier']> {
		if (busierCache && Date.now() - busierCache.at < 60_000) return busierCache.v;
		try {
			const r = await fetch('/api/place/activity', { headers: { accept: 'application/json' } });
			const j = r.ok ? ((await r.json()) as PlaceActivity) : null;
			busierCache = { at: Date.now(), v: j?.busier ?? null };
		} catch {
			busierCache = { at: Date.now(), v: null };
		}
		return busierCache.v;
	}
</script>

<script lang="ts">
	/**
	 * A place chat (PLACE-CHAT-SPEC §3.2-§3.9, §2.5, §4.7, §14): the group chat of the building you stand in. The same
	 * frame as rooms (fixed from --vvtop to --kb, `data-thread` so the 44 px and 78 % audits cover it): a 56 px header
	 * with "You + 3 here · gone after 24 h" and ⋮ (voice notes on/off, muted people, delete everything I said, chat rules);
	 * pinned, never counted, the rule line and the keeper's card; the list (`role="log"`) with Today/Yesterday, text and
	 * voice bubbles, each with a gutter ⋯ and a long press for the message sheet; the composer, or the shut, read-only,
	 * resting or away bar in its place.
	 *
	 * No place key in any URL: the poll is `GET /api/place/chat?after=` and the server answers for where you stand; a
	 * different room (or `away`) clears the list and every downloaded note from memory, keeping only what the away bar's
	 * "Something wrong there? [Report]" needs (id, handle, kind, time, `seen`). Polls back off 3 → 20 s and stop while the
	 * tab is hidden. Nothing here pushes, counts unread, ticks "seen" or shows typing.
	 */
	import { onMount, tick, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { CHAT_LIMITS } from '#lib/sim/contract.ts';
	import { PLACE_CHAT, hydrateMessage, placeText, type PlaceGone, type PlaceMe, type PlaceMessage, type PlaceMessageReply, type PlaceRefusal, type PlaceRoom, type PlaceSender, type PlaceSenders, type PlaceThreadData, type PlaceWireMessage } from '#lib/sim/placeChat.ts';
	import { PC, fill, hereLine } from '#lib/game/placeChatCopy.ts';
	import { toast } from '#lib/components/ui.ts';
	import MessageBubble from './MessageBubble.svelte';
	import KeeperCard from './KeeperCard.svelte';
	import EmptyRoom from './EmptyRoom.svelte';
	import MutedList from './MutedList.svelte';
	import MessageSheet, { mmss, type AwayItem, type SheetTarget } from './MessageSheet.svelte';
	import PlaceComposer from './voice/PlaceComposer.svelte';
	import VoiceBubble from './voice/VoiceBubble.svelte';
	import VoiceSheet from './voice/VoiceSheet.svelte';
	import { createPlayer } from '#lib/client/voice/player.ts';
	import { resumeAudio, VN_SHEET } from '#lib/client/voice/support.ts';
	import { forgetAll, send as sendTake, setVoiceOn, type VoiceTake } from '#lib/client/voice/upload.ts';
	import { dayLabel, getJSON, postJSON, sameDay, type Bubble } from './chat.ts';

	let {
		data,
		handle,
		back = '/play/chat',
		backLabel = 'Back to chats',
		onback,
		overlay = false
	}: {
		data: PlaceThreadData;
		/** your own handle (the optimistic bubble) */
		handle: string;
		/** ‹ goes here (the inbox), unless `onback` is given (the interior's overlay closes itself) */
		back?: string;
		backLabel?: string;
		onback?: () => void;
		/** drawn over the interior (phase 2): the same frame, a slide-in unless motion is reduced */
		overlay?: boolean;
	} = $props();

	/** a message as the thread holds it: the server's, or my text on its way, plus what happened to it on this screen */
	type Item = PlaceMessage & {
		tmp?: number;
		pending?: boolean;
		failed?: PlaceRefusal | null;
		/** gone or hidden while on screen; 'reported' by me */
		state?: 'hidden' | 'removed' | 'unsent' | 'expired' | 'reported';
		/** my voice note on its way: the recording (memory only, never the phone's storage) and the upload */
		take?: VoiceTake;
		upload?: { progress: number; failed: string | null };
	};

	// svelte-ignore state_referenced_locally
	let room = $state<PlaceRoom>(data.room);
	// svelte-ignore state_referenced_locally
	let me = $state<PlaceMe>(data.me);
	/**
	 * Every sender's look, once per page: a message on the wire carries no look and packed peaks, `hydrate` makes the
	 * thread's own Item from the page's `senders` (kept for the thread's life, so a later poll needs only the new ones)
	 */
	const senders = new Map<string, PlaceSender>();
	function hydrate(d: { messages: readonly PlaceWireMessage[]; senders?: PlaceSenders }): PlaceMessage[] {
		for (const [h, v] of Object.entries(d.senders ?? {})) senders.set(h, v);
		return d.messages.map((m) => hydrateMessage(m, senders));
	}
	/** my own message's reply (say): its message and me */
	const fromReply = (r: PlaceMessageReply): PlaceMessage => hydrate({ messages: [r.message], senders: r.senders })[0];
	// svelte-ignore state_referenced_locally
	let list = $state<Item[]>(applyGone(hydrate(data).sort((a, b) => a.id - b.id), data.gone));
	// svelte-ignore state_referenced_locally
	let hasMore = $state(data.messages.length >= PLACE_CHAT.page);
	let loadingOlder = $state(false);
	let text = $state('');
	let refusal = $state<PlaceRefusal | null>(null);
	let newCount = $state(0);
	/** null: here. Otherwise why the list is gone: you left (or the game moved you), place chats are resting, or a gate closed */
	let away = $state<null | { kind: 'away' | 'full' | 'gate'; text: string }>(null);
	let awayItems = $state<AwayItem[]>([]);
	/** back/forward cache: nothing shows until a fresh poll confirms you are still here (§4.7) */
	let stale = $state(false);
	let announce = $state('');
	let box = $state<HTMLDivElement | null>(null);
	let root = $state<HTMLDivElement | null>(null);
	let heading = $state<HTMLHeadingElement | null>(null);
	let activity = $state<PlaceActivity['busier']>(null);

	const shown = $derived(list.filter((m) => m.state !== 'expired' || m.kind === 'voice'));
	/** only the newest note locked by your own switch shows [Turn on]: one offer, not one per note (§3.8, §4.6) */
	const turnOnAt = $derived([...shown].reverse().find((m) => m.kind === 'voice' && !m.state && m.voice?.locked === 'off')?.id ?? null);
	/** one player per thread (C's player.ts): one audio element, the in-memory cache, play-on over the visible list */
	const player = createPlayer();
	$effect(() => {
		player.setList(shown.filter((m) => !m.tmp && !m.state));
	});
	$effect(() => () => player.destroy());
	const realIds = (l: Item[]) => l.filter((m) => !m.tmp).map((m) => m.id);
	// svelte-ignore state_referenced_locally
	let cursor = Math.max(0, ...data.messages.map((m) => m.id));
	const label = $derived(`Messages at ${room.name}`);
	const secure = typeof window !== 'undefined' && window.isSecureContext === true;
	const micOffered = $derived(secure && room.voice === 'on' && room.open && room.text === 'on');

	function applyGone(l: Item[], gone: readonly PlaceGone[]): Item[] {
		if (!gone.length) return l;
		const by = new Map(gone.map((g) => [g.id, g.why]));
		return l.map((m) => {
			const why = by.get(m.id);
			if (!why) return m;
			// my own message hidden for review stays mine, marked (the server also sends `hidden: true`)
			if (m.mine && why === 'hidden') return { ...m, hidden: true };
			return { ...m, state: why };
		});
	}

	// ---------------------------------------------------------------- grouping (by sender within 5 minutes, same day)
	function groupFlags(l: Item[], i: number) {
		const m = l[i];
		const prev = l[i - 1];
		const next = l[i + 1];
		const joins = (a: Item | undefined, b: Item | undefined) => !!a && !!b && a.mine === b.mine && a.handle.toLowerCase() === b.handle.toLowerCase() && Math.abs(b.at - a.at) <= CHAT_LIMITS.groupGapMs && sameDay(a.at, b.at);
		return { first: !joins(prev, m), last: !joins(m, next), newDay: !prev || !sameDay(prev.at, m.at) };
	}
	/** what MessageBubble draws (it was written for rooms: the thread maps a place message onto its shape) */
	function asBubble(m: Item): Bubble {
		return {
			id: m.id,
			channel: room.channel,
			userId: m.mine ? 1 : 0,
			handle: m.handle,
			body: stateText(m) ?? m.body,
			at: m.at,
			kind: 'text',
			meta: null,
			look: m.look,
			tmp: m.tmp,
			pending: m.pending,
			failed: m.failed ? ({ error: m.failed.error, code: 'slow' } as Bubble['failed']) : null
		};
	}
	function stateText(m: Item): string | null {
		switch (m.state) {
			case 'reported':
				return PC.youReported;
			case 'hidden':
				return m.kind === 'voice' ? `🎙️ ${PC.hiddenAll}` : PC.hiddenAll;
			case 'removed':
				return m.kind === 'voice' ? `🎙️ ${PC.removed}` : PC.removed;
			case 'unsent':
				return m.kind === 'voice' ? '🎙️ Voice note deleted' : PC.unsent;
			case 'expired':
				return m.kind === 'voice' ? `🎙️ Voice note expired · ${mmss(m.voice?.durationMs ?? 0)}` : PC.expired;
			default:
				return null;
		}
	}

	// ---------------------------------------------------------------- scrolling
	let stick = true;
	const dist = () => (box ? box.scrollHeight - box.scrollTop - box.clientHeight : 0);
	async function toBottom(smooth = false) {
		await tick();
		if (!box) return;
		const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
		box.scrollTo({ top: box.scrollHeight, behavior: smooth && !reduce ? 'smooth' : 'auto' });
		stick = true;
		newCount = 0;
	}
	function onScroll() {
		if (!box) return;
		const d = dist();
		stick = d < 120;
		if (d < 40) newCount = 0;
		if (box.scrollTop < 80) older();
	}
	$effect(() => {
		const b = box;
		if (!b) return;
		tick().then(() => {
			b.scrollTop = b.scrollHeight;
			stick = true;
		});
		const ro = new ResizeObserver(() => {
			if (stick) b.scrollTop = b.scrollHeight;
		});
		ro.observe(b);
		return () => ro.disconnect();
	});

	// ---------------------------------------------------------------- the on-screen keyboard and the page behind
	$effect(() => {
		const el = root;
		const vv = window.visualViewport;
		if (!el) return;
		const upd = () => {
			const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
			el.style.setProperty('--kb', `${Math.round(kb)}px`);
			el.style.setProperty('--vvtop', `${Math.round(vv?.offsetTop ?? 0)}px`);
		};
		upd();
		vv?.addEventListener('resize', upd);
		vv?.addEventListener('scroll', upd);
		window.addEventListener('resize', upd);
		document.documentElement.classList.add('chat-full');
		return () => {
			vv?.removeEventListener('resize', upd);
			vv?.removeEventListener('scroll', upd);
			window.removeEventListener('resize', upd);
			document.documentElement.classList.remove('chat-full');
		};
	});

	// ---------------------------------------------------------------- polling: only while visible and here
	const steps = CHAT_LIMITS.pollSteps;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let step = 0;
	let polling = false;
	let alive = true;
	// svelte-ignore state_referenced_locally
	let lastArrival = data.messages.filter((m) => !m.mine).at(-1)?.at ?? 0;
	function schedule(ms?: number) {
		if (timer) clearTimeout(timer);
		timer = null;
		if (!alive || away || document.visibilityState !== 'visible') return;
		timer = setTimeout(poll, ms ?? steps[step]);
	}
	/** a full reload asked for while a poll was on its way: it runs as soon as that one is back */
	let fullNext = false;
	/** `full`: reload the whole page of messages (after turning voice notes on, after the back/forward cache) */
	async function poll(full = false) {
		if (full && polling) {
			fullNext = true;
			return;
		}
		timer = null;
		if (!alive || away || polling || document.visibilityState !== 'visible') return;
		polling = true;
		const after = cursor;
		const r = await getJSON<PlaceThreadData>(full ? '/api/place/chat' : `/api/place/chat?after=${after}`);
		polling = false;
		if (!alive || away) return;
		if (r.ok && r.data?.room && Array.isArray(r.data.messages)) {
			if (r.data.room.channel !== room.channel) {
				// the server answered for another room: you moved (another tab, the game), so this one is over
				leave('away');
				return;
			}
			room = r.data.room;
			me = r.data.me;
			if (full || stale) replaceAll(r.data);
			else arrive(r.data, after);
			stale = false;
		} else if (!r.ok && r.error) {
			const code = (r.error as PlaceRefusal).code;
			if (code === 'away' || code === 'locked') {
				leave('away');
				return;
			}
			if (code === 'full') {
				leave('full', r.error.error || placeText('full.place'));
				return;
			}
			if (code === 'age' || code === 'verify') {
				leave('gate', r.error.error);
				return;
			}
		}
		step = Date.now() - lastArrival < 60_000 ? 0 : Math.min(step + 1, steps.length - 1);
		if (fullNext) {
			fullNext = false;
			poll(true);
			return;
		}
		schedule();
	}
	function arrive(d: PlaceThreadData, after: number) {
		const near = stick;
		cursor = Math.max(cursor, ...d.messages.map((m) => m.id));
		let next = applyGone(list, d.gone);
		const have = new Set(realIds(next));
		const fresh = hydrate(d).filter((m) => m.id > after && !have.has(m.id));
		// a poll can bring my message back before its own answer: it takes the place of the waiting bubble
		for (const m of fresh) {
			if (!m.mine || m.kind !== 'text') continue;
			const twin = next.find((b) => b.tmp && b.pending && b.body.trim() === m.body.trim());
			if (twin) next = next.filter((b) => b !== twin);
		}
		list = merge(next, fresh);
		const theirs = fresh.filter((m) => !m.mine);
		if (theirs.length) {
			lastArrival = Date.now();
			step = 0;
		}
		if (fresh.length) {
			// while the mic is open the list keeps still (C's composer): the pill counts instead
			if (near && !recording) toBottom();
			else newCount += theirs.length || fresh.length;
		}
	}
	function replaceAll(d: PlaceThreadData) {
		const mine = list.filter((m) => m.tmp);
		const reported = new Set(list.filter((m) => m.state === 'reported').map((m) => m.id));
		const rows = applyGone(hydrate(d).sort((a, b) => a.id - b.id), d.gone).map((m) => (reported.has(m.id) ? { ...m, state: 'reported' as const } : m));
		list = [...rows, ...mine];
		cursor = Math.max(0, ...d.messages.map((m) => m.id));
		hasMore = d.messages.length >= PLACE_CHAT.page;
		if (stick) toBottom();
	}
	/** no duplicates, oldest first, my waiting ones stay at the end */
	function merge(have: Item[], rows: PlaceMessage[]): Item[] {
		const seen = new Set(have.filter((m) => !m.tmp).map((m) => m.id));
		const fresh = rows.filter((r) => !seen.has(r.id));
		if (!fresh.length) return have;
		const real = [...have.filter((m) => !m.tmp), ...fresh].sort((a, b) => a.id - b.id);
		return [...real, ...have.filter((m) => m.tmp)];
	}
	/** typing brings the poll back to 3 s */
	$effect(() => {
		if (!text) return;
		untrack(() => {
			if (step !== 0) {
				step = 0;
				if (!polling) schedule();
			}
		});
	});
	$effect(() => {
		alive = true;
		const onVis = () => {
			if (document.visibilityState === 'visible') poll();
			else if (timer) {
				clearTimeout(timer);
				timer = null;
			}
		};
		// the page goes into the back/forward cache: drop the words and the audio; on return show nothing until a poll
		const onHide = () => {
			list = [];
			player.close();
			stale = true;
		};
		const onShow = (e: PageTransitionEvent) => {
			if (e.persisted) {
				stale = true;
				poll(true);
			}
		};
		step = Date.now() - lastArrival < 60_000 ? 0 : 1;
		schedule();
		document.addEventListener('visibilitychange', onVis);
		window.addEventListener('pagehide', onHide);
		window.addEventListener('pageshow', onShow);
		return () => {
			alive = false;
			if (timer) clearTimeout(timer);
			timer = null;
			document.removeEventListener('visibilitychange', onVis);
			window.removeEventListener('pagehide', onHide);
			window.removeEventListener('pageshow', onShow);
		};
	});

	// a message reaching its 24 hours on screen: a voice note shows "expired"; a text simply goes (§3.10 G)
	$effect(() => {
		const iv = setInterval(() => {
			const now = Date.now();
			if (list.some((m) => !m.tmp && m.expiresAt <= now && m.state !== 'expired')) {
				list = list.filter((m) => m.tmp || m.kind === 'voice' || m.expiresAt > now).map((m) => (m.kind === 'voice' && !m.tmp && m.expiresAt <= now && !m.state ? { ...m, state: 'expired' as const } : m));
			}
			if (awayItems.some((a) => a.expiresAt <= now)) awayItems = awayItems.filter((a) => a.expiresAt > now);
		}, 10_000);
		return () => clearInterval(iv);
	});

	// ---------------------------------------------------------------- older pages
	async function older() {
		if (loadingOlder || !hasMore || away) return;
		const ids = realIds(list);
		if (!ids.length) return;
		const first = Math.min(...ids);
		loadingOlder = true;
		const r = await getJSON<PlaceThreadData>(`/api/place/chat?before=${first}&limit=${PLACE_CHAT.page}`);
		loadingOlder = false;
		if (!r.ok || !r.data || !Array.isArray(r.data.messages) || r.data.room?.channel !== room.channel) return;
		const rows = hydrate(r.data).filter((m) => m.id < first);
		if (r.data.messages.length < PLACE_CHAT.page || !rows.length) hasMore = false;
		if (!rows.length || !box) return;
		const h0 = box.scrollHeight;
		const t0 = box.scrollTop;
		list = merge(list, rows);
		await tick();
		box.scrollTop = box.scrollHeight - h0 + t0;
	}

	// ---------------------------------------------------------------- leaving: clear the words and the audio from memory
	function leave(kind: 'away' | 'full' | 'gate', why = '') {
		awayItems = list
			.filter((m) => !m.mine && !m.tmp && !m.state && m.seen && m.expiresAt > Date.now())
			.map((m) => ({ id: m.id, handle: m.handle, kind: m.kind, at: m.at, expiresAt: m.expiresAt, seen: m.seen, durationMs: m.voice?.durationMs }));
		list = [];
		player.close();
		refusal = null;
		newCount = 0;
		sheet = null;
		menu = false;
		if (timer) clearTimeout(timer);
		timer = null;
		const text = kind === 'away' ? placeText('away.bar', { place: room.name }) : why;
		away = { kind, text };
		announce = text;
	}

	// ---------------------------------------------------------------- sending text
	let seq = 0;
	async function send(body: string, retryOf?: Item) {
		if (away) return;
		refusal = null;
		list = list.filter((m) => m !== retryOf && !(m.failed && m.body === body && m.tmp));
		const tmp = ++seq;
		const now = Date.now();
		const b: Item = { id: -tmp, tmp, handle, look: null, mine: true, kind: 'text', body, at: now, expiresAt: now + PLACE_CHAT.keepMs, seen: '', pending: true, failed: null };
		list = [...list, b];
		if (text.trim() === body.trim()) text = '';
		toBottom(true);
		const r = await postJSON<PlaceMessageReply>('/api/place/say', { c: room.channel, body });
		if (!alive) return;
		if (r.ok && r.data?.message) {
			list = merge(
				list.filter((m) => m.tmp !== tmp),
				[fromReply(r.data)]
			);
			lastArrival = Date.now();
			step = 0;
			if (!polling) schedule();
			return;
		}
		const e = r.ok ? null : (r.error as PlaceRefusal | null);
		if (e?.code === 'away' || e?.code === 'locked') {
			leave('away');
			return;
		}
		const err: PlaceRefusal = e ?? { error: 'No network. Tap Retry on your message.', code: 'slow' };
		list = list.map((m) => (m.tmp === tmp ? { ...m, pending: false, failed: err } : m));
		refusal = err;
		if (!text.trim()) text = body;
		// the room may have shut or paused, or a ban started: the next poll brings the bar
		if (e && ['shut', 'paused', 'banned', 'full'].includes(e.code) && !polling) poll();
	}

	// ---------------------------------------------------------------- sending a voice note (§4.8): the bubble at once, then C's send()
	let recording = $state(false);
	async function sendVoice(take: VoiceTake, retryOf?: Item) {
		if (away) return;
		refusal = null;
		const tmp = retryOf?.tmp ?? ++seq;
		const now = Date.now();
		const fresh: Item = retryOf
			? { ...retryOf, upload: { progress: 0, failed: null } }
			: { id: -tmp, tmp, handle, look: null, mine: true, kind: 'voice', body: take.caption, at: now, expiresAt: now + PLACE_CHAT.keepMs, seen: '', voice: { id: null, format: take.format, durationMs: Math.round(take.durationMs), bytes: take.bytes, peaks: take.peaks, locked: null }, take, upload: { progress: 0, failed: null } };
		list = retryOf ? list.map((m) => (m.tmp === tmp ? fresh : m)) : [...list, fresh];
		toBottom(true);
		const r = await sendTake(room.channel, take, (f) => (list = list.map((m) => (m.tmp === tmp ? { ...m, upload: { progress: f, failed: null } } : m))), player);
		if (!alive) return;
		if (r.ok) {
			list = merge(
				list.filter((m) => m.tmp !== tmp),
				[r.message]
			);
			announce = 'Voice note sent';
			lastArrival = Date.now();
			step = 0;
			if (!polling) schedule();
			return;
		}
		if (r.error.code === 'away' || r.error.code === 'locked') {
			// §4.2.6: "You're not at {place} now. Not sent." The recording is thrown away with the list
			list = list.filter((m) => m.tmp !== tmp);
			leave('away');
			return;
		}
		list = list.map((m) => (m.tmp === tmp ? { ...m, upload: { progress: 0, failed: r.error.error || 'Not sent.' } } : m));
		refusal = r.error;
		announce = 'Voice note not sent';
		if (['shut', 'paused', 'banned', 'full', 'voiceOff', 'tooNew'].includes(r.error.code) && !polling) poll();
	}
	/** my recordings not sent yet (sending or failed): the one question before leaving (§4.2.7) */
	const unsent = $derived(list.filter((m) => m.tmp && m.kind === 'voice').length);

	// ---------------------------------------------------------------- the message sheet, block, mute, report, unsend
	let sheet = $state<SheetTarget | null>(null);
	function openSheet(b: Bubble, from: HTMLElement) {
		const m = list.find((x) => x.id === b.id && !x.tmp);
		if (!m || m.state) return;
		sheet = { mode: 'one', m, from };
	}
	const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
	function dropHandle(h: string) {
		for (const m of list) if (!m.mine && !m.tmp && same(m.handle, h)) player.drop(m.id);
		list = list.filter((m) => m.mine || !same(m.handle, h));
	}
	function reported(id: number) {
		player.drop(id);
		list = list.map((m) => (m.id === id && !m.tmp ? { ...m, state: 'reported' as const } : m));
		awayItems = awayItems.filter((a) => a.id !== id);
	}
	function deleted(id: number) {
		player.drop(id);
		list = list.filter((m) => m.id !== id || m.tmp);
	}

	// ---------------------------------------------------------------- the ⋮ menu
	let menu = $state(false);
	let view = $state<'main' | 'voiceOff' | 'muted' | 'forget' | 'rules'>('main');
	let menuNote = $state('');
	let menuBusy = $state(false);
	let mutedN = $state<number | null>(null);
	let menuBtn = $state<HTMLButtonElement | null>(null);
	let menuEl = $state<HTMLDivElement | null>(null);
	function openMenu() {
		menu = !menu;
		view = 'main';
		menuNote = '';
		if (menu) {
			tick().then(() => menuEl?.querySelector<HTMLElement>('[role=menuitem]')?.focus());
			getJSON<{ handles: string[] }>('/api/chat/mutes').then((r) => {
				if (r.ok && Array.isArray(r.data?.handles)) mutedN = r.data.handles.length;
			});
		}
	}
	function closeMenu() {
		menu = false;
		view = 'main';
		menuBtn?.focus();
	}
	function goView(v: typeof view) {
		view = v;
		menuNote = '';
		tick().then(() => menuEl?.querySelector<HTMLElement>('button, a')?.focus());
	}
	$effect(() => {
		if (!menu) return;
		const awayTap = (e: PointerEvent) => {
			if (!menuEl?.contains(e.target as Node) && !menuBtn?.contains(e.target as Node)) {
				menu = false;
				view = 'main';
			}
		};
		const esc = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && !sheet) closeMenu();
		};
		document.addEventListener('pointerdown', awayTap);
		document.addEventListener('keydown', esc);
		return () => {
			document.removeEventListener('pointerdown', awayTap);
			document.removeEventListener('keydown', esc);
		};
	});
	/** "Voice notes: Off" → the turn-on sheet (C's VoiceSheet listens for japa:vn-sheet); "On" → one question first */
	function voiceItem() {
		if (me.voice === 'on') goView('voiceOff');
		else {
			menu = false;
			voiceSheet = true;
		}
	}
	let voiceSheet = $state(false);
	$effect(() => {
		const on = () => {
			if (!away) voiceSheet = true;
		};
		window.addEventListener(VN_SHEET, on);
		return () => window.removeEventListener(VN_SHEET, on);
	});
	/** C's setVoiceOn: the server deletes my live voice notes in the same request and every page hears japa:vn-changed */
	async function voiceOff() {
		if (menuBusy) return;
		menuBusy = true;
		const r = await setVoiceOn(false);
		menuBusy = false;
		if (!r.ok) {
			menuNote = r.error.error || 'No network. Try again.';
			return;
		}
		me = { ...me, voice: 'off' };
		closeMenu();
		toast('info', r.deleted ? `Voice notes off. ${r.deleted === 1 ? '1 voice note' : `${r.deleted} voice notes`} of yours deleted.` : 'Voice notes off.');
	}
	async function forget() {
		if (menuBusy) return;
		menuBusy = true;
		const r = await forgetAll();
		menuBusy = false;
		if (!r.ok) {
			menuNote = r.error.error || 'No network. Try again.';
			return;
		}
		list = list.filter((m) => !m.mine);
		closeMenu();
		toast('good', PC.forgetDone);
	}
	// the player's switch changed somewhere (the turn-on sheet, the Me card): reload so voice ids arrive or go
	$effect(() => {
		const on = (e: Event) => {
			const v = (e as CustomEvent<{ on: boolean }>).detail?.on;
			if (typeof v === 'boolean') me = { ...me, voice: v ? 'on' : 'off' };
			poll(true);
		};
		window.addEventListener('japa:vn-changed', on);
		return () => window.removeEventListener('japa:vn-changed', on);
	});

	// the shut and read-only bars are read out when they appear while the chat is open (§10)
	let wasOpen = untrack(() => room.open && room.text === 'on');
	$effect(() => {
		const open = room.open && room.text === 'on';
		if (open === wasOpen) return;
		wasOpen = open;
		if (!open) announce = !room.open ? placeText('shut', { place: room.name, opens: room.opensText ?? '' }) : placeText('paused.text');
	});

	// ---------------------------------------------------------------- the empty room's "Busier now" (one fetch, 60 s cache)
	$effect(() => {
		if (list.length || away) return;
		let live = true;
		busierOf().then((b) => {
			if (live) activity = b;
		});
		return () => {
			live = false;
		};
	});

	// ---------------------------------------------------------------- back, and the one question about unsent notes
	let unsentAsk = $state(false);
	let leaving = false;
	function goBack(e?: Event) {
		if (unsent > 0 && !unsentAsk) {
			e?.preventDefault();
			unsentAsk = true;
			announce = unsent === 1 ? PC.unsentLeave : fill(PC.unsentLeaveN, { n: unsent });
			return;
		}
		if (onback) {
			e?.preventDefault();
			onback();
		}
	}
	function leaveAnyway() {
		leaving = true;
		list = list.filter((m) => !(m.tmp && m.kind === 'voice'));
		unsentAsk = false;
		if (onback) onback();
		else goto(back);
	}
	beforeNavigate((nav) => {
		if (unsent > 0 && !unsentAsk && !leaving && nav.type !== 'leave' && !overlay) {
			nav.cancel();
			unsentAsk = true;
		}
	});

	onMount(() => {
		// opening the chat focuses its heading (§10); the overlay's opener gets focus back when it closes
		tick().then(() => heading?.focus({ preventScroll: true }));
		// §4.2.5: every click in the chat resumes the page's one AudioContext (a press on 🎙️ is not a user activation on a
		// phone, so without this the first hold's live level and the play-on tones would wait for the first ▶)
		window.addEventListener('click', resumeAudio, true);
		return () => window.removeEventListener('click', resumeAudio, true);
	});
</script>



<div class="thread pthread" class:overlay bind:this={root} data-thread="place" data-place-thread>
	<header class="th">
		{#if onback}
			<button type="button" class="tback" onclick={goBack} aria-label={backLabel} data-back>‹</button>
		{:else}
			<a class="tback" href={back} onclick={goBack} aria-label={backLabel} data-back>‹</a>
		{/if}
		<div class="who static">
			<span class="em" aria-hidden="true">{room.emoji || '💬'}</span>
			<div class="names" title={room.name}>
				<h1 class="nm" tabindex="-1" bind:this={heading}>{room.name}</h1>
				<span class="st" data-here-line>{away ? 'Gone after 24 h' : hereLine(room.here)}</span>
			</div>
		</div>
		<div class="mwrap">
			<button type="button" class="dots" bind:this={menuBtn} onclick={openMenu} aria-haspopup="menu" aria-expanded={menu} aria-label="Chat options" disabled={!!away}>⋮</button>
			{#if menu}
				<div class="menu" role={view === 'main' ? 'menu' : 'group'} tabindex="-1" bind:this={menuEl} aria-label="Chat options" data-place-menu={view}>
					{#if view === 'main'}
						<button type="button" role="menuitem" onclick={voiceItem} data-menu="voice">{me.voice === 'on' ? PC.menuVoiceOn : PC.menuVoiceOff}</button>
						<button type="button" role="menuitem" onclick={() => goView('muted')} data-menu="muted">{PC.menuMuted}{mutedN !== null ? ` (${mutedN})` : ''}</button>
						<button type="button" role="menuitem" onclick={() => goView('forget')} data-menu="forget">{PC.menuForget}</button>
						<button type="button" role="menuitem" onclick={() => goView('rules')} data-menu="rules">{PC.menuRules}</button>
					{:else if view === 'voiceOff'}
						<div class="mpad">
							<p class="small">{PC.voiceOffAsk}</p>
							<p class="tiny muted">{PC.voiceOffSmall}</p>
							<div class="qacts">
								<button type="button" class="btn sm bad" disabled={menuBusy} onclick={voiceOff} data-voice-off>{PC.voiceOffYes}</button>
								<button type="button" class="btn sm" onclick={() => goView('main')}>{PC.cancel}</button>
							</div>
						</div>
					{:else if view === 'forget'}
						<div class="mpad">
							<p class="small">{PC.forgetAsk}</p>
							<div class="qacts">
								<button type="button" class="btn sm bad" disabled={menuBusy} onclick={forget} data-forget>{PC.forgetYes}</button>
								<button type="button" class="btn sm" onclick={() => goView('main')}>{PC.cancel}</button>
							</div>
						</div>
					{:else if view === 'muted'}
						<div class="mpad">
							<p class="small"><b>{PC.menuMuted}</b></p>
							<MutedList onchange={(h) => (mutedN = h.length)} />
							<button type="button" class="btn sm ghost mback" onclick={() => goView('main')}>‹ Back</button>
						</div>
					{:else if view === 'rules'}
						<div class="mpad rules" data-rules>
							<p class="small"><b>{PC.ruleTitle}</b></p>
							{#each PC.rules as r (r)}<p class="small">{r}</p>{/each}
							{#if !secure}<p class="small">{PC.rulesNoHttps}</p>{/if}
							<a class="btn sm" href="/safety">{PC.help}</a>
							<button type="button" class="btn sm ghost mback" onclick={() => goView('main')}>‹ Back</button>
						</div>
					{/if}
					{#if menuNote}<p class="mnote small" role="status">{menuNote}</p>{/if}
				</div>
			{/if}
		</div>
	</header>

	{#if unsentAsk}
		<div class="unsent" role="alertdialog" aria-label="Unsent voice note" data-unsent>
			<p class="small">{unsent === 1 ? PC.unsentLeave : fill(PC.unsentLeaveN, { n: unsent })}</p>
			<div class="qacts">
				<button type="button" class="btn sm bad" onclick={leaveAnyway}>{PC.leave}</button>
				<button type="button" class="btn sm primary" onclick={() => (unsentAsk = false)}>{PC.stay}</button>
			</div>
		</div>
	{/if}

	<div class="listwrap">
		<div class="msgs-box" bind:this={box} onscroll={onScroll} role="log" aria-label={label} data-msgs>
			<p class="rule" data-rule-line>{PC.ruleLine}</p>
			{#if !away && !stale}
				<KeeperCard {room} />
				{#if hasMore}
					<div class="olderrow"><button type="button" class="btn sm ghost" onclick={older} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Load older messages'}</button></div>
				{/if}
				{#each shown as m, i (m.tmp ? `t${m.tmp}` : m.id)}
					{@const g = groupFlags(shown, i)}
					{#if g.newDay}<div class="daysep" data-day><span>{dayLabel(m.at)}</span></div>{/if}
					{#if m.kind === 'voice'}
						<MessageBubble m={asBubble(m)} mine={m.mine} first={g.first} last={g.last} onmenu={openSheet} faded={!!m.state} menuLabel="More options for this voice note" note={m.mine && m.hidden && !m.state ? PC.hiddenMine : ''}>
							{#snippet children()}
								<VoiceBubble {m} {player} gone={m.state ?? null} first={g.first} onturnon={() => (voiceSheet = true)} offer={m.id === turnOnAt} upload={m.upload ?? null} blob={m.take?.blob ?? null} onretry={m.take ? () => sendVoice(m.take!, m) : undefined} />
							{/snippet}
						</MessageBubble>
					{:else}
						<MessageBubble m={asBubble(m)} mine={m.mine} first={g.first} last={g.last} onmenu={openSheet} faded={!!m.state} note={m.mine && m.hidden && !m.state ? PC.hiddenMine : ''} onretry={(b) => send(m.body, m)} />
					{/if}
				{:else}
					<EmptyRoom {room} busier={activity} mic={micOffered && me.send !== 'age'} post={room.open && room.text === 'on' && !me.post} />
				{/each}
			{/if}
		</div>
		{#if newCount > 0}
			<button type="button" class="pill" onclick={() => toBottom(true)} data-new-pill>↓ {newCount} new message{newCount === 1 ? '' : 's'}</button>
		{/if}
	</div>

	<p class="sr-only" aria-live="polite">{announce}</p>

	{#if away}
		<div class="pbar awaybar" role="status" data-away={away.kind}>
			<p class="small">{away.text}</p>
			{#if away.kind === 'away'}
				<a class="btn primary" href="/play">{PC.awayBack}</a>
				<p class="tiny muted rep">{PC.awayReport} <button type="button" class="btn sm ghost" onclick={(e) => (sheet = { mode: 'away', items: awayItems, from: e.currentTarget as HTMLElement })} data-away-report>{PC.awayReportBtn}</button></p>
			{:else}
				<a class="btn" href={onback ? '/play' : back}>‹ Back</a>
			{/if}
		</div>
	{:else if !room.open}
		<div class="pbar shutbar" role="status" data-shut>
			<p class="small"><b>{placeText('shut', { place: room.name, opens: room.opensText ?? '' })}</b></p>
		</div>
	{:else if room.text === 'readonly'}
		<div class="pbar" role="status" data-readonly><p class="small">{placeText('paused.text')}</p></div>
	{:else}
		<PlaceComposer {room} {me} bind:value={text} refusal={refusal ? { code: refusal.code, error: refusal.error } : null} onsend={(b) => send(b)} onvoice={(t) => sendVoice(t)} onturnon={() => (voiceSheet = true)} ondismiss={() => (refusal = null)} onrecording={(on) => (recording = on)} />
	{/if}
</div>

<VoiceSheet open={voiceSheet} onclose={() => (voiceSheet = false)} ondone={(on) => (me = { ...me, voice: on ? 'on' : 'off' })} />

<MessageSheet
	target={sheet}
	c={room.channel}
	onclose={() => (sheet = null)}
	onreported={reported}
	onblocked={dropHandle}
	onunblocked={() => poll(true)}
	onmuted={dropHandle}
	ondeleted={deleted}
/>

<style>
	:global(html.chat-full), :global(html.chat-full body) { overflow: hidden; overscroll-behavior: none; }
	.thread {
		--bubble-mine: #d9fdd3;
		--bubble-theirs: #ffffff;
		--bubble-fg: #111b21;
		--bubble-muted: #667781;
		--chat-bg: #efeae2;
		--chat-bar: #f0f2f5;
		position: fixed;
		left: 0;
		right: 0;
		top: var(--vvtop, 0px);
		bottom: var(--kb, 0px);
		z-index: 40;
		display: flex;
		flex-direction: column;
		background: var(--chat-bg);
		color: var(--fg);
	}
	:global(:root[data-theme='dark']) .thread { --bubble-mine: #144d37; --bubble-theirs: #1f2c34; --bubble-fg: #e9edef; --bubble-muted: #8696a0; --chat-bg: #0b141a; --chat-bar: #1f2c34; }
	@media (prefers-reduced-motion: no-preference) {
		.thread.overlay { animation: slidein 0.18s ease-out; }
	}
	/* transform only: the stage behind never shows through the chat while it slides in */
	@keyframes slidein { from { transform: translateY(24px); } }
	.th { flex: none; height: calc(56px + env(safe-area-inset-top)); padding: env(safe-area-inset-top) 4px 0 0; display: flex; align-items: center; gap: 2px; background: var(--card); border-bottom: 1px solid var(--line); position: relative; z-index: 2; }
	.tback { flex: none; width: 44px; height: 44px; display: grid; place-items: center; font-size: 2rem; line-height: 1; text-decoration: none; color: #128c4b; border-radius: 50%; border: 0; background: none; cursor: pointer; font-family: inherit; padding: 0; }
	.who { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 4px; }
	.em { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--bg-2); font-size: 1.3rem; flex: none; }
	.names { display: grid; min-width: 0; }
	.nm { font-weight: 700; font-size: 1.02rem; font-family: inherit; margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; outline: none; }
	.st { font-size: 0.78rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.mwrap { position: relative; flex: none; }
	.dots { width: 44px; height: 44px; border-radius: 50%; border: 0; background: none; font-size: 1.4rem; font-weight: 800; cursor: pointer; color: var(--fg); }
	.dots:disabled { opacity: 0.35; cursor: default; }
	.menu { position: absolute; right: 4px; top: 48px; width: min(320px, calc(100vw - 16px)); max-height: calc(100dvh - 80px); overflow-y: auto; background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 12px 30px rgba(16, 24, 40, 0.22); display: grid; padding: 6px; z-index: 5; }
	.menu [role='menuitem'] { min-height: 44px; text-align: left; background: none; border: 0; border-radius: 8px; font: inherit; font-weight: 600; padding: 6px 12px; cursor: pointer; color: inherit; }
	.menu [role='menuitem']:hover, .menu [role='menuitem']:focus-visible { background: var(--bg-2); }
	.mpad { padding: 6px; display: grid; gap: 8px; }
	.mpad p { margin: 0; }
	.mpad .btn, .qacts .btn, .rules .btn { min-height: 44px; }
	.mback { justify-self: start; }
	.qacts { display: flex; flex-wrap: wrap; gap: 6px; }
	.btn.bad { color: var(--bad); }
	.mnote { padding: 6px 12px; margin: 0; }
	.unsent { flex: none; padding: 8px 12px; background: color-mix(in srgb, var(--bad) 10%, var(--card)); border-bottom: 1px solid var(--line); display: grid; gap: 6px; }
	.unsent p { margin: 0; font-weight: 600; }
	.listwrap { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; }
	.msgs-box { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 8px 10px 12px; display: flex; flex-direction: column; -webkit-overflow-scrolling: touch; }
	.rule { margin: 0 auto 2px; max-width: 340px; text-align: center; font-size: 0.75rem; line-height: 1.35; color: var(--bubble-muted); }
	.olderrow { display: grid; place-items: center; padding: 4px 0 8px; }
	.olderrow .btn { min-height: 44px; }
	.daysep { display: grid; place-items: center; margin: 12px 0 4px; }
	.daysep span { background: var(--card); color: var(--muted); font-size: 0.75rem; font-weight: 600; padding: 4px 12px; border-radius: 8px; box-shadow: 0 1px 0.5px rgba(11, 20, 26, 0.13); }
	.pill { position: absolute; left: 50%; transform: translateX(-50%); bottom: 12px; z-index: 3; min-height: 44px; padding: 0 16px; border-radius: 999px; border: 0; background: var(--card); color: #128c4b; font: inherit; font-weight: 700; box-shadow: 0 4px 14px rgba(16, 24, 40, 0.25); cursor: pointer; }
	/* not .bar: app.css draws a 6 px progress bar with that name */
	.pbar { flex: none; background: var(--card); border-top: 1px solid var(--line); padding: 10px 12px calc(10px + env(safe-area-inset-bottom)); display: grid; gap: 8px; }
	.pbar p { margin: 0; }
	.pbar .btn { min-height: 44px; }
	.awaybar .rep { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
	.awaybar .rep .btn { min-width: 44px; }
	@media (min-width: 900px) {
		.th, .listwrap, .pbar, .unsent, .thread > :global([data-composer]) { width: 100%; max-width: 760px; margin-inline: auto; }
	}
</style>
