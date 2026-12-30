/**
 * The card format (WORK-SPEC §6.3; builder E). Server-only: SvelteKit refuses client imports from $lib/server, and nothing
 * here may reach the browser except what act.ts copies into a TaskView (labels and opaque ids).
 *
 * W writes cards in `cards/<family>.ts` against these types (`cards/_example.ts` is the template). A card is a pure
 * function of a secret stream and a Dress: the same `r` and `d` always deal the same task, so an answer can re-derive
 * exactly what the open dealt (§6.5 step 4).
 */
import type { City, Currency } from '../../game/types.ts';
import type { EventKey, Level, Stars, TaskFamily, TaskKind, TaskView } from '../../game/tasks.ts';
import type { Person } from './names.ts';

/** a deterministic secret stream: r('opt'), r('gen:0') ... each is secretRoll(salt, prefix + ':' + label),
 *  salt = ctx.taskSalt ?? ctx.betSalt (§6.6). Values in [0, 1) */
export type Rand = (label: string) => number;

/** built from the shift and tk.open only (never from `now`), so the answer re-derives exactly what the open dealt */
export interface Dress {
	city: City; cur: Currency; place: string;
	/** neutralPlaceName(city, place) (§3.5.1): never a brand */
	placeName: string;
	lvl: Level;
	/** the job key (taskJobKey: 'pos', 'london:retail'), for cards that dress per job */
	job: string;
	/** from tk.open.reg and tk.open.last at answer time; chosen at open with localHour(city, at) */
	regular?: { key: string; name: string; emoji: string; last?: Stars };
	/** a customer name for this city (names.ts pickName) */
	name: (r: Rand, label: string) => string;
	/** a customer with a gender for pronouns (names.ts pickPerson) */
	person: (r: Rand, label: string) => Person;
	/** the first three tasks ever: act.ts sets extra.firstTime itself; cards need not */
	firstTime?: true;
}

/** a card's option before act.ts maps it to the view: `key`, `tag` and `react` never leave the server */
export interface DealtOption {
	/** internal key, unique in the card; act.ts maps it to a fresh opaque id with r('opt') */
	key: string;
	label: string;
	emoji?: string;
	mono?: true;
	/** change: the button's face value, minor units of `cur` (it is printed on the button; it goes to the view as `v`) */
	v?: number;
	/** a bribe: must grade 0, pay nothing and its reaction must show it failing (§3.5.3; task-rules checks it) */
	tag?: 'bribe';
	/** this option's own reaction line (≤ 90 characters): used instead of `react[stars]` when the kind takes one pick and
	 *  this option is the pick (W's ask: two 1-star options can say different things) */
	react?: string;
}

export interface Dealt {
	/** ≤ 28 characters */
	title: string;
	who: TaskView['who'];
	/** ≤ 160 characters */
	prompt: string;
	/** internal keys; act.ts maps them to fresh opaque ids with r('opt') and shuffles their order with r('opt') too, except
	 *  for `mono` code lines, `change` denominations and `steps`/stops whose shown order the card sets (`keepOrder`) */
	options: DealtOption[];
	/** keep the options in the card's order (code lines, a denomination row, a ledger) */
	keepOrder?: true;
	/** sort: the places, internal keys; act.ts maps them to fresh opaque ids. Picks for sort alternate item key, place key */
	places?: { key: string; label: string }[];
	extra?: Omit<NonNullable<TaskView['extra']>, 'places' | 'tried' | 'firstTime'>;
	/** picks are option keys (sort: item, place, item, place ...), in tap order; act.ts has already checked their shape
	 *  (§6.5), so grade may assume it */
	grade(picks: string[]): Stars;
	/** the customer's reaction for 0, 1, 2 and 3 stars; each ≤ 90 characters, never "wrong", "failed" or "missed" */
	react: [string, string, string, string];
	/** haggle: the customer's secret limit, in [p3, p4): it only picks the reaction line; never leaves the server */
	limit?: number;
}

export interface CardDef {
	/** stable, never reused, at most 32 characters of [a-z0-9.]: 'pos.change.airtime' */
	id: string;
	/** bumped when the content changes; the effective version is v × 10 000 + GEN_VERSION × 100 + NAMES_VERSION */
	v: number;
	/** the family whose jobs deal it; a moment card may be 'all' (any job in its `cities`) */
	family: TaskFamily | 'all';
	kind: TaskKind;
	minLevel: Level;
	maxLevel?: Level;
	cities?: City[];
	/** job keys (taskJobKey) */
	jobs?: string[];
	/** an NPC key (config NPCS[city]): the card is written for that regular and deals only when they are chosen (§6.6) */
	regular?: string;
	moment?: true;
	event?: EventKey;
	deal(r: Rand, d: Dress): Dealt;
}
