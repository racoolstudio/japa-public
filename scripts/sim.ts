/**
 * Plays a bot through Act 1 to measure how long a run takes.
 * pnpm sim [dest] [route] [start] [career] [seed] [policy]
 *   greedy by default: a session every 2 hours, works until energy runs out
 *   policy homebody      greedy, plus Japa Home (HOME-SPEC §9): the starter kit (mattress, fan, lamp, net) once cash
 *                        passes ₦60k, the comfortable kit (bed, gas cooker, fridge, gen, curtains) once it passes ₦600k
 *   policy landlord      greedy, plus Japa Houses (PROPERTY-SPEC §7): buys a Lagos self-con once cash passes ₦2.5M, lets it
 *                        through the agent, takes the first applicant; reports the property P&L (advance, rent, dues, mark)
 *   HOME_RESERVE=20000   homebody keeps this much naira for food instead of spending down to the last kobo
 *   CASUAL=1             a casual player: a session every 3 hours (GAP_H), 2 shifts a session (SHIFTS), a nap when tired
 *   GAP_H=4 SHIFTS=1     tune the casual model
 *   CRN=1                common random numbers: each action type draws from its own stream (see streamFor)
 *   each run prints `applied=<day>`: when it first applied for the visa, before the Monday/Thursday drops round it
 * pnpm sim home        the HOME-SPEC §11 gate: homebody vs greedy, uk study hustler techbro, CRN on; exits 1 if the worst of
 *                      seeds 1-5 is above +10 %. Seeds 6-12 and the 12-seed means are reported (SEEDS=n to change).
 * pnpm sim casual      the casual matrix: every start and route, 3 seeds, days to japa. The gate (SIM-SPEC §1.9): the median within
 *                      ±10 % of 21.1 days and the mean within ±10 % of 19.76 (BASELINE=n, BASELINE_MEAN=n), and (CITY-ALIVE §13)
 *                      the mean within ±5 % of today's 19.90 (NOW_MEAN=n); prints fares as a
 *                      share of earnings and trips per bot-day.
 *   NOTRAVEL=1         every action runs anywhere (ctx.anywhere) and the bots keep their pre-travel habits: reproduces the
 *                      pre-travel numbers exactly (median 21.1, mean 19.76), which proves the travel harness is clean
 *   travel (default)   every bot action goes through engine actWithGo(…, 'auto'): it travels to the action's place first and pays
 *                      the fare, like a player's one-tap go-and-do (SIM-SPEC §1.9)
 * pnpm sim landlord    greedy vs landlord, seeds 1-5, CRN on: the japa delay and the P&L; then the measured §2.7 yield table
 *                      (every catalog home let through the agent for 52 Saturdays). A report, no gate.
 * LOTS=0              (any mode) the lot registry is ignored: every city as before CITY-ALIVE, the harness check for lots
 * pnpm sim tasks       WORK-SPEC §5.7 G-TASK (advisory): the casual matrix over 5 seeds (SEEDS=n), CRN=1, once with TASKS=none and
 *                      once per task policy (all, keen, casual; or TASKS=<policy> for one), paired per run; prints the mean fly
 *                      day and the mean applied= day of each arm, tasks, stars, tips and early promotions. Exits 1 when
 *                      |all − none| > 0.995 days. LATE_H=3 instead compares the late-settle fix against LATEFIX=0 (both
 *                      TASKS=none, every shift settled LATE_H hours late): a report, no pass mark.
 *   TASKS=none|all|keen|casual   (a single run) the bot's task policy (§6.15); unset: no task code is ever loaded or called
 *   LATE_H=n             (a single run) settle every shift n hours after it ends instead of 1 ms after
 *   LATEFIX=0            (a single run) the old late judging (ctx.lateSettleOff): at the late tick, after the rent loop
 * pnpm sim checks      exploit regressions: no money printer survives (exits 1 on failure). City-alive lots: a lot spender's
 *                      28 days against its twin (less money, one check-up-key top-up a day at most), fares to lots as quoted,
 *                      nothing at a lot pays money, a crime at a lot takes what it takes at its venue. Japa Houses: lease cycling (20
 *                      moves, and at the Saturday boundary), the golden migration, short round trips, the FX sawtooth, repair /
 *                      perfect / receipt, the advance then a sale or an own-use notice, the rent cap, net worth after a buy,
 *                      the pressure floor. The long versions are in scripts/property-rules.ts.
 */
import { act, actWithGo, energyCap, fmtMoney, newPlayer, tick, travelTo, tripNeeded, localCost, fixturesFor, lagosWeek, toNaira, type Ctx } from '../src/lib/game/engine';
import { autoMode, isPlace, nearestOf, needsAt, quoteMode, roadKm } from '../src/lib/game/location';
import { LOT_SERVICES, lotOffer, lotOpen, lotsOf, lotsWith, setLotsOff } from '../src/lib/game/lots';
import { PLACES } from '../src/lib/game/places';
import { lagosDay as lagosDayOf } from '../src/lib/game/money';
import { ABROAD_FOOD, CRIMES } from '../src/lib/game/config';
import { buyQuote, freeUnit, housePressure, listingPrice, listingsFor, quickSale, unitRent, valueOf } from '../src/lib/game/houses';
import { pofCheck, POF_RULES } from '../src/lib/game/funds';
import { LEDGER_KINDS, ledgerMark, ledgerOpen, ledgerPending, ledgerTake } from '../src/lib/game/ledger';
import { cookerOf, rankOf } from '../src/lib/game/room';
import { fxRate, hash32, nextRentDue } from '../src/lib/game/money';
import { ABROAD_JOBS, ABROAD_HOUSING, HOUR, INTERVIEW_QUESTIONS, NG_JOBS, ROUTES, DESTS, LAND, WEEK_MS, HOME_CATALOG, homePrice, PROPERTIES, QUIRKS, TENANT_TYPES, TRANSPORT } from '../src/lib/game/config';
const ABROAD_HOUSING_RENT = (city: keyof typeof ABROAD_HOUSING, shell: string) => ABROAD_HOUSING[city][shell]?.rent ?? 0;
import { GameError, isNgCity, type City, type Currency, type Dest, type PlayerState, type Route, type StartKey } from '../src/lib/game/types';

// calibration only (SIM-SPEC §1.9): try another TRANSPORT.k without editing config.ts; the shipped value lives in config.ts
if (process.env.TRANSPORT_K) TRANSPORT.k = Number(process.env.TRANSPORT_K);
// calibration only: try another UK proof-of-funds hold (days) without editing funds.ts; the shipped value lives in funds.ts
if (process.env.POF_HOLD_DAYS) POF_RULES.uk.holdMs = Number(process.env.POF_HOLD_DAYS) * 24 * HOUR;
// CITY-ALIVE §13: LOTS=0 ignores the lot registry (every city as before lots), which proves the harness change is clean; the
// children of `casual`, `home` and `landlord` inherit it through the environment
if (process.env.LOTS === '0') setLotsOff(true);

