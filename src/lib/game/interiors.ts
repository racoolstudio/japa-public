/**
 * Venue interiors (docs/SIM-SPEC.md §2): which template every place opens into, its sign and door
 * labels (INTERIORS, the §2.4 table transcribed), the slots each template has (TEMPLATE_SLOTS), the
 * spots a player can tap inside (venueSpots: built from the same config the place sheet uses, and
 * only what location.ts needsAt allows there) and the people standing about (venueNpcs).
 * City-alive (docs/CITY-ALIVE-SPEC.md §6): the generic buildings (lots, lots.ts) open into the same templates. One
 * offerAt(p, place) says what any place offers (a venue from config by its id, a lot from lotOffer); venueSpots builds
 * the spots from it, so venues and lots share one code path. A lot gets its category's template, a seeded dressing
 * (paint, sign colour, the layout flipped) so two pharmacies never look the same, its keeper at the counter, its
 * services and its job board.
 * Pure: no DOM, no three. VenueStage draws it; scripts/venue-rules.ts checks it.
 */
import { ABROAD, ABROAD_FOOD, ABROAD_JOBS, ABROAD_LEISURE, CAMPUS, CRIMES, CRIME, HUNT, inWindow, ITEMS, JUMUAH_ABROAD, JUMUAH_PHASES, NG_JOBS, NPCS, npcAround, openAt, SHIFT, SKILL_MAX_LEVEL, SKILL_POINTS_PER_LEVEL, STUDY, TEST, windowNow, zoneClock, type LeisureWindow, type NpcDef } from './config.ts';
import venuesData from './geo/venues.json';
import { PLACES, type Widget } from './places.ts';
import { fmtMoney, fromNaira, hash32, lagosDay } from './money.ts';
import { normalizeLook, randomLook, WARDROBE, type Look } from './avatar.ts';
import { HOME_CATALOG, homePrice, type HomeItem } from './home.ts';
import { promoteAfter } from './engine.ts';
import { policeOptions } from './police.ts';
import { localHour, needsAt } from './location.ts';
import { creditFor } from './tasks.ts';
import { workroomsAt, type Workroom } from './routine/workrooms.ts';
export { dressForWork, workClothes, WORK_CLOTHES } from './routine/clothes.ts';
export { workroomFor, workroomsAt, WORKROOMS, type Workroom } from './routine/workrooms.ts';
import { isLotId, jobsFor, LOT_CATS, LOT_SERVICES, lotById, lotKeeper, lotOffer, lotOpen, lotOpensText, lotSign, lotsOf, serviceName, type Lot, type LotCat, type LotServiceKey, type Sector } from './lots.ts';
import { isNgCity, type Action, type City, type PlayerState } from './types.ts';
import type { SimClip, SlotName, Spot, SpotKind, SpotOption, VenueTemplate, VenueVariant } from '../sim/contract.ts';

// ---------------------------------------------------------------- the table (§2.4)

/** where a spot goes when the table says something other than the default */
export interface SpotAt {
	slot: SlotName;
	clip?: SimClip;
	/** a door or kiosk label in a yard ('Bank', 'Gym', 'Rig yard') */
	door?: string;
	/** the pill's label, when the table names it ('Wharf Bank') */
	label?: string;
}
export interface InteriorDef {
	template: VenueTemplate;
	variant: VenueVariant;
	/** sign text; absent: the place name in capitals */
	sign?: string;
	/** dressing note for streets: 'bridge' (under the bridge), 'park' (motor park), 'strip' (strip mall), 'towers', 'freeway' */
	flavour?: 'bridge' | 'park' | 'strip' | 'towers' | 'freeway';
	/** a church's style (round 4): a parish (Catholic in style: altar, tabernacle, ambo, organ) or a Pentecostal hall (stage, band, choir risers) */
	style?: 'parish' | 'pentecostal';
	/**
	 * a mosque's building (hm M), the same prayer hall dressed for its city: absent, Lagos's and Abuja's round-4 hall;
	 * 'victorian' a converted Victorian building (London: brick and sash windows, cast-iron columns, radiators, a red carpet);
	 * 'centre' a large Islamic centre (Toronto: white and blue, tall windows, a glass screen, a big chandelier);
	 * 'courtyard' a purpose-built masjid round a courtyard (Houston: sandstone arches, the wudu fountain and a palm in the court)
	 */
	hall?: MosqueHall;
	/**
	 * spot key → slot, clip, door label. Keys: 'work:<job>', 'eat', 'leisure:<key>', 'buy', 'clothes',
	 * 'steal', 'gist:<npc>', 'widget:<name>', 'furniture', 'hunt', 'service:<use>' (lots)
	 */
	at?: Record<string, SpotAt>;
	/** a lot's seeded dressing (city-alive §6.2); venues have none and look exactly as before */
	dress?: VenueDress;
	/**
	 * a lot's trade (city-alive §6.1), when its template's furniture would say the wrong one: a chemist's shelves of
	 * medicine and a green cross instead of the phone cases, a barber's chairs and mirror stations, a salon's hood
	 * dryers, a tailor's sewing machines, a provisions shop's drinks fridge, a laundry's machines. Slots and spots stay
	 * the template's; one cached prop recipe per trade.
	 */
	trade?: Trade;
	/**
	 * a yard's workrooms (WORK-SPEC §2.12), door label → the template built instead of the yard while you work there
	 * (routine/workrooms.ts); filled in below from WORKROOMS
	 */
	workrooms?: Record<string, Workroom>;
}
/** the trades whose furniture a lot swaps in (city-alive §6.1; see InteriorDef.trade) */
export type Trade = 'kiosk' | 'pharmacy' | 'phone' | 'carLot' | 'barber' | 'salon' | 'tailor' | 'laundry' | 'clinic';
/** a trade's template: a lot of another template never takes it */
export const TRADE_TEMPLATE: Record<Trade, VenueTemplate> = { kiosk: 'shop', pharmacy: 'shop', phone: 'shop', carLot: 'shop', barber: 'shop', salon: 'shop', tailor: 'shop', laundry: 'counter', clinic: 'counter' };
/** trades that keep the shop's clothes rail (the rack slot's boutique stands at it) */
export const TRADE_RACK: ReadonlySet<Trade> = new Set<Trade>(['tailor']);
/**
 * A lot's dressing (city-alive §6.2), from hash32 of its id and kept apart from the other lots of its category in the
 * city: the walls' paint, the accent (the sign board, a painted band round the walls, the door frame) and the layout
 * flipped left to right. The furniture keeps its template's colours, so every pharmacy shares one cached prop recipe
 * (the piece cache and §7.5's leak budget stay flat however many lots you visit).
 */
export interface VenueDress {
	seed: number;
	accent: string;
	/** the walls' paint, before the city's wash */
	wall: string;
	/** the layout mirrored left to right (never a prayer hall or a church: their sides are fixed) */
	mirror: boolean;
}

export type MosqueHall = 'victorian' | 'centre' | 'courtyard';
const S = (slot: SlotName, clip?: SimClip, door?: string): SpotAt => ({ slot, ...(clip ? { clip } : {}), ...(door ? { door } : {}) });
/** a mosque's spots: your places in the rows for the daily prayer and for Jumu'ah */
const MOSQUE_AT = { 'leisure:worship': S('mat', 'salah'), 'leisure:jumuah': S('mat', 'salah') };
/** the three airport desks (MMIA, and "as MMIA" for Abuja and PH) */
const AIRPORT = { 'widget:japa': S('counter', 'talk'), 'widget:travel': S('gate', 'walk'), 'widget:jets': S('door', 'browse'), eat: S('table', 'sitEat') };

