<script lang="ts">
	/**
	 * The place-chat composer (PLACE-CHAT-SPEC §3.2, §4.2, §10): a text field "Message people here" (240 characters) and,
	 * in the Send button's place while the field is empty, 🎙️.
	 *
	 * 🎙️ (§4.2.1, §4.2.2): the press resumes the page's AudioContext and asks for the mic at once; "Starting mic…" until
	 * the stream arrives. Within 2 s with the finger down: hold to record (the timer starts now). Already lifted after a
	 * press under 350 ms: a tap, hands-free. Otherwise nothing is recorded ("Mic is on. Hold 🎙️ to record."). While
	 * holding: slide left past 30 % of the width (≤ 120 px) cancels, slide up 72 px locks; release after 1 s sends, under
	 * 350 ms after the press switches to hands-free, otherwise "Too short". A click with no pointerdown before it (screen
	 * readers, Enter, Space, switch devices) starts hands-free at once. 60 s or 500,000 bytes stops into the preview, never
	 * sends by itself. A hidden page or a cancelled pointer stops at once (1 s or more: the preview with "Recording stopped
	 * when you left Japa…"); the mic ending keeps a preview too. Back while recording cancels it; the thread stays open.
	 *
	 * The thread (U) owns sending (`onvoice(take)` → upload.ts `send`), the shut / away / age / read-only swaps and the
	 * turn-on sheet (`onturnon`).
	 */
	import VerifyButton from '#lib/components/VerifyButton.svelte';
	import { beforeNavigate } from '$app/navigation';
	import { buzz } from '#lib/components/ui.ts';
	import { PLACE_CHAT, PLACE_TEXT, type PlaceMe, type PlaceRefusalCode, type PlaceRoom } from '#lib/sim/placeChat.ts';
	import { micFailure, onArrival, onRelease, openMic, slide, cancelDistance, stopStream, type MicFailure } from '#lib/client/voice/mic.ts';
	import type { Prepared, Recorder } from '#lib/client/voice/recorder.ts';
	import { createPlayer, pauseAll } from '#lib/client/voice/player.ts';
	import { audioRunning, micPolicyBlocked, openVoiceSheet, recordBlock, recordingChanged, reducedMotion, resumeAudio, testLog, VN_CANCEL } from '#lib/client/voice/support.ts';
	import type { VoiceTake } from '#lib/client/voice/upload.ts';
	import type RecordBarT from './RecordBar.svelte';
	import type PreviewT from './Preview.svelte';
	import MicHelp from './MicHelp.svelte';

	let {
		room,
		me,
		value = $bindable(''),
		refusal = null,
		onsend,
		onvoice,
		onturnon,
		ondismiss,
		onrecording
	}: {
		room: PlaceRoom;
		me: PlaceMe;
		value?: string;
		/** a refusal of the thread's (text): shown inline above the bar */
		refusal?: { code: PlaceRefusalCode; error: string } | null;
		/** the text to send (trimmed, ≤ 240) */
		onsend: (body: string) => void;
		/** a finished recording to send (U draws the pending bubble and calls upload.ts `send`) */
		onvoice: (take: VoiceTake) => void;
		/** 🎙️ while voice notes are off: the thread opens the turn-on sheet */
		onturnon?: () => void;
		ondismiss?: () => void;
		/** true while the mic is open: the thread pauses playback and keeps the list still */
		onrecording?: (on: boolean) => void;
	} = $props();

	type St = 'idle' | 'starting' | 'hold' | 'locked' | 'finishing' | 'preview';
	let st = $state<St>('idle');
	let block = $state<'unknown' | 'insecure' | 'noRecorder' | null>('unknown');
	let ms = $state(0);
	let level = $state(0);
	let levels = $state<number[]>([]);
	let running = $state(false);
	let slideX = $state(0);
	let lift = $state(0);
	let note = $state('');
	let help = $state<MicFailure | 'noRecorder' | 'broken' | null>(null);
	let vref = $state<{ code: PlaceRefusalCode; error: string } | null>(null);
	let take = $state<VoiceTake | null>(null);
	let previewMsg = $state('');
	let caption = $state('');
	let live = $state('');
	let reduced = $state(false);
	let coarse = $state(false);
	let root = $state<HTMLDivElement | null>(null);
	let ta = $state<HTMLTextAreaElement | null>(null);
	let btn = $state<HTMLButtonElement | null>(null);

	// not reactive: the press itself
	let rec: Recorder | null = null;
	let gen = 0;
	let pressing = false;
	let pointerId = -1;
	let pressAt = 0;
	let releaseAt: number | null = null;
	let startX = 0;
	let startY = 0;
	let slid: 'lock' | null = null;
	let downSeen = false;
	let lastUpAt = 0;
	/** the click a touch tap fires after its pointerup lands on whatever now sits under the finger: after a quick tap
	 * turns into hands-free that is the locked bar's ➤ (in the mic's place). Locked-bar presses before this are ignored. */
	let ghostUntil = 0;
	let warned = false;
	let raf = 0;
	let lastLevelAt = 0;

	const preview = createPlayer();

	// §11: the recorder (MediaRecorder, the decode, the WebM patch) and the recording bar and preview are not in the
	// thread's first load. They load on the first 🎙️ press, in parallel with the mic, or a moment after the composer
	// appears with 🎙️ on screen (whichever comes first). The press never waits for them before asking for the mic.
	type RecMod = typeof import('#lib/client/voice/recorder.ts');
	let recMod: RecMod | null = null;
	let recP: Promise<RecMod> | null = null;
	let RecordBar = $state<typeof RecordBarT | null>(null);
	let Preview = $state<typeof PreviewT | null>(null);
	function loadRec(): Promise<RecMod> {
		recP ??= import('#lib/client/voice/recorder.ts').then((m) => (recMod = m));
		if (!RecordBar) void import('./RecordBar.svelte').then((m) => (RecordBar = m.default));
		if (!Preview) void import('./Preview.svelte').then((m) => (Preview = m.default));
		return recP;
	}
	const recordMore = () => recMod?.RECORD_MORE ?? false;

	$effect(() => {
		block = recordBlock();
		reduced = reducedMotion();
		const pre = block === null ? setTimeout(() => void loadRec().catch(() => (recP = null)), 1500) : null;
		const mq = window.matchMedia('(pointer: coarse)');
		coarse = mq.matches;
		const on = () => (coarse = mq.matches);
		mq.addEventListener('change', on);
		return () => {
			if (pre) clearTimeout(pre);
			mq.removeEventListener('change', on);
		};
	});

	/** the codes for which 🎙️ stays and a tap explains (§4.2.1); voiceOff opens the sheet */
	const TAP_CODES: PlaceRefusalCode[] = ['verify', 'voiceOff', 'tooNew', 'banned', 'age'];
	const REASON: Partial<Record<PlaceRefusalCode, string>> = {
		verify: PLACE_TEXT['verify.voice'],
		tooNew: PLACE_TEXT.tooNew,
		// the ban's date is only known to the server; its refusal at /start names it
		banned: "You can't send voice notes for now. Typing still works.",
		age: PLACE_TEXT.age
	};
	const tapCode = $derived<PlaceRefusalCode | null>(me.voice === 'off' ? 'voiceOff' : me.send && TAP_CODES.includes(me.send) ? me.send : null);
	const voiceRoom = $derived(room.voice === 'on' && room.open && me.send !== 'paused' && me.send !== 'full' && me.send !== 'shut');
	const recording = $derived(st === 'starting' || st === 'hold' || st === 'locked');
	const micMode = $derived(block === null && voiceRoom && !value.trim());
	const left = $derived(PLACE_CHAT.textMax - value.length);
	const shown = $derived(refusal ?? vref);

	/** the mic is closed again, however the recording ended */
	function ended() {
		onrecording?.(false);
		recordingChanged(false);
	}

	function say(t: string) {
		live = '';
		queueMicrotask(() => (live = t));
	}
	function setSt(s: St) {
		st = s;
		testLog(`state:${s}`);
	}

	// ---------------------------------------------------------------------------------------------- text
	$effect(() => {
		void value;
		const el = ta;
		if (!el) return;
		el.style.height = 'auto';
		const cs = getComputedStyle(el);
		const line = parseFloat(cs.lineHeight) || 21.6;
		const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
		const max = line * 5 + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + border;
		const want = el.scrollHeight + border;
		el.style.height = `${Math.min(max, Math.max(44, want))}px`;
		el.style.overflowY = want > max ? 'auto' : 'hidden';
	});
	function submit(e?: Event) {
		e?.preventDefault();
		const body = value.trim().slice(0, PLACE_CHAT.textMax);
		if (!body) {
			ta?.focus();
			return;
		}
		onsend(body);
		value = '';
		ta?.focus({ preventScroll: true });
	}
	function keydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !coarse) submit(e);
	}

	// ---------------------------------------------------------------------------------------------- the loop
	function loop() {
		cancelAnimationFrame(raf);
		const step = () => {
			if (!rec || (st !== 'hold' && st !== 'locked')) return;
			ms = rec.elapsed();
			running = audioRunning();
			const now = performance.now();
			if (now - lastLevelAt > (reduced ? 250 : 80)) {
				lastLevelAt = now;
				level = rec.level();
				levels = [...levels.slice(-63), level];
			}
			if (ms >= 50_000 && !warned) {
				warned = true;
				say('10 seconds left');
			}
			raf = requestAnimationFrame(step);
		};
		raf = requestAnimationFrame(step);
	}

	// ---------------------------------------------------------------------------------------------- start and stop
	function startMic(fromClick: boolean) {
		setSt('starting');
		say('Starting mic');
		pauseAll();
		const g = ++gen;
		const mod = loadRec();
		openMic().then(
			(s) => arrived(g, s, fromClick, mod),
			(e: unknown) => {
				if (g !== gen) return;
				setSt('idle');
				ended();
				help = micFailure(e);
				testLog(`mic:fail:${help}`);
			}
		);
	}

	function arrived(g: number, stream: MediaStream, fromClick: boolean, mod: Promise<RecMod>) {
		if (g !== gen || st !== 'starting') {
			stopStream(stream);
			return;
		}
		const now = performance.now();
		if (!recMod) {
			// the recorder is still loading (a slow network): decide when it is here, with the stream's own arrival time
			mod.then(
				() => decide(g, stream, fromClick, now),
				() => {
					recP = null;
					stopStream(stream);
					if (g !== gen) return;
					setSt('idle');
					ended();
					help = 'broken';
				}
			);
			return;
		}
		decide(g, stream, fromClick, now);
	}

	function decide(g: number, stream: MediaStream, fromClick: boolean, now: number) {
		if (g !== gen || st !== 'starting') {
			stopStream(stream);
			return;
		}
		const a = fromClick ? 'handsfree' : slid === 'lock' ? (now - pressAt <= PLACE_CHAT.micWaitMs ? 'handsfree' : 'discard') : onArrival(pressAt, releaseAt, now);
		testLog(`arrival:${a}:${Math.round(now - pressAt)}`);
		if (a === 'discard') {
			stopStream(stream);
			setSt('idle');
			ended();
			note = 'Mic is on. Hold 🎙️ to record.';
			say(note);
			return;
		}
		begin(stream, a === 'hold' ? 'hold' : 'locked');
		if (a === 'hold' && !reduced) buzz(15);
	}

	function begin(stream: MediaStream, mode: 'hold' | 'locked') {
		const r = new recMod!.Recorder(stream, {
			onlimit: (why) => {
				const msg = why === 'time' ? '60 seconds is the limit.' : 'Size limit reached.';
				say(why === 'time' ? 'Recording stopped at 60 seconds' : 'Size limit reached');
				void finish('preview', msg);
			},
			onmicstop: () => interrupt('mic')
		});
		try {
			r.start();
		} catch {
			stopStream(stream);
			setSt('idle');
			ended();
			help = 'broken';
			return;
		}
		rec = r;
		warned = false;
		ms = 0;
		levels = [];
		setSt(mode);
		say('Recording');
		onrecording?.(true);
		recordingChanged(true);
		loop();
	}

	function toLocked() {
		if (st !== 'hold') return;
		setSt('locked');
		slideX = 0;
		lift = 0;
	}

	function drop() {
		cancelAnimationFrame(raf);
		rec?.discard();
		rec = null;
		setSt('idle');
		ended();
	}

	function cancel(msg = 'Cancelled') {
		if (st === 'starting') {
			gen++;
			setSt('idle');
			ended();
		} else if (rec) drop();
		else return;
		note = msg;
		say(msg);
		if (!reduced) buzz(10);
	}

	function tooShort() {
		drop();
		note = 'Too short. Hold to record, or tap 🎙️ for hands-free.';
		say(note);
	}

	function failText(why: Exclude<Prepared, { ok: true }>['why']) {
		if (why === 'silent') return PLACE_TEXT['badAudio.silent'];
		if (why === 'size') return 'Size limit reached.';
		if (why === 'format') return "This browser can't record voice notes. You can still listen and type.";
		return PLACE_TEXT.badAudio;
	}

	async function finish(kind: 'send' | 'preview', msg = '') {
		const r = rec;
		if (!r) return;
		rec = null;
		cancelAnimationFrame(raf);
		const recorded = r.elapsed();
		setSt('finishing');
		const t = await r.stop();
		ended();
		if (recorded < PLACE_CHAT.voiceMinMs && kind === 'send') {
			setSt('idle');
			note = 'Too short. Hold to record, or tap 🎙️ for hands-free.';
			say(note);
			return;
		}
		const p = await (await loadRec()).prepareTake(t);
		testLog(`take:${p.ok ? `ok:${p.take.format}:${p.take.durationMs}:${p.take.bytes}:${p.peaksFrom}:${p.patched}` : `fail:${p.why}`}`);
		if (!p.ok) {
			setSt('idle');
			note = failText(p.why);
			say(note);
			return;
		}
		if (kind === 'send') {
			setSt('idle');
			onvoice(p.take);
			say('Sending voice note');
			return;
		}
		take = p.take;
		caption = '';
		previewMsg = msg;
		setSt('preview');
	}

	function interrupt(why: 'left' | 'mic') {
		if (st === 'starting') {
			gen++;
			setSt('idle');
			ended();
			return;
		}
		if (!rec || (st !== 'hold' && st !== 'locked')) return;
		const msg = why === 'left' ? 'Recording stopped when you left Japa. Send it or delete it?' : 'Your mic stopped. Send what you have, or delete it.';
		if (rec.elapsed() >= PLACE_CHAT.voiceMinMs) void finish('preview', msg);
		else {
			drop();
			if (why === 'mic') {
				help = 'broken';
			}
		}
	}

	// ---------------------------------------------------------------------------------------------- the button
	function tapReason(code: PlaceRefusalCode) {
		if (code === 'voiceOff') {
			if (onturnon) onturnon();
			else openVoiceSheet();
			return;
		}
		vref = { code, error: REASON[code] ?? PLACE_TEXT[code] ?? '' };
	}

	function micDown(e: PointerEvent) {
		if (e.button > 0) return;
		downSeen = true;
		if (st !== 'idle' || tapCode) return;
		if (micPolicyBlocked()) {
			help = 'policy';
			return;
		}
		e.preventDefault();
		try {
			btn?.setPointerCapture(e.pointerId);
		} catch {
			/* fine */
		}
		pointerId = e.pointerId;
		pressing = true;
		pressAt = performance.now();
		releaseAt = null;
		startX = e.clientX;
		startY = e.clientY;
		slid = null;
		slideX = 0;
		lift = 0;
		help = null;
		note = '';
		vref = null;
		resumeAudio();
		startMic(false);
	}

	function micMove(e: PointerEvent) {
		if (!pressing || e.pointerId !== pointerId || (st !== 'starting' && st !== 'hold')) return;
		const dx = e.clientX - startX;
		const dy = e.clientY - startY;
		slideX = Math.min(0, dx);
		lift = Math.max(0, -dy);
		const s = slide(dx, dy, root?.getBoundingClientRect().width ?? window.innerWidth);
		if (s === 'cancel') {
			pressing = false;
			cancel();
		} else if (s === 'lock') {
			if (st === 'hold') toLocked();
			else slid = 'lock';
		}
	}

	function micUp(e: PointerEvent) {
		lastUpAt = performance.now();
		if (!pressing || e.pointerId !== pointerId) return;
		if (e.pointerType !== 'mouse') ghostUntil = lastUpAt + 500; // a mouse's click goes to the common ancestor instead
		pressing = false;
		releaseAt = lastUpAt;
		slideX = 0;
		lift = 0;
		if (st === 'hold' && rec) {
			const r = onRelease(pressAt, releaseAt, rec.elapsed());
			testLog(`release:${r}:${Math.round(releaseAt - pressAt)}`);
			if (r === 'handsfree') toLocked();
			else if (r === 'tooShort') tooShort();
			else void finish('send');
		}
		// starting: the stream's arrival decides (a tap becomes hands-free)
	}

	function micCancel(e: PointerEvent) {
		lastUpAt = performance.now();
		if (!pressing || e.pointerId !== pointerId) return;
		pressing = false;
		testLog('pointercancel');
		interrupt('left');
	}

	function micClick(e: MouseEvent) {
		const fromPointer = downSeen && performance.now() - lastUpAt < 1000;
		downSeen = false;
		if (tapCode) {
			e.preventDefault();
			tapReason(tapCode);
			return;
		}
		if (fromPointer || st !== 'idle') return;
		// a click with no pointerdown before it: TalkBack's double-tap, Enter, Space, a switch device → hands-free (§4.2.1)
		if (micPolicyBlocked()) {
			help = 'policy';
			return;
		}
		resumeAudio();
		help = null;
		note = '';
		vref = null;
		testLog('click:handsfree');
		startMic(true);
	}

	// ---------------------------------------------------------------------------------------------- hands-free and preview
	const ghost = () => performance.now() < ghostUntil && (testLog('ghost-click'), true);
	function lockedDelete() {
		if (ghost()) return;
		cancel('Cancelled');
	}
	function lockedStop() {
		if (ghost() || !rec) return;
		if (rec.elapsed() < PLACE_CHAT.voiceMinMs) return tooShort();
		void finish('preview');
	}
	function lockedSend() {
		if (ghost() || !rec) return;
		if (rec.elapsed() < PLACE_CHAT.voiceMinMs) return tooShort();
		void finish('send');
	}
	function previewSend() {
		if (!take) return;
		const t: VoiceTake = { ...take, caption: caption.trim().slice(0, PLACE_CHAT.captionMax) };
		take = null;
		previewMsg = '';
		caption = '';
		preview.close();
		setSt('idle');
		onvoice(t);
		say('Sending voice note');
	}
	function previewDelete() {
		take = null;
		previewMsg = '';
		caption = '';
		preview.close();
		setSt('idle');
		note = 'Cancelled';
		say('Cancelled');
	}

	// ---------------------------------------------------------------------------------------------- interruptions
	$effect(() => {
		const vis = () => {
			if (document.visibilityState === 'hidden') interrupt('left');
		};
		const hide = () => interrupt('left');
		const esc = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && (st === 'starting' || st === 'hold' || st === 'locked')) {
				e.preventDefault();
				pressing = false;
				cancel();
			}
		};
		const stop = () => {
			if (st === 'starting' || st === 'hold' || st === 'locked') {
				pressing = false;
				cancel();
			}
		};
		document.addEventListener('visibilitychange', vis);
		window.addEventListener('pagehide', hide);
		window.addEventListener('keydown', esc);
		window.addEventListener(VN_CANCEL, stop);
		return () => {
			document.removeEventListener('visibilitychange', vis);
			window.removeEventListener('pagehide', hide);
			window.removeEventListener('keydown', esc);
			window.removeEventListener(VN_CANCEL, stop);
		};
	});
	// keyboard and screen-reader users keep their place: when the bar changes shape, focus moves to its main control
	// (hands-free → Stop, preview → ▶, back to idle → 🎙️), but only if focus was in the composer or was lost with the
	// control that just went away; a finger on a phone never gets a keyboard from this (no text field is focused)
	let lastSt: St = 'idle';
	$effect(() => {
		const now = st;
		if (now === lastSt) return;
		lastSt = now;
		const el = root;
		if (!el) return;
		const active = document.activeElement;
		if (active && active !== document.body && !el.contains(active)) return;
		const sel = now === 'locked' ? '[data-vn-stop]' : now === 'preview' ? '[data-vn-preview-play]' : now === 'idle' ? '[data-vn-mic]' : null;
		if (!sel) return;
		queueMicrotask(() => {
			const a2 = document.activeElement;
			if (a2 && a2 !== document.body && !el.contains(a2)) return;
			if (a2 && el.contains(a2) && a2.matches('textarea')) return;
			(el.querySelector(sel) as HTMLElement | null)?.focus({ preventScroll: true });
		});
	});
	// Back (or any navigation) while recording cancels the recording; the thread stays open (§4.2.2)
	beforeNavigate((nav) => {
		if (st !== 'starting' && st !== 'hold' && st !== 'locked') return;
		if (nav.type !== 'leave') nav.cancel();
		pressing = false;
		cancel();
	});
	// leaving the page component: the mic goes off and the take leaves memory
	$effect(() => () => {
		gen++;
		cancelAnimationFrame(raf);
		rec?.discard();
		rec = null;
		preview.destroy();
	});
	// a note line fades after a while; refusals stay until dismissed
	$effect(() => {
		if (!note) return;
		const t = setTimeout(() => (note = ''), 6000);
		return () => clearTimeout(t);
	});

	const micLabel = 'Record a voice note. Hold to record and release to send, or double-tap for hands-free.';
	const cancelAt = $derived(root ? cancelDistance(root.getBoundingClientRect().width) : 120);
