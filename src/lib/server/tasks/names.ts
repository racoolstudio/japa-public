// Customer, passenger and patient names for task cards (WORK-SPEC §3.4, owner W).
// Server-only. Every name is an ordinary given name, often with the form of address people really use
// ("Aunty", "Mama", "Bros", "Mallam"); none is a public figure, and no first name repeats a named NPC of the
// game (Chioma, Bros Emeka, Ngozi, Shola ...), so a card never looks like a regular when it is not.
// Bump NAMES_VERSION whenever a list changes: it folds into every card's effective version (§6.3), so a
// deploy that changes names retires open tasks cleanly.
import type { City } from '../../game/types.ts';

export const NAMES_VERSION = 2;

export interface Person {
	/** as the card shows it: "Aunty Bisi", "Mr Okafor", "Siobhan" */
	name: string;
	/** hidden from screen readers by the panel */
	emoji: string;
	/** for pronouns in prompts: she / he */
	g: 'f' | 'm';
}

const f = (name: string, emoji: string): Person => ({ name, emoji, g: 'f' });
const m = (name: string, emoji: string): Person => ({ name, emoji, g: 'm' });

export const NAMES: Record<City, Person[]> = {
	// Yoruba, Igbo and Hausa, with the everyday forms of address
	lagos: [
		f('Aunty Bisi', '👩🏾'), f('Iya Tolu', '👵🏾'), f('Sister Ada', '👩🏾'), f('Aunty Funmi', '👩🏾'), f('Mrs Adeyemi', '👩🏾‍💼'),
		f('Mama Chidinma', '👵🏾'), f('Hajia Amina', '🧕🏾'), f('Uzoamaka', '👩🏾'), f('Mama Yemisi', '👵🏾'), f('Aunty Ifeoma', '👩🏾'),
		f('Halima', '🧕🏾'), f('Iya Sade', '👵🏾'), f('Busayo', '👩🏾'), f('Chiamaka', '👩🏾'), f('Mrs Okonkwo', '👩🏾‍💼'),
		f('Aunty Toyin', '👩🏾'), f('Folake', '👩🏾'), f('Mama Ebuka', '👵🏾'), f('Adaugo', '👩🏾'), f('Omolara', '👩🏾'),
		f('Aunty Nneka', '👩🏾'), f('Rukayat', '🧕🏾'),
		m('Oga Chinedu', '👨🏾'), m('Baba Sola', '👴🏾'), m('Alhaji Musa', '👳🏾‍♂️'), m('Mr Okafor', '👨🏾‍💼'), m('Uncle Segun', '👨🏾'),
		m('Bros Kunle', '👨🏾'), m('Chief Adebayo', '👴🏾'), m('Mallam Sani', '👳🏾‍♂️'), m('Ibrahim', '👨🏾'), m('Femi', '👨🏾'),
		m('Ifeanyi', '👨🏾'), m('Oga Biodun', '👨🏾'), m('Dayo', '👨🏾'), m('Sunday', '👨🏾'), m('Mr Ogunleye', '👨🏾‍💼'),
		m('Yusuf', '👨🏾'), m('Obinna', '👨🏾'), m('Kelechi', '👨🏾'), m('Baba Wale', '👴🏾'), m('Uncle Gbenga', '👨🏾'),
		m('Chukwuma', '👨🏾'), m('Lanre', '👨🏾')
	],
	// the capital's mix: Hausa, Tiv, Idoma, Igbo, Yoruba and everyone who came for government work
	abuja: [
		f('Hajia Halima', '🧕🏾'), f('Aisha', '🧕🏾'), f('Fatima', '🧕🏾'), f('Hauwa', '🧕🏾'), f('Comfort', '👩🏾'),
		f('Mrs Okoye', '👩🏾‍💼'), f('Hadiza', '🧕🏾'), f('Rakiya', '🧕🏾'), f('Mercy', '👩🏾'), f('Aunty Ladi', '👩🏾'),
		f('Ene', '👩🏾'), f('Mrs Akpan', '👩🏾‍💼'), f('Zara', '🧕🏾'), f('Mama Joy', '👵🏾'), f('Hannatu', '👩🏾'),
		f('Doosuur', '👩🏾'), f('Mrs Adamu', '👩🏾‍💼'), f('Kemisola', '👩🏾'), f('Aunty Patience', '👩🏾'), f('Maryam', '🧕🏾'),
		f('Nafisa', '🧕🏾'), f('Ojoma', '👩🏾'),
		m('Mallam Garba', '👳🏾‍♂️'), m('Alhaji Bello', '👳🏾‍♂️'), m('Yakubu', '👨🏾'), m('Usman', '👨🏾'), m('Mr Danjuma', '👨🏾‍💼'),
		m('Abubakar', '👨🏾'), m('Nuhu', '👨🏾'), m('Tersoo', '👨🏾'), m('Doofan', '👨🏾'), m('Ahmed', '👨🏾'),
		m('Kabiru', '👨🏾'), m('Oga Peter', '👨🏾'), m('Mr Eze', '👨🏾‍💼'), m('Baba Audu', '👴🏾'), m('Shehu', '👨🏾'),
		m('Uncle Ochai', '👨🏾'), m('Mr Bassey', '👨🏾‍💼'), m('Lawal', '👨🏾'), m('Aliyu', '👨🏾'), m('Chief Ogbole', '👴🏾'),
		m('Danladi', '👨🏾'), m('Sylvester', '👨🏾')
	],
	// Port Harcourt: Ijaw, Kalabari, Ikwerre, Okrika and Igbo
	ph: [
		f('Ebiere', '👩🏾'), f('Preye', '👩🏾'), f('Ibiba', '👩🏾'), f('Boma', '👩🏾'), f('Mama Tari', '👵🏾'),
		f('Ibiye', '👩🏾'), f('Mrs Amadi', '👩🏾‍💼'), f('Chinyere', '👩🏾'), f('Aunty Soye', '👩🏾'), f('Ebiye', '👩🏾'),
		f('Mrs Wokoma', '👩🏾‍💼'), f('Adaeze', '👩🏾'), f('Mama Ibim', '👵🏾'), f('Tamara', '👩🏾'), f('Nimi', '👩🏾'),
		f('Aunty Chinwe', '👩🏾'), f('Ayebaemi', '👩🏾'), f('Ndidi', '👩🏾'), f('Mrs Dagogo', '👩🏾‍💼'), f('Owanate', '👩🏾'),
		f('Sotonye', '👩🏾'), f('Iyowuna', '👩🏾'),
		m('Tonye', '👨🏾'), m('Tari', '👨🏾'), m('Soala', '👨🏾'), m('Mr Ihunwo', '👨🏾‍💼'), m('Oga Nnamdi', '👨🏾'),
		m('Ebikeme', '👨🏾'), m('Perebo', '👨🏾'), m('Mr Nwala', '👨🏾‍💼'), m('Chief Briggs', '👴🏾'), m('Ifeanyi', '👨🏾'),
		m('Pa Jumbo', '👴🏾'), m('Telema', '👨🏾'), m('Kalada', '👨🏾'), m('Obuma', '👨🏾'), m('Bros Ebi', '👨🏾'),
		m('Mr George', '👨🏾‍💼'), m('Opubo', '👨🏾'), m('Kelechi', '👨🏾'), m('Uncle Tamuno', '👨🏾'), m('Ibinabo', '👨🏾'),
		m('Ebiowei', '👨🏾'), m('Godspower', '👨🏾')
	],
	// south London: English, Irish, Caribbean, West African, South Asian, Polish
	london: [
		f('Mrs Haverstock', '👵🏻'), f('Margaret', '👵🏻'), f('Siobhan', '👩🏻'), f('Aaliyah', '👩🏽'), f('Mrs Begum', '🧕🏽'),
		f('Chloe', '👩🏼'), f('Abena', '👩🏿'), f('Sinead', '👩🏻'), f('Bernadette', '👵🏼'), f('Kezia', '👩🏾'),
		f('Grace', '👩🏿'), f('Agnieszka', '👩🏼'), f('Pauline', '👵🏾'), f('Yasmin', '👩🏽'), f('Nadia', '👩🏽'),
		f('Harriet', '👩🏼'), f('Beverley', '👩🏾'), f('Mrs Ogundipe-Ward', '👩🏾‍💼'), f('Jade', '👩🏻'), f('Funmi', '👩🏾'),
		f('Mrs Kowal', '👵🏼'), f('Lorraine', '👩🏼'),
		m('Mr Dunn', '👴🏻'), m('Mr Okafor-Hughes', '👴🏾'), m('Dave', '👨🏻'), m('Kwame', '👨🏿'), m('Mr Hussain', '👨🏽‍💼'),
		m('Gary', '👨🏼'), m('Tomasz', '👨🏼'), m('Jordan', '👨🏾'), m('Callum', '👨🏻'), m('Raj', '👨🏽'),
		m('Delroy', '👴🏾'), m('Mr Fletcher', '👴🏻'), m('Mo', '👨🏽'), m('Kofi', '👨🏿'), m('Tyrone', '👨🏾'),
		m('Ollie', '👨🏼'), m('Winston', '👴🏿'), m('Mr Brennan', '👨🏻‍💼'), m('Sanjay', '👨🏽'), m('Femi', '👨🏾'),
		m('Connor', '👨🏻'), m('Mr Osei', '👨🏿‍💼')
	],
	// Toronto: about half the city born abroad
	toronto: [
		f('Jasmeet', '👩🏽'), f('Mei', '👩🏻'), f('Brittany', '👩🏼'), f('Chantal', '👩🏻'), f('Fatuma', '🧕🏿'),
		f('Anika', '👩🏽'), f('Natalia', '👩🏼'), f('Mrs Nguyen', '👵🏻'), f('Ayesha', '🧕🏽'), f('Nicole', '👩🏾'),
		f('Jessica', '👩🏼'), f('Oksana', '👩🏼'), f('Shanice', '👩🏾'), f('Ijeoma', '👩🏿'), f('Yetunde', '👩🏾'),
		f('Mrs Tremblay', '👵🏻'), f('Gurpreet', '👩🏽'), f('Lina', '👩🏻'), f('Mrs Fernandes', '👩🏽‍💼'), f('Kayla', '👩🏼'),
		f('Tenzin', '👩🏻'), f('Rosa', '👵🏽'),
		m('Mr Kowalski', '👴🏼'), m('Wei', '👨🏻'), m('Kevin', '👨🏻'), m('Tyler', '👨🏼'), m('Liam', '👨🏼'),
		m('Marc-André', '👨🏻'), m('Kwabena', '👨🏿'), m('Abdi', '👨🏿'), m('Hamid', '👨🏽'), m('Kenji', '👨🏻'),
		m('Raymond', '👴🏾'), m('Darnell', '👨🏾'), m('Ryan', '👨🏼'), m('Carlos', '👨🏽'), m('Bilal', '👨🏽'),
		m('Kayode', '👨🏾'), m('Mr Singh', '👳🏽‍♂️'), m('Matteo', '👨🏻'), m('Arjun', '👨🏽'), m('Mr Ferreira', '👴🏽'),
		m('Jamie', '👨🏻'), m('Ikenna', '👨🏿')
	],
	// Houston: Texan, Mexican, Vietnamese, Nigerian and everyone else on the Southwest side
	houston: [
		f('Mrs Delgado', '👵🏽'), f('Ms Johnson', '👩🏾'), f('Lupe', '👩🏽'), f('Marisol', '👩🏽'), f('Tammy', '👩🏼'),
		f('Thuy', '👩🏻'), f('Ana', '👩🏽'), f('Keisha', '👩🏾'), f('Brenda', '👵🏼'), f('Jolene', '👩🏼'),
		f('Imani', '👩🏿'), f('Aisha', '🧕🏾'), f('Mrs Nwosu', '👵🏾'), f('Priyanka', '👩🏽'), f('Crystal', '👩🏾'),
		f('Miss Earline', '👵🏿'), f('Becky', '👩🏼'), f('Linh', '👩🏻'), f('Adaobi', '👩🏿'), f('Gabriela', '👩🏽'),
		f('Shonda', '👩🏾'), f('Mrs Patterson', '👵🏼'),
		m('Ricky', '👨🏽'), m('DeShawn', '👨🏾'), m('Earl', '👴🏼'), m('Hank', '👨🏼'), m('Duc', '👨🏻'),
		m('Juan Carlos', '👨🏽'), m('Darnell', '👨🏾'), m('Mr Patterson', '👴🏼'), m('Cody', '👨🏼'), m('Tyrell', '👨🏿'),
		m('Omar', '👨🏽'), m('Chukwudi', '👨🏿'), m('Raj', '👨🏽'), m('Javier', '👨🏽'), m('Travis', '👨🏼'),
		m('Mr Tran', '👴🏻'), m('Dwayne', '👨🏾'), m('Wyatt', '👨🏼'), m('Obiora', '👨🏿'), m('Luis', '👨🏽'),
		m('Mr Boudreaux', '👴🏼'), m('Ahmad', '👨🏽')
	]
};

