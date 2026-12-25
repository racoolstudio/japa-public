/**
 * Where a life starts. Nigeria keeps Lagos, Abuja and Port Harcourt.
 * Every other country here already knows japa, or has its own word for it.
 * The home board is the same city you walk; the money, the bus, the power cuts,
 * the food and the place names follow the country.
 */
import { fmtMoney } from './money.ts';
import type { Currency, NgCity, OriginId } from './types.ts';
export type { OriginId };

export interface HomeCity {
	value: NgCity;
	label: string;
}

export interface Origin {
	id: OriginId;
	name: string;
	people: string;
	flag: string;
	capital: string;
	cities: HomeCity[];
	/** street money */
	money: { name: string; symbol: string };
	/** naira (major) that buy 1 unit of street money. The books stay in naira. */
	nairaPer: number;
	/** what they call leaving */
	leave: string;
	bus: string;
	bike: string;
	power: string;
	meal: string;
	market: string;
	party: string;
	airport: string;
	hello: string;
	police: string;
	water: string;
	/** four names painted on the home board instead of Lagos districts */
	districts: [string, string, string, string];
}

const NG_CITIES: HomeCity[] = [
	{ value: 'lagos', label: 'Lagos · hustle capital' },
	{ value: 'abuja', label: 'Abuja · contracts and quiet' },
	{ value: 'ph', label: 'Port Harcourt · oil money and soot' }
];

function home(o: Omit<Origin, 'cities'>): Origin {
	return { ...o, cities: [{ value: 'lagos', label: `${o.capital} · ${o.bus} and ${o.money.name}` }] };
}

