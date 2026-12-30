import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { canRead, canonical, inbox, peek, threadMessages } from '#lib/server/chat.ts';
import { channelKind, dmIds, publicChannel } from '#lib/game/chatRules.ts';
import { CHANNELS, type InboxData, type PeekData, type WireMessage } from '#lib/sim/contract.ts';
import { sqlite } from '#lib/server/db/index.ts';
import { PlaceError } from '#lib/server/placechat/http.ts';
import { placeThread } from '#lib/server/placechat/thread.ts';
import { placeSwitch } from '#lib/server/placechat/gates.ts';
import type { PlaceRefusal, PlaceThreadData } from '#lib/sim/placeChat.ts';
export { actions } from '../actions';

export type ChatPageData =
	| { view: 'inbox'; inbox: InboxData; placeChats: boolean }
	| { view: 'thread'; channel: string; title: string; emoji: string; locked: boolean; peek: PeekData | null; messages: WireMessage[]; squad: { id: number; name: string; code: string; owner: boolean; members: { handle: string; city: string }[] } | null; lastRead: number | null; muted: boolean }
	| { view: 'place'; thread: PlaceThreadData | null; refusal: PlaceRefusal | null };

/** your read marker and mute for a thread, read before this view marks anything (D: the "Unread messages" line, ⋮ Mute) */
function readOf(playerId: number, channel: string): { lastRead: number | null; muted: boolean } {
	const r = sqlite.prepare('SELECT last_read_id AS lastRead, muted FROM chat_reads WHERE player_id = ? AND channel = ?').get(playerId, channel) as { lastRead: number; muted: number } | undefined;
	return { lastRead: r ? r.lastRead : null, muted: !!r?.muted };
}

/** the inbox's "Where you are" group shows only while place chats are not switched off (PLACE-CHAT-SPEC §14) */
const inboxView = (playerId: number): ChatPageData => ({ view: 'inbox', inbox: inbox(playerId), placeChats: placeSwitch() !== 'off' });

/**
 * /play/chat (SIM-SPEC §6.1, §8.3): no `c` is the inbox; `c` a room or your squad is its thread (a locked room by URL gets
 * the peek instead of messages). The read gate is chat.ts canRead, the same as /api/chat. `c=squad` means your squad;
 * a DM channel goes to /play/dm/<handle>.
 * `c=here` is the place chat where you stand (PLACE-CHAT-SPEC §3.1, §5.3): never a place key in the URL; the same gate
 * as GET /api/place/chat (placeThread), a refusal (away, locked, age, verify, slow, full) drawn by the page.
 */
export const load: PageServerLoad = async ({ url, parent, locals }): Promise<ChatPageData> => {
	const { player, squad } = await parent();
	let raw = url.searchParams.get('c');
	if (!raw) return inboxView(player.id);
	if (raw === 'here') {
		if (!locals.user) return { view: 'place', thread: null, refusal: { error: 'Log in first.', code: 'locked' } };
		try {
			return { view: 'place', thread: placeThread(locals.user, Date.now()), refusal: null };
		} catch (e) {
			if (e instanceof PlaceError) return { view: 'place', thread: null, refusal: e.toBody() };
			throw e;
		}
	}
	if (raw === 'squad') raw = squad ? `squad:${squad.id}` : '';
	const c = raw ? canonical(raw) : null;
	if (c && channelKind(c) === 'dm') {
		const ids = dmIds(c);
		const other = ids?.includes(player.id) ? (ids[0] === player.id ? ids[1] : ids[0]) : null;
		const h = other ? (sqlite.prepare('SELECT handle FROM players WHERE id = ?').get(other) as { handle: string } | undefined)?.handle : undefined;
		if (h) redirect(303, `/play/dm/${encodeURIComponent(h)}`);
	}
	const pub = c ? publicChannel(c) : null;
	if (pub) {
		const locked = canRead(player.id, pub) !== null;
		return { view: 'thread', channel: pub, title: CHANNELS[pub].name, emoji: CHANNELS[pub].emoji, locked, peek: locked ? peek(pub, player.id) : null, messages: locked ? [] : threadMessages(player.id, pub), squad: null, ...readOf(player.id, pub) };
	}
	if (c && channelKind(c) === 'squad' && canRead(player.id, c) === null && squad) {
		return { view: 'thread', channel: c, title: squad.name, emoji: '👥', locked: false, peek: null, messages: threadMessages(player.id, c), squad: { id: squad.id, name: squad.name, code: squad.code, owner: squad.ownerId === player.id, members: (squad.members ?? []).map((m) => ({ handle: m.handle, city: m.city })) }, ...readOf(player.id, c) };
	}
	return inboxView(player.id);
};
