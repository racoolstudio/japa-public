import type { RequestHandler } from './$types';
import { voicePlay } from '#lib/server/placechat/voice.ts';
import { placeNow } from '#lib/server/placechat/index.ts';

/**
 * GET and HEAD /api/place/voice/<noteId> (PLACE-CHAT-SPEC §5.5): a live note's audio for someone who may hear it there
 * now, with the server's own Content-Type, private no-store, nosniff, attachment, a sandbox CSP, CORP same-origin and
 * ranges. Every refusal about the note is the same 404.
 */
export const GET: RequestHandler = ({ params, request, locals }) => voicePlay(locals.user, params.noteId, request, placeNow());
export const HEAD: RequestHandler = ({ params, request, locals }) => voicePlay(locals.user, params.noteId, request, placeNow());