if (process.argv[2] === 'checks') {
	const t0 = Date.UTC(2026, 9, 7, 8);
	// these checks are about money, not where you stand: no place check (SIM-SPEC §1.6); the travel checks below use `here`
	const ctx = (now = t0): Ctx => ({ now, rng: Math.random, timeScale: 1, betSalt: 'sim-checks-salt', anywhere: true });
	const here = (now = t0): Ctx => ({ now, rng: Math.random, timeScale: 1, betSalt: 'sim-checks-salt' });
	const fresh = (patch: Partial<PlayerState> = {}) => Object.assign({ id: 1, ...newPlayer(1, 'bot', 'uncle', t0) } as PlayerState, patch);
	const refused = (p: PlayerState, a: Parameters<typeof act>[1]) => {
		try {
			act(p, a, ctx());
			return false;
		} catch (e) {
			if (!(e instanceof GameError)) throw e;
			return true;
		}
	};
	const fails: string[] = [];
	const expect = (ok: boolean, what: string) => {
		console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
		if (!ok) fails.push(what);
	};
	// land: buying then selling straight away never profits, whatever the account's age
	for (const weeks of [0, 1, 10, 52, 200]) {
		const p = fresh({ cash: LAND.price * 20, createdAt: t0 - weeks * WEEK_MS });
		act(p, { type: 'buyLand', count: 20 }, ctx());
		act(p, { type: 'sellLand', count: 20 }, ctx());
		expect(p.cash < LAND.price * 20, `land buy+sell at once loses money (${weeks}-week-old account)`);
	}
	// football: no pick returns ₦1 or more per ₦1 over 20,000 days
	const back = { home: 0, draw: 0, away: 0 };
	let n = 0;
	for (let day = 20_000; day < 40_000; day++) for (const fx of fixturesFor(day, 'sim-checks-salt')) {
		n++;
		for (const k of ['home', 'draw', 'away'] as const) if (fx.result === k) back[k] += fx.odds[k];
	}
	for (const k of ['home', 'draw', 'away'] as const) expect(back[k] / n < 1, `betting ${k} every match returns ${(back[k] / n).toFixed(3)} per ₦1`);
	// Wave 0.2: whatever the dice and the stakes, nobody is ever more than ₦250,000 down in a Lagos day between the casino
	// and JapaBet, and nobody spins through a cool-off (200 adults, 120 random tries each, 09:00 to 13:00 Lagos)
	{
		let worst = 0;
		let cooled = 0;
		let spins = 0;
		let breached = 0;
		for (let s = 0; s < 200; s++) {
			const g = fresh({ cash: 5_000_000 * 100, vibes: 60, loan: null, cooldowns: { adultAt: 0 } });
			const start = g.cash;
			let run = 0;
			let coolUntil = 0;
			for (let i = 0; i < 120; i++) {
				const now = t0 + i * 2 * 60_000;
				const c: Ctx = { now, rng: Math.random, timeScale: 1, betSalt: 'sim-checks-salt', anywhere: true };
				const casino = Math.random() < 0.7;
				const stake = Math.round((casino ? 1_000 : 100) + Math.random() * (casino ? 99_000 : 99_900)) * 100;
				const before = g.cash;
				try {
					if (casino) act(g, { type: 'casino', stake }, c);
					else act(g, { type: 'bet', fixture: Math.floor(Math.random() * 2), pick: (['home', 'draw', 'away'] as const)[Math.floor(Math.random() * 3)], stake }, c);
				} catch (e) {
					if (!(e instanceof GameError)) throw e;
					if (now < coolUntil && /Three losses/.test((e as Error).message)) cooled++;
					continue;
				}
				if (casino) {
					spins++;
					if (now < coolUntil) breached++;
					run = g.cash < before ? run + 1 : 0;
					if (run >= 3) {
						coolUntil = now + 30 * 60_000;
						run = 0;
					}
				}
				worst = Math.max(worst, start - g.cash);
			}
		}
		expect(worst <= 250_000 * 100, `the most anyone was down in a day: ₦${(worst / 100).toLocaleString()} (cap ₦250,000)`);
		expect(breached === 0 && cooled > 0, `${spins} spins, none during a cool-off (${cooled} refused for it)`);
	}
	// money that changes currency
	const ready = (p: PlayerState) => {
		p.passport = 'ok';
		p.plan = { dest: 'uk', route: 'study', hasOffer: true, offerApps: 1, depositPaid: true, visa: 'granted', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0.9, inPool: false, nextDrawAt: null, draws: 0, ticket: true, interviewQ: null };
	};
	const onShift = fresh({ cash: 90_000 * 100, job: 'pos', vibes: 80 });
	ready(onShift);
	onShift.shift = { job: 'pos', startedAt: t0, endsAt: t0 + HOUR, pay: 5_500 * 100, partTime: false, cur: 'NGN' };
	expect(refused(onShift, { type: 'fly' }), 'cannot fly in the middle of a naira shift');
	const abroad = fresh({ phase: 'abroad', currency: 'GBP', city: 'london', housing: 'shared' });
	expect(refused(abroad, { type: 'borrow' }), "uncle's naira loan cannot be taken abroad");
	expect(refused(abroad, { type: 'bet', fixture: 1, pick: 'home', stake: 10_000 }), 'no naira bets placed abroad');
	// prophecies do not stack
	const prophet = fresh({ cash: 1_000_000 * 100 });
	act(prophet, { type: 'choosePlan', dest: 'ca', route: 'study' }, ctx());
	for (let i = 0; i < 5; i++) {
		prophet.energy = 100;
		refused(prophet, { type: 'hustle', key: 'prophecy' });
	}
	expect(prophet.plan?.oddsBonus === 2, `five prophecies give +2, not +10 (got ${prophet.plan?.oddsBonus})`);
	// Japa Home review fixes (the long versions are in .qa/homeengine/review-fixes.ts)
	const tenant = (housing: string, cash: number, kit: string[]) => {
		const p = fresh({ cash: 5_000_000 * 100, loan: null });
		act(p, { type: 'move', key: housing }, ctx());
		act(p, { type: 'homeEdit', rev: p.rooms.lagos!.rev, ops: kit.map((key, i) => ({ op: 'buy' as const, tmp: -(i + 1), key })) }, ctx());
		p.rooms.lagos!.fuelPaidUntil = t0 - 1;
		Object.assign(p, { cash, savings: 0, rentDueAt: t0 + HOUR, lastTickAt: t0 });
		// the advance would cover this Saturday (PROPERTY-SPEC §2.1): these checks are about a Saturday that is due
		p.leases.lagos!.paidUntil = t0 + HOUR;
		return p;
	};
	const faceme = tenant('facemeface', 7_000 * 100, ['gen', 'fridge']);
	tick(faceme, ctx(t0 + 2 * HOUR));
	expect(faceme.housing === 'facemeface' && faceme.cash === 4_000 * 100, `fuel never evicts: ₦7k cash pays ₦3k rent first, the gen goes dry (cash ${faceme.cash / 100})`);
	faceme.cash = 7_000 * 100; // covers the ~₦5k of fuel left this week, but not that and ₦3k of rent
	tick(faceme, ctx(t0 + 2 * HOUR + 24 * HOUR));
	expect(faceme.cash === 7_000 * 100, "a dry gen is never refuelled out of Saturday's rent");
	faceme.cash = 20_000 * 100;
	tick(faceme, ctx(t0 + 2 * HOUR + 48 * HOUR));
	const paid = 20_000 * 100 - faceme.cash;
	expect(paid > 0 && paid < 6_000 * 100 && faceme.rooms.lagos!.fuelPaidUntil === faceme.rentDueAt, `cash back: refuelled pro rata (₦${paid / 100} of ₦6,000) until rent day`);
	const sunny = tenant('selfcon', 100_000 * 100, ['gen', 'solar', 'fridge']);
	tick(sunny, ctx(t0 + 2 * HOUR));
	expect(sunny.cash === (100_000 - 8_000) * 100, `gen + solar that carries everything: no fuel charged (paid ₦${(100_000 * 100 - sunny.cash) / 100})`);
	const sleeper = tenant('selfcon', 1_000_000 * 100, ['bed']);
	const bed = sleeper.pieces.find((c) => c.key === 'bed')!;
	const bedAt = bed.at!;
	const full = (sleeper.energy = energyCap(sleeper));
	act(sleeper, { type: 'homeEdit', rev: sleeper.rooms.lagos!.rev, ops: [{ op: 'box', id: bed.id }] }, ctx());
	const boxedCap = energyCap(sleeper);
	act(sleeper, { type: 'homeEdit', rev: sleeper.rooms.lagos!.rev, ops: [{ op: 'place', id: bed.id, at: bedAt }] }, ctx());
	expect(boxedCap === full - 10 && sleeper.energy === full, `boxing the bed for a moment keeps your energy (${full} -> cap ${boxedCap} -> ${sleeper.energy})`);
	// Japa Houses (PROPERTY-SPEC §7 sim checks 5 and 7; the full set is scripts/property-rules.ts)
	{
		// lease cycling, 20 moves: cash only goes down, cycle on cycle (refunds never beat what the next lease costs)
		const cyc = fresh({ cash: 5_000_000 * 100, loan: null });
		let last = cyc.cash, down = true;
		for (let i = 0; i < 20; i++) {
			act(cyc, { type: 'move', key: i % 2 ? 'miniflat' : 'facemeface' }, ctx(t0 + i * 60_000));
			if (i % 2) {
				down &&= cyc.cash < last;
				last = cyc.cash;
			}
		}
		expect(down, `lease cycling: 20 moves, cash only goes down (₦${(5_000_000 * 100 - cyc.cash) / 100} spent)`);
		// lease cycling at the Saturday boundary: the days before the first Saturday are free (PROPERTY-SPEC §2.1) on a first
		// lease, so a player who ended the lease just before the first uncovered Saturday and signed again just after it got a
		// free week every cycle (up to 20 % off with the Colonel; half rent abroad, exploits review finding 1). Signing again in
		// a city within LEASE.resignMs of giving up a lease there now pays the days till Saturday: cycling always costs more.
		const quiet = (now: number): Ctx => ({ now, rng: () => 0.99, timeScale: 1, betSalt: 'sim-checks-salt', anywhere: true });
		const cycleCost = (city: 'lagos' | 'abuja', key: string, every: number, pid: number) => {
			const S0 = nextRentDue(t0);
			// the same housing for both: from just after Saturday S0 to just before Saturday S0 + H weeks
			const H = every * Math.floor(12 / every);
			const stay = Object.assign({ id: pid, ...newPlayer(1, 'bot', 'uncle', t0, city) } as PlayerState, { cash: 5_000_000 * 100, loan: null, lastTickAt: S0 + 60_000, rentDueAt: S0 + WEEK_MS });
			const cyc2 = structuredClone(stay);
			act(stay, { type: 'move', key }, quiet(S0 + 60_000));
			for (let w = 1; w < H; w++) tick(stay, quiet(S0 + w * WEEK_MS + 60_000));
			tick(stay, quiet(S0 + H * WEEK_MS - 60_000));
			act(stay, { type: 'endLease', city }, quiet(S0 + H * WEEK_MS - 60_000));
			for (let c = 0; c < H / every; c++) {
				const S = S0 + c * every * WEEK_MS;
				tick(cyc2, quiet(S + 60_000));
				act(cyc2, { type: 'move', key }, quiet(S + 60_000));
				for (let w = 1; w < every; w++) tick(cyc2, quiet(S + w * WEEK_MS + 60_000));
				tick(cyc2, quiet(S + every * WEEK_MS - 60_000));
				act(cyc2, { type: 'endLease', city }, quiet(S + every * WEEK_MS - 60_000));
			}
			return { stay: 5_000_000 * 100 - stay.cash, cycle: 5_000_000 * 100 - cyc2.cash, weeks: H };
		};
		for (const [city, key, every, rent] of [['lagos', 'facemeface', 3, 3_000], ['abuja', 'kubwa', 3, 4_000], ['lagos', 'selfcon', 5, 8_000]] as const) {
			let stay = 0, cycle = 0, weeks = 0;
			for (let pid = 1; pid <= 12; pid++) {
				const r = cycleCost(city, key, every, pid * 7);
				stay += r.stay;
				cycle += r.cycle;
				weeks += r.weeks;
			}
			const save = (stay - cycle) / stay;
			expect(save < 0, `Saturday-boundary cycling, ${key} (₦${rent.toLocaleString('en-NG')}/wk, a new lease every ${every} weeks, 12 players): ${save >= 0 ? 'saves' : 'costs'} ${(Math.abs(save) * 100).toFixed(1)} % of what staying costs (₦${Math.round(stay / weeks / 100)}/wk vs ₦${Math.round(cycle / weeks / 100)}/wk)`);
		}
		// abroad, where unused weeks come back in full: notice on Friday night, the same studio again on Saturday morning
		for (const status of ['worker', 'student'] as const)
			for (const every of [1, 2, 3]) {
				const S0 = nextRentDue(t0);
				const base = Object.assign({ id: 77, ...newPlayer(1, 'bot', 'uncle', t0, 'lagos') } as PlayerState, { phase: 'abroad', city: 'london', homeCity: 'lagos', currency: 'GBP', housing: 'couch', status, cash: 50_000 * 100, savings: 0, loan: null, rooms: {}, leases: {}, lastTickAt: S0 + 60_000, rentDueAt: S0 + WEEK_MS }) as PlayerState;
				tick(base, quiet(S0 + 60_000));
				const stay = structuredClone(base);
				const cyc = structuredClone(base);
				act(stay, { type: 'move', key: 'studio' }, quiet(S0 + 120_000));
				act(cyc, { type: 'move', key: 'studio' }, quiet(S0 + 120_000));
				const H = 12;
				for (let w = 1; w <= H; w++) {
					const fri = S0 + w * WEEK_MS - 2 * HOUR;
					tick(stay, quiet(fri));
					tick(cyc, quiet(fri));
					const cycle = w % every === 0 && w < H;
					if (cycle) act(cyc, { type: 'endLease', city: 'london' }, quiet(fri));
					tick(stay, quiet(S0 + w * WEEK_MS + 60_000));
					tick(cyc, quiet(S0 + w * WEEK_MS + 60_000));
					if (cycle) act(cyc, { type: 'move', key: 'studio' }, quiet(S0 + w * WEEK_MS + 120_000));
				}
				const cost = (q: PlayerState) => 50_000 * 100 - q.cash;
				expect(cost(cyc) > cost(stay), `abroad cycling (${status}, the £320 studio, a new lease every ${every} week${every > 1 ? 's' : ''}): £${cost(cyc) / 100} vs staying £${cost(stay) / 100} over ${H} weeks`);
			}
		// golden migration: an old save (Lagos self-con, a kept Kubwa room) pays exactly ₦8,000 + ₦4,000 on its first Saturday
		const old = fresh({ cash: 100_000 * 100, loan: null, housing: 'selfcon', homes: { abuja: 'kubwa' }, rentDueAt: t0 + HOUR, lastTickAt: t0 }) as unknown as Record<string, unknown>;
		for (const k of ['leases', 'props', 'residence', 'nextPropId', 'nextTenantId', 'held', 'rentPaidNaira', 'badTenantUntil']) delete old[k];
		const s = old as unknown as PlayerState;
		tick(s, ctx(t0 + 2 * HOUR));
		expect(s.cash === (100_000 - 8_000 - 4_000) * 100, `golden migration: the first Saturday charges ₦8,000 + ₦4,000 as before (cash ₦${s.cash / 100})`);
	}
	// Japa Houses owning and letting (PROPERTY-SPEC §7 sim checks 1-4, 6, 8; the long versions are in scripts/property-rules.ts)
	{
		const DAYMS = 24 * HOUR;
		// 1. a short round trip always loses: news off, every quirk, every start over 104 weeks, holds of 3 days to 2 weeks
		let best = 0;
		for (let d = 0; d < 104 * 7; d++)
			for (const [qk, q] of Object.entries(QUIRKS))
				for (const key of Object.keys(PROPERTIES)) {
					const city = PROPERTIES[key].city;
					const t = t0 + d * DAYMS;
					const cost = listingPrice({ key, city, cond: q.cond[1], quirk: qk }, t) * 1.07;
					for (let h = 3; h <= 14; h++) best = Math.max(best, (valueOf({ key, city, condition: q.cond[1] }, t + h * DAYMS) * 0.95) / cost);
				}
		expect(best < 1, `property round trips, every quirk × 104 weeks × 3-14 days: always a loss (best sale/cost ${best.toFixed(4)})`);
		// 1b. the FX sawtooth alone never pays (the index is the cyclic FX trend ^ β: it climbs for 26 days, then resets).
		// Buy at any moment of two FX cycles, hold empty from 3 days to 8 weeks (dues and condition decay every Saturday,
		// a receipt perfected for 5 % first), sell: a loss for every quirk in every city. Rent is the only way a house pays.
		{
			let worst = 0, at = '';
			for (const key of ['lagos.yaba', 'abuja.wuse', 'ph.gra']) {
				const city = PROPERTIES[key].city;
				for (const [qk, q] of Object.entries(QUIRKS)) {
					const cond0 = q.cond[1];
					for (let st = 0; st < 56 * 4; st++) {
						const tb = t0 + st * 6 * HOUR;
						const price = listingPrice({ key, city, cond: cond0, quirk: qk }, tb);
						const cost = price + Math.round(price * 0.07) + (q.title === 'receipt' ? Math.round(valueOf({ key, city, condition: cond0 }, tb) * 0.05) : 0);
						let sat = nextRentDue(tb), cond = cond0, dues = 0;
						for (let h = 72; h <= 56 * 24; h += 12) {
							const ts = tb + h * HOUR;
							for (; sat <= ts; sat += WEEK_MS) {
								dues += Math.round(valueOf({ key, city, condition: cond }, sat) * 0.0005);
								cond -= 1;
							}
							const r = (Math.round(valueOf({ key, city, condition: cond }, ts) * 0.95) - dues) / cost;
							if (r > worst) [worst, at] = [r, `${qk} ${key}, held ${(h / 24).toFixed(1)} days`];
						}
					}
				}
			}
			expect(worst < 1, `the FX sawtooth alone never pays: every quirk, any start in two FX cycles, empty holds of 3 days to 8 weeks lose (best sale/cost ${worst.toFixed(4)}: ${at})`);
		}
		// 2. repair then sell, perfect then sell: both lose
		const p = fresh({ cash: 50_000_000 * 100, loan: null });
		const W = lagosWeek(t0);
		const l = listingsFor('lagos', W).findIndex((x) => x.quirk !== 'receiptOnly');
		const c0 = p.cash;
		act(p, { type: 'buyHome', city: 'lagos', week: W, listing: l }, ctx());
		const x = p.props[0];
		act(p, { type: 'repairHome', prop: x.id }, ctx(t0 + 4 * DAYMS));
		if (x.title === 'deed') act(p, { type: 'perfectTitle', prop: x.id }, ctx(t0 + 4 * DAYMS));
		x.titleReadyAt = null;
		act(p, { type: 'sellHome', prop: x.id }, ctx(t0 + 4 * DAYMS));
		expect(p.cash < c0, `buy, repair, perfect, sell: a loss (₦${(c0 - p.cash) / 100})`);
		// 3. the advance then a sale: the quick sale falls by the whole unused advance
		const q = fresh({ cash: 50_000_000 * 100, loan: null });
		act(q, { type: 'buyHome', city: 'lagos', week: W, listing: l }, ctx());
		const y = q.props[0];
		y.units[0].tenant = { id: 1, type: 'banker', name: 'Tolu', look: 1, src: [W, 0], rent: 9_000 * 100, since: t0, paidUntil: q.rentDueAt + 8 * WEEK_MS, paid: 72_000 * 100, ends: q.rentDueAt + 15 * WEEK_MS, arrears: 0, mood: 60, notice: null, rise: null, signals: [] };
		const without = { ...y, units: [{ label: 'x', tenant: null }] };
		expect(quickSale(without, t0, undefined, q.rentDueAt) - quickSale(y, t0, undefined, q.rentDueAt) === 72_000 * 100, 'the quick sale falls by the tenant\'s unused advance');
		// 2b. a receipt-only house cannot be sold until its title is perfected
		{
			let wk = W, li = -1;
			while ((li = listingsFor('lagos', wk).findIndex((z) => z.quirk === 'receiptOnly')) < 0) wk++;
			const tw = t0 + (wk - W) * WEEK_MS;
			const rc = fresh({ cash: 50_000_000 * 100, loan: null, rentDueAt: nextRentDue(tw), lastTickAt: tw });
			act(rc, { type: 'buyHome', city: 'lagos', week: wk, listing: li }, ctx(tw));
			let why = '';
			try {
				act(rc, { type: 'sellHome', prop: rc.props[0].id }, ctx(tw + 4 * DAYMS));
			} catch (e) {
				if (e instanceof GameError) why = e.message;
			}
			expect(rc.props[0]?.title === 'receipt' && /No buyer touches a receipt/.test(why), `a receipt-only house cannot be sold until perfected ("${why}")`);
		}
		// 3b. the advance, then an own-use notice: the advance goes back at serving, so the landlord nets ≤ −(finder fee + lawyer)
		{
			const cts = (now: number): Ctx => ({ now, rng: () => 0.99, timeScale: 2000, betSalt: 'sim-checks-salt', anywhere: true });
			const o = fresh({ cash: 50_000_000 * 100, loan: null });
			act(o, { type: 'buyHome', city: 'lagos', week: W, listing: l }, cts(t0));
			const z = o.props[0];
			act(o, { type: 'listHome', prop: z.id, ask: 100, rules: [], manager: 'agent' }, cts(t0));
			let tt = t0;
			while (!z.applicants.length && tt < t0 + DAYMS) tick(o, cts((tt += 5_000)));
			const c1 = o.cash;
			act(o, { type: 'pickTenant', prop: z.id, seed: z.applicants[0].seed }, cts(tt));
			const unit = z.units.findIndex((u) => u.tenant);
			const fee = Math.round(z.units[unit].tenant!.paid * 0.1);
			act(o, { type: 'tenant', prop: z.id, unit, do: 'notice' }, cts(tt + 1));
			expect(o.cash - c1 <= -fee - 15_000 * 100, `advance, then an own-use notice: the landlord nets ₦${(o.cash - c1) / 100} ≤ −(finder fee ₦${fee / 100} + lawyer ₦15,000)`);
		}
		// 4. tenant rent never above market × 1.75
		let cap = true;
		for (const key of Object.keys(PROPERTIES)) for (const type of Object.keys(TENANT_TYPES)) {
			const z = { ...y, key, city: PROPERTIES[key].city, shell: PROPERTIES[key].shell, ask: 130 as const, condition: 100 };
			if (unitRent(q, z, type) > (homeRent(key) * 1.75)) cap = false;
		}
		expect(cap, 'tenant rent ≤ market × 1.75 at the top ask');
		// 6. net worth after a buy = before − (7 % + 5 %) of the price, ± rounding
		const r = fresh({ cash: 50_000_000 * 100, loan: null });
		const lq = listingsFor('lagos', W).find((x) => x.quirk === 'standard');
		if (lq) {
			const bq = buyQuote(r, lq, t0);
			const before = r.cash;
			act(r, { type: 'buyHome', city: 'lagos', week: W, listing: lq.i }, ctx());
			const drop = before - (r.cash + r.props[0].mark);
			expect(Math.abs(drop - Math.round(bq.price * 0.07) - Math.round(bq.price * 0.05)) <= 2, `net worth after a buy falls by 7 % + 5 % of the price (₦${drop / 100})`);
		}
		// 8. Mummy and Uncle Bayo never take family pressure below × 0.8
		const s = fresh();
		s.props = [{ ...y, use: 'mummy' }, ...[1, 2, 3, 4].map((i) => ({ ...y, id: 10 + i, use: 'let' as const, manager: 'family' as const }))];
		expect(housePressure(s) >= 0.8, `Mummy plus Bayo stacks stop at × 0.8 (× ${housePressure(s).toFixed(3)})`);
	}
	// Japa Sim (SIM-SPEC §1.11): no money printer through travel
	{
		// a round trip only ever costs: every mode, every Lagos place and back
		const rt = fresh({ cash: 1_000_000 * 100, energy: 100, loan: null });
		let printer = false;
		for (const to of ['ojuelegba', 'buka', 'marina', 'elegushi', 'viewingCentre']) {
			for (const mode of ['walk', 'bike', 'bus', 'ride'] as const) {
				const before = rt.cash + rt.savings;
				try {
					act(rt, { type: 'go', to, mode }, here());
					act(rt, { type: 'go', to: 'home', mode }, here());
				} catch (e) {
					if (!(e instanceof GameError)) throw e;
				}
				rt.energy = 100;
				if (rt.cash + rt.savings > before) printer = true;
			}
		}
		expect(!printer && rt.at === 'home', 'go and come back never adds money, in any mode');
		// a refused go-and-do costs nothing: cash, energy and place stay
		const rf = fresh({ cash: 20_000 * 100, energy: 60, loan: null });
		const snap = JSON.stringify(rf);
		let refusedTrip = false;
		try {
			actWithGo(rf, { type: 'leisure', key: 'golf' }, here(), 'auto');
		} catch (e) {
			if (!(e instanceof GameError)) throw e;
			refusedTrip = true;
		}
		expect(refusedTrip && JSON.stringify(rf) === snap, 'golf you cannot afford: no trip, no fare, nothing changes');
		// the fare is paid from cash only: savings never pay for a ride
		const sv = fresh({ cash: 100 * 100, savings: 1_000_000 * 100, loan: null });
		expect(refused(sv, { type: 'go', to: 'marina', mode: 'ride' }) && sv.savings === 1_000_000 * 100, 'savings do not pay fares');
		// leaving work is never a way to be paid more: the shift settles with the early cut
		const sh = fresh({ cash: 10_000 * 100, job: 'pos', vibes: 80, loan: null });
		actWithGo(sh, { type: 'work' }, here(t0 + 60_000), 'auto');
		const c0 = sh.cash;
		act(sh, { type: 'go', to: 'buka', mode: 'bus' }, here(t0 + 120_000));
		expect(!sh.shift && sh.cash - c0 < 5_000 * 100, `leaving work settles the shift early with a cut (+₦${(sh.cash - c0) / 100} on a ₦5,000 shift)`);
	}
	// CITY-ALIVE §13: lots add places to do things, never money (skipped with LOTS=0: there are no lots)
	if (process.env.LOTS !== '0') {
		const CUR: Record<City, Currency> = { lagos: 'NGN', abuja: 'NGN', ph: 'NGN', london: 'GBP', toronto: 'CAD', houston: 'USD' };
		const ALL: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
		/** a player living in `city` (Nigeria: a fresh start there; abroad: landed, a shared room) */
		const resident = (city: City, patch: Partial<PlayerState> = {}): PlayerState =>
			isNgCity(city)
				? Object.assign({ id: 1, ...newPlayer(1, 'bot', 'uncle', t0, city) } as PlayerState, { loan: null, cash: 5_000_000 * 100, energy: 80, lastTickAt: t0 }, patch)
				: fresh({ phase: 'abroad', city, currency: CUR[city], housing: 'shared', cash: 50_000 * 100, energy: 80, loan: null, lastTickAt: t0, ...patch });
		const serverCtx = (city: City, now: number, rng = () => 0.5): Ctx => ({ now, rng, timeScale: 1, betSalt: 'sim-checks-salt', placeIds: PLACES[city].map((x) => x.id) });
		const firstOpen = (lot: Parameters<typeof lotOpen>[0]) => {
			for (let h = 0; h < 7 * 24; h++) if (lotOpen(lot, t0 + h * HOUR)) return t0 + h * HOUR;
			return null;
		};

		// 1. a lot spender: a casual POS agent's 28 days in Lagos (a session every 3 h, 08-23, food under 45, a bath under 40
		// hygiene, a nap under 30⚡, two shifts) who also buys every lot service whenever its cooldown allows, and tries the
		// hospital check-up straight after the meds; the twin lives the same days as the plain bot. Quiet dice (0.99): no events.
		// Enough cash (₦500,000) that neither ever goes hungry, so the only difference is the services and what they give
		// gate (attacker's review): the same life for five Lagos jobs, and a third bot with the best existing routine, one
		// fresh cut a Lagos day at the salon venue (venues only). The services give vibes, and vibes keep a bot above
		// WORK_MIN_VIBES for more shifts, as the fresh cut does; lots must never beat that routine by more than 5 %.
		const life = (spender: boolean | 'freshcut', job = 'pos') => {
			const quiet = (now: number): Ctx => ({ now, rng: () => 0.99, timeScale: 1, betSalt: 'sim-checks-salt', placeIds: PLACES.lagos.map((x) => x.id) });
			const p = resident('lagos', { cash: 500_000 * 100, job, vibes: 80, items: [...(NG_JOBS[job]?.needs ?? [])] });
			const topUps = new Map<number, number>();
			let services = 0, shiftsDone = 0, cutDay = -1;
			const run = (a: Parameters<typeof act>[1], now: number) => {
				try {
					actWithGo(p, a, quiet(now), 'auto');
					return true;
				} catch (e) {
					if (!(e instanceof GameError)) throw e;
					return false;
				}
			};
			const topUp = (now: number) => topUps.set(lagosDayOf(now), (topUps.get(lagosDayOf(now)) ?? 0) + 1);
			for (let now = t0; now < t0 + 28 * 24 * HOUR; now += 3 * HOUR) {
				const hour = (new Date(now).getUTCHours() + 1) % 24;
				if (hour < 8 || hour > 23) continue;
				tick(p, quiet(now));
				if (p.phase !== 'ng') break;
				for (let n = 0; p.belle < 45 && n < 3; n++) if (!run({ type: 'eat', key: 'mamaput' }, now)) break;
				if (p.hygiene < 40) run({ type: 'leisure', key: 'bathe' }, now);
				if (spender === 'freshcut' && cutDay !== lagosDayOf(now) && run({ type: 'leisure', key: 'freshcut' }, now)) cutDay = lagosDayOf(now);
				if (spender === true) {
					for (const use of ['meds', 'groom', 'wash'] as const) {
						const at = lotsWith('lagos', 'service', use, now);
						if (!at.length || (p.cooldowns[LOT_SERVICES[use].cooldownKey] ?? 0) > now) continue;
						// the nearest seller, as the bot meets lots (nearestOf); a refusal costs nothing
						if (run({ type: 'lotUse', lot: nearestOf(p, at), use }, now)) {
							services++;
							if (LOT_SERVICES[use].cooldownKey === 'checkup') topUp(now);
						}
						// and the check-up straight after: the shared key must refuse it the same day
						if (use === 'meds' && run({ type: 'leisure', key: 'checkup' }, now)) topUp(now);
					}
				}
				if (p.energy < 30) run({ type: 'rest' }, now);
				for (let s = 0; s < 2; s++) {
					if (!run({ type: 'work' }, now)) break;
					shiftsDone++;
					if (p.shift) {
						now = p.shift.endsAt + 1;
						tick(p, quiet(now));
					}
				}
			}
			return { p, services, shiftsDone, maxTopUps: Math.max(0, ...topUps.values()), topUpDays: topUps.size };
		};
		const sp = life(true), tw = life(false);
		const worth = (x: PlayerState) => x.cash + x.savings;
		expect(sp.services > 20 && worth(sp.p) < worth(tw.p), `lot spender (POS agent), 28 Lagos days: ${sp.services} lot services, ${sp.shiftsDone} shifts, ends with ${fmtMoney(worth(sp.p), 'NGN')} against ${fmtMoney(worth(tw.p), 'NGN')} (${tw.shiftsDone} shifts) without them`);
		expect(sp.maxTopUps <= 1 && tw.maxTopUps <= 1, `lot spender: at most one check-up-key top-up a Lagos day (most in a day ${sp.maxTopUps}, on ${sp.topUpDays} days; twin ${tw.maxTopUps})`);
		for (const job of ['pos', 'waiter', 'banker', 'accountant', 'techbro']) {
			const L = life(true, job), T = life(false, job), F = life('freshcut', job);
			const r = worth(L.p) / worth(F.p);
			expect(r <= 1.05 && L.maxTopUps <= 1, `lot spender as ${job}: ${fmtMoney(worth(L.p), 'NGN')} (${L.shiftsDone} shifts) against a daily fresh cut ${fmtMoney(worth(F.p), 'NGN')} (${F.shiftsDone}) and plain ${fmtMoney(worth(T.p), 'NGN')} (${T.shiftsDone}): ${((r - 1) * 100).toFixed(1)} % over the best venue routine (limit +5 %)`);
		}

		// 2. trips to lots charge the quoted fare (every 9th lot of each city, from home, by the mode 'auto' picks)
		let trips = 0;
		const wrong: string[] = [];
		for (const city of ALL) {
			const ls = lotsOf(city);
			for (let i = 0; i < ls.length; i += 9) {
				const p = resident(city);
				const now = t0 + (i % 5) * HOUR;
				const mode = autoMode(p, ls[i].id, now);
				if (!mode) continue;
				const q = quoteMode(p, mode, roadKm(city, p.at, ls[i].id), now);
				const c0 = p.cash;
				act(p, { type: 'go', to: ls[i].id, mode }, here(now));
				trips++;
				if (c0 - p.cash !== q.fare || p.at !== ls[i].id) wrong.push(`${city} ${ls[i].id} ${mode}: paid ${c0 - p.cash}, quoted ${q.fare}`);
			}
		}
		expect(trips > 60 && !wrong.length, `trips to lots charge the quoted fare (${trips} trips in six cities${wrong.length ? `; ${wrong.slice(0, 4).join('; ')}` : ''})`);

		// 3. no action at a lot pays money: every food, outing, item and service offered at every lot, run there while it is open
		let ran = 0, lotsRun = 0, refusedHere = 0;
		const paid: string[] = [];
		for (const city of ALL) {
			for (const lot of lotsOf(city)) {
				const o = lotOffer(lot);
				const now = firstOpen(lot);
				if (now === null) continue;
				lotsRun++;
				const acts: Parameters<typeof act>[1][] = [
					...o.eat.map((key) => ({ type: 'eat' as const, key })),
					...o.leisure.map((key) => ({ type: 'leisure' as const, key })),
					...o.buy.map((key) => ({ type: 'buy' as const, key })),
					...o.services.map((use) => ({ type: 'lotUse' as const, lot: lot.id, use }))
				];
				for (const a of acts) {
					const p = resident(city, { at: lot.id });
					const w0 = p.cash + p.savings, e0 = p.totalEarned;
					try {
						act(p, a, serverCtx(city, now));
						ran++;
					} catch (e) {
						if (!(e instanceof GameError)) throw e;
						refusedHere++;
						continue;
					}
					if (p.cash + p.savings > w0 || p.totalEarned > e0) paid.push(`${city} ${lot.id} ${a.type} ${'key' in a ? a.key : ''}`);
				}
			}
		}
		expect(ran > 300 && !paid.length, `no action at a lot pays money: ${ran} actions ran at ${lotsRun} open lots (${refusedHere} refused for their own reasons: 18+, Friday only, a cooldown)${paid.length ? `; paid: ${paid.slice(0, 6).join(', ')}` : ''}`);
		// a crime at a lot takes exactly what the same try takes at its own venue (same dice): more places, same take per try
		const diff: string[] = [];
		let tries = 0;
		for (const city of ALL) {
			const crimes = new Set(lotsOf(city).flatMap((l) => lotOffer(l).crimes));
			for (const key of crimes) {
				const lot = lotsOf(city).find((l) => lotOffer(l).crimes.includes(key) && firstOpen(l) !== null)!;
				const venue = CRIMES[key].places.find((v) => PLACES[city].some((x) => x.id === v))!;
				const now = firstOpen(lot)!;
				for (const roll of [0.03, 0.4, 0.97]) {
					const atLot = resident(city, { at: lot.id }), atVenue = resident(city, { at: venue });
					const r1 = (() => { try { act(atLot, { type: 'steal', key }, serverCtx(city, now, () => roll)); return 'ran'; } catch (e) { if (!(e instanceof GameError)) throw e; return e.message; } })();
					const r2 = (() => { try { act(atVenue, { type: 'steal', key }, serverCtx(city, now, () => roll)); return 'ran'; } catch (e) { if (!(e instanceof GameError)) throw e; return e.message; } })();
					tries++;
					if (r1 !== r2 || atLot.cash !== atVenue.cash || (atLot.detainedUntil === null) !== (atVenue.detainedUntil === null)) diff.push(`${city} ${key} roll ${roll}: lot ${atLot.cash} (${r1}), venue ${atVenue.cash} (${r2})`);
				}
			}
		}
		expect(tries > 0 && !diff.length, `a crime at a lot pays what it pays at its venue, same dice (${tries} tries${diff.length ? `; ${diff.slice(0, 3).join('; ')}` : ''})`);
	}
	// WORK-SPEC §11.3 check 1, no-task identity: a bot run with TASKS unset (no task code loaded or called) ends in the same
	// state as one with the task module loaded and a salted ctx copy made (TASKS=none), and its ctx carries no salt at all
	{
		const base = await child(['uk', 'study', 'hustler', 'techbro', '1'], { CASUAL: '1', CRN: '1', TASKS: '' });
		const none = await child(['uk', 'study', 'hustler', 'techbro', '1'], { CASUAL: '1', CRN: '1', TASKS: 'none' });
		const h = (o: string) => /statehash=(\d+) salts=(\S+)/.exec(o);
		const a = h(base.out), b = h(none.out);
		expect(!!a && !!b && a[1] === b[1], `tasks: TASKS unset and TASKS=none end in the same state (hash ${a?.[1]} / ${b?.[1]}; ${base.days} / ${none.days} days)`);
		expect(a?.[2] === 'none' && b?.[2] === 'none', `tasks: the bot's ctx has no betSalt and no taskSalt (${a?.[2]}, ${b?.[2]})`);
	}
	console.log(fails.length ? `${fails.length} FAILED` : 'all checks passed');
	process.exit(fails.length ? 1 : 0);
}
/** the market rent a property's shell commands (its city's table rent) */
function homeRent(key: string) {
	return ABROAD_HOUSING_RENT(PROPERTIES[key].city, PROPERTIES[key].shell);
}

