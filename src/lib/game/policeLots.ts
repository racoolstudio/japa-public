/**
 * The police station of each city, as ids only (gc C). A leaf module (no imports from lots.ts) so justice.ts can send a
 * player to the station on arrest without a cycle. lots.ts re-badges the lot to category 'police' (POLICE_LOT lives here,
 * lots.ts reads it); police.ts holds the desk's own rules.
 */
import type { City } from './types.ts';

/** one existing low-rise office lot per city: no core, no head office, so none loses a job board it had */
export const POLICE_LOT_IDS: Readonly<Record<City, string>> = { lagos: 'b-le9a7', abuja: 'b-cacmc', ph: 'b-ce2wn', london: 'b-gou2w', toronto: 'b-rjlh7', houston: 'b-oi51b' };
/** the lot id of the police station in this city, or null (a city this build does not know) */
export const policeStationId = (city: City): string | null => (Object.hasOwn(POLICE_LOT_IDS, city) ? POLICE_LOT_IDS[city] : null);
