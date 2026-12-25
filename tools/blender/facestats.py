"""
Face and head numbers for the face pass (docs/SIM-SPEC.md §4.4), measured on a saved kit:

  head     triangles above the neck cut (people.py's head decimation region) and in the skin.head region,
           vertices round the head at eye height (the cross-section's corners; with and without the ears),
           the longest edge on the front of the face (within 60 degrees of the nose direction) and how many
           are over 2.2 cm, whether the body carries custom normals
  border   the head / torso_up border: its vertices are shared (welded) in the body mesh, and their custom
           normals agree on both sides (one normal per vertex)
  eyes     eyeball, iris, pupil and catchlight segment counts and triangles; lid line segments; lash line width
  hairline the front boundary of every hair shell (no hat): its largest gap off the head surface (mm)
  collars  every top that hides torso_up: the head / torso_up border vertices covered by the top, how close
           the top's neckline edge comes to them (overlap, cm) and how far the neckline stands off the skin (mm)
  tris     the dressed worst case (puffer, curls, full beard, glasses) and the heaviest lineup look

  Blender -b --factory-startup KIT.blend -P tools/blender/facestats.py -- --man manifest.json --out stats.json
"""
import sys, os, json, time
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'blender')
sys.path.insert(0, HERE)
import importlib
import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import body, meshutil, people
for _m in (body, meshutil, people):
	importlib.reload(_m)
mu = meshutil

a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def opt(k, d=None):
	return a[a.index(k) + 1] if k in a else d


ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
man = json.load(open(opt('--man', os.path.join(ROOT, 'static', 'models', 'characters', 'manifest.json'))))
HEAD = body.head_model()
out = {'head': {}, 'border': {}, 'eyes': {}, 'hairline': {}, 'collars': {}, 'tris': {}}


def tris_of(ob):
	me = ob.data
	me.calc_loop_triangles()
	T = np.array([t.vertices[:] for t in me.loop_triangles], dtype=np.int64).reshape(-1, 3)
	M = np.array([t.material_index for t in me.loop_triangles], dtype=np.int64)
	return T, M


def edges_of(T):
	E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
	E.sort(axis=1)
	return np.unique(E, axis=0)


