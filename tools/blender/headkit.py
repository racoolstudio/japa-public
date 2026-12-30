"""
The head kit, shared by both bodies and built in head-local space (body.py): hair (with a
"hatted" variant where a hat squashes the volume), hats, beards, glasses, earrings, and the face
parts from face.py. Every part is rigid on the Head bone at runtime (via the head anchor), so
nothing here is skinned. Parts are distance-field shells fitted to the scalp, cut along hairlines
with exact edges, decimated, relaxed back onto their surface and given a folded rim.
"""
import numpy as np
import bpy
import bmesh
import sdf
from sdf import Model, sphere, ellipsoid, round_cone, capsule, polyline, rbox, torus, custom, rot_x, rot_y, rot_z, value_noise
import body
from body import V, EYE, EYE_R, MOUTH, smoothstep
import face
import meshutil as mu

PI = np.pi
SCALP = body.head_model(parts='scalp')
HEAD = body.head_model()
FACE = body.head_model(sockets=False)  # the face's normals round the eyes (face.lid_normals)
HLO, HHI = V(-0.2, -0.2, -0.32), V(0.2, 0.22, 0.32)
CLO, CHI = V(-0.125, -0.13, -0.1), V(0.125, 0.15, 0.185)  # bounds for scalp shells
VLO, VHI = V(-0.17, -0.17, -0.12), V(0.17, 0.2, 0.27)  # bounds for volume hair and hats


# ------------------------------------------------------------------ masks

def theta(P):
	"""0 at the front, pi at the back"""
	return np.abs(np.arctan2(P[:, 0], -P[:, 1]))


HAIRLINES = {
	# (angle from the front, hairline height): forehead, temples, sideburns, over the ear, nape
	'std': [(0, 0.073), (0.45, 0.07), (0.85, 0.06), (1.0, 0.035), (1.1, 0.004), (1.24, -0.004), (1.36, 0.032), (1.6, 0.04), (1.85, 0.03), (1.98, -0.03), (2.4, -0.062), (PI, -0.074)],
	'high': [(0, 0.08), (0.45, 0.076), (0.85, 0.07), (1.05, 0.05), (1.3, 0.055), (1.6, 0.06), (1.9, 0.055), (2.3, 0.03), (PI, 0.0)],
	'durag': [(0, 0.066), (0.5, 0.063), (0.9, 0.052), (1.2, 0.042), (1.5, 0.038), (1.85, 0.026), (2.2, -0.028), (PI, -0.056)],
	'beanie': [(0, 0.06), (0.6, 0.055), (1.1, 0.03), (1.6, 0.015), (2.2, -0.01), (PI, -0.03)],
	'cap': [(0, 0.062), (0.6, 0.058), (1.1, 0.045), (1.6, 0.035), (2.2, 0.02), (PI, 0.01)],
	'fila': [(0, 0.058), (0.6, 0.055), (1.1, 0.045), (1.6, 0.04), (2.2, 0.035), (PI, 0.03)],
	'bucket': [(0, 0.064), (0.6, 0.06), (1.1, 0.05), (1.6, 0.04), (2.2, 0.03), (PI, 0.025)],
	'board': [(0, 0.064), (0.6, 0.06), (1.1, 0.05), (1.6, 0.04), (2.2, 0.03), (PI, 0.02)],
	'gele': [(0, 0.062), (0.6, 0.058), (1.1, 0.04), (1.6, 0.025), (2.2, 0.0), (PI, -0.015)],
}


def hairline(kind):
	ks = HAIRLINES[kind]
	xs = np.array([k[0] for k in ks])
	zs = np.array([k[1] for k in ks])
	return lambda P: P[:, 2] - np.interp(theta(P), xs, zs)


def face_open(P, top=0.07, side=1.05, bottom=-0.3):
	"""positive outside the face opening (front, below the forehead line)"""
	th = theta(P)
	inside = (th < side) & (P[:, 2] < top) & (P[:, 2] > bottom)
	# signed-ish: distance in angle or height to the opening's edge
	d = np.minimum(side - th, top - P[:, 2])
	return np.where(inside, -d, np.maximum(th - side, P[:, 2] - top))


# ------------------------------------------------------------------ build helpers

def log(*a):
	import time
	print(time.strftime('%H:%M:%S'), *a, flush=True)


def make(name, M, coll, h=0.0024, lo=CLO, hi=CHI, mask=None, budget=500, rim=0.0, sym=True, mats=None,
	mat_fn=None, shade=None, relax=3, min_island=40, uv=None, inflate=0.0008, fit=HEAD, sag=0.003, clear=0.0015, pre=1.05, snap=None):
	"""distance field -> mesh -> (cut) -> decimate -> relax -> split edges that sag off the surface -> keep clear of the
	head (`fit`, a distance field; None for parts that are not worn on it) -> rim -> materials, shading, uvs"""
	n = np.prod(np.ceil((np.asarray(hi) - np.asarray(lo)) / h))
	assert n < 2.2e7, f'{name}: grid too big ({n:.3g} nodes)'
	log('part', name, f'{n:.2g}')
	Vv, Q = sdf.mesh_model(M, h, lo, hi, project=0)
	if len(Vv) == 0:
		raise RuntimeError(f'{name}: empty mesh')
	if mask is not None:
		# drop the far side first (cheap), decimate what is left in proportion, then cut exactly:
		# the hem then has the density of the mesh around it instead of the dense grid's
		mv = mask(Vv)
		keepq = (mv[Q] > -0.01).any(axis=1)
		frac = max(0.05, float((mv[Q] > 0).all(axis=1).sum()) / max(1, int(keepq.sum())))
		used = np.unique(Q[keepq])
		remap = -np.ones(len(Vv), dtype=np.int64)
		remap[used] = np.arange(len(used))
		Vv, Q = Vv[used], remap[Q[keepq]]
	ob = mu.mesh_from_arrays(name, Vv, Q, coll)
	mu.triangulate(ob)
	if mask is not None:
		# (pre > 1 keeps more triangles for the cut: a mask with a small hole, like the lips in a
		# beard, is otherwise bridged by a long triangle whose corners both lie outside it)
		mu.decimate(ob, int(budget / frac * pre), sym)
		mu.cut_by_mask(ob, mask)
		mu.triangulate(ob)
		mu.drop_faces_outside(ob, mask)
	mu.remove_small_islands(ob, min_island)
	# budget = final triangles (the folded rim costs two per boundary edge)
	_, nb = mu.border_verts(ob)
	mu.decimate(ob, max(int(budget * 0.5), budget - (2 * nb if rim else 0)), sym)
	if relax:
		bnd = boundary_verts(ob)
		mu.relax(ob, lambda P: M.project(P, iters=1, eps=0.0004), iters=relax, lam=0.45, pin=bnd)
	if sag and fit is not None:
		mu.split_sagging_edges(ob, M, sag, under=fit)
	if inflate:
		# low-poly chords sag inside the true surface: push out a hair so the head never pokes through
		mu.set_verts(ob, mu.verts_of(ob) + mu.vertex_normals(ob) * inflate)
	if fit is not None:
		mu.push_out(ob, fit, clear)
	if rim:
		mu.add_rim(ob, rim)
	snap = _SNAP if snap is None else snap
	if fit is not None and snap and mask is not None:
		# (after the rim: its folded edge is the one that shows)
		snap_edge(ob, fit, snap)
	mu.shade_smooth(ob)
	finish(ob, mats, mat_fn, shade, uv)
	mu.ensure_col(ob)
	ob.data.validate()
	return ob


# hair and beards: their cut edges that lie on the head are pulled down to this far off it (hair_parts and
# beard_parts set it while they build)
_SNAP = None
HAIRLINE_GAP = 0.001


def snap_edge(ob, fit, gap, reach=0.006):
	"""pulls the open edge of a shell that lies on the head down to `gap` off it: cap_model thins a cap to a third
	at its hairline, then inflate and push_out lifted the edge 2.5-4 mm off the forehead, a ledge with a dark gap
	under it in the face view (docs/SIM-SPEC.md §4.4: no gap over 2 mm). Edges further off than `reach` (a
	curtain of hair beside the cheek) are left where they are"""
	bnd = boundary_verts(ob)
	idx = np.nonzero(bnd)[0]
	if not len(idx):
		return 0
	Vv = mu.verts_of(ob)
	d = fit.eval(Vv[idx])
	# (over the forehead and the temples, a thick edge further off too: the durag's band, the weave's fringe)
	P = Vv[idx]
	far = (P[:, 2] > 0.03) & (P[:, 1] < -0.02)
	near = (d > gap) & (d < np.where(far, reach * 2, reach))
	if not near.any():
		return 0
	sel = idx[near]
	# (a few Newton steps: one left the durag's band 2-2.4 mm off the temples, where the head curves away)
	for _ in range(3):
		G = fit.grad(Vv[sel])
		G /= np.maximum(np.linalg.norm(G, axis=1), 1e-9)[:, None]
		Vv[sel] -= G * (fit.eval(Vv[sel]) - gap)[:, None]
	Vv[sel[np.abs(Vv[sel, 0]) < 1e-5], 0] = 0.0
	mu.set_verts(ob, Vv)
	return int(near.sum())


def finish(ob, mats=None, mat_fn=None, shade=None, uv=None):
	if mats:
		if mat_fn is None:
			ob.data.materials.clear()
			ob.data.materials.append(mats[0])
		else:
			mu.assign_material_by(ob, mats, mat_fn)
	if shade is not None:
		Vv = mu.verts_of(ob)
		c = np.clip(shade(Vv), 0, 1)
		mu.set_color_attr(ob, np.stack([c, c, c], axis=1))
	if uv is not None:
		uv_box(ob, uv)


def boundary_verts(ob):
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	m = np.zeros(len(bm.verts), dtype=bool)
	for e in bm.edges:
		if e.is_boundary:
			for v in e.verts:
				m[v.index] = True
	bm.free()
	return m


def uv_box(ob, scale=0.25):
	"""per-face box projection in metres / scale (fabric tiles at a constant size everywhere)"""
	me = ob.data
	vi, ls, lt = mu.loop_arrays(ob)
	Vv = mu.verts_of(ob)
	N = np.empty(len(me.polygons) * 3, dtype=np.float32)
	me.polygons.foreach_get('normal', N)
	N = np.abs(N.reshape(-1, 3))
	ax = np.argmax(N, axis=1)
	fidx = np.repeat(np.arange(len(lt)), lt)
	P = Vv[vi]
	a = ax[fidx]
	U = np.where(a == 0, P[:, 1], P[:, 0])
	W = np.where(a == 2, P[:, 1], P[:, 2])
	mu.set_uv(ob, np.stack([U, W], axis=1) / scale)


def ao_from_noise(scale, seed, lo=0.62):
	def f(P):
		n = 0.6 * value_noise(P, scale, seed) + 0.4 * value_noise(P, scale * 0.5, seed + 7)
		return lo + (1 - lo) * smoothstep(-0.7, 0.7, n)
	return f


