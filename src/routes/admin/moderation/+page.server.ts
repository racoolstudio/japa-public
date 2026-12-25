import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { placeOfKey } from '#lib/game/placeChat.ts';
import { placeNow, placeStore } from '#lib/server/placechat/index.ts';
import { caseCode, openCases } from '#lib/server/placechat/cases.ts';
import { placeLabel } from '#lib/server/placechat/thread.ts';
import { allow } from '#lib/server/ratelimit.ts';
import { WORDS_MAX, addWord, openCaseCount, recentActions, removeWord, reportQueue, resolveCase, testLine, undoAction, listWords, type CaseAction } from '#lib/server/moderation.ts';

/**
 * /admin/moderation: the owner's one queue for chat reports (country rooms, squads and DMs here; place-chat cases are listed
 * with a link, they are decided on /admin/place), the actions on them, the Recent actions list with Undo, and the BLOCKED
 * WORDS list with its test box. Admins only (404 for everyone else, like /admin); every /admin request has passed the
 * Cloudflare Access and the 12-hour step-up in hooks.server.ts first. Form actions run under SvelteKit's CSRF origin check.
 * Every change is a row in mod_actions with who, what, when and before → after (moderation.ts), never a message's words.
 */
const guard = (locals: App.Locals) => {
	if (!locals.user?.isAdmin) error(404, 'Not found');
	return locals.user;
};
const TABS = ['reports', 'words'] as const;
type Tab = (typeof TABS)[number];

/** a place-chat case in the queue: enough to rank it and to open it on /admin/place */
function placeCases() {
	try {
		const now = placeNow();
		return openCases(placeStore(), 200).map((c) => {
			const k = c.channel ? placeOfKey(c.channel) : null;
			const reasons = (() => {
				try {
					return Object.entries(JSON.parse(c.reasons) as Record<string, number>).map(([reason, n]) => ({ reason, n }));
				} catch {
					return [];
				}
			})();
			return {
				code: caseCode(c.id),
				place: k ? `${placeLabel(k.city, k.place).emoji} ${placeLabel(k.city, k.place).name}` : 'Place no longer recorded',
				kind: c.kind,
				author: c.authorHandle,
				reporters: c.reporters,
				reasons,
				urgent: !!c.urgent,
				openedAt: c.openedAt,
				ageHours: Math.floor(Math.max(0, now - c.openedAt) / 3_600_000),
				preview: c.kind === 'text' && c.body ? c.body.slice(0, 120) : null
			};
		});
	} catch {
		return null;
	}
}

export const load: PageServerLoad = ({ locals, url }) => {
	guard(locals);
	const now = Date.now();
	const tab: Tab = url.searchParams.get('tab') === 'words' ? 'words' : 'reports';
	const sort = url.searchParams.get('sort') === 'newest' ? ('newest' as const) : ('top' as const);
	const words = listWords();
	const queue = tab === 'reports' ? reportQueue(now, sort) : null;
	return {
		now,
		tab,
		sort,
		queue: queue ? queue.cases : [],
		more: queue?.more ?? 0,
		openCount: queue ? queue.total : openCaseCount(),
		place: tab === 'reports' ? placeCases() : null,
		recent: recentActions(now, 40),
		words: tab === 'words' ? words : [],
		wordCount: words.length,
		wordsMax: WORDS_MAX
	};
};

const text = (f: FormData, k: string, max = 300) => String(f.get(k) ?? '').trim().slice(0, max);

/** one decision on a case: the form carries the case key, the newest report seen, and the buttons' own confirm */
function decide(action: CaseAction) {
	return async ({ request, locals }: { request: Request; locals: App.Locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const r = resolveCase(user.id, text(f, 'key', 20), Number(text(f, 'upTo', 14)), action, { alsoHide: f.get('alsoHide') === 'yes', confirm: f.get('confirm') === 'yes' }, Date.now());
		return 'error' in r ? fail(400, { error: r.error }) : { ok: r.ok };
	};
}

export const actions: Actions = {
	hide: decide('hide'),
	mute24: decide('mute24'),
	mute7: decide('mute7'),
	ban: decide('ban'),
	dismiss: decide('dismiss'),
	undo: async ({ request, locals }) => {
		const user = guard(locals);
		const r = undoAction(user.id, text(await request.formData(), 'action', 14), Date.now());
		return 'error' in r ? fail(400, { error: r.error }) : { ok: r.ok };
	},
	addWord: async ({ request, locals }) => {
		const user = guard(locals);
		if (!allow(`modwords:${user.id}`, 1, 20)) return fail(429, { error: 'Slow down: a word a second.' });
		const r = addWord(user.id, text(await request.formData(), 'word', 80), Date.now());
		return 'error' in r ? fail(400, { error: r.error }) : { ok: r.ok };
	},
	removeWord: async ({ request, locals }) => {
		const user = guard(locals);
		const r = removeWord(user.id, text(await request.formData(), 'id', 12), Date.now());
		return 'error' in r ? fail(400, { error: r.error }) : { ok: r.ok };
	},
	test: async ({ request, locals }) => {
		guard(locals);
		const line = String((await request.formData()).get('line') ?? '').slice(0, 1000);
		return { tested: { line, ...testLine(line) } };
	}
};