# ------------------------------------------------------------------ head on each body
for sex in ('m', 'f'):
	ob = bpy.data.objects[man['body'][sex]]
	s = body.skeleton(sex)
	Vv = mu.verts_of(ob)
	T, M = tris_of(ob)
	C = Vv[T].mean(axis=1)
	reg = [m.name.split('.')[-1] if m else '' for m in ob.data.materials]
	ih, it = reg.index('head'), reg.index('torso_up')
	above = C[:, 2] > s['neck'][2] + 0.02
	E = edges_of(T)
	# (KIT_REV 12: the shipped head's frame, style.head_frame; a kit without the style stage keeps the build frame)
	o, hsc = np.array([0.0, 0.0, s['head_z']]), s['head_scale']
	if man.get('style'):
		import style
		o, hsc = style.head_frame(sex)
	# the eye-height cross-section: edges crossing the head-local origin's height on the head (not the arms)
	z0 = float(o[2])
	P, Q = Vv[E[:, 0]], Vv[E[:, 1]]
	cross = ((P[:, 2] - z0) * (Q[:, 2] - z0) < 0) & (np.abs(P[:, 0]) < 0.2) & (np.abs(Q[:, 0]) < 0.2)
	tt = (z0 - P[cross, 2]) / (Q[cross, 2] - P[cross, 2])
	X = P[cross] + (Q[cross] - P[cross]) * tt[:, None]
	ear_x = 0.086 * hsc
	ring_all = int(cross.sum())
	ring_noear = int((np.abs(X[:, 0]) < ear_x).sum())
	# front of the face: both ends above the neck cut, the midpoint within 60 degrees of -Y from the head origin
	mid = (P + Q) / 2
	d = mid - o
	cosang = -d[:, 1] / np.maximum(np.linalg.norm(d, axis=1), 1e-9)
	front = (cosang > np.cos(np.radians(60))) & (P[:, 2] > s['neck'][2] + 0.02) & (Q[:, 2] > s['neck'][2] + 0.02) & (np.abs(mid[:, 0]) < 0.2)
	L = np.linalg.norm(Q - P, axis=1)
	fl = L[front]
	out['head'][sex] = {
		'tris_above_neck_cut': int(above.sum()),
		'tris_skin_head': int((M == ih).sum()),
		'eye_ring_verts': ring_all, 'eye_ring_verts_no_ears': ring_noear,
		'front_edges': int(front.sum()), 'front_max_edge_cm': round(float(fl.max()) * 100, 2) if len(fl) else 0,
		'front_edges_over_2_2cm': int((fl > 0.022).sum()),
		'custom_normals': bool(ob.data.has_custom_normals),
		'body_tris': int(len(T)),
	}
	# the head / torso_up border: shared verts, one custom normal per vertex at them
	hv = np.zeros(len(Vv), dtype=bool)
	tv = np.zeros(len(Vv), dtype=bool)
	hv[T[M == ih].ravel()] = True
	tv[T[M == it].ravel()] = True
	bverts = np.nonzero(hv & tv)[0]
	me = ob.data
	Ln = np.array([c.vector[:] for c in me.corner_normals])
	lv = np.array([l.vertex_index for l in me.loops])
	spread = 0.0
	for vi in bverts:
		ns = Ln[lv == vi]
		if len(ns) > 1:
			spread = max(spread, float(np.degrees(np.arccos(np.clip((ns @ ns.T).min(), -1, 1)))))
	# positions: no other vertex sits on a border vertex (a split seam would leave a twin)
	from mathutils.kdtree import KDTree
	kd = KDTree(len(Vv))
	for i, p in enumerate(Vv):
		kd.insert(p, i)
	kd.balance()
	twins = sum(1 for vi in bverts for (_, j, dd) in kd.find_range(Vv[vi], 1e-5) if j != vi)
	out['border'][sex] = {'verts': int(len(bverts)), 'twins': int(twins), 'normal_spread_deg': round(spread, 3)}

	# collars: every top that hides torso_up
	bvh_body = BVHTree.FromPolygons(Vv.tolist(), T.tolist(), all_triangles=True)
	Nb = np.zeros_like(Vv)
	fn = np.cross(Vv[T[:, 1]] - Vv[T[:, 0]], Vv[T[:, 2]] - Vv[T[:, 0]])
	for k in range(3):
		np.add.at(Nb, T[:, k], fn)
	Nb /= np.maximum(np.linalg.norm(Nb, axis=1), 1e-12)[:, None]
	for top, v in man['tops'].items():
		if sex not in v or 'torso_up' not in man['hides'].get(top, []):
			continue
		tob = bpy.data.objects[v[sex]]
		Vt = mu.verts_of(tob)
		Tt, _ = tris_of(tob)
		bvh = BVHTree.FromPolygons(Vt.tolist(), Tt.tolist(), all_triangles=True)
		Et = np.concatenate([Tt[:, [0, 1]], Tt[:, [1, 2]], Tt[:, [2, 0]]])
		Et.sort(axis=1)
		uq, cnt = np.unique(Et, axis=0, return_counts=True)
		bnd = np.unique(uq[cnt == 1].ravel())
		# the neckline: boundary verts near the neck (above the shoulders' armpits, within 16 cm of the middle line)
		nk = bnd[(Vt[bnd, 2] > s['shoulder'][2] - 0.08) & (np.hypot(Vt[bnd, 0], Vt[bnd, 1] - 0.015) < 0.16)]
		covered, overlap = 0, 1.0
		for vi in bverts:
			p, n = Vector(Vv[vi]), Vector(Nb[vi])
			hit = bvh.ray_cast(p + n * 0.0003, n, 0.08)
			if hit[0] is not None:
				covered += 1
			if len(nk):
				overlap = min(overlap, float(np.linalg.norm(Vt[nk] - Vv[vi], axis=1).min()))
		stand = []
		for vi in nk:
			loc, nrm, idx, dist = bvh_body.find_nearest(Vector(Vt[vi]))
			if loc is not None:
				side = (Vector(Vt[vi]) - loc).dot(nrm)
				stand.append(dist if side >= 0 else -dist)
		stand = np.array(stand) if stand else np.zeros(1)
		out['collars'].setdefault(sex, {})[top] = {
			'border_covered': f'{covered}/{len(bverts)}', 'overlap_min_cm': round(overlap * 100, 2),
			'neckline_verts': int(len(nk)), 'standoff_min_mm': round(float(stand.min()) * 1000, 2), 'standoff_median_mm': round(float(np.median(stand)) * 1000, 2),
		}

# ------------------------------------------------------------------ eyes
def ring_segments(ob, mat_name):
	"""triangles and the most vertices on one ring (around the gaze) of the faces with that material"""
	me = ob.data
	T, M = tris_of(ob)
	names = [m.name.split('.')[0] if m else '' for m in me.materials]
	if mat_name not in names:
		return 0, 0
	k = names.index(mat_name)
	sel = T[M == k]
	return int(len(sel)), int(len(np.unique(sel.ravel())))


eyes = bpy.data.objects.get(man['face']['eyeballs'])
if eyes:
	Ve = mu.verts_of(eyes)
	T, M = tris_of(eyes)
	names = [m.name.split('.')[0] if m else '' for m in eyes.data.materials]
	per = {}
	for k, nm in enumerate(names):
		per[nm] = int((M == k).sum())
	out['eyes']['eyeballs'] = {'tris': int(len(T)), 'by_material': per, 'materials': names}
	# segments round the gaze: distinct angles of the white's vertices round the right eye's gaze axis
	c = body.EYE
	R = Ve[Ve[:, 0] > 0] - c
	ang = np.round(np.degrees(np.arctan2(R[:, 2], R[:, 0])) % 360, 1)
	out['eyes']['eyeball_angles_round_gaze'] = int(len(np.unique(ang)))