export const ORIGINS: Record<OriginId, Origin> = {
	NG: {
		id: 'NG', name: 'Nigeria', people: 'Nigerian', flag: '🇳🇬', capital: 'Lagos', cities: NG_CITIES,
		money: { name: 'naira', symbol: '₦' }, nairaPer: 1, leave: 'japa', bus: 'danfo', bike: 'okada', power: 'NEPA',
		meal: 'amala', market: 'Oja Nla', party: 'Owambe', airport: 'MMIA', hello: 'Eko o ni baje.',
		police: 'Police stop. "Wetin you carry?"', water: 'the lagoon', districts: ['Ikeja', 'Yaba', 'Island', 'Lekki']
	},
	GH: home({
		id: 'GH', name: 'Ghana', people: 'Ghanaian', flag: '🇬🇭', capital: 'Accra',
		money: { name: 'cedis', symbol: '₵' }, nairaPer: 100, leave: 'japa', bus: 'trotro', bike: 'okada', power: 'dumsor',
		meal: 'waakye', market: 'Makola', party: 'A Saturday wedding', airport: 'Kotoka', hello: 'Akwaaba.',
		police: 'A checkpoint. "Open the boot."', water: 'the Gulf', districts: ['Osu', 'Kaneshie', 'Makola', 'Tema']
	}),
	KE: home({
		id: 'KE', name: 'Kenya', people: 'Kenyan', flag: '🇰🇪', capital: 'Nairobi',
		money: { name: 'shillings', symbol: 'KSh' }, nairaPer: 12, leave: 'majuu', bus: 'matatu', bike: 'boda', power: 'KPLC',
		meal: 'ugali and nyama', market: 'Gikomba', party: 'A rave in Kilimani', airport: 'JKIA', hello: 'Habari.',
		police: 'A roadblock. "Kitu kidogo."', water: 'the dam', districts: ['Westlands', 'Eastlands', 'CBD', 'Langata']
	}),
	UG: home({
		id: 'UG', name: 'Uganda', people: 'Ugandan', flag: '🇺🇬', capital: 'Kampala',
		money: { name: 'shillings', symbol: 'USh' }, nairaPer: 0.45, leave: 'japa', bus: 'taxi', bike: 'boda', power: 'Umeme',
		meal: 'rolex and matoke', market: 'Owino', party: 'A kwanjula', airport: 'Entebbe', hello: 'Oli otya.',
		police: 'A checkpoint on Jinja Road.', water: 'the lake', districts: ['Nakasero', 'Ntinda', 'Old Kampala', 'Entebbe Road']
	}),
	TZ: home({
		id: 'TZ', name: 'Tanzania', people: 'Tanzanian', flag: '🇹🇿', capital: 'Dar es Salaam',
		money: { name: 'shillings', symbol: 'TSh' }, nairaPer: 0.65, leave: 'kuenda ulaya', bus: 'daladala', bike: 'bodaboda', power: 'Tanesco',
		meal: 'wali and mishkaki', market: 'Kariakoo', party: 'A harusi', airport: 'JNIA', hello: 'Habari.',
		police: 'A stop on the bagamoyo road.', water: 'the creek', districts: ['Masaki', 'Kariakoo', 'Posta', 'Mbezi']
	}),
	ZM: home({
		id: 'ZM', name: 'Zambia', people: 'Zambian', flag: '🇿🇲', capital: 'Lusaka',
		money: { name: 'kwacha', symbol: 'K' }, nairaPer: 60, leave: 'japa', bus: 'minibus', bike: 'taxi', power: 'ZESCO',
		meal: 'nshima', market: 'Soweto', party: 'A kitchen party', airport: 'KKIA', hello: 'Muli bwanji.',
		police: 'A roadblock on the Great East.', water: 'the dam', districts: ['Kabulonga', 'Soweto', 'CBD', 'Chelstone']
	}),
	ZW: home({
		id: 'ZW', name: 'Zimbabwe', people: 'Zimbabwean', flag: '🇿🇼', capital: 'Harare',
		money: { name: 'dollars', symbol: 'US$' }, nairaPer: 1600, leave: 'the diaspora', bus: 'kombi', bike: 'mushika', power: 'ZESA',
		meal: 'sadza', market: 'Mbare', party: 'A braai', airport: 'R.G. Mugabe', hello: 'Makadii.',
		police: 'A roadblock. They want to see the papers.', water: 'the dam', districts: ['Avondale', 'Mbare', 'CBD', 'Borrowdale']
	}),
	ZA: home({
		id: 'ZA', name: 'South Africa', people: 'South African', flag: '🇿🇦', capital: 'Johannesburg',
		money: { name: 'rand', symbol: 'R' }, nairaPer: 90, leave: 'japa', bus: 'taxi', bike: 'bike', power: 'load shedding',
		meal: 'pap and chisa nyama', market: 'Bara', party: 'A braai', airport: 'O.R. Tambo', hello: 'Howzit.',
		police: 'Metro police at the robot.', water: 'the dam', districts: ['Yeoville', 'Hillbrow', 'Sandton', 'Soweto']
	}),
	ET: home({
		id: 'ET', name: 'Ethiopia', people: 'Ethiopian', flag: '🇪🇹', capital: 'Addis Ababa',
		money: { name: 'birr', symbol: 'Br' }, nairaPer: 12, leave: 'the diaspora', bus: 'minibus', bike: 'bajaj', power: 'EEU',
		meal: 'injera', market: 'Merkato', party: 'A wedding', airport: 'Bole', hello: 'Selam.',
		police: 'A stop on the Bole road.', water: 'the river', districts: ['Bole', 'Piazza', 'Merkato', 'CMC']
	}),
	CM: home({
		id: 'CM', name: 'Cameroon', people: 'Cameroonian', flag: '🇨🇲', capital: 'Douala',
		money: { name: 'CFA', symbol: 'CFA' }, nairaPer: 2.6, leave: 'bushfalling', bus: 'bus', bike: 'okada', power: 'Eneo',
		meal: 'ndolé', market: 'Marché Central', party: 'A cry-die', airport: 'Douala airport', hello: 'Bonjour.',
		police: 'A checkpoint. "Les papiers."', water: 'the Wouri', districts: ['Bonapriso', 'Akwa', 'Deido', 'Bonaberi']
	}),
	SN: home({
		id: 'SN', name: 'Senegal', people: 'Senegalese', flag: '🇸🇳', capital: 'Dakar',
		money: { name: 'CFA', symbol: 'CFA' }, nairaPer: 2.6, leave: 'Barça ou barzakh', bus: 'car rapide', bike: 'jakarta', power: 'Senelec',
		meal: 'thieboudienne', market: 'Sandaga', party: 'A sabar', airport: 'Blaise Diagne', hello: 'Nanga def.',
		police: 'A stop on the corniche.', water: 'the Atlantic', districts: ['Plateau', 'Médina', 'Almadies', 'Pikine']
	}),
	CI: home({
		id: 'CI', name: "Côte d'Ivoire", people: 'Ivorian', flag: '🇨🇮', capital: 'Abidjan',
		money: { name: 'CFA', symbol: 'CFA' }, nairaPer: 2.6, leave: "l'extérieur", bus: 'gbaka', bike: 'taxi', power: 'CIE',
		meal: 'attiéké', market: 'Adjamé', party: 'A maquis', airport: "Félix Houphouët-Boigny", hello: 'Bonjour.',
		police: 'A checkpoint on the boulevard.', water: 'the lagoon', districts: ['Plateau', 'Cocody', 'Adjamé', 'Yopougon']
	}),
	BJ: home({
		id: 'BJ', name: 'Benin', people: 'Beninese', flag: '🇧🇯', capital: 'Cotonou',
		money: { name: 'CFA', symbol: 'CFA' }, nairaPer: 2.6, leave: 'já pa', bus: 'taxi', bike: 'zémidjan', power: 'SBEE',
		meal: 'pâte', market: 'Dantokpa', party: 'A weekend', airport: 'Cadjehoun', hello: 'Akwaba.',
		police: 'A stop on the Cotonou–Porto-Novo road.', water: 'the lagoon', districts: ['Haie Vive', 'Dantokpa', 'Fidjrossè', 'Akpakpa']
	}),
	TG: home({
		id: 'TG', name: 'Togo', people: 'Togolese', flag: '🇹🇬', capital: 'Lomé',
		money: { name: 'CFA', symbol: 'CFA' }, nairaPer: 2.6, leave: 'japa', bus: 'taxi', bike: 'zémidjan', power: 'CEET',
		meal: 'fufu', market: 'Grand Marché', party: 'A weekend', airport: 'Gnassingbé Eyadéma', hello: 'Woezon.',
		police: 'A checkpoint on the boulevard.', water: 'the Gulf', districts: ['Kodjoviakopé', 'Deckon', 'Agoè', 'Bè']
	}),
	SL: home({
		id: 'SL', name: 'Sierra Leone', people: 'Sierra Leonean', flag: '🇸🇱', capital: 'Freetown',
		money: { name: 'leones', symbol: 'Le' }, nairaPer: 60, leave: 'japa', bus: 'poda poda', bike: 'okada', power: 'EDSA',
		meal: 'rice and plasas', market: 'Abacha Street', party: 'A weekend', airport: 'Lungi', hello: 'Kushe.',
		police: 'A checkpoint on the Wilkinson road.', water: 'the estuary', districts: ['Wilkinson', 'Abacha Street', 'Congo Cross', 'Lumley']
	}),
	LR: home({
		id: 'LR', name: 'Liberia', people: 'Liberian', flag: '🇱🇷', capital: 'Monrovia',
		money: { name: 'dollars', symbol: 'L$' }, nairaPer: 8, leave: 'japa', bus: 'bus', bike: 'kekeh', power: 'LEC',
		meal: 'jollof and soup', market: 'Waterside', party: 'A weekend', airport: 'Roberts', hello: 'How you do?',
		police: 'A stop on Tubman Boulevard.', water: 'the river', districts: ['Sinkor', 'Waterside', 'Paynesville', 'Central']
	}),
	GM: home({
		id: 'GM', name: 'The Gambia', people: 'Gambian', flag: '🇬🇲', capital: 'Banjul',
		money: { name: 'dalasi', symbol: 'D' }, nairaPer: 22, leave: 'the leaving', bus: 'van', bike: 'motorcycle', power: 'NAWEC',
		meal: 'benachin', market: 'Albert Market', party: 'A naming ceremony', airport: 'Banjul airport', hello: 'Naka la fi?',
		police: 'A stop on the Kairaba.', water: 'the river', districts: ['Kairaba', 'Serrekunda', 'Banjul', 'Bakau']
	}),
	SO: home({
		id: 'SO', name: 'Somalia', people: 'Somali', flag: '🇸🇴', capital: 'Mogadishu',
		money: { name: 'dollars', symbol: 'US$' }, nairaPer: 1600, leave: 'the diaspora', bus: 'bus', bike: 'bajaj', power: 'the grid',
		meal: 'bariis', market: 'Bakaara', party: 'A wedding', airport: 'Aden Adde', hello: 'Salaam.',
		police: 'A checkpoint. Show the papers and keep moving.', water: 'the Indian Ocean', districts: ['Hodan', 'Hamar Weyne', 'Bakaara', 'KM4']
	}),
	MW: home({
		id: 'MW', name: 'Malawi', people: 'Malawian', flag: '🇲🇼', capital: 'Lilongwe',
		money: { name: 'kwacha', symbol: 'MK' }, nairaPer: 0.9, leave: 'japa', bus: 'minibus', bike: 'taxi', power: 'ESCOM',
		meal: 'nsima', market: 'Lilongwe market', party: 'A wedding', airport: 'Kamuzu', hello: 'Muli bwanji.',
		police: 'A roadblock on the M1.', water: 'the river', districts: ['Area 3', 'Area 47', 'Old Town', 'City Centre']
	}),
	CD: home({
		id: 'CD', name: 'DR Congo', people: 'Congolese', flag: '🇨🇩', capital: 'Kinshasa',
		money: { name: 'francs', symbol: 'FC' }, nairaPer: 0.55, leave: 'the suitcase', bus: 'taxi', bike: 'wewa', power: 'SNEL',
		meal: 'fufu and pondu', market: 'Marché Central', party: 'A nganda', airport: "N'djili", hello: 'Mbote.',
		police: 'A stop on the boulevard. The papers, then the fine.', water: 'the river', districts: ['Gombe', 'Lingwala', 'Matonge', 'Limete']
	})
};