</script>

<div class="pcomp" class:rec={recording} data-composer data-place-composer data-vn-state={st} bind:this={root}>
	{#if shown}
		<div class="refusal" role="alert" data-refusal={shown.code}>
			<span class="grow">{shown.error}</span>
			{#if shown.code === 'verify'}
				<VerifyButton />
			{/if}
			<button type="button" class="btn sm ghost x" onclick={() => { if (vref && !refusal) vref = null; else ondismiss?.(); }} aria-label="Dismiss">✕</button>
		</div>
	{/if}
	{#if help}<MicHelp kind={help} ontry={() => { help = null; }} ondismiss={() => (help = null)} />{/if}
	{#if note && !recording}<p class="note" data-vn-note>{note}</p>{/if}

	<div class="cbar">
		{#if st === 'preview' && take && Preview}
			<Preview blob={take.blob} format={take.format} durationMs={take.durationMs} peaks={take.peaks} message={previewMsg} bind:caption player={preview} more={recordMore()} onsend={previewSend} ondelete={previewDelete} />
		{:else if st === 'locked' && RecordBar}
			<RecordBar mode="locked" {ms} {level} {levels} {running} {reduced} stopLabel={recordMore() ? 'Pause' : 'Stop'} ondelete={lockedDelete} onstop={lockedStop} onsend={lockedSend} />
		{:else}
			{#if (st === 'starting' || st === 'hold') && RecordBar}
				<RecordBar mode={st} {ms} {slideX} {cancelAt} {reduced} />
			{:else if st === 'starting' || st === 'hold' || st === 'locked' || st === 'preview'}
				<span class="wait" role="status">{st === 'starting' ? 'Starting mic…' : 'One moment…'}</span>
			{:else}
				<textarea
					bind:this={ta}
					bind:value
					rows="1"
					maxlength={PLACE_CHAT.textMax}
					aria-label="Message people here"
					placeholder="Message people here"
					autocomplete="off"
					enterkeyhint={coarse ? 'enter' : 'send'}
					onkeydown={keydown}
					disabled={st === 'finishing'}
				></textarea>
			{/if}
			{#if micMode || st === 'starting' || st === 'hold' || st === 'finishing'}
				<div class="micwrap">
					{#if st === 'hold'}
						<div class="lock" class:still={reduced} style:transform="translateY({-Math.min(lift, 40)}px)" aria-hidden="true" data-vn-lock>
							<span>🔒</span><span class="chev">⌃</span>
						</div>
					{/if}
					<button
						type="button"
						class="mic"
						class:big={st === 'starting' || st === 'hold'}
						bind:this={btn}
						aria-label={micLabel}
						disabled={st === 'finishing'}
						onpointerdown={micDown}
						onpointermove={micMove}
						onpointerup={micUp}
						onpointercancel={micCancel}
						onclick={micClick}
						oncontextmenu={(e) => e.preventDefault()}
						data-vn-mic
					>
						<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3m5.3-3a5.3 5.3 0 0 1-10.6 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12z" /></svg>
					</button>
				</div>
			{:else}
				<button type="button" class="send" aria-label="Send" disabled={!value.trim()} onclick={submit} data-send>
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3.4 20.4 21 12 3.4 3.6l-.01 6.53L15 12 3.39 13.87z" /></svg>
				</button>
			{/if}
		{/if}
	</div>
	{#if left <= 30 && st === 'idle'}<p class="left tiny" class:bad={left <= 0} aria-live="polite">{left} left</p>{/if}
	<p class="sr-only" aria-live="polite" data-vn-live>{live}</p>
</div>

<style>
	.pcomp { padding: 6px 8px calc(8px + env(safe-area-inset-bottom)); background: var(--chat-bar, var(--bg-2)); border-top: 1px solid var(--line); display: grid; gap: 6px; position: relative; }
	.refusal { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 6px 10px; border-radius: 12px; background: color-mix(in srgb, var(--bad) 12%, var(--card)); color: var(--bad); border: 1px solid color-mix(in srgb, var(--bad) 40%, var(--line)); font-size: 0.85rem; font-weight: 600; }
	.refusal .grow { flex: 1 1 160px; min-width: 0; }
	.refusal .btn { min-height: 44px; flex: none; }
	.refusal .x { min-width: 44px; color: var(--bad); }
	.note { margin: 0; padding: 4px 10px; font-size: 0.85rem; font-weight: 600; color: var(--fg); }
	.cbar { display: flex; align-items: flex-end; gap: 8px; margin: 0; min-height: 44px; }
	textarea { flex: 1; min-width: 0; resize: none; border-radius: 22px; padding: 11px 16px; min-height: 44px; line-height: 1.35; font-size: 1rem; background: var(--card); overflow-y: hidden; display: block; }
	.wait { flex: 1; min-height: 44px; display: flex; align-items: center; padding: 0 12px; border-radius: 22px; background: var(--card); color: var(--muted); font-weight: 600; }
	.micwrap { position: relative; flex: none; width: 44px; height: 44px; }
	.mic, .send { flex: none; width: 44px; height: 44px; border-radius: 50%; border: 0; background: #128c4b; color: #fff; display: grid; place-items: center; cursor: pointer; padding: 0; }
	.mic { touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; transition: transform 0.12s ease-out; }
	/* 56 px under the finger, drawn larger without moving the layout (the press stays on this same element) */
	.mic.big { transform: scale(1.27); }
	.mic:disabled { opacity: 0.6; }
	.send:disabled { opacity: 0.55; cursor: default; }
	.mic:focus-visible, .send:focus-visible { outline: 3px solid #2f7de1; outline-offset: 2px; }
	.lock { position: absolute; left: 0; bottom: calc(100% + 18px); width: 44px; height: 88px; border-radius: 22px; background: var(--card); box-shadow: 0 4px 14px rgba(16, 24, 40, 0.2); display: grid; grid-template-rows: 1fr 1fr; place-items: center; font-size: 1.1rem; color: var(--muted); animation: rise 0.18s ease-out; pointer-events: none; }
	.lock.still { animation: none; }
	.chev { font-weight: 800; }
	.left { text-align: right; color: var(--muted); margin: 0 52px 0 0; }
	.left.bad { color: var(--bad); }
	@keyframes rise { from { transform: translateY(20px); opacity: 0; } }
	@media (prefers-reduced-motion: reduce) {
		.mic { transition: none; }
		.lock { animation: none; }
	}
</style>
