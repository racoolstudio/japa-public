"""
The two bodies: distance field -> surface nets -> region decimation -> relaxation onto the true
surface -> skin regions (one material slot each, so Three.js can hide what clothes cover) ->
face-shape morphs on the head -> armature with bone-heat weights.
"""
import hashlib
import os
import bpy
import numpy as np
from mathutils import Vector
import sdf
import body
from body import smoothstep
import rig
import meshutil as mu

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get('JAPA_CACHE', os.path.join(HERE, '..', '..', '.qa', 'chars', 'cache'))

REGIONS = ['head', 'torso_up', 'torso_low', 'pelvis', 'arm_top', 'arm_up', 'forearm', 'hand', 'thigh_up', 'thigh_low', 'shin', 'foot']


def src_hash(*extra):
	h = hashlib.sha1()
	for f in ('sdf.py', 'body.py'):
		h.update(open(os.path.join(HERE, f), 'rb').read())
	for e in extra:
		h.update(repr(e).encode())
	return h.hexdigest()[:16]


def cached_mesh(key, make):
	"""dense meshes are slow to grid; keep them keyed by the source that made them"""
	os.makedirs(CACHE, exist_ok=True)
	path = os.path.join(CACHE, key + '.npz')
	if os.path.exists(path) and not os.environ.get('JAPA_NOCACHE'):
		d = np.load(path)
		return d['V'], d['Q']
	V, Q = make()
	np.savez_compressed(path, V=V, Q=Q)
	return V, Q


def classify(sex, C):
	"""region index per point (face centres)"""
	s = body.skeleton(sex)
	x, y, z = C[:, 0], C[:, 1], C[:, 2]
	ax = np.abs(x)
	R = np.full(len(C), REGIONS.index('torso_low'))
	sh, wr, el = s['shoulder'], s['wrist'], s['elbow']
	d = s['arm_dir']
	q = np.stack([ax, y, z], axis=1) - sh
	t = q @ d
	radial = np.linalg.norm(q - np.outer(t, d), axis=1)
	ua = np.linalg.norm(el - sh)
	fa = np.linalg.norm(wr - el)
	is_arm = (t > -0.01) & (radial < 0.085) & (ax > sh[0] - 0.035)
	hip = s['hip']
	crotch = hip[2] - 0.075
	leg = z < crotch
	R[(z >= s['chest'][2] - 0.075)] = REGIONS.index('torso_up')
	R[(z < s['hips'][2] + 0.035)] = REGIONS.index('pelvis')
	mid = (hip[2] + s['knee'][2]) / 2
	R[leg] = REGIONS.index('thigh_up')
	R[leg & (z < mid)] = REGIONS.index('thigh_low')
	R[leg & (z < s['knee'][2] + 0.01)] = REGIONS.index('shin')
	# (below the lowest shoe collar, the loafers', and lower still at the front: above it, the gap between the
	# shin's edge and a low collar showed the inside of the shoe as white spikes)
	R[leg & (z < s['ankle'][2] - 0.022 - 0.03 * smoothstep(0.0, -0.1, y))] = REGIONS.index('foot')
	R[is_arm] = REGIONS.index('arm_top')
	R[is_arm & (t > 0.12)] = REGIONS.index('arm_up')
	R[is_arm & (t > ua)] = REGIONS.index('forearm')
	R[is_arm & (t > ua + fa - 0.005)] = REGIONS.index('hand')
	# the head region (never hidden) takes in the neck, the base of the neck and the shoulders' tops down to a
	# level line (head_border) more than a centimetre under every neckline of the tops that hide torso_up (the
	# dress's scoop is the lowest): told apart by the old radius round the neck, its border wandered up the
	# side of the neck above a tee's collar and showed the clear colour through the gap (the neck seam). Only as far
	# out as its border loop is cut (cut_regions, |x| < xa): further out, over the shoulders' tops, its big
	# triangles reached the shoulder joints, and never hidden, their corners came through every top's shoulders
	# with the arms up (fitstats cheer skin>top)
	R[~is_arm & (z > head_border(s, y, x)) & (ax < sh[0] - 0.035)] = REGIONS.index('head')
	return R


