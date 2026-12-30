/**
 * "Continue with Google": the id token verifier (src/lib/server/googleToken.ts) against a locally generated RSA key, and the
 * parts of the sign-in that are pure: PKCE, the JWKS cache age. Nothing here reaches Google or the dev server.
 *   npx tsx scripts/google-rules.ts
 * Cases: a good token; a wrong audience (a string, and a list without us); a wrong issuer; expired (and just inside the
 * skew); issued in the future; a wrong nonce; email not verified; a bad signature (altered claims, another key); alg none;
 * alg HS256 signed with the public key as the secret; a missing or unknown kid; garbage.
 */
import assert from 'node:assert/strict';
import { createHash, createHmac, createSign, generateKeyPairSync } from 'node:crypto';
import { freshSince, GoogleError, maxAgeOf, pkcePair, verifyIdToken, type GoogleReason, type JsonWebKey } from '../src/lib/server/googleToken.ts';

const CLIENT = 'test-client.apps.googleusercontent.com';
const NONCE = 'nonce-abc-123';
const NOW = Date.UTC(2026, 9, 14, 12, 0, 0);
const sec = Math.floor(NOW / 1000);

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pub = { ...(pair.publicKey.export({ format: 'jwk' }) as JsonWebKey), kid: 'k1', alg: 'RS256', use: 'sig' } as JsonWebKey;
const keys: Record<string, JsonWebKey> = { k1: pub };
const lookup = (kid: string) => keys[kid] ?? null;

