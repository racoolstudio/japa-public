// Bubble lines for accountants (WORK-SPEC §2.16.7, §2.16.8; owner W), keyed by R2's beat ids in
// routine/families/accountants.ts: vouch, client, ledger, files; Nigeria L3-4 meet, L5 sign, client, lunch; the office
// desks (PH and abroad) add meeting and coffee. No bank, firm or tax body named.
import type { LinesFile, LinePool } from '../types.ts';

const NG_DESK: LinePool = {
	vouch: { you: ['This receipt na fake.', 'Fuel, again? Every day fuel.', 'Who signed this one?', 'Diesel, ₦20,000. Hmm.', 'Where is the receipt for this?', 'Refreshment for the auditors?', 'Okay, this one balances.', 'Stamp, sign, file.'] },
	client: {
		them: ['Na all my receipts for 2025 be this.', 'Abeg, make the profit look small.', 'I need my accounts by Friday.', 'The tax people are calling me.', 'My wife has the other receipts.', 'Is this one important? Na suya.', 'Why I go pay tax on loss?', 'My auditor travelled.'],
		you: ['Please, sit down.', 'I\'ll sort them by month.', 'Do you have the bank statements?', 'Every receipt, please.', 'We can claim the legal reliefs.', 'Friday is tight, but okay.', 'Next year, use a folder.', 'Let me see the invoices.']
	},
	ledger: { you: ['Debit, credit, debit...', 'This does not balance.', 'Ah, found it. A zero.', 'Who wrote this in pencil?', 'Carried forward, wrongly.', 'Balanced. Thank God.', 'Page 40 of 300.', 'This ledger has seen things.'] },
	files: {
		you: ['Here are the files, sir.', 'The audit file, ma.', 'Signed and stamped.', 'The client\'s folder.', 'Three more coming.', 'Bank letters inside.', 'Please sign here, sir.', 'All in order.'],
		coworker: ['Put them there.', 'Is the trial balance inside?', 'Good, thank you.', 'Where is the bank letter?', 'Have you ticked them?', 'More? Ah.', 'Call the client after.', 'Well done.']
	}
};
const NG: LinePool = {
	...NG_DESK,
	meet: {
		them: ['So, how much tax?', 'Why my profit dey so small?', 'Explain it like I\'m five.', 'Can we pay small small?', 'My brother said I don\'t need accounts.', 'Thank you for your patience.', 'Is everything legal?', 'When will it be ready?'],
		you: ['Here is your profit and loss.', 'This is what you owe, legally.', 'We claimed every relief.', 'Your records are much better.', 'Sign here, please.', 'Keep receipts every month.', 'It\'s all legal and clean.', 'Ready by Friday.']
	},
	sign: { you: ['Signed.', 'Another one.', 'Who prepared this? Good work.', 'Partner\'s signature, done.', 'Next file.', 'This one needs one more check.', 'Clean audit. Lovely.', 'My hand don tire.'] },
	lunch: { you: ['Lunch. Amala today.', 'Back in thirty minutes.', 'Partners also eat.', 'Hold my calls.', 'If the client comes, smile.', 'Pepper soup for lunch.', 'I go soon come.', 'Don\'t sign anything.'] }
};
const PH: LinePool = {
	...NG_DESK,
	meeting: {
		coworker: ['Month-end is Friday.', 'The oil client paid, finally.', 'Who has the bank reconciliation?', 'Audit next month, people.', 'GRA traffic made me late.', 'Any questions?', 'Good numbers this month.', 'Let\'s close by four.'],
		you: ['Reconciliations are done.', 'Two clients owe us.', 'The audit file is ready.', 'I need one more statement.', 'All good on my side.', 'Can we move it to Monday?', 'The diesel bill doubled.', 'Noted.']
	},
	coffee: { you: ['Coffee before numbers.', 'Who finished the sugar?', 'NEPA, let me boil water first.', 'Tea, plenty milk.', 'Five minutes, then back.', 'This coffee is strong.', 'Back to the ledger.', 'Small break.'] }
};
const abroad = (o: { client: string[]; meet: string[]; coffee: string[]; tagline: string[] }): LinePool => ({
	vouch: { you: o.tagline },
	client: {
		them: o.client,
		you: ['Please, take a seat.', 'I\'ll sort them by month.', 'Have you got the bank statements?', 'Every receipt, please.', 'We\'ll claim what\'s allowed.', 'That deadline is tight.', 'Next year, a folder?', 'Let\'s go through the invoices.']
	},
	ledger: { you: ['This doesn\'t reconcile.', 'Found it. A transposed figure.', 'Debit, credit, coffee.', 'Balanced. Finally.', 'Who posted this?', 'Carried forward wrong.', 'Page 40 of the general ledger.', 'Accruals, accruals.'] },
	files: {
		you: ['Here are the files.', 'The audit file.', 'Signed off.', 'The client folder.', 'More coming.', 'Bank letters inside.', 'Sign here, please.', 'All in order.'],
		coworker: ['Pop them there.', 'Is the trial balance in?', 'Brilliant, thanks.', 'Where\'s the bank letter?', 'Ticked and bashed?', 'More? Lovely.', 'Ring the client after.', 'Nice one.']
	},
	meeting: { coworker: o.meet, you: ['Reconciliations are done.', 'Two clients owe us.', 'The audit file is ready.', 'Waiting on one statement.', 'All good my end.', 'Can we push it to Monday?', 'Utilities went up again.', 'Noted.'] },
	coffee: { you: o.coffee }
});