export const ORIGIN_LIST: OriginId[] = ['NG', 'GH', 'KE', 'ZA', 'ZW', 'CM', 'SN', 'CI', 'BJ', 'TG', 'SL', 'LR', 'GM', 'UG', 'TZ', 'ET', 'SO', 'ZM', 'MW', 'CD'];

export const parseOrigin = (raw: string): OriginId => (raw in ORIGINS ? (raw as OriginId) : 'NG');

export const originOf = (p: { origin?: OriginId | null }): Origin => (p.origin && p.origin in ORIGINS ? ORIGINS[p.origin] : ORIGINS.NG);

/** books are naira minor units. At home, outside Nigeria, the purse shows street money. */
export function showCash(nairaMinor: number, currency: Currency, origin: OriginId | undefined): string {
	const o = originOf({ origin });
	if (o.id === 'NG' || currency !== 'NGN') return fmtMoney(nairaMinor, currency);
	const per = o.nairaPer > 0 ? o.nairaPer : 1;
	const major = Math.round(nairaMinor / 100 / per);
	return `${o.money.symbol}${major.toLocaleString('en-GB')}`;
}

export function rateLabel(o: Origin): string {
	if (o.id === 'NG') return '';
	const n = o.nairaPer >= 10 ? Math.round(o.nairaPer).toLocaleString('en-GB') : o.nairaPer.toLocaleString('en-GB', { maximumFractionDigits: 2 });
	return `${o.money.symbol}1 = ₦${n}`;
}

