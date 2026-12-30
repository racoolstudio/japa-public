/**
 * African countries that already know japa, or have their own word for the same plan.
 * Gold on the world map. The streets you can walk are still the Nigerian ones.
 */
export interface Kin {
	a2: string;
	name: string;
	flag: string;
	/** the city people name when they talk about leaving */
	city: string;
	lat: number;
	lon: number;
	/** their word, under the name on the card */
	word: string;
	line: string;
}

/** west to east, then south: the same order as a slow spin of the globe */
export const KIN: readonly Kin[] = [
	{ a2: 'SN', name: 'Senegal', flag: '🇸🇳', city: 'Dakar', lat: 14.716, lon: -17.467, word: 'Barça ou barzakh', line: 'Barcelona or the next life. Dakar was saying it before japa was a meme.' },
	{ a2: 'GM', name: 'The Gambia', flag: '🇬🇲', city: 'Banjul', lat: 13.454, lon: -16.579, word: 'The leaving', line: 'Banjul is small. Everybody still knows who is trying to go.' },
	{ a2: 'SL', name: 'Sierra Leone', flag: '🇸🇱', city: 'Freetown', lat: 8.484, lon: -13.234, word: 'Japa', line: 'Freetown speaks the same English as the group chat. The word lands on its own.' },
	{ a2: 'LR', name: 'Liberia', flag: '🇱🇷', city: 'Monrovia', lat: 6.301, lon: -10.797, word: 'Japa', line: 'Monrovia grew up on the same songs and the same visa page.' },
	{ a2: 'CI', name: "Côte d'Ivoire", flag: '🇨🇮', city: 'Abidjan', lat: 5.36, lon: -4.008, word: "L'extérieur", line: "Abidjan calls abroad l'extérieur. On Friday night the plan is the same." },
	{ a2: 'GH', name: 'Ghana', flag: '🇬🇭', city: 'Accra', lat: 5.603, lon: -0.187, word: 'Japa · abrokyire', line: 'Accra says japa, and abrokyire when they mean abroad. Same queue, different passport.' },
	{ a2: 'TG', name: 'Togo', flag: '🇹🇬', city: 'Lomé', lat: 6.131, lon: 1.222, word: 'Japa', line: 'One border from Lagos. Lomé already knows the plan.' },
	{ a2: 'BJ', name: 'Benin', flag: '🇧🇯', city: 'Cotonou', lat: 6.37, lon: 2.391, word: 'Já pa', line: 'Já pa is Yoruba. Cotonou heard it before the internet did.' },
	{ a2: 'CM', name: 'Cameroon', flag: '🇨🇲', city: 'Douala', lat: 4.051, lon: 9.768, word: 'Bushfalling', line: 'Bushfalling: you go, you hustle, you send something home. Douala nods at japa.' },
	{ a2: 'CD', name: 'DR Congo', flag: '🇨🇩', city: 'Kinshasa', lat: -4.322, lon: 15.307, word: 'The suitcase', line: 'Kinshasa has its own word. The suitcase is the same size.' },
	{ a2: 'ET', name: 'Ethiopia', flag: '🇪🇹', city: 'Addis Ababa', lat: 9.03, lon: 38.74, word: 'The diaspora', line: 'Addis was sending people out long before japa was a word. The ache is old here.' },
	{ a2: 'SO', name: 'Somalia', flag: '🇸🇴', city: 'Mogadishu', lat: 2.046, lon: 45.318, word: 'The diaspora', line: 'In Mogadishu the diaspora is already the family.' },
	{ a2: 'KE', name: 'Kenya', flag: '🇰🇪', city: 'Nairobi', lat: -1.286, lon: 36.817, word: 'Majuu', line: 'Nairobi says majuu: up there, abroad. The group chat still types japa.' },
	{ a2: 'UG', name: 'Uganda', flag: '🇺🇬', city: 'Kampala', lat: 0.347, lon: 32.583, word: 'Japa', line: 'Kampala borrowed japa and kept it. The embassy queue already speaks it.' },
	{ a2: 'TZ', name: 'Tanzania', flag: '🇹🇿', city: 'Dar es Salaam', lat: -6.792, lon: 39.208, word: 'Kuenda ulaya', line: 'Dar says kuenda ulaya: going to Europe. Ulaya, abroad, japa. Same ticket.' },
	{ a2: 'ZM', name: 'Zambia', flag: '🇿🇲', city: 'Lusaka', lat: -15.387, lon: 28.323, word: 'Japa', line: 'Lusaka says japa without blinking. London and Johannesburg both pick up.' },
	{ a2: 'MW', name: 'Malawi', flag: '🇲🇼', city: 'Lilongwe', lat: -13.963, lon: 33.775, word: 'Japa', line: 'Lilongwe stays quiet until the visa thread starts. Then everybody knows.' },
	{ a2: 'ZW', name: 'Zimbabwe', flag: '🇿🇼', city: 'Harare', lat: -17.829, lon: 31.054, word: 'The diaspora', line: 'Harare already lives the diaspora. Japa is just the newer name.' },
	{ a2: 'ZA', name: 'South Africa', flag: '🇿🇦', city: 'Johannesburg', lat: -26.204, lon: 28.047, word: 'Japa', line: 'Joburg is where half the continent lands first, and where plenty still leave from.' }
];

export const KIN_BY_A2: Readonly<Record<string, Kin>> = Object.fromEntries(KIN.map((k) => [k.a2, k]));
export const isKin = (a2: string) => Object.prototype.hasOwnProperty.call(KIN_BY_A2, a2);

/** gold on the globe and the flat map: one family, under Nigeria's flag stripes */
export const KIN_GOLD = '#e2b340';
export const KIN_CLIFF = '#9a7420';
