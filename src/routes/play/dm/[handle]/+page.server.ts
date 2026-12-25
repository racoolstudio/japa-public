import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { blockedEither, dmChannel, profileCard, threadMessages } from '#lib/server/chat.ts';
import { playerIdByHandle } from '#lib/server/social.ts';
import { sqlite } from '#lib/server/db/index.ts';
export { actions } from '../../actions.ts';

/**
 * /play/dm/<handle> (SIM-SPEC §6.4, §8.3): { channel, other: ProfileCard, messages, state, blocked }. state is your side:
 * 'request' (they wrote first and you have not accepted), 'ok', or 'new' (no messages yet). A thread you deleted from
 * Requests opens as a request again (Accept, Delete, Block, or reply): this load changes nothing, so a link from another
 * site or a hover preload cannot accept it for you (audit AUTHZ-4). Accepting is POST /api/chat/accept, or a reply.
 */
export const load: PageServerLoad = async ({ parent, params }) => {
	const { player } = await parent();
	const other = playerIdByHandle(params.handle);
	if (!other) error(404, `Nobody called @${params.handle.slice(0, 16)} lives here. Check the spelling.`);
	if (other.id === player.id) error(400, 'That is you. Talk to yourself in your head, like everyone else.');
	const channel = dmChannel(player.id, other.id);
	const card = profileCard(player.id, other.handle);
	if (!card) error(404, `Nobody called @${params.handle.slice(0, 16)} lives here. Check the spelling.`);
	const thread = sqlite.prepare('SELECT 1 FROM dm_threads WHERE channel = ?').get(channel);
	const mine = sqlite.prepare('SELECT state, last_read_id AS lastRead, muted FROM chat_reads WHERE player_id = ? AND channel = ?').get(player.id, channel) as { state: 'ok' | 'request' | 'archived'; lastRead: number; muted: number } | undefined;
	const state: 'ok' | 'request' | 'new' = thread ? (mine?.state === 'request' || mine?.state === 'archived' ? 'request' : 'ok') : 'new';
	// lastRead and muted (D): read before this view marks anything; the thread opens at the first unread
	return { channel, other: card, messages: thread ? threadMessages(player.id, channel) : [], state, blocked: blockedEither(player.id, other.id), lastRead: mine ? mine.lastRead : null, muted: !!mine?.muted };
};
