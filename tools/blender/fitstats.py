"""
Fit numbers for the clothes-placement QA pass (fitcheck.py renders the same looks and poses):

  poke   inner layers coming out through outer ones, per look and pose: a vertex of the inner layer
         (the visible skin, the bottom under a top, ...) whose outward ray misses the outer garment while
         its inward ray hits it within 6 cm is outside it (shows through)
  fold   faces of a garment turned inside out by the skinning (their posed normal points against the
         rest normal carried along by the vertices' blended bone transforms): the inside of the cloth
         showing, as dark wedges and notches

  Blender -b --factory-startup KIT.blend -P tools/blender/fitstats.py -- --man M.json --out stats.json [--looks 0,2]
"""
import sys, os, json, time
HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'blender')
sys.path.insert(0, HERE)
import importlib
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import body, meshutil, kitmats, rig, anims, lineup
for _m in (body, meshutil, kitmats, rig, anims, lineup):
	importlib.reload(_m)
mu = meshutil

a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def opt(k, d=None):
	return a[a.index(k) + 1] if k in a else d


ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
man = json.load(open(opt('--man', os.path.join(ROOT, 'static', 'models', 'characters', 'manifest.json'))))
sc = bpy.data.scenes['Japa_Characters']
POSES = {'idle': ('idle', 0.25), 'walk': ('walk', 0.25), 'danceA': ('dance', 0.125), 'danceB': ('dance', 0.625), 'sit': ('sit', 0.25), 'cheer': ('cheer', 0.25)}
rigs = {sex: (bpy.data.objects[man['rig'][sex]], bpy.data.objects[man['body'][sex]], bpy.data.collections[f'kit_{sex}'], bpy.data.objects[man['anchor'][sex]]) for sex in ('m', 'f')}
coll = bpy.data.collections.new('fitstats')
sc.collection.children.link(coll)


def evaluated(ob):
	"""world-space verts, triangles (as vertex triples), per-tri material index"""
	dg = bpy.context.evaluated_depsgraph_get()
	ev = ob.evaluated_get(dg)
	me = ev.to_mesh()
	me.calc_loop_triangles()
	V = np.array([ev.matrix_world @ v.co for v in me.vertices])
	T = np.array([t.vertices[:] for t in me.loop_triangles], dtype=np.int64).reshape(-1, 3)
	M = np.array([t.material_index for t in me.loop_triangles], dtype=np.int64)
	ev.to_mesh_clear()
	return V, T, M


def vnormals(V, T):
	N = np.zeros_like(V)
	fn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
	for k in range(3):
		np.add.at(N, T[:, k], fn)
	return N / np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]


def pokes(inner, outer, vis=None, reach=0.06):
	Vi, Ti, _ = inner
	Vo, To, _ = outer
	if not len(To) or not len(Ti):
		return 0, []
	bvh = BVHTree.FromPolygons(Vo.tolist(), To.tolist(), all_triangles=True)
	Ni = vnormals(Vi, Ti)
	idx = np.arange(len(Vi)) if vis is None else np.nonzero(vis)[0]
	out = []
	for i in idx:
		p = Vector(Vi[i])
		n = Vector(Ni[i])
		up = bvh.ray_cast(p + n * 0.0005, n, reach)
		if up[0] is not None:
			continue
		dn = bvh.ray_cast(p - n * 0.0005, -n, reach)
		if dn[0] is not None and dn[3] > 0.003:
			out.append(i)
	return len(out), Vi[out]


def folds(ob, V, T, Wb, mats):
	"""posed faces whose normal turned against the rest normal carried by the blended transform"""
	R = mu.verts_of(ob)
	me = ob.data
	# the rest shape with the shape keys as set (a corrective's draped lap is not a fold)
	if me.shape_keys:
		kb = me.shape_keys.key_blocks
		base = np.array([v.co[:] for v in kb[0].data])
		R = base.copy()
		for k in kb[1:]:
			if k.value:
				R += k.value * (np.array([v.co[:] for v in k.data]) - base)
	me.calc_loop_triangles()
	Tr = np.array([t.vertices[:] for t in me.loop_triangles], dtype=np.int64).reshape(-1, 3)
	if len(Tr) != len(T):
		return -1, 0.0, []
	n0 = np.cross(R[Tr[:, 1]] - R[Tr[:, 0]], R[Tr[:, 2]] - R[Tr[:, 0]])
	A = Wb[Tr].mean(axis=1)  # (nt, nb) mean weights of the face's verts
	Mb = np.einsum('tb,bij->tij', A, mats)[:, :3, :3]
	exp = np.einsum('tij,tj->ti', Mb, n0)
	n1 = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
	area = 0.5 * np.linalg.norm(n1, axis=1)
	bad = np.einsum('ij,ij->i', exp, n1) < 0
	cen = V[T[bad]].mean(axis=1) if bad.any() else np.zeros((0, 3))
	return int(bad.sum()), float(area[bad].sum() * 1e4), cen