def coily(M, amp, scale, seed, lo, hi):
	"""coily texture: bumps out of the surface"""
	M.disp(lambda P, F: -amp * (0.65 * value_noise(P, scale, seed) + 0.35 * value_noise(P, scale * 0.45, seed + 3) + 0.4), lo, hi)
	return M


def cap_model(t, mask=None, fade=0.014, floor=0.3):
	"""a shell t thick over the scalp; with a mask it thins out towards the hairline (no helmet edge)"""
	if mask is None:
		return SCALP.copy().offset(t)
	M = SCALP.copy()
	M.disp(lambda P, F: -t * np.clip(floor + (1 - floor) * mask(P) / fade, floor, 1.0), HLO, HHI)
	return M


# ------------------------------------------------------------------ hair

def hair_parts(coll, mats):
	"""returns {key: {'full': [objs], 'hatted': [objs]}}"""
	global _SNAP
	_SNAP = HAIRLINE_GAP
	try:
		return _hair_parts(coll, mats)
	finally:
		_SNAP = None


def _hair_parts(coll, mats):
	hair, stub, cloth, durag = mats['hair'], mats['stubble'], mats['cloth_top'], mats['durag']
	out = {}
	std = hairline('std')
	# low cut / the short cap used under hats and helmets
	low = make('hair_lowcut', cap_model(0.0042, std), coll, mask=std, budget=380, rim=0.0, mats=[hair], shade=ao_from_noise(0.01, 1, 0.8))
	out['lowcut'] = {'full': [low.name], 'hatted': [low.name]}
	out['bald'] = {'full': [], 'hatted': []}
	# fade: a short top over clipper-faded sides
	top = make('hair_fade_top', cap_model(0.0058, hairline('high'), 0.01), coll, mask=hairline('high'), budget=280, rim=0.0, mats=[hair], shade=ao_from_noise(0.01, 2, 0.8))
	sides = make('hair_fade_sides', cap_model(0.0016), coll, mask=lambda P: np.minimum(std(P), -hairline('high')(P) + 0.004), budget=220, rim=0.0, mats=[stub])
	fade = mu.join([top, sides], 'hair_fade')
	out['fade'] = {'full': [fade.name], 'hatted': [fade.name]}
	# 360 waves: ripples rolling out from the crown
	crown = V(0, 0.03, 0.15)
	Mw = cap_model(0.005, std)
	Mw.disp(lambda P, F: -0.0011 * np.sin(np.linalg.norm(P - crown, axis=1) * 2 * PI / 0.0125), HLO, HHI)
	waves = make('hair_waves', Mw, coll, h=0.0016, mask=std, budget=440, rim=0.0, mats=[hair],
		shade=lambda P: 0.72 + 0.28 * (0.5 + 0.5 * np.sin(np.linalg.norm(P - crown, axis=1) * 2 * PI / 0.0125)))
	out['waves'] = {'full': [waves.name], 'hatted': [low.name]}
	# afro: a big round coily cloud; under a hat it is a short coily cap
	afro = afro_full(coll, hair)
	Mac = cap_model(0.0064, std)
	coily(Mac, 0.0021, 0.012, 12, HLO, HHI)
	afro_cap = make('hair_afro_cap', Mac, coll, h=0.002, mask=std, budget=440, rim=0.0, mats=[hair], shade=ao_from_noise(0.012, 12, 0.6))
	out['afro'] = {'full': [afro.name], 'hatted': [afro_cap.name]}
	# puff: slicked back into one high puff
	slick = make('hair_slick', cap_model(0.0045, std), coll, mask=std, budget=340, rim=0.0, mats=[hair],
		shade=lambda P: 0.78 + 0.22 * (0.5 + 0.5 * np.sin(np.arctan2(P[:, 0], P[:, 2] + 0.05) * 40)))
	Mp = Model().add(ellipsoid(V(0, 0.028, 0.136), (0.076, 0.072, 0.066)))
	coily(Mp, 0.005, 0.014, 21, HLO, HHI)
	puff = make('hair_puff_top', Mp, coll, h=0.0024, lo=VLO, hi=VHI, mask=lambda P: SCALP.eval(P) - 0.002, budget=420, mats=[hair], shade=ao_from_noise(0.014, 21, 0.55))
	out['puff'] = {'full': [slick.name, puff.name], 'hatted': [slick.name]}
	out['curls'] = curls_parts(coll, mats)
	# bun: slicked with a wrapped bun at the crown
	Mb = Model().add(ellipsoid(V(0, 0.045, 0.148), (0.052, 0.05, 0.04)))
	Mb.disp(lambda P, F: -0.0012 * np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.045) * 7 + (P[:, 2] - 0.14) * 260), HLO, HHI)
	bun = make('hair_bun_top', Mb, coll, h=0.0018, lo=VLO, hi=VHI, mask=lambda P: SCALP.eval(P) - 0.002, budget=300, mats=[hair],
		shade=lambda P: 0.7 + 0.3 * (0.5 + 0.5 * np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.045) * 7 + (P[:, 2] - 0.14) * 260)))
	out['bun'] = {'full': [slick.name, bun.name], 'hatted': [slick.name]}
	# ponytail: slicked, a band, a tail down the back (it shows under hats)
	pts = [V(0, 0.11, 0.07), V(0, 0.15, 0.04), V(0, 0.165, -0.02), V(0, 0.16, -0.09), V(0, 0.15, -0.15)]
	Mt = Model().add(polyline(pts, [0.024, 0.03, 0.028, 0.02, 0.008], 0.01))
	Mt.disp(lambda P, F: -0.0009 * np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.15) * 14), HLO, HHI)
	tail = make('hair_ponytail_tail', Mt, coll, h=0.002, lo=V(-0.05, 0.06, -0.18), hi=V(0.05, 0.21, 0.11), mask=lambda P: SCALP.eval(P) - 0.001, budget=300, mats=[hair],
		shade=lambda P: 0.72 + 0.28 * (0.5 + 0.5 * np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.15) * 14)))
	band = make('hair_ponytail_band', Model().add(torus(V(0, 0.118, 0.066), 0.02, 0.0055, rot_x(np.radians(-62)))), coll, h=0.0012, lo=V(-0.04, 0.08, 0.03), hi=V(0.04, 0.16, 0.1), budget=80, mats=[mats['hairband']])
	pony = mu.join([tail, band], 'hair_ponytail')
	# under a hat a low ponytail at the nape (the high one came out through the bucket hat's brim)
	ptl = [V(0, 0.098, -0.03), V(0, 0.116, -0.06), V(0, 0.122, -0.1), V(0, 0.118, -0.15), V(0, 0.11, -0.19)]
	Mtl = Model().add(polyline(ptl, [0.022, 0.026, 0.024, 0.017, 0.007], 0.01))
	Mtl.disp(lambda P, F: -0.0009 * np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.115) * 14), HLO, HHI)
	tail_l = make('hair_ponytail_tail_low', Mtl, coll, h=0.002, lo=V(-0.05, 0.05, -0.22), hi=V(0.05, 0.17, 0.0), mask=lambda P: SCALP.eval(P) - 0.001, budget=280, mats=[hair],
		shade=lambda P: 0.72 + 0.28 * (0.5 + 0.5 * np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.115) * 14)))
	band_l = make('hair_ponytail_band_low', Model().add(torus(V(0, 0.105, -0.036), 0.019, 0.0055, rot_x(np.radians(-15)))), coll, h=0.0012, lo=V(-0.04, 0.06, -0.07), hi=V(0.04, 0.15, 0.0), budget=80, mats=[mats['hairband']])
	pony_l = mu.join([tail_l, band_l], 'hair_ponytail_low')
	out['ponytail'] = {'full': [slick.name, pony.name], 'hatted': [slick.name, pony_l.name]}
	# long weave: a side-parted cap and a curtain to the shoulders, open at the face
	Ml = cap_model(0.0075)
	Ml.add(curtain(0.101, 0.118, 0.0, -0.205, 0.011), 0.02)
	Ml.disp(lambda P, F: -0.0012 * np.sin(theta(P) * 46) * smoothstep(0.05, -0.02, P[:, 2]), HLO, HHI)
	long = make('hair_long', Ml, coll, h=0.0022, lo=V(-0.16, -0.14, -0.24), hi=V(0.16, 0.18, 0.18),
		mask=face_mask_long,
		budget=1050, rim=0.0, mats=[hair], shade=lambda P: 0.74 + 0.26 * (0.5 + 0.5 * np.sin(theta(P) * 46)), relax=2)
	# under a hat: the curtain starts below the lowest hat edge and hugs the head up into it (the full
	# curtain stood out from under the hats with a jagged edge and a gap)
	Mlh = cap_model(0.0055)
	Mlh.add(curtain(0.092, 0.118, -0.025, -0.205, 0.009, top=0.02), 0.02)
	Mlh.disp(lambda P, F: -0.0012 * np.sin(theta(P) * 46) * smoothstep(-0.03, -0.06, P[:, 2]), HLO, HHI)
	long_h = make('hair_long_hatted', Mlh, coll, h=0.0022, lo=V(-0.16, -0.14, -0.24), hi=V(0.16, 0.18, 0.18),
		mask=face_mask_long, budget=900, rim=0.0, mats=[hair], shade=lambda P: 0.74 + 0.26 * (0.5 + 0.5 * np.sin(theta(P) * 46)), relax=2)
	out['long'] = {'full': [long.name], 'hatted': [long_h.name]}
	# braids, locs, cornrows: real strands
	braid_cap = make('hair_braids_cap', cap_model(0.005, std), coll, mask=std, budget=320, rim=0.0, mats=[hair], shade=ao_from_noise(0.008, 41, 0.7))
	braids = strands('hair_braids_strands', coll, hair, kind='braids')
	b = mu.join([braid_cap, braids], 'hair_braids')
	# under a hat the braids come out from under its edge (rooted on the crown, they came out through it)
	braid_cap_h = make('hair_braids_cap_h', cap_model(0.0045, std), coll, mask=std, budget=300, rim=0.0, mats=[hair], shade=ao_from_noise(0.008, 41, 0.7))
	bh = mu.join([braid_cap_h, strands('hair_braids_strands_h', coll, hair, kind='braids', hatted=True)], 'hair_braids_hatted')
	out['braids'] = {'full': [b.name], 'hatted': [bh.name]}
	loc_cap = make('hair_locs_cap', cap_model(0.006, std), coll, mask=std, budget=320, rim=0.0, mats=[hair], shade=ao_from_noise(0.009, 51, 0.65))
	locs = strands('hair_locs_strands', coll, hair, kind='locs')
	lc = mu.join([loc_cap, locs], 'hair_locs')
	loc_cap_h = make('hair_locs_cap_h', cap_model(0.0045, std), coll, mask=std, budget=300, rim=0.0, mats=[hair], shade=ao_from_noise(0.009, 51, 0.65))
	lh = mu.join([loc_cap_h, strands('hair_locs_strands_h', coll, hair, kind='locs', hatted=True)], 'hair_locs_hatted')
	out['locs'] = {'full': [lc.name], 'hatted': [lh.name]}
	corn_base = make('hair_cornrows_base', cap_model(0.003, std), coll, mask=std, budget=300, rim=0.0, mats=[hair], shade=lambda P: np.full(len(P), 0.55))
	rows = cornrows('hair_cornrows_rows', coll, hair)
	cr = mu.join([corn_base, rows], 'hair_cornrows')
	out['cornrows'] = {'full': [cr.name], 'hatted': [low.name]}
	# durag: a satin wrap (it read as a bandage, then as a helmet): the cap pulled tight with a raised
	# seam from the forehead to the nape and soft folds over the sides, a tie band round the forehead and
	# over the ears to a knot at the nape, and from the knot the flap lying down the back of the neck with
	# the two ties hanging over it
	dl = hairline('durag')
	band = lambda P: smoothstep(0.03, 0.026, dl(P))
	Md = cap_model(0.0036)
	Md.disp(lambda P, F: -0.003 * np.exp(-(P[:, 0] / 0.0045) ** 2) * smoothstep(-0.03, 0.02, P[:, 2]), HLO, HHI)
	# the tie band: raised, with a rolled top edge
	Md.disp(lambda P, F: -0.0036 * band(P) - 0.0014 * np.exp(-((dl(P) - 0.028) / 0.0025) ** 2), HLO, HHI)
	# folds: ridges fanning down the sides from the crown towards the band
	fold = lambda P: np.sin(np.arctan2(P[:, 1] - 0.01, np.abs(P[:, 0])) * 7.0 + 0.4) * smoothstep(0.035, 0.0, np.abs(P[:, 0]) - 0.05) * smoothstep(0.02, 0.06, dl(P))
	Md.disp(lambda P, F: -0.0011 * fold(P) - 0.0008 * value_noise(P, 0.022, 61), HLO, HHI)
	Md.add(ellipsoid(V(0, 0.106, -0.032), (0.026, 0.018, 0.02)), 0.008)
	dshade = lambda P: ((0.84 + 0.16 * smoothstep(-0.6, 0.6, value_noise(P, 0.022, 61))) * (0.9 + 0.1 * fold(P))
		* (1 - 0.5 * np.exp(-((dl(P) - 0.0315) / 0.0028) ** 2)) * (0.88 + 0.12 * smoothstep(0.03, 0.02, dl(P))) * (1 - 0.55 * np.exp(-(np.abs(P[:, 0]) / 0.0032) ** 2) * (P[:, 2] > -0.02) * (dl(P) > 0.03))
		* (0.92 + 0.08 * smoothstep(0.03, 0.1, P[:, 2])))
	dr = make('hair_durag_cap', Md, coll, mask=dl, budget=470, rim=0.0018, mats=[durag], shade=dshade)
	tails = durag_tails(coll, durag)
	d = mu.join([dr, tails], 'hair_durag')
	out['durag'] = {'full': [d.name], 'hatted': [d.name]}
	# gele: the folded head-tie (owambe); a hat takes it off and shows the low cut
	g = gele(coll, cloth)
	out['gele'] = {'full': [g.name], 'hatted': [low.name]}
	return out


