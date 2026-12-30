"""
Rebuilds the Japa character kit from code (deterministic; nothing is downloaded).

Headless:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
    -P tools/blender/build.py -- [--out static/models/characters] [--no-export] [--lineup] [--renders DIR] [--save FILE]

In a running Blender (e.g. through the Blender MCP add-on), the same script builds into a scene
named Japa_Characters and leaves the user's other scenes alone:
  import sys; sys.argv = ['blender', '--', '--lineup']; exec(open('tools/blender/build.py').read())

Output: people-m.glb, people-f.glb (body, armature, garments, body jewellery, animations),
people-head.glb (hair, hats, beards, glasses, earrings, eyes, lids, brows, mouths; rigid, hung
from the head anchor at runtime) and manifest.json (Look keys -> object names, regions, clips).
"""
import os
import sys
import json
import time
import importlib

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'blender')
if HERE not in sys.path:
	sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))

import bpy
import numpy as np
import sdf, body, meshutil, kitmats, face, headkit, people, rig, garments, anims, props, pack, export, hijab, style
for _m in (sdf, body, meshutil, kitmats, face, headkit, people, rig, garments, anims, props, pack, export, hijab, style):
	importlib.reload(_m)
mu = meshutil

SCENE = 'Japa_Characters'


def log(*a):
	print(time.strftime('%H:%M:%S'), *a, flush=True)


def args():
	argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
	o = {'out': os.path.join(ROOT, 'static', 'models', 'characters'), 'export': True, 'lineup': False, 'renders': None, 'save': None, 'only': None, 'stage': None, 'body': 'production'}
	i = 0
	while i < len(argv):
		a = argv[i]
		if a == '--out':
			o['out'] = argv[i + 1]; i += 1
		elif a == '--no-export':
			o['export'] = False
		elif a == '--lineup':
			o['lineup'] = True
		elif a == '--renders':
			o['renders'] = argv[i + 1]; i += 1
		elif a == '--save':
			o['save'] = argv[i + 1]; i += 1
		elif a == '--only':
			o['only'] = argv[i + 1].split(','); i += 1
		elif a == '--stage':
			o['stage'] = argv[i + 1]; i += 1
		elif a == '--body':
			o['body'] = argv[i + 1]; i += 1
		i += 1
	if o['body'] not in ('production', 'bitmoji'):
		raise SystemExit(f"unknown --body {o['body']!r} (production or bitmoji)")
	return o


def prepare_scene():
	"""our own scene; in a live session the window switches to it, the user's scenes stay put"""
	sc = bpy.data.scenes.get(SCENE)
	if bpy.app.background and sc is None and len(bpy.data.scenes) == 1 and bpy.context.scene.name == 'Scene':
		# factory startup: take over the default scene
		sc = bpy.context.scene
		for o in list(sc.objects):
			bpy.data.objects.remove(o, do_unlink=True)
		sc.name = SCENE
	if sc is None:
		sc = bpy.data.scenes.new(SCENE)
	win = getattr(bpy.context, 'window', None)
	if win is not None and win.scene != sc:
		win.scene = sc
	# clear what an earlier build left in it
	def walk(c):
		for ch in list(c.children):
			walk(ch)
			for o in list(ch.objects):
				bpy.data.objects.remove(o, do_unlink=True)
			bpy.data.collections.remove(ch)
	walk(sc.collection)
	for o in list(sc.collection.objects):
		bpy.data.objects.remove(o, do_unlink=True)
	for block in (bpy.data.meshes, bpy.data.armatures, bpy.data.curves):
		for d in list(block):
			if d.users == 0:
				block.remove(d)
	sc.render.fps = anims.FPS
	return sc


def coll(sc, name, parent=None):
	c = bpy.data.collections.new(name)
	(parent or sc.collection).children.link(c)
	return c


def strip_basis_only(ob):
	if ob.type == 'MESH' and ob.data.shape_keys and len(ob.data.shape_keys.key_blocks) == 1:
		ob.shape_key_clear()


