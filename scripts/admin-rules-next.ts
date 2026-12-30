/** safeNext (src/lib/server/verify.ts): the return path of a verify link or a step-up is a path on this site, never an open redirect */
import assert from 'node:assert/strict';
import { maskEmail, safeNext } from '../src/lib/server/verifyPure.ts';

export function isSafeNextCases(ok: (name: string, fn: () => void) => void) {
	ok('safeNext keeps a path on this site and nothing else', () => {
		for (const good of ['/play', '/play/board', '/play/chat?c=here', '/play/me#look', '/admin/place?x=1', '/a/b-c_d.e~f']) assert.equal(safeNext(good), good, good);
		for (const bad of ['', 'play', '//evil.example', '/\\evil.example', '/\\/evil.example', 'https://evil.example/play', 'http://x', 'javascript:alert(1)', '/play\nSet-Cookie: a=b', '/play\r\n', '/pl ay', ' /play', '/\u0000', `/${'a'.repeat(300)}`, '///evil.example', '/%2F%2Fevil', null, undefined, 5, {}]) {
			const out = safeNext(bad as unknown);
			assert.ok(out.startsWith('/') && !out.startsWith('//') && !out.includes('\\'), `${String(bad)} -> ${out}`);
			if (typeof bad === 'string' && /^(\/\/|\/\\|[a-z]+:|\s|\/[^/]*[\s\u0000-\u001f])/i.test(bad)) assert.equal(out, '/play', `${JSON.stringify(bad)} -> ${out}`);
		}
		// a percent-encoded slash stays a path segment: the browser does not read it as a host
		assert.equal(safeNext('/%2F%2Fevil'), '/%2F%2Fevil');
	});
	ok('maskEmail shows two letters and the domain, never the whole name', () => {
		assert.equal(maskEmail('adaobi.test@example.com'), 'ad•••@example.com');
		assert.equal(maskEmail('ab@x.org'), 'a•••@x.org');
		assert.equal(maskEmail('abc@x.org'), 'a•••@x.org');
		assert.equal(maskEmail('abcd@x.org'), 'ab•••@x.org');
		assert.equal(maskEmail('nope'), '•••');
		assert.ok(!maskEmail('adaobi.test@example.com').includes('adaobi'));
	});
}
