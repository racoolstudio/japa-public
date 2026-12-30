/**
 * Japa Home fuzz (HOME-SPEC §9 room-fuzz): random homeEdit batches against every room shape.
 * Invariants: no accepted overlap, no blocked door, no piece across a wall, cash never negative,
 * refund ≤ paid, caps hold, rejected batches change nothing, client canPlace agrees with the server,
 * rehome and migration idempotent.
 * N=2000 node --import tsx scripts/room-fuzz.ts   (N batches per shape, default 2000; SEED to vary)
 */
import { ABROAD_HOUSING, WEEK_MS } from '../src/lib/game/config.ts';
import { PLACES } from '../src/lib/game/places.ts';
import { GameError, isNgCity, type City } from '../src/lib/game/types.ts';
import { HOME, HOME_CATALOG, FLOORS, LEGACY_KEYS, RESALE, WALL_PAINTS, homePrice, itemOf, layerOf, type HomeItem } from '../src/lib/game/home.ts';
import {
	CITY_CURRENCY,
	CITY_ORDER,
	HOUSING_ROOM,
	ROOM_SHAPES,
	applyHomeChange,
	applyHomeOps,
	canPlace,
	chargeFuel,
	initHome,
	isDoorKind,
	japaSale,
	japaSaleValue,
	migrateHome,
	placeInput,
	rankOf,
	rehome,
	sellPiece,
	shapeOf,
	suggestSpot,
	tidy,
	turnPiece,
	validateHome,
	zoneAt,
	type HomeCtx,
	type HomePlayer
} from '../src/lib/game/room.ts';
import type { At, HomeOp, Rot } from '../src/lib/game/homeTypes.ts';

