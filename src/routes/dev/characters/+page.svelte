<script lang="ts">
	import { controlsDisposer } from '#lib/scene/controls.ts';
	import { onMount } from 'svelte';
	import type * as THREE_NS from 'three';
	import type { Look } from '#lib/game/avatar.ts';
	import type { Character, ClipName } from '#lib/game/character.ts';
	import { CLIPS as CLIP_SPECS, KIT_POSE_DEFAULTS, NEW_CLIPS } from '#lib/sim/contract.ts';

	type Entry = { name: string; look: Partial<Look>; winter?: boolean; coat?: boolean };
	const LOOKS: Entry[] = [
		{ name: 'Default man', look: { skin: 3, hair: 'lowcut', top: 'tee', topColor: '#22b573', bottom: 'jeans', shoes: 'sneakers' } },
		{ name: 'Agbada, aso-oke, fila', look: { skin: 5, top: 'agbada', fabric: 'asooke', topColor: '#7c2d12', hat: 'fila', bottom: 'trousers', bottomColor: '#f3efe4', shoes: 'loafers', beard: 'full', jewelry: 'beads', face: 'square' } },
		{ name: 'Gele, buba and iro', look: { body: 'f', skin: 6, hair: 'gele', top: 'buba', fabric: 'ankara', topColor: '#14b8a6', bottom: 'iro', bottomColor: '#14b8a6', shoes: 'slides', jewelry: 'earrings', mouth: 'grin', eyes: 'almond', brows: 'arched' } },
		{ name: 'Puffer and beanie', look: { skin: 2, hair: 'cornrows', top: 'puffer', topColor: '#334155', bottom: 'joggers', bottomColor: '#1d2433', shoes: 'boots', hat: 'beanie', mouth: 'neutral' } },
		{ name: 'Jersey, Jordans, afro', look: { skin: 4, hair: 'afro', top: 'jersey', bottom: 'joggers', bottomColor: '#1d2433', shoes: 'jordans', mouth: 'grin' } },
		{ name: 'Graduation gown', look: { body: 'f', skin: 5, hair: 'puff', top: 'gown', topColor: '#1d2433', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'heels', glasses: 'round', face: 'oval' } },
		{ name: 'Ankara dress, long weave', look: { body: 'f', skin: 3, hair: 'long', hairColor: '#2b1a10', top: 'dress', fabric: 'ankara', topColor: '#f59e0b', shoes: 'heels', jewelry: 'earrings', brows: 'arched', face: 'oval' } },
		{ name: 'Senator, adire, waves', look: { skin: 6, hair: 'waves', beard: 'goatee', top: 'senator', fabric: 'adire', topColor: '#2f7de1', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers' } },
		{ name: 'Hoodie, cap, locs', look: { skin: 1, hair: 'locs', top: 'hoodie', topColor: '#6b7280', bottom: 'joggers', bottomColor: '#1d2433', shoes: 'sneakers', hat: 'cap', mouth: 'smirk', eyes: 'almond' } },
		{ name: 'Box braids, polo, skirt', look: { body: 'f', skin: 4, hair: 'braids', top: 'polo', topColor: '#ec4899', bottom: 'skirt', bottomColor: '#1d2433', shoes: 'sneakers' } },
		{ name: 'Blazer, shades, chain', look: { skin: 5, hair: 'fade', beard: 'stubble', top: 'blazer', topColor: '#7c2d12', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', glasses: 'shades', jewelry: 'chain', brows: 'bold' } },
		{ name: 'Curls, singlet, shorts', look: { body: 'f', skin: 0, hair: 'curls', hairColor: '#4a2b17', top: 'singlet', topColor: '#f3efe4', bottom: 'shorts', bottomColor: '#2f7de1', shoes: 'slides', mouth: 'grin' } },
		{ name: 'Odogwu: crown, Rolex', look: { skin: 4, hair: 'waves', beard: 'full', top: 'designer', topColor: '#111827', bottom: 'trousers', bottomColor: '#111827', shoes: 'jordans', hat: 'crown', glasses: 'shades', jewelry: 'rolex' } },
		{ name: 'Durag, shirt and tie', look: { skin: 3, hair: 'durag', top: 'shirtTie', topColor: '#f3efe4', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'loafers', glasses: 'square', mouth: 'neutral' } },
		{ name: 'Winter, no coat', look: { body: 'f', skin: 2, hair: 'ponytail', top: 'tee', topColor: '#8b5cf6', bottom: 'jeans', shoes: 'sneakers' }, winter: true, coat: false },
		{ name: 'Bun, bucket hat', look: { body: 'f', skin: 5, hair: 'bun', hat: 'bucket', top: 'tee', fabric: 'stripes', topColor: '#ef4444', bottom: 'jeans', bottomColor: '#1d2433', shoes: 'sneakers', mouth: 'smirk' } },
		// curls under a hat (their own version per hat) and jeans tucked into boots
		{ name: 'Curls, beanie, boots', look: { skin: 4, hair: 'curls', hairColor: '#4a2b17', hat: 'beanie', top: 'hoodie', topColor: '#0f766e', bottom: 'jeans', shoes: 'boots', mouth: 'grin' } },
		// the women's jersey (its back number on the A-line top, seated too)
		{ name: "Women's jersey", look: { body: 'f', skin: 0, hair: 'braids', top: 'jersey', bottom: 'joggers', bottomColor: '#1d2433', shoes: 'jordans' } },
		// KIT_REV 10: the head coverings (an afro and braids under them, a print, glasses tucked under the edge, a coat over one)
		{ name: 'Hijab, buba and iro', look: { body: 'f', skin: 5, hair: 'afro', hat: 'hijab', hijabColor: '#6d1f2e', top: 'buba', fabric: 'ankara', topColor: '#0f766e', bottom: 'iro', bottomColor: '#0f766e', shoes: 'slides', mouth: 'smile', eyes: 'almond' } },
		{ name: 'Khimar, kaftan', look: { body: 'f', skin: 3, hair: 'braids', hat: 'khimar', hijabColor: '#15151a', top: 'senator', topColor: '#f3efe4', bottom: 'trousers', bottomColor: '#1d2433', shoes: 'slides', glasses: 'round' } },
		{ name: 'Ankara hijab, shirt', look: { body: 'f', skin: 1, hair: 'long', hat: 'hijab', hijabColor: '#b7862c', hijabFabric: 'ankara', top: 'shirtTie', topColor: '#f3efe4', bottom: 'skirt', bottomColor: '#1d2433', shoes: 'loafers' } },
		{ name: 'Hijab under a coat', look: { body: 'f', skin: 4, hair: 'bun', hat: 'hijab', hijabColor: '#c98b98', top: 'tee', topColor: '#1d2433', bottom: 'jeans', shoes: 'sneakers' }, winter: true, coat: true }
	];
	// every clip (docs/SIM-SPEC.md §4.1): the eight old ones and the sim's ten, each with the furniture it needs
	const CLIPS = Object.keys(CLIP_SPECS) as ClipName[];
	const NEW = new Set<string>(NEW_CLIPS);
	/**
	 * the old-kit switch: the KIT_REV 5 kit, or with ?oldrev=6 builder E's kit 6, ?oldrev=7 builder E2's kit 7,
	 * ?oldrev=next a candidate kit not yet installed, ?oldrev=bitmoji the separate Bitmoji body
	 * (served in development from .qa: kits/[rev]/[file])
	 */
	const OLD_REV = typeof location === 'undefined' ? '5' : (new URLSearchParams(location.search).get('oldrev') ?? '5');
	const OLD_KIT = OLD_REV === '5' ? '/dev/characters/kit5/' : `/dev/characters/kits/${OLD_REV}/`;
	const KIT_PATH = '/models/characters/';

	let host: HTMLDivElement;
	let clip = $state<ClipName>('idle');
	let compare = $state(false);
	let spin = $state(false);
	let toon = $state(false);
	let oldKit = $state(false);
	let ready = $state(false);
	let error = $state('');
	let info = $state('');
	let api: { play(c: ClipName): void; setCompare(v: boolean): void; setSpin(v: boolean): void; rebuild(toon: boolean): Promise<void> } | null = null;
	/** the kit's pose data for a body (manifest v2: poses[sex], else the top level, else the contract's defaults) */
	type Poses = { seat: { y: number; depth: number }; lie: { y: number; head: number; feet: number }; ride: { y: number; hands: [number, number] }; grip: { L: [number, number, number]; R: [number, number, number] } };
	const posesOf = (man: unknown, sex: 'm' | 'f'): Poses => {
		const m = man as Partial<Poses> & { poses?: Record<string, Poses> };
		const p = m.poses?.[sex];
		return {
			seat: p?.seat ?? m.seat ?? KIT_POSE_DEFAULTS.seat,
			lie: p?.lie ?? m.lie ?? KIT_POSE_DEFAULTS.lie,
			ride: p?.ride ?? m.ride ?? KIT_POSE_DEFAULTS.ride,
			grip: p?.grip ?? m.grip ?? KIT_POSE_DEFAULTS.grip
		};
	};

	onMount(() => {
		let dead = false;
		let cleanup = () => {};
		(async () => {
			const THREE = await import('three');
			// the old-kit switch: figures built against a second THREE handle (character.ts caches a kit per THREE)
			// whose kit requests go to the old kit's files while the switch is on
			const THREE_OLD = { ...THREE } as typeof THREE;
			const realFetch = window.fetch.bind(window);
			window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
				if (oldKit) {
					const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
					const u = new URL(href, location.href);
					if (u.origin === location.origin && u.pathname.startsWith(KIT_PATH)) return realFetch(OLD_KIT + u.pathname.slice(KIT_PATH.length) + u.search, init);
				}
				return realFetch(input, init);
			};
			const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
			const { loadCharacterKit, buildCharacter, characterCoverage, KIT_REV } = await import('#lib/game/character.ts');
			const { buildAvatar } = await import('#lib/game/avatar.ts');
			if (dead) return;
			const renderer = new THREE.WebGLRenderer({ antialias: true });
			renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
			renderer.setClearColor(0xe9edf3);
			host.appendChild(renderer.domElement);
			const scene = new THREE.Scene();
			scene.fog = new THREE.Fog(0xe9edf3, 14, 30);
			const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 80);
			const controls = new OrbitControls(camera, renderer.domElement);
			const disposeControls = controlsDisposer(controls);
			controls.enableDamping = true;
			scene.add(new THREE.HemisphereLight(0xf2f6ff, 0xb8a888, 1.25));
			const sun = new THREE.DirectionalLight(0xffffff, 2.1);
			sun.position.set(3, 6, 5);
			// ?sun=x,y,z moves the key light (QA: the skin ramp's bands lit from the side)
			const sunQ = new URLSearchParams(location.search).get('sun')?.split(',').map(Number);
			if (sunQ?.length === 3 && sunQ.every(Number.isFinite)) sun.position.set(sunQ[0], sunQ[1], sunQ[2]);
			scene.add(sun);
			const rim = new THREE.DirectionalLight(0xdfe8ff, 0.8);
			rim.position.set(-4, 3, -5);
			scene.add(rim);
			const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.MeshLambertMaterial({ color: 0xdde3ea }));
			floor.rotation.x = -Math.PI / 2;
			scene.add(floor);
			// soft painted contact shadows
			const blobC = document.createElement('canvas');
			blobC.width = blobC.height = 64;
			const bg = blobC.getContext('2d')!;
			const grd = bg.createRadialGradient(32, 32, 2, 32, 32, 30);
			grd.addColorStop(0, 'rgba(20,30,50,0.32)');
			grd.addColorStop(1, 'rgba(20,30,50,0)');
			bg.fillStyle = grd;
			bg.fillRect(0, 0, 64, 64);
			const blobTex = new THREE.CanvasTexture(blobC);
			const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });
			const blobGeo = new THREE.PlaneGeometry(0.7, 0.7);
			const wood = new THREE.MeshLambertMaterial({ color: 0x8b6b4a });
			const metal = new THREE.MeshLambertMaterial({ color: 0x30343b });
			const cloth = new THREE.MeshLambertMaterial({ color: 0x9fb7d9 });
			const unitBox = new THREE.BoxGeometry(1, 1, 1);
			const unitBar = new THREE.CylinderGeometry(1, 1, 1, 12);
			/** a box from lo to hi (x, y, z) */
			const box = (lo: [number, number, number], hi: [number, number, number], mat: THREE_NS.Material) => {
				const m = new THREE.Mesh(unitBox, mat);
				m.scale.set(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
				m.position.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
				return m;
			};
			/** a bar along x at (y, z), `len` long */
			const xbar = (y: number, z: number, len: number, r: number) => {
				const m = new THREE.Mesh(unitBar, metal);
				m.scale.set(r, len, r);
				m.rotation.z = Math.PI / 2;
				m.position.set(0, y, z);
				return m;
			};
			/**
			 * the furniture a clip needs, in the figure's own space (the slot's origin, facing +z; kit metres times
			 * the figure's unit): the seat and desk or table (§4.1: desk top at seat.y + 0.27, its edge seat.depth + 0.05
			 * in front), the bed (the root on the mattress), the saddle and handlebars, the pot on a stove
			 */
			const furniture = (c: Character, sex: 'm' | 'f', cl: ClipName): { group: THREE_NS.Group; rootY: number } => {
				const g = new THREE.Group();
				const P = posesOf(kit.manifest, sex);
				const k = c.unit;
				// the shoes' lift: the figure's own root stands on the soles
				const lift = c.root.children[0]?.position.y ?? 0;
				let rootY = 0;
				if (cl === 'sit' || cl === 'sitEat' || cl === 'sitType') {
					const top = (P.seat.y + lift) * k;
					g.add(box([-0.22 * k, 0, -0.2 * k], [0.22 * k, top, P.seat.depth * k], wood));
					if (cl !== 'sit') {
						const dt = (P.seat.y + 0.27 + lift) * k, edge = (P.seat.depth + 0.05) * k;
						g.add(box([-0.45 * k, dt - 0.03 * k, edge], [0.45 * k, dt, edge + 0.6 * k], wood));
						for (const x of [-0.42, 0.42]) g.add(box([(x - 0.02) * k, 0, edge + 0.55 * k], [(x + 0.02) * k, dt - 0.03 * k, edge + 0.59 * k], wood));
					}
				} else if (cl === 'sleep' || cl === 'wake') {
					// the bed: 0.45 high; the root on the mattress top, the head towards -z
					rootY = 0.45 * k;
					g.add(box([-0.45 * k, 0, (P.lie.head - 0.12) * k], [0.45 * k, rootY, (P.lie.feet + 0.1) * k], cloth));
				} else if (cl === 'ride') {
					g.add(box([-0.09 * k, (P.ride.y - 0.12) * k, -0.28 * k], [0.09 * k, P.ride.y * k, 0.25 * k], metal));
					g.add(xbar(P.ride.hands[0] * k, P.ride.hands[1] * k, 0.72 * k, 0.014 * k));
				} else if (cl === 'pray') {
					g.add(box([-0.35 * k, 0, -0.45 * k], [0.35 * k, 0.008 * k, 0.4 * k], cloth));
				} else if (cl === 'salah' || cl === 'salahSit') {
					// a prayer mat from behind the heels to past the forehead in sujud (about 1.1 kit metres ahead)
					g.add(box([-0.36 * k, 0, -0.2 * k], [0.36 * k, 0.004 * k, 1.25 * k], cloth));
				} else if (cl === 'readSeated') {
					// a rug to sit on cross-legged (the book is the kit's own prop, in the hands)
					g.add(box([-0.5 * k, 0, -0.45 * k], [0.5 * k, 0.006 * k, 0.55 * k], cloth));
				} else if (cl === 'cook') {
					const hz = sex === 'm' ? 0.95 : 0.9;
					g.add(box([-0.3 * k, 0, 0.22 * k], [0.3 * k, (hz - 0.06) * k, 0.62 * k], metal));
					const pot = new THREE.Mesh(unitBar, metal);
					pot.scale.set(0.11 * k, 0.12 * k, 0.11 * k);
					pot.position.set(-0.02 * k, (hz + 0.0) * k, 0.31 * k);
					g.add(pot);
				}
				return { group: g, rootY };
			};
			/** the lift's bar between the two palms, moved every frame */
			const liftBars: { c: Character; bar: THREE_NS.Mesh; sex: 'm' | 'f' }[] = [];
			const vL = new THREE.Vector3(), vR = new THREE.Vector3(), vM = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), qb = new THREE.Quaternion();
			const placeBars = () => {
				for (const b of liftBars) {
					const P = posesOf(kit.manifest, b.sex);
					const hl = b.c.bone('Hand_L'), hr = b.c.bone('Hand_R');
					if (!hl || !hr) { b.bar.visible = false; continue; }
					vL.set(...P.grip.L).applyMatrix4(hl.matrixWorld);
					vR.set(...P.grip.R).applyMatrix4(hr.matrixWorld);
					vM.addVectors(vL, vR).multiplyScalar(0.5);
					const len = vL.distanceTo(vR) + 0.5 * b.c.unit;
					b.bar.position.copy(vM);
					qb.setFromUnitVectors(up, vL.sub(vR).normalize());
					b.bar.quaternion.copy(qb);
					b.bar.scale.set(0.013 * b.c.unit, len, 0.013 * b.c.unit);
					b.bar.visible = true;
				}
			};

			const narrow = () => host.clientWidth < 700;
			const cols = () => (narrow() ? 3 : 6);
			const gapX = narrow() ? 0.82 : 0.95, gapZ = narrow() ? 1.25 : 2.3;
			const slots = LOOKS.map((_, i) => {
				const c = cols();
				const rows = Math.ceil(LOOKS.length / c);
				const col = i % c, row = Math.floor(i / c);
				return new THREE.Vector3((col - (c - 1) / 2) * gapX, 0, (row - (rows - 1) / 2) * gapZ * -1);
			});
			const label = (text: string) => {
				const c = document.createElement('canvas');
				c.width = 512; c.height = 64;
				const g = c.getContext('2d')!;
				g.font = '600 30px system-ui, sans-serif';
				g.textAlign = 'center';
				g.fillStyle = 'rgba(29,36,51,0.9)';
				g.fillText(text, 256, 42);
				const t = new THREE.CanvasTexture(c);
				t.colorSpace = THREE.SRGBColorSpace;
				// drawn over everything: on a phone the row in front would otherwise hide the names behind it
				const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, depthTest: false }));
				s.renderOrder = 10;
				s.scale.set(0.9, 0.1125, 1);
				return s;
			};

			const t0 = performance.now();
			let kit = await loadCharacterKit(THREE);
			const describe = () => {
				const cov = characterCoverage(kit.manifest);
				const miss = Object.entries(cov.missing).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v.join(', ')}`);
				const bytes = Object.values(kit.manifest.bytes ?? {}).reduce((a, b) => a + b, 0);
				const ft = (kit.manifest as unknown as { figureTris?: { worst?: Record<string, { tris: number }> } }).figureTris;
				const worst = ft?.worst ? ` · worst figure ${Math.max(...Object.values(ft.worst).map((w) => w.tris))} tris` : '';
				info = `${oldKit ? `old kit (rev ${OLD_REV})` : `kit rev ${KIT_REV}`} v${kit.manifest.version} · ${Object.keys(kit.manifest.clips).length} clips · ${(bytes / 1024 / 1024).toFixed(2)} MB${worst}` + (miss.length ? ` · missing ${miss.join('; ')}` : ' · every Look option covered');
			};
			describe();

			let chars: Character[] = [];
			const extras: THREE_NS.Object3D[] = [];
			const olds: THREE_NS.Object3D[] = [];
			const props: THREE_NS.Object3D[] = [];
			/** puts every figure's furniture for a clip (and the figure on it) */
			const furnish = (cl: ClipName) => {
				for (const p of props) p.removeFromParent();
				props.length = 0;
				liftBars.length = 0;
				chars.forEach((c, i) => {
					const sex = (LOOKS[i].look.body ?? 'm') as 'm' | 'f';
					const slot = slots[i];
					const f = furniture(c, sex, cl);
					f.group.position.copy(slot);
					scene.add(f.group);
					props.push(f.group);
					c.root.position.set(slot.x, f.rootY, slot.z);
					if (cl === 'lift') {
						const bar = new THREE.Mesh(unitBar, metal);
						scene.add(bar);
						props.push(bar);
						liftBars.push({ c, bar, sex });
					}
				});
			};
			/**
			 * ?ramp=120,190,255:0.3 (toon only): the skin and lip ramp swapped for these bands, evenly spaced, each step
			 * eased over that share of the light range (toon.ts softGradientMap's rule), to try a softer skin ramp
			 */
			const rampQ = new URLSearchParams(location.search).get('ramp');
			let rampTex: THREE_NS.DataTexture | null = null;
			if (rampQ) {
				const [b, ww] = rampQ.split(':');
				const bands = b.split(',').map(Number), w = Number(ww ?? 0.15), n = 64;
				const data = new Uint8Array(n);
				for (let i = 0; i < n; i++) {
					const t = (i + 0.5) / n;
					let v = bands[0];
					for (let e = 1; e < bands.length; e++) {
						const u = Math.min(1, Math.max(0, (t - (e / bands.length - w / 2)) / w));
						v += (bands[e] - bands[e - 1]) * u * u * (3 - 2 * u);
					}
					data[i] = Math.round(v);
				}
				rampTex = new THREE.DataTexture(data, n, 1, THREE.RedFormat);
				rampTex.minFilter = rampTex.magFilter = THREE.LinearFilter;
				rampTex.generateMipmaps = false;
				rampTex.needsUpdate = true;
			}
			const applyRamp = (c: Character) => {
				if (!rampTex) return;
				c.root.traverse((ob) => {
					const mats = (ob as THREE_NS.Mesh).material;
					for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
						const role = m.name.split('.')[0].split('~')[0];
						if ((m as THREE_NS.MeshToonMaterial).isMeshToonMaterial && (role === 'skin' || role === 'lip')) {
							(m as THREE_NS.MeshToonMaterial).gradientMap = rampTex;
							m.needsUpdate = true;
						}
					}
				});
			};
			const build = async (useToon: boolean) => {
				for (const c of chars) c.dispose();
				for (const e of [...extras, ...olds, ...props]) e.removeFromParent();
				chars = []; extras.length = 0; olds.length = 0; props.length = 0; liftBars.length = 0;
				const T3 = oldKit ? THREE_OLD : THREE;
				kit = await loadCharacterKit(T3);
				describe();
				// (?barefoot: no shoes, as in a prayer hall; the prayer clips are made barefoot)
				const barefoot = new URLSearchParams(location.search).has('barefoot');
				chars = await Promise.all(LOOKS.map((e) => buildCharacter(T3, e.look, { winter: e.winter, coat: e.coat, style: useToon ? 'toon' : 'soft', castShadow: false, barefoot })));
				chars.forEach((c, i) => {
					if (useToon) applyRamp(c);
					const p = slots[i];
					c.root.position.copy(p);
					scene.add(c.root);
					const b = new THREE.Mesh(blobGeo, blobMat);
					b.rotation.x = -Math.PI / 2;
					b.position.set(p.x, 0.003, p.z);
					scene.add(b);
					extras.push(b);
					// the name floats over the head: at the feet, the row in front covers it (phones look down the rows)
					const l = label(LOOKS[i].name);
					l.position.set(p.x, 1.36, p.z);
					scene.add(l);
					extras.push(l);
					const old = buildAvatar(THREE, LOOKS[i].look, { winter: LOOKS[i].winter, coat: LOOKS[i].coat, castShadow: false });
					old.position.set(p.x + 0.36, 0, p.z - 0.25);
					old.visible = compare;
					scene.add(old);
					olds.push(old);
					if (clip !== 'idle') c.play(clip, 0);
				});
				furnish(clip);
				// (QA: which kit and style the figures on screen were built with, once they are all built)
				(window as unknown as { __built: unknown }).__built = { old: oldKit, toon: useToon, n: chars.length };
			};
			await build(false);
			// ?focus=3 frames one character close up (QA screenshots); ?clip=walk starts a clip
			const qs = new URLSearchParams(location.search);
			const focus = qs.has('focus') ? Number(qs.get('focus')) : -1;
			const startClip = qs.get('clip') as ClipName | null;
			if (qs.has('compare')) {
				compare = true;
				for (const o of olds) o.visible = true;
			}
			if (qs.has('toon')) {
				toon = true;
				await build(true);
			}
			if (qs.has('old')) {
				oldKit = true;
				await build(toon);
			}
			if (startClip && CLIPS.includes(startClip)) {
				clip = startClip;
				for (const c of chars) c.play(startClip, 0);
				furnish(startClip);
			}
			const frame = () => {
				const w = host.clientWidth, h = host.clientHeight;
				renderer.setSize(w, h);
				camera.aspect = w / h;
				camera.updateProjectionMatrix();
				if (focus >= 0 && slots[focus]) {
					const p = slots[focus];
					if (qs.has('solo')) {
						chars.forEach((c, i) => (c.root.visible = i === focus));
						for (const e of extras) e.visible = Math.abs(e.position.x - p.x) < 0.3 && Math.abs(e.position.z - p.z) < 0.6 && e.position.y < 1;
					}
					const face = qs.has('face');
					camera.position.set(p.x + (face ? 0.12 : 0.35), face ? 1.06 : 0.75, p.z + (face ? 0.55 : 2.2));
					controls.target.set(p.x, face ? 1.02 : 0.6, p.z);
					controls.update();
					return;
				}
				const c = cols();
				const rows = Math.ceil(LOOKS.length / c);
				const wide = c * gapX, deep = rows * gapZ;
				camera.fov = narrow() ? 42 : 32;
				camera.updateProjectionMatrix();
				const t = Math.tan((camera.fov * Math.PI) / 360);
				const fit = wide / (2 * t * camera.aspect);
				if (narrow()) {
					// portrait: look down the rows from above so they stack up the screen
					const dist = Math.max(fit * 1.1, deep * 0.75);
					camera.position.set(0, deep * 0.62 + 1.2, dist);
					controls.target.set(0, 0.2, 0);
				} else {
					// look down on the rows (about 25 degrees) so each row's names clear the row in front,
					// and aim at the middle row so the lineup fills the frame instead of the sky
					const dist = Math.max(fit * 1.02, 2.4) + deep * 0.42;
					camera.position.set(0, 1.0 + dist * 0.5, dist);
					controls.target.set(0, 0.55, -deep * 0.05);
				}
				controls.update();
			};
			frame();
			const ro = new ResizeObserver(frame);
			ro.observe(host);
			let last = performance.now();
			let raf = 0;
			const loop = () => {
				raf = requestAnimationFrame(loop);
				const now = performance.now();
				const dt = Math.min((now - last) / 1000, 0.05);
				last = now;
				for (const c of chars) c.update(dt);
				if (spin) for (const c of chars) c.root.rotation.y += dt * 0.6;
				if (liftBars.length) { for (const b of liftBars) b.c.root.updateMatrixWorld(true); placeBars(); }
				controls.update();
				renderer.render(scene, camera);
			};
			loop();
			api = {
				play(cl) {
					for (const c of chars) c.play(cl);
					furnish(cl);
				},
				setCompare(v) { for (const o of olds) o.visible = v; },
				setSpin(v) { if (!v) for (const c of chars) c.root.rotation.y = 0; },
				async rebuild(t) { await build(t); }
			};
			ready = true;
			(window as unknown as { __chars: () => Character[] }).__chars = () => chars;
			// for checks: which clip each figure really plays (a missing one plays its fallback), the kit's revision
			(window as unknown as { __clips: () => unknown }).__clips = () => ({ old: oldKit, version: kit.manifest.version, clips: Object.keys(kit.manifest.clips), playing: chars.map((c, i) => ({ name: LOOKS[i].name, has: CLIPS.filter((n) => c.has(n)).length, wanted: c.wanted })) });
			console.info(`characters: ${LOOKS.length} built in ${Math.round(performance.now() - t0)} ms`);
			cleanup = () => {
				window.fetch = realFetch;
				cancelAnimationFrame(raf);
				ro.disconnect();
				for (const c of chars) c.dispose();
				disposeControls();
				renderer.dispose();
				renderer.domElement.remove();
			};
		})().catch((e) => { error = String(e?.stack ?? e); console.error(e); });
		return () => { dead = true; cleanup(); };
	});
</script>

<svelte:head><title>Characters (dev)</title></svelte:head>

<div class="cpage">
	<div class="cbar">
		<b>Characters</b>
		{#each CLIPS as c (c)}
			<button class:on={clip === c} class:new={NEW.has(c)} onclick={() => { clip = c; api?.play(c); }}>{c}</button>
		{/each}
		<label><input type="checkbox" bind:checked={oldKit} onchange={() => api?.rebuild(toon)} /> {OLD_REV === 'bitmoji' ? 'Bitmoji body' : 'old kit'}</label>
		<label><input type="checkbox" bind:checked={compare} onchange={() => api?.setCompare(compare)} /> old avatars</label>
		<label><input type="checkbox" bind:checked={spin} onchange={() => api?.setSpin(spin)} /> spin</label>
		<label><input type="checkbox" bind:checked={toon} onchange={() => api?.rebuild(toon)} /> toon</label>
		<span class="cinfo">{info}</span>
	</div>
	<div class="cstage" bind:this={host} data-ready={ready}></div>
	{#if error}<pre class="cerr">{error}</pre>{/if}
</div>

<style>
	:global(body) { margin: 0; background: #e9edf3; }
	.cpage { position: fixed; inset: 0; display: flex; flex-direction: column; font: 13px 'Plus Jakarta Sans', system-ui, sans-serif; color: #1d2433; }
	.cbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 10px; background: #fff; box-shadow: 0 1px 0 #d6dde7; z-index: 1; }
	.cbar b { margin-right: 6px; }
	button { border: 1px solid #c9d2de; background: #f6f8fb; border-radius: 999px; padding: 4px 10px; font: inherit; cursor: pointer; }
	button.on { background: #1d2433; color: #fff; border-color: #1d2433; }
	/* the sim's clips (§4.1) */
	button.new:not(.on) { border-color: #0f766e; color: #0f766e; }
	label { display: inline-flex; gap: 4px; align-items: center; margin: 0 0 0 4px; color: inherit; font-size: inherit; }
	label input { width: auto; min-height: 0; margin: 0; }
	.cinfo { color: #6b7280; font-size: 12px; margin-left: auto; }
	.cstage { flex: 1; min-height: 0; position: relative; }
	.cerr { position: absolute; bottom: 0; left: 0; right: 0; max-height: 40%; overflow: auto; background: #fee2e2; color: #7f1d1d; margin: 0; padding: 8px; font-size: 11px; }
</style>
