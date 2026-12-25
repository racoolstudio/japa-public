import type { City, Currency, Dest, Route, StartKey, Status } from './types';
import { HOME_ITEMS, LEGACY_KEYS } from './home.ts';
/** The Japa Home catalog (HOME-SPEC §3): items, paints, floors, prices, HOME constants. home.ts imports types only. */
export * from './home.ts';
/** Japa Houses (PROPERTY-SPEC §2): leases, landlords and (phase 1b/1c) the property catalog. property.ts imports types only. */
export * from './property.ts';

/** Money is stored in minor units. Config is written in major units. */
export const M = (x: number) => Math.round(x * 100);

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

export const TIME = {
	energyPerMin: 1 / 2,
	bellePerMin: -1 / 10,
	vibesPerMin: -1 / 60,
	pressurePerMinNg: 1 / 60,
	/** +29 a day: three calls home (−10 each) keep a player with no asks under 80 */
	pressurePerMinAbroad: 1 / 50,
	hungryBelow: 20,
	pressureStallsVibesAbove: 80,
	/** above pressureStallsVibesAbove, vibes fall this much faster (was ×2: two paid outings a day just to keep working) */
	pressureVibesDecay: 1.25,
	/** max elapsed time applied in one tick (prevents overflow on long absence) */
	maxTickMs: 14 * DAY
};

export const STARTS: Record<
	StartKey,
	{ name: string; weight: number; cash: number; blurb: string; energyCapBonus: number; pressure: number; visaBonus: number; /** paid every Saturday in Nigeria until your first visa application */ allowance: number }
> = {
	uncle: {
		name: 'Uncle in Canada',
		weight: 25,
		cash: M(120_000),
		// the welcome card shows two lines on a phone: the numbers first, under ~95 characters (release look review)
		blurb: 'Brampton uncle: +15 on every visa decision and one ₦300,000 loan. He will mention it forever.',
		energyCapBonus: 0,
		pressure: 10,
		visaBonus: 15,
		allowance: 0
	},
	hustler: {
		name: 'Hustler',
		weight: 55,
		cash: M(30_000),
		blurb: 'No uncle, no daddy: a ₦60,000 microfinance loan, ₦12,000 back every Saturday. +10 max energy.',
		energyCapBonus: 10,
		pressure: 0,
		visaBonus: 0,
		allowance: 0
	},
	trustfund: {
		name: 'Trust fund',
		weight: 20,
		cash: M(600_000),
		blurb: 'Daddy pays ₦40,000 a week until you apply for a visa. Family pressure starts at 40.',
		energyCapBonus: 0,
		pressure: 40,
		visaBonus: 0,
		allowance: M(40_000)
	}
};

export const CURRENCY: Record<Currency, { symbol: string; name: string }> = {
	NGN: { symbol: '₦', name: 'naira' },
	GBP: { symbol: '£', name: 'pounds' },
	CAD: { symbol: 'C$', name: 'Canadian dollars' },
	USD: { symbol: '$', name: 'dollars' }
};

export const DESTS: Record<
	Dest,
	{ name: string; flag: string; city: City; cityName: string; currency: Currency; visaName: Record<Route, string>; offerName: Record<Route, string> }
> = {
	uk: {
		name: 'United Kingdom',
		flag: '🇬🇧',
		city: 'london',
		cityName: 'London',
		currency: 'GBP',
		visaName: { study: 'Student visa', work: 'Skilled Worker visa' },
		offerName: { study: 'CAS from a university', work: 'Certificate of Sponsorship' }
	},
	ca: {
		name: 'Canada',
		flag: '🇨🇦',
		city: 'toronto',
		cityName: 'Toronto',
		currency: 'CAD',
		visaName: { study: 'Study permit', work: 'Express Entry PR' },
		offerName: { study: 'Letter of Acceptance', work: 'Invitation to Apply' }
	},
	us: {
		name: 'United States',
		flag: '🇺🇸',
		city: 'houston',
		cityName: 'Houston',
		currency: 'USD',
		visaName: { study: 'F-1 visa', work: 'H-1B visa' },
		offerName: { study: 'I-20 from a university', work: 'H-1B selection' }
	}
};

/** Base naira per unit on launch day and at the start of every FX cycle. */
export const FX_BASE: Record<Exclude<Currency, 'NGN'>, number> = { GBP: 2000, CAD: 1100, USD: 1550 };
export const FX_EPOCH = Date.UTC(2026, 9, 1);
export const FX_DAILY_DECAY = 0.0025;
/**
 * The naira weakens FX_DAILY_DECAY a day, compounding, for `weakDays`; then the central bank "defends the naira" and it
 * climbs back to FX_BASE over the remaining days, and the cycle starts again (peak +6.7 %). Every run (two to
 * four weeks) still races a falling naira, but the trend no longer compounds over the live game's lifetime:
 * with a trend counted from launch, a player who started a year later needed 23-27 greedy days to japa instead
 * of 14 (Nigerian pay is fixed in naira, visa, proof of funds and ticket are not), 47-50 two years in, and
 * every naira ask, rent and score drifted with it (release balance review, fx-drift).
 */
export const FX_CYCLE = { days: 28, weakDays: 26 };

/** a shift is a real-time commitment; pay lands when it ends */
/** The Hustler start comes with a LAPO loan: cash now, ₦12,000 every Saturday until ₦72,000 is paid. */
export const LOAN = { cash: M(60_000), owed: M(72_000), weekly: M(12_000) };
export const SHIFT = { ms: 12 * MIN, earlyPenalty: 0.2, goodVibesBonus: 0.1, dirtyPenalty: 0.1 };
export const PROMOTE_AFTER = [8, 20, 40, 70, Infinity];
/** exportable careers climb faster: they are the japa engine, and the paywall in front of them is high already */
export const PROMOTE_AFTER_CAREER = [6, 12, 20, 30, Infinity];
export const PROMOTE_MIN_VIBES = 50;
export const WORK_MIN_VIBES = 30;

export type SkillKey = 'cooking' | 'charisma' | 'fitness' | 'coding' | 'music' | 'hustle' | 'dance' | 'comedy' | 'photography';
export const SKILLS: Record<SkillKey, { name: string; emoji: string }> = {
	cooking: { name: 'Cooking', emoji: '🍳' },
	charisma: { name: 'Charisma', emoji: '🗣️' },
	fitness: { name: 'Fitness', emoji: '💪' },
	coding: { name: 'Coding', emoji: '💻' },
	music: { name: 'Music', emoji: '🎵' },
	hustle: { name: 'Hustle', emoji: '🔥' },
	dance: { name: 'Dance', emoji: '🕺' },
	comedy: { name: 'Comedy', emoji: '😂' },
	photography: { name: 'Photography', emoji: '📸' }
};
export const SKILL_POINTS_PER_LEVEL = 8;
export const SKILL_PAY_BONUS = 0.03;
export const SKILL_MAX_LEVEL = 10;

export interface JobDef {
	name: string;
	emoji: string;
	skill: SkillKey;
	city: 'lagos' | 'abuja' | 'ph';
	/** place id on the city map where the shifts happen */
	place: string;
	/** random extra on top of the level's pay (tips, surges, viral days) */
	payVar?: number;
	energy: number;
	minVibes?: number;
	needs?: string[];
	exportable?: boolean;
	/** the career family abroad (ABROAD_JOBS career key) when it differs from the job key: abjNurse works as a 'nurse' */
	exportAs?: string;
	blurb: string;
	levels: { title: string; pay: number }[];
}

/** Career families that work abroad, and how the copy names them ("a nursing background"). */
export const EXPORT_CAREERS: Record<string, string> = { techbro: 'tech', nurse: 'nursing', accountant: 'accounting', oil: 'oil and gas' };

const ladder = (titles: string[], pays: number[]) => titles.map((title, i) => ({ title, pay: M(pays[i]) }));

/** Lagos careers. Five titled levels each, like a real hustle. */
export const NG_JOBS: Record<string, JobDef> = {
	okada: { name: 'Okada rider', emoji: '🏍️', city: 'lagos', skill: 'hustle', place: 'ojuelegba', payVar: M(4_000), energy: 25, blurb: 'Fast money, fast everything. Surge fares when it rains. Watch for task force.', levels: ladder(['Okada rider', 'Keke driver', 'Danfo driver', 'Ride-hail driver', 'Fleet owner'], [4_000, 6_000, 9_000, 14_000, 21_000]) },
	pos: { name: 'POS agent', emoji: '💳', city: 'lagos', skill: 'hustle', place: 'ojuelegba', energy: 20, blurb: 'Cash is king and you are the king\'s cashier. Network down again.', levels: ladder(['POS agent', 'Agent with two machines', 'Kiosk owner', 'Agent network boss', 'Fintech "founder"'], [5_000, 6_500, 8_800, 12_000, 17_000]) },
	trader: { name: 'Market trader', emoji: '🧺', city: 'lagos', skill: 'hustle', place: 'balogun', payVar: M(3_000), energy: 25, blurb: 'Oja Nla. Shout louder than the next stall. Some market days are better than others.', levels: ladder(['Apprentice', 'Stall boy', 'Stall owner', 'Line chairman', 'Alhaja/Alhaji of the market'], [5_500, 7_500, 10_500, 15_000, 21_000]) },
	waiter: { name: 'Hotel waiter', emoji: '🍽️', city: 'lagos', skill: 'charisma', place: 'ekoHotel', energy: 25, minVibes: 30, blurb: 'Tips in dollars if the table is Nepo. Usually not.', levels: ladder(['Waiter', 'Senior waiter', 'Bar supervisor', 'Restaurant manager', 'F&B director'], [5_500, 7_500, 10_500, 15_000, 22_000]) },
	chef: { name: 'Chef', emoji: '🍳', city: 'lagos', skill: 'cooking', place: 'buka', energy: 30, blurb: 'Start washing plates at the buka. Cook your way to celebrity chef.', levels: ladder(['Dishwasher', 'Line cook', 'Sous chef', 'Head chef', 'Celebrity chef'], [6_000, 9_000, 14_000, 22_000, 36_000]) },
	stylist: { name: 'Hair stylist', emoji: '💇🏾‍♀️', city: 'lagos', skill: 'hustle', place: 'salon', energy: 25, minVibes: 35, blurb: 'Braids, wigs, gist. The salon knows everything before the timeline.', levels: ladder(['Salon assistant', 'Junior stylist', 'Braiding pro', 'Salon manager', 'Salon boss'], [6_000, 9_000, 14_000, 21_000, 34_000]) },
	teacher: { name: 'Teacher', emoji: '📝', city: 'lagos', skill: 'charisma', place: 'unilag', energy: 25, blurb: 'Salary is late. The students are not.', levels: ladder(['Teaching assistant', 'Tutor', 'Lecturer II', 'Senior lecturer', 'Professor'], [7_000, 9_500, 13_500, 19_000, 28_000]) },
	lifeguard: { name: 'Beach lifeguard', emoji: '🏖️', city: 'lagos', skill: 'fitness', place: 'elegushi', energy: 25, blurb: 'Whistle, sunglasses, and a horse that is not yours.', levels: ladder(['Beach boy', 'Lifeguard', 'Senior lifeguard', 'Beach manager', 'Beach owner\'s friend'], [5_000, 6_800, 9_200, 13_000, 18_000]) },
	bouncer: { name: 'Club bouncer', emoji: '🦍', city: 'lagos', skill: 'fitness', place: 'quilox', energy: 35, blurb: 'Not on the list. You decide who is on the list.', levels: ladder(['Door boy', 'Bouncer', 'Head of security', 'VIP security', 'The guy who knows everyone'], [7_000, 9_500, 13_000, 18_500, 26_000]) },
	dj: { name: 'DJ', emoji: '🎧', city: 'lagos', skill: 'music', place: 'quilox', payVar: M(6_000), energy: 30, minVibes: 40, needs: ['decks'], blurb: 'Open decks at the club. Spin your way to Afrobeats giant.', levels: ladder(['Open-decks newbie', 'Resident DJ', 'Club headliner', 'Festival DJ', 'Afrobeats giant'], [8_000, 14_000, 24_000, 40_000, 70_000]) },
	presenter: { name: 'Radio presenter', emoji: '📻', city: 'lagos', skill: 'comedy', place: 'radio', energy: 25, minVibes: 45, blurb: 'Morning drive. Traffic updates and bad jokes.', levels: ladder(['Intern', 'Traffic voice', 'Mid-day host', 'Drive-time host', 'The voice of Lagos'], [8_000, 11_000, 16_000, 24_000, 38_000]) },
	banker: { name: 'Banker', emoji: '🏦', city: 'lagos', skill: 'charisma', place: 'marina', energy: 25, minVibes: 40, blurb: '"Your call is important to us." Marina, 8 to 5, shouting.', levels: ladder(['Customer care', 'Teller', 'Relationship officer', 'Branch manager', 'Regional head'], [9_000, 12_000, 17_000, 25_000, 40_000]) },
	creator: { name: 'Content creator', emoji: '📱', city: 'lagos', skill: 'comedy', place: 'home', payVar: M(18_000), energy: 20, needs: ['phone'], blurb: 'Some days a skit goes viral. Most days your mum asks when you will get a real job.', levels: ladder(['Skit maker', 'Micro-influencer', 'Brand deals', 'Verified', 'Owner of a Range'], [6_000, 9_000, 14_000, 22_000, 36_000]) },
	accountant: { name: 'Accountant', emoji: '📊', city: 'lagos', skill: 'charisma', place: 'marina', energy: 25, needs: ['ican'], exportable: true, blurb: 'Big 4 wannabe. Exportable: Canada loves accountants.', levels: ladder(['Audit trainee', 'Associate', 'Senior associate', 'Manager', 'Partner'], [14_000, 19_000, 26_000, 36_000, 52_000]) },
	nurse: { name: 'Nurse', emoji: '🩺', city: 'lagos', skill: 'fitness', place: 'hospital', energy: 30, needs: ['nursingLicense'], exportable: true, blurb: 'Hospitals abroad are already waiting for you. Exportable.', levels: ladder(['Student nurse', 'Staff nurse', 'Senior nurse', 'Charge nurse', 'Matron'], [12_000, 16_000, 22_000, 30_000, 42_000]) },
	lawyer: { name: 'Lawyer', emoji: '⚖️', city: 'lagos', skill: 'charisma', place: 'highCourt', energy: 25, minVibes: 40, needs: ['lawSchool'], blurb: 'Igbosere. Adjourned till further notice.', levels: ladder(['Pupil', 'Associate', 'Senior associate', 'Partner', 'SAN'], [13_000, 18_000, 26_000, 38_000, 60_000]) },
	techbro: { name: 'Tech bro', emoji: '💻', city: 'lagos', skill: 'coding', place: 'yabaHub', energy: 30, needs: ['bootcamp', 'laptop'], exportable: true, blurb: 'Remote job, dollar salary, strong online opinions. Exportable.', levels: ladder(['Intern', 'Junior dev', 'Mid-level dev', 'Senior dev', 'CTO of a startup'], [20_000, 26_000, 34_000, 46_000, 62_000]) },
	// Abuja
	abjKeke: { name: 'Keke rider', emoji: '🛺', city: 'abuja', skill: 'fitness', place: 'gwagwalada', payVar: M(3_000), energy: 25, blurb: 'Gwagwalada to Area 1. The road is good, the passengers are not.', levels: ladder(['Keke rider', 'Two kekes', 'Keke fleet', 'Park chairman', 'Transport union boss'], [4_500, 6_500, 9_500, 14_000, 20_000]) },
	abjTrader: { name: 'Wuse Market trader', emoji: '🧺', city: 'abuja', skill: 'hustle', place: 'wuse', energy: 30, blurb: 'Kilishi, fabric, phone accessories. Everybody\'s customer is a civil servant.', levels: ladder(['Apprentice', 'Stall boy', 'Stall owner', 'Line chairman', 'Alhaji of Wuse'], [5_500, 7_000, 9_500, 13_500, 19_000]) },
	abjTea: { name: 'Mai Shayi', emoji: '🍵', city: 'abuja', skill: 'cooking', place: 'secretariat', energy: 25, blurb: 'Tea, bread, egg, and the gist of every ministry.', levels: ladder(['Mai Shayi', 'Mai Shayi with two kettles', 'Tea kiosk', 'Canteen owner', 'Catering contractor'], [4_000, 5_500, 7_500, 11_000, 16_500]) },
	abjCivil: { name: 'Civil servant', emoji: '🏛️', city: 'abuja', skill: 'charisma', place: 'secretariat', energy: 20, minVibes: 30, blurb: 'Grade Level 8. Files move when they are "followed up".', levels: ladder(['Grade Level 8', 'Senior officer', 'Assistant director', 'Deputy director', 'Permanent Secretary'], [8_000, 10_500, 14_500, 21_000, 34_000]) },
	abjContract: { name: 'Contract chaser', emoji: '📁', city: 'abuja', skill: 'charisma', place: 'secretariat', payVar: M(40_000), energy: 30, minVibes: 50, blurb: 'Know someone who knows someone. Most days nothing. Some days a supply contract for 400 chairs.', levels: ladder(['Follow-up boy', 'Consultant', 'Contractor', 'Big contractor', 'Chairman of a company that supplies'], [3_000, 5_000, 8_000, 12_000, 20_000]) },
	abjWaiter: { name: 'Lounge waiter', emoji: '🍽️', city: 'abuja', skill: 'charisma', place: 'maitama', energy: 25, minVibes: 30, blurb: 'Maitama. The tips are in dollars when the table is a senator\'s son.', levels: ladder(['Waiter', 'Senior waiter', 'Bar supervisor', 'Lounge manager', 'Lounge owner\'s friend'], [6_000, 8_000, 11_000, 16_000, 24_000]) },
	abjBanker: { name: 'Banker', emoji: '🏦', city: 'abuja', skill: 'charisma', place: 'cbd', energy: 25, minVibes: 40, blurb: 'Central Business District. Everyone is "in finance".', levels: ladder(['Customer care', 'Teller', 'Relationship officer', 'Branch manager', 'Regional head'], [9_000, 12_000, 17_000, 25_000, 40_000]) },
	abjAccountant: { name: 'Accountant', emoji: '📊', city: 'abuja', skill: 'charisma', place: 'cbd', energy: 25, needs: ['ican'], exportable: true, exportAs: 'accountant', blurb: 'Audit for ministries. Exportable.', levels: ladder(['Audit trainee', 'Associate', 'Senior associate', 'Manager', 'Partner'], [14_000, 19_000, 26_000, 36_000, 52_000]) },
	abjNurse: { name: 'Nurse', emoji: '🩺', city: 'abuja', skill: 'fitness', place: 'abjHospital', energy: 30, needs: ['nursingLicense'], exportable: true, exportAs: 'nurse', blurb: 'Gwagwalada teaching hospital. Exportable.', levels: ladder(['Student nurse', 'Staff nurse', 'Senior nurse', 'Charge nurse', 'Matron'], [12_000, 16_000, 22_000, 30_000, 42_000]) },
	abjTech: { name: 'Tech bro', emoji: '💻', city: 'abuja', skill: 'coding', place: 'ventures', energy: 30, needs: ['bootcamp', 'laptop'], exportable: true, exportAs: 'techbro', blurb: 'Founders Lawn. Govtech, they call it. Exportable.', levels: ladder(['Intern', 'Junior dev', 'Mid-level dev', 'Senior dev', 'CTO of a govtech'], [20_000, 26_000, 34_000, 46_000, 62_000]) },
	abjPresenter: { name: 'Radio presenter', emoji: '📻', city: 'abuja', skill: 'comedy', place: 'asoRadio', energy: 25, minVibes: 45, blurb: 'Greenbelt Radio. Traffic report: there is no traffic.', levels: ladder(['Intern', 'Traffic voice', 'Mid-day host', 'Drive-time host', 'The voice of the capital'], [8_000, 11_000, 16_000, 24_000, 38_000]) },
	// Port Harcourt
	phTrader: { name: 'Creek Road trader', emoji: '🧺', city: 'ph', skill: 'hustle', place: 'creekRoad', energy: 30, blurb: 'Periwinkle, crayfish, okrika. Shout in three languages.', levels: ladder(['Apprentice', 'Stall boy', 'Stall owner', 'Line chairman', 'Madam of Creek Road'], [5_500, 7_000, 9_500, 13_500, 19_000]) },
	phFerry: { name: 'Ferry worker', emoji: '⛴️', city: 'ph', skill: 'fitness', place: 'bonny', energy: 30, blurb: 'Bonny boat. Life jacket is "for the picture".', levels: ladder(['Deck boy', 'Ticket boy', 'Boat captain', 'Two boats', 'Jetty chairman'], [5_000, 6_500, 9_000, 13_000, 18_500]) },
	phBole: { name: 'Bole seller', emoji: '🍌', city: 'ph', skill: 'cooking', place: 'boleSpot', energy: 25, blurb: 'Bole and fish with the pepper sauce that ends friendships.', levels: ladder(['Fire boy', 'Bole seller', 'Bole and fish', 'Bole franchise', 'Bole festival headliner'], [5_000, 7_000, 10_000, 15_000, 22_000]) },
	phSecurity: { name: 'Mall security', emoji: '🦍', city: 'ph', skill: 'fitness', place: 'phMall', energy: 35, blurb: 'Garden Row Mall. Check bags, check attitude.', levels: ladder(['Guard', 'Senior guard', 'Supervisor', 'Head of security', 'Security company owner'], [6_500, 8_500, 11_500, 16_000, 23_000]) },
	phWaiter: { name: 'Lounge waiter', emoji: '🍽️', city: 'ph', skill: 'charisma', place: 'rumuola', energy: 25, minVibes: 30, blurb: 'GRA lounge. Oil money tips on Fridays.', levels: ladder(['Waiter', 'Senior waiter', 'Bar supervisor', 'Lounge manager', 'Lounge owner\'s friend'], [6_000, 8_000, 11_000, 16_000, 24_000]) },
	phDj: { name: 'DJ', emoji: '🎧', city: 'ph', skill: 'music', place: 'rumuola', payVar: M(6_000), energy: 30, minVibes: 40, needs: ['decks'], blurb: 'GRA Fridays. Big stars come from here; the bar is high.', levels: ladder(['Open-decks newbie', 'Resident DJ', 'Club headliner', 'Festival DJ', 'Garden City giant'], [8_000, 14_000, 24_000, 40_000, 70_000]) },
	phOil: { name: 'Oil & gas', emoji: '🛢️', city: 'ph', skill: 'fitness', place: 'oilBase', energy: 35, needs: ['safetyCert'], exportable: true, exportAs: 'oil', blurb: 'Trans Amadi. Offshore rotation, 28 days on. Houston is waiting. Exportable.', levels: ladder(['Trainee', 'Rig technician', 'Field engineer', 'Operations lead', 'Country manager'], [25_000, 32_000, 42_000, 56_000, 75_000]) },
	phNurse: { name: 'Nurse', emoji: '🩺', city: 'ph', skill: 'fitness', place: 'upth', energy: 30, needs: ['nursingLicense'], exportable: true, exportAs: 'nurse', blurb: 'Creekside Teaching Hospital. Exportable.', levels: ladder(['Student nurse', 'Staff nurse', 'Senior nurse', 'Charge nurse', 'Matron'], [12_000, 16_000, 22_000, 30_000, 42_000]) },
	phTech: { name: 'Tech bro', emoji: '💻', city: 'ph', skill: 'coding', place: 'phHub', energy: 30, needs: ['bootcamp', 'laptop'], exportable: true, exportAs: 'techbro', blurb: 'Remote job, dollar salary, NEPA permitting. Exportable.', levels: ladder(['Intern', 'Junior dev', 'Mid-level dev', 'Senior dev', 'CTO of a startup'], [20_000, 26_000, 34_000, 46_000, 62_000]) },
	phAccountant: { name: 'Accountant', emoji: '📊', city: 'ph', skill: 'charisma', place: 'phGra', energy: 25, needs: ['ican'], exportable: true, exportAs: 'accountant', blurb: 'Oil-servicing company books. Exportable.', levels: ladder(['Audit trainee', 'Associate', 'Senior associate', 'Manager', 'Partner'], [14_000, 19_000, 26_000, 36_000, 52_000]) },
};