export const INTERIORS: Record<City, Record<string, InteriorDef>> = {
	lagos: {
		airport: { template: 'terminal', variant: 'airport', at: { ...AIRPORT, 'leisure:planes': S('screen', 'wave'), 'widget:billboard': S('board') } },
		shrine: { template: 'club', variant: 'live', at: { 'leisure:liveshow': S('floor', 'dance'), eat: S('table', 'sitEat'), buy: S('bar', 'talk') } },
		computerVillage: { template: 'shop', variant: 'electronics', at: { buy: S('shelf', 'browse'), eat: S('table', 'sitEat'), clothes: S('rack'), furniture: { slot: 'shelf', clip: 'browse', label: 'Home gadgets' }, steal: S('corner') } },
		hall: { template: 'club', variant: 'hall', at: { 'leisure:owambe': S('floor', 'dance'), 'widget:party': S('stage', 'dance'), eat: S('table', 'sitEat') } },
		unilag: { template: 'classroom', variant: 'lecture', sign: 'LAGOON UNIVERSITY', at: { 'widget:campus': S('desk', 'sitType'), 'work:teacher': S('stage', 'talk'), eat: S('table', 'sitEat'), 'leisure:campus': S('center', 'talk'), clothes: S('counter') } },
		radio: { template: 'office', variant: 'studio', sign: 'RADIO HOUSE 99.1 FM', at: { 'work:presenter': S('desk', 'sitType'), 'leisure:onair': S('desk', 'sitType'), 'widget:radio': S('counter', 'talk') } },
		hospital: { template: 'counter', variant: 'hospital', at: { 'work:nurse': S('serve', 'talk'), 'leisure:checkup': S('bed', 'sit'), buy: S('counter', 'talk') } },
		church: { template: 'worship', variant: 'church', style: 'pentecostal', at: { 'leisure:worship': S('pew', 'praise'), 'leisure:vigil': S('pew', 'pray'), 'gist:prophetEzekiel': S('stage', 'talk') } },
		yabaHub: { template: 'office', variant: 'hub', sign: 'YABA TECH HUB', at: { 'work:techbro': S('desk', 'sitType'), 'leisure:hubtalk': S('center', 'talk'), buy: S('counter', 'talk'), eat: S('table', 'sitEat') } },
		salon: { template: 'shop', variant: 'salon', trade: 'salon', at: { 'work:stylist': S('serve', 'talk'), 'leisure:freshcut': S('mirror', 'sit') } },
		ojuelegba: { template: 'yard', variant: 'street', flavour: 'bridge', at: { 'work:okada': S('kiosk', 'ride'), 'work:pos': S('kiosk', 'talk'), eat: S('kiosk', 'sitEat'), 'leisure:underBridge': S('bench', 'sitEat'), furniture: S('door', 'browse', 'Furniture market'), steal: S('corner') } },
		stadium: { template: 'gym', variant: 'stand', at: { 'leisure:stadium': S('stand', 'cheer'), 'widget:bet': S('counter', 'talk') } },
		buka: { template: 'restaurant', variant: 'buka', at: { 'work:chef': S('serve', 'cook'), eat: S('table', 'sitEat') } },
		viewingCentre: { template: 'lounge', variant: 'viewing', sign: 'VIEWING CENTRE · ₦200', at: { 'leisure:match': S('screen', 'sit'), 'widget:bet': S('counter', 'talk') } },
		mosque: { template: 'worship', variant: 'mosque', at: { 'leisure:worship': S('mat', 'salah'), 'leisure:jumuah': S('mat', 'salah') } },
		danfo: { template: 'yard', variant: 'street', flavour: 'park', at: { 'widget:billboard': S('board'), steal: S('corner') } },
		balogun: { template: 'shop', variant: 'market', at: { 'work:trader': S('serve', 'talk'), eat: S('table', 'sitEat'), 'leisure:haggle': S('shelf', 'browse'), clothes: S('rack'), furniture: S('shelf'), steal: S('corner') } },
		highCourt: { template: 'classroom', variant: 'court', sign: 'HIGH COURT OF JUSTICE', at: { 'work:lawyer': S('stage', 'talk'), buy: S('counter', 'talk') } },
		marina: { template: 'counter', variant: 'bank', sign: 'MARINA BANK', at: { 'widget:bank': S('counter', 'talk'), 'work:banker': S('desk', 'sitType'), 'work:accountant': S('desk', 'sitType'), buy: S('counter', 'talk') } },
		freedomPark: { template: 'yard', variant: 'park', at: { 'leisure:concert': S('stage', 'dance'), eat: S('kiosk', 'sitEat'), furniture: { slot: 'door', clip: 'browse', door: 'Craft stalls', label: 'Crafts' } } },
		golf: { template: 'yard', variant: 'golf', at: { 'leisure:golf': S('center', 'cheer'), eat: S('table', 'sitEat'), 'leisure:sugarBrunch': S('table', 'sitEat') } },
		gym: { template: 'gym', variant: 'gym', at: { 'leisure:gym': S('bench', 'lift') } },
		boat: { template: 'yard', variant: 'jetty', sign: 'FIVE COWRIES JETTY', at: { 'leisure:boat': S('water', 'wave') } },
		library: { template: 'classroom', variant: 'prep', sign: 'IELTS PREP CENTRE', at: { 'widget:study': S('desk', 'sitType') } },
		ekoHotel: { template: 'lounge', variant: 'hotel', at: { 'work:waiter': S('bar', 'talk'), eat: S('table', 'sitEat'), 'leisure:sugarBrunch': S('table', 'sitEat'), 'leisure:olosho': S('bar', 'talk'), clothes: S('counter') } },
		rooftop: { template: 'lounge', variant: 'rooftop', sign: 'SKY LOUNGE', at: { 'leisure:cocktails': S('bar', 'talk'), 'leisure:hookup': S('bar', 'talk'), 'leisure:olosho': S('bar', 'talk'), eat: S('table', 'sitEat') } },
		quilox: { template: 'club', variant: 'club', at: { 'leisure:club': S('floor', 'dance'), 'leisure:hookup': S('bar', 'talk'), 'work:bouncer': S('door', 'idle'), 'work:dj': S('stage', 'dance'), eat: S('table', 'sitEat'), 'widget:gist': S('board') } },
		casino: { template: 'lounge', variant: 'casino', at: { 'widget:casino': S('counter', 'idle') } },
		palms: { template: 'shop', variant: 'mall', at: { 'leisure:cinema': S('screen', 'sit'), eat: S('table', 'sitEat'), clothes: S('rack'), furniture: S('shelf') } },
		lcc: { template: 'yard', variant: 'canopy', sign: 'NATURE RESERVE', at: { 'leisure:canopy': S('center', 'wave'), clothes: S('kiosk'), steal: S('corner') } },
		elegushi: { template: 'yard', variant: 'beach', at: { 'leisure:beach': S('water', 'cheer'), 'work:lifeguard': S('kiosk', 'idle'), eat: S('kiosk', 'sitEat'), steal: S('corner') } },
		stateHouse: { template: 'counter', variant: 'govt', sign: 'GOVERNMENT HOUSE', at: { 'widget:gov': S('counter', 'talk'), 'widget:plots': S('board') } }
	},
	abuja: {
		abjAirport: { template: 'terminal', variant: 'airport', sign: 'ABUJA AIRPORT', at: { ...AIRPORT, 'leisure:zuma': S('gate', 'wave') } },
		gwagwalada: { template: 'yard', variant: 'street', at: { 'widget:campus': S('door', 'sitType', 'University gate'), 'work:abjKeke': S('kiosk', 'ride'), eat: S('kiosk', 'sitEat'), clothes: S('kiosk'), furniture: S('door', 'browse', 'Furniture market'), steal: S('corner') } },
		abjHospital: { template: 'counter', variant: 'hospital', at: { 'work:abjNurse': S('serve', 'talk'), 'leisure:checkup': S('bed', 'sit'), buy: S('counter', 'talk') } },
		wuse: { template: 'shop', variant: 'market', at: { 'work:abjTrader': S('serve', 'talk'), eat: S('table', 'sitEat'), 'leisure:haggle': S('shelf', 'browse'), buy: S('shelf', 'browse'), clothes: S('rack'), furniture: S('shelf'), steal: S('corner') } },
		secretariat: { template: 'office', variant: 'corporate', sign: 'SECRETARIAT COMPLEX', at: { 'work:abjTea': S('counter', 'cook'), 'work:abjCivil': S('desk', 'sitType'), 'work:abjContract': S('center', 'talk'), eat: S('table', 'sitEat') } },
		cbd: { template: 'counter', variant: 'bank', sign: 'CAPITAL TRUST BANK', at: { 'widget:bank': S('counter', 'talk'), 'work:abjBanker': S('desk', 'sitType'), 'work:abjAccountant': S('desk', 'sitType'), eat: S('table', 'sitEat'), buy: S('counter', 'talk') } },
		transcorp: { template: 'lounge', variant: 'hotel', at: { eat: S('table', 'sitEat'), 'leisure:pool': S('water', 'sit'), clothes: S('counter') } },
		maitama: { template: 'club', variant: 'club', at: { 'work:abjWaiter': S('serve', 'talk'), eat: S('table', 'sitEat'), 'leisure:lounge': S('floor', 'dance'), 'leisure:gym': S('door', 'lift', 'Hotel gym'), 'widget:gist': S('board'), 'widget:party': S('stage', 'dance') } },
		jabi: { template: 'shop', variant: 'mall', at: { eat: S('table', 'sitEat'), 'leisure:jabi': S('door', 'wave', 'Lake jetty'), 'leisure:cinema': S('screen', 'sit'), clothes: S('rack'), furniture: S('shelf'), steal: S('corner') } },
		millennium: { template: 'yard', variant: 'park', at: { 'leisure:park': S('bench', 'sit') } },
		nationalMosque: { template: 'worship', variant: 'mosque', at: { 'leisure:worship': S('mat', 'salah'), 'leisure:jumuah': S('mat', 'salah'), 'gist:imam': S('stage', 'talk') } },
		christianCentre: { template: 'worship', variant: 'church', style: 'parish', at: { 'leisure:worship': S('pew', 'praise') } },
		ventures: { template: 'office', variant: 'hub', at: { 'work:abjTech': S('desk', 'sitType'), buy: S('counter', 'talk') } },
		asoRadio: { template: 'office', variant: 'studio', at: { 'work:abjPresenter': S('desk', 'sitType'), 'leisure:onair': S('desk', 'sitType'), 'widget:radio': S('counter', 'talk') } },
		nile: { template: 'classroom', variant: 'lecture', at: { 'leisure:campus': S('center', 'talk'), 'widget:study': S('desk', 'sitType') } },
		abjStadium: { template: 'gym', variant: 'stand', at: { 'leisure:stadium': S('stand', 'cheer'), 'widget:bet': S('counter', 'talk') } },
		shehu: { template: 'yard', variant: 'street', at: { 'widget:billboard': S('board') } }
	},
	ph: {
		phAirport: { template: 'terminal', variant: 'airport', sign: 'PORT HARCOURT AIRPORT', at: { ...AIRPORT } },
		uniport: { template: 'classroom', variant: 'lecture', sign: 'CRESTFIELD UNIVERSITY', at: { 'widget:campus': S('desk', 'sitType'), eat: S('table', 'sitEat'), 'leisure:campus': S('center', 'talk'), clothes: S('counter') } },
		upth: { template: 'counter', variant: 'hospital', sign: 'TEACHING HOSPITAL', at: { 'work:phNurse': S('serve', 'talk'), 'leisure:checkup': S('bed', 'sit'), buy: S('counter', 'talk') } },
		phHub: { template: 'office', variant: 'hub', sign: 'GARDEN CITY HUB', at: { 'work:phTech': S('desk', 'sitType'), 'leisure:hubtalk': S('center', 'talk'), buy: S('counter', 'talk'), eat: S('table', 'sitEat'), 'widget:study': S('desk', 'sitType') } },
		phGra: { template: 'yard', variant: 'street', at: { 'widget:bank': S('door', 'talk', 'Garden City Bank'), 'work:phAccountant': S('door', 'sitType', 'Office'), 'leisure:gym': S('door', 'lift', 'Gym'), buy: S('door', 'talk', 'Garden City Bank'), clothes: S('kiosk'), furniture: S('door', 'browse', 'Furniture shop') } },
		rumuola: { template: 'club', variant: 'club', at: { 'work:phWaiter': S('serve', 'talk'), 'work:phDj': S('stage', 'dance'), eat: S('table', 'sitEat'), 'leisure:club': S('floor', 'dance'), steal: S('corner'), 'widget:gist': S('board'), 'widget:party': S('stage', 'dance') } },
		phMall: { template: 'shop', variant: 'mall', at: { 'work:phSecurity': S('door', 'idle'), eat: S('table', 'sitEat'), 'leisure:cinema': S('screen', 'sit'), buy: S('shelf', 'browse'), clothes: S('rack'), furniture: S('shelf'), steal: S('corner') } },
		pleasurePark: { template: 'yard', variant: 'park', at: { 'leisure:pleasure': S('center', 'cheer'), eat: S('kiosk', 'sitEat') } },
		creekRoad: { template: 'shop', variant: 'market', at: { 'work:phTrader': S('serve', 'talk'), eat: S('table', 'sitEat'), 'leisure:haggle': S('shelf', 'browse'), furniture: S('shelf'), steal: S('corner') } },
		boleSpot: { template: 'restaurant', variant: 'grill', sign: 'BOLE & FISH', at: { 'work:phBole': S('serve', 'cook'), eat: S('table', 'sitEat') } },
		oilBase: { template: 'yard', variant: 'industrial', sign: 'TRANS AMADI INDUSTRIAL LAYOUT', at: { 'work:phOil': S('kiosk', 'browse', 'Rig yard'), buy: S('door', 'talk', 'Training centre') } },
		bonny: { template: 'yard', variant: 'jetty', at: { 'work:phFerry': S('water', 'browse'), eat: S('kiosk', 'sitEat'), 'leisure:ferry': S('water', 'wave') } },
		phChurch: { template: 'worship', variant: 'church', style: 'pentecostal', at: { 'leisure:worship': S('pew', 'praise') } },
		phStadium: { template: 'gym', variant: 'stand', at: { 'leisure:stadium': S('stand', 'cheer'), 'widget:bet': S('counter', 'talk') } },
		aba: { template: 'yard', variant: 'street', at: { 'widget:billboard': S('board'), clothes: S('kiosk', 'browse') } }
	},
	london: {
		tesco: { template: 'shop', variant: 'supermarket', at: { 'work:retail': S('serve', 'talk'), eat: S('table', 'sitEat'), furniture: S('shelf'), steal: S('corner') } },
		warehouse: { template: 'shop', variant: 'warehouse', sign: 'FULFILMENT CENTRE · TILBURY', at: { 'work:warehouse': S('shelf', 'browse'), eat: S('table', 'sitEat'), steal: S('corner') } },
		carehome: { template: 'counter', variant: 'care', sign: 'FENNIMORE HOUSE', at: { 'work:care': S('bed', 'talk'), steal: S('corner') } },
		peckham: { template: 'yard', variant: 'street', at: { 'work:delivery': S('kiosk', 'ride'), eat: S('kiosk', 'sitEat'), 'leisure:pub': S('door', 'talk', 'Pub'), 'widget:send': S('kiosk', 'talk', 'Money transfer'), clothes: S('door', 'browse', 'Rye Lane shops'), furniture: S('door', 'browse', 'Furniture shop') } },
		shoreditch: { template: 'yard', variant: 'street', at: { 'work:techbro': S('door', 'sitType', 'Office'), eat: S('kiosk', 'sitEat'), 'leisure:club': S('door', 'dance', 'Club'), 'widget:gist': S('board') } },
		canary: { template: 'office', variant: 'corporate', at: { 'work:security': S('door', 'idle'), 'work:accountant': S('desk', 'sitType'), 'work:oil': S('desk', 'sitType'), 'leisure:pub': S('table', 'talk'), 'leisure:gym': S('door', 'lift', 'Gym'), 'widget:bank': { slot: 'counter', clip: 'talk', label: 'Wharf Bank' } } },
		nhs: { template: 'counter', variant: 'hospital', sign: 'SOUTH LONDON GENERAL', at: { 'work:nurse': S('serve', 'talk') } },
		homeOffice: { template: 'counter', variant: 'immigration', sign: 'CROWN IMMIGRATION OFFICE · CROYDON', at: { 'widget:status': S('counter', 'talk') } },
		oxford: { template: 'shop', variant: 'mall', at: { eat: S('table', 'sitEat'), buy: S('counter', 'talk'), clothes: S('rack'), furniture: S('shelf'), steal: S('corner') } },
		dagenham: { template: 'club', variant: 'hall', sign: 'DAGENHAM EVENT HALL', at: { 'leisure:owambe': S('floor', 'dance'), 'widget:party': S('stage', 'dance') } },
		church: { template: 'worship', variant: 'church', style: 'pentecostal', sign: 'REDEMPTION PARISH, WOOLWICH', at: { 'leisure:church': S('pew', 'praise') } },
		mosque: { template: 'worship', variant: 'mosque', hall: 'victorian', sign: 'MASJID AL-BAYAN', at: MOSQUE_AT },
		tube: { template: 'terminal', variant: 'platform', sign: 'ZONE 2', at: { 'widget:billboard': S('board') } }
	},
	toronto: {
		brampton: { template: 'yard', variant: 'street', flavour: 'strip', at: { 'work:warehouse': S('door', 'browse', 'Warehouse'), eat: S('kiosk', 'sitEat', 'Naija Kitchen'), clothes: S('door', 'browse', 'African fabrics'), furniture: S('door', 'browse', 'Furniture') } },
		timmies: { template: 'restaurant', variant: 'cafe', at: { 'work:timmies': S('serve', 'cook'), eat: S('table', 'sitEat'), steal: S('corner') } },
		downtown: { template: 'yard', variant: 'street', flavour: 'towers', at: { 'work:uber': S('kiosk', 'ride'), 'work:security': S('door', 'idle', 'Condo lobby'), 'work:techbro': S('door', 'sitType', 'Bank tower'), eat: S('kiosk', 'sitEat'), 'leisure:patio': S('bench', 'talk'), 'leisure:gym': S('door', 'lift', 'Gym') } },
		bay: { template: 'office', variant: 'corporate', sign: 'BAY STREET BANK', at: { 'widget:bank': S('counter', 'talk'), 'work:accountant': S('desk', 'sitType'), 'work:oil': S('desk', 'sitType') } },
		eaton: { template: 'shop', variant: 'mall', at: { eat: S('table', 'sitEat'), buy: S('counter', 'talk'), clothes: S('rack'), furniture: S('shelf'), steal: S('corner') } },
		mississauga: { template: 'club', variant: 'hall', sign: 'MISSISSAUGA BANQUET HALL', at: { eat: S('table', 'sitEat'), 'leisure:owambe': S('floor', 'dance'), 'leisure:club': S('floor', 'dance'), 'widget:party': S('stage', 'dance'), 'widget:gist': S('board') } },
		ircc: { template: 'counter', variant: 'immigration', sign: 'MAPLE IMMIGRATION OFFICE · ETOBICOKE', at: { 'widget:status': S('counter', 'talk') } },
		transfer: { template: 'counter', variant: 'remit', sign: 'DUFFERIN MONEY TRANSFER', at: { 'widget:send': S('counter', 'talk') } },
		hospital: { template: 'counter', variant: 'hospital', at: { 'work:psw': S('bed', 'talk'), 'work:nurse': S('bed', 'talk') } },
		church: { template: 'worship', variant: 'church', style: 'pentecostal', sign: 'FOUNTAIN OF INCREASE PARISH', at: { 'leisure:church': S('pew', 'praise') } },
		mosque: { template: 'worship', variant: 'mosque', hall: 'centre', sign: 'AL-MANARA ISLAMIC CENTRE', at: MOSQUE_AT },
		ttc: { template: 'terminal', variant: 'platform', sign: 'QUEEN STREET STOP', at: { 'widget:billboard': S('board') } }
	},
	houston: {
		alief: { template: 'yard', variant: 'street', at: { 'widget:send': S('kiosk', 'talk', 'Money transfer'), eat: S('kiosk', 'sitEat'), 'leisure:church': S('door', 'praise', 'Church'), clothes: S('door', 'browse', 'Fabric store'), furniture: S('door', 'browse', 'Furniture'), steal: S('corner') } },
		katy: { template: 'club', variant: 'hall', sign: 'KATY EVENT CENTER', at: { 'widget:party': S('stage', 'dance'), eat: S('table', 'sitEat'), 'leisure:brunch': S('table', 'sitEat'), 'leisure:owambe': S('floor', 'dance') } },
		heb: { template: 'shop', variant: 'supermarket', at: { 'work:retail': S('serve', 'talk'), eat: S('table', 'sitEat'), furniture: S('shelf'), steal: S('corner') } },
		medcenter: { template: 'counter', variant: 'hospital', sign: 'BUFFALO CREST MEDICAL CENTER', at: { 'work:cna': S('bed', 'talk'), 'work:nurse': S('bed', 'talk'), 'leisure:gym': S('door', 'lift', 'Gym') } },
		galleria: { template: 'shop', variant: 'mall', at: { eat: S('table', 'sitEat'), 'leisure:brunch': S('table', 'sitEat'), 'leisure:gym': S('door', 'lift', 'Gym'), clothes: S('rack'), furniture: S('shelf'), steal: S('corner') } },
		downtown: { template: 'office', variant: 'corporate', sign: 'LONE PRAIRIE BANK', at: { 'widget:bank': S('counter', 'talk'), 'work:uber': S('door', 'ride', 'Rideshare lot'), 'work:techbro': S('desk', 'sitType'), 'work:accountant': S('desk', 'sitType'), 'work:oil': S('desk', 'sitType'), eat: S('table', 'sitEat') } },
		midtown: { template: 'club', variant: 'club', at: { 'work:security': S('door', 'idle'), 'leisure:club': S('floor', 'dance'), 'widget:gist': S('board') } },
		uscis: { template: 'counter', variant: 'immigration', sign: 'FEDERAL IMMIGRATION BUREAU · GREENSPOINT', at: { 'widget:status': S('counter', 'talk') } },
		warehouse: { template: 'shop', variant: 'warehouse', sign: 'FULFILMENT CENTER', at: { 'work:warehouse': S('shelf', 'browse'), steal: S('corner') } },
		dealer: { template: 'shop', variant: 'showroom', sign: 'GULF FREEWAY MOTORS', at: { 'widget:cars': S('shelf', 'browse') } },
		i10: { template: 'yard', variant: 'street', flavour: 'freeway', sign: 'KATY FREEWAY', at: { 'widget:billboard': S('board') } },
		mosque: { template: 'worship', variant: 'mosque', hall: 'courtyard', sign: 'MASJID AN-NAKHLAH', at: MOSQUE_AT }
	}
};
// the workrooms behind yard doors (WORK-SPEC §2.12): Shoreditch's office, Toronto Downtown's tower and condo lobby,
// Brampton's warehouse, the GRA office
for (const city of Object.keys(INTERIORS) as City[]) for (const [place, d] of Object.entries(INTERIORS[city])) {
	const w = workroomsAt(city, place);
	if (w) d.workrooms = w;
}

// ---------------------------------------------------------------- lots (city-alive §6)

