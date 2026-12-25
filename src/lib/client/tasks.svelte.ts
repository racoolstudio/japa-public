/**
 * The /play side of job tasks (docs/WORK-SPEC.md §4, §6.5, §7, §8.1): when a chip shows, the four calls (open, answer,
 * pass, prefs), the routine hook calls, and the shift card's one live-region queue. It is presentation only: the server
 * deals the task, checks the answer and pays; this file holds the view the server sent and nothing more (no grade, no
 * limit, no roll). Every wait is the player's: an offer waits until 45 s before the end, an open task until 5 s before it.
 *
 * Mounted through `WorkOverlay.svelte` (the card, the chip and the panel in one) by VenueStage (R1), RoomEditor (the
 * creator), and the /play map in the drive view (D's follow mode).
 *
 * Device settings (§7.7, O3): "Narrate shift" and "Work clothes on shift" live in localStorage (every access in
 * try/catch); "Tasks on shift" is the server's `tasksOn` (`prefs`). The gentle break line (§5.8.12) uses sessionStorage.
 */
import { deserialize } from '$app/forms';
import { goto, invalidateAll } from '$app/navigation';
import { FAMILY_TIP, liveOffer, tipWord, capLine, shiftBase, type TaskFamily, type TaskKind, type TaskReply, type TaskResult, type TaskView } from '#lib/game/tasks.ts';
import type { City, Currency, PlayerState } from '#lib/game/types.ts';
import type { RoutineHook } from '#lib/sim/contract.ts';
import { fmtMoney } from '#lib/game/money.ts';
import { toast } from '#lib/components/ui.ts';

import { devicePrefs, loadDevicePrefs } from './devicePrefs.svelte.ts';
import { cap1, clearOpenOnArrive, openOnArriveAt, shiftWords } from './shiftWords.ts';
import { stars } from './sound.svelte.ts';

// ================================================================ device settings and the first-load words
// (devicePrefs.svelte.ts and shiftWords.ts are on /play's first load; this file is loaded with the shift view)

export { devicePrefs, loadDevicePrefs, setNarrate, setWorkClothes, workClothesOn } from './devicePrefs.svelte.ts';
export { cap1, creditNow, soonerText, quitLine, shiftWords, FOLLOW_EVENT, requestFollow, requestOpenOnArrive } from './shiftWords.ts';

// ================================================================ words

const TZ: Record<City, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
/** "15:52" on the city's own clock (§7.2: never Lagos time in Toronto) */
export const cityClock = (city: City, t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ[city] ?? 'Africa/Lagos' });
/** "7 min left", "45 s left" in the last minute */
export const leftText = (ms: number) => (ms >= 3_600_000 ? `${Math.floor(ms / 3_600_000)} h ${Math.ceil((ms % 3_600_000) / 60_000)} min` : ms >= 60_000 ? `${Math.ceil(ms / 60_000)} min` : `${Math.max(0, Math.ceil(ms / 1000))} s`);
/** dash → dashes, tip → tips, allowance → allowances; profit and spray stay as they are */
export const plural = (w: string) => (/(profit|spray)$/i.test(w) ? w : /(s|sh|ch|x)$/i.test(w) ? `${w}es` : `${w}s`);
/** money for a screen reader: "4,635 naira" (the ₦ sign is not read everywhere); £, C$ and $ read fine */
export const srMoney = (minor: number, cur: Currency) => (cur === 'NGN' ? `${Math.round(minor / 100).toLocaleString('en-NG')} naira` : fmtMoney(minor, cur));
/** the stars as shapes: ★★☆ (the text "2 of 3 stars" always goes with them) */
export const starShapes = (s: number) => '★'.repeat(Math.max(0, Math.min(3, s))) + '☆'.repeat(3 - Math.max(0, Math.min(3, s)));

// ================================================================ the one live region (§8.1)

export type SayKind = 'task' | 'action' | 'event' | 'beat' | 'close' | 'status';
const PRIO: Record<SayKind, number> = { task: 0, status: 0, action: 1, event: 2, beat: 3, close: 3 };

/**
 * One polite queue for the card's live region: task lines (chip, result, retry, the close of a task) first, then the
 * stage's action results, world events, beats. Beat lines only when the beat changes, at most once every 30 s (the close
 * beat always), never while the panel is open; Narrate off silences beats and events, never task lines. Lines go out
 * 1.6 s apart so a screen reader finishes each; a newer `status` line (a running total) replaces one still waiting.
 */
