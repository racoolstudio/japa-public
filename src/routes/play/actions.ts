import { fail, redirect } from '@sveltejs/kit';
import { DEFAULT_LOOK, isFree, type Look } from '#lib/game/avatar.ts';
import type { Actions } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { GameError, NG_CITIES, type Action, type City, type Dest, type Route } from '#lib/game/types.ts';
import { runAction, runTask, transfer, createPlayer, reportPlayer, rowToState, ctxNow, actResult, StaleAtError, withPlayer, addFeed, asGift, assertCanGive, commitTick, lastGaveAt } from '#lib/server/players.ts';
import { TASK, type PrefsAction, type TaskAction } from '#lib/game/tasks.ts';
import { MONEY_RULES } from '#lib/game/moneyRules.ts';
import { isGoMode, MODES, type GoMode, type Mode, type UseHomeKind } from '#lib/sim/contract.ts';
import { postGist, likeGist, relationAsk, relationAnswer, relationBreak, createSquad, joinSquad, leaveSquad, kickFromSquad, rotateSquadCode, rentPlot, govRun, govVote, knock, foodGift, bail, throwParty, sprayMore, attendParty, requestSong, setPolicy, bookBillboard, askMoney, answerMoney, appoint, moveToNewLife } from '#lib/server/social.ts';
import { ChatError, postMessage } from '#lib/server/chat.ts';
import { BAIL, FOOD_GIFT, LANDLORD_RULES, NEW_LIFE, PARTY, PROPERTY, RADIO } from '#lib/game/config.ts';
import { lagosDate, lifeCarry, travelTo } from '#lib/game/engine.ts';
import type { TripResult } from '#lib/sim/contract.ts';
import { PLACES } from '#lib/game/places.ts';
import { HomeError, parseHomeAction } from '#lib/game/room.ts';
import { HOME } from '#lib/game/home.ts';
import { allow, clientNetwork, refundToken } from '#lib/server/ratelimit.ts';
import { changeUnverifiedEmail, verifyLinkFor } from '#lib/server/verify.ts';
import { db, schema } from '#lib/server/db/index.ts';
import { changePassword, newToken } from '#lib/server/auth.ts';
import { mailLive, reserveMail, sendMail } from '#lib/server/mail.ts';
import { clashNote, emailClaimOf, emailKey, inboxOwner } from '#lib/server/emailKey.ts';
import { SIGNUP } from '#lib/server/publicLimits.ts';
import * as env from '$app/env/private';

/**
 * ?/act actions that run the room logic (auto-placing the movers, validating the room). They also take a token
 * from the editor's `home:` bucket (2 a second, burst 8), so ?/act and ?/home together cannot double one
 * player's room work, and moving house has its own slower bucket on top (security review: each move re-lays
 * every piece in the city).
 */
const HOME_ACTS: ReadonlySet<string> = new Set(['buyFurniture', 'homeEdit', 'homeSell', 'homeTidy', 'japaSale', 'move', 'moveIn', 'endLease', 'sellHome', 'buyMyRental']);
/** a move re-lays every piece in the city: moving house and moving into your own house share the slower bucket */
const MOVE_ACTS: ReadonlySet<string> = new Set(['move', 'moveIn']);
/**
 * Room work is synchronous CPU (auto-placing every piece: 20-40 ms on a full room, more cold). The per-player buckets cap one
 * account; this one caps all of them together, so many accounts cannot queue stall after stall on the one event loop
 * (security review DOS-7). Under load a home action answers 429 instead of freezing everyone. ?/home should share it.
 */
export const HOME_GLOBAL = { key: 'home:all', rate: 10, burst: 30 } as const;
const homeRateOk = (userId: number, type: string) =>
	!HOME_ACTS.has(type) || (allow(`home:${userId}`, 2, 8) && (!MOVE_ACTS.has(type) || allow(`move:${userId}`, 0.1, 4)) && allow(HOME_GLOBAL.key, HOME_GLOBAL.rate, HOME_GLOBAL.burst));
/**
 * A home action refused before any room work (homeSell of a piece you do not have, endLease with no lease) gives its
 * shared token back: ten accounts sending cheap refusals used to use up the bucket and turn honest tidies away
 * (DOS-7 side effect). A refusal that took real time (the room was laid out, then refused) keeps the charge.
 */
const CHEAP_REFUSAL_MS = 5;
const refundHome = (type: string, startedAt: number) => {
	if (HOME_ACTS.has(type) && performance.now() - startedAt < CHEAP_REFUSAL_MS) refundToken(HOME_GLOBAL.key, HOME_GLOBAL.rate, HOME_GLOBAL.burst);
};