/**
 * Hand-made lots for the dev gallery and the rules before (or beside) the registry: one per category, built by
 * src/routes/dev/venues/fixtures.ts. Never used on /play: nothing there registers any.
 */
const fixtures = new Map<string, Lot>();
export function useFixtureLots(list: readonly Lot[]) {
	fixtures.clear();
	for (const l of list) if (isLotId(l.id)) fixtures.set(`${l.city}|${l.id}`, l);
	lotDefs.clear();
	dressPick.clear();
}
/** the lot a place id names in this city (the registry's, or a dev fixture), else null */
export function lotAt(city: City, place: string): Lot | null {
	if (!isLotId(place)) return null;
	return lotById(city, place) ?? fixtures.get(`${city}|${place}`) ?? null;
}
const isFixture = (city: City, place: string) => fixtures.has(`${city}|${place}`);

/**
 * Six dressings per category: [accent, wall paint]. Bright painted shopfronts for the street trades, greens and teals
 * for the chemists, calm blues and greens for clinics and banks, a smoke-stained cream in the bars.
 */
type Scheme = readonly [accent: string, wall: string];
const SHOP_PAINT: readonly Scheme[] = [['#16a34a', '#ecfdf3'], ['#2563eb', '#eef4ff'], ['#db2777', '#fdf0f6'], ['#ea580c', '#fff3e8'], ['#7c3aed', '#f4f0ff'], ['#ca8a04', '#fdf8e1']];
const OFFICE_PAINT: readonly Scheme[] = [['#2563eb', '#eef1f5'], ['#0f766e', '#ecf2f1'], ['#334155', '#eef0f3'], ['#b45309', '#f5efe6'], ['#7c3aed', '#f1eef6'], ['#be123c', '#f5ecee']];
const DRESS: Partial<Record<LotCat, readonly Scheme[]>> = {
	eatery: [['#16a34a', '#f7e7cf'], ['#dc2626', '#f9e6d6'], ['#ea580c', '#fbead2'], ['#ca8a04', '#f8efcc'], ['#2563eb', '#ebeef6'], ['#be185d', '#f9e5ec']],
	pharmacy: [['#15803d', '#eefbf2'], ['#0f766e', '#ecfbf8'], ['#1d4ed8', '#eef3ff'], ['#047857', '#e9f8f1'], ['#0e7490', '#eaf8fb'], ['#4d7c0f', '#f3fae6']],
	salon: [['#db2777', '#fdeef5'], ['#9333ea', '#f6effd'], ['#c026d3', '#fbeffc'], ['#e11d48', '#fdeef1'], ['#b45309', '#fdf3e4'], ['#0d9488', '#eafaf7']],
	barber: [['#dc2626', '#f5f5f4'], ['#1d4ed8', '#eef2fb'], ['#111827', '#eceef1'], ['#b91c1c', '#fbefef'], ['#0f766e', '#ebf6f4'], ['#7c2d12', '#f8efe8']],
	tailor: [['#7c3aed', '#f5f0fe'], ['#b45309', '#fcf3e3'], ['#be123c', '#fcedf0'], ['#047857', '#e9f7f0'], ['#a21caf', '#faeefb'], ['#1d4ed8', '#eef2fd']],
	phone: [['#0284c7', '#ecf6fc'], ['#ea580c', '#fff1e6'], ['#4f46e5', '#efeffd'], ['#16a34a', '#ebf9ef'], ['#e11d48', '#fdeef1'], ['#0f172a', '#eef0f3']],
	money: [['#16a34a', '#edf9ef'], ['#1d4ed8', '#edf2fd'], ['#ca8a04', '#fdf7df'], ['#0d9488', '#e9f8f6'], ['#7c3aed', '#f3effd'], ['#dc2626', '#fcefef']],
	bank: [['#0f766e', '#eef6f5'], ['#1e3a8a', '#eef1f8'], ['#7f1d1d', '#f8efef'], ['#14532d', '#edf5ef'], ['#334155', '#f0f2f5'], ['#9a3412', '#f9f0ea']],
	bar: [['#16a34a', '#e9e4dc'], ['#b91c1c', '#ece2da'], ['#1d4ed8', '#e2e6ee'], ['#b45309', '#efe6d6'], ['#0f766e', '#e0ebe8'], ['#7c3aed', '#e7e2ef']],
	carLot: [['#1d4ed8', '#eef2f8'], ['#dc2626', '#f7efef'], ['#111827', '#eef0f2'], ['#ca8a04', '#fbf6e3'], ['#0f766e', '#ebf5f3'], ['#7c3aed', '#f2eefb']],
	gym: [['#ef4444', '#eceef1'], ['#f97316', '#eff0f2'], ['#eab308', '#efefec'], ['#22c55e', '#ebefec'], ['#3b82f6', '#ebeef3'], ['#a855f7', '#efecf3']],
	laundry: [['#0284c7', '#ecf7fd'], ['#06b6d4', '#e9fafc'], ['#7c3aed', '#f3f0fd'], ['#16a34a', '#ecf9ef'], ['#db2777', '#fdeff5'], ['#ca8a04', '#fdf8e2']],
	clinic: [['#0369a1', '#eef7fd'], ['#0f766e', '#ecfbf8'], ['#15803d', '#eefbf2'], ['#1e40af', '#eff3ff'], ['#0e7490', '#e8f7fa'], ['#6d28d9', '#f3f0fd']],
	school: [['#1d4ed8', '#eaf3fd'], ['#15803d', '#ecf8ef'], ['#7f1d1d', '#f8eeee'], ['#ca8a04', '#fcf7e2'], ['#7c3aed', '#f2eefc'], ['#0f766e', '#e9f7f5']],
	church: [['#7f1d1d', '#f8f3ec'], ['#1e3a8a', '#f1f3f8'], ['#6b21a8', '#f5f0f8'], ['#14532d', '#eff5ef'], ['#a16207', '#faf5e8'], ['#9f1239', '#f9eff1']],
	mosque: [['#166534', '#f0fdf4'], ['#0f766e', '#effaf8'], ['#1e40af', '#f0f4fc'], ['#a16207', '#fbf7ea'], ['#065f46', '#edf8f3'], ['#334155', '#f2f4f6']],
	office: OFFICE_PAINT,
	officeTower: OFFICE_PAINT,
	police: [['#1e3a8a', '#eef1f8'], ['#1d4ed8', '#eef2fd'], ['#334155', '#f0f2f5'], ['#0f766e', '#ecf2f1'], ['#172554', '#eceff6'], ['#1e40af', '#eff3ff']],
	hotel: [['#b45309', '#fdf8ee'], ['#7f1d1d', '#faf1ee'], ['#1e3a8a', '#f3f4f9'], ['#14532d', '#f1f6f0'], ['#a16207', '#fbf6e6'], ['#6b21a8', '#f6f0fa']]
};
const LOT_HALL: Partial<Record<City, MosqueHall>> = { london: 'victorian', toronto: 'centre', houston: 'courtyard' };
/** templates whose layout may be flipped: a prayer hall's minbar stands right of the mihrab, a church's pulpit has its side */
const mirrorable = (t: VenueTemplate) => t !== 'worship';
/** a category's interior in this city: its template and variant (L's LOT_CATS), null for homes */
function lotShape(lot: Lot): { template: VenueTemplate; variant: VenueVariant } | null {
	const c = LOT_CATS[lot.cat];
	if (!c?.interior) return null;
	const seed = hash32(lot.id);
	let variant = isNgCity(lot.city) ? c.interior.ng : c.interior.abroad;
	// small offices: half of them a hub (open desks, bean bags) by seed; towers stay corporate
	if (lot.cat === 'office' && (seed >>> 3) & 1) variant = 'hub';
	return { template: c.interior.template, variant };
}
/**
 * The dressing of every lot of a category in a city, chosen together: each lot asks for the scheme and side its seed
 * gives, and takes the next free one when a lot of the same category already has it, so no two look the same (12 looks
 * with the mirror, 6 in a hall; past that they repeat, never side by side in the list).
 */
const dressPick = new Map<string, Map<string, VenueDress>>();
function dressOf(lot: Lot, template: VenueTemplate): VenueDress {
	const key = `${lot.city}|${lot.cat}`;
	let picked = dressPick.get(key);
	if (!picked || !picked.has(lot.id)) {
		picked = new Map();
		const schemes = DRESS[lot.cat] ?? SHOP_PAINT;
		const sides = mirrorable(template) ? 2 : 1;
		const n = schemes.length * sides;
		const same = [...lotsOf(lot.city).filter((l) => l.cat === lot.cat), ...[...fixtures.values()].filter((l) => l.city === lot.city && l.cat === lot.cat)];
		if (!same.some((l) => l.id === lot.id)) same.push(lot);
		same.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
		const used = new Set<number>();
		for (const l of same) {
			const seed = hash32(l.id);
			let k = seed % n;
			for (let i = 0; i < n && used.has(k); i++) k = (k + 1) % n;
			used.add(k);
			if (used.size >= n) used.clear();
			const [accent, wall] = schemes[k % schemes.length];
			picked.set(l.id, { seed, accent, wall, mirror: Math.floor(k / schemes.length) === 1 });
		}
		dressPick.set(key, picked);
	}
	return picked.get(lot.id)!;
}
const lotDefs = new Map<string, InteriorDef | null>();
/** a lot's interior (§6.1): its category's template, the sign, the church's style, the mosque's building, the dressing */
function lotInterior(lot: Lot): InteriorDef | null {
	const k = `${lot.city}|${lot.id}`;
	if (lotDefs.has(k)) return lotDefs.get(k)!;
	const shape = lotShape(lot);
	let def: InteriorDef | null = null;
	if (shape) {
		const seed = hash32(lot.id);
		const s = lotSign(lot);
		// the trade under the name, unless the name already says it ('YEMISI SUYA SPOT', not '… · SUYA SPOT')
		const says = s.sub.split(/[^A-Z']+/).some((w) => w.length >= 4 && s.name.split(/[^A-Z']+/).includes(w));
		def = { ...shape, sign: s.sub && !says ? `${s.name} · ${s.sub}` : s.name, dress: dressOf(lot, shape.template) };
		// a church: a Pentecostal hall seven times in ten, a parish otherwise
		if (shape.variant === 'church') def.style = seed % 10 < 7 ? 'pentecostal' : 'parish';
		// a mosque abroad is built like its city's (a converted Victorian building in London, an Islamic centre in Toronto,
		// a courtyard masjid in Houston); in Nigeria the plain prayer hall
		if (shape.variant === 'mosque') {
			const hall = LOT_HALL[lot.city];
			if (hall) def.hall = hall;
			def.at = MOSQUE_AT;
		}
		// the trade's own furniture (a chemist's medicine shelves, a barber's chairs, a laundry's machines); a lot that
		// sells clothes keeps the rail its boutique stands at
		const trade = lot.cat as Trade;
		if (Object.hasOwn(TRADE_TEMPLATE, trade) && TRADE_TEMPLATE[trade] === shape.template) {
			const o = lotOffer(lot);
			if (TRADE_RACK.has(trade) || !(o.clothesAt || o.clothesFabric)) def.trade = trade;
		}
		// the job board on the notice board
		def.at = { ...(def.at ?? {}), 'widget:jobs': S('board', 'browse') };
	}
	if (lotDefs.size > 400) lotDefs.clear();
	lotDefs.set(k, def);
	return def;
}

/** the interior of a place, or null (home, a home lot, or an unknown place) */
export function interiorOf(city: City, place: string): InteriorDef | null {
	if (Object.hasOwn(INTERIORS[city] ?? {}, place)) return INTERIORS[city][place];
	const lot = lotAt(city, place);
	return lot ? lotInterior(lot) : null;
}
/** the sign over the door (a lot: its name, the trade under it) */
export function signOf(city: City, place: string): string {
	const d = interiorOf(city, place);
	if (d?.sign) return d.sign;
	const lot = lotAt(city, place);
	if (lot) return lotSign(lot).name;
	const pl = PLACES[city]?.find((x) => x.id === place);
	return (pl?.name ?? place).toUpperCase();
}

// ---------------------------------------------------------------- template slots (§2.2)

const COMMON: Partial<Record<SlotName, number>> = { door: 1, center: 1, table: 1, corner: 1, board: 1, npc: 5 };
/** how many of each slot a template has (venue3d.ts builds exactly these); some depend on the variant */
export function slotsOf(template: VenueTemplate, variant: VenueVariant): Partial<Record<SlotName, number>> {
	switch (template) {
		case 'office': return { ...COMMON, desk: 4, counter: 1, screen: 1 };
		case 'classroom': return { ...COMMON, desk: 6, stage: 1, counter: 1 };
		case 'counter': return { ...COMMON, counter: 3, serve: 1, bench: 2, desk: 1, bed: 1 };
		case 'shop': return { ...COMMON, shelf: 3, rack: 1, counter: 1, serve: 1, mirror: 1, screen: 1 };
		case 'restaurant': return { ...COMMON, table: 4, serve: 1, counter: 1 };
		case 'club': return { ...COMMON, floor: 3, stage: 1, bar: 1, serve: 1 };
		// a prayer hall has no table (round 4): the player's four places in the rows (the daily prayer and Jumu'ah, in the men's
		// rows and in the women's section) and the imam's place at the mihrab
		case 'worship': return variant === 'mosque' ? { door: 1, center: 1, corner: 1, board: 1, npc: 5, mat: 4, stage: 1 } : { ...COMMON, pew: 3, stage: 1 };
		case 'gym': return variant === 'stand' ? { ...COMMON, stand: 3, counter: 1 } : { ...COMMON, bench: 3, mirror: 1, counter: 1 };
		case 'terminal': return { ...COMMON, counter: 1, gate: 1, screen: 1, bench: 1 };
		case 'lounge': return { ...COMMON, bar: 1, table: 3, chair: 2, screen: 1, counter: 1, water: 1 };
		// a yard's doors: the way in (door 0) and four shopfronts (the table labels up to four)
		case 'yard': return { ...COMMON, kiosk: 2, door: 5, bench: 1, stage: 1, water: 1 };
	}
}
/** template sizes in metres (width x, depth z), §2.2 */
export const TEMPLATE_SIZE: Record<VenueTemplate, [number, number]> = {
	office: [10, 7], classroom: [10, 8], counter: [10, 7], shop: [10, 8], restaurant: [9, 7], club: [11, 9], worship: [12, 10], gym: [10, 8], terminal: [12, 9], lounge: [11, 8], yard: [14, 10]
};

// ---------------------------------------------------------------- clips per job and leisure (§2.6, §2.7)

