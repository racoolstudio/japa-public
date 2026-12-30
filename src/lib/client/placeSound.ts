/**
 * What a place sounds like (owner, 15 Oct): the bed of an interior by its template and variant (a market, a street, an
 * office, a bank, a church), the floor under your feet, the quiet of a prayer hall, and the world's events on a shift or
 * at home (NEPA takes light: the click, then the generator pulled into life; rain and now and then thunder). Client only;
 * VenueStage and the room call these, sound.svelte.ts does the rest.
 *
 * Prayer halls: a mosque is quiet (room tone only, effects at half, no music) and absolutely silent while a congregation
 * prays and through Jumu'ah (no bed, no effect, no tap, no radio). A church holds the music; its bed is the organ, far
 * off, while a service is on. No recitation, adhan or sermon is ever played (.qa/audio/LICENCES.md notes).
 */
import type { HallMode, InteriorDef } from '#lib/game/interiors.ts';
import { bed, duck, hush, noMusic, sfx, type BedWant, type Hush, type Surface } from './sound.svelte.ts';

export interface PlaceSound {
	bed: BedWant | null;
	hush: Hush;
	noMusic: boolean;
}
const B = (id: string, gain?: number): BedWant => (gain === undefined ? { id } : { id, gain });
/** a template's bed, or a variant's own */
const BEDS: Record<string, BedWant | null> = {
	'shop:market': B('amb_market'),
	'shop:electronics': B('amb_market', 0.85),
	'shop:mall': B('amb_bank_queue', 0.8),
	'shop:supermarket': B('amb_bank_queue', 0.8),
	'shop:warehouse': B('amb_office', 0.9),
	'shop:showroom': B('amb_office', 0.8),
	'shop:salon': B('amb_office', 0.8),
	'yard:street': B('amb_street_lagos'),
	'yard:park': B('amb_street_lagos', 0.5),
	'yard:industrial': B('amb_street_lagos', 0.45),
	office: B('amb_office'),
	classroom: B('amb_office', 0.8),
	'counter:bank': B('amb_bank_queue'),
	'counter:govt': B('amb_bank_queue'),
	'counter:immigration': B('amb_bank_queue'),
	'counter:remit': B('amb_bank_queue', 0.85),
	counter: B('amb_office', 0.9),
	'restaurant:buka': B('amb_sizzle', 0.45),
	'restaurant:grill': B('amb_sizzle', 0.45),
	'restaurant:cafe': B('amb_bank_queue', 0.7),
	terminal: B('amb_bank_queue', 0.85),
	'lounge:hotel': B('amb_office', 0.6),
	'lounge:casino': B('amb_bank_queue', 0.6),
	'lounge:viewing': B('amb_bank_queue', 0.6)
};
/** the bed, the quiet and the music of a place now (`mode`: interiors.ts hallMode at this moment) */
export function placeSound(def: InteriorDef | null | undefined, mode: HallMode): PlaceSound {
	if (!def) return { bed: null, hush: 0, noMusic: false };
	if (def.template === 'worship') {
		if (def.variant === 'mosque') {
			const praying = mode.kind === 'jamaah' || mode.kind === 'jumuah';
			return praying ? { bed: null, hush: 2, noMusic: true } : { bed: B('amb_mosque_quiet'), hush: 1, noMusic: true };
		}
		const service = mode.kind === 'service' || mode.kind === 'midweek' || mode.kind === 'vigil';
		return { bed: service ? B('amb_church') : B('amb_mosque_quiet', 0.8), hush: 0, noMusic: true };
	}
	const key = `${def.template}:${def.variant}`;
	return { bed: (Object.hasOwn(BEDS, key) ? BEDS[key] : Object.hasOwn(BEDS, def.template) ? BEDS[def.template] : null) ?? null, hush: 0, noMusic: false };
}
/** what you walk on in a venue */
export function surfaceOf(def: InteriorDef | null | undefined): Surface {
	if (!def) return 'tile';
	switch (def.template) {
		case 'worship':
			return def.variant === 'mosque' ? 'carpet' : 'wood';
		case 'yard':
			return 'concrete';
		case 'classroom':
		case 'club':
			return 'wood';
		case 'gym':
			return def.variant === 'gym' ? 'wood' : 'concrete';
		case 'office':
			return def.variant === 'corporate' ? 'carpet' : 'tile';
		case 'lounge':
			return def.variant === 'hotel' || def.variant === 'casino' ? 'carpet' : 'tile';
		case 'shop':
			return def.variant === 'market' ? 'concrete' : 'tile';
		case 'restaurant':
			return def.variant === 'buka' ? 'concrete' : 'tile';
		default:
			return 'tile';
	}
}
/** a room's floor finish (home.ts FLOORS) as a footstep surface */
export function floorSurface(floor: string | undefined): Surface {
	if (floor === 'cement') return 'concrete';
	if (floor === 'carpetBeige' || floor === 'linoleum') return 'carpet';
	if (floor === 'parquet' || floor === 'laminate' || floor === 'herringbone') return 'wood';
	return 'tile';
}
/** a place's sound on (`ps`) or off (null): its bed, its quiet and its music */
export function applyPlace(ps: PlaceSound | null) {
	bed('place', ps?.bed ?? null);
	hush('hall', ps?.hush ?? 0);
	noMusic('hall', ps?.noMusic ?? false);
}

