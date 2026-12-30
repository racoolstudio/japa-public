"""
Fit check: renders how the clothes, hair and hats sit on the lineup looks, in every view and pose,
as contact sheets (the clothes-placement QA pass). Opens a saved kit (`build.py --save X.blend` writes
X_kit.blend), optionally rebuilds parts with the current code first (like iterate.py), then:

  looks     every lineup look (or --looks 0,2,...): one sheet per look, rows = poses
            (idle, walk mid-stride, two dance frames, sit, cheer), columns = views (front, side from the
            figure's right, back, 3/4 from its front-left)
  hair      every hairstyle with no hat and under each hat, 3/4 front and 3/4 back
  outfits   every top with each bottom on both bodies, idle and sit

  Blender -b --factory-startup --python-exit-code 1 KIT.blend -P tools/blender/fitcheck.py -- \
    --out DIR [--mode looks,hair,outfits] [--looks 0,2] [--poses idle,sit] [--views front,back] \
    [--top f:buba] [--bottom f:iro] [--shoe m:boots] [--head] [--tile 460x640] [--samples 12] \
    [--save-kit X_kit.blend --man X.json]

Tiles are JPEGs in DIR/tiles/<sheet>/; build the JPEG sheets with tools/blender/fitsheets.sh DIR.
The figure turns, the camera and lights stay put, so every view is lit the same way: a dark patch in
a sheet is the geometry or its material, never the lighting.
"""
import sys, os, json, time, math
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'blender')
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import importlib
import bpy
import numpy as np
from mathutils import Matrix
import sdf, body, meshutil, kitmats, face, headkit, people, rig, garments, anims, lineup, preview
for _m in (sdf, body, meshutil, kitmats, face, headkit, people, rig, garments, anims, lineup, preview):
	importlib.reload(_m)
mu = meshutil

a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def opt(k, d=None):
	return a[a.index(k) + 1] if k in a else d


OUT = os.path.abspath(opt('--out', os.path.join(ROOT, '.qa', 'charfit', 'out')))
os.makedirs(OUT, exist_ok=True)
TW, TH = [int(x) for x in opt('--tile', '460x640').split('x')]
SAMPLES = int(opt('--samples', '12'))
MODES = opt('--mode', 'looks').split(',')
POSES = {
	'idle': ('idle', 0.25), 'walk': ('walk', 0.25), 'walk2': ('walk', 0.05), 'danceA': ('dance', 0.125), 'danceB': ('dance', 0.625),
	'danceC': ('dance', 0.0625), 'sit': ('sit', 0.25), 'cheer': ('cheer', 0.25), 'run': ('run', 0.1),
}
# walk = mid-stride, walk2 = passing (the swinging knee bent back), danceA = frame 6 (the owner's), danceB = frame 30, danceC = frame 3
POSE_ORDER = opt('--poses', 'idle,walk,walk2,danceA,danceB,danceC,sit,cheer').split(',')
# the figure faces -Y; turning it by these angles shows the camera (at -Y) that side
VIEWS = {'front': 0.0, 'side': 90.0, 'back': 180.0, '34': -35.0, 'left': -90.0, 'back34': 145.0}
VIEW_ORDER = opt('--views', 'front,side,back,34').split(',')
# --zoom TARGET_Z,ORTHO_SCALE frames part of the figure (e.g. 0.45,1.1 the skirts' hems, 1.3,0.9 the tops)
ZOOM = [float(v) for v in opt('--zoom', '1.06,2.3').split(',')]
OTILE = tuple(int(v) for v in opt('--otile', '240x340').split('x'))
HTILE = tuple(int(v) for v in opt('--htile', '300x300').split('x'))


def log(*x):
	print(time.strftime('%H:%M:%S'), 'FIT', *x, flush=True)