export interface ShopItem {
	name: string;
	price: number;
	blurb: string;
	phase: 'ng' | 'abroad' | 'any';
	cities?: City[];
	/** place ids where it is sold */
	shop: string[];
}

export const ITEMS: Record<string, ShopItem> = {
	phone: { name: 'Smartphone with a good camera', price: M(120_000), blurb: 'Unlocks content creation. Also unlocks debt.', phase: 'ng', shop: ['computerVillage', 'wuse', 'phMall'] },
	ican: { name: 'Accountancy certification', price: M(60_000), blurb: 'Unlocks accountant jobs.', phase: 'ng', shop: ['marina', 'cbd', 'phGra'] },
	insurance: { name: 'Health insurance (4 weeks)', price: M(40_000), blurb: 'An HMO card. Clinics are covered; the queue is not. 🛡️', phase: 'ng', shop: ['hospital', 'abjHospital', 'upth'] },
	nursingLicense: { name: 'Nursing council licence', price: M(80_000), blurb: 'Unlocks nursing. The exportable one.', phase: 'ng', shop: ['hospital', 'abjHospital', 'upth'] },
	bootcamp: { name: 'Coding bootcamp (12 weeks)', price: M(100_000), blurb: 'HTML, CSS, and a profile banner.', phase: 'ng', shop: ['yabaHub', 'ventures', 'phHub'] },
	laptop: { name: 'Used laptop (tokunbo)', price: M(180_000), blurb: 'Battery says 100 %. It is lying.', phase: 'ng', shop: ['computerVillage', 'wuse', 'phMall'] },
	decks: { name: 'DJ controller', price: M(90_000), blurb: 'Unlocks the DJ booth. The brand name is a sticker.', phase: 'ng', shop: ['computerVillage', 'shrine', 'wuse', 'phMall'] },
	lawSchool: { name: 'Law school call to bar', price: M(220_000), blurb: 'Unlocks the courthouse. Wig included.', phase: 'ng', shop: ['highCourt'] },
	safetyCert: { name: 'Offshore safety certificate (BOSIET)', price: M(180_000), blurb: 'Unlocks oil & gas. Includes the helicopter-crash-in-a-pool training.', phase: 'ng', shop: ['oilBase'] },
	coat: { name: 'Proper winter coat', price: M(130), blurb: 'Your Lagos jacket is not a coat. Removes the winter energy penalty.', phase: 'abroad', cities: ['london', 'toronto'], shop: ['oxford', 'eaton'] },
	pass: { name: 'Monthly transit pass', price: M(140), blurb: 'Tap in, tap out. Buses and trains are free for 4 weeks.', phase: 'abroad', cities: ['london', 'toronto'], shop: ['oxford', 'eaton'] }
};

export interface FoodDef {
	name: string;
	price: number;
	belle: number;
	vibes: number;
	energy?: number;
	blurb: string;
	/** place ids where this is sold */
	places: string[];
}

export const NG_FOOD: Record<string, FoodDef> = {
	bread: { name: 'Agege bread & ewa agoyin', price: M(800), belle: 25, vibes: 2, blurb: 'The people\'s breakfast.', places: ['ojuelegba', 'balogun'] },
	cook: { name: 'Cook at home', price: M(600), belle: 35, vibes: 0, energy: -5, blurb: 'Gas is finished. Gas is always finished.', places: ['home'] },
	amala: { name: 'Amala, ewedu & gbegiri', price: M(1_500), belle: 40, vibes: 5, blurb: 'Two meat, one ponmo. The queue is part of the experience.', places: ['buka'] },
	mamaput: { name: 'Rice & beans combo', price: M(1_200), belle: 38, vibes: 3, blurb: 'Rice, beans, plantain, one meat. She knows your face.', places: ['buka', 'balogun', 'ojuelegba'] },
	suya: { name: 'Suya', price: M(2_500), belle: 20, vibes: 8, blurb: 'Night food. Onions and yaji.', places: ['ojuelegba', 'quilox', 'elegushi'] },
	boli: { name: 'Boli & groundnut', price: M(1_000), belle: 22, vibes: 4, blurb: 'Roast plantain by the road. Smoke in your eyes.', places: ['elegushi', 'unilag', 'yabaHub'] },
	shawarma: { name: 'Shawarma', price: M(3_500), belle: 30, vibes: 5, blurb: 'Two sausage. Extra cream.', places: ['palms', 'computerVillage', 'rooftop'] },
	chicken: { name: 'Golden Roost', price: M(5_000), belle: 45, vibes: 8, blurb: 'Refuel. Crispy skin, short queue.', places: ['palms', 'computerVillage', 'airport'] },
	brunch: { name: 'Hotel brunch', price: M(18_000), belle: 55, vibes: 14, blurb: 'Buffet, champagne, people who look like they own things.', places: ['ekoHotel', 'golf'] },
	smallchops: { name: 'Small chops & zobo', price: M(4_000), belle: 25, vibes: 8, blurb: 'Puff puff, samosa, spring roll. Owambe starter pack.', places: ['hall', 'freedomPark', 'shrine'] }
};

export const ABUJA_FOOD: Record<string, FoodDef> = {
	cook: { name: 'Cook at home', price: M(600), belle: 35, vibes: 0, energy: -5, blurb: 'Gas is finished. In Abuja it is finished quietly.', places: ['home'] },
	masa: { name: 'Masa & miyan kuka', price: M(1_200), belle: 35, vibes: 4, blurb: 'Northern breakfast. The kuka is the point.', places: ['wuse', 'gwagwalada'] },
	kilishi: { name: 'Kilishi', price: M(2_000), belle: 18, vibes: 8, blurb: 'Abuja souvenir. You eat it before you get home.', places: ['wuse'] },
	suya: { name: 'Abuja suya', price: M(3_000), belle: 25, vibes: 9, blurb: 'Suya in Abuja is a religion. Every spot has its congregation.', places: ['maitama', 'cbd'] },
	fura: { name: 'Fura da nono', price: M(800), belle: 22, vibes: 3, blurb: 'Fermented milk and millet. Your stomach will decide.', places: ['gwagwalada', 'secretariat'] },
	tea: { name: 'Mai Shayi tea & bread', price: M(900), belle: 28, vibes: 3, blurb: 'Tea with tinned milk, bread with egg, and three ministries\' gist.', places: ['secretariat'] },
	chicken: { name: 'Golden Roost', price: M(5_000), belle: 45, vibes: 8, blurb: 'Reedwater Mall. Crispy skin, short queue.', places: ['jabi', 'abjAirport'] },
	brunch: { name: 'Gilded Heron brunch', price: M(22_000), belle: 55, vibes: 14, blurb: 'Buffet, champagne, people who sign things.', places: ['transcorp'] }
};
export const PH_FOOD: Record<string, FoodDef> = {
	cook: { name: 'Cook at home', price: M(600), belle: 35, vibes: 0, energy: -5, blurb: 'Gas is finished. The soot is not.', places: ['home'] },
	bole: { name: 'Bole & fish', price: M(2_500), belle: 40, vibes: 10, blurb: 'Roast plantain, grilled fish, pepper sauce that ends friendships.', places: ['boleSpot', 'pleasurePark'] },
	native: { name: 'Native soup', price: M(2_000), belle: 42, vibes: 6, blurb: 'Periwinkle, crayfish, and a fish that was swimming this morning.', places: ['creekRoad', 'rumuola'] },
	fisherman: { name: 'Fisherman soup', price: M(3_500), belle: 45, vibes: 9, blurb: 'Bonny Island special. Comes with a story.', places: ['bonny'] },
	shawarma: { name: 'Shawarma', price: M(3_500), belle: 30, vibes: 5, blurb: 'Two sausage. Extra cream.', places: ['phMall'] },
	chicken: { name: 'Golden Roost', price: M(5_000), belle: 45, vibes: 8, blurb: 'Refuel. Crispy skin, short queue.', places: ['phMall', 'phAirport'] },
	boli: { name: 'Boli & groundnut', price: M(1_000), belle: 22, vibes: 4, blurb: 'Roast plantain and groundnut by the road.', places: ['uniport', 'phHub'] }
};

export const ABROAD_FOOD: Record<City, Record<string, FoodDef>> = {
	lagos: NG_FOOD,
	abuja: ABUJA_FOOD,
	ph: PH_FOOD,
	london: {
		mealdeal: { name: 'Supermarket meal deal', price: M(3.9), belle: 25, vibes: 1, blurb: 'Sandwich, crisps, drink. Britain\'s jollof.', places: ['tesco', 'warehouse'] },
		cook: { name: 'Cook at home', price: M(5), belle: 40, vibes: 2, energy: -5, blurb: 'Rice from the African shop in Peckham. Stockfish is £14.', places: ['home'] },
		chicken: { name: 'Dayo\'s Wings', price: M(7), belle: 40, vibes: 6, blurb: 'South London chicken shop. Wings and chips.', places: ['peckham'] },
		nando: { name: 'Ember Bird', price: M(16), belle: 50, vibes: 10, blurb: 'Peri-peri. You picked extra hot and regretted it.', places: ['shoreditch', 'oxford'] },
		// CITY-ALIVE §3.7: generic keys sold only at lots (places: []), each under the city's best belle and vibes per unit
		snackLdn: { name: 'Sandwich & crisps', price: M(3.5), belle: 22, vibes: 1, blurb: 'Corner-shop lunch. The sandwich is cold, the crisps are loud.', places: [] },
		chips: { name: 'Chicken & chips', price: M(5), belle: 32, vibes: 4, blurb: 'Two wings, chips, too much salt. South London fuel.', places: [] },
		jollofLdn: { name: 'Jollof, plantain & chicken', price: M(9), belle: 45, vibes: 7, blurb: 'Takeaway jollof. Not your mum\'s, but close enough on a Tuesday.', places: [] }
	},
	toronto: {
		timmies: { name: 'Northgable Coffee', price: M(6), belle: 25, vibes: 2, blurb: 'Two cream, two sugar, and a bagel. Canada in a cup.', places: ['timmies', 'brampton'] },
		cook: { name: 'Cook at home', price: M(7), belle: 40, vibes: 2, energy: -5, blurb: 'Egusi from the Nigerian store in Scarborough.', places: ['home'] },
		shawarma: { name: 'Shawarma', price: M(12), belle: 40, vibes: 7, blurb: 'Toronto runs on shawarma. Garlic sauce everywhere.', places: ['downtown', 'eaton'] },
		jollof: { name: 'Jollof & goat meat', price: M(25), belle: 55, vibes: 12, blurb: 'Party jollof on a weekday, at diaspora prices.', places: ['brampton', 'mississauga'] },
		// CITY-ALIVE §3.7: generic keys sold only at lots (places: []), each under the city's best belle and vibes per unit
		snackTo: { name: 'Patty & a pop', price: M(5), belle: 20, vibes: 2, blurb: 'Beef patty, a can of pop, and a napkin you will need.', places: [] },
		jerk: { name: 'Jerk chicken & rice', price: M(15), belle: 50, vibes: 8, blurb: 'Rice and peas, jerk with a kick, the queue out the door.', places: [] }
	},
	houston: {
		taco: { name: 'Three tacos', price: M(5), belle: 30, vibes: 4, blurb: 'Five dollars from the truck. God bless Texas.', places: ['heb', 'downtown'] },
		cook: { name: 'Cook at home', price: M(6), belle: 40, vibes: 2, energy: -5, blurb: 'Katy has three African stores. You know all three.', places: ['home'] },
		whataburger: { name: 'Red Skillet Burgers', price: M(11), belle: 45, vibes: 6, blurb: 'Red and cream. Open at 3 am.', places: ['heb', 'galleria'] },
		suya: { name: 'Suya spot in Alief', price: M(22), belle: 50, vibes: 12, blurb: 'Houston has more Nigerians than Ibadan. Allegedly.', places: ['alief', 'katy'] },
		// CITY-ALIVE §3.7: generic keys sold only at lots (places: []), each under the city's best belle and vibes per unit
		snackHou: { name: 'Kolache & coffee', price: M(4), belle: 22, vibes: 2, blurb: 'Sausage kolache and gas-station coffee. Breakfast of Texas.', places: [] },
		bbq: { name: 'Brisket plate', price: M(16), belle: 55, vibes: 9, blurb: 'Brisket, beans, white bread. Smoked longer than your shift.', places: [] }
	}
};

export interface HousingDef {
	name: string;
	rent: number;
	energyCap: number;
	weeklyVibes: number;
	blurb: string;
}

export const NG_HOUSING: Record<string, HousingDef> = {
	squat: { name: 'Squatting at a friend\'s', rent: 0, energyCap: 70, weeklyVibes: -5, blurb: 'Free until his girlfriend asks who you are.' },
	facemeface: { name: 'Face-me-I-face-you, Mushin', rent: M(3_000), energyCap: 100, weeklyVibes: 0, blurb: 'Shared toilet. Shared everything.' },
	selfcon: { name: 'Self-con, Yaba', rent: M(8_000), energyCap: 100, weeklyVibes: 3, blurb: 'Your own door. Light comes twice a day.' },
	miniflat: { name: 'Mini flat, Lekki', rent: M(30_000), energyCap: 110, weeklyVibes: 8, blurb: 'Island living. Flooding is seasonal.' }
};

export const ABROAD_HOUSING: Record<City, Record<string, HousingDef>> = {
	lagos: NG_HOUSING,
	abuja: {
		squat: { name: 'Squatting in Nyanya', rent: 0, energyCap: 70, weeklyVibes: -5, blurb: 'Two hours to town. Free until the wife notices.' },
		kubwa: { name: 'Room in Kubwa', rent: M(4_000), energyCap: 100, weeklyVibes: 0, blurb: 'Far, but there is light sometimes.' },
		wuseFlat: { name: 'Self-con, Wuse', rent: M(10_000), energyCap: 100, weeklyVibes: 3, blurb: 'Close to everything, including the noise.' },
		maitama: { name: 'Flat in Maitama', rent: M(45_000), energyCap: 110, weeklyVibes: 8, blurb: 'Your neighbour is a senator\'s cousin.' }
	},
	ph: {
		squat: { name: 'Squatting in Rumuokoro', rent: 0, energyCap: 70, weeklyVibes: -5, blurb: 'Free. The traffic is the rent.' },
		dline: { name: 'Room in D-Line', rent: M(3_500), energyCap: 100, weeklyVibes: 0, blurb: 'Soot on the windows by morning.' },
		gra: { name: 'Self-con, GRA', rent: M(9_000), energyCap: 100, weeklyVibes: 3, blurb: 'Oil company neighbours.' },
		oldGra: { name: 'Flat in Old GRA', rent: M(32_000), energyCap: 110, weeklyVibes: 8, blurb: 'Big compound, bigger generator.' }
	},
	london: {
		couch: { name: 'Couch at a church member\'s', rent: 0, energyCap: 70, weeklyVibes: -8, blurb: 'Free. She prays over you every morning at 5.' },
		shared: { name: 'Shared room, Thamesmead', rent: M(150), energyCap: 90, weeklyVibes: -3, blurb: 'Four Nigerians, one kitchen, zone 4.' },
		room: { name: 'Room in a houseshare, Peckham', rent: M(210), energyCap: 100, weeklyVibes: 2, blurb: 'Your own room. Your own mould.' },
		studio: { name: 'Studio, Croydon', rent: M(320), energyCap: 110, weeklyVibes: 8, blurb: 'Nobody else\'s dishes.' }
	},
	toronto: {
		couch: { name: 'Couch at a cousin\'s', rent: 0, energyCap: 70, weeklyVibes: -8, blurb: 'Free. His wife counts the rice.' },
		basement: { name: 'Basement, Scarborough', rent: M(220), energyCap: 90, weeklyVibes: -3, blurb: 'No windows. Landlord upstairs is also Nigerian.' },
		room: { name: 'Room in a condo, North York', rent: M(300), energyCap: 100, weeklyVibes: 2, blurb: 'Gym in the building. You will never use it.' },
		bachelor: { name: 'Bachelor apartment', rent: M(450), energyCap: 110, weeklyVibes: 8, blurb: 'Your own place. $1,800 a month and you cried a little.' }
	},
	houston: {
		couch: { name: 'Couch at a family friend\'s', rent: 0, energyCap: 70, weeklyVibes: -8, blurb: 'Free. They report everything to your mother.' },
		shared: { name: 'Shared apartment, Alief', rent: M(140), energyCap: 90, weeklyVibes: -3, blurb: 'Pool in the complex. Cockroaches also use it.' },
		room: { name: 'Room in Katy', rent: M(200), energyCap: 100, weeklyVibes: 2, blurb: 'Suburbs. Your car is your best friend.' },
		apt: { name: 'One-bed, Sugar Land', rent: M(320), energyCap: 110, weeklyVibes: 8, blurb: 'Granite countertops. You have made it.' }
	}
};

export interface LeisureDef {
	name: string;
	price: number;
	vibes: number;
	energy: number;
	belle?: number;
	pressure?: number;
	hygiene?: number;
	skill?: SkillKey;
	cooldownMs?: number;
	blurb: string;
	/** place ids where you can do this */
	places: string[];
	/** random cash back, e.g. spraying at an owambe */
	windfall?: { chance: number; max: number };
	/** a roll after the fun: the downside of Lagos nights; Hustle levels shave the odds */
	risk?: { p: number; effect: EventEffect; log: string };
	/** a night out: the morning-after events can only find you within NIGHT_WINDOW_MS of one of these */
	night?: NightKind;
	/** a different name at some places: the mosque says Jumu'ah, the church says Sunday service */
	nameAt?: Record<string, string>;
	/** open only between these Lagos hours (wraps past midnight): the night life happens at night */
	hours?: [number, number];
	/**
	 * open only on these Lagos weekdays (0 Sunday .. 6 Saturday), from `from` to `to` minutes after Lagos midnight (`to`
	 * exclusive): Jumu'ah is Friday 13:00-14:30. Outside it the engine refuses with `closedText` and spends nothing.
	 * Abroad (hm M) the window is in the city's own clock: `tz` (IANA), and `dst` the window while summer time is on.
	 */
	window?: LeisureWindow;
	closedText?: string;
	/** Wave 0.3: nightlife with drink or sex in it is for players who said they are 18 or over (engine isAdult) */
	adult?: boolean;
}
/**
 * A weekday window: days 0 Sunday .. 6 Saturday, minutes after local midnight. Lagos time unless `tz` names the city's own
 * zone (hm M: a mosque abroad keeps its city's clock); `dst` is the window while that zone is on summer time (a mosque
 * there moves Jumu'ah with the clocks, as the sun's noon moves an hour on the clock).
 */
export interface LeisureWindow { days: number[]; from: number; to: number; tz?: string; dst?: { from: number; to: number } }
const zoneFmt = new Map<string, Intl.DateTimeFormat>();
/** the clock in an IANA zone at `now`: weekday, minutes after midnight, the UTC offset (minutes) and whether summer time is on */
export function zoneClock(tz: string, now: number): { day: number; min: number; offset: number; dst: boolean } {
	let f = zoneFmt.get(tz);
	if (!f) {
		f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
		zoneFmt.set(tz, f);
	}
	const off = (t: number) => {
		const v: Record<string, number> = {};
		for (const x of f!.formatToParts(t)) if (x.type !== 'literal') v[x.type] = Number(x.value);
		const wall = Date.UTC(v.year, v.month - 1, v.day, v.hour % 24, v.minute);
		return { wall, offset: Math.round((wall - Math.floor(t / MIN) * MIN) / MIN) };
	};
	const here = off(now);
	const y = new Date(here.wall).getUTCFullYear();
	// summer time: an offset above the year's smaller one (January's in the north, July's in the south)
	const std = Math.min(off(Date.UTC(y, 0, 1)).offset, off(Date.UTC(y, 6, 1)).offset);
	return { day: new Date(here.wall).getUTCDay(), min: Math.floor(((here.wall % DAY) + DAY) % DAY / MIN), offset: here.offset, dst: here.offset > std };
}
/** the window's span today in its own clock (the summer one while summer time is on) and that clock */
export function windowNow(w: LeisureWindow, now: number): { from: number; to: number; day: number; min: number } {
	if (!w.tz) {
		const local = now + LAGOS_UTC_OFFSET_MS;
		return { from: w.from, to: w.to, day: new Date(local).getUTCDay(), min: Math.floor((((local % DAY) + DAY) % DAY) / MIN) };
	}
	const c = zoneClock(w.tz, now);
	const span = c.dst && w.dst ? w.dst : w;
	return { from: span.from, to: span.to, day: c.day, min: c.min };
}
/** is `now` inside a weekday window (LeisureDef.window)? Always true without one. */
export function inWindow(w: LeisureDef['window'] | undefined, now: number): boolean {
	if (!w) return true;
	const c = windowNow(w, now);
	return w.days.includes(c.day) && c.min >= c.from && c.min < c.to;
}
/** is an activity with these Lagos hours open at `hour`? Always open without hours. */
export const openAt = (hours: [number, number] | undefined, hour: number) => !hours || (hours[0] <= hours[1] ? hour >= hours[0] && hour < hours[1] : hour >= hours[0] || hour < hours[1]);

/** kinds of nights out; events tagged `after` one of these only fire after you had one */
export type NightKind = 'club' | 'rooftop' | 'owambe' | 'hookup';
/** how long after a night out its consequences can still find you (real time) */
export const NIGHT_WINDOW_MS = 48 * HOUR;

