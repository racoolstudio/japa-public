import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RequestHandler } from './$types';

/** project root, not the shell's cwd: vite was started from the home folder */
const ROOT = path.resolve(fileURLToPath(import.meta.url), '../../../../../../../../');

/**
 * Other character kits for the old-kit switch on /dev/characters (?old=1&oldrev=6): KIT_REV 6 (builder E's, kept in
 * .qa/sim/E/build5/out), KIT_REV 7 (builder E2's, .qa/sim/E2/build3/out), KIT_REV 8 (builder E3's, kept in
 * .qa/r4/E4/orig/kit8) and 'next', a candidate kit not yet installed (.qa/r4/E4/next: a link to the build being
 * tried). Development only: it
 * never ships (static/ is precached by the service worker, so old kits are not kept there).
 */
const DIRS: Record<string, string> = {
	'5': '.qa/sim/E/kit5',
	'6': '.qa/sim/E/build5/out',
	'7': '.qa/sim/E2/build3/out',
	'8': '.qa/r4/E4/orig/kit8',
	next: '.qa/r4/E4/next',
	bitmoji: '.qa/bitmoji/kit'
};
const TYPES: Record<string, string> = { json: 'application/json', glb: 'model/gltf-binary', png: 'image/png' };

export const GET: RequestHandler = async ({ params }) => {
	if (!dev) error(404, 'Not found');
	const dir = DIRS[params.rev];
	const m = /^[\w.-]+\.(json|glb|png)$/.exec(params.file);
	if (!dir || !m) error(404, 'Not found');
	try {
		const body = await readFile(path.join(ROOT, dir, params.file));
		return new Response(new Uint8Array(body), { headers: { 'content-type': TYPES[m[1]], 'cache-control': 'no-store' } });
	} catch {
		error(404, 'Not found');
	}
};
