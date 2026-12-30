/**
 * Work clothes (WORK-SPEC §2.9): what your own figure wears in your own shift view, from garments the kit already has
 * (tee, polo, shirtTie, blazer, senator, singlet, dress, buba; trousers, shorts, iro; cap, bucket, fila). No new geometry.
 *
 * Rules:
 * - It changes only your figure in your own view while on shift; your saved look never changes, and other players see
 *   your saved look. The device switch ("Work clothes on shift", the Me page, on by default) is read by the caller.
 * - Women take the dress or the buba where a job has no trousers rule (each entry's `f`).
 * - A head covering is never taken off: a woman in a hijab or khimar keeps it (a cap or a bucket hat is not put on), and
 *   her top keeps her arms covered to the wrist (the buba, the senator or the gown, in the work colour), as `dressFor`
 *   does for the prayer hall; shorts become trousers.
 * Pure: no DOM, no three.
 */
import { normalizeLook, WARDROBE, type Look } from '../avatar.ts';
import type { Routine } from './types.ts';

type Clothes = { m: Partial<Look>; f?: Partial<Look> };
const plain = { fabric: 'plain' } as const;
const dark = '#1f2937', black = '#111827', white = '#f8fafc';

const NG_NURSE: Clothes = { m: { ...plain, top: 'polo', topColor: white, bottom: 'trousers', bottomColor: white }, f: { ...plain, top: 'dress', topColor: white, bottom: 'trousers', bottomColor: white } };
const scrubs = (c: string): Clothes => ({ m: { ...plain, top: 'tee', topColor: c, bottom: 'trousers', bottomColor: c } });
const CARER: Clothes = { m: { ...plain, top: 'polo', topColor: '#c4b5fd', bottom: 'trousers', bottomColor: dark } };
const GUARD: Clothes = { m: { ...plain, top: 'polo', topColor: black, bottom: 'trousers', bottomColor: black, hat: 'cap' } };
const HIVIS: Clothes = { m: { ...plain, top: 'tee', topColor: '#f97316', bottom: 'trousers', bottomColor: dark } };
const KITCHEN: Clothes = { m: { ...plain, top: 'tee', topColor: white } };
const SUIT: Clothes = { m: { ...plain, top: 'shirtTie', topColor: '#dbeafe', bottom: 'trousers', bottomColor: dark }, f: { ...plain, top: 'blazer', topColor: '#1e3a8a', bottom: 'trousers', bottomColor: dark } };
const LOUNGE: Clothes = { m: { ...plain, top: 'tee', topColor: black, bottom: 'trousers', bottomColor: black } };
const polo = (c: string, hat?: string): Clothes => ({ m: { ...plain, top: 'polo', topColor: c, ...(hat ? { hat } : {}) } });

/** §2.9's table, by routine key; a job not listed works in its own clothes (traders, POS, DJs, creator, tech, presenters, drivers, the contract chaser) */
export const WORK_CLOTHES: Record<string, Clothes> = {
	nurse: NG_NURSE, abjNurse: NG_NURSE, phNurse: NG_NURSE,
	'london:nurse': scrubs('#1e3a8a'),
	'toronto:nurse': scrubs('#0f766e'),
	'houston:nurse': scrubs('#7c2d12'),
	'london:care': CARER, 'toronto:psw': CARER, 'houston:cna': CARER,
	bouncer: { m: { ...GUARD.m, glasses: 'shades' } },
	phSecurity: GUARD, 'toronto:security': GUARD, 'houston:security': GUARD,
	'london:security': { m: { ...plain, top: 'blazer', topColor: black, bottom: 'trousers', bottomColor: black } },
	'london:warehouse': HIVIS, 'toronto:warehouse': HIVIS, 'houston:warehouse': HIVIS,
	phOil: { m: { ...plain, top: 'polo', topColor: '#f97316', bottom: 'trousers', bottomColor: dark, hat: 'cap' } },
	chef: KITCHEN, abjTea: KITCHEN, phBole: KITCHEN,
	waiter: { m: { ...plain, top: 'shirtTie', topColor: white, bottom: 'trousers', bottomColor: black } },
	abjWaiter: LOUNGE, phWaiter: LOUNGE,
	banker: SUIT, abjBanker: SUIT,
	accountant: SUIT, abjAccountant: SUIT, phAccountant: SUIT, 'london:accountant': SUIT, 'toronto:accountant': SUIT, 'houston:accountant': SUIT,
	lawyer: { m: { ...plain, top: 'blazer', topColor: black, bottom: 'trousers', bottomColor: black } },
	abjCivil: { m: { ...plain, top: 'senator', topColor: '#d6c7a1', bottom: 'trousers', bottomColor: '#d6c7a1' } },
	'london:retail': polo('#1e3a8a'),
	'houston:retail': polo('#b91c1c'),
	'toronto:timmies': polo('#7f1d1d', 'cap'),
	lifeguard: { m: { top: 'singlet', topColor: '#dc2626', bottom: 'shorts', bottomColor: '#facc15', fabric: 'plain', hat: 'bucket' } }
};

/** the work clothes of a routine key for this body (men's, or the women's version where the table has one) */
export function workClothes(key: string, body: Look['body']): Partial<Look> | null {
	const c = Object.hasOwn(WORK_CLOTHES, key) ? WORK_CLOTHES[key] : null;
	if (!c) return null;
	return body === 'f' && c.f ? c.f : c.m;
}

/** the tops that cover the arms to the wrist in every clip (interiors.ts dressFor's rule) */
const COVERED = new Set(['buba', 'senator', 'gown']);

/**
 * Your look dressed for this shift (the twin of interiors.ts `dressFor`). `routine` is the routine (its `clothes`, when
 * set, win over the table) or a routine key; null or a key with no work clothes gives your own look back unchanged.
 */
export function dressForWork(routine: Pick<Routine, 'key' | 'clothes'> | string | null | undefined, look: Look): Look {
	if (!routine) return look;
	const key = typeof routine === 'string' ? routine : routine.key;
	const own = typeof routine === 'string' ? undefined : routine.clothes;
	const raw = own ?? workClothes(key, look.body);
	if (!raw) return look;
	// a garment made for the other body (the agbada, the dress) is left out: you keep your own there
	const want: Partial<Look> = {};
	for (const [k, v] of Object.entries(raw) as [keyof Look, never][]) {
		const it = typeof v === 'string' && Object.hasOwn(WARDROBE, v) ? WARDROBE[v] : null;
		if (it?.body && it.body !== look.body) continue;
		want[k] = v;
	}
	const l: Look = { ...look, ...want };
	const covered = look.body === 'f' && (look.hat === 'hijab' || look.hat === 'khimar');
	if (covered) {
		// her head covering stays, and so do her sleeves
		l.hat = look.hat;
		if (!COVERED.has(l.top)) l.top = 'buba';
		if (l.top === 'buba' && (l.bottom === 'shorts' || l.bottom === 'skirt')) l.bottom = 'trousers';
	} else if (want.hat === undefined) l.hat = look.hat;
	if (look.body === 'f' && l.bottom === 'shorts' && key !== 'lifeguard') l.bottom = 'trousers';
	return normalizeLook(l);
}
