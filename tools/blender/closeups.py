"""
Close-up renders on a saved kit (the face pass and the fit defects): the head and neck, the eyes, a seated
lap, a chest print. The figure turns and the lights stay put (as fitcheck.py), framed on the posed bones,
so the same command on the kit before and after a change gives tiles that line up one to one.

  Blender -b --factory-startup --python-exit-code 1 KIT.blend -P tools/blender/closeups.py -- \
    --man manifest.json --out DIR [--looks 0,1,4] [--extra '[["Jersey f", {"body": "f", "top": "jersey"}]]'] \
    [--shots face,eyes,neck,sit,chest] [--views front,34] [--tile 640] [--samples 16] [--prefix b_]

Shots (pose, framing):
  face   idle, head and collar (the whole hair or hat, the chin, the neckline)
  eyes   idle, both eyes and the lids
  neck   idle, the neck and the collar from the front, the side and the back
  sit    sit, the lap: the hem of the top over the bottoms (the iro under the buba)
  chest  idle, walk and sit: the chest print (the jersey's NGA)
  pray   kneeling: the back hem of a robe or a long skirt over the shins (side, back, back 3/4)
  bust   idle, the head down to the hips: the neckline, the shoulders, the bust and the waist
  full   idle, the whole figure
Writes DIR/<prefix><shot>_<look>_<pose>_<view>.jpg and prints one line per tile.
"""
import sys, os, json, time, math
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'blender')
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import importlib
import bpy
import numpy as np
from mathutils import Vector
import body, meshutil, kitmats, rig, anims, lineup, preview
for _m in (body, meshutil, kitmats, rig, anims, lineup, preview):
	importlib.reload(_m)
mu = meshutil

a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def opt(k, d=None):
	return a[a.index(k) + 1] if k in a else d


OUT = os.path.abspath(opt('--out', os.path.join(ROOT, '.qa', 'chars', 'closeups')))
os.makedirs(OUT, exist_ok=True)
TILE = int(opt('--tile', '640'))
PREFIX = opt('--prefix', '')
man = json.load(open(opt('--man', os.path.join(ROOT, 'static', 'models', 'characters', 'manifest.json'))))
sc = bpy.data.scenes['Japa_Characters']
VIEWS = {'front': 0.0, 'side': 90.0, 'back': 180.0, '34': -35.0, 'left': -90.0, 'b34': 145.0}
# shot -> (poses, bone to frame, offset up in metres, ortho scale, default views)
SHOTS = {
	'face': ([('idle', 0.0)], 'Head', 0.035, 0.44, 'front,34'),
	'eyes': ([('idle', 0.0)], 'eyes', 0.0, 0.15, 'front,34'),
	'neck': ([('idle', 0.0)], 'Neck', 0.0, 0.26, 'front,side,back'),
	'sit': ([('sit', 0.25)], 'Hips', -0.05, 0.95, 'front,34'),
	'chest': ([('idle', 0.25), ('walk', 0.25), ('sit', 0.25)], 'Chest', 0.07, 0.42, 'front,34'),
	'pray': ([('pray', 0.0)], 'Hips', -0.12, 0.95, 'side,back,b34'),
	# the clothes and the body's shape: the head down to the hips (the neckline, the shoulders, the bust, the waist)
	'bust': ([('idle', 0.0)], 'Chest', 0.08, 0.9, 'front,34'),
	# the whole figure
	'full': ([('idle', 0.0)], 'Hips', -0.06, 1.95, 'front,34'),
}
shots = opt('--shots', 'face,eyes').split(',')

for ch in sc.collection.children:
	if ch.name.startswith('Japa_Kit') or ch.name in ('lineup',):
		ch.hide_render = True
		ch.hide_viewport = True
stage = bpy.data.collections.new('closeups')
sc.collection.children.link(stage)
fl = bpy.data.meshes.new('cu_floor')
fl.from_pydata([(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)])
fo = bpy.data.objects.new('cu_floor', fl)
stage.objects.link(fo)
fo.data.materials.append(mu.material('cu_floor', mu.srgb('#d9d5cc'), rough=0.9))
preview.set_engine(sc, 'EEVEE')
preview.studio(sc, strength=0.5, center=(0, 0, 1.0))
sc.view_settings.view_transform = 'AgX'
try:
	sc.eevee.taa_render_samples = int(opt('--samples', '16'))
except Exception:
	pass
