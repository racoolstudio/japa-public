/**
 * Japa Home domain types (HOME-SPEC §2, §4, §5.2, §6.1).
 * They live here for now and will be re-exported from types.ts.
 *
 * Grid conventions (§4): one cell is 0.5 m, x runs east, z runs south.
 * A footprint at r = 0 faces +z (south). Rotation is clockwise seen from above,
 * so the front faces: r 0 → +z, r 1 → −x, r 2 → −z, r 3 → +x
 * (in Three.js: `object.rotation.y = -r * Math.PI / 2`).
 * Wall items use the same numbers for the wall they hang on (0 N, 1 E, 2 S, 3 W),
 * which is also the direction they face away from.
 */
import type { City, Currency } from './types.ts';
import type { Look } from './avatar.ts';

export type Rot = 0 | 1 | 2 | 3;
/** index of p.housing in ABROAD_HOUSING[p.city] */
export type Rank = 0 | 1 | 2 | 3;
export type Zone = 'room' | 'bed' | 'kitchen' | 'bath' | 'out' | 'mine' | 'host';
export type Layer = 'floor' | 'rug' | 'wall' | 'ceiling' | 'window' | 'utility';
export type At = [x: number, z: number, r: Rot];

/** A thing you own. It belongs to the home in one city and never travels by itself. */
export interface Piece {
	/** per-player sequence (nextPieceId); never client-supplied */
	id: number;
	/** HOME_ITEMS key */
	key: string;
	/** the home it lives in */
	city: City;
	/** floor/rug/ceiling: min corner cell after rotation, quarter turns.
	 *  wall: cell it hangs in front of + which wall (0 N, 1 E, 2 S, 3 W).
	 *  window: [openingIndex, 0, 0]. utility: [0, 0, 0]. null = boxed at that home. */
	at: At | null;
	/** index into item.tints */
	tint?: number;
	/** minor units of `cur`; 0 = starter or earned (never sellable) */
	paid: number;
	/** always the currency of `city`'s country */
	cur: Currency;
	boughtAt: number;
}

export interface HomeRoom {
	/** the shell is laid out for this housing; a mismatch triggers rehome() */
	housing: string;
	/** WALL_PAINTS key */
	paint: string;
	feature: { wall: Rot; paint: string } | null;
	/** FLOORS key */
	floor: string;
	/** finishes paid for in THIS housing: switching between them is free; reset on move */
	owned: string[];
	/** bumped on every change; the editor sends it back */
	rev: number;
	/** cached Style 0-100 */
	style: number;
	/** generator fuel (ms); the gen is "decoration" after this */
	fuelPaidUntil: number;
	/** damp/soot/mould decal removed by a paid repaint */
	flavourClean?: boolean;
}

/** What PlayerState gains (§2). */
export interface HomeState {
	pieces: Piece[];
	rooms: Partial<Record<City, HomeRoom>>;
	nextPieceId: number;
	/** @deprecated v1. DERIVED on save: keys of non-starter pieces (placed or boxed) in p.city. */
	furniture: string[];
}

export type HomeOp =
	/** tmp < 0, unique in the batch */
	| { op: 'buy'; tmp: number; key: string; tint?: number; at?: At }
	/** place, move, rotate; id may be a tmp */
	| { op: 'place'; id: number; at: At }
	/** store */
	| { op: 'box'; id: number }
	| { op: 'tint'; id: number; tint: number }
	/** paint, floor */
	| { op: 'finish'; part: 'paint' | 'feature' | 'floor'; key: string; wall?: Rot };

/** The five home actions (§5.2). buyFurniture is the legacy quick buy on ?/act. */
export type HomeAction =
	/** the editor's one atomic commit (≤ 40 ops, ≤ 12 buys, ≤ 3 finishes) */
	| { type: 'homeEdit'; rev: number; ops: HomeOp[] }
	/** sell, two-tap confirm in the UI */
	| { type: 'homeSell'; id: number }
	/** auto-place every boxed piece that fits */
	| { type: 'homeTidy' }
	/** sell every Nigerian piece before you fly */
	| { type: 'japaSale' }
	| { type: 'buyFurniture'; key: string };

export interface Rect {
	x: number;
	z: number;
	w: number;
	d: number;
}
export type OpeningKind = 'door' | 'ironDoor' | 'arch' | 'louvre' | 'sash' | 'slider' | 'picture' | 'blinds' | 'egress' | 'neighbourDoor' | 'toiletDoor' | 'stairs';

/** A landlord/host prop. `fp` is the occupied extent AFTER rotation (cells x..x+fp[0]-1, z..z+fp[1]-1);
 *  `at[2]` is the way it faces (same convention as pieces). fp [0, 0] = visual only, blocks no cell
 *  (for those, at[2] is the wall it hangs on or runs along). */
export interface FixedProp {
	key: string;
	at: At;
	fp: [number, number];
}

export interface RoomShape {
	w: number;
	d: number;
	ceiling: number;
	/** first match wins; 'out' edges get a 0.9 m parapet */
	zones: (Rect & { zone: Zone })[];
	/** interior wall segments on grid vertices */
	walls: [[number, number], [number, number]][];
	openings: { kind: OpeningKind; seg: [[number, number], [number, number]]; main?: true }[];
	/** landlord/host props, never editable */
	fixed: FixedProp[];
	/** ceiling anchors, as cells */
	hooks: [number, number][];
	/** ngRoom: max pieces in 'out' */
	corridorMax?: number;
	/** raw Style points that map to 100 */
	par: number;
}

export interface HousingRoom {
	shape: string;
	variant: string;
	window: OpeningKind;
	gridHours: number;
	paint: string;
	floor: string;
	flavour?: 'damp' | 'soot' | 'mould' | 'flood' | 'dark';
	view: string;
	/** Lagos burglar bars on the windows (§6.3). Not in the spec's type; added for the 3D builder. */
	bars?: true;
}

/** public-safe: no cash, no boxed pieces, no paid amounts */
export interface RoomView {
	handle: string;
	city: City;
	housing: string;
	rank: Rank;
	shape: string;
	variant: string;
	paint: string;
	feature: HomeRoom['feature'];
	floor: string;
	flavourClean: boolean;
	pieces: { id: number; key: string; at: At; tint?: number }[];
	style: number;
	rev: number;
	gridHours: number;
	genOn: boolean;
	look: Look;
	uni?: { dept: string; cls: string };
}
