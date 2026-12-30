/**
 * The banned list for new text (WORK-SPEC §3.5.1; builder E). **Brands only**: no real brand, business, bank, app, telecom,
 * agency, union or artist in a task card, a bubble, a Now line, an sr sentence or a customer name. Checked by
 * scripts/task-rules.ts and scripts/venue-rules.ts.
 *
 * The form is lot-rules' (scripts/lot-rules.ts §6 names): **case-sensitive, whole words** (`\b…\b`), and brands that are
 * also ordinary words are listed as phrases, so "Peak season, innit." and "Bolt the door" pass. NEPA is allowed (the
 * everyday word for a power cut). Real geography is allowed: the place names lot-rules bans (Maitama, Bonny, UPTH, Jabi,
 * Shrine, Liberation, Millennium, Zuma) are not here.
 */
import type { City } from './types.ts';
import { placeName } from './location.ts';

/** single words that are brands and not ordinary English words */
export const BANNED_WORDS: readonly string[] = [
	'Amazon', 'Tesco', 'Uber', 'Deliveroo', 'Timbits', 'Timmies', 'H-E-B', 'NHS', 'MTN', 'Glo', 'Airtel', 'Opay', 'Moniepoint',
	'Indomie', 'Lipton', 'Milo', 'Maggi', 'Hilux', 'WhatsApp', 'Instagram', 'TikTok', 'ASUU', 'LASTMA', 'CQC', 'Burna', 'Quilox'
];
/** brands that are also ordinary words: matched only as these phrases */
export const BANNED_PHRASES: readonly string[] = [
	'Tim Hortons', 'Eko Hotel', 'Peak Milk', 'Star lager', 'Star beer', 'Bolt driver', 'Bolt ride', 'on Bolt', 'Excel sheet',
	'Microsoft Excel', 'Zoom call', 'on Zoom', 'Sterling Bank', 'Halifax Bank', 'Chase Bank', 'TD Bank', 'Winners Chapel',
	'Costa Coffee', 'Boots pharmacy'
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * `\b` before "H-E-B" works (H is a word character) and the hyphens inside are literal. A phrase's inner spaces match any
 * run of whitespace, so a line break inside "Tim\nHortons" is still caught.
 */
const BANNED_RE = new RegExp(`\\b(?:${[...BANNED_PHRASES].sort((a, b) => b.length - a.length).map((x) => esc(x).replace(/ /g, '\\s+')).concat(BANNED_WORDS.map(esc)).join('|')})\\b`);

/** the first banned word or phrase in `text`, or null (case-sensitive, whole words, phrases as phrases) */
export function bannedIn(text: string): string | null {
	const m = BANNED_RE.exec(text);
	return m ? m[0] : null;
}
export const hasBanned = (text: string): boolean => BANNED_RE.test(text);

/**
 * A neutral name for the places O1 flags, for new text (Dress.placeName, drive pins, Now lines): the Eko Hotel place → "the
 * hotel", Tim Hortons → "the coffee shop", Tesco → "the supermarket", H-E-B → "the grocery", the Amazon warehouses → "the
 * fulfilment centre" ("fulfillment center" in Houston), NHS hospital → "South London General", Scarborough General → "the
 * hospital". Every other place or lot keeps its own name (location.ts placeName); a name that still trips the banned list
 * becomes "the workplace" (the drive view skips such pins anyway).
 */
const NEUTRAL: Partial<Record<City, Record<string, string>>> = {
	lagos: { ekoHotel: 'the hotel' },
	// (gate, 14 Oct) the three immigration offices carry real agencies' names (Home Office, IRCC, USCIS): new text (a drive's
	// Now line: "Driving to USCIS", seen in D's Houston plans) says "the immigration office"
	london: { tesco: 'the supermarket', warehouse: 'the fulfilment centre', nhs: 'South London General', homeOffice: 'the immigration office' },
	toronto: { timmies: 'the coffee shop', hospital: 'the hospital', ircc: 'the immigration office' },
	houston: { heb: 'the grocery', warehouse: 'the fulfillment center', uscis: 'the immigration office' }
};
export function neutralPlaceName(city: City, place: string): string {
	const n = NEUTRAL[city]?.[place];
	if (n) return n;
	const shown = placeName(city, place);
	return hasBanned(shown) ? 'the workplace' : shown;
}