def head_border(s, y, x=None):
	"""the height of the head region's lower border (an edge loop, cut_regions): 7 cm under the neck bone in front
	(the dress's scoop is the lowest neckline), and behind and towards the shoulders up at about 1.2 cm under the
	lowest neckline there (the man's tee at the back, the woman's tee and dress): lower there, the skin of the upper
	back and the chest's sides, drawn under the tops, came through them with the arms up"""
	level = s['neck'][2] + (-0.008 if s['height'] > 1.7 else -0.023)
	base = s['neck'][2] - 0.07
	z = base + (level - base) * smoothstep(-0.02, 0.07, y)
	if x is not None:
		z = z + np.maximum(level - z, 0.0) * smoothstep(0.07, 0.11, np.abs(x))
	return z


def cut_regions(ob, sex, head=True):
	"""edge loops along the skin regions' borders on the legs (classify cuts there): a
	region told apart by its faces' centres alone had a zigzag edge, and where a garment hides the region
	above, its triangles stood up as spikes (seated, through a wrapper's lap at the knee; under a lifted
	hem, a torn-looking edge)"""
	s = body.skeleton(sex)
	hip = s['hip']
	# (the two that show: mid-thigh under short hems, the knee under long ones; each loop costs ~70 triangles)
	planes = [(hip[2] + s['knee'][2]) / 2, s['knee'][2] + 0.01]
	for z0 in planes:
		mu.cut_by_mask(ob, lambda P, z0=z0: np.where(np.abs(P[:, 0]) < 0.25, P[:, 2] - z0, 1.0), delete=False)
	# and the head region's border round the chest and back, up to where the arms begin
	# (beside it the mask stays negative: +1 there flipped its sign all down the torso's and the thighs' sides at
	# |x| = xa, and cut a loop there that changed the whole body below the neck)
	xa = s['shoulder'][0] - 0.035
	if head:
		mu.cut_by_mask(ob, lambda P: np.where(np.abs(P[:, 0]) < xa, P[:, 2] - head_border(s, P[:, 1], P[:, 0]), -1.0), delete=False)
	mu.triangulate(ob)


def legacy_body(ob, sex):
	"""a copy of the body as the 10 Oct kit had it (this decimation and the leg loops; no head made finer, no head
	border loop), in the hidden collection kit_legacy: the bone-heat weights are worked out on it and copied onto the
	body (copy_weights), and every garment takes its weights from it (rig.transfer_weights, garments.transfer_raw:
	ob['weights_src']). Worked out on the body itself, the new head and the border loop changed the heat weights all
	over the torso and the legs, and the clothes' from them (shoulder and neck weights 0.25-0.32 apart, the robes'
	and the iro's seated fit worse: .qa/sim/E2)"""
	lg = ob.copy()
	lg.data = ob.data.copy()
	lg.name = lg.data.name = ob.name + '_legacy'
	c = bpy.data.collections.get('kit_legacy')
	if c is None:
		c = bpy.data.collections.new('kit_legacy')
		parent = bpy.data.collections.get('Japa_Kit')
		(parent.children if parent else bpy.context.scene.collection.children).link(c)
	c.objects.link(lg)
	cut_regions(lg, sex, head=False)
	return lg