def where(P, rig_ob, sex):
	"""rough body place of a point list (for the report)"""
	if not len(P):
		return {}
	s = body.skeleton(sex)
	L = np.array(rig_ob.matrix_world.inverted()) @ np.c_[P, np.ones(len(P))].T
	L = L[:3].T
	z = L[:, 2]
	band = np.select([z > s['chest'][2], z > s['hips'][2], z > s['hip'][2] - 0.15, z > s['knee'][2], True], ['chest', 'waist', 'hips', 'thigh', 'shin'])
	side = np.where(L[:, 1] < -0.03, 'front', np.where(L[:, 1] > 0.05, 'back', 'side'))
	out = {}
	for b, sd in zip(band, side):
		out[f'{b}-{sd}'] = out.get(f'{b}-{sd}', 0) + 1
	return dict(sorted(out.items(), key=lambda kv: -kv[1])[:4])


res = {}
sel = opt('--looks', 'all')
idx = list(range(len(lineup.LOOKS))) if sel == 'all' else [int(i) for i in sel.split(',')]
t0 = time.time()
for li in idx:
	name, look = lineup.LOOKS[li]
	L, top, shoes, hat, gele, board = lineup.resolve(look)
	sex = L['body']
	r, shown = lineup.assemble(sc, man, rigs, look, 0.0, f'S{li}', clip=None, coll=coll)
	by = {}
	for o in shown:
		nm = o.name.split('~')[0]
		if nm.startswith('body_'):
			by['body'] = o
		elif nm.startswith('top_'):
			by['top'] = o
		elif nm.startswith('bottom_'):
			by['bottom'] = o
	hidden = set()
	for k in [top, '' if top == 'dress' else L['bottom'], shoes]:
		hidden.update(man['hides'].get(k, []))
	# arms, hands and feet hang beside the cloth (a hand next to a skirt is not skin through it)
	reg_hidden = [i for i, rg in enumerate(man['regions']) if rg in hidden or rg in ('arm_top', 'arm_up', 'forearm', 'hand', 'foot')]
	res[name] = {}
	for pn, (clip, ph) in POSES.items():
		anims.pose_at(r, sex, clip, ph)
		bpy.context.view_layer.update()
		lineup.set_correctives(r, shown, 1.0 if clip == 'sit' else 0.0)
		bpy.context.view_layer.update()
		ev = {k: evaluated(o) for k, o in by.items()}
		row = {}
		# visible skin: verts of faces whose region is shown
		Vb, Tb, Mb = ev['body']
		vis = np.zeros(len(Vb), dtype=bool)
		vis[Tb[~np.isin(Mb, reg_hidden)].ravel()] = True
		bones = [r.pose.bones[b] for b in rig.BONES]
		mats = np.array([np.array(r.matrix_world @ pb.matrix @ r.data.bones[pb.name].matrix_local.inverted()) for pb in bones])
		pairs = []
		if 'top' in ev:
			pairs.append(('skin>top', 'body', 'top', vis))
		if 'bottom' in ev and top != 'dress':
			pairs.append(('skin>bottom', 'body', 'bottom', vis))
			if 'top' in ev:
				pairs.append(('bottom>top', 'bottom', 'top', None))
		for lbl, i_, o_, v_ in pairs:
			n, P = pokes(ev[i_], ev[o_], v_)
			row[lbl] = [n, where(P, r, sex)] if n else 0
		for k in ('top', 'bottom'):
			if k in by and not (k == 'bottom' and top == 'dress'):
				o = by[k]
				Wb = rig.weights_array(o)
				nb, area, cen = folds(o, ev[k][0], ev[k][1], Wb, mats)
				row[f'fold_{k}'] = [nb, round(area, 1), where(cen, r, sex)] if nb else 0
		res[name][pn] = row
	print(time.strftime('%H:%M:%S'), 'STATS', li, name, json.dumps(res[name]), flush=True)
	for o in [r] + shown:
		bpy.data.objects.remove(o, do_unlink=True)
json.dump(res, open(opt('--out', 'fitstats.json'), 'w'), indent=1)
print('STATS done', round(time.time() - t0), 's', flush=True)
