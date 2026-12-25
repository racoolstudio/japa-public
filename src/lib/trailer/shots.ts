/**
 * The trailer shot list: a player's POV from a Lagos dawn to three abroad lives.
 * Each location is staged so it reads on its own: a sign, the people the caption talks about,
 * and a camera that frames them for the orientation. Captions are on screen (no voice track);
 * (the voice-over script is not in this repository).
 */
import { camPath, curb, faceCam, flag, flashPolice, okada, orbitCam, pin, plane, policeCar, raiseArm, roadPath, sign, stall, strideAvatar, walker, waveFlag, type Cam, type CityCtx, type Shot, type Three } from './runtime.ts';
import type { Look } from '#lib/game/avatar.ts';
import type * as THREE_NS from 'three';

export const HERO: Partial<Look> = { body: 'm', skin: 3, face: 'round', eyes: 'round', brows: 'bold', mouth: 'smile', hair: 'fade', hairColor: '#15100c', beard: 'stubble', top: 'tee', topColor: '#22b573', fabric: 'plain', bottom: 'jeans', bottomColor: '#1d4ed8', shoes: 'sneakers' };
const OFFICER: Partial<Look> = { body: 'm', skin: 4, hair: 'lowcut', beard: 'moustache', mouth: 'neutral', brows: 'bold', top: 'polo', topColor: '#111827', bottom: 'trousers', bottomColor: '#111827', shoes: 'boots', hat: 'cap' };
const PROPHET: Partial<Look> = { body: 'm', skin: 3, hair: 'bald', beard: 'full', mouth: 'grin', top: 'senator', topColor: '#f8fafc', fabric: 'plain', bottom: 'trousers', bottomColor: '#f8fafc', shoes: 'loafers', jewelry: 'beads' };
const AGENT: Partial<Look> = { body: 'm', skin: 4, hair: 'waves', beard: 'goatee', mouth: 'smirk', top: 'blazer', topColor: '#1d2433', bottom: 'trousers', bottomColor: '#111827', shoes: 'loafers', glasses: 'shades', jewelry: 'chain' };
const MAMA: Partial<Look> = { body: 'f', skin: 4, hair: 'gele', mouth: 'grin', top: 'buba', fabric: 'ankara', topColor: '#f59e0b', bottom: 'iro', bottomColor: '#f59e0b', shoes: 'slides' };
const BOUNCER: Partial<Look> = { body: 'm', skin: 5, hair: 'bald', beard: 'full', mouth: 'neutral', top: 'tee', topColor: '#111827', bottom: 'trousers', bottomColor: '#111827', shoes: 'boots', glasses: 'shades' };
const PARTY: Partial<Look>[] = [
	{ body: 'f', skin: 3, hair: 'long', top: 'dress', fabric: 'ankara', topColor: '#ec4899', shoes: 'heels', jewelry: 'earrings', mouth: 'grin' },
	{ body: 'm', skin: 4, hair: 'waves', top: 'blazer', topColor: '#7c3aed', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'jordans', glasses: 'shades' },
	{ body: 'f', skin: 5, hair: 'braids', top: 'dress', fabric: 'plain', topColor: '#c9a227', shoes: 'heels' }
];
const CROWD: Partial<Look>[] = [
	{ body: 'f', skin: 3, hair: 'gele', top: 'buba', fabric: 'adire', topColor: '#2f7de1', bottom: 'iro', bottomColor: '#2f7de1' },
	{ body: 'm', skin: 5, hair: 'lowcut', top: 'senator', fabric: 'ankara', topColor: '#14b8a6', bottom: 'trousers', bottomColor: '#1d2433', hat: 'fila' },
	{ body: 'f', skin: 2, hair: 'puff', top: 'tee', topColor: '#ef4444', bottom: 'skirt', bottomColor: '#1d2433' },
	{ body: 'm', skin: 4, hair: 'cornrows', top: 'jersey', bottom: 'joggers', bottomColor: '#1d2433' }
];

/** widescreen frames are wider, so subjects need the camera a little closer */
const near = (ctx: CityCtx, d: number) => (ctx.aspect > 1 ? d * 0.78 : d);

