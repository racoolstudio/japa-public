<script lang="ts">
	/**
	 * A thread, full screen (SIM-SPEC §6.4): a DM, a room or the squad. Header 56 px with back, face or emoji, name,
	 * subtitle and a ⋮ menu; bubbles grouped by sender within 5 minutes, day separators, the first-unread line; the
	 * composer pinned above the on-screen keyboard (visualViewport); optimistic sends with inline refusals; the
	 * "↓ N new messages" pill; older pages on scroll-up; read marks; polling only while visible, backing off 3→20 s.
	 */
	import type { Snippet } from 'svelte';
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import Portrait from '#lib/components/Portrait.svelte';
	import Composer from './Composer.svelte';
	import MessageBubble from './MessageBubble.svelte';
	import PeekCard from './PeekCard.svelte';
	import ReportPicker from './ReportPicker.svelte';
	import { CHANNELS, CHAT_API, CHAT_LIMITS, type ChatError, type InboxData, type PeekData, type ProfileCard, type PublicChannel, type UnreadCounts, type WireMessage } from '#lib/sim/contract.ts';
	import { activeAgo, dayLabel, getJSON, groupFlags, mergeMessages, openProfile, postJSON, refusalText, shareUnread, type Bubble } from './chat.ts';

	let {
		channel,
		kind,
		title,
		emoji = '',
		subtitle = '',
		other = null,
		messages,
		me,
		locked = false,
		peek = null,
		dmState = 'ok',
		blocked = false,
		lastRead = null,
		muted = null,
		inSquad = false,
		empty = '',
		label: labelOverride = '',
		top
	}: {
		channel: string;
		kind: 'public' | 'squad' | 'dm';
		title: string;
		emoji?: string;
		subtitle?: string;
		/** the other player of a DM */
		other?: ProfileCard | null;
		messages: WireMessage[];
		me: { id: number; handle: string };
		/** a room you do not hold the stamp for: the peek card instead of the messages */
		locked?: boolean;
		peek?: PeekData | null;
		/** a DM: 'request' when they wrote first and you have not accepted yet */
		dmState?: 'ok' | 'request' | 'new';
		/** you blocked them */
		blocked?: boolean;
		/** your read mark when the page loaded: the "Unread messages" line goes above the first newer message */
		lastRead?: number | null;
		/** null: not known yet (asked when the menu opens) */
		muted?: boolean | null;
		inSquad?: boolean;
		empty?: string;
		/** the composer's label and placeholder, when "Message <title>" is not right */
		label?: string;
		/** under the header: the squad card */
		top?: Snippet;
	} = $props();

	const steps = CHAT_LIMITS.pollSteps;
	const isMine = (m: { userId: number; handle: string }) => m.userId === me.id || m.handle.toLowerCase() === me.handle.toLowerCase();
	const realIds = (l: Bubble[]) => l.filter((m) => !m.tmp).map((m) => m.id);

	// svelte-ignore state_referenced_locally
	let list = $state<Bubble[]>([...messages]);
	// svelte-ignore state_referenced_locally
	let hasMore = $state(messages.length >= CHAT_LIMITS.page);
	let loadingOlder = $state(false);
	let text = $state('');
	let refusal = $state<ChatError | null>(null);
	let refusalMsg = $state('');
	let newCount = $state(0);
	// svelte-ignore state_referenced_locally
	let reqState = $state<'ok' | 'request' | 'new'>(dmState);
	// svelte-ignore state_referenced_locally
	let isBlocked = $state(blocked);
	// svelte-ignore state_referenced_locally
	let isMuted = $state<boolean | null>(muted);
	let box = $state<HTMLDivElement | null>(null);
	let root = $state<HTMLDivElement | null>(null);

	// the first message from someone else after your read mark (fixed when the thread opens)
	// svelte-ignore state_referenced_locally
	const firstUnread = lastRead != null ? (messages.find((m) => m.id > lastRead && !isMine(m))?.id ?? null) : null;

	const unlock = $derived(peek?.unlock || CHANNELS[channel as PublicChannel]?.unlock || '');
	const otherHandle = $derived(other?.handle ?? '');
	const label = $derived(labelOverride || (kind === 'dm' ? `Message @${otherHandle}` : `Message ${title}`));
	const sub = $derived(subtitle || (kind === 'dm' && other ? [cityName(other.city), activeAgo(other.lastSeen)].filter(Boolean).join(' · ') : ''));
	function cityName(c: string) {
		return ({ lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' } as Record<string, string>)[c] ?? c;
	}

	// ---------------------------------------------------------------- scrolling
	let stick = true;
	const dist = () => (box ? box.scrollHeight - box.scrollTop - box.clientHeight : 0);
	async function toBottom(smooth = false) {
		await tick();
		if (!box) return;
		box.scrollTo({ top: box.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
		stick = true;
		newCount = 0;
	}
	function onScroll() {
		if (!box) return;
		const d = dist();
		stick = d < 120;
		if (d < 40) {
			newCount = 0;
			markRead();
		}
		if (box.scrollTop < 80) older();
	}

	// open at the bottom, or at the first unread with its line
	$effect(() => {
		const b = box;
		if (!b) return;
		tick().then(() => {
			const sep = firstUnread != null ? b.querySelector<HTMLElement>('[data-unread-line]') : null;
			if (sep && sep.offsetTop > b.clientHeight / 2) {
				b.scrollTop = Math.max(0, sep.offsetTop - 12);
				stick = dist() < 120;
			} else {
				b.scrollTop = b.scrollHeight;
				stick = true;
			}
			markRead();
		});
		// the keyboard, a rotation or a new line in the composer shrinks the list: stay at the bottom if you were there
		const ro = new ResizeObserver(() => {
			if (stick) b.scrollTop = b.scrollHeight;
		});
		ro.observe(b);
		return () => ro.disconnect();
	});

	// ---------------------------------------------------------------- the on-screen keyboard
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
		// the page behind a full-screen thread does not scroll
		document.documentElement.classList.add('chat-full');
		return () => {
			vv?.removeEventListener('resize', upd);
			vv?.removeEventListener('scroll', upd);
			window.removeEventListener('resize', upd);
			document.documentElement.classList.remove('chat-full');
		};
	});

	// ---------------------------------------------------------------- polling: only the visible thread
	let timer: ReturnType<typeof setTimeout> | null = null;
	let nextAt = 0;
	let step = 0;
	// svelte-ignore state_referenced_locally
	let lastArrival = messages.filter((m) => !isMine(m)).at(-1)?.at ?? 0;
	let polling = false;
	let alive = true;
	/** the newest id a load or a poll has returned: my own sends never move it, so nothing posted just before mine is skipped */
	// svelte-ignore state_referenced_locally
	let cursor = Math.max(0, ...messages.map((m) => m.id));
	function schedule(ms?: number) {
		if (timer) clearTimeout(timer);
		timer = null;
		if (!alive || locked || document.visibilityState !== 'visible') return;
		const wait = ms ?? steps[step];
		nextAt = Date.now() + wait;
		timer = setTimeout(poll, wait);
	}
	async function poll() {
		timer = null;
		if (!alive || locked || polling || document.visibilityState !== 'visible') return;
		polling = true;
		const after = cursor;
		const r = await getJSON<WireMessage[]>(`${CHAT_API.thread}?c=${encodeURIComponent(channel)}&after=${after}`);
		polling = false;
		if (!alive) return;
		if (r.ok && Array.isArray(r.data)) {
			cursor = Math.max(cursor, ...r.data.map((m) => m.id));
			const have = new Set(realIds(list));
			const fresh = r.data.filter((m) => m.id > after && !have.has(m.id));
			if (fresh.length) arrive(fresh);
		}
		step = Date.now() - lastArrival < 60_000 ? 0 : Math.min(step + 1, steps.length - 1);
		schedule();
	}
	function arrive(fresh: WireMessage[]) {
		const near = stick;
		// a poll can bring my message back before its own answer: it takes the place of the waiting bubble
		let next = list;
		for (const m of fresh) {
			if (!isMine(m)) continue;
			const twin = next.find((b) => b.tmp && b.pending && b.body.trim() === m.body.trim());
			if (twin) next = next.filter((b) => b !== twin);
		}
		list = mergeMessages(next, fresh);
		const theirs = fresh.filter((m) => !isMine(m));
		if (theirs.length) {
			lastArrival = Date.now();
			step = 0;
		}
		if (near) toBottom().then(markRead);
		else newCount += theirs.length || fresh.length;
	}
	function typing() {
		// reset to 3 s when you type
		if (step !== 0 || nextAt - Date.now() > steps[0]) {
			step = 0;
			if (!polling) schedule();
		}
	}
	$effect(() => {
		alive = true;
		const onVis = () => {
			if (document.visibilityState === 'visible') {
				// one immediate poll on coming back
				poll();
				markRead();
			} else if (timer) {
				clearTimeout(timer);
				timer = null;
			}
		};
		step = Date.now() - lastArrival < 60_000 ? 0 : 1;
		schedule();
		document.addEventListener('visibilitychange', onVis);
		return () => {
			alive = false;
			if (timer) clearTimeout(timer);
			timer = null;
			document.removeEventListener('visibilitychange', onVis);
		};
	});

	// ---------------------------------------------------------------- older pages
	async function older() {
		if (loadingOlder || !hasMore || locked) return;
		const ids = realIds(list);
		if (!ids.length) return;
		const first = Math.min(...ids);
		loadingOlder = true;
		const r = await getJSON<WireMessage[]>(`${CHAT_API.thread}?c=${encodeURIComponent(channel)}&before=${first}&limit=${CHAT_LIMITS.page}`);
		loadingOlder = false;
		if (!r.ok || !Array.isArray(r.data)) return;
		const rows = r.data.filter((m) => m.id < first);
		if (r.data.length < CHAT_LIMITS.page || !rows.length) hasMore = false;
		if (!rows.length || !box) return;
		const h0 = box.scrollHeight;
		const t0 = box.scrollTop;
		list = mergeMessages(list, rows);
		await tick();
		// keep what you were reading where it was
		box.scrollTop = box.scrollHeight - h0 + t0;
	}

	// ---------------------------------------------------------------- read marks (debounced 1 s)
	// svelte-ignore state_referenced_locally
	let readSent = lastRead ?? 0;
	let readTimer: ReturnType<typeof setTimeout> | null = null;
	function markRead() {
		if (locked || isBlocked || document.visibilityState !== 'visible' || dist() > 40) return;
		const newest = Math.max(0, ...realIds(list));
		if (!newest || newest <= readSent) return;
		if (readTimer) clearTimeout(readTimer);
		readTimer = setTimeout(async () => {
			readTimer = null;
			if (!alive || document.visibilityState !== 'visible' || dist() > 40) return;
			const id = Math.max(0, ...realIds(list));
			if (id <= readSent) return;
			const r = await postJSON<{ ok: true }>(CHAT_API.read, { c: channel, id });
			if (!r.ok) return;
			readSent = id;
			// the nav badge clears as soon as you have seen it
			const u = await getJSON<UnreadCounts>(CHAT_API.unread);
			if (u.ok) shareUnread(u.data);
		}, 1000);
	}
	$effect(() => () => {
		if (readTimer) clearTimeout(readTimer);
	});

	// ---------------------------------------------------------------- sending
	let seq = 0;
	async function send(body: string, retryOf?: Bubble) {
		refusal = null;
		refusalMsg = '';
		// a failed copy of the same text goes: this send replaces it
		list = list.filter((m) => m !== retryOf && !(m.failed && m.body === body));
		const tmp = ++seq;
		const b: Bubble = { id: -tmp, tmp, channel, userId: me.id, handle: me.handle, body, at: Date.now(), kind: 'text', meta: null, look: null, pending: true, failed: null };
		list = [...list, b];
		if (text.trim() === body.trim()) text = '';
		toBottom(true);
		const r = await postJSON<{ message: WireMessage }>(CHAT_API.say, { c: channel, body });
		if (r.ok && r.data?.message) {
			const msg = r.data.message;
			list = mergeMessages(
				list.filter((m) => m.tmp !== tmp),
				[msg]
			);
			// a reply accepts a request; activity polls fast again
			if (reqState !== 'ok') reqState = 'ok';
			lastArrival = Date.now();
			step = 0;
			if (!polling) schedule();
			readSent = Math.max(readSent, msg.id);
			return;
		}
		const refused = r.ok ? null : r.error;
		const err: ChatError = refused ?? { error: 'No network. Tap Retry on your message.', code: 'slow' };
		list = list.map((m) => (m.tmp === tmp ? { ...m, pending: false, failed: err } : m));
		refusal = refused;
		refusalMsg = refused ? refusalText(refused, { handle: otherHandle, unlock }) : err.error;
		// the typed text is never lost
		if (!text.trim()) text = body;
	}

	// ---------------------------------------------------------------- the ⋮ menu
	let menu = $state(false);
	let reporting = $state(false);
	let menuNote = $state('');
	let menuBtn = $state<HTMLButtonElement | null>(null);
	let menuEl = $state<HTMLDivElement | null>(null);
	async function openMenu() {
		menu = !menu;
		reporting = false;
		menuNote = '';
		if (menu) {
			tick().then(() => menuEl?.querySelector<HTMLElement>('[role=menuitem]')?.focus());
			if (isMuted === null) {
				const r = await getJSON<InboxData>(CHAT_API.inbox);
				if (r.ok && r.data) {
					const row = [...(r.data.chats ?? []), ...(r.data.rooms ?? []), ...(r.data.requests ?? [])].find((x) => x.channel === channel);
					isMuted = row?.muted ?? false;
				}
			}
		}
	}
	function closeMenu() {
		menu = false;
		reporting = false;
		menuBtn?.focus();
	}
	$effect(() => {
		if (!menu) return;
		const away = (e: PointerEvent) => {
			if (!menuEl?.contains(e.target as Node) && !menuBtn?.contains(e.target as Node)) {
				menu = false;
				reporting = false;
			}
		};
		const esc = (e: KeyboardEvent) => {
			if (e.key === 'Escape') closeMenu();
		};
		document.addEventListener('pointerdown', away);
		document.addEventListener('keydown', esc);
		return () => {
			document.removeEventListener('pointerdown', away);
			document.removeEventListener('keydown', esc);
		};
	});
	async function toggleMute() {
		const on = !isMuted;
		const r = await postJSON<{ ok: true }>(CHAT_API.mute, { c: channel, on });
		if (r.ok) {
			isMuted = on;
			menuNote = on ? '🔕 Muted. No badge, no push.' : '🔔 Unmuted.';
		} else menuNote = refusalText(r.error);
	}
	async function setBlock(on: boolean) {
		if (!otherHandle) return;
		const r = await postJSON<{ ok: true }>(CHAT_API.block, { handle: otherHandle, on });
		if (r.ok) {
			isBlocked = on;
			menu = false;
			refusal = null;
			refusalMsg = '';
		} else menuNote = refusalText(r.error, { handle: otherHandle });
	}

	// ---------------------------------------------------------------- a request (they wrote first)
	let reqBusy = $state(false);
	let reqNote = $state('');
	async function answer(how: 'accept' | 'delete' | 'block') {
		if (reqBusy) return;
		reqBusy = true;
		const r = how === 'block' ? await postJSON<{ ok: true }>(CHAT_API.block, { handle: otherHandle, on: true }) : await postJSON<{ ok: true }>(CHAT_API.accept, { c: channel, accept: how === 'accept' });
		reqBusy = false;
		if (!r.ok) {
			reqNote = refusalText(r.error, { handle: otherHandle });
			return;
		}
		if (how === 'accept') reqState = 'ok';
		else goto('/play/chat');
	}
</script>

<div class="thread" bind:this={root} data-thread={channel} data-kind={kind}>
	<header class="th">
		<a class="tback" href="/play/chat" aria-label="Back to chats">‹</a>
		{#if kind === 'dm' && other}
			<button type="button" class="who" onclick={(e) => openProfile(other!.handle, e)} aria-label="@{other.handle}, view profile">
				<Portrait look={other.look} size={40} handle={other.handle} />
				<span class="names"><span class="nm">@{other.handle}</span>{#if sub}<span class="st">{sub}</span>{/if}</span>
			</button>
		{:else}
			<div class="who static">
				<span class="em" aria-hidden="true">{emoji || '💬'}</span>
				<span class="names"><span class="nm">{title}</span>{#if sub}<span class="st">{sub}</span>{/if}</span>
			</div>
		{/if}
		<h1 class="sr-only">{kind === 'dm' ? `Chat with @${otherHandle}` : `Chat · ${title}`}</h1>
		<div class="mwrap">
			<button type="button" class="dots" bind:this={menuBtn} onclick={openMenu} aria-haspopup="menu" aria-expanded={menu} aria-label="More">⋮</button>
			{#if menu}
				<div class="menu" role="menu" tabindex="-1" bind:this={menuEl} aria-label="Thread options">
					{#if reporting && otherHandle}
						<div class="mpad"><ReportPicker handle={otherHandle} ondone={(sent) => { if (!sent) reporting = false; }} /></div>
					{:else}
						{#if kind === 'dm' && otherHandle}
							<button type="button" role="menuitem" onclick={() => { menu = false; openProfile(otherHandle); }}>👤 View profile</button>
						{/if}
						<button type="button" role="menuitem" onclick={toggleMute} disabled={isMuted === null}>{isMuted ? '🔔 Unmute' : '🔕 Mute'}</button>
						{#if kind === 'dm' && otherHandle}
							<button type="button" role="menuitem" class="danger" onclick={() => setBlock(!isBlocked)}>{isBlocked ? '✅ Unblock' : '🚫 Block'}</button>
							<button type="button" role="menuitem" class="danger" onclick={() => (reporting = true)}>⚑ Report</button>
						{/if}
						{#if menuNote}<p class="mnote small" role="status">{menuNote}</p>{/if}
					{/if}
				</div>
			{/if}
		</div>
	</header>

	{#if top}<div class="topbar">{@render top()}</div>{/if}

	<div class="listwrap">
	<div class="msgs-box" bind:this={box} onscroll={onScroll} role="log" aria-label={kind === 'dm' ? `Messages with @${otherHandle}` : `Messages in ${title}`} data-msgs>
		{#if locked}
			<div class="peekwrap"><PeekCard {channel} {peek} /></div>
		{:else}
			{#if hasMore}
				<div class="olderrow"><button type="button" class="btn sm ghost" onclick={older} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Load older messages'}</button></div>
			{/if}
			{#each list as m, i (m.tmp ? `t${m.tmp}` : m.id)}
				{@const g = groupFlags(list, i)}
				{#if g.newDay}<div class="daysep" data-day><span>{dayLabel(m.at)}</span></div>{/if}
				{#if firstUnread != null && m.id === firstUnread}<div class="unreadline" data-unread-line><span>Unread messages</span></div>{/if}
				<MessageBubble {m} mine={isMine(m)} first={g.first || m.id === firstUnread} last={g.last} showWho={kind !== 'dm'} {inSquad} onretry={(b) => send(b.body, b)} />
			{:else}
				<p class="empty">{empty || (kind === 'dm' ? 'Say hello. Or "send me money", like everyone else.' : 'Quiet. Say something. Ask who else is on the UK study route.')}</p>
			{/each}
		{/if}
	</div>

	{#if newCount > 0}
		<button type="button" class="pill" onclick={() => toBottom(true)} data-new-pill>↓ {newCount} new message{newCount === 1 ? '' : 's'}</button>
	{/if}
	</div>

	{#if kind === 'dm' && reqState === 'request' && !isBlocked}
		<div class="reqbar" role="region" aria-label="Message request">
			<p class="small"><b>@{otherHandle}</b> is not in your chats yet. Reply or accept to let them in.</p>
			<div class="racts">
				<button type="button" class="btn primary" disabled={reqBusy} onclick={() => answer('accept')}>Accept</button>
				<button type="button" class="btn" disabled={reqBusy} onclick={() => answer('delete')}>Delete</button>
				<button type="button" class="btn ghost bad" disabled={reqBusy} onclick={() => answer('block')}>Block</button>
			</div>
			{#if reqNote}<p class="small bad" role="alert">{reqNote}</p>{/if}
		</div>
	{/if}

	{#if isBlocked}
		<div class="blockedbar">
			<p class="small">You blocked @{otherHandle}. They can't message you and you can't message them.</p>
			<button type="button" class="btn" onclick={() => setBlock(false)}>Unblock</button>
		</div>
	{:else}
		<Composer {channel} {label} bind:value={text} {refusal} refusalText={refusalMsg} onsend={(b) => send(b)} ontyping={typing} ondismiss={() => { refusal = null; refusalMsg = ''; }} />
	{/if}
</div>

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
	/* the app has no dark theme yet; these are ready for one */
	:global(:root[data-theme='dark']) .thread { --bubble-mine: #144d37; --bubble-theirs: #1f2c34; --bubble-fg: #e9edef; --bubble-muted: #8696a0; --chat-bg: #0b141a; --chat-bar: #1f2c34; }
	.th { flex: none; height: calc(56px + env(safe-area-inset-top)); padding: env(safe-area-inset-top) 4px 0 0; display: flex; align-items: center; gap: 2px; background: var(--card); border-bottom: 1px solid var(--line); position: relative; z-index: 2; }
	.tback { flex: none; width: 44px; height: 44px; display: grid; place-items: center; font-size: 2rem; line-height: 1; text-decoration: none; color: #128c4b; border-radius: 50%; }
	.who { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 4px; background: none; border: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; border-radius: 10px; }
	.who.static { cursor: default; }
	.em { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--bg-2); font-size: 1.3rem; flex: none; }
	.names { display: grid; min-width: 0; }
	.nm { font-weight: 700; font-size: 1.02rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.st { font-size: 0.78rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.mwrap { position: relative; flex: none; }
	.dots { width: 44px; height: 44px; border-radius: 50%; border: 0; background: none; font-size: 1.4rem; font-weight: 800; cursor: pointer; color: var(--fg); }
	.menu { position: absolute; right: 4px; top: 48px; min-width: 220px; max-width: calc(100vw - 16px); background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 12px 30px rgba(16, 24, 40, 0.22); display: grid; padding: 6px; z-index: 5; }
	.menu [role='menuitem'] { min-height: 44px; text-align: left; background: none; border: 0; border-radius: 8px; font: inherit; font-weight: 600; padding: 0 12px; cursor: pointer; color: inherit; }
	.menu [role='menuitem']:hover, .menu [role='menuitem']:focus-visible { background: var(--bg-2); }
	.menu .danger { color: var(--bad); }
	.mpad { padding: 6px; width: min(300px, calc(100vw - 32px)); }
	.mnote { padding: 6px 12px; }
	.topbar { flex: none; padding: 8px 8px 0; }
	.msgs-box { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 8px 10px 12px; display: flex; flex-direction: column; -webkit-overflow-scrolling: touch; }
	.msgs-box > :global(:first-child) { margin-top: auto; }
	.olderrow { display: grid; place-items: center; padding: 4px 0 8px; }
	.olderrow .btn { min-height: 44px; }
	.daysep, .unreadline { display: grid; place-items: center; margin: 12px 0 4px; }
	.daysep span { background: var(--card); color: var(--muted); font-size: 0.75rem; font-weight: 600; padding: 4px 12px; border-radius: 8px; box-shadow: 0 1px 0.5px rgba(11, 20, 26, 0.13); }
	.unreadline { background: color-mix(in srgb, var(--card) 70%, transparent); margin-inline: -10px; padding: 4px 0; }
	.unreadline span { font-size: 0.78rem; font-weight: 700; color: #128c4b; }
	.empty { margin: auto; text-align: center; max-width: 300px; font-size: 0.85rem; color: var(--muted); background: color-mix(in srgb, var(--card) 85%, transparent); padding: 8px 12px; border-radius: 10px; }
	.peekwrap { margin: auto 0; padding: 8px 0; }
	.listwrap { flex: 1; min-height: 0; position: relative; display: flex; flex-direction: column; }
	.pill { position: absolute; left: 50%; transform: translateX(-50%); bottom: 12px; z-index: 3; min-height: 44px; padding: 0 16px; border-radius: 999px; border: 0; background: var(--card); color: #128c4b; font: inherit; font-weight: 700; box-shadow: 0 4px 14px rgba(16, 24, 40, 0.25); cursor: pointer; }
	.reqbar, .blockedbar { flex: none; background: var(--card); border-top: 1px solid var(--line); padding: 10px 12px; display: grid; gap: 8px; }
	.blockedbar { padding-bottom: calc(10px + env(safe-area-inset-bottom)); }
	.racts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
	@media (min-width: 900px) {
		.th, .topbar, .listwrap, .reqbar, .blockedbar, .thread > :global([data-composer]) { width: 100%; max-width: 760px; margin-inline: auto; }
	}
</style>