/** the job clip (§2.6); NG and abroad keys share a namespace where they mean the same work */
export const JOB_CLIP: Record<string, SimClip> = {
	techbro: 'sitType', abjTech: 'sitType', phTech: 'sitType', banker: 'sitType', abjBanker: 'sitType', accountant: 'sitType', abjAccountant: 'sitType', phAccountant: 'sitType', abjCivil: 'sitType', presenter: 'sitType', abjPresenter: 'sitType', creator: 'talk', oil: 'sitType',
	pos: 'talk', waiter: 'talk', abjWaiter: 'talk', phWaiter: 'talk', stylist: 'talk', trader: 'talk', abjTrader: 'talk', phTrader: 'talk', teacher: 'talk', lawyer: 'talk', abjContract: 'talk', nurse: 'talk', abjNurse: 'talk', phNurse: 'talk', retail: 'talk', care: 'talk', psw: 'talk', cna: 'talk',
	chef: 'cook', abjTea: 'cook', phBole: 'cook', timmies: 'cook',
	// WORK-SPEC §9.1: `lift` (a gym bar press) is retired from work; the routine's carry beats do the lifting
	phOil: 'browse', phFerry: 'browse', warehouse: 'browse',
	okada: 'ride', abjKeke: 'ride', delivery: 'ride', uber: 'ride',
	dj: 'dance', phDj: 'dance',
	bouncer: 'idle', lifeguard: 'idle', phSecurity: 'idle', security: 'idle'
};
/** where a job clip's work happens when the table does not say (first slot the template has) */
const CLIP_SLOTS: Partial<Record<SimClip, SlotName[]>> = {
	sitType: ['desk', 'counter', 'table'], talk: ['serve', 'counter', 'stage', 'bed', 'bar'], cook: ['serve', 'counter', 'kiosk'], lift: ['shelf', 'water', 'kiosk', 'bench'],
	ride: ['kiosk', 'door'], dance: ['stage', 'floor'], idle: ['door', 'kiosk']
};
/** the leisure clip and slots (§2.7) */
export const LEISURE_CLIP: Record<string, { clip: SimClip; slots: SlotName[]; emoji: string }> = {
	// worship (update 3, owner): a mosque's mats get the salah (its rule), a church stands and praises; the vigil kneels
	worship: { clip: 'praise', slots: ['pew', 'mat'], emoji: '🙏' }, vigil: { clip: 'pray', slots: ['pew', 'mat'], emoji: '🕯️' }, church: { clip: 'praise', slots: ['pew', 'mat', 'door'], emoji: '🙏' },
	// round 4: Jumu'ah at a mosque (the engine's key, builder Z: Friday 13:00-14:30 Lagos)
	jumuah: { clip: 'salah', slots: ['mat'], emoji: '🕌' },
	owambe: { clip: 'dance', slots: ['floor', 'stage'], emoji: '💃' }, club: { clip: 'dance', slots: ['floor', 'stage', 'door'], emoji: '🪩' }, liveshow: { clip: 'dance', slots: ['floor', 'stage'], emoji: '🎷' },
	concert: { clip: 'dance', slots: ['stage', 'floor'], emoji: '🎤' }, lounge: { clip: 'dance', slots: ['floor', 'stage'], emoji: '🍸' },
	cocktails: { clip: 'talk', slots: ['bar', 'center', 'table'], emoji: '🍸' }, hookup: { clip: 'talk', slots: ['bar', 'center', 'table'], emoji: '💋' }, olosho: { clip: 'talk', slots: ['bar', 'center', 'table'], emoji: '🌙' },
	hubtalk: { clip: 'talk', slots: ['center', 'table'], emoji: '💡' }, campus: { clip: 'talk', slots: ['center', 'table'], emoji: '🎓' }, pub: { clip: 'talk', slots: ['bar', 'table', 'door'], emoji: '🍺' },
	patio: { clip: 'talk', slots: ['bench', 'table'], emoji: '☀️' }, onair: { clip: 'sitType', slots: ['desk'], emoji: '🎙️' },
	underBridge: { clip: 'sitEat', slots: ['bench', 'table'], emoji: '🌉' }, sugarBrunch: { clip: 'sitEat', slots: ['table', 'bench'], emoji: '🥂' }, brunch: { clip: 'sitEat', slots: ['table', 'bench'], emoji: '🥞' },
	match: { clip: 'sit', slots: ['screen', 'chair', 'bench'], emoji: '⚽' }, cinema: { clip: 'sit', slots: ['screen', 'chair'], emoji: '🎬' }, park: { clip: 'sit', slots: ['bench'], emoji: '🌳' },
	pool: { clip: 'sit', slots: ['water', 'chair'], emoji: '🏊' }, freshcut: { clip: 'sit', slots: ['mirror', 'chair'], emoji: '💇' }, checkup: { clip: 'sit', slots: ['bed', 'bench'], emoji: '🩺' },
	stadium: { clip: 'cheer', slots: ['stand', 'center'], emoji: '🏟️' }, beach: { clip: 'cheer', slots: ['water', 'center'], emoji: '🏖️' }, golf: { clip: 'cheer', slots: ['center'], emoji: '⛳' }, pleasure: { clip: 'cheer', slots: ['center'], emoji: '🎡' },
	boat: { clip: 'wave', slots: ['water', 'gate'], emoji: '⛵' }, ferry: { clip: 'wave', slots: ['water'], emoji: '⛴️' }, jabi: { clip: 'wave', slots: ['door', 'water'], emoji: '🚤' }, zuma: { clip: 'wave', slots: ['gate', 'screen'], emoji: '🪨' },
	planes: { clip: 'wave', slots: ['screen', 'gate'], emoji: '✈️' }, canopy: { clip: 'wave', slots: ['center'], emoji: '🌿' },
	gym: { clip: 'lift', slots: ['bench', 'door'], emoji: '🏋️' }, haggle: { clip: 'browse', slots: ['shelf'], emoji: '🧺' }
};
/** keys that never open in a venue: call is a phone thing, bathe and cook are home (§2.7) */
/**
 * one-shot clips a spot plays once, then the clip the figure settles into and stays in (update 3): one rak'ah of
 * salah ends in the tashahhud sitting. VenueStage plays it with playOnce, then re-poses into the settle clip.
 */
export const SETTLE_CLIP: Partial<Record<SimClip, SimClip>> = { salah: 'salahSit' };
/** shoes come off in a prayer hall: the figures there are built barefoot (the prayer clips are made barefoot) */
export const barefootIn = (def: InteriorDef | null | undefined) => def?.template === 'worship' && def.variant === 'mosque';
export const NOT_IN_VENUE = new Set(['call', 'bathe', 'cook']);

// ---------------------------------------------------------------- worship halls (round 4)

const TZ: Record<City, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
const clocks = new Map<string, Intl.DateTimeFormat>();
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** the local weekday (0 Sunday … 6 Saturday) and minutes after midnight in a city at time t */
export function localClock(city: City, t: number): { day: number; min: number } {
	const tz = TZ[city] ?? 'Africa/Lagos';
	let f = clocks.get(tz);
	if (!f) {
		f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
		clocks.set(tz, f);
	}
	let day = 0, h = 0, m = 0;
	for (const part of f.formatToParts(t)) {
		if (part.type === 'weekday') day = WD[part.value] ?? 0;
		else if (part.type === 'hour') h = Number(part.value) % 24;
		else if (part.type === 'minute') m = Number(part.value);
	}
	return { day, min: h * 60 + m };
}
/** when an activity with a weekly window opens: days 0 Sunday … 6 Saturday, minutes after midnight; Lagos time unless it names its zone (config LeisureWindow) */
export type WeekWindow = LeisureWindow;
/**
 * Jumu'ah (owner, round 4): Friday, 13:00 to 14:30 Lagos time. The engine's rule is builder Z's (the `jumuah` leisure key
 * and its window); until it lands the mosque's one worship spot reads "Jumu'ah prayers" inside this window and "Pray"
 * outside it. In the hall: the khutbah until 13:40, the prayer until 14:00, then the hall empties slowly.
 * Abroad (hm M) every mosque's Jumu'ah is its city's own `jumuah` window (config JUMUAH_ABROAD: local time, a winter and a
 * summer khutbah), with the same three phases (JUMUAH_PHASES).
 */
export const JUMUAH: WeekWindow & { khutbahTo: number; prayerTo: number } = { days: [5], from: 13 * 60, to: 14 * 60 + 30, khutbahTo: 13 * 60 + 40, prayerTo: 14 * 60 };
export const JUMUAH_LABEL = "Jumu'ah prayers";
/** inside a weekly window now (its own clock: Lagos, or the zone it names, summer time and all) */
export const inWeekWindow = (w: WeekWindow, t: number) => inWindow(w, t);
export const inJumuah = (t: number) => inWeekWindow(JUMUAH, t);
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
/** 'Fridays 13:00–14:30': the window's span this season (a mosque abroad moves Jumu'ah with the clocks) */
export const windowText = (w: WeekWindow, t = Date.now()) => {
	const c = windowNow(w, t);
	return `${w.days.map((d) => DAYS[d]).join(', ')} ${hhmm(c.from)}–${hhmm(c.to)}`;
};
/** a Jumu'ah spot: the engine's own key, or the worship spot relabelled inside the window */
export const isJumuahSpot = (s: Pick<Spot, 'id' | 'label'>) => s.id === 'leisure:jumuah' || s.label === JUMUAH_LABEL;
/**
 * The Jumu'ah of a city's mosque (Lagos's for Nigeria), its phases in local minutes on day t. Abroad (gate) you can join
 * from the khutbah until the prayer is over (`prayerTo`, the end of config's window: after that a latecomer prays Dhuhr);
 * the hall then empties until `to`, or until Asr's congregation stands, whichever is first (in a London December Asr comes
 * soon after Jumu'ah).
 */
function jumuahToday(city: City, place: string, t: number): { from: number; khutbahTo: number; prayerTo: number; to: number } {
	const w = ABROAD_LEISURE[city]?.jumuah?.window;
	if (!w || !w.tz) return { from: JUMUAH.from, khutbahTo: JUMUAH.khutbahTo, prayerTo: JUMUAH.prayerTo, to: JUMUAH.to };
	const from = windowNow(w, t).from;
	const asr = congregations(city, place, t).find((p) => p.key === 'asr')?.at ?? Infinity;
	return { from, khutbahTo: from + JUMUAH_PHASES.prayer, prayerTo: from + JUMUAH_PHASES.after, to: Math.min(from + JUMUAH_PHASES.end, asr) };
}

// ---------------------------------------------------------------- the qibla and the prayer times (hm M)

/** the Kaaba, Makkah */
export const KAABA = { lat: 21.4225, lon: 39.8262 } as const;
const RAD = Math.PI / 180;
/** the qibla from a spot: the great-circle initial bearing to the Kaaba, degrees clockwise from true north */
export function qiblaBearing(lat: number, lon: number): number {
	const p1 = lat * RAD, p2 = KAABA.lat * RAD, dl = (KAABA.lon - lon) * RAD;
	const b = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / RAD;
	return (b + 360) % 360;
}
const VENUES = venuesData as unknown as Partial<Record<City, Record<string, { lat: number; lon: number }>>>;
/** a place's real spot (geo/venues.json: OpenStreetMap or hand-picked; a lot: the registry's lat, lon) */
export const realSpot = (city: City, place: string): { lat: number; lon: number } | null => {
	const v = Object.hasOwn(VENUES[city] ?? {}, place) ? VENUES[city]![place] : lotAt(city, place);
	return v && Number.isFinite(v.lat) && Number.isFinite(v.lon) ? { lat: v.lat, lon: v.lon } : null;
};
/**
 * The way a mosque's rows face, from its real spot: degrees from true north. The hall is built with its mihrab wall at
 * local −z; on the game map (x east, y south, so north is −z) the hall stands turned by yaw = −bearing about the up axis,
 * which carries its −z onto (sin b, −cos b): the qibla (venue3d HallInfo.bearing / mapYaw; venue-rules §9 checks it).
 */
export const mosqueBearing = (city: City, place: string): number | null => {
	const at = realSpot(city, place);
	return at ? qiblaBearing(at.lat, at.lon) : null;
};
const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** 'ESE': the compass point of a bearing */
export const compassPoint = (deg: number) => POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

/**
 * The prayer times abroad (hm M), computed from the sun for the mosque's real spot and the local date, the standard
 * way (the praytimes.org formulas): Fajr and Isha at a sun angle below the horizon, Dhuhr just after the sun's noon,
 * Asr when a shadow is its object's length plus its noon shadow (the majority view, and the Maliki one most Nigerian
 * Muslims follow), Maghrib at sunset. London follows the Muslim World League (Fajr 18°, Isha 17°), and in summer, when
 * the sky never gets that dark, the angle-based rule (a share of the night); Toronto and Houston follow ISNA (15°, 15°).
 * Times are minutes after local midnight on the clock of t's local date. Nigeria keeps the fixed SALAWAT table (Lagos is
 * near the equator: its times move little through the year).
 */
const PRAYER_METHOD: Partial<Record<City, { fajr: number; isha: number }>> = { london: { fajr: 18, isha: 17 }, toronto: { fajr: 15, isha: 15 }, houston: { fajr: 15, isha: 15 } };
export interface PrayerDay { fajr: number; sunrise: number; dhuhr: number; asr: number; maghrib: number; isha: number }
const dsin = (d: number) => Math.sin(d * RAD), dcos = (d: number) => Math.cos(d * RAD), dtan = (d: number) => Math.tan(d * RAD);
const fixA = (a: number) => a - 360 * Math.floor(a / 360), fixH = (h: number) => h - 24 * Math.floor(h / 24);
/** the sun's declination (degrees) and the equation of time (hours) on Julian day jd */
function sunOn(jd: number): { decl: number; eqt: number } {
	const D = jd - 2451545.0;
	const g = fixA(357.529 + 0.98560028 * D), q = fixA(280.459 + 0.98564736 * D);
	const L = fixA(q + 1.915 * dsin(g) + 0.02 * dsin(2 * g));
	const e = 23.439 - 0.00000036 * D;
	const ra = fixH(Math.atan2(dcos(e) * dsin(L), dcos(L)) / RAD / 15);
	return { decl: Math.asin(dsin(e) * dsin(L)) / RAD, eqt: q / 15 - ra };
}
const julian = (y: number, m: number, d: number) => {
	if (m <= 2) { y -= 1; m += 12; }
	const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
	return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
};
/** the times (UTC hours on the date; may run past 24) for a spot and a calendar date */
function sunTimes(lat: number, lon: number, y: number, mo: number, d: number, fajrA: number, ishaA: number): { fajr: number; sunrise: number; dhuhr: number; asr: number; maghrib: number; isha: number } {
	const jd = julian(y, mo, d) - lon / (15 * 24);
	const noon = (h: number) => fixH(12 - sunOn(jd + h / 24).eqt) - lon / 15;
	const at = (angle: number, h: number, before: boolean) => {
		const { decl } = sunOn(jd + h / 24);
		// the sun never reaches that angle today (a summer night far north): NaN, and the high-latitude rule below decides
		const cos = (-dsin(angle) - dsin(decl) * dsin(lat)) / (dcos(decl) * dcos(lat));
		if (Math.abs(cos) > 1) return NaN;
		const T = Math.acos(cos) / RAD / 15;
		return noon(h) + (before ? -T : T);
	};
	const asrAt = (h: number) => {
		const { decl } = sunOn(jd + h / 24);
		return at(-Math.atan(1 / (1 + dtan(Math.abs(lat - decl)))) / RAD, h, false);
	};
	// two passes: the first from rough times, the second at each event's own hour
	let t = { fajr: 5, sunrise: 6, dhuhr: 12, asr: 13, maghrib: 18, isha: 18 };
	for (let i = 0; i < 2; i++) {
		t = {
			fajr: at(fajrA, t.fajr, true), sunrise: at(0.833, t.sunrise, true), dhuhr: noon(t.dhuhr),
			asr: asrAt(t.asr), maghrib: at(0.833, t.maghrib, false), isha: at(ishaA, t.isha, false)
		};
		if (!Number.isFinite(t.fajr)) t.fajr = t.sunrise - 2;
		if (!Number.isFinite(t.isha)) t.isha = t.maghrib + 2;
	}
	// high latitudes (the angle-based rule): never further from sunrise or sunset than angle/60 of the night
	const night = 24 - (t.maghrib - t.sunrise);
	const fajrMax = (fajrA / 60) * night, ishaMax = (ishaA / 60) * night;
	if (t.sunrise - t.fajr > fajrMax) t.fajr = t.sunrise - fajrMax;
	if (t.isha - t.maghrib > ishaMax) t.isha = t.maghrib + ishaMax;
	return t;
}
const dayCache = new Map<string, PrayerDay>();
/** the prayer times (adhan) at a mosque abroad on t's local date, minutes after local midnight; null in Nigeria (SALAWAT) */
export function prayerDay(city: City, place: string, t: number): PrayerDay | null {
	const m = PRAYER_METHOD[city];
	const at = realSpot(city, place);
	if (!m || !at) return null;
	const tz = TZ[city];
	const c = zoneClock(tz, t);
	const local = new Date(t + c.offset * 60_000);
	const y = local.getUTCFullYear(), mo = local.getUTCMonth() + 1, d = local.getUTCDate();
	const key = `${city}:${place}:${y}-${mo}-${d}`;
	const hit = dayCache.get(key);
	if (hit) return hit;
	const u = sunTimes(at.lat, at.lon, y, mo, d, m.fajr, m.isha);
	const base = Date.UTC(y, mo - 1, d);
	/** UTC hours on the date → minutes on the local clock that day (summer time as it is at that moment) */
	const toLocal = (h: number) => {
		const ms = base + h * 3_600_000;
		const off = zoneClock(tz, ms).offset;
		return Math.round((ms + off * 60_000 - base) / 60_000);
	};
	const out: PrayerDay = { fajr: toLocal(u.fajr), sunrise: toLocal(u.sunrise), dhuhr: toLocal(u.dhuhr), asr: toLocal(u.asr), maghrib: toLocal(u.maghrib), isha: toLocal(u.isha) };
	if (dayCache.size > 400) dayCache.clear();
	dayCache.set(key, out);
	return out;
}
/** after the adhan, the congregation (iqamah) stands: minutes later, rounded up to five (Maghrib straight away) */
const IQAMAH: Record<'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha', number> = { fajr: 20, dhuhr: 15, asr: 15, maghrib: 5, isha: 15 };