const b64 = (o: object | string) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const claims = (over: Record<string, unknown> = {}) => ({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1234567890', email: 'Ada.Obi@Gmail.example', email_verified: true, name: 'Ada Obi', nonce: NONCE, iat: sec - 10, exp: sec + 3000, ...over });
function token(over: Record<string, unknown> = {}, o: { header?: Record<string, unknown>; key?: ReturnType<typeof generateKeyPairSync>['privateKey'] } = {}): string {
	const h = b64({ alg: 'RS256', typ: 'JWT', kid: 'k1', ...(o.header ?? {}) });
	const p = b64(claims(over));
	const sig = createSign('RSA-SHA256').update(`${h}.${p}`).sign(o.key ?? pair.privateKey).toString('base64url');
	return `${h}.${p}.${sig}`;
}
const run = (t: string, over: Partial<{ clientId: string; nonce: string; now: number; key: typeof lookup }> = {}) => verifyIdToken(t, { clientId: CLIENT, nonce: NONCE, key: lookup, now: NOW, ...over });
async function refuses(t: string, reason: GoogleReason, label: string, over = {}) {
	await assert.rejects(run(t, over), (e: unknown) => e instanceof GoogleError && e.reason === reason, `${label}: want ${reason}`);
}
let n = 0;
const ok = async (name: string, fn: () => Promise<void> | void) => {
	await fn();
	n++;
	console.log(`ok  ${name}`);
};

await ok('a good token is accepted and read: sub, email lower-cased, name', async () => {
	const c = await run(token());
	assert.equal(c.sub, '1234567890');
	assert.equal(c.email, 'ada.obi@gmail.example');
	assert.equal(c.name, 'Ada Obi');
	assert.equal(c.authTime, null);
	assert.equal((await run(token({ iss: 'accounts.google.com' }))).sub, '1234567890', 'the bare issuer is Google too');
	assert.equal((await run(token({ email_verified: 'true' }))).sub, '1234567890', 'Google has sent the string too');
	assert.equal((await run(token({ aud: [CLIENT, 'other'], azp: CLIENT }))).sub, '1234567890', 'a list that names us, with our azp');
});
await ok('a wrong audience is refused (a string, a list without us, a list whose azp is not us)', async () => {
	await refuses(token({ aud: 'someone-else.apps.googleusercontent.com' }), 'aud', 'string');
	await refuses(token({ aud: ['a', 'b'] }), 'aud', 'list without us');
	await refuses(token({ aud: [CLIENT, 'other'], azp: 'other' }), 'aud', 'azp is another client');
	await refuses(token({ aud: undefined }), 'aud', 'no aud');
	await refuses(token(), 'aud', 'our id is not the one in the token', { clientId: 'another-client' });
});
await ok('a wrong issuer is refused', async () => {
	await refuses(token({ iss: 'https://evil.example' }), 'iss', 'evil');
	await refuses(token({ iss: 'http://accounts.google.com' }), 'iss', 'http');
	await refuses(token({ iss: 'https://accounts.google.com.evil.example' }), 'iss', 'suffix');
	await refuses(token({ iss: undefined }), 'iss', 'none');
});
await ok('an expired token is refused; a minute of skew is allowed, two are not', async () => {
	await refuses(token({ exp: sec - 120 }), 'expired', 'two minutes past');
	assert.equal((await run(token({ exp: sec - 30, iat: sec - 3600 }))).sub, '1234567890', '30 s past, inside the skew');
	await refuses(token({ exp: 'soon' }), 'expired', 'exp is not a number');
	await refuses(token({ exp: undefined }), 'expired', 'no exp');
});
await ok('a token issued in the future is refused', async () => {
	await refuses(token({ iat: sec + 3600, exp: sec + 7200 }), 'iat', 'an hour ahead');
	assert.equal((await run(token({ iat: sec + 30, exp: sec + 3600 }))).sub, '1234567890', '30 s ahead is skew');
	await refuses(token({ iat: sec - 10, exp: sec - 20 }), 'iat', 'issued after it expires');
});
await ok('a wrong or missing nonce is refused', async () => {
	await refuses(token({ nonce: 'someone-elses' }), 'nonce', 'wrong');
	await refuses(token({ nonce: undefined }), 'nonce', 'missing');
	await refuses(token({ nonce: NONCE.toUpperCase() }), 'nonce', 'case differs');
	await refuses(token({ nonce: '' }), 'nonce', 'empty', { nonce: '' });
});
await ok('an email Google has not verified is refused', async () => {
	await refuses(token({ email_verified: false }), 'unverified', 'false');
	await refuses(token({ email_verified: undefined }), 'unverified', 'absent');
	await refuses(token({ email_verified: 'false' }), 'unverified', 'string false');
	await refuses(token({ email_verified: 1 }), 'unverified', 'a number');
});
await ok('a bad signature is refused (other key, altered claims, truncated)', async () => {
	await refuses(token({}, { key: other.privateKey }), 'signature', 'signed by another key');
	const [h, p, s] = token().split('.');
	const forged = b64(claims({ sub: 'attacker', email: 'victim@gmail.example' }));
	await refuses(`${h}.${forged}.${s}`, 'signature', 'claims swapped under the same signature');
	await refuses(`${h}.${p}.${s.slice(0, -4)}`, 'signature', 'truncated signature');
	await refuses(`${h}.${p}.`, 'format', 'empty signature');
});
await ok('alg none, HS256 with the public key as the secret, and every other alg are refused', async () => {
	const p = b64(claims());
	await refuses(`${b64({ alg: 'none', kid: 'k1' })}.${p}.`, 'format', 'alg none, no signature');
	await refuses(`${b64({ alg: 'none', kid: 'k1' })}.${p}.${b64('x')}`, 'alg', 'alg none with a signature');
	await refuses(`${b64({ alg: 'None', kid: 'k1' })}.${p}.${b64('x')}`, 'alg', 'alg None');
	const secret = JSON.stringify(pub);
	const h = b64({ alg: 'HS256', kid: 'k1' });
	await refuses(`${h}.${p}.${createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`, 'alg', 'HS256 confusion');
	for (const alg of ['RS384', 'RS512', 'ES256', 'PS256', '', 'rs256']) {
		const hh = b64({ alg, kid: 'k1' });
		await refuses(`${hh}.${p}.${b64('x')}`, 'alg', `alg ${JSON.stringify(alg)}`);
	}
	await refuses(token({}, { header: { alg: undefined } }), 'alg', 'no alg');
});
await ok('the key must exist and be an RSA signing key', async () => {
	await refuses(token({}, { header: { kid: 'unknown' } }), 'kid', 'unknown kid');
	await refuses(token({}, { header: { kid: undefined } }), 'kid', 'no kid');
	await refuses(token({}, { header: { kid: 5 } }), 'kid', 'kid is a number');
	keys.enc = { ...pub, use: 'enc' } as JsonWebKey;
	await refuses(token({}, { header: { kid: 'enc' } }), 'kid', 'an encryption key');
	keys.ec = { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } as JsonWebKey;
	await refuses(token({}, { header: { kid: 'ec' } }), 'kid', 'an EC key');
	keys.rs3 = { ...pub, alg: 'RS384' } as JsonWebKey;
	await refuses(token({}, { header: { kid: 'rs3' } }), 'kid', 'a key for another alg');
});
await ok('garbage never throws anything but a refusal', async () => {
	for (const t of ['', 'a', 'a.b', 'a.b.c.d', '....', 'e30.e30.e30', `${b64('[]')}.${b64('[]')}.${b64('x')}`, `${b64('"x"')}.${b64('{}')}.${b64('x')}`, 'x'.repeat(9000), '🙂.🙂.🙂', `${b64({ alg: 'RS256', kid: 'k1' })}.${b64('null')}.${b64('x')}`]) {
		await assert.rejects(run(t), (e: unknown) => e instanceof GoogleError, `garbage ${JSON.stringify(t.slice(0, 20))}`);
	}
	await assert.rejects(run(undefined as unknown as string), (e: unknown) => e instanceof GoogleError);
});
await ok('subject and email must be there', async () => {
	await refuses(token({ sub: '' }), 'sub', 'empty sub');
	await refuses(token({ sub: 12 }), 'sub', 'numeric sub');
	await refuses(token({ sub: 'x'.repeat(300) }), 'sub', 'long sub');
	await refuses(token({ email: undefined }), 'email', 'no email');
	await refuses(token({ email: 'nope' }), 'email', 'no @');
	await refuses(token({ email: `${'a'.repeat(260)}@x.com` }), 'email', 'too long');
});
await ok('a fresh sign-in (step-up) is judged on auth_time', async () => {
	const c = await run(token({ auth_time: sec - 5 }));
	assert.equal(c.authTime, sec - 5);
	assert.equal(freshSince(c, NOW - 30_000), true, 'signed in 5 s ago, step-up began 30 s ago');
	assert.equal(freshSince(c, NOW + 600_000), false, 'signed in before the step-up began');
	assert.equal(freshSince(await run(token({ auth_time: sec - 3600 })), NOW), false, 'an hour-old Google session');
	assert.equal(freshSince(await run(token()), NOW), false, 'no auth_time at all');
});
await ok('PKCE: the S256 challenge is the verifier\'s hash, verifiers are long and never repeat', () => {
	const a = pkcePair(), b = pkcePair();
	assert.match(a.verifier, /^[A-Za-z0-9_-]{43,128}$/);
	assert.equal(a.challenge, createHash('sha256').update(a.verifier).digest('base64url'));
	assert.notEqual(a.verifier, b.verifier);
});
await ok('the JWKS is kept as long as Cache-Control says, within a minute and a day', () => {
	assert.equal(maxAgeOf('public, max-age=19384, must-revalidate, no-transform'), 19384);
	assert.equal(maxAgeOf('max-age=5'), 60);
	assert.equal(maxAgeOf('max-age=999999999'), 86_400);
	assert.equal(maxAgeOf(null), 300);
	assert.equal(maxAgeOf('no-cache'), 300);
	assert.equal(maxAgeOf('s-maxage=100'), 300, 's-maxage is not max-age');
});
console.log(`google-rules: ${n} checks passed`);
