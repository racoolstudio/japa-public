"""
Checks the clips on a saved kit (or one rebuilt here: --remake makes every clip again with the current
anims.py, measuring the furniture on the body first), and renders them with the furniture they need:

  numbers  per clip and body: loop closure (first frame = last), feet sliding on the floor (max travel of a
           planted heel or toe in cm over the clip), the lowest point of the body, the seated clips' legs
           against sit's (must be identical), sitType's palms over the desk top, lift's bar (both grips level,
           the gap between them constant), wake's ends against sleep's first frame; the work clips (KIT_REV 11):
           carry's and carryWalk's palms on the carton's sides (their place on it, how far they wander), carryWalk's
           legs against walk's (identical: the same ground speed), handOver's ends against idle's first frame,
           write's left palm under the board and the right hand over its face, every work clip's forearm and wrist turn
  renders  DIR/clip_<clip>_<sex>.jpg: 4 phases x (3/4 front, side) with a chair, desk, table, bed, saddle and
           handlebars, or the bar, drawn where the manifest says they are

  Blender -b --factory-startup --python-exit-code 1 KIT.blend -P tools/blender/clipcheck.py -- \
    --man manifest.json --out DIR [--remake] [--clips sleep,ride] [--looks 0,9] [--no-render] [--json out.json]
"""
import sys, os, json, time, math
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'blender')
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
import importlib
import bpy
import numpy as np
from mathutils import Vector, Matrix
import body, meshutil, kitmats, rig, anims, lineup, preview
for _m in (body, meshutil, kitmats, rig, anims, lineup, preview):
	importlib.reload(_m)
mu = meshutil

a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def opt(k, d=None):
	return a[a.index(k) + 1] if k in a else d


OUT = os.path.abspath(opt('--out', os.path.join(ROOT, '.qa', 'chars', 'clips')))
os.makedirs(OUT, exist_ok=True)
man = json.load(open(opt('--man', os.path.join(ROOT, 'static', 'models', 'characters', 'manifest.json'))))
sc = bpy.data.scenes['Japa_Characters']
NEW = ['sleep', 'wake', 'sitEat', 'sitType', 'talk', 'pray', 'lift', 'browse', 'ride', 'cook', 'salah', 'salahSit', 'praise', 'khutbah', 'readSeated', 'sing',
	'carry', 'carryWalk', 'handOver', 'write']
CLIPS = opt('--clips', ','.join(['idle', 'sit'] + NEW)).split(',')
PLANTED = {'idle', 'wave', 'shiver', 'talk', 'browse', 'lift', 'cook', 'sit', 'sitEat', 'sitType', 'praise', 'khutbah', 'readSeated', 'sing', 'carry', 'handOver', 'write'}
SEATED = {'sitEat', 'sitType'}
LEGS = ['UpperLeg_L', 'LowerLeg_L', 'Foot_L', 'UpperLeg_R', 'LowerLeg_R', 'Foot_R']
t0 = time.time()
ctxs = {}
for sex in ('m', 'f'):
	arm = bpy.data.objects[man['rig'][sex]]
	bob = bpy.data.objects[man['body'][sex]]
	if '--remake' in a:
		anims.make_all(arm, sex, body_ob=bob)
	ctxs[sex] = anims.use(arm, sex)
	print('CLIPCHECK ctx', sex, json.dumps(anims.manifest_pose(ctxs[sex])), flush=True)

