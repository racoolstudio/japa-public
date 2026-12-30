<script lang="ts">
	/**
	 * The player's figure on a turntable (signup, /play/me, the shop try-on, profiles).
	 *
	 * It shows the rigged Blender character (character.ts), idling, and cheering when `celebrate`
	 * goes up (a saved look). The procedural avatar (buildAvatar) is the automatic fallback: on a
	 * low-end device or a 2G / data-saving line (kitPolicy), when the kit fails, or while it is still
	 * on its way (then the character takes over when it lands). Editing the face or hair (`hold`)
	 * turns the figure to the front and frames the head and shoulders (docs/SIM-SPEC.md §4.7): from the
	 * shoulder line to the top of the hair or hat, the eyes about 42 % from the top. A button on the stage
	 * switches between "Face" and "Full body" (the choice is kept for the session). Dev builds expose
	 * `window.__avatarStage.frame()`: the figure's projected boxes in canvas pixels.
	 */
	import { onMount } from 'svelte';
	import { dev } from '$app/env';
	import { buildAvatar, lookKey, type Look } from '#lib/game/avatar.ts';
	import type { Character } from '#lib/game/character.ts';
	import type * as THREE_NS from 'three';

	let {
		look,
		winter = false,
		coat = false,
		size = 260,
		spin = true,
		label = 'Drag to spin',
		/** keep the face toward the player (face and hair editing) */
		hold = false,
		/** goes up by one to play a cheer (a look was saved) */
		celebrate = 0,
		/** the Face / Full body button on the stage */
		toggle = true
	}: { look: Partial<Look>; winter?: boolean; coat?: boolean; size?: number; spin?: boolean; label?: string; hold?: boolean; celebrate?: number; toggle?: boolean } = $props();
	type View = 'face' | 'full';
	/** the framing the player last chose, per context (editing the face or hair, or anything else), this session */
	const viewKey = (h: boolean) => `japa:stageView:${h ? 'edit' : 'look'}`;
	const storedView = (h: boolean): View | null => {
		try { const v = sessionStorage.getItem(viewKey(h)); return v === 'face' || v === 'full' ? v : null; } catch { return null; }
	};
	const defaultView = (h: boolean): View => storedView(h) ?? (h ? 'face' : 'full');
	let view = $state<View>('full');
	const setView = (v: View, remember = true) => {
		view = v;
		if (remember) { try { sessionStorage.setItem(viewKey(hold), v); } catch { /* storage blocked */ } }
		wake();
	};
	let host: HTMLDivElement;
	let rebuild: ((l: Partial<Look>, w: boolean, c: boolean) => void) | null = null;
	let resize: ((s: number) => void) | null = null;
	let faceFront: (() => void) | null = null;
	let cheer: (() => void) | null = null;
	let releaseHold: (() => void) | null = null;
	let wake = () => {};
	let lastKey = '';
	let dragged = $state(false);
	let noGl = $state(false);
	/** 'kit' once the Blender character shows (for tests and the dev pages) */
	let kind = $state<'kit' | 'avatar' | ''>('');

	onMount(() => {
		let cleanup = () => {};
		let dead = false;
		(async () => {
			try { performance.mark('japa:stage:mount'); } catch { /* old browsers */ }
			const THREE = await import('three');
			if (dead) return;
			let renderer: THREE_NS.WebGLRenderer;
			try {
				renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
			} catch {
				noGl = true;
				return;
			}
			renderer.outputColorSpace = THREE.SRGBColorSpace;
			renderer.toneMapping = THREE.ACESFilmicToneMapping;
			renderer.toneMappingExposure = 1.08;
			renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
			renderer.setSize(size, size);
			host.appendChild(renderer.domElement);
			const scene = new THREE.Scene();
			const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
			// full figure, and the head and shoulders for face and hair editing (framed per figure: frameFace, frameFull)
			const FULL = { pos: new THREE.Vector3(0, 0.8, 2.75), at: new THREE.Vector3(0, 0.63, 0) };
			const camPos = FULL.pos.clone(), camAt = FULL.at.clone();
			camera.position.copy(camPos);
			camera.lookAt(camAt);
			scene.add(new THREE.HemisphereLight(0xeaf4ff, 0xc9b99a, 1.0));
			const key = new THREE.DirectionalLight(0xfff4e6, 1.7);
			key.position.set(2.5, 4, 3.5);
			scene.add(key);
			const fill = new THREE.DirectionalLight(0xbfdcff, 0.85);
			fill.position.set(-3, 2.2, 2);
			scene.add(fill);
			// a cool rim from behind: the character's shape (dark skin, dark clothes) against the backdrop
			const back = new THREE.DirectionalLight(0xdbe8ff, 0.55);
			back.position.set(-2, 2.5, -3);
			scene.add(back);
			const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.06, 32), new THREE.MeshLambertMaterial({ color: 0xdfe6ef }));
			disc.position.y = -0.03;
			scene.add(disc);
			// a soft painted shadow instead of a shadow map: cheaper, and it never flickers
			const blobC = document.createElement('canvas');
			blobC.width = blobC.height = 64;
			const bg = blobC.getContext('2d')!;
			const grd = bg.createRadialGradient(32, 32, 2, 32, 32, 30);
			grd.addColorStop(0, 'rgba(20,30,50,0.35)');
			grd.addColorStop(1, 'rgba(20,30,50,0)');
			bg.fillStyle = grd;
			bg.fillRect(0, 0, 64, 64);
			const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blobC), transparent: true, depthWrite: false }));
			blob.rotation.x = -Math.PI / 2;
			blob.position.y = 0.002;
			scene.add(blob);
			const disposeTree = (o: THREE_NS.Object3D) => o.traverse((x) => { const m = x as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void } }; m.geometry?.dispose(); m.material?.dispose(); });
			const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

			// ---------------------------------------------------------- the figure
			const C = await import('#lib/game/character.ts');
			if (dead) { renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); return; }
			C.noteRenderer(renderer);
			const policy = C.kitPolicy();
			let useKit = policy.use;
			/** a framing: where the camera aims (height) and how far back it stands */
			type Frame = { y: number; d: number };
			/** face: head and shoulders; full: the whole figure; band: the shoulder line and the top of the
			 * head wear (world y) and the figure's height, for the dev hook */
			type Fig = { root: THREE_NS.Object3D; ch: Character | null; face: Frame; full: Frame; band: { bottom: number; top: number; h: number }; dispose(): void };
			const HALF = Math.tan(THREE.MathUtils.degToRad(15)); // the camera's vertical half view (30 degree fov)
			/**
			 * head and shoulders (§4.7): from the shoulder line less 0.06 of the figure's height to the top of the
			 * hair or hat plus 0.05; the height and the shoulders' width (x 1.15) fitted to the canvas with 1.15
			 * padding, aimed at the middle: the eyes come out about 43 % from the top. (Aimed 0.03 of the height above
			 * the middle as §4.7 has it, they sat at 50 % and the shoulder line went 1 cm past the bottom edge)
			 */
			const frameFace = (shoulderY: number, shoulderW: number, headTop: number, h: number): { frame: Frame; band: Fig['band'] } => {
				const bottom = shoulderY - 0.06 * h, top = headTop + 0.05 * h;
				const need = Math.max(top - bottom, (shoulderW * 1.15) / camera.aspect) * 1.15;
				return { frame: { y: (top + bottom) / 2, d: need / 2 / HALF }, band: { bottom, top, h } };
			};
			/** the whole figure: the feet 6 % of the canvas above its bottom edge, the top of the head wear a little under its top */
			const frameFull = (top: number): Frame => {
				// feet (y = 0) at NDC -0.88, the top at NDC +0.88: the view is top / 0.88 high, its middle top / 2
				const vh = Math.max(top, 0.9) / 0.88;
				return { y: vh * 0.44, d: vh / 2 / HALF };
			};
			const avatarFig = (l: Partial<Look>, w: boolean, c: boolean): Fig => {
				const root = buildAvatar(THREE, l, { winter: w, coat: c, castShadow: false });
				root.updateMatrixWorld(true);
				// the procedural avatar's own proportions (avatar.ts: shoulders at 0.69, the head's centre at 0.94)
				const box = new THREE.Box3().setFromObject(root);
				const k = root.scale.y || 1;
				const ff = frameFace(0.69 * k, 0.5 * k, box.max.y, Math.max(box.max.y, 1.1 * k));
				return { root, ch: null, face: ff.frame, full: frameFull(box.max.y), band: ff.band, dispose: () => disposeTree(root) };
			};
			const kitFrames = (ch: Character) => {
				ch.root.updateMatrixWorld(true);
				const box = new THREE.Box3().setFromObject(ch.root);
				const h = box.max.y - Math.min(0, box.min.y);
				const ul = ch.root.getObjectByName('UpperArm_L'), ur = ch.root.getObjectByName('UpperArm_R');
				const head = ch.head ? new THREE.Box3().setFromObject(ch.head) : null;
				const pl = ul ? ul.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0.13 * h, 0.77 * h, 0);
				const pr = ur ? ur.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(-0.13 * h, 0.77 * h, 0);
				// (the joints are inside the shoulders: add the upper arms' thickness either side)
				const w = pl.distanceTo(pr) + 0.07 * h;
				// (under a hijab or a khimar the head kit is only the face: the covering, skinned to the body, is the top)
				let wrapped = false;
				ch.root.traverse((o) => { if (o.name.startsWith('wrap_')) wrapped = true; });
				const top = head && !head.isEmpty() && !wrapped ? Math.max(head.max.y, box.max.y * 0.9) : box.max.y;
				const ff = frameFace((pl.y + pr.y) / 2, w, top, h);
				return { face: ff.frame, full: frameFull(Math.max(box.max.y, top)), band: ff.band };
			};
			const kitFig = async (l: Partial<Look>, w: boolean, c: boolean, ms: number): Promise<Fig> => {
				const ch = await C.buildCharacterWithin(THREE, l, { winter: w, coat: c, castShadow: false, style: 'soft' }, ms);
				return { root: ch.root, ch, ...kitFrames(ch), dispose: () => ch.dispose() };
			};
			let fig: Fig | undefined;
			let seq = 0;
			// rest a little off-centre: a three-quarter view reads better than dead-on
			const REST = 0.35, TURN = Math.PI * 2;
			const front = (r: number) => REST + Math.round((r - REST) / TURN) * TURN;
			// the intro: one full turn that ends facing the player (skipped when the player asked for less motion)
			const intro = spin && !reduced;
			let rotY = intro ? REST - TURN : REST, vel = 0, dragging = false, lastX = 0, idleAt = 0;
			let target: number | null = intro ? REST : null;
			let hop = 0;
			let kitReady = false;
			let showSeq = 0;
			/** puts a new figure on the stage; the old one goes after the new one has drawn (shaders reused) */
			const show = async (next: Fig, compile: boolean) => {
				const token = ++showSeq;
				if (next.ch) kitReady = true;
				if (compile && next.ch) {
					// compile the new materials off the main thread where the browser can (no first-frame hitch)
					try { await renderer.compileAsync(next.root, camera, scene); } catch { /* compiled on first draw instead */ }
				}
				// a newer figure went up meanwhile
				if (dead || token !== showSeq) { next.dispose(); return; }
				next.root.rotation.y = rotY;
				const old = fig;
				if (old) scene.remove(old.root);
				fig = next;
				kind = next.ch ? 'kit' : 'avatar';
				// how long the first figure (and the character) took to show, for perf checks
				try { performance.mark(next.ch ? 'japa:stage:kit' : 'japa:stage:avatar'); } catch { /* old browsers */ }
				scene.add(next.root);
				renderer.render(scene, camera);
				old?.dispose();
				wake();
			};
			const lookNow = { l: look, w: winter, c: coat };
			lastKey = lookKey(look as Look, winter, coat);
			if (useKit) {
				// with the kit most likely cached, wait a moment for the character rather than flash the old
				// avatar; otherwise show the old one at once and let the character take over when it lands
				const first = seq;
				const wait = policy.cached ? 1500 : 450;
				const quick = await kitFig(look, winter, coat, wait).catch(() => null);
				if (dead) { quick?.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); return; }
				if (quick) await show(quick, true);
				else {
					await show(avatarFig(lookNow.l, lookNow.w, lookNow.c), false);
					// the character, when it lands (a long wait on a slow line; a failure keeps the avatar)
					C.buildCharacterWithin(THREE, lookNow.l, { winter: lookNow.w, coat: lookNow.c, castShadow: false, style: 'soft' }, 45_000)
						.then(async (ch) => {
							kitReady = true;
							if (dead) { ch.dispose(); return; }
							// the look changed while it was on its way: dress the current one (the kit is here now)
							if (seq !== first) { ch.dispose(); lastKey = ''; rebuild?.(lookNow.l, lookNow.w, lookNow.c); return; }
							await show({ root: ch.root, ch, ...kitFrames(ch), dispose: () => ch.dispose() }, true);
						})
						.catch(() => { useKit = false; });
				}
			} else await show(avatarFig(look, winter, coat), false);
			if (dead) { fig!.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); return; }

			rebuild = (l, w, c) => {
				const k = lookKey(l as Look, w, c);
				if (k === lastKey) return;
				lastKey = k;
				lookNow.l = l; lookNow.w = w; lookNow.c = c;
				const mine = ++seq;
				if (useKit && kitReady) {
					// the kit is here: a character builds in a few milliseconds
					kitFig(l, w, c, 4000).then(
						(f) => { if (dead || mine !== seq) f.dispose(); else void show(f, true); },
						() => { if (!dead && mine === seq) { useKit = false; void show(avatarFig(l, w, c), false); } }
					);
				} else void show(avatarFig(l, w, c), false);
			};
			resize = (s) => { renderer.setSize(s, s); wake(); };
			faceFront = () => { if (!dragging) { vel = 0; target = front(rotY); wake(); } };
			releaseHold = () => { wake(); };
			cheer = () => {
				if (reduced) return;
				if (fig!.ch) fig!.ch.playOnce('cheer');
				else hop = 0.7;
				wake();
			};
			const el = renderer.domElement;
			el.style.touchAction = 'none';
			el.style.cursor = 'grab';
			el.addEventListener('pointerdown', (e) => { dragging = true; dragged = true; target = null; vel = 0; lastX = e.clientX; el.setPointerCapture(e.pointerId); wake(); });
			el.addEventListener('pointermove', (e) => { if (!dragging) return; vel = (e.clientX - lastX) * 0.012; rotY += vel; lastX = e.clientX; wake(); });
			const up = () => { if (!dragging) return; dragging = false; idleAt = performance.now(); wake(); };
			el.addEventListener('pointerup', up);
			el.addEventListener('pointercancel', up);
			const wantPos = new THREE.Vector3(), wantAt = new THREE.Vector3();
			// render on demand: only while something moves (a character always does), never off screen
			let raf = 0, t = 0, last = 0, awakeUntil = 0, visible = true;
			const loop = (now: number) => {
				raf = 0;
				if (!visible || document.hidden) return;
				if (now - last < 30) { raf = requestAnimationFrame(loop); return; } // ~30 fps
				const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
				last = now;
				t += dt;
				if (!dragging) {
					if (Math.abs(vel) > 0.002) { rotY += vel; vel *= 0.9; }
					else {
						vel = 0;
						// left turned away: after a moment, turn back to face the player
						if (target === null && Math.abs(rotY - front(rotY)) > 0.002 && now - idleAt > 2500) target = front(rotY);
						if (target !== null) {
							const d = target - rotY;
							rotY += Math.sign(d) * Math.min(Math.abs(d) * 4 * dt, 2.6 * dt);
							if (Math.abs(target - rotY) < 0.002) { rotY = target; target = null; }
						}
					}
				}
				const f = fig!.root;
				f.rotation.y = rotY;
				// the camera eases between the full figure and the head and shoulders (the Face / Full body button;
				// the face and hair tabs start on the face)
				const fr = view === 'face' ? fig!.face : fig!.full;
				wantPos.set(0, fr.y + fr.d * 0.06, fr.d);
				wantAt.set(0, fr.y, 0);
				const k = reduced ? 1 : 1 - Math.exp(-dt * 7);
				camPos.lerp(wantPos, k);
				camAt.lerp(wantAt, k);
				const moving = camPos.distanceToSquared(wantPos) > 1e-6 || camAt.distanceToSquared(wantAt) > 1e-6;
				camera.position.copy(camPos);
				camera.lookAt(camAt);
				const ch = fig!.ch;
				if (ch) {
					if (!reduced) ch.update(dt);
				} else {
					// the procedural avatar: a shiver and puffs of breath when cold, a hop for a cheer
					const cold = !!f.userData.cold;
					f.position.y = cold ? Math.sin(t * 28) * 0.006 : 0;
					f.position.x = cold ? Math.sin(t * 31) * 0.005 : 0;
					if (hop > 0) { hop = Math.max(0, hop - dt); f.position.y += Math.abs(Math.sin((0.7 - hop) * Math.PI * 2 / 0.7)) * 0.12; }
					if (cold) {
						for (const p of f.children) {
							if (p.name !== 'breath') continue;
							const s = p as THREE_NS.Sprite, b = s.userData.base as THREE_NS.Vector3, ph = ((t * 0.7 + (s.userData.phase as number)) % 1);
							s.position.set(b.x + ph * 0.08, b.y + ph * 0.02, b.z + ph * 0.05);
							s.scale.setScalar((s.userData.size as number) * (0.6 + ph * 0.9));
							s.material.opacity = (s.userData.alpha as number) * Math.sin(ph * Math.PI);
						}
					}
				}
				renderer.render(scene, camera);
				const live = (!!ch && !reduced) || !!f.userData.cold || hop > 0;
				if (dragging || vel !== 0 || target !== null || Math.abs(rotY - front(rotY)) > 0.002 || now < awakeUntil || moving || live) raf = requestAnimationFrame(loop);
			};
			wake = () => { awakeUntil = performance.now() + 300; if (!raf) raf = requestAnimationFrame(loop); };
			if (dev) {
				/** the figure's projected boxes in canvas (CSS) pixels: all of it, the head wear, and everything above
				 * the face view's bottom line (the head and the shoulders); `inside` says the last fits the canvas */
				const hook = {
					frame: () => {
						const f = fig!;
						f.root.updateMatrixWorld(true);
						camera.updateMatrixWorld();
						const W = renderer.domElement.clientWidth || size, Hc = renderer.domElement.clientHeight || size;
						const v = new THREE.Vector3();
						const mk = () => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
						const all = mk(), headB = mk(), upper = mk();
						const add = (b: ReturnType<typeof mk>, x: number, y: number) => { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); };
						const inHead = (o: THREE_NS.Object3D) => { for (let p: THREE_NS.Object3D | null = o; p; p = p.parent) if (p === f.ch?.head) return true; return false; };
						f.root.traverse((o) => {
							const m = o as THREE_NS.Mesh;
							if (!m.isMesh || !m.visible) return;
							const g = m.geometry, pos = g.getAttribute('position');
							if (!pos) return;
							const idx = g.index;
							const seen = new Uint8Array(pos.count);
							const n = idx ? idx.count : pos.count;
							const hd = inHead(m) || (!f.ch && /hair|hat|cap|gele|crown|beanie/i.test(m.name));
							for (let i = 0; i < n; i++) {
								const vi = idx ? idx.getX(i) : i;
								if (seen[vi]) continue;
								seen[vi] = 1;
								m.getVertexPosition(vi, v);
								v.applyMatrix4(m.matrixWorld);
								const wy = v.y;
								v.project(camera);
								const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * Hc;
								add(all, x, y);
								if (hd) add(headB, x, y);
								if (wy >= f.band.bottom) add(upper, x, y);
							}
						});
						// the shoulders: each shoulder joint and the top and the outside of its cap (the upper arm's thickness)
						const sh = mk();
						const capR = 0.045 * f.band.h;
						for (const side of ['L', 'R'] as const) {
							const b = f.ch ? f.root.getObjectByName(`UpperArm_${side}`) : null;
							const j = b ? b.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3((side === 'L' ? 1 : -1) * 0.2 * f.band.h, f.band.bottom + 0.06 * f.band.h, 0);
							const out = new THREE.Vector3((side === 'L' ? 1 : -1), 0, 0).applyQuaternion(f.root.quaternion);
							for (const p of [j.clone(), j.clone().addScaledVector(out, capR), j.clone().add(new THREE.Vector3(0, capR, 0))]) {
								p.project(camera);
								add(sh, ((p.x + 1) / 2) * W, ((1 - p.y) / 2) * Hc);
							}
						}
						const r = (b: ReturnType<typeof mk>) => ({ x0: Math.round(b.x0 * 10) / 10, y0: Math.round(b.y0 * 10) / 10, x1: Math.round(b.x1 * 10) / 10, y1: Math.round(b.y1 * 10) / 10 });
						const within = (b: ReturnType<typeof mk>) => b.x0 === Infinity || (b.x0 >= 0 && b.y0 >= 0 && b.x1 <= W && b.y1 <= Hc);
						const inside = within(headB) && within(sh);
						return { view, kind, canvas: { w: W, h: Hc }, all: r(all), head: r(headB), shoulders: r(sh), upper: r(upper), inside, settled: camPos.distanceToSquared(wantPos) < 1e-6 };
					},
					view: () => view,
					setView: (v: View) => setView(v, false)
				};
				(window as unknown as { __avatarStage?: typeof hook }).__avatarStage = hook;
			}
			const io = new IntersectionObserver((es) => { visible = es.some((x) => x.isIntersecting); if (visible) wake(); });
			io.observe(el);
			const onVis = () => { if (!document.hidden) { last = 0; wake(); } };
			document.addEventListener('visibilitychange', onVis);
			// the look may have changed while the first figure was on its way
			rebuild(look, winter, coat);
			wake();
			cleanup = () => {
				if (dev) delete (window as unknown as { __avatarStage?: unknown }).__avatarStage;
				if (raf) cancelAnimationFrame(raf);
				io.disconnect();
				document.removeEventListener('visibilitychange', onVis);
				// the figure (its own materials; the kit's geometry stays cached), then the stage
				fig!.dispose();
				disposeTree(scene);
				blob.material.map?.dispose();
				renderer.dispose();
				// hand the context back now: leaked contexts push older ones (the map, the portraits) out
				renderer.forceContextLoss();
				el.remove();
			};
		})();
		return () => { dead = true; rebuild = resize = faceFront = cheer = releaseHold = null; cleanup(); };
	});
	$effect(() => {
		const l = look, w = winter, c = coat;
		rebuild?.(l, w, c);
	});
	let lastSize = 0;
	$effect(() => {
		const s = size;
		if (lastSize && s !== lastSize) resize?.(s);
		lastSize = s;
	});
	$effect(() => {
		// the face and hair tabs open on the head and shoulders (or the player's choice for them this session)
		view = defaultView(hold);
		if (hold) faceFront?.();
		else releaseHold?.();
	});
	let lastCheer: number | null = null;
	$effect(() => {
		const n = celebrate;
		if (lastCheer !== null && n > lastCheer) cheer?.();
		lastCheer = n;
	});