# coverage: which body regions each item hides (only where it fully covers them in every pose: the dress
# shows the lower thighs when its hem lifts over a knee, the agbada the forearms when its sleeves fall
# back from raised arms). The jackets hide the upper torso too (the shirt front fills their V; shown, the
# shoulder blade came through the back of the armhole in a dark diamond when the arms swung forward)
HIDES = {
	'tee': ['torso_up', 'torso_low', 'arm_top'], 'gucchi': ['torso_up', 'torso_low', 'arm_top'], 'polo': ['torso_up', 'torso_low', 'arm_top'],
	'jersey': ['torso_low', 'arm_top'], 'singlet': ['torso_low'], 'shirtTie': ['torso_up', 'torso_low', 'arm_top', 'arm_up', 'forearm'],
	'hoodie': ['torso_up', 'torso_low', 'arm_top', 'arm_up', 'forearm'], 'blazer': ['torso_up', 'torso_low', 'arm_top', 'arm_up', 'forearm'],
	'designer': ['torso_up', 'torso_low', 'arm_top', 'arm_up', 'forearm'], 'puffer': ['torso_up', 'torso_low', 'arm_top', 'arm_up', 'forearm', 'pelvis'],
	'buba': ['torso_up', 'torso_low', 'arm_top', 'arm_up'], 'senator': ['torso_up', 'torso_low', 'arm_top', 'arm_up', 'forearm', 'pelvis', 'thigh_up', 'thigh_low'],
	'dress': ['torso_up', 'torso_low', 'arm_top', 'pelvis', 'thigh_up'], 'gown': ['torso_low', 'arm_top', 'arm_up', 'pelvis', 'thigh_up', 'thigh_low'],
	'agbada': ['torso_low', 'arm_top', 'arm_up', 'pelvis', 'thigh_up', 'thigh_low'],
	'jeans': ['pelvis', 'thigh_up', 'thigh_low', 'shin'], 'trousers': ['pelvis', 'thigh_up', 'thigh_low', 'shin'], 'joggers': ['pelvis', 'thigh_up', 'thigh_low', 'shin'],
	'shorts': ['pelvis', 'thigh_up'], 'skirt': ['pelvis', 'thigh_up'], 'iro': ['pelvis', 'thigh_up', 'thigh_low'],
	'sneakers': ['foot'], 'jordans': ['foot'], 'loafers': ['foot'], 'boots': ['foot'], 'slides': [], 'heels': [],
}
# lift[sex][shoe] is measured from each fitted shoe at build time (garments stage); the idle clip
# lowers the hips about 6 mm and bends the knees a little, so the feet would sink by about that
IDLE_SINK = 0.006


STAGES = ['scene', 'face', 'hair', 'hats', 'body_m', 'garments_m', 'body_f', 'garments_f', 'style', 'export', 'lineup']
FIGURE_BUDGET = 9600  # triangles per dressed figure, worst case (docs/SIM-SPEC.md §4.4, §9)


def region_tris(bob):
	"""triangles per skin region (material slot) of a body"""
	n = np.empty(len(bob.data.polygons), dtype=np.int32)
	bob.data.polygons.foreach_get('loop_total', n)
	idx = np.empty(len(bob.data.polygons), dtype=np.int32)
	bob.data.polygons.foreach_get('material_index', idx)
	out = np.zeros(len(people.REGIONS), dtype=np.int64)
	np.add.at(out, idx, n - 2)
	return out.tolist()


