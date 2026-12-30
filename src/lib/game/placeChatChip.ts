/**
 * The place-chat words the map and the venue stage show before any chat opens (PLACE-CHAT-SPEC §3.11): the chip, the talk
 * levels, the age lines. Small on purpose: placeChatCopy.ts (the whole copy deck, the keeper's lines) loads with the chat
 * itself, so the map's first load (docs/WORK-SPEC.md §10) does not carry it. placeChatCopy.ts spreads this into `PC`.
 */
export const CHIP = {
	chip: '💬 Chat',
	talk: ['Quiet today', 'Some talk today', 'Busy today'] as const,
	chipAge: '💬 Answer one question to join place chats',
	chipMinor: '💬 Chat is for 18+',
	allActions: '💬 Chat with people here',
	cardLine: 'Its chat is for the people there.',
	ageMinor: 'Place chats open at 18. Everything else in Japa is yours.'
} as const;

export type TalkLevel = 0 | 1 | 2;
/** "Quiet today", "Some talk today", "Busy today" */
export const talkWords = (t: TalkLevel) => CHIP.talk[t] ?? CHIP.talk[0];
