import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
// built-in samples (PLACE-CHAT-SPEC §12.10): what can this phone play? Bundled at build time (the live image has no
// tests/ folder), sent only to admins. 5 s of the same speech: WebM/Opus as Chrome records it (no Duration), WebM/Opus
// with a Duration, fragmented MP4/AAC as an iPhone records it, Ogg/Opus as Firefox records it.
import live5 from '../../../../tests/fixtures/vn/live5.webm?inline';
import sized5 from '../../../../tests/fixtures/vn/sized5.webm?inline';
import frag5 from '../../../../tests/fixtures/vn/frag5.m4a?inline';
import ff5 from '../../../../tests/fixtures/vn/ff5.ogg?inline';

export interface LabSample {
	name: string;
	format: 'webm' | 'ogg' | 'mp4';
	type: string;
	/** base64 of the file (the page turns it into a blob: URL; the CSP allows blob: for media, not data:) */
	b64: string;
}

const b64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

/**
 * /admin/voice-lab: the owner's phone spike (§12.10). Admin only, 404 for everyone else, and it works with voice notes
 * switched off: it records and plays with the real client code but uploads nothing and stores nothing.
 */
export const load: PageServerLoad = ({ locals }) => {
	if (!locals.user?.isAdmin) error(404, 'Not found');
	const samples: LabSample[] = [
		{ name: 'WebM/Opus, like Android Chrome (no Duration)', format: 'webm', type: 'audio/webm', b64: b64(live5) },
		{ name: 'WebM/Opus with a Duration', format: 'webm', type: 'audio/webm', b64: b64(sized5) },
		{ name: 'MP4/AAC, like an iPhone (fragmented)', format: 'mp4', type: 'audio/mp4', b64: b64(frag5) },
		{ name: 'Ogg/Opus, like Firefox', format: 'ogg', type: 'audio/ogg', b64: b64(ff5) }
	];
	return { samples };
};