/** the kerb outside a venue, with the directions you need to stage around it */
function spot(ctx: CityCtx, key: string, along = 0) {
	const c = curb(ctx, key, along);
	const tv = { x: c.venue.x - c.x, z: c.venue.z - c.z };
	const l = Math.hypot(tv.x, tv.z) || 1;
	const toV = { x: tv.x / l, z: tv.z / l };
	const al = { x: Math.sin(c.road.heading), z: Math.cos(c.road.heading) };
	return { x: c.x, z: c.z, toV, al, yawToVenue: Math.atan2(toV.x, toV.z), yawToRoad: Math.atan2(-toV.x, -toV.z), venue: c.venue };
}
const at = (s: ReturnType<typeof spot>, alongD: number, venueD: number) => ({ x: s.x + s.al.x * alongD + s.toV.x * venueD, z: s.z + s.al.z * alongD + s.toV.z * venueD });
function actor(THREE: Three, ctx: CityCtx, look: Partial<Look>, p: { x: number; z: number }, yaw: number, name = '', opts: { winter?: boolean; coat?: boolean } = {}) {
	const g = walker(THREE, look, opts);
	g.position.set(p.x, 0, p.z);
	g.rotation.y = yaw;
	if (name) g.name = name;
	ctx.stage.add(g);
	return g;
}
function put<T extends THREE_NS.Object3D>(ctx: CityCtx, obj: T, p: { x: number; z: number }, yaw: number, name = ''): T {
	obj.position.set(p.x, 0, p.z);
	obj.rotation.y = yaw;
	if (name) obj.name = name;
	ctx.stage.add(obj);
	return obj;
}
const face = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
const hero = (ctx: CityCtx) => ctx.stage.getObjectByName('hero');
const pos = (ctx: CityCtx, name = 'hero') => { const g = ctx.stage.getObjectByName(name); return g ? { x: g.position.x, z: g.position.z } : { x: 0, z: 0 }; };
const mid = (a: { x: number; z: number }, b: { x: number; z: number }) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
/** frame a subject with the island's centre behind it, so the background is city, not sea */
const inland = (ctx: CityCtx, subject: { x: number; z: number }, dist: number, pitch: number, ty = 0.9, fov = 40, yawOff = 0): Cam => faceCam(subject, { x: 0, z: 0 }, near(ctx, dist), pitch, ty, fov, yawOff);