man = json.load(open(opt('--manifest', os.path.join(ROOT, 'static', 'models', 'characters', 'manifest.json'))))
sc = bpy.data.scenes['Japa_Characters']
mats = kitmats.ensure_all()
c_head = bpy.data.collections['kit_head']
# a kit saved before the hull bones existed gets them (garments rebuilt here are weighted to them)
for _sx in ('m', 'f'):
	if rig.ensure_hull(bpy.data.objects[man['rig'][_sx]], _sx):
		print('FIT added the hull bones to', man['rig'][_sx], flush=True)
ns = bpy.app.driver_namespace
ns['japa_build'] = {'man': man}
t0 = time.time()

# ------------------------------------------------------------------ optional rebuilds (as iterate.py)
if '--head' in a or opt('--hair'):
	which = opt('--hair')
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
	log('head rebuilt', round(time.time() - t0), 's')
if '--curls' in a and '--head' not in a:
	# only the curls (quicker than the whole head kit)
	for v in [man['hair']['curls']['full'], man['hair']['curls']['hatted']] + list(man['hair']['curls'].get('hats', {}).values()):
		for nm in v:
			if nm in bpy.data.objects:
				bpy.data.objects.remove(bpy.data.objects[nm], do_unlink=True)
	man['hair']['curls'] = headkit.curls_parts(c_head, mats)
	for ob in list(c_head.objects):
		if ob.type == 'MESH' and ob.name.startswith('hair_curls') and not ob.data.shape_keys:
			people.add_face_keys(ob, None, origin=(0, 0, 0), scale=1.0)
			if ob.data.shape_keys and len(ob.data.shape_keys.key_blocks) == 1:
				ob.shape_key_clear()
		if ob.name.startswith('hair_curls'):
			mu.ensure_col(ob)
			man['tris']['head'][ob.name] = mu.tri_count(ob)
	log('curls rebuilt', round(time.time() - t0), 's')
if '--jewel' in a:
	for _sx in ('m', 'f'):
		for k, v in list(man['jewelry'].items()):
			if k != 'earrings' and isinstance(v, dict) and v.get(_sx) in bpy.data.objects:
				bpy.data.objects.remove(bpy.data.objects[v[_sx]], do_unlink=True)
		res = garments.jewelry(garments.Fit(_sx), bpy.data.collections[f'kit_{_sx}'], mats, bpy.data.objects[man['body'][_sx]])
		for k, v in res.items():
			if v:
				man['jewelry'].setdefault(k, {})[_sx] = v
				mu.ensure_col(bpy.data.objects[v])
	log('jewelry rebuilt', round(time.time() - t0), 's')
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
				man['tris'].setdefault(sex, {})[v] = mu.tri_count(bpy.data.objects[v])
		log('rebuilt', table, sex, key, round(time.time() - t, 1), 's')
if opt('--top') or opt('--bottom'):
	# (as build.py does after the garments: seated, tops stand off the bottoms)
	for _sx in ('m', 'f'):
		garments.sit_layers(garments.Fit(_sx), bpy.data.objects[man['body'][_sx]], [bpy.data.objects[v[_sx]] for k, v in man['tops'].items() if _sx in v and k != 'dress' and v[_sx] in bpy.data.objects],
			[bpy.data.objects[v[_sx]] for v in man['bottoms'].values() if _sx in v and v[_sx] in bpy.data.objects])
if opt('--save-kit'):
	bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(opt('--save-kit')))
	if opt('--man'):
		json.dump(man, open(opt('--man'), 'w'), indent=1, sort_keys=True)
	log('saved kit', opt('--save-kit'))

# ------------------------------------------------------------------ stage
for ch in sc.collection.children:
	if ch.name.startswith('Japa_Kit') or ch.name in ('lineup',):
		ch.hide_render = True
		ch.hide_viewport = True