const lines: LinesFile = {
	accountant: NG,
	abjAccountant: NG,
	phAccountant: PH,
	'london:accountant': abroad({
		tagline: ['This receipt is a napkin.', 'Team-building at the casino?', 'Taxi to the pub, again.', 'Who signed this off?', 'Right, that one balances.', 'Where\'s the receipt for this?', 'Coffee for the auditors?', 'Tick, bash, file.'],
		client: ['Here are all my receipts. Sorry.', 'Can we make it look smaller?', 'I need it by Friday, ideally.', 'The taxman\'s been writing.', 'My partner has the rest.', 'Is a sandwich a business cost?', 'Why tax on a loss?', 'My last accountant moved to Spain.'],
		meet: ['Can you send me the reconciliations by end of play?', 'Month-end on Friday, everyone.', 'Audit next month.', 'Who\'s on the client call?', 'The Tube was a nightmare.', 'Any other business?', 'Good numbers this month.', 'Let\'s wrap by four.'],
		coffee: ['Fancy a brew?', 'Who nicked the milk?', 'Builder\'s tea, please.', 'Coffee before spreadsheets.', 'Five minutes.', 'Biscuit? Go on.', 'Right, back to it.', 'Kettle\'s on.']
	}),
	'toronto:accountant': abroad({
		tagline: ['Tax season, eh. Sorry.', 'This receipt is from 2019.', 'Who signed this, sorry?', 'Right, this one balances.', 'Where\'s the receipt for this?', 'Coffee for the auditors?', 'Snow tires as a business cost?', 'Tick, sign, file.'],
		client: ['Sorry, here are all my receipts.', 'Can we make it look smaller?', 'I need it by Friday, sorry.', 'The tax people wrote again.', 'My partner has the rest, sorry.', 'Is a coffee a business cost?', 'Why tax on a loss, eh?', 'Sorry, I\'m very disorganized.'],
		meet: ['Tax season, eh. Sorry.', 'Month-end Friday, everyone.', 'Audit next month.', 'Who\'s on the client call?', 'The streetcar was stuck again.', 'Anything else? Sorry.', 'Good numbers this month.', 'Let\'s wrap by four, eh.'],
		coffee: ['Coffee run, anyone?', 'Who finished the coffee?', 'Tea with honey.', 'It\'s minus thirty, I need this.', 'Five minutes.', 'Sorry, is this your mug?', 'Back at it.', 'Fresh pot!']
	}),
	'houston:accountant': abroad({
		tagline: ['Y\'all, the audit\'s on Monday.', 'This receipt is a napkin.', 'Who signed this off?', 'Alright, this one balances.', 'Where\'s the receipt for this?', 'Barbecue for the auditors?', 'Truck repairs, again.', 'Tick, sign, file.'],
		client: ['Here are all my receipts, hon.', 'Can we make it look smaller?', 'Need it by Friday.', 'The tax folks keep writing.', 'My husband has the rest.', 'Is brisket a business cost?', 'Why tax on a loss?', 'Bless you for doing this.'],
		meet: ['Y\'all, the audit\'s on Monday.', 'Month-end Friday.', 'Who\'s on the client call?', 'I-45 was a parking lot.', 'Anything else?', 'Good numbers this month.', 'Let\'s wrap by four.', 'Storm might shut us early.'],
		coffee: ['Iced coffee, please.', 'Who drank my cold brew?', 'Sweet tea.', 'Too hot for hot coffee.', 'Five minutes.', 'Grab me one?', 'Back at it, y\'all.', 'Bless this coffee.']
	})
};

export default lines;