def _sphere_dirs(n, seed):
	"""n roughly even unit directions (a Fibonacci sphere, turned by a seed)"""
	i = np.arange(n) + 0.5
	z = 1 - 2 * i / n
	r = np.sqrt(1 - z * z)
	a = PI * (3 - np.sqrt(5)) * i + seed
	return np.stack([r * np.cos(a), r * np.sin(a), z], axis=1)


AFRO_C = V(0, 0.036, 0.078)  # the afro cloud's centre and radii (head-local)
AFRO_R = V(0.158, 0.156, 0.15)


def afro_model(fine=False):
	"""the afro as a field: a round cloud over the head, its outline made of soft puffs (a scalloped, irregular edge
	instead of one ellipsoid's hard line), sitting high enough that its underside rounds back into the head above the
	ears and the nape (it hung down beside the cheeks in a bob with straight sides: a helmet), open over the face with
	a rounded edge, over a short cap down to the hairline. fine=True adds the small curls (only for the shading
	normals: on the mesh they faceted into spikes)"""
	std = hairline('std')
	M = cap_model(0.006, std)
	cloud = ellipsoid(AFRO_C, tuple(AFRO_R))
	M.add(cloud, 0.03)
	# the puffs: on the cloud's surface, more of them and bigger on the top and the back
	D = _sphere_dirs(46, 0.7)
	rng = np.random.default_rng(5)
	for d, u in zip(D, rng.random(len(D))):
		p = AFRO_C + d * AFRO_R
		if p[2] < -0.03 or (d[1] < -0.35 and p[2] < 0.16):
			continue  # under the cloud, and in front of the face
		r = 0.032 + 0.014 * u
		M.add(sphere(p - d * r * 0.8, r), 0.022)
	# open over the face: the forehead's hairline, the cheeks and the ears' fronts clear
	M.sub(ellipsoid(V(0, -0.165, -0.02), (0.096, 0.1, 0.122)), 0.04)
	# and in front of the ears the cloud's underside rounds up into the head about the eyes' height (kept down to the
	# jaw, it framed the face in two straight curtains: the bob); behind the ears it hangs to the nape
	M.sub(ellipsoid(V(0, -0.06, -0.12), (0.25, 0.12, 0.115)), 0.03)
	# a soft lumpiness over the whole cloud (big enough for its triangles to carry)
	M.disp(lambda P, F: -0.003 * value_noise(P, 0.032, 71) * smoothstep(-0.04, 0.0, P[:, 2]), HLO, HHI)
	if fine:
		M.disp(lambda P, F: -0.0024 * (0.6 * value_noise(P, 0.0075, 11) + 0.4 * value_noise(P, 0.0045, 14)), HLO, HHI)
	return M


def afro_full(coll, hair):
	"""the full afro (afro_model): a smooth decimated cloud, the small curls in its shading normals (the gradient of
	the field with them, turned halfway in from the cloud's) and in its colour (dark between the puffs and in small
	coils)"""
	Ma = afro_model()
	std = hairline('std')
	# no sideburns (in front of the ears the cap thinned into a sliver down the temple)
	line = lambda P: np.minimum(std(P), np.maximum(theta(P) - 1.22, P[:, 2] - 0.02))
	# below the hairline only the cloud is kept, where it stands off the head (4 mm: not the cap's thinned edge); its
	# edge there is then snapped down onto the head (kept wherever it stood 18 mm off, the edge hung in the air over
	# the forehead: a 15 mm gap)
	mask = lambda P: np.minimum(SCALP.eval(P) - 0.0015, np.maximum(line(P), SCALP.eval(P) - 0.004))
	ob = make('hair_afro_full', Ma, coll, h=0.0026, lo=VLO, hi=VHI, mask=mask, budget=1150, mats=[hair], relax=3, sag=0.0018)
	# the cut edge as a smooth curve (on the coarse cloud it notched in steps over the forehead and behind the ears),
	# then kept off the head and its edge snapped down onto it again
	on_head = HEAD.copy().offset(HAIRLINE_GAP)
	mu.smooth_loops(ob, on_head, mask, iters=10)
	bnd = boundary_verts(ob)
	mu.untangle(ob, Ma, pin=bnd)
	mu.relax(ob, lambda P: Ma.project(P, iters=1, eps=0.0004), iters=3, lam=0.4, pin=bnd)
	mu.push_out(ob, HEAD, 0.0015)
	snap_edge(ob, HEAD, HAIRLINE_GAP)
	Vv = mu.verts_of(ob)
	Ng = mu.vertex_normals(ob)
	G0 = Ma.grad(Vv)
	G0 /= np.maximum(np.linalg.norm(G0, axis=1), 1e-9)[:, None]
	G1 = afro_model(fine=True).grad(Vv)
	G1 /= np.maximum(np.linalg.norm(G1, axis=1), 1e-9)[:, None]
	N = G0 + 0.55 * (G1 - G0)
	N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
	N = np.where(((N * Ng).sum(axis=1) > 0.3)[:, None], N, Ng)
	ob.data.normals_split_custom_set_from_vertices([tuple(n) for n in N])
	# colour: the hollows between the puffs (the field a little way out along the normal) and small coils
	d = 0.018
	cav = np.clip(Ma.eval(Vv + G0 * d) / d, 0, 1)
	coil = 0.5 + 0.5 * (0.6 * value_noise(Vv, 0.0075, 11) + 0.4 * value_noise(Vv, 0.0045, 14))
	c = (0.62 + 0.38 * cav ** 1.5) * (0.74 + 0.26 * smoothstep(0.15, 0.85, coil))
	# (a bare cut edge reads as a helmet's rim: darker towards the hairline)
	c *= 0.8 + 0.2 * smoothstep(0.0, 0.02, line(Vv))
	mu.set_color_attr(ob, np.stack([c, c, c], axis=1))
	return ob


def curl_clumps(c, r, hairline_fn, n=150, keep=66, r0=0.0165, r1=0.0055):
	"""round curl clumps on an ellipsoid (centre c, radii r): points spread evenly over it (a golden
	spiral, deterministic), the ones over the face and below the hairline dropped, each a ball of its
	own size; returns a primitive whose field is the distance to the nearest clump"""
	c = np.asarray(c, dtype=np.float64)
	r = np.asarray(r, dtype=np.float64)
	k = np.arange(n) + 0.5
	zc = 1 - 2 * k / n
	ang = PI * (1 + 5 ** 0.5) * k
	U = np.stack([np.sqrt(1 - zc ** 2) * np.cos(ang), np.sqrt(1 - zc ** 2) * np.sin(ang), zc], axis=1)
	C = c + U * r
	th = theta(C)
	ok = (C[:, 2] > -0.075) & (hairline_fn(C) > -0.045) & ~((th < 1.05) & (C[:, 2] < 0.085))
	C = C[ok][:keep] if keep else C[ok]
	R = r0 + r1 * (0.5 + 0.5 * np.sin(np.arange(len(C)) * 2.399 + 1.3))
	lo, hi = C.min(axis=0) - 0.04, C.max(axis=0) + 0.04

	def f(P):
		d = np.full(len(P), 1.0)
		for ci, ri in zip(C, R):
			d = np.minimum(d, np.linalg.norm(P - ci, axis=1) - ri)
		return d

	axes = (C - c) / np.linalg.norm(C - c, axis=1)[:, None]

	def ball(P):
		"""1 on the crown of the nearest clump, falling to 0 round its rim where it meets the next one
		(each clump shades as a ball, dark in the gaps between them)"""
		D = np.stack([np.linalg.norm(P - ci, axis=1) - ri for ci, ri in zip(C, R)], axis=1)
		k = np.argmin(D, axis=1)
		v = P - C[k]
		v /= np.maximum(np.linalg.norm(v, axis=1), 1e-9)[:, None]
		return np.clip(np.einsum('ij,ij->i', v, axes[k]), 0, 1) ** 0.7
	prim = custom(f, lo, hi, 'curls')
	prim.ball = ball
	return prim