const SIMPLE = new Set(['clockOut', 'rest', 'lecture', 'exam', 'study', 'sitTest', 'quitJob', 'borrow', 'dropPlan', 'applyOffer', 'enterPool', 'payDeposit', 'applyVisa', 'buyTicket', 'fly', 'applyPr', 'applyCitizenship', 'ijgb', 'returnHome', 'daily', 'applyPassport', 'sellCar', 'homeTidy', 'japaSale', 'payBail']);

/** every city a lease or a house can be in */
const CITIES: readonly City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];

/** the optional `go` form field (SIM-SPEC §1.6): 'auto' or a mode; '' or missing is no trip */
export function parseGo(f: FormData): GoMode | undefined {
	const raw = String(f.get('go') ?? '').trim();
	if (!raw) return undefined;
	if (!isGoMode(raw)) throw new GameError('No such transport.');
	return raw;
}

function parseAction(f: FormData): Action {
	const type = String(f.get('type') ?? '');
	const s = (k: string) => String(f.get(k) ?? '').trim();
	const n = (k: string) => Number(String(f.get(k) ?? '').replace(/[,\s]/g, ''));
	/** a number field that must be finite: 'abc' or '1e999' is a 400, never NaN in the engine */
	const num = (k: string, what = 'Enter a number.') => {
		const x = n(k);
		if (!Number.isFinite(x)) throw new GameError(what);
		return x;
	};
	/** a whole number ≥ 0 that is safe (ids, seeds, weeks, units): '1.5', '-1', '1e999' or 'abc' is a 400 */
	const int = (k: string, what: string) => {
		const raw = s(k);
		const x = Number(raw);
		if (!raw || !Number.isSafeInteger(x) || x < 0) throw new GameError(what);
		return x;
	};
	/** an enum field: only the listed values get through (no '__proto__', 'constructor', 'toString') */
	const oneOf = <T extends string>(k: string, list: readonly T[], what: string): T => {
		const v = s(k);
		if (!(list as readonly string[]).includes(v)) throw new GameError(what);
		return v as T;
	};
	switch (type) {
		case 'work':
			return { type, job: s('job') || undefined };
		case 'eat':
		case 'leisure':
		case 'buy':
		case 'takeJob':
			return { type, key: s('key') };
		// renting (PROPERTY-SPEC §3.1): the verified agent unless the form says Agent Jide (street) or the guarantor
		case 'move':
			return { type, key: s('key'), agent: s('agent') ? oneOf('agent', ['verified', 'street', 'guarantor'] as const, 'No such agent.') : undefined };
		case 'endLease':
			return { type, city: oneOf<City>('city', CITIES, 'No such city.') };
		case 'payArrears': {
			if (s('prop')) {
				const prop = Number(s('prop'));
				if (!Number.isSafeInteger(prop) || prop < 0) throw new GameError('That is not yours.');
				return { type, prop };
			}
			return s('city') ? { type, city: oneOf<City>('city', CITIES, 'No such city.') } : { type };
		}
		// Japa Houses, owning and letting (PROPERTY-SPEC §3.1): ids, seeds and weeks are safe integers ≥ 0, enums from lists,
		// rules a comma list of board keys (unique, at most 3). The engine checks the rest (yours, here, cash, cooldowns).
		case 'buyHome': {
			const listing = int('listing', 'No such listing.');
			if (listing > 4) throw new GameError('No such listing.');
			return { type, city: oneOf('city', NG_CITIES, 'Pick a Nigerian city.'), week: int('week', "This week's listings changed. Reloaded."), listing };
		}
		case 'buyMyRental':
			return { type };
		case 'moveIn':
		case 'sellHome':
		case 'unlistHome':
		case 'repairHome':
		case 'perfectTitle':
		case 'paintSign':
			return { type, prop: int('prop', 'That is not yours.') };
		case 'listHome': {
			const rules = s('rules') ? s('rules').split(',').map((r) => r.trim()).filter(Boolean) : [];
			if (rules.length > PROPERTY.letting.maxRules || new Set(rules).size !== rules.length || rules.some((r) => !Object.hasOwn(LANDLORD_RULES, r)))
				throw new GameError(`Up to ${PROPERTY.letting.maxRules} rules from the board, once each.`);
			const ask = Number(oneOf('ask', ['85', '100', '115', '130'] as const, 'Ask 85, 100, 115 or 130 % of market.')) as 85 | 100 | 115 | 130;
			return { type, prop: int('prop', 'That is not yours.'), ask, rules, manager: oneOf('manager', ['agent', 'family'] as const, 'The agent or Uncle Bayo.') };
		}
		case 'pickTenant':
		case 'passApplicant':
			return { type, prop: int('prop', 'That is not yours.'), seed: int('seed', 'That applicant has gone. Lagos does not wait.') };
		case 'tenant': {
			const d = oneOf('do', ['remind', 'notice', 'forgive', 'renew', 'release'] as const, 'Remind, notice, forgive, renew or release.');
			const rise = d === 'renew' ? (Number(oneOf('rise', ['0', '5', '10', '20'] as const, 'A rise of 0, 5, 10 or 20 %.')) as 0 | 5 | 10 | 20) : undefined;
			return { type, prop: int('prop', 'That is not yours.'), unit: int('unit', 'Nobody lives in that unit.'), do: d, ...(rise !== undefined ? { rise } : {}) };
		}
		case 'homeUse':
			return { type, prop: int('prop', 'That is not yours.'), use: oneOf('use', ['vacant', 'family', 'mummy'] as const, 'Vacant, Uncle Dayo, or Mummy.') };
		case 'setManager':
			return { type, prop: int('prop', 'That is not yours.'), manager: oneOf('manager', ['agent', 'family'] as const, 'The agent or Uncle Bayo.') };
		case 'audit':
			return { type, prop: int('prop', 'That is not yours.'), how: oneOf('how', ['call', 'lawyer', 'visit'] as const, 'Call, the lawyer, or a visit.') };
		case 'houseSettings':
			return { type, hide: ['1', 'true', 'on'].includes(s('hide')) };
		case 'deposit':
		case 'withdraw':
			return { type, amount: Math.round(num('amount', 'Enter an amount.') * 100) };
		case 'choosePlan':
			return { type, dest: oneOf<Dest>('dest', ['uk', 'ca', 'us'], 'No such route.'), route: oneOf<Route>('route', ['study', 'work'], 'No such route.') };
		case 'answerInterview':
		case 'resolveEvent':
			return { type, choice: s('choice') };
		case 'sendHome':
			return { type, naira: Math.round(num('naira', 'Enter an amount in naira.')) };
		case 'buyCar':
		case 'buyBusiness':
		case 'hustle':
			return { type, key: s('key') };
		case 'buyLand':
		case 'sellLand':
			return { type, count: Math.max(1, Math.floor(n('count') || 1)) };
		case 'casino':
			return { type, stake: Math.round(num('stake', 'Enter a stake.') * 100) };
		case 'travel':
			return { type, to: oneOf<City>('to', NG_CITIES, 'Pick another Nigerian city.'), mode: oneOf('mode', ['bus', 'economy', 'business', 'first', 'jet'] as const, 'No such ticket.'), ...(['1', 'true', 'on'].includes(s('giveUp')) ? { giveUp: true } : {}) };
		case 'buyJet':
		case 'buyFurniture':
			return { type, key: s('key') };
		// Japa Home on ?/act (the Japa desk's sale, a Sell button): the same engine path as the editor's ?/home
		case 'homeSell': {
			const id = Number(s('id'));
			if (!Number.isSafeInteger(id) || id <= 0) throw new GameError('That is not yours.');
			return { type, id };
		}
		case 'homeEdit': {
			// one `json` field, checked by the same guard as ?/home (≤ 4 KB, integers, known keys, no extra fields)
			const raw = f.get('json');
			if (typeof raw !== 'string' || raw.length > HOME.ops.jsonChars) throw new HomeError('Bad plan.');
			const a = parseHomeAction(raw);
			if (a.type !== 'homeEdit') throw new HomeError('Bad plan.');
			return a;
		}
		case 'hunt':
			return { type, place: s('place') };
		case 'gist':
			return { type, npc: s('npc') };
		case 'steal':
			return { type, key: s('key') };
		// the shared justice path (justice.ts): the court case and the jail actions
		case 'court':
			return { type, plea: oneOf('plea', ['guilty', 'notGuilty'] as const, 'Plead guilty or not guilty.'), defence: oneOf('defence', ['legalAid', 'lawyer'] as const, 'Free legal aid or a private lawyer.'), ...(['1', 'true', 'on'].includes(s('bribe')) ? { bribe: true } : {}) };
		case 'police':
			return { type, op: oneOf('op', ['report', 'handIn', 'collect'] as const, 'Nothing like that at the desk.') };
		case 'jailAct':
			return { type, key: oneOf('key', ['exercise', 'read', 'talk', 'writeHome'] as const, 'Nothing like that in here.') };
		case 'enrol':
			return { type, dept: s('dept') };
		case 'setAvatar': {
			const look: Record<string, unknown> = {};
			for (const k of ['body', 'face', 'eyes', 'brows', 'mouth', 'hair', 'hairColor', 'beard', 'top', 'topColor', 'fabric', 'bottom', 'bottomColor', 'shoes', 'hat', 'glasses', 'jewelry', 'hijabColor', 'hijabFabric']) look[k] = s(k);
			look.skin = Math.floor(n('skin') || 0);
			return { type, look: look as Partial<Look> };
		}
		case 'buyCloth':
			return { type, key: s('key') };
		case 'bet':
			return { type, fixture: Math.floor(num('fixture', 'No such fixture.')), pick: oneOf('pick', ['home', 'draw', 'away'] as const, 'Pick home, draw or away.'), stake: Math.round(num('stake', 'Enter a stake.') * 100) };
		// Japa Sim (SIM-SPEC §1.5, §3.4): the in-city move, and a home piece's use (a piece id; fixed props are negative)
		case 'go':
			return { type, to: s('to').slice(0, 40), mode: oneOf<Mode>('mode', MODES, 'No such transport.') };
		// Wave 0.3: players from before the age question answer it once (the HUD card); the engine refuses a second answer
		case 'declareAge':
			return { type, year: int('year', 'Enter the year you were born, like 1999.'), ...(s('had18') === '1' ? { had18: true } : {}) };
		// CITY-ALIVE §3.6: a lot's service. The id by its shape only (the engine checks it is a lot of your city that offers it)
		case 'lotUse': {
			const lot = s('lot');
			if (!/^b-[0-9a-z]{5}$/.test(lot)) throw new GameError('No such place.');
			return { type, lot, use: oneOf('use', ['meds', 'gp', 'groom', 'wash'] as const, 'They do not do that here.') };
		}
		case 'useHome': {
			const piece = Number(s('piece'));
			if (!s('piece') || !Number.isSafeInteger(piece) || piece === 0) throw new GameError('That is not in your room.');
			return { type, use: oneOf<UseHomeKind>('use', ['watch', 'listen', 'play', 'relax', 'pray', 'refuel'] as const, 'Nothing like that at home.'), piece };
		}
	}
	if (SIMPLE.has(type)) return { type } as Action;
	throw new GameError('Unknown action.');
}