const AREAS: Record<string, 0 | 1 | 2 | 3> = {
	Ikeja: 0, 'Ikeja GRA': 0, Akoka: 0,
	Yaba: 1, Surulere: 1, Mainland: 1, 'Apapa road': 1,
	'Lagos Island': 2, Igbosere: 2, Marina: 2, Ikoyi: 2,
	'Victoria Island': 3, Lekki: 3, 'Five Cowries': 3
};

type Face = { name: string; area: string; blurb: string };
const ROLE: Record<string, (o: Origin) => Face> = {
	airport: (o) => ({ name: o.airport, area: o.districts[0], blurb: `Everybody is leaving. ${o.leave} starts in this queue.` }),
	danfo: (o) => ({ name: `${cap(o.bus)} park`, area: o.districts[1], blurb: `${cap(o.bus)}. One conductor. No change.` }),
	ojuelegba: (o) => ({ name: `${cap(o.bike)} junction`, area: o.districts[1], blurb: `Under the bridge. ${cap(o.bike)}, a POS, night food.` }),
	buka: (o) => ({ name: 'Chop spot', area: o.districts[1], blurb: `${cap(o.meal)}. The queue is part of it.` }),
	balogun: (o) => ({ name: o.market, area: o.districts[2], blurb: 'Shout louder than the next stall. Fabric, foodstuff, everything.' }),
	marina: (o) => ({ name: 'The banks', area: o.districts[2], blurb: 'Customer care from morning till they lock the door.' }),
	church: (o) => ({ name: 'House of Grace', area: o.districts[1], blurb: `Somebody prayed for your ${o.leave}. Publicly.` }),
	mosque: (o) => ({ name: 'Friday mosque', area: o.districts[1], blurb: `Jumu'ah. The imam also mentioned ${o.leave}.` }),
	hospital: (o) => ({ name: 'General Hospital', area: o.districts[0], blurb: 'The nurses are tired. The recruiters already called.' }),
	home: (o) => ({ name: 'Home', area: o.capital, blurb: 'Wherever you can afford this week.' }),
	hall: (o) => ({ name: o.party, area: o.districts[0], blurb: 'Somebody is marrying, or burying, with a DJ.' }),
	viewingCentre: (o) => ({ name: 'Viewing centre', area: o.districts[1], blurb: `A plastic chair, and ${o.power} louder than the commentary.` }),
	stateHouse: (o) => ({ name: 'State House', area: o.districts[2], blurb: o.hello }),
	elegushi: (o) => ({ name: 'The beach', area: o.districts[3], blurb: 'Fresh fish, not fresh. The horse costs extra.' }),
	boat: (o) => ({ name: 'Boat cruise', area: o.districts[3], blurb: `Out on ${o.water}. Somebody's phone fell in.` }),
	palms: (o) => ({ name: 'The mall', area: o.districts[3], blurb: 'Cinema, a supermarket, and a chicken place with no queue.' }),
	ekoHotel: (o) => ({ name: 'The big hotel', area: o.districts[3], blurb: 'Brunch, conferences, and the pool you cannot afford.' })
};

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function areaOf(o: Origin, area: string): string {
	const i = AREAS[area];
	return i === undefined ? area : o.districts[i];
}

