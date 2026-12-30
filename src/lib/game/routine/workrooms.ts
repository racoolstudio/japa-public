/**
 * Workrooms behind yard doors (WORK-SPEC §2.12): five jobs worked "at a door" of a yard, where a seated clip had no
 * seat, so they stood idle. On shift the stage builds an existing template instead of the yard; nothing changes on the
 * server (`p.at` stays the yard's place id).
 *
 * The sign names are fictional and were web-searched on 13 Oct 2026 (PEPPERMOTH LABS, THE QUILLWOOD, GRA CHAMBERS by R2;
 * WRENFIELD TOWER by W, replacing LAKESHORE TOWER, too close to "The LakeShore" on Lake Shore Blvd W): no business or
 * building of that name in that city.
 * Pure data: interiors.ts reads it (INTERIORS[city][place].workrooms, venueSpots and venueNpcs inside a workroom).
 */
import type { SimClip, SlotName, VenueTemplate, VenueVariant } from '../../sim/contract.ts';
import type { City } from '../types.ts';

export interface Workroom {
	template: VenueTemplate;
	variant: VenueVariant;
	sign: string;
	/** the jobs (ABROAD_JOBS / NG_JOBS keys at this place) that work here */
	jobs: string[];
	/** where the work spot stands inside the room, and its clip */
	work: { slot: SlotName; clip: SimClip };
}

/** city → yard place → the door label (the yard's `at` table) → its workroom */
export const WORKROOMS: Partial<Record<City, Record<string, Record<string, Workroom>>>> = {
	london: {
		shoreditch: { Office: { template: 'office', variant: 'hub', sign: 'PEPPERMOTH LABS', jobs: ['techbro'], work: { slot: 'desk', clip: 'sitType' } } }
	},
	toronto: {
		downtown: {
			'Bank tower': { template: 'office', variant: 'corporate', sign: 'WRENFIELD TOWER', jobs: ['techbro'], work: { slot: 'desk', clip: 'sitType' } },
			// the condo lobby: the office's reception counter is the concierge desk (§2.16.12)
			'Condo lobby': { template: 'office', variant: 'corporate', sign: 'THE QUILLWOOD', jobs: ['security'], work: { slot: 'counter', clip: 'idle' } }
		},
		brampton: { Warehouse: { template: 'shop', variant: 'warehouse', sign: 'FULFILMENT CENTRE · BRAMPTON', jobs: ['warehouse'], work: { slot: 'shelf', clip: 'browse' } } }
	},
	ph: {
		phGra: { Office: { template: 'office', variant: 'corporate', sign: 'GRA CHAMBERS', jobs: ['phAccountant'], work: { slot: 'desk', clip: 'sitType' } } }
	}
};

/** a yard's workrooms (door label → workroom), or null */
export function workroomsAt(city: City, place: string): Record<string, Workroom> | null {
	const m = WORKROOMS[city];
	return m && Object.hasOwn(m, place) ? m[place] : null;
}
/** the workroom a job works in at this yard (its door label and room), or null when the job works in the yard itself */
export function workroomFor(city: City, place: string, job: string): { door: string; room: Workroom } | null {
	const rooms = workroomsAt(city, place);
	if (!rooms) return null;
	for (const [door, room] of Object.entries(rooms)) if (room.jobs.includes(job)) return { door, room };
	return null;
}