/**
 * PROPERTY-SPEC §2.7, measured instead of estimated: for every catalog home, 8 owners buy a standard listing in person, let it
 * through the agent (ask 100, no rules), take every first applicant, repair below condition 80, and hold 52 Saturdays (13 FX
 * cycles, so the cyclic FX trend nets out). Daily ticks, TIME_SCALE 1, one salt per owner, no random events. Reports the weekly net
 * income as a share of the all-in price, the index over the year in naira and in pounds, and the year's total P&L.
 */
function yields() {
	const DAYMS = 24 * HOUR;
	const start = Date.UTC(2026, 9, 12, 9);
	console.log('\nyields (8 owners per home, agent, ask 100, 52 Saturdays; % of the all-in price):');
	console.log('home                                   income/wk  occupancy  index/yr ₦  index/yr £   P&L/yr (mark + income − paid)');
	for (const key of Object.keys(PROPERTIES)) {
		const d = PROPERTIES[key];
		let inc = 0, paidAll = 0, idxN = 0, idxP = 0, pnl = 0, occ = 0, occN = 0, n = 0;
		for (let i = 0; i < 8; i++) {
			// the first week from owner i's start with a standard listing of this home
			let t = start + i * 3 * DAYMS, li = -1;
			while ((li = listingsFor(d.city, lagosWeek(t)).findIndex((l) => l.key === key && l.quirk === 'standard')) < 0) t += DAYMS;
			const W = lagosWeek(t);
			// one salt per owner: eight independent news paths, so the index column is an expectation, not one year's headlines
			const SALT = `sim-yields-salt-${i}`;
			const ctxY = (now: number): Ctx => ({ now, rng: () => 0.99, timeScale: 1, betSalt: SALT });
			const p = Object.assign({ id: 7000 + i, ...newPlayer(1, 'yield', 'hustler', t - 30 * DAYMS, d.city) } as PlayerState, { cash: 100_000_000 * 100, loan: null, lastTickAt: t, rentDueAt: nextRentDue(t) });
			act(p, { type: 'buyHome', city: d.city, week: W, listing: li }, ctxY(t));
			const x = p.props[0];
			const paid = x.paid;
			const t1 = t;
			act(p, { type: 'listHome', prop: x.id, ask: 100, rules: [], manager: 'agent' }, ctxY(t));
			const c0 = p.cash;
			const end = t + 52 * WEEK_MS;
			while (t < end) {
				t = Math.min(end, t + DAYMS);
				tick(p, ctxY(t));
				for (let a = x.applicants[0]; a && freeUnit(p, x) >= 0; a = x.applicants[0]) act(p, { type: 'pickTenant', prop: x.id, seed: a.seed }, ctxY(t));
				if (x.condition < 80) act(p, { type: 'repairHome', prop: x.id }, ctxY(t));
				occ += x.units.filter((u) => u.tenant).length / x.units.length;
				occN++;
			}
			const income = p.cash - c0;
			inc += income / 52 / paid;
			paidAll += paid;
			// the index alone (condition held at 90), in naira and in pounds
			const vEnd = valueOf({ ...x, condition: 90 }, end, SALT), vStart = valueOf({ ...x, condition: 90 }, t1, SALT);
			idxN += vEnd / vStart - 1;
			idxP += vEnd / fxRate('GBP', end) / (vStart / fxRate('GBP', t1)) - 1;
			pnl += (x.mark + income - paid) / paid;
			n++;
		}
		const pc = (v: number, dp = 2) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(dp)} %`;
		console.log(`${d.name.padEnd(38)} ${pc(inc / n, 3).padStart(9)}  ${`${((occ / occN) * 100).toFixed(0)} %`.padStart(9)}  ${pc(idxN / n, 1).padStart(10)}  ${pc(idxP / n, 1).padStart(10)}   ${pc(pnl / n, 1)} (₦${Math.round(paidAll / n / 100).toLocaleString('en-NG')} paid)`);
	}
}

/** one child per run keeps every run's module state fresh */
async function child(args: string[], env: Record<string, string> = {}) {
	const { execFileSync } = await import('node:child_process');
	const out = execFileSync(process.execPath, [...process.execArgv, process.argv[1], ...args], { env: { ...process.env, ...env }, encoding: 'utf8' });
	const m = /phase=(\w+) days=([\d.]+).* applied=([\d.]+|never)/.exec(out);
	const t = /travel trips=(\d+) fares=(\d+) earned=(\d+)/.exec(out);
	return { out, abroad: m?.[1] === 'abroad', days: m ? Number(m[2]) : NaN, applied: m && m[3] !== 'never' ? Number(m[3]) : NaN, trips: t ? Number(t[1]) : 0, fares: t ? Number(t[2]) : 0, earned: t ? Number(t[3]) : 0 };
}
const pct = (d: number) => `${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)} %`;
const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b);
	return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

if (process.argv[2] === 'home') {
	// the gate (HOME-SPEC §9): seeds 1-5, the homebody within +10 % of the greedy bot. Seeds 6-12 are reported, not gated.
	// Both bots run with common random numbers (CRN=1, see streamFor): same seed, same luck at the embassy and the IELTS desk.
	const crn = process.env.CRN ?? '1';
	let worst = -Infinity, worstAll = -Infinity, sumG = 0, sumH = 0, sumGa = 0, sumHa = 0;
	const SEEDS = Number(process.env.SEEDS ?? 12);
	for (let seed = 1; seed <= SEEDS; seed++) {
		const g = await child(['uk', 'study', 'hustler', 'techbro', String(seed), 'greedy'], { CRN: crn });
		const h = await child(['uk', 'study', 'hustler', 'techbro', String(seed), 'homebody'], { CRN: crn });
		const d = (h.days - g.days) / g.days;
		if (seed <= 5) worst = Math.max(worst, d);
		worstAll = Math.max(worstAll, d);
		sumG += g.days;
		sumH += h.days;
		sumGa += g.applied;
		sumHa += h.applied;
		const kit = /home=(.*)/.exec(h.out)?.[1] ?? '';
		console.log(`seed ${seed}${seed <= 5 ? '' : ' (info)'}: greedy ${g.abroad ? '' : '>'}${g.days} days, homebody ${h.abroad ? '' : '>'}${h.days} days (${pct(d)}); visa applied day ${g.applied} vs ${h.applied} (${(h.applied - g.applied >= 0 ? '+' : '') + (h.applied - g.applied).toFixed(2)} d)  ${kit}`);
	}
	console.log(`mean over ${SEEDS} seeds: greedy ${(sumG / SEEDS).toFixed(2)} days, homebody ${(sumH / SEEDS).toFixed(2)} days (${pct((sumH - sumG) / sumG)}); first visa application day ${(sumGa / SEEDS).toFixed(2)} vs ${(sumHa / SEEDS).toFixed(2)}`);
	console.log(`gate: worst of seeds 1-5 ${pct(worst)} (limit +10 %${crn === '1' ? ', common random numbers' : ', CRN=0: one shared stream'}); worst of all ${SEEDS} ${pct(worstAll)}`);
	process.exit(worst <= 0.1 ? 0 : 1);
}

if (process.argv[2] === 'landlord') {
	// a report, no gate: what buying a Lagos self-con and letting it costs the japa, and what it earns (CRN as for `home`)
	const crn = process.env.CRN ?? '1';
	const SEEDS = Number(process.env.SEEDS ?? 5);
	let sumG = 0, sumL = 0;
	for (let seed = 1; seed <= SEEDS; seed++) {
		const g = await child(['uk', 'study', 'hustler', 'techbro', String(seed), 'greedy'], { CRN: crn });
		const l = await child(['uk', 'study', 'hustler', 'techbro', String(seed), 'landlord'], { CRN: crn });
		sumG += g.days;
		sumL += l.days;
		console.log(`seed ${seed}: greedy ${g.abroad ? '' : '>'}${g.days} days, landlord ${l.abroad ? '' : '>'}${l.days} days (${pct((l.days - g.days) / g.days)}); visa applied day ${g.applied} vs ${l.applied}  ${/landlord=(.*)/.exec(l.out)?.[1] ?? ''}`);
	}
	console.log(`mean over ${SEEDS} seeds: greedy ${(sumG / SEEDS).toFixed(2)} days, landlord ${(sumL / SEEDS).toFixed(2)} days (${pct((sumL - sumG) / sumG)})`);
	yields();
	process.exit(0);
}

if (process.argv[2] === 'casual') {
	// the gate for owner decision 1 (PROPERTY-SPEC §2.7): the median over the matrix within +5 % of the pre-property baseline
	// (21.1 days: .qa/property/engine-1/sim-casual-before.txt, the 10 Oct release). One shared stream, as the baseline was run.
	const BASELINE = Number(process.env.BASELINE ?? 21.1);
	const BASELINE_MEAN = Number(process.env.BASELINE_MEAN ?? 19.76);
	const rows: string[] = [];
	const all: number[] = [];
	let trips = 0, fares = 0, earned = 0, botDays = 0;
	for (const [dest, route, career] of [['uk', 'study', 'techbro'], ['ca', 'study', 'techbro'], ['us', 'study', 'techbro'], ['uk', 'work', 'techbro'], ['ca', 'work', 'techbro'], ['uk', 'work', 'nurse']] as const) {
		for (const start of ['hustler', 'uncle', 'trustfund']) {
			const days: string[] = [];
			for (const seed of [1, 2, 3]) {
				const c = await child([dest, route, start, career, String(seed)], { CASUAL: '1', CRN: '0' });
				days.push(Number.isNaN(c.days) ? '?' : c.abroad ? String(c.days) : `>${c.days}`);
				all.push(c.days);
				trips += c.trips;
				fares += c.fares;
				earned += c.earned;
				if (Number.isFinite(c.days)) botDays += c.days;
			}
			rows.push(`${dest}/${route} ${career} ${start}: ${days.join(' / ')} days`);
		}
	}
	console.log(`casual: a session every ${process.env.GAP_H ?? 3} h from 8:00 to 23:00, ${process.env.SHIFTS ?? 2} shifts a session`);
	console.log(rows.join('\n'));
	const med = median(all);
	const mean = all.reduce((a, b) => a + b, 0) / all.length;
	// SIM-SPEC §1.9: the median alone moves in 3-4 day steps (Monday and Thursday visa drops), so the mean is gated too
	const medOk = Math.abs(med - BASELINE) <= BASELINE * 0.1;
	const meanOk = Math.abs(mean - BASELINE_MEAN) <= BASELINE_MEAN * 0.1;
	// CITY-ALIVE §13: lots may move the mean by 5 % at most from the round-4 number (19.90 days, 13 Oct; NOW_MEAN=n)
	const NOW_MEAN = Number(process.env.NOW_MEAN ?? 19.9);
	const nowOk = Math.abs(mean - NOW_MEAN) <= NOW_MEAN * 0.05;
	const okGate = all.every((d) => Number.isFinite(d)) && medOk && meanOk && nowOk;
	console.log(`lots: ${process.env.LOTS === '0' ? 'off (LOTS=0)' : 'on'}; mean ${mean.toFixed(2)} days against today's ${NOW_MEAN}: ${pct((mean - NOW_MEAN) / NOW_MEAN)} (limit ±5 %) ${nowOk ? 'ok' : 'FAIL'}`);
	console.log(`travel: ${process.env.NOTRAVEL === '1' ? 'off (NOTRAVEL=1)' : `on, TRANSPORT.k ${TRANSPORT.k}`}; ${trips} trips over ${botDays.toFixed(1)} bot-days = ${(trips / Math.max(1, botDays)).toFixed(2)} trips a bot-day; fares ₦${Math.round(fares / 100).toLocaleString('en-NG')} of ₦${Math.round(earned / 100).toLocaleString('en-NG')} earned = ${((fares / Math.max(1, earned)) * 100).toFixed(2)} % of earnings (aim 1-5 %)`);
	console.log(`median ${med.toFixed(1)} days (baseline ${BASELINE}: ${pct((med - BASELINE) / BASELINE)}, limit ±10 %) ${medOk ? 'ok' : 'FAIL'}; mean ${mean.toFixed(2)} days (baseline ${BASELINE_MEAN}: ${pct((mean - BASELINE_MEAN) / BASELINE_MEAN)}, limit ±10 %) ${meanOk ? 'ok' : 'FAIL'}; over ${all.length} runs: ${okGate ? 'ok' : 'FAIL'}`);
	process.exit(okGate ? 0 : 1);
}