/**
 * WORK-SPEC §6.5: `type=task` (op=open|answer|pass, i 0-3, sid = the shift's startedAt, picks = ids joined by "," or
 * repeated) and `type=prefs` (tasks=on|off). Null when the form is another action.
 */
function parseTask(f: FormData): TaskAction | PrefsAction | null {
	const type = String(f.get('type') ?? '');
	if (type === 'prefs') {
		const v = String(f.get('tasks') ?? '').trim();
		if (v !== 'on' && v !== 'off') throw new GameError('Pick on or off.');
		return { type: 'prefs', tasks: v === 'on' };
	}
	if (type !== 'task') return null;
	const op = String(f.get('op') ?? '').trim();
	if (op !== 'open' && op !== 'answer' && op !== 'pass') throw new GameError('Unknown action.');
	// (gate, 14 Oct; atk) a missing or empty i is refused, not read as offer 0 (Number('') is 0)
	const iRaw = String(f.get('i') ?? '').trim();
	const i = /^[0-3]$/.test(iRaw) ? Number(iRaw) : NaN;
	const sid = Number(String(f.get('sid') ?? '').trim());
	if (!Number.isInteger(i) || i < 0 || i > 3 || !Number.isSafeInteger(sid) || sid <= 0) throw new GameError('That customer has gone. No wahala.');
	if (op !== 'answer') return { type: 'task', op, i, sid };
	const raw = f.getAll('picks').map((x) => String(x));
	if (raw.join(',').length > 20 * 7 + 20) throw new GameError('Pick again.');
	const picks = raw.flatMap((x) => x.split(',')).map((x) => x.trim()).filter(Boolean);
	return { type: 'task', op, i, sid, picks };
}

