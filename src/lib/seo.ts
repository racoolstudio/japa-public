/**
 * Words and addresses for the pages a stranger can open. The game itself (/play) stays out of search:
 * it asks you to log in, and every life looks the same to a crawler.
 */

export interface PublicPage {
	path: string;
	/** the document title, already including " · Japa" where that is the house style */
	title: string;
	description: string;
}

export const PUBLIC_PAGES: readonly PublicPage[] = [
	{
		path: '/',
		title: 'Japa · the emigration sim',
		description: 'A free browser game. Hustle in Lagos, Abuja or Port Harcourt, face the embassy, and land in London, Toronto or Houston. Start a life, or take the five-question Japa score first.'
	},
	{
		path: '/how-to-play',
		title: 'How to play Japa',
		description: 'How Japa works: the four bars, a first job, getting around Lagos, rent on Saturday, and the visa path. No account needed to read it.'
	},
	{
		path: '/score',
		title: "What's your Japa score? · Japa",
		description: 'Five questions, fifty seconds: your Japa Probability Index, your best route out, and what the officer will laugh at. A game. No email, no sign-up.'
	},
	{
		path: '/signup',
		title: 'Start a life · Japa',
		description: 'Start a free life in Japa. Pick a look, a city and a personality, then hustle toward a visa. Nothing here has real-world value.'
	},
	{
		path: '/login',
		title: 'Log in · Japa',
		description: 'Log in to Japa and continue your life. Use your handle, or your email once it is verified.'
	},
	{
		path: '/economy',
		title: 'Economy · Japa',
		description: 'The Japa economy in public: money in circulation, money sent home, people abroad, cars, businesses and houses. Every number is read from the game, not typed in.'
	},
	{
		path: '/sponsors',
		title: 'Sponsors · Japa',
		description: 'Brands on the Japa billboards right now, with live views and taps.'
	},
	{
		path: '/advertise',
		title: 'Advertise · Japa',
		description: 'Book a billboard inside Japa. Players see it while they hustle, and every tap is counted.'
	},
	{
		path: '/terms',
		title: 'Terms · Japa',
		description: 'The rules of Japa: a free game about emigration. Nothing in it is money, a visa, or advice.'
	},
	{
		path: '/privacy',
		title: 'Privacy · Japa',
		description: 'What Japa keeps about you, why, and how to ask for it or delete your account.'
	},
	{
		path: '/safety',
		title: 'Where to get help · Japa',
		description: 'Japa is a game. If the story is too close to home, here is where to get real help.'
	},
	{
		path: '/credits',
		title: 'Sound credits · Japa',
		description: 'Every sound and track in Japa, and the people who made them. Free to use, named here.'
	}
];

const BY_PATH = new Map(PUBLIC_PAGES.map((p) => [p.path, p]));

/** logged-in screens and account tools: a crawler should not list them */
const PRIVATE = [/^\/play(?:\/|$)/, /^\/admin(?:\/|$)/, /^\/dev(?:\/|$)/, /^\/api(?:\/|$)/, /^\/auth(?:\/|$)/, /^\/verify(?:\/|$)/, /^\/reset(?:\/|$)/, /^\/logout(?:\/|$)/, /^\/banned(?:\/|$)/, /^\/forgot(?:\/|$)/, /^\/trailer(?:\/|$)/, /^\/login\/link(?:\/|$)/, /^\/signup\/google(?:\/|$)/, /^\/u\/[^/]+\/home(?:\/|$)/];

export const publicPage = (pathname: string): PublicPage | undefined => BY_PATH.get(pathname);

export const isPrivatePath = (pathname: string): boolean => PRIVATE.some((re) => re.test(pathname));

/** tab titles for screens that are not in the public list */
export const SCREEN_TITLES: Record<string, string> = {
	'/play': 'City',
	'/play/me': 'Me',
	'/play/japa': 'Japa desk',
	'/play/board': 'Leaderboards',
	'/play/chat': 'Chat',
	'/play/gist': 'Gist',
	'/play/gov': 'Government',
	'/play/guide': 'How to play',
	'/play/world': 'The world',
	'/play/houses': 'Houses',
	'/play/home': 'Your room',
	'/signup/google': 'Start a life with Google',
	'/verify': 'Verify your email',
	'/logout': 'Log out',
	'/forgot': 'Forgot password',
	'/reset': 'New password',
	'/banned': 'Account banned',
	'/admin': 'Admin'
};
