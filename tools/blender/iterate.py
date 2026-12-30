"""
Fast iteration on a saved kit: reopen the .blend a full build saved before its lineup stage
(`build.py --save X.blend` also writes X_kit.blend), rebuild the head kit and/or single garments with
the current code, dress a few lineup looks and render them. Body changes (body.py, people.py) still
need the full build.

  Blender -b --factory-startup --python-exit-code 1 .qa/chars/japa_characters_kit.blend \
    -P tools/blender/iterate.py -- --out .qa/chars/iter [--head] [--top m:hoodie] [--bottom f:iro] \
    [--shoe f:heels] [--looks 1,3,12] [--views face,front,full,top,back,side,feet,hands,torso] [--clip idle]
"""
import sys, os, json, time
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'blender')
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import importlib
import bpy, numpy as np
import sdf, body, meshutil, kitmats, face, headkit, people, rig, garments, anims, lineup, preview
for _m in (sdf, body, meshutil, kitmats, face, headkit, people, rig, garments, anims, lineup, preview):
	importlib.reload(_m)
mu = meshutil
a = sys.argv[sys.argv.index('--') + 1:]
def opt(k, d=None):
	return a[a.index(k) + 1] if k in a else d
out = os.path.abspath(opt('--out', os.path.join(ROOT, '.qa', 'chars', 'iter')))
os.makedirs(out, exist_ok=True)
man = json.load(open(opt('--manifest', os.path.join(ROOT, 'static', 'models', 'characters', 'manifest.json'))))
sc = bpy.data.scenes['Japa_Characters']
mats = kitmats.ensure_all()
c_head = bpy.data.collections['kit_head']
t0 = time.time()
ns = bpy.app.driver_namespace
ns['japa_build'] = {'man': man}
if '--head' in a:
	for o in list(c_head.objects):
		bpy.data.objects.remove(o, do_unlink=True)
	man['face'] = headkit.face_parts(c_head, mats)
	man['hair'] = headkit.hair_parts(c_head, mats)
	man['hats'] = headkit.hat_parts(c_head, mats)
	man['beards'] = headkit.beard_parts(c_head, mats)
	man['glasses'] = headkit.glasses_parts(c_head, mats)
	man['jewelry']['earrings'] = {'head': headkit.earrings(c_head, mats).name}
	for ob in list(c_head.objects):
		if ob.type == 'MESH' and not ob.data.shape_keys:
			people.add_face_keys(ob, None, origin=(0, 0, 0), scale=1.0)
			if ob.data.shape_keys and len(ob.data.shape_keys.key_blocks) == 1:
				ob.shape_key_clear()
	for ob in c_head.objects:
		mu.ensure_col(ob)
	man['tris']['head'] = {ob.name: mu.tri_count(ob) for ob in c_head.objects if ob.type == 'MESH'}
	print('ITER head', round(time.time() - t0), 's', flush=True)
tables = {'top': ('tops', garments.tops), 'bottom': ('bottoms', garments.bottoms), 'shoe': ('shoes', garments.shoes)}
for flag, (table, fn) in tables.items():
	spec = opt('--' + flag)
	if not spec:
		continue
	for item in spec.split(','):
		sex, key = item.split(':')
		c = bpy.data.collections[f'kit_{sex}']
		bob = bpy.data.objects[man['body'][sex]]
		old = man[table].get(key, {}).get(sex)
		if old and old in bpy.data.objects:
			bpy.data.objects.remove(bpy.data.objects[old], do_unlink=True)
		F = garments.Fit(sex)
		t = time.time()
		res = fn(F, c, mats, bob, only=[key])
		for k, v in res.items():
			if v:
				man[table].setdefault(k, {})[sex] = v
				mu.ensure_col(bpy.data.objects[v])
		print('ITER', table, sex, key, round(time.time() - t, 1), 's', flush=True)
