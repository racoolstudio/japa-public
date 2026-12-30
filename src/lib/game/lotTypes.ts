/**
 * Lots (docs/CITY-ALIVE-SPEC.md §10.1): the contract for the city-alive round. Type-only.
 * A lot is a generic building made usable from data: a filler of the city map with a stable id, a category,
 * a name, a keeper and things to do. Created first by builder L; frozen (changes through the orchestrator).
 */
import type { City, Currency } from './types';
import type { Widget } from './places';
import type { SimClip, SlotName, VenueTemplate, VenueVariant } from '../sim/contract';

export type LotCat =
	| 'house' | 'compound' | 'flats' | 'tower'
	| 'kiosk' | 'eatery' | 'grill' | 'market' | 'pharmacy' | 'salon' | 'barber' | 'tailor' | 'phone' | 'money' | 'bank' | 'bar' | 'carLot' | 'gym' | 'laundry'
	| 'clinic' | 'school' | 'church' | 'mosque'
	| 'office' | 'officeTower' | 'hotel'
	/** the police station (gc C): one existing lot per city is re-badged to it (lots.ts POLICE_LOT), the registry untouched */
	| 'police';
export type LotId = string; // ^b-[0-9a-z]{5}$
export type Sector = 'street' | 'food' | 'beauty' | 'security' | 'finance' | 'tech' | 'health' | 'education' | 'energy';
export type LotServiceKey = 'meds' | 'gp' | 'groom' | 'wash';

export interface Lot {
	id: LotId;
	city: City;
	/** map units (the 360×300 box, y south) */
	x: number;
	y: number;
	lat: number;
	lon: number;
	/** world units; rot as city3d's Filler */
	w: number;
	d: number;
	rot: number;
	h: number;
	model: string;
	cat: LotCat;
	district: string;
	/** AREAS key (Nigeria) when within reach of an area anchor */
	area: string | null;
	front: boolean;
	core: boolean;
	hq: boolean;
	/** the front door, map units: where you stand and trips end */
	door: { x: number; y: number };
}
export interface LotOffer {
	eat: string[];
	leisure: string[];
	buy: string[];
	/** proxy venues: the lot sells what they sell */
	clothesAt: string | null;
	clothesFabric: boolean;
	furnitureAt: string | null;
	widgets: Widget[];
	services: LotServiceKey[];
	crimes: string[];
	jobs: Sector[];
}
export interface LotCatDef {
	emoji: string;
	/** what it is called here: 'Pharmacy', 'Chemist', 'Launderette' */
	label: Record<City, string>;
	kits: ('suburban' | 'commercial' | 'tall')[];
	residential?: true;
	/** absent for residential lots (doorstep) */
	interior?: { template: VenueTemplate; ng: VenueVariant; abroad: VenueVariant };
	/** local hours [from, to) and days (0 Sunday); absent: always open */
	hours?: Partial<Record<City | 'ng' | 'abroad', { from: number; to: number; days?: number[] }>>;
	offer: Record<City, LotOffer>;
}
export interface LotService {
	name: string;
	emoji: string;
	price: Partial<Record<Currency, number>>;
	fx: Partial<Record<'energy' | 'vibes' | 'hygiene' | 'belle', number>>;
	fxAbroad?: Partial<Record<'energy' | 'vibes' | 'hygiene' | 'belle', number>>;
	cooldownKey: string;
	cooldownMs: number;
	clip: SimClip;
	slot: SlotName;
	lines: string[];
}
export interface LotUseAction { type: 'lotUse'; lot: LotId; use: LotServiceKey }
export type PickHit = { kind: 'place'; id: string } | { kind: 'landmark'; name: string } | { kind: 'billboard'; slot: string | null };
export interface HomeBinding { lot: LotId; mine: boolean; handle?: string; propId?: number; residence?: boolean }
