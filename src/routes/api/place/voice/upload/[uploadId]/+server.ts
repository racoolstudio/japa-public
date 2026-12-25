import type { RequestHandler } from './$types';
import { placeGuard } from '#lib/server/placechat/http.ts';
import { voiceUpload } from '#lib/server/placechat/voice.ts';
import { placeNow } from '#lib/server/placechat/index.ts';

/**
 * PUT /api/place/voice/upload/<uploadId> (PLACE-CHAT-SPEC §5.4): the bytes of a reserved note, sniffed, measured,
 * encrypted and stored → { message }. Same Origin, Sec-Fetch-Site same-origin when sent, Content-Type audio/*, the exact
 * reserved length (the 512 KiB body limit itself is in hooks.server.ts). A repeated PUT gets the same message.
 */
export const PUT: RequestHandler = ({ params, request, url, locals }) => placeGuard(() => voiceUpload(locals.user, params.uploadId, request, url, placeNow()));