</script>

<div class="stagebox" style="width: {size}px">
	<div class="stage" style="width: {size}px; height: {size}px" data-figure={kind}>
		<div bind:this={host}></div>
		{#if noGl}<span class="nogl" aria-hidden="true">🧍🏾</span>{/if}
		{#if toggle && !noGl}
			<button type="button" class="view" onclick={() => setView(view === 'face' ? 'full' : 'face')} aria-label={view === 'face' ? 'Show the full body' : 'Show the face'} title={view === 'face' ? 'Full body' : 'Face'} data-view={view}>
				<span aria-hidden="true">{view === 'face' ? '🧍🏾' : '🙂'}</span>{#if size >= 230}<span class="vl">{view === 'face' ? 'Full body' : 'Face'}</span>{/if}
			</button>
		{/if}
	</div>
	{#if label}<span class="tiny muted hint" class:gone={dragged}>{label}</span>{/if}
</div>

<style>
	.stagebox { margin: 0 auto; }
	.stage { position: relative; border-radius: 20px; background: radial-gradient(circle at 50% 30%, #f6f9fd, #dfe8f3); overflow: hidden; }
	.hint { display: block; height: 1.2em; margin-top: 2px; text-align: center; pointer-events: none; transition: opacity 0.4s ease; }
	.hint.gone { opacity: 0; }
	.nogl { position: absolute; inset: 0; display: grid; place-items: center; font-size: 64px; }
	/* the Face / Full body switch: a 44 px target in the stage's top-left corner (bottom right, it covered the feet and
	   their shadow in the full body view; the figure stands in the middle and its head never reaches a top corner) */
	.view { position: absolute; left: 4px; top: 4px; min-width: 44px; min-height: 44px; padding: 0 8px; display: inline-flex; align-items: center; justify-content: center; gap: 4px; border: 0; border-radius: 22px; background: rgba(255, 255, 255, 0.82); box-shadow: 0 1px 3px rgba(16, 24, 40, 0.18); font: inherit; font-size: 12px; font-weight: 600; color: #1f2937; cursor: pointer; touch-action: manipulation; }
	.view:focus-visible { outline: 2px solid var(--accent, #22b573); outline-offset: 1px; }
	/* (on a small stage only the icon; the button's aria-label says what it does) */
</style>