if (process.argv[2] === 'tasks') {
	// WORK-SPEC §5.7: G-TASK (advisory), or with LATE_H the late-settle report. CRN=1 in every arm, paired per run
	const SEEDS = Number(process.env.SEEDS ?? 5);
	const LATE = process.env.LATE_H;
	const arms: { name: string; env: Record<string, string> }[] = LATE
		? [{ name: 'LATEFIX=0', env: { TASKS: 'none', LATE_H: LATE, LATEFIX: '0' } }, { name: 'late fix', env: { TASKS: 'none', LATE_H: LATE, LATEFIX: '' } }]
		: [{ name: 'none', env: { TASKS: 'none', LATE_H: '' } }, ...(process.env.TASKS ? [process.env.TASKS] : ['all', 'keen', 'casual']).map((t) => ({ name: t, env: { TASKS: t, LATE_H: '' } }))];
	type Run = { days: number; applied: number; earned: number; done: number; stars: number; tips: number; early: number };
	const res: Run[][] = arms.map(() => []);
	const rows: string[] = [];
	const routes = [['uk', 'study', 'techbro'], ['ca', 'study', 'techbro'], ['us', 'study', 'techbro'], ['uk', 'work', 'techbro'], ['ca', 'work', 'techbro'], ['uk', 'work', 'nurse']] as const;
	for (const [dest, route, career] of routes) {
		for (const start of ['hustler', 'uncle', 'trustfund']) {
			const cells: string[][] = arms.map(() => []);
			for (let seed = 1; seed <= SEEDS; seed++) {
				for (const [a, arm] of arms.entries()) {
					const c = await child([dest, route, start, career, String(seed)], { CASUAL: '1', CRN: '1', ...arm.env });
					const t = /tasks done=(\d+) stars=(\d+) tipsNaira=(\d+) early=(\d+)/.exec(c.out);
					res[a].push({ days: c.abroad ? c.days : NaN, applied: c.applied, earned: c.earned, done: t ? Number(t[1]) : 0, stars: t ? Number(t[2]) : 0, tips: t ? Number(t[3]) : 0, early: t ? Number(t[4]) : 0 });
					cells[a].push(c.abroad ? c.days.toFixed(1) : `>${c.days}`);
				}
			}
			rows.push(`${dest}/${route} ${career} ${start}: ${arms.map((arm, a) => `${arm.name} ${cells[a].join(' ')}`).join(' | ')}`);
		}
	}
	const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
	console.log(`tasks: casual sessions, CRN=1, ${SEEDS} seeds × 18 = ${res[0].length} runs an arm${LATE ? `, every shift settled ${LATE} h late` : ''}; arms ${arms.map((a) => a.name).join(', ')}`);
	console.log(rows.join('\n'));
	const base = res[0];
	let gate = true;
	for (const [a, arm] of arms.entries()) {
		const r = res[a];
		const fly = mean(r.map((x) => x.days)), applied = mean(r.map((x) => x.applied));
		const diffs = r.map((x, j) => x.days - base[j].days);
		const worst = diffs.reduce((m, d) => (Math.abs(d) > Math.abs(m) ? d : m), 0);
		const earned = r.reduce((s, x) => s + x.earned, 0), tips = r.reduce((s, x) => s + x.tips, 0);
		const extra = arm.env.TASKS && arm.env.TASKS !== 'none' ? `; a run: ${mean(r.map((x) => x.done)).toFixed(1)} tasks, ${mean(r.map((x) => x.stars)).toFixed(1)} stars, tips ₦${Math.round(tips / 100 / r.length).toLocaleString('en-NG')} (${((tips / Math.max(1, earned)) * 100).toFixed(2)} % of earned), ${mean(r.map((x) => x.early)).toFixed(2)} early promotions` : '';
		console.log(`${arm.name}: mean fly day ${fly.toFixed(2)}${a ? ` (paired ${mean(diffs) >= 0 ? '+' : ''}${mean(diffs).toFixed(3)} d, worst run ${worst >= 0 ? '+' : ''}${worst.toFixed(1)} d)` : ''}; mean applied= ${applied.toFixed(2)}${a ? ` (${applied - mean(base.map((x) => x.applied)) >= 0 ? '+' : ''}${(applied - mean(base.map((x) => x.applied))).toFixed(3)} d)` : ''}${extra}`);
		if (!LATE && arm.name === 'all') {
			const d = mean(diffs);
			gate = Math.abs(d) <= 0.995 && r.every((x) => Number.isFinite(x.days)) && base.every((x) => Number.isFinite(x.days));
			console.log(`G-TASK: TASKS=all − TASKS=none = ${d >= 0 ? '+' : ''}${d.toFixed(3)} days (limit ±0.995, aim ≤ 0.75) ${gate ? 'ok' : 'FAIL'}`);
		}
	}
	process.exit(gate ? 0 : 1);
}