cam = preview.ensure_camera(sc)
R = sc.render
R.use_stamp = True
for f in ('date', 'time', 'render_time', 'frame', 'frame_range', 'memory', 'hostname', 'camera', 'lens', 'scene', 'marker', 'filename', 'sequencer_strip'):
	try:
		setattr(R, 'use_stamp_' + f, False)
	except Exception:
		pass
R.use_stamp_note = True
R.stamp_font_size = 14
R.stamp_foreground = (1, 1, 1, 1)
R.stamp_background = (0, 0, 0, 0.55)
R.image_settings.file_format = 'JPEG'
R.image_settings.quality = 92
R.image_settings.color_mode = 'RGB'
R.resolution_percentage = 100
R.film_transparent = False

rigs = {sex: (bpy.data.objects[man['rig'][sex]], bpy.data.objects[man['body'][sex]], bpy.data.collections[f'kit_{sex}'], bpy.data.objects[man['anchor'][sex]]) for sex in ('m', 'f')}


def looks():
	sel = opt('--looks', '0')
	out = [(i, lineup.LOOKS[i][0], lineup.LOOKS[i][1]) for i in ([int(x) for x in sel.split(',')] if sel else [])]
	if opt('--extra'):
		for j, (nm, lk) in enumerate(json.loads(opt('--extra'))):
			out.append((f'x{j}', nm, lk))
	return out


def target_of(r, sex, bone, up):
	if bone == 'eyes':
		# the head-local origin is at eye height between the ears; the eyes are 8 cm in front of it
		hb = r.pose.bones['Head']
		m = r.matrix_world @ hb.matrix
		s = body.skeleton(sex)
		rest_head = Vector(tuple(s['head']))
		# (KIT_REV 12: the shipped head's frame, style.head_frame)
		import style
		ho, hsc = style.head_frame(sex)
		eye = Vector((0.0, float(ho[1]) - 0.075 * hsc - s['head'][1], float(ho[2]) - s['head'][2]))
		local = r.data.bones['Head'].matrix_local.inverted() @ (rest_head + eye)
		return m @ local
	pb = r.pose.bones[bone]
	p = r.matrix_world @ pb.head
	return p + Vector((0, 0, up))


def show_only(objs):
	keep = set(o.name for o in objs)
	for o in list(stage.objects):
		if o.name == 'cu_floor':
			continue
		o.hide_render = o.name not in keep


t0 = time.time()
for key, name, look in looks():
	sex = look.get('body', 'm')
	tag = f'{key:02d}' if isinstance(key, int) else key
	r, shown = lineup.assemble(sc, man, rigs, look, 0.0, f'C{tag}', clip=None, coll=stage)
	lift = r.location[2]
	show_only([r] + shown)
	for shot in shots:
		poses, bone, up, scale, dviews = SHOTS[shot]
		if opt('--poses') and shot == 'chest':
			poses = [(p.split(':')[0], float(p.split(':')[1])) for p in opt('--poses').split(',')]
		for clip, ph in poses:
			r.rotation_mode = 'XYZ'
			r.rotation_euler = (0, 0, 0)
			r.location = (0, 0, lift)
			anims.pose_at(r, sex, clip, ph)
			bpy.context.view_layer.update()
			lineup.set_correctives(r, shown, 1.0 if clip in ('sit', 'sitEat', 'sitType') else 0.0)
			bpy.context.view_layer.update()
			tgt = target_of(r, sex, bone, up)
			for vn in (opt('--views') or dviews).split(','):
				r.rotation_euler = (0, 0, math.radians(VIEWS[vn]))
				bpy.context.view_layer.update()
				# turn the target with the figure (it turns about the world z axis through x = y = 0)
				c, s_ = math.cos(math.radians(VIEWS[vn])), math.sin(math.radians(VIEWS[vn]))
				tv = Vector((tgt.x * c - tgt.y * s_, tgt.x * s_ + tgt.y * c, tgt.z))
				preview.aim(cam, tv, (0, -1, 0.04), 6.0, ortho=scale)
				R.stamp_note_text = f'{key} {name[:24]} | {shot} {clip} | {vn}'
				R.resolution_x = R.resolution_y = TILE
				path = os.path.join(OUT, f'{PREFIX}{shot}_{tag}_{clip}_{vn}.jpg')
				R.filepath = path
				bpy.ops.render.render(write_still=True, scene=sc.name)
				print('CLOSEUP', path, flush=True)
	for o in [r] + shown:
		o.hide_render = True
print('CLOSEUP done', round(time.time() - t0), 's', flush=True)
