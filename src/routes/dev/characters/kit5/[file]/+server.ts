import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { RequestHandler } from './$types';

/**
 * The previous character kit (KIT_REV 5, kept in .qa/sim/E/kit5), for the old-kit switch on /dev/characters.
 * Development only: it never ships (static/ is precached by the service worker, so it is not kept there).
 */
const DIR = path.resolve('.qa/sim/E/kit5');
const TYPES: Record<string, string> = { json: 'application/json', glb: 'model/gltf-binary' };

export const GET: RequestHandler = async ({ params }) => {
	if (!dev) error(404, 'Not found');
	const m = /^[\w.-]+\.(json|glb)$/.exec(params.file);
	if (!m) error(404, 'Not found');
	try {
		const body = await readFile(path.join(DIR, params.file));
		return new Response(new Uint8Array(body), { headers: { 'content-type': TYPES[m[1]], 'cache-control': 'no-store' } });
	} catch {
		error(404, 'Not found');
	}
};
