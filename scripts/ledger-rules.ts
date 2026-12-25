/**
 * The bank statement's rules (src/lib/game/ledger.ts, src/lib/server/ledger.ts, src/lib/game/funds.ts). Exits 1 on any failure.
 *   npx tsx scripts/ledger-rules.ts            all three parts
 *   PART=sim|fuzz|funds|server|static npx tsx scripts/ledger-rules.ts
 *
 * 1. sim: the casual matrix (every start and route, 3 seeds: 54 runs) for 28 sim days each with a tape on the bot (sim.ts
 *    LEDGER=1 LEDGER_DAYS=28; the bots that fly early live abroad until day 28). After every action and every tick no money
 *    may have moved without a row; at the end: no 'other' row (every change labelled where it happened), no row without a
 *    change, every row's balances are the last ones plus its change (a currency closes at 0 before the next opens), the last
 *    row is the bot's balances, and the proof-of-funds statement ends on today's savings.
 * 1c. funds: the proof-of-funds statement on its own (pure): your own cash is first (a stranger's gift in your cash does not
 *    taint your own deposit, a gift sent back or passed on leaves with it), the part of a deposit beyond your own cash is a
 *    lump sum, merged gifts never age from their oldest part (the anchor), a gift spent on land, a car or a lease is washed
 *    back in by the sale or the refund (parked), a gift that has sat the whole window is yours; and a fuzz of every kind.
 * 2. server: a scratch database (nothing touches data/ or the dev server; $app/* stubbed as reset-rules.ts does). A new life
 *    opens with its starting money; actions, a refused action, a transfer both ways round, a party (the host's spray, a guest's
 *    pick: money from a player is loose, its deposit a lump sum), a support cash fix, a false report: every save's rows add
 *    up to the saved balances for every player, no row has no change, no 'other' row; a lump sum flags the application;
 *    the statement shows the player's own rows only; the 180-day prune; erase.
 * 3. static: every write to cash or savings in src/lib/server has a ledger mark within the next lines of the same function.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PART = process.env.PART ?? 'all';
let passed = 0;
const failed: string[] = [];
const VERBOSE = process.env.VERBOSE === '1';
function ok(cond: boolean, what: string) {
	if (cond) {
		passed++;
		if (VERBOSE) console.log(`ok   ${what}`);
	} else {
		failed.push(what);
		console.log(`FAIL ${what}`);
	}
}
const section = (s: string) => console.log(`\n== ${s}`);

// ---------------------------------------------------------------- 1. the sim: 54 runs, 28 days each
if (PART === 'all' || PART === 'sim') {
	section('sim: 54 casual runs, 28 days each, a tape on every bot');
	const totals: Record<string, number> = {};
	let rows = 0, runs = 0, abroad = 0, maxBytes = 0;
	for (const [dest, route, career] of [['uk', 'study', 'techbro'], ['ca', 'study', 'techbro'], ['us', 'study', 'techbro'], ['uk', 'work', 'techbro'], ['ca', 'work', 'techbro'], ['uk', 'work', 'nurse']] as const) {
		for (const start of ['hustler', 'uncle', 'trustfund']) {
			for (const seed of [1, 2, 3]) {
				const name = `${dest}/${route} ${career} ${start} seed ${seed}`;
				const out = execFileSync(process.execPath, [...process.execArgv, new URL('./sim.ts', import.meta.url).pathname, dest, route, start, career, String(seed)], {
					env: { ...process.env, CASUAL: '1', CRN: '0', LEDGER: '1', LEDGER_DAYS: '28' },
					encoding: 'utf8'
				});
				const m = /^ledger rows=(\d+) other=(\d+) zero=(\d+) badkind=(\d+) pending=(\d+) chain=(\w+) funds=(\w+) fundsBytes=(\d+) days=([\d.]+) phase=(\w+) kinds=(.*)$/m.exec(out);
				runs++;
				if (!m) {
					ok(false, `${name}: no ledger line`);
					continue;
				}
				const [, n, other, zero, badkind, pending, chain, funds, bytes, days, phase, kinds] = m;
				rows += Number(n);
				maxBytes = Math.max(maxBytes, Number(bytes));
				if (phase === 'abroad') abroad++;
				for (const kv of kinds.split(',').filter(Boolean)) {
					const [k, c] = kv.split(':');
					totals[k] = (totals[k] ?? 0) + Number(c);
				}
				const extra = out.split('\n').filter((l) => /^ledger (chain|pending|other):/.test(l)).join(' | ');
				ok(Number(other) === 0 && Number(pending) === 0, `${name}: every money change has a labelled row (other ${other}, unmarked steps ${pending}) ${extra}`);
				ok(Number(zero) === 0 && Number(badkind) === 0, `${name}: no row without a change (${zero}), no unknown kind (${badkind})`);
				ok(chain === 'ok', `${name}: the rows reconcile with the balances after ${days} days ${extra}`);
				ok(funds === 'ok', `${name}: the proof-of-funds statement ends on today's savings`);
				ok(Number(days) >= 28, `${name}: ran 28 days (${days})`);
			}
		}
	}
	// the money the casual bots never touch: a landlord (a house bought, let, rent and dues) and a homebody (furniture)
	for (const policy of ['landlord', 'homebody']) {
		for (const seed of [1, 2, 3]) {
			const name = `uk/study techbro trustfund seed ${seed} ${policy}`;
			const out = execFileSync(process.execPath, [...process.execArgv, new URL('./sim.ts', import.meta.url).pathname, 'uk', 'study', 'trustfund', 'techbro', String(seed), policy], {
				env: { ...process.env, CASUAL: '1', CRN: '1', LEDGER: '1', LEDGER_DAYS: '28' },
				encoding: 'utf8'
			});
			const m = /^ledger rows=(\d+) other=(\d+) zero=(\d+) badkind=(\d+) pending=(\d+) chain=(\w+) funds=(\w+) .* kinds=(.*)$/m.exec(out);
			const extra = out.split('\n').filter((l) => /^ledger (chain|pending|other):/.test(l)).join(' | ');
			ok(!!m && m[2] === '0' && m[3] === '0' && m[4] === '0' && m[5] === '0' && m[6] === 'ok' && m[7] === 'ok', `${name}: labelled, no empty rows, reconciled (${m?.[8] ?? 'no ledger line'}) ${extra}`);
			if (m) for (const kv of m[8].split(',').filter(Boolean)) {
				const [k, c] = kv.split(':');
				totals[k] = (totals[k] ?? 0) + Number(c);
			}
		}
	}
	ok((totals.buy ?? 0) > 0 && (totals.rentIn ?? 0) + (totals.house ?? 0) > 0, `the landlord and the homebody buy things and run a house (buy ${totals.buy ?? 0}, rentIn ${totals.rentIn ?? 0}, house ${totals.house ?? 0})`);
	console.log(`   ${runs} runs, ${abroad} abroad by day 28, ${rows} rows (${(rows / runs / 28).toFixed(1)} a bot-day); plus 3 landlord and 3 homebody runs`);
	console.log(`   kinds: ${Object.entries(totals).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k} ${c}`).join(', ')}`);
	ok(runs === 54, `54 runs (${runs})`);
	ok(maxBytes <= 2048, `the proof-of-funds statement stays small in the save: at most ${maxBytes} bytes of JSON (limit 2 KB)`);
	ok(['pay', 'food', 'fare', 'fee', 'deposit', 'rent', 'fx', 'event', 'family'].every((k) => (totals[k] ?? 0) > 0), 'the sim exercises pay, food, fares, fees, deposits, rent, a currency change, life events and black tax');
}

// ---------------------------------------------------------------- 1b. a fuzz: random actions of every money kind, and long absences
if (PART === 'all' || PART === 'sim' || PART === 'fuzz') {
	section('fuzz: random actions and ticks on taped players, Lagos and abroad');
	const E = await import('../src/lib/game/engine.ts');
	const C = await import('../src/lib/game/config.ts');
	const LG = await import('../src/lib/game/ledger.ts');
	const { PLACES } = await import('../src/lib/game/places.ts');
	const { GameError } = await import('../src/lib/game/types.ts');
	const T0 = Date.UTC(2026, 9, 7, 9);
	let seed = 12345;
	const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
	const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
	let acts = 0, refusals = 0, rowsN = 0, bad = '';
	const kinds = new Set<string>();
	for (let run = 0; run < 40; run++) {
		const abroad = run % 4 === 3;
		const p = { id: 100 + run, ...E.newPlayer(100 + run, `fuzz${run}`, pick(['hustler', 'uncle', 'trustfund'] as const), T0) } as any;
		Object.assign(p, { cash: 30_000_000 * 100, energy: 100, vibes: 80, hygiene: 80, english: 75, passport: 'ok', job: 'techbro', jobLevel: 3, cooldowns: { ...p.cooldowns, adultAt: 0 } });
		if (abroad) Object.assign(p, { phase: 'abroad', city: 'london', homeCity: 'lagos', currency: 'GBP', housing: 'room', status: 'worker', cash: 20_000 * 100, savings: 2_000 * 100, landedAt: T0 - 10 * 7 * 86_400_000 });
		const c0 = { cash: p.cash, savings: p.savings, cur: p.currency };
		LG.ledgerOpen(p);
		let now = T0;
		const city = () => p.city as keyof typeof C.ABROAD_FOOD;
		const gens: (() => any)[] = [
			() => ({ type: 'eat', key: pick(Object.keys(C.ABROAD_FOOD[city()])) }),
			() => ({ type: 'leisure', key: pick(Object.keys(C.ABROAD_LEISURE[city()])) }),
			() => ({ type: 'buy', key: pick(Object.keys(C.ITEMS)) }),
			() => ({ type: 'buyCar', key: pick(Object.keys(C.CARS)) }),
			() => ({ type: 'sellCar' }),
			() => ({ type: 'buyLand', count: 1 + Math.floor(rnd() * 3) }),
			() => ({ type: 'sellLand', count: 1 }),
			() => ({ type: 'buyBusiness', key: pick(Object.keys(C.BUSINESSES)) }),
			() => ({ type: 'casino', stake: 5_000 * 100 }),
			() => ({ type: 'bet', fixture: Math.floor(rnd() * 2), pick: pick(['home', 'draw', 'away'] as const), stake: 1_000 * 100 }),
			() => ({ type: 'steal', key: pick(Object.keys(C.CRIMES)) }),
			() => ({ type: 'hustle', key: pick(Object.keys(C.HUSTLES)) }),
			() => ({ type: 'deposit', amount: Math.floor(rnd() * p.cash) }),
			() => ({ type: 'withdraw', amount: Math.floor(rnd() * p.savings) + 1 }),
			() => ({ type: 'daily' }),
			() => ({ type: 'hunt', place: pick(PLACES[city()].map((x) => x.id)) }),
			() => ({ type: 'work', job: pick(Object.keys(C.ABROAD_JOBS[city()] ?? { x: 1 })) }),
			() => ({ type: 'clockOut' }),
			() => ({ type: 'move', key: pick(Object.keys(C.ABROAD_HOUSING[city()] ?? {})) }),
			() => ({ type: 'payArrears', city: p.city }),
			() => ({ type: 'resolveEvent', choice: p.pendingEvent ? pick(p.pendingEvent.options.map((o: any) => o.key)) : 'x' }),
			() => ({ type: 'sendHome', naira: 20_000 }),
			() => ({ type: 'buyCloth', key: pick(['agbada', 'kaftan', 'sneakers', 'coat']) }),
			() => ({ type: 'choosePlan', dest: pick(['uk', 'ca', 'us'] as const), route: pick(['study', 'work'] as const) }),
			() => ({ type: 'applyOffer' }),
			() => ({ type: 'payDeposit' }),
			() => ({ type: 'applyVisa' }),
			() => ({ type: 'study' }),
			() => ({ type: 'sitTest' }),
			() => ({ type: 'applyPassport' }),
			() => ({ type: 'enrol', dept: 'cs' }),
			() => ({ type: 'travel', to: pick(['abuja', 'ph', 'lagos'] as const), mode: pick(['bus', 'economy'] as const) }),
			() => ({ type: 'buyJet', key: pick(Object.keys(C.JETS)) }),
			() => ({ type: 'ijgb' }),
			() => ({ type: 'applyPr' }),
			() => ({ type: 'borrow' })
		];
		for (let i = 0; i < 150; i++) {
			now += Math.floor(rnd() * (rnd() < 0.05 ? 9 : 0.3) * 86_400_000);
			const ctx = { now, rng: rnd, timeScale: 1, betSalt: 'fuzz-salt', anywhere: true, placeIds: PLACES[city()].map((x) => x.id) } as any;
			E.tick(p, ctx);
			const q0 = LG.ledgerPending(p)!;
			if ((q0.dc || q0.ds || q0.cur) && !bad) bad = `run ${run} step ${i}: tick left ${q0.dc}/${q0.ds}`;
			LG.ledgerMark(p, now, 'other', 'Other');
			const a = pick(gens)();
			acts++;
			// a refusal rolls back like the server's withPlayer savepoint: the state and the tape as they were
			const snap = structuredClone(p);
			const lsnap = LG.ledgerSnap(p);
			try {
				E.act(p, a, ctx);
			} catch (e) {
				if (!(e instanceof GameError)) throw e;
				refusals++;
				for (const k of Object.keys(p)) if (!(k in snap)) delete p[k];
				Object.assign(p, snap);
				LG.ledgerBack(p, lsnap);
			}
			const q = LG.ledgerPending(p)!;
			if ((q.dc || q.ds || q.cur) && !bad) bad = `run ${run} step ${i}: ${a.type} left ${q.dc}/${q.ds}${q.cur ? ' currency' : ''}`;
			LG.ledgerMark(p, now, 'other', 'Other');
			if (p.phase === 'done') break;
		}
		const rows = LG.ledgerTake(p, now)!;
		rowsN += rows.length;
		let cash = c0.cash, sav = c0.savings, cur = c0.cur;
		for (const x of rows) {
			kinds.add(x.kind);
			if (x.cur !== cur) {
				if ((cash || sav) && !bad) bad = `run ${run}: ${cur}→${x.cur} with ${cash}/${sav} left`;
				cur = x.cur;
			}
			cash += x.dCash;
			sav += x.dSavings;
			if ((x.cash !== cash || x.savings !== sav) && !bad) bad = `run ${run}: row ${x.kind} ${x.label} breaks the chain`;
			if (x.kind === 'other' && !bad) bad = `run ${run}: an 'other' row ${x.dCash}/${x.dSavings} (${x.label})`;
		}
		if ((cash !== p.cash || sav !== p.savings || cur !== p.currency) && !bad) bad = `run ${run}: rows end ${cash}/${sav} ${cur}, player ${p.cash}/${p.savings} ${p.currency}`;
	}
	console.log(`   40 players, ${acts} actions (${refusals} refused), ${rowsN} rows, kinds: ${[...kinds].sort().join(', ')}`);
	ok(!bad, `every random action and tick left no unmarked money, and the rows reconcile${bad ? `: ${bad}` : ''}`);
}

// ---------------------------------------------------------------- 1c. the proof-of-funds rules (funds.ts), pure
if (PART === 'all' || PART === 'funds') {
	section('funds: gifts, your own cash, deposits, assets, merges (src/lib/game/funds.ts)');
	const F = await import('../src/lib/game/funds.ts');
	const C = await import('../src/lib/game/config.ts');
	const { convert } = await import('../src/lib/game/money.ts');
	const T0 = Date.UTC(2026, 9, 1);
	const DAYMS = C.DAY;
	const N = (naira: number) => naira * 100;
	const plan = { dest: 'uk' as const, route: 'study' as const };
	const mk = (): any => ({ currency: 'NGN', cash: 0, savings: 0, createdAt: T0 - 100 * DAYMS, plan, phase: 'ng' });
	const opened = (): any => {
		const p = mk();
		F.fundsNote(p, T0, 'other');
		return p;
	};
	const needAt = (t: number) => convert(C.ROUTES.uk.study.proofOfFunds, C.DESTS.uk.currency, 'NGN', t);
	/** your own money lands in cash (pay, a sale) */
	const earn = (p: any, t: number, amt: number, kind = 'pay') => {
		p.cash += amt;
		F.fundsNote(p, t, kind);
	};
	/** another player's money lands in cash (players.ts transfer: fundsGift, then the mark) */
	const gift = (p: any, t: number, amt: number, who = 'friend') => {
		p.cash += amt;
		F.fundsGift(p, t, amt, who);
		F.fundsNote(p, t, 'transferIn');
	};
	const deposit = (p: any, t: number, amt: number) => {
		p.cash -= amt;
		p.savings += amt;
		F.fundsNote(p, t, 'deposit');
	};
	const withdraw = (p: any, t: number, amt: number) => {
		p.cash += amt;
		p.savings -= amt;
		F.fundsNote(p, t, 'withdraw');
	};
	/** sent to another player: loose money goes first (players.ts transfer: fundsSent, then the mark) */
	const send = (p: any, t: number, amt: number) => {
		p.cash -= amt;
		F.fundsSent(p, t, amt);
		F.fundsNote(p, t, 'transferOut');
	};
	const spend = (p: any, t: number, amt: number, kind = 'buy', alt?: { pos?: { kind: string }; neg?: { kind: string } }) => {
		p.cash -= amt;
		F.fundsNote(p, t, kind, alt);
	};
	const lumpTotal = (p: any) => (p.funds?.lumps ?? []).reduce((a: number, x: any) => a + x.amt, 0);
	const looseTotal = (p: any) => (p.funds?.loose ?? []).reduce((a: number, x: any) => a + x.amt, 0);
	const flagged = (p: any, t: number) => !!F.pofCheck(p, plan, t)?.lump;

	// 1. griefing: a stranger's gift sitting in your cash does not taint a deposit of your own pay
	{
		const p = opened();
		earn(p, T0 + 1000, N(3_000_000));
		gift(p, T0 + 2000, N(320_000), 'griefer');
		deposit(p, T0 + 3000, N(3_000_000));
		ok(lumpTotal(p) === 0 && !flagged(p, T0 + 4000), `a gift in your cash does not taint a deposit of your own pay (lumps ${lumpTotal(p)}, loose ${looseTotal(p)})`);
		// the deposit goes beyond your own cash: only that part is a lump sum
		deposit(p, T0 + 5000, N(100_000));
		ok(lumpTotal(p) === N(100_000), `a deposit beyond your own cash draws on the gift: ₦100,000 is the lump (${lumpTotal(p)})`);
	}
	// 1b. own cash is first even when the gift came first
	{
		const p = opened();
		gift(p, T0 + 1000, N(400_000), 'aunty');
		earn(p, T0 + 2000, N(3_500_000));
		deposit(p, T0 + 3000, N(3_500_000));
		const t = T0 + 3000 + 7 * DAYMS + 60_000;
		F.fundsNote(p, t, 'other');
		const v = F.pofCheck(p, plan, t)!;
		ok(lumpTotal(p) === 0 && !v.lump && v.ok, `an honest saver keeps a gift in cash and deposits their own pay: no lump, the hold completes (ok ${v.ok})`);
	}
	// 2. a gift sent back before you save leaves the statement with it
	{
		const p = opened();
		gift(p, T0 + 1000, N(320_000), 'griefer');
		earn(p, T0 + 2000, N(3_000_000));
		send(p, T0 + 3000, N(320_000));
		ok(looseTotal(p) === 0, `a gift returned in full is gone from the loose money (${looseTotal(p)})`);
		deposit(p, T0 + 4000, N(3_000_000));
		ok(lumpTotal(p) === 0 && !flagged(p, T0 + 5000), 'returning a gift, then saving your own pay: no lump');
		// a gift passed on to somebody else leaves with it too, and a part leaves part
		const q = opened();
		gift(q, T0 + 1000, N(400_000), 'aunty');
		send(q, T0 + 2000, N(150_000));
		ok(looseTotal(q) === N(250_000), `a gift partly passed on: ₦250,000 still loose (${looseTotal(q)})`);
		// a gift only sitting in cash, deposited whole, is the lump
		const r = opened();
		gift(r, T0 + 1000, N(400_000), 'aunty');
		deposit(r, T0 + 2000, N(400_000));
		ok(lumpTotal(r) === N(400_000) && r.funds.lumps[0].who === 'aunty', `a deposit that is all gift is the lump, naming the sender (${JSON.stringify(r.funds.lumps)})`);
	}
	// 3. the anchor: an old small gift does not age a fresh big one when the list is full and merges
	{
		const p = opened();
		let t = T0;
		gift(p, t, 100, 'friend'); // the anchor, ₦1
		t = T0 + F.STATEMENT.windowMs - 3_600_000;
		const big = needAt(t) + N(100_000);
		gift(p, t, big, 'friend');
		for (let i = 0; i < 7; i++) {
			t += 1000;
			gift(p, t, 100, 'friend');
		}
		ok(p.funds.loose.length <= 8 && p.funds.loose[0].at >= T0 + F.STATEMENT.windowMs - 3_600_000, `merged gifts take the newer time (oldest entry is ${((t - p.funds.loose[0].at) / 3_600_000).toFixed(1)} h old)`);
		t += 2 * 3_600_000;
		deposit(p, t, p.cash);
		const v = F.pofCheck(p, plan, t)!;
		ok(!!v.lump && lumpTotal(p) >= big, `the anchor trick is flagged: ₦${(lumpTotal(p) / 100).toLocaleString()} of ₦${(big / 100).toLocaleString()} is the lump`);
		const t2 = t + 7 * DAYMS + 60_000;
		F.fundsNote(p, t2, 'other');
		ok(!!F.pofCheck(p, plan, t2)!.lump, 'the anchor trick stays flagged after the 7-day hold');
	}
	// 4. land (and every asset) does not wash a gift
	{
		const p = opened();
		gift(p, T0 + 1000, N(500_000), 'friend');
		spend(p, T0 + 2000, N(500_000), 'buy'); // two plots
		ok(looseTotal(p) === 0 && (p.funds.parked ?? []).reduce((a: number, x: any) => a + x.amt, 0) === N(500_000), `the gift went into land: it is parked (${JSON.stringify(p.funds.parked)})`);
		earn(p, T0 + 3000, N(450_000), 'sell'); // sold again, less the 10 % fee
		ok(looseTotal(p) === N(450_000), `the sale brings the gift back as loose money (${looseTotal(p)})`);
		deposit(p, T0 + 4000, N(450_000));
		ok(lumpTotal(p) === N(450_000) && flagged(p, T0 + 5000), `gift to land to sale to savings is flagged (lump ${lumpTotal(p)})`);
		// bought with your own cash: nothing to wash
		const q = opened();
		earn(q, T0 + 1000, N(500_000));
		spend(q, T0 + 2000, N(500_000), 'buy');
		earn(q, T0 + 3000, N(450_000), 'sell');
		deposit(q, T0 + 4000, N(450_000));
		ok(lumpTotal(q) === 0 && !flagged(q, T0 + 5000), 'land bought and sold with your own money is no lump');
		// mixed cash: your own money is spent first, so the gift stays loose (and nothing is parked)
		const m = opened();
		earn(m, T0 + 1000, N(1_000_000));
		gift(m, T0 + 2000, N(500_000), 'friend');
		spend(m, T0 + 3000, N(1_000_000), 'buy');
		ok(looseTotal(m) === N(500_000) && !m.funds.parked, 'spending takes your own cash first: the gift stays loose, nothing parked');
		// the same through a trade-in: a car swapped for a cheaper one is a 'buy' that nets money in ('sell' by alt)
		const c = opened();
		gift(c, T0 + 1000, N(500_000), 'friend');
		spend(c, T0 + 2000, N(500_000), 'buy');
		c.cash += N(200_000);
		F.fundsNote(c, T0 + 3000, 'buy', { pos: { kind: 'sell' } });
		ok(looseTotal(c) === N(200_000), `a trade-in that nets money in brings parked money back (${looseTotal(c)})`);
		// a rent advance refunded when you leave
		const r = opened();
		gift(r, T0 + 1000, N(300_000), 'friend');
		spend(r, T0 + 2000, N(300_000), 'rent');
		earn(r, T0 + 3000, N(300_000), 'refund');
		ok(looseTotal(r) === N(300_000), `a refunded advance is the friend's money again (${looseTotal(r)})`);
		// the sale comes a month later: the gift has seasoned, it is yours
		const s = opened();
		gift(s, T0 + 1000, N(500_000), 'friend');
		spend(s, T0 + 2000, N(500_000), 'buy');
		earn(s, T0 + 2000 + 29 * DAYMS, N(450_000), 'sell');
		ok(looseTotal(s) === 0 && !s.funds.parked, 'a gift that sat in land for the whole window has seasoned');
		// rent from a tenant is income: it never brings parked money back (an honest landlord's rent is no lump)
		const t = opened();
		gift(t, T0 + 1000, N(300_000), 'friend');
		spend(t, T0 + 2000, N(300_000), 'house'); // repairs, paid out of the gift
		earn(t, T0 + 3000, N(200_000), 'rentIn');
		deposit(t, T0 + 4000, N(200_000));
		ok(looseTotal(t) === 0 && lumpTotal(t) === 0, `rent from a tenant does not wash parked money back in: no lump on the rent you save (lump ${lumpTotal(t)})`);
		// not an asset: food and fees do not park anything
		const f = opened();
		gift(f, T0 + 1000, N(100_000), 'friend');
		spend(f, T0 + 2000, N(100_000), 'food');
		ok(!f.funds.parked && looseTotal(f) === 0, 'a meal is not an asset');
	}
	// 4b. a stake does not wash loose money either (gate: loose money staked once at the casino came back clean)
	{
		// the casino: the stake mark is 'bet' (mid-action), the win mark is 'win' (the final mark: the win lands in cash)
		const stake = (p: any, t: number, amt: number) => spend(p, t, amt, 'bet');
		const win = (p: any, t: number, amt: number) => earn(p, t, amt, 'win');
		// loose money (a gift with no name) staked and won: the win is the loose money again, and a deposit is a lump
		const h = opened();
		gift(h, T0 + 1000, N(500_000), null as any);
		stake(h, T0 + 2000, N(500_000));
		ok(looseTotal(h) === 0 && (h.funds.parked ?? []).reduce((a: number, x: any) => a + x.amt, 0) === N(500_000), 'the loose stake is parked, not forgotten');
		win(h, T0 + 3000, N(1_000_000));
		ok(looseTotal(h) === N(500_000), `a win brings back the loose money staked, not the winnings (${looseTotal(h)})`);
		deposit(h, T0 + 4000, N(1_000_000));
		ok(lumpTotal(h) === N(500_000) && flagged(h, T0 + 5000), `staked once and won: the deposit still carries the lump (${lumpTotal(h)}), flagged`);
		// a lost stake is gone: nothing parked comes back from a later own-money win beyond what is parked, and no lump from nothing
		const l = opened();
		gift(l, T0 + 1000, N(500_000), 'friend');
		stake(l, T0 + 2000, N(500_000));
		ok(looseTotal(l) === 0, 'a lost loose stake leaves no loose money');
		// your own money staked and won: nothing was loose, nothing to wash, no lump
		const o = opened();
		earn(o, T0 + 1000, N(500_000));
		stake(o, T0 + 2000, N(500_000));
		win(o, T0 + 3000, N(1_000_000));
		deposit(o, T0 + 4000, N(1_000_000));
		ok(lumpTotal(o) === 0 && !flagged(o, T0 + 5000) && !o.funds.parked, 'your own stake, won and saved, is no lump');
		// the win comes after the window: the money has seasoned
		const s = opened();
		gift(s, T0 + 1000, N(500_000), 'friend');
		stake(s, T0 + 2000, N(500_000));
		win(s, T0 + 2000 + 29 * DAYMS, N(1_000_000));
		ok(looseTotal(s) === 0 && !s.funds.parked, 'a stake that sat for the whole window has seasoned');
	}
	// 5. the officer's rule is untouched: the UK hold, a shortfall, a clean saver
	{
		const p = opened();
		earn(p, T0 + 1000, needAt(T0) + N(100_000));
		deposit(p, T0 + 2000, p.cash);
		const v0 = F.pofCheck(p, plan, T0 + 3000)!;
		ok(v0.blocked && !v0.ok && v0.heldDays < v0.holdDays, `the day you save it the hold has not been held (held ${v0.heldDays} of ${v0.holdDays})`);
		const t = T0 + 2000 + 7 * DAYMS + 60_000;
		F.fundsNote(p, t, 'other');
		const v1 = F.pofCheck(p, plan, t)!;
		ok(v1.ok && !v1.lump, `after the hold a clean statement passes (ok ${v1.ok})`);
		ok(F.POF_RULES.ca.rule === 'available' && F.POF_RULES.us.rule === 'available' && F.POF_RULES.uk.holdMs === 7 * DAYMS, 'UK holds 7 days; Canada and the US read what is there when you apply');
	}
	// 6. a fuzz: random money of every kind, never more than the invariants allow
	{
		let seed = 424242;
		const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
		let bad = '';
		let maxBytes = 0, steps = 0, lumpsSeen = 0;
		const HOUR = 3_600_000;
		for (let run = 0; run < 400 && !bad; run++) {
			const p = opened();
			const wantGifts = run % 4 !== 0; // every fourth player never gets a gift: they must never have a lump
			let t = T0, earned = 0, gifts = 0, assets = 0;
			for (let i = 0; i < 160 && !bad; i++) {
				t += Math.round(rnd() * 14 * HOUR);
				const x = rnd();
				const amt = Math.round(rnd() * N(900_000)) + 100;
				if (x < 0.2) {
					earn(p, t, amt);
					earned += amt;
				} else if (x < 0.34 && wantGifts) {
					gift(p, t, amt, rnd() < 0.5 ? 'sixteen_chars_ab1' : 'sixteen_chars_ab2');
					gifts += amt;
				} else if (x < 0.5) deposit(p, t, Math.min(p.cash, Math.round(p.cash * rnd())));
				else if (x < 0.58) withdraw(p, t, Math.min(p.savings, Math.round(p.savings * rnd())));
				else if (x < 0.68) send(p, t, Math.min(p.cash, amt));
				else if (x < 0.78) spend(p, t, Math.min(p.cash, amt), rnd() < 0.5 ? 'food' : 'fare');
				else if (x < 0.9) {
					const c = Math.min(p.cash, amt);
					spend(p, t, c, rnd() < 0.5 ? 'buy' : rnd() < 0.5 ? 'rent' : 'house');
					assets += c;
				} else if (assets > 0) {
					const back = Math.round(assets * (0.5 + rnd() * 0.5));
					assets = Math.max(0, assets - back);
					earn(p, t, back, rnd() < 0.7 ? 'sell' : 'refund');
					earned += 0; // the proceeds are the money that went in: not new money
				}
				steps++;
				const f = p.funds;
				const parked = (f.parked ?? []).reduce((a: number, y: any) => a + y.amt, 0);
				const bytes = JSON.stringify(f).length;
				maxBytes = Math.max(maxBytes, bytes);
				if (looseTotal(p) > p.cash + 1 || looseTotal(p) < 0) bad = `run ${run} step ${i}: loose ${looseTotal(p)} vs cash ${p.cash}`;
				else if ([...f.loose, ...f.lumps, ...(f.parked ?? [])].some((y: any) => !(y.amt > 0))) bad = `run ${run} step ${i}: an entry with no money`;
				else if (f.loose.length > 8 || f.lumps.length > 8 || (f.parked ?? []).length > 4) bad = `run ${run} step ${i}: a list past its cap`;
				else if ([f.loose, f.lumps, f.parked ?? []].some((l: any[]) => l.some((y, j) => j > 0 && y.at < l[j - 1].at))) bad = `run ${run} step ${i}: a list out of time order`;
				else if (!wantGifts && (lumpTotal(p) > 0 || looseTotal(p) > 0 || parked > 0)) bad = `run ${run} step ${i}: no gift ever, yet loose/lump/parked`;
				else if (bytes > 3072) bad = `run ${run} step ${i}: the statement is ${bytes} bytes`;
				else if (lumpTotal(p) + looseTotal(p) + parked > gifts + 1) bad = `run ${run} step ${i}: more taint (${lumpTotal(p) + looseTotal(p) + parked}) than gifts ever received (${gifts})`;
				else if (p.savings - lumpTotal(p) > earned + 1 && t - T0 < 28 * DAYMS) bad = `run ${run} step ${i}: savings ${p.savings} less lumps ${lumpTotal(p)} is more than the ₦${earned / 100} you ever earned`;
			}
			lumpsSeen += lumpTotal(p) > 0 ? 1 : 0;
		}
		console.log(`   funds fuzz: 400 players, ${steps} steps, the statement at most ${maxBytes} bytes, ${lumpsSeen} players ended with a lump`);
		ok(!bad && lumpsSeen > 0, `funds fuzz: loose never above cash, caps and order hold, no gift no taint, savings less lumps never above what you earned${bad ? `: ${bad}` : ''}`);
	}
}

