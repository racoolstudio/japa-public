import type { City } from './types.ts';
import { isNgCity } from './types.ts';
import { PLACES, type Widget } from './places.ts';
import { WARDROBE } from './avatar.ts';

/** the first place in this city that carries a widget, or null */
export const placeWith = (city: City, w: Widget) => PLACES[city]?.find((p) => p.widgets?.includes(w))?.id ?? null;

/** the place in this city with the biggest clothes rack, or null */
export const boutiqueIn = (city: City) => {
	const count = new Map<string, number>();
	for (const it of Object.values(WARDROBE)) for (const s of it.shops ?? []) count.set(s, (count.get(s) ?? 0) + 1);
	let best: string | null = null;
	for (const p of PLACES[city] ?? []) if ((count.get(p.id) ?? 0) > (best ? count.get(best)! : 0)) best = p.id;
	return best;
};

/** The in-game phone: an app grid. 'screen' apps render inside the phone; 'route' apps go to a page. */
export interface PhoneApp {
	key: string;
	name: string;
	emoji: string;
	/** tile background */
	bg: string;
	screen?: 'jobs' | 'messages' | 'contacts' | 'bank' | 'family' | 'police' | 'settings' | 'embassy' | 'shady';
	href?: (city: City) => string;
	/** opens in a new tab: a page outside the game shell */
	external?: boolean;
	/** small line under the name, e.g. "real money" */
	sub?: string;
	/** only shown in Nigeria / only abroad */
	only?: 'ng' | 'abroad';
}

const openOf = (w: Widget, tab?: string) => (city: City) => { const id = placeWith(city, w); return id ? `/play?open=${id}${tab ? `&tab=${tab}` : ''}` : ''; };

export const PHONE_APPS: PhoneApp[] = [
	{ key: 'jobs', name: 'Jobs', emoji: '💼', bg: 'linear-gradient(135deg,#22b573,#15803d)', screen: 'jobs' },
	{ key: 'messages', name: 'Messages', emoji: '💬', bg: 'linear-gradient(135deg,#2f7de1,#1d4ed8)', screen: 'messages' },
	{ key: 'contacts', name: 'Contacts', emoji: '📒', bg: 'linear-gradient(135deg,#10b981,#047857)', screen: 'contacts' },
	{ key: 'bank', name: 'Bank', emoji: '🏦', bg: 'linear-gradient(135deg,#8b5cf6,#6d28d9)', screen: 'bank' },
	{ key: 'japa', name: 'Japa desk', emoji: '✈️', bg: 'linear-gradient(135deg,#0ea5e9,#0369a1)', href: () => '/play/japa' },
	{ key: 'embassy', name: 'Embassy', emoji: '🏛️', bg: 'linear-gradient(135deg,#64748b,#334155)', screen: 'embassy' },
	{ key: 'family', name: 'Family', emoji: '💘', bg: 'linear-gradient(135deg,#f472b6,#db2777)', screen: 'family' },
	{ key: 'gist', name: 'Gist', emoji: '📰', bg: 'linear-gradient(135deg,#f59e0b,#d97706)', href: () => '/play/gist' },
	{ key: 'forbes', name: 'Rich List', emoji: '👑', bg: 'linear-gradient(135deg,#14532d,#052e16)', href: () => '/play/board' },
	{ key: 'houses', name: 'Houses', emoji: '🔑', bg: 'linear-gradient(135deg,#fb923c,#c2410c)', href: () => '/play/houses' },
	{ key: 'cars', name: 'Cars', emoji: '🚗', bg: 'linear-gradient(135deg,#60a5fa,#2563eb)', href: openOf('cars', 'cars') },
	{ key: 'boutique', name: 'Boutique', emoji: '👗', bg: 'linear-gradient(135deg,#f472b6,#a21caf)', href: (city) => { const id = boutiqueIn(city); return id ? `/play?open=${id}` : '/play/me#look'; } },
	{ key: 'furniture', name: 'Furniture', emoji: '🛋️', bg: 'linear-gradient(135deg,#a78bfa,#7c3aed)', href: () => '/play/home?tab=shop' },
	{ key: 'campus', name: 'Campus', emoji: '🎓', bg: 'linear-gradient(135deg,#6366f1,#4338ca)', href: openOf('campus'), only: 'ng' },
	{ key: 'hustle', name: 'Hustle', emoji: '🧰', bg: 'linear-gradient(135deg,#ef4444,#b91c1c)', href: () => '/play/japa#hustles', only: 'ng' },
	{ key: 'shady', name: 'Shady', emoji: '🕶️', bg: 'linear-gradient(135deg,#374151,#0b0f19)', screen: 'shady', sub: '18+' },
	{ key: 'bet', name: 'JapaBet', emoji: '⚽', bg: 'linear-gradient(135deg,#16a34a,#166534)', href: openOf('bet'), only: 'ng' },
	{ key: 'casino', name: 'Casino', emoji: '🎰', bg: 'linear-gradient(135deg,#be123c,#881337)', href: openOf('casino'), only: 'ng' },
	{ key: 'party', name: 'Owambe', emoji: '🎉', bg: 'linear-gradient(135deg,#fbbf24,#f59e0b)', href: openOf('party') },
	{ key: 'radio', name: 'Radio', emoji: '📻', bg: 'linear-gradient(135deg,#9ca3af,#4b5563)', href: openOf('radio'), only: 'ng' },
	{ key: 'send', name: 'Send home', emoji: '💸', bg: 'linear-gradient(135deg,#22c55e,#15803d)', href: () => '/play/me#send', only: 'abroad' },
	{ key: 'gov', name: 'Gov house', emoji: '🏛️', bg: 'linear-gradient(135deg,#0f766e,#134e4a)', href: () => '/play/gov' },
	{ key: 'police', name: 'Immigration', emoji: '🛂', bg: 'linear-gradient(135deg,#1e3a8a,#172554)', screen: 'police' },
	{ key: 'economy', name: 'Economy', emoji: '📊', bg: 'linear-gradient(135deg,#0891b2,#155e75)', href: () => '/economy', external: true, sub: 'opens a tab' },
	{ key: 'ads', name: 'Advertise', emoji: '📣', bg: 'linear-gradient(135deg,#ec4899,#be185d)', href: () => '/advertise', external: true, sub: 'real money' },
	{ key: 'settings', name: 'Settings', emoji: '⚙️', bg: 'linear-gradient(135deg,#94a3b8,#475569)', screen: 'settings' }
];

export const phoneAppsFor = (city: City) => PHONE_APPS.filter((a) => (!a.only || (a.only === 'ng') === isNgCity(city)) && (!a.href || a.href(city) !== ''));