/** the worship slot says what the building is: Sunday service at a church, Pray at a mosque (Lagos's, Abuja's, and every 'mosque' abroad) */
const WORSHIP_NAMES: Record<string, string> = { church: 'Sunday service', christianCentre: 'Sunday service', phChurch: 'Sunday service', mosque: 'Pray', nationalMosque: 'Pray' };
/**
 * Jumu'ah (round 4, the owner: the mosque must show how Muslims pray): the Friday congregational prayer, khutbah then two
 * rak'ahs, Friday 13:00-14:30 Lagos. Its own key, so the daily "Pray" (worship) and Jumu'ah never block each other.
 */
const JUMUAH = { days: [5], from: 13 * 60, to: 14 * 60 + 30 };
const jumuahAt = (places: string[], blurb: string): LeisureDef => ({ name: "Jumu'ah prayers", price: 0, vibes: 10, energy: -5, pressure: -5, cooldownMs: 24 * HOUR, blurb, places, window: JUMUAH, closedText: "Jumu'ah is on Friday, 13:00–14:30, Lagos time. The daily prayer is open any time." });
/**
 * Jumu'ah abroad (hm M): on the city's own clock, the khutbah at the time its mosque announces for the season, then the
 * prayer, then the hall empties: 40 + 20 + 30 minutes, as in Lagos. The khutbah can only start after the sun's noon (Dhuhr)
 * and the prayer must end before Asr; far from the equator noon moves an hour on the clock with summer time and Asr comes
 * early in winter, so each mosque has a winter and a summer time, like the real ones (scripts/venue-rules.ts §9 checks both
 * against the computed Dhuhr and Asr for every day of the year):
 *   London (Europe/London)     12:30 in winter (Dhuhr 11:44-12:15 GMT, Asr from 13:33), 13:30 in summer (Dhuhr up to 13:07 BST)
 *   Toronto (America/Toronto)  12:45 in winter (Dhuhr up to 12:32 EST), 13:45 in summer (Dhuhr up to 13:29 EDT)
 *   Houston (America/Chicago)  12:45 in winter (Dhuhr up to 12:36 CST), 13:45 in summer (Dhuhr up to 13:32 CDT)
 */
export const JUMUAH_ABROAD: Partial<Record<City, { tz: string; clock: string; winter: number; summer: number }>> = {
	london: { tz: 'Europe/London', clock: 'London', winter: 12 * 60 + 30, summer: 13 * 60 + 30 },
	toronto: { tz: 'America/Toronto', clock: 'Toronto', winter: 12 * 60 + 45, summer: 13 * 60 + 45 },
	houston: { tz: 'America/Chicago', clock: 'Houston', winter: 12 * 60 + 45, summer: 13 * 60 + 45 }
};
/** the khutbah, the prayer and the hall emptying, in minutes from the khutbah's start (Lagos: 13:00, 13:40, 14:00, 14:30) */
export const JUMUAH_PHASES = { prayer: 40, after: 60, end: 90 } as const;
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const jumuahAbroad = (city: City, places: string[], blurb: string): LeisureDef => {
	const j = JUMUAH_ABROAD[city]!;
	// (gate) you can join from the khutbah until the prayer is over, never later: a latecomer prays Dhuhr, and in a London
	// December Asr comes in soon after (venue-rules §9: every Friday, the window ends before Asr)
	const E = JUMUAH_PHASES.after;
	return {
		...jumuahAt(places, blurb),
		window: { days: [5], from: j.winter, to: j.winter + E, tz: j.tz, dst: { from: j.summer, to: j.summer + E } },
		closedText: `Jumu'ah is on Friday, ${hm(j.summer)}–${hm(j.summer + E)} ${j.clock} time (${hm(j.winter)}–${hm(j.winter + E)} in winter). The daily prayer is open any time.`
	};
};
/** the daily prayer at a mosque abroad (hm M): the same rule as Lagos's (any time, once a day), its own words */
const prayAbroad = (blurb: string): LeisureDef => ({ name: 'Worship', nameAt: WORSHIP_NAMES, price: 0, vibes: 8, energy: -5, pressure: -3, cooldownMs: 24 * HOUR, blurb, places: ['mosque'] });

export const NG_LEISURE: Record<string, LeisureDef> = {
	call: { name: 'Call Mummy', price: 0, vibes: 3, energy: 0, pressure: -12, cooldownMs: 4 * HOUR, blurb: '"Have you eaten? When are you coming? Who is that in the background?"', places: ['home'] },
	bathe: { name: 'Bathe & change', price: 0, vibes: 2, energy: 0, hygiene: 55, cooldownMs: 1 * HOUR, blurb: 'Bucket bath. The water is cold and the generator is off.', places: ['home'] },
	worship: { name: 'Worship', nameAt: WORSHIP_NAMES, price: 0, vibes: 8, energy: -5, pressure: -3, cooldownMs: 24 * HOUR, blurb: 'Somebody prayed for your visa. Publicly.', places: ['church', 'mosque'] },
	jumuah: jumuahAt(['mosque'], 'Friday. The hall is full by one. The khutbah, then two rak\'ahs shoulder to shoulder with the whole street.'),
	beach: { name: 'Beach day', price: M(3_000), vibes: 15, energy: -10, hygiene: -10, skill: 'photography', blurb: 'Horse ride ₦2,000. Fresh fish, not fresh.', places: ['elegushi'] },
	owambe: { name: 'Owambe', price: M(5_000), vibes: 20, energy: -15, belle: 25, skill: 'dance', windfall: { chance: 0.3, max: M(15_000) }, night: 'owambe', blurb: 'Aso ebi was ₦5,000. You may be sprayed.', places: ['hall'] },
	club: { name: 'Club night', adult: true, price: M(15_000), vibes: 30, energy: -25, belle: -10, hygiene: -15, skill: 'dance', night: 'club', blurb: 'Table is ₦500k. You stood near one.', places: ['quilox'] },
	cocktails: { name: 'Rooftop cocktails', adult: true, price: M(12_000), vibes: 18, energy: -10, skill: 'charisma', night: 'rooftop', blurb: 'A view, a hit song, and a bill that hurts.', places: ['rooftop'] },
	match: { name: 'Watch the match', price: M(500), vibes: 12, energy: -3, cooldownMs: 3 * HOUR, blurb: 'Plastic chair, generator, somebody shouting at the ref.', places: ['viewingCentre'] },
	stadium: { name: 'Stadium match day', price: M(5_000), vibes: 20, energy: -10, cooldownMs: 24 * HOUR, blurb: 'Eko League. The vuvuzela man sits behind you.', places: ['stadium'] },
	gym: { name: 'Gym session', price: M(3_000), vibes: 8, energy: -15, hygiene: -15, skill: 'fitness', cooldownMs: 6 * HOUR, blurb: 'Mirror selfie included.', places: ['gym'] },
	golf: { name: 'Golf & brunch', price: M(40_000), vibes: 20, energy: -10, skill: 'charisma', cooldownMs: 24 * HOUR, blurb: 'You met a man who knows a man.', places: ['golf'] },
	boat: { name: 'Lagoon cruise', price: M(15_000), vibes: 25, energy: -5, skill: 'photography', cooldownMs: 24 * HOUR, blurb: 'Jollof on board. Somebody\'s phone fell in.', places: ['boat'] },
	canopy: { name: 'Canopy walk', price: M(6_000), vibes: 15, energy: -10, skill: 'photography', cooldownMs: 24 * HOUR, blurb: 'The longest canopy walk in Africa and one monkey.', places: ['lcc'] },
	cinema: { name: 'Cinema', price: M(7_000), vibes: 15, energy: -3, blurb: 'Popcorn is ₦4,000. You brought your own.', places: ['palms'] },
	liveshow: { name: 'Live show at the Gong House', adult: true, price: M(8_000), vibes: 22, energy: -12, skill: 'music', cooldownMs: 24 * HOUR, night: 'club', blurb: 'Brass, drums and a long night. The band starts at midnight.', places: ['shrine'] },
	concert: { name: 'Concert', price: M(10_000), vibes: 25, energy: -15, skill: 'dance', cooldownMs: 24 * HOUR, night: 'club', blurb: 'Freedom Park. The headliner came on at 2 am.', places: ['freedomPark'] },
	freshcut: { name: 'Fresh cut / braids', price: M(6_000), vibes: 10, energy: -2, hygiene: 30, blurb: 'The salon knew about your ex before you did.', places: ['salon'] },
	checkup: { name: 'Hospital check-up', price: M(10_000), vibes: 4, energy: 25, cooldownMs: 24 * HOUR, blurb: 'Malaria, again. Drips and a lecture.', places: ['hospital'] },
	onair: { name: 'Go on air', price: 0, vibes: 6, energy: -3, skill: 'comedy', cooldownMs: 24 * HOUR, blurb: 'You called in with a traffic update and a joke.', places: ['radio'] },
	campus: { name: 'Campus vibes', price: 0, vibes: 5, energy: -3, skill: 'charisma', cooldownMs: 12 * HOUR, blurb: 'Boli by the gate, gist by the hostel.', places: ['unilag'] },
	haggle: { name: 'Haggle in the market', price: 0, vibes: 3, energy: -5, skill: 'hustle', cooldownMs: 6 * HOUR, blurb: 'You paid ₦2,000 for something that cost ₦1,500. Growth.', places: ['balogun'] },
	planes: { name: 'Watch the planes', price: 0, vibes: 5, energy: -2, cooldownMs: 12 * HOUR, blurb: 'One day. One day.', places: ['airport'] },
	hubtalk: { name: 'Founder meetup', price: M(2_000), vibes: 6, energy: -4, skill: 'coding', cooldownMs: 12 * HOUR, blurb: 'Free pizza, a pitch for a fintech for goats.', places: ['yabaHub'] }
};

export const ABROAD_LEISURE: Record<City, Record<string, LeisureDef>> = {
	lagos: NG_LEISURE,
	abuja: {
		call: { name: 'Call Mummy', price: 0, vibes: 3, energy: 0, pressure: -12, cooldownMs: 4 * HOUR, blurb: '"Abuja? Is that not where the politicians are?"', places: ['home'] },
		bathe: { name: 'Bathe & change', price: 0, vibes: 2, energy: 0, hygiene: 55, cooldownMs: 1 * HOUR, blurb: 'Borehole water. Luxury.', places: ['home'] },
		worship: { name: 'Worship', nameAt: WORSHIP_NAMES, price: 0, vibes: 8, energy: -5, pressure: -3, cooldownMs: 24 * HOUR, blurb: 'Somebody prayed for your visa. Quietly, this time.', places: ['nationalMosque', 'christianCentre'] },
		jumuah: jumuahAt(['nationalMosque'], 'Friday at the Grand Unity Mosque. Rows to the courtyard, the khutbah, then two rak\'ahs together.'),
		jabi: { name: 'Jabi Lake boat ride', price: M(5_000), vibes: 18, energy: -8, skill: 'photography', cooldownMs: 12 * HOUR, blurb: 'The lake is man-made. So is everything here.', places: ['jabi'] },
		park: { name: 'Millennium Park picnic', price: M(2_000), vibes: 12, energy: -5, skill: 'photography', cooldownMs: 12 * HOUR, blurb: 'Grass you are allowed to sit on. Unheard of.', places: ['millennium'] },
		// the repeatable cheap outing Abuja lacked (Lagos has the beach, PH the cinema): release balance review
		cinema: { name: 'Cinema at Reedwater Mall', price: M(7_000), vibes: 15, energy: -3, blurb: 'Air-conditioned for two hours. The film was secondary.', places: ['jabi'] },
		lounge: { name: 'Maitama lounge night', adult: true, price: M(25_000), vibes: 30, energy: -22, belle: -8, hygiene: -12, skill: 'dance', night: 'club', blurb: 'Shisha, loud afrobeats, and somebody\'s PA paying.', places: ['maitama'] },
		pool: { name: 'Gilded Heron pool day', price: M(15_000), vibes: 20, energy: -6, skill: 'charisma', cooldownMs: 24 * HOUR, blurb: 'You met a contractor who knows a man.', places: ['transcorp'] },
		stadium: { name: 'National Stadium match', price: M(3_000), vibes: 18, energy: -10, cooldownMs: 24 * HOUR, blurb: 'Big stadium, small crowd, loud drums.', places: ['abjStadium'] },
		zuma: { name: 'Zuma Rock road trip', price: M(8_000), vibes: 22, energy: -15, skill: 'photography', cooldownMs: 48 * HOUR, blurb: 'The rock on the ₦100 note. It is bigger in person.', places: ['abjAirport'] },
		onair: { name: 'Go on air', price: 0, vibes: 6, energy: -3, skill: 'comedy', cooldownMs: 24 * HOUR, blurb: 'Greenbelt Radio call-in. You complained about estate fees.', places: ['asoRadio'] },
		campus: { name: 'Campus vibes', price: 0, vibes: 5, energy: -3, skill: 'charisma', cooldownMs: 12 * HOUR, blurb: 'Cedarline University. Everybody\'s father is somebody.', places: ['nile'] },
		haggle: { name: 'Haggle in the market', nameAt: { wuse: 'Haggle at Wuse' }, price: 0, vibes: 3, energy: -5, skill: 'hustle', cooldownMs: 6 * HOUR, blurb: 'You said "last price" four times.', places: ['wuse'] },
		checkup: { name: 'Hospital check-up', price: M(10_000), vibes: 4, energy: 25, cooldownMs: 24 * HOUR, blurb: 'Malaria, again.', places: ['abjHospital'] },
		gym: { name: 'Gym session', price: M(4_000), vibes: 8, energy: -15, hygiene: -15, skill: 'fitness', cooldownMs: 6 * HOUR, blurb: 'Abuja people run at 6 am. Allegedly.', places: ['maitama'] }
	},
	ph: {
		call: { name: 'Call Mummy', price: 0, vibes: 3, energy: 0, pressure: -12, cooldownMs: 4 * HOUR, blurb: '"Are you eating? Is it the soot?"', places: ['home'] },
		bathe: { name: 'Bathe & change', price: 0, vibes: 2, energy: 0, hygiene: 55, cooldownMs: 1 * HOUR, blurb: 'The water comes out brown first. Wait.', places: ['home'] },
		worship: { name: 'Worship', nameAt: WORSHIP_NAMES, price: 0, vibes: 8, energy: -5, pressure: -3, cooldownMs: 24 * HOUR, blurb: 'Somebody prayed against the soot.', places: ['phChurch'] },
		pleasure: { name: 'Pleasure Park', price: M(2_000), vibes: 14, energy: -6, skill: 'photography', cooldownMs: 12 * HOUR, blurb: 'Paddle boats and a Ferris wheel that works on Sundays.', places: ['pleasurePark'] },
		ferry: { name: 'Bonny ferry cruise', price: M(8_000), vibes: 22, energy: -8, skill: 'photography', cooldownMs: 24 * HOUR, blurb: 'Creeks, mangroves, and a gas flare on the horizon.', places: ['bonny'] },
		cinema: { name: 'Cinema at the Mall', price: M(7_000), vibes: 15, energy: -3, blurb: 'Genesis. Popcorn ₦4,000.', places: ['phMall'] },
		club: { name: 'GRA club night', adult: true, price: M(18_000), vibes: 30, energy: -25, belle: -10, hygiene: -15, skill: 'dance', night: 'club', blurb: 'Oil money Fridays. Afrobeats on repeat, as is right.', places: ['rumuola'] },
		stadium: { name: 'Liberation Stadium match', price: M(2_000), vibes: 16, energy: -10, cooldownMs: 24 * HOUR, blurb: 'The home team plays here. The drums never stop.', places: ['phStadium'] },
		campus: { name: 'Campus vibes', price: 0, vibes: 5, energy: -3, skill: 'charisma', cooldownMs: 12 * HOUR, blurb: 'Crestfield University. Choba junction gist.', places: ['uniport'] },
		haggle: { name: 'Haggle in the market', nameAt: { creekRoad: 'Haggle at Creek Road' }, price: 0, vibes: 3, energy: -5, skill: 'hustle', cooldownMs: 6 * HOUR, blurb: 'You bought periwinkle you cannot cook.', places: ['creekRoad'] },
		checkup: { name: 'Hospital check-up', nameAt: { upth: 'Creekside check-up' }, price: M(10_000), vibes: 4, energy: 25, cooldownMs: 24 * HOUR, blurb: 'Chest X-ray. The soot.', places: ['upth'] },
		hubtalk: { name: 'Founder meetup', price: M(2_000), vibes: 6, energy: -4, skill: 'coding', cooldownMs: 12 * HOUR, blurb: 'A pitch for an app that tracks the soot.', places: ['phHub'] },
		gym: { name: 'Gym session', price: M(3_500), vibes: 8, energy: -15, hygiene: -15, skill: 'fitness', cooldownMs: 6 * HOUR, blurb: 'Treadmill, mirror, and one man grunting for all of you.', places: ['phGra'] }
	},
	london: {
		call: { name: 'Call home (video call)', price: 0, vibes: 3, energy: 0, pressure: -10, cooldownMs: 4 * HOUR, blurb: '"Send something small." Small is ₦200,000.', places: ['home'] },
		bathe: { name: 'Shower', price: 0, vibes: 2, energy: 0, hygiene: 55, cooldownMs: 1 * HOUR, blurb: 'Hot water. You still cannot believe it.', places: ['home'] },
		church: { name: 'Sunday service', nameAt: { church: 'Nigerian church, Woolwich' }, price: 0, vibes: 8, energy: -5, pressure: -3, cooldownMs: 24 * HOUR, blurb: 'Three hours. Jollof after.', places: ['church'] },
		worship: prayAbroad('Shoes in the rack, wudu at the basin, a quiet row. For ten minutes nobody mentions your visa.'),
		jumuah: jumuahAbroad('london', ['mosque'], 'Friday on the Old Kent Road: the khutbah in Arabic and English, then two rak\'ahs shoulder to shoulder.'),
		pub: { name: 'Pub after work', adult: true, price: M(18), vibes: 12, energy: -8, skill: 'charisma', blurb: 'A pint is £7. Lagos is laughing at you.', places: ['peckham', 'canary'] },
		owambe: { name: 'Nigerian wedding', price: M(60), vibes: 25, energy: -20, belle: 30, skill: 'dance', windfall: { chance: 0.2, max: M(80) }, night: 'owambe', blurb: 'Aso ebi in pounds now.', places: ['dagenham'] },
		club: { name: 'Afrobeats night', adult: true, price: M(70), vibes: 30, energy: -25, belle: -10, hygiene: -15, skill: 'dance', night: 'club', blurb: 'A ride home is £45. You took the night bus.', places: ['shoreditch'] },
		gym: { name: 'Gym session', nameAt: { canary: 'PureGym' }, price: M(25), vibes: 8, energy: -15, hygiene: -15, skill: 'fitness', cooldownMs: 6 * HOUR, blurb: '24 hours. Nobody re-racks.', places: ['canary'] }
	},
	toronto: {
		call: { name: 'Call home (video call)', price: 0, vibes: 3, energy: 0, pressure: -10, cooldownMs: 4 * HOUR, blurb: '"Is it true it is minus twenty?" Yes, Mummy.', places: ['home'] },
		bathe: { name: 'Shower', price: 0, vibes: 2, energy: 0, hygiene: 55, cooldownMs: 1 * HOUR, blurb: 'The basement bathroom. It has a window now, allegedly.', places: ['home'] },
		church: { name: 'Sunday service', nameAt: { church: 'Fountain of Increase Parish' }, price: 0, vibes: 8, energy: -5, pressure: -3, cooldownMs: 24 * HOUR, blurb: 'The parking lot is a Nigerian car show.', places: ['church'] },
		worship: prayAbroad('Boots off at the door, wudu, a warm carpet. Outside it is minus twelve; in the row it does not matter.'),
		jumuah: jumuahAbroad('toronto', ['mosque'], 'Friday at Al-Manara: the hall and the overflow room full, the khutbah, then two rak\'ahs together.'),
		patio: { name: 'Patio drinks', adult: true, price: M(30), vibes: 12, energy: -8, skill: 'charisma', blurb: 'A beer is $9 plus tax plus tip plus shame.', places: ['downtown'] },
		owambe: { name: 'Nigerian wedding', price: M(100), vibes: 25, energy: -20, belle: 30, skill: 'dance', windfall: { chance: 0.2, max: M(120) }, night: 'owambe', blurb: 'Snow outside, jollof inside.', places: ['mississauga'] },
		club: { name: 'Afrobeats night', adult: true, price: M(90), vibes: 30, energy: -25, belle: -10, hygiene: -15, skill: 'dance', night: 'club', blurb: 'Coat check is $5. You risked it.', places: ['mississauga'] },
		gym: { name: 'Gym session', nameAt: { downtown: 'GoodLife Fitness' }, price: M(30), vibes: 8, energy: -15, hygiene: -15, skill: 'fitness', cooldownMs: 6 * HOUR, blurb: 'Treadmills facing the snow.', places: ['downtown'] }
	},
	houston: {
		call: { name: 'Call home (video call)', price: 0, vibes: 3, energy: 0, pressure: -10, cooldownMs: 4 * HOUR, blurb: '"They said you have bought a car?" It is a 2009.', places: ['home'] },
		bathe: { name: 'Shower', price: 0, vibes: 2, energy: 0, hygiene: 55, cooldownMs: 1 * HOUR, blurb: 'Water pressure like a car wash. God bless Texas.', places: ['home'] },
		church: { name: 'Sunday service', nameAt: { alief: 'Church in Alief' }, price: 0, vibes: 8, energy: -5, pressure: -3, cooldownMs: 24 * HOUR, blurb: 'Pastor is from Ikorodu. He knows your mother.', places: ['alief'] },
		worship: prayAbroad('Cold water at the courtyard fountain, then a quiet row. The heat waits outside.'),
		jumuah: jumuahAbroad('houston', ['mosque'], 'Friday in Alief: the courtyard full before the adhan, the khutbah, then two rak\'ahs together.'),
		brunch: { name: 'Brunch', price: M(35), vibes: 12, energy: -8, skill: 'charisma', blurb: 'Bottomless mimosas. Twenty percent tip or they will remember you.', places: ['katy', 'galleria'] },
		owambe: { name: 'Nigerian wedding', price: M(120), vibes: 25, energy: -20, belle: 30, skill: 'dance', windfall: { chance: 0.25, max: M(200) }, night: 'owambe', blurb: 'They sprayed real dollars. You picked some.', places: ['katy'] },
		club: { name: 'Afrobeats night', adult: true, price: M(100), vibes: 30, energy: -25, belle: -10, hygiene: -15, skill: 'dance', night: 'club', blurb: 'Bottle service in a city with no trains.', places: ['midtown'] },
		gym: { name: 'Gym session', nameAt: { medcenter: '24 Hour Fitness', galleria: '24 Hour Fitness' }, price: M(30), vibes: 8, energy: -15, hygiene: -15, skill: 'fitness', cooldownMs: 6 * HOUR, blurb: 'Everyone is bigger than you.', places: ['medcenter', 'galleria'] }
	}
};