const dest = (process.argv[2] ?? 'uk') as Dest;
const route = (process.argv[3] ?? 'study') as Route;
const start = (process.argv[4] ?? 'hustler') as StartKey;
const career = process.argv[5] ?? 'techbro';
const seed = Number(process.argv[6] ?? 1);
const policy = process.argv[7] ?? 'greedy';
if (!['greedy', 'homebody', 'landlord'].includes(policy)) throw new Error(`unknown policy ${policy}: greedy, homebody or landlord`);

let s = seed;
const rng = () => {
	s = (s * 1664525 + 1013904223) % 4294967296;
	return s / 4294967296;
};
/**
 * CRN=1 (set by `pnpm sim home` and `pnpm sim landlord`): common random numbers. Each action type draws from its own stream,
 * keyed by (seed, type), so the n-th visa decision, IELTS sitting or interview of a seed draws the same numbers whichever bot
 * plays it. Without it, one extra purchase shifts every later draw and a pairwise comparison measures embassy luck (a 5 %
 * refusal at odds 0.95 is +3 days), not the policy. Ticks keep the main stream. The casual matrix runs without it, so its
 * numbers stay comparable with the pre-property baseline.
 */
const CRN = process.env.CRN === '1';
const streams = new Map<string, () => number>();
function streamFor(type: string) {
	let r = streams.get(type);
	if (!r) {
		let x = hash32(`crn:${seed}:${type}`);
		r = () => {
			x = (x * 1664525 + 1013904223) % 4294967296;
			return x / 4294967296;
		};
		for (let i = 0; i < 4; i++) r();
		streams.set(type, r);
	}
	return r;
}

