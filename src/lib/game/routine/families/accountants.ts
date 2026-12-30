/**
 * Accountants (WORK-SPEC §2.16.7, §2.16.8): at the bank desk (`accountant` at Marina, `abjAccountant` at the CBD,
 * counter / bank), and at an office desk (`phAccountant` in the GRA workroom, GRA CHAMBERS; London at Canary Wharf,
 * Toronto at Bay Street, Houston at Downtown; office / corporate).
 *
 * The audit trainee's world: a Ghana-Must-Go bag of receipts by the desk, the ledger, files carried to the senior, a
 * client who brings a whole bag of receipts. In the office there is also the team meeting at the screen and a coffee run.
 */
import type { Beat, Routine } from '../types.ts';
import type { RoutineData } from './_common.ts';
import { arrive, beat, closing, E, front, holdBeat, leaves, N, P, S, SL, W } from './_common.ts';
import { BANK, BANK_DRESS } from './bankers.ts';
import { OFFICE } from './tech.ts';
import type { EventKey } from '../../tasks.ts';

const senior = { look: { top: 'shirtTie', topColor: '#e5e7eb', bottom: 'trousers', bottomColor: '#1f2937' }, at: 'senior', clip: 'sitType' as const };

// ---------------------------------------------------------------- at the bank desk

const bankDesk = {
	...BANK,
	/** a client walks round the counter's west end with the receipts */
	front: P(-3.0, -1.95, W),
	q1: P(-4.45, -1.2, S),
	q2: P(-4.45, -0.4, S),
	in: P(-4.45, 0.4, N),
	/** the senior who takes your files, behind window 1 */
	senior: P(0, -1.9, S),
	files: P(-0.75, -2.0, E)
};
const deskBeats = (now: { client: string; ledger: string }): Beat[] => [
	beat('vouch', 15, 'desk', 'sitType', 'Checking receipts', 'You check receipts against the ledger.', { hosts: ['spot', 'sort', 'change'] }),
	beat('client', 6, 'deskside', 'talk', 'A client brings receipts', now.client, front('talk', ['reply'], { them: { at: 'front', clip: 'talk', hold: { R: 'files' } } })),
	beat('ledger', 8, 'deskside', 'browse', 'Reading the ledger', now.ledger, { ...leaves, hold: { R: 'files' }, hosts: ['spot'] }),
	beat('files', 6, 'files', 'handOver', 'Carrying files', 'You carry files to your senior.', { hold: { R: 'files' }, hosts: ['sort'] })
];

function bankAccountant(key: string, regulars: string[]): RoutineData {
	const base = deskBeats({ client: 'A client drops off a whole bag of receipts.', ledger: 'You go through the ledger.' });
	return {
		key,
		stations: bankDesk,
		dress: [...BANK_DRESS, { kind: 'piece', name: 'ghanaMustGo', at: [-4.5, -2.2] }, { kind: 'helper', name: 'fileStack', at: [-3.6, -2.85] }],
		open: [arrive('desk', 'Opening the files', 'You sit down and open the audit files.', 'sitType')],
		cycle: base,
		close: [closing('desk', 'sitType', 'Filing the day’s work', 'You file the day’s vouchers and lock the cabinet.')],
		hold: holdBeat('deskside', 'client'),
		cast: { customers: 2, coworker: senior, ...(regulars.length ? { regulars } : {}) },
		events: ['rush', 'network', 'nepa'],
		rush: [{ monthDay: 25, from: 0, to: 0 }],
		lines: 'accountants',
		levels: {
			// L3-4: client meetings at the desk (the client sits in the client chair)
			3: { stations: { ...bankDesk, front: BANK.client }, cycle: [base[0], beat('meet', [10, 12], 'desk', 'sitType', 'A client meeting', 'A client sits at your desk to go through the accounts.', front('sit', ['reply', 'change'])), { ...base[2] }, base[3]] },
			4: { stations: { ...bankDesk, front: BANK.client }, cycle: [base[0], beat('meet', [10, 12], 'desk', 'sitType', 'A client meeting', 'A client sits at your desk to go through the accounts.', front('sit', ['reply', 'change'])), { ...base[2] }, base[3]] },
			// L5 Partner: you sign a stack and walk out for lunch and back
			5: {
				cycle: [
					beat('sign', [10, 14], 'deskside', 'write', 'Signing the accounts', 'You sign a stack of audited accounts.', { hold: { L: 'clipboard' }, hosts: ['spot', 'sort'] }),
					beat('client', 6, 'deskside', 'talk', 'A client calls in', 'A client comes in to thank you for the audit.', front('talk', ['reply', 'change'])),
					beat('lunch', [10, 12], 'door', 'idle', 'Out to lunch', 'You walk out for lunch and come back.', { ...leaves, every: 4 })
				]
			}
		},
		zone: ['desk', 'deskside', 'front', 'files']
	};
}

// ---------------------------------------------------------------- at an office desk

function officeAccountant(key: string, regulars: string[], events: EventKey[], room?: Routine['room']): RoutineData {
	const [vouch, client, ledger] = deskBeats({ client: 'A client brings in a folder of receipts.', ledger: 'You go through the ledger on screen.' });
	return {
		key,
		...(room ? { room } : {}),
		stations: { ...OFFICE, deskside: P(-2.25, -0.85, N), senior: SL('desk', 1), files: P(-0.25, -0.85, N) },
		dress: [{ kind: 'helper', name: 'fileStack', at: [-2.4, -1.75] }, { kind: 'piece', name: 'ghanaMustGo', at: [-3.9, -1.0] }],
		open: [arrive('desk', 'Opening the books', 'You sit down and open the month’s books.', 'sitType')],
		cycle: [
			{ ...vouch, at: 'desk' },
			client,
			{ ...ledger, at: 'desk', clip: 'sitType' },
			beat('files', 6, 'files', 'handOver', 'Passing files', 'You hand a file to a colleague.', { hold: { R: 'files' }, hosts: ['sort'] }),
			beat('meeting', 10, 'screen', 'talk', 'Team meeting', 'The team meets at the screen to go through the numbers.', { every: 3, hosts: ['reply'] }),
			beat('coffee', 6, 'counter', 'cook', 'A coffee run', 'You make a coffee at the counter.', { hold: { R: 'cup' }, every: 2 })
		],
		close: [closing('desk', 'sitType', 'Sending the reconciliations', 'You send the day’s reconciliations and shut the laptop.')],
		hold: holdBeat('deskside', 'client'),
		cast: { customers: 1, coworker: { ...senior, at: 'senior' }, ...(regulars.length ? { regulars } : {}) },
		events,
		lines: 'accountants',
		zone: ['desk', 'front', 'files', 'screen']
	};
}

export const ROUTINES: Record<string, Routine> = {
	accountant: bankAccountant('accountant', []),
	abjAccountant: bankAccountant('abjAccountant', ['sam']),
	phAccountant: officeAccountant('phAccountant', ['engrT'], ['nepa', 'birthday'], { template: 'office', variant: 'corporate', sign: 'GRA CHAMBERS' }),
	'london:accountant': officeAccountant('london:accountant', ['dami'], ['birthday']),
	'toronto:accountant': officeAccountant('toronto:accountant', ['seun'], ['birthday', 'winter']),
	'houston:accountant': officeAccountant('houston:accountant', ['titi'], ['birthday'])
};