stage = bpy.data.collections.new('fitcheck')
sc.collection.children.link(stage)
fl = bpy.data.meshes.new('fit_floor')
fl.from_pydata([(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)])
fo = bpy.data.objects.new('fit_floor', fl)
stage.objects.link(fo)
fo.data.materials.append(mu.material('fit_floor', mu.srgb('#d9d5cc'), rough=0.9))
preview.set_engine(sc, 'EEVEE')
preview.studio(sc, strength=0.5, center=(0, 0, 1.0))
sc.view_settings.view_transform = 'AgX'
try:
	sc.eevee.taa_render_samples = SAMPLES
except Exception:
	pass
cam = preview.ensure_camera(sc)
r_ = sc.render
r_.use_stamp = True
for f in ('date', 'time', 'render_time', 'frame', 'frame_range', 'memory', 'hostname', 'camera', 'lens', 'scene', 'marker', 'filename', 'sequencer_strip', 'note'):
	try:
		setattr(r_, 'use_stamp_' + f, False)
	except Exception:
		pass
r_.use_stamp_note = True
r_.stamp_font_size = 15
r_.stamp_foreground = (1, 1, 1, 1)
r_.stamp_background = (0, 0, 0, 0.55)
# JPEG tiles (the disk is tight; the sheets are JPEG anyway)
r_.image_settings.file_format = 'JPEG'
r_.image_settings.quality = 92
r_.image_settings.color_mode = 'RGB'
r_.resolution_percentage = 100
r_.film_transparent = False

rigs = {sex: (bpy.data.objects[man['rig'][sex]], bpy.data.objects[man['body'][sex]], bpy.data.collections[f'kit_{sex}'], bpy.data.objects[man['anchor'][sex]]) for sex in ('m', 'f')}


def shot(path, note, res, target_z, scale, elev=0.1):
	preview.aim(cam, (0, 0, target_z), (0, -1, elev), 8.0, ortho=scale)
	r_.stamp_note_text = note
	r_.resolution_x, r_.resolution_y = res
	r_.filepath = path
	bpy.ops.render.render(write_still=True, scene=sc.name)


def show_only(objs):
	keep = set(o.name for o in objs)
	for o in list(stage.objects):
		if o.name == 'fit_floor':
			continue
		o.hide_render = o.name not in keep


def dress(look, tag):
	r, shown = lineup.assemble(sc, man, rigs, look, 0.0, tag, clip=None, coll=stage)
	return r, shown


def pose(r, shown, sex, pname):
	# a named pose, or clip:phase (e.g. dance:0.1875)
	clip, ph = POSES[pname] if pname in POSES else (pname.split(':')[0], float(pname.split(':')[1]))
	anims.pose_at(r, sex, clip, ph)
	bpy.context.view_layer.update()
	lineup.set_correctives(r, shown, 1.0 if clip == 'sit' else 0.0)
	bpy.context.view_layer.update()


def turn(r, deg, lift):
	r.rotation_mode = 'XYZ'
	r.rotation_euler = (0, 0, math.radians(deg))
	r.location = (0, 0, lift)


def lift_of(r):
	return r.location[2]


# ------------------------------------------------------------------ looks
if 'looks' in MODES:
	sel = opt('--looks', 'all')
	idx = list(range(len(lineup.LOOKS))) if sel == 'all' else [int(i) for i in sel.split(',')]
	for i in idx:
		name, look = lineup.LOOKS[i]
		sex = look.get('body', 'm')
		tag = f'L{i:02d}'
		r, shown = dress(look, tag)
		lift = lift_of(r)
		show_only([r] + shown)
		d = os.path.join(OUT, 'tiles', f'look{i:02d}')
		os.makedirs(d, exist_ok=True)
		k = 0
		for pn in POSE_ORDER:
			pose(r, shown, sex, pn)
			for vn in VIEW_ORDER:
				turn(r, VIEWS[vn], lift)
				shot(os.path.join(d, f't{k:03d}.jpg'), f'{i} {name[:22]} | {pn} | {vn}', (TW, TH), ZOOM[0], ZOOM[1])
				k += 1
		log('look', i, name, k, 'tiles', round(time.time() - t0), 's')
		for o in [r] + shown:
			o.hide_render = True