/** a nap at home: a share of your energy cap (house and bed decide the cap), then a wait (÷ TIME_SCALE) */
export const REST = { share: 0.3, cooldownMs: 3 * HOUR, belle: -5 };

/** "Start over" before the life is finished: only once it is this old (÷ TIME_SCALE), so starting cash cannot be farmed */
export const NEW_LIFE = { minAgeMs: 3 * 24 * HOUR };

export const STUDY = {
	name: 'Study for IELTS',
	price: M(1_500),
	energy: 20,
	progress: 12,
	progressVar: 6
};

export const TEST = {
	name: 'Sit the IELTS',
	price: M(200_000),
	realPrice: '₦269,000 in 2025',
	energy: 30,
	minProgress: 30
};

export interface RouteDef {
	minEnglish: number;
	needsExportLevel?: number;
	offerFee: number;
	offerOdds: number;
	/** pool-based offer: draw interval and odds per draw */
	pool?: { intervalMs: number; odds: number; name: string };
	deposit: number;
	proofOfFunds: number;
	realProofOfFunds: string;
	visaFee: number;
	realVisaFee: string;
	baseOdds: number;
	waitMs: number;
	interview?: boolean;
	ticket: number;
	status: Status;
	blurb: string;
}

export const ROUTES: Record<Dest, Record<Route, RouteDef>> = {
	uk: {
		study: {
			minEnglish: 60, offerFee: M(25), offerOdds: 0.45, deposit: M(1_000),
			proofOfFunds: M(1_500), realProofOfFunds: '£12,006 for 9 months in London',
			visaFee: M(1_266), realVisaFee: '£490 visa + £776 a year health surcharge',
			baseOdds: 0.85, waitMs: 24 * HOUR, ticket: M(650), status: 'student',
			blurb: 'Masters in Business Management at a university you had not heard of. Dependants no longer allowed.'
		},
		work: {
			minEnglish: 0, needsExportLevel: 3, offerFee: 0, offerOdds: 0.15, deposit: 0,
			proofOfFunds: M(1_270), realProofOfFunds: '£1,270. This one is real.',
			visaFee: M(1_754), realVisaFee: '£719 visa + £1,035 a year health surcharge',
			baseOdds: 0.9, waitMs: 24 * HOUR, ticket: M(650), status: 'worker',
			blurb: 'An employer with a sponsor licence has to want you. Nurses: the hospitals are waiting.'
		}
	},
	ca: {
		study: {
			minEnglish: 60, offerFee: M(100), offerOdds: 0.45, deposit: M(1_500),
			proofOfFunds: M(2_500), realProofOfFunds: 'C$20,635 plus first-year tuition',
			visaFee: M(235), realVisaFee: 'C$150 permit + C$85 biometrics',
			baseOdds: 0.4, waitMs: 48 * HOUR, ticket: M(1_400), status: 'student',
			blurb: 'A college in Brampton. Nigeria\'s study-permit refusal rate is above 60 %. Not a joke.'
		},
		work: {
			minEnglish: 65, needsExportLevel: 3, offerFee: 0, offerOdds: 0,
			pool: { intervalMs: 24 * HOUR, odds: 0.2, name: 'Express Entry draw' }, deposit: 0,
			proofOfFunds: M(2_000), realProofOfFunds: 'C$14,690 for one person',
			visaFee: M(1_450), realVisaFee: 'C$1,365 PR fees + C$85 biometrics',
			baseOdds: 0.95, waitMs: 48 * HOUR, ticket: M(1_400), status: 'pr',
			blurb: 'Enter the pool, pray for a draw, land as a permanent resident. The dream route.'
		}
	},
	us: {
		study: {
			minEnglish: 60, offerFee: M(75), offerOdds: 0.4, deposit: M(2_000),
			proofOfFunds: M(2_500), realProofOfFunds: 'Whatever the I-20 says. Usually $30,000+',
			visaFee: M(535), realVisaFee: '$185 visa + $350 SEVIS',
			baseOdds: 0.5, waitMs: 12 * HOUR, interview: true, ticket: M(1_100), status: 'student',
			blurb: 'Interview at the embassy. Two minutes. 214(b) is a sentence every Nigerian knows.'
		},
		work: {
			minEnglish: 0, needsExportLevel: 4, offerFee: 0, offerOdds: 0.1,
			pool: { intervalMs: 72 * HOUR, odds: 0.25, name: 'H-1B lottery' }, deposit: 0,
			proofOfFunds: 0, realProofOfFunds: 'None. The employer pays.',
			visaFee: M(315), realVisaFee: '$205 visa + $110 fraud fee, employer pays the rest',
			baseOdds: 0.95, waitMs: 24 * HOUR, ticket: M(1_100), status: 'worker',
			blurb: 'An employer sponsors you, then a lottery decides. Twice the gate, half the odds.'
		}
	}
};

export const VISA = {
	adminProcessingChance: 0.1,
	adminProcessingMs: 24 * HOUR,
	savingsBonusMultiple: 2,
	savingsBonus: 10,
	englishBonusPerHalfBand: 5,
	englishBonusMax: 15,
	lowVibesPenalty: -15,
	/** each arrest on your record, at home or abroad, costs this much at the embassy, down to recordPenaltyMax */
	recordPenalty: -5,
	recordPenaltyMax: -20,
	/** prophecy, seed or charm: +2 on the next application only; they do not stack */
	prophecyBonus: 2,
	borrowAmount: M(300_000)
};

export const INTERVIEW_QUESTIONS: Record<string, { q: string; options: { key: string; label: string; delta: number }[] }> = {
	why: {
		q: 'Why do you want to study in the United States?',
		options: [
			{ key: 'return', label: 'To gain skills and return home to build Nigeria.', delta: 5 },
			{ key: 'stay', label: 'To get a job and stay, honestly.', delta: -20 },
			{ key: 'uncle', label: 'My uncle lives in Houston.', delta: -10 }
		]
	},
	funds: {
		q: 'Who is paying for your studies?',
		options: [
			{ key: 'self', label: 'My savings. Here is the statement.', delta: 5 },
			{ key: 'god', label: 'God will provide.', delta: -15 },
			{ key: 'gofundme', label: 'A GoFundMe. It is at 12 %.', delta: -20 }
		]
	},
	ties: {
		q: 'What ties do you have to Nigeria?',
		options: [
			{ key: 'family', label: 'My family, my job, and a plot of land in Epe.', delta: 5 },
			{ key: 'none', label: 'Ties? Sir, have you seen the exchange rate?', delta: -20 },
			{ key: 'dog', label: 'My dog.', delta: -5 }
		]
	}
};

export interface AbroadJob {
	name: string;
	place: string;
	skill: SkillKey;
	pay: number;
	payVar?: number;
	energy: number;
	partTime: boolean;
	career?: string;
	blurb: string;
}

export const ABROAD_JOBS: Record<City, Record<string, AbroadJob>> = {
	lagos: {},
	abuja: {},
	ph: {},
	london: {
		warehouse: { name: 'Fulfilment centre, Tilbury', place: 'warehouse', skill: 'fitness', pay: M(96), energy: 30, partTime: true, blurb: 'Ten-hour shifts. Your watch counts steps. So does theirs.' },
		care: { name: 'Care home night shift', place: 'carehome', skill: 'charisma', pay: M(92), energy: 30, partTime: true, blurb: 'Mrs Patterson thinks you are her son. Let her.' },
		delivery: { name: 'Delivery rider', place: 'peckham', skill: 'hustle', pay: M(60), payVar: M(50), energy: 25, partTime: true, blurb: 'Rain. Always rain.' },
		retail: { name: 'Supermarket shift', place: 'tesco', skill: 'charisma', pay: M(85), energy: 25, partTime: true, blurb: '"Unexpected item in bagging area."' },
		security: { name: 'Security guard', place: 'canary', skill: 'fitness', pay: M(105), energy: 35, partTime: true, blurb: 'Night. Door. Standing. You have an SIA badge now.' },
		techbro: { name: 'Software engineer', place: 'shoreditch', skill: 'coding', pay: M(190), energy: 30, partTime: false, career: 'techbro', blurb: 'Hybrid. Two days in Shoreditch. Overpriced sandwich for lunch.' },
		nurse: { name: 'Staff nurse', place: 'nhs', skill: 'fitness', pay: M(150), energy: 35, partTime: false, career: 'nurse', blurb: 'Band 5. Twelve-hour shifts. The trust thanks you with a lanyard.' },
		accountant: { name: 'Accountant', place: 'canary', skill: 'charisma', pay: M(160), energy: 25, partTime: false, career: 'accountant', blurb: 'Canary Wharf. Spreadsheets in GBP.' },
		oil: { name: 'North Sea field engineer', place: 'canary', skill: 'fitness', pay: M(200), energy: 35, partTime: false, career: 'oil', blurb: 'Head office in Canary Wharf, two weeks on a platform off Aberdeen. The helicopter is the scary part.' }
	},
	toronto: {
		warehouse: { name: 'Fulfilment centre, Brampton', place: 'brampton', skill: 'fitness', pay: M(130), energy: 30, partTime: true, blurb: 'Everyone in the break room speaks Yoruba.' },
		timmies: { name: 'Coffee shop', place: 'timmies', skill: 'cooking', pay: M(110), energy: 25, partTime: true, blurb: 'Drive-thru at 6 am in January. Character building.' },
		uber: { name: 'Food courier', place: 'downtown', skill: 'hustle', pay: M(80), payVar: M(60), energy: 25, partTime: true, blurb: 'Snow tires are not optional.' },
		security: { name: 'Condo security', place: 'downtown', skill: 'fitness', pay: M(125), energy: 35, partTime: true, blurb: 'A desk, a monitor, and residents who do not say hello.' },
		psw: { name: 'Personal support worker', place: 'hospital', skill: 'fitness', pay: M(135), energy: 35, partTime: true, blurb: 'Ontario cannot run without you. Ontario will not say so.' },
		techbro: { name: 'Software developer', place: 'downtown', skill: 'coding', pay: M(240), energy: 30, partTime: false, career: 'techbro', blurb: 'A bank. There is always a bank.' },
		nurse: { name: 'Registered nurse', place: 'hospital', skill: 'fitness', pay: M(230), energy: 35, partTime: false, career: 'nurse', blurb: 'Licensing took a year. Pay is good. Winters are not.' },
		accountant: { name: 'Accountant', place: 'bay', skill: 'charisma', pay: M(210), energy: 25, partTime: false, career: 'accountant', blurb: 'CPA pathway. Bay Street adjacent.' },
		oil: { name: 'Oil sands engineer', place: 'bay', skill: 'fitness', pay: M(260), energy: 35, partTime: false, career: 'oil', blurb: 'Bay Street hires you, Fort McMurray keeps you. Minus forty, and the pay makes you forget. Briefly.' }
	},
	houston: {
		warehouse: { name: 'Fulfillment center', place: 'warehouse', skill: 'fitness', pay: M(120), energy: 30, partTime: true, blurb: 'It is 38 degrees. The warehouse is 38 degrees.' },
		uber: { name: 'Rideshare driver', place: 'downtown', skill: 'hustle', pay: M(90), payVar: M(70), energy: 25, partTime: true, blurb: 'Houston is 50 miles wide. You will see all of it.' },
		retail: { name: 'Grocery shift', place: 'heb', skill: 'charisma', pay: M(100), energy: 25, partTime: true, blurb: 'Texans love this supermarket like a football team.' },
		security: { name: 'Security guard', place: 'midtown', skill: 'fitness', pay: M(115), energy: 35, partTime: true, blurb: 'A parking lot the size of Ikeja.' },
		cna: { name: 'Nursing assistant', place: 'medcenter', skill: 'fitness', pay: M(125), energy: 35, partTime: true, blurb: 'Medical Center. Biggest in the world. You park a mile away.' },
		techbro: { name: 'Software engineer', place: 'downtown', skill: 'coding', pay: M(300), energy: 30, partTime: false, career: 'techbro', blurb: 'Oil company. Remote. Dollars.' },
		nurse: { name: 'Registered nurse', place: 'medcenter', skill: 'fitness', pay: M(280), energy: 35, partTime: false, career: 'nurse', blurb: 'Texas Medical Center. Travel nursing pays even more.' },
		accountant: { name: 'Accountant', place: 'downtown', skill: 'charisma', pay: M(230), energy: 25, partTime: false, career: 'accountant', blurb: 'Energy sector. The other energy.' },
		oil: { name: 'Offshore field engineer', place: 'downtown', skill: 'fitness', pay: M(320), energy: 35, partTime: false, career: 'oil', blurb: 'Energy Corridor. Two weeks on the Gulf, two weeks off. Houston was waiting.' }
	}
};

export const ABROAD = {
	studentShiftCapPerWeek: 4,
	/**
	 * Every third week on a student visa (weeks 3 and 6) is a term break: part-time shifts are uncapped, as real
	 * student visas allow full-time work in the vacations (release balance review: six weeks of four shifts left
	 * about 40 % of a student's sessions with nothing to work). engine.studentShiftCap is the one rule.
	 */
	studentBreakEvery: 3,
	graduateAfterWeeks: 6,
	prAfterWeeks: 8,
	prSavings: { GBP: M(3_000), CAD: M(4_000), USD: M(4_000), NGN: 0 } as Record<Currency, number>,
	/** taken from savings when PR is granted: ILR £2,885, Canada C$1,525, US green card $1,440 */
	prFee: { GBP: M(2_885), CAD: M(1_525), USD: M(1_440), NGN: 0 } as Record<Currency, number>,
	citizenAfterWeeks: 16,
	/** naturalisation: UK £1,605, Canada C$630, US N-400 $760; paid once you pass the citizenship test */
	citizenFee: { GBP: M(1_605), CAD: M(630), USD: M(760), NGN: 0 } as Record<Currency, number>,
	/** the citizenship test: pass odds before English, energy, and the wait before a retake (÷ TIME_SCALE) */
	citizenTest: { pass: 0.75, energy: 15, retakeMs: 24 * HOUR, names: { GBP: 'Life in the UK test', CAD: 'Canadian citizenship test', USD: 'US civics test', NGN: '' } as Record<Currency, string> },
	ijgbAfterWeeks: 4,
	ijgbDays: 3,
	ijgbTicket: { GBP: M(900), CAD: M(1_600), USD: M(1_400), NGN: 0 } as Record<Currency, number>,
	/** retired (SIM-SPEC §1.3): new shifts carry ride: 0 and you pay the trip fare instead (TRANSPORT); nothing reads this */
	rideCostPerShift: M(25),
	passWeeks: 4,
	winterMonths: [10, 11, 0, 1],
	winterRegenPenalty: 0.3,
	/** a heated room in winter: regen × (1 + this × home heating), on top of the coat (Japa Home review fix: heaters were useless once you owned a coat) */
	winterHeatBonus: 0.1,
	/** wardrobe that fights the cold: owning one of these is as good as the shop coat; boots alone halve the penalty */
	warmWear: ['puffer'] as string[],
	warmBoots: ['boots'] as string[],
	/** black-tax asks abroad: about 0.7 a day */
	eventChancePerHour: 0.03,
	/**
	 * Black tax has teeth (release balance review: paying every ask and refusing every ask ended the same way).
	 * What home asks for grows with what they hear you earn: the listed ask × max(1, your best shift's pay in
	 * naira / askScaleNaira). A student on a £96 warehouse shift still gets the listed ₦150,000; a London
	 * engineer gets about twice that, a Houston field engineer two and a half times.
	 */
	askScaleNaira: 200_000,
	/** saying no to a black-tax ask */
	refusePressure: 15,
	/** after a no, calls home bring no pressure relief for this long (÷ TIME_SCALE) */
	refuseColdMs: 24 * HOUR,
	/** pressure above TIME.pressureStallsVibesAbove abroad: the phone rings all shift, pay × (1 − this) */
	pressurePayPenalty: 0.15,
	sendFeePct: 0.02,
	/** smallest transfer home, in naira: below this the fee rounds to nothing */
	sendMinNaira: 1_000,
	pressureReliefPerNaira: 1 / 10_000,
	pressureReliefMax: 35
};

export interface EventEffect {
	cash?: number; /** a clinic bill: health insurance pays it */ medical?: boolean; vibes?: number; pressure?: number; energy?: number; hygiene?: number; land?: number; detainMs?: number;
	/** an item the text says was taken (the iPhone): removed if you own it */
	loseItem?: string;
	chance?: { p: number; then: EventEffect; else: EventEffect };
	/** what happened, for this branch of a chance; replaces the option's either-or line */
	log?: string;
	// ---- Japa Houses (PROPERTY-SPEC §4.2): applied by houses.ts applyHouseEffect to pendingEvent.prop / .unit ----
	/** the rent on your lease here × this (rentReview) */
	leaseRent?: number;
	/** the landlord gives notice on your lease here: 'sale' refunds everything, 'leave' as giving notice */
	notice?: 'sale' | 'leave';
	/** condition points on the house */
	condition?: number;
	/** pay this share of the house's value (omo onile) */
	cashPctValue?: number;
	/** mood of the tenant (with a unit) or of every tenant */
	mood?: number;
	/** the tenant's rent × this (capped at market × 1.75) */
	tenantRent?: number;
	tenantLeaves?: true;
	/** serve your quit notice on the tenant (the lawyer's fee applies) */
	tenantNotice?: true;
	use?: 'family' | 'mummy';
	sign?: true;
	meters?: true;
	/** the landlord's caretaker "borrows" your cheapest piece here */
	pieceLose?: 'cheapest';
	/** start perfecting the title (its fee applies) */
	perfect?: true;
	/** naira sent home (counts in sentHomeNaira, like black tax) */
	send?: number;
	/** pay pendingEvent.amount (naira minor) */
	payAmount?: true;
	/** Uncle Bayo spends it on the roof: condition + points × his honesty */
	repairByHonesty?: true;
	/** the lawyer audits Uncle Bayo (its fee applies) */
	audit?: 'lawyer';
	/** after a reveal */
	bayo?: 'confront' | 'fire' | 'keep';
}
export interface EventDef {
	key: string;
	/** 'any': both sides of the japa (a house back home follows you abroad) */
	phase: 'ng' | 'abroad' | 'any';
	text: string;
	askNaira?: number;
	weight: number;
	/** car, land; Japa Houses (PROPERTY-SPEC §4.2): renter (a lease here), owner, landlord (a tenant), vacantOwner, bayo */
	requires?: 'car' | 'land' | 'renter' | 'owner' | 'landlord' | 'vacantOwner' | 'bayo';
	/** only after one of these nights out, within NIGHT_WINDOW_MS (nobody wakes up in Lekki who never went out) */
	after?: NightKind[];
	/** Wave 0.3: hook-ups and the club's morning after only find players who said they are 18 or over (engine isAdult) */
	adult?: boolean;
	/** only in these cities (the text names their streets) */
	cities?: City[];
	/** renter events: only under these landlords (LANDLORDS keys) */
	landlords?: string[];
	/** landlord events: only in a compound (more than one unit) */
	compound?: true;
	options: { key: string; label: string; effect: EventEffect; log: string }[];
}

export const EVENTS: EventDef[] = [
	// black tax, abroad
	{ key: 'aunty', phase: 'abroad', text: 'Aunty Bisi is in hospital. Mummy says "just ₦150,000, they will discharge her".', askNaira: 150_000, weight: 3, options: [] },
	{ key: 'fees', phase: 'abroad', text: "Your cousin's school fees are due. You are the one abroad. ₦200,000.", askNaira: 200_000, weight: 3, options: [] },
	{ key: 'generator', phase: 'abroad', text: 'The generator at home has died. "₦350,000 for a new one. You know how NEPA is."', askNaira: 350_000, weight: 2, options: [] },
	{ key: 'christmas', phase: 'abroad', text: '"What are you sending for Christmas?" It is not Christmas. ₦100,000.', askNaira: 100_000, weight: 3, options: [] },
	{ key: 'wedding', phase: 'abroad', text: 'Your brother is getting married. Aso ebi, hall, DJ. ₦500,000 is "your part".', askNaira: 500_000, weight: 1, options: [] },
	{ key: 'phone', phase: 'abroad', text: "Daddy's phone fell inside water. He has sent the model he wants. ₦400,000.", askNaira: 400_000, weight: 2, options: [] },
	{ key: 'church', phase: 'abroad', text: 'Your mother pledged ₦250,000 at church. In your name. In public.', askNaira: 250_000, weight: 2, options: [] },
	{ key: 'landlord', phase: 'abroad', text: 'Landlord at home has increased rent. "Just send ₦300,000, we will manage the rest."', askNaira: 300_000, weight: 2, options: [] },
	// Lagos street life
	{ key: 'police', phase: 'ng', cities: ['lagos'], text: 'Police stop at Ojota. "Wetin you carry? Open your phone." Your phone has a group chat called Japa Plans.', weight: 4, options: [
		{ key: 'pay', label: 'Pay ₦5,000 "for the boys"', effect: { cash: -5_000 }, log: 'You paid. He said "God bless you, go and sin no more."' },
		{ key: 'argue', label: 'Argue your rights', effect: { chance: { p: 0.4, then: { energy: -25, vibes: -10, log: 'Two hours at the station, then "go". Rights are a premium feature, but today you had them.' }, else: { energy: -40, vibes: -15, cash: -20_000, log: 'Four hours at the station and ₦20,000 for "bail". You learned that rights are a premium feature.' } } }, log: 'Two hours at the station. You learned that rights are a premium feature.' }
	] },
	{ key: 'auntyBlessing', phase: 'ng', text: 'Aunty heard you are "travelling". She wants ₦100,000 "for prayers and the blessing".', weight: 3, options: [
		{ key: 'pay', label: 'Pay for the blessing', effect: { cash: -100_000, pressure: -12 }, log: 'She prayed for twenty minutes. The visa is now spiritually approved.' },
		{ key: 'refuse', label: 'Say you are "still planning"', effect: { pressure: 12, vibes: -4 }, log: '"Okay o." The family group chat went quiet. That is worse.' }
	] },
	{ key: 'yahoo', phase: 'ng', after: ['club'], adult: true, text: 'A guy at the club says he can "put you on". Fast money. "Just format and client, nothing serious."', weight: 2, options: [
		{ key: 'yes', label: 'Collect the format', effect: { chance: { p: 0.5, then: { cash: 500_000, vibes: -10, pressure: 5, log: 'The format worked. Mummy asked where the money came from. You said "crypto".' }, else: { cash: -250_000, detainMs: 24 * HOUR, vibes: -25, log: 'The Economic Crimes Squad of Your Dreams came at 5 am. They took the laptop, ₦250,000 "for the case", and your peace.' } } }, log: 'Fast money has a fast ending. Check your feed.' },
		{ key: 'no', label: 'Decline, keep your name', effect: { vibes: 5 }, log: 'You said no. Your mother does not know how close that was.' }
	] },
	{ key: 'nepa', phase: 'ng', text: 'NEPA bill: ₦28,000 for light you did not see. The "estimated billing" committee thanks you.', weight: 3, options: [
		{ key: 'pay', label: 'Pay it', effect: { cash: -28_000 }, log: 'Paid. Light came on for forty minutes to celebrate.' },
		{ key: 'ignore', label: 'Ignore it', effect: { chance: { p: 0.6, then: { log: 'Nobody came. NEPA forgot you. This time.' }, else: { energy: -20, vibes: -10 } } }, log: 'They came with a ladder. Negotiations were held.' }
	] },
	{ key: 'fuel', phase: 'ng', requires: 'car', text: 'Fuel scarcity. The queue is 4 hours; black-market fuel is ₦2,000 a litre by the road.', weight: 2, options: [
		{ key: 'black', label: 'Buy black-market fuel (₦40,000)', effect: { cash: -40_000 }, log: 'Your engine coughed but moved. The fuel was partly water.' },
		{ key: 'queue', label: 'Join the queue', effect: { energy: -35, vibes: -8 }, log: 'Four hours. You made two friends and lost one.' }
	] },
	{ key: 'omoOnile', phase: 'ng', requires: 'land', text: 'Omo onile have resold one of your plots in Epe. To two other people. The paper you have is "the real one", they say.', weight: 2, options: [
		{ key: 'settle', label: 'Settle them (₦120,000)', effect: { cash: -120_000, pressure: 3 }, log: 'Settled. For now. They will be back with a new chairman.' },
		{ key: 'lose', label: 'Let it go', effect: { land: -1, vibes: -12 }, log: 'One plot gone. The land was flooding anyway, they said.' }
	] },
	{ key: 'malaria', phase: 'ng', text: 'Malaria. The "ordinary headache" has become a bed, a drip and a bill. The clinic wants ₦35,000.', weight: 3, options: [
		{ key: 'clinic', label: 'Go to the clinic (₦35,000)', effect: { cash: -35_000, medical: true, energy: -10 }, log: 'Two drips and a lecture about nets. You are alive. 🛡️' },
		{ key: 'self', label: 'Self-medicate with agbo and paracetamol', effect: { chance: { p: 0.5, then: { energy: -20, vibes: -5 }, else: { energy: -45, vibes: -15, hygiene: -10 } } }, log: 'The agbo seller said it would work. It half worked.' }
	] },
	{ key: 'danfo', phase: 'ng', cities: ['lagos'], text: 'Danfo conductor has no change for your ₦1,000. "Go and come."', weight: 3, options: [
		{ key: 'wait', label: 'Wait for the change', effect: { energy: -8 }, log: 'He came back after ten minutes with ₦700. Lagos tax.' },
		{ key: 'leave', label: 'Leave it, it is small', effect: { cash: -1_000, vibes: 2 }, log: 'Big man energy. He called you "my chairman".' }
	] }
];

