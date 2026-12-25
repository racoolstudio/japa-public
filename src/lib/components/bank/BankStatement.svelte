<script lang="ts">
	/**
	 * The Phone's bank app: the balances, moving money between cash and savings, the proof-of-funds standing for the plan,
	 * and the statement: every change to cash or savings with a running balance, last 30 or 90 days, filters (all, in,
	 * out), a balance line, and "Print statement" (a stamped card of the last 28 days of savings, src/lib/share/statementCard.ts).
	 * The rows come from GET /api/bank (the server's ledger); nothing here changes money except the deposit and withdraw forms.
	 */
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { untrack } from 'svelte';
	import { fmtMoney } from '#lib/game/money.ts';
	import { taxFreeLeft } from '#lib/game/engine.ts';
	import { placeWith } from '#lib/game/phone.ts';
	import type { PlayerState } from '#lib/game/types.ts';
	import { toast } from '#lib/components/ui.ts';
	import { shareOrSave } from '#lib/share/share.ts';
	import BalanceChart from './BalanceChart.svelte';
	import { CARD_DAYS, DAY, KIND_ICON, balBefore, balOf, byDay, cardModel, clockOf, deltaOf, flow, fullDay, hhmm, kindName, nowBal, openBal, pick, series, shortDay, signed, type BankView, type CardModel, type Dir, type LedgerRowView, type Mode } from './statement.ts';

	let { player, stay, cardOpen = $bindable(false), onclose }: { player: PlayerState; stay: SubmitFunction; cardOpen?: boolean; onclose: () => void } = $props();

	let days = $state<30 | 90>(30);
	let mode = $state<Mode>('total');
	let dir = $state<Dir>('all');
	let view = $state<BankView | null>(null);
	let failed = $state(false);
	let limit = $state(30);
	let seq = 0;

	async function fetchView(d: 30 | 90): Promise<BankView | null> {
		try {
			const r = await fetch(`/api/bank?days=${d}`, { headers: { accept: 'application/json' } });
			if (!r.ok) return null;
			return (await r.json()) as BankView;
		} catch {
			return null;
		}
	}
	async function load() {
		const my = ++seq;
		const v = await fetchView(days);
		if (my !== seq) return;
		if (v) {
			view = v;
			failed = false;
		} else failed = true;
	}
	// loads when the app opens, when the range changes, and again whenever money moved (the page's balances changed)
	$effect(() => {
		void days;
		void player.cash;
		void player.savings;
		void player.currency;
		untrack(() => void load());
	});

	const cur = $derived(player.currency);
	const money = (v: number) => fmtMoney(v, cur);
	const total = $derived(player.cash + player.savings);
	const clock = $derived(view ? clockOf(view.now, view.timeScale) : (t: number) => t);
	/** the start of the period in real ms: the days asked for, or where the rows start when the cap cut some off */
	const startReal = $derived.by(() => {
		if (!view) return 0;
		const since = view.now - (days * DAY) / view.timeScale;
		return view.more && view.rows.length ? view.rows[view.rows.length - 1].gameAt : since;
	});
	const rows = $derived(view ? pick(view.rows, mode, dir) : []);
	/** the rows in today's currency: after a flight the older rows are in another money, and sums and the line are not across currencies */
	const mine = $derived(view ? view.rows.filter((r) => r.cur === view!.cur) : []);
	/** money in and out over the whole period under the view (the filter chips show them, whichever filter is on) */
	const moved = $derived(flow(pick(mine, mode, 'all'), mode));
	const groups = $derived(view ? byDay(rows.slice(0, limit), mode, clock) : []);
	const pts = $derived.by(() => {
		if (!view) return [];
		const oldest = mine[mine.length - 1];
		const open = oldest ? balBefore(oldest, mode) : nowBal(view, mode);
		// a currency change inside the period: the line starts where today's money does
		const from = oldest && mine.length < view.rows.length ? clock(oldest.gameAt) : clock(startReal);
		return series(mine, mode, { from, to: view.now, open, now: view.now, clock });
	});
	const periodLabel = $derived(view ? `${shortDay(clock(startReal))} to ${shortDay(view.now)}` : '');
	const chartLabel = $derived(view && pts.length ? `${mode === 'savings' ? 'Savings' : 'Cash and savings'} balance, ${periodLabel}: from ${money(pts[0].v)} to ${money(pts[pts.length - 1].v)}` : 'Balance');
	const pof = $derived(view?.pof ?? null);
	/** cash that other players sent you and is still in your cash: saving past your own cash makes a lump sum (funds.ts) */
	const looseCash = $derived.by(() => {
		const f = player.funds;
		if (!f || f.cur !== player.currency) return 0;
		return Math.min(Math.max(0, player.cash), (f.loose ?? []).reduce((a, x) => a + x.amt, 0));
	});
	const bankPlace = $derived(placeWith(player.city, 'bank'));
	const who = (r: LedgerRowView) => r.who;

	const pofState = $derived.by(() => {
		if (!pof) return null;
		if (pof.waived) return { text: 'Borrowed statement', cls: 'bad' };
		if (pof.blocked) return { text: pof.have < pof.need ? 'Short' : 'Holding', cls: '' };
		if (pof.lump) return { text: 'Flagged', cls: 'bad' };
		return { text: 'Ready', cls: 'good' };
	});

	// ---- print: the stamped card of the last 28 days of savings
	let printing = $state(false);
	let card = $state<{ url: string; blob: Blob; w: number; h: number; model: CardModel } | null>(null);
	async function openCard() {
		if (printing) return;
		printing = true;
		try {
			// a fresh read, so the card holds everything up to now; both ranges cover 28 days
			const v = (await fetchView(30)) ?? view;
			if (!v) throw new Error('no statement');
			const m = cardModel(v, { handle: player.handle, city: player.city });
			const { renderStatement } = await import('#lib/share/statementCard.ts');
			card = { ...(await renderStatement(m)), model: m };
			cardOpen = true;
		} catch {
			toast('bad', 'Could not print the statement. Try again.');
		} finally {
			printing = false;
		}
	}
	const cardAlt = $derived.by(() => {
		if (!card) return '';
		const m = card.model;
		const c = (v: number) => fmtMoney(v, m.cur);
		return `Bank statement for @${m.handle}, ${shortDay(m.from)} to ${fullDay(m.to)}. Opening balance ${c(m.opening)}, money in ${c(m.moneyIn)}, money out ${c(m.moneyOut)}, closing balance ${c(m.closing)}, lowest balance ${c(m.lowest)}. ${m.lines.length} ${m.lines.length === 1 ? 'movement' : 'movements'} on savings. Stamped by the Bank of Your Dreams.`;
	});
	/** the picture in a hidden frame, and the browser's print dialog on it (the statement is the only thing on the page) */
	function printCard() {
		if (!card) return;
		const f = document.createElement('iframe');
		f.setAttribute('aria-hidden', 'true');
		f.tabIndex = -1;
		f.title = 'Statement to print';
		f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
		f.srcdoc = `<!doctype html><meta charset="utf-8"><title>Japa bank statement ${card.model.ref}</title><style>@page{size:A4;margin:12mm}html,body{margin:0;background:#fff}img{display:block;width:100%;max-width:180mm;margin:0 auto}</style><img alt="" src="${card.url}">`;
		f.onload = () => {
			const w = f.contentWindow;
			const img = w?.document.images[0];
			const go = () => {
				try {
					w?.focus();
					w?.print();
				} catch {
					toast('bad', 'This browser would not print. Save the picture instead.');
				}
				setTimeout(() => f.remove(), 60_000);
			};
			if (img && !img.complete) img.onload = go;
			else go();
		};
		document.body.appendChild(f);
	}
	async function saveCard() {
		if (!card) return;
		const m = card.model;
		const o = await shareOrSave(card.blob, { filename: `japa-statement-${m.handle}-${new Date(m.issuedAt).toISOString().slice(0, 10)}.${card.blob.type === 'image/jpeg' ? 'jpg' : 'png'}`, title: 'My Japa bank statement', text: `My Japa bank statement, ${shortDay(m.from)} to ${fullDay(m.to)}. It is a game.` });
		if (o === 'downloaded') toast('good', 'Statement saved to your files.');
		else if (o === 'blocked') toast('bad', 'Tap Save again to share it.');
	}