export const SHOTS: Shot[] = [
	{
		key: 'hook', dur: 4.2, city: 'lagos', time: 'dawn', sfx: 'none',
		camera: (t, u, ctx) => { const o = pin(ctx, 'ojuelegba'); return camPath([{ at: 0, cam: orbitCam(o.x, o.z, 52, 35, 62, 0, 42) }, { at: 1, cam: orbitCam(o.x, o.z, 18, -10, 30, 0.8, 42), ease: 'inout' }], u); },
		captions: [{ text: 'POV: you wan japa', from: 0.4, to: 2.6, size: 'huge', pos: 'mid', accent: true }, { text: 'Lagos no go let you go easy', from: 2.7, to: 4.2, size: 'big', pos: 'low' }]
	},
	{
		key: 'home', dur: 3.6, city: 'lagos', time: 'dawn', sfx: 'whoosh',
		setup: (ctx, THREE) => { const s = spot(ctx, 'home'); actor(THREE, ctx, HERO, at(s, 0, 0.2), s.yawToRoad, 'hero'); },
		camera: (t, u, ctx) => { const h = pos(ctx), v = pin(ctx, 'home'); return camPath([{ at: 0, cam: faceCam(h, v, near(ctx, 4.0), 14, 0.95, 40, 25) }, { at: 1, cam: faceCam(h, v, near(ctx, 5.6), 22, 0.95, 40, -20), ease: 'inout' }], u); },
		captions: [{ text: '6am. Sapa dey.', from: 0.3, to: 3.4, size: 'big', pos: 'low' }]
	},
	{
		key: 'okada', dur: 5, city: 'lagos', time: 'day', sfx: 'whoosh',
		setup: (ctx, THREE) => { const b = okada(THREE, HERO); b.name = 'bike'; ctx.stage.add(b); },
		update: (t, u, ctx) => { const b = ctx.stage.getObjectByName('bike'); if (!b) return; const rp = roadPath(ctx, pin(ctx, 'ojuelegba')); const p = rp.at(0.12 + u * 0.6); b.position.set(p.x, 0.02, p.z); b.rotation.y = p.heading; b.rotation.z = Math.sin(t * 9) * 0.015; },
		camera: (t, u, ctx) => { const rp = roadPath(ctx, pin(ctx, 'ojuelegba')); const s = 0.12 + u * 0.6; const p = rp.at(s); const back = rp.at(Math.max(0, s - 0.08)); const sd = ctx.aspect > 1 ? 2.2 : 2.6; const side = { x: Math.cos(p.heading) * sd, z: -Math.sin(p.heading) * sd }; return { x: back.x + side.x, y: 2.1 + Math.sin(t * 2) * 0.05, z: back.z + side.z, tx: p.x, ty: 0.8, tz: p.z, fov: 50 }; },
		captions: [{ text: 'Okada by day', from: 0.4, to: 2.4, size: 'big', pos: 'low' }, { text: 'No seatbelt. No brake. Pray.', from: 2.6, to: 5, size: 'big', pos: 'low' }]
	},
	{
		key: 'buka', dur: 3.6, city: 'lagos', time: 'day', sfx: 'whoosh',
		setup: (ctx, THREE) => {
			const s = spot(ctx, 'buka');
			put(ctx, stall(THREE, '#ef4444'), at(s, 0, 1.2), s.yawToRoad, 'stall');
			actor(THREE, ctx, MAMA, at(s, 0, 1.75), s.yawToRoad, 'mama');
			put(ctx, sign(THREE, "MAMA TEE'S AMALA SPOT", { bg: '#b91c1c', sub: 'Amala · ewedu · gbegiri · two meat', w: 2.6, h: 0.8, lift: 1.7 }), at(s, -2.5, 1.7), s.yawToRoad, 'sign');
			actor(THREE, ctx, HERO, at(s, 0, 0.15), s.yawToVenue, 'hero');
		},
		update: (t, u, ctx) => { const m = ctx.stage.getObjectByName('mama'); if (m) raiseArm(m, 'armR', -1.2 - Math.sin(t * 6) * 0.3); },
		camera: (t, u, ctx) => { const h = pos(ctx), st = pos(ctx, 'stall'); const c = mid(h, st); const yaw = (face(st, h) * 180) / Math.PI; const v = ctx.aspect > 1 ? 1 : 1.2; return camPath([{ at: 0, cam: orbitCam(c.x, c.z, near(ctx, 5.4 * v), yaw + 35, 20, 1.1, 40) }, { at: 1, cam: orbitCam(c.x, c.z, near(ctx, 4.4 * v), yaw + 10, 16, 1.1, 40) }], u); },
		captions: [{ text: 'Amala, two meat, one ponmo', from: 0.3, to: 3.4, size: 'big', pos: 'low' }]
	},
	{
		key: 'club', dur: 5.2, city: 'lagos', time: 'night', sfx: 'whoosh',
		setup: (ctx, THREE) => {
			const s = spot(ctx, 'quilox');
			const neon = put(ctx, sign(THREE, 'CLUB EKO', { bg: '#0b0f19', fg: '#ff4fd8', w: 2.4, h: 0.6, sub: 'tonight: owambe till dawn' }), at(s, 0, 1.6), s.yawToRoad, 'neon');
			neon.position.y = 0.3;
			actor(THREE, ctx, BOUNCER, at(s, 1.0, 1.1), s.yawToRoad, 'bouncer');
			PARTY.forEach((l, i) => actor(THREE, ctx, l, at(s, -0.9 - i * 0.7, 0.9), s.yawToVenue + (i % 2 ? 0.3 : -0.2), `q${i}`));
			actor(THREE, ctx, { ...HERO, top: 'blazer', topColor: '#7c2d12', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', glasses: 'shades', jewelry: 'chain' }, at(s, 0.1, 0.2), s.yawToVenue + 0.5, 'hero');
		},
		camera: (t, u, ctx) => { const h = pos(ctx), n = pos(ctx, 'neon'); const c = mid(h, n); const yaw = (face(n, h) * 180) / Math.PI; return camPath([{ at: 0, cam: orbitCam(c.x, c.z, near(ctx, 6.8), yaw + 40, 18, 1.2, 40) }, { at: 1, cam: orbitCam(c.x, c.z, near(ctx, 5.0), yaw + 5, 12, 1.1, 40), ease: 'linear' }], u); },
		update: (t, u, ctx) => { for (const k of ['q0', 'q1', 'q2']) { const g = ctx.stage.getObjectByName(k); if (g) { g.position.y = Math.abs(Math.sin(t * 6 + k.charCodeAt(1))) * 0.05; strideAvatar(g, t * 6, 0.25); } } for (const l of ctx.lights.children) (l as unknown as { intensity: number }).intensity = 8 + Math.sin(t * 8 + l.position.x) * 5; },
		captions: [{ text: 'Velvet Tide. 1am.', from: 0.3, to: 2.0, size: 'big', pos: 'low' }, { text: '"Shey you go carry me go house?"', from: 2.1, to: 5.2, size: 'big', pos: 'low', accent: true }]
	},
	{
		key: 'morning', dur: 3.2, city: 'lagos', time: 'dawn', sfx: 'none',
		setup: (ctx, THREE) => { const s = spot(ctx, 'home'); actor(THREE, ctx, { ...HERO, top: 'singlet', bottom: 'shorts', bottomColor: '#6b7280', shoes: 'slides', mouth: 'neutral', eyes: 'sleepy' }, at(s, 0, 0.2), s.yawToRoad, 'hero'); },
		camera: (t, u, ctx) => { const h = pos(ctx), v = pin(ctx, 'home'); return faceCam(h, v, near(ctx, 3.8) + u * 0.6, 12, 1.0, 42, 10 + u * 12); },
		overlays: [{ kind: 'toast', from: 0.5, to: 3.2, data: { kind: 'bad', text: 'Olosho tax: phone, cash, vibes. She no even look back.' } }]
	},
	{
		key: 'police', dur: 4.6, city: 'lagos', time: 'golden', sfx: 'siren',
		setup: (ctx, THREE) => {
			const s = spot(ctx, 'ojuelegba', 3);
			put(ctx, policeCar(THREE), at(s, -1.6, -1.3), Math.atan2(s.al.x, s.al.z) + 0.2, 'cop');
			const officer = actor(THREE, ctx, OFFICER, at(s, 0.1, -0.3), 0, 'officer');
			const h = actor(THREE, ctx, HERO, at(s, 1.1, 0.25), 0, 'hero');
			officer.rotation.y = face(officer.position, h.position);
			h.rotation.y = face(h.position, officer.position);
			raiseArm(officer, 'armR', -2.4);
		},
		update: (t, u, ctx) => { const c = ctx.stage.getObjectByName('cop'); if (c) flashPolice(c, t); const h = hero(ctx); if (h) raiseArm(h, 'armL', u > 0.45 ? -1.3 : 0); },
		camera: (t, u, ctx) => {
			// look across the officer and the hero in profile, with the car behind them
			const h = pos(ctx), o = pos(ctx, 'officer'), c = pos(ctx, 'cop');
			const ctr = { x: (h.x + o.x) / 2 * 0.8 + c.x * 0.2, z: (h.z + o.z) / 2 * 0.8 + c.z * 0.2 };
			let n = { x: h.z - o.z, z: -(h.x - o.x) };
			if (n.x * (ctr.x - c.x) + n.z * (ctr.z - c.z) < 0) n = { x: -n.x, z: -n.z };
			const yaw = (Math.atan2(n.x, n.z) * 180) / Math.PI;
			return camPath([{ at: 0, cam: orbitCam(ctr.x, ctr.z, near(ctx, 6.6), yaw - 28, 16, 0.9, 40) }, { at: 1, cam: orbitCam(ctr.x, ctr.z, near(ctx, 5.4), yaw - 6, 12, 0.9, 40) }], u);
		},
		captions: [{ text: '"Wetin you carry? Open phone."', from: 0.3, to: 2.2, size: 'big', pos: 'low', accent: true }],
		overlays: [{ kind: 'event', from: 2.0, to: 4.6, data: { title: 'Lagos wahala', text: 'Police stop at Ojota. "Open your phone." Your phone has a group called Japa Plans.', a: 'Pay ₦5,000 "for the boys"', b: 'Argue your rights' } }]
	},
	{
		key: 'prophet', dur: 4.4, city: 'lagos', time: 'day', sfx: 'whoosh',
		setup: (ctx, THREE) => {
			const s = spot(ctx, 'church');
			const pulpit = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.35, 0.8), new THREE.MeshLambertMaterial({ color: 0x7c3aed }));
			pulpit.position.y = 0.175;
			const pg = new THREE.Group();
			pg.add(pulpit);
			put(ctx, pg, at(s, 0, 1.3), s.yawToRoad, 'pulpit');
			const pr = actor(THREE, ctx, PROPHET, at(s, 0, 1.3), s.yawToRoad, 'prophet');
			pr.position.y = 0.35;
			put(ctx, sign(THREE, 'MOUNTAIN OF VISA FIRE', { bg: '#7c3aed', sub: 'MINISTRIES · visa Sunday: sow your seed', w: 2.8, h: 0.8 }), at(s, 0, 2.3), s.yawToRoad, 'sign');
			CROWD.slice(0, 3).forEach((l, i) => actor(THREE, ctx, l, at(s, -1.3 + i * 1.3, 0.35 - (i === 1 ? 0.5 : 0)), s.yawToVenue, `c${i}`));
			actor(THREE, ctx, HERO, at(s, 0.6, -0.3), s.yawToVenue, 'hero');
		},
		update: (t, u, ctx) => { const pr = ctx.stage.getObjectByName('prophet'); if (pr) { raiseArm(pr, 'armL', -2.6 + Math.sin(t * 5) * 0.25); raiseArm(pr, 'armR', -2.6 - Math.sin(t * 5) * 0.25); } },
		camera: (t, u, ctx) => { const h = pos(ctx), p = pos(ctx, 'prophet'); const c = mid(h, p); const yaw = (face(p, h) * 180) / Math.PI; return camPath([{ at: 0, cam: orbitCam(c.x, c.z, near(ctx, 7.5), yaw + 25, 20, 1.3, 40) }, { at: 1, cam: orbitCam(c.x, c.z, near(ctx, 5.4), yaw + 8, 14, 1.3, 40) }], u); },
		captions: [{ text: 'Prophet: "I see you in London."', from: 0.4, to: 2.3, size: 'big', pos: 'low' }, { text: '"Sow ₦50,000 seed first."', from: 2.4, to: 4.4, size: 'big', pos: 'low', accent: true }]
	},
	{
		key: 'agent', dur: 3.8, city: 'lagos', time: 'day', sfx: 'whoosh',
		setup: (ctx, THREE) => {
			const s = spot(ctx, 'computerVillage');
			put(ctx, sign(THREE, 'COMPUTER VILLAGE', { bg: '#1d4ed8', w: 2.6, h: 0.55 }), at(s, -2.0, 1.4), s.yawToRoad, 'cv');
			put(ctx, sign(THREE, 'EMEKA TRAVELS & TOURS', { bg: '#f59e0b', fg: '#1d2433', sub: 'Visa in 2 weeks · No IELTS · 100% sure', w: 2.4, h: 0.8 }), at(s, 0.6, 1.5), s.yawToRoad, 'booth');
			const desk = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.6, 0.5), new THREE.MeshLambertMaterial({ color: 0xffffff }));
			desk.position.y = 0.3;
			const dg = new THREE.Group();
			dg.add(desk);
			put(ctx, dg, at(s, 0.6, 0.85), s.yawToRoad, 'desk');
			actor(THREE, ctx, AGENT, at(s, 0.6, 1.2), s.yawToRoad, 'agent');
			actor(THREE, ctx, HERO, at(s, 0.6, 0.1), s.yawToVenue, 'hero');
		},
		update: (t, u, ctx) => { const a = ctx.stage.getObjectByName('agent'); if (a) raiseArm(a, 'armR', -1.4 + Math.sin(t * 4) * 0.2); },
		camera: (t, u, ctx) => { const h = pos(ctx), a = pos(ctx, 'agent'); const c = mid(h, a); const yaw = (face(a, h) * 180) / Math.PI; return camPath([{ at: 0, cam: orbitCam(c.x, c.z, near(ctx, 6.4), yaw + 40, 18, 1.1, 40) }, { at: 1, cam: orbitCam(c.x, c.z, near(ctx, 5.0), yaw + 15, 14, 1.1, 40) }], u); },
		captions: [{ text: 'Agent Emeka: visa in 2 weeks', from: 0.3, to: 1.9, size: 'big', pos: 'low' }],
		overlays: [{ kind: 'phone', from: 1.9, to: 3.8, data: { from: 'Agent Emeka 🕴️', text: 'The number you have dialled is switched off.', meta: '₦800,000 sent · 2 weeks ago · page now sells wigs' } }]
	},
	{
		key: 'balogun', dur: 5.2, city: 'lagos', time: 'day', sfx: 'whoosh',
		setup: (ctx, THREE) => {
			const s = spot(ctx, 'balogun');
			put(ctx, sign(THREE, 'BALOGUN MARKET', { bg: '#15803d', w: 2.6, h: 0.6, lift: 2.1 }), at(s, 0, 2.4), s.yawToRoad, 'sign');
			put(ctx, stall(THREE, '#2563eb'), at(s, -1.4, 1.2), s.yawToRoad, 'st1');
			put(ctx, stall(THREE, '#f59e0b'), at(s, 1.4, 1.2), s.yawToRoad, 'st2');
			actor(THREE, ctx, CROWD[0], at(s, -1.4, 1.8), s.yawToRoad, 'trader');
			actor(THREE, ctx, CROWD[1], at(s, 0.9, 0.4), s.yawToVenue + 0.8, 'victim');
			actor(THREE, ctx, HERO, at(s, 0.3, 0.3), s.yawToVenue - 0.6, 'hero');
			const car = put(ctx, policeCar(THREE), { x: 0, z: 0 }, 0, 'cop');
			car.userData.stop = { x: s.x - s.toV.x * 0.9 - s.al.x * 1.6, z: s.z - s.toV.z * 0.9 - s.al.z * 1.6 };
			car.userData.from = { x: s.x - s.toV.x * 0.9 - s.al.x * 12, z: s.z - s.toV.z * 0.9 - s.al.z * 12 };
			car.userData.yaw = Math.atan2(s.al.x, s.al.z);
			car.visible = false;
		},
		update: (t, u, ctx) => {
			const car = ctx.stage.getObjectByName('cop');
			if (car) {
				const k = Math.min(1, Math.max(0, (u - 0.42) / 0.3));
				const e = 1 - Math.pow(1 - k, 3);
				const a = car.userData.from as { x: number; z: number }, b = car.userData.stop as { x: number; z: number };
				car.position.set(a.x + (b.x - a.x) * e, 0, a.z + (b.z - a.z) * e);
				car.rotation.y = car.userData.yaw as number;
				car.visible = u > 0.42;
				flashPolice(car, t);
			}
			const h = hero(ctx);
			if (h) {
				const s0 = (h.userData.start ??= { x: h.position.x, z: h.position.z, yaw: h.rotation.y }) as { x: number; z: number; yaw: number };
				if (u > 0.62) {
					const run = (u - 0.62) * 9;
					h.rotation.y = s0.yaw + Math.PI;
					h.position.set(s0.x - Math.sin(s0.yaw) * run * 0.6, 0, s0.z - Math.cos(s0.yaw) * run * 0.6);
					strideAvatar(h, t * 16, 0.8);
				} else {
					h.rotation.y = s0.yaw;
					h.position.set(s0.x, 0, s0.z);
					strideAvatar(h, 0, 0);
				}
			}
			const v = ctx.stage.getObjectByName('victim');
			if (v) raiseArm(v, 'armR', u > 0.3 ? -2.5 : 0);
		},
		camera: (t, u, ctx) => { const st = pos(ctx, 'st1'), st2 = pos(ctx, 'st2'); const c = mid(st, st2); const s = spot(ctx, 'balogun'); const tgt = { x: c.x - s.toV.x * 1.2, z: c.z - s.toV.z * 1.2 }; const yaw = (Math.atan2(-s.toV.x, -s.toV.z) * 180) / Math.PI; return camPath([{ at: 0, cam: orbitCam(tgt.x, tgt.z, near(ctx, 6.5), yaw + 30, 18, 1.0, 40) }, { at: 1, cam: orbitCam(tgt.x, tgt.z, near(ctx, 8.5), yaw - 15, 26, 0.8, 42) }], u); },
		captions: [{ text: 'Quick hands. Nobody see.', from: 0.3, to: 2.3, size: 'big', pos: 'low' }, { text: 'Quicker police.', from: 2.6, to: 5.2, size: 'huge', pos: 'top', accent: true }]
	},
	{
		key: 'phone', dur: 3.6, city: 'lagos', time: 'dusk', sfx: 'whoosh',
		setup: (ctx, THREE) => { const s = spot(ctx, 'home'); const h = actor(THREE, ctx, HERO, at(s, 0, 0.2), s.yawToRoad, 'hero'); raiseArm(h, 'armR', -1.5); },
		camera: (t, u, ctx) => { const h = pos(ctx), v = pin(ctx, 'home'); return faceCam(h, v, near(ctx, 3.2) + u * 0.4, 18, 1.0, 40, 160 + u * 10); },
		captions: [{ text: 'Your phone na your life', from: 0.15, to: 1.5, size: 'big', pos: 'top' }],
		overlays: [{ kind: 'apps', from: 1.2, to: 3.6 }]
	},
	{
		key: 'embassy', dur: 5.4, city: 'lagos', time: 'day', sfx: 'whoosh',
		setup: (ctx, THREE) => {
			const s = spot(ctx, 'yabaHub');
			put(ctx, sign(THREE, 'EMBASSY · VISA SECTION', { bg: '#1e3a8a', sub: 'Thursday 9am · decisions today', w: 2.8, h: 0.8 }), at(s, 0, 1.6), s.yawToRoad, 'sign');
			put(ctx, flag(THREE, ['#1d4ed8', '#ffffff', '#c9a227']), at(s, 1.8, 1.4), s.yawToRoad, 'flag');
			CROWD.forEach((l, i) => actor(THREE, ctx, l, at(s, -0.9 - i * 0.65, 0.5), s.yawToVenue, `queue${i}`));
			actor(THREE, ctx, { ...HERO, top: 'shirtTie', topColor: '#f3efe4', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', mouth: 'grin' }, at(s, 0.1, 0.5), s.yawToVenue + 0.4, 'hero');
		},
		update: (t, u, ctx) => { const f = ctx.stage.getObjectByName('flag'); if (f) waveFlag(f, t); const h = hero(ctx); if (h) { const up = u > 0.6; raiseArm(h, 'armL', up ? -2.8 : 0); raiseArm(h, 'armR', up ? -2.8 : 0); h.position.y = up ? Math.abs(Math.sin(t * 9)) * 0.12 : 0; } },
		camera: (t, u, ctx) => { const h = pos(ctx), sg = pos(ctx, 'sign'); const c = mid(h, sg); const yaw = (face(sg, h) * 180) / Math.PI; return camPath([{ at: 0, cam: orbitCam(c.x, c.z, near(ctx, 6.4), yaw + 30, 16, 1.1, 40) }, { at: 0.6, cam: orbitCam(c.x, c.z, near(ctx, 5.2), yaw + 10, 12, 1.1, 38) }, { at: 1, cam: orbitCam(c.x, c.z, near(ctx, 5.0), yaw + 6, 12, 1.1, 38), ease: 'linear' }], u); },
		captions: [{ text: 'Thursday. 9am. Embassy.', from: 0.3, to: 2.8, size: 'big', pos: 'low' }],
		overlays: [{ kind: 'stamp', from: 3.0, to: 5.4, data: { text: 'GRANTED' } }]
	},
	{
		key: 'takeoff', dur: 5, city: 'lagos', time: 'golden', sfx: 'jet',
		setup: (ctx, THREE) => { const p = plane(THREE); p.name = 'plane'; ctx.stage.add(p); },
		update: (t, u, ctx) => { const a = pin(ctx, 'airport'); const p = ctx.stage.getObjectByName('plane'); if (!p) return; const d = u * 60; const lift = u < 0.25 ? 0 : Math.pow((u - 0.25) / 0.75, 1.4) * 26; p.position.set(a.x - 12 + d, 4.4 + lift, a.z - 4); p.rotation.set(-Math.min(0.42, lift * 0.035), Math.PI / 2, 0); },
		camera: (t, u, ctx) => { const p = ctx.stage.getObjectByName('plane'); const px = p?.position.x ?? 0, py = p?.position.y ?? 1, pz = p?.position.z ?? 0; const k = ctx.aspect > 1 ? 1 : 1.35; return { x: px + (9 - u * 20) * k, y: py + (3.5 + u * 3) * k, z: pz + (11 + u * 2) * k, tx: px + 1, ty: py + 1.2 * k, tz: pz, fov: 48 }; },
		captions: [{ text: 'One day don reach', from: 0.3, to: 1.6, size: 'big', pos: 'top' }, { text: 'You don japa!', from: 1.8, to: 5, size: 'huge', pos: 'top', accent: true }]
	},
	{
		key: 'london', dur: 5.4, city: 'london', time: 'dusk', weather: 'rain', sfx: 'rain', ground: '#7d9d6e',
		setup: (ctx, THREE) => { const s = spot(ctx, 'home'); actor(THREE, ctx, HERO, at(s, 0, 0.2), s.yawToRoad, 'hero', { winter: true, coat: true }); },
		camera: (t, u, ctx) => { const h = pos(ctx), v = pin(ctx, 'home'); return camPath([{ at: 0, cam: orbitCam(v.x, v.z, 30, -40, 42, 0.8, 42) }, { at: 1, cam: faceCam(h, v, near(ctx, 4.6), 12, 1.0, 42, 20), ease: 'inout' }], u); },
		update: (t, u, ctx) => { const g = hero(ctx); if (g) g.position.y = Math.sin(t * 24) * 0.006; },
		captions: [{ text: 'London. Cold. Rent heavy.', from: 0.4, to: 2.6, size: 'big', pos: 'low' }, { text: 'Black tax don land', from: 2.8, to: 5.4, size: 'big', pos: 'low', accent: true }],
		overlays: [{ kind: 'phone', from: 2.6, to: 5.4, data: { from: 'Mummy ❤️', text: 'Aunty Bisi is in hospital. Just ₦150,000, they will discharge her.', meta: 'Messages · now' } }]
	},
	{
		key: 'toronto', dur: 4.2, city: 'toronto', time: 'day', weather: 'snow', sfx: 'whoosh', ground: '#e8eef4',
		setup: (ctx, THREE) => { const s = spot(ctx, 'brampton'); actor(THREE, ctx, { ...HERO, body: 'f', beard: 'none', hair: 'braids', hairColor: '#2b1a10', top: 'puffer', topColor: '#8b5cf6', bottom: 'jeans', shoes: 'boots', hat: 'beanie', jewelry: 'earrings' }, at(s, 0, 0.2), s.yawToRoad, 'hero', { winter: true, coat: true }); },
		camera: (t, u, ctx) => { const h = pos(ctx); return camPath([{ at: 0, cam: inland(ctx, h, 14, 34, 1.0, 42, 30) }, { at: 1, cam: inland(ctx, h, 5.2, 12, 1.0, 42, 10) }], u); },
		captions: [{ text: 'Your padi Ada: Toronto', from: 0.4, to: 2.2, size: 'big', pos: 'low' }, { text: 'Minus twenty. Snow entry.', from: 2.3, to: 4.2, size: 'big', pos: 'low' }]
	},
	{
		key: 'houston', dur: 4.2, city: 'houston', time: 'golden', sfx: 'whoosh',
		setup: (ctx, THREE) => { const s = spot(ctx, 'medcenter'); actor(THREE, ctx, { ...HERO, hair: 'afro', beard: 'full', top: 'jersey', bottom: 'joggers', bottomColor: '#1d2433', shoes: 'jordans' }, at(s, 3.6, 0), s.yawToRoad, 'hero'); },
		camera: (t, u, ctx) => { const h = pos(ctx), v = pin(ctx, 'medcenter'); return camPath([{ at: 0, cam: faceCam(h, v, near(ctx, 13), 30, 1.0, 42, 45) }, { at: 1, cam: faceCam(h, v, near(ctx, 5.0), 13, 1.0, 42, -12) }], u); },
		captions: [{ text: 'Emeka: Houston', from: 0.4, to: 2.0, size: 'big', pos: 'low' }, { text: 'No winter. No trains. Bills bigger.', from: 2.1, to: 4.2, size: 'big', pos: 'low' }]
	},
	{
		key: 'legend', dur: 4.8, city: 'lagos', time: 'day', sfx: 'whoosh',
		setup: (ctx, THREE) => {
			const s = spot(ctx, 'stadium');
			put(ctx, sign(THREE, 'GOVERNMENT HOUSE', { bg: '#15803d', sub: 'Ballot closes Saturday midnight', w: 2.6, h: 0.75 }), at(s, 0, 1.6), s.yawToRoad, 'sign');
			put(ctx, flag(THREE, ['#008751', '#ffffff', '#008751']), at(s, 1.7, 1.4), s.yawToRoad, 'flag');
			actor(THREE, ctx, { ...HERO, top: 'agbada', fabric: 'asooke', topColor: '#7c2d12', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', hat: 'fila' }, at(s, 0, 0.4), s.yawToRoad, 'hero');
		},
		update: (t, u, ctx) => { const f = ctx.stage.getObjectByName('flag'); if (f) waveFlag(f, t); },
		camera: (t, u, ctx) => { const h = pos(ctx), sg = pos(ctx, 'sign'); const yaw = (face(sg, h) * 180) / Math.PI; return camPath([{ at: 0, cam: orbitCam(h.x, h.z, near(ctx, 5.5), yaw + 15, 12, 1.2, 40) }, { at: 1, cam: orbitCam(h.x, h.z, near(ctx, 26), yaw + 60, 50, 0.6, 42), ease: 'inout' }], u); },
		captions: [{ text: 'Report fake paper', from: 0.3, to: 1.7, size: 'big', pos: 'low' }, { text: 'Vote governor from abroad', from: 1.8, to: 3.2, size: 'big', pos: 'low' }, { text: 'Climb the rich list', from: 3.3, to: 4.8, size: 'big', pos: 'low' }]
	},
	{
		key: 'end', dur: 6, city: 'lagos', time: 'golden', sfx: 'none',
		camera: (t, u, ctx) => { const o = pin(ctx, 'stadium'); return orbitCam(o.x, o.z, 40 - u * 6, 20 + u * 25, 42, 0, 42); },
		overlays: [{ kind: 'end', from: 0.2, to: 6 }]
	}
];
