/**
 * Polite Overpass client with an on-disk cache: one query at a time, a descriptive User-Agent,
 * backoff on 429/504, and a fallback mirror. Raw responses live in .qa/geo/raw (gitignored);
 * a cached response is never fetched again.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
export const USER_AGENT = 'japa-game-dev/1.0 (local build script)';

export interface OsmNode { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> }
export interface OsmWay { type: 'way'; id: number; geometry?: { lat: number; lon: number }[]; nodes?: number[]; tags?: Record<string, string>; center?: { lat: number; lon: number } }
export interface OsmRel {
	type: 'relation';
	id: number;
	tags?: Record<string, string>;
	center?: { lat: number; lon: number };
	members?: { type: 'node' | 'way' | 'relation'; ref: number; role: string; geometry?: { lat: number; lon: number }[]; lat?: number; lon?: number }[];
}
export type OsmEl = OsmNode | OsmWay | OsmRel;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** free disk space on the volume holding `dir`, in MB */
export function freeMB(dir: string): number {
	const s = fs.statfsSync(dir);
	return (s.bavail * s.bsize) / 1024 / 1024;
}

/** the cache file for a query: the name plus a hash of the query, so an edited query fetches again */
export const cachePath = (dir: string, name: string, query: string) => path.join(dir, `${name}-${crypto.createHash('sha1').update(query).digest('hex').slice(0, 8)}.json`);

export async function overpass(query: string, cacheFile: string, opts: { minFreeMB?: number } = {}): Promise<OsmEl[]> {
	if (fs.existsSync(cacheFile)) return (JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as { elements: OsmEl[] }).elements;
	fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
	const min = opts.minFreeMB ?? 300;
	if (freeMB(path.dirname(cacheFile)) < min) throw new Error(`less than ${min} MB free on disk; stopping before fetching ${path.basename(cacheFile)}`);
	let wait = 10_000;
	for (let attempt = 0; attempt < 14; attempt++) {
		// the main instance load-balances over two servers; a busy one answers 504 within seconds
		const url = ENDPOINTS[attempt % 5 === 4 ? 1 : 0];
		const t0 = Date.now();
		console.log(`  overpass → ${path.basename(path.dirname(cacheFile))}/${path.basename(cacheFile)} (${url.split('/')[2]}, try ${attempt + 1})`);
		try {
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
				body: 'data=' + encodeURIComponent(query),
				signal: AbortSignal.timeout(240_000)
			});
			if (res.status === 429 || res.status === 504 || res.status === 503 || res.status >= 500) {
				console.warn(`  overpass ${res.status} from ${url}; waiting ${wait / 1000}s`);
				await sleep(wait);
				wait = Math.min(wait * 1.6, 120_000);
				continue;
			}
			if (!res.ok) throw new Error(`overpass ${res.status}: ${(await res.text()).slice(0, 400)}`);
			const text = await res.text();
			const json = JSON.parse(text) as { elements: OsmEl[]; remark?: string };
			if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) {
				console.warn(`  overpass remark: ${json.remark}; waiting ${wait / 1000}s`);
				await sleep(wait);
				wait = Math.min(wait * 1.6, 120_000);
				continue;
			}
			fs.writeFileSync(cacheFile, text);
			console.log(`  fetched ${path.basename(cacheFile)}: ${json.elements.length} elements, ${(text.length / 1048576).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
			// be polite between queries
			await sleep(5_000);
			return json.elements;
		} catch (e) {
			if (e instanceof SyntaxError || (e as Error).message?.startsWith('overpass 4')) throw e;
			console.warn(`  overpass error ${(e as Error).message}; waiting ${wait / 1000}s`);
			await sleep(wait);
			wait = Math.min(wait * 1.6, 120_000);
		}
	}
	throw new Error(`overpass failed after retries: ${path.basename(cacheFile)}`);
}