</script>

{#if cardOpen && card}
	<div class="bank" data-statement-card data-card-opening={card.model.opening} data-card-closing={card.model.closing} data-card-in={card.model.moneyIn} data-card-out={card.model.moneyOut} data-card-lowest={card.model.lowest} data-card-lines={card.model.lines.length} data-card-days={card.model.days}>
		<div class="row between">
			<button class="btn sm ghost" onclick={() => (cardOpen = false)}>‹ Statement</button>
			<span class="chip good">Stamped · {fullDay(card.model.issuedAt)}</span>
		</div>
		<img class="paper" src={card.url} alt={cardAlt} width={card.w} height={card.h} />
		<p class="tiny muted">The last {CARD_DAYS} days of your savings, from the same rows as your statement. The officer reads these rows when you apply.</p>
		<div class="row" style="gap: 8px">
			<button class="btn primary grow" onclick={printCard} data-print-card>🖨️ Print</button>
			<button class="btn grow" onclick={saveCard} data-save-card>Save picture</button>
		</div>
	</div>
{:else}
	<div class="bank" data-bank>
		<div class="hero" data-bank-balance>
			<p class="eyebrow">Total balance</p>
			<p class="big mono" data-balance-total>{money(total)}</p>
			<div class="two">
				<div><span class="eyebrow">Cash</span><b class="mono" data-balance-cash>{money(player.cash)}</b></div>
				<div class="sav"><span class="eyebrow">Savings</span><b class="mono" data-balance-savings>{money(player.savings)}</b><span class="note">embassies count this</span></div>
			</div>
			<p class="tiny">💸 {money(taxFreeLeft(player))} tax-free left this week.</p>
			{#if player.loan}<p class="tiny">Loan: {fmtMoney(player.loan.owed, 'NGN')} left, {fmtMoney(player.loan.weekly, 'NGN')} every Saturday.</p>{/if}
		</div>

		<div class="card move" data-move-money>
			<form method="POST" action="?/act" use:enhance={stay} class="row" style="gap: 6px"><input type="hidden" name="type" value="deposit" /><input name="amount" type="number" min="1" step="any" placeholder="Cash to savings" aria-label="Deposit amount" /><button class="btn sm primary">Deposit</button></form>
			<form method="POST" action="?/act" use:enhance={stay} class="row" style="gap: 6px"><input type="hidden" name="type" value="withdraw" /><input name="amount" type="number" min="1" step="any" placeholder="Savings to cash" aria-label="Withdraw amount" /><button class="btn sm">Withdraw</button></form>
			{#if pof && looseCash > 0}<p class="tiny muted" data-loose-hint>{money(looseCash)} of your cash was sent by other players. Saving more than {money(Math.max(0, player.cash - looseCash))} counts as a deposit your pay does not explain.</p>{/if}
		</div>

		{#if pof}
			<div class="card pof" data-pof-card data-pof-state={pofState?.text}>
				<div class="row between" style="gap: 8px">
					<h4>🛂 Proof of funds <span class="muted tiny">· {pof.dest.toUpperCase()} {pof.route}</span></h4>
					{#if pofState}<span class="chip {pofState.cls}">{pofState.text}</span>{/if}
				</div>
				<div class="meter">
					<p class="small"><b class="mono">{money(Math.min(pof.have, pof.need))}</b> <span class="muted">of {money(pof.need)} in savings</span></p>
					<div class="bar {pof.have >= pof.need ? 'good' : ''}" aria-hidden="true"><i style="width: {Math.min(100, (pof.have / Math.max(1, pof.need)) * 100)}%"></i></div>
				</div>
				{#if pof.rule === 'hold'}
					<div class="meter">
						<p class="small"><b class="mono">{pof.heldDays}</b> <span class="muted">of {pof.holdDays} days held</span></p>
						<div class="bar {pof.heldDays >= pof.holdDays ? 'good' : 'info'}" aria-hidden="true"><i style="width: {Math.min(100, (pof.heldDays / Math.max(0.1, pof.holdDays)) * 100)}%"></i></div>
					</div>
				{/if}
				{#each pof.missing as line, i (i)}<p class="tiny bad">{line}</p>{/each}
				{#if pof.ok}<p class="tiny muted">{pof.rule === 'hold' ? 'It has been held long enough.' : 'You have it, with a steady statement.'} Apply at the Japa desk.</p>{/if}
				<a class="btn sm block" href="/play/japa" onclick={onclose}>Open the Japa desk</a>
			</div>
		{/if}

		<div class="card stmt" data-statement>
			<div class="row between" style="gap: 8px">
				<h4>Statement</h4>
				<button type="button" class="chip" onclick={openCard} disabled={printing || !view} data-print-statement>{printing ? 'Stamping…' : '🖨️ Print statement'}</button>
			</div>
			<div class="seg" role="group" aria-label="Balance and period">
				<button type="button" class="chip" class:on={mode === 'total'} aria-pressed={mode === 'total'} onclick={() => { mode = 'total'; limit = 30; }} data-mode="total">Total</button>
				<button type="button" class="chip" class:on={mode === 'savings'} aria-pressed={mode === 'savings'} onclick={() => { mode = 'savings'; limit = 30; }} data-mode="savings">Savings</button>
				<span class="gap"></span>
				{#each [30, 90] as d (d)}
					<button type="button" class="chip" class:on={days === d} aria-pressed={days === d} onclick={() => { days = d as 30 | 90; limit = 30; }} data-range={d}>{d} days</button>
				{/each}
			</div>

			{#if view}
				<BalanceChart {pts} need={mode === 'savings' && pof ? pof.need : null} fmt={money} label={chartLabel} />
				<div class="between tiny muted"><span>{periodLabel}</span><span>Now <b class="mono" style="color: var(--fg)">{money(nowBal(view, mode))}</b></span></div>
				<div class="seg" role="group" aria-label="Show">
					<button type="button" class="chip" class:on={dir === 'all'} aria-pressed={dir === 'all'} onclick={() => { dir = 'all'; limit = 30; }} data-filter="all">All</button>
					<button type="button" class="chip" class:on={dir === 'in'} aria-pressed={dir === 'in'} aria-label="Money in {moved.inn ? `+${money(moved.inn)}` : money(0)}" onclick={() => { dir = 'in'; limit = 30; }} data-filter="in">In <span class="pos mono" class:zero={!moved.inn} data-sum-in>{moved.inn ? `+${money(moved.inn)}` : money(0)}</span></button>
					<button type="button" class="chip" class:on={dir === 'out'} aria-pressed={dir === 'out'} aria-label="Money out {moved.out ? `−${money(moved.out)}` : money(0)}" onclick={() => { dir = 'out'; limit = 30; }} data-filter="out">Out <span class="neg mono" class:zero={!moved.out} data-sum-out>{moved.out ? `−${money(moved.out)}` : money(0)}</span></button>
				</div>

				{#if rows.length === 0}
					<p class="tiny muted empty" data-statement-empty>{dir === 'all' ? 'Nothing here yet. Work a shift, buy some suya, and it shows up.' : dir === 'in' ? 'No money came in over this period.' : 'No money went out over this period.'}</p>
				{:else}
					<ol class="days" data-statement-rows>
						{#each groups as g (g.key)}
							<li class="day">
								<div class="dhead"><span>{g.label}</span>{#if g.cur}<span class="mono">{signed(g.net, g.cur)}</span>{/if}</div>
								<ul>
									{#each g.rows as r (r.id)}
										{@const d = deltaOf(r, mode)}
										{@const move = r.amount === 0 && mode === 'total'}
										<li class="tx" data-tx-kind={r.kind} data-tx-amount={d} data-tx-balance={balOf(r, mode)}>
											<span class="ic" aria-hidden="true">{KIND_ICON[r.kind]}</span>
											<div class="what">
												<p class="lab">{r.label}</p>
												<p class="sub">{kindName(r.kind)}{#if who(r)} · @{who(r)}{/if} · {hhmm(clock(r.gameAt))}</p>
											</div>
											<div class="amt">
												<p class="mono {move ? '' : d > 0 ? 'good' : 'bad'}">{move ? `↔ ${fmtMoney(Math.abs(r.dSavings), r.cur)}` : signed(d, r.cur)}</p>
												<p class="sub mono">{fmtMoney(balOf(r, mode), r.cur)}</p>
											</div>
										</li>
									{/each}
								</ul>
							</li>
						{/each}
					</ol>
					{#if rows.length > limit}<button class="btn sm block" onclick={() => (limit += 60)} data-show-more>Show {Math.min(60, rows.length - limit)} more</button>{/if}
					{#if view.more && rows.length <= limit}<p class="tiny muted">Older lines in this period are not shown. The balances above count them.</p>{/if}
					{#if rows.length <= limit && !view.more && dir === 'all'}
						{@const open = openBal(view, mode)}
						{#if open !== null && view.opening}<p class="tiny muted open" data-statement-open>Balance at the start of the period: <b class="mono">{fmtMoney(open, view.opening.cur)}</b></p>{/if}
					{/if}
				{/if}
			{:else if failed}
				<p class="small bad">Could not load your statement.</p>
				<button class="btn sm block" onclick={() => void load()}>Try again</button>
			{:else}
				<p class="tiny muted" data-statement-loading>Loading your statement…</p>
			{/if}
		</div>

		{#if bankPlace}<a class="btn block" href="/play?open={bankPlace}" onclick={onclose}>Go to the bank</a>{/if}
	</div>
{/if}

<style>
	.bank { display: flex; flex-direction: column; gap: 10px; }
	h4 { margin: 0; font-size: 1rem; font-family: var(--font-display, inherit); font-weight: 600; }
	.hero { background: linear-gradient(135deg, #7c3aed 0%, #4c1d95 70%, #3b1578 100%); color: #fff; border-radius: 22px; padding: 16px 16px 14px; display: flex; flex-direction: column; gap: 8px; box-shadow: 0 8px 22px rgba(76, 29, 149, 0.28); }
	.eyebrow { font-size: 0.75rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; opacity: 0.8; display: block; }
	.big { font-family: var(--font-display, inherit); font-size: 2.05rem; font-weight: 600; line-height: 1.05; overflow-wrap: anywhere; }
	.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.two > div { background: rgba(255, 255, 255, 0.14); border-radius: 14px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
	.two b { font-size: 1rem; overflow-wrap: anywhere; }
	.two .sav { background: rgba(255, 255, 255, 0.24); }
	.hero .tiny { opacity: 0.9; margin: 0; }
	.hero { gap: 6px; }
	.move { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
	.move :global(.btn) { min-width: 104px; }
	.pof { display: flex; flex-direction: column; gap: 8px; padding: 12px; }
	.stmt { display: flex; flex-direction: column; gap: 10px; padding: 12px; }
	.card { border-radius: 18px; }
	.between { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
	.seg { display: flex; gap: 6px; flex-wrap: wrap; }
	.seg .chip { min-width: 56px; justify-content: center; }
	.seg .chip.on { background: var(--accent); color: var(--accent-fg); border-color: transparent; }
	.seg .gap { flex: 1 1 4px; }
	.chip .pos { color: var(--good); }
	.chip .neg { color: var(--bad); }
	.chip .zero { color: var(--muted); }
	.chip.on .pos, .chip.on .neg, .chip.on .zero { color: inherit; }
	.chip:disabled { opacity: 0.6; cursor: progress; }
	.meter { display: flex; flex-direction: column; gap: 3px; }
	.two .note { font-size: 0.75rem; opacity: 0.85; }
	.empty { padding: 10px 0; text-align: center; }
	.days { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
	.day > ul { list-style: none; margin: 0; padding: 0; background: var(--card); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
	.dhead { display: flex; justify-content: space-between; font-size: 0.75rem; font-weight: 700; color: var(--muted); padding: 0 4px 4px; letter-spacing: 0.02em; }
	.tx { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-top: 1px solid var(--line); }
	.tx:first-child { border-top: 0; }
	.ic { width: 36px; height: 36px; border-radius: 50%; background: #eef1f7; display: grid; place-items: center; font-size: 1.05rem; flex: none; }
	.what { flex: 1 1 0; min-width: 0; }
	.what p, .amt p { margin: 0; }
	.lab { font-size: 0.8125rem; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere; }
	.sub { font-size: 0.75rem; color: var(--muted); line-height: 1.3; overflow-wrap: anywhere; }
	.amt { text-align: right; flex: none; max-width: 46%; }
	.amt p:first-child { font-size: 0.8125rem; font-weight: 700; white-space: nowrap; }
	.amt .sub { white-space: nowrap; }
	.open { text-align: center; }
	.paper { width: 100%; height: auto; display: block; border-radius: 6px; box-shadow: 0 6px 20px rgba(16, 24, 40, 0.28); background: #fffdf7; }
</style>