const N = Number(process.env.N ?? 2000);
let seed = Number(process.env.SEED ?? 7) >>> 0;
const rnd = () => {
	seed = (seed + 0x6d2b79f5) >>> 0;
	let t = seed;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const ri = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const NOW = Date.UTC(2026, 9, 8, 12);
const KEYS = Object.keys(HOME_CATALOG);
const PAINTS = Object.keys(WALL_PAINTS);
const FLOOR_KEYS = Object.keys(FLOORS);

const stats = { batches: 0, accepted: 0, rejected: 0, sells: 0, tidies: 0, agree: 0, turns: 0, rehomes: 0, migrations: 0, japaSales: 0, fuel: 0 };
const failures: string[] = [];
function fail(msg: string) {
	if (failures.length < 40) failures.push(msg);
}

function player(city: City, housing: string): HomePlayer {
	const p = {
		city,
		housing,
		phase: isNgCity(city) ? 'ng' : 'abroad',
		currency: CITY_CURRENCY[city],
		cash: pick([0, 50_000, 5_000_000, 50_000_000, 2_000_000_000]),
		savings: 0,
		vibes: 50,
		milestones: [],
		homes: isNgCity(city) ? { [city]: housing } : {},
		jet: null,
		detainedUntil: null,
		vacationUntil: null,
		cooldowns: {},
		rentDueAt: NOW + 2 * 24 * 3_600_000
	} as unknown as HomePlayer;
	initHome(p, NOW);
	return p;
}

// ---------- an independent checker (does not reuse room.ts internals) ----------
function independent(p: HomePlayer): string | null {
	const city = p.city;
	const room = p.rooms[city];
	if (!room) return 'no room';
	const sh = shapeOf(city, room.housing);
	const rank = rankOf(city, room.housing);
	const inG = (x: number, z: number) => x >= 0 && z >= 0 && x < sh.w && z < sh.d;
	const wallH = new Set<string>();
	const wallV = new Set<string>();
	for (let x = 0; x < sh.w; x++) wallH.add(`${x},0`).add(`${x},${sh.d}`);
	for (let z = 0; z < sh.d; z++) wallV.add(`0,${z}`).add(`${sh.w},${z}`);
	for (const [[x1, z1], [x2, z2]] of sh.walls) {
		if (z1 === z2) for (let x = Math.min(x1, x2); x < Math.max(x1, x2); x++) wallH.add(`${x},${z1}`);
		else for (let z = Math.min(z1, z2); z < Math.max(z1, z2); z++) wallV.add(`${x1},${z}`);
	}
	const doorFront = new Set<string>();
	const winFront = new Set<string>();
	const openEdge = new Set<string>(); // 'h' or 'v' edge keys that carry an opening
	const walkEdge = new Set<string>(); // ... that people walk through
	const mainCells: string[] = [];
	const toiletCells: string[] = [];
	sh.openings.forEach((o) => {
		const [[x1, z1], [x2, z2]] = o.seg;
		const cells: [number, number][] = [];
		const edges: string[] = [];
		if (z1 === z2) for (let x = Math.min(x1, x2); x < Math.max(x1, x2); x++) cells.push([x, z1 - 1], [x, z1]), edges.push(`h${x},${z1}`);
		else for (let z = Math.min(z1, z2); z < Math.max(z1, z2); z++) cells.push([x1 - 1, z], [x1, z]), edges.push(`v${x1},${z}`);
		const interior = cells.every(([x, z]) => inG(x, z));
		const walk = isDoorKind(o.kind) || (o.kind === 'slider' && interior);
		for (const e of edges) {
			openEdge.add(e);
			if (walk) walkEdge.add(e);
		}
		const inside = cells.filter(([x, z]) => inG(x, z)).map(([x, z]) => `${x},${z}`);
		if (walk) for (const c of inside) doorFront.add(c);
		if (!isDoorKind(o.kind)) for (const c of inside) winFront.add(c);
		if (o.main) mainCells.push(...inside);
		if (o.kind === 'toiletDoor') toiletCells.push(...inside);
	});
	const fixed = new Set<string>();
	for (const f of sh.fixed) for (let z = f.at[1]; z < f.at[1] + f.fp[1]; z++) for (let x = f.at[0]; x < f.at[0] + f.fp[0]; x++) fixed.add(`${x},${z}`);
	const occ: Record<string, Map<string, number>> = { floor: new Map(), rug: new Map(), ceiling: new Map(), wall: new Map(), window: new Map(), utility: new Map() };
	for (const pc of p.pieces) {
		if (pc.city !== city || !pc.at) continue;
		const it = itemOf(pc.key);
		if (!it) return `unknown key ${pc.key}`;
		const L = layerOf(it);
		const [x, z, r] = pc.at;
		const claim = (layer: string, k: string) => {
			const prev = occ[layer].get(k);
			if (prev !== undefined) return `overlap ${layer} ${k}: ${prev} and ${pc.id}`;
			occ[layer].set(k, pc.id);
			return null;
		};
		if (L === 'utility') {
			const e = claim('utility', 'u');
			if (e) return e;
			if (rank === 0) return 'utility installed at rank 0';
			continue;
		}
		if (L === 'window') {
			const o = sh.openings[x];
			if (!o || z !== 0 || r !== 0 || o.kind === 'door' || isDoorKind(o.kind)) return `bad window at ${pc.at}`;
			const e = claim('window', String(x));
			if (e) return e;
			continue;
		}
		if (L === 'wall') {
			const band = it.band ?? 'mid';
			for (let i = 0; i < it.fp[0]; i++) {
				const cx = r % 2 ? x : x + i;
				const cz = r % 2 ? z + i : z;
				if (!inG(cx, cz)) return `wall item outside ${pc.key}`;
				const edge = r === 0 ? wallH.has(`${cx},${cz}`) : r === 2 ? wallH.has(`${cx},${cz + 1}`) : r === 3 ? wallV.has(`${cx},${cz}`) : wallV.has(`${cx + 1},${cz}`);
				if (!edge) return `wall item ${pc.key} not on a wall`;
				const ek = r === 0 ? `h${cx},${cz}` : r === 2 ? `h${cx},${cz + 1}` : r === 3 ? `v${cx},${cz}` : `v${cx + 1},${cz}`;
				if (openEdge.has(ek)) return `wall item ${pc.key} hangs on an opening`;
				const e = claim('wall', `${cx},${cz},${r},${band}`);
				if (e) return e;
				const zn = zoneAt(sh, cx, cz);
				if (zn === 'host' || (rank === 0 && zn !== 'mine')) return `wall item in ${zn}`;
			}
			continue;
		}
		const [fw, fd] = r % 2 ? [it.fp[1], it.fp[0]] : [it.fp[0], it.fp[1]];
		for (let dz = 0; dz < fd; dz++)
			for (let dx = 0; dx < fw; dx++) {
				const cx = x + dx;
				const cz = z + dz;
				if (!inG(cx, cz)) return `${pc.key} outside the grid at ${pc.at}`;
				if (dx + 1 < fw && wallV.has(`${cx + 1},${cz}`)) return `${pc.key} straddles a wall`;
				if (dz + 1 < fd && wallH.has(`${cx},${cz + 1}`)) return `${pc.key} straddles a wall`;
				const zn = zoneAt(sh, cx, cz);
				if (zn === 'host') return `${pc.key} in a host zone`;
				if (rank === 0 && zn !== 'mine') return `${pc.key} outside your corner`;
				if (L !== 'ceiling' && fixed.has(`${cx},${cz}`)) return `${pc.key} on a fixed prop`;
				if (L === 'floor' && doorFront.has(`${cx},${cz}`)) return `${pc.key} blocks a door at ${cx},${cz}`;
				if (L === 'floor' && it.h >= 1.5 && winFront.has(`${cx},${cz}`)) return `${pc.key} (tall) in front of a window at ${cx},${cz}`;
				const e = claim(L, `${cx},${cz}`);
				if (e) return e;
			}
	}
	// ceiling: hook pieces cover a hook; nets cover at least half of a placed bed
	const sleepCells: Set<string>[] = [];
	for (const pc of p.pieces) {
		if (pc.city !== city || !pc.at) continue;
		const it = itemOf(pc.key)!;
		if (layerOf(it) !== 'floor' || !(it.cat === 'sleep' || (it.fx.sleep ?? 0) > 0)) continue;
		const [x, z, r] = pc.at;
		const [fw, fd] = r % 2 ? [it.fp[1], it.fp[0]] : [it.fp[0], it.fp[1]];
		const cs = new Set<string>();
		for (let dz = 0; dz < fd; dz++) for (let dx = 0; dx < fw; dx++) cs.add(`${x + dx},${z + dz}`);
		sleepCells.push(cs);
	}
	for (const pc of p.pieces) {
		if (pc.city !== city || !pc.at) continue;
		const it = itemOf(pc.key)!;
		if (layerOf(it) !== 'ceiling') continue;
		const [x, z, r] = pc.at;
		const [fw, fd] = r % 2 ? [it.fp[1], it.fp[0]] : [it.fp[0], it.fp[1]];
		const mine = new Set<string>();
		for (let dz = 0; dz < fd; dz++) for (let dx = 0; dx < fw; dx++) mine.add(`${x + dx},${z + dz}`);
		if (it.anchor === 'hook' && !sh.hooks.some(([hx, hz]) => mine.has(`${hx},${hz}`))) return `${pc.key} off the hook`;
		if (it.anchor === 'sleep' && !sleepCells.some((cs) => [...cs].filter((c) => mine.has(c)).length >= cs.size * 0.5)) return `${pc.key} not over a bed`;
	}
	if (sh.corridorMax !== undefined && toiletCells.length) {
		// BFS from the main door to the toilet door through cells with no floor piece and no fixed prop
		const blocked = new Set<string>(fixed);
		for (const pc of p.pieces) {
			if (pc.city !== city || !pc.at) continue;
			const it = itemOf(pc.key)!;
			if (layerOf(it) !== 'floor') continue;
			const [x, z, r] = pc.at;
			const [fw, fd] = r % 2 ? [it.fp[1], it.fp[0]] : [it.fp[0], it.fp[1]];
			for (let dz = 0; dz < fd; dz++) for (let dx = 0; dx < fw; dx++) blocked.add(`${x + dx},${z + dz}`);
		}
		const seen = new Set<string>(mainCells.filter((c) => !blocked.has(c)));
		const q = [...seen];
		while (q.length) {
			const [x, z] = q.shift()!.split(',').map(Number);
			const steps: [number, number, string][] = [[x + 1, z, `v${x + 1},${z}`], [x - 1, z, `v${x},${z}`], [x, z + 1, `h${x},${z + 1}`], [x, z - 1, `h${x},${z}`]];
			for (const [nx, nz, e] of steps) {
				const k = `${nx},${nz}`;
				if (!inG(nx, nz) || seen.has(k) || blocked.has(k)) continue;
				const isWall = e[0] === 'h' ? wallH.has(e.slice(1)) : wallV.has(e.slice(1));
				if (isWall && !walkEdge.has(e)) continue;
				seen.add(k);
				q.push(k);
			}
		}
		if (!toiletCells.some((c) => seen.has(c))) return 'no path to the toilet';
	}
	if (sh.corridorMax !== undefined) {
		const out = p.pieces.filter((pc) => {
			if (pc.city !== city || !pc.at) return false;
			const it = itemOf(pc.key)!;
			const L = layerOf(it);
			if (L !== 'floor' && L !== 'rug') return false;
			const [x, z, r] = pc.at;
			const [fw, fd] = r % 2 ? [it.fp[1], it.fp[0]] : [it.fp[0], it.fp[1]];
			for (let dz = 0; dz < fd; dz++) for (let dx = 0; dx < fw; dx++) if (zoneAt(sh, x + dx, z + dz) === 'out') return true;
			return false;
		});
		if (out.length > sh.corridorMax) return `corridor has ${out.length} pieces`;
	}
	return null;
}

function randomAt(p: HomePlayer, it: HomeItem | undefined, key?: string): At {
	const sh = shapeOf(p.city, p.rooms[p.city]!.housing);
	const L = it ? layerOf(it) : 'floor';
	if (rnd() < 0.03) return [rnd() < 0.5 ? 1.5 : -70, 0, 5 as Rot]; // garbage
	// half the time start from a spot the room logic likes, sometimes nudged, so valid states get explored too
	if (key && rnd() < 0.5) {
		const at = suggestSpot(placeInput(p, p.city), key);
		if (at) return rnd() < 0.6 ? at : [at[0] + ri(-1, 1), at[1] + ri(-1, 1), (rnd() < 0.3 ? ri(0, 3) : at[2]) as Rot];
	}
	if (L === 'window') return [ri(-1, sh.openings.length), 0, 0];
	if (L === 'utility') return rnd() < 0.9 ? [0, 0, 0] : [1, 0, 0];
	return [ri(-1, sh.w), ri(-1, sh.d), ri(0, 3) as Rot];
}
function randomBatch(p: HomePlayer): HomeOp[] {
	const ops: HomeOp[] = [];
	const n = ri(1, 6);
	let tmp = -1;
	const mine = p.pieces.filter((c) => c.city === p.city);
	const tmps: number[] = [];
	for (let i = 0; i < n; i++) {
		const roll = rnd();
		if (roll < 0.35) {
			const key = rnd() < 0.85 ? pick(KEYS) : pick(LEGACY_KEYS);
			const op: HomeOp = { op: 'buy', tmp, key };
			if (rnd() < 0.6) op.at = randomAt(p, itemOf(key), key);
			if (rnd() < 0.2) op.tint = ri(0, 7);
			tmps.push(tmp--);
			ops.push(op);
		} else if (roll < 0.75 && (mine.length || tmps.length)) {
			const id = tmps.length && rnd() < 0.3 ? pick(tmps) : mine.length ? pick(mine).id : pick(tmps);
			const key = mine.find((c) => c.id === id)?.key;
			ops.push({ op: 'place', id: rnd() < 0.02 ? 99_999 : id, at: randomAt(p, key ? itemOf(key) : undefined, key) });
		} else if (roll < 0.85 && mine.length) ops.push({ op: 'box', id: pick(mine).id });
		else if (roll < 0.9 && mine.length) ops.push({ op: 'tint', id: pick(mine).id, tint: ri(0, 6) });
		else {
			const part = pick(['paint', 'feature', 'floor'] as const);
			ops.push({ op: 'finish', part, key: part === 'floor' ? pick(FLOOR_KEYS) : pick(PAINTS), wall: ri(0, 3) as Rot });
		}
	}
	return ops;
}

const ctxFor = (p: HomePlayer): HomeCtx => ({ now: NOW + stats.batches * 60_000, placeIds: PLACES[p.city].map((x) => x.id), netWorthNaira: rnd() < 0.5 ? 1e9 : 1e5 });

const t0 = Date.now();
for (const shapeKey of Object.keys(ROOM_SHAPES)) {
	const housings = CITY_ORDER.flatMap((c) => Object.keys(ABROAD_HOUSING[c]).filter((h) => HOUSING_ROOM[c][h].shape === shapeKey).map((h) => [c, h] as [City, string]));
	let p = player(...housings[0]);
	for (let b = 0; b < N; b++) {
		if (b % 60 === 0) p = player(...pick(housings));
		stats.batches++;
		const ctx = ctxFor(p);
		const room = p.rooms[p.city]!;
		const roll = rnd();
		// a sale
		if (roll < 0.06) {
			const sellable = p.pieces.filter((c) => c.city === p.city);
			if (!sellable.length) continue;
			const pc = pick(sellable);
			const before = JSON.stringify(p);
			try {
				const ch = sellPiece(p, ctx, pc.id);
				const it = itemOf(pc.key)!;
				if (!(ch.cash >= 0 && ch.cash <= pc.paid * 0.6 && ch.cash === Math.round(pc.paid * RESALE[it.tier]))) fail(`refund ${ch.cash} for paid ${pc.paid} (${pc.key})`);
				if (pc.paid === 0) fail(`sold a free piece ${pc.key}`);
				applyHomeChange(p, ch);
				stats.sells++;
			} catch (e) {
				if (!(e instanceof GameError)) fail(`sell threw ${(e as Error).stack}`);
				if (JSON.stringify(p) !== before) fail('rejected sale changed state');
			}
		} else if (roll < 0.09) {
			applyHomeChange(p, tidy(p, ctx));
			stats.tidies++;
		} else if (roll < 0.15) {
			// client/server agreement on a single move
			const mine = p.pieces.filter((c) => c.city === p.city);
			if (!mine.length) continue;
			const pc = pick(mine);
			const at = randomAt(p, itemOf(pc.key), pc.key);
			const client = canPlace(placeInput(p, p.city), pc, at);
			let server: { ok: boolean; reason?: string };
			try {
				applyHomeOps(p, ctx, [{ op: 'place', id: pc.id, at }], room.rev);
				server = { ok: true };
			} catch (e) {
				server = { ok: false, reason: (e as Error).message };
			}
			stats.agree++;
			if (client.ok !== server.ok || (!client.ok && 'reason' in client && client.reason !== server.reason))
				fail(`disagreement ${pc.key} at ${at} in ${p.city}/${room.housing}: client ${JSON.stringify(client)} server ${JSON.stringify(server)}`);
		} else if (roll < 0.155) {
			// the editor's turn: whatever turnPiece offers, canPlace and the server accept
			const placed = p.pieces.filter((c) => c.city === p.city && c.at);
			if (!placed.length) continue;
			const pc = pick(placed);
			const t = turnPiece(placeInput(p, p.city), pc, pc.at!);
			stats.turns++;
			if (t.ok) {
				if (!canPlace(placeInput(p, p.city), pc, t.at).ok) fail(`turnPiece offered a spot canPlace refuses: ${pc.key} ${t.at}`);
				try {
					applyHomeChange(p, applyHomeOps(p, ctx, [{ op: 'place', id: pc.id, at: t.at }], room.rev));
				} catch (e) {
					fail(`server refused a turn: ${pc.key} ${t.at}: ${(e as Error).message}`);
				}
			} else if (!/No space to turn it|does not turn/.test(t.reason)) fail(`turnPiece reason: ${t.reason}`);
		} else if (roll < 0.16) {
			// the Saturday fuel line and the japa sale: cash never negative, sale ≤ 54 % of what was paid
			if (!isNgCity(p.city)) continue;
			const cash0 = p.cash;
			chargeFuel(p, null, ctx.now + WEEK_MS);
			if (p.cash < 0 || p.cash > cash0) fail(`fuel moved cash ${cash0} → ${p.cash}`);
			stats.fuel++;
			if (rnd() < 0.3) {
				const paid = p.pieces.filter((c) => isNgCity(c.city) && c.paid > 0).reduce((a, c) => a + c.paid, 0);
				const quote = japaSaleValue(p);
				try {
					const ch = japaSale(p, ctx);
					if (ch.cash !== quote || ch.cash > paid * 0.54 + 1) fail(`japa sale ${ch.cash} vs quote ${quote}, paid ${paid}`);
					applyHomeChange(p, ch);
					stats.japaSales++;
					const v = validateHome(placeInput(p, p.city));
					if (!v.ok) fail(`japa sale left an invalid room: ${v.reason}`);
				} catch (e) {
					if (!(e instanceof GameError)) fail(`japa sale threw ${(e as Error).stack}`);
				}
			}
		} else if (roll < 0.17) {
			// rehome to another housing in this city and back: valid, nothing lost, idempotent
			const count = p.pieces.length;
			const keys = Object.keys(ABROAD_HOUSING[p.city]);
			p.housing = pick(keys);
			rehome(p, { evicted: rankOf(p.city, p.housing) === 0, now: ctx.now });
			const snap = JSON.stringify(p);
			if (rehome(p, { now: ctx.now }).length || JSON.stringify(p) !== snap) fail('rehome not idempotent');
			if (p.pieces.length !== count) fail('rehome lost pieces');
			const v = validateHome(placeInput(p, p.city));
			if (!v.ok) fail(`rehome left an invalid room: ${v.reason}`);
			const ind = independent(p);
			if (ind) fail(`rehome: ${ind}`);
			stats.rehomes++;
		} else if (roll < 0.18) {
			// migration of a random legacy state
			const city = pick(CITY_ORDER);
			const housing = pick(Object.keys(ABROAD_HOUSING[city]));
			const s0 = { city, housing, currency: CITY_CURRENCY[city], homes: isNgCity(city) ? { [city]: housing } : rnd() < 0.5 ? { lagos: pick(Object.keys(ABROAD_HOUSING.lagos)) } : {}, furniture: LEGACY_KEYS.filter(() => rnd() < 0.4) as string[], cooldowns: {} as Record<string, number> };
			const a = migrateHome(clone(s0), NOW);
			const b2 = migrateHome(migrateHome(clone(s0), NOW), NOW);
			if (JSON.stringify(a) !== JSON.stringify(b2)) fail('migration not idempotent/deterministic');
			for (const c of CITY_ORDER) if (a.rooms[c] && !validateHome(placeInput(a, c)).ok) fail(`migration left an invalid ${c} room`);
			for (const k of s0.furniture) if (!a.pieces.some((x) => x.key === k)) fail(`migration lost ${k}`);
			for (const x of a.pieces) {
				const it = itemOf(x.key)!;
				const legacy = (it.ng ?? 0) * 100 * 1.1;
				if (x.cur === 'NGN' && x.paid > legacy) fail(`migration windfall ${x.key} ${x.paid}`);
			}
			stats.migrations++;
		} else {
			// a homeEdit batch
			const ops = randomBatch(p);
			const rev = rnd() < 0.05 ? room.rev - 1 : room.rev;
			const before = JSON.stringify(p);
			try {
				const ch = applyHomeOps(p, ctx, ops, rev);
				if (rev !== room.rev) fail('stale rev accepted');
				if (ch.cash > 0) fail('an edit paid the player');
				if (p.cash + ch.cash < 0) fail(`cash would go negative: ${p.cash} ${ch.cash}`);
				const boughtKeys = ops.filter((o): o is Extract<HomeOp, { op: 'buy' }> => o.op === 'buy').map((o) => o.key);
				const expected = boughtKeys.reduce((a, k) => a + (homePrice(itemOf(k)!, p.city, p.currency) ?? 0), 0);
				const costs = -ch.cash;
				if (costs < expected) fail(`charged ${costs} < item prices ${expected}`);
				for (const k of boughtKeys) {
					const it = itemOf(k)!;
					if (rankOf(p.city, room.housing) < it.min) fail(`bought ${k} below its rank`);
					if (it.earned) fail(`bought earned ${k}`);
				}
				applyHomeChange(p, ch);
				stats.accepted++;
				const rank = rankOf(p.city, p.rooms[p.city]!.housing);
				const here = p.pieces.filter((c) => c.city === p.city && layerOf(itemOf(c.key)!) !== 'utility').length;
				if (boughtKeys.length && here > HOME.capByRank[rank]) fail(`cap broken: ${here} > ${HOME.capByRank[rank]}`);
				for (const k of new Set(boughtKeys)) if (p.pieces.filter((c) => c.city === p.city && c.key === k).length > (itemOf(k)!.max ?? 2)) fail(`copy limit broken: ${k}`);
				const ids = p.pieces.map((c) => c.id);
				if (new Set(ids).size !== ids.length || ids.some((id) => id <= 0 || id >= p.nextPieceId)) fail('piece ids broken');
				const v = validateHome(placeInput(p, p.city));
				if (!v.ok) fail(`accepted state invalid: ${v.reason}`);
				const ind = independent(p);
				if (ind) fail(`accepted: ${ind} after ${JSON.stringify(ops)}`);
				// every placed piece still passes the client check where it stands
				for (const c of p.pieces) if (c.city === p.city && c.at && !canPlace(placeInput(p, p.city), c, c.at).ok) fail(`client rejects accepted ${c.key} at ${c.at}`);
			} catch (e) {
				if (!(e instanceof GameError)) fail(`threw a non-game error: ${(e as Error).stack}`);
				if (JSON.stringify(p) !== before) fail('rejected batch changed state');
				stats.rejected++;
			}
		}
		if (p.cash < 0) fail('cash negative');
	}
}
// fuel never drives cash negative and never evicts: covered by chargeFuel's cash check (rules test)
void WEEK_MS;

const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`room-fuzz: ${N} batches × ${Object.keys(ROOM_SHAPES).length} shapes in ${secs}s`);
console.log(`  ${JSON.stringify(stats)}`);
if (failures.length) {
	console.log(`  ${failures.length} failures:`);
	for (const f of failures) console.log(`  FAIL ${f}`);
	process.exit(1);
}
console.log('  all invariants hold');
