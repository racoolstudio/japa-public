import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { cancelEvent, clearAnnouncement, controlsView, publishAnnouncement, setGameSwitch, setMaintenanceOff, setMaintenanceOn, addEvent, type SwitchKey } from '#lib/server/gameSwitches.ts';
import { googleCfg } from '#lib/server/google.ts';
import { placeSwitch, voiceSwitch } from '#lib/server/placechat/gates.ts';
import { CONTROLS, fmtMult, lagosInput, lagosStamp } from '#lib/gameControls.ts';

/**
 * /admin/controls: the owner's game controls (announcement, maintenance, sign-ups, Google, shift tasks, timed pay events).
 * Admins only: the 404 of every /admin page for everyone else; the step-up (hooks.server.ts adminRefusal) has already run.
 * Form actions only, under SvelteKit's CSRF check. A risky change (anything that stops players, or moves the economy) needs the
 * confirm box ticked, checked here and not only in the browser. Every change is logged in mod_actions by src/lib/server/gameSwitches.ts
 * (who, what, when, before and after). The settings themselves live in the database and are read by the game through that module.
 */
const guard = (locals: App.Locals) => {
	if (!locals.user?.isAdmin) error(404, 'Not found');
	return locals.user;
};
const text = (f: FormData, k: string, max = 400) => String(f.get(k) ?? '').slice(0, max);
const TICK = 'Tick the box to confirm.';
const ticked = (f: FormData) => f.get('confirm') === 'yes';

export const load: PageServerLoad = ({ locals }) => {
	guard(locals);
	const now = Date.now();
	return {
		...controlsView(now),
		// the settings are there (client id and secret): without them the Google switch has nothing to switch
		googleSet: googleCfg() !== null,
		// read only: their own page, their own logic (/admin/place?tab=switches)
		place: placeSwitch(),
		voice: voiceSwitch(),
		nowStamp: lagosStamp(now),
		nowInput: lagosInput(now),
		limits: { announceMax: CONTROLS.announceMax, maintMessageMax: CONTROLS.maintMessageMax, minMult: CONTROLS.eventMinMult, maxMult: CONTROLS.eventMaxMult, maxHours: CONTROLS.eventMaxHours, nameMax: CONTROLS.eventNameMax }
	};
};

export const actions: Actions = {
	announce: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const r = publishAnnouncement(user.id, { text: text(f, 'text', 800), link: text(f, 'link', 400), tone: text(f, 'tone', 20), start: text(f, 'start', 40), end: text(f, 'end', 40) });
		if (!r.ok) return fail(400, { which: 'announce', error: r.error });
		const a = r.announcement;
		return { which: 'announce', ok: a.startsAt > Date.now() + 1000 ? `Saved. Players will see it from ${lagosStamp(a.startsAt)} Lagos time.` : 'Published. Players see it at the top of the game now (within a few seconds).' };
	},
	announceClear: async ({ locals }) => {
		const user = guard(locals);
		const r = clearAnnouncement(user.id);
		return r.ok ? { which: 'announce', ok: 'Announcement cleared.' } : fail(400, { which: 'announce', error: r.error });
	},
	maintenanceOn: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		if (!ticked(f)) return fail(400, { which: 'maintenance', error: TICK });
		const r = setMaintenanceOn(user.id, { message: text(f, 'message', 800), minutes: text(f, 'minutes', 8), until: text(f, 'until', 40) });
		if (!r.ok) return fail(400, { which: 'maintenance', error: r.error });
		return { which: 'maintenance', ok: r.until === null ? 'Maintenance is ON. Players see the upgrade page until you turn it off. You can still use /admin and /login.' : `Maintenance is ON. It switches itself off at ${lagosStamp(r.until)} Lagos time. You can still use /admin and /login.` };
	},
	maintenanceOff: async ({ locals }) => {
		const user = guard(locals);
		const r = setMaintenanceOff(user.id);
		return r.ok ? { which: 'maintenance', ok: 'Maintenance is OFF. Players are back in.' } : fail(400, { which: 'maintenance', error: r.error });
	},
	/** one switch: key signups | google | shifts, value on | off (turning one off needs the confirm box) */
	flip: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const key = text(f, 'key', 10);
		const value = text(f, 'value', 4);
		if (!['signups', 'google', 'shifts'].includes(key) || !['on', 'off'].includes(value)) return fail(400, { which: key || 'flip', error: 'Pick a switch and on or off.' });
		if (value === 'off' && !ticked(f)) return fail(400, { which: key, error: TICK });
		const r = setGameSwitch(user.id, key as SwitchKey, value === 'on');
		if (!r.ok) return fail(400, { which: key, error: r.error });
		const words = { signups: 'New sign-ups', google: 'Google sign-in', shifts: 'Shift tasks' }[key as SwitchKey];
		return { which: key, ok: r.changed ? `${words}: ${value.toUpperCase()}.` : `${words} was already ${value}.` };
	},
	eventAdd: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		if (!ticked(f)) return fail(400, { which: 'event', error: TICK });
		const r = addEvent(user.id, { name: text(f, 'name', 200), mult: text(f, 'mult', 10), start: text(f, 'start', 40), hours: text(f, 'hours', 10) });
		if (!r.ok) return fail(400, { which: 'event', error: r.error });
		const e = r.event;
		return { which: 'event', ok: `${e.name}: shifts pay ${fmtMult(e.mult)} from ${lagosStamp(e.startsAt)} to ${lagosStamp(e.endsAt)} Lagos time.` };
	},
	eventCancel: async ({ request, locals }) => {
		const user = guard(locals);
		const f = await request.formData();
		const id = Number(text(f, 'id', 20));
		if (!Number.isSafeInteger(id)) return fail(400, { which: 'event', error: 'Which event?' });
		const r = cancelEvent(user.id, id);
		if (!r.ok) return fail(400, { which: 'event', error: r.error });
		return { which: 'event', ok: r.wasLive ? `${r.event.name} is cancelled. New shifts pay normally; shifts already clocked in keep the pay they were promised.` : `${r.event.name} is cancelled before it started.` };
	}
};