rigs = {sex: (bpy.data.objects[man['rig'][sex]], bpy.data.objects[man['body'][sex]], bpy.data.collections[f'kit_{sex}'], bpy.data.objects[man['anchor'][sex]]) for sex in ('m', 'f')}
idx = [int(i) for i in opt('--looks', '0').split(',')]
looks = [lineup.LOOKS[i] for i in idx]
extra = opt('--extra')  # extra looks as json list of [name, dict]
if extra:
	looks += [tuple(x) for x in json.loads(extra)]
made = lineup.build(sc, man, rigs, c_head, renders=None, looks=looks)
for _, _, r, _, _ in made:
	if r.animation_data:
		r.animation_data.action = None
	sex = 'f' if any(o.name.startswith('body_f') for o in r.children) else 'm'
	anims.pose_at(r, sex, opt('--clip', 'idle'), float(opt('--phase', '0.25')))
# skirts and robes blend in their 'sit' shape key with the sit clip (character.ts does the same)
for _, _, _, shown, _ in made:
	for o in shown:
		if o.type == 'MESH' and o.data.shape_keys and 'sit' in o.data.shape_keys.key_blocks:
			o.data = o.data.copy()
			o.data.shape_keys.key_blocks['sit'].value = 1.0 if opt('--clip', 'idle') == 'sit' else 0.0
sc.frame_set(0)
for _, _, r, _, _ in made:
	sex = 'f' if any(o.name.startswith('body_f') for o in r.children) else 'm'
	anims.pose_at(r, sex, opt('--clip', 'idle'), float(opt('--phase', '0.25')))
cam = preview.ensure_camera(sc)
views = opt('--views', 'full,face').split(',')
for name, look, r, shown, x in made:
	tag = opt('--prefix', '') + name.split(',')[0].replace(' ', '')[:12].lower()
	h = man['height'][look.get('body', 'm')]
	for v in views:
		if v == 'full':
			preview.aim(cam, (x, 0, h * 0.52), (0.4, -1, 0.12), 3.2, 60)
			preview.render(sc, os.path.join(out, f'full_{tag}.png'), (700, 1000))
		elif v == 'face':
			preview.aim(cam, (x, 0, h - 0.17), (0.35, -1, 0.06), 1.05, 70)
			preview.render(sc, os.path.join(out, f'face_{tag}.png'), (700, 700))
		elif v == 'front':
			preview.aim(cam, (x, 0, h - 0.17), (0.0, -1, 0.0), 1.05, 70)
			preview.render(sc, os.path.join(out, f'front_{tag}.png'), (700, 700))
		elif v == 'back':
			preview.aim(cam, (x, 0, h - 0.25), (-0.4, 1, 0.15), 1.4, 70)
			preview.render(sc, os.path.join(out, f'back_{tag}.png'), (700, 700))
		elif v == 'side':
			preview.aim(cam, (x, 0, h - 0.2), (1, 0, 0.05), 1.2, 70)
			preview.render(sc, os.path.join(out, f'side_{tag}.png'), (700, 700))
		elif v == 'top':
			preview.aim(cam, (x, 0, h - 0.1), (0.2, -0.5, 1), 0.9, 70)
			preview.render(sc, os.path.join(out, f'top_{tag}.png'), (700, 700))
		elif v == 'feet':
			preview.aim(cam, (x, 0, 0.08), (0.5, -1, 0.35), 0.9, 70)
			preview.render(sc, os.path.join(out, f'feet_{tag}.png'), (700, 500))
		elif v == 'hands':
			preview.aim(cam, (x + 0.33, 0, 0.78 * h / 1.72), (0.3, -1, 0.1), 0.8, 70)
			preview.render(sc, os.path.join(out, f'hands_{tag}.png'), (700, 500))
		elif v == 'torso':
			preview.aim(cam, (x, 0, h * 0.72), (0.3, -1, 0.08), 1.7, 60)
			preview.render(sc, os.path.join(out, f'torso_{tag}.png'), (700, 800))
if '--save' in a:
	bpy.ops.wm.save_as_mainfile(filepath=opt('--save'))
if '--man' in a:
	json.dump(man, open(opt('--man'), 'w'), indent=1, sort_keys=True)
print('ITER done', round(time.time() - t0), 's', flush=True)