res = {}
for sex in ('m', 'f'):
	arm = bpy.data.objects[man['rig'][sex]]
	bob = bpy.data.objects[man['body'][sex]]
	s = body.skeleton(sex)
	R, par, order = anims.rest_data(arm)
	ctx = anims.use(arm, sex)
	for name in CLIPS:
		fn, dur = anims.CLIPS[name]
		n = int(round(dur * anims.FPS))
		once = name in anims.ONCE
		row = {}
		feet, grips, mins = [], [], []
		for f in range(n + 1):
			t = f / n if once else (f % n) / n
			anims.use(arm, sex)
			p = fn(t, s)
			M = anims.fk(arm, p)
			pts = {}
			for sd in ('L', 'R'):
				fm = M[f'Foot_{sd}']
				# heel (below the ankle) and toe tip, in the foot's rest geometry
				ank = fm.translation
				toe = fm @ (R[f'Foot_{sd}'].inverted() @ Vector(tuple(s['toe'] * np.array([1 if sd == 'L' else -1, 1, 1]))))
				pts[sd] = (ank.copy(), toe)
			feet.append(pts)
			grips.append({sd: M[f'Hand_{sd}'] @ Vector(ctx['grip'][sd]) for sd in ('L', 'R')})
			if f == 0:
				first = {b: anims.local_quat(arm, b, p) for b in rig.BONES if b not in rig.HULL}
				first_loc = Vector(tuple(p.loc))
			if f == n:
				last = {b: anims.local_quat(arm, b, p) for b in rig.BONES if b not in rig.HULL}
				err = max(min((first[b] - last[b]).magnitude, (first[b] + last[b]).magnitude) for b in first)
				row['loop_err'] = round(float(err), 5) if not once else None
				row['loop_loc_err_mm'] = round((first_loc - Vector(tuple(p.loc))).length * 1000, 3) if not once else None
		# feet sliding: horizontal travel of each heel and toe over the clip
		if name in PLANTED:
			worst = 0.0
			for sd in ('L', 'R'):
				for k in (0, 1):
					P = np.array([[fp[sd][k].x, fp[sd][k].y] for fp in feet])
					worst = max(worst, float(np.linalg.norm(P - P.mean(axis=0), axis=1).max() * 2))
			row['feet_slide_cm'] = round(worst * 100, 2)
		if name in SEATED:
			# legs and hips against sit's at the same phase
			dev = 0.0
			for f in range(0, n + 1, 4):
				t = (f % n) / n
				pa, pb = anims.sit(t, s), fn(t, s)
				for b in LEGS + ['Hips']:
					qa, qb = anims.local_quat(arm, b, pa), anims.local_quat(arm, b, pb)
					dev = max(dev, min((qa - qb).magnitude, (qa + qb).magnitude))
				dev = max(dev, float(np.abs(np.array(pa.loc) - np.array(pb.loc)).max()))
			row['legs_vs_sit'] = round(dev, 6)
		if name == 'sitType':
			top, edge = anims.desk(ctx)
			z = [g[sd].z - top for g in grips for sd in ('L', 'R')]
			y = [g[sd].y - edge for g in grips for sd in ('L', 'R')]
			row['palm_over_desk_cm'] = [round(min(z) * 100, 2), round(max(z) * 100, 2)]
			row['palm_behind_edge_cm'] = round(-max(y) * 100, 2)
		if name == 'sitEat':
			top, edge = anims.desk(ctx)
			row['left_palm_over_table_cm'] = [round(min(g['L'].z - top for g in grips) * 100, 2), round(max(g['L'].z - top for g in grips) * 100, 2)]
		if name == 'lift':
			dz = [abs(g['L'].z - g['R'].z) for g in grips]
			gap = [(g['L'] - g['R']).length for g in grips]
			row['bar_level_cm'] = round(max(dz) * 100, 2)
			row['bar_gap_cm'] = [round(min(gap) * 100, 2), round(max(gap) * 100, 2)]
			row['bar_z'] = [round(min(g['L'].z for g in grips), 3), round(max(g['L'].z for g in grips), 3)]
		if name == 'ride':
			bx, by, bz = ctx['bars']
			row['hands_off_bars_cm'] = round(max((g[sd] - Vector((bx * (1 if sd == 'L' else -1), by, bz))).length for g in grips for sd in ('L', 'R')) * 100, 2)
		if name in ('salah', 'salahSit'):
			# the toes stay on their spot: the toe's middle (the ball the heel rises over), its travel over the floor
			# (the left foot is laid under the seat in julus, 6.5-7.95 s, and back)
			tr = {}
			for sd in ('L', 'R'):
				P = []
				for f in range(n + 1):
					t = f / n if once else (f % n) / n
					T_ = t * dur
					if sd == 'L' and name == 'salah' and 6.45 < T_ < 8.0:
						continue
					if sd == 'L' and name == 'salahSit':
						continue
					anims.use(arm, sex)
					M = anims.fk(arm, fn(t, s))
					q = anims.delta(M, R, f'Foot_{sd}')
					c = M[f'Foot_{sd}'].translation + q @ anims._toe(sd)
					P.append((c.x, c.y))
				if P:
					P = np.array(P)
					tr[sd] = round(float(np.linalg.norm(P - P[0], axis=1).max() * 100), 2)
			row['toe_travel_cm'] = tr
			if name == 'salah':
				ends = max(min((anims.local_quat(arm, b, fn(0.0, s)) - anims.local_quat(arm, b, fn(1.0, s))).magnitude, (anims.local_quat(arm, b, fn(0.0, s)) + anims.local_quat(arm, b, fn(1.0, s))).magnitude) for b in rig.BONES if b not in rig.HULL)
				row['ends_equal'] = round(float(ends), 5)
		if name == 'readSeated':
			# the book is rigid on the left hand (props.book): the right hand's grip must keep its place in the left
			# hand's frame (cm, the most it wanders)
			rel = []
			for f in range(0, n + 1, 2):
				anims.use(arm, sex)
				M = anims.fk(arm, fn((f % n) / n, s))
				rel.append(M['Hand_L'].inverted() @ (M['Hand_R'] @ Vector(ctx['grip']['R'])))
			P = np.array([v[:] for v in rel])
			row['book_hold_cm'] = round(float(np.linalg.norm(P - P.mean(axis=0), axis=1).max() * 100), 2)
		if name == 'sing':
			gap = [(g['L'] - g['R']).length for g in grips]
			# (met, the grip points cross: each is 1.2 cm off its palm)
			row['clap_gap_cm'] = [round(min(gap) * 100, 2), round(max(gap) * 100, 2)]
		if name in ('carry', 'carryWalk'):
			# the palms on the carton's sides: each grip point in the carton's frame (carried by the chest), cm: across from
			# its side face (1.2 = the palm on it), back from its middle, up from its bottom; and how far it wanders
			rel = {'L': [], 'R': []}
			tw = []
			for f in range(0, n + 1):
				t = (f % n) / n
				anims.use(arm, sex)
				p = fn(t, s)
				M = anims.fk(arm, p)
				T = anims.chest_carry(M)
				P = anims._carry_box()
				for sd in ('L', 'R'):
					g = T.inverted() @ (M[f'Hand_{sd}'] @ Vector(ctx['grip'][sd]))
					rel[sd].append(g - P)
				tw.append(anims.wrist_twist(p, 'L') + anims.wrist_twist(p, 'R'))
			hw = 0.5 * anims.CARRY_BOX[0]
			out = {}
			for sd in ('L', 'R'):
				Q = np.array([v[:] for v in rel[sd]])
				sg = 1 if sd == 'L' else -1
				out[sd] = {'in_from_side': round(float(hw - sg * Q[:, 0].mean()) * 100, 2), 'back': round(float(Q[:, 1].mean()) * 100, 2),
					'over_bottom': round(float(Q[:, 2].mean()) * 100, 2), 'wander': round(float(np.linalg.norm(Q - Q.mean(axis=0), axis=1).max()) * 100, 3)}
			row['palms_on_box_cm'] = out
			row['twist_deg'] = [round(float(np.abs(np.array(tw)[:, i]).max()), 1) for i in range(4)]
			if name == 'carryWalk':
				dev = 0.0
				for f in range(0, n + 1, 2):
					t = (f % n) / n
					pa, pb = anims.walk(t, s), fn(t, s)
					for b in LEGS + ['Hips']:
						qa, qb = anims.local_quat(arm, b, pa), anims.local_quat(arm, b, pb)
						dev = max(dev, min((qa - qb).magnitude, (qa + qb).magnitude))
					dev = max(dev, float(np.abs(np.array(pa.loc) - np.array(pb.loc)).max()))
				row['legs_vs_walk'] = round(dev, 6)
		if name == 'handOver':
			pa = anims.idle(0.0, s)
			ends = []
			for tt in (0.0, 1.0):
				pb = fn(tt, s)
				ends.append(round(float(max(min((anims.local_quat(arm, b, pa) - anims.local_quat(arm, b, pb)).magnitude, (anims.local_quat(arm, b, pa) + anims.local_quat(arm, b, pb)).magnitude) for b in rig.BONES if b not in rig.HULL)), 6))
			row['ends_vs_idle0'] = ends
			q = anims._hand_over_reach(s)
			M = anims.fk(arm, q)
			g = M['Hand_R'] @ Vector(ctx['grip']['R'])
			ch = M['Chest'].translation
			row['reach_cm'] = {'forward_of_chest': round(float(ch.y - g.y) * 100, 1), 'height': round(float(g.z) * 100, 1), 'chest_z': round(float(ch.z) * 100, 1)}
			R_, par_, ord_ = anims.rest_data(arm)
			d0, n0 = anims.palm0('R')
			pn = anims.delta(M, R_, 'Hand_R') @ n0
			row['palm_up'] = round(float(pn.z), 3)
			row['twist_deg'] = list(anims.wrist_twist(q, 'R'))
		if name == 'write':
			# the left palm under the board (its grip point in the board's frame: across, up the page, out of the face; cm) and
			# the right hand's grip over the face (cm, min and max), every frame
			L_, Rh = [], []
			tw = []
			for f in range(0, n + 1):
				t = (f % n) / n
				anims.use(arm, sex)
				p = fn(t, s)
				M = anims.fk(arm, p)
				k_ = ctx['height'] / 1.72
				c, ac, ou, up = anims._board_frame(M, k_)
				gl = M['Hand_L'] @ Vector(ctx['grip']['L']) - c
				gr = M['Hand_R'] @ Vector(ctx['grip']['R']) - c
				L_.append((gl.dot(ac), gl.dot(up), gl.dot(ou)))
				Rh.append(gr.dot(ou))
				tw.append(anims.wrist_twist(p, 'L') + anims.wrist_twist(p, 'R'))
			Lq = np.array(L_)
			row['board_left_palm_cm'] = {'at': [round(float(v) * 100, 2) for v in Lq.mean(axis=0)], 'wander': round(float(np.linalg.norm(Lq - Lq.mean(axis=0), axis=1).max()) * 100, 3)}
			row['right_over_face_cm'] = [round(float(min(Rh)) * 100, 2), round(float(max(Rh)) * 100, 2)]
			row['twist_deg'] = [round(float(np.abs(np.array(tw)[:, i]).max()), 1) for i in range(4)]
		if name == 'wake':
			pa, pb = anims.sleep(0.0, s), fn(0.0, s)
			pc = fn(1.0, s)
			e0 = max(min((anims.local_quat(arm, b, pa) - anims.local_quat(arm, b, pb)).magnitude, (anims.local_quat(arm, b, pa) + anims.local_quat(arm, b, pb)).magnitude) for b in rig.BONES if b not in rig.HULL)
			e1 = max(min((anims.local_quat(arm, b, pa) - anims.local_quat(arm, b, pc)).magnitude, (anims.local_quat(arm, b, pa) + anims.local_quat(arm, b, pc)).magnitude) for b in rig.BONES if b not in rig.HULL)
			row['ends_vs_sleep0'] = [round(float(e0), 6), round(float(e1), 6)]
		# the lowest point of the posed body (mesh), at four phases
		lows = []
		for ph in (0.0, 0.25, 0.5, 0.75):
			anims.pose_at(arm, sex, name, ph)
			bpy.context.view_layer.update()
			dg = bpy.context.evaluated_depsgraph_get()
			ev = bob.evaluated_get(dg)
			me = ev.to_mesh()
			lows.append(min(v.co.z for v in me.vertices))
			ev.to_mesh_clear()
		row['lowest_mm'] = [round(min(lows) * 1000, 1), round(max(lows) * 1000, 1)]
		res.setdefault(name, {})[sex] = row
		print('CLIPCHECK', name, sex, json.dumps(row), flush=True)
	for pb in arm.pose.bones:
		pb.rotation_quaternion = (1, 0, 0, 0)
		pb.location = (0, 0, 0)
