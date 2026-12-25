import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { dev } from '$app/env';
import { placeStore } from '#lib/server/placechat/index.ts';
import { st, storePaths } from '#lib/server/placechat/store.ts';
import { KEK_BYTES } from '#lib/server/placechat/kek.ts';

/**
 * Dev only: GET /api/dev/place-files → the place store's files, each live note's file name and khour, and the kek slots'
 * hour numbers (never key bytes) (PLACE-CHAT-SPEC §5.3, §12.4 item 7).
 */
export const GET: RequestHandler = () => {
	if (!dev) error(404, 'Not found');
	const s = placeStore();
	const p = storePaths(s.dir);
	const files: { path: string; bytes: number }[] = [];
	const walk = (d: string, depth: number) => {
		if (depth > 3) return;
		let names: string[] = [];
		try {
			names = readdirSync(d);
		} catch {
			return;
		}
		for (const n of names) {
			const full = join(d, n);
			const t = statSync(full);
			if (t.isDirectory()) walk(full, depth + 1);
			else files.push({ path: relative(s.dir, full), bytes: t.size });
		}
	};
	walk(s.dir, 0);
	const notes = st(s, 'SELECT v.message_id AS messageId, v.note_id AS noteId, v.file AS file, v.khour AS khour, v.bytes AS bytes, v.format AS format, m.channel AS channel, m.expires_at AS expiresAt FROM pc_voice v JOIN pc_messages m ON m.id = v.message_id ORDER BY v.message_id').all();
	let kekBytes = 0;
	try {
		kekBytes = statSync(p.kek).size;
	} catch {
		kekBytes = 0;
	}
	return json({ dir: s.dir, files, notes, kek: { bytes: kekBytes, expected: KEK_BYTES, hours: s.kek.hours() }, liveBytes: s.liveBytes, heldBytes: s.heldBytes, sweptAt: s.sweptAt });
};