// ---------------------------------------------------------------- 2. the server, on a scratch database
if (PART === 'all' || PART === 'server') {
	section('server: persist(), the statement, the prune, erase');
	const TMP = mkdtempSync(join(tmpdir(), 'japa-ledger-'));
	const data = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;
	const env = `export const DATABASE_URL = ${JSON.stringify(join(TMP, 'japa.db'))}; export const TIME_SCALE = '1'; export const RATE_LIMIT = 'off'; export const BET_SALT = 'ledger-rules-salt'; export const ORIGIN = 'https://rules.test'; export const ADMIN_EMAILS = 'owner@rules.test';`;
	const appEnv = 'export const dev = true; export const building = false; export const version = "rules";';
	const appServer = 'export function getRequestEvent() { throw new Error("no request in scripts"); }';
	const hook = `const M = ${JSON.stringify({ '$app/env/private': data(env), '$app/env': data(appEnv), '$app/server': data(appServer) })};
	export async function resolve(spec, ctx, next) { return Object.hasOwn(M, spec) ? { url: M[spec], shortCircuit: true } : next(spec, ctx); }`;
	register(data(hook), import.meta.url);

	const { sqlite } = await import('../src/lib/server/db/index.ts');
	const P = await import('../src/lib/server/players.ts');
	const S = await import('../src/lib/server/social.ts');
	const A = await import('../src/lib/server/adminPlayers.ts');
	const L = await import('../src/lib/server/ledger.ts');
	const { setEmailKey } = await import('../src/lib/server/emailKey.ts');
	const { pofCheck } = await import('../src/lib/game/funds.ts');
	const { GameError } = await import('../src/lib/game/types.ts');
	const realLog = console.log;
	console.log = (...a: unknown[]) => void (String(a[0]).includes('[mail]') || realLog(...a));

	const NOW0 = Date.now();
	const DAY = 86_400_000;
	const N = (naira: number) => naira * 100;
	const all = (q: string, ...a: unknown[]) => sqlite.prepare(q).all(...a) as Record<string, any>[];
	const one = (q: string, ...a: unknown[]) => all(q, ...a)[0];
	let nextId = 0;
	function user(handle: string, email = `${handle}@rules.test`): number {
		const id = ++nextId;
		sqlite.prepare('INSERT INTO users (id, email, handle, password_hash, verified, is_admin, created_at, last_seen_at) VALUES (?, ?, ?, ?, 1, 0, ?, ?)').run(id, email, handle, '$argon2id$old', NOW0 - 30 * DAY, NOW0);
		setEmailKey(id, email);
		return id;
	}
	function person(handle: string) {
		const userId = user(handle);
		const p = P.createPlayer(userId, handle, 'lagos', 'uk', [], null, 'hustler');
		return { userId, playerId: p.id, handle };
	}
	/** a dev-set style edit of the stored state (outside the money path: the tape opens on what is stored) */
	const patch = (userId: number, fn: (s: any) => void) => {
		const r = one('SELECT id, state FROM players WHERE user_id = ?', userId);
		const s = JSON.parse(r.state);
		fn(s);
		sqlite.prepare('UPDATE players SET state = ? WHERE id = ?').run(JSON.stringify(s), r.id);
		// the ledger's own fast-forward row, as dev-set writes it, so the chain stays whole
		const last = one('SELECT cash, savings, currency FROM ledger WHERE player_id = ? ORDER BY id DESC LIMIT 1', r.id);
		const dc = s.cash - (last?.cash ?? 0), ds = s.savings - (last?.savings ?? 0);
		if (dc || ds) sqlite.prepare("INSERT INTO ledger (player_id, at, game_at, amount, d_cash, d_savings, currency, kind, label, who, cash, savings) VALUES (?, ?, ?, ?, ?, ?, ?, 'fix', 'Dev fast-forward', NULL, ?, ?)").run(r.id, Date.now(), Date.now(), dc + ds, dc, ds, s.currency, s.cash, s.savings);
	};
	const stateOf = (userId: number) => JSON.parse(one('SELECT state FROM players WHERE user_id = ?', userId).state) as any;
	const refused = (fn: () => unknown): string | null => {
		try {
			fn();
			return null;
		} catch (e) {
			if (e instanceof GameError) return e.message;
			throw e;
		}
	};
	/** every player's rows chain from the first one and end on the stored balances */
	function reconcile(label: string) {
		const players = all('SELECT id, handle, state FROM players');
		let bad = '';
		for (const pl of players) {
			const s = JSON.parse(pl.state);
			const rows = all('SELECT * FROM ledger WHERE player_id = ? ORDER BY id', pl.id);
			let cash = 0, sav = 0, cur: string | null = null;
			for (const r of rows) {
				if (cur !== null && r.currency !== cur && (cash !== 0 || sav !== 0)) bad ||= `${pl.handle}: ${cur}→${r.currency} with ${cash}/${sav} left`;
				cur = r.currency;
				cash += r.d_cash;
				sav += r.d_savings;
				if (r.cash !== cash || r.savings !== sav || r.amount !== r.d_cash + r.d_savings) bad ||= `${pl.handle}: row ${r.id} ${r.kind} "${r.label}" says ${r.cash}/${r.savings}, the sum is ${cash}/${sav}`;
			}
			if (cash !== s.cash || sav !== s.savings || (cur ?? s.currency) !== s.currency) bad ||= `${pl.handle}: rows end on ${cash}/${sav} ${cur}, the save holds ${s.cash}/${s.savings} ${s.currency}`;
		}
		ok(!bad, `${label}: every player's rows add up to the saved balances${bad ? ` (${bad})` : ''}`);
	}

	const ada = person('ada_bankl');
	const tunde = person('tunde_bankl');
	const kemi = person('kemi_bankl');
	const owner = user('the_owner', 'owner@rules.test');

	// a new life opens with its starting money: the Hustler's cash and the LAPO loan as two rows
	{
		const rows = all('SELECT kind, label, d_cash, cash FROM ledger WHERE player_id = ? ORDER BY id', ada.playerId);
		const s = stateOf(ada.userId);
		ok(rows.length === 2 && rows[0].kind === 'start' && rows[1].kind === 'loan' && rows[1].cash === s.cash, `a new life: starting money and the LAPO loan (${JSON.stringify(rows)})`);
	}
	reconcile('after three new lives');

	// actions: a deposit, a withdrawal, a refused deposit (no row), food (a fare first if it needs a trip)
	{
		P.runAction(ada.userId, { type: 'deposit', amount: N(20_000) }, 'auto');
		P.runAction(ada.userId, { type: 'withdraw', amount: N(5_000) }, 'auto');
		const before = all('SELECT count(*) AS n FROM ledger WHERE player_id = ?', ada.playerId)[0].n;
		const why = refused(() => P.runAction(ada.userId, { type: 'deposit', amount: N(99_000_000) }, 'auto'));
		const after = all('SELECT count(*) AS n FROM ledger WHERE player_id = ?', ada.playerId)[0].n;
		ok(!!why && after === before, `a refused deposit writes no row (${why}; ${before} → ${after})`);
		const k = all("SELECT kind, d_cash, d_savings, amount FROM ledger WHERE player_id = ? AND kind IN ('deposit', 'withdraw') ORDER BY id", ada.playerId);
		ok(k.length === 2 && k[0].d_savings === N(20_000) && k[0].d_cash === -N(20_000) && k[0].amount === 0 && k[1].d_savings === -N(5_000), `deposit and withdraw: cash and savings move, amount 0 (${JSON.stringify(k)})`);
		const eat = refused(() => P.runAction(ada.userId, { type: 'eat', key: 'mamaput' }, 'auto'));
		const food = all("SELECT kind FROM ledger WHERE player_id = ? AND kind IN ('food', 'fare')", ada.playerId).map((r) => r.kind);
		ok(eat !== null || food.includes('food'), `eating writes a food row (${eat ?? food.join(',')})`);
	}
	reconcile('after actions');

	// a transfer: the sender's row (and the 2 % fee), the receiver's row, both name the other; the money is loose for the receiver
	{
		patch(tunde.userId, (s) => {
			s.cash = N(2_000_000);
			s.giftLock = 0;
		});
		P.transfer(tunde.userId, 'kemi_bankl', N(400_000));
		const out = all("SELECT kind, label, who, d_cash FROM ledger WHERE player_id = ? AND kind IN ('transferOut', 'fee') ORDER BY id", tunde.playerId);
		const inn = all("SELECT kind, who, d_cash FROM ledger WHERE player_id = ? AND kind = 'transferIn'", kemi.playerId);
		ok(out.length === 2 && out[0].who === 'kemi_bankl' && out[0].d_cash + out[1].d_cash === -N(400_000), `transfer out: the transfer and the 2 % fee add up to what left (${JSON.stringify(out)})`);
		ok(inn.length === 1 && inn[0].who === 'tunde_bankl' && inn[0].d_cash === N(392_000), `transfer in: one row naming the sender (${JSON.stringify(inn)})`);
		const loose = stateOf(kemi.userId).funds?.loose ?? [];
		ok(loose.reduce((a: number, x: any) => a + x.amt, 0) === N(392_000) && loose[0]?.who === 'tunde_bankl', `money from a player is loose cash on the statement (${JSON.stringify(loose)})`);
		const why = refused(() => P.transfer(tunde.userId, 'kemi_bankl', N(1)));
		ok(!!why, `a refused transfer (${why})`);
	}
	reconcile('after a transfer');

	// a lump sum: Kemi saves the transfer and applies for a Canadian study permit; the screen said so; the officer flags it
	{
		P.runAction(kemi.userId, { type: 'choosePlan', dest: 'ca', route: 'study' }, 'auto');
		patch(kemi.userId, (s) => {
			s.plan.hasOffer = true;
			s.plan.depositPaid = true;
			s.passport = 'ok';
			s.english = 70;
			s.energy = 100;
			s.cash += N(3_500_000);
		});
		// the deposit goes beyond her own cash (her pay is cash first, the transfer second): it takes the whole cash, so all
		// of the ₦392,000 is the lump; a little cash is patched back in for the visa fee
		P.runAction(kemi.userId, { type: 'deposit', amount: stateOf(kemi.userId).cash }, 'auto');
		patch(kemi.userId, (s) => (s.cash += N(500_000)));
		const s = stateOf(kemi.userId);
		const lumps = s.funds?.lumps ?? [];
		ok(lumps.length === 1 && lumps[0].amt === N(392_000) && lumps[0].who === 'tunde_bankl', `a deposit that takes the whole cash draws on the loose money last: a lump sum of ₦392,000 from @tunde_bankl (${JSON.stringify(lumps)})`);
		const v = pofCheck(s, s.plan, Date.now(), 1);
		ok(!!v && !v.blocked && !v.ok && !!v.lump && /from @tunde_bankl/.test(v.missing.join(' ')) && /treat the statement as false/.test(v.missing.join(' ')), `the visa screen says it plainly before the fee (${v?.missing.join(' ')})`);
		const cash0 = s.cash;
		P.runAction(kemi.userId, { type: 'applyVisa' }, 'auto');
		const t = stateOf(kemi.userId);
		ok(t.plan.pofFlagged === true && t.plan.appSnap?.lumpSum?.naira === N(392_000) && t.plan.visaOutcome === false, `the application goes in and the statement is flagged (doomed like the 48-hour loan): ${JSON.stringify({ flagged: t.plan.pofFlagged, lump: t.plan.appSnap?.lumpSum, outcome: t.plan.visaOutcome })}`);
		const fee = all("SELECT kind, label, d_cash FROM ledger WHERE player_id = ? AND kind = 'fee' ORDER BY id DESC LIMIT 1", kemi.playerId)[0];
		ok(!!fee && /^Visa fee: Study permit/.test(fee.label) && -fee.d_cash === cash0 - t.cash, `the visa fee is a row (${JSON.stringify(fee)})`);
	}
	reconcile('after a flagged application');

	// a party: the host's hall and spray, a guest's pick (loose money: the host's handle)
	{
		patch(ada.userId, (s) => {
			s.cash = N(3_000_000);
			s.giftLock = 0;
			s.at = 'hall';
		});
		patch(tunde.userId, (s) => (s.at = 'hall'));
		S.throwParty(ada.userId, 'hall', N(400_000), N(50_000), N(100_000), 2);
		const party = one('SELECT id FROM parties WHERE host_id = ?', ada.playerId);
		S.attendParty(tunde.userId, party.id, 5, 5, 0.5, 0.5);
		const host = all("SELECT kind, d_cash FROM ledger WHERE player_id = ? AND kind = 'social'", ada.playerId);
		const pick = all("SELECT kind, who, d_cash FROM ledger WHERE player_id = ? AND kind = 'gift'", tunde.playerId);
		ok(host.length === 1 && host[0].d_cash === -N(450_000), `the host's hall and spray: one row (${JSON.stringify(host)})`);
		ok(pick.length === 1 && pick[0].who === 'ada_bankl' && pick[0].d_cash === N(200_000), `the guest's pick names the host (${JSON.stringify(pick)})`);
		ok((stateOf(tunde.userId).funds?.loose ?? []).some((x: any) => x.who === 'ada_bankl' && x.amt === N(200_000)), 'a party pick is loose cash on the statement');
	}
	reconcile('after a party');

	// a support cash fix, a false report (the fine), a refused report
	{
		const r = A.fixCash(owner, tunde.userId, '+5000', 'NGN', 'Refund for the stuck shift, ticket 41', true);
		ok('ok' in r, `a cash fix (${JSON.stringify(r)})`);
		const fix = all("SELECT kind, label, d_cash FROM ledger WHERE player_id = ? AND kind = 'fix'", tunde.playerId).filter((x) => x.label !== 'Dev fast-forward');
		ok(fix.length === 1 && fix[0].d_cash === N(5_000) && fix[0].label === 'Correction by Japa support', `the fix is a 'fix' row, without the reason (${JSON.stringify(fix)})`);
		P.reportPlayer(ada.userId, 'kemi_bankl');
		const fine = all("SELECT kind, label FROM ledger WHERE player_id = ? AND kind = 'fine'", ada.playerId);
		ok(fine.length === 1 && fine[0].label === 'Fine: a false report', `a false report's fine (${JSON.stringify(fine)})`);
	}
	reconcile('after a fix and a report');

	// the proof of funds against abuse, end to end (funds.ts): a stranger's gift, a gift sent back, land bought with a gift
	{
		const looseOf = (st: any) => (st.funds?.loose ?? []).reduce((a: number, x: any) => a + x.amt, 0);
		const gus = person('gus_bankl'), vic = person('vic_bankl');
		patch(gus.userId, (s) => {
			s.cash = N(2_000_000);
			s.giftLock = 0;
		});
		patch(vic.userId, (s) => {
			s.cash = N(3_000_000);
			s.giftLock = 0;
		});
		P.transfer(gus.userId, 'vic_bankl', N(320_000));
		ok(looseOf(stateOf(vic.userId)) === N(313_600), `a stranger sends ₦320,000: ₦313,600 is loose for the player (${looseOf(stateOf(vic.userId))})`);
		P.runAction(vic.userId, { type: 'deposit', amount: N(3_000_000) }, 'auto');
		let st = stateOf(vic.userId);
		ok(st.savings === N(3_000_000) && (st.funds?.lumps ?? []).length === 0, `the player deposits ₦3,000,000 of their own money: the gift in their cash does not make it a lump (${JSON.stringify(st.funds?.lumps)})`);
		P.transfer(vic.userId, 'gus_bankl', N(313_600));
		st = stateOf(vic.userId);
		ok(looseOf(st) === 0, `sending the gift back clears it from the statement (${looseOf(st)} left)`);
		patch(vic.userId, (s) => (s.cash += N(500_000)));
		P.runAction(vic.userId, { type: 'deposit', amount: stateOf(vic.userId).cash }, 'auto');
		st = stateOf(vic.userId);
		ok((st.funds?.lumps ?? []).length === 0 && !pofCheck(st, { dest: 'uk', route: 'study' }, Date.now(), 1)?.lump, 'after returning the gift every later deposit is clean: no lump, nothing to flag');

		// land: a friend's money bought into two plots and sold again is still the friend's money
		const giv = person('giv_bankl'), lan = person('lan_bankl');
		patch(giv.userId, (s) => {
			s.cash = N(2_000_000);
			s.giftLock = 0;
		});
		patch(lan.userId, (s) => {
			s.cash = N(20_000);
			s.giftLock = 0;
			s.energy = 100;
		});
		P.transfer(giv.userId, 'lan_bankl', N(500_000));
		P.runAction(lan.userId, { type: 'buyLand', count: 2 }, 'auto');
		P.runAction(lan.userId, { type: 'sellLand', count: 2 }, 'auto');
		const rowsLand = all("SELECT kind FROM ledger WHERE player_id = ? AND kind IN ('buy', 'sell') ORDER BY id", lan.playerId).map((r) => r.kind);
		P.runAction(lan.userId, { type: 'deposit', amount: stateOf(lan.userId).cash }, 'auto');
		st = stateOf(lan.userId);
		const lump = (st.funds?.lumps ?? []).reduce((a: number, x: any) => a + x.amt, 0);
		ok(rowsLand.join() === 'buy,sell' && lump >= N(400_000) && st.funds.lumps[0]?.who === 'giv_bankl', `a gift bought into land, sold and saved is still a lump sum from @giv_bankl (rows ${rowsLand.join()}, lump ₦${(lump / 100).toLocaleString()})`);
	}
	reconcile('after the grief and land cases');

	// a player's ledger is capped: the newest rows stay
	{
		const ins = sqlite.prepare("INSERT INTO ledger (player_id, at, game_at, amount, d_cash, d_savings, currency, kind, label, who, cash, savings) VALUES (998, ?, ?, 1, 1, 0, 'NGN', 'gift', 'Cap test', NULL, ?, 0)");
		sqlite.transaction(() => {
			for (let i = 1; i <= 20; i++) ins.run(Date.now() + i, Date.now() + i, i);
		})();
		const gone = L.capLedger(998, 5);
		const left = all("SELECT cash FROM ledger WHERE player_id = 998 ORDER BY id").map((r) => r.cash);
		ok(gone === 15 && left.join() === '16,17,18,19,20', `capLedger keeps a player's newest rows (deleted ${gone}, left ${left.join()})`);
		ok(L.capLedger(998, 5) === 0 && L.LEDGER_PLAYER_MAX === 5000, 'a player under the cap loses nothing; the cap is 5,000 rows');
		sqlite.prepare("DELETE FROM ledger WHERE player_id = 998").run();
		const plan = all('EXPLAIN QUERY PLAN DELETE FROM ledger WHERE player_id = 1 AND id <= (SELECT id FROM ledger WHERE player_id = 1 ORDER BY id DESC LIMIT 1 OFFSET 5000)').map((r) => r.detail).join('; ');
		ok(/ledger_player/.test(plan) && !/SCAN ledger\b(?! USING)/.test(plan), `the cap reads through the (player_id, id) index (${plan})`);
	}

	// the whole table: no row without a change, no 'other' row, every kind known
	{
		const { LEDGER_KINDS } = await import('../src/lib/game/ledger.ts');
		ok(one('SELECT count(*) AS n FROM ledger WHERE d_cash = 0 AND d_savings = 0').n === 0, 'no row without a change');
		const other = all("SELECT player_id, label, d_cash, d_savings FROM ledger WHERE kind = 'other'");
		ok(other.length === 0, `no 'other' row: every change was labelled where it happened (${JSON.stringify(other)})`);
		const kinds = all('SELECT DISTINCT kind FROM ledger').map((r) => r.kind);
		ok(kinds.every((k) => (LEDGER_KINDS as readonly string[]).includes(k)), `every kind is known (${kinds.join(', ')})`);
		const labels = all('SELECT label FROM ledger').map((r) => r.label as string);
		ok(labels.every((l) => l.length > 0 && l.length <= 60 && !/@/.test(l)), 'labels are 1-60 characters and never name a player (that is `who`)');
	}

	// the statement: the player's own rows, newest first, the period, the opening balance, the proof of funds
	{
		const s = stateOf(kemi.userId);
		s.id = kemi.playerId;
		const v = L.bankView(s, Date.now(), 30, 1);
		const ids = all('SELECT id FROM ledger WHERE player_id = ? ORDER BY id DESC', kemi.playerId).map((r) => r.id);
		ok(JSON.stringify(v.rows.map((r) => r.id)) === JSON.stringify(ids), `bankView: exactly Kemi's rows, newest first (${v.rows.length})`);
		ok(v.rows.every((r) => typeof r.gameAt === 'number' && typeof r.amount === 'number' && r.amount === r.dCash + r.dSavings), 'bankView rows carry gameAt, amount = dCash + dSavings');
		const oldest = v.rows[v.rows.length - 1];
		ok(!!v.opening && v.opening.cash === oldest.cash - oldest.dCash && v.opening.cash === 0, `the opening balance is the balance before the oldest row (${JSON.stringify(v.opening)})`);
		ok(v.cash === s.cash && v.savings === s.savings && v.cur === 'NGN', 'bankView: the balances now');
		ok(!!v.pof && v.pof.dest === 'ca' && v.pof.need > 0, `bankView carries the proof-of-funds view (${v.pof?.ruleText})`);
		// an old row falls out of a 30-day view and stays in the 90-day one
		sqlite.prepare("INSERT INTO ledger (player_id, at, game_at, amount, d_cash, d_savings, currency, kind, label, who, cash, savings) VALUES (?, ?, ?, 1, 1, 0, 'NGN', 'gift', 'An old gift', NULL, 1, 0)").run(kemi.playerId, Date.now() - 45 * DAY, Date.now() - 45 * DAY);
		ok(!L.bankView(s, Date.now(), 30, 1).rows.some((r) => r.label === 'An old gift') && L.bankView(s, Date.now(), 90, 1).rows.some((r) => r.label === 'An old gift'), 'a 45-day-old row: not in 30 days, in 90');
		sqlite.prepare("DELETE FROM ledger WHERE label = 'An old gift'").run();
	}

	// the prune: older than 180 days goes (in batches), younger stays
	{
		const ins = sqlite.prepare("INSERT INTO ledger (player_id, at, game_at, amount, d_cash, d_savings, currency, kind, label, who, cash, savings) VALUES (999, ?, ?, 1, 1, 0, 'NGN', 'gift', 'Prune test', NULL, 1, 0)");
		sqlite.transaction(() => {
			for (let i = 0; i < 12_000; i++) ins.run(Date.now() - 181 * DAY - i, Date.now() - 181 * DAY - i);
			ins.run(Date.now() - 179 * DAY, Date.now() - 179 * DAY);
		})();
		const t0 = performance.now();
		const gone = L.pruneLedger(Date.now(), true);
		const ms = performance.now() - t0;
		ok(gone === 12_000 && one("SELECT count(*) AS n FROM ledger WHERE label = 'Prune test'").n === 1, `the prune drops 12,000 rows past 180 days and keeps the 179-day one (${gone} in ${ms.toFixed(0)} ms)`);
		ok(L.pruneLedger(Date.now()) === 0, 'the prune runs at most once an hour');
		sqlite.prepare("DELETE FROM ledger WHERE label = 'Prune test'").run();
		const plan = all("EXPLAIN QUERY PLAN SELECT id FROM ledger WHERE player_id = 1 AND game_at >= 0 ORDER BY id DESC LIMIT 601").map((r) => r.detail).join('; ');
		ok(/ledger_player/.test(plan), `the statement reads through the (player_id, id) index (${plan})`);
	}

	// erase: Tunde's rows go; Kemi's and Ada's rows that name him say 'deleted'
	{
		const r = A.eraseAccount(owner, tunde.userId, 'tunde_bankl', 'Data request from the player, ticket 77', true);
		ok('ok' in r, `erase (${JSON.stringify(r)})`);
		ok(one('SELECT count(*) AS n FROM ledger WHERE player_id = ?', tunde.playerId).n === 0, 'erase: the account\'s rows are gone');
		ok(one("SELECT count(*) AS n FROM ledger WHERE lower(who) = 'tunde_bankl'").n === 0 && one("SELECT count(*) AS n FROM ledger WHERE who = 'deleted'").n >= 1, 'erase: other players\' rows that named them say deleted');
		const k = stateOf(kemi.userId).funds;
		const named = JSON.stringify([...(k?.loose ?? []), ...(k?.lumps ?? []), ...(k?.parked ?? [])]);
		ok(/deleted/.test(JSON.stringify(k?.lumps ?? [])) && !/tunde_bankl/i.test(named), `erase: a statement that named them (a lump sum) says deleted (${JSON.stringify(k?.lumps)})`);
	}
	reconcile('after erase');
}