if opt('--json'):
	json.dump({'ctx': {k: anims.manifest_pose(v) for k, v in ctxs.items()}, 'clips': res}, open(opt('--json'), 'w'), indent=1)

# ------------------------------------------------------------------ renders
if '--no-render' not in a:
	for ch in sc.collection.children:
		if ch.name.startswith('Japa_Kit') or ch.name in ('lineup',):
			ch.hide_render = True
			ch.hide_viewport = True
	stage = bpy.data.collections.new('clipcheck')
	sc.collection.children.link(stage)
	fl = bpy.data.meshes.new('cc_floor')
	fl.from_pydata([(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)])
	fo = bpy.data.objects.new('cc_floor', fl)
	stage.objects.link(fo)
	fo.data.materials.append(mu.material('cc_floor', mu.srgb('#d9d5cc'), rough=0.9))
	wood = mu.material('cc_wood', mu.srgb('#8a5a33'), rough=0.7)
	metal = mu.material('cc_metal', mu.srgb('#30343b'), rough=0.4, metal=0.6)
	cloth = mu.material('cc_bed', mu.srgb('#9fb7d9'), rough=0.9)

	def box(name, lo, hi, mat):
		me = bpy.data.meshes.new(name)
		x0, y0, z0 = lo
		x1, y1, z1 = hi
		v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
		f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
		me.from_pydata(v, [], f)
		ob = bpy.data.objects.new(name, me)
		ob.data.materials.append(mat)
		stage.objects.link(ob)
		return ob

	def bar(name, p0, p1, r, mat):
		bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r, depth=(p1 - p0).length)
		ob = bpy.context.active_object
		ob.name = name
		for c in list(ob.users_collection):
			c.objects.unlink(ob)
		stage.objects.link(ob)
		ob.location = (p0 + p1) / 2
		ob.rotation_mode = 'QUATERNION'
		ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference((p1 - p0).normalized())
		ob.data.materials.append(mat)
		return ob

	card = mu.material('cc_card', mu.srgb('#b5895a'), rough=0.8)
	paper = mu.material('cc_paper', mu.srgb('#f4f1ea'), rough=0.9)
	cupm = mu.material('cc_cup', mu.srgb('#e5e7eb'), rough=0.5)

	def oriented_box(name, centre, ax, ay, az, size, mat):
		"""a box of size (along ax, ay, az) centred at centre (world)"""
		me = bpy.data.meshes.new(name)
		v = []
		for sz in (-0.5, 0.5):
			for sy in (-0.5, 0.5):
				for sx in (-0.5, 0.5):
					v.append(centre + ax * (sx * size[0]) + ay * (sy * size[1]) + az * (sz * size[2]))
		f = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
		me.from_pydata([tuple(x) for x in v], [], f)
		ob = bpy.data.objects.new(name, me)
		ob.data.materials.append(mat)
		stage.objects.link(ob)
		return ob

	def work_props(name, r, sex, ph):
		"""stand-ins for the game's props where the manifest's holds put them: the carton, the clipboard, a cup"""
		out = []
		s_ = body.skeleton(sex)
		anims.use(r, sex)
		k_ = anims._CUR['ctx']['height'] / 1.72
		if name in ('carry', 'carryWalk'):
			M = anims.fk(r, anims.CLIPS[name][0](ph, s_))
			T = anims.chest_carry(M)
			cq = T.to_quaternion()
			bw, bh, bd = anims.CARRY_BOX
			ax, ay, az = cq @ Vector((1, 0, 0)), cq @ Vector((0, 0, 1)), cq @ Vector((0, -1, 0))
			out.append(oriented_box('carton', T @ anims._carry_box() + ay * (bh / 2), ax, ay, az, (bw, bh, bd), card))
		if name == 'write':
			M = anims.fk(r, anims.write(ph, s_))
			c, ac, ou, up = anims._board_frame(M, k_)
			bw, bl, bt = anims.BOARD
			out.append(oriented_box('board', c, ac, up, ou, (bw, bl, bt), wood))
			out.append(oriented_box('page', c + ou * (bt / 2 + 0.001), ac, up, ou, (bw - 0.02, bl - 0.05, 0.001), paper))
		if name == 'handOver':
			p_ = anims.hand_over(ph, s_)
			M = anims.fk(r, p_)
			Rr_, _, _ = anims.rest_data(r)
			d0, n0 = anims.palm0('R')
			hq = anims.delta(M, Rr_, 'Hand_R')
			yv = (hq @ n0).normalized()
			g = M['Hand_R'] @ Vector(anims._CUR['ctx']['grip']['R'])
			zv = hq @ d0
			zv = (zv - yv * zv.dot(yv)).normalized()
			out.append(oriented_box('cup', g - yv * 0.008 + yv * 0.045, yv.cross(zv), zv, yv, (0.075, 0.075, 0.09), cupm))
		return out

	preview.set_engine(sc, 'EEVEE')
	preview.studio(sc, strength=0.5, center=(0, 0, 1.0))
	sc.view_settings.view_transform = 'AgX'
	try:
		sc.eevee.taa_render_samples = 8
	except Exception:
		pass
	cam = preview.ensure_camera(sc)
	Rr = sc.render
	Rr.image_settings.file_format = 'JPEG'
	Rr.image_settings.quality = 90
	Rr.use_stamp = True
	for f in ('date', 'time', 'render_time', 'frame', 'frame_range', 'memory', 'hostname', 'camera', 'lens', 'scene', 'marker', 'filename', 'sequencer_strip'):
		try:
			setattr(Rr, 'use_stamp_' + f, False)
		except Exception:
			pass
	Rr.use_stamp_note = True
	Rr.stamp_font_size = 13
	looks = {'m': lineup.LOOKS[int(opt('--looks', '0,9').split(',')[0])][1], 'f': lineup.LOOKS[int(opt('--looks', '0,9').split(',')[1])][1]}
	rigs = {sx: (bpy.data.objects[man['rig'][sx]], bpy.data.objects[man['body'][sx]], bpy.data.collections[f'kit_{sx}'], bpy.data.objects[man['anchor'][sx]]) for sx in ('m', 'f')}
	tiles = []
	for sex in ('m', 'f'):
		r, shown = lineup.assemble(sc, man, rigs, looks[sex], 0.0, f'CC{sex}', clip=None, coll=stage)
		lift = r.location[2]
		ctx = anims.use(r, sex)
		s = body.skeleton(sex)
		for name in CLIPS:
			props = []
			top, edge = anims.desk(ctx)
			seat = ctx['seat_y']
			# (the root on the floor and the furniture where the manifest puts it in root space; shoes may
			# dip into the floor, the game lifts the root by the shoe's sole)
			if name in ('sit', 'sitEat', 'sitType'):
				props.append(box('chair', (-0.24, -ctx['seat_depth'], 0), (0.24, 0.22, seat), wood))
			if name in ('sitEat', 'sitType'):
				props.append(box('desk', (-0.5, edge - 0.6, top - 0.03), (0.5, edge, top), wood))
			if name in ('sleep', 'wake'):
				props.append(box('bed', (-0.5, -1.1, -0.3), (0.5, 1.1, 0.0), cloth))
			if name == 'ride':
				props.append(box('saddle', (-0.09, -0.25, ctx['ride_y'] - 0.1), (0.09, 0.28, ctx['ride_y']), metal))
				bx, by, bz = ctx['bars']
				props.append(bar('bars', Vector((-bx - 0.06, by, bz)), Vector((bx + 0.06, by, bz)), 0.014, metal))
			r.location = (0, 0, 0)
			for k, ph in enumerate((0.0, 0.25, 0.5, 0.75)):
				anims.pose_at(r, sex, name, ph)
				bpy.context.view_layer.update()
				lineup.set_correctives(r, shown, 1.0 if name in ('sit', 'sitEat', 'sitType', 'ride') else 0.0)
				bpy.context.view_layer.update()
				extra = work_props(name, r, sex, ph)
				if name == 'lift':
					M = {pb.name: r.matrix_world @ pb.matrix for pb in r.pose.bones}
					gl, gr = M['Hand_L'] @ Vector(ctx['grip']['L']), M['Hand_R'] @ Vector(ctx['grip']['R'])
					dv = (gl - gr).normalized()
					extra.append(bar('liftbar', gr - dv * 0.25, gl + dv * 0.25, 0.013, metal))
				for vn, d, tz, sc_ in (('34', (0.7, -1, 0.15), 0.85, 2.2), ('side', (1, 0, 0.08), 0.85, 2.2)):
					if name in ('sleep', 'wake'):
						d = (0.9, -0.6, 0.9) if vn == '34' else (1, 0, 0.35)
						tz = 0.2
					preview.aim(cam, (0, 0, tz * s['height'] / 1.72), d, 8.0, ortho=sc_)
					Rr.stamp_note_text = f'{name} {sex} t={ph}'
					Rr.resolution_x, Rr.resolution_y = 380, 420
					path = os.path.join(OUT, 'tiles', f'{name}_{sex}_{k}_{vn}.jpg')
					os.makedirs(os.path.dirname(path), exist_ok=True)
					Rr.filepath = path
					bpy.ops.render.render(write_still=True, scene=sc.name)
				for o in extra:
					bpy.data.objects.remove(o, do_unlink=True)
			for o in props:
				bpy.data.objects.remove(o, do_unlink=True)
			print('CLIPCHECK rendered', name, sex, round(time.time() - t0), 's', flush=True)
		for o in [r] + shown:
			o.hide_render = True
print('CLIPCHECK done', round(time.time() - t0), 's', flush=True)