def copy_weights(src, dst):
	"""src's vertex groups onto dst: a vertex at the same place takes src's weights as they are, any other the
	weights interpolated over the nearest src triangle (at most 4, none under 0.01, normalised)"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	Vs, Vd = mu.verts_of(src), mu.verts_of(dst)
	names = [g.name for g in src.vertex_groups]
	Ws = np.zeros((len(Vs), len(names)))
	for v in src.data.vertices:
		for g in v.groups:
			Ws[v.index, g.group] = g.weight
	key = {tuple(k): i for i, k in enumerate(np.round(Vs * 1e6).astype(np.int64).tolist())}
	src.data.calc_loop_triangles()
	T = np.array([t.vertices[:] for t in src.data.loop_triangles])
	bvh = BVHTree.FromPolygons(Vs.tolist(), T.tolist(), all_triangles=True)
	W = np.zeros((len(Vd), len(names)))
	exact = np.zeros(len(Vd), dtype=bool)
	for i, k in enumerate(np.round(Vd * 1e6).astype(np.int64).tolist()):
		j = key.get(tuple(k))
		if j is not None:
			W[i] = Ws[j]
			exact[i] = True
			continue
		loc, _, fi, _ = bvh.find_nearest(Vector(Vd[i]))
		a, b, c = T[fi]
		A, B, C = Vs[a], Vs[b], Vs[c]
		v0, v1, v2 = B - A, C - A, np.array(loc[:]) - A
		d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
		den = max(d00 * d11 - d01 * d01, 1e-18)
		bv = (d11 * d20 - d01 * d21) / den
		bw = (d00 * d21 - d01 * d20) / den
		bary = np.clip(np.array([1 - bv - bw, bv, bw]), 0, None)
		bary /= max(bary.sum(), 1e-12)
		W[i] = bary @ Ws[[a, b, c]]
	R = W[~exact]
	order = np.argsort(-R, axis=1)
	keep = np.zeros_like(R, dtype=bool)
	keep[np.arange(len(R))[:, None], order[:, :4]] = True
	R = np.where(keep & (R >= 0.01), R, 0.0)
	W[~exact] = R / np.maximum(R.sum(axis=1, keepdims=True), 1e-12)
	for g in list(dst.vertex_groups):
		dst.vertex_groups.remove(g)
	groups = [dst.vertex_groups.new(name=n) for n in names]
	for j, g in enumerate(groups):
		for i in np.nonzero(W[:, j] > 0)[0]:
			g.add([int(i)], float(W[i, j]), 'REPLACE')
	print('body weights copied from', src.name, int(exact.sum()), 'verts as they are,', int((~exact).sum()), 'interpolated', flush=True)


# the front of the face: within FACE_DEG of the nose direction from the head's origin (between the ears at eye
# height), above the neck cut. Its long edges are split onto the surface (FACE_EDGE): the collapse left 4-6 cm
# triangles on the cheeks and forehead, and the toon ramp drew their facets (docs/SIM-SPEC.md §4.4: no edge over
# 2.2 cm within 60 degrees of the nose). (A decimation budget of its own put a seam over the temples and the jaw,
# which folded)
FACE_DEG = 64.0
FACE_EDGE = 0.0214
# the head's decimation region starts this far above the neck bone
HEAD_CUT = 0.02


def face_front(s, C, deg=FACE_DEG):
	o = np.array([0.0, 0.0, s['head_z']])
	d = C - o
	cos = -d[:, 1] / np.maximum(np.linalg.norm(d, axis=1), 1e-9)
	return (cos > np.cos(np.radians(deg))) & (C[:, 2] > s['neck'][2] + 0.02)


def split_long(ob, M, sel, lmax, rounds=8, measure=None):
	"""splits the edges longer than lmax whose middles are in sel(points) and puts the new vertices on the
	field M (a few rounds: the triangulated halves can still be long); measure: a map the lengths are measured
	after (the shipped head: style.body_map)"""
	import bmesh
	for _ in range(rounds):
		bm = bmesh.new()
		bm.from_mesh(ob.data)
		E = list(bm.edges)
		mids = np.array([((e.verts[0].co + e.verts[1].co) * 0.5)[:] for e in E])
		if measure is None:
			L = np.array([e.calc_length() for e in E])
		else:
			A_ = measure(np.array([e.verts[0].co[:] for e in E]))
			B_ = measure(np.array([e.verts[1].co[:] for e in E]))
			L = np.linalg.norm(A_ - B_, axis=1)
		hit = sel(mids) & (L > lmax)
		bad = [e for e, k in zip(E, hit) if k]
		if not bad:
			bm.free()
			return
		res = bmesh.ops.subdivide_edges(bm, edges=bad, cuts=1, use_grid_fill=False)
		newv = [g for g in res['geom_inner'] if isinstance(g, bmesh.types.BMVert)]
		bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method='BEAUTY', ngon_method='BEAUTY')
		if newv:
			P0 = np.array([v.co[:] for v in newv])
			P = M.project(P0, iters=2, eps=0.0004)
			# (no more than 1.2 mm off the chord: near the nostrils the nearest surface is inside a nostril,
			# and a split edge across the nose stood a spike down into it)
			D = P - P0
			n = np.linalg.norm(D, axis=1)
			P = P0 + D * np.minimum(1.0, 0.0012 / np.maximum(n, 1e-9))[:, None]
			for v, p in zip(newv, P):
				v.co = p
				if abs(v.co.x) < 1e-5:
					v.co.x = 0.0
		bm.to_mesh(ob.data)
		bm.free()
		ob.data.update()


# the head after the body's decimation, touching nothing below the neck less 2 cm: moved from the decimated 10 Oct
# head onto the shipped smooth one (body.head_model; blended in over the 5 cm round the neck bone, where the two
# fields part by 1-3 mm), evened out (relaxed with the body below pinned), its long edges split onto the surface
# (FACE_EDGE on the front of the face and down the cheeks and the jaw, HEAD_EDGE on the rest of the head), its folds
# undone. (Decimated on a bigger budget instead, the whole body came out different and every garment's fit with it:
# the iro's seated lap stood out in flaps)
HEAD_EDGE = 0.033


def head_fine(s, C):
	"""where the head gets FACE_EDGE: the front of the face (face_front) and the cheeks and the jaw down the sides of
	the face under the eyes (the face's outline from the front and in 3/4: on HEAD_EDGE the jaw drew a polygon)"""
	L = (C - np.array([0.0, 0.0, s['head_z']])) / s['head_scale']
	side = (L[:, 2] < -0.01) & (L[:, 1] < 0.03) & (C[:, 2] > s['neck'][2] + HEAD_CUT)
	return face_front(s, C, FACE_DEG - 2) | side


def onto_head(ob, M, s):
	"""the vertices above the neck less 2 cm moved onto M (the shipped head), fully from 3 cm above the neck bone"""
	nz = s['neck'][2]
	Vd = mu.verts_of(ob)
	w = smoothstep(nz - 0.02, nz + 0.03, Vd[:, 2])
	sel = w > 0
	P = M.project(Vd[sel], iters=4, eps=0.0004)
	Vd[sel] += (P - Vd[sel]) * w[sel, None]
	Vd[np.abs(Vd[:, 0]) < 1e-6, 0] = 0.0
	mu.set_verts(ob, Vd)
	return int(sel.sum())


def refine_head(ob, M, s, is_head):
	project = lambda P: M.project(P, iters=1, eps=0.0004)
	moved = onto_head(ob, M, s)
	fine = lambda c: head_fine(s, c)
	rest = lambda c: is_head(c) & ~head_fine(s, c) & (c[:, 2] > s['neck'][2] + HEAD_CUT + 0.02)
	n0 = mu.tri_count(ob)
	Vd = mu.verts_of(ob)
	mu.relax(ob, project, iters=6, lam=0.5, pin=~is_head(Vd))
	for _ in range(2):
		split_long(ob, M, fine, FACE_EDGE)
		split_long(ob, M, rest, HEAD_EDGE)
		Vd = mu.verts_of(ob)
		mu.relax(ob, project, iters=3, lam=0.4, pin=~is_head(Vd))
	split_long(ob, M, fine, FACE_EDGE)
	# (KIT_REV 12) and as long on the shipped head: style A's eye warp stretches the skin round the eyes (to 2.35 cm)
	import style
	split_long(ob, M, fine, FACE_EDGE, measure=lambda P: style.body_map(P, sex_of(s)))
	print('body head onto the smooth head', moved, 'verts; refined', n0, '->', mu.tri_count(ob), 'triangles', flush=True)
	Vd = mu.verts_of(ob)
	left = mu.untangle(ob, M, iters=20, pin=~is_head(Vd))
	print('body head folded faces left', left, flush=True)


def build_body(sex, coll, h=0.003, budget=(0, 1240, 330, 1200)):
	"""budget: triangles for the front of the face (0: none of its own), the head, a hand, the rest of the body (the
	decimation the 10 Oct kit was built with: the body below the neck comes out exactly as it did, so every garment
	fitted to it does too). The head is then made finer on its own (refine_head)"""
	m = sex == 'm'
	s = body.skeleton(sex)
	M = body.body_model(sex)
	# meshed, decimated, relaxed and untangled on the 10 Oct field (its head the old one, body.head_model_v1): the
	# body below the neck comes out exactly as before, and every garment's fit and weights with it. The head is
	# then moved onto the shipped smooth head and made finer on its own (refine_head)
	Md = body.body_model(sex, legacy_head=True)
	lo, hi = Md.bounds()
	key = f'body_{sex}_v1_{src_hash(sex, h)}'

	def make():
		F, origin = Md.grid(lo - 0.01, hi + 0.01, h)
		V, Q = sdf.surface_nets(F, origin, h)
		V[np.abs(V[:, 0]) < 1e-5, 0] = 0.0
		return V, Q
	V, Q = cached_mesh(key, make)
	ob = mu.mesh_from_arrays(f'body_{sex}', V, Q, coll)
	hz = s['head_z']
	wx = abs(s['wrist'][0]) - 0.012
	is_hand = lambda c: (np.abs(c[:, 0]) > wx) & (c[:, 2] < s['wrist'][2] + 0.03) & (c[:, 2] > 0.45)
	is_head = lambda c: c[:, 2] > s['neck'][2] + HEAD_CUT
	is_face = lambda c: face_front(s, c)
	# (budget[0] = 0: the whole head on one budget; a seam between the face's and the rest of the head's
	# decimation ran over the temples and the jaw and folded there)
	heads = [(is_face, budget[0]), (lambda c: is_head(c) & ~is_face(c), budget[1])] if budget[0] > 0 else [(is_head, budget[1])]
	mu.decimate_by_region(ob, heads + [
		(is_hand, budget[2] * 2),
		(lambda c: ~is_head(c) & ~is_hand(c), budget[3]),
	], total=budget[0] + budget[1] + 2 * budget[2] + budget[3])
	mu.triangulate(ob)
	project = lambda P: Md.project(P, iters=1, eps=0.0004)
	if not os.environ.get('JAPA_NORELAX'):
		Vd = mu.verts_of(ob)
		pin = is_hand(Vd) if not os.environ.get('JAPA_RELAX_HANDS') else None
		mu.relax(ob, project, iters=10, lam=0.55, pin=pin)
	# the seams between decimation regions (neck base, wrists) fold over: unfold them
	Vd = mu.verts_of(ob)
	fingers = (np.abs(Vd[:, 0]) > abs(s['wrist'][0]) + 0.03) & (Vd[:, 2] < s['wrist'][2] + 0.03)
	left = mu.untangle(ob, Md, iters=40, pin=fingers)
	print('body', sex, 'folded faces left', left, flush=True)
	legacy = legacy_body(ob, sex)
	refine_head(ob, M, s, is_head)
	cut_regions(ob, sex)
	# (a cut can leave a degenerate edge: the glTF exporter validates the mesh in place and warned that body_m was
	# not valid; fixed here, before the regions, normals and weights are made)
	if ob.data.validate(verbose=True, clean_customdata=False):
		print('body', sex, 'mesh validated: fixed', flush=True)
	mu.shade_smooth(ob)
	# skin regions
	skin_mats = [mu.material(f'skin.{r}', (0.8, 0.8, 0.8, 1), rough=0.55) for r in REGIONS]
	mu.assign_material_by(ob, skin_mats, lambda C: classify(sex, C))
	# (the 10 Oct copy gets the regions too: the clothes are fitted to it, and some keep off given skin regions)
	mu.assign_material_by(legacy, skin_mats, lambda C: classify(sex, C))
	# the index parted from the middle finger (KIT_REV 9: the rig's Index_* bone moves it alone)
	part_index(ob, sex)
	# face shapes as shape keys (head region only)
	add_face_keys(ob, s)
	smooth_normals(ob, M, is_hand, s)
	ob['weights_src'] = legacy.name
	return ob, M, legacy


def smooth_normals(ob, M, is_hand, s=None):
	"""custom normals from the distance field's gradient: the decimated surface-nets mesh shades
	lumpy and faceted (cheeks, jaw) with its own normals, the field's are the true smooth surface.
	The fingers keep the mesh's (the field's creases between them are finer than the mesh)"""
	Vd = mu.verts_of(ob)
	Ng = mu.vertex_normals(ob)
	G = M.grad(Vd)
	G /= np.maximum(np.linalg.norm(G, axis=1), 1e-9)[:, None]
	eyes_near = np.zeros(len(Vd), dtype=bool)
	if s is not None:
		# round the eyes, the gradient of the face without its sockets: the sockets' bowls (behind the lids, but their
		# rims show round them) shaded as bowls, light under each eye and dark over it; with the face's own normals
		# the skin and the lids running under it shade as one (face.lid_normals does the same)
		hs = s['head_scale']
		o = np.array([0.0, 0.0, s['head_z']])
		d = np.full(len(Vd), np.inf)
		for side in (1, -1):
			d = np.minimum(d, np.linalg.norm(Vd - (o + body.EYE * np.array([side, 1, 1]) * hs), axis=1) / hs)
		w = smoothstep(body.EYE_R + 0.016, body.EYE_R + 0.009, d)
		near = w > 0
		eyes_near = near
		if near.any():
			Gs = body.body_model(sex_of(s), sockets=False).grad(Vd[near])
			Gs /= np.maximum(np.linalg.norm(Gs, axis=1), 1e-9)[:, None]
			Gn = G[near] * (1 - w[near, None]) + Gs * w[near, None]
			G[near] = Gn / np.maximum(np.linalg.norm(Gn, axis=1), 1e-9)[:, None]
			print('body normals round the eyes from the face without sockets on', int(near.sum()), 'verts', flush=True)
	# (round the eyes the mesh's own normal is the socket's, so the check against it does not apply there)
	ok = (((G * Ng).sum(axis=1) > 0.35) | eyes_near) & ~is_hand(Vd)
	N = np.where(ok[:, None], G, Ng)
	N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
	ob.data.normals_split_custom_set_from_vertices([tuple(n) for n in N])
	print('body normals from the field on', int(ok.sum()), 'of', len(N), 'verts', flush=True)


def _seg_dist(P, a, b):
	ab = b - a
	t = np.clip(((P - a) @ ab) / max(float(ab @ ab), 1e-12), 0.0, 1.0)
	return np.linalg.norm(P - (a + t[:, None] * ab[None, :]), axis=1)


def _finger_dists(P, s, side):
	"""distances from points to the index's chain and to the nearest of the other three fingers' chains, and how far
	past the knuckles along the hand they are"""
	sc = s['hand_scale']
	wr, d, n = body.hand_frame(s, side)
	ch = [body.finger_chain(wr, d, n, sc, i) for i in range(4)]
	dist = [np.minimum(_seg_dist(P, c[0], c[1]), _seg_dist(P, c[1], c[2])) for c in ch]
	knuck = wr + d * 0.094 * sc
	return dist[0], np.min(dist[1:], axis=0), (P - knuck) @ d


def part_index(ob, sex):
	"""parts the index from the middle finger in the mesh: the fingers are one surface held together (body.hand), so
	the faces past the knuckles are told apart by the nearest finger (the index or one of the other three), the edges
	between the index's faces and the others' are split from the knuckle round the tip and back to the knuckle, and
	each side's opening is closed with a flat cap (inside the hand while the fingers are together; the index's inner
	side when it moves alone). The index's vertices are kept in ob['index_verts'] and the other fingers' in
	ob['finger_verts'] (finger_weights). A seam that is not one simple path is left alone (logged)"""
	import bmesh
	s = body.skeleton(sex)
	sc = s['hand_scale']
	me = ob.data
	hand_slot = next((i for i, m_ in enumerate(me.materials) if m_ is not None and m_.name == 'skin.hand'), None)
	bm = bmesh.new()
	bm.from_mesh(me)
	tag_i, tag_o = set(), set()
	for side in (1, -1):
		faces = [f for f in bm.faces if side * f.calc_center_median().x > abs(s['wrist'][0]) and (hand_slot is None or f.material_index == hand_slot)]
		if not faces:
			continue
		C = np.array([f.calc_center_median()[:] for f in faces])
		dI, dO, proj = _finger_dists(C, s, side)
		on = proj > 0.008 * sc
		fi = [f for f, k in zip(faces, on & (dI < dO) & (dI < 0.02 * sc)) if k]
		fo = [f for f, k in zip(faces, on & (dO <= dI) & (dO < 0.02 * sc)) if k]
		si, so = set(fi), set(fo)
		seam = [e for e in bm.edges if len(e.link_faces) == 2 and ((e.link_faces[0] in si and e.link_faces[1] in so) or (e.link_faces[1] in si and e.link_faces[0] in so))]
		# one simple path: every vertex on it in at most two of its edges, two ends
		deg = {}
		for e in seam:
			for v in e.verts:
				deg[v] = deg.get(v, 0) + 1
		ends = [v for v, k in deg.items() if k == 1]
		if not seam or any(k > 2 for k in deg.values()) or len(ends) != 2:
			print('body', sex, 'index not parted: the seam is', len(seam), 'edges with', len(ends), 'ends', flush=True)
			tag_i.update(v for f in fi for v in f.verts)
			tag_o.update(v for f in fo for v in f.verts)
			continue
		bmesh.ops.split_edges(bm, edges=seam)
		axis_i = body.finger_chain(*body.hand_frame(s, side), sc, 0)
		axis_o = body.finger_chain(*body.hand_frame(s, side), sc, 1)
		for group, own, other in ((si, axis_i, axis_o), (so, axis_o, axis_i)):
			# this side's opening: its faces' boundary edges, end to end
			bnd = [e for f in group for e in f.edges if e.is_boundary]
			adj = {}
			for e in bnd:
				a_, b_ = e.verts
				adj.setdefault(a_, []).append(b_)
				adj.setdefault(b_, []).append(a_)
			start = next((v for v, nb in adj.items() if len(nb) == 1), None)
			if start is None:
				continue
			chain, prev, cur = [start], None, start
			while True:
				nxt = [v for v in adj[cur] if v is not prev]
				if not nxt:
					break
				prev, cur = cur, nxt[0]
				if cur in chain:
					break
				chain.append(cur)
			if len(chain) < 3:
				continue
			cap = bm.faces.new(chain)
			if hand_slot is not None:
				cap.material_index = hand_slot
			cap.smooth = True
			# facing away from its own finger, towards the other
			cen = np.array(cap.calc_center_median()[:])
			mid = (own[0] + own[1]) / 2
			if np.dot(np.array(cap.normal[:]), cen - mid) < 0:
				cap.normal_flip()
			res = bmesh.ops.triangulate(bm, faces=[cap], quad_method='BEAUTY', ngon_method='BEAUTY')
		tag_i.update(v for f in fi for v in f.verts)
		tag_o.update(v for f in fo for v in f.verts)
		print('body', sex, 'index parted on side', side, ':', len(seam), 'seam edges,', len(fi), 'index faces,', len(fo), 'others', flush=True)
	bm.verts.index_update()
	ob['index_verts'] = sorted(v.index for v in tag_i)
	ob['finger_verts'] = sorted(v.index for v in tag_o - tag_i)
	bm.to_mesh(me)
	bm.free()
	me.update()


def finger_weights(ob, sex):
	"""the finger bones' share (the bone heat gives them none, rig.skin_auto): the index's vertices (part_index) to
	Index_*, the other three fingers' to Fingers_*, coming in over the knuckles; the rest stays with the hand. Only the
	fingers' vertices change, so the body's other weights stay KIT_REV 8's"""
	s = body.skeleton(sex)
	sc = s['hand_scale']
	V = mu.verts_of(ob)
	idx = set(ob.get('index_verts', []))
	oth = set(ob.get('finger_verts', []))
	if not idx and not oth:
		return
	groups = {g.name: g for g in ob.vertex_groups}
	for sfx, side in (('L', 1), ('R', -1)):
		hg = groups.get(f'Hand_{sfx}')
		if hg is None:
			continue
		gi = groups.get(f'Index_{sfx}') or ob.vertex_groups.new(name=f'Index_{sfx}')
		gf = groups.get(f'Fingers_{sfx}') or ob.vertex_groups.new(name=f'Fingers_{sfx}')
		_, _, proj = _finger_dists(V, s, side)
		ramp = smoothstep(-0.006 * sc, 0.016 * sc, proj)
		n = 0
		for v in ob.data.vertices:
			if side * V[v.index, 0] <= 0 or (v.index not in idx and v.index not in oth):
				continue
			h = next((g.weight for g in v.groups if g.group == hg.index), 0.0)
			w = float(ramp[v.index]) * h
			if w < 0.01:
				continue
			hg.add([v.index], h - w, 'REPLACE')
			(gi if v.index in idx else gf).add([v.index], w, 'REPLACE')
			n += 1
		print('body', sex, 'finger weights', sfx, n, 'verts', flush=True)


def sex_of(s):
	return 'm' if s['height'] > 1.7 else 'f'


def add_face_keys(ob, s, origin=None, scale=None):
	"""face_oval / face_square shape keys from the face field (head-local in, world out)"""
	o = np.array([0, 0, s['head_z']]) if origin is None else np.asarray(origin)
	S = s['head_scale'] if scale is None else scale
	V = mu.verts_of(ob)
	L = (V - o) / S
	if not ob.data.shape_keys:
		ob.shape_key_add(name='Basis', from_mix=False)
	for kind in ('oval', 'square'):
		D = body.face_field(L, kind) * S
		if np.abs(D).max() < 2e-4:
			continue
		k = ob.shape_key_add(name=f'face_{kind}', from_mix=False)
		k.data.foreach_set('co', (V + D).astype(np.float32).ravel())
	return ob


def build_rigged_body(sex, coll, **kw):
	ob, M, legacy = build_body(sex, coll, **kw)
	arm = rig.build_armature(sex, coll)
	# bone heat on the 10 Oct body, copied onto this one (legacy_body)
	for c in legacy.users_collection:
		c.hide_viewport = False
	bpy.context.view_layer.update()
	rig.skin_auto(legacy, arm)
	legacy.parent = None
	for m_ in list(legacy.modifiers):
		legacy.modifiers.remove(m_)
	# (hidden only now: the heat operator needs it in the view layer)
	for c in legacy.users_collection:
		c.hide_render = True
		c.hide_viewport = True
	copy_weights(legacy, ob)
	finger_weights(ob, sex)
	rig.bind(ob, arm)
	# the anchor the head kit hangs from (head-local origin, head scale)
	s = body.skeleton(sex)
	name = f'head_anchor_{sex}'
	old = bpy.data.objects.get(name)
	if old:
		bpy.data.objects.remove(old, do_unlink=True)
	an = bpy.data.objects.new(name, None)
	an.empty_display_size = 0.05
	coll.objects.link(an)
	an.location = (0, 0, s['head_z'])
	an.scale = (s['head_scale'],) * 3
	bpy.context.view_layer.update()
	rig.bind_rigid(an, arm, 'Head')
	return ob, arm, M, an
