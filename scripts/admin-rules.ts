/**
 * The /admin step-up's decision table (src/lib/server/adminWindow.ts): who is let through, who is sent to confirm a
 * password, who is told to verify their email, who gets the pages' own 404. Pure; no server, no database.
 *   npx tsx scripts/admin-rules.ts
 */
import assert from 'node:assert/strict';
import { ADMIN_WINDOW_MS, gateDecision, type GateFacts } from '../src/lib/server/adminWindow.ts';
import { isSafeNextCases } from './admin-rules-next.ts';

const H = 3_600_000;
const NOW = Date.UTC(2026, 9, 14, 12, 0, 0);
const base: GateFacts = { admin: true, verified: true, listed: false, loginAt: NOW - H, stepupAt: null, now: NOW };
const g = (over: Partial<GateFacts>) => gateDecision({ ...base, ...over });
let n = 0;
const ok = (name: string, fn: () => void) => {
	fn();
	n++;
	console.log(`ok  ${name}`);
};

ok('an admin whose login is under 12 hours old is let in', () => {
	assert.equal(g({}), 'ok');
	assert.equal(g({ loginAt: NOW - 11 * H - 59 * 60_000 }), 'ok');
	assert.equal(g({ loginAt: NOW - ADMIN_WINDOW_MS }), 'ok', 'exactly 12 hours is still inside');
});
ok('over 12 hours and no step-up: the password is asked for', () => {
	assert.equal(g({ loginAt: NOW - ADMIN_WINDOW_MS - 1 }), 'stepup');
	assert.equal(g({ loginAt: NOW - 30 * 24 * H }), 'stepup');
	assert.equal(g({ loginAt: null }), 'stepup', 'no session row to read');
});
ok('a step-up inside 12 hours reopens it, an older one does not', () => {
	assert.equal(g({ loginAt: NOW - 40 * H, stepupAt: NOW - H }), 'ok');
	assert.equal(g({ loginAt: NOW - 40 * H, stepupAt: NOW - 13 * H }), 'stepup');
	assert.equal(g({ loginAt: NOW - 40 * H, stepupAt: NOW - ADMIN_WINDOW_MS }), 'ok');
});
ok('a clock set back is not a fresh login', () => {
	assert.equal(g({ loginAt: NOW + 3 * H }), 'stepup');
	assert.equal(g({ loginAt: NOW - 40 * H, stepupAt: NOW + 5 * H }), 'stepup');
});
ok('everyone who is not an admin keeps the 404, whatever their session', () => {
	assert.equal(g({ admin: false, loginAt: NOW }), 'none');
	assert.equal(g({ admin: false, loginAt: NOW - 99 * H }), 'none');
	assert.equal(g({ admin: false, verified: false, listed: false }), 'none', 'an unverified account with an ordinary email');
	assert.equal(g({ admin: false, verified: true, listed: true }), 'none', 'a verified listed address that is not admin cannot happen, and is not told anything');
});
ok('an unverified account on the ADMIN_EMAILS list is told to verify', () => {
	assert.equal(g({ admin: false, verified: false, listed: true }), 'verify');
	assert.equal(g({ admin: false, verified: false, listed: true, loginAt: null }), 'verify');
});
isSafeNextCases(ok);
console.log(`admin-rules: ${n} checks passed`);