/**
 * Japa Houses (PROPERTY-SPEC §4.3): 14 rolled, 1 generated (bayoReveal, weight 0). houses.ts eventEligible picks the target
 * (pendingEvent.prop / .unit / .amount) and fills {area} {unit} {name} {amount} {n}; applyHouseEffect applies the house fields.
 * Property events together are at most a quarter of the pool, and at most one a week (÷ TIME_SCALE).
 */
export const HOUSE_EVENTS: EventDef[] = [
	// renters (a lease where you are)
	{ key: 'gateTen', phase: 'ng', requires: 'renter', landlords: ['alhaji', 'pastorLL', 'colonel'], weight: 2, text: '10:04 pm. The gate is locked. Your landlord is on the balcony in a singlet, holding the key like a trophy.', options: [
		{ key: 'beg', label: 'Beg', effect: { vibes: -5, energy: -5 }, log: 'He opened at 10:40, after a lecture on "this generation".' },
		{ key: 'climb', label: 'Climb the fence', effect: { chance: { p: 0.5, then: { hygiene: -15, log: 'You made it. Your trousers did not.' }, else: { pressure: 8, log: "Tomorrow's compound meeting is about you." } } }, log: 'Over the fence.' }
	] },
	{ key: 'rentReview', phase: 'ng', requires: 'renter', weight: 1.5, text: 'Your landlord has "reviewed" the rent. +25 % from Saturday. Reason: "Dollar." You said rent is in naira. The landlord said "Dollar."', options: [
		{ key: 'accept', label: 'Accept', effect: { leaseRent: 1.25 }, log: 'You accepted. The landlord said "God will provide." They meant you.' },
		{ key: 'negotiate', label: 'Negotiate', effect: { chance: { p: 0.5, then: { leaseRent: 1.1, log: 'Settled at +10 % and a bag of rice "for the house".' }, else: { leaseRent: 1.25, vibes: -5, log: 'The landlord did not move. +25 %, and a lecture.' } } }, log: 'The negotiation was held on the balcony.' },
		{ key: 'threaten', label: 'Threaten to move', effect: { chance: { p: 0.3, then: { log: 'Your landlord blinked first. A Lagos miracle.' }, else: { notice: 'leave', log: 'The landlord said "then move".' } } }, log: 'You threatened to move.' }
	] },
	{ key: 'borehole', phase: 'ng', requires: 'renter', weight: 1.5, text: "Compound meeting. Everybody pays ₦15,000 for a new borehole. The old one works. The driller is the landlord's brother.", options: [
		{ key: 'pay', label: 'Pay ₦15,000', effect: { cash: -15_000 }, log: 'Water came out. Brown, but it came.' },
		{ key: 'refuse', label: 'Refuse', effect: { chance: { p: 0.5, then: { pressure: 5, hygiene: -10, log: 'No water for people who "do not contribute".' }, else: { pressure: 5, log: 'The meeting called you "that one". The water still comes.' } } }, log: 'You refused.' }
	] },
	{ key: 'buildingSold', phase: 'ng', requires: 'renter', weight: 0.3, text: 'The landlord sold the building to a church. All tenants: seven days. "God\'s own project."', options: [
		{ key: 'pack', label: 'Start packing', effect: { notice: 'sale' }, log: 'The church has already painted the gate. Your caution and every Saturday you paid for come back when the notice runs out.' }
	] },
	{ key: 'caretakerLevy', phase: 'ng', requires: 'renter', landlords: ['chief'], weight: 1.5, text: 'Baba Caretaker is collecting ₦5,000 "security levy". There is no security. There is Baba.', options: [
		{ key: 'pay', label: 'Pay ₦5,000', effect: { cash: -5_000 }, log: 'Receipt from a book with no pages.' },
		{ key: 'refuse', label: 'Refuse', effect: { chance: { p: 0.3, then: { pieceLose: 'cheapest', log: 'Something of yours "grew legs".' }, else: { log: 'Baba wrote your name in a book. The book has pages now.' } } }, log: 'You refused.' }
	] },
	// owners
	{ key: 'omoOnileHouse', phase: 'any', requires: 'owner', weight: 1.5, text: 'Omo onile at the gate of your {area} house with a receipt book: foundation levy, roofing levy, family levy. The house was built in 2009.', options: [
		{ key: 'settle', label: 'Settle them (2 % of the value)', effect: { cashPctValue: 0.02 }, log: 'Receipt issued. The family has fourteen other branches.' },
		{ key: 'police', label: 'Call the police (₦5,000 "mobilisation")', effect: { chance: { p: 0.5, then: { cash: -5_000, log: 'They left. They will be back with a new chairman.' }, else: { cash: -5_000, cashPctValue: 0.02, log: 'The DPO knows their father. You settled anyway.' } } }, log: 'The police came.' },
		{ key: 'perfect', label: 'Perfect your title', effect: { perfect: true }, log: 'The lawyer said "two days". The omo onile said "we will see".' }
	] },
	{ key: 'notForSale', phase: 'any', requires: 'owner', weight: 1.5, text: 'Somebody is selling your {area} house on three websites. The photos are yours. The phone number is not.', options: [
		{ key: 'paint', label: 'Paint THIS HOUSE IS NOT FOR SALE (₦8,000)', effect: { cash: -8_000, sign: true }, log: 'Painted in red. The fake listings stopped.' },
		{ key: 'ignore', label: 'Ignore it', effect: { chance: { p: 0.2, then: { condition: -10, pressure: 10, log: 'A buyer arrived with a lawyer and a bulldozer driver. You arrived faster.' }, else: { log: 'Nobody came. This time.' } } }, log: 'You ignored it.' }
	] },
	{ key: 'familySquat', phase: 'any', requires: 'vacantOwner', weight: 1.5, text: 'Mummy has "allowed" Uncle Dayo to stay in your empty {area} house "for two weeks". It has been seven. He has installed his own generator and his own opinions about your paint.', options: [
		{ key: 'stay', label: 'Let him stay', effect: { use: 'family', pressure: -15 }, log: 'He prayed for you. Loudly. In your parlour.' },
		{ key: 'out', label: 'Send him out', effect: { pressure: 20 }, log: 'The family group renamed itself "Those Who Remember Where They Came From".' },
		{ key: 'rent', label: 'Ask for small rent', effect: { chance: { p: 0.3, then: { cash: 5_000, use: 'family', log: 'He paid, with a lecture.' }, else: { pressure: 10, log: 'Family does not pay rent. Then he asked for light money.' } } }, log: 'You asked Uncle Dayo for rent.' }
	] },
	{ key: 'mummyMoveIn', phase: 'abroad', requires: 'vacantOwner', weight: 2, text: "Mummy's landlord has increased her rent again. She has noticed that your {area} house is empty.", options: [
		{ key: 'move', label: 'Let Mummy move in', effect: { use: 'mummy' }, log: 'She has already rearranged the kitchen and the family group chat.' },
		{ key: 'send', label: 'Send ₦300,000', effect: { send: 300_000 }, log: 'Sent. Her landlord said "God bless that your pikin abroad", then increased it again.' },
		{ key: 'managing', label: 'Say you are "managing"', effect: { pressure: 12 }, log: '"Okay o." The house stays empty. So does the conversation.' }
	] },
	// landlords (a tenant in one of your houses)
	{ key: 'tenantChurch', phase: 'any', requires: 'landlord', weight: 1, text: '{name} in {unit} has lent the parlour to a fellowship. Service from 9 am till "whenever the Spirit says". The neighbours are complaining.', options: [
		{ key: 'charge', label: 'Charge commercial rent', effect: { chance: { p: 0.6, then: { tenantRent: 1.3, log: 'Tithes are up.' }, else: { tenantLeaves: true, log: 'The fellowship followed them out.' } } }, log: 'You charged commercial rent.' },
		{ key: 'notice', label: 'Quit notice', effect: { tenantNotice: true }, log: 'You served the notice during the offering. Bold.' },
		{ key: 'choir', label: 'Join the choir', effect: { vibes: 6, pressure: -5, condition: -3 }, log: 'You now know all the words.' }
	] },
	{ key: 'tenantCousin', phase: 'any', requires: 'landlord', weight: 1.5, text: '{name}\'s cousin moved in. Then the cousin\'s wife. Then a man who has been "just visiting since March".', options: [
		{ key: 'perHead', label: 'Charge per head', effect: { tenantRent: 1.15, mood: -10 }, log: 'Rent up 15 %. The man visiting since March paid his share in tomatoes.' },
		{ key: 'pretend', label: 'Pretend not to see', effect: { condition: -5, mood: 10 }, log: 'Five people, one bathroom, one very happy tenant.' },
		{ key: 'notice', label: 'Quit notice', effect: { tenantNotice: true }, log: 'The cousin left first. The man visiting since March is still visiting.' }
	] },
	{ key: 'nepaSplit', phase: 'any', requires: 'landlord', compound: true, weight: 1.5, text: 'NEPA sent one estimated bill for the whole {area} compound: ₦96,000. {n} tenants, {n} opinions.', options: [
		{ key: 'share', label: 'Pay and share it (₦96,000)', effect: { chance: { p: 0.6, then: { cash: -26_000, log: 'You paid ₦96,000 and collected ₦70,000 back. Room 4 swears it is only a phone charger.' }, else: { cash: -96_000, log: 'You paid ₦96,000. The tenants paid in opinions.' } } }, log: 'You paid the bill.' },
		{ key: 'meters', label: 'Install prepaid meters (₦120,000)', effect: { cash: -120_000, meters: true }, log: 'The arguments are now private.' },
		{ key: 'sort', label: '"Sort yourselves"', effect: { mood: -15 }, log: 'The meeting lasted four hours and solved nothing.' }
	] },
	// Uncle Bayo (a house he manages)
	{ key: 'bayoCamry', phase: 'any', requires: 'bayo', weight: 1, text: 'Your cousin posted Uncle Bayo\'s new saloon on his status. Caption: "God did." You know which Saturdays God did.', options: [
		{ key: 'audit', label: 'Audit now (the lawyer, ₦50,000)', effect: { audit: 'lawyer' }, log: 'The Lawyer of Your Dreams has the file.' },
		{ key: 'like', label: 'Like the post', effect: { vibes: 1 }, log: 'He replied "God bless you, my dear."' }
	] },
	{ key: 'bayoRoof', phase: 'any', requires: 'bayo', weight: 1.5, text: 'Uncle Bayo in the family group chat: "Tenants for {area} say roof dey leak. Send {amount} for cement."', options: [
		{ key: 'send', label: 'Send it', effect: { payAmount: true, repairByHonesty: true }, log: 'He sent a photo of the new roof.' },
		{ key: 'photos', label: 'Ask for photos', effect: {}, log: 'He sent one. Is that the same goat?' },
		{ key: 'lawyer', label: 'Send a lawyer (₦50,000)', effect: { audit: 'lawyer' }, log: 'The Lawyer of Your Dreams is on the way. Uncle Bayo is "travelling".' }
	] },
	// generated after an audit reveal, never rolled
	{ key: 'bayoReveal', phase: 'any', requires: 'bayo', weight: 0, text: "The lawyer's report on {area} is in. Uncle Bayo is waiting by the phone.", options: [
		{ key: 'confront', label: 'Confront him', effect: { bayo: 'confront' }, log: 'You called Uncle Bayo.' },
		{ key: 'fire', label: 'Fire him', effect: { bayo: 'fire', pressure: 15 }, log: 'The family group renamed itself "Those Who Remember Where They Came From". The agent has the keys.' },
		{ key: 'keep', label: 'Keep him', effect: { bayo: 'keep', vibes: 2 }, log: 'He is family.' }
	] }
];
EVENTS.push(...HOUSE_EVENTS);
/** the house events' keys (houses.ts applies their targets and effects) */
export const HOUSE_EVENT_KEYS: ReadonlySet<string> = new Set(HOUSE_EVENTS.map((e) => e.key));

// ---------- hustles: the shortcuts everybody hears about before they japa ----------
export type HustleOutcome = 'passportNow' | 'offer' | 'fakeOffer' | 'vanish' | 'pofPass' | 'pofCaught' | 'english75' | 'testBan' | 'skipWait' | 'oddsBonus' | 'nothing';
export interface HustleDef {
	name: string;
	emoji: string;
	price: number;
	blurb: string;
	/** which Japa-desk step it pretends to solve */
	stage: 'passport' | 'offer' | 'funds' | 'english' | 'visa' | 'any';
	/**
	 * A hidden result (fakeOffer, pofCaught) must read exactly like its honest twin (offer, pofPass): the
	 * embassy reveals it, not the feed (BLUEPRINT-GAPS §2; scripts/share-checks.ts asserts the texts match).
	 */
	outcomes: { w: number; kind: HustleOutcome; text: string }[];
}
export const HUSTLES: Record<string, HustleDef> = {
	passportExpress: { name: 'Express passport "connection"', emoji: '📘', price: M(150_000), stage: 'passport', blurb: 'NIS says six weeks. Oga at the counter says one hour, cash only.', outcomes: [
		{ w: 70, kind: 'passportNow', text: 'Passport in hand. The photo looks like a mugshot.' },
		{ w: 30, kind: 'nothing', text: '"Data capture failed. Come back tomorrow." Money? What money?' }
	] },
	agentEmeka: { name: 'Agent Emeka, visa & admission expert', emoji: '🕴️', price: M(800_000), stage: 'offer', blurb: 'Social media page, 40k followers, testimonials from his cousins. "Admission in 72 hours, no IELTS." The embassy still wants your IELTS.', outcomes: [
		{ w: 35, kind: 'offer', text: 'An offer letter arrived. It has a logo and a signature. You did not check the website.' },
		{ w: 45, kind: 'vanish', text: 'Agent Emeka\'s number is switched off. His page now sells wigs.' },
		{ w: 20, kind: 'fakeOffer', text: 'An offer letter arrived. It has a logo and a signature. You did not check the website.' }
	] },
	cosSeller: { name: 'Online "Certificate of Sponsorship" seller', emoji: '📄', price: M(2_000_000), stage: 'offer', blurb: 'A CoS for a care home in Luton that may or may not exist.', outcomes: [
		{ w: 40, kind: 'offer', text: 'A CoS arrived as "CoS_final_FINAL(2).pdf". The care home in Luton has a map pin.' },
		{ w: 60, kind: 'fakeOffer', text: 'A CoS arrived as "CoS_final_FINAL(2).pdf". The care home in Luton has a map pin.' }
	] },
	pofLoan: { name: 'Proof-of-funds "loan" for 48 hours', emoji: '🏦', price: M(150_000), stage: 'funds', blurb: 'A POF agent parks money in your account long enough for a statement. Interest: your future.', outcomes: [
		{ w: 65, kind: 'pofPass', text: 'Statement printed and stamped. The money left before you finished reading it.' },
		{ w: 35, kind: 'pofCaught', text: 'Statement printed and stamped. The money left before you finished reading it.' }
	] },
	ieltsCentre: { name: 'IELTS "special centre"', emoji: '🎓', price: M(400_000), stage: 'english', blurb: 'Guaranteed 7.5. The centre is a hotel room in Ikeja.', outcomes: [
		{ w: 50, kind: 'english75', text: 'Band 7.5. You did not sit the listening section. Nobody asked.' },
		{ w: 50, kind: 'testBan', text: '"Results withheld pending investigation." No test for 48 hours. The "centre" is now a hotel room again.' }
	] },
	slotAgent: { name: 'Embassy appointment slot from an agent', emoji: '📅', price: M(80_000), stage: 'visa', blurb: 'No slots until next year. He has one. Today, 2 pm. Bring cash.', outcomes: [
		{ w: 85, kind: 'skipWait', text: 'Slot confirmed. Your next visa wait is a quarter of the normal time.' },
		{ w: 15, kind: 'nothing', text: 'The slot was for someone else\'s passport number.' }
	] },
	prophecy: { name: 'Visa prophecy & anointing oil', emoji: '🕯️', price: M(20_000), stage: 'visa', blurb: '"I see you in London." It is a Tuesday.', outcomes: [
		{ w: 100, kind: 'oddsBonus', text: '+2 % on your next decision. Faith moves mountains slightly.' }
	] }
};
/**
 * Fail-state copy (BLUEPRINT-GAPS §4): say what happened, give the number, end with an emoji.
 * Where a row has several variants the engine picks hash32(`${p.id}:${count}`) % n, so a second failure reads a new line.
 * {n} is the count, {pool} the pool's name, {next} the wait until the next draw.
 */
export const FAIL_COPY = {
	drawLost: {
		ca: ['{pool} #{n}: not selected. Somebody with a PhD and French took your spot. Next draw in {next}. 🎣', '{pool} #{n}: no. You are "in the pool", like a fish nobody has caught. 🎣'],
		us: ['{pool} #{n}: not selected. Your employer\'s lawyer said "next year" in a tone. 🎰']
	} as Partial<Record<Dest, string[]>>,
	offerRejected: {
		study: ['Application #{n}: rejected. They spelt your name wrong in the rejection. 📭', 'Application #{n}: "A highly competitive year." It is always a highly competitive year. 📭'],
		work: ['Application #{n}: ghosted. They "went with another candidate". The candidate is the MD\'s nephew. 👻', 'Application #{n}: they loved you. They do not sponsor. 🙃']
	} as Record<Route, string[]>
};
export const PASSPORT = { price: M(70_000), waitMs: 48 * HOUR, realBlurb: 'NIS: 32 pages ₦50,000, 64 pages ₦100,000, "six weeks" that are never six weeks.' };
export const BAN_MS = 7 * DAY;
/** deported: the country you left will not look at your papers for this long */
export const DEPORT_BAN_MS = 2 * BAN_MS;
export const NG_EVENT_CHANCE_PER_HOUR = 0.04;

export const MILESTONE_POINTS: Record<string, number> = {
	english: 50,
	offer: 100,
	visa: 300,
	landed: 500,
	firstPay: 100,
	firstWinter: 100,
	graduate: 300,
	degree: 300,
	pr: 800,
	citizen: 1500,
	ijgb: 400,
	returnee: 600,
	married: 300,
	governor: 500,
	deported: -400,
	arrested: -50,
	/** Japa Houses: the landlord took it back (once per life) */
	evicted: -50,
	/** Japa Houses: keys to a home in your name; your first tenant (once per life each) */
	firstHome: 200,
	landlord: 100,
	jet: 2000
};

export const WEEK_MS = 7 * DAY;
export const LAGOS_UTC_OFFSET_MS = 1 * HOUR;

export const BILLBOARD_SLOTS: Readonly<Record<string, { name: string; city: City; priceNaira: number }>> = /* deferred INJ-3: null prototype, frozen (no 'constructor' or '__proto__' keys) */ Object.freeze(Object.assign(Object.create(null) as Record<string, { name: string; city: City; priceNaira: number }>, {
	lagos_danfo: { name: 'Danfo side panel, Lagos', city: 'lagos', priceNaira: 5_000 },
	lagos_airport: { name: 'Departures hall, MMIA', city: 'lagos', priceNaira: 15_000 },
	abuja_shehu: { name: 'Shehu Shagari Way, Abuja', city: 'abuja', priceNaira: 8_000 },
	ph_aba: { name: 'Aba Road, Port Harcourt', city: 'ph', priceNaira: 6_000 },
	london_tube: { name: 'Tube car card, London', city: 'london', priceNaira: 15_000 },
	toronto_ttc: { name: 'Streetcar, Toronto', city: 'toronto', priceNaira: 15_000 },
	houston_freeway: { name: 'I-10 billboard, Houston', city: 'houston', priceNaira: 15_000 }
}));