export const actions: Actions = {
	act: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		if (!allow(`act:${user.id}`, 4, 12)) return fail(429, { error: 'Too fast. Even Lagos has traffic.', t: Date.now() });
		const f = await request.formData();
		// WORK-SPEC §6.5, §6.8: a task op or the Tasks switch; its own bucket (8 a minute, burst 4) on top of act:
		try {
			const task = parseTask(f);
			if (task) {
				if (task.type === 'task' && !allow(`task:${user.id}`, TASK.rate.perMin / 60, TASK.rate.burst)) return fail(429, { error: 'Too fast. Wait a moment.', t: Date.now() });
				const r = runTask(user.id, task);
				return { ok: true as const, logs: r.logs, t: Date.now(), at: null, ...(r.reply.view ? { view: r.reply.view } : {}), ...(r.reply.task ? { task: r.reply.task } : {}) };
			}
		} catch (e) {
			if (e instanceof GameError) return fail(400, { error: e.message, t: Date.now() });
			throw e;
		}
		let charged = '';
		let startedAt = 0;
		try {
			const action = parseAction(f);
			const go = parseGo(f);
			if (!homeRateOk(user.id, action.type)) return fail(429, { error: 'Too fast. Even Lagos has traffic.', t: Date.now() });
			charged = action.type;
			startedAt = performance.now();
			const at = String(f.get('at') ?? '').trim().slice(0, 40) || undefined;
			// CITY-ALIVE §5.4: the place a go-and-do button was pressed for (≤ 40 chars; runAction keeps it only if it is a place here)
			const to = String(f.get('to') ?? '').trim().slice(0, 40) || undefined;
			// SIM-SPEC §1.6: go-and-do in one transaction; the response says where it ran and carries the trip (contract ActResult)
			return actResult(runAction(user.id, action, go, { at, to }));
		} catch (e) {
			if (charged && (e instanceof GameError || e instanceof StaleAtError)) refundHome(charged, startedAt);
			// a tab that thinks you are somewhere else (SIM-SPEC §1.10), or a room edit from a stale tab (HOME-SPEC §5.2): 409
			if (e instanceof StaleAtError) return fail(409, { error: e.message, t: Date.now(), at: e.at });
			if (e instanceof HomeError && e.status === 409) return fail(409, { error: e.message, t: Date.now() });
			if (e instanceof GameError) return fail(400, { error: e.message, t: Date.now() });
			throw e;
		}
	},
	placePref: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		if (!allow(`place-pref:${user.id}`, 2, 8)) return fail(429, { error: 'Too fast. Try again in a moment.', t: Date.now() });
		const f = await request.formData();
		const place = String(f.get('place') ?? '').trim();
		const op = String(f.get('op') ?? '').trim();
		try {
			const out = withPlayer(user.id, (p) => {
				if (!PLACES[p.city].some((x) => x.id === place)) throw new GameError('That place is not in your city.');
				if (op !== 'pin') throw new GameError('Unknown place preference.');
				const pins = new Set(p.placePins ?? []);
				if (pins.has(place)) pins.delete(place);
				else pins.add(place);
				p.placePins = [...pins].slice(0, 12);
			});
			return { ok: true, t: Date.now(), pins: out.p.placePins ?? [] };
		} catch (e) {
			if (e instanceof GameError) return fail(400, { error: e.message, t: Date.now() });
			throw e;
		}
	},
	send: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		if (!allow(`send:${user.id}`, 0.5, 5)) return fail(429, { error: 'Too many transfers.', t: Date.now() });
		const f = await request.formData();
		const to = String(f.get('to') ?? '').trim().replace(/^@/, '');
		const amount = Math.round(Number(String(f.get('amount') ?? '').replace(/[,\s]/g, '')) * 100);
		try {
			const { logs } = transfer(user.id, to, amount);
			return { ok: true, logs, t: Date.now() };
		} catch (e) {
			if (e instanceof GameError) return fail(400, { error: e.message, t: Date.now() });
			throw e;
		}
	},
	/** kept for no-JS (SIM-SPEC §8.3): the same gate and limits as /api/chat/say; a refusal is { error, code } and the page shows it */
	say: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		const f = await request.formData();
		const channel = String(f.get('channel') ?? 'naija').slice(0, 40);
		const body = String(f.get('body') ?? '');
		const pid = (db.select({ id: schema.players.id }).from(schema.players).where(eq(schema.players.userId, user.id)).get())?.id;
		if (!pid) return fail(400, { error: 'No player.', code: 'notFound', t: Date.now() });
		try {
			postMessage(user, pid, channel, body);
			return { ok: true, said: true, t: Date.now() };
		} catch (e) {
			if (e instanceof ChatError) return fail(e.status, { ...e.toBody(), t: Date.now() });
			throw e;
		}
	},
	social: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		if (!allow(`social:${user.id}`, 1, 6)) return fail(429, { error: 'Slow down.', t: Date.now() });
		const f = await request.formData();
		const kind = String(f.get('kind') ?? '');
		const s = (k: string) => String(f.get(k) ?? '').trim();
		/** a row id: a positive whole number, never NaN, -1 or 1.5 */
		const id = (k: string, what = 'Not found.') => {
			const x = Number(s(k));
			if (!s(k) || !Number.isSafeInteger(x) || x <= 0) throw new GameError(what);
			return x;
		};
		/** a whole number cell index, 0 or more; '' and 'abc' are refused instead of becoming 0 or NaN */
		const cell = (k: string) => {
			const x = Number(s(k));
			if (!s(k) || !Number.isSafeInteger(x) || x < 0) throw new GameError('Pick a plot on the map.');
			return x;
		};
		/** money typed by a player: finite, or a 400 */
		const money = (k: string, what: string) => {
			const x = Number(s(k).replace(/[,\s]/g, ''));
			if (!s(k) || !Number.isFinite(x)) throw new GameError(what);
			return x;
		};
		try {
			// the tick first, in its own transaction: a refusal inside the nested transactions below (a party with `go`, a
			// plot, any social helper that wraps itself) cannot undo the tick's rolls (security review ECON-2)
			commitTick(user.id);
			// the party pot is money other players pick up: spraying it passes the same gate as a transfer (security review AUTHZ-2)
			if (kind === 'party' || kind === 'spray') assertCanGive(user.id, Math.round(money('spray', 'Enter how much you will spray.') * 100));
			// SIM-SPEC §1.6: party, attend and spray are place actions; with `go` the trip and the action share one transaction
			const go = ['party', 'attend', 'spray'].includes(kind) ? parseGo(f) : undefined;
			if (go) {
				const out = db.transaction(() => {
					let place = s('place');
					if (kind !== 'party') {
						const party = db.select().from(schema.parties).where(eq(schema.parties.id, id('party', 'No such party.'))).get();
						if (!party || party.until < Date.now()) throw new GameError('That party is over. The chairs are stacked.');
						place = party.place;
					}
					const w = withPlayer(user.id, (p, ctx) => travelTo(p, place, ctx, go));
					const moved = w.result;
					addFeed(w.p.id, moved.logs, Date.now());
					const logs = kind === 'party'
						? throwParty(user.id, s('place'), Math.round(money('spray', 'Enter how much you will spray.') * 100), PARTY.hostFee, PARTY.minSpray, PARTY.hours)
						: kind === 'spray'
							? sprayMore(user.id, id('party', 'No such party.'), Math.round(money('spray', 'Enter how much you will spray.') * 100))
							: asGift(() => attendParty(user.id, id('party', 'No such party.'), PARTY.attendVibes, PARTY.attendBelle, PARTY.pickMin, PARTY.pickMax));
					return { logs: [...moved.logs, ...logs], trip: moved.trip as TripResult | undefined, at: place };
				});
				return { ok: true, logs: out.logs, t: Date.now(), ...(out.trip ? { trip: out.trip } : {}), at: out.at, did: { type: kind, params: {} } };
			}
			let logs: { kind: string; text: string }[] = [];
			switch (kind) {
				case 'post':
					postGist(user.id, s('body'), s('place') || null);
					logs = [{ kind: 'info', text: 'Gist posted.' }];
					break;
				case 'like':
					likeGist(user.id, id('post', 'No such post.'));
					return { ok: true, t: Date.now() };
				case 'report':
					logs = reportPlayer(user.id, s('handle')).logs;
					break;
				case 'ask': {
					// only the three steps exist: 'xyz' or 'constructor' must never reach the relationship code
					const what = s('what');
					if (what !== 'date' && what !== 'engage' && what !== 'marry') throw new GameError('Ask them to date, get engaged or marry.');
					logs = relationAsk(user.id, s('handle'), what);
					break;
				}
				case 'answer':
					logs = relationAnswer(user.id, id('relation', 'No such request.'), s('accept') === '1');
					break;
				case 'breakup':
					logs = relationBreak(user.id);
					break;
				case 'squadCreate': {
					const code = createSquad(user.id, s('name'));
					logs = [{ kind: 'good', text: `Squad created. Invite code: ${code}` }];
					break;
				}
				case 'squadJoin': {
					const name = joinSquad(user.id, s('code'));
					logs = [{ kind: 'good', text: `You joined ${name}.` }];
					break;
				}
				case 'squadLeave':
					leaveSquad(user.id);
					logs = [{ kind: 'info', text: 'You left the squad.' }];
					break;
				// the owner's tools without JavaScript (POST /api/squad does the same for the squad card); NotSquadOwnerError is a GameError: 400
				case 'squadKick': {
					const r = kickFromSquad(user.id, s('handle'));
					logs = [{ kind: 'info', text: `@${r.handle} is out of the squad. New invite code: ${r.code}` }];
					break;
				}
				case 'squadRotate':
					logs = [{ kind: 'good', text: `New invite code: ${rotateSquadCode(user.id)}. Old invites no longer work.` }];
					break;
				case 'plot':
					logs = rentPlot(user.id, cell('col'), cell('row'));
					break;
				case 'govRun':
					logs = govRun(user.id, s('manifesto'));
					break;
				case 'govVote':
					logs = govVote(user.id, id('candidate', 'No such candidate.'));
					break;
				case 'knock':
					logs = knock(user.id, s('handle'));
					break;
				case 'foodGift':
					logs = foodGift(user.id, s('handle'), FOOD_GIFT.price, FOOD_GIFT.belle);
					break;
				case 'bail':
					logs = bail(user.id, s('handle'), BAIL.price);
					break;
				case 'party':
					logs = throwParty(user.id, s('place'), Math.round(money('spray', 'Enter how much you will spray.') * 100), PARTY.hostFee, PARTY.minSpray, PARTY.hours);
					break;
				case 'spray':
					logs = sprayMore(user.id, id('party', 'No such party.'), Math.round(money('spray', 'Enter how much you will spray.') * 100));
					break;
				case 'attend':
					// money picked off the floor is a gift: it spends, it does not send (moneyRules.ts)
					logs = asGift(() => attendParty(user.id, id('party', 'No such party.'), PARTY.attendVibes, PARTY.attendBelle, PARTY.pickMin, PARTY.pickMax));
					break;
				case 'song':
					logs = requestSong(user.id, s('song'), RADIO.requestFee);
					break;
				case 'policy':
					logs = setPolicy(user.id, s('policy'));
					break;
				case 'bookAd':
					logs = bookBillboard(user.id, s('slot'), s('headline'));
					break;
				case 'askMoney':
					logs = askMoney(user.id, s('handle'), money('naira', 'Enter an amount in naira.'), s('note'));
					break;
				case 'answerMoney':
					logs = answerMoney(user.id, id('request', 'No such request.'), s('send') === '1');
					break;
				case 'appoint':
					logs = appoint(user.id, s('portfolio'), s('handle'));
					break;
				default:
					return fail(400, { error: 'Unknown action.', t: Date.now() });
			}
			return { ok: true, logs, t: Date.now() };
		} catch (e) {
			if (e instanceof GameError) return fail(400, { error: e.message, t: Date.now() });
			throw e;
		}
	},
	/** form fields: current, next. Logs out every other device and keeps this one. */
	password: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		if (!allow(`password:${user.id}`, 1 / 60, 5)) return fail(429, { error: 'Too many tries. Wait a minute.', t: Date.now() });
		const f = await request.formData();
		const bad = await changePassword(user.id, String(f.get('current') ?? ''), String(f.get('next') ?? ''), cookies);
		if (bad) return fail(400, { error: bad, t: Date.now() });
		return { ok: true, logs: [{ kind: 'good', text: 'Password changed. Every other device is logged out.' }], t: Date.now() };
	},
	/** form field (optional): next, the page the player was on; the link in the mail brings them back to it (safeNext) */
	resendVerify: async ({ locals, request }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		const next = await request.formData().then((f) => String(f.get('next') ?? '')).catch(() => '');
		if (user.verified) return { ok: true, t: Date.now() };
		if (!allow(`verify:${user.id}`, 1 / 60, 2)) return fail(429, { error: 'Already sent. Check spam.', t: Date.now() });
		const notSent = { error: 'Could not send it right now. Check spam, or try again in an hour.', t: Date.now() };
		// a life whose inbox already had an account (EMAIL-ENUM, emailKey.ts) cannot verify: it gets the same answers and the
		// same caps as a real resend, and the inbox's owner gets the note instead of a link
		const claim = emailClaimOf(user.id);
		if (claim) {
			if (mailLive() && reserveMail(claim, 'verify')) return fail(429, notSent);
			const owner = inboxOwner(claim);
			const origin = env.ORIGIN ?? 'http://localhost:5173';
			const noted = owner && allow(`signup-clash:${emailKey(claim)}`, SIGNUP.clashMail.rate, SIGNUP.clashMail.burst) ? await sendMail(owner.email, 'Someone tried to sign up with your email', clashNote(owner.handle, user.handle, origin), { kind: 'notice' }) : false;
			// about as long as a real send takes, so the answer's timing says nothing either
			if (!noted && mailLive()) await new Promise((r) => setTimeout(r, 150 + Math.random() * 250));
			return { ok: true, logs: [{ kind: 'info', text: 'Verification email sent.' }], t: Date.now() };
		}
		const token = newToken();
		db.update(schema.users).set({ verifyToken: token }).where(eq(schema.users.id, user.id)).run();
		const link = verifyLinkFor(env.ORIGIN ?? 'http://localhost:5173', token, next);
		const sent = await sendMail(user.email, 'Verify your Japa account', `<p>Verify your email so your score counts.</p><p><a href="${link}">${link}</a></p>`, { kind: 'verify' });
		if (!sent) return fail(429, notSent);
		return { ok: true, logs: [{ kind: 'info', text: 'Verification email sent.' }], t: Date.now() };
	},
	/**
	 * "Wrong email? Change it" (Me page): form fields email, next. Only an account that has not verified: a verified email
	 * stays as it is. Signup's rules (changeUnverifiedEmail): deliverable, one account per inbox with the same answer
	 * either way, rate limits per account and per network; the new address gets a new link, the old link dies.
	 */
	changeEmail: async ({ request, locals, getClientAddress }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		const f = await request.formData();
		const r = changeUnverifiedEmail(user, f.get('email'), clientNetwork(getClientAddress()), env.ORIGIN ?? 'http://localhost:5173', String(f.get('next') ?? ''));
		if (!r.ok) return fail(r.status, { error: r.error, t: Date.now() });
		return { ok: true, logs: [{ kind: 'good', text: `Email changed. We sent a link to ${r.masked}. Check Inbox and Spam.` }], t: Date.now() };
	},
	/**
	 * A new life. After "come back for good" it is a fresh birth lottery; mid-life it needs `sure=1` (the profile's
	 * two-tap "Start over") and keeps your start, so nobody re-rolls until they are born rich.
	 * Either way you keep your birth city, dream, traits and look, your squad and your sea plots; a partner is told.
	 * Mid-life, the life must be NEW_LIFE.minAgeMs old (÷ TIME_SCALE).
	 */
	newLife: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) redirect(303, '/login');
		const f = await request.formData();
		const row = db.select().from(schema.players).where(eq(schema.players.userId, user.id)).get();
		if (!row) return fail(400, { error: 'No life to restart.', t: Date.now() });
		const finished = row.phase === 'done';
		if (!finished && String(f.get('sure') ?? '') !== '1') return fail(400, { error: 'Finish this life first, or tap "Start over" twice on your profile.', t: Date.now() });
		const old = rowToState(row);
		if (!finished && old.shift) return fail(400, { error: 'Clock out first. Even a fresh start needs the last pay.', t: Date.now() });
		// a young life cannot start over: the starting cash is a gift, not a salary
		const ts = ctxNow().timeScale;
		const ready = old.createdAt + NEW_LIFE.minAgeMs / ts;
		if (!finished && Date.now() < ready) return fail(400, { error: `Give this life a chance. You can start over from ${lagosDate(ready)}, Lagos time.`, t: Date.now() });
		// money sent out just before a restart would come back to the fresh start (security review ECON-1): wait it out
		const gave = lastGaveAt(row.id);
		const quietTill = gave === null ? 0 : gave + MONEY_RULES.newLifeQuietMs / ts;
		if (Date.now() < quietTill) return fail(400, { error: `You sent money to another player recently. A new life can start from ${lagosDate(quietTill)}, Lagos time.`, t: Date.now() });
		// this week's governor and cabinet allowances belong to the player, not the life: no second claim after a restart;
		// nor do the age answer, the Blessing card and the casino / JapaBet day ledger (Wave 0: lifeCarry), or a new life
		// would be a way round the loss cap and the age gate
		const carry: Record<string, number> = lifeCarry(old);
		for (const k of ['stipendWeek', 'cabinetWeek']) if (typeof old.cooldowns?.[k] === 'number') carry[k] = old.cooldowns[k];
		// the face and hair come along; the bought clothes stayed in the old life's wardrobe
		const look: Look = { ...old.avatar };
		for (const slot of ['top', 'bottom', 'shoes', 'hat', 'glasses', 'jewelry'] as const) if (!isFree(look[slot])) look[slot] = DEFAULT_LOOK[slot];
		// one transaction: the old life goes only if the new one is born
		db.transaction((tx) => {
			tx.delete(schema.players).where(eq(schema.players.id, row.id)).run();
			tx.delete(schema.feed).where(eq(schema.feed.playerId, row.id)).run();
			// the old life's bank statement goes with it (the new life's opens with its starting money)
			tx.delete(schema.ledger).where(eq(schema.ledger.playerId, row.id)).run();
			// houses die with the old life ("The family has already shared them", PROPERTY-SPEC §3.4)
			tx.delete(schema.properties).where(eq(schema.properties.playerId, row.id)).run();
			const born = createPlayer(user.id, user.handle, old.homeCity ?? 'lagos', old.dream, old.traits, look, finished ? null : old.start, carry, old.origin ?? 'NG');
			moveToNewLife(row.id, born.id, user.handle, old.partner, old.stamps ?? []);
		});
		redirect(303, '/play?welcome=1');
	}
};