// ------------------------------------------------------------------------------------------------ world events

let evNow: string | null = null;
let genT: ReturnType<typeof setTimeout> | undefined;
let thunderT: ReturnType<typeof setTimeout> | undefined;
function thunder() {
	clearTimeout(thunderT);
	thunderT = setTimeout(() => {
		sfx(Math.random() < 0.5 ? 'thunder_1' : 'thunder_2', { gain: 0.55 + Math.random() * 0.35 });
		thunder();
	}, 14_000 + Math.random() * 22_000);
}
/**
 * A shift's world event starts (routine3d onEvent: 'nepa', 'rain', 'jumuah', …) or ends (null). NEPA: the light goes
 * (power_cut), 4 s later the generator is pulled into life (gen_start) and hums on; light back: the hum stops. Rain:
 * the rain bed (heavy in the open air) and thunder every 14 to 36 s. Jumu'ah at the office: the office goes quiet
 * (the radio's music ducks).
 */
export function worldEvent(ev: string | null, open = false) {
	if (ev === evNow) return;
	const was = evNow;
	evNow = ev;
	if (was === 'nepa') {
		clearTimeout(genT);
		bed('power', null);
	}
	if (was === 'rain') {
		clearTimeout(thunderT);
		bed('weather', null);
	}
	if (was === 'jumuah') duck('jumuah', false);
	if (ev === 'nepa') {
		sfx('power_cut');
		genT = setTimeout(() => {
			sfx('gen_start');
			genT = setTimeout(() => bed('power', 'amb_generator'), 3000);
		}, 4000);
	} else if (ev === 'rain') {
		bed('weather', open ? B('amb_rain_heavy', 0.9) : B('amb_rain_light', 0.8));
		thunder();
	} else if (ev === 'jumuah') duck('jumuah', true);
}

let homeWas: { blackout: boolean; gen: boolean } | null = null;
/**
 * Your room's power and weather (room3d's state after every clock step): NEPA took light (the click), the generator
 * carrying the room (pulled into life, then its hum), London's rain on the window. null: you left the room.
 */
export function homeSound(s: { blackout: boolean; gen: boolean; rain?: boolean } | null) {
	clearTimeout(genT);
	if (!s) {
		homeWas = null;
		bed('power', null);
		bed('weather', null);
		return;
	}
	const was = homeWas;
	homeWas = { blackout: s.blackout, gen: s.gen };
	if (was && s.blackout && !was.blackout) sfx('power_cut');
	if (!s.gen) bed('power', null);
	else if (!was) bed('power', B('amb_generator', 0.8));
	else if (!was.gen) {
		genT = setTimeout(() => {
			sfx('gen_start');
			genT = setTimeout(() => bed('power', B('amb_generator', 0.8)), 3000);
		}, was.blackout ? 0 : 1500);
	}
	bed('weather', s.rain ? B('amb_rain_light', 0.75) : null);
}