/**
 * WORK-SPEC §6.15: the task bots. TASKS unset: no task code is loaded and the bot is exactly today's (the casual gate).
 * TASKS set (none included, so both G-TASK arms are alike): task calls get a salted copy of the ctx; the bot's own ctx never
 * gets a betSalt or a taskSalt. LATE_H / LATEFIX: the late-settle report (§5.7).
 */
const TASKS = process.env.TASKS ?? '';
if (TASKS && !['none', 'all', 'keen', 'casual'].includes(TASKS)) throw new Error(`unknown TASKS=${TASKS}: none, all, keen or casual`);
const TK = TASKS
	? { act: await import('../src/lib/server/tasks/act.ts'), deal: await import('../src/lib/server/tasks/deal.ts'), grade: await import('../src/lib/server/tasks/grade.ts'), game: await import('../src/lib/game/tasks.ts') }
	: null;
const LATE_H = Number(process.env.LATE_H || 0);
let tDone = 0, tStars = 0, tTipsNaira = 0, tEarly = 0;

const t0 = Date.UTC(2026, 9, 5, 9);
const p = { id: 1, ...newPlayer(1, 'bot', start, t0) } as PlayerState;
/**
 * The ledger rules (scripts/ledger-rules.ts): LEDGER=1 opens a tape on the bot (src/lib/game/ledger.ts) and checks after
 * every action and tick that no money moved without a row; LEDGER_DAYS=n ends the run at day n, living abroad (shifts,
 * food, rent, black tax, a deposit) after the flight until then. Unset, nothing here runs and the bot is exactly as before.
 */
const LEDGER = process.env.LEDGER === '1';
const LEDGER_DAYS = Number(process.env.LEDGER_DAYS ?? 0);
const ledgerBad: string[] = [];
const ledger0 = { cash: p.cash, savings: p.savings, cur: p.currency };
if (LEDGER) ledgerOpen(p);
function ledgerCheck(what: string) {
	if (!LEDGER) return;
	const q = ledgerPending(p);
	if (q && (q.dc || q.ds || q.cur)) {
		if (ledgerBad.length < 20) ledgerBad.push(`${what} day ${((ctx.now - t0) / HOUR / 24).toFixed(2)}: cash ${q.dc} savings ${q.ds}${q.cur ? ' currency' : ''}`);
		ledgerMark(p, ctx.now, 'other', 'Other');
	}
}
/** SIM-SPEC §1.9: NOTRAVEL=1 lets every action run anywhere and keeps the pre-travel habits (the harness check) */
const NOTRAVEL = process.env.NOTRAVEL === '1';
const ctx: Ctx = NOTRAVEL ? { now: t0, rng, timeScale: 1, anywhere: true } : { now: t0, rng, timeScale: 1 };
if (process.env.LATEFIX === '0') ctx.lateSettleOff = true;
const r = ROUTES[dest][route];
let shifts = 0, eats = 0, studies = 0, sessions = 0, fails = 0, trips = 0;
/** when the bot first applied for the visa: a measure of the policy's cost before the embassy's Monday/Thursday drops round it */
let firstApplied: number | null = null;
/**
 * How tryAct treats an action that is not where the bot stands (SIM-SPEC §1.9, "a session does what it can where it stands
 * before it moves"). 'off': travel to it. 'here': a phone action or one here runs, one elsewhere is deferred. 'ahead': only a
 * place action here runs (phone things keep their turn). Never anything but 'off' with NOTRAVEL.
 */
let look: 'off' | 'here' | 'ahead' = 'off';
let deferred = false;
let skipped = false;
let attempted = false;
/** TRACE_ACTS=n: print every action of the first n sessions */
const TRACE_ACTS = Number(process.env.TRACE_ACTS ?? 0);
const TRACE_FROM = Number(process.env.TRACE_FROM ?? 0);
const traced = () => sessions <= TRACE_ACTS && sessions >= TRACE_FROM;

/** stranded: a trip refused for a fare the bot cannot pay. Like a broke player, it claims the daily blessing (a phone thing) once */
let blessings = 0;
const tryAct = (a: Parameters<typeof act>[1], again = true): boolean => {
	if (look !== 'off') {
		if (tripNeeded(p, a, ctx)) {
			deferred = true;
			return false;
		}
		if (look === 'ahead' && needsAt(p, a) === null) {
			skipped = true;
			return false;
		}
		attempted = true;
	}
	if (CRN) ctx.rng = streamFor(a.type);
	try {
		// every bot action goes the way a player's one-tap go-and-do does: travel first ('auto'), then act; a refusal costs nothing
		const out = actWithGo(p, a, ctx, 'auto');
		if (out.trip) trips++;
		if (a.type === 'applyVisa') firstApplied ??= ctx.now;
		if (traced()) console.log(`  ${a.type}${'key' in a ? ` ${a.key}` : ''} ok${out.trip ? ` (${out.trip.mode} ${out.trip.from}→${out.trip.to} ₦${out.trip.fare / 100})` : ''} at=${p.at} cash=${Math.round(p.cash / 100)} E=${p.energy.toFixed(0)} B=${p.belle.toFixed(0)} H=${p.hygiene.toFixed(0)}`);
		return true;
	} catch (e) {
		if (!(e instanceof GameError)) throw e;
		fails++;
		if (traced()) console.log(`  ${a.type}${'key' in a ? ` ${a.key}` : ''} refused: ${(e as Error).message}`);
		if (again && !NOTRAVEL && /^Need \S+ for (the|fuel)/.test((e as Error).message) && p.lastDailyDay !== lagosDayOf(ctx.now)) {
			try {
				act(p, { type: 'daily' }, ctx);
				blessings++;
				return tryAct(a, false);
			} catch (e2) {
				if (!(e2 instanceof GameError)) throw e2;
			}
		}
		return false;
	} finally {
		ctx.rng = rng;
		ledgerCheck(a.type);
	}
};
/**
 * SIM-SPEC §1.9: with travel on, the bot eats the cheapest food it can afford where it stands, else at the nearest place that
 * sells food (by road km), the cheapest there, until its belle is back over 45 (at most three plates). Without travel it keeps
 * its old habit (one plate of rice and beans).
 */
function eatKey(): string {
	if (NOTRAVEL) return 'mamaput';
	// update 3 (real kitchens): cooking needs a cooker. Tunde's stove and the corridor kitchen cost a little kerosene on top;
	// a room with none (a self-con before you buy a burner): the bot buys a kerosene stove like a player would, or eats out
	let ck = cookerOf(p, ctx.policy ?? null, ctx.now);
	if (!ck && stoveFor()) ck = cookerOf(p, ctx.policy ?? null, ctx.now);
	const cost = (k: string, price: number) => price + (k === 'cook' ? (ck?.fee ?? 0) : 0);
	const menu = Object.entries(ABROAD_FOOD[p.city]).filter(([k, f]) => (k !== 'cook' || !!ck) && cost(k, f.price) <= p.cash);
	const cheapestAt = (place: string) => menu.filter(([, f]) => f.places.includes(place)).sort((a, b) => cost(a[0], a[1].price) - cost(b[0], b[1].price))[0]?.[0];
	const hereKey = cheapestAt(p.at);
	if (hereKey) return hereKey;
	let best: string | null = null, bestKm = Infinity;
	for (const [, f] of menu) for (const pl of f.places) {
		const km = roadKm(p.city, p.at, pl);
		if (km < bestKm) {
			bestKm = km;
			best = pl;
		}
	}
	return (best && cheapestAt(best)) ?? 'mamaput';
}