/**
 * The congregations at a mosque each day (Lagos time, minutes after midnight; Lagos is near the equator, so the times move
 * little through the year) and their rak'ahs. A congregation is in the hall for JAMAAH_MIN minutes from its time; on
 * Friday Jumu'ah takes Dhuhr's place. Abroad (hm M) the same five, at the times the sun gives that day (prayerDay + IQAMAH).
 */
export const SALAWAT: readonly { key: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha'; name: string; at: number; rakahs: number }[] = [
	{ key: 'fajr', name: 'Fajr', at: 5 * 60 + 30, rakahs: 2 },
	{ key: 'dhuhr', name: 'Dhuhr', at: 13 * 60 + 15, rakahs: 4 },
	{ key: 'asr', name: 'Asr', at: 16 * 60 + 15, rakahs: 4 },
	{ key: 'maghrib', name: 'Maghrib', at: 18 * 60 + 50, rakahs: 3 },
	{ key: 'isha', name: 'Isha', at: 20 * 60 + 15, rakahs: 4 }
];
export const JAMAAH_MIN = 15;
/** a mosque's five congregations on t's local date (minutes after local midnight): Lagos's table, or the sun's times abroad */
export function congregations(city: City, place: string, t: number): readonly { key: (typeof SALAWAT)[number]['key']; name: string; at: number; rakahs: number }[] {
	const pd = prayerDay(city, place, t);
	if (!pd) return SALAWAT;
	const up5 = (m: number) => Math.ceil(m / 5) * 5;
	return SALAWAT.map((s) => ({ ...s, at: Math.min(24 * 60 - JAMAAH_MIN, up5(pd[s.key] + IQAMAH[s.key])) }));
}
/** what is happening in a prayer hall or a church now; times are ms (wall clock) */
export type HallMode =
	| { kind: 'quiet' }
	/** a daily congregation: the imam leads `rakahs` rak'ahs, again and again while it lasts (a visitor always sees it) */
	| { kind: 'jamaah'; prayer: string; rakahs: number; start: number; end: number }
	/** Friday: the khutbah from the minbar, then the prayer, then the hall empties */
	| { kind: 'jumuah'; phase: 'khutbah' | 'prayer' | 'after'; start: number; prayerAt: number; afterAt: number; end: number }
	/** Sunday morning: praise and worship standing, then the sermon sitting, in turns */
	| { kind: 'service'; start: number }
	/** a weekday evening service: a third of the pews */
	| { kind: 'midweek'; start: number }
	/** the night vigil (where the church holds one): kneeling at the pews, some standing with their hands raised */
	| { kind: 'vigil'; start: number };
/** the hall's mode at time t (local clock: a mosque in Nigeria on Lagos time, every hall abroad on its own city's) */
export function hallMode(def: InteriorDef | null | undefined, city: City, place: string, t: number): HallMode {
	if (!def || def.template !== 'worship') return { kind: 'quiet' };
	const c = localClock(city, t);
	const dayStart = t - c.min * 60_000;
	const at = (min: number) => Math.round((dayStart + min * 60_000) / 60_000) * 60_000;
	if (def.variant === 'mosque') {
		const j = jumuahToday(city, place, t);
		if (c.day === JUMUAH.days[0] && c.min >= j.from && c.min < j.to) {
			const phase = c.min < j.khutbahTo ? 'khutbah' : c.min < j.prayerTo ? 'prayer' : 'after';
			return { kind: 'jumuah', phase, start: at(j.from), prayerAt: at(j.khutbahTo), afterAt: at(j.prayerTo), end: at(j.to) };
		}
		for (const p of congregations(city, place, t)) {
			if (p.key === 'dhuhr' && c.day === JUMUAH.days[0]) continue;
			if (c.min >= p.at && c.min < p.at + JAMAAH_MIN) return { kind: 'jamaah', prayer: p.name, rakahs: p.rakahs, start: at(p.at), end: at(p.at + JAMAAH_MIN) };
		}
		return { kind: 'quiet' };
	}
	if (c.day === 0 && c.min >= 7 * 60 && c.min < 13 * 60) return { kind: 'service', start: at(7 * 60) };
	const vigil = Object.hasOwn(ABROAD_LEISURE[city] ?? {}, 'vigil') && (ABROAD_LEISURE[city].vigil.places ?? []).includes(place);
	if (vigil && (c.min >= 22 * 60 || c.min < 5 * 60)) return { kind: 'vigil', start: at(c.min >= 22 * 60 ? 22 * 60 : -2 * 60) };
	if ((c.day === 3 || c.day === 2) && c.min >= 17 * 60 + 30 && c.min < 19 * 60 + 30) return { kind: 'midweek', start: at(17 * 60 + 30) };
	return { kind: 'quiet' };
}
/** a congregational prayer is on (the imam is leading it): no chatting with him then */
export const leadingPrayer = (m: HallMode) => m.kind === 'jamaah' || (m.kind === 'jumuah' && m.phase !== 'after');
/**
 * A mosque's line under its name (hm M): the qibla its rows face, the local time, and what is on or next ("Asr at 16:20").
 * Null for any other place.
 */
export function hallLine(city: City, place: string, t: number): { bearing: number; text: string } | null {
	const def = interiorOf(city, place);
	if (!barefootIn(def)) return null;
	const b = mosqueBearing(city, place);
	if (b === null) return null;
	const c = localClock(city, t);
	const m = hallMode(def, city, place, t);
	// (Jumu'ah names the time you can join it, not a phase: your own Jumu'ah in the hall runs ahead of the wall clock).
	// The same span as the button (gate): abroad the khutbah until the prayer ends; in Nigeria round 4's 13:00–14:30
	let next = '';
	const j = jumuahToday(city, place, t);
	const joinTo = ABROAD_LEISURE[city]?.jumuah?.window?.tz ? j.prayerTo : JUMUAH.to;
	if (m.kind === 'jumuah' && c.min < joinTo) next = `Jumu'ah ${hhmm(j.from)}–${hhmm(joinTo)}`;
	else if (m.kind === 'jamaah') next = `${m.prayer} now`;
	else {
		// the next prayer: its time (the adhan, abroad, from the sun) and when the congregation stands (the jama'ah)
		const pd = prayerDay(city, place, t);
		const list = congregations(city, place, t).filter((p) => !(p.key === 'dhuhr' && c.day === JUMUAH.days[0])).map((p) => ({ name: p.name, at: p.at, adhan: pd ? pd[p.key] : null }));
		if (c.day === JUMUAH.days[0]) list.push({ name: "Jumu'ah", at: j.from, adhan: null });
		const up = list.filter((p) => p.at > c.min).sort((a, b2) => a.at - b2.at)[0];
		next = !up ? '' : up.name === "Jumu'ah" ? `Jumu'ah ${hhmm(up.at)}` : up.adhan !== null ? `${up.name} ${hhmm(up.adhan)} · jama'ah ${hhmm(up.at)}` : `${up.name} jama'ah ${hhmm(up.at)}`;
	}
	const where = CLOCK_NAME[city];
	return { bearing: b, text: `Qibla ${Math.round(b)}° ${compassPoint(b)} · ${hhmm(c.min)}${where ? ` ${where}` : ''}${next ? ` · ${next}` : ''}` };
}
const CLOCK_NAME: Partial<Record<City, string>> = { london: 'London', toronto: 'Toronto', houston: 'Houston' };

/**
 * What you wear in a prayer hall (round 4): your shoes stay in the rack (the stage builds you barefoot); a man's shorts
 * become trousers and a singlet a T-shirt, and a hat comes off unless it is a fila (a cap's brim and a crown are not
 * worn in sujud), a graduation gown (its mortarboard) a long kaftan; a woman covers her hair and short clothes become a
 * buba and iro (gate: a kaftan or a gown over trousers). Her cover (hm M): the hijab (or her khimar, if she wears one) once the wardrobe has it (builder H: a 'hat'
 * item; under it the kit draws no hair), in every mosque; until then the gele round 4 used.
 * Your colours and fabric stay yours. A church keeps you as you are.
 */
export const HIJAB_READY = Object.hasOwn(WARDROBE, 'hijab');
export function dressFor(def: InteriorDef | null | undefined, look: Look): Look {
	if (!barefootIn(def)) return look;
	const l = { ...look };
	if (l.body === 'f') {
		if (HIJAB_READY) {
			l.hat = l.hat === 'khimar' && Object.hasOwn(WARDROBE, 'khimar') ? 'khimar' : 'hijab';
			// a gele is headwear of its own (normalizeLook takes the hat off it): under the hijab it is her hair, tied up
			if (l.hair === 'gele') l.hair = 'bun';
		} else {
			l.hair = 'gele';
			l.hat = 'none';
		}
		// (gate) only the tops that cover her arms to the wrist and her legs to the ankle, in every pose of the salah: the
		// buba with its iro, a senator kaftan, the gown. The Ankara dress (short puffed sleeves, a mid-calf hem) becomes a
		// buba; shorts or a skirt under a kaftan or a gown become trousers (her shins show below the hem in sujud)
		if (!['buba', 'senator', 'gown'].includes(l.top)) l.top = 'buba';
		if (l.top === 'buba') l.bottom = 'iro';
		else if (l.bottom === 'shorts' || l.bottom === 'skirt') l.bottom = 'trousers';
	} else {
		if (l.bottom === 'shorts') l.bottom = 'trousers';
		if (l.top === 'singlet') l.top = 'tee';
		// the graduation gown brings its mortarboard: a long kaftan instead (a board would go into the floor in sujud)
		if (l.top === 'gown') l.top = 'senator';
		if (l.hat !== 'fila') l.hat = 'none';
		// (gate) gold is not for men: the gold chain and the gold earrings come off at the door
		if (l.jewelry === 'chain' || l.jewelry === 'earrings') l.jewelry = 'noJewelry';
	}
	return normalizeLook(l);
}

const WIDGET: Record<Widget, { title: string; emoji: string; slots: SlotName[]; clip: SimClip }> = {
	bank: { title: 'Bank', emoji: '🏦', slots: ['counter'], clip: 'talk' },
	campus: { title: 'Campus', emoji: '🎓', slots: ['desk'], clip: 'sitType' },
	study: { title: 'IELTS', emoji: '📚', slots: ['desk'], clip: 'sitType' },
	japa: { title: 'Japa desk', emoji: '✈️', slots: ['counter'], clip: 'talk' },
	travel: { title: 'Fly within Nigeria', emoji: '🛫', slots: ['gate', 'counter'], clip: 'walk' },
	jets: { title: 'Private jets', emoji: '🛩️', slots: ['door'], clip: 'browse' },
	status: { title: 'Status', emoji: '🛂', slots: ['counter'], clip: 'talk' },
	send: { title: 'Send money home', emoji: '💸', slots: ['counter', 'kiosk'], clip: 'talk' },
	casino: { title: 'Roulette', emoji: '🎰', slots: ['counter', 'table'], clip: 'idle' },
	bet: { title: 'Bet on today', emoji: '⚽', slots: ['counter', 'kiosk'], clip: 'talk' },
	party: { title: 'Owambe', emoji: '🎉', slots: ['stage'], clip: 'dance' },
	radio: { title: 'Radio request', emoji: '📻', slots: ['counter'], clip: 'talk' },
	gov: { title: 'Governor', emoji: '🏛️', slots: ['counter'], clip: 'talk' },
	plots: { title: 'Sea plots', emoji: '🌊', slots: ['board'], clip: 'browse' },
	billboard: { title: 'Billboard', emoji: '🪧', slots: ['board'], clip: 'browse' },
	cars: { title: 'Cars', emoji: '🚗', slots: ['shelf', 'counter'], clip: 'browse' },
	gist: { title: 'Gist wall', emoji: '🗣️', slots: ['board'], clip: 'browse' },
	furniture: { title: 'Furniture', emoji: '🛋️', slots: ['shelf'], clip: 'browse' },
	home: { title: 'Home', emoji: '🏠', slots: ['door'], clip: 'idle' },
	uncle: { title: 'Uncle', emoji: '👴🏾', slots: ['door'], clip: 'talk' },
	daily: { title: 'Daily blessing', emoji: '🎁', slots: ['door'], clip: 'idle' },
	police: { title: 'Police desk', emoji: '🚓', slots: ['counter'], clip: 'talk' }
};
/** the furniture spot's panel: VenueStage opens the in-venue shop (ShopCatalog.svelte), not a list section */
export const SHOP_PANEL = 'venue-shop';
/** widgets the venue does not offer (home things) */
const HOME_WIDGETS = new Set<Widget>(['home', 'uncle', 'daily', 'furniture']);

// ---------------------------------------------------------------- spots (§2.3)

const lagosHourOf = (now: number) => Math.floor(((now + 3_600_000) % 86_400_000) / 3_600_000);
const sgn = (x: number) => (x > 0 ? `+${x}` : `−${Math.abs(x)}`);
const own = <T>(t: Record<string, T> | undefined, k: string): T | undefined => (t && Object.hasOwn(t, k) ? t[k] : undefined);
/** a wait as a player reads it: '12 min', '2 h 30 min', '23 h' (never '1440 min') */
export function waitText(ms: number): string {
	const min = Math.max(1, Math.ceil(ms / 60_000));
	if (min < 60) return `${min} min`;
	const h = Math.floor(min / 60), m = min % 60;
	return h < 10 && m ? `${h} h ${m} min` : `${h} h`;
}
/** a cooldown as a player reads it: 'Back in 12 min', 'Back in 23 h' */
export const againIn = (ms: number) => `Back in ${waitText(ms)}`;
/** the verb on a leisure button, by what you do there */
const LEISURE_VERB: Partial<Record<SimClip, string>> = { pray: 'Pray', salah: 'Pray', praise: 'Praise', dance: 'Dance', sit: 'Sit', sitEat: 'Eat', talk: 'Mingle', cheer: 'Watch', wave: 'Go', lift: 'Train', browse: 'Browse', sitType: 'Join' };
/** 'Buy · ₦60,000', or the verb alone when it is free */
const priced = (verb: string, price: number, cur: Parameters<typeof fmtMoney>[1]) => (price > 0 ? `${verb} · ${fmtMoney(price, cur)}` : verb);