function soften(o: Origin, s: string): string {
	return s
		.replace(/\bLagos\b/g, o.capital)
		.replace(/\bNigeria\b/g, o.name)
		.replace(/\bNigerian\b/g, o.people)
		.replace(/\bdanfo\b/gi, o.bus)
		.replace(/\bokada\b/gi, o.bike)
		.replace(/\bNEPA\b/g, o.power)
		.replace(/\bnaira\b/gi, o.money.name)
		.replace(/₦/g, o.money.symbol);
}

export function placeTitle(origin: OriginId | undefined, id: string, fallback: string): string {
	const o = originOf({ origin });
	if (o.id === 'NG') return fallback;
	return ROLE[id]?.(o).name ?? soften(o, fallback);
}

export function facedPlaces<T extends { id: string; name: string; area: string; blurb: string }>(origin: OriginId | undefined, list: T[]): T[] {
	const o = originOf({ origin });
	if (o.id === 'NG') return list;
	return list.map((p) => {
		const role = ROLE[p.id]?.(o);
		if (role) return { ...p, ...role };
		return { ...p, area: areaOf(o, p.area), blurb: soften(o, p.blurb) };
	});
}

/** district and water names on the home board. Nigeria keeps the real ones. */
export function withHomeLabels<T extends { name: string; labels: { text: string; water?: boolean }[] }>(origin: OriginId | undefined, map: T): T {
	const o = originOf({ origin });
	if (o.id === 'NG') return map;
	let n = 0;
	return {
		...map,
		name: o.capital,
		labels: map.labels.map((l) => (l.water ? { ...l, text: o.water } : { ...l, text: o.districts[n++ % o.districts.length] }))
	};
}