/** an entry of `list` chosen by the secret stream `r` under `label` */
export function pickFrom<T>(r: (label: string) => number, label: string, list: readonly T[]): T {
	return list[Math.min(list.length - 1, Math.floor(r(label) * list.length))];
}

/** a customer for this city, chosen by the secret stream (the Dress's `name` and W's cards use it) */
export function pickPerson(city: City, r: (label: string) => number, label: string): Person {
	return pickFrom(r, 'name:' + label, NAMES[city]);
}

export function pickName(city: City, r: (label: string) => number, label: string): string {
	return pickPerson(city, r, label).name;
}

/** two or more different people from one city (for `first` cards and tables), in a stable order */
export function pickPeople(city: City, r: (label: string) => number, label: string, n: number): Person[] {
	const list = NAMES[city];
	const start = Math.floor(r('names:' + label) * list.length);
	// a stride coprime with the list length, so n picks walk the list without repeating
	const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
	let stride = 1 + Math.floor(r('stride:' + label) * (list.length - 1));
	while (gcd(stride, list.length) !== 1) stride++;
	const out: Person[] = [];
	for (let i = 0; out.length < n && i < list.length * 2; i++) {
		const p = list[(start + i * stride) % list.length];
		if (!out.includes(p)) out.push(p);
	}
	return out;
}

/** she / he, her / his, her / him */
export const pron = (p: Pick<Person, 'g'>) =>
	p.g === 'f' ? { she: 'she', She: 'She', her: 'her', Her: 'Her', him: 'her' } : { she: 'he', She: 'He', her: 'his', Her: 'His', him: 'him' };