// ---------- cars (naira prices; abroad buys convert at today's rate) ----------
export interface CarDef { name: string; nick: string; emoji: string; price: number; upkeep: number; flex: number; model: string; tint: string }
export const CARS: Record<string, CarDef> = {
	boxer: { name: 'Tokunbo okada', nick: 'Your own okada', emoji: '🏍️', price: M(350_000), upkeep: M(3_000), flex: 1, model: 'car/sedan.glb', tint: '#1f2937' },
	corolla: { name: 'Second-hand saloon, 2008', nick: 'Tokunbo baby boy', emoji: '🚗', price: M(900_000), upkeep: M(8_000), flex: 2, model: 'car/sedan.glb', tint: '#d1d5db' },
	accord: { name: 'Sleek saloon', nick: 'Evil spirit', emoji: '🚗', price: M(1_800_000), upkeep: M(10_000), flex: 3, model: 'car/sedan.glb', tint: '#111827' },
	camry: { name: 'Family saloon', nick: 'Muscle', emoji: '🚗', price: M(3_000_000), upkeep: M(12_000), flex: 4, model: 'car/sedan.glb', tint: '#9ca3af' },
	sienna: { name: 'Family minivan', nick: 'Family bus', emoji: '🚐', price: M(5_500_000), upkeep: M(15_000), flex: 4, model: 'car/van.glb', tint: '#e5e7eb' },
	lexus: { name: 'Luxury crossover', nick: 'Big boy jeep', emoji: '🚙', price: M(7_500_000), upkeep: M(20_000), flex: 6, model: 'car/suv.glb', tint: '#f9fafb' },
	bmw3: { name: 'Executive saloon', nick: 'Corporate baller', emoji: '🚘', price: M(9_500_000), upkeep: M(22_000), flex: 6, model: 'car/sedan.glb', tint: '#1e3a8a' },
	prado: { name: 'Big family SUV', nick: "Daddy's jeep", emoji: '🚙', price: M(15_000_000), upkeep: M(28_000), flex: 7, model: 'car/suv.glb', tint: '#111827' },
	hilux: { name: 'Double-cab pickup', nick: "Oga's pickup", emoji: '🛻', price: M(20_000_000), upkeep: M(30_000), flex: 7, model: 'car/suv.glb', tint: '#f3f4f6' },
	x5: { name: 'Executive SUV', nick: 'Corporate big boy', emoji: '🚙', price: M(28_000_000), upkeep: M(40_000), flex: 8, model: 'car/suv.glb', tint: '#374151' },
	gwagon: { name: 'Boxy luxury SUV', nick: 'Odogwu box', emoji: '🖤', price: M(45_000_000), upkeep: M(60_000), flex: 10, model: 'car/suv.glb', tint: '#1f2937' },
	m5: { name: 'Performance saloon', nick: 'Third Mainland missile', emoji: '🏎️', price: M(55_000_000), upkeep: M(70_000), flex: 10, model: 'car/sedan.glb', tint: '#7f1d1d' },
	lx: { name: 'Flagship SUV', nick: "Senator's jeep", emoji: '🚙', price: M(120_000_000), upkeep: M(120_000), flex: 12, model: 'car/suv.glb', tint: '#fafaf9' },
	range: { name: 'British luxury SUV', nick: 'The big one', emoji: '🚙', price: M(180_000_000), upkeep: M(160_000), flex: 14, model: 'car/suv.glb', tint: '#0f172a' },
	bentayga: { name: 'Heritage luxury SUV', nick: 'Old money', emoji: '👑', price: M(280_000_000), upkeep: M(220_000), flex: 16, model: 'car/suv.glb', tint: '#14532d' },
	urus: { name: 'Super SUV', nick: 'Loud yellow', emoji: '🐂', price: M(380_000_000), upkeep: M(300_000), flex: 18, model: 'car/suv.glb', tint: '#facc15' },
	maybach: { name: 'Chauffeur limousine', nick: "Chairman's saloon", emoji: '🎩', price: M(450_000_000), upkeep: M(320_000), flex: 18, model: 'car/sedan.glb', tint: '#1c1917' },
	cullinan: { name: 'Ultra-luxury SUV', nick: 'Billionaire box', emoji: '💎', price: M(650_000_000), upkeep: M(400_000), flex: 20, model: 'car/suv.glb', tint: '#312e81' },
	phantom: { name: 'Ultra-luxury limousine', nick: 'The royal one', emoji: '👻', price: M(900_000_000), upkeep: M(500_000), flex: 22, model: 'car/sedan.glb', tint: '#f5f5f4' },
	chiron: { name: 'Hypercar', nick: 'The unbuyable', emoji: '🚀', price: M(2_500_000_000), upkeep: M(900_000), flex: 30, model: 'car/sedan.glb', tint: '#1d4ed8' }
};

// ---------- businesses and land (passive income, paid at the Saturday tick) ----------
export interface BusinessDef { name: string; emoji: string; price: number; weekly: number; blurb: string }
export const BUSINESSES: Record<string, BusinessDef> = {
	posKiosk: { name: 'POS kiosk', emoji: '💳', price: M(150_000), weekly: M(9_000), blurb: 'An umbrella, a machine, and a cousin to run it.' },
	carwash: { name: 'Car wash', emoji: '🚿', price: M(400_000), weekly: M(22_000), blurb: 'Two boys, one hose, and a speaker.' },
	laundry: { name: 'Laundry', emoji: '🧺', price: M(650_000), weekly: M(34_000), blurb: 'Dry cleaning for people who own agbada.' },
	buka: { name: 'Buka', emoji: '🍲', price: M(900_000), weekly: M(48_000), blurb: 'Mama Put franchise. The pepper is the business model.' },
	salon: { name: 'Salon', emoji: '💇🏾‍♀️', price: M(1_500_000), weekly: M(78_000), blurb: 'Braids, gist, and a generator that never sleeps.' },
	lounge: { name: 'Lounge', emoji: '🍹', price: M(4_000_000), weekly: M(190_000), blurb: 'Shisha, small chops, the same hit on repeat.' },
	estate: { name: 'Estate syndicate (Ibeju-Lekki)', emoji: '🏘️', price: M(12_000_000), weekly: M(520_000), blurb: 'A share of six flats you will never see. The syndicate sends a voice note every Saturday. Omo onile included.' },
	filling: { name: 'Filling station', emoji: '⛽', price: M(25_000_000), weekly: M(1_050_000), blurb: 'Fuel scarcity is your busy season.' }
};
/** value grows weeklyGrowth a week from when you bought; selling pays the agent and omo onile sellFee */
export const LAND = { price: M(250_000), weeklyGrowth: 0.02, sellFee: 0.1, max: 20, name: 'Plot of land, Epe' };

// ---------- casino, football betting, daily reward, governor, sea plots ----------
/**
 * Wave 0.2 (ROADMAP §3, owner question 2): stakes up to ₦100,000 (was ₦500,000), and a win and a loss move vibes by the
 * same small amount (was +8 / −6): a win never feels bigger than a loss. GAMBLE holds the limits shared with JapaBet.
 */
export const CASINO = { minStake: M(1_000), maxStake: M(100_000), winChance: 0.47, multiplier: 2, vibes: 2 };
/**
 * Shared by the casino and JapaBet: a net loss of at most ₦250,000 per Lagos day (local money abroad counts at the day's
 * rate), and a 30-minute cool-off after 3 losses in a row. Real time, never ÷ TIME_SCALE: it protects a person, not a run.
 * The day's ledger and the run of losses are the player's, not the life's: a new life keeps them (engine lifeCarry).
 */
export const GAMBLE = { dailyLossCap: M(250_000), coolOffAfter: 3, coolOffMs: 30 * MIN };
export const BETTING = {
	kickoffs: [16, 20], // Lagos hours, every day
	matchMs: 110 * MIN,
	minStake: M(100),
	/** Wave 0.2: the same ₦100,000 ceiling as the casino */
	maxStake: M(100_000),
	/** the bookie's cut: prices are payout / chance, so every pick returns at most ₦0.92 per ₦1 on average */
	payout: 0.92,
	teams: ['Eko Warriors', 'Mainland United', 'Island FC', 'Ikeja Rovers', 'Surulere City', 'Lekki Athletic', 'Apapa Dockers', 'Yaba Techies']
};
/**
 * The Blessing card (Wave 0.5, it replaced the daily streak that reset on a missed day): 7 slots, filled on any 7 Lagos
 * days, never in a row and never lost. Slot n pays base + perStreak × (n − 1): ₦2,000 up to ₦14,000 (£10 to £70 abroad).
 * A full card starts a new one. The day you fly abroad and every day of an IJGB December trip fill a slot by themselves.
 */
export const DAILY = {
	base: M(2_000),
	perStreak: M(2_000),
	/** slots on a Blessing card */
	maxStreak: 7,
	/** abroad the blessing is in local money (minor units), so it still matters after japa: £10 to £70 */
	abroad: { GBP: { base: M(10), perStreak: M(10) }, CAD: { base: M(15), perStreak: M(15) }, USD: { base: M(12), perStreak: M(12) } } as Record<Exclude<Currency, 'NGN'>, { base: number; perStreak: number }>
};
/**
 * Wave 0.6 (ROADMAP Addendum): the trust promise, said out loud on the landing page, the signup screen and /economy.
 * Every line is true today: no top-ups, nightly backups, exploit-proofed money paths, verified-only boards.
 */
export const TRUST_PROMISE = ['No top-ups: nothing here is for sale.', 'Your progress is backed up every night.', 'We never wipe honest players.', 'Verified accounts only on the boards.'] as const;
/**
 * Wave 0.4 (owner question 6): a count on the landing page or the HUD shows only at 50 or more, so a small world never
 * reads "0 online" and is never inflated. /economy keeps the exact figures.
 */
export const PUBLIC_COUNT_MIN = 50;
export const shownCount = (n: number | null | undefined): number | null => (typeof n === 'number' && Number.isFinite(n) && n >= PUBLIC_COUNT_MIN ? Math.floor(n) : null);
/**
 * Wave 0.1 (ROADMAP §4.1): the arc, step by step. The engine records each step once per life (a bit in cooldowns.pe, by
 * index, so never reorder: append) and players.ts counts it into progress_events after the commit. Aggregates only.
 */
export const PROGRESS_KEYS = ['born', 'job', 'shift1', 'checklist', 'passport_ordered', 'passport_ready', 'ielts_sat', 'ielts_opened', 'plan', 'offer', 'deposit', 'pof', 'visa_applied', 'decision_opened', 'refused', 'granted', 'flew', 'landed', 'pay_abroad', 'graduate', 'pr', 'citizen', 'ended'] as const;
export type ProgressKey = (typeof PROGRESS_KEYS)[number];
/**
 * Wave 0.1: what Japa Wrapped (1 Dec) will read, counted per player per Lagos year (tallies) and per Lagos day for the
 * whole world (metrics `w:*`). `refused:<reason>`, `granted:<dest>` and `landed:<city>` carry their suffix.
 */
export const TALLY_KEYS = ['shift', 'nepa', 'owambe', 'plate', 'btaxPaid', 'btaxRefused', 'refused', 'granted', 'landed'] as const;
/** the daily money hunt: a few looks a day, each costs a little energy; a miss tells you the area */
export const HUNT = { looksPerDay: 3, energy: 2 };
export const GOV = { runFee: M(50_000), stipend: M(500_000), name: 'Governor of Lagos' };
export const SEA_PLOTS = { price: M(5_000), days: 7, cols: 6, rows: 4, cell: 2.4, origin: { x: 196, y: 92 }, maxPerPlayer: 2 };

// ---------- intercity travel (Nigeria) ----------
export const NG_CITY_INFO: Record<'lagos' | 'abuja' | 'ph', { name: string; short: string; airport: string; code: string; welcome: string }> = {
	lagos: { name: 'Lagos', short: 'Lagos', airport: 'Murtala Muhammed International', code: 'LOS', welcome: 'Eko o ni baje.' },
	abuja: { name: 'Abuja', short: 'Abuja', airport: 'Nnamdi Azikiwe International', code: 'ABV', welcome: 'Barka da zuwa. Everything is far and quiet.' },
	ph: { name: 'Port Harcourt', short: 'PH', airport: 'Port Harcourt International, Omagwa', code: 'PHC', welcome: 'Ibaate. Mind the soot.' }
};
/** a trip's energy and vibes bonus lands once a Lagos day (engine travel); the jet gives no energy at all */
export const TRAVEL = {
	bus: { name: 'Night bus (coach)', emoji: '🚌', price: M(25_000), energy: -18, hygiene: -16, vibes: -4 },
	economy: { name: 'Economy fare', emoji: '✈️', price: M(90_000), energy: -5, hygiene: -3, vibes: 2 },
	business: { name: 'Business class', emoji: '🥂', price: M(360_000), energy: 0, hygiene: 0, vibes: 10 },
	first: { name: 'First class', emoji: '👑', price: M(810_000), energy: 5, hygiene: 0, vibes: 20 },
	jet: { name: 'Your private jet', emoji: '🛩️', price: 0, energy: 0, hygiene: 0, vibes: 15 }
};
export const JETS: Record<string, { name: string; emoji: string; price: number; upkeep: number; flex: number }> = {
	small: { name: 'Light jet', emoji: '🛩️', price: M(3_000_000_000), upkeep: M(4_000_000), flex: 25, },
	mid: { name: 'Midsize jet', emoji: '✈️', price: M(5_000_000_000), upkeep: M(7_000_000), flex: 35 },
	large: { name: 'Long-range jet', emoji: '🛫', price: M(9_000_000_000), upkeep: M(12_000_000), flex: 50 }
};

// ---------- home furniture: the Japa Home catalog (HOME-SPEC §3) lives in home.ts ----------

/** v1 furniture row. Kept for one release as a derived view of the 13 legacy keys (HOME-SPEC §3). */
export interface FurnitureDef { name: string; emoji: string; price: number; blurb: string; energyCap?: number; weeklyVibes?: number; belleSlow?: number; hygieneSlow?: number; noNepa?: boolean }
/**
 * @deprecated v1 view of HOME_ITEMS for the 13 legacy keys: same names, Lagos naira prices (minor units) and blurbs.
 * Effects now come from placed pieces in p.city through room.ts homeFx (best bed only, power, caps), so the
 * effect fields here are the item's raw numbers for display only; never sum them. Delete once nothing imports it.
 */
export const FURNITURE: Record<string, FurnitureDef> = Object.fromEntries(
	LEGACY_KEYS.map((k) => {
		const it = HOME_ITEMS[k];
		const fx: { sleep?: number; vibes?: number; belleSlow?: number; hs?: number } = it.fx;
		return [k, { name: it.name, emoji: it.emoji, price: M(it.ng ?? 0), blurb: it.blurb, energyCap: fx.sleep, weeklyVibes: fx.vibes, belleSlow: fx.belleSlow, hygieneSlow: fx.hs }];
	})
);


export const PARTY = { hostFee: M(50_000), minSpray: M(20_000), hours: 6, pickMin: 0.05, pickMax: 0.2, attendVibes: 15, attendBelle: 20 };
export const RADIO = { requestFee: M(2_000) };
export const FOOD_GIFT = { price: M(2_500), belle: 30 };
export const BAIL = { price: M(100_000) };

export const POLICIES: Readonly<Record<string, { name: string; banner: string; blurb: string }>> = /* deferred INJ-3: null prototype, frozen (no 'constructor' or '__proto__' keys) */ Object.freeze(Object.assign(Object.create(null) as Record<string, { name: string; banner: string; blurb: string }>, {
	owambe: { name: 'Owambe season', banner: '🎉 Owambe season is law this week: halls are free', blurb: 'Party hall fees waived. Spray responsibly.' },
	tax: { name: 'Tax holiday', banner: '💸 Tax holiday: every shift pays 10 % more', blurb: 'Lagos stops collecting for a week. Shifts pay 10 % extra.' },
	fuel: { name: 'Fuel subsidy', banner: '⛽ Fuel subsidy is back: car upkeep halved', blurb: 'Car upkeep halved. The queue is still long.' },
	light: { name: 'Light for all', banner: '💡 "Light for all": no NEPA bills this week', blurb: 'NEPA stops sending estimated bills. The light itself is not promised.' },
	curfew: { name: 'Curfew', banner: '🚓 Curfew: clubs cost double, police are everywhere', blurb: 'Clubs cost double. The governor says it is for security.' }
}));

export const PORTFOLIOS: Readonly<Record<string, { name: string; emoji: string }>> = /* deferred INJ-3: null prototype, frozen (no 'constructor' or '__proto__' keys) */ Object.freeze(Object.assign(Object.create(null) as Record<string, { name: string; emoji: string }>, {
	transport: { name: 'Commissioner for Transport', emoji: '🚌' },
	works: { name: 'Commissioner for Works', emoji: '🚧' },
	lagoon: { name: 'Commissioner for Lagoon Affairs', emoji: '🌊' },
	owambe: { name: 'Commissioner for Owambe', emoji: '🎉' },
	light: { name: 'Commissioner for Light', emoji: '💡' },
	youth: { name: 'Commissioner for Japa Affairs', emoji: '✈️' }
}));
export const CABINET_STIPEND = M(100_000);

// ---------- personality traits: pick two at birth ----------
export interface TraitDef { name: string; emoji: string; blurb: string }
export const TRAITS: Record<string, TraitDef> = {
	hustler: { name: 'Hustler', emoji: '🔥', blurb: 'Every skill grows 50 % faster. Sleep is for the rich.' },
	lazybone: { name: 'Lazy Bone', emoji: '🛋️', blurb: 'Shifts cost 20 % less energy. Shifts also pay 10 % less. Balance.' },
	cleanPikin: { name: 'Clean Pikin', emoji: '🧼', blurb: 'Hygiene drops half as fast. Your mother raised you well.' },
	nightCrawler: { name: 'Night Crawler', emoji: '🌙', blurb: 'Going out after 9 pm gives 50 % more vibes. Mornings are a rumour.' },
	ironBelle: { name: 'Iron Belle', emoji: '🍲', blurb: 'Hunger comes 30 % slower. You can eat anything, anywhere.' },
	sweetMouth: { name: 'Sweet Mouth', emoji: '🗣️', blurb: '+3 on every visa interview. You could sell sand in Lekki.' },
	bookworm: { name: 'Bookworm', emoji: '📚', blurb: 'Study sessions give 30 % more readiness. The library knows your name.' },
	prayerWarrior: { name: 'Prayer Warrior', emoji: '🙏', blurb: 'Pressure builds 25 % slower. Vigil on Friday, peace by Monday.' }
};
export const TRAIT_COUNT = 2;

// ---------- income tax: a weekly tax-free allowance, then a flat rate on shift pay ----------
export const TAX = {
	ng: { freeWeekly: M(150_000), rate: 0.1 },
	/** about ₦600,000 a week in each currency, not the same number in £, C$ and $ */
	abroad: {
		freeWeekly: { GBP: M(300), CAD: M(550), USD: M(390), NGN: 0 } as Record<Currency, number>,
		rate: 0.2,
		/** the higher band, about ₦2M a week: career pay above it is taxed at higherRate, like the UK's 40 % */
		higherWeekly: { GBP: M(1_000), CAD: M(1_800), USD: M(1_300), NGN: Infinity } as Record<Currency, number>,
		higherRate: 0.4
	}
};
export const INSURANCE_MS = 4 * WEEK_MS;