def figure_tris(man):
	"""the drawn triangles of a dressed figure (the skin regions that show plus every worn part, as character.ts
	builds it). `worst` is the spec's worst case per body (docs/SIM-SPEC.md §4.4: puffer, curls, full beard, glasses;
	with the heaviest glasses, brows, mouth and lids), the figure the budget is for; `heaviest` is the heaviest
	combination of every top, bottom, shoes, hair, beard, glasses and jewel (shorts under the puffer show the legs,
	beads add 380), for information"""
	tr = man['tris']
	face = man['face']

	def part(sex, table, key):
		nm = man[table].get(key, {}).get(sex)
		return tr.get(sex, {}).get(nm, 0) if nm else 0

	def head(names):
		return sum(tr['head'].get(n, 0) for n in names)

	def count(sex, top, bottom, shoes, hair, beard, glasses, jewel):
		hidden = set()
		for k in (top, '' if top == 'dress' else bottom, shoes):
			hidden.update(man['hides'].get(k, []))
		t = sum(n for r, n in tr.get(f'regions_{sex}', {}).items() if r not in hidden)
		t += part(sex, 'tops', top) + (part(sex, 'bottoms', bottom) if top != 'dress' else 0) + part(sex, 'shoes', shoes)
		t += part(sex, 'jewelry', jewel) if jewel else 0
		eyes = max(tr['head'].get(v, 0) for k, v in face['eyes'].items() if k.endswith('_f') == (sex == 'f'))
		h = [face['eyeballs']] + [max(face['brows'].values(), key=lambda n: tr['head'].get(n, 0)), max(face['mouths'].values(), key=lambda n: tr['head'].get(n, 0))]
		t += eyes + head(h) + head(man['hair'].get(hair, {}).get('full', []))
		t += head(man['beards'].get(beard, [])) if beard != 'none' else 0
		t += head(man['glasses'].get(glasses, [])) if glasses != 'noGlasses' else 0
		return t

	out = {'budget': FIGURE_BUDGET, 'worst': {}, 'named': {}, 'heaviest': {}}
	for sex in ('m', 'f'):
		if f'regions_{sex}' not in tr:
			continue
		tops = [k for k, v in man['tops'].items() if sex in v]
		bots = [k for k, v in man['bottoms'].items() if sex in v]
		shoes = [k for k, v in man['shoes'].items() if sex in v]
		hairs = [k for k in man['hair'] if k != 'bald']
		beards = ['none'] + (list(man['beards']) if sex == 'm' else [])
		glasses = ['noGlasses'] + list(man['glasses'])
		jewels = [None] + [k for k, v in man['jewelry'].items() if isinstance(v, dict) and sex in v]
		best = (0, '')
		# (the parts add up independently: the heaviest of each kind, then the top x bottom x shoes that shows
		# the most skin)
		hb = max(hairs, key=lambda h: head(man['hair'][h].get('full', [])))
		bb = max(beards, key=lambda b: head(man['beards'].get(b, [])) if b != 'none' else 0)
		gb = max(glasses, key=lambda g: head(man['glasses'].get(g, [])) if g != 'noGlasses' else 0)
		jb = max(jewels, key=lambda j: part(sex, 'jewelry', j) if j else 0)
		for tp in tops:
			for bt in bots:
				for sh in shoes:
					n = count(sex, tp, bt, sh, hb, bb, gb, jb)
					if n > best[0]:
						best = (n, f'{tp}+{bt}+{sh}+{hb}+{bb}+{gb}+{jb}')
		out['heaviest'][sex] = {'tris': int(best[0]), 'look': best[1]}
		# (KIT_REV 10) covered: no hair, beard or earrings, the heaviest covering and the glasses made for it
		if man.get('wraps'):
			wt = max(((k, tr.get(sex, {}).get(v.get(sex), 0)) for k, v in man['wraps'].items() if sex in v), key=lambda x: x[1], default=None)
			if wt:
				gw = man.get('glassesWrap', man['glasses'])
				gwb = max(gw, key=lambda g: head(gw.get(g, [])) if g != 'noGlasses' else 0)
				bt, sh = 'joggers' if 'joggers' in bots else bots[0], 'boots' if 'boots' in shoes else shoes[0]
				best_w = (0, '')
				for tp in tops:
					hidden = set()
					for k in (tp, '' if tp == 'dress' else bt, sh):
						hidden.update(man['hides'].get(k, []))
					n = sum(nr for r, nr in tr.get(f'regions_{sex}', {}).items() if r not in hidden)
					n += part(sex, 'tops', tp) + (part(sex, 'bottoms', bt) if tp != 'dress' else 0) + part(sex, 'shoes', sh) + wt[1]
					eyes = max(tr['head'].get(v, 0) for kk, v in face['eyes'].items() if kk.endswith('_f') == (sex == 'f'))
					n += eyes + head([face['eyeballs']] + [max(face['brows'].values(), key=lambda nm: tr['head'].get(nm, 0)), max(face['mouths'].values(), key=lambda nm: tr['head'].get(nm, 0))])
					n += head(gw.get(gwb, []))
					if n > best_w[0]:
						best_w = (n, f'{tp}+{bt}+{sh}+{wt[0]}+{gwb}')
				out.setdefault('wrapped', {})[sex] = {'tris': int(best_w[0]), 'look': best_w[1]}
		if 'puffer' in man['tops'] and sex in man['tops']['puffer']:
			bt, sh, bd = 'joggers' if 'joggers' in bots else bots[0], 'boots' if 'boots' in shoes else shoes[0], 'full' if sex == 'm' else 'none'
			n = int(count(sex, 'puffer', bt, sh, 'curls', bd, gb, None))
			out['named'][sex] = n
			out['worst'][sex] = {'tris': n, 'look': f'puffer+{bt}+{sh}+curls+{bd}+{gb}'}
	return out


def state():
	"""build state that survives between stage calls in a live Blender"""
	ns = bpy.app.driver_namespace
	if 'japa_build' not in ns:
		ns['japa_build'] = {}
	return ns['japa_build']