/** no cooker at home and a room that takes one: a kerosene stove (₦8,000) when the cash leaves ₦20,000 for food. True: bought */
function stoveFor(): boolean {
	const room = p.rooms[p.city];
	if (!room || p.phase !== 'ng' || rankOf(p.city, p.housing) < 1) return false;
	const price = homePrice(HOME_CATALOG.keroStove, p.city, p.currency) ?? Infinity;
	if (p.cash < price + 20_000 * 100) return false;
	const before = p.cash;
	if (!tryAct({ type: 'homeEdit', rev: room.rev, ops: [{ op: 'buy', tmp: -1, key: 'keroStove' }] })) return false;
	stoves++;
	homeSpent += before - p.cash;
	return true;
}
let stoves = 0;

/** Japa Home kits (HOME-SPEC §9): one checkout each, auto-placed; retried item by item if the whole kit is refused. */
const KITS = [
	{ at: 60_000 * 100, keys: ['mattress', 'fanStanding', 'lampRechargeable', 'net'] },
	{ at: 600_000 * 100, keys: ['bed', 'gasCooker', 'fridge', 'gen', 'curtains'] }
];
const homeLog: string[] = [];
let homeSpent = 0;
const RESERVE = Number(process.env.HOME_RESERVE ?? 0) * 100;
const priceOf = (key: string) => homePrice(HOME_CATALOG[key], p.city, p.currency) ?? Infinity;
function homebody() {
	for (const kit of KITS) {
		if (p.cash < kit.at) continue;
		const room = p.rooms[p.city];
		if (!room) continue;
		let want = kit.keys.filter((k) => !p.pieces.some((c) => c.city === p.city && c.key === k));
		if (RESERVE) {
			let left = p.cash - RESERVE;
			want = want.filter((k) => (left -= priceOf(k)) >= 0 || ((left += priceOf(k)), false));
		}
		if (!want.length) continue;
		const before = p.cash;
		const batch = (keys: string[]) => tryAct({ type: 'homeEdit', rev: p.rooms[p.city]!.rev, ops: keys.map((key, i) => ({ op: 'buy' as const, tmp: -(i + 1), key })) });
		if (!batch(want)) for (const k of want) batch([k]);
		if (p.cash < before) {
			homeSpent += before - p.cash;
			homeLog.push(`day ${((ctx.now - t0) / HOUR / 24).toFixed(1)}: ${want.filter((k) => p.pieces.some((c) => c.city === p.city && c.key === k)).join('+')}`);
		}
	}
}