// ---------- people you meet: NPCs with haunts and hours (Lagos time) ----------
export interface NpcDef { name: string; emoji: string; job: string; haunts: string[]; hours: [number, number]; line: string; skill?: SkillKey; vibes: number; /** Wave 0.3: the night economy's people gist only with players who said they are 18 or over */ adult?: boolean }
export const NPCS: Record<City, Record<string, NpcDef>> = {
	lagos: {
		chioma: { name: 'Chioma', emoji: '👗', job: 'Fashion designer', haunts: ['elegushi', 'palms', 'balogun'], hours: [10, 21], line: '"Ankara is not a trend, it is a lifestyle. Who sewed that?"', skill: 'charisma', vibes: 5 },
		bros: { name: 'Bros Emeka', emoji: '🚕', job: 'Ride-hail driver, philosopher', haunts: ['ojuelegba', 'danfo', 'airport'], hours: [5, 23], line: '"Lagos no dey carry last. But Lagos go carry your money."', skill: 'hustle', vibes: 4 },
		mamaT: { name: 'Mama Tee', emoji: '🍲', job: 'Buka owner', haunts: ['buka', 'balogun'], hours: [7, 20], line: '"Eat first. Japa later. Nobody japa on empty stomach."', skill: 'cooking', vibes: 6 },
		kelvin: { name: 'Kelvin', emoji: '💻', job: 'Dev, three laptops', haunts: ['yabaHub', 'computerVillage', 'library'], hours: [9, 22], line: '"My startup is pre-revenue. Pre-product too. But the deck is fire."', skill: 'coding', vibes: 3 },
		pastor: { name: 'Pastor Obi', emoji: '⛪', job: 'Parish pastor', haunts: ['church', 'hall'], hours: [6, 21], line: '"Your visa is already approved in the spirit. Pay your tithe in the flesh."', skill: 'charisma', vibes: 7 },
		djTunde: { name: 'DJ Tunde', emoji: '🎧', job: 'Resident DJ', haunts: ['quilox', 'rooftop', 'ekoHotel'], hours: [21, 4], line: '"Request? No. Vibes? Yes."', skill: 'music', vibes: 8 },
		iya: { name: 'Iya Basira', emoji: '🥘', job: 'Amala specialist', haunts: ['buka', 'ojuelegba'], hours: [11, 23], line: '"Abula with two meat is ₦2,500. Extra meat na your own wahala."', skill: 'cooking', vibes: 5 },
		coachB: { name: 'Coach Bayo', emoji: '🏋🏾', job: 'Gym instructor', haunts: ['gym', 'stadium', 'elegushi'], hours: [6, 21], line: '"One more rep. The embassy likes a strong neck."', skill: 'fitness', vibes: 4 },
		madamK: { name: 'Madam Kemi', emoji: '💅', job: 'Salon owner', haunts: ['salon', 'palms'], hours: [9, 20], line: '"Who did your hair? Sit down, let me fix it before they refuse you."', skill: 'charisma', vibes: 6 },
		agentJ: { name: '"Agent" Jide', emoji: '🕶️', job: 'Travel agent, allegedly', haunts: ['airport', 'computerVillage', 'ekoHotel'], hours: [8, 23], line: '"Canada visa in two weeks. No interview. Just bring passport and ₦1.2m."', skill: 'hustle', vibes: -2 },
		baba: { name: 'Baba Ijebu', emoji: '🎰', job: 'Betting shop regular', haunts: ['viewingCentre', 'casino'], hours: [12, 2], line: '"My club will win today. I have seen it in the dream."', skill: 'hustle', vibes: 3 },
		nkechi: { name: 'Nkechi', emoji: '📸', job: 'Content creator', haunts: ['rooftop', 'elegushi', 'freedomPark', 'boat'], hours: [14, 23], line: '"Say \'content\' and look away from the camera. Lifestyle."', skill: 'photography', vibes: 5 }
	},
	abuja: {
		honourable: { name: 'Honourable', emoji: '🏛️', job: 'Nobody knows', haunts: ['secretariat', 'transcorp', 'maitama'], hours: [10, 22], line: '"The contract is 60-40. The 40 is for the boys."', skill: 'charisma', vibes: 4 },
		hajia: { name: 'Hajia Zainab', emoji: '🧕🏾', job: 'Suya empire', haunts: ['wuse', 'jabi'], hours: [16, 1], line: '"Yaji is not optional. Pepper is love."', skill: 'cooking', vibes: 6 },
		drIsa: { name: 'Dr Isa', emoji: '🩺', job: 'Teaching hospital', haunts: ['abjHospital', 'gwagwalada'], hours: [7, 20], line: '"Drink water. Sleep. Stop googling symptoms. That will be ₦15,000."', skill: 'fitness', vibes: 3 },
		timi: { name: 'Timi', emoji: '🎤', job: 'Abuja rapper', haunts: ['jabi', 'nile', 'millennium'], hours: [18, 3], line: '"Abuja is quiet until you know the right house."', skill: 'music', vibes: 6 },
		imam: { name: 'Imam Suleiman', emoji: '🕌', job: 'Imam', haunts: ['nationalMosque'], hours: [5, 21], line: '"Patience, my child. Also, pay your zakat."', skill: 'charisma', vibes: 7 },
		sam: { name: 'Sam', emoji: '💼', job: 'Startup founder', haunts: ['ventures', 'cbd'], hours: [9, 22], line: '"We are building the ride-hail app for okada. Again."', skill: 'coding', vibes: 3 }
	},
	ph: {
		dede: { name: 'Dede', emoji: '🎣', job: 'Fisherman, Bonny', haunts: ['bonny', 'creekRoad'], hours: [5, 19], line: '"The oil company took the fish. The soot took the rest."', skill: 'fitness', vibes: 3 },
		ngozi: { name: 'Ngozi', emoji: '🍛', job: 'Bole queen', haunts: ['boleSpot', 'rumuola'], hours: [12, 22], line: '"Bole and fish, no plantain for the weak."', skill: 'cooking', vibes: 6 },
		engrT: { name: 'Engr. Tamuno', emoji: '🛢️', job: 'Rig engineer', haunts: ['oilBase', 'phGra'], hours: [8, 20], line: '"Two weeks on, two weeks off, forever tired."', skill: 'hustle', vibes: 4 },
		burnaFan: { name: 'PH breed', emoji: '🎶', job: 'Odogwu in training', haunts: ['pleasurePark', 'phMall'], hours: [16, 2], line: '"PH breed. We don\'t do small."', skill: 'music', vibes: 5 },
		mamaAba: { name: 'Mama Aba', emoji: '🧵', job: 'Aba made, Aba sold', haunts: ['aba', 'phMall'], hours: [8, 19], line: '"Original Aba. Better than the Italian."', skill: 'hustle', vibes: 4 }
	},
	london: {
		shola: { name: 'Shola', emoji: '🩺', job: 'Staff nurse', haunts: ['nhs', 'carehome', 'peckham'], hours: [6, 23], line: '"Night shift again. Send me the jollof from Peckham."', skill: 'fitness', vibes: 4 },
		mrPatel: { name: 'Mr Patel', emoji: '🏪', job: 'Shop owner', haunts: ['tesco', 'dagenham'], hours: [7, 22], line: '"Meal deal is £3.60 now. Everything is more."', skill: 'hustle', vibes: 2 },
		dami: { name: 'Dami', emoji: '💻', job: 'Product manager', haunts: ['shoreditch', 'canary'], hours: [9, 21], line: '"Sprint planning is at 9. The sprint is me."', skill: 'coding', vibes: 3 },
		auntyF: { name: 'Aunty Funke', emoji: '🙏🏾', job: 'Church mother', haunts: ['church', 'peckham'], hours: [8, 21], line: '"You have not called your mother. I can see it on your face."', skill: 'charisma', vibes: 6 }
	},
	toronto: {
		ola: { name: 'Ola', emoji: '🚗', job: 'Rideshare + two side gigs', haunts: ['brampton', 'transfer', 'mississauga'], hours: [5, 23], line: '"Snow is not an excuse. Rent is not an excuse either."', skill: 'hustle', vibes: 3 },
		priya: { name: 'Priya', emoji: '☕', job: 'Coffee shop manager', haunts: ['timmies', 'eaton'], hours: [6, 22], line: '"Two cream, two sugar? That is the whole personality here."', skill: 'cooking', vibes: 4 },
		seun: { name: 'Seun', emoji: '📊', job: 'Bank analyst', haunts: ['bay', 'downtown'], hours: [8, 20], line: '"Express Entry score went up again. Keep studying French, abeg."', skill: 'coding', vibes: 3 },
		pastorD: { name: 'Pastor Dele', emoji: '⛪', job: 'Fountain of Increase Parish', haunts: ['church', 'brampton'], hours: [8, 21], line: '"God is not Canadian but He is here too."', skill: 'charisma', vibes: 6 }
	},
	houston: {
		uche: { name: 'Uche', emoji: '🏥', job: 'Medical centre tech', haunts: ['medcenter', 'alief'], hours: [6, 22], line: '"Everything is bigger here. Including the hospital bill."', skill: 'fitness', vibes: 3 },
		bola: { name: 'Bola', emoji: '🛒', job: 'African store owner', haunts: ['heb', 'alief', 'katy'], hours: [8, 21], line: '"Fresh egusi arrived Tuesday. Don\'t tell everybody."', skill: 'cooking', vibes: 5 },
		jamal: { name: 'Jamal', emoji: '🚚', job: 'Warehouse lead', haunts: ['warehouse', 'i10'], hours: [5, 20], line: '"Overtime is where the money is. Sleep is where the money isn\'t."', skill: 'hustle', vibes: 3 },
		titi: { name: 'Titi', emoji: '💃🏾', job: 'Mall regular', haunts: ['galleria', 'midtown', 'downtown'], hours: [12, 2], line: '"Houston has more Nigerians than Ikeja. Say it with your chest."', skill: 'charisma', vibes: 6 }
	}
};
/** is this NPC around at this Lagos hour? hours wrap past midnight */
export const npcAround = (n: NpcDef, hour: number) => (n.hours[0] <= n.hours[1] ? hour >= n.hours[0] && hour < n.hours[1] : hour >= n.hours[0] || hour < n.hours[1]);
export const GIST_ENERGY = 3;

// ---------- embassy days: every pending decision drops together ----------
/** 0 = Sunday. Decisions that would land between drops wait for the next drop (production only). */
export const EMBASSY = { days: [1, 4], hour: 9, names: ['Monday', 'Thursday'] };

// ---------- campus: a degree in real weeks of lectures ----------
export const CAMPUS = {
	acceptanceFee: M(150_000),
	lectureEnergy: 15,
	/** real time between lectures (divided by TIME_SCALE): 24 lectures make a degree take at least 8 days, not an afternoon */
	lectureGapMs: 8 * HOUR,
	lecturesPerSemester: 6,
	semesters: 4,
	examFee: M(20_000),
	/** graduates: NG shifts pay this much more, new jobs start at level 2, visa odds +5 */
	gradPayBonus: 0.1,
	gradVisaBonus: 5,
	depts: {
		cs: { name: 'Computer Science', emoji: '💻', skill: 'coding' as SkillKey, waives: ['bootcamp'] },
		law: { name: 'Law', emoji: '⚖️', skill: 'charisma' as SkillKey, waives: ['lawSchool'] },
		med: { name: 'Medicine', emoji: '🩺', skill: 'fitness' as SkillKey, waives: ['nursingLicense'] },
		massComm: { name: 'Mass Communication', emoji: '🎙️', skill: 'charisma' as SkillKey, waives: [] },
		econ: { name: 'Economics', emoji: '📈', skill: 'hustle' as SkillKey, waives: ['ican'] }
	} as Record<string, { name: string; emoji: string; skill: SkillKey; /** job requirements this degree satisfies */ waives: string[] }>
};
export const degreeClass = (cgpa: number) => (cgpa >= 4.5 ? 'First class' : cgpa >= 3.5 ? 'Second class upper' : cgpa >= 2.4 ? 'Second class lower' : cgpa >= 1.5 ? 'Third class' : 'Pass');

// ---------- crime: quick money, real police ----------
export interface CrimeDef { name: string; emoji: string; blurb: string; places: string[]; min: number; max: number; energy: number; /** chance of being caught at hustle level 0 */ caught: number; fine: number; detainMs: number; /** amounts are local minor units abroad, naira minor units in Nigeria */ abroad?: boolean; /** what the record says: 'phone snatching' (refusal letters, deportation) */ charge?: string }
export const CRIMES: Record<string, CrimeDef> = {
	pickpocket: { name: 'Pick a pocket', charge: 'pickpocketing', emoji: '🤏', blurb: 'Market crowd, open bag, quick hands.', places: ['balogun', 'ojuelegba', 'danfo', 'wuse', 'creekRoad', 'rumuola'], min: M(4_000), max: M(35_000), energy: 12, caught: 0.25, fine: M(40_000), detainMs: 6 * HOUR },
	posScam: { name: 'POS "network error"', charge: 'POS fraud', emoji: '💳', blurb: 'Debit them twice, apologise once.', places: ['ojuelegba', 'computerVillage', 'gwagwalada', 'phMall'], min: M(10_000), max: M(60_000), energy: 10, caught: 0.3, fine: M(80_000), detainMs: 12 * HOUR },
	phoneSnatch: { name: 'Snatch a phone', charge: 'phone snatching', emoji: '📱', blurb: 'The okada passes, the phone leaves with it.', places: ['ojuelegba', 'balogun', 'elegushi', 'lcc', 'jabi', 'phMall'], min: M(30_000), max: M(150_000), energy: 20, caught: 0.4, fine: M(150_000), detainMs: 24 * HOUR },
	shoplift: { name: 'Shoplift', charge: 'shoplifting', emoji: '🛒', blurb: 'Self-checkout "forgot" one item.', places: ['tesco', 'heb', 'eaton', 'timmies', 'oxford', 'galleria'], min: 15 * 100, max: 90 * 100, energy: 8, caught: 0.3, fine: 250 * 100, detainMs: 8 * HOUR, abroad: true },
	tillDip: { name: 'Dip the till', charge: 'theft from the till', emoji: '🧾', blurb: 'Your shift, your register, your problem.', places: ['warehouse', 'tesco', 'heb', 'timmies', 'carehome', 'alief'], min: 40 * 100, max: 220 * 100, energy: 10, caught: 0.35, fine: 600 * 100, detainMs: 24 * HOUR, abroad: true }
};
/** abroad, this many arrests gets you deported */
export const CRIME = { deportAtRecord: 2, hustleLuckPerLevel: 0.02 };

// ---------- the night economy, the prophets and the street (written by the writers' room) ----------
export const STREET_EVENTS: EventDef[] = [
	{
		key: "oloshoNight",
		adult: true,
		after: ["club"],
		cities: ["lagos"],
		phase: "ng",
		text: "Velvet Tide, 2 am. She said her name is Precious, then Blessing, then \"just call me baby\". There is a room upstairs. ₦60,000 \"for the night, no stories\".",
		weight: 2,
		options: [
			{
				key: "go",
				label: "Follow her upstairs (₦60,000)",
				effect: {
					chance: {
						p: 0.6,
						then: {
							cash: -60000,
							vibes: 20,
							energy: -30,
							hygiene: -20
						},
						else: {
							cash: -220000,
							vibes: -15,
							energy: -30,
							hygiene: -20
						}
					}
				},
				log: "Morning. You checked for your phone before you checked your face. Lagos nights are graded on what is still in your pocket."
			},
			{
				key: "gist",
				label: "Buy her a drink and just gist (₦15,000)",
				effect: {
					cash: -15000,
					vibes: 8,
					energy: -5
				},
				log: "Two hours of gist. She has a Canada plan too. She has a better agent than you."
			},
			{
				key: "decline",
				label: "\"I'm good, I have a girlfriend\"",
				effect: {
					vibes: 3,
					energy: -3
				},
				log: "She laughed. \"Girlfriend wey no dey here?\" You went home. Alone, broke-ish, alive."
			}
		]
	},
	{
		key: "sugarMummy",
		adult: true,
		after: ["rooftop"],
		phase: "ng",
		text: "Rooftop lounge. A woman in her fifties drops a luxury SUV key on the table and says you have \"a kind face\". She wants to \"take care of you\". Weekly allowance, no stress, \"just be available\".",
		weight: 2,
		options: [
			{
				key: "available",
				label: "Be available",
				effect: {
					chance: {
						p: 0.6,
						then: {
							cash: 200000,
							vibes: -10,
							pressure: 8,
							log: "The allowance landed. So did the 3 am messages: \"Where are you? Who is that laughing?\""
						},
						else: {
							cash: -100000,
							vibes: -22,
							pressure: 12,
							energy: -20,
							log: "Her son, your age, found your number. You refunded \"every kobo\" at a family meeting you were not invited to."
						}
					}
				},
				log: "Either the allowance landed, with 3 am messages (\"Where are you? Who is that laughing?\"), or her son, your age, found your number and you refunded \"every kobo\" at a family meeting you were not invited to."
			},
			{
				key: "decline",
				label: "\"Ma, I'm just here for the view\"",
				effect: {
					vibes: 3
				},
				log: "\"Okay, my dear.\" She had forgotten you before the DJ changed the song. It was the same hit again."
			},
			{
				key: "network",
				label: "Collect her number \"for networking\"",
				effect: {
					chance: {
						p: 0.5,
						then: {
							cash: 40000,
							vibes: 2,
							pressure: 2
						},
						else: {
							cash: -20000,
							vibes: -5,
							pressure: 6
						}
					}
				},
				log: "Networking. Either she sent \"something small for data\", or you paid for a dinner at which she explained that she knows a man who knows a man."
			}
		]
	},
	{
		key: "yorubaDemon",
		adult: true,
		after: ["owambe"],
		phase: "ng",
		text: "Owambe. A fine boy in white agbada, bone-straight teeth, says \"omo, you're different\". His name is Ayo, or Tunde, or Demola, depending on who you ask. He wants to \"take you out\" on Friday.",
		weight: 2,
		options: [
			{
				key: "date",
				label: "Go on the date",
				effect: {
					chance: {
						p: 0.5,
						then: {
							vibes: 25,
							energy: -15
						},
						else: {
							vibes: -18,
							pressure: 4,
							cash: -25000
						}
					}
				},
				log: "Friday was perfect. Saturday he posted somebody else. Sunday his fiancée found your social page. He also \"forgot his wallet\"."
			},
			{
				key: "friend",
				label: "Keep him as \"just a friend\"",
				effect: {
					vibes: 6
				},
				log: "\"I respect that.\" He still called at 1 am. Demons do not sleep; they have a second phone."
			},
			{
				key: "block",
				label: "Block on sight",
				effect: {
					vibes: 2
				},
				log: "Blocked. Your friend did not block him. Different gist next week."
			}
		]
	},
	{
		key: "morningAfter",
		adult: true,
		after: ["club", "rooftop", "hookup"],
		cities: ["lagos"],
		phase: "ng",
		text: "You woke up in a room in Lekki you do not recognise. Phone at 2 %. 47 missed calls from your babe, one from Mummy. One slipper. Your wallet is lighter and you cannot say why.",
		weight: 2,
		options: [
			{
				key: "lie",
				label: "Text: \"Was at Kelvin's, laptop died, sorry babe\"",
				effect: {
					chance: {
						p: 0.6,
						then: {
							vibes: -4
						},
						else: {
							vibes: -22,
							pressure: 8
						}
					}
				},
				log: "Kelvin was tagged at Velvet Tide at 3 am. By you. With a caption."
			},
			{
				key: "truth",
				label: "Tell her the truth",
				effect: {
					vibes: -15,
					pressure: 3
				},
				log: "She typed for four minutes and sent \"wow\". Three letters. You will hear \"wow\" till December."
			},
			{
				key: "clinic",
				label: "Go straight to the clinic for a \"check\" (₦25,000)",
				effect: {
					cash: -25000,
					medical: true,
					vibes: 6,
					energy: -10
				},
				log: "The nurse said \"you people\". Results fine. You bought ₦500 water out of guilt. You still have to reply your babe."
			}
		]
	},
	{
		key: "theItch",
		adult: true,
		after: ["hookup", "rooftop"],
		cities: ["lagos"],
		phase: "ng",
		text: "Three days after the rooftop. Something is itching. The pharmacist at Ojuelegba says \"buy this one, don't ask\". The clinic in Ikeja says ₦40,000 and \"bring your partner\".",
		weight: 2,
		options: [
			{
				key: "clinic",
				label: "Clinic, properly (₦40,000)",
				effect: {
					cash: -40000,
					medical: true,
					energy: -10,
					vibes: 4
				},
				log: "One injection, seven tablets, a lecture with a diagram. You are fine. You told nobody."
			},
			{
				key: "pharmacy",
				label: "Pharmacist's special (₦6,000)",
				effect: {
					chance: {
						p: 0.5,
						then: {
							cash: -6000,
							energy: -10
						},
						else: {
							cash: -6000,
							energy: -35,
							vibes: -15,
							hygiene: -15
						}
					}
				},
				log: "The tablets were for something else. Either something else is now also cured, or you spent two days finding out what they were actually for."
			},
			{
				key: "ignore",
				label: "Ignore it, it will go",
				effect: {
					chance: {
						p: 0.3,
						then: {
							vibes: -3,
							log: "It went. Just like that. You will never speak of this, and neither will we."
						},
						else: {
							cash: -40000,
							medical: true,
							energy: -40,
							vibes: -20,
							hygiene: -20
						}
					}
				},
				log: "It did not go. It brought friends. The clinic bill is now a clinic story."
			}
		]
	},
	{
		key: "bottleGirls",
		adult: true,
		after: ["club"],
		cities: ["lagos"],
		phase: "ng",
		text: "Three girls joined your table at Velvet Tide uninvited. \"Bestie, order Moët.\" You did not order Moët. The bill is ₦250,000 and they have gone to the toilet. Together. Twenty minutes ago.",
		weight: 2,
		options: [
			{
				key: "pay",
				label: "Pay it, big man",
				effect: {
					cash: -250000,
					vibes: -10
				},
				log: "Paid. The manager called you \"Odogwu\". Your bank app called you something else."
			},
			{
				key: "bouncer",
				label: "Negotiate with Bouncer Sunday",
				effect: {
					chance: {
						p: 0.5,
						then: {
							cash: -120000,
							vibes: -5,
							energy: -10
						},
						else: {
							cash: -250000,
							vibes: -15,
							energy: -25
						}
					}
				},
				log: "Sunday \"understood\". Whether the manager understood is now in your transaction history."
			},
			{
				key: "run",
				label: "Run",
				effect: {
					chance: {
						p: 0.4,
						then: {
							vibes: 10,
							energy: -20
						},
						else: {
							cash: -250000,
							vibes: -20,
							energy: -30,
							detainMs: 21600000
						}
					}
				},
				log: "You ran. Lagos bouncers have trained their whole lives for this exact moment."
			},
			{
				key: "plates",
				label: "Offer to wash plates till morning",
				effect: {
					energy: -40,
					vibes: -12,
					hygiene: -20
				},
				log: "You washed plates until 6 am. The manager said \"you have done well\" and kept your ID card as a souvenir. Your account balance survived. Your back did not."
			}
		]
	},
	{
		key: "sowSeed",
		phase: "ng",
		text: "Visa Sunday at church. Prophet Ezekiel: \"Anybody travelling this year, come out and sow ₦50,000. What heaven has stamped, no Embassy of Your Dreams can unstamp.\" The choir is already singing. Mummy is looking at you.",
		weight: 3,
		options: [
			{
				key: "sow",
				label: "Sow the ₦50,000",
				effect: {
					cash: -50000,
					vibes: 5,
					pressure: -10
				},
				log: "He held your head and shouted \"LONDON!\" Your plan is Canada. Nobody corrected him. Mummy cried. The embassy was not in attendance."
			},
			{
				key: "small",
				label: "Sow ₦2,000 in a big envelope",
				effect: {
					chance: {
						p: 0.5,
						then: {
							cash: -2000,
							vibes: 3
						},
						else: {
							cash: -2000,
							vibes: -6,
							pressure: 6
						}
					}
				},
				log: "The usher weighed the envelope with his eyes. Either he swallowed it, or he said \"God sees the heart\" loud enough for your whole row to see it too."
			},
			{
				key: "sit",
				label: "Stay seated, \"I am still praying about it\"",
				effect: {
					pressure: 12,
					vibes: -4
				},
				log: "Mummy did not talk to you in the car. She talked to God about you. Loudly. With your full name and your father's name."
			}
		]
	},
	{
		key: "japaOil",
		phase: "ng",
		text: "Outside the church gate a man is selling \"Japa Oil\" at ₦15,000 a bottle. \"Rub on your passport. Rub on your forehead. Do NOT rub on the visa officer.\" Under the sticker, the bottle says extra virgin, product of Spain.",
		weight: 2,
		options: [
			{
				key: "one",
				label: "Buy one bottle (₦15,000)",
				effect: {
					cash: -15000,
					vibes: 6
				},
				log: "You anointed your passport. It is now slippery and spiritually ready. The data page is slightly smudged; NIS will have questions."
			},
			{
				key: "three",
				label: "Buy three \"for the family\" (₦40,000)",
				effect: {
					cash: -40000,
					vibes: 3,
					pressure: -10
				},
				log: "One for Mummy, one for Aunty, one for you. The family group chat has forgiven your sins up to last Tuesday."
			},
			{
				key: "no",
				label: "\"I have olive oil at home\"",
				effect: {
					chance: {
						p: 0.6,
						then: {
							vibes: 2
						},
						else: {
							vibes: -5,
							pressure: 4
						}
					}
				},
				log: "\"Ordinary oil cannot carry extraordinary visa.\" Either he let you go, or he followed you into the danfo, still preaching, and the woman beside you moved her bag."
			}
		]
	},
	{
		key: "mountain",
		phase: "ng",
		text: "Mummy has booked you for deliverance. \"Your village people are holding your visa. Three days dry fasting on the prayer mountain. I have paid for the bus. I have told them you are coming.\"",
		weight: 2,
		options: [
			{
				key: "go",
				label: "Go to the mountain (3 days)",
				effect: {
					chance: {
						p: 0.35,
						then: {
							energy: -40,
							hygiene: -35,
							pressure: -25,
							vibes: 12
						},
						else: {
							energy: -40,
							hygiene: -35,
							pressure: -25,
							vibes: -8
						}
					}
				},
				log: "Three days. No food, no network, one bucket. The prophetess slapped your forehead and said \"it has left\". Something certainly left. You are not sure what."
			},
			{
				key: "proxy",
				label: "Send Mummy in your place (₦10,000 transport)",
				effect: {
					cash: -10000,
					pressure: -8,
					vibes: 2
				},
				log: "She went. She came back with testimonies about other people's children. Your name was mentioned on the mountain, so spiritually you were there."
			},
			{
				key: "no",
				label: "\"Mummy, I have shift\"",
				effect: {
					pressure: 15,
					vibes: -4
				},
				log: "\"Shift? Which shift? Your village people are doing night shift on your destiny.\" Fourteen voice notes. The longest is nine minutes."
			}
		]
	},
	{
		key: "prophetDM",
		phase: "ng",
		text: "A message from a number you do not know. \"PROPHET EZEKIEL here. I saw your face in my vision this morning. There is a visa with your name on it. Send ₦7,500 for prophetic activation. Do not delay, the spirit is time-sensitive.\"",
		weight: 2,
		options: [
			{
				key: "send",
				label: "Send ₦7,500, what if it is real",
				effect: {
					chance: {
						p: 0.15,
						then: {
							cash: -7500,
							vibes: 4
						},
						else: {
							cash: -7500,
							vibes: -6,
							pressure: 3
						}
					}
				},
				log: "\"Activation received. Now send ₦25,000 for the second stage.\" There are seven stages. The seventh is a luxury SUV."
			},
			{
				key: "block",
				label: "Block and report",
				effect: {
					vibes: 4
				},
				log: "Blocked. He sent the same vision to 3,000 people. God was not consulted and has not confirmed."
			},
			{
				key: "expose",
				label: "Screenshot it to the family group chat",
				effect: {
					vibes: 6,
					pressure: -3,
					energy: -2
				},
				log: "The group laughed for an hour. Then Aunty Bisi sent him ₦7,500 \"just in case\". She has been activated."
			}
		]
	},
	{
		key: "prophetArrested",
		phase: "ng",
		text: "Breaking on the blogs: the prophet who prophesied your visa has been arrested at MMIA with fourteen passports, a fake embassy stamp and ₦3 million in a Ghana-Must-Go. His church secretary says \"the devil is a liar\".",
		weight: 1,
		options: [
			{
				key: "refund",
				label: "Go and ask for your seed back",
				effect: {
					chance: {
						p: 0.3,
						then: {
							cash: 20000,
							vibes: 10,
							energy: -8
						},
						else: {
							vibes: -6,
							energy: -10
						}
					}
				},
				log: "The secretary said \"seed cannot be refunded, it has germinated\". Either an usher quietly handed you ₦20,000 to go away, or you left with nothing but the smell of anointing oil."
			},
			{
				key: "laugh",
				label: "Laugh and repost",
				effect: {
					vibes: 6,
					pressure: 4
				},
				log: "Your repost got 400 likes. Mummy saw it. \"So you are now mocking men of God?\" The man of God is in Kirikiri."
			},
			{
				key: "faith",
				label: "\"The visa was still approved in the spirit\"",
				effect: {
					vibes: 2,
					pressure: -2
				},
				log: "You kept the testimony. Faith is a hustle too; at least this one is free."
			}
		]
	},
	{
		key: "oneChance",
		cities: ["lagos"],
		phase: "ng",
		text: "The danfo at Cele turned left instead of right. The conductor is now three conductors. \"Nobody shout. Bring phone, bring ATM card, your PIN na your own choice.\" Lagos calls it one chance. You call it Tuesday.",
		weight: 2,
		options: [
			{
				key: "comply",
				label: "Give them everything, quietly",
				effect: {
					cash: -30000,
					vibes: -20,
					energy: -10
				},
				log: "They dropped you at Ijesha in your slippers. Phone gone, ₦30,000 gone, the ₦200 in your sock survived. The sock is a bank now."
			},
			{
				key: "jump",
				label: "Open the door and jump",
				effect: {
					chance: {
						p: 0.5,
						then: {
							energy: -25,
							hygiene: -25,
							vibes: -5
						},
						else: {
							cash: -45000,
							energy: -35,
							hygiene: -25,
							vibes: -20
						}
					}
				},
				log: "You jumped at Mile 2. The gutter caught you. Either they kept going, or they reversed for the phone you were still holding."
			},
			{
				key: "preach",
				label: "Start preaching. Loudly.",
				effect: {
					chance: {
						p: 0.3,
						then: {
							vibes: 10,
							energy: -8
						},
						else: {
							cash: -30000,
							vibes: -15,
							energy: -12
						}
					}
				},
				log: "Either they said \"this one don craze\" and pushed you out with your phone, or they answered the altar call and still collected the phone. God's work, their hands."
			}
		]
	},
	{
		key: "peckhamLink",
		adult: true,
		after: ["club"],
		phase: "abroad",
		text: "1 am, after the Afrobeats night. A babe from the dance floor says her flat is \"just there, behind the chicken shop\". Her mate is filming \"for the internet\".",
		weight: 2,
		options: [
			{
				key: "go",
				label: "Go, behind the chicken shop",
				effect: {
					chance: {
						p: 0.6,
						then: {
							vibes: 20,
							energy: -30,
							hygiene: -20
						},
						else: {
							cash: -300000,
							vibes: -15,
							energy: -30,
							hygiene: -20
						}
					}
				},
				log: "Either a good night and a bus home, or: no phone, no coat, and a taxi receipt to a suburb you have never heard of. You do not know anybody there."
			},
			{
				key: "bus",
				label: "Night bus home like a responsible immigrant",
				effect: {
					vibes: 3,
					energy: -10
				},
				log: "Forty minutes. A man ate a whole chicken beside you. Peace of mind."
			},
			{
				key: "number",
				label: "Collect number, go home, text \"got in safe x\"",
				effect: {
					vibes: 8,
					energy: -8
				},
				log: "She replied in the morning. By Wednesday you found out she is from your village. Your mother already knows her mother."
			}
		]
	},
	{
		key: "churchAunty",
		phase: "abroad",
		text: "After service at the Nigerian church. An aunty with a paid-off luxury crossover and a late husband's pension says you remind her of \"somebody\". She can \"help with rent\". A hotel address lands in your messages at 11 pm.",
		weight: 2,
		options: [
			{
				key: "accept",
				label: "Help with rent, yes ma",
				effect: {
					chance: {
						p: 0.6,
						then: {
							cash: 300000,
							vibes: -8,
							pressure: 6
						},
						else: {
							cash: -120000,
							vibes: -20,
							pressure: 15
						}
					}
				},
				log: "Either rent got sorted and her son, your age, now has your number, or the whole thing reached the pastor first and you refunded \"every penny\" in the car park, in front of the choir."
			},
			{
				key: "decline",
				label: "\"God bless you, ma\" and keep walking",
				effect: {
					vibes: 4,
					pressure: 2
				},
				log: "She moved to the next youth before you reached the car park. Rent is still due Saturday."
			},
			{
				key: "pastor",
				label: "Tell the pastor",
				effect: {
					vibes: -4,
					energy: -3
				},
				log: "Pastor said \"hmm\". Pastor already knew. The building fund has a crossover-shaped donor."
			}
		]
	},
	{
		key: "diasporaVigil",
		phase: "abroad",
		text: "Mummy: \"Prophet Ezekiel is in your city! Diaspora Breakthrough Night, Friday, at the Nigerian church. Entry is small, first fruit is 10 % of your first salary. I have told him you will be there. Do not disgrace me.\"",
		weight: 2,
		options: [
			{
				key: "firstFruit",
				label: "Go and give the first fruit",
				effect: {
					cash: -100000,
					vibes: 5,
					pressure: -12,
					energy: -10
				},
				log: "He pointed at you from the stage: \"This one is a testimony!\" You paid for the testimony. Mummy watched it on the live stream and sent eleven praise-hands."
			},
			{
				key: "holdWallet",
				label: "Go, pay the entry, hold your wallet like a conductor",
				effect: {
					cash: -40000,
					vibes: 8,
					pressure: -4,
					energy: -10
				},
				log: "You danced, you ate the jollof, you did not open your wallet again. Prophet said \"this one is stubborn\" into the microphone. Correct."
			},
			{
				key: "skip",
				label: "Skip it, you have a shift",
				effect: {
					pressure: 10,
					vibes: -3
				},
				log: "Mummy: \"Prophet asked for you and I did not know what to say.\" She knew what to say. She said it. To everybody."
			}
		]
	},
	{
		key: "villagePeopleCall",
		phase: "abroad",
		text: "Mummy, 3 am Lagos time: \"They said one woman from your father's side has done something. Are you sleeping? Are you eating? Buy olive oil, pray on it, rub your doorposts.\" Your flatmate is awake now and listening.",
		weight: 2,
		options: [
			{
				key: "doorposts",
				label: "Rub the doorposts, keep Mummy happy",
				effect: {
					vibes: 3,
					pressure: -10,
					energy: -4
				},
				log: "The landlord asked why the door is greasy. You said \"cultural\". He said \"fair enough\" and raised nothing but his eyebrows."
			},
			{
				key: "vigilMoney",
				label: "Send ₦30,000 for a night vigil at home",
				effect: {
					cash: -30000,
					pressure: -15,
					vibes: 2
				},
				log: "Vigil held. Mummy says the woman \"has been exposed\". You still do not know who she is. Neither does Mummy."
			},
			{
				key: "fine",
				label: "\"Mummy, I am fine\"",
				effect: {
					pressure: 8,
					vibes: -3
				},
				log: "\"Fine? FINE? That is how it starts.\" You have been added to a 4 am prayer group chat. 256 members. The admin is Prophet Ezekiel."
			}
		]
	}
];
EVENTS.push(...STREET_EVENTS);