for shape, nm in man['face']['eyes'].items():
	ob = bpy.data.objects.get(nm)
	if ob:
		out['eyes'].setdefault('lids', {})[shape] = mu.tri_count(ob)

# ------------------------------------------------------------------ hairline (front view, no hat)
for hair, v in man['hair'].items():
	parts = v.get('full', []) if isinstance(v, dict) else []
	gap = 0.0
	n = 0
	for nm in parts:
		ob = bpy.data.objects.get(nm)
		if ob is None or ob.type != 'MESH':
			continue
		Vh = mu.verts_of(ob)
		Th, _ = tris_of(ob)
		if not len(Th):
			continue
		Eh = np.concatenate([Th[:, [0, 1]], Th[:, [1, 2]], Th[:, [2, 0]]])
		Eh.sort(axis=1)
		uq, cnt = np.unique(Eh, axis=0, return_counts=True)
		bnd = np.unique(uq[cnt == 1].ravel())
		P = Vh[bnd]
		# the front: on the forehead and temples, above the brows, seen from the front
		f = (P[:, 1] < -0.03) & (np.abs(P[:, 0]) < 0.075) & (P[:, 2] > 0.035) & (P[:, 2] < 0.12)
		if f.any():
			dd = HEAD.eval(P[f])
			gap = max(gap, float(dd.max()))
			n += int(f.sum())
	out['hairline'][hair] = {'front_edge_verts': n, 'max_gap_mm': round(gap * 1000, 2)}

# ------------------------------------------------------------------ triangles per dressed figure
tr = man['tris']


def t_of(sex, table, key):
	nm = man[table].get(key, {}).get(sex) if table != 'hats' else None
	return tr.get(sex, {}).get(nm, 0) if nm else 0


def head_t(names):
	return sum(tr['head'].get(n, 0) for n in names)


REG = {}
for _sx in ('m', 'f'):
	_ob = bpy.data.objects[man['body'][_sx]]
	_T, _M = tris_of(_ob)
	_names = [m.name.split('.')[-1] if m else '' for m in _ob.data.materials]
	REG[_sx] = {r: int((_M == i).sum()) for i, r in enumerate(_names)}
out['tris']['regions'] = REG


def dressed(sex, top, bottom, shoes, hair, hat='none', beard='none', glasses='noGlasses', eyes='round', jewel=None):
	# the body draws only the skin regions that show (character.ts)
	hidden = set()
	for k in (top, '' if top == 'dress' else bottom, shoes):
		hidden.update(man['hides'].get(k, []))
	t = sum(n for r, n in REG[sex].items() if r not in hidden)
	t += t_of(sex, 'tops', top) + (t_of(sex, 'bottoms', bottom) if top != 'dress' else 0) + t_of(sex, 'shoes', shoes)
	if jewel:
		t += t_of(sex, 'jewelry', jewel)
	hv = man['hair'].get(hair, {})
	hp = (hv.get('hats', {}).get(hat) or hv.get('hatted')) if hat != 'none' else hv.get('full')
	h = [man['face']['eyeballs'], man['face']['eyes'][eyes + ('_f' if sex == 'f' else '')], man['face']['brows']['bold'], man['face']['mouths']['grin']]
	h += hp or []
	if hat != 'none':
		h += man['hats'].get(hat, [])
	if beard != 'none':
		h += man['beards'].get(beard, [])
	if glasses != 'noGlasses':
		h += man['glasses'].get(glasses, [])
	return t + head_t(h)


worst = {}
for sex in ('m', 'f'):
	best = (0, None)
	for top in [k for k, v in man['tops'].items() if sex in v]:
		for bottom in [k for k, v in man['bottoms'].items() if sex in v]:
			for shoes in [k for k, v in man['shoes'].items() if sex in v]:
				for hair in ('curls', 'afro', 'locs', 'braids', 'long'):
					if hair not in man['hair']:
						continue
					for glasses in ('noGlasses',) + tuple(man['glasses'].keys()):
						t = dressed(sex, top, bottom, shoes, hair, beard='full' if sex == 'm' else 'none', glasses=glasses, jewel='rolex' if 'rolex' in man['jewelry'] else None)
						if t > best[0]:
							best = (t, f'{top}+{bottom}+{shoes}+{hair}+{glasses}')
	worst[sex] = best
out['tris']['worst_dressed'] = worst
out['tris']['puffer_curls_fullbeard_glasses'] = {sex: dressed(sex, 'puffer', 'joggers', 'boots', 'curls', beard='full' if sex == 'm' else 'none', glasses='round') for sex in ('m', 'f') if sex in man['tops'].get('puffer', {})}
out['tris']['head_kit_face'] = {'eyeballs': tr['head'].get(man['face']['eyeballs'], 0), 'lids_round': tr['head'].get(man['face']['eyes']['round'], 0)}
json.dump(out, open(opt('--out', 'facestats.json'), 'w'), indent=1)
print('FACESTATS', json.dumps(out['head']), json.dumps(out['border']), flush=True)
print('FACESTATS tris', json.dumps(out['tris']), flush=True)
print('FACESTATS done', flush=True)