export class Speaker {
	text = $state('');
	#q: { t: string; p: number; k: SayKind }[] = [];
	#timer: ReturnType<typeof setTimeout> | null = null;
	#lastBeatAt = 0;
	#lastBeat = '';
	#panelOpen = () => false;
	constructor(panelOpen?: () => boolean) {
		if (panelOpen) this.#panelOpen = panelOpen;
	}
	say(t: string, k: SayKind = 'task', id = '') {
		const text = (t ?? '').replace(/\s+/g, ' ').trim();
		if (!text) return;
		if (k === 'beat' || k === 'event' || k === 'close') {
			loadDevicePrefs();
			if (!devicePrefs.narrate) return;
			if (k === 'beat') {
				if (this.#panelOpen()) return;
				const key = id || text;
				if (key === this.#lastBeat || Date.now() - this.#lastBeatAt < 30_000) return;
				this.#lastBeat = key;
				this.#lastBeatAt = Date.now();
			}
		}
		if (k === 'status') this.#q = this.#q.filter((x) => x.k !== 'status');
		this.#q.push({ t: text, p: PRIO[k], k });
		this.#q.sort((a, b) => a.p - b.p);
		if (!this.#timer) this.#next();
	}
	#next() {
		const m = this.#q.shift();
		if (!m) {
			this.#timer = null;
			return;
		}
		// the same words twice are read twice: clear, then set on the next frame
		this.text = '';
		this.#timer = setTimeout(() => {
			this.text = m.t;
			this.#timer = setTimeout(() => this.#next(), 1600);
		}, 60);
	}
	stop() {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#q = [];
	}
}

// ================================================================ calls

type Posted = { ok: true; data: Record<string, unknown> & TaskReply } | { ok: false; error: string; status: number };
/** one call on /play's ?/act (it works from /play/home too): JSON back, never a navigation */
async function post(fields: Record<string, string | number>): Promise<Posted> {
	if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, error: 'offline', status: 0 };
	try {
		const fd = new FormData();
		for (const [k, v] of Object.entries(fields)) fd.set(k, String(v));
		const res = await fetch('/play?/act', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } });
		const r = deserialize(await res.text());
		if (r.type === 'success') return { ok: true, data: (r.data ?? {}) as Record<string, unknown> };
		if (r.type === 'failure') return { ok: false, error: String((r.data as { error?: string } | undefined)?.error ?? 'Refused.'), status: r.status };
		if (r.type === 'redirect') {
			await goto(r.location);
			return { ok: false, error: 'redirect', status: 303 };
		}
		return { ok: false, error: `Server wahala (${res.status}).`, status: res.status };
	} catch {
		return { ok: false, error: 'offline', status: 0 };
	}
}

/** refusals that end the task on screen (§6.5); anything else keeps the panel and its picks */
const ENDS = ['That shift is over.', 'Tasks are off.', 'That customer has gone. No wahala.'];

// ================================================================ the controller

export interface WorkInputs {
	player: () => PlayerState;
	/** the /play layout's `tasksLive` (job keys with tasks on: `pos`, `london:retail`) */
	live: () => readonly string[] | null | undefined;
	/** the routine's hook (R1 venue and room, D drive view); null with 3D off */
	hook: () => RoutineHook | null | undefined;
	/** the host hides the chip (the creator editing the room) */
	hidden?: () => boolean;
	/** server time at the last load (`data.view.now`), for the clock offset */
	serverNow: () => number;
	/** the "+₦30" float in the scene (§7.5): over them, you, the till, the floor or the queue */
	ontip?: (t: { text: string; at: 'them' | 'you' | 'till' | 'floor' | 'queue' }) => void;
	/** reduced motion (the OS setting or the game's own) */
	reduced?: () => boolean;
}

export type Shown = { kind: 'task'; view: TaskView } | { kind: 'result'; view: TaskView; result: TaskResult } | null;