/**
 * The home pieces a venue's shop sells this player now (the furniture spot and the in-venue catalogue,
 * ShopCatalog.svelte): phase-1 catalogue items whose `shops` name this place, priced in this country
 * (home.ts homePrice), not earned ones, and only in the cities that sell them. Pure.
 */
export function shopItems(p: Pick<PlayerState, 'city' | 'currency'>, place: string): { key: string; it: HomeItem; price: number }[] {
	const out: { key: string; it: HomeItem; price: number }[] = [];
	// a lot sells what its proxy venue sells (city-alive §3.2: the market stalls by Balogun sell Balogun's pieces)
	const lot = lotAt(p.city, place);
	if (lot) {
		const proxy = lotOffer(lot).furnitureAt;
		if (!proxy || isLotId(proxy)) return out;
		place = proxy;
	}
	for (const [key, it] of Object.entries(HOME_CATALOG)) {
		if (it.ph !== 1 || it.earned || !it.shops.includes(place)) continue;
		if (it.needs?.cities && !it.needs.cities.includes(p.city)) continue;
		const price = homePrice(it, p.city, p.currency);
		if (price === null || price <= 0) continue;
		out.push({ key, it, price });
	}
	return out.sort((a, b) => a.price - b.price);
}

/** the first slot of `want` this template has (else the template's center) */
function slotIn(slots: Partial<Record<SlotName, number>>, want: readonly SlotName[], fallback: SlotName = 'center'): SlotName {
	for (const s of want) if ((slots[s] ?? 0) > 0) return s;
	return fallback;
}

/** can this action run at this place (location.ts needsAt: null is anywhere; a dev fixture lot offers what it offers) */
function allowedHere(p: PlayerState, a: Action, place: string) {
	try {
		const at = needsAt(p, a);
		return at === null || at.includes(place) || isFixture(p.city, place);
	} catch {
		return false;
	}
}
const act = (type: string, params: Record<string, string | number> = {}) => ({ type, params });

/**
 * What a place offers (city-alive §6.3): every list the place sheet and the interior read, from one function. A venue's
 * comes from config by its id, exactly as the page and venueSpots derived it before (venue-rules checks all 107 places
 * against the old derivations); a lot's from lotOffer (its keys, and the venues it sells clothes and furniture for).
 * Keys only, in config order; who may use them now (needsAt, cooldowns, cash) is the caller's business.
 */
export interface PlaceOffer {
	/** the lot this place is, or null for a venue or home */
	lot: Lot | null;
	/** NG_JOBS keys whose workplace this is (Nigeria phase only; never at a lot) */
	jobs: string[];
	/** ABROAD_JOBS keys with shifts here (abroad phase only; never at a lot) */
	shifts: string[];
	/** ABROAD_FOOD[city] keys sold here */
	eat: string[];
	/** ABROAD_LEISURE[city] keys */
	leisure: string[];
	/** ITEMS keys for this phase and city */
	buy: string[];
	/** WARDROBE keys on the rack here for this player's body (a lot: its proxy's rack, or the city's fabric pieces at a tailor) */
	clothes: string[];
	/** the place whose furniture is sold here (shopItems), or null */
	wares: string | null;
	/** the place's widgets (home ones included, as the page reads them) */
	widgets: Widget[];
	/** CRIMES keys for this phase */
	crimes: string[];
	/** NPCS keys who haunt the place (any hour) */
	npcs: string[];
	/** lot services (§3.6) */
	services: LotServiceKey[];
	/** job-board sectors (§3.5): a lot's board lists the city's jobs in these */
	sectors: Sector[];
}
/** what a place offers this player (city-alive §6.3): one code path for venues and lots */
export function offerAt(p: Pick<PlayerState, 'city' | 'phase' | 'avatar'>, place: string): PlaceOffer {
	const ng = p.phase === 'ng';
	const body = normalizeLook(p.avatar).body;
	const itemOk = (it: (typeof ITEMS)[string]) => (it.phase === 'any' || it.phase === p.phase) && (!it.cities || it.cities.includes(p.city));
	const lot = lotAt(p.city, place);
	if (lot) {
		const o = lotOffer(lot);
		const foods = ABROAD_FOOD[p.city] ?? {}, fun = ABROAD_LEISURE[p.city] ?? {};
		const cityShops = new Set((PLACES[p.city] ?? []).map((x) => x.id));
		const clothes = Object.entries(WARDROBE)
			.filter(([, it]) => (!it.body || it.body === body) && (o.clothesFabric ? !!it.fabric && (it.shops ?? []).some((s) => cityShops.has(s)) : (it.shops ?? []).includes(o.clothesAt!)))
			.map(([k]) => k);
		return {
			lot,
			jobs: [],
			shifts: [],
			eat: o.eat.filter((k) => Object.hasOwn(foods, k)),
			leisure: o.leisure.filter((k) => Object.hasOwn(fun, k)),
			buy: o.buy.filter((k) => Object.hasOwn(ITEMS, k) && itemOk(ITEMS[k])),
			clothes: o.clothesAt || o.clothesFabric ? clothes : [],
			wares: o.furnitureAt && !isLotId(o.furnitureAt) ? o.furnitureAt : null,
			widgets: o.widgets.filter((w) => Object.hasOwn(WIDGET, w) && !HOME_WIDGETS.has(w)),
			crimes: o.crimes.filter((k) => Object.hasOwn(CRIMES, k) && !!CRIMES[k].abroad === !ng),
			npcs: [],
			services: o.services.filter((u) => Object.hasOwn(LOT_SERVICES, u)),
			sectors: [...o.jobs]
		};
	}
	const pl = PLACES[p.city]?.find((x) => x.id === place) ?? null;
	return {
		lot: null,
		jobs: pl && ng ? Object.entries(NG_JOBS).filter(([, j]) => j.place === place && j.city === p.city).map(([k]) => k) : [],
		shifts: pl && !ng ? Object.entries(ABROAD_JOBS[p.city] ?? {}).filter(([, j]) => j.place === place).map(([k]) => k) : [],
		eat: Object.entries(ABROAD_FOOD[p.city] ?? {}).filter(([, f]) => f.places.includes(place)).map(([k]) => k),
		leisure: Object.entries(ABROAD_LEISURE[p.city] ?? {}).filter(([, l]) => l.places.includes(place)).map(([k]) => k),
		buy: Object.entries(ITEMS).filter(([, it]) => it.shop.includes(place) && itemOk(it)).map(([k]) => k),
		clothes: Object.entries(WARDROBE).filter(([, it]) => (it.shops ?? []).includes(place) && (!it.body || it.body === body)).map(([k]) => k),
		wares: own(interiorOf(p.city, place)?.at, 'furniture') ? place : null,
		widgets: [...(pl?.widgets ?? [])],
		crimes: Object.entries(CRIMES).filter(([, c]) => c.places.includes(place) && !!c.abroad === !ng).map(([k]) => k),
		npcs: Object.entries(NPCS[p.city] ?? {}).filter(([, n]) => n.haunts.includes(place)).map(([k]) => k),
		services: [],
		sectors: []
	};
}
/** the job board's words for a sector (§3.5) */
export const SECTOR_NAME: Record<Sector, string> = { street: 'street', food: 'food & hospitality', beauty: 'beauty & media', security: 'security', finance: 'finance & law', tech: 'tech', health: 'health & care', education: 'education', energy: 'energy & logistics' };
/** the verb on a lot service's button */
const SERVICE_VERB: Record<LotServiceKey, string> = { meds: 'Buy', gp: 'See the GP', groom: 'Get a cut', wash: 'Wash' };
const FX_EMOJI: Record<string, string> = { energy: '⚡', vibes: '✨', hygiene: '🧼', belle: '🍲' };

/**
 * The spots inside a place for this player now (§2.3): one per kind (work grouped by where it
 * happens, one per leisure key, NPC and widget), each with its options. Pure; the stage adds the
 * people spots (real players) itself.
 * `room` (WORK-SPEC §2.12): inside the workroom behind this yard door, only its work spot, at the room's work slot (the
 * stage adds "‹ Outside" itself). Named NPCs are around by the city's local hour (WORK-SPEC §2.4); leisure opening
 * hours stay on Lagos time, as the engine checks them.
 */