export const STREET_HUSTLES: Record<string, HustleDef> = {
	prophetSeed: {
		price: M(60000),
		name: "Prophet Ezekiel's Visa Sunday seed",
		emoji: "🌱",
		stage: "visa",
		blurb: "\"Sow ₦60,000 and the visa officer will see your face and smile.\" Highlander with a VISA PROPHET sticker, 40k followers, testimonials from his cousins. Mummy has already told him your name.",
		outcomes: [
			{
				w: 40,
				kind: "oddsBonus",
				text: "+2 % on your next decision, plus a shout-out from the pulpit: \"LONDON!\" Your plan is Canada. Mummy cried anyway."
			},
			{
				w: 40,
				kind: "nothing",
				text: "\"Your seed was small and your faith was smaller. Sow again next week.\" The seed does not do refunds."
			},
			{
				w: 20,
				kind: "vanish",
				text: "The church relocated overnight. The signboard now says Pure Water Depot. Mummy says the faith was small."
			}
		]
	},
	babaCharm: {
		price: M(45000),
		name: "Baba Agba's visa charm",
		emoji: "🪶",
		stage: "visa",
		blurb: "A babalawo behind Ojuelegba. One white fowl, red cloth, your passport photograph and ₦45,000. \"The officer's own mouth will refuse to say no.\" Do not bring the actual passport. He takes transfer; \"the spirits do not do POS\".",
		outcomes: [
			{
				w: 35,
				kind: "oddsBonus",
				text: "+2 % on your next decision. The fowl died, which \"means it has worked\". The fowl declined to comment."
			},
			{
				w: 45,
				kind: "nothing",
				text: "Tie the charm to your waist and do not bathe for three days. You bathed on day two. \"It has washed off.\" Lagos heat is also a village person."
			},
			{
				w: 20,
				kind: "vanish",
				text: "The shrine is now a POS stand. Nobody there has heard of Baba Agba. Baba Agba still has the passport photo."
			}
		]
	},
	madamRonkeConnect: {
		price: M(50000),
		name: "Madam Ronke's \"friend at the embassy\"",
		emoji: "💎",
		stage: "visa",
		blurb: "She knows a man in the visa section. He just needs \"something for lunch\". ₦50,000. The lunch is at the Palm Arc Hotel. You are not invited.",
		outcomes: [
			{
				w: 45,
				kind: "skipWait",
				text: "He exists. He is a security guard in the visa section, but the slot is real. Your next visa wait is a quarter of the normal time."
			},
			{
				w: 35,
				kind: "nothing",
				text: "Lunch was eaten. The friend was \"travelling\". Madam Ronke has stopped replying to \"good morning ma\"."
			},
			{
				w: 20,
				kind: "vanish",
				text: "Madam Ronke's number now belongs to a POS line in Ogba. The luxury SUV was rented. So was the kind face."
			}
		]
	}
};
Object.assign(HUSTLES, STREET_HUSTLES);

export const NIGHT_NPCS: Record<string, NpcDef> = {
	precious: {
		name: "Precious (also Blessing)",
		adult: true,
		emoji: "💋",
		job: "Night economist",
		haunts: [
			"quilox",
			"rooftop",
			"ekoHotel"
		],
		hours: [
			22,
			5
		],
		line: "\"My name is Precious. For you, Blessing. ₦60k, no stories, no love. And bros, you said you were going to the toilet thirty minutes ago. The bill is still here.\"",
		skill: "charisma",
		vibes: 4
	},
	demola: {
		name: "Demola",
		adult: true,
		emoji: "🤍",
		job: "Yoruba demon, white agbada division",
		haunts: [
			"hall",
			"quilox",
			"rooftop",
			"boat"
		],
		hours: [
			20,
			4
		],
		line: "\"Omo, you're different. I have never said this to anybody. Hold my second phone.\"",
		skill: "charisma",
		vibes: 2
	},
	madamRonke: {
		name: "Madam Ronke",
		adult: true,
		emoji: "💎",
		job: "Widow, luxury SUV, patience",
		haunts: [
			"rooftop",
			"golf",
			"palms",
			"ekoHotel"
		],
		hours: [
			15,
			23
		],
		line: "\"You have a kind face. Do you have data? Send your account, let me take care of that.\"",
		skill: "hustle",
		vibes: 5
	},
	prophetEzekiel: {
		name: "Prophet Ezekiel",
		emoji: "🕯️",
		job: "Visa prophet, Holy Fire Visa Ministries",
		haunts: [
			"church",
			"airport",
			"hall"
		],
		hours: [
			6,
			23
		],
		line: "\"I see London. I see Canada. I see your seed, because you have not sown it.\"",
		skill: "charisma",
		vibes: 2
	},
	babaAgba: {
		name: "Baba Agba",
		emoji: "🪶",
		job: "Babalawo, visa department",
		haunts: [
			"ojuelegba",
			"balogun"
		],
		hours: [
			19,
			5
		],
		line: "\"Your village people are not in the village. They are in Lekki, and they have a better visa than you.\"",
		skill: "hustle",
		vibes: 3
	},
	chairman: {
		name: "Chairman",
		emoji: "🧢",
		job: "Agbero, Ojuelegba chapter",
		haunts: [
			"ojuelegba",
			"danfo",
			"balogun"
		],
		hours: [
			5,
			23
		],
		line: "\"Levy na ₦2,000. Respect na free. Change? Go and come.\"",
		skill: "hustle",
		vibes: 2
	}
};
Object.assign(NPCS.lagos, NIGHT_NPCS);

/** activities with a roll of the dice afterwards */
export const NIGHT_LEISURE: Record<string, LeisureDef> = {
	hookup: { name: 'Hook-up after the club', adult: true, price: M(25_000), vibes: 25, energy: -30, hygiene: -25, pressure: 3, skill: 'charisma', cooldownMs: 24 * HOUR, night: 'hookup', hours: [22, 4], blurb: 'She said "let\'s leave here". You said "which here?" A Lekki short-let, "transport money" that is not a discussion, and a breakfast you did not budget for.', places: ['quilox', 'rooftop'], risk: { p: 0.2, effect: { cash: -60_000, vibes: -15, loseItem: 'phone' }, log: 'Precious has blessed herself. Your phone is now in Gadget Row.' } },
	olosho: { name: 'Olosho at the hotel bar', adult: true, price: M(40_000), vibes: 20, energy: -25, hygiene: -30, pressure: 5, skill: 'charisma', cooldownMs: 24 * HOUR, night: 'hookup', hours: [22, 4], blurb: 'Midnight at the hotel bar. She has a POS machine, a price list and better business sense than your bank. "₦40,000, no negotiation, this is not Oja Nla."', places: ['ekoHotel', 'rooftop'], risk: { p: 0.4, effect: { chance: { p: 0.62, then: { cash: -60_000, vibes: -15, log: 'Short time. Long receipt. The room was empty when you woke, and so was your wallet.' }, else: { cash: -30_000, medical: true, energy: -15, log: 'Short time. Long receipt. The clinic wants to see you next week.' } } }, log: 'Short time. Long receipt.' } },
	sugarBrunch: { name: 'Sugar brunch with Chief', adult: true, price: M(20_000), vibes: 15, energy: -8, pressure: 4, skill: 'charisma', cooldownMs: 24 * HOUR, night: 'rooftop', blurb: 'Chief is paying. Chief is also late, so you ordered the lobster on your own card. Chief said "Dubai next weekend". You smiled.', places: ['ekoHotel', 'golf'], windfall: { chance: 0.25, max: M(100_000) }, risk: { p: 0.2, effect: { pressure: 8, vibes: -6 }, log: 'Chief\'s wife has your number now. "Dubai" is cancelled.' } },
	vigil: { name: 'Visa night vigil', price: M(5_000), vibes: 12, energy: -20, hygiene: -10, pressure: -10, cooldownMs: 24 * HOUR, hours: [22, 5], blurb: 'Friday, 10 pm to 5 am. Prophet Ezekiel casts out "embassy demons" by name: 214(b), Rule 7(b) of Your Dreams, administrative processing. You will clap until your palms file a complaint.', places: ['church'], risk: { p: 0.2, effect: { cash: -50_000 }, log: 'The usher "found" your name on a ₦50,000 pledge list you did not sign. Mummy was watching. You paid.' } },
	underBridge: { name: 'Suya & gist under the bridge', adult: true, price: M(3_000), vibes: 12, energy: -5, hygiene: -5, belle: 15, skill: 'hustle', cooldownMs: 6 * HOUR, hours: [20, 3], blurb: 'Midnight at Ojuelegba. Suya man, two bottles, afrobeats on a speaker older than you, and Chairman asking who you came with.', places: ['ojuelegba'], risk: { p: 0.2, effect: { chance: { p: 0.6, then: { cash: -60_000, vibes: -12, loseItem: 'phone', log: 'An okada slowed beside you and left with your phone. Chairman collected "sitting levy" on top.' }, else: { cash: -2_000, log: 'Chairman collected "sitting levy" before you sat down. Your phone survived the night.' } } }, log: 'Chairman came round.' } }
};
Object.assign(NG_LEISURE, NIGHT_LEISURE);

// ---------- in-city travel (SIM-SPEC §1.3): modes, fares, energy; location.ts quotes from these ----------
/**
 * Fares in minor units of the city's currency, before TRANSPORT.k and the surcharges. Nigeria rounds to ₦10, abroad to
 * 5 p / 5 ¢. A transit pass (cooldowns.passUntil) makes London and Toronto buses and trains free.
 */
export const TRANSPORT = {
	/** the one calibration knob (SIM-SPEC §1.9): multiplies every fare; tuned in [0.5, 1.5] against `pnpm sim casual` */
	k: 1,
	/** road km = crow km × this, one decimal, at least minKm between two different places */
	roadFactor: 1.3,
	minKm: 0.3,
	walk: { maxKm: 3, energyPerKm: 1.5, minutesPerKm: 12, autoMaxKm: 1.2, autoSpare: 20 },
	bike: { base: M(300), perKm: M(90), maxKm: 12, hygiene: -2, minutes: [5, 3] as [number, number] },
	busNg: { base: M(250), perKm: M(45), max: M(1_500), kmPerEnergy: 5, maxEnergy: 4, hygiene: -3 },
	busAbroad: {
		london: { fare: M(1.75), kmPerEnergy: 8, maxEnergy: 3, hygiene: -1, pass: true },
		toronto: { fare: M(3.35), kmPerEnergy: 8, maxEnergy: 3, hygiene: -1, pass: true },
		houston: { fare: M(1.25), kmPerEnergy: 4, maxEnergy: 6, hygiene: -2, pass: false }
	} as Partial<Record<City, { fare: number; kmPerEnergy: number; maxEnergy: number; hygiene: number; pass: boolean }>>,
	busMinutes: [10, 4] as [number, number],
	train: { fares: { london: M(2.8), toronto: M(3.35) } as Partial<Record<City, number>>, energy: 1, minKm: 2, minutes: [8, 2] as [number, number] },
	ride: { NGN: [M(800), M(280)], GBP: [M(3.5), M(1.4)], CAD: [M(4), M(1.3)], USD: [M(2.5), M(0.9)] } as Record<Currency, [base: number, perKm: number]>,
	rideMinutes: [5, 2.5] as [number, number],
	/** your own car: Nigeria clamp(upkeep / 100, ₦60, ₦400) a km; abroad per km × (1 + flex / 20) */
	car: { ngMin: M(60), ngMax: M(400), abroadPerKm: { NGN: 0, GBP: 22, CAD: 20, USD: 15 } as Record<Currency, number>, flexDiv: 20 },
	/** local hours of the city: 22:00–05:00 rides cost more */
	night: { from: 22, to: 5, ride: 1.3 },
	/** Lagos only, Lagos time: rides cost more, the danfo costs an extra ⚡, and everything is slower */
	rush: { windows: [[7, 10], [16, 20]] as [number, number][], ride: 1.2, busEnergy: 1, busMinutes: 1.5, rideMinutes: 1.6 }
};

// ---------- home piece uses (SIM-SPEC §3.4): the useHome action ----------
/** watch, listen, play and relax share the `homeFun` cooldown; pray has its own. Waits ÷ TIME_SCALE. */
export const HOME_USE_FX = {
	watch: { vibes: 4, energy: 0, pressure: 0, cooldown: 'homeFun' },
	listen: { vibes: 3, energy: 0, pressure: 0, cooldown: 'homeFun' },
	play: { vibes: 6, energy: -3, pressure: 0, cooldown: 'homeFun' },
	relax: { vibes: 2, energy: 3, pressure: 0, cooldown: 'homeFun' },
	pray: { vibes: 3, energy: 0, pressure: -4, cooldown: 'homePray' },
	refuel: { vibes: 0, energy: 0, pressure: 0, cooldown: null }
} as const satisfies Record<'watch' | 'listen' | 'play' | 'relax' | 'pray' | 'refuel', { vibes: number; energy: number; pressure: number; cooldown: 'homeFun' | 'homePray' | null }>;
export const HOME_USE_COOLDOWN_MS = { homeFun: 4 * HOUR, homePray: 12 * HOUR };