export class Work {
	#in: WorkInputs;
	/** a 1 s clock while mounted */
	tick = $state(Date.now());
	#skew = 0;
	busy = $state<null | 'open' | 'answer' | 'pass' | 'prefs'>(null);
	/** the panel's status line: "Look again.", "Pick again.", "Too fast. Wait a moment." */
	status = $state('');
	/** the answered task's result, shown until OK or 8 s with no touch */
	result = $state<{ view: TaskView; r: TaskResult; at: number; touched: number } | null>(null);
	/** the view the open call brought back, before the reload carries it in the state */
	#local = $state<{ sid: number; view: TaskView } | null>(null);
	/** offers this page closed (passed, answered, gone) before the server state says so: `${sid}:${i}` */
	#closed = $state<string[]>([]);
	/** the row a wrong spot answer tried, before the reload shows it */
	triedLocal = $state<{ key: string; id: string } | null>(null);
	/** "Tasks off. Your pay is the same." once, after the switch */
	offNote = $state(false);
	/** the switch moved here, before the server confirms */
	#tasksOnLocal = $state<boolean | null>(null);
	/** the player's own tap opened the panel: the panel focuses its heading once it is on screen, then clears this */
	wantFocus = $state(false);
	/** bumped when the panel closes after having focus: the card takes focus */
	returnTick = $state(0);
	/** the gentle break line (§5.8.12) is showing */
	breakNote = $state(false);
	speaker: Speaker;
	#hooked = '';
	#chipSaid = '';
	#endSaid = '';
	#offTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(inp: WorkInputs) {
		this.#in = inp;
		this.speaker = new Speaker(() => !!this.shown);
		this.#skew = inp.serverNow() - Date.now();
	}

	// ---- the inputs, read reactively
	get p() {
		return this.#in.player();
	}
	get shift() {
		return this.p.shift;
	}
	get sid() {
		return this.shift?.startedAt ?? 0;
	}
	/** server time now, from the last load's offset */
	now() {
		return this.tick + this.#skew;
	}
	/** call when a new load arrived (the layout's view.now changed) */
	resync() {
		this.#skew = this.#in.serverNow() - Date.now();
	}
	words = $derived.by(() => shiftWords(this.p));
	/** the job has tasks live (§3.4): otherwise no offers and no switch */
	jobLive = $derived.by(() => !!this.words && !!this.#in.live()?.includes(this.words.key));
	tasksOn = $derived.by(() => this.#tasksOnLocal ?? this.p.tasksOn !== false);
	#isClosed(i: number) {
		return this.#closed.includes(`${this.sid}:${i}`);
	}
	/** the offer index that is live now and not closed here (no chip while a task is open) */
	offer = $derived.by(() => {
		const sh = this.shift;
		if (!sh || !this.jobLive || !this.tasksOn) return null;
		const i = liveOffer(sh, this.now());
		return i === null || this.#isClosed(i) ? null : i;
	});
	/**
	 * the chip: an offer is live, the host does not hide it, and no panel is showing. The host hides it while a pending-event
	 * card is up on its screen (§7.3: the map shows that card; the venue and the room do not, and tasks are not blocked by a
	 * ringing phone, §13) and while the creator edits the room
	 */
	chip = $derived.by(() => (this.offer !== null && this.words && !this.#in.hidden?.() && !this.shown ? { i: this.offer, line: this.words.line, emoji: this.words.chip.emoji } : null));
	/** the open task's view: the server state's (a reload shows it again), or the open call's own */
	view = $derived.by<TaskView | null>(() => {
		const sh = this.shift;
		if (!sh || !this.tasksOn) return null;
		const o = sh.tk?.open;
		if (o?.view && !this.#isClosed(o.i)) {
			const tried = this.triedLocal && this.triedLocal.key === `${sh.startedAt}:${o.i}` && !o.view.extra?.tried ? this.triedLocal.id : undefined;
			return tried ? { ...o.view, extra: { ...(o.view.extra ?? {}), tried } } : o.view;
		}
		const l = this.#local;
		if (l && l.sid === sh.startedAt && !this.#isClosed(l.view.i) && (sh.tk?.n ?? 0) <= l.view.i) return l.view;
		return null;
	});
	/** what the panel shows: a result (until OK), else the open task */
	shown = $derived.by<Shown>(() => (this.result ? { kind: 'result', view: this.result.view, result: this.result.r } : this.view ? { kind: 'task', view: this.view } : null));
	/** row 4 of the card: after the first answered task this shift */
	tally = $derived.by(() => {
		const tk = this.shift?.tk;
		if (!tk || !tk.done?.length || !this.words) return null;
		const cur = this.shift?.cur ?? this.p.currency;
		const last = tk.done[tk.done.length - 1];
		return { tips: tk.tips ?? 0, tipsText: fmtMoney(tk.tips ?? 0, cur), stars: tk.stars ?? 0, last: last && last.s >= 1 ? last.s : null, word: this.words.Word };
	});

	/** call every second from the host (the overlay's clock): ends, fades and the auto-close of a result */
	step(t = Date.now()) {
		this.tick = t;
		const now = this.now();
		// the chip arrives: one polite line, once per offer
		const c = this.chip;
		if (c && this.#chipSaid !== `${this.sid}:${c.i}`) {
			this.#chipSaid = `${this.sid}:${c.i}`;
			this.speaker.say(`Optional task: ${(this.words?.chip.line ?? '').toLowerCase()}.`, 'task');
		}
		// a task still open 5 s before the end: it goes, quietly
		const v = this.view;
		if (v && !this.result && now > v.until && this.#endSaid !== `${this.sid}:${v.i}`) {
			this.#endSaid = `${this.sid}:${v.i}`;
			this.#close(v.i);
			const line = v.who.name ? `${v.who.name} has gone. No wahala.` : 'They have gone. No wahala.';
			this.result = { view: v, r: { i: v.i, stars: 0, tip: 0, cur: this.shift?.cur ?? this.p.currency, line, gone: true }, at: t, touched: t };
			this.#release('gone');
			this.speaker.say(line, 'task');
		}
		// a result goes after 8 s with no touch
		if (this.result && t - this.result.touched > 8000) this.closeResult();
		// the routine holds the customer once a view is showing (also after a reload with a task open)
		if (v && !this.result) this.#hookOpen(v);
	}

	#hook(): RoutineHook | null {
		try {
			return this.#in.hook() ?? null;
		} catch {
			return null;
		}
	}
	#hookOpen(v: TaskView) {
		const k = `${this.sid}:${v.i}`;
		const h = this.#hook();
		if (!h || this.#hooked === k) return;
		this.#hooked = k;
		try {
			h.open({ kind: v.kind as TaskKind, who: { npc: v.who.npc }, event: v.event });
		} catch {
			/* the routine is not ready: the next step tries again */
			this.#hooked = '';
		}
	}
	#release(outcome: 'good' | 'ok' | 'gone') {
		try {
			this.#hook()?.release(outcome);
		} catch {
			/* no routine */
		}
		this.#hooked = '';
	}
	#close(i: number) {
		const k = `${this.sid}:${i}`;
		if (!this.#closed.includes(k)) this.#closed = [...this.#closed.slice(-15), k];
	}

	/** the Now line (§7.2 row 3): the routine's label, or nothing without a routine */
	nowLine(): string {
		try {
			return this.#hook()?.now() ?? '';
		} catch {
			return '';
		}
	}

	/** a mount after the workbar's line: open the live offer at once (§7.7) */
	maybeOpenOnArrive() {
		const at = openOnArriveAt();
		if (!at || Date.now() - at > 15_000) return;
		if (this.view) {
			clearOpenOnArrive();
			this.wantFocus = true;
			return;
		}
		if (this.offer === null) return;
		clearOpenOnArrive();
		void this.open(true);
	}

	/** the chip's tap: the server deals; the panel opens on its view */
	async open(byTap = true) {
		const sh = this.shift;
		const i = this.offer;
		if (!sh || i === null || this.busy) return;
		this.busy = 'open';
		this.status = '';
		const r = await post({ type: 'task', op: 'open', i, sid: sh.startedAt });
		this.busy = null;
		if (!r.ok) {
			if (r.error === 'offline') toast('bad', 'No network. Tap to retry.', () => void this.open(byTap));
			else {
				toast('info', r.error);
				if (ENDS.includes(r.error)) this.#close(i);
			}
			await invalidateAll();
			return;
		}
		const v = r.data.view;
		if (v) this.#local = { sid: sh.startedAt, view: v };
		if (byTap) this.wantFocus = true;
		await invalidateAll();
		const shown = this.view;
		if (shown) this.#hookOpen(shown);
	}

	/** the final button: picks go to the server (the only call that answers) */
	async answer(picks: string[]) {
		const sh = this.shift;
		const v = this.view;
		if (!sh || !v || this.busy) return;
		this.busy = 'answer';
		this.status = '';
		const r = await post({ type: 'task', op: 'answer', i: v.i, sid: sh.startedAt, picks: picks.join(',') });
		this.busy = null;
		if (!r.ok) {
			if (r.error === 'offline') {
				toast('bad', 'No network. Tap to retry.', () => void this.answer(picks));
				return;
			}
			if (ENDS.includes(r.error)) {
				this.#close(v.i);
				this.#release('gone');
				const t = Date.now();
				this.result = { view: v, r: { i: v.i, stars: 0, tip: 0, cur: sh.cur ?? this.p.currency, line: r.error, gone: true }, at: t, touched: t };
				this.speaker.say(r.error, 'task');
				await invalidateAll();
				return;
			}
			this.status = r.error;
			this.speaker.say(r.error, 'task');
			return;
		}
		const res = r.data.task;
		if (!res) {
			await invalidateAll();
			return;
		}
		if (res.retry) {
			// spot at L1-2: one more look; the row tried is greyed (§7.4)
			this.triedLocal = { key: `${sh.startedAt}:${v.i}`, id: picks[0] ?? '' };
			this.status = 'Look again.';
			this.speaker.say('Not that one. Look again.', 'task');
			await invalidateAll();
			return;
		}
		this.#close(v.i);
		const t = Date.now();
		this.result = { view: v, r: res, at: t, touched: t };
		this.status = res.again ? 'Already served.' : '';
		if (res.gone) this.#release('gone');
		else this.#release(res.stars >= 3 ? 'good' : 'ok');
		// SOUND (owner, 15 Oct): a chime per star
		if (!res.gone && res.stars > 0) stars(res.stars);
		this.speaker.say(this.resultSentence(v, res), 'task');
		if (res.tip > 0 && !res.gone && this.words && !v.moment) {
			const f = FAMILY_TIP[this.words.fam];
			const at = v.kind === 'first' && f.giver === 'customer' ? 'queue' : f.float;
			if (!this.#in.reduced?.()) this.#in.ontip?.({ text: `+${fmtMoney(res.tip, res.cur)}`, at });
		}
		this.#noteBreak();
		await invalidateAll();
	}

	/** what a screen reader hears after an answer (§8.1) */
	resultSentence(v: TaskView, r: TaskResult): string {
		if (r.gone) return r.line;
		const parts = [`${r.stars} of 3 stars.`];
		const w = this.words;
		if (r.tip > 0 && w) parts.push(`${v.moment ? 'A good day:' : w.Word} ${srMoney(r.tip, r.cur)}.`);
		if (r.capped && w) parts.push(`${capLine(w.fam, r.capped)}.`);
		// (gate, 14 Oct) "X said:" only for a quoted line; narration ("She smiles. You lose ₦50 …") is read as it is
		if (r.line) {
			const q = /^"([^"]+)"(.*)$/s.exec(r.line) ?? /^“([^”]+)”(.*)$/s.exec(r.line) ?? /^'(.+?)'(?=\s|$)(.*)$/s.exec(r.line);
			const rest = q?.[2].trim() ?? '';
			parts.push(q ? `${v.who.name || 'They'} said: ${q[1]}${rest ? ` ${rest}` : ''}` : r.line);
		}
		return parts.join(' ');
	}

	/**
	 * "Not now" (the chip's ✕ or the panel's button) and the other ways the panel closes (§7.5): a pass. `spot`: another
	 * spot chip was tapped (focus stays where the player put it); `leave`: the view is going away (plain copies of the
	 * offer and shift come in, nothing local is updated)
	 */
	async pass(from: 'chip' | 'panel' | 'spot' | 'leave' = 'panel', at?: number, sidAt?: number) {
		// on 'leave' the host passes plain copies (its deriveds may be torn down already)
		const sid = sidAt ?? this.shift?.startedAt;
		if (!sid) return;
		const i = at ?? (from === 'chip' ? this.offer : (this.view?.i ?? null));
		if (i === null) return;
		const hadFocus = from === 'panel';
		if (from !== 'leave') {
			this.#close(i);
			this.status = '';
		}
		if (from !== 'chip') this.#release('gone');
		if (hadFocus) this.returnTick++;
		const r = await post({ type: 'task', op: 'pass', i, sid });
		if (!r.ok && r.error === 'offline' && from !== 'leave') toast('bad', 'No network. Tap to retry.', () => void this.pass(from));
		if (from !== 'leave') await invalidateAll();
	}

	/** OK on the result (or 8 s untouched): the panel goes, row 4 has the new tally */
	closeResult() {
		if (!this.result) return;
		this.result = null;
		this.status = '';
		this.returnTick++;
		this.maybeBreakNote();
	}
	touch() {
		if (this.result) this.result = { ...this.result, touched: Date.now() };
	}

	/** the Tasks switch (card and Me page): off passes an open task; nothing else changes (§5.8.5) */
	async setTasks(on: boolean) {
		if (this.busy === 'prefs') return;
		const v = this.view;
		this.#tasksOnLocal = on;
		this.busy = 'prefs';
		if (!on) {
			if (v) {
				this.#close(v.i);
				this.#release('gone');
			}
			this.result = null;
			this.offNote = true;
			this.speaker.say('Tasks off. Your pay is the same.', 'task');
			if (this.#offTimer) clearTimeout(this.#offTimer);
			this.#offTimer = setTimeout(() => (this.offNote = false), 6000);
		} else this.offNote = false;
		const r = await setTasksPref(on);
		this.busy = null;
		if (!r.ok) {
			this.#tasksOnLocal = null;
			if (r.error !== 'offline') toast('bad', r.error);
		}
		await invalidateAll();
		this.#tasksOnLocal = null;
	}

	/** §5.8.12: after an hour of task play in this browser session (a task at least every 20 minutes), once */
	#noteBreak() {
		try {
			const raw = sessionStorage.getItem('japa:taskHour');
			const s = raw ? (JSON.parse(raw) as { start: number; last: number; said?: boolean }) : null;
			const t = Date.now();
			const next = !s || t - s.last > 20 * 60_000 ? { start: t, last: t, said: s?.said } : { ...s, last: t };
			sessionStorage.setItem('japa:taskHour', JSON.stringify(next));
		} catch {
			/* no session storage: no break line */
		}
	}
	maybeBreakNote() {
		try {
			const raw = sessionStorage.getItem('japa:taskHour');
			const s = raw ? (JSON.parse(raw) as { start: number; last: number; said?: boolean }) : null;
			if (!s || s.said || s.last - s.start < 60 * 60_000) return;
			sessionStorage.setItem('japa:taskHour', JSON.stringify({ ...s, said: true }));
			this.breakNote = true;
			this.speaker.say('You have been serving for an hour. Stretch small; the shift runs without you.', 'task');
			setTimeout(() => (this.breakNote = false), 12_000);
		} catch {
			/* no session storage */
		}
	}

	/** the reassurance line on the first three tasks ever (§7.4) */
	firstTimeLine(): string {
		const sh = this.shift;
		if (!sh || !this.words) return '';
		return `Optional. Your ${fmtMoney(shiftBase(sh), sh.cur ?? this.p.currency)} is safe whatever you do. ${cap1(plural(this.words.word))} and stars are extra.`;
	}

	destroy() {
		this.speaker.stop();
		if (this.#offTimer) clearTimeout(this.#offTimer);
	}
}

/** the switch's call, also used by the Me page */
export async function setTasksPref(on: boolean): Promise<Posted> {
	return post({ type: 'prefs', tasks: on ? 'on' : 'off' });
}

/** the end card's words from `p.lastShift` (§7.6): "Shift done. ₦4,635 landed (dash ₦150 included). ⭐ 9" */
export function endLine(p: Pick<PlayerState, 'phase' | 'city' | 'lastShift'>, fam: TaskFamily | null): { text: string; sr: string; float: string } | null {
	const l = p.lastShift;
	if (!l) return null;
	const word = fam ? tipWord(fam, p.phase !== 'ng') : 'tips';
	const tips = l.tips > 0 ? ` (${word} ${fmtMoney(l.tips, l.cur)} included)` : '';
	// the stars only when a task was answered this shift (`done`; an older lastShift without it: when stars > 0)
	const answered = ((l as { done?: number }).done ?? 0) > 0 || l.stars > 0;
	const stars = answered ? ` ⭐ ${l.stars}` : '';
	return {
		text: `Shift done. ${fmtMoney(l.net, l.cur)} landed${tips}.${stars}`,
		sr: `Shift done. ${srMoney(l.net, l.cur)} landed${l.tips > 0 ? `, ${plural(word)} included` : ''}.${l.stars > 0 ? ` ${l.stars} stars.` : ''}`,
		float: `+${fmtMoney(l.net, l.cur)}`
	};
}