export function venueSpots(p: PlayerState, place: string, now: number, room?: string | null): Spot[] {
	const def = interiorOf(p.city, place);
	if (!def) return [];
	if (room) {
		const wr = def.workrooms && Object.hasOwn(def.workrooms, room) ? def.workrooms[room] : null;
		if (!wr) return [];
		return venueSpots(p, place, now)
			.filter((s) => s.kind === 'work' && s.door === room)
			.map((s) => {
				const { door: _door, ...rest } = s;
				void _door;
				return { ...rest, slot: wr.work.slot, clip: wr.work.clip };
			});
	}
	const slots = slotsOf(def.template, def.variant);
	const ng = p.phase === 'ng';
	const cur = p.currency;
	const hour = lagosHourOf(now);
	const npcHour = localHour(p.city, now);
	const detained = p.detainedUntil !== null && p.detainedUntil !== undefined && now < p.detainedUntil;
	const done = p.phase === 'done';
	const off = offerAt(p, place);
	const lot = off.lot;
	const out: Spot[] = [];
	const ruled = (key: string, want: readonly SlotName[], clip: SimClip): { slot: SlotName; clip: SimClip; door?: string; label?: string } => {
		const r = def.at?.[key];
		if (r && (slots[r.slot] ?? 0) > 0) return { slot: r.slot, clip: r.clip ?? clip, ...(r.door ? { door: r.door } : {}), ...(r.label ? { label: r.label } : {}) };
		return { slot: slotIn(slots, want), clip };
	};
	const push = (s: Spot) => out.push(s);
	/** the place sheet's isBig: a spend over a quarter of your cash asks for a second tap */
	const big = (price: number) => price > 0 && price > p.cash * 0.25;

	// work
	if (ng) {
		const mineKey = p.job ?? '';
		const mine = own(NG_JOBS, mineKey);
		if (mine && mine.city === p.city && mine.place === place && allowedHere(p, { type: 'work' } as Action, place)) {
			const clip = JOB_CLIP[mineKey] ?? 'talk';
			const r = ruled(`work:${mineKey}`, CLIP_SLOTS[clip] ?? ['center'], clip);
			const lvl = mine.levels[Math.max(0, Math.min(mine.levels.length - 1, (p.jobLevel ?? 1) - 1))];
			push({
				id: `work:${mineKey}`, kind: 'work', label: 'Clock in', emoji: '💼', clip: r.clip, slot: r.slot, ...(r.door ? { door: r.door } : {}),
				options: [{ label: `${mine.emoji} ${mine.name}${lvl && lvl.title !== mine.name ? ` · ${lvl.title}` : ''}`, sub: `${fmtMoney(lvl?.pay ?? 0, 'NGN')} a shift · −${mine.energy}⚡`, act: act('work'), cta: 'Clock in', ...(p.shift ? { disabled: 'On shift' } : detained ? { disabled: 'In a cell' } : {}) }]
			});
		} else {
			const here = off.jobs.map((k) => [k, NG_JOBS[k]] as const);
			if (here.length) {
				const [k0] = here[0];
				const clip = JOB_CLIP[k0] ?? 'talk';
				const r = ruled(`work:${k0}`, CLIP_SLOTS[clip] ?? ['center'], clip);
				// taking a job here quits the one you have (and its road to promotion): say what you lose, ask first
				const need = mine ? promoteAfter(p.job, p.jobLevel ?? 1) : Infinity;
				// the same words as JobBoard, the phone and the /play sheet (U's quitLine, WORK-SPEC §5.3): shifts lost, and the
				// "⭐ shift sooner" a banked credit gives; never a star count
				const credit = mine && Number.isFinite(need) ? creditFor(p.jobStars ?? 0, need, !!mine.exportable) : 0;
				const lose = [...((p.jobShifts ?? 0) > 0 ? [`${p.jobShifts}/${need} shifts to promotion`] : []), ...(credit > 0 ? [`your ⭐ ${credit} shift${credit === 1 ? '' : 's'} sooner`] : [])];
				const quits = mine ? (!Number.isFinite(need) ? `Quit ${mine.name}? You leave level ${p.jobLevel ?? 1}, the top.` : lose.length ? `Quit ${mine.name}? You lose ${lose.join(' and ')}.` : `Quit ${mine.name}?`) : null;
				push({
					id: 'work:jobs', kind: 'work', label: 'Jobs', emoji: '💼', clip: r.clip, slot: r.slot, ...(r.door ? { door: r.door } : {}),
					options: here.map(([k, j]) => ({
						label: `${j.emoji} ${j.name}`,
						sub: `${j.levels[0].title} · ${fmtMoney(j.levels[0].pay, 'NGN')} a shift · −${j.energy}⚡${mine ? ` · you quit ${mine.name}` : ''}`,
						act: act('takeJob', { key: k }),
						cta: mine ? 'Switch job' : 'Take job',
						...(quits ? { confirm: quits } : {}),
						...(detained ? { disabled: 'In a cell' } : {})
					}))
				});
			}
		}
	} else {
		const here = off.shifts.map((k) => [k, ABROAD_JOBS[p.city][k]] as const);
		// one spot per place the work happens (the security desk at the door, the desks)
		const groups = new Map<string, { slot: SlotName; clip: SimClip; door?: string; jobs: [string, (typeof here)[number][1]][] }>();
		for (const [k, j] of here) {
			if (!allowedHere(p, { type: 'work', job: k } as Action, place)) continue;
			const clip = JOB_CLIP[k] ?? 'talk';
			const r = ruled(`work:${k}`, CLIP_SLOTS[clip] ?? ['center'], clip);
			const gk = `${r.slot}|${r.clip}|${r.door ?? ''}`;
			const g = groups.get(gk) ?? { slot: r.slot, clip: r.clip, ...(r.door ? { door: r.door } : {}), jobs: [] };
			g.jobs.push([k, j]);
			groups.set(gk, g);
		}
		for (const g of groups.values()) {
			// one work spot: "Clock in"; several (a downtown street: the rideshare lot, the condo lobby, the bank tower): each says whose
			const label = g.jobs.length > 1 ? 'Shifts' : groups.size > 1 ? g.jobs[0][1].name : 'Clock in';
			push({
				id: `work:${g.jobs.map(([k]) => k).join('+')}`, kind: 'work', label, emoji: '💼', clip: g.clip, slot: g.slot, ...(g.door ? { door: g.door } : {}),
				options: g.jobs.map(([k, j]) => ({
					label: j.name,
					sub: `${fmtMoney(j.pay, cur)}${j.payVar ? `–${fmtMoney(j.pay + j.payVar, cur)}` : ''} a shift · −${j.energy}⚡`,
					act: act('work', { job: k }),
					cta: 'Clock in',
					...(p.shift ? { disabled: 'On shift' } : detained ? { disabled: 'In a cell' } : {})
				}))
			});
		}
	}

	// eat
	const foods = off.eat.filter((k) => !NOT_IN_VENUE.has(k) && allowedHere(p, { type: 'eat', key: k } as Action, place)).map((k) => [k, ABROAD_FOOD[p.city][k]] as const);
	if (foods.length) {
		const yard = def.template === 'yard';
		const r = ruled('eat', yard ? ['kiosk', 'table'] : ['table', 'kiosk'], 'sitEat');
		push({
			id: 'eat', kind: 'eat', label: 'Chop', emoji: '🍲', clip: r.clip, slot: r.slot, ...(r.door ? { door: r.door } : {}),
			options: foods.map(([k, f]) => ({
				label: f.name,
				sub: `${fmtMoney(f.price, cur)} · ${sgn(f.belle)}🍲${f.vibes ? ` ${sgn(f.vibes)}✨` : ''}${f.energy ? ` ${sgn(f.energy)}⚡` : ''}`,
				act: act('eat', { key: k }),
				cta: priced('Chop', f.price, cur),
				...(big(f.price) ? { confirm: `Spend ${fmtMoney(f.price, cur)} of your ${fmtMoney(p.cash, cur)}?` } : {}),
				...(done ? { disabled: 'Run finished' } : p.cash < f.price ? { disabled: `Need ${fmtMoney(f.price, cur)}` } : {})
			}))
		});
	}

	// leisure: one spot per key
	const mosque = barefootIn(def);
	// Jumu'ah (round 4): the engine's own key when builder Z has added it; until then the worship spot is relabelled in the window
	const engineJumuah = Object.hasOwn(ABROAD_LEISURE[p.city] ?? {}, 'jumuah');
	for (const k of off.leisure) {
		const l = ABROAD_LEISURE[p.city][k];
		if (NOT_IN_VENUE.has(k)) continue;
		if (!allowedHere(p, { type: 'leisure', key: k } as Action, place)) continue;
		const lc = LEISURE_CLIP[k] ?? { clip: 'idle' as SimClip, slots: ['center'] as SlotName[], emoji: '🎉' };
		const r = ruled(`leisure:${k}`, lc.slots, lc.clip);
		const left = l.cooldownMs ? Math.max(0, (p.cooldowns[k] ?? 0) - now) : 0;
		// a weekly window (Jumu'ah): Z's LeisureDef.window when present, else the Jumu'ah window for the jumuah key; abroad
		// it is on the city's own clock (hm M)
		const win = (l as { window?: WeekWindow }).window ?? (k === 'jumuah' ? JUMUAH : undefined);
		const closed = !openAt(l.hours, hour) || (!!win && !inWeekWindow(win, now));
		// at a mosque the daily worship is the personal prayer; inside the Friday window (and only then) it is Jumu'ah
		// (a church lot reads as the venue churches do: "Sunday service", city-alive §6.3)
		const name = mosque && k === 'worship' ? (!engineJumuah && inJumuah(now) ? JUMUAH_LABEL : 'Pray') : lot && k === 'worship' && def.variant === 'church' ? 'Sunday service' : (l.nameAt?.[place] ?? l.name);
		const why = closed ? (win ? windowText(win, now) : `Opens ${String(l.hours?.[0] ?? 0).padStart(2, '0')}:00`) : left > 0 ? againIn(left) : detained ? 'In a cell' : done ? 'Run finished' : l.price && p.cash < l.price ? `Need ${fmtMoney(l.price, cur)}` : undefined;
		push({
			id: `leisure:${k}`, kind: 'leisure', label: name, emoji: name === JUMUAH_LABEL ? '🕌' : lc.emoji, clip: r.clip, slot: r.slot, ...(r.door ? { door: r.door } : {}),
			options: [{
				label: name,
				sub: `${(l as { adult?: boolean }).adult ? '18+ · ' : ''}${l.price ? fmtMoney(l.price, cur) : 'free'} · ${sgn(l.vibes)}✨${l.energy ? ` ${sgn(l.energy)}⚡` : ''}${l.pressure ? ` ${sgn(l.pressure)}📞` : ''}${l.belle ? ` ${sgn(l.belle)}🍲` : ''}`,
				act: act('leisure', { key: k }),
				cta: priced(k === 'haggle' ? 'Haggle' : k === 'boat' || k === 'ferry' ? 'Cruise' : (LEISURE_VERB[r.clip] ?? 'Go'), l.price ?? 0, cur),
				...(big(l.price ?? 0) ? { confirm: `Spend ${fmtMoney(l.price ?? 0, cur)} of your ${fmtMoney(p.cash, cur)}?` } : {}),
				...(why ? { disabled: why } : {})
			}],
			...(why ? { disabled: why } : {})
		});
	}

	// shop items
	const items = off.buy.filter((k) => allowedHere(p, { type: 'buy', key: k } as Action, place)).map((k) => [k, ITEMS[k]] as const);
	if (items.length) {
		const shop = def.template === 'shop';
		const r = ruled('buy', shop ? ['shelf', 'counter'] : ['counter', 'shelf', 'bar', 'kiosk'], shop ? 'browse' : 'talk');
		push({
			id: 'buy', kind: 'buy', label: 'Shop', emoji: '🛍️', clip: r.clip, slot: r.slot, ...(r.door ? { door: r.door } : {}),
			options: items.map(([k, it]) => {
				const owned = k === 'pass' ? (p.cooldowns.passUntil ?? 0) > now : p.items.includes(k);
				const why = owned ? (k === 'pass' ? 'Active' : 'Owned') : p.cash < it.price ? `Need ${fmtMoney(it.price, cur)}` : undefined;
				return { label: it.name, sub: `${fmtMoney(it.price, cur)} · ${it.blurb}`, act: act('buy', { key: k }), cta: priced('Buy', it.price, cur), ...(!why && big(it.price) ? { confirm: `Spend ${fmtMoney(it.price, cur)} of your ${fmtMoney(p.cash, cur)}?` } : {}), ...(why ? { disabled: why } : {}) };
			})
		});
	}

	// boutique: try-on lives in the list
	const clothes = off.clothes.map((k) => [k, WARDROBE[k]] as const);
	if (clothes.length) {
		const r = ruled('clothes', ['rack', 'kiosk', 'counter'], 'browse');
		push({ id: 'clothes', kind: 'clothes', label: 'Boutique', emoji: '👗', clip: r.clip, slot: r.slot, ...(r.door ? { door: r.door } : {}), options: [{ label: `See the rack (${clothes.length})`, sub: `From ${fmtMoney(fromNaira(Math.min(...clothes.map(([, it]) => it.price)), cur, now), cur)} · try it on first`, panel: 'widget-boutique', cta: 'See the rack', oneTap: true }] });
	}

	// furniture sold here: only where the table names a furniture shop (markets, malls, the furniture market),
	// never a worship hall, a club, a bank or a school; it opens this shop's own catalogue in the venue
	// (ShopCatalog.svelte), and a piece bought there goes to your home storage
	const wares = off.wares ? shopItems(p, place) : [];
	if (wares.length) {
		const r = ruled('furniture', ['shelf', 'bar', 'chair', 'table'], 'browse');
		push({
			id: 'furniture', kind: 'widget', label: r.label ?? 'Furniture', emoji: '🛋️', clip: r.clip, slot: r.slot, ...(r.door ? { door: r.door } : {}),
			options: [{ label: `${wares.length} piece${wares.length === 1 ? '' : 's'} for your room`, sub: `From ${fmtMoney(wares[0].price, cur)} · delivered home`, panel: SHOP_PANEL, cta: 'Browse the shop', oneTap: true }]
		});
	}

	// crimes
	const crimes = off.crimes.filter((k) => allowedHere(p, { type: 'steal', key: k } as Action, place)).map((k) => [k, CRIMES[k]] as const);
	if (crimes.length) {
		const r = ruled('steal', ['corner'], 'browse');
		push({
			id: 'steal', kind: 'steal', label: 'Shady', emoji: '🕶️', clip: r.clip, slot: r.slot,
			options: crimes.map(([k, c]) => {
				const risk = Math.round(Math.max(0.05, c.caught - Math.min(0.15, CRIME.hustleLuckPerLevel * Math.min(SKILL_MAX_LEVEL, Math.floor((p.skills?.hustle ?? 0) / SKILL_POINTS_PER_LEVEL)))) * 100);
				return { label: `${c.emoji} ${c.name}`, sub: `${risk}\u00a0% chance you get caught · −${c.energy}⚡`, act: act('steal', { key: k }), cta: 'Try it', confirm: 'Your mother is watching. Sure?', ...(detained ? { disabled: 'In a cell' } : done ? { disabled: 'Run finished' } : {}) };
			})
		});
	}

	// named NPCs here now
	for (const k of off.npcs) {
		const n = NPCS[p.city][k];
		if (!npcAround(n, npcHour)) continue;
		if (!allowedHere(p, { type: 'gist', npc: k } as Action, place)) continue;
		const r = ruled(`gist:${k}`, ['npc'], 'talk');
		const gisted = (p.cooldowns[`npc:${k}`] ?? 0) === lagosDay(now);
		// the imam is leading the prayer (round 4): no gist until it ends
		const leading = mosque && r.slot === 'stage' && leadingPrayer(hallMode(def, p.city, place, now)) ? 'Leading the prayer' : null;
		const off = leading ?? (gisted ? 'Gisted today' : null);
		push({
			id: `gist:${k}`, kind: 'gist', label: n.name, emoji: '🗣️', clip: r.clip, slot: r.slot, npc: k,
			options: [{ label: `Gist with ${n.name}`, sub: `free · ${n.vibes >= 0 ? '+' : ''}${n.vibes}✨ · ${n.job}`, act: act('gist', { npc: k }), cta: 'Gist', oneTap: true, ...(off ? { disabled: off } : detained ? { disabled: 'In a cell' } : done ? { disabled: 'Run finished' } : {}) }],
			...(off ? { disabled: off } : {})
		});
	}

	// widgets
	for (const w of off.widgets) {
		if (HOME_WIDGETS.has(w)) continue;
		if ((w === 'campus' || w === 'travel') && !ng) continue;
		const wd = WIDGET[w];
		const r = ruled(`widget:${w}`, wd.slots, wd.clip);
		const base = { id: `widget:${w}`, kind: 'widget' as SpotKind, label: r.label ?? wd.title, emoji: wd.emoji, clip: r.clip, slot: r.slot, ...(r.door ? { door: r.door } : {}) };
		let options: SpotOption[];
		switch (w) {
			case 'campus': {
				if (!allowedHere(p, { type: 'lecture' } as Action, place)) continue;
				const u = p.uni;
				if (!u) options = Object.entries(CAMPUS.depts).map(([k, d]) => ({ label: `${d.emoji} ${d.name}`, sub: `${fmtMoney(CAMPUS.acceptanceFee, 'NGN')} acceptance fee`, act: act('enrol', { dept: k }), cta: priced('Enrol', CAMPUS.acceptanceFee, 'NGN') }));
				else if (u.done) options = [{ label: 'Graduated', sub: CAMPUS.depts[u.dept]?.name ?? '', disabled: 'Done' }];
				else {
					const wait = Math.max(0, (p.cooldowns.lecture ?? 0) - now);
					options = [
						{ label: 'Attend lecture', sub: `Semester ${u.semester} · ${u.lectures}/${CAMPUS.lecturesPerSemester} · −${CAMPUS.lectureEnergy}⚡`, act: act('lecture'), cta: 'Attend', ...(u.lectures >= CAMPUS.lecturesPerSemester ? { disabled: 'Semester done: sit the exam' } : wait > 0 ? { disabled: `Next lecture in ${waitText(wait)}` } : {}) },
						{ label: 'Sit exam', sub: fmtMoney(CAMPUS.examFee, 'NGN'), act: act('exam'), cta: priced('Sit exam', CAMPUS.examFee, 'NGN'), ...(u.lectures < CAMPUS.lecturesPerSemester ? { disabled: `${CAMPUS.lecturesPerSemester - u.lectures} lectures first` } : {}) }
					];
				}
				break;
			}
			case 'study':
				if (!allowedHere(p, { type: 'study' } as Action, place)) continue;
				options = [
					{ label: 'Study', sub: `${fmtMoney(STUDY.price, 'NGN')} · −${STUDY.energy}⚡`, act: act('study'), cta: priced('Study', STUDY.price, 'NGN'), ...(p.cash < STUDY.price ? { disabled: `Need ${fmtMoney(STUDY.price, 'NGN')}` } : {}) },
					{ label: 'Sit IELTS', sub: fmtMoney(TEST.price, 'NGN'), act: act('sitTest'), cta: priced('Sit IELTS', TEST.price, 'NGN'), confirm: `Pay ${fmtMoney(TEST.price, 'NGN')} for the test?`, ...(p.englishProgress < TEST.minProgress ? { disabled: `Readiness ${TEST.minProgress} % first` } : {}) }
				];
				break;
			case 'status': {
				const o: SpotOption[] = [];
				if ((p.status === 'graduate' || p.status === 'worker') && allowedHere(p, { type: 'applyPr' } as Action, place)) o.push({ label: 'Apply for PR', sub: `${fmtMoney(ABROAD.prFee[cur] ?? 0, cur)} from savings`, act: act('applyPr'), cta: priced('Apply', ABROAD.prFee[cur] ?? 0, cur), confirm: `Pay ${fmtMoney(ABROAD.prFee[cur] ?? 0, cur)} from savings for PR?` });
				if (p.status === 'pr' && allowedHere(p, { type: 'applyCitizenship' } as Action, place)) o.push({ label: 'Apply for citizenship', sub: `${fmtMoney(ABROAD.citizenFee[cur] ?? 0, cur)} once you pass the test`, act: act('applyCitizenship'), cta: 'Apply', confirm: `Apply? The fee is ${fmtMoney(ABROAD.citizenFee[cur] ?? 0, cur)}.` });
				o.push({ label: 'Your status', sub: 'December trips and coming back for good', panel: 'widget-status', cta: 'Open', oneTap: true });
				options = o;
				break;
			}
			case 'police': {
				// the front desk (police.ts): the same five options the place list shows. The case line opens the list's police card.
				options = policeOptions(p, now).map((o): SpotOption => (o.key === 'case'
					? { label: o.label, sub: o.sub, panel: 'widget-police', cta: o.cta, oneTap: true }
					: { label: o.label, sub: o.sub, ...(o.act ? { act: o.act } : {}), cta: o.cta, ...(o.confirm ? { confirm: o.confirm } : {}), ...(o.disabled ? { disabled: o.disabled } : {}) }));
				break;
			}
			case 'japa':
				options = [{ label: 'The Japa desk', sub: 'Passport, plan, visa, ticket: on its own page', panel: '/play/japa', cta: 'Open the desk ›' }];
				break;
			default:
				options = [{ label: wd.title, sub: 'In the list below', panel: `widget-${w}`, cta: 'Open', oneTap: true }];
		}
		push({ ...base, options });
	}

	if (lot) {
		// a lot (city-alive §3.6, §3.5, §6.3): its services, its job board, its keeper; no hunt (the bag stays at the venues)
		const open = lotOpen(lot, now);
		for (const use of off.services) {
			// a salon does your hair, a barber cuts it: the same service, its own name (gate)
			const sv = { ...LOT_SERVICES[use], ...serviceName(use, lot.cat) };
			const price = sv.price[cur];
			// no lot sells a service to a currency its table does not list
			if (price === undefined) continue;
			const fx = !ng && sv.fxAbroad ? sv.fxAbroad : sv.fx;
			const fxText = Object.entries(fx).filter(([, v]) => v).map(([k, v]) => `${sgn(v!)}${FX_EMOJI[k] ?? ''}`).join(' ');
			const r = ruled(`service:${use}`, [sv.slot], sv.clip);
			const left = Math.max(0, (p.cooldowns[sv.cooldownKey] ?? 0) - now);
			const why = left > 0 ? againIn(left) : detained ? 'In a cell' : done ? 'Run finished' : p.cash < price ? `Need ${fmtMoney(price, cur)}` : undefined;
			push({
				id: `service:${use}`, kind: 'widget', label: sv.name, emoji: sv.emoji, clip: r.clip, slot: r.slot,
				options: [{ label: sv.name, sub: `${fmtMoney(price, cur)} · ${fxText}`, act: act('lotUse', { lot: lot.id, use }), cta: priced(use === 'groom' && lot.cat === 'salon' ? 'Get it done' : SERVICE_VERB[use], price, cur), ...(!why && big(price) ? { confirm: `Spend ${fmtMoney(price, cur)} of your ${fmtMoney(p.cash, cur)}?` } : {}), ...(why ? { disabled: why } : {}) }],
				...(why ? { disabled: why } : {})
			});
		}
		// the job board: open even when the lot is shut (a notice board); its rows are the page's list
		if (off.sectors.length) {
			const rows = jobsFor(p.city, off.sectors, p.phase);
			const r = ruled('widget:jobs', ['board'], 'browse');
			const what = off.sectors.map((s) => SECTOR_NAME[s]).join(', ');
			push({
				id: 'widget:jobs', kind: 'widget', label: 'Job board', emoji: '📋', clip: r.clip, slot: r.slot,
				options: [{ label: rows.length ? `${rows.length} job${rows.length === 1 ? '' : 's'} · ${what}` : `Nothing posted yet · ${what}`, sub: 'Nearest workplace first, in the list below', panel: 'widget-jobs', cta: 'Read the board', oneTap: true }]
			});
		}
		// the keeper behind the counter (the imam at the mihrab, the pastor on the stage): their line of the day, free
		const k = open ? lotKeeper(lot, now) : null;
		if (k) {
			const imam = def.variant === 'mosque';
			const leading = imam && leadingPrayer(hallMode(def, p.city, place, now)) ? 'Leading the prayer' : undefined;
			push({
				id: 'keeper', kind: 'gist', label: k.tag, emoji: '🗣️', clip: 'talk', slot: 'npc', npc: imam ? 'role:imam' : 'role:keeper',
				options: [{ label: `“${k.line}”`, sub: `${k.role} · free`, cta: 'Say hello', ...(leading ? { disabled: leading } : {}) }],
				...(leading ? { disabled: leading } : {})
			});
		}
		// shut: every spot grey with when it opens, the job board aside
		if (!open) {
			const shut = lotOpensText(lot, now) || 'Closed';
			for (const s of out) {
				if (s.id === 'widget:jobs') continue;
				s.disabled = shut;
				s.options = s.options.map((o) => ({ ...o, disabled: shut }));
			}
		}
	} else {
		// hunt: every venue
		const looksLeft = HUNT.looksPerDay - (p.cooldowns.huntLookDay === lagosDay(now) ? (p.cooldowns.huntLooks ?? 0) : 0);
		const found = p.huntDay === lagosDay(now);
		const hr = ruled('hunt', ['center'], 'browse');
		push({
			id: 'hunt', kind: 'hunt', label: 'Look around', emoji: '🔍', clip: hr.clip, slot: hr.slot,
			options: [{ label: found ? 'Found today' : `Look around · ${Math.max(0, looksLeft)} left`, sub: `free · −${HUNT.energy}⚡`, act: act('hunt', { place }), cta: 'Look', oneTap: true, ...(found ? { disabled: 'Found today' } : looksLeft <= 0 ? { disabled: 'No looks left' } : detained ? { disabled: 'In a cell' } : {}) }],
			...(found ? { disabled: 'Found today' } : looksLeft <= 0 ? { disabled: 'No looks left' } : {})
		});
	}
	// a spot with nothing you can do now says why on its chip and its ring goes grey ("Back in 23 h", "Need ₦1,500")
	for (const s of out) if (!s.disabled && s.options.length && s.options.every((o) => o.disabled)) s.disabled = s.options[0].disabled;
	return out;
}