def curl_clumps_on(M, c, hairline_fn, n=260, r0=0.0165, r1=0.006, sink=0.5):
	"""curl clumps on the surface of the field M: directions spread evenly round c (a golden spiral), each
	taken out to M's surface, kept where there is hair (above the hairline, off the face) and sunk by
	`sink` of its radius; the same primitive as curl_clumps (field + ball shading)"""
	c = np.asarray(c, dtype=np.float64)
	k = np.arange(n) + 0.5
	zc = 1 - 2 * k / n
	ang = PI * (1 + 5 ** 0.5) * k
	U = np.stack([np.sqrt(1 - zc ** 2) * np.cos(ang), np.sqrt(1 - zc ** 2) * np.sin(ang), zc], axis=1)
	lo_ = np.zeros(n)
	hi_ = np.full(n, 0.25)
	for _ in range(30):
		mid = (lo_ + hi_) / 2
		out = M.eval(c + U * mid[:, None]) > 0
		hi_ = np.where(out, mid, hi_)
		lo_ = np.where(out, lo_, mid)
	S = c + U * lo_[:, None]
	R = r0 + r1 * (0.5 + 0.5 * np.sin(np.arange(n) * 2.399 + 1.3))
	th = theta(S)
	ok = (hairline_fn(S) > 0.004) & ~((th < 1.05) & (S[:, 2] < 0.085)) & (S[:, 2] > -0.11)
	C = S[ok] - U[ok] * (R[ok] * sink)[:, None]
	R = R[ok]
	axes = U[ok]
	lo, hi = C.min(axis=0) - 0.05, C.max(axis=0) + 0.05

	def f(P):
		d = np.full(len(P), 1.0)
		for ci, ri in zip(C, R):
			d = np.minimum(d, np.linalg.norm(P - ci, axis=1) - ri)
		return d

	def ball(P):
		D = np.stack([np.linalg.norm(P - ci, axis=1) - ri for ci, ri in zip(C, R)], axis=1)
		kk = np.argmin(D, axis=1)
		v = P - C[kk]
		v /= np.maximum(np.linalg.norm(v, axis=1), 1e-9)[:, None]
		return np.clip(np.einsum('ij,ij->i', v, axes[kk]), 0, 1) ** 0.7
	prim = custom(f, lo, hi, 'curls')
	prim.ball = ball
	return prim


def curls_parts(coll, mats):
	"""the curls (see hair_parts): {'full', 'hatted', 'hats': {hat: parts}}"""
	hair = mats['hair']
	std = hairline('std')
	# curls: ringlets all over (a bumpy bowl of round clumps read as a short brown bob): from every root a
	# short chain of round coils hangs from the scalp, standing out on the crown and falling down the sides
	# and the back to the jaw, each coil set a little off the last so a chain reads as a spiral; dark in
	# the creases between them, light on each coil's crown, so the outline and the surface both read as
	# curls at a glance. Under a hat the same ringlets stay wherever they are clear of that hat (one
	# variant per hat: they come out from under its edge all round), over a thin cap
	C, R, A = ringlet_beads()
	beads = beads_prim(C, R, A)
	# under the coils a core of hair (the gaps between them are hair, not scalp)
	base = cap_model(0.012, std)
	Mc = base.copy()
	Mc.add(beads, 0.005)
	# kept outside the scalp, and below the hairline only on the coils (the cap under them thins out over
	# the whole head)
	cmask = lambda bp: (lambda P: np.minimum(SCALP.eval(P) - 0.0015, np.maximum(std(P) + 0.002, 0.003 - bp(P))))
	# (meshed straight off a coarse grid, no decimation, and shaded with the field's own normals: decimated
	# from a fine mesh, every coil collapsed into a pointed pyramid and the head read as spiky shards)
	curls = make('hair_curls_full', Mc, coll, h=CURL_H, lo=VLO, hi=VHI, mask=cmask(beads), budget=CURL_BUDGET[0], mats=[hair],
		shade=lambda P: 0.22 + 0.78 * beads.shade(P), relax=1, sag=0.0, min_island=20, inflate=0.0)
	field_normals(curls, Mc)
	log('curls full', len(C), 'coils', mu.tri_count(curls), 'tris')
	hatted = {}
	for hat, (keep, Rh) in curls_under_hats(C, R).items():
		Mh = cap_model(0.0045, std)
		if keep.any():
			bh = beads_prim(C[keep], Rh[keep], A[keep])
			Mh.add(bh, 0.003)
			sh = (lambda bh: lambda P: 0.26 + 0.74 * np.maximum(bh.shade(P), 0.55 * smoothstep(0.004, 0.0, SCALP.eval(P) - 0.0045)))(bh)
		else:
			sh = ao_from_noise(0.012, 32, 0.45)
		ob = make(f'hair_curls_h_{hat}', Mh, coll, h=CURL_H, lo=VLO, hi=VHI, mask=cmask(bh) if keep.any() else (lambda P: np.minimum(SCALP.eval(P) - 0.0015, std(P) + 0.002)),
			budget=min(CURL_BUDGET[1], 260 + 15 * int(keep.sum())), mats=[hair], shade=sh, relax=1, sag=0.0, min_island=20, inflate=0.0)
		field_normals(ob, Mh)
		hatted[hat] = [ob.name]
		log('curls under', hat, int(keep.sum()), 'of', len(C), 'coils', mu.tri_count(ob), 'tris')
	return {'full': [curls.name], 'hatted': hatted.pop('all'), 'hats': hatted}


CURL_H = 0.005  # the curls' grid step
CURL_BUDGET = (1900, 1100)  # triangles: the full curls, the most under a hat


def field_normals(ob, M):
	"""custom normals from the distance field's gradient (as the body's): the coarse mesh shades as the
	smooth coils it stands for"""
	Vd = mu.verts_of(ob)
	Ng = mu.vertex_normals(ob)
	G = M.grad(Vd)
	G /= np.maximum(np.linalg.norm(G, axis=1), 1e-9)[:, None]
	ok = (G * Ng).sum(axis=1) > 0.2
	N = np.where(ok[:, None], G, Ng)
	N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
	ob.data.normals_split_custom_set_from_vertices([tuple(n) for n in N])


def ringlet_beads(n=72, r_lo=0.017, r_hi=0.024):
	"""the curls' coils: (centres, radii, outward axes). Roots spread evenly over the scalp above the
	hairline (a golden spiral, deterministic); from each a chain of 2 to 4 coils, standing out on the crown
	and hanging down the sides and the back, every coil turned 125 degrees round the chain from the last
	(a spiral), none over the face or below the jaw"""
	c = V(0, 0.015, 0.03)
	k = np.arange(n) + 0.5
	zc = 1 - 2 * k / n
	ang = PI * (1 + 5 ** 0.5) * k
	Ud = np.stack([np.sqrt(1 - zc ** 2) * np.cos(ang), np.sqrt(1 - zc ** 2) * np.sin(ang), zc], axis=1)
	lo_, hi_ = np.zeros(n), np.full(n, 0.25)
	for _ in range(30):
		mid = (lo_ + hi_) / 2
		o = SCALP.eval(c + Ud * mid[:, None]) > 0
		hi_ = np.where(o, mid, hi_)
		lo_ = np.where(o, lo_, mid)
	S = c + Ud * lo_[:, None]
	std = hairline('std')
	th = theta(S)
	ok = (std(S) > 0.003) & ~((th < 1.0) & (S[:, 2] < 0.085))
	S = S[ok]
	# and a row along the front hairline (spread evenly over the crown, the forehead's edge was bare)
	F_ = []
	for t_ in np.linspace(-1.05, 1.05, 7):
		zc_ = float(np.interp(abs(t_), [k[0] for k in HAIRLINES['std']], [k[1] for k in HAIRLINES['std']])) + 0.014
		F_.append(scalp_point(abs(t_), zc_, 0.0, 1 if t_ >= 0 else -1))
	S = np.concatenate([np.array(F_), S])
	N = SCALP.grad(S)
	N /= np.linalg.norm(N, axis=1)[:, None]
	Cs, Rs, As = [], [], []
	down = V(0, 0, -1)
	for i, (p0, nrm) in enumerate(zip(S, N)):
		z, t_ = p0[2], theta(p0[None, :])[0]
		hangs = float(smoothstep(0.12, 0.03, z))
		D = nrm * (1 - 0.7 * hangs) + down * (0.15 + 1.05 * hangs)
		# (the fringe falls forward a little, not into the eyes)
		if t_ < 1.2 and z > 0.06:
			D = nrm + down * 0.35
		D /= np.linalg.norm(D)
		nb = 2 if z > 0.1 else (3 if z > 0.04 else 4)
		if t_ < 1.2 and z > 0.06:
			nb = 2
		r = r_lo + (r_hi - r_lo) * (0.5 + 0.5 * np.sin(i * 2.399 + 0.7)) * (0.75 + 0.25 * np.sin(i * 1.13))
		e1 = np.cross(D, nrm)
		if np.linalg.norm(e1) < 1e-3:
			e1 = np.cross(D, V(1, 0, 0))
		e1 /= np.linalg.norm(e1)
		e2 = np.cross(D, e1)
		p = p0 + nrm * r * 0.35
		ph = i * 1.7
		for j in range(nb):
			rb = r * (1 - 0.09 * j)
			a_ = ph + j * 2.18
			q = p + (e1 * np.cos(a_) + e2 * np.sin(a_)) * 0.28 * rb
			# out of the head (and the ears): a coil sits on it
			for _ in range(6):
				f = HEAD.eval(q[None, :])[0]
				if f >= 0.6 * rb:
					break
				g = HEAD.grad(q[None, :])[0]
				q = q + g / max(np.linalg.norm(g), 1e-9) * (0.6 * rb - f)
			tq = theta(q[None, :])[0]
			if q[2] < -0.1 or (tq < 1.02 and q[2] < 0.058) or (tq < 1.35 and q[2] < -0.02):
				break
			Cs.append(q)
			Rs.append(rb)
			ax = q - c
			As.append(ax / np.linalg.norm(ax))
			p = p + D * 1.05 * rb
	return np.array(Cs), np.array(Rs), np.array(As)


