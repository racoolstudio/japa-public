/**
 * Japa Home server helpers (HOME-SPEC §7, §8): the Rooms board (roomBoards). Room views live in room.ts (roomView).
 *
 * Boards are split by city and by bracket (rank 0-1 "starter", 2 "self-con", 3 "flat"), so a face-me in Mushin
 * competes with other face-mes, not with Lekki. Style is 0-100, normalised by the room shape's par (room.ts styleOf),
 * and denormalised into players.room_style / players.room_rank on every save (players.ts denorm).
 * Verified players only, like elections; in dev nobody verifies, so (as with the other boards) everyone counts there,
 * unless the caller forces the filter (the e2e test of the verified rule does, with ?verified=1 in dev only).
 */
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { db, schema } from './db/index.ts';
import { looksFor, VERIFIED_ONLY } from './players.ts';
import { ABROAD_HOUSING } from '#lib/game/config.ts';
import { CITY_ORDER, housingKey, isCity, rankOf } from '#lib/game/room.ts';
import type { City, Rank } from '#lib/game/types.ts';
import type { Look } from '#lib/game/avatar.ts';

export type Bracket = 'starter' | 'selfcon' | 'flat';
export const BRACKETS: readonly Bracket[] = ['starter', 'selfcon', 'flat'];
/** the housing ranks in each bracket */
export const BRACKET_RANKS: Record<Bracket, readonly Rank[]> = { starter: [0, 1], selfcon: [2], flat: [3] };
export const bracketOf = (rank: Rank): Bracket => (rank <= 1 ? 'starter' : rank === 2 ? 'selfcon' : 'flat');
export const isBracket = (x: unknown): x is Bracket => typeof x === 'string' && (BRACKETS as readonly string[]).includes(x);

/** What each board is called: the bracket's typical home, named the way people say it there. */
const NOUN: Record<City, Record<Bracket, { chip: string; label: string }>> = {
	lagos: { starter: { chip: 'Face-me', label: 'Best face-me in Lagos' }, selfcon: { chip: 'Self-con', label: 'Best self-con in Lagos' }, flat: { chip: 'Mini flat', label: 'Best mini flat in Lagos' } },
	abuja: { starter: { chip: 'Room', label: 'Best room in Kubwa' }, selfcon: { chip: 'Self-con', label: 'Best self-con in Abuja' }, flat: { chip: 'Flat', label: 'Best flat in Abuja' } },
	ph: { starter: { chip: 'Room', label: 'Best room in D-Line' }, selfcon: { chip: 'Self-con', label: 'Best self-con in Port Harcourt' }, flat: { chip: 'Flat', label: 'Best flat in Port Harcourt' } },
	london: { starter: { chip: 'Shared room', label: 'Best shared room in London' }, selfcon: { chip: 'Houseshare', label: 'Best houseshare room in London' }, flat: { chip: 'Studio', label: 'Best studio in London' } },
	toronto: { starter: { chip: 'Basement', label: 'Best basement in Scarborough' }, selfcon: { chip: 'Condo room', label: 'Best condo room in Toronto' }, flat: { chip: 'Bachelor', label: 'Best bachelor in Toronto' } },
	houston: { starter: { chip: 'Shared apt', label: 'Best shared apartment in Houston' }, selfcon: { chip: 'Room', label: 'Best room in Houston' }, flat: { chip: 'One-bed', label: 'Best one-bed in Houston' } }
};
export const boardLabel = (city: City, b: Bracket) => NOUN[city][b].label;
export const bracketChip = (city: City, b: Bracket) => NOUN[city][b].chip;
/** the housing's display name for a rank in a city ("Face-me-I-face-you, Mushin") */
const housingName = (city: City, rank: number) => Object.values(ABROAD_HOUSING[city])[Math.max(0, Math.min(3, rank))]?.name ?? '';

export interface RoomRow {
	handle: string;
	city: City;
	rank: Rank;
	housingName: string;
	style: number;
	verified: boolean;
	phase: string;
	look: Look | null;
}
export interface RoomBoard {
	city: City;
	bracket: Bracket;
	label: string;
	rows: RoomRow[];
	/** the viewer's own place on this board (null: not on it, or not in this city and bracket) */
	me: { rank: number; style: number } | null;
	/** why the viewer is not on it, when they are not */
	meNote: string | null;
	verifiedOnly: boolean;
	chips: { cities: { city: City; on: boolean }[]; brackets: { bracket: Bracket; chip: string; on: boolean }[] };
}

