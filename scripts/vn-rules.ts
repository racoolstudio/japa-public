/**
 * Place chats and voice notes, the pure rules (docs/PLACE-CHAT-SPEC.md §12.1). Node only, plain assertions, a temporary
 * folder for the store and the backup test; nothing touches data/ or the dev server. Under 10 s.
 *   npx tsx scripts/vn-rules.ts
 * The pure layer (store, kek, sniff, audio, sweep, cases) is imported statically BEFORE anything stubs $app/*: if any of
 * them reached $app/ or the server db, this script would fail to load (§5.7, item 9). billboards.ts (for the contact
 * filter's contactBait and skeleton) needs the db, so it is imported afterwards through a loader hook that points
 * $app/env/private at a throwaway database.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import Database from 'better-sqlite3';
import { PLACES } from '../src/lib/game/places.ts';
import { isResidential, lotsOf } from '../src/lib/game/lots.ts';
import {
	OTHER_APP_HANDLE,
	declaredProblem,
	hearLock,
	isChatPlace,
	kekSlot,
	khourOf,
	noteVerdict,
	peaksProblem,
	placeContactWith,
	placeKey,
	placeOfKey,
	postRefusal,
	rateCeiling,
	readRefusal,
	recentTalk,
	sendRefusal,
	talkLevel,
	voiceByteLimit,
	type PlaceFacts,
	type PlaceSwitches
} from '../src/lib/game/placeChat.ts';
import { PLACE_CHAT, PLACE_CODES, PLACE_STATUS, PLACE_TEXT, hydrateMessage, packPeaks, placeText, unpackPeaks, type PlaceWireMessage } from '../src/lib/sim/placeChat.ts';
import { sniff, SniffError, SNIFF_LIMITS } from '../src/lib/game/voiceSniff.ts';
import { openStore, insertText, STATE } from '../src/lib/server/placechat/store.ts';
import { openKek } from '../src/lib/server/placechat/kek.ts';
import { parseRange } from '../src/lib/server/placechat/audio.ts';
import { sweepPlaceChat } from '../src/lib/server/placechat/sweep.ts';
import { addReport, pauseDue } from '../src/lib/server/placechat/cases.ts';
import type { City } from '../src/lib/game/types.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const FX = join(ROOT, 'tests/fixtures/vn');
const T0 = Date.now();
const TMP = mkdtempSync(join(tmpdir(), 'vn-rules-'));
let checks = 0;
const ok = async (name: string, fn: () => void | Promise<void>) => {
	await fn();
	checks++;
	console.log(`ok  ${name}`);
};
const fx = (f: string) => new Uint8Array(readFileSync(join(FX, f)));
const reasonOf = (b: Uint8Array): string => {
	try {
		sniff(b);
		return 'accepted';
	} catch (e) {
		if (e instanceof SniffError) return e.reason;
		throw e;
	}
};

try {
	// ---------------------------------------------------------------- 1. keys
	await ok('1. keys: 587 chat places (every venue but home, every non-residential lot); homes, residential lots and bad spellings are not', () => {
		const cities: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
		let chats = 0;
		let longest = '';
		for (const c of cities) {
			for (const p of PLACES[c]) {
				const k = `place:${c}:${p.id}`;
				if (p.id === 'home') {
					assert.equal(isChatPlace(c, p.id), false, `${c} home has no chat`);
					continue;
				}
				assert.equal(isChatPlace(c, p.id), true, `${k} is a chat place`);
				assert.equal(placeKey(k), k, `${k} is well spelled`);
				assert.deepEqual(placeOfKey(k), { city: c, place: p.id });
				chats++;
				if (k.length > longest.length) longest = k;
			}
			for (const l of lotsOf(c)) {
				const k = `place:${c}:${l.id}`;
				if (isResidential(l)) assert.equal(isChatPlace(c, l.id), false, `${k} is residential`);
				else {
					assert.equal(isChatPlace(c, l.id), true, `${k} is a chat place`);
					assert.equal(placeKey(k), k);
					chats++;
					if (k.length > longest.length) longest = k;
				}
			}
		}
		assert.equal(chats, 587, `chat places: ${chats}`);
		assert.ok(longest.length <= 40, `longest key ${longest} (${longest.length})`);
		assert.equal(isChatPlace('lagos', 'nowhere'), false);
		assert.equal(isChatPlace('london', 'buka'), false, 'a Lagos venue is not a London place');
		for (const bad of ['place:Lagos:buka', 'place:lagos:Buka', 'place:lagos:buka ', 'place:lagos:b-1A2B3', ' place:lagos:buka', 'place:lagos:', 'place::buka', 'place:lagos:buka:x', 'dm:01:2', 'naija'])
			assert.equal(placeKey(bad), null, `${JSON.stringify(bad)} refused`);
		console.log(`     587 chat places; longest key ${longest} (${longest.length} characters)`);
	});

	// ---------------------------------------------------------------- 2. the sniffer
	await ok('2. sniffer: good fixtures measure 5,020 / 5,035 ms (±50) with under 2 KiB that is not audio', () => {
		const want: [string, string, number][] = [
			['live5.webm', 'webm', 5020],
			['sized5.webm', 'webm', 5020],
			['ff5.ogg', 'ogg', 5020],
			['frag5.m4a', 'mp4', 5035],
			['plain5.m4a', 'mp4', 5035]
		];
		for (const [f, format, ms] of want) {
			const r = sniff(fx(f));
			assert.equal(r.format, format, f);
			assert.ok(Math.abs(r.durationMs - ms) <= 50, `${f}: ${r.durationMs} ms`);
			assert.ok(r.otherBytes < 2048, `${f}: ${r.otherBytes} bytes not audio`);
			assert.equal(r.channels, 1, f);
			assert.equal(noteVerdict(r, { format: r.format, durationMs: 5000 }), null, `${f} may be stored`);
			console.log(`     ${f.padEnd(12)} ${r.format} ${r.durationMs} ms, ${r.otherBytes} bytes not audio`);
		}
		for (const k of ['overheadMax', 'nestMax', 'rateSlackBytes', 'rateBytesPerMs', 'mp4BytesPerMs'] as const) assert.equal(SNIFF_LIMITS[k], PLACE_CHAT[k], `SNIFF_LIMITS.${k} equals PLACE_CHAT`);
	});
	await ok('2. sniffer: every refused fixture, cut file and deep nesting is refused with its reason', () => {
		const long = sniff(fx('long61.webm'));
		assert.deepEqual(noteVerdict(long, { format: 'webm', durationMs: 60_000 }), { code: 'long', why: 'length' }, 'long61.webm measures 61,520 ms: the length rule refuses it');
		assert.deepEqual(noteVerdict(sniff(fx('frag5.m4a')), { format: 'webm', durationMs: 5000 }), { code: 'badAudio', why: 'format mp4' }, 'declared webm, sent mp4');
		assert.deepEqual(noteVerdict(sniff(fx('live5.webm')), { format: 'webm', durationMs: 9000 }), { code: 'badAudio', why: 'drift' }, '4 s off the declared length');
		const refused: [string, string][] = [
			['video2.webm', 'tracks'],
			['x2.wav', 'unknownFormat'],
			['x2.mp3', 'unknownFormat'],
			['speech5.wav', 'unknownFormat'],
			['attach.webm', 'attachment'],
			['zip.webm', 'trailing'],
			['tags.webm', 'tags'],
			['covr.m4a', 'meta'],
			['elst.m4a', 'elst'],
			['pic.ogg', 'opusTags'],
			['short-fat.webm', 'void']
		];
		for (const [f, why] of refused) assert.equal(reasonOf(fx(f)), why, f);
		for (const f of ['live5.webm', 'sized5.webm', 'ff5.ogg', 'frag5.m4a', 'plain5.m4a']) {
			const b = fx(f);
			assert.equal(reasonOf(b.subarray(0, Math.floor(b.length / 2))), 'truncated', `${f} cut to half`);
		}
		// nested 9 deep: WebM BlockGroups and MP4 moov boxes, refused as 'nesting' (never a stack overflow)
		assert.equal(reasonOf(nestedWebm(9)), 'nesting', 'WebM nested 9 deep');
		assert.equal(reasonOf(nestedWebm(200_000)), 'nesting', 'WebM nested 200,000 deep');
		assert.equal(reasonOf(nestedMp4(9)), 'nesting', 'MP4 nested 9 deep');
		assert.equal(reasonOf(nestedMp4(100_000)), 'nesting', 'MP4 nested 100,000 deep');
		assert.equal(reasonOf(new Uint8Array(10)), 'tooSmall');
		assert.equal(reasonOf(new Uint8Array(4096)), 'unknownFormat');
	});

	// ---------------------------------------------------------------- 3. the gate matrix
	await ok('3. gate matrix: read only for adults (checked email live), send only adult+checked+on+old+unbanned, hear only adult+checked+on+old', () => {
		const now = T0;
		const sw: PlaceSwitches = { place: 'on', voice: 'on', roomText: 'on', roomVoice: 'on', open: true };
		const ages = { minor: now + 365 * 86_400_000, unanswered: null, adult: now - 365 * 86_400_000, underage: now - 365 * 86_400_000 } as const;
		let cases = 0;
		for (const [age, adultAt] of Object.entries(ages))
			for (const verified of [true, false])
				for (const voiceOn of [true, false])
					for (const old of [true, false])
						for (const banned of [true, false])
							for (const live of [true, false]) {
								const f: PlaceFacts = { adultAt, underage: age === 'underage', verified, live, voiceOn, accountAgeMs: old ? 48 * 3_600_000 : 0, newAccountMs: 24 * 3_600_000, bans: banned ? ['voice'] : [], isAdmin: false };
								const adult = age === 'adult';
								const label = JSON.stringify({ age, verified, voiceOn, old, banned, live });
								assert.equal(readRefusal(f, sw, now) === null, adult && (!live || verified), `read ${label}`);
								assert.equal(sendRefusal(f, sw, now) === null, adult && verified && voiceOn && old && !banned, `send ${label}`);
								assert.equal(hearLock(f, sw, now) === null, adult && verified && voiceOn && old, `hear ${label}`);
								if (!adult) assert.equal(readRefusal(f, sw, now), 'age', `minors, unanswered and underage get 'age' ${label}`);
								cases++;
							}
		// the switches
		const f: PlaceFacts = { adultAt: now - 1, underage: false, verified: true, live: true, voiceOn: true, accountAgeMs: 1e12, newAccountMs: 1, bans: [], isAdmin: false };
		assert.equal(sendRefusal(f, { ...sw, voice: 'listen' }, now), 'full', 'listen: no new notes');
		assert.equal(hearLock(f, { ...sw, voice: 'listen' }, now), null, 'listen: existing notes play');
		assert.equal(sendRefusal(f, { ...sw, voice: 'staff' }, now), 'full', 'staff: not for players');
		assert.equal(sendRefusal({ ...f, isAdmin: true }, { ...sw, voice: 'staff' }, now), null, 'staff: admins send');
		assert.equal(hearLock(f, { ...sw, voice: 'off' }, now), 'paused');
		assert.equal(sendRefusal(f, { ...sw, roomVoice: 'off' }, now), 'paused');
		assert.equal(sendRefusal(f, { ...sw, open: false }, now), 'shut');
		assert.equal(postRefusal(f, { ...sw, open: false }, now), 'shut');
		assert.equal(postRefusal(f, { ...sw, roomText: 'readonly' }, now), 'paused');
		assert.equal(postRefusal({ ...f, bans: ['place'] }, sw, now), 'banned');
		assert.equal(postRefusal({ ...f, bans: ['voice'] }, sw, now), null, 'a voice ban leaves typing');
		assert.equal(readRefusal(f, { ...sw, place: 'off' }, now), 'full');
		assert.equal(sendRefusal({ ...f, verified: false, live: false }, sw, now), 'verify', 'voice needs a checked email in dev too');
		console.log(`     ${cases} combinations`);
	});

	// ---------------------------------------------------------------- 4. ranges
	await ok('4. range parser', () => {
		assert.deepEqual(parseRange('bytes=0-1', 1000), { status: 206, start: 0, end: 1 });
		assert.deepEqual(parseRange('bytes=-500', 1000), { status: 206, start: 500, end: 999 });
		assert.deepEqual(parseRange('bytes=100-', 1000), { status: 206, start: 100, end: 999 });
		assert.deepEqual(parseRange('bytes=0-1,4-5', 1000), { status: 200 });
		assert.deepEqual(parseRange('bytes=999999-', 1000), { status: 416 });
		assert.deepEqual(parseRange('bytes=0-99999999', 1000), { status: 206, start: 0, end: 999 });
		for (const g of ['garbage', 'bytes=', 'bytes=a-b', 'items=0-1', 'bytes=5-2', 'bytes=1-2-3']) assert.deepEqual(parseRange(g, 1000), { status: 200 }, g);
		assert.deepEqual(parseRange(null, 1000), { status: 200 });
	});

	// ---------------------------------------------------------------- 5. caps arithmetic
	await ok('5. the rate ceiling passes every bitrate of §4.3 at 60 s and refuses 200 KB for 1 s; declared fields', () => {
		const bench = join(ROOT, '.qa/vn/bench');
		for (const f of readdirSync(bench).filter((x) => /\.(webm|ogg|m4a)$/.test(x))) {
			const format = f.endsWith('.m4a') ? 'mp4' : f.endsWith('.ogg') ? 'ogg' : 'webm';
			const size = statSync(join(bench, f)).size;
			assert.ok(size <= voiceByteLimit(format, 60_000), `${f}: ${size} bytes ≤ ${voiceByteLimit(format, 60_000)}`);
		}
		assert.ok(200_000 > voiceByteLimit('webm', 1000), '200 KB for 1 s is over the ceiling');
		assert.equal(rateCeiling('webm', 1000), 2048 + 9000);
		const peaks = Array.from({ length: 64 }, (_, i) => i % 40);
		assert.equal(declaredProblem({ format: 'webm', durationMs: 5000, bytes: 17_000, peaks }), null);
		assert.equal(declaredProblem({ format: 'webm', durationMs: 61_000, bytes: 17_000, peaks }), 'long.voice');
		assert.equal(declaredProblem({ format: 'webm', durationMs: 5000, bytes: 600_000, peaks }), 'long.voice');
		assert.equal(declaredProblem({ format: 'webm', durationMs: 1000, bytes: 200_000, peaks }), 'long.voice');
		assert.equal(declaredProblem({ format: 'wav', durationMs: 5000, bytes: 17_000, peaks }), 'badAudio');
		assert.equal(declaredProblem({ format: 'webm', durationMs: 5000, bytes: 17_000, peaks: peaks.slice(1) }), 'badAudio', '63 peaks');
		assert.equal(peaksProblem(new Array(64).fill(0)), 'badAudio.silent', 'all-zero peaks');
		assert.equal(peaksProblem(new Array(64).fill(2)), 'badAudio.silent');
		assert.equal(peaksProblem([...new Array(63).fill(0), 3]), null);
		assert.equal(peaksProblem([...new Array(63).fill(0), 256]), 'badAudio');
	});
	await ok('4b. the page on the wire: peaks pack to 64 characters and come back within one of 64 levels; a look comes once, in senders', () => {
		const stored = Array.from({ length: 64 }, (_, i) => (i * 53) % 256);
		const packed = packPeaks(stored);
		assert.match(packed, /^[A-Za-z0-9_-]{64}$/, '6 bits, one character each');
		const back = unpackPeaks(packed);
		assert.equal(back.length, 64);
		back.forEach((v, i) => assert.ok(Math.abs(v - stored[i]) <= 255 / 126 + 0.5, `peak ${i}: ${stored[i]} -> ${v}`));
		assert.deepEqual(unpackPeaks(packPeaks(new Array(64).fill(0))), new Array(64).fill(0), 'silence stays 0');
		assert.equal(Math.max(...unpackPeaks(packPeaks(new Array(64).fill(255)))), 255, 'full scale stays 255');
		assert.equal(packPeaks([-5, 999]), 'A_', 'out of range clamps');
		assert.deepEqual(unpackPeaks('A?B'), [0, 0, 4], 'an unknown character reads as 0');
		// the JSON of a 64-peak voice note: the array was about 220 bytes, the packed string is 66
		assert.ok(JSON.stringify(packed).length <= 66 && JSON.stringify(stored).length > 200);
		// hydrate: the look comes from the page's senders (a Map, or the plain object the server sends); no entry: null
		const look = { body: 'm' } as never;
		const w: PlaceWireMessage = { id: 7, handle: 'ada', mine: false, kind: 'voice', body: '', at: 1, expiresAt: 2, seen: 'x', voice: { id: 'n', format: 'webm', durationMs: 5000, bytes: 17_000, peaks: packed, locked: null } };
		const h = hydrateMessage(w, { ada: { look } });
		assert.equal(h.look, look);
		assert.deepEqual(h.voice!.peaks, back);
		assert.equal(hydrateMessage(w, new Map([['ada', { look }]])).look, look);
		assert.equal(hydrateMessage(w, {}).look, null);
		assert.equal(hydrateMessage(w, null).look, null);
		assert.equal(hydrateMessage({ ...w, handle: '__proto__' }, {}).look, null, 'a handle that spells __proto__ is not the prototype');
		assert.equal('look' in (w as object), false, 'the wire message has no look');
		const sized = JSON.stringify({ senders: { ada: { look } }, messages: [w] });
		assert.ok(sized.length < 400, `one voice note on the wire: ${sized.length} bytes`);
	});
	await ok('5. kek: slot H is H mod 26 and is always wiped before H + 26 needs it (a week of minutes on a fake clock)', () => {
		const dir = join(TMP, 'kek');
		mkdirSync(dir, { recursive: true });
		const { kek, fresh } = openKek(dir);
		assert.equal(fresh, true);
		for (const h of [0, 1, 25, 26, 27, 490_000, 490_025, 490_026]) assert.equal(kekSlot(h), h % 26);
		const start = Math.floor(T0 / 3_600_000) * 3_600_000;
		let ensured = 0;
		for (let t = start; t < start + 7 * 86_400_000; t += 10 * 60_000) {
			// a note stored at t expires at t + 24 h and needs that hour's slot; the sweep runs every step
			const h = khourOf(t + PLACE_CHAT.keepMs);
			assert.ok(kek.ensure(h), `slot for hour ${h} free at ${new Date(t).toISOString()}`);
			ensured++;
			kek.wipe(t, new Set());
		}
		assert.equal(statSync(join(dir, 'kek')).size, 1248);
		kek.close();
		console.log(`     ${ensured} stores over 7 days, no slot ever busy`);
	});
	await ok('5. solo child hides (2 a day, 1 per author) and the automatic pause (3 weighted hides, 4 reporters, 2 networks)', async () => {
		const dir = join(TMP, 'cases');
		const store = openStore({ dir });
		const now = T0;
		const net = (n: number) => Buffer.alloc(16, n);
		const msg = (author: number, body: string) => insertText(store, { channel: 'place:lagos:buka', userId: author, handle: `a${author}`, body }, now);
		// solo: reporter 50 (established) on author 1, then author 1 again (per-author limit), then author 2, then author 3 (daily limit)
		const r1 = await addReport({ dir, now }, { message: msg(1, 'm1'), reporterUserId: 50, reason: 'child', weight: 1, net: net(1) });
		assert.equal(r1.hid, 'solo');
		const r2 = await addReport({ dir, now: now + 1 }, { message: msg(1, 'm2'), reporterUserId: 50, reason: 'child', weight: 1, net: net(1) });
		assert.equal(r2.hid, null, 'a second solo hide on the same author within 24 h does not happen');
		assert.equal(r2.soloLimited, true);
		assert.equal((await addReport({ dir, now: now + 2 }, { message: msg(2, 'm3'), reporterUserId: 50, reason: 'child', weight: 1, net: net(1) })).hid, 'solo', 'a different author: the second solo hide of the day');
		const r4 = await addReport({ dir, now: now + 3 }, { message: msg(3, 'm4'), reporterUserId: 50, reason: 'child', weight: 1, net: net(1) });
		assert.equal(r4.hid, null, 'a third solo hide in a day does not happen');
		assert.equal((await addReport({ dir, now: now + 4 }, { message: msg(4, 'm5'), reporterUserId: 60, reason: 'child', weight: 0, net: net(1) })).hid, null, 'a fresh account hides nothing');
		// the pause: author 9, three messages each hidden by 3 established reporters
		const pause = async (reporters: number[], nets: number[], author: number) => {
			let last = null as Awaited<ReturnType<typeof addReport>> | null;
			for (let m = 0; m < 3; m++) {
				const message = msg(author, `x${m}`);
				for (let i = 0; i < 3; i++) last = await addReport({ dir, now: now + 10 + m * 10 + i }, { message, reporterUserId: reporters[(m + i) % reporters.length], reason: 'abuse', weight: 1, net: net(nets[(m + i) % nets.length]) });
			}
			return last!;
		};
		assert.equal((await pause([101, 102, 103], [1, 2], 9)).pause, false, '3 reporters are not enough');
		assert.equal((await pause([201, 202, 203, 204], [5], 10)).pause, false, '4 reporters on one network are not enough');
		assert.equal((await pause([301, 302, 303, 304], [6, 7], 11)).pause, true, '4 reporters on 2 networks: paused');
		assert.equal(pauseDue(store, 11, now + 2 * 86_400_000), false, 'the hides must fall within 24 hours');
		store.close();
	});
	await ok('5. PLACE_TEXT has a line for every code; PLACE_STATUS covers every code', () => {
		for (const c of PLACE_CODES) {
			assert.ok(typeof PLACE_TEXT[c] === 'string' && PLACE_TEXT[c].length > 0, `PLACE_TEXT.${c}`);
			assert.ok([400, 403, 404, 415, 429, 503].includes(PLACE_STATUS[c]), `PLACE_STATUS.${c}`);
		}
		assert.equal(Object.keys(PLACE_STATUS).length, PLACE_CODES.length);
		for (const k of Object.keys(PLACE_TEXT)) assert.ok((PLACE_CODES as readonly string[]).includes(k.split('.')[0]), `PLACE_TEXT key ${k} belongs to a code`);
		assert.equal(placeText('slow.day', { time: '14:20' }), "You've sent 20 voice notes today. Type, or try again at 14:20.");
		assert.equal(placeText('shut', { place: 'Mama Kemi Buka', opens: 'Opens 07:00' }), '🔒 Mama Kemi Buka is shut. Opens 07:00');
	});

	// ---------------------------------------------------------------- 6. activity floor
	await ok('6. activity floor', () => {
		assert.equal(talkLevel(5, 1), 0, '5 messages from one sender: quiet');
		assert.equal(talkLevel(3, 2), 1, '3 from 2: some');
		assert.equal(talkLevel(10, 2), 1, '10 from 2: some');
		assert.equal(talkLevel(10, 3), 2, '10 from 3: busy');
		assert.equal(talkLevel(2, 2), 0);
		assert.equal(recentTalk(2, 2), true);
		assert.equal(recentTalk(5, 1), false);
	});

	// ---------------------------------------------------------------- 7. the contact filter (billboards.ts through a stubbed $app)
	await ok('7. placeContact refuses numbers, links and other apps; ordinary talk passes', async () => {
		const db = join(TMP, 'japa.db');
		const env = `export const DATABASE_URL = ${JSON.stringify(db)}; export const TIME_SCALE = '1'; export const RATE_LIMIT = 'off'; export const BET_SALT = 'rules';`;
		const appEnv = 'export const dev = true; export const building = false; export const version = "rules";';
		const appServer = 'export function getRequestEvent() { throw new Error("no request in scripts"); }';
		const data = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;
		const hook = `const M = ${JSON.stringify({ '$app/env/private': data(env), '$app/env': data(appEnv), '$app/server': data(appServer) })};
			export async function resolve(spec, ctx, next) { return Object.hasOwn(M, spec) ? { url: M[spec], shortCircuit: true } : next(spec, ctx); }`;
		register(data(hook), import.meta.url);
		const { contactBait, skeleton } = await import('../src/lib/server/billboards.ts');
		const placeContact = (t: string) => placeContactWith(t, contactBait, skeleton);
		const refused = ['0803 123 4567', '803 123 4567', '234 803 123 4567', '+234 803 123 4567', 'call 08031234567', 'wa.me/2348031234567', 'add me on snap ada_x', 'IG: @ada.x', 't.me/x', 'find me on telegram ada_lagos', '０８０３ １２３ ４５６７', 'O8O3 l23 4567 0803'];
		for (const t of refused) assert.ok(placeContact(t), `refused: ${t}`);
		const fine = ['I paid 5,000 for 2 plates', 'see you at 7', 'snap out of it', 'The queue is 4 hours', 'Who dey go Yaba?', 'Leaving for Abuja tomorrow, who is in?', 'jollof na 2500 for one plate'];
		for (const t of fine) assert.equal(placeContact(t), null, `allowed: ${t}`);
		assert.ok(OTHER_APP_HANDLE.test('snapchat: ada_x'));
		// and japa.db's schema has no place-store table (place chats live in their own file)
		const pcTables = new Database(db, { readonly: true }).prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'pc!_%' ESCAPE '!'").get() as { n: number };
		assert.equal(pcTables.n, 0, 'no pc_ table in japa.db');
	});

	// ---------------------------------------------------------------- 8. no third parties
	await ok('8. no speech recognition anywhere; the place server calls nobody; the service worker never serves /api/', () => {
		const src = join(ROOT, 'src');
		for (const f of walk(src)) {
			const t = readFileSync(f, 'utf8');
			assert.ok(!/\b(webkit)?SpeechRecognition\b/.test(t), `${relative(ROOT, f)} uses SpeechRecognition`);
		}
		for (const f of walk(join(src, 'lib/server/placechat'))) {
			const t = readFileSync(f, 'utf8');
			assert.ok(!/from\s+['"](node:)?(http|https|net|tls|dgram|http2)['"]/.test(t), `${relative(ROOT, f)} imports a network module`);
			assert.ok(!/\bfetch\s*\(/.test(t), `${relative(ROOT, f)} calls fetch(`);
		}
		const sw = readFileSync(join(src, 'service-worker/index.ts'), 'utf8');
		const geo = /const GEO = (\/.+\/[a-z]*);/.exec(sw);
		assert.ok(geo, 'the service worker has its GEO pattern');
		const GEO = eval(geo![1]) as RegExp;
		for (const p of ['/api/place/voice/AAAAAAAAAAAAAAAAAAAAAA', '/api/place/chat', '/api/place/voice/upload/x']) assert.equal(GEO.test(p), false, `the service worker caches ${p}`);
		assert.ok(/if \(KNOWN\.has\(url\.pathname\)\)/.test(sw), 'the service worker answers only KNOWN build files and GEO data from its caches');
		assert.ok(!/['"`]\/api\//.test(sw), 'the service worker names no /api/ path');
	});

	// ---------------------------------------------------------------- 9. layers
	await ok('9. layers: the pure files import nothing from $app, the server db, players, chat or push; the walker uses no Buffer or node:', () => {
		const pure = ['store.ts', 'kek.ts', 'sniff.ts', 'audio.ts', 'sweep.ts', 'cases.ts'].map((f) => join(ROOT, 'src/lib/server/placechat', f));
		for (const f of pure) {
			const imports = [...readFileSync(f, 'utf8').matchAll(/^\s*(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
			for (const i of imports) assert.ok(!/^\$app\/|#lib\/server\/db|\/db\/|\/db(\.ts)?$|players(\.ts)?$|chat(\.ts)?$|push(\.ts)?$|\/index\.ts$|gates|thread|voice\.ts|mod\.ts|http\.ts/.test(i), `${relative(ROOT, f)} imports ${i}`);
		}
		const walker = readFileSync(join(ROOT, 'src/lib/game/voiceSniff.ts'), 'utf8');
		assert.ok(!/\bBuffer\b/.test(walker.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), 'voiceSniff.ts uses Buffer');
		assert.ok(!/from\s+['"]node:/.test(walker), 'voiceSniff.ts imports node:');
		const runtime = [...walker.matchAll(/^import\s+(?!type\b)/gm)];
		assert.equal(runtime.length, 0, 'voiceSniff.ts has no run-time import');
	});

	// ---------------------------------------------------------------- 10. no place key in URLs
	await ok('10. no place: key in any client fetch(, goto(, href or new URL(', () => {
		let files = 0;
		for (const f of [...walk(join(ROOT, 'src/lib')), ...walk(join(ROOT, 'src/routes'))]) {
			if (/\/server\/|\.server\.ts$|\+server\.ts$/.test(f)) continue;
			files++;
			const lines = readFileSync(f, 'utf8').split('\n');
			lines.forEach((l, i) => {
				if (/(fetch\s*\(|goto\s*\(|href\s*[=:]|new URL\s*\()/.test(l) && /(?<![A-Za-z])place:/.test(l)) assert.fail(`${relative(ROOT, f)}:${i + 1} puts a place key in a URL: ${l.trim().slice(0, 120)}`);
			});
		}
		console.log(`     ${files} client files`);
	});

	// ---------------------------------------------------------------- 11. backups
	await ok('11. backups: the real japa-backup.sh packs exactly 3 files, and refuses pc_ tables or place: rows in japa.db', () => {
		const app = join(TMP, 'app');
		const bk = join(TMP, 'backups');
		mkdirSync(join(app, 'data/placechat/vn/ab'), { recursive: true });
		const db = new Database(join(app, 'data/japa.db'));
		db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, handle TEXT); INSERT INTO users (handle) VALUES ('ada'); CREATE TABLE messages (id INTEGER PRIMARY KEY, channel TEXT, body TEXT); INSERT INTO messages (channel, body) VALUES ('naija', 'hi');");
		db.close();
		writeFileSync(join(app, 'data/vapid.json'), '{}');
		writeFileSync(join(app, 'docker.env'), 'X=1\n');
		writeFileSync(join(app, 'data/placechat/vn/ab/ab0123456789abcdef0123456789abcd'), 'ciphertext');
		writeFileSync(join(app, 'data/placechat/kek'), Buffer.alloc(1248));
		writeFileSync(join(app, 'data/placechat/place.db'), 'not even sqlite');
		const run = () => spawnSync('sh', [join(ROOT, 'deploy/japa-backup.sh')], { env: { ...process.env, JAPA_APP: app, JAPA_BACKUPS: bk }, encoding: 'utf8' });
		const first = run();
		assert.equal(first.status, 0, `backup ran: ${first.stdout}${first.stderr}`);
		const archives = readdirSync(join(bk, 'daily'));
		assert.equal(archives.length, 1);
		const list = execFileSync('tar', ['-tzf', join(bk, 'daily', archives[0])], { encoding: 'utf8' }).split('\n').filter(Boolean).sort();
		assert.deepEqual(list, ['docker.env', 'japa.db', 'vapid.json']);
		const dbw = new Database(join(app, 'data/japa.db'));
		dbw.exec('CREATE TABLE pc_x (a)');
		dbw.close();
		const second = run();
		assert.notEqual(second.status, 0, 'a pc_ table in japa.db fails the backup');
		assert.match(second.stdout + second.stderr, /place-chat tables/);
		const dbx = new Database(join(app, 'data/japa.db'));
		dbx.exec("DROP TABLE pc_x; INSERT INTO messages (channel, body) VALUES ('place:lagos:buka', 'x')");
		dbx.close();
		const third = run();
		assert.notEqual(third.status, 0, 'a place: row in messages fails the backup');
		assert.match(third.stdout + third.stderr, /place-chat messages/);
	});

	// the sweep, at least once, on an empty store (the retention test drives it properly)
	await ok('the sweep runs on an empty store and marks itself healthy', () => {
		const dir = join(TMP, 'sweep');
		const c = sweepPlaceChat({ dir, now: T0, boot: true }, { log: () => {} });
		assert.equal(c.notes + c.texts, 0);
		const s = openStore({ dir });
		assert.equal(s.sweptAt, T0);
		assert.equal(STATE.unsent, 3);
		s.close();
	});
	console.log(`vn-rules: ${checks} checks passed in ${((Date.now() - T0) / 1000).toFixed(1)} s`);
} finally {
	rmSync(TMP, { recursive: true, force: true });
}

// ---------------------------------------------------------------- helpers

function* walk(dir: string): Generator<string> {
	for (const n of readdirSync(dir)) {
		const p = join(dir, n);
		const s = statSync(p);
		if (s.isDirectory()) yield* walk(p);
		else if (/\.(ts|svelte|js)$/.test(n)) yield p;
	}
}
/** an EBML size field of exactly 8 bytes */
function size8(v: number): number[] {
	const out = new Array(8).fill(0);
	let x = v;
	for (let i = 7; i >= 0; i--) {
		out[i] = x % 256;
		x = Math.floor(x / 256);
	}
	out[0] |= 0x01;
	return out;
}
/** a WebM whose Cluster holds BlockGroups nested `depth` deep (sizes 8 bytes each, so every level is valid) */
function nestedWebm(depth: number): Uint8Array {
	// the EBML header holding DocType "webm", then an unknown-size Segment
	const doc = [0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d];
	const head = [0x1a, 0x45, 0xdf, 0xa3, 0x80 | doc.length, ...doc];
	const seg = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
	const inner = 9 * depth + 2;
	const out: number[] = [...head, ...seg, 0x1f, 0x43, 0xb6, 0x75, ...size8(inner)];
	for (let i = 0; i < depth; i++) out.push(0xa0, ...size8(9 * (depth - i - 1) + 2));
	out.push(0xec, 0x80);
	return new Uint8Array(out);
}
/** an MP4 with ftyp and moov boxes nested `depth` deep */
function nestedMp4(depth: number): Uint8Array {
	const ftyp = [0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0];
	const total = 8 * depth;
	const out = new Uint8Array(ftyp.length + total);
	out.set(ftyp, 0);
	const v = new DataView(out.buffer);
	for (let i = 0; i < depth; i++) {
		const o = ftyp.length + 8 * i;
		v.setUint32(o, total - 8 * i);
		out.set([0x6d, 0x6f, 0x6f, 0x76], o + 4);
	}
	return out;
}
