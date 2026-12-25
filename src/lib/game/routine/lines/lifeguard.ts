// Bubble lines for the lifeguard at Elegushi Beach (WORK-SPEC §2.16.12; owner W), keyed by R2's beat ids in
// routine/families/lifeguard.ts: watch, walk, warn, chairs, photo; L1 money; L4 stalls; L5 relax, guest.
import type { LinesFile } from '../types.ts';

const lines: LinesFile = {
	lifeguard: {
		watch: { you: ['Eyes on the water.', 'Who is that far out?', 'The current is strong today.', 'Count heads.', 'Red flag up today.', 'That boy is too deep.', 'Calm sea, but watch.', 'Sunscreen, everybody.'], them: ['The water is sweet!', 'Come and swim!', 'Look at me, I can float!', 'The wave carried me!', 'Lifeguard, see me!', 'This water cold o!', 'One more wave!', 'Snap me in the water!'] },
		walk: { you: ['Morning, everyone.', 'Careful, broken glass here.', 'No swimming past the flag.', 'Keep the children close.', 'Hydrate!', 'Who left this bottle?', 'Good day for the beach.', 'Watch the tide.'] },
		warn: { you: ['Oya come back! The current is strong!', 'Na Elegushi, no be swimming pool!', 'Back to the shallow side!', 'You! Come back now!', 'Not past the flag!', 'Stay where your feet touch!', 'Rip current, come in!', 'Children, out of the water!'], them: ['Okay, okay!', 'I dey come!', 'I sabi swim!', 'Five more minutes!', 'Sorry, lifeguard!', 'The water pull me!', 'Thank you!', 'We are coming!'] },
		chairs: { you: ['Chair and umbrella, here.', 'Two chairs for the family.', 'Shade on this side.', 'Mind the sand.', 'Set up, enjoy.', 'This one is broken, wait.', 'Umbrella up!', 'One more chair coming.'] },
		photo: { them: ['Lifeguard, abeg snap us.', 'Take it from below!', 'Make the sea show.', 'One more, I blinked.', 'Landscape, please!', 'Did you get the waves?', 'Thank you, you sabi snap!', 'Make we jump, snap am!'], you: ['Smile!', 'One, two, three!', 'Move closer.', 'The sun is behind you.', 'Nice one!', 'Jump now!', 'Beautiful.', 'One more for luck.'] },
		money: { them: ['How much for the chair?', 'Two chairs, one umbrella.', 'Transfer or cash?', 'Discount, abeg.', 'Here, ₦3,000.', 'Keep the change.', 'Is it for the whole day?', 'Thank you.'], you: ['₦1,500 a chair.', 'All day, no wahala.', 'Cash or transfer.', 'See your change.', 'Enjoy the beach!', 'Umbrella is extra.', 'Thank you, sir.', 'Shade on this side.'] },
		stalls: { you: ['How is business?', 'Keep the area clean.', 'Chairs out by ten.', 'Who sold the most today?', 'No glass bottles near the water.', 'Count the umbrellas.', 'Good work, chair boys.', 'Weekend crowd coming.'], them: ['Oga, business good!', 'Two umbrellas broke.', 'We need more chairs.', 'Customers don plenty.', 'The sun is too hot.', 'All clean, oga.', 'Thank you, oga.', 'Saturday go full.'] },
		relax: { you: ['This drink is cold.', 'Good day, everyone!', 'The sea is calm today.', 'Welcome to the beach!', 'Enjoy, enjoy.', 'Life is good.', 'Who wants a chair?', 'Sun, sea, Lagos.'] },
		guest: { them: ['Oga, good afternoon!', 'Your beach is the best.', 'We came back again!', 'Lovely day.', 'Can we have the VIP umbrella?', 'Thank you for last time.', 'My children love it here.', 'See you next weekend!'], you: ['Welcome back!', 'Enjoy your day.', 'The VIP umbrella is yours.', 'Take care of the children.', 'Thank you for coming.', 'The water is calm today.', 'Anything you need, call me.', 'See you soon!'] }
	}
};

export default lines;