// ---------------------------------------------------------------- 3. static: server writes have a mark
if (PART === 'all' || PART === 'static') {
	section('static: every write to cash or savings on the server is marked');
	const root = new URL('../src/lib/server/', import.meta.url).pathname;
	const files: string[] = [];
	const walk = (d: string) => {
		for (const f of readdirSync(d)) {
			const x = join(d, f);
			if (statSync(x).isDirectory()) walk(x);
			else if (x.endsWith('.ts')) files.push(x);
		}
	};
	walk(root);
	const write = /\b(?:p|me|them|from|to|s)\.(cash|savings)\s*(?:[-+]=|=(?!=))/;
	let sites = 0;
	const bare: string[] = [];
	for (const f of files) {
		const lines = readFileSync(f, 'utf8').split('\n');
		lines.forEach((l, i) => {
			if (!write.test(l) || /^\s*(\/\/|\*)/.test(l)) return;
			sites++;
			// the mark comes within the next lines of the same block (an if/else pair is one site)
			const next = lines.slice(i, i + 14).join('\n');
			if (!/ledger(Mark|Parts)\(/.test(next)) bare.push(`${f.slice(root.length)}:${i + 1}: ${l.trim()}`);
		});
	}
	console.log(`   ${sites} writes in ${files.length} server files`);
	ok(bare.length === 0, `every server write to cash or savings has a ledger mark right after it${bare.length ? `:\n     ${bare.join('\n     ')}` : ''}`);
}

console.log(`\nledger-rules: ${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