/** Japa Houses (PROPERTY-SPEC §7 sim landlord): a Lagos self-con once cash passes ₦2.5M, let through the agent, the first applicant taken */
let rentIn = 0, advanceIn = 0, duesOut = 0, landlordBought = 0, landlordPaid = 0;
/** every tick goes through here: the landlord's rent and dues lines are counted from the feed */
function tickAll() {
	const lines = tick(p, ctx);
	ledgerCheck('tick');
	for (const l of lines) {
		if (TK && /^Promoted (a shift|\d+ shifts) early/.test(l.text)) tEarly++;
		const m = /^Alert don land: \+₦([\d,]+)/.exec(l.text);
		if (m) rentIn += Number(m[1].replace(/,/g, '')) * 100;
		const d = /^(?:Estate|Landlords' association) dues(?: cleared)?: −₦([\d,]+)/.exec(l.text);
		if (d) duesOut += Number(d[1].replace(/,/g, '')) * 100;
	}
}
function landlord() {
	if (!p.props.length && p.phase === 'ng' && p.cash >= 2_500_000 * 100) {
		const W = lagosWeek(ctx.now);
		const i = listingsFor('lagos', W).findIndex((l) => l.key === 'lagos.yaba' && l.quirk !== 'receiptOnly');
		if (i >= 0 && tryAct({ type: 'buyHome', city: 'lagos', week: W, listing: i })) {
			landlordBought = ctx.now;
			landlordPaid = p.props[0].paid;
			tryAct({ type: 'listHome', prop: p.props[0].id, ask: 100, rules: [], manager: 'agent' });
		}
	}
	const x = p.props[0];
	if (x?.applicants?.length && !x.units[0].tenant) {
		const c0 = p.cash;
		// the advance, less the agent's finder fee
		if (tryAct({ type: 'pickTenant', prop: x.id, seed: x.applicants[0].seed })) advanceIn += p.cash - c0;
	}
}
const CASUAL = process.env.CASUAL === '1';
/** the bot holds proof of funds for a 'hold' destination (the UK): this much over the amount, and this much cash kept back */
const HOLD = POF_RULES[dest].rule === 'hold' && r.proofOfFunds > 0;
const HOLD_MARGIN = Number(process.env.HOLD_MARGIN ?? 1.06);
const HOLD_RESERVE = Number(process.env.HOLD_RESERVE ?? 50_000) * 100;
// the greedy bot opens the app every 2 hours and works until it drops; the casual one every 3 hours, 2 shifts a session
const SESSION_GAP = Number(process.env.GAP_H ?? (CASUAL ? 3 : 2)) * HOUR;
const SHIFTS_PER_SESSION = Number(process.env.SHIFTS ?? (CASUAL ? 2 : Infinity));
let lastTrace = '';
const dayStart = 8, dayEnd = 23;

/**
 * §6.15 step 1-2: each offer in turn while offerWindow gives one: ctx.now = start_i + 5 s, then open and answer (or pass) with
 * the salted copy; no tick, no ctx.rng. Whether to do the task and the grade to aim for come from a public hash per
 * (seed, shift, offer): all = every task at 3 stars; keen = 3 of 4 at 70 / 20 / 10 % for 3 / 2 / 1 stars; casual = 2 of 4
 * at 50 / 30 / 20 %. A job with tasks off (not live) refuses the first open and the bot leaves it.
 */
function shiftTasks() {
	if (!TK || TASKS === 'none' || !p.shift) return;
	const sh = p.shift;
	for (let k = 0; k < 4; k++) {
		const i = sh.tk?.n ?? 0;
		const w = i <= 3 ? TK.game.offerWindow(sh, i, sh.tk?.closedAt) : null;
		if (!w) break;
		ctx.now = w.start + 5_000;
		// a salted copy; its rng throws (§11.3 check 6: task code never draws from ctx.rng)
		const tctx = { ...ctx, taskSalt: 'sim-task', rng: () => { throw new Error('ctx.rng called inside a task op'); } };
		const h = hash32(`acc:${seed}:${shifts}:${i}`);
		const doIt = TASKS === 'all' || h % 4 < (TASKS === 'keen' ? 3 : 2);
		try {
			if (!doIt) {
				TK.act.taskOp(p, { type: 'task', op: 'pass', i, sid: sh.startedAt }, tctx);
				continue;
			}
			const roll = (h >>> 8) % 100;
			const want = (TASKS === 'all' ? 3 : TASKS === 'keen' ? (roll < 70 ? 3 : roll < 90 ? 2 : 1) : roll < 50 ? 3 : roll < 80 ? 2 : 1) as 1 | 2 | 3;
			const view = TK.act.taskOp(p, { type: 'task', op: 'open', i, sid: sh.startedAt }, tctx).view!;
			let d = TK.deal.rederive(p, sh, 'sim-task')!;
			let out = TK.act.taskOp(p, { type: 'task', op: 'answer', i, sid: sh.startedAt, picks: TK.grade.answerFor(view, d.keyOf, d.dealt, want)!.picks }, tctx).task!;
			if (out.retry) {
				// spot at L1-2: the second try (right → 1 star)
				const v2 = sh.tk!.open!.view;
				d = TK.deal.rederive(p, sh, 'sim-task')!;
				out = TK.act.taskOp(p, { type: 'task', op: 'answer', i, sid: sh.startedAt, picks: TK.grade.answerFor(v2, d.keyOf, d.dealt, 3)!.picks }, tctx).task!;
			}
			tDone++;
			tStars += out.stars;
			tTipsNaira += toNaira(out.tip, out.cur, ctx.now);
		} catch (e) {
			if (!(e instanceof GameError)) throw e;
			break;
		}
	}
}

while (p.phase === 'ng' && ctx.now < t0 + 120 * 24 * HOUR && !(LEDGER_DAYS && ctx.now >= t0 + LEDGER_DAYS * 24 * HOUR)) {
	ctx.now += SESSION_GAP;
	const hour = new Date(ctx.now).getUTCHours();
	if (hour < dayStart || hour > dayEnd) continue;
	sessions++; if (sessions % 100 === 0) console.log(sessions, new Date(ctx.now).toISOString().slice(0,16), "cash", fmtMoney(p.cash,"NGN"), "sav", fmtMoney(p.savings,"NGN"), "earned", fmtMoney(p.totalEarned,"NGN"), "E", p.energy.toFixed(0), "B", p.belle.toFixed(0), "V", p.vibes.toFixed(0), "job", p.job, p.jobLevel, "eng", p.english, p.englishProgress, "items", p.items.join("+"));
	tickAll();
	// the session's errands, in their old order (split so each step is a phone thing or a place thing). With travel, before the
	// bot leaves for a step somewhere else it first does the later place errands it can do where it stands (SIM-SPEC §1.9);
	// phone things keep their turn. Without travel nothing needs a trip, so the order is exactly the old one.
	const steps: (() => void)[] = [
		() => { if (p.pendingEvent) tryAct({ type: 'resolveEvent', choice: p.pendingEvent.options[0].key }); },
		() => { if (p.hygiene < 40) tryAct({ type: 'leisure', key: 'bathe' }); },
		// maintenance
		() => {
			if (NOTRAVEL) {
				if (p.belle < 45) { if (tryAct({ type: 'eat', key: eatKey() })) eats++; }
				return;
			}
			// the cheapest food here may be a snack (boli is +22): the bot eats until it is past the old threshold, like a player would
			for (let n = 0; p.belle < 45 && n < 3; n++) {
				if (!tryAct({ type: 'eat', key: eatKey() })) break;
				eats++;
			}
		},
		() => { if (p.passport === 'none') tryAct({ type: 'applyPassport' }); },
		() => { if (p.vibes < 45) tryAct({ type: 'leisure', key: 'call' }); },
		() => { if (p.vibes < 40) tryAct({ type: 'leisure', key: 'beach' }); },
		() => { tryAct({ type: 'leisure', key: 'call' }); },
		() => { tryAct({ type: 'leisure', key: 'worship' }); },
		// career ladder
		() => { if (!p.job) tryAct({ type: 'takeJob', key: 'pos' }); },
		() => { if (p.job !== career) for (const need of NG_JOBS[career].needs ?? []) if (!p.items.includes(need)) tryAct({ type: 'buy', key: need }); },
		() => { if (p.job !== career) tryAct({ type: 'takeJob', key: career }); },
		() => { if (p.start === 'uncle' && !p.borrowed) tryAct({ type: 'borrow' }); },
		() => { if (p.housing === 'squat' && p.cash > 40_000 * 100) tryAct({ type: 'move', key: 'facemeface' }); },
		() => { if (policy === 'homebody') homebody(); },
		() => { if (policy === 'landlord') landlord(); },
		// plan
		() => { if (!p.plan) tryAct({ type: 'choosePlan', dest, route }); },
		// proof of funds the officer wants HELD (funds.ts POF_RULES 'hold': the UK): save it first, once the career job and the
		// English are done, so the hold runs while the bot earns the deposit and the fee; a margin rides out the naira and rent
		() => {
			const plan = p.plan;
			if (!HOLD || !plan || plan.visa === 'granted' || p.job !== career || (r.minEnglish > 0 && p.english < r.minEnglish)) return;
			const target = Math.ceil(localCost(p, r.proofOfFunds, DESTS[dest].currency, ctx.now) * HOLD_MARGIN);
			const spare = p.cash - HOLD_RESERVE;
			if (p.savings < target && spare > 0) tryAct({ type: 'deposit', amount: Math.min(spare, target - p.savings) });
		},
		() => {
			if (!p.plan) return;
			if (r.minEnglish > 0 && p.english < r.minEnglish) {
				if (p.englishProgress >= 70) tryAct({ type: 'sitTest' });
				else if (tryAct({ type: 'study' })) studies++;
			}
		},
		() => {
			const plan = p.plan;
			if (!plan) return;
			if (r.minEnglish > 0 && p.english < r.minEnglish) return; // keep grinding
			const pofLocal = localCost(p, r.proofOfFunds, DESTS[dest].currency, ctx.now);
			if (!plan.hasOffer) {
				if (r.pool) tryAct({ type: 'enterPool' });
				else tryAct({ type: 'applyOffer' });
			} else if (r.deposit > 0 && !plan.depositPaid) tryAct({ type: 'payDeposit' });
			else if (plan.visa === 'none' || plan.visa === 'refused') {
				const feeLocal = localCost(p, r.visaFee, DESTS[dest].currency, ctx.now);
				if (HOLD) {
					// the save step above keeps the savings; apply once the hold is done (the fee comes from cash)
					if (!pofCheck(p, plan, ctx.now, ctx.timeScale)?.blocked) tryAct({ type: 'applyVisa' });
				} else if (p.savings < pofLocal) {
					const keep = feeLocal + 20_000 * 100;
					const spare = p.cash - keep;
					if (spare > 0) tryAct({ type: 'deposit', amount: Math.min(spare, pofLocal - p.savings) });
				} else tryAct({ type: 'applyVisa' });
			} else if (plan.visa === 'interview') tryAct({ type: 'answerInterview', choice: INTERVIEW_QUESTIONS[plan.interviewQ!].options[0].key });
			else if (plan.visa === 'granted') {
				if (!plan.ticket) {
					const need = localCost(p, r.ticket, DESTS[dest].currency, ctx.now);
					if (p.cash < need && p.savings > 0) tryAct({ type: 'withdraw', amount: Math.min(p.savings, need - p.cash) });
					tryAct({ type: 'buyTicket' });
				} else tryAct({ type: 'fly' });
			}
		}
	];
	const done = new Set<number>();
	for (let i = 0; i < steps.length && p.phase === 'ng'; i++) {
		if (done.has(i)) continue;
		// ONEPASS=1 (a diagnostic, not the policy): travel on, but nothing is done ahead of its turn
		if (NOTRAVEL || process.env.ONEPASS === '1') {
			steps[i]();
			continue;
		}
		// this step, if it can run here (or is a phone thing)
		look = 'here';
		deferred = false;
		steps[i]();
		look = 'off';
		if (!deferred) continue;
		// it needs a trip: first the later place errands that can be done right here
		for (let j = i + 1; j < steps.length && p.phase === 'ng'; j++) {
			if (done.has(j)) continue;
			look = 'ahead';
			deferred = false;
			skipped = false;
			attempted = false;
			steps[j]();
			look = 'off';
			if (attempted && !deferred && !skipped) done.add(j);
		}
		if (p.phase === 'ng') steps[i]();
	}
	if (p.phase !== 'ng') break;
	if (process.env.TRACE === '1') {
		const key = `${p.job}:L${p.jobLevel} eng=${p.english} offer=${p.plan?.hasOffer} visa=${p.plan?.visa} ticket=${p.plan?.ticket}`;
		if (key !== lastTrace) console.log(`day ${((ctx.now - t0) / HOUR / 24).toFixed(1)} ${key} cash=${fmtMoney(p.cash, 'NGN')} sav=${fmtMoney(p.savings, 'NGN')}`);
		lastTrace = key;
	}
	// work until energy runs out (casual: a couple of shifts, a nap if tired)
	if (CASUAL && p.energy < 30) tryAct({ type: 'rest' });
	let sessionShifts = 0;
	while (sessionShifts < SHIFTS_PER_SESSION && tryAct({ type: 'work' })) { shifts++; sessionShifts++; if (p.shift) { shiftTasks(); ctx.now = p.shift.endsAt + (LATE_H ? LATE_H * HOUR : 1); tickAll(); } }
}

// LEDGER_DAYS: a life abroad until day n (the ledger rules want the same 28 days from every bot, and the money abroad)
while (LEDGER_DAYS && p.phase === 'abroad' && ctx.now < t0 + LEDGER_DAYS * 24 * HOUR) {
	ctx.now += SESSION_GAP;
	const hour = new Date(ctx.now).getUTCHours();
	if (hour < dayStart || hour > dayEnd) continue;
	tickAll();
	if (p.pendingEvent) tryAct({ type: 'resolveEvent', choice: p.pendingEvent.options[0].key });
	if (p.hygiene < 40) tryAct({ type: 'leisure', key: 'bathe' });
	for (let n = 0; p.belle < 45 && n < 3; n++) if (!tryAct({ type: 'eat', key: eatKey() })) break;
	if (p.vibes < 45) tryAct({ type: 'leisure', key: 'call' });
	if (p.cash > 600 * 100 && ctx.now % 5 === 0) tryAct({ type: 'sendHome', naira: 20_000 });
	if (p.cash > 1_500 * 100) tryAct({ type: 'deposit', amount: 300 * 100 });
	if (CASUAL && p.energy < 30) tryAct({ type: 'rest' });
	for (let k = 0; k < 2; k++) {
		const job = Object.keys(ABROAD_JOBS[p.city] ?? {}).find((j) => tryAct({ type: 'work', job: j }));
		if (!job || !p.shift) break;
		ctx.now = p.shift.endsAt + 1;
		tickAll();
	}
}
const days = ((ctx.now - t0) / HOUR / 24).toFixed(1);
console.log(`${dest}/${route} start=${start} career=${career} seed=${seed}`);
console.log(`phase=${p.phase} days=${days} sessions=${sessions} shifts=${shifts} eats=${eats} studies=${studies} applied=${firstApplied === null ? 'never' : ((firstApplied - t0) / HOUR / 24).toFixed(2)}${stoves ? ` stoves=${stoves}` : ''}`);
console.log(`english=${p.english} job=${p.job} L${p.jobLevel} cash=${fmtMoney(p.cash, p.currency)} savings=${fmtMoney(p.savings, p.currency)} vibes=${p.vibes.toFixed(0)} pressure=${p.pressure.toFixed(0)}`);
// SIM-SPEC §1.9: in-city trips, the fares paid (naira minor) and everything earned (naira minor, at the end's rate)
console.log(`travel trips=${trips} fares=${Math.round(p.faresNaira ?? 0)} earned=${Math.round(toNaira(p.totalEarned, p.currency, ctx.now))} km=${(p.travelKm ?? 0).toFixed(1)} stranded=${blessings}${NOTRAVEL ? ' (NOTRAVEL)' : ''}`);
console.log(`plan=${JSON.stringify(p.plan)}`);
console.log(`milestones=${p.milestones.join(',')} score=${p.score}`);
// WORK-SPEC §6.15, §11.3: what the task bot did, the end state's hash and the salts on the bot's own ctx (none, always)
console.log(`tasks done=${tDone} stars=${tStars} tipsNaira=${Math.round(tTipsNaira)} early=${tEarly} policy=${TASKS || 'unset'}`);
if (LEDGER) {
	// every row: a change (no zero rows), in a chain (each row's balances are the last ones plus its change; a currency
	// closes at 0 before the next opens), ending on the bot's balances; 'other' rows are money no mark labelled
	ledgerCheck('end');
	const rows = ledgerTake(p, ctx.now) ?? [];
	let cash = ledger0.cash, sav = ledger0.savings, cur = ledger0.cur, chain = true, why = '';
	for (const x of rows) {
		if (x.cur !== cur) {
			if (cash !== 0 || sav !== 0) (chain = false), (why ||= `currency ${cur}→${x.cur} with ${cash}/${sav} left`);
			cur = x.cur;
		}
		cash += x.dCash;
		sav += x.dSavings;
		if (x.cash !== cash || x.savings !== sav) (chain = false), (why ||= `row ${x.kind} "${x.label}" says ${x.cash}/${x.savings}, sum ${cash}/${sav}`);
	}
	if (cash !== p.cash || sav !== p.savings || cur !== p.currency) (chain = false), (why ||= `end ${cash}/${sav} ${cur} vs bot ${p.cash}/${p.savings} ${p.currency}`);
	const other = rows.filter((x) => x.kind === 'other').length;
	const zero = rows.filter((x) => !x.dCash && !x.dSavings).length;
	const badKind = rows.filter((x) => !(LEDGER_KINDS as readonly string[]).includes(x.kind)).length;
	const kinds: Record<string, number> = {};
	for (const x of rows) kinds[x.kind] = (kinds[x.kind] ?? 0) + 1;
	// the proof-of-funds statement: steps rise, the last is today's savings
	const f = p.funds;
	const fundsOk = !!f && f.cur === p.currency && f.rows.length > 0 && f.rows[f.rows.length - 1].bal === p.savings && f.rows.every((x, i) => i === 0 || x.bal > f.rows[i - 1].bal);
	console.log(`ledger rows=${rows.length} other=${other} zero=${zero} badkind=${badKind} pending=${ledgerBad.length} chain=${chain ? 'ok' : 'FAIL'} funds=${fundsOk ? 'ok' : 'FAIL'} fundsBytes=${JSON.stringify(p.funds ?? null).length} days=${((ctx.now - t0) / HOUR / 24).toFixed(1)} phase=${p.phase} kinds=${Object.entries(kinds).map(([k, n]) => `${k}:${n}`).join(',')}`);
	if (why) console.log(`ledger chain: ${why}`);
	if (ledgerBad.length) console.log(`ledger pending: ${ledgerBad.join('; ')}`);
	if (other) console.log(`ledger other: ${rows.filter((x) => x.kind === 'other').slice(0, 5).map((x) => `day ${((x.gameAt - t0) / HOUR / 24).toFixed(2)} ${x.dCash}/${x.dSavings}`).join('; ')}`);
}
console.log(`statehash=${hash32(JSON.stringify(p))} salts=${[ctx.betSalt ? 'bet' : '', (ctx as Ctx & { taskSalt?: string }).taskSalt ? 'task' : ''].filter(Boolean).join('+') || 'none'}`);
if (policy === 'landlord') {
	const x = p.props[0];
	const mark = x ? x.mark : 0;
	// the mark is in naira (the house stays in Nigeria); cash flows were naira while the bot was in Nigeria
	console.log(`landlord=${landlordBought ? `bought day ${((landlordBought - t0) / HOUR / 24).toFixed(1)} for ${fmtMoney(landlordPaid, 'NGN')}; advance in ${fmtMoney(advanceIn, 'NGN')}, rent in ${fmtMoney(rentIn, 'NGN')}, dues ${fmtMoney(duesOut, 'NGN')}; mark ${fmtMoney(mark, 'NGN')}; P&L ${fmtMoney(mark + advanceIn + rentIn - duesOut - landlordPaid, 'NGN')} (${(((mark + advanceIn + rentIn - duesOut - landlordPaid) / landlordPaid) * 100).toFixed(1)} %); tenant ${x?.units[0].tenant ? x.units[0].tenant.type : 'none'}` : 'never bought'}`);
}
if (policy === 'homebody') {
	const placed = p.pieces.filter((c) => c.at && c.city === p.city);
	console.log(`home=${homeLog.join(', ') || 'nothing bought'}; spent ${fmtMoney(homeSpent, 'NGN')}; owned ${p.pieces.length} pieces, ${placed.length} placed in ${p.city}`);
}