def run_stage(stage, o):
	st = state()
	t0 = time.time()
	if stage == 'scene':
		sc = prepare_scene()
		root = coll(sc, 'Japa_Kit')
		coll(sc, 'kit_head', root)
		st.clear()
		st['man'] = {'version': 2, 'bodyKind': o.get('body', 'production'), 'units': 'metres; the GLBs are in glTF space (Y up, faces +Z)', 'files': {}, 'height': {}, 'headScale': body.HEAD_SCALE,
			'regions': people.REGIONS, 'hides': HIDES, 'lift': {}, 'clips': {k: round(v[1], 4) for k, v in anims.CLIPS.items()},
			'tops': {}, 'bottoms': {}, 'shoes': {}, 'jewelry': {}, 'uvMetres': garments.UV_M, 'tris': {},
			# KIT_REV 9: the floor correctives' weights over the clips that turn them on (character.ts), and the props
			'poseKeys': anims.pose_key_curves(), 'props': {}}
		kitmats.make_all(preview=False)
		kitmats.skin_region_mats(people.REGIONS)
		log('scene ready')
		return
	man = st['man']
	sc = bpy.data.scenes[SCENE]
	mats = {r: bpy.data.materials[r] for r in kitmats.ROLES}
	c_head = bpy.data.collections['kit_head']
	if stage == 'face':
		man['face'] = headkit.face_parts(c_head, mats)
	elif stage == 'hair':
		man['hair'] = headkit.hair_parts(c_head, mats)
	elif stage == 'hats':
		man['hats'] = headkit.hat_parts(c_head, mats)
		man['beards'] = headkit.beard_parts(c_head, mats)
		man['glasses'] = headkit.glasses_parts(c_head, mats)
		# (KIT_REV 10) the same glasses with their arms ending under a hijab's or a khimar's edge
		man['glassesWrap'] = headkit.glasses_wrap(c_head, man['glasses'])
		# (KIT_REV 12) the lenses follow style A's bigger eyes before the coverings are fitted over the glasses' arms
		style.glasses_follow(list(c_head.objects), log=log)
		man['jewelry']['earrings'] = {'head': headkit.earrings(c_head, mats).name}
		# face-shape morphs on every head part that reaches below the eyes
		for ob in list(c_head.objects):
			if ob.type == 'MESH' and not ob.data.shape_keys:
				people.add_face_keys(ob, None, origin=(0, 0, 0), scale=1.0)
				strip_basis_only(ob)
		for ob in c_head.objects:
			mu.ensure_col(ob)
		man['tris']['head'] = {ob.name: mu.tri_count(ob) for ob in c_head.objects if ob.type == 'MESH'}
	elif stage.startswith('body_'):
		sex = stage[-1]
		c = coll(sc, f'kit_{sex}', bpy.data.collections['Japa_Kit'])
		bob, arm, M, anchor = people.build_rigged_body(sex, c)
		# swap the slots in place: materials.clear() resets every face's material index to 0, which
		# shipped the whole body as 'skin.head' and made the hides table do nothing
		for i, m_ in enumerate(kitmats.skin_region_mats(people.REGIONS)):
			bob.data.materials[i] = m_
		used = np.zeros(len(people.REGIONS), dtype=np.int64)
		idx = np.zeros(len(bob.data.polygons), dtype=np.int32)
		bob.data.polygons.foreach_get('material_index', idx)
		np.add.at(used, idx, 1)
		assert len(bob.data.materials) == len(people.REGIONS) and (used > 0).all(), f'body {sex}: skin regions lost {dict(zip(people.REGIONS, used.tolist()))}'
		log('body', sex, 'regions', dict(zip(people.REGIONS, used.tolist())))
		# the clips, the sim's among them, with their furniture measured on this body (anims.measure). (KIT_REV 12) Measured
		# on the shipped body, the adult head and A's face on it (style.body_map: sujud's forehead on the floor, the pillow
		# under the head); the clothes are then fitted to the body as it is built (as KIT_REV 11's) and the style stage
		# maps the body and everything on it together
		me0 = bob.data
		bob.data = me0.copy()
		style.warp_object(bob, lambda P: style.body_map(P, sex))
		anims.make_all(arm, sex, body_ob=bob)
		man.setdefault('poses', {})[sex] = anims.manifest_pose(anims.use(arm, sex))
		# (KIT_REV 11) where the work clips' held things are (anims.holds): grip.both is the carton's support point in the
		# Chest bone's space (docs/WORK-SPEC.md §9.1)
		hd = anims.holds(arm, sex)
		man['poses'][sex]['holds'] = hd
		man['poses'][sex]['grip']['both'] = hd['box']['at']
		me1 = bob.data
		bob.data = me0
		bpy.data.meshes.remove(me1)
		man['tris'][f'regions_{sex}'] = {r: int(n) for r, n in zip(people.REGIONS, region_tris(bob))}
		s = body.skeleton(sex)
		man['height'][sex] = s['height']
		man.setdefault('anchor', {})[sex] = anchor.name
		man.setdefault('body', {})[sex] = bob.name
		man.setdefault('rig', {})[sex] = arm.name
	elif stage.startswith(('garments_', 'tops_', 'rest_')):
		# garments_m = tops_m + rest_m (split so a live session redraws in between)
		sex = stage[-1]
		c = bpy.data.collections[f'kit_{sex}']
		bob = bpy.data.objects[man['body'][sex]]
		F = garments.Fit(sex)
		tables = (('tops', garments.tops), ('bottoms', garments.bottoms), ('shoes', garments.shoes), ('jewelry', garments.jewelry))
		if stage.startswith('tops_'):
			tables = tables[:1]
		elif stage.startswith('rest_'):
			tables = tables[1:]
		for table, fn in tables:
			log(table, sex)
			out = fn(F, c, mats, bob)
			for k, v in out.items():
				if v:
					man[table].setdefault(k, {})[sex] = v
				if table == 'shoes' and v:
					# stand on the sole: its lowest point in the rest pose plus the idle clip's settle,
					# measured per body (a guessed table shared by both sank the man's shoes ~1.5 cm)
					low = float(mu.verts_of(bpy.data.objects[v])[:, 2].min())
					man['lift'].setdefault(sex, {})[k] = round(-low + IDLE_SINK, 4)
		if not stage.startswith('tops_'):
			# seated, the tops and robes stand off the bottoms they can be worn over
			garments.sit_layers(F, bob, [bpy.data.objects[v[sex]] for k, v in man['tops'].items() if sex in v and k != 'dress'],
				[bpy.data.objects[v[sex]] for v in man['bottoms'].values() if sex in v])
			# on the prayer floor and sitting on it (KIT_REV 9): the long tops and bottoms' sujud, julus and cross keys
			garments.floor_layers(F, bob, {k: bpy.data.objects[v[sex]] for k, v in man['tops'].items() if k in garments.FLOOR_TOPS and sex in v},
				{k: bpy.data.objects[v[sex]] for k, v in man['bottoms'].items() if k in garments.FLOOR_BOTTOMS and sex in v},
				[bpy.data.objects[v[sex]] for k, v in man['bottoms'].items() if sex in v and k not in garments.FLOOR_HIDDEN])
			# the book readSeated holds (on the left hand)
			bk = props.book(bpy.data.objects[man['rig'][sex]], sex, c, mats)
			man.setdefault('props', {}).setdefault('book', {})[sex] = bk.name
			# (KIT_REV 12) the clothes moved with the body onto the shipped head (style A's face, the adult head: only what
			# lies near the jaw moves), then the coverings built round the shipped head itself (hijab.FRAME), given the
			# face's warp (style.cover_map) and solved and keyed on the shipped body (a copy of its mesh mapped for them,
			# dropped after: the style stage maps the body)
			style.ship_clothes(list(c.objects), bob, sex, log=log)
			me0 = bob.data
			bob.data = me0.copy()
			style.warp_object(bob, lambda P: style.body_map(P, sex))
			hijab.FRAME = style.head_frame
			hijab.SHIP = lambda ob: style.ship_cover(ob, sex)
			hijab.SRC_MAP = lambda P: style.body_map(P, sex)
			hijab.OPEN_LIFT = style.COVER_LIFT
			try:
				# (KIT_REV 10) the hijab and the khimar, over every top built above (hijab.py; their pose correctives'
				# curves go into man['poseKeys'])
				for k, v in hijab.wraps(F, c, mats, bob, man=man).items():
					man.setdefault('wraps', {}).setdefault(k, {})[sex] = v
			finally:
				hijab.FRAME = hijab.SHIP = hijab.SRC_MAP = None
				hijab.OPEN_LIFT = 0.0
				me1 = bob.data
				bob.data = me0
				bpy.data.meshes.remove(me1)
		for ob in c.objects:
			mu.ensure_col(ob)
		man['tris'][sex] = {ob.name: mu.tri_count(ob) for ob in c.objects if ob.type == 'MESH'}
	elif stage == 'style':
		# (KIT_REV 12) style A (style.apply): the head kit warped, the face maps painted and the bodies and everything worn
		# on them mapped to the shipped head, the anchors moved, the clothes' fold shading
		st['face_maps'] = style.apply(man, c_head, log=log)
	elif stage == 'export':
		os.makedirs(o['out'], exist_ok=True)
		# the pose data at the top level is the man's (the reference body, docs/SIM-SPEC.md §4.1); each body's own
		# is under poses[sex]
		ref = man.get('poses', {}).get('m') or next(iter(man.get('poses', {}).values()), None)
		if ref:
			for k in ('seat', 'lie', 'ride', 'grip'):
				man[k] = ref[k]
		man['figureTris'] = figure_tris(man)
		log('figure triangles', json.dumps(man['figureTris']))
		for sex_, w_ in man['figureTris'].get('wrapped', {}).items():
			# the Bitmoji candidate is previewed from .qa; a heavier figure is logged, and the production kit still has to fit the budget
			if o.get('body') == 'bitmoji' and w_['tris'] > FIGURE_BUDGET:
				log('bitmoji covered figure over the production budget', sex_, w_)
			else:
				assert w_['tris'] <= FIGURE_BUDGET, f'covered figure {sex_} over budget: {w_}'
		man['uvRange'] = {}
		for sex in ('m', 'f'):
			if sex not in man.get('rig', {}):
				continue
			arm = bpy.data.objects[man['rig'][sex]]
			c = bpy.data.collections[f'kit_{sex}']
			path = os.path.join(o['out'], f'people-{sex}.glb')
			objs = [arm] + [ob for ob in c.objects if ob is not arm]
			man['uvRange'][sex] = export.export_glb(objs, path, anims=True)
			man['files'][sex] = f'people-{sex}.glb'
		path = os.path.join(o['out'], 'people-head.glb')
		man['uvRange']['head'] = export.export_glb([ob for ob in c_head.objects], path, anims=False, skins=False)
		man['files']['head'] = 'people-head.glb'
		man['bytes'] = {k: os.path.getsize(os.path.join(o['out'], v)) for k, v in man['files'].items()}
		if st.get('face_maps'):
			# (KIT_REV 12) the style's maps beside the GLBs, and what the renderer needs to draw them (manifest['style'])
			man['style'] = style.manifest_style(man, o['out'], st['face_maps'], [ob.name for ob in c_head.objects if ob.type == 'MESH'],
				quant={'head': pack.LAST_BOX[0]})
			man['bytes']['maps'] = sum(man['style']['bytes'].values())
		with open(os.path.join(o['out'], 'manifest.json'), 'w') as f:
			json.dump(man, f, indent=1, sort_keys=True)
		log('exported', man['bytes'], 'total', sum(man['bytes'].values()))
	elif stage == 'lineup':
		import lineup
		importlib.reload(lineup)
		rigs = {sex: (bpy.data.objects[man['rig'][sex]], bpy.data.objects[man['body'][sex]], bpy.data.collections[f'kit_{sex}'], bpy.data.objects[man['anchor'][sex]]) for sex in man.get('rig', {})}
		lineup.build(sc, man, rigs, c_head, renders=o['renders'])
	log('stage', stage, 'done in', round(time.time() - t0), 's')


def main():
	o = args()
	if o['body'] == 'bitmoji':
		import body_bitmoji
		importlib.reload(body_bitmoji)
		body_bitmoji.install()
		production = os.path.join(ROOT, 'static', 'models', 'characters')
		if os.path.abspath(o['out']) == os.path.abspath(production):
			o['out'] = os.path.join(ROOT, '.qa', 'bitmoji', 'kit')
		log('bitmoji body: garments and clips refit; writing', o['out'])
	t0 = time.time()
	stages = [o['stage']] if o['stage'] and o['stage'] != 'all' else [s for s in STAGES if s != 'lineup' or o['lineup']]
	if not o['export']:
		stages = [s for s in stages if s != 'export']
	for stage in stages:
		log('stage', stage)
		if stage == 'lineup' and o['save']:
			bpy.ops.wm.save_as_mainfile(filepath=o['save'].replace('.blend', '_kit.blend'))
		run_stage(stage, o)
	if o['save']:
		bpy.ops.wm.save_as_mainfile(filepath=o['save'])
	log('done in', round(time.time() - t0), 's')
	return state().get('man')


MANIFEST = main()
