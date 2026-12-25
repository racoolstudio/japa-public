// Bubble lines for the POS agent at Ojuelegba (WORK-SPEC §2.16.1; owner W). Keyed by R2's beat ids in
// routine/families/pos.ts. Lagos Pidgin and Nigerian English; fictional people only; no bank, telecom or app named.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	pos: {
		wait: {
			you: ['POS! Withdrawal, transfer, airtime!', 'Customer, come and withdraw!', 'Network dey today o, come!', 'Transfer, recharge, bills, I dey here!', 'Fine aunty, you wan withdraw?', 'My charge no dey bite, come!', 'Cash dey, no shaking!', 'Ojuelegba POS, we no dey sleep!']
		},
		ask: {
			them: ['Abeg I want withdraw twenty thousand.', 'Send am to my brother, he dey Ojota.', 'Wetin be your charge? Ehn? Na robbery!', 'I want buy ₦500 airtime.', 'Withdraw ₦5,000 for me, sharp sharp.', 'You get cash? Big money o.', 'Make I transfer ₦15k to my landlord.', 'Do am quick, my danfo dey wait.', 'Abeg pay this light bill for me.', 'Your network dey work today?'],
			you: ['Na ₦200 per ten thousand, my sister.', 'How much you wan withdraw?', 'Card or transfer?', 'Enter your PIN, cover am well.', 'Which bank? Give me the number.', 'Wetin I go do for you today?', 'Welcome, my customer!', 'Sharp sharp, I go do am.']
		},
		key: {
			them: ['Cover am well, make nobody see my PIN.', 'Why e dey take long?', 'E don go?', 'Abeg print receipt for me.', 'Na my salary be this o.', 'Make e no swallow my money o.', 'Use the other network!', 'Hold am up, e go catch network.'],
			you: ['E dey process.', 'Network go soon come.', 'Approved! Thank God.', 'Wait small, e dey load.', 'Put your PIN, I no dey look.', 'E don print. See your receipt.', 'Na processing, no panic.', 'Pending. Make we wait small.']
		},
		pay: {
			them: ['Count am again for my front.', 'Abeg no give me dirty notes.', 'This one tear o, change am.', 'Give me ₦500 notes, small small.', 'Add ₦200 notes, I wan buy fuel.', 'E complete? Make I count am.', 'Thank you, my sister.', 'I go come back tomorrow.'],
			you: ['Count am, e complete.', 'Na mint, fresh from bank.', 'Correct money, no shortage.', 'See your change.', 'Hold am well, Ojuelegba get eyes.', 'Put am inside your bag quick.', 'Na correct ₦5,000, count am.', 'Next customer, come!']
		},
		leave: {
			them: ['Thank you o!', 'I go come back tomorrow.', 'See you, my POS.', 'God bless your business.', 'Next time reduce your charge o.', 'Bye bye, my sister!', 'You try, network or no network.', 'Correct POS!']
		},
		transfer: {
			them: ['I don transfer, check again.', 'E don leave my account o.', 'See the debit alert for my phone.', 'Alert don land? Sorry o!', 'My bank app dey hang.', 'Abeg check am, e must don enter.', 'Make I show you the screenshot.', "Na 'pending' e dey talk."],
			you: ['Screenshot no be alert, my sister.', 'Wait, make the alert land first.', 'E never land. Make we wait.', 'Alert don land. Thank you!', 'Make I check my phone now.', 'Network go deliver am soon.', 'Na real alert I dey wait for.', 'E land! Oya, count your money.']
		},
		network: {
			you: ['Network go soon come.', 'Network, abeg cooperate!', 'Make I hold am up, e go catch.', 'Ehn ehn, one bar don show!', 'Na the network o, no be me.', 'Wait, I dey switch network.', 'Network dey do shakara today.', 'Come, e don connect!'],
			them: ['Raise am higher!', 'Your network no good at all.', 'Every day na network!', 'The other POS dey work o.', 'I no get all day!', 'Climb the bridge, e go catch.', 'Na the rain cause am.', 'Network or no network, I want my money.']
		},
		nochange: {
			you: ['Who get change for ₦1,000?', 'Wait, my change dey this bag.', 'Abeg you get ₦200?', 'Change don finish, wait small.', 'Make I check the other pocket.', 'Na only ₦1,000 notes remain.', 'Ah, see ₦500! God don do am.', 'Small change, where you dey?'],
			them: ['No change? Wetin you dey sell?', 'I go wait. Wetin I go do?', 'Give me airtime for the balance.', 'Na so una dey do every time.', 'Check that small bag.', 'I no fit carry ₦1,000 notes alone.', 'Okay, ₦500 notes go do.', 'Find am, I dey here.']
		},
		close: {
			you: ['Today don do. Make I count.', 'Na how much I make today?', 'The float balance, thank God.', 'Pack am, rain dey come.', 'Tomorrow again, same Ojuelegba.', 'My back don tire for this chair.', 'Count am twice, write am down.', 'Lock the POS, carry the bag.']
		},
		// L4: you walk between your stands
		walk: {
			you: ['How the float dey?', 'Count am for my front.', 'Network dey there?', 'Who dey owe us?', 'Keep the receipts tidy o.', 'No give anybody credit.', 'How many customers today?', 'Good. Keep am up.'],
			coworker: ['Oga, the float don low.', 'Network dey worry us.', 'We don do thirty customers.', 'Customer say the charge too high.', 'Oga, we need more cash.', 'Everything dey balance.', 'Rain dey come, oga.', 'The Chairman dey find you.']
		},
		// L5: the fintech "founder" at the laptop
		pitch: {
			you: ['We are building the rails for Ojuelegba.', 'Disrupting cash, one POS at a time.', 'Our market is every bus stop.', 'Seed round closes Friday, God willing.', 'Agent banking is the future, bro.', 'Send the deck to the investors.', 'Ojuelegba today, Accra tomorrow.', 'We need more agents on the Island.']
		},
		'@rush': {
			them: ['This queue long pass my salary!', 'I don stand here since!', 'Closing time, everybody need cash!', 'Even the POS machine dey tire.', 'Make the line dey move!', 'My danfo don go because of this queue.', 'Na salary week, everybody get money!', 'I get where I dey go o!']
		}
	}
};

export default lines;