# ------------------------------------------------------------------ hair x hats
if 'hair' in MODES:
	hairs = [h for h in man['hair'].keys() if h != 'bald'] + ['bald']
	hats = ['none'] + [h for h in man['hats'].keys() if h != 'board'] + ['gown']
	only_h = opt('--hairs')
	if only_h:
		hairs = only_h.split(',')
	d = os.path.join(OUT, 'tiles', 'hair')
	os.makedirs(d, exist_ok=True)
	k = 0
	# --hair-bodies m,f: every hairstyle on each of these bodies (default: the body it is usually worn on)
	bodies = opt('--hair-bodies')
	rows_ = [(h, sx) for h in hairs for sx in bodies.split(',')] if bodies else [(h, 'f' if h in ('gele', 'long', 'braids', 'puff', 'bun', 'ponytail', 'curls') else 'm') for h in hairs]
	for hi, (hair, sex) in enumerate(rows_):
		for hat in hats:
			look = dict(body=sex, skin=3 if sex == 'm' else 4, hair=hair, hat='none' if hat == 'gown' else hat, top='gown' if hat == 'gown' else 'tee', topColor='#7c3aed',
				hairColor='#4a2b17' if hair == 'curls' else '#15100c', bottom='trousers', bottomColor='#1d2433', fabric='ankara' if hair == 'gele' else 'plain')
			r, shown = dress(look, f'H{hi}{hat[:3]}')
			lift = lift_of(r)
			show_only([r] + shown)
			pose(r, shown, sex, 'idle')
			h = man['height'][sex]
			for vn in ('34', 'back34'):
				turn(r, VIEWS[vn], lift)
				shot(os.path.join(d, f't{k:03d}.jpg'), f'{hair} {sex} + {hat} | {vn}', HTILE, h - 0.1, 0.55, elev=0.18)
				k += 1
			for o in [r] + shown:
				o.hide_render = True
		log('hair', hair, round(time.time() - t0), 's')
	json.dump({'cols': len(hats) * 2, 'rows': len(rows_), 'hairs': [h for h, _ in rows_], 'hats': hats}, open(os.path.join(d, 'layout.json'), 'w'))

# ------------------------------------------------------------------ tops x bottoms
if 'outfits' in MODES:
	for sex in ('m', 'f'):
		tops = [t for t in man['tops'] if sex in man['tops'][t]]
		bots = [b for b in man['bottoms'] if sex in man['bottoms'][b]]
		d = os.path.join(OUT, 'tiles', f'outfits_{sex}')
		os.makedirs(d, exist_ok=True)
		k = 0
		rows = 0
		for top in tops:
			for bot in (bots if top != 'dress' else ['-']):
				look = dict(body=sex, skin=3, hair='lowcut' if sex == 'm' else 'bun', top=top, topColor='#c2410c', bottom=bot if bot != '-' else 'jeans', bottomColor='#1e3a8a',
					shoes='sneakers', fabric='plain')
				r, shown = dress(look, f'O{sex}{top[:4]}{bot[:3]}')
				lift = lift_of(r)
				show_only([r] + shown)
				for pn in ('idle', 'sit'):
					pose(r, shown, sex, pn)
					for vn in ('34', 'back34'):
						turn(r, VIEWS[vn], lift)
						shot(os.path.join(d, f't{k:03d}.jpg'), f'{top}+{bot} {pn} {vn}', OTILE, 0.95, 2.05)
						k += 1
				for o in [r] + shown:
					o.hide_render = True
				rows += 1
			log('outfits', sex, top, round(time.time() - t0), 's')
		json.dump({'cols': len(bots) * 4, 'n': k}, open(os.path.join(d, 'layout.json'), 'w'))

if '--save' in a:
	bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(opt('--save')))
log('done', round(time.time() - t0), 's')