/**
 * One Rooms board: players in `city` whose housing rank is in the bracket, best Style first, then the most recently
 * active (§7). A Style of 0 is a save from before rooms (the column fills in on the next save) and is left out.
 */
export function roomBoards(city: City, bracket: Bracket, opts: { verifiedOnly?: boolean; userId?: number | null } = {}): RoomBoard {
	const verifiedOnly = opts.verifiedOnly ?? VERIFIED_ONLY;
	const ranks = [...BRACKET_RANKS[bracket]];
	const where = and(
		eq(schema.players.city, city),
		inArray(schema.players.roomRank, ranks),
		gt(schema.players.roomStyle, 0),
		verifiedOnly ? eq(schema.users.verified, 1) : undefined
	);
	const rows = db
		.select({
			handle: schema.players.handle,
			city: schema.players.city,
			rank: schema.players.roomRank,
			style: schema.players.roomStyle,
			verified: schema.users.verified,
			phase: schema.players.phase
		})
		.from(schema.players)
		.innerJoin(schema.users, eq(schema.users.id, schema.players.userId))
		.where(where)
		.orderBy(desc(schema.players.roomStyle), desc(schema.players.lastTickAt))
		.limit(25)
		.all();
	const looks = looksFor(rows.map((r) => r.handle));
	const out: RoomRow[] = rows.map((r) => {
		const c = isCity(r.city) ? r.city : city;
		const rank = Math.max(0, Math.min(3, r.rank)) as Rank;
		return { handle: r.handle, city: c, rank, housingName: housingName(c, rank), style: r.style, verified: r.verified === 1, phase: r.phase, look: looks[r.handle.toLowerCase()] ?? null };
	});
	let me: RoomBoard['me'] = null;
	let meNote: string | null = null;
	if (opts.userId) {
		const mine = db
			.select({ city: schema.players.city, rank: schema.players.roomRank, style: schema.players.roomStyle, lastTickAt: schema.players.lastTickAt, verified: schema.users.verified })
			.from(schema.players)
			.innerJoin(schema.users, eq(schema.users.id, schema.players.userId))
			.where(eq(schema.players.userId, opts.userId))
			.get();
		if (mine) {
			const inBoard = mine.city === city && (ranks as number[]).includes(mine.rank);
			if (verifiedOnly && mine.verified !== 1) meNote = 'Verify your email to rank your room';
			else if (!inBoard) meNote = null;
			else if (mine.style <= 0) meNote = 'Design your room to rank';
			else {
				const ahead =
					db
						.select({ n: sql<number>`count(*)` })
						.from(schema.players)
						.innerJoin(schema.users, eq(schema.users.id, schema.players.userId))
						.where(
							and(
								eq(schema.players.city, city),
								inArray(schema.players.roomRank, ranks),
								verifiedOnly ? eq(schema.users.verified, 1) : undefined,
								sql`(${schema.players.roomStyle} > ${mine.style} OR (${schema.players.roomStyle} = ${mine.style} AND ${schema.players.lastTickAt} > ${mine.lastTickAt}))`
							)
						)
						.get()?.n ?? 0;
				me = { rank: ahead + 1, style: mine.style };
			}
		}
	}
	return {
		city,
		bracket,
		label: boardLabel(city, bracket),
		rows: out,
		me,
		meNote,
		verifiedOnly,
		chips: {
			cities: CITY_ORDER.map((c) => ({ city: c, on: c === city })),
			brackets: BRACKETS.map((b) => ({ bracket: b, chip: bracketChip(city, b), on: b === bracket }))
		}
	};
}

/** The board a player lands on: their own city and bracket (housing rank). */
export function defaultBoardFor(p: { city: City; housing: string } | null): { city: City; bracket: Bracket } {
	if (!p) return { city: 'lagos', bracket: 'starter' };
	return { city: p.city, bracket: bracketOf(rankOf(p.city, housingKey(p.city, p.housing))) };
}

/** Every board's label, for a city picker or a share line. */
export function boardList(): { city: City; bracket: Bracket; label: string }[] {
	return CITY_ORDER.flatMap((city) => BRACKETS.map((bracket) => ({ city, bracket, label: boardLabel(city, bracket) })));
}