def beads_prim(C, R, A):
	"""the union of the coils (round balls) as a primitive; .shade(P): 1 on each coil's outer crown,
	falling to 0 in the creases where it meets the next"""
	lo, hi = C.min(axis=0) - R.max() - 0.03, C.max(axis=0) + R.max() + 0.03

	def dists(P):
		return np.stack([np.linalg.norm(P - ci, axis=1) - ri for ci, ri in zip(C, R)], axis=1)

	def f(P):
		return dists(P).min(axis=1)

	def shade(P):
		D = dists(P)
		o = np.argsort(D, axis=1)
		k1, k2 = o[:, 0], o[:, 1]
		d1 = D[np.arange(len(P)), k1]
		d2 = D[np.arange(len(P)), k2]
		v = P - C[k1]
		v /= np.maximum(np.linalg.norm(v, axis=1), 1e-9)[:, None]
		crown = np.clip(np.einsum('ij,ij->i', v, A[k1]) * 0.8 + 0.2, 0, 1) ** 0.8
		crease = smoothstep(0.0, 0.007, d2 - d1)
		return crown * (0.35 + 0.65 * crease)
	prim = custom(f, lo, hi, 'coils')
	prim.shade = shade
	return prim


def curls_under_hats(C, R, margin=0.003, shrink=(0.82, 0.66, 0.5)):
	"""{hat: (which coils stay under that hat, their radii)}: every point of a coil's ball below the hat's edge
	(where it is not meshed) or, for the crown, below its band or inside the ring; a coil that the edge cuts
	is kept smaller if a smaller ball round the same centre clears it (dropped, the coils along the brim left
	bare skin between the brim and the few that hung clear: loose balls at the temples); 'all': those clear
	of every hat at full size"""
	k = np.arange(26)
	zc = 1 - 2 * (k + 0.5) / 26
	ang = PI * (1 + 5 ** 0.5) * k
	Ud = np.stack([np.sqrt(1 - zc ** 2) * np.cos(ang), np.sqrt(1 - zc ** 2) * np.sin(ang), zc], axis=1)

	def clear_fns():
		for hat, (M, mask) in hat_models().items():
			yield hat, (lambda mask: lambda P: mask(P) < -margin)(mask)

		def crown_ok(P):
			e = np.sqrt(P[:, 0] ** 2 + ((P[:, 1] - CROWN['cy']) / CROWN['k_y']) ** 2)
			return (P[:, 2] < CROWN['base'] - margin) | (e < CROWN['r0'] - 0.0035 - margin)
		yield 'crown', crown_ok
	out = {}
	full = []
	for hat, ok in clear_fns():
		Pts = (C[:, None, :] + Ud[None, :, :] * R[:, None, None]).reshape(-1, 3)
		keep = ok(Pts).reshape(len(C), -1).all(axis=1)
		full.append(keep.copy())
		Rh = R.copy()
		for f in shrink:
			Pts = (C[:, None, :] + Ud[None, :, :] * (R * f)[:, None, None]).reshape(-1, 3)
			fit = ok(Pts).reshape(len(C), -1).all(axis=1) & ~keep
			Rh[fit] = R[fit] * f
			keep |= fit
		out[hat] = (keep, Rh)
	out['all'] = (np.all(np.stack(full), axis=0), R)
	return out


def face_mask_long(P):
	"""long hair: keep everything except the face opening and below the shoulders"""
	th = theta(P)
	z = P[:, 2]
	# face opening widens a little below the cheekbones
	side = 0.95 + 0.12 * smoothstep(0.0, -0.1, z)
	inside = (th < side) & (z < 0.072)
	edge = np.minimum(side - th, (0.072 - z) * 3)
	m = np.where(inside, -edge, np.maximum(th - side, (z - 0.072) * 3))
	# hem: shorter at the front, longer at the back
	hem = -0.13 - 0.07 * smoothstep(0.9, 2.6, th)
	return np.minimum(m, z - hem)


def curtain(r0, r1, z0, z1, t, top=0.04):
	"""a hanging tube wall of hair around the back of the head and neck (elliptical, open below), reaching
	`top` above z0"""
	def f(P):
		z = P[:, 2]
		s = np.clip((z0 - z) / (z0 - z1), 0, 1)
		r = r0 + (r1 - r0) * s
		yc = 0.012 + 0.03 * s
		rho = np.sqrt((P[:, 0] / 1.0) ** 2 + ((P[:, 1] - yc) / 1.08) ** 2)
		wall = np.abs(rho - r) - t
		cap_top = z - z0 - top
		bot = z1 - z
		return np.maximum(np.maximum(wall, bot), cap_top)
	return custom(f, V(-r1 - t, -r1 - t, z1), V(r1 + t, r1 + t + 0.05, z0 + 0.05), 'curtain')


def tube(path, radii, sides, twist=0.0, phase=0.0, cap_start=False):
	"""a polygonal tube along a path (n,3); twist rotates the cross-section per segment (a square
	tube twisted 45 degrees per step reads as a braid). Returns V, quads (capped at the end; cap_start: at the
	start too, on the path's first point)"""
	path = np.asarray(path)
	n = len(path)
	T = np.gradient(path, axis=0)
	T /= np.linalg.norm(T, axis=1)[:, None]
	ref = V(0, 1, 0) if abs(T[0][1]) < 0.9 else V(1, 0, 0)
	Vs = []
	N = np.cross(T[0], ref)
	N /= np.linalg.norm(N)
	for i in range(n):
		if i > 0:
			# parallel transport
			N = N - T[i] * (N @ T[i])
			N /= np.linalg.norm(N)
		B = np.cross(T[i], N)
		for k in range(sides):
			a = 2 * PI * k / sides + twist * i + phase
			Vs.append(path[i] + radii[i] * (np.cos(a) * N + np.sin(a) * B))
	Vs.append(path[-1] + T[-1] * radii[-1] * 0.6)
	Q = []
	for i in range(n - 1):
		for k in range(sides):
			k2 = (k + 1) % sides
			Q.append((i * sides + k, i * sides + k2, (i + 1) * sides + k2, (i + 1) * sides + k))
	tip = len(Vs) - 1
	for k in range(sides):
		k2 = (k + 1) % sides
		Q.append(((n - 1) * sides + k, (n - 1) * sides + k2, tip))
	if cap_start:
		Vs.append(path[0] - T[0] * radii[0] * 0.3)
		t0 = len(Vs) - 1
		for k in range(sides):
			k2 = (k + 1) % sides
			Q.append((k2, k, t0))
	return np.array(Vs), Q


def strand_roots(n, z_lo, z_hi, th_lo, th_hi, t=0.006, seed=0):
	"""roots spread on the scalp in a band of angles and heights"""
	rs = np.random.RandomState(seed)
	pts = []
	for i in range(n):
		th = th_lo + (th_hi - th_lo) * (i + 0.5) / n
		z = z_lo + (z_hi - z_lo) * rs.rand()
		pts.append((th, z))
	return pts


def scalp_point(th, z, t, side=1):
	"""the point on the scalp shell (offset t) at angle th from the front and height z"""
	d = V(side * np.sin(th), -np.cos(th), 0.0)
	lo_, hi_ = 0.0, 0.2
	for _ in range(30):
		m = (lo_ + hi_) / 2
		p = V(0, 0.012, 0) + d * m
		p[2] = z
		if SCALP.eval(p[None, :])[0] - t > 0:
			hi_ = m
		else:
			lo_ = m
	p = V(0, 0.012, 0) + d * lo_
	p[2] = z
	return p