/** the spots for real players here (people prop): they stand at the free npc slots and open the profile sheet */
export function peopleSpots(people: readonly { handle: string }[]): Spot[] {
	return people.slice(0, 2).map((x) => ({ id: `people:${x.handle}`, kind: 'people', label: `@${x.handle}`, emoji: '👤', clip: 'idle', slot: 'npc', handle: x.handle, options: [] }));
}

// ---------------------------------------------------------------- people (§2.5)

export interface VenueNpc {
	/** NPCS key for named NPCs; 'extra:<n>' for extras */
	key: string;
	named: boolean;
	name?: string;
	emoji?: string;
	slot: SlotName;
	clip: SimClip;
	look: Look;
}

/** a small seeded random (mulberry32) */
function seeded(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
/**
 * How the people who lead worship dress (round 4), whatever their random look would be: the imam in a long white
 * kaftan and fila, the pastors in suits, the prophet in a white garment, the church mother in buba, iro and gele.
 */
const ROLE_LOOK: Record<string, Partial<Look>> = {
	imam: { body: 'm', top: 'senator', topColor: '#f3efe4', fabric: 'plain', bottom: 'trousers', bottomColor: '#f3efe4', shoes: 'slides', hat: 'fila', beard: 'full', hair: 'lowcut', hairColor: '#6b7280', glasses: 'noGlasses', jewelry: 'noJewelry' },
	pastor: { body: 'm', top: 'blazer', topColor: '#1d2433', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', hat: 'none', glasses: 'noGlasses', jewelry: 'noJewelry' },
	pastorD: { body: 'm', top: 'blazer', topColor: '#1e3a8a', bottom: 'trousers', bottomColor: '#111827', shoes: 'loafers', hat: 'none', jewelry: 'noJewelry' },
	prophetEzekiel: { body: 'm', top: 'senator', topColor: '#ffffff', fabric: 'plain', bottom: 'trousers', bottomColor: '#ffffff', shoes: 'slides', hat: 'none', glasses: 'noGlasses', jewelry: 'noJewelry' },
	auntyF: { body: 'f', top: 'buba', topColor: '#7c3aed', fabric: 'ankara', bottom: 'iro', bottomColor: '#7c3aed', hair: 'gele', hat: 'none', shoes: 'slides', jewelry: 'beads' }
};
/** a named NPC always looks the same (the worship leaders dressed for it) */
export const npcLook = (city: City, key: string) => {
	const l = randomLook(seeded(hash32(`npc:${city}:${key}`)));
	return Object.hasOwn(ROLE_LOOK, key) ? normalizeLook({ ...l, ...ROLE_LOOK[key] }) : l;
};
/** the imam of a mosque with no named imam (Lagos): the same look every visit */
export const imamLook = (city: City, place: string) => normalizeLook({ ...randomLook(seeded(hash32(`imam:${city}:${place}`))), ...ROLE_LOOK.imam, skin: 4 });

/** the ambient clip of a slot (what an extra standing there does) */
export function ambientClip(slot: SlotName, template: VenueTemplate): SimClip {
	switch (slot) {
		case 'table': return 'sitEat';
		// office and classroom extras sit and type at the desks, on and off shift (WORK-SPEC §2.17); they stood beside them
		case 'desk': return 'sitType';
		case 'floor': return 'dance';
		// the congregation on the mats prays rak'ahs one after another (salah starts and ends standing, so it loops clean)
		case 'mat': return 'salah';
		case 'pew': return 'pray';
		case 'shelf': return 'browse';
		// weight benches lift; a waiting bench or a park bench sits
		case 'bench': return template === 'gym' ? 'lift' : 'sit';
		case 'screen':
		case 'chair': return 'sit';
		case 'serve':
		case 'bar':
		case 'counter': return 'talk';
		case 'stand': return 'cheer';
		default: return 'idle';
	}
}
/** how busy a place is at this local hour (§2.5; the city's own clock since WORK-SPEC §2.4) */
export function busyAt(def: InteriorDef, hour: number): number {
	const t = def.template, v = def.variant;
	if (t === 'club' || t === 'lounge') return hour >= 21 || hour < 3 ? 5 : 2;
	if (v === 'market' || v === 'mall' || v === 'street' || t === 'terminal') return hour >= 8 && hour < 20 ? 4 : 1;
	return 2;
}
/** where a lot's keeper stands: behind the counter where there is one, at reception, at the front of the class */
const KEEPER_SLOT: Record<VenueTemplate, SlotName> = { shop: 'serve', restaurant: 'serve', counter: 'serve', lounge: 'counter', gym: 'counter', office: 'counter', classroom: 'stage', worship: 'stage', club: 'serve', terminal: 'counter', yard: 'kiosk' };
const keeperSlot = (def: InteriorDef): SlotName => ((slotsOf(def.template, def.variant)[KEEPER_SLOT[def.template]] ?? 0) > 0 ? KEEPER_SLOT[def.template] : 'npc');
/** where extras go in each template, in order of preference */
const EXTRA_SLOTS: Record<VenueTemplate, SlotName[]> = {
	office: ['desk', 'npc'], classroom: ['desk', 'npc'], counter: ['bench', 'npc'], shop: ['shelf', 'npc'], restaurant: ['table', 'npc'], club: ['floor', 'npc'],
	worship: ['pew', 'mat', 'npc'], gym: ['bench', 'stand', 'npc'], terminal: ['bench', 'npc'], lounge: ['table', 'chair', 'npc'], yard: ['bench', 'npc']
};

/**
 * The people in a place now (§2.5): up to 3 named NPCs who haunt it and are around at the city's
 * local hour (WORK-SPEC §2.4: it was the Lagos hour in every city), plus extras seeded by place and
 * hour (stable within the hour). `players` is how many real players the stage shows, so the total
 * stays within five others.
 * `room` (WORK-SPEC §2.12): inside a workroom nobody from the yard comes along; the room has its own extras (office
 * workers typing at the desks, pickers at the racks) and the routine brings the rest of the cast.
 */
export function venueNpcs(p: Pick<PlayerState, 'city'>, place: string, now: number, players = 0, room?: string | null): VenueNpc[] {
	const yard = interiorOf(p.city, place);
	if (!yard) return [];
	const wr = room && yard.workrooms && Object.hasOwn(yard.workrooms, room) ? yard.workrooms[room] : null;
	if (room && !wr) return [];
	const def: InteriorDef = wr ? { template: wr.template, variant: wr.variant, sign: wr.sign } : yard;
	const hour = localHour(p.city, now);
	const slots = slotsOf(def.template, def.variant);
	const out: VenueNpc[] = [];
	const named = wr ? [] : (Object.entries(NPCS[p.city] ?? {}) as [string, NpcDef][]).filter(([, n]) => n.haunts.includes(place) && npcAround(n, hour)).slice(0, 3);
	for (const [k, n] of named) {
		const r = def.at?.[`gist:${k}`];
		const slot = r && (slots[r.slot] ?? 0) > 0 ? r.slot : 'npc';
		out.push({ key: k, named: true, name: n.name, emoji: n.emoji, slot, clip: r?.clip ?? 'talk', look: npcLook(p.city, k) });
	}
	// a lot (city-alive §6.3): its keeper, behind the counter (the imam at the mihrab, the pastor on the stage), with a
	// name tag; a shut lot has nobody in it but you
	const lot = lotAt(p.city, place);
	if (lot) {
		const open = lotOpen(lot, now);
		const k = open ? lotKeeper(lot, now) : null;
		if (k) {
			const base = k.look ?? randomLook(seeded(hash32(`keeper:${lot.id}`)));
			if (def.variant === 'mosque') out.push({ key: 'role:imam', named: false, name: k.tag, slot: 'stage', clip: 'salahSit', look: normalizeLook({ ...base, ...ROLE_LOOK.imam }) });
			else if (def.template === 'worship') out.push({ key: 'role:keeper', named: false, name: k.tag, slot: 'stage', clip: 'talk', look: normalizeLook({ ...base, ...ROLE_LOOK.pastor }) });
			else out.push({ key: 'role:keeper', named: false, name: k.tag, slot: keeperSlot(def), clip: 'talk', look: normalizeLook(base) });
		}
		if (!open) return out;
	}
	// a prayer hall or a church (round 4): its congregation is the stage's instanced crowd (venue3d buildCrowd), not
	// extras; a mosque with no named imam has one, at his place at the mihrab
	if (def.template === 'worship') {
		if (def.variant === 'mosque' && !lot && !out.some((n) => n.slot === 'stage')) out.push({ key: 'role:imam', named: false, name: 'Imam', slot: 'stage', clip: 'salahSit', look: imamLook(p.city, place) });
		return out.slice(0, 5);
	}
	const others = Math.min(5, out.length + players);
	const busy = busyAt(def, hour);
	const extras = Math.max(0, Math.min(busy - out.length - players, 5 - others));
	const rnd = seeded(hash32(wr ? `${place}:${room}:${hour}` : `${place}:${hour}`));
	const prefs = EXTRA_SLOTS[def.template].filter((s) => (slots[s] ?? 0) > 0);
	for (let i = 0; i < extras; i++) {
		const slot = prefs[Math.floor(rnd() * prefs.length) % Math.max(1, prefs.length)] ?? 'npc';
		out.push({ key: `extra:${i}`, named: false, slot, clip: ambientClip(slot, def.template), look: randomLook(rnd) });
	}
	return out;
}

/** every place id that has an interior, by city (home has none) */
export const venueIds = (city: City) => Object.keys(INTERIORS[city]);
/**
 * For the shift card: what a running shift pays and when (§2.9). WORK-SPEC §1.3: the job is looked up by the phase and
 * the city the shift runs in (Nigeria: NG_JOBS; abroad: ABROAD_JOBS of this city), never "the first city with the key"
 * (a Houston grocery shift read "Tesco shift", an abroad nurse read "Student nurse"); `lands` is the end time on the
 * city's own clock (it was Lagos time in every city).
 */
export function shiftCard(p: Pick<PlayerState, 'shift' | 'currency' | 'job' | 'jobLevel' | 'phase' | 'city'>, now: number) {
	const s = p.shift;
	if (!s) return null;
	const cur = s.cur ?? p.currency;
	const ngPhase = p.phase === 'ng' || (p.phase !== 'abroad' && isNgCity(p.city));
	const ng = ngPhase ? own(NG_JOBS, s.job) : undefined;
	const ab = ng ? undefined : (own(ABROAD_JOBS, p.city) ? own(ABROAD_JOBS[p.city], s.job) : undefined);
	const lvl = Math.max(1, Math.min(5, p.jobLevel ?? 1));
	const title = ng ? (ng.levels[Math.min(ng.levels.length, lvl) - 1]?.title ?? ng.name) : (ab?.name ?? s.job);
	const total = Math.max(1, s.endsAt - s.startedAt);
	return {
		job: s.job, title, level: ng ? lvl : null, city: p.city, lands: hhmm(localClock(p.city, s.endsAt).min),
		pay: fmtMoney(s.pay, cur), endsAt: s.endsAt, left: Math.max(0, s.endsAt - now), share: Math.min(1, Math.max(0, (now - s.startedAt) / total)),
		clip: (ng ? JOB_CLIP[s.job] : JOB_CLIP[`${p.city}:${s.job}`] ?? JOB_CLIP[s.job]) ?? 'talk', earlyCut: Math.round(SHIFT.earlyPenalty * 100)
	};
}