def strands(name, coll, mat, kind='braids', hatted=False):
	"""box braids (square tubes twisted 45 degrees a step) or locs (lumpy round tubes): rooted all
	over the back and sides of the scalp, lying on it, then hanging to the shoulders. hatted: rooted
	just under the lowest edge of a cap, lying close on the scalp (they come out from under the hat)"""
	Vs, Fs, cols = [], [], []
	off = 0
	if kind == 'braids':
		count, r, sides, twist, length, segs = 16, 0.0072, 4, PI / 4, 0.25, 6
	else:
		count, r, sides, twist, length, segs = 13, 0.0088, 5, 0.5, 0.22, 6
	rs = np.random.RandomState(7 if kind == 'braids' else 9)
	for i in range(count):
		u = (i + 0.5) / count
		th = 0.95 + 2 * (PI - 0.95) * u  # from one temple round the back to the other
		side = 1
		if th > PI:
			th = 2 * PI - th
			side = -1
		back = smoothstep(1.2, 2.7, th)
		z_root = 0.055 + 0.05 * back + 0.012 * rs.rand()
		L = length * (0.6 + 0.4 * back) * (0.9 + 0.18 * rs.rand())
		out_dir = V(side * np.sin(th), -np.cos(th), 0)
		if hatted:
			# from just under the cap's edge, ending where the strands without a hat end
			z_cap = float(np.interp(th, [k[0] for k in HAIRLINES['cap']], [k[1] for k in HAIRLINES['cap']]))
			z_top = z_cap - 0.008 - 0.006 * ((i * 0.618) % 1.0)
			L = max(0.6 * L, L - ((z_root - 0.07) - (z_top - 0.03)))
			z_root = z_top
			root = scalp_point(th, z_root, 0.004, side)
			path = [root, scalp_point(th, z_root - 0.03, 0.0055, side)]
		else:
			root = scalp_point(th, z_root, 0.0055, side)
			path = [root]
			# lie on the scalp down to the hairline, then fall
			for z in (z_root - 0.035, z_root - 0.07):
				path.append(scalp_point(th, z, 0.007 + 0.002 * (z_root - z) / 0.07, side))
		p0 = path[-1]
		for j in range(1, segs - 1):
			s_ = j / (segs - 2)
			drop = L * s_
			p = p0 + out_dir * (0.008 + 0.018 * np.sin(min(1.0, s_ * 1.5) * PI / 2)) - V(0, 0, drop)
			p = p + V(0, 0.35 * max(0.0, -0.06 - p[2]), 0) * smoothstep(1.1, 2.0, th)
			path.append(p)
		radii = [r * (0.8 if j == 0 else 1.0) * (0.75 if j == len(path) - 1 else 1.0) * (1 + 0.12 * np.sin(j * 2.3 + i)) * (1 if kind == 'braids' else 1) for j in range(len(path))]
		Vv, Q = tube(np.array(path), radii, sides, twist, rs.rand() * PI)
		Vs.append(Vv)
		Fs.extend([tuple(int(k) + off for k in q) for q in Q])
		pattern = [1.0, 0.68] * (sides // 2) + ([0.84] if sides % 2 else [])
		c = np.tile(np.array(pattern), len(path))
		cols.append(np.concatenate([c, [0.8]]))
		off += len(Vv)
	ob = mu.mesh_from_arrays(name, np.concatenate(Vs), Fs, coll)
	mu.shade_smooth(ob)
	c = np.concatenate(cols)
	mu.set_color_attr(ob, np.stack([c, c, c], axis=1))
	ob.data.materials.append(mat)
	return ob


def cornrows(name, coll, mat):
	"""rows plaited from the hairline straight back to the nape"""
	Vs, Fs, cols = [], [], []
	off = 0
	n_rows = 9
	for i in range(n_rows):
		x0 = (i - (n_rows - 1) / 2) * 0.0175
		path = []
		for j in range(14):
			s = j / 13
			# from the front hairline over the top to the nape
			ang = -0.32 + s * (PI * 0.92)
			d = V(x0 * (1 - 0.25 * np.sin(s * PI)), -np.cos(ang) * 0.12, np.sin(ang) * 0.12)
			dd = d / np.linalg.norm(d)
			lo_, hi_ = 0.0, 0.25
			for _ in range(26):
				m = (lo_ + hi_) / 2
				p = V(0, 0.012, 0.01) + dd * m
				if SCALP.eval(p[None, :])[0] - 0.0035 > 0:
					hi_ = m
				else:
					lo_ = m
			path.append(V(0, 0.012, 0.01) + dd * lo_)
		path = np.array(path)
		# keep only the part inside the hairline
		keep = hairline('std')(path) > -0.004
		path = path[keep]
		if len(path) < 3:
			continue
		# the row's front end tapers down into the hairline and is closed (an open square end stood 7.5 mm off
		# the forehead: docs/SIM-SPEC.md §4.4, no hairline gap over 2 mm)
		d0 = path[0] - path[1]
		d0 /= np.linalg.norm(d0)
		p0 = path[0] + d0 * 0.005
		g0 = SCALP.grad(p0[None, :])[0]
		g0 /= np.linalg.norm(g0)
		p0 = p0 - g0 * (SCALP.eval(p0[None, :])[0] - 0.0014)
		path = np.concatenate([p0[None, :], path])
		radii = [0.0058] * len(path)
		radii[0] = 0.0011
		radii[1] = 0.004
		Vv, Q = tube(path, radii, 4, PI / 4, 0, cap_start=True)
		Vs.append(Vv)
		Fs.extend([tuple(int(k) + off for k in q) for q in Q])
		c = np.tile(np.array([1.0, 0.7, 1.0, 0.7]), len(path))
		cols.append(np.concatenate([c, [0.8, 0.8]]))
		off += len(Vv)
	ob = mu.mesh_from_arrays(name, np.concatenate(Vs), Fs, coll)
	mu.shade_smooth(ob)
	c = np.concatenate(cols)
	mu.set_color_attr(ob, np.stack([c, c, c], axis=1))
	ob.data.materials.append(mat)
	return ob


def neck_back(xs, zs, gap=0.008):
	"""head-local y of the back of the neck (the outer of the two bodies) plus gap, at head-local x, z"""
	out = np.full((len(zs), len(xs)), -1.0)
	for sex in ('m', 'f'):
		sk = body.skeleton(sex)
		M = body.body_model(sex)
		hz, S = sk['head_z'], body.HEAD_SCALE
		X, Z = np.meshgrid(np.asarray(xs) * S, hz + np.asarray(zs) * S)
		lo_ = np.zeros(X.shape)
		hi_ = np.full(X.shape, 0.3)
		for _ in range(30):
			mid = (lo_ + hi_) / 2
			o = M.eval(np.stack([X.ravel(), mid.ravel(), Z.ravel()], axis=1)).reshape(X.shape) > 0
			hi_ = np.where(o, mid, hi_)
			lo_ = np.where(o, lo_, mid)
		out = np.maximum(out, lo_ / S)
	return out + gap


def durag_tails(coll, mat):
	"""the flap and the ties below the knot at the nape: the flap a wide panel lying down the back of the
	neck to just above a shirt collar, the two ties narrow ribbons hanging over it and parting a little
	(two thin tails angled out behind read as one strand floating off the neck)"""
	Vs, Fs, cols = [], [], []
	off = 0
	# the flap
	nz, nx = 9, 7
	zs = np.linspace(-0.036, -0.136, nz)
	rows = []
	for j, z in enumerate(zs):
		t = j / (nz - 1)
		w = 0.04 + 0.008 * t
		xs = np.linspace(-w, w, nx)
		y = neck_back(xs, [z], 0.009)[0]
		# under the knot it starts out on the knot's back, then settles onto the neck
		y = np.maximum(y, 0.118 - 0.5 * (z + 0.036) * 0 - 0.9 * (-0.036 - z))
		y = y + 0.004 * np.cos(xs / w * PI / 2) * 0
		rows.append(np.stack([xs, y, np.full(nx, z)], axis=1))
	P = np.concatenate(rows)
	Q = face.flip(face.grid_quads(nz, nx))
	Vs.append(P)
	Fs.extend([tuple(int(k) + off for k in q) for q in Q])
	cols.append(np.concatenate([np.full(nx, 0.72 + 0.28 * (1 - abs(np.cos(j * 1.3)) * 0.4)) * (0.8 + 0.2 * np.cos(np.linspace(-1, 1, nx) * PI / 2)) for j in range(nz)]))
	off += len(P)
	# the ties
	n = 10
	for sgn in (-1, 1):
		zt = np.linspace(-0.03, -0.146, n)
		xc = sgn * (0.008 + 0.014 * np.linspace(0, 1, n) ** 1.3)
		rows = []
		for j in range(n):
			hw = 0.0065 - 0.0015 * j / (n - 1)
			xx = np.array([xc[j] - hw, xc[j] + hw])
			y = neck_back(xx, [zt[j]], 0.014)[0]
			y = np.maximum(y, 0.126 - 0.9 * (-0.03 - zt[j]))
			rows.append(np.stack([xx, y, np.full(2, zt[j])], axis=1))
		P = np.concatenate(rows)
		Q = face.flip(face.grid_quads(n, 2))
		Vs.append(P)
		Fs.extend([tuple(int(k) + off for k in q) for q in Q])
		cols.append(np.repeat(0.7 + 0.3 * np.cos(np.linspace(0, PI * 1.6, n) + sgn) ** 2, 2))
		off += len(P)
	ob = mu.mesh_from_arrays('durag_tails', np.concatenate(Vs), Fs, coll)
	mu.shade_smooth(ob)
	c = np.concatenate(cols)
	mu.set_color_attr(ob, np.stack([c, c, c], axis=1))
	ob.data.materials.append(mat)
	return ob


def gele(coll, mat):
	"""a stiff aso-oke gele: a band wrapped round the head, two pleated wings fanning up and out,
	and a taller fan between them, all leaning back"""
	M = cap_model(0.006)
	M.add(torus(V(0, 0.02, 0.08), 0.103, 0.026, rot_x(np.radians(-18))), 0.025)
	# wings and the middle fan: flat, wide shells
	for ang, c, r in ((30, V(0.068, 0.045, 0.172), (0.12, 0.022, 0.066)), (-30, V(-0.068, 0.045, 0.172), (0.12, 0.022, 0.066)), (0, V(0.0, 0.058, 0.19), (0.088, 0.024, 0.075))):
		R = rot_y(np.radians(ang)) @ rot_x(np.radians(-34))
		M.add(ellipsoid(c, r, R), 0.045)
	# pleats radiating from the knot at the back
	knot = V(0, 0.09, 0.07)
	pleat = lambda P: np.sin(np.arctan2(P[:, 0], P[:, 2] - 0.05) * 16)
	M.disp(lambda P, F: -0.0045 * pleat(P) * smoothstep(0.1, 0.15, P[:, 2]), HLO, HHI)
	g = make('hair_gele', M, coll, h=0.0028, lo=V(-0.25, -0.16, -0.05), hi=V(0.25, 0.22, 0.36),
		mask=lambda P: np.minimum(hairline('gele')(P), 1.0), budget=1000, rim=0.0025, mats=[mat],
		shade=lambda P: 0.7 + 0.3 * (0.5 + 0.5 * pleat(P)), relax=2)
	uv_wrap(g, 0.2)
	return g


def uv_wrap(ob, scale=0.2, centre=(0.0, 0.02)):
	"""UVs for cloth wrapped round the head: arc length around the vertical axis (seam at the back) by
	height, in metres / scale, so a print runs continuously round the band and up the fans"""
	vi, ls, lt = mu.loop_arrays(ob)
	P = mu.verts_of(ob)[vi]
	x, y = P[:, 0] - centre[0], P[:, 1] - centre[1]
	ang = np.arctan2(x, -y)
	U = ang * 0.11
	W = P[:, 2] + 0.35 * np.maximum(0.0, np.sqrt(x * x + y * y) - 0.11)
	for f in range(len(lt)):
		a_, n_ = ls[f], lt[f]
		u = ang[a_:a_ + n_]
		if u.max() - u.min() > PI:
			U[a_:a_ + n_] = np.where(u < 0, u + 2 * PI, u) * 0.11
	mu.set_uv(ob, np.stack([U, W], axis=1) / scale)


# ------------------------------------------------------------------ hats

def cap_hat_mask(P):
	m = hairline('cap')(P)
	brim = (P[:, 1] < -0.06) & (np.abs(P[:, 2] - 0.06 + (P[:, 1] + 0.1) * 0.2) < 0.012)
	return np.where(brim, 1.0, m)


def hat_models():
	"""{hat: (distance field, mask)}: each hat's solid and where it is kept (the mesh is the field's surface
	where the mask is positive); hat_parts meshes these, and hair under a hat is kept clear of them"""
	out = {}
	# face cap: crown, a curved brim, a button
	Mc = cap_model(0.013)
	Mc.add(ellipsoid(V(0, -0.118, 0.06), (0.09, 0.085, 0.0065), rot_x(np.radians(12))), 0.004)
	Mc.add(sphere(V(0, 0.01, 0.158), 0.008), 0.004)
	out['cap'] = (Mc, cap_hat_mask)
	# beanie: a soft knit dome with a turned-up cuff
	bhl = lambda P: P[:, 2] - np.interp(theta(P), [k[0] for k in HAIRLINES['beanie']], [k[1] for k in HAIRLINES['beanie']])
	cuff = lambda P: smoothstep(0.047, 0.039, bhl(P))
	Mb = cap_model(0.011)
	Mb.add(ellipsoid(V(0, 0.018, 0.068), (0.103, 0.113, 0.11)), 0.035)
	Mb.disp(lambda P, F: -0.0042 * cuff(P), HLO, HHI)
	out['beanie'] = (Mb, hairline('beanie'))
	# fila: a band and a soft crown folded over to one side
	Mf = Model()
	Mf.add(round_cone(V(0, 0.012, 0.035), V(0, 0.012, 0.085), 0.103, 0.106, squash=(V(0, 1, 0), 1.15)))
	Mf.sub(cap_model(0.003).as_prim(), 0.0)
	Mf.add(ellipsoid(V(0.03, 0.012, 0.112), (0.122, 0.11, 0.036), rot_y(np.radians(-16))), 0.03)
	out['fila'] = (Mf, lambda P: P[:, 2] - 0.04 + (P[:, 1]) * 0.08)
	# bucket hat: crown and a sloping brim
	Mk = cap_model(0.014)
	Mk.add(ellipsoid(V(0, 0.012, 0.075), (0.108, 0.118, 0.1)), 0.02)

	def brim_f(P):
		z = P[:, 2]
		rho = np.sqrt(P[:, 0] ** 2 + ((P[:, 1] - 0.012) / 1.08) ** 2)
		# a cone surface sloping down outward, 4 mm thick, from rho 0.1 to 0.16
		s_ = np.clip((rho - 0.1) / 0.06, 0, 1)
		zc = 0.05 - 0.032 * s_
		d = np.abs(z - zc) - 0.003
		return np.maximum(d, np.maximum(rho - 0.162, 0.095 - rho))
	Mk.add(custom(brim_f, V(-0.17, -0.17, 0.0), V(0.17, 0.19, 0.06), 'brim'), 0.006)
	out['bucket'] = (Mk, lambda P: P[:, 2] - 0.015)
	# mortarboard's skull cap
	Mm = cap_model(0.0145)
	Mm.add(ellipsoid(V(0, 0.012, 0.15), (0.06, 0.06, 0.012)), 0.02)
	out['board'] = (Mm, hairline('board'))
	return out


CROWN = dict(r0=0.1, k_y=1.06, cy=0.012, base=0.072)


def hat_parts(coll, mats):
	out = {}
	gold = mats['gold']
	HM = hat_models()
	# face cap: crown, a curved brim, a button
	Mc = HM['cap'][0]
	cap = make('hat_cap', Mc, coll, h=0.0018, lo=V(-0.13, -0.22, -0.05), hi=V(0.13, 0.15, 0.19), mask=cap_hat_mask, budget=400, rim=0.002, mats=[mats['cap']],
		shade=lambda P: 0.85 + 0.15 * smoothstep(-0.1, -0.06, -np.abs(P[:, 1] + 0.12)))
	out['cap'] = [cap.name]
	# beanie: a soft knit dome with a turned-up cuff and a pom. The ribs are shading only: at this
	# triangle count real ribs alias into creases (it read as a folded paper hat)
	bhl = lambda P: P[:, 2] - np.interp(theta(P), [k[0] for k in HAIRLINES['beanie']], [k[1] for k in HAIRLINES['beanie']])
	Mb = HM['beanie'][0]
	rib = lambda P: 0.5 + 0.5 * np.sin(np.arctan2(P[:, 0], -P[:, 1]) * 40)
	bea = make('hat_beanie_knit', Mb, coll, h=0.002, lo=VLO, hi=VHI, mask=hairline('beanie'), budget=460, rim=0.003, mats=[mats['beanie']],
		shade=lambda P: (0.8 + 0.2 * rib(P)) * (1 - 0.22 * np.exp(-((bhl(P) - 0.043) / 0.004) ** 2)) * (0.9 + 0.1 * smoothstep(0.02, 0.1, bhl(P))))
	Mpom = Model().add(sphere(V(0, 0.016, 0.19), 0.03))
	coily(Mpom, 0.0028, 0.011, 61, HLO, HHI)
	pom = make('hat_beanie_pom', Mpom, coll, h=0.0016, lo=V(-0.05, -0.04, 0.14), hi=V(0.05, 0.07, 0.24), budget=170, mats=[mats['pom']], shade=ao_from_noise(0.008, 61, 0.7))
	out['beanie'] = [mu.join([bea, pom], 'hat_beanie').name]
	# fila: a band and a soft crown folded over to one side
	Mf = HM['fila'][0]
	fila = make('hat_fila', Mf, coll, h=0.0022, lo=V(-0.18, -0.16, 0.0), hi=V(0.2, 0.18, 0.24),
		mask=HM['fila'][1], budget=440, rim=0.0, mats=[mats['cloth_top']],
		shade=lambda P: 0.85 + 0.15 * smoothstep(0.1, 0.16, P[:, 2]))
	uv_wrap(fila, 0.2, (0.0, 0.012))
	out['fila'] = [fila.name]
	# bucket hat: crown and a sloping brim
	Mk = HM['bucket'][0]
	bucket = make('hat_bucket', Mk, coll, h=0.0018, lo=V(-0.18, -0.18, 0.0), hi=V(0.18, 0.2, 0.2),
		mask=HM['bucket'][1], budget=560, mats=[mats['bucket']],
		shade=lambda P: 0.82 + 0.18 * smoothstep(0.05, 0.08, P[:, 2]))
	out['bucket'] = [bucket.name]
	# gold crown: a band of six points with a lip at the base and a ball on each point, modelled
	# directly as flat-shaded polygons (a distance field melted the points into blobs)
	crown = crown_mesh(coll, gold)
	gem = make('hat_crown_gem', Model().add(ellipsoid(V(0, -0.0985, 0.098), (0.011, 0.005, 0.013))), coll, h=0.001, lo=V(-0.02, -0.116, 0.08), hi=V(0.02, -0.085, 0.12), budget=60, mats=[mats['gem']], relax=0)
	out['crown'] = [mu.join([crown, gem], 'hat_crown').name]
	# mortarboard: skull cap, square board, gold tassel. The board is a flat box of its own (meshed with
	# the cap from a field, its top came out wavy); the cap stands off the scalp by more than any hatted
	# hair (curls came through it)
	Mm = HM['board'][0]
	cap_b = make('hat_board_cap', Mm, coll, h=0.0018, lo=V(-0.15, -0.15, -0.1), hi=V(0.15, 0.17, 0.19), mask=hairline('board'), budget=300, rim=0.002, mats=[mats['board']], relax=2)
	bz, half, th_ = 0.163, 0.152, 0.006
	cs = [V(np.cos(a) * half * 2 ** 0.5, 0.012 + np.sin(a) * half * 2 ** 0.5, 0) for a in (0.0, PI / 2, PI, 3 * PI / 2)]
	BV = np.array([c + V(0, 0, bz - th_) for c in cs] + [c + V(0, 0, bz + th_) for c in cs])
	BF = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
	slab = mu.mesh_from_arrays('hat_board_slab', BV, BF, coll)
	mu.triangulate(slab)
	slab.data.materials.append(mats['board'])
	mu.ensure_col(slab)
	button = make('hat_board_button', Model().add(sphere(V(0, 0.012, bz + th_ + 0.002), 0.007)), coll, h=0.0012, lo=V(-0.02, -0.01, 0.15), hi=V(0.02, 0.035, 0.19), budget=40, mats=[mats['board']], relax=0, fit=None)
	board = mu.join([cap_b, slab, button], 'hat_board_cap_all')
	tp = [V(0.0, 0.012, 0.172), V(0.06, -0.05, 0.1705), V(0.1, -0.092, 0.1705), V(0.106, -0.098, 0.15), V(0.108, -0.1, 0.1)]
	tassel = make('hat_board_tassel', Model().add(polyline(tp, [0.0025, 0.0025, 0.0025, 0.004, 0.0065], 0.004)), coll, h=0.0012, budget=140, mats=[gold], relax=0)
	out['board'] = [mu.join([board, tassel], 'hat_board').name]
	return out


def crown_mesh(coll, mat, n=36):
	# (round enough to sit outside every hatted hair, the afro's coils came through a tighter band)
	r0, k_y, cy = CROWN['r0'], CROWN['k_y'], CROWN['cy']
	top = lambda a: 0.128 + 0.047 * np.maximum(0, np.cos(a * 6)) ** 3
	Vs, Q = [], []
	prof = lambda a: [(r0 - 0.0035, 0.072), (r0 + 0.0042, 0.072), (r0 + 0.0042, 0.0815), (r0 + 0.0006, 0.0845), (r0, top(a)), (r0 - 0.0035, top(a))]
	m = 6
	for c in range(n):
		a = 2 * PI * c / n
		for r, z in prof(a):
			Vs.append(V(np.sin(a) * r, cy - np.cos(a) * r * k_y, z))
	for c in range(n):
		c2 = (c + 1) % n
		for k in range(m):
			k2 = (k + 1) % m
			Q.append((c * m + k, c2 * m + k, c2 * m + k2, c * m + k2))
	# a ball on each point: a small octahedron
	for k in range(6):
		a = k * PI / 3
		ctr = V(np.sin(a) * (r0 - 0.0005), cy - np.cos(a) * (r0 - 0.0005) * k_y, top(a) + 0.0045)
		base = len(Vs)
		rr = 0.0062
		for d in (V(1, 0, 0), V(-1, 0, 0), V(0, 1, 0), V(0, -1, 0), V(0, 0, 1), V(0, 0, -1)):
			Vs.append(ctr + d * rr)
		for f in ((0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)):
			Q.append(tuple(base + i for i in f))
	ob = mu.mesh_from_arrays('hat_crown_gold', np.array(Vs), Q, coll)
	mu.recalc_normals(ob)
	mu.triangulate(ob)
	me = ob.data
	me.polygons.foreach_set('use_smooth', np.zeros(len(me.polygons), dtype=bool))
	me.update()
	me.materials.append(mat)
	return ob


# ------------------------------------------------------------------ beards

def beard_mask(P, raise_=0.0):
	"""positive where a beard grows: lower face in front of the ears, clear of the nose and lips. The
	top edge is a real beard line: level with the sideburn at the ear, sloping down across the cheek
	to the corner of the moustache (not up under the eyes)"""
	x, y, z = P[:, 0], P[:, 1], P[:, 2]
	ax = np.abs(x)
	m = 1.22 - theta(P)
	cheek = -0.05 + 0.054 * smoothstep(0.045, 0.097, ax) ** 1.4 + raise_
	m = np.minimum(m, cheek - z)
	m = np.minimum(m, z + 0.17)
	m = np.minimum(m, 0.05 - y)
	m = np.minimum(m, np.maximum(ax - 0.033, -(z + 0.064)))
	lips = 1 - np.sqrt((x / 0.0305) ** 2 + ((z - MOUTH[2]) / 0.0105) ** 2)
	return np.minimum(m, -lips * 0.012)


def must_mask(P):
	x, z = P[:, 0], P[:, 2]
	t = (x / 0.031) ** 2
	lo = MOUTH[2] + 0.0072 - 0.007 * t
	hi = MOUTH[2] + 0.0155 - 0.002 * t
	return np.minimum(0.031 - np.abs(x), np.minimum(z - lo, hi - z))


def beard_parts(coll, mats):
	global _SNAP
	_SNAP = HAIRLINE_GAP
	try:
		return _beard_parts(coll, mats)
	finally:
		_SNAP = None


def _beard_parts(coll, mats):
	hair, stub = mats['hair'], mats['stubble']
	out = {}
	lo, hi = V(-0.12, -0.15, -0.2), V(0.12, 0.06, 0.02)
	st = make('beard_stubble', HEAD.copy().offset(0.0018), coll, h=0.0016, lo=lo, hi=hi, mask=lambda P: np.maximum(beard_mask(P), must_mask(P)), budget=300, rim=0.0, mats=[stub], relax=2, pre=3.0)
	out['stubble'] = [st.name]
	Mf = HEAD.copy()
	# thicker on the chin, tapering to almost nothing along its edge, so the beard grows out of the
	# cheek instead of sitting on it like a mask
	edge = lambda P: smoothstep(0.0, 0.015, beard_mask(P))
	must_t = lambda P: 0.0042 * smoothstep(0.0, 0.003, must_mask(P))
	Mf.disp(lambda P, F: -np.maximum(0.0012 + (0.0024 + 0.0055 * smoothstep(-0.07, -0.13, P[:, 2])) * edge(P), must_t(P)), HLO, HHI)
	Mf.disp(lambda P, F: -0.0017 * (0.65 * value_noise(P, 0.008, 71) + 0.35 * value_noise(P, 0.0036, 74) + 0.4) * np.maximum(edge(P), smoothstep(0.0, 0.003, must_mask(P))), HLO, HHI)
	full = make('beard_full', Mf, coll, h=0.0016, lo=lo, hi=hi, mask=lambda P: np.maximum(beard_mask(P, 0.0), must_mask(P)), budget=440, rim=0.0, mats=[hair],
		shade=lambda P: ao_from_noise(0.009, 71, 0.62)(P) * (0.84 + 0.16 * smoothstep(-0.03, -0.1, P[:, 2])), relax=2, pre=3.0)
	out['full'] = [full.name]
	def goatee_mask(P):
		x, z = P[:, 0], P[:, 2]
		chin = np.minimum(0.024 - np.abs(x), np.minimum((MOUTH[2] - 0.0095) - z, z + 0.15))
		return np.maximum(chin, must_mask(P))
	Mg = HEAD.copy().offset(0.0055)
	coily(Mg, 0.0018, 0.008, 72, HLO, HHI)
	goatee = make('beard_goatee', Mg, coll, h=0.0014, lo=lo, hi=hi, mask=goatee_mask, budget=240, rim=0.0018, mats=[hair], shade=ao_from_noise(0.008, 72, 0.6), relax=2, pre=3.0)
	out['goatee'] = [goatee.name]
	Mm = HEAD.copy().offset(0.005)
	must = make('beard_moustache', Mm, coll, h=0.0012, lo=lo, hi=hi, mask=must_mask, budget=160, rim=0.0016, mats=[hair], relax=2, pre=3.0)
	out['moustache'] = [must.name]
	out['none'] = []
	return out


# ------------------------------------------------------------------ glasses and earrings

def glasses_parts(coll, mats):
	frame, dark = mats['frame'], mats['lens_dark']
	out = {}
	yf = -0.104  # rim plane in front of the eyes
	ez = EYE[2] + 0.003
	ear = V(0.102, 0.01, 0.012)

	def temples(M, x_out, z):
		for s in (-1, 1):
			M.add(polyline([V(s * x_out, yf + 0.004, z), V(s * 0.1, yf + 0.04, z + 0.002), V(s * ear[0], ear[1] - 0.012, ear[2]), V(s * (ear[0] - 0.003), ear[1] + 0.012, ear[2] - 0.012)], [0.0016] * 4, 0.003))

	# round frames
	M = Model()
	for s in (-1, 1):
		M.add(torus(V(s * EYE[0], yf, ez), 0.0205, 0.0019, rot_x(PI / 2)))
	M.add(polyline([V(-0.021, yf, ez + 0.006), V(0, -0.1, ez + 0.009), V(0.021, yf, ez + 0.006)], [0.0017] * 3, 0.002))
	temples(M, EYE[0] + 0.02, ez + 0.004)
	GL, GH = V(-0.118, -0.125, -0.03), V(0.118, 0.035, 0.045)
	out['round'] = [make('glasses_round', M, coll, h=0.0007, lo=GL, hi=GH, budget=320, mats=[frame], relax=0).name]
	# square frames
	M = Model()
	def sq_rim(P, s):
		q = P - V(s * EYE[0], yf, ez)
		bx, bz = np.abs(q[:, 0]) - 0.022 + 0.004, np.abs(q[:, 2]) - 0.0165 + 0.004
		rect = np.sqrt(np.maximum(bx, 0) ** 2 + np.maximum(bz, 0) ** 2) + np.minimum(np.maximum(bx, bz), 0) - 0.004
		return np.maximum(np.abs(rect) - 0.0019, np.abs(q[:, 1]) - 0.0021)
	for s in (-1, 1):
		M.add(custom((lambda s: lambda P: sq_rim(P, s))(s), V(s * EYE[0] - 0.03, yf - 0.004, ez - 0.024), V(s * EYE[0] + 0.03, yf + 0.004, ez + 0.024), 'sqrim'))
	M.add(polyline([V(-0.019, yf, ez + 0.008), V(0, -0.1, ez + 0.009), V(0.019, yf, ez + 0.008)], [0.0018] * 3, 0.002))
	temples(M, EYE[0] + 0.024, ez + 0.01)
	sq = make('glasses_square', M, coll, h=0.0007, lo=GL, hi=GH, budget=340, mats=[frame], relax=0)
	# (KIT_REV 12) the decimation bridged the square rims' openings with big frame-coloured triangles (28, up to 4.5 cm2:
	# one lens read as filled in): every face whose middle lies inside a lens opening goes
	open_lenses(sq, yf, ez, 0.016)
	out['square'] = [sq.name]
	# shades: dark lenses with a top bar
	M = Model()
	for s in (-1, 1):
		M.add(ellipsoid(V(s * (EYE[0] + 0.002), yf + 0.001, ez - 0.002), (0.026, 0.0025, 0.0185), rot_y(s * np.radians(4))), 0.0)
	M.add(capsule(V(-0.068, yf + 0.0005, ez + 0.017), V(0.068, yf + 0.0005, ez + 0.017), 0.0028), 0.002)
	temples(M, EYE[0] + 0.026, ez + 0.014)
	sh = make('glasses_shades', M, coll, h=0.0008, lo=GL, hi=GH, budget=300, mats=[dark, frame],
		mat_fn=lambda C: np.where((np.abs(C[:, 2] - ez - 0.017) < 0.0035) | (np.abs(C[:, 0]) > EYE[0] + 0.026), 1, 0), relax=0)
	out['shades'] = [sh.name]
	out['noGlasses'] = []
	return out


def open_lenses(ob, yf, ez, r):
	"""deletes the faces whose middles lie within r of either eye's axis in the rim's plane (a lens opening)"""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	gone = []
	for f in bm.faces:
		c = f.calc_center_median()
		if abs(c.y - yf) < 0.006 and np.hypot(abs(c.x) - EYE[0], c.z - ez) < r:
			gone.append(f)
	if gone:
		bmesh.ops.delete(bm, geom=gone, context='FACES')
		bm.to_mesh(ob.data)
	bm.free()
	ob.data.validate()
	log('glasses', ob.name, 'faces in the lens openings removed', len(gone))


# under a hijab or a khimar (hijab.py) the glasses' arms end here (head-local y), just under the cloth's edge at the
# temples: the rest of each arm runs under the cloth to the ear, out of sight (kept, it came through the cloth)
GLASSES_WRAP_CUT = -0.072


def glasses_wrap(coll, glasses):
	"""{style: [objects]}: each pair with its arms cut at GLASSES_WRAP_CUT, for a covered head (manifest glassesWrap)"""
	out = {}
	for style, names in glasses.items():
		out[style] = []
		for nm in names:
			src = bpy.data.objects[nm]
			ob = src.copy()
			ob.data = src.data.copy()
			ob.name = nm + '_wrap'
			coll.objects.link(ob)
			bm = bmesh.new()
			bm.from_mesh(ob.data)
			gone = [v for v in bm.verts if v.co.y > GLASSES_WRAP_CUT and abs(v.co.x) > 0.055]
			bmesh.ops.delete(bm, geom=gone, context='VERTS')
			bm.to_mesh(ob.data)
			bm.free()
			ob.data.validate()
			out[style].append(ob.name)
	return out


def earrings(coll, mats):
	M = Model()
	for s in (-1, 1):
		M.add(torus(V(s * 0.099, 0.012, -0.05), 0.0075, 0.0018, rot_y(PI / 2) @ rot_x(np.radians(10))))
		M.add(sphere(V(s * 0.1, 0.01, -0.041), 0.0028), 0.001)
	return make('jewel_earrings', M, coll, h=0.0007, lo=V(-0.12, -0.02, -0.07), hi=V(0.12, 0.04, -0.02), budget=200, mats=[mats['gold']], relax=0)


# ------------------------------------------------------------------ face

def face_parts(coll, mats):
	out = {}
	Ve, Fe, Me = face.eyeballs()
	eyes = mu.mesh_parts('eyes', [(Ve, Fe, Me)], [mats['eye_white'], mats['iris'], mats['pupil'], mats['iris_rim'], mats['catchlight']], coll)
	mu.shade_smooth(eyes)
	out['eyeballs'] = eyes.name
	out['eyes'] = {}
	for shape in ('round', 'almond', 'sleepy'):
		for fem in (False, True):
			Vl, Fl, Ml = face.lids(shape, fem)
			nm = f'eyes_{shape}' + ('_f' if fem else '')
			ob = mu.mesh_parts(nm, [(Vl, Fl, Ml)], [mats['skin'], mats['lash']], coll)
			mu.shade_smooth(ob)
			# the lids shade into the face (face.lid_normals)
			mv = np.zeros(len(Vl), dtype=np.int64)
			for f, m_ in zip(Fl, Ml):
				mv[list(f)] = np.maximum(mv[list(f)], m_)
			N = face.lid_normals(HEAD, np.asarray(Vl, dtype=np.float64), mv, FACE)
			ob.data.normals_split_custom_set_from_vertices([tuple(n) for n in N])
			out['eyes'][shape + ('_f' if fem else '')] = ob.name
	out['brows'] = {}
	for kind in ('soft', 'bold', 'arched'):
		Vb, Qb = face.brows(HEAD, kind)
		ob = mu.mesh_parts(f'brows_{kind}', [(Vb, Qb, 0)], [mats['brow']], coll)
		mu.recalc_normals(ob)
		mu.shade_smooth(ob)
		out['brows'][kind] = ob.name
	out['mouths'] = {}
	for kind in ('smile', 'grin', 'smirk', 'neutral'):
		parts = face.mouth_parts(HEAD, kind)
		ob = mu.mesh_parts(f'mouth_{kind}', parts, [mats['lip'], mats['teeth'], mats['mouth']], coll)
		mu.cut_by_mask(ob, lambda P: HEAD.eval(P) + 0.0004)
		mu.remove_small_islands(ob, 6)
		mu.decimate(ob, 170, symmetric=kind != 'smirk')
		mu.shade_smooth(ob)
		out['mouths'][kind] = ob.name
	return out
