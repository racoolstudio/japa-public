"""
Garments, fitted to each body: the body's distance field grown by a (position-dependent) ease,
plus garment-specific volumes (collars, hoods, skirts, the agbada's robe, puffer baffles), meshed,
cut along hems / necklines / cuffs with exact edges, decimated, relaxed, rimmed, UV-mapped in
metres (so fabric prints tile at one size everywhere) and skinned by weight transfer from the body.
"""
import os
import time
import numpy as np
import bpy
import sdf
from sdf import Model, sphere, ellipsoid, round_cone, capsule, polyline, rbox, torus, custom, halfspace, rot_x, rot_y, rot_z, value_noise
import body
from body import V, smoothstep
import meshutil as mu
import rig
import headkit as hk

PI = np.pi
UV_M = 0.32  # metres per UV unit
# per-garment fit settings ('<garment>.<knob>' or '<garment>.<knob>.<sex>'), read through tune(); the defaults are in
# the garment code. KIT_REV 9 (.qa/r4/E4): the woman's KIT_REV 8 body moved her garments' fitstats cells off KIT_REV 7's
# (31 worse); these were searched per look on saved kits with .qa/r4/E4/tools/fitlab.py (each look's garments are its
# own) and confirmed by full builds: her singlet and the buba keep the fine openings, her trousers are a little looser,
# the gown roomier round the hips; the man's garments are KIT_REV 8's (his body is KIT_REV 7's: without the fine opening
# his senator's seated lap came out worse, 15 -> 19 bottom>top, .qa/r4/E4/after/b2)
TUNE = {
	'buba.budget': 1030,
	'buba.ease': 0.014,
	'buba.fine': 1,
	'buba.soft': 0.012,
	'gown.ease.f': 0.019,
	'gown.hip.f': 0.008,
	'gown.over.f': 0.02,
	'iro.budget': 510,
	'iro.ease': 0.0088,
	'polo.budget.f': 700,
	'polo.cling': 0.7,
	'polo.ease.f': 0,
	'shorts.budget.f': 520,
	'shorts.clear.f': 0.005,
	'shorts.t.f': 0.013,
	'singlet.budget.f': 620,
	'singlet.ease.f': 0.0088,
	'singlet.fine.f': 1,
	'singlet.soft.f': 0.006,
	'sitgap.gown.f': 0.013,
	'skirt.budget': 520,
	'skirt.ease': 0.0065,
	'trousers.budget.f': 500,
	'trousers.t.f': 0.011,
}


def tune(key, default, sex=None):
	if sex is not None and f'{key}.{sex}' in TUNE:
		return TUNE[f'{key}.{sex}']
	return TUNE.get(key, default)


class Fit:
	"""geometry helpers for one body"""

	def __init__(self, sex):
		self.sex = sex
		self.s = s = body.skeleton(sex)
		# (fitted to the 10 Oct field, the old head included: the smooth head (KIT_REV 7) stays inside it round the
		# neck and under the jaw to within 5 mm, and the clothes come out exactly as before)
		self.body = body.body_model(sex, legacy_head=True)
		self.m = sex == 'm'
		self.sh = s['shoulder']
		self.el = s['elbow']
		self.wr = s['wrist']
		self.d = s['arm_dir']
		self.ua = np.linalg.norm(self.el - self.sh)
		self.fa = np.linalg.norm(self.wr - self.el)
		# the head alone: tops keep clear of the chin and jaw (no webs between chin and chest)
		self.head = body.head_model_v1(fem=not self.m).transformed(V(0, 0, s['head_z']), body.HEAD_SCALE)

	def clear_head(self, gap=0.016):
		return lambda P: self.head.eval(P) - gap

	def no_head(self, gap=0.03, top=0.05):
		"""keeps a top off the head: below the neckline height, or out at the shoulders but never
		above them, and always `gap` clear of the head itself (bigger than the garment's ease, or the
		grown head comes along as a hood)"""
		nz = self.s['neck'][2]
		def f(P):
			z = P[:, 2]
			a = np.maximum((nz + 0.012) - z, np.minimum(self.neck_r(P) - 0.13, (nz + top) - z))
			return np.minimum(a, self.head.eval(P) - gap)
		return f

	def arm(self, P):
		"""(t along the arm from the shoulder joint, radial distance) on the arm of each point's side"""
		q = np.stack([np.abs(P[:, 0]), P[:, 1], P[:, 2]], axis=1) - self.sh
		t = q @ self.d
		rad = np.linalg.norm(q - np.outer(t, self.d), axis=1)
		return t, rad

	def leg(self, P):
		"""(height above the ankle along the leg line, radial distance from the leg line)"""
		s = self.s
		hp, an = s['hip'], s['ankle']
		q = np.stack([np.abs(P[:, 0]), P[:, 1], P[:, 2]], axis=1) - an
		ax = (hp - an) / np.linalg.norm(hp - an)
		t = q @ ax
		rad = np.linalg.norm(q - np.outer(t, ax), axis=1)
		return t, rad

	def neck_r(self, P):
		return np.sqrt(P[:, 0] ** 2 + (P[:, 1] - 0.015) ** 2)

	def ease(self, t_fn):
		"""the body grown by t(P)"""
		M = self.body.copy()
		M.disp(lambda P, F: -t_fn(P), V(-2, -2, -2), V(2, 2, 3))
		return M


def hang(F, M, z_from=None, ramp=0.07, depth=0.42, step=0.004, dz=0.006, prism=None, aline=None, flare=0.0, n_dirs=72, aramp=0.05, folds=None, cling=0.0):
	"""cloth below z_from hangs straight down from everything above it, wrapped round it as a convex
	cross-section: a top no longer follows the body back in under the hips and the seat (that rolled its
	hem into a peplum), and it spans the hollows instead of following them (hung from the seat's two
	cheeks, the hem kept their two lobes and a notch between them: a bustle). Worked out on a grid: per
	height the torso's section (grown down from above, the arms left out) and its convex hull, blended in
	over `ramp` below z_from. prism=z (a loose tunic down to a hem at z): every height takes the hull of
	all the sections down to z, so it falls straight from the bust past the hips (hung from above only, it
	nipped in at the waist and flared out over the hips and the seat: a peplum). aline=z (a loose tunic down
	to a hem at z, instead of prism): it falls from the bust in a soft A-line, in every direction round the
	body a straight line from the bust out to where the hips or the seat first need the room, then straight
	down, `flare` more at the hem (the prism took the hips' and the seat's width all the way up to the bust:
	a box whose corners stuck out at the hips from behind). cling (with aline): how far the cloth comes back in
	towards the body between the bust and the top of the hips (0: the straight A-line, 1: on the body), so a
	woman's top shows her waist instead of falling from the bust like a tent. See _aline"""
	s = F.s
	z_from = s['hips'][2] + 0.05 if z_from is None else z_from
	base = M.copy()
	X = np.arange(-0.3, 0.3 + 1e-9, step)
	Y = np.arange(-0.32, 0.32 + 1e-9, step)
	Z = np.arange(z_from - depth, z_from + dz * 0.5, dz)
	GX, GY = np.meshgrid(X, Y, indexing='ij')
	P2 = np.stack([GX.ravel(), GY.ravel()], axis=1)
	ic, jc = int(np.argmin(np.abs(X))), int(np.argmin(np.abs(Y - s['hips'][1])))
	vol = np.empty((len(X), len(Y), len(Z)))
	hT = None
	comps = {}

	def grow(m, n):
		for _ in range(n):
			g = m.copy()
			g[1:] |= m[:-1]
			g[:-1] |= m[1:]
			g[:, 1:] |= m[:, :-1]
			g[:, :-1] |= m[:, 1:]
			m = g
		return m
	for k in range(len(Z) - 1, -1, -1):
		f = base.eval(np.c_[P2, np.full(len(P2), Z[k])]).reshape(len(X), len(Y))
		# only the torso hangs (hung too, an arm's sections made a curtain down from the sleeve)
		h = f if hT is None else np.minimum(f, hT)
		# the torso: the inside cells joined to the middle (the arms are apart from it below the chest)
		inside = h < 0
		comp = np.zeros_like(inside)
		comp[ic, jc] = inside[ic, jc]
		for _ in range(400):
			g = grow(comp, 1) & inside
			if (g == comp).all():
				break
			comp = g
		near = grow(comp, 14)
		hT = np.where(near, h, sdf.CLAMP)
		hull = _hull2d(P2[comp.ravel()])
		dh = _poly_sdf(hull, P2).reshape(len(X), len(Y)) if len(hull) >= 3 else h
		# blended from the plain hang to the hull below z_from; an arm keeps its own field
		t = float(smoothstep(z_from, z_from - ramp, Z[k]))
		arm = inside & ~comp
		v = np.where(arm, f, (1 - t) * h + t * np.minimum(dh, h))
		vol[:, :, k] = v
		if prism is not None or aline is not None:
			comps[k] = comp
	if aline is not None:
		_aline(F, vol, comps, P2, GX, GY, Z, z_from, aline, step, flare, n_dirs, aramp, folds, cling)
	if prism is not None:
		U = np.zeros((len(X), len(Y)), dtype=bool)
		for k, c in comps.items():
			if Z[k] >= prism:
				U |= c
		dU = _poly_sdf(_hull2d(P2[U.ravel()]), P2).reshape(len(X), len(Y))
		d = F.d
		for k in range(len(Z)):
			t = float(smoothstep(z_from, z_from - 2 * ramp, Z[k]))
			v = vol[:, :, k]
			# kept clear of the hanging arm and its sleeve (grown into it, the tunic's side joined the sleeve
			# and stretched up with raised arms in wings)
			xa = F.sh[0] + (F.sh[2] - Z[k]) * d[0] / max(-d[2], 1e-6)
			da = np.sqrt(((np.abs(GX) - xa) * -d[2]) ** 2 + (GY - F.sh[1]) ** 2)
			dP = np.maximum(dU, 0.11 - da)
			vol[:, :, k] = np.minimum(v, (1 - t) * v + t * dP)
	lo, hi = V(X[0], Y[0], Z[0]), V(X[-1], Y[-1], Z[-1])

	def f(P):
		out = np.full(len(P), sdf.CLAMP)
		ins = np.all((P >= lo) & (P <= hi), axis=1)
		if ins.any():
			Q = P[ins]
			u = (Q[:, 0] - X[0]) / step
			v = (Q[:, 1] - Y[0]) / step
			w = (Q[:, 2] - Z[0]) / dz
			i0 = np.clip(np.floor(u).astype(int), 0, len(X) - 2)
			j0 = np.clip(np.floor(v).astype(int), 0, len(Y) - 2)
			k0 = np.clip(np.floor(w).astype(int), 0, len(Z) - 2)
			fu, fv, fw = (u - i0)[:, None], (v - j0)[:, None], (w - k0)
			acc = 0.0
			for di in (0, 1):
				for dj in (0, 1):
					for dk in (0, 1):
						wt = (fu[:, 0] if di else 1 - fu[:, 0]) * (fv[:, 0] if dj else 1 - fv[:, 0]) * (fw if dk else 1 - fw)
						acc = acc + wt * vol[i0 + di, j0 + dj, k0 + dk]
			out[ins] = acc
		return out
	M.add(custom(f, lo, V(X[-1], Y[-1], z_from)), 0.0)
	return M


def _aline(F, vol, comps, P2, GX, GY, Z, z_from, hem, step, flare, n_dirs, ramp, folds=None, cling=0.0):
	"""hang(aline=...): the tunic's field blended into vol (see hang). Each height's torso section is
	described by its support function (how far it reaches in each of n_dirs directions round the body);
	in each direction the tunic reaches out along the least concave, never-narrowing profile over the
	depth below z_from that covers the sections: a straight line from the bust out to where the hips or
	the seat first need it, then straight down. A section is then the body's own rounded outline
	(the intersection of the half-planes), never wider than the body below it needs"""
	ks = [k for k in range(len(Z)) if Z[k] >= hem - 0.03 and comps[k].any()]
	ks.sort(key=lambda k: -Z[k])
	d = np.array([z_from - Z[k] for k in ks])
	ang = 2 * PI * (np.arange(n_dirs) + 0.5) / n_dirs
	U = np.stack([np.sin(ang), -np.cos(ang)], axis=1)  # 0 = the front (-y), pi/2 = the left side (+x)
	yc = float(F.s['hips'][1])
	C = np.array([0.0, yc])
	H = np.array([((P2[comps[k].ravel()] - C) @ U.T).max(axis=0) + step * 0.5 for k in ks])  # (levels, dirs)

	def envelope(e):
		"""the least concave, never-decreasing profile over the depth that is >= e"""
		e = np.maximum.accumulate(np.asarray(e))
		hull = []
		for p in zip(d, e):
			while len(hull) >= 2 and (hull[-1][0] - hull[-2][0]) * (p[1] - hull[-2][1]) - (hull[-1][1] - hull[-2][1]) * (p[0] - hull[-2][0]) >= 0:
				hull.pop()
			hull.append(p)
		return np.interp(d, [h[0] for h in hull], [h[1] for h in hull])
	H_body = H.copy()
	H = np.stack([envelope(H[:, j]) for j in range(n_dirs)], axis=1)
	if cling:
		# in towards the waist: from under the bust down to the top of the hips (below that the A-line as before:
		# following the body there, the hem rolled in under the hips)
		zs = np.array([Z[k] for k in ks])
		hipz = F.s['hips'][2]
		c = cling * smoothstep(z_from, z_from - 0.07, zs) * smoothstep(hipz + 0.04, hipz + 0.09, zs)
		H = H - c[:, None] * (H - H_body)
	# a little fuller towards the hem, least at the front (it falls from the bust)
	dh = max(z_from - hem, 1e-3)
	H = H + flare * (np.clip(d / dh, 0, 1) ** 1.5)[:, None] * (0.55 + 0.45 * (1 - np.cos(ang)) / 2)[None, :]
	Q = np.stack([GX.ravel(), GY.ravel() - yc], axis=1)
	proj = Q @ U.T
	dd = F.d
	if folds:
		# soft folds falling from the waist to the hem: ridges standing out round the body (the section as
		# a plain outline read as a stiff shell)
		nf, amp = folds
		ga = np.arctan2(GX, -(GY - yc))
		ridge = (0.5 + 0.5 * np.cos(nf * ga + 0.6)) ** 1.5 * (0.6 + 0.4 * np.abs(np.sin(ga)))
	for i, k in enumerate(ks):
		dT = (proj - H[i][None, :]).max(axis=1).reshape(GX.shape)
		if folds:
			dT = dT - amp * float(smoothstep(0.1, 0.24, d[i])) * ridge
		# kept clear of the hanging arm and its sleeve, as the prism is
		xa = F.sh[0] + (F.sh[2] - Z[k]) * dd[0] / max(-dd[2], 1e-6)
		da = np.sqrt(((np.abs(GX) - xa) * -dd[2]) ** 2 + (GY - F.sh[1]) ** 2)
		dP = np.maximum(dT, 0.11 - da)
		t = float(smoothstep(z_from, z_from - ramp, Z[k]))
		v = vol[:, :, k]
		vol[:, :, k] = np.minimum(v, (1 - t) * v + t * dP)


def _hull2d(P):
	"""convex hull of 2D points (monotone chain), counter-clockwise"""
	P = np.unique(np.round(P, 6), axis=0)
	if len(P) < 3:
		return P
	P = P[np.lexsort((P[:, 1], P[:, 0]))]
	cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
	lower, upper = [], []
	for p in P:
		while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
			lower.pop()
		lower.append(p)
	for p in P[::-1]:
		while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
			upper.pop()
		upper.append(p)
	return np.array(lower[:-1] + upper[:-1])


def _poly_sdf(H, P):
	"""signed distance from points P to the convex polygon H (counter-clockwise), negative inside"""
	A = H
	Bv = np.roll(H, -1, axis=0)
	d = np.full(len(P), np.inf)
	inside = np.ones(len(P), dtype=bool)
	for a, b in zip(A, Bv):
		e = b - a
		L2 = e @ e
		t = np.clip(((P - a) @ e) / max(L2, 1e-12), 0, 1)
		q = a + np.outer(t, e)
		d = np.minimum(d, np.linalg.norm(P - q, axis=1))
		inside &= (e[0] * (P[:, 1] - a[1]) - e[1] * (P[:, 0] - a[0])) >= 0
	return np.where(inside, -d, d)


# ------------------------------------------------------------------ masks

def keep(*ms):
	"""a point is kept where every mask is positive"""
	def f(P):
		out = ms[0](P)
		for m in ms[1:]:
			out = np.minimum(out, m(P))
		return out
	return f


def neck_mask(F, R, front_drop=0.03, v_depth=0.0, v_width=0.05, back_rise=0.0, soft=0.0):
	"""keeps the garment below a neckline: outside radius R of the neck, or below the neckline height. soft: the two
	joined by a smooth maximum over about that distance (a hard one left a corner in the neckline where they meet)"""
	nz = F.s['neck'][2]

	def f(P):
		y = P[:, 1]
		front = smoothstep(0.03, -0.06, y)
		zl = nz - 0.012 - front_drop * front + back_rise * smoothstep(0.0, 0.06, y)
		if v_depth:
			zl = zl - v_depth * front * np.clip(1 - np.abs(P[:, 0]) / v_width, 0, 1)
		a, b = F.neck_r(P) - R, zl - P[:, 2]
		if soft:
			return 0.5 * (a + b + np.sqrt((a - b) ** 2 + soft * soft))
		return np.maximum(a, b)
	return f


def sleeve_mask(F, length):
	"""keeps the garment up to `length` along the arm (measured from the shoulder joint)"""
	def f(P):
		t, rad = F.arm(P)
		# (below the armpit only close round the arm: a loose top's side over the hips is not sleeve, and was
		# cut away as if it were)
		on = (rad < 0.16) & (t > 0.02) & (np.abs(P[:, 0]) > F.sh[0] - 0.02) & ((P[:, 2] > F.sh[2] - 0.12) | (rad < 0.11))
		return np.where(on, length - t, 1.0)
	return f


def hem_mask(z):
	return lambda P: P[:, 2] - (z(P) if callable(z) else z)


def below(z):
	return lambda P: (z(P) if callable(z) else z) - P[:, 2]


def ankle_mask(F, z):
	"""keeps legs above height z (trouser hems)"""
	return lambda P: P[:, 2] - z


# ------------------------------------------------------------------ build

def build(name, F, M, coll, lo, hi, mask, h=0.0042, budget=700, rim=0.005, mats=None, regions=None,
	shade=None, uv=True, sym=False, relax=3, islands=1, ao=True, project=True, min_island=None, mat_fn=None, crisp=False,
	fine=None, fine_sag=None):
	"""field -> mesh -> decimate -> exact cut -> keep the garment piece(s) -> relax -> material
	regions (cut in cleanly) -> folded hems -> AO-ish vertex shading -> metric UVs. (Not decimated
	symmetrically: on the flat front of a hung top, the mirror-plane collapses left fins and V-shaped slits
	along the middle line). fine (a top's openings, `opening_lengths`): the hem segment length wanted per place
	(the neckline and the sleeve ends finer than the cut through the decimated cloth gives), the hem loops smoothed
	along the cut line, and the cloth split where it curves (`fine_sag`, `sag_zone`)"""
	t0 = time.time()
	Vv, Q = sdf.mesh_model(M, h, lo, hi, project=0)
	mv = mask(Vv)
	keepq = (mv[Q] > -0.012).any(axis=1)
	frac = max(0.05, float((mv[Q] > 0).all(axis=1).sum()) / max(1, int(keepq.sum())))
	used = np.unique(Q[keepq])
	remap = -np.ones(len(Vv), dtype=np.int64)
	remap[used] = np.arange(len(used))
	ob = mu.mesh_from_arrays(name, Vv[used], remap[Q[keepq]], coll)
	mu.triangulate(ob)
	# (the band's open edge below the hem kept where it is: on a flat stretch of cloth the decimator slid it
	# up the cloth past the hem, and the cut left V-shaped notches there)
	# (the kept edge holds its triangles: the target allows for them, or the cloth itself was starved)
	kb = hk.boundary_verts(ob)
	mu.decimate(ob, int(budget / frac * 1.1) + 2 * int(kb.sum()), sym, keep=kb)
	if fine is not None:
		# (cut through the decimated cloth's 3 cm triangles, a neckline came out a polygon of a dozen sides
		# with a V at the front: the cloth round the openings is split finer first, onto the surface)
		split_near(ob, M, mask, fine)
	mu.cut_by_mask(ob, mask)
	mu.triangulate(ob)
	mu.keep_islands(ob, islands)
	# (the hem round the hips as before: finer there too, and the cloth relaxed all over, the robes' seated laps came
	# out differently and the trousers showed through them seated: senator 15 -> 28, gown 4 -> 12 in fitstats)
	mu.coarsen_boundary(ob, 0.028 if fine is None else (lambda P: np.where(fine(P) < 0.028, np.minimum(0.028, 0.75 * fine(P)), 0.028)))
	mu.triangulate(ob)
	# budget = final triangles: leave room for the folded hems (2 per boundary edge) and the trim
	# borders cut in afterwards (about 70 per region)
	_, nb = mu.border_verts(ob)
	# (the hems stay where the cut put them, as in the first pass; the budgets were set when this pass fell
	# short of its target by about as much as the 0.86 takes off)
	mu.decimate(ob, max(int(budget * 0.45), int(0.86 * (budget - (2 * nb if rim else 0) - 70 * len(regions or [])))), sym, keep=hk.boundary_verts(ob))
	mu.close_slits(ob)
	if relax:
		bnd = hk.boundary_verts(ob)
		mu.relax(ob, (lambda P: M.project(P, iters=1, eps=0.0006)) if project else None, iters=relax, lam=0.45, pin=bnd)
	if fine is not None:
		# the openings as smooth curves on the cloth (each hem vertex slid along its loop and put back on the cut
		# line: the cut's points on the triangles' chords, collapsed in pairs, zigzagged), then the cloth over
		# the shoulders and round the sleeves split where its chords cut inside the surface (polygonal
		# shoulders), and evened out again
		n0 = mu.tri_count(ob)
		mu.smooth_loops(ob, M, mask, clear=(F.body, 0.0035))
		split_sag(ob, M, fine_sag)
		hk.log('garment', name, 'fine: cloth', n0, '+ split', mu.tri_count(ob) - n0, 'hem edges', mu.border_verts(ob)[1])
		Vf = mu.verts_of(ob)
		near = (fine(Vf) < 0.028) & (np.abs(mask(Vf)) < 0.045)
		mu.relax(ob, lambda P: M.project(P, iters=1, eps=0.0006), iters=2, lam=0.4, pin=hk.boundary_verts(ob) | ~near)
	if regions:
		mu.split_materials(ob, mats, regions)
		mu.triangulate(ob)
		ob.data.validate()
	elif mats:
		ob.data.materials.clear()
		ob.data.materials.append(mats[0])
	mu.drop_fins(ob)
	mu.shade_smooth(ob)
	if rim:
		# crisp: the folded hem flat-shaded (see mu.add_rim), and the cloth that was cut away below the
		# hem left out of the shading (it shaded the hem dark, as if rolled under)
		mu.add_rim(ob, rim, sharp=crisp)
	c = np.ones(len(ob.data.vertices))
	if ao:
		c = c * ao_term(M, ob, cut=mask if crisp else None)
	if shade is not None:
		c = c * np.clip(shade(mu.verts_of(ob)), 0, 1)
	mu.set_color_attr(ob, np.stack([c, c, c], axis=1))
	if uv:
		uv_body(ob, F, torso_only=uv == 'torso')
	ob.data.validate()
	hk.log('garment', name, mu.tri_count(ob), 'tris', round(time.time() - t0, 1), 's')
	return ob


def opening_lengths(F, neck=0.014, sleeve=0.02, rest=0.028):
	"""a top's hem segment length wanted per place (build(fine=)): the neckline (and a singlet's armholes) and the
	sleeve ends finer than the hem round the hips (it shows less, and is long)"""
	nz = F.s['neck'][2]
	sx = F.sh[0]

	def f(P):
		t, rad = F.arm(P)
		near_neck = (P[:, 2] > nz - 0.14) & (F.neck_r(P) < 0.17)
		on_arm = (t > 0.04) & (np.abs(P[:, 0]) > sx - 0.03) & (rad < 0.12)
		return np.where(near_neck, neck, np.where(on_arm, sleeve, rest))
	return f


def sag_zone(F, tol=0.003, lmin=0.018):
	"""build(fine_sag=): where a top's cloth is split along chords that cut more than `tol` inside it: over the
	shoulders (the curve its silhouette shows from the front), not the flat front and back"""
	s = F.s
	sx = F.sh[0]

	def sel(P):
		t, rad = F.arm(P)
		# the shoulders' caps: from beside the neck over the shoulder joint onto the top of the upper arm (split down
		# the whole sleeve too, a long-sleeved top doubled its triangles; split down into the armpit, its small
		# triangles folded over with the arms up: cheer's folds doubled)
		return (P[:, 2] > F.sh[2] - 0.015) & (np.abs(P[:, 0]) > 0.07) & (t < 0.08)
	return (sel, tol, lmin)


def split_near(ob, M, mask, lengths, band=0.022, rounds=4):
	"""before the cut: splits the edges near the cut line (|mask| < band) that are longer than the hem segment wanted
	there (`lengths`), the new vertices put on the cloth's surface M"""
	import bmesh
	for _ in range(rounds):
		bm = bmesh.new()
		bm.from_mesh(ob.data)
		E = list(bm.edges)
		mids = np.array([((e.verts[0].co + e.verts[1].co) * 0.5)[:] for e in E])
		L = np.array([e.calc_length() for e in E])
		want = lengths(mids)
		hit = (L > want * 1.15) & (np.abs(mask(mids)) < band) & (want < 0.028)
		bad = [e for e, k in zip(E, hit) if k]
		if not bad:
			bm.free()
			return
		res = bmesh.ops.subdivide_edges(bm, edges=bad, cuts=1, use_grid_fill=False)
		newv = [g for g in res['geom_inner'] if isinstance(g, bmesh.types.BMVert)]
		bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method='BEAUTY', ngon_method='BEAUTY')
		inner = [v for v in newv if not v.is_boundary]
		if inner:
			P = M.project(np.array([v.co[:] for v in inner]), iters=2, eps=0.0004)
			for v, p in zip(inner, P):
				v.co = p
				if abs(v.co.x) < 1e-5:
					v.co.x = 0.0
		bm.to_mesh(ob.data)
		bm.free()
		ob.data.update()


def split_sag(ob, M, spec, rounds=2):
	"""splits the edges (in spec's zone, longer than its lmin) whose middle lies more than its tol off the cloth's
	surface M (a chord cutting inside a curve), the new vertex put on M (hem edges are left: a split one's middle is
	off the hem line)"""
	import bmesh
	if spec is None:
		return
	sel, tol, lmin = spec
	for _ in range(rounds):
		bm = bmesh.new()
		bm.from_mesh(ob.data)
		E = [e for e in bm.edges if e.calc_length() > lmin]
		if not E:
			bm.free()
			return
		mids = np.array([((e.verts[0].co + e.verts[1].co) * 0.5)[:] for e in E])
		hit = (np.abs(M.eval(mids)) > tol) & sel(mids)
		bad = [e for e, k in zip(E, hit) if k and not e.is_boundary]
		if not bad:
			bm.free()
			return
		res = bmesh.ops.subdivide_edges(bm, edges=bad, cuts=1, use_grid_fill=False)
		newv = [g for g in res['geom_inner'] if isinstance(g, bmesh.types.BMVert)]
		bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method='BEAUTY', ngon_method='BEAUTY')
		if newv:
			P = M.project(np.array([v.co[:] for v in newv]), iters=2, eps=0.0004)
			for v, p in zip(newv, P):
				v.co = p
				if abs(v.co.x) < 1e-5:
					v.co.x = 0.0
		bm.to_mesh(ob.data)
		bm.free()
		ob.data.update()


def densify(ob, zlo, zhi, lmax=0.045, rounds=1, ymax=0.03, xmax=1.0):
	"""splits the long edges whose middle lies between zlo and zhi (the knee band of long skirts and
	robes): decimation leaves a smooth tube with a few big triangles there, and when the knees bend to
	sit those triangles cut the corner and the knee came through them (only in front of ymax: behind
	the knee the cloth bunches up instead)"""
	import bmesh
	for _ in range(rounds):
		bm = bmesh.new()
		bm.from_mesh(ob.data)
		bm.edges.ensure_lookup_table()
		E = [e for e in bm.edges if e.calc_length() > lmax and zlo < (e.verts[0].co.z + e.verts[1].co.z) / 2 < zhi and (e.verts[0].co.y + e.verts[1].co.y) / 2 < ymax and abs(e.verts[0].co.x + e.verts[1].co.x) / 2 < xmax]
		if not E:
			bm.free()
			return
		bmesh.ops.subdivide_edges(bm, edges=E, cuts=1, use_grid_fill=False)
		bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method='BEAUTY', ngon_method='BEAUTY')
		bm.to_mesh(ob.data)
		bm.free()
		ob.data.update()


def ao_term(M, ob, dist=0.035, lo=0.58, cut=None):
	"""cheap ambient occlusion from the distance field: a point a little way out along the normal
	that is close to other geometry (an armpit, under a collar, between the legs) is in shade.
	cut: the garment's mask; the field where it is cut away below the garment counts as empty"""
	Vv = mu.verts_of(ob)
	N = mu.vertex_normals(ob)
	ev = M.eval if cut is None else (lambda P: np.where((cut(P) < 0) & (P[:, 2] < Vv[:, 2].min() + 0.03), 1.0, M.eval(P)))
	f = np.clip(ev(Vv + N * dist) / dist, 0, 1)
	f2 = np.clip(ev(Vv + N * dist * 0.4) / (dist * 0.4), 0, 1)
	return lo + (1 - lo) * (0.6 * f + 0.4 * f2)


def uv_body(ob, F, scale=UV_M, torso_only=False):
	"""cylindrical projection per body part (torso, each arm, each leg), arc length in metres.
	torso_only: one projection round the vertical axis for the whole piece (a robe whose sleeves
	are part of the drape: stripes then run straight down everywhere instead of breaking up)"""
	vi, ls, lt = mu.loop_arrays(ob)
	Vv = mu.verts_of(ob)
	P = Vv[vi]
	C = mu.face_centres(ob)
	fidx = np.repeat(np.arange(len(lt)), lt)
	t_arm, r_arm = F.arm(C)
	t_leg, r_leg = F.leg(C)
	s = F.s
	part = np.zeros(len(C), dtype=int)  # 0 torso, 1 arm, 2 leg
	part[(t_arm > 0.05) & (r_arm < 0.2) & (np.abs(C[:, 0]) > F.sh[0])] = 1
	part[(C[:, 2] < s['hip'][2] - 0.08) & (r_leg < 0.12)] = 2
	if torso_only:
		part[:] = 0
	pf = part[fidx]
	U = np.zeros(len(P))
	W = np.zeros(len(P))
	# torso: around the vertical axis, seam at the back
	ang = np.arctan2(P[:, 0], -(P[:, 1] - 0.01))
	rho = np.sqrt(P[:, 0] ** 2 + (P[:, 1] - 0.01) ** 2)
	# (a robe takes a constant radius: with the arc length at each point's own radius, stripes on its
	# flaring back bent into chevrons)
	# other tops: the arc length along each height's own outline, from a seam under the right arm (at each
	# point's own radius, angle x radius ran backwards over a wide flat back and stretched the print across
	# it two to four times)
	if torso_only:
		U0, circ0 = ang * 0.16, np.full(len(P), 2 * PI * 0.16)
	else:
		U0, circ0 = _arc_u(P, ang, rho, pf == 0)
	W0 = P[:, 2]
	# arms: around the arm axis
	side = np.sign(P[:, 0] + 1e-9)
	q = np.stack([np.abs(P[:, 0]), P[:, 1], P[:, 2]], axis=1) - F.sh
	ta = q @ F.d
	rq = q - np.outer(ta, F.d)
	e1 = V(0, -1, 0)
	e2 = np.cross(F.d, e1)
	angA = np.arctan2(rq @ e2, rq @ e1) * side
	U1, W1 = angA * 0.05, -ta
	# legs: around the leg axis, seam at the inner side
	cx = np.where(P[:, 0] > 0, s['knee'][0], -s['knee'][0])
	angL = np.arctan2((P[:, 0] - cx) * side, -(P[:, 1] - 0.005))
	U2, W2 = angL * 0.06, P[:, 2]
	U = np.select([pf == 0, pf == 1, pf == 2], [U0, U1, U2])
	W = np.select([pf == 0, pf == 1, pf == 2], [W0, W1, W2])
	# unwrap faces that straddle a seam
	circ = np.select([pf == 0, pf == 1, pf == 2], [circ0, 2 * PI * 0.05, 2 * PI * 0.06])
	for f in range(len(lt)):
		a, n = ls[f], lt[f]
		u = U[a:a + n]
		if u.max() - u.min() > circ[a] / 2:
			U[a:a + n] = np.where(u < 0, u + circ[a], u)
	mu.set_uv(ob, np.stack([U, W], axis=1) / scale)


def _arc_u(P, ang, rho, sel, band=0.03, nb=72, seam=-PI / 2):
	"""(U, perimeter) per point: the arc length round the outline of the torso points at the point's height
	(the farthest point in each of nb angle bins, gaps filled round the circle, smoothed), worked out in
	bands `band` apart and blended between them, running from a seam at angle `seam` (the right side, under
	the arm: a print can't tile evenly round every height, and at the back middle it was cut into a column
	of half motifs)"""
	z = P[:, 2]
	if not sel.any():
		return ang * np.maximum(rho, 0.08), 2 * PI * np.maximum(rho, 0.08)
	zs = np.arange(z[sel].min(), z[sel].max() + band, band)
	ac = -PI + (np.arange(nb) + 0.5) * 2 * PI / nb
	bins = np.clip(((ang + PI) / (2 * PI) * nb).astype(int), 0, nb - 1)
	S = np.zeros((len(zs), nb + 1))
	L = np.zeros(len(zs))
	Sr = np.zeros(len(zs))
	for i, z0 in enumerate(zs):
		m = sel & (np.abs(z - z0) < band)
		r = np.zeros(nb)
		np.maximum.at(r, bins[m], rho[m])
		ok = np.nonzero(r > 0)[0]
		if len(ok) < 3:
			r[:] = max(float(rho[m].max()) if m.any() else 0.15, 0.08)
		else:
			r = np.interp(np.arange(nb), ok, r[ok], period=nb)
		r = np.maximum((np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4, 0.06)
		X, Y = r * np.sin(ac), r * np.cos(ac)
		seg = np.hypot(np.diff(np.r_[X, X[0]]), np.diff(np.r_[Y, Y[0]]))
		cum = np.r_[0.0, np.cumsum(seg)]  # at ac[0], ac[1], ..., ac[0] + 2 pi
		L[i] = cum[-1]
		S[i] = cum - np.interp(0.0, np.r_[ac, ac[0] + 2 * PI], cum)
		Sr[i] = np.interp(seam if seam >= ac[0] else seam + 2 * PI, np.r_[ac, ac[0] + 2 * PI], S[i])
	acx = np.r_[ac, ac[0] + 2 * PI]
	a = np.where(ang < ac[0], ang + 2 * PI, ang)
	fz = np.clip((z - zs[0]) / band, 0, len(zs) - 1)
	i0 = np.clip(np.floor(fz).astype(int), 0, len(zs) - 1)
	i1 = np.minimum(i0 + 1, len(zs) - 1)
	t = fz - i0
	u0, u1 = np.zeros(len(P)), np.zeros(len(P))
	for i in range(len(zs)):
		m0, m1 = i0 == i, i1 == i
		u0[m0] = np.interp(a[m0], acx, S[i])
		u1[m1] = np.interp(a[m1], acx, S[i])
	U = u0 * (1 - t) + u1 * t
	per = L[i0] * (1 - t) + L[i1] * t
	# measured from the seam, centred on it (uv_body unwraps the faces across it)
	U = np.mod(U - (Sr[i0] * (1 - t) + Sr[i1] * t), per) - per / 2
	return U, per


LEG_BONES = ('UpperLeg_L', 'LowerLeg_L', 'UpperLeg_R', 'LowerLeg_R')
CORE_BONES = ('Hips', 'Spine', 'Chest')
# the legs' share of a garment goes to these (the thighs and shins, and the hull bones carrying the front
# and back panels: rig.HULL)
SHARE_BONES = LEG_BONES + rig.HULL


def leg_share(F, P, sit=False):
	"""how much of a garment point's torso-and-legs weight goes to the thighs rather than the pelvis:
	none above the hip joints, all of it below the seat. The front starts at the hip crease, the back
	only under the buttocks: cloth over the seat that followed the thighs ballooned into a bustle when a
	leg stepped or lifted, and pushed the trousers' seat out through long tops. Every garment shares
	this ramp, so the layers in the hip band move together. sit=True: the seated version (the seat goes
	with the thighs onto the chair), which the 'sit' corrective blends in with the sit clip"""
	s = F.s
	x, y, z = P[:, 0], P[:, 1], P[:, 2]
	dz = z - s['hip'][2]
	r = np.sqrt(x ** 2 + (y - s['hip'][1]) ** 2)
	g = np.clip(-(y - s['hip'][1]) / np.maximum(r, 0.02), -1, 1)
	a = np.where(g > 0, -0.035 + 0.025 * g, -0.035 + 0.045 * g)
	b = np.where(g > 0, -0.13 + 0.02 * g, -0.13 + 0.06 * g)
	if sit:
		# seated: from just below the hip joints all round, or (sit='front') at the front only, so the front
		# lies on the lap while the sides and back hang; sit='hang' (a robe): the back none at all, it hangs
		# down behind the seat (going under the thighs, it left the trousers' seat bare from behind)
		f = np.ones(len(P)) if sit is True else smoothstep(-0.2, 0.6, g)
		a = a + (-0.005 - a) * f
		b = b + (-0.1 - b) * f
		if sit == 'hang':
			return smoothstep(a, b, dz) * f
	return smoothstep(a, b, dz)


def legs_az(F, P, kn_max=0.3, hull=True, side_own=0.45):
	"""the legs' share of a garment spread by where a point sits round the body: the sides go with their
	own leg, the front and back panels with the hull bones (rig.hull_angles: the front with whichever
	thigh leads, the back with whichever trails, below the knee hanging from the knees and pushed out by a
	shin), so a stepping, lifted or kicked-back leg never comes out through the cloth. Below the knee a
	share of the sides goes to the shins (kn_max; a long skirt bends down over the shins when seated).
	hull=False: the front and back shared half and half between the thighs (the inner layers: trouser
	waists, which the tops and skirts over them always stay outside of)"""
	s = F.s
	B = rig.BONES
	x, y, z = P[:, 0], P[:, 1], P[:, 2]
	r = np.sqrt(x ** 2 + (y - s['hip'][1]) ** 2)
	u = x / np.maximum(r, 0.02)
	wl = smoothstep(-0.8, 0.8, u)
	g = np.clip(-(y - s['hip'][1]) / np.maximum(r, 0.02), -1, 1)
	kn = kn_max * smoothstep(s['knee'][2] + 0.03, s['knee'][2] - 0.14, z)
	if hull:
		# the sides keep only a share of their own thigh (all of it, they creased where the two panels met
		# a thigh swinging the other way); round the body the cloth turns from the front panel to the back
		own = side_own * smoothstep(0.75, 0.0, np.abs(g))
		f = smoothstep(-0.65, 0.65, g)
		pf, pb = (1 - own) * f, (1 - own) * (1 - f)
	else:
		pf = pb = np.zeros(len(P))
	side = 1 - pf - pb
	lo = smoothstep(s['knee'][2] + 0.05, s['knee'][2] - 0.06, z)
	lw = np.zeros((len(P), len(B)))
	lw[:, B.index('UpperLeg_L')] = side * wl * (1 - kn)
	lw[:, B.index('LowerLeg_L')] = side * wl * kn
	lw[:, B.index('UpperLeg_R')] = side * (1 - wl) * (1 - kn)
	lw[:, B.index('LowerLeg_R')] = side * (1 - wl) * kn
	lw[:, B.index('Skirt_F')] = pf * (1 - lo)
	lw[:, B.index('Skirt_FL')] = pf * lo
	lw[:, B.index('Skirt_B')] = pb * (1 - lo)
	lw[:, B.index('Skirt_BL')] = pb * lo
	return lw


def band(W, Lw, D, low=None):
	"""moves the torso-and-legs part of the weights W to a leg share Lw spread over the legs and the hull
	bones by D (rows over SHARE_BONES summing to 1) and a pelvis share spread as W had it over CORE_BONES
	(Hips where W had none); arm and neck weights stay as they are"""
	B = rig.BONES
	iL = [B.index(n) for n in SHARE_BONES]
	iC = [B.index(n) for n in CORE_BONES]
	legs = W[:, iL].sum(1)
	core = W[:, iC].sum(1)
	pool = legs + core
	Dc = np.zeros((len(W), len(iC)))
	has = core > 1e-4
	Dc[has] = W[has][:, iC] / core[has, None]
	Dc[~has, 0] = 1.0
	if low is not None:
		# below the spine joint the pelvis carries the cloth, not the spine: a forward lean swung the
		# hem's back out into a bustle
		mv = Dc[:, 1] * low
		Dc[:, 1] -= mv
		Dc[:, 0] += mv
	out = W.copy()
	out[:, iC] = (pool * (1 - Lw))[:, None] * Dc
	out[:, iL] = (pool * Lw)[:, None] * D[:, iL]
	return out


def legs_own(F, P, W):
	"""each point's own legs as the body has them (trouser legs keep apart below the crotch)"""
	B = rig.BONES
	iL = [B.index(n) for n in LEG_BONES]
	legs = W[:, iL].sum(1)
	D = np.zeros_like(W)
	has = legs > 1e-4
	D[np.ix_(np.nonzero(has)[0], iL)] = W[has][:, iL] / legs[has, None]
	side = P[:, 0] >= 0
	D[~has & side, B.index('UpperLeg_L')] = 1.0
	D[~has & ~side, B.index('UpperLeg_R')] = 1.0
	# each trouser leg goes with its own leg only (the inside of a calf took a fifth of the other leg from
	# the skin nearest it, and was dragged out of a boot towards the other leg in a stride)
	for sx, m in (('R', side), ('L', ~side)):
		for b in ('UpperLeg_', 'LowerLeg_', 'Foot_'):
			D[m, B.index(b + sx)] = 0.0
	tot = D[:, iL].sum(1)
	ok = tot > 1e-6
	D[ok] /= tot[ok, None]
	D[~ok & side, B.index('UpperLeg_L')] = 1.0
	D[~ok & ~side, B.index('UpperLeg_R')] = 1.0
	return D


def pose_mats(arm, sex, clip=None, phase=0.0, rot=None):
	"""armature-space skinning matrices (pose @ rest^-1, in rig.BONES order) for a clip's pose or for
	{bone: (world axis, degrees)}; the rig is put back in its rest pose afterwards"""
	import anims
	if clip:
		anims.pose_at(arm, sex, clip, phase)
	else:
		for pb in arm.pose.bones:
			pb.rotation_quaternion = (1, 0, 0, 0)
			pb.location = (0, 0, 0)
		for b, (axis, deg) in rot.items():
			arm.pose.bones[b].rotation_quaternion = rig.world_rot(arm, b, axis, deg)
		rig.drive_hull(arm)
	bpy.context.view_layer.update()
	M = np.array([np.array(arm.pose.bones[b].matrix @ arm.data.bones[b].matrix_local.inverted()) for b in rig.BONES])
	for pb in arm.pose.bones:
		pb.rotation_quaternion = (1, 0, 0, 0)
		pb.location = (0, 0, 0)
	bpy.context.view_layer.update()
	return M


def corrective(ob, name, M, W_goal, base=None, min_move=0.0015, push=None, mask=None, dq=True, cover=None):
	"""a shape key that makes the mesh, skinned with its own weights in the pose M, land where the goal
	weights (and the rest-space positions `base`) would put it: the posed goal pulled back through each
	vertex's blended bone transform (linear blend skinning is affine per vertex, so this is exact in
	that pose and fades with the key's influence elsewhere). push=(body, gap): the goal is first kept
	`gap` clear of the body posed the same way (a knee bent under a lap, a stepping calf), the push spread
	smoothly over the cloth around it. mask (per vertex, 0..1) limits the key to part of the mesh.
	cover=(body, regions, gap): then the cloth's triangles are pushed off those skin regions posed the same
	way (push_off: the push above keeps the cloth's corners clear, a seated knee still came out through the
	middle of a wrapper's big triangle on the lap)"""
	P = mu.verts_of(ob)
	Q = P if base is None else base
	W = rig.weights_array(ob)
	A = np.einsum('vb,bij->vij', W, M)
	# the goal blends the bones as rigid motions (dual quaternions): blending matrices cuts the corner
	# of a bent knee with a chord, and the knee came out through a seated lap. (W_goal may also be a
	# function of the rest positions giving the posed goal directly)
	# (dq=False: blend the matrices as the body does; trouser knees following the body's knee crease
	# under dual quaternions ballooned out and came through long tops)
	if callable(W_goal):
		T = W_goal(Q)
	elif dq:
		T = dq_skin(W_goal, M, Q)
	else:
		T = np.einsum('vij,vj->vi', np.einsum('vb,bij->vij', W_goal, M), np.c_[Q, np.ones(len(Q))])[:, :3]
	if push is not None:
		# (a third item: only cloth whose rest height is below it is pushed)
		T = clear_of(ob, T, push[0], M, push[1], P[:, 2] < push[2] if len(push) > 2 else None)
	if cover is not None:
		Pb, Nb = skin_samples(cover[0], cover[1], M)
		T, _ = push_off(ob, T, Pb, Nb, cover[2], depth=0.04)
	K = np.linalg.solve(A, np.c_[T, np.ones(len(T))][:, :, None])[:, :3, 0]
	if mask is not None:
		K = P + (K - P) * mask[:, None]
	if np.linalg.norm(K - P, axis=1).max() < min_move:
		return None
	if not ob.data.shape_keys:
		ob.shape_key_add(name='Basis', from_mix=False)
	k = ob.shape_key_add(name=name, from_mix=False)
	k.data.foreach_set('co', K.astype(np.float32).ravel())
	return k


def dq_skin(W, M, P):
	"""dual-quaternion skinning of points P (rest space) by bones M (rigid 4x4, pose @ rest^-1) with
	weights W: each point's bones blended as rigid motions (no shrinking towards the joint)"""
	from mathutils import Matrix
	nb = len(M)
	R = np.zeros((nb, 4))
	Dd = np.zeros((nb, 4))
	for b in range(nb):
		q = Matrix(M[b].tolist()).to_quaternion()
		qr = np.array([q.w, q.x, q.y, q.z])
		t = M[b][:3, 3]
		# dual part 0.5 * (0, t) * qr
		tw, tx, ty, tz = 0.0, t[0], t[1], t[2]
		w, x, y, z = qr
		Dd[b] = 0.5 * np.array([tw * w - tx * x - ty * y - tz * z, tw * x + tx * w + ty * z - tz * y, tw * y - tx * z + ty * w + tz * x, tw * z + tx * y - ty * x + tz * w])
		R[b] = qr
	piv = np.argmax(W, axis=1)
	sgn = np.sign(np.einsum('bk,vk->vb', R, R[piv]))
	sgn[sgn == 0] = 1
	Wt = W * sgn
	br = Wt @ R
	bd = Wt @ Dd
	n = np.linalg.norm(br, axis=1)[:, None]
	br /= n
	bd /= n
	w, v = br[:, :1], br[:, 1:]
	# rotate P by br
	tt = 2 * np.cross(v, P)
	out = P + w * tt + np.cross(v, tt)
	# translation: 2 * bd * conj(br)
	dw, dv = bd[:, :1], bd[:, 1:]
	trans = 2 * (dv * w - dw * v + np.cross(v, dv))
	return out + trans


def posed_body(body_ob, M):
	"""the body's vertices posed by M (its own weights, blended as the body is) and its triangles"""
	Vb = mu.verts_of(body_ob)
	Wb = rig.weights_array(body_ob)
	Ab = np.einsum('vb,bij->vij', Wb, M)
	Pb = np.einsum('vij,vj->vi', Ab, np.c_[Vb, np.ones(len(Vb))])[:, :3]
	me = body_ob.data
	me.calc_loop_triangles()
	return Pb, [t.vertices[:] for t in me.loop_triangles]


LAP_RISE = 0.02


def lap_drape(ob, body_ob, F, M, rise=0.02, floor=0.012, iters=4):
	"""seated, the front of a wrapper or skirt below the hip crease lies on the lap: the thighs' swing carried the
	cloth in front of the hip joints up with it, and the iro rose over the lap in two peaks 7-10 cm high, up past
	the hem of any top over it (the buba's). Each such point of the 'sit' key is lowered to `rise` over the seated
	thigh or pelvis under it (a ray straight down onto those skin regions, posed by M), the lowering spread over
	the cloth round it but never closer than `floor` to the skin under a point (beside the thighs, where the ray
	misses them, no lower than a little over the hip joints); nothing is raised. Then the cloth's triangles are
	pushed off the legs' skin again (push_off), as corrective(cover=) does"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	s = F.s
	ks = ob.data.shape_keys
	if not ks or 'sit' not in ks.key_blocks:
		return 0
	R = mu.verts_of(ob)
	K = np.array([v.co[:] for v in ks.key_blocks['sit'].data])
	A = np.einsum('vb,bij->vij', rig.weights_array(ob), M)
	T = np.einsum('vij,vj->vi', A, np.c_[K, np.ones(len(K))])[:, :3]
	Pb, tris = posed_body(body_ob, M)
	me = body_ob.data
	mi = np.array([t.material_index for t in me.loop_triangles])
	want = [i for i, m_ in enumerate(me.materials) if m_ is not None and m_.name in ('skin.pelvis', 'skin.thigh_up', 'skin.thigh_low')]
	lap = [t for t, m_ in zip(tris, mi) if m_ in want]
	bvh = BVHTree.FromPolygons(Pb.tolist(), lap, all_triangles=True)
	hip_seated = float((M[rig.BONES.index('UpperLeg_L')] @ np.r_[s['hip'], 1.0])[2])
	# (the front below the crease: lowering the sides too stood the wrapper's sides out over the hips in flaps)
	sel = (R[:, 2] < s['hip'][2] - 0.01) & (R[:, 1] < s['hip'][1])
	D = np.zeros(len(T))
	low = np.zeros(len(T))
	for i in np.nonzero(R[:, 2] < s['hip'][2] + 0.07)[0]:
		loc, n, fi, dist = bvh.ray_cast(Vector((T[i, 0], T[i, 1], T[i, 2] + 0.3)), Vector((0.0, 0.0, -1.0)), 0.6)
		if loc is None:
			low[i] = min(0.0, hip_seated + 0.06 - T[i, 2])
			continue
		low[i] = min(0.0, loc.z + floor - T[i, 2])
		if sel[i] and T[i, 2] > loc.z + rise:
			D[i] = loc.z + rise - T[i, 2]
	if not D.any():
		return 0
	E = mu.edges_of(ob)
	deg = np.maximum(np.bincount(E.ravel(), minlength=len(T)), 1)
	S = D.copy()
	for _ in range(iters):
		acc = np.zeros(len(T))
		np.add.at(acc, E[:, 0], S[E[:, 1]])
		np.add.at(acc, E[:, 1], S[E[:, 0]])
		S = np.maximum(np.minimum(0.5 * S + 0.5 * acc / deg, D), low)
	# (the waistband stays on the waist; the sides and the back stay as they were: the lowering spread round from
	# the front pulled the wrapper's side down into the hip, and pushed back off it, it stood out in a flap)
	S = S * smoothstep(s['hip'][2] + 0.07, s['hip'][2] + 0.02, R[:, 2]) * smoothstep(s['hip'][1] + 0.04, s['hip'][1], R[:, 1])
	T2 = T.copy()
	T2[:, 2] += S
	Pk, Nk = skin_samples(body_ob, ['pelvis', 'thigh_up', 'thigh_low', 'shin'], M)
	T2, _ = push_off(ob, T2, Pk, Nk, 0.01, depth=0.04)
	# (only the lowered cloth is pushed off again: the rest is where the corrective put it, already clear)
	T2[S > -1e-4] = T[S > -1e-4]
	K2 = np.linalg.solve(A, np.c_[T2, np.ones(len(T2))][:, :, None])[:, :3, 0]
	ks.key_blocks['sit'].data.foreach_set('co', K2.astype(np.float32).ravel())
	n = int((S < -1e-4).sum())
	hk.log('lap drape', ob.name, 'lowered', n, 'verts, at most', round(float(-S.min()) * 1000, 1), 'mm')
	return n


def clear_of(ob, T, body_ob, M, gap, sel=None, iters=4, passes=3, obstacles=None, reach=0.3):
	"""posed cloth positions T moved out to `gap` off the body posed by M (its own weights); the push is
	spread over the neighbouring cloth so it bulges instead of spiking, every pushed point still at least
	its own clearance along its own normal, and the whole thing repeated (a point pushed out of one side
	of a knee can land near another). obstacles=(V, tris): clear of those posed surfaces instead (other
	garments), each one's outside told by the body's own normal there"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	Pb, tris = posed_body(body_ob, M)
	body_bvh = BVHTree.FromPolygons(Pb.tolist(), tris, all_triangles=True)
	bvh = body_bvh if obstacles is None else BVHTree.FromPolygons(obstacles[0].tolist(), obstacles[1], all_triangles=True)
	gaps = np.broadcast_to(np.asarray(gap, dtype=np.float64), (len(T),))
	E = mu.edges_of(ob)
	deg = np.maximum(np.bincount(E.ravel(), minlength=len(T)), 1)[:, None]
	T = np.array(T, dtype=np.float64)
	for _ in range(passes):
		D = np.zeros_like(T)
		Nn = np.zeros_like(T)
		for i, p in enumerate(T):
			if sel is not None and not sel[i]:
				continue
			loc, n, _, dist = bvh.find_nearest(Vector(p), reach)
			if loc is None:
				continue
			n = np.array(n[:])
			if obstacles is not None:
				# a garment's faces (folded hems) can face either way: outside is away from the body
				bl, bn, _, _ = body_bvh.find_nearest(loc, 0.3)
				if bn is not None and float(np.dot(n, np.array(bn[:]))) < 0:
					n = -n
			off = float(np.dot(p - np.array(loc[:]), n))
			if off < gaps[i]:
				D[i] = n * (gaps[i] - off)
				Nn[i] = n
		if not D.any():
			break
		need = np.linalg.norm(D, axis=1)
		S = D.copy()
		for _ in range(iters):
			acc = np.zeros_like(S)
			np.add.at(acc, E[:, 0], S[E[:, 1]])
			np.add.at(acc, E[:, 1], S[E[:, 0]])
			S = 0.5 * S + 0.5 * acc / deg
			# the pushed points keep at least their own clearance along their own normal
			short = need - np.einsum('ij,ij->i', S, Nn)
			S = S + Nn * np.maximum(short, 0)[:, None]
		T = T + S
	return T


def lift_over(ob, T, pts, gap, sel, rounds=3):
	"""posed cloth T lifted so that none of the points `pts` (an inner layer's vertices) is outside it or
	within `gap` of it: each such point pushes the three corners of the cloth triangle nearest it out
	along that triangle's normal, smoothed over the cloth round it"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	ob.data.calc_loop_triangles()
	tris = np.array([t.vertices[:] for t in ob.data.loop_triangles])
	keep = sel[tris].any(axis=1)
	tris = tris[keep]
	E = mu.edges_of(ob)
	deg = np.maximum(np.bincount(E.ravel(), minlength=len(T)), 1)[:, None]
	T = np.array(T, dtype=np.float64)
	for _ in range(rounds):
		bvh = BVHTree.FromPolygons(T.tolist(), tris.tolist(), all_triangles=True)
		D = np.zeros_like(T)
		for q in pts:
			loc, n, fi, dist = bvh.find_nearest(Vector(q), 0.05)
			if loc is None:
				continue
			n = np.array(n[:])
			# (the cloth's outside: its faces point out)
			off = float(np.dot(np.array(loc[:]) - q, n))
			if off < gap:
				for v in tris[fi]:
					d = n * (gap - off)
					if np.dot(d, d) > np.dot(D[v], D[v]):
						D[v] = d
		if not D.any():
			break
		# the pushed corners move by their push, their neighbours by half the pushes round them (no crease)
		acc = np.zeros_like(D)
		np.add.at(acc, E[:, 0], D[E[:, 1]])
		np.add.at(acc, E[:, 1], D[E[:, 0]])
		pushed = np.linalg.norm(D, axis=1)[:, None] > 0
		T = T + np.where(pushed, D, 0.5 * acc / deg)
	return T


# (7.5 mm let the iro's seated lap, fitted to the 10 Oct body, come up through the buba's front at the hips)
OVER_GAP = 0.012
# how far a woman's loose top (tee, polo, jersey) comes in at the waist (hang(cling=))
CLING_F = 0.85


def fitting_body(body_ob):
	"""the body the clothes are fitted, posed and kept clear of: the 10 Oct body (people.legacy_body,
	body_ob['weights_src']) where the body has one, so every garment comes out as it did on the 10 Oct kit (fitted to
	the shipped body, the corrections round the waist and the seated laps changed with its new head and its head
	region's border loop: fitstats' seated robes and wrappers worse). It is given the body's armature; neck_clear
	still keeps collars off the shipped body's own neck (its 'final_body')"""
	lg = bpy.data.objects.get(body_ob.get('weights_src', '')) if body_ob.get('weights_src') else None
	if lg is None:
		return body_ob
	if lg.parent is None and body_ob.parent is not None:
		lg.parent = body_ob.parent
		lg.matrix_parent_inverse = body_ob.matrix_parent_inverse.copy()
	lg['final_body'] = body_ob.name
	return lg


def sit_layers(F, body_ob, tops, bottoms, gap=0.011):
	"""seated, every robe (and any top not marked ob['seat'] = 'own', see skin()) stands off every bottom it can
	be worn over: each one's 'sit' key re-solved with its seated cloth (round the hips and the lap) pushed `gap`
	clear of the bottoms posed in their own seat
	(their 'sit' keys on). The keys are worked out against the body alone, and the bottoms' seated shapes
	(roomy trouser legs, a wrapper's lap, a crotch riding up) came out through tops and robes on the lap"""
	s = F.s
	body_ob = fitting_body(body_ob)
	arm = body_ob.parent
	M = pose_mats(arm, F.sex, 'sit', 0.25)

	def posed(ob):
		K = mu.verts_of(ob)
		ks = ob.data.shape_keys
		if ks and 'sit' in ks.key_blocks:
			K = np.array([v.co[:] for v in ks.key_blocks['sit'].data])
		A = np.einsum('vb,bij->vij', rig.weights_array(ob), M)
		return np.einsum('vij,vj->vi', A, np.c_[K, np.ones(len(K))])[:, :3], A
	Vs, Ts, off = [], [], 0
	for b in bottoms:
		P, _ = posed(b)
		b.data.calc_loop_triangles()
		Vs.append(P)
		Ts += [tuple(i + off for i in t.vertices[:]) for t in b.data.loop_triangles]
		off += len(P)
	if not Vs:
		return
	obst = (np.concatenate(Vs), Ts)
	# each bottom on its own too, for the tops worn over only some of them (ob['over'], the buba over the iro)
	own = {}
	for b in bottoms:
		P, _ = posed(b)
		b.data.calc_loop_triangles()
		own[b.name] = (P, [tuple(t.vertices[:]) for t in b.data.loop_triangles])
	for ob in tops:
		ks = ob.data.shape_keys
		# (the loose tops keep their own seated drape, skin(): pushed clear of every bottom at once, the
		# skirt's and the wrapper's seated laps among them, they ballooned over the lap in a ragged hem)
		if not ks or 'sit' not in ks.key_blocks or ob.get('seat') == 'own':
			continue
		# a tunic over the bottoms ('over', the buba) keeps its own drape and is only lifted where a bottom's
		# seated lap comes within OVER_GAP of it (docs/SIM-SPEC.md §4.5: 6 mm or more)
		g_ = tune('buba.over_gap', OVER_GAP) if ob.get('seat') == 'over' else tune(f"sitgap.{ob.name.split('_')[1]}", gap, F.sex)
		ob_obst = obst
		if ob.get('seat') == 'over' and ob.get('over'):
			keys = str(ob['over']).split(',')
			mine = [own[n] for n in own if any(n.startswith(f'bottom_{k}_') or n == f'bottom_{k}' for k in keys)]
			if not mine:
				continue
			Vo, To, off_ = [], [], 0
			for P_, T_ in mine:
				Vo.append(P_)
				To += [tuple(i + off_ for i in t) for t in T_]
				off_ += len(P_)
			ob_obst = (np.concatenate(Vo), To)
		T, A = posed(ob)
		R = mu.verts_of(ob)
		sel = R[:, 2] < s['hip'][2] + 0.12
		T2 = clear_of(ob, T, body_ob, M, g_, sel=sel, obstacles=ob_obst, reach=0.08)
		# and the other way round: a bottom's corner between the top's (big) triangles lifts that triangle
		T2 = lift_over(ob, T2, ob_obst[0], g_ * 0.7, sel)
		if np.abs(T2 - T).max() < 1e-5:
			continue
		K = np.linalg.solve(A, np.c_[T2, np.ones(len(T2))][:, :, None])[:, :3, 0]
		ks.key_blocks['sit'].data.foreach_set('co', K.astype(np.float32).ravel())
		# (text and badges stay on the cloth as it moves)
		bind_overlay(ob, weights=False)
		hk.log('sit layers', ob.name, 'moved', int((np.linalg.norm(T2 - T, axis=1) > 1e-4).sum()), 'verts')


# ------------------------------------------------------------------ floor poses (KIT_REV 9)
# Correctives for the prayer floor and sitting on it: shape keys character.ts turns on while these clips play
# (manifest.poseKeys: their weight over each clip's time, anims.pose_key_curves). key: (clip, phase, curtain)
# curtain: 'seat' (the back over the seat carried by the pelvis), 'hang' (back and sides hung to the floor), 'back' (the
# back only, cross-legged: the knees go out to the sides, and the sides hung down beside them spread into flat flaps)
FLOOR_POSES = (('sujud', 'salah', 0.6, 'seat'), ('julus', 'salahSit', 0.0, 'hang'), ('cross', 'readSeated', 0.0, 'back'))
# the long tops and the long bottoms that get them; the inner layers they are kept clear of (not the shorts and the
# skirt: under a long top the game does not draw them)
FLOOR_TOPS = ('senator', 'agbada', 'gown', 'dress', 'buba')
FLOOR_BOTTOMS = ('iro', 'skirt')
FLOOR_HIDDEN = ('shorts', 'skirt')
FLOOR_GAP = 0.005
# in sujud, the robe over the seat this far off the skin (outside any trousers)
SEAT_GAP = 0.035
# how far cloth that reaches the floor spreads out on it, for each metre more it has to hang, and at most (spread
# further, a long robe's hem stood out round a seated figure in flat flaps)
FLOOR_SPREAD = (0.2, 0.05)


def _seat_cover(F, P, W, T, Hm):
	"""sujud: the back of a long garment from the waist down to the seat's bottom carried by the pelvis (blended in, the
	thighs' share pulled it off the seat as the hips tilted, and the trousers' seat showed through a robe's back)"""
	s = F.s
	cy = s['hip'][1]
	dy = P[:, 1] - cy
	r = np.sqrt(P[:, 0] ** 2 + dy ** 2)
	g = np.clip(-dy / np.maximum(r, 0.02), -1, 1)
	z = P[:, 2]
	band_ = smoothstep(s['hip'][2] - 0.16, s['hip'][2] - 0.08, z) * smoothstep(s['spine'][2] + 0.04, s['spine'][2] - 0.02, z)
	B = rig.BONES
	ia = [B.index(n) for n in B if n.startswith(('UpperArm', 'LowerArm', 'Hand', 'Shoulder'))]
	# (the middle of the back whatever share the arms have: the agbada's back hangs partly from the arms, and a sliver of
	# the trousers' seat showed down its middle)
	arm = W[:, ia].sum(1) * smoothstep(0.06, 0.14, np.abs(P[:, 0]))
	w = smoothstep(-0.15, -0.55, g) * band_ * (1 - smoothstep(0.2, 0.5, arm))
	Q = (np.c_[P, np.ones(len(P))] @ Hm.T)[:, :3]
	return T * (1 - w[:, None]) + Q * w[:, None], w


def _curtain(F, P, W, T, Hm, back_only=False):
	"""a long garment's back and sides hanging from the pelvis straight down (posed T blended towards it): each point
	hangs below the place it has at the hip line (carried by the pelvis, Hm) by as far as it hangs below it at rest,
	and what reaches the floor spreads out on it. (Following the thighs, sitting back on the heels or cross-legged
	put the robe's back under the thighs and left the seat, the shins and the heels bare from behind)"""
	s = F.s
	zh = s['hip'][2] + 0.02
	cy = s['hip'][1]
	dy = P[:, 1] - cy
	r = np.sqrt(P[:, 0] ** 2 + dy ** 2)
	g = np.clip(-dy / np.maximum(r, 0.02), -1, 1)
	L = np.maximum(zh - P[:, 2], 0.0)
	H = np.c_[P[:, 0], P[:, 1], np.full(len(P), zh), np.ones(len(P))]
	anc = (H @ Hm.T)[:, :3]
	Q = anc.copy()
	Q[:, 2] -= L
	pc = (Hm @ np.array([0.0, cy, zh, 1.0]))[:3]
	e = np.maximum(FLOOR_GAP - Q[:, 2], 0.0)
	Q[:, 2] = np.maximum(Q[:, 2], FLOOR_GAP)
	dv = Q[:, :2] - pc[:2]
	dv /= np.maximum(np.linalg.norm(dv, axis=1), 1e-6)[:, None]
	Q[:, :2] += dv * np.minimum(e * FLOOR_SPREAD[0], FLOOR_SPREAD[1])[:, None]
	B = rig.BONES
	ia = [B.index(n) for n in B if n.startswith(('UpperArm', 'LowerArm', 'Hand', 'Shoulder'))]
	arm = W[:, ia].sum(1)
	w = (smoothstep(-0.05, -0.55, g) if back_only else smoothstep(0.45, -0.3, g)) * smoothstep(0.0, 0.08, L) * (1 - smoothstep(0.2, 0.5, arm))
	return T * (1 - w[:, None]) + Q * w[:, None], w


def _despike(ob, T, P, rounds=3, k=2.5, slack=0.03):
	"""posed cloth T with its spikes taken out: a vertex much further from its neighbours' middle than it is at rest
	(P) goes back to that middle (a hem point the thighs' share carried out past an abducted knee stood out in a needle)"""
	E = mu.edges_of(ob)
	deg = np.maximum(np.bincount(E.ravel(), minlength=len(T)), 1)[:, None]

	def mid(X):
		acc = np.zeros_like(X)
		np.add.at(acc, E[:, 0], X[E[:, 1]])
		np.add.at(acc, E[:, 1], X[E[:, 0]])
		return acc / deg
	d0 = np.linalg.norm(P - mid(P), axis=1)
	T = T.copy()
	n = 0
	for _ in range(rounds):
		m = mid(T)
		bad = np.linalg.norm(T - m, axis=1) > k * d0 + slack
		if not bad.any():
			break
		T[bad] = m[bad]
		n += int(bad.sum())
	return T, n


def floor_layers(F, body_ob, tops, bottoms, inner):
	"""the floor poses' correctives (FLOOR_POSES) on the long tops (tops: {key: ob}) and the long bottoms (bottoms:
	{key: ob}): each garment posed by the clip at that phase, its back and sides hung from the pelvis to the floor where
	the pose sits on it (curtain: julus, cross-legged), nothing below the floor, kept clear of the body and (the tops) of
	the inner layers it can be worn over (inner: bottoms posed with their own key; the buba only over the iro): in
	sujud the trousers' seat came out through the back of a kaftan or an agbada, in julus the robe's back went in under
	the thighs and left the seat, the shins and the heels bare"""
	s = F.s
	body_ob = fitting_body(body_ob)
	arm = body_ob.parent
	for key, clip, ph, curtain in FLOOR_POSES:
		M = pose_mats(arm, F.sex, clip, ph)
		Hm = M[rig.BONES.index('Hips')]

		def posed(ob):
			K = mu.verts_of(ob)
			ks = ob.data.shape_keys
			if ks and key in ks.key_blocks:
				K = np.array([v.co[:] for v in ks.key_blocks[key].data])
			A = np.einsum('vb,bij->vij', rig.weights_array(ob), M)
			return np.einsum('vij,vj->vi', A, np.c_[K, np.ones(len(K))])[:, :3]
		order = [(k, ob, False) for k, ob in bottoms.items()] + [(k, ob, True) for k, ob in tops.items()]
		for k, ob, is_top in order:
			P = mu.verts_of(ob)
			W = rig.weights_array(ob)
			A = np.einsum('vb,bij->vij', W, M)
			T0 = np.einsum('vij,vj->vi', A, np.c_[P, np.ones(len(P))])[:, :3]
			T = T0.copy()
			if curtain == 'seat':
				T, cw = _seat_cover(F, P, W, T, Hm)
				# the seat's cloth kept well off the body (3.5 cm: the trousers' seat is within about 2.5 cm of the skin;
				# kept clear of the trousers alone, a sliver of their seat still showed down the agbada's middle)
				T = clear_of(ob, T, body_ob, M, SEAT_GAP, sel=cw > 0.05, reach=0.12)
			elif curtain:
				T, cw = _curtain(F, P, W, T, Hm, back_only=curtain == 'back')
			T[:, 2] = np.maximum(T[:, 2], FLOOR_GAP)
			# (not in sujud: the seat cover's band moves as a piece, and evened out at its edges it let the seat through)
			hang = curtain in ('hang', 'back')
			T, spikes = _despike(ob, T, P) if hang else (T, 0)
			sel = P[:, 2] < s['hip'][2] + 0.15
			T = clear_of(ob, T, body_ob, M, 0.006, sel=sel, reach=0.12)
			if is_top:
				keys = str(ob.get('over', '')).split(',') if ob.get('seat') == 'over' and ob.get('over') else None
				obs = [b for b in inner if keys is None or any(b.name.startswith(f'bottom_{kk}_') for kk in keys)]
				if obs:
					Vo, To, off = [], [], 0
					for b in obs:
						Pb = posed(b)
						b.data.calc_loop_triangles()
						Vo.append(Pb)
						To += [tuple(i + off for i in t.vertices[:]) for t in b.data.loop_triangles]
						off += len(Pb)
					ob_obst = (np.concatenate(Vo), To)
					# (reached further, the nearest surface could be the far side of the trousers, and a point was pushed
					# through them)
					T = clear_of(ob, T, body_ob, M, 0.01, sel=sel, obstacles=ob_obst, reach=0.08)
					T = lift_over(ob, T, ob_obst[0], 0.007, sel)
			T[:, 2] = np.maximum(T[:, 2], FLOOR_GAP)
			T, sp2 = _despike(ob, T, P, rounds=1, k=4.0, slack=0.05) if hang else (T, 0)
			moved = np.linalg.norm(T - T0, axis=1)
			if moved.max() < 0.0015:
				continue
			K = np.linalg.solve(A, np.c_[T, np.ones(len(T))][:, :, None])[:, :3, 0]
			if not ob.data.shape_keys:
				ob.shape_key_add(name='Basis', from_mix=False)
			kb = ob.data.shape_keys.key_blocks.get(key) or ob.shape_key_add(name=key, from_mix=False)
			kb.data.foreach_set('co', K.astype(np.float32).ravel())
			kb.value = 0.0
			hk.log('floor', key, ob.name, 'moved', int((moved > 1e-3).sum()), 'verts, at most', round(float(moved.max()) * 1000), 'mm;', spikes + sp2, 'spikes evened')


def skin(ob, body_ob, F, mode='fit', sleeves=False, legs='az', pull=None, over=0.0, tunic=None, cover=False):
	"""weights from the body, then the hip band (leg_share) and, per mode:
	  fit    tops (legs='az': the thighs shared round the body) and bottoms (legs='own': trouser legs)
	  skirt  below the crotch the thighs shared round the body (legs_az), towards the shins below the knee
	  robe   the agbada: far from the body the core, the cloth hanging from the arms the arms
	sleeves=True: wide sleeves (the buba's bells, the gown's) follow the arm bones along the arm instead
	of the nearest body point. legs=None (shoes): nothing but the transfer.
	The front and back panels of everything but the trouser waists go with the hull bones (legs_az).
	Corrective (a shape key, turned on with the sit clip): 'sit' on every garment but shoes (the seated
	leg share; for skirts and robes the cloth below the crotch pulled `pull` off the legs onto the lap;
	fitted tops standing off the lap further than any bottom). over: extra stand-off from the body for
	long tops worn over trousers (seated, the trousers came out through the lap). tunic=(z0, z1): a loose
	top hung from the bust: its torso share goes from the pelvis at z0 to the chest at z1 in one smooth
	ramp, never to the spine (taken from the skin under it, the waist creased across it when the spine
	bent, and the cloth below hung off it in a separate puff). cover=True (the skirt and the wrapper): seated,
	their triangles are also pushed off the legs' skin (corrective(cover=): a knee came out through the middle
	of the wrapper's big lap triangle)"""
	s = F.s
	B = rig.BONES
	if ob.name.startswith('top_'):
		neck_clear(ob, body_ob, F)

	def arm_bones(Vv, own):
		"""blends weights towards UpperArm / LowerArm of each point's side by `own`"""
		t, rad = F.arm(Vv)
		el = smoothstep(F.ua - 0.05, F.ua + 0.05, t)
		A = np.zeros((len(Vv), len(B)))
		L = Vv[:, 0] > 0
		A[L, B.index('UpperArm_L')] = 1 - el[L]
		A[L, B.index('LowerArm_L')] = el[L]
		A[~L, B.index('UpperArm_R')] = 1 - el[~L]
		A[~L, B.index('LowerArm_R')] = el[~L]
		return A, own

	def sleeve_own(Vv, rad_max=0.2):
		t, rad = F.arm(Vv)
		out = smoothstep(F.sh[0] - 0.04, F.sh[0] + 0.01, np.abs(Vv[:, 0]))
		# the cloth over the hips is not sleeve, however near the hanging arm (the woman's hips are wider
		# than her shoulders): it went out with the dancing arms and flared the top into a peplum
		near = np.maximum(smoothstep(F.sh[2] - 0.22, F.sh[2] - 0.12, Vv[:, 2]), smoothstep(0.13, 0.09, rad))
		# below the chest the body's side (as wide as the hips on a tunic hung straight down) is never sleeve:
		# it went up with raised arms in wings
		# (hang keeps a tunic's side 11 cm off the arm's axis; a sleeve, bells and all, is within 10)
		side = np.where(Vv[:, 2] < s['chest'][2], smoothstep(0.112, 0.098, rad), 1.0)
		return smoothstep(0.03, 0.12, t) * smoothstep(rad_max, rad_max * 0.6, rad) * out * near * side * (Vv[:, 2] > s['hips'][2])

	def weights(Vv, W, sit=False):
		# cloth on the body's side below the chest, clear of the hanging arm, goes with the body: taken from
		# the nearest skin, a tunic's side (as wide as the hips) took the arm's weights and stood out in wings
		# when the arms went up
		t_, rad_ = F.arm(Vv)
		away = (smoothstep(0.1, 0.125, rad_) * (Vv[:, 2] < s['chest'][2]))[:, None]
		ia = [B.index(n) for n in B if n.startswith(('UpperArm', 'LowerArm', 'Hand', 'Shoulder'))]
		moved = (W[:, ia] * away).sum(1)
		W = W.copy()
		W[:, ia] *= 1 - away
		W[:, B.index('Chest')] += moved
		if sleeves:
			A, own = arm_bones(Vv, sleeve_own(Vv))
			W = W * (1 - own[:, None]) + A * own[:, None]
		if legs is None:
			return W
		Lw = leg_share(F, Vv, ('hang' if mode == 'robe' else True) if sit else False)
		low = smoothstep(s['spine'][2] + 0.02, s['spine'][2] - 0.06, Vv[:, 2])
		if mode == 'fit':
			if legs == 'own':
				# shared round the body at the waist (as the tops over it), the trouser legs' own below the crotch
				t = smoothstep(-0.01, -0.08, Vv[:, 2] - s['hip'][2])[:, None]
				D = legs_az(F, Vv, hull=False) * (1 - t) + legs_own(F, Vv, W) * t
				# the lower leg goes with the shin, not the foot (the boots' shaft does; the trouser leg tucked
				# into it went with the foot's share of the calf skin and came out of a pushing-off boot in shards)
				out = band(W, Lw, D, low)
				up = smoothstep(s['ankle'][2] + 0.015, s['ankle'][2] + 0.05, Vv[:, 2])
				for sx in ('L', 'R'):
					f, l = B.index('Foot_' + sx), B.index('LowerLeg_' + sx)
					mv = out[:, f] * up
					out[:, f] -= mv
					out[:, l] += mv
				return out
			else:
				D = legs_az(F, Vv)
			out = band(W, Lw, D, low)
			if tunic is not None:
				iC = [B.index(n) for n in CORE_BONES]
				core = out[:, iC].sum(1)
				# (only below the bust; the arms' and the neck's shares stay)
				up = smoothstep(tunic[0], tunic[1], Vv[:, 2])
				blend = smoothstep(tunic[1] + 0.04, tunic[1] - 0.02, Vv[:, 2])[:, None]
				R = np.zeros((len(Vv), 3))
				R[:, 0] = core * (1 - up)
				R[:, 2] = core * up
				out[:, iC] = out[:, iC] * (1 - blend) + R * blend
			return out
		z = Vv[:, 2]
		x = Vv[:, 0]
		# standing, walking and dancing the sides below the knee keep mostly to the thigh's line (a lifted
		# knee tents them instead of the shin dragging them back); seated they hang down the shins
		D = legs_az(F, Vv, kn_max=0.9 if sit else 0.25)
		if mode == 'skirt':
			return band(W, Lw, D, low)
		if mode == 'robe':
			core = np.zeros_like(W)
			hz = s['hips'][2]
			core[:, B.index('Hips')] = smoothstep(hz + 0.1, hz, z)
			core[:, B.index('Spine')] = smoothstep(hz, hz + 0.1, z) * smoothstep(hz + 0.25, hz + 0.15, z)
			core[:, B.index('Chest')] = smoothstep(hz + 0.15, hz + 0.25, z)
			# far from the body: follow the core, not the nearest limb
			d = np.abs(F.body.eval(Vv))
			far = smoothstep(0.03, 0.09, d)
			t, rad = F.arm(Vv)
			# (the arm's own cloth: out past the shoulder line and round the arm; the old test, t > 0
			# above the wrist, took in the whole robe front above the thighs, which then never followed
			# the legs and opened over the lap when seated)
			on_arm = (t > 0.03) & (rad < 0.3) & (np.abs(x) > F.sh[0] - 0.04) & (z > s['wrist'][2] - 0.05)
			far = np.where(on_arm, far * 0.35, far)
			out = W * (1 - far[:, None]) + core * far[:, None]
			# the wide sleeves and the cloth hanging from them go with the arms (raised arms open the
			# robe into wings, as an agbada does), fading to the core towards the hips
			# (by how far below the arm a point hangs: the sleeve over the arm goes with it, the drape under
			# it less and less down to 30 cm below, so lowered arms tilt the drape into an A-line instead of
			# folding it into pockets at the hips)
			outside = smoothstep(F.sh[0] - 0.05, F.sh[0] + 0.06, np.abs(x))
			axis_z = F.sh[2] + F.d[2] * np.clip(t, 0, F.ua + F.fa)
			own = smoothstep(0.3, 0.03, axis_z - z) * smoothstep(0.02, 0.14, t) * outside * smoothstep(hz - 0.08, hz + 0.14, z)
			if sit:
				# seated, the drape below the arms lies over the thighs with the rest of the robe (left with the
				# arms, it hung down past the chair to the floor in stiff boards)
				own = own * smoothstep(hz + 0.08, hz + 0.26, z)
			A, _ = arm_bones(Vv, own)
			out = out * (1 - own[:, None]) + A * own[:, None]
			# the robe over the legs (not the cloth hanging from the arms) moves like a skirt
			Lw = Lw * ~on_arm * (1.0 if sit else smoothstep(0.26, 0.18, np.abs(x)))
			return band(out, Lw, D, low)
		return W

	rig.transfer_weights(body_ob, ob, lambda Vv, W: weights(Vv, W))
	if legs is None:
		return
	# the correctives, worked out from the nearest-body weights the transfer started from
	arm = body_ob.parent
	Vv = mu.verts_of(ob)
	sit_pose = pose_mats(arm, F.sex, 'sit', 0.25)
	if mode == 'fit' and legs != 'own':
		# tops: seated, the cloth keeps its own weights (the hip band and the hull bones carry it over the
		# lap and down the seat as they do standing), only kept a little off the seated body. (Following the
		# skin under it, a loose top's sides turned partway with the thighs: an A-line opened into a tent and
		# the man's tee stood out at the hips in corner flaps; then pushed clear of every bottom at once, the
		# skirt's and the wrapper's seated laps among them, the hem ballooned over the lap and the back went
		# ragged in a sawtooth.) ob['seat'] = 'own' tells sit_layers so
		# (cover: a top's seated lap also pushed off the bare thighs and shins under it, push_off)
		cov = tune(f"{ob.name.split('_')[1]}.cover", 0.0, F.sex)
		corrective(ob, 'sit', sit_pose, rig.weights_array(ob), push=(body_ob, 0.006 + over, s['hip'][2] + 0.08), dq=False,
			cover=(body_ob, ['thigh_low', 'shin'], cov) if cov > 0 else None)
		# (the buba, a tunic worn over the iro: its own drape alone, the iro's seated lap came up through its
		# front in two peaks; sit_layers then lifts it over the bottoms' seated laps as well, 'over')
		ob['seat'] = 'over' if tunic else 'own'
		return
	W0 = transfer_raw(body_ob, ob)
	base = pulled(ob, F, pull) if pull else None
	# (seated cloth stands off the knees: hugging them, the triangles round the bend cut the corner and
	# the knee came through)
	kz = s['knee'][2]
	gap = (0.012 + over + 0.02 * np.maximum(np.exp(-((Vv[:, 2] - kz) / 0.07) ** 2), smoothstep(kz, kz - 0.08, Vv[:, 2]) * 0.85)) if pull else 0.005
	if pull and over:
		# over trousers: further off the lap's middle, where the trousers' crotch rides up when seated
		gap = gap + 0.02 * np.exp(-(Vv[:, 0] / 0.07) ** 2) * smoothstep(s['hip'][2] - 0.01, s['hip'][2] - 0.1, Vv[:, 2]) * (Vv[:, 1] < s['hip'][1])
	Wg = weights(Vv, W0, sit=True)
	if legs == 'own':
		corrective(ob, 'sit', sit_pose, Wg, base, push=(body_ob, gap), dq=False)
		return
	# skirts and robes: the front blends the bones as rigid motions (round the bent knees), the back as the
	# bottoms under it do (so it keeps covering their seat: blended rigidly it swung on under the thighs
	# and left the trousers' seat bare from behind)
	gb = np.clip(-(Vv[:, 1] - s['hip'][1]) / np.maximum(np.sqrt(Vv[:, 0] ** 2 + (Vv[:, 1] - s['hip'][1]) ** 2), 0.02), -1, 1)
	fr = smoothstep(-0.4, 0.3, gb)[:, None]

	def goal(Q):
		Td = dq_skin(Wg, sit_pose, Q)
		Tl = np.einsum('vij,vj->vi', np.einsum('vb,bij->vij', Wg, sit_pose), np.c_[Q, np.ones(len(Q))])[:, :3]
		return Td * fr + Tl * (1 - fr)
	corrective(ob, 'sit', sit_pose, goal, base, push=(body_ob, gap), cover=(body_ob, ['pelvis', 'thigh_up', 'thigh_low', 'shin'], 0.01) if cover else None)
	if cover and os.environ.get('JAPA_LAPDRAPE', '1') != '0':
		# (the skirt and the wrapper: no peaks over the lap. Without it on the skirt, the skirt's own seated cell
		# came back to the 10 Oct numbers but the gown, kept clear of every bottom's lap by sit_layers, came out
		# worse (bottom>top 4 -> 8, folds 40 -> 44): .qa/sim/E2 build 4)
		lap_drape(ob, body_ob, F, sit_pose, rise=LAP_RISE)


def transfer_raw(src, dst):
	"""the nearest-body weights rig.transfer_weights starts from (inverse-distance blend of the 6 nearest
	body vertices), as a dense array (from src['weights_src'] if it has one, as rig.transfer_weights)"""
	from mathutils.kdtree import KDTree
	src = bpy.data.objects.get(src.get('weights_src', '')) or src if src.get('weights_src') else src
	Vs = mu.verts_of(src)
	Ws = rig.weights_array(src)
	Vd = mu.verts_of(dst)
	kd = KDTree(len(Vs))
	for i, p in enumerate(Vs):
		kd.insert(p, i)
	kd.balance()
	W = np.zeros((len(Vd), len(rig.BONES)))
	for i, p in enumerate(Vd):
		hits = kd.find_n(p, 6)
		ws = np.array([1.0 / (h[2] + 0.004) ** 2 for h in hits])
		W[i] = (Ws[[h[1] for h in hits]] * ws[:, None]).sum(axis=0) / ws.sum()
	return rig.fold_fingers(W)


def pulled(ob, F, gap=0.022):
	"""rest positions with the cloth below the crotch pulled in to `gap` off the legs (the seated drape
	of skirts, dresses and robes: a flared skirt keeps its flare round the thighs when they swing up to
	sit, which opened it into a hoop over the lap)"""
	s = F.s
	P = mu.verts_of(ob)
	x, z = P[:, 0], P[:, 2]
	w = smoothstep(s['hip'][2] - 0.03, s['hip'][2] - 0.18, z) * smoothstep(0.27, 0.19, np.abs(x))
	t, rad = F.arm(P)
	w = w * ~((t > 0.0) & (z > s['wrist'][2] - 0.05) & (np.abs(x) > F.sh[0] - 0.02))
	# (the front only: pulled in at the back too, the cloth went inside the seat and the trousers' seat came
	# out through it when seated)
	w = w * smoothstep(0.02, -0.03, P[:, 1] - s['hip'][1])
	sel = np.nonzero(w > 1e-3)[0]
	T = P.copy()
	if not len(sel):
		return T
	Q = P[sel]
	H = LegHull(F)
	# straight in towards the legs from the front or the back (pulled towards the nearest point of the
	# legs, a wide hem was gathered sideways into folds), to `gap` off them; beside the legs (no hull on
	# that line) the cloth stays where it is
	yc = s['hip'][1]
	inside = H.eval(np.stack([Q[:, 0], np.full(len(Q), yc), Q[:, 2]], axis=1)) < gap
	lo = np.where(Q[:, 1] < yc, Q[:, 1], yc)
	hi = np.where(Q[:, 1] < yc, yc, Q[:, 1])
	front = Q[:, 1] < yc
	for _ in range(24):
		mid = (lo + hi) / 2
		out = H.eval(np.stack([Q[:, 0], mid, Q[:, 2]], axis=1)) > gap
		# front: the surface lies between the cloth (out) and the middle (in)
		lo = np.where(front & out, mid, lo)
		hi = np.where(front & ~out, mid, hi)
		hi = np.where(~front & out, mid, hi)
		lo = np.where(~front & ~out, mid, lo)
	ys = (lo + hi) / 2
	far = H.eval(Q) > gap
	ok = inside & far
	T[sel, 1] = np.where(ok, Q[:, 1] + (ys - Q[:, 1]) * w[sel], Q[:, 1])
	return T


class LegHull:
	"""the legs as tapered tubes (hip, knee, ankle; radii measured off the body), with the gap between them
	filled (at each height and depth the span between the two legs counts as inside): what a skirt pulled
	onto the lap lies on. Analytic, so it is a true distance far from the legs too (the body's field is
	clamped 10 cm out, where its gradient is zero: a flared hem was never pulled in and the dress opened
	into a hoop round the lap); pulled onto the legs themselves, the cloth between the knees parted
	towards each leg and left a slit down the middle"""

	def __init__(self, F, n=9):
		s = F.s
		self.j = [s['hip'], s['knee'], s['ankle']]
		# radius of the leg at the hip joint's height (below the crotch), the knee and the ankle
		probe = [s['hip'] + V(0, 0, -0.1), s['knee'], s['ankle'] + V(0, 0, 0.04)]
		self.r = [float(-F.body.eval(p[None, :])[0]) for p in probe]
		self.xs = np.linspace(-s['knee'][0] - 0.01, s['knee'][0] + 0.01, n)

	def leg(self, P):
		out = np.full(len(P), 9.0)
		for side in (1, -1):
			J = [j * V(side, 1, 1) for j in self.j]
			for (a, b), (ra, rb) in zip(((J[0], J[1]), (J[1], J[2])), ((self.r[0], self.r[1]), (self.r[1], self.r[2]))):
				ab = b - a
				t = np.clip((P - a) @ ab / (ab @ ab), 0, 1)
				d = np.linalg.norm(P - (a + np.outer(t, ab)), axis=1) - (ra + (rb - ra) * t)
				out = np.minimum(out, d)
		return out

	def eval(self, P):
		P = np.asarray(P, dtype=np.float64).reshape(-1, 3)
		out = self.leg(P)
		inner = np.abs(P[:, 0]) < self.xs[-1]
		if inner.any():
			Q = P[inner].copy()
			best = out[inner]
			for x in self.xs:
				Q[:, 0] = x
				best = np.minimum(best, self.leg(Q))
			out[inner] = best
		return out

	def grad(self, P, eps=5e-4):
		P = np.asarray(P, dtype=np.float64)
		g = np.empty_like(P)
		for a in range(3):
			e = np.zeros(3)
			e[a] = eps
			g[:, a] = (self.eval(P + e) - self.eval(P - e)) / (2 * eps)
		return g


BOOT_TOP = 0.17  # above the ankle
BOOT_RR = 0.009  # the collar's roll


def boot_axis(F, P):
	"""(distance from the boot shaft's axis on each point's own side, the shaft's radius at that height)"""
	an = F.s['ankle']
	topz = an[2] + BOOT_TOP
	sc = 1.0 if F.m else 0.94
	r0, r1 = 0.052 * sc, 0.064 * sc
	z = P[:, 2]
	u = np.clip((z - (an[2] + 0.03)) / (topz - an[2] - 0.03), 0, 1)
	cx, cy = np.where(P[:, 0] >= 0, an[0], -an[0]), an[1] + 0.01 * u
	rho = np.sqrt((P[:, 0] - cx) ** 2 + (P[:, 1] - cy) ** 2)
	return rho, r0 + (r1 - r0) * u ** 1.5


def boot_model(F):
	"""the boots' shaft and upper (shared with shoes(): long bottoms tuck into it): the foot grown by 12 mm,
	and round each calf a shaft flaring a little to its mouth, closed at the top by a rounded collar that
	the leg goes in through. (Cut open at the top, the shaft's thin edge was the size of a trouser leg: the
	tucked leg came out through it in jagged shards over a white band)"""
	an = F.s['ankle']
	topz = an[2] + BOOT_TOP
	rr = BOOT_RR
	M = F.ease(lambda P: np.full(len(P), 0.012))
	# (the grown body ends inside the shaft: it went on up the leg)
	M.inter(halfspace(V(0, 0, topz - 0.05), V(0, 0, 1), V(-1, -1, -1), V(1, 1, 2)))

	def shaft(P):
		z = P[:, 2]
		rho, r = boot_axis(F, P)
		# a rounded rectangle in (radius, height): the mouth's edge rolled over into the collar
		dr = rho - r + rr
		dz = np.maximum(z - topz, (an[2] + 0.02) - z) + rr
		return np.sqrt(np.maximum(dr, 0) ** 2 + np.maximum(dz, 0) ** 2) + np.minimum(np.maximum(dr, dz), 0) - rr
	M.add(custom(shaft, V(-an[0] - 0.09, an[1] - 0.09, an[2] - 0.02), V(an[0] + 0.09, an[1] + 0.1, topz + 0.02), 'shafts'), 0.03)
	return M


def tuck_key(ob, F, inset=0.006):
	"""a 'tuck' shape key on long bottoms: the leg drawn in to `inset` inside the boot's mouth (inside its
	rolled collar) from 5 cm above it, so it goes into the boot through the collar's top; character.ts turns
	it on with boots. (Pulled onto the shaft's own surface, the hem and the shaft were the same size, and
	the trousers came through the boot top in jagged spikes.) Fully in from just above the collar ring"""
	an = F.s['ankle']
	topz = an[2] + BOOT_TOP
	P = mu.verts_of(ob)
	w = smoothstep(topz + 0.07, topz + 0.02, P[:, 2])
	sel = np.nonzero(w > 0)[0]
	if not len(sel):
		return
	Q = P[sel]
	rho, r = boot_axis(F, Q)
	# (inside the collar ring at the mouth, inside the shaft below it)
	rt = np.minimum(r - BOOT_RR - inset, r - 0.003 - BOOT_RING[0] - inset * 0.5)
	move = np.maximum(rho - rt, 0.0) * w[sel]
	if move.max() < 1e-4:
		return
	cx = np.where(Q[:, 0] >= 0, an[0], -an[0])
	u = np.clip((Q[:, 2] - (an[2] + 0.03)) / (topz - an[2] - 0.03), 0, 1)
	cy = an[1] + 0.01 * u
	d = np.stack([Q[:, 0] - cx, Q[:, 1] - cy, np.zeros(len(Q))], axis=1)
	d /= np.maximum(np.linalg.norm(d, axis=1), 1e-9)[:, None]
	T = P.copy()
	T[sel] = Q - d * move[:, None]
	if not ob.data.shape_keys:
		ob.shape_key_add(name='Basis', from_mix=False)
	k = ob.shape_key_add(name='tuck', from_mix=False)
	k.data.foreach_set('co', T.astype(np.float32).ravel())


BOOT_RING = (0.0095, 0.012)  # the padded collar's half-thickness across and its half-height


BOOT_CUT = 0.022  # the field-built boot ends this far below the mouth, inside boot_collar's band
BOOT_BAND = 0.032  # the collar's padded band reaches this far below the mouth


def boot_collar(F, coll, mat, segs=12):
	"""the top of each boot's shaft and its padded collar, turned on a lathe round the shaft's axis (one
	profile, segs round): a padded band from BOOT_BAND below the mouth (its lower edge a ledge standing 5 mm
	off the field-built shaft, which ends inside it at BOOT_CUT) up to the mouth, rolled over there into a lip
	and down inside, where the leg (or a tucked trouser leg, drawn in inside it) goes in. (A separate ring sat
	on the field-built shaft, whose few big triangles ran its top edge anywhere from the mouth to 6 cm below
	it: the ring floated over a band of trouser whenever the shin tilted towards the camera; a band meeting
	the shaft flush showed the shaft's cut edge through it in a jagged line)"""
	an = F.s['ankle']
	topz = an[2] + BOOT_TOP
	_, rT = boot_axis(F, np.array([[an[0], an[1], topz]]))
	rT = float(rT[0])
	lip, half = BOOT_RING
	# (height below the mouth, radius: None = the shaft's own radius there plus d, or a fixed radius; shade)
	prof = [(-BOOT_BAND - 0.003, ('s', -0.009), 0.6), (-BOOT_BAND, ('s', 0.005), 0.7), (-0.013, ('s', 0.004), 0.74),
		(-0.002, ('t', lip - 0.003), 0.8), (half - 0.0025, ('t', -0.003), 0.8), (0.002, ('t', -0.003 - lip), 0.6), (-0.028, ('t', -0.003 - lip), 0.42)]
	Vs, Q, C = [], [], []
	for side in (1, -1):
		base = len(Vs)
		for i in range(segs):
			a = 2 * PI * i / segs
			e = V(np.cos(a), np.sin(a), 0)
			for dz, (kind, d), sh in prof:
				z = topz + dz
				u = np.clip((z - (an[2] + 0.03)) / (topz - an[2] - 0.03), 0, 1)
				c = V(an[0] * side, an[1] + 0.01 * u, z)
				rad = (float(boot_axis(F, c[None, :])[1][0]) if kind == 's' else rT) + d
				Vs.append(c + e * rad)
				C.append(sh)
		n = len(prof)
		for i in range(segs):
			i2 = (i + 1) % segs
			for j in range(n - 1):
				Q.append((base + i * n + j, base + i * n + j + 1, base + i2 * n + j + 1, base + i2 * n + j))
	Vs = np.array(Vs)
	Q = np.array(Q)
	# the outside faces out: the first band of the first boot faces away from its axis
	q = Q[1]
	nrm = np.cross(Vs[q[1]] - Vs[q[0]], Vs[q[3]] - Vs[q[0]])
	if nrm @ (Vs[q[0]] - V(an[0], an[1], Vs[q[0]][2])) < 0:
		Q = Q[:, ::-1]
	ob = mu.mesh_from_arrays('boot_collar' + ('_m' if F.m else '_f'), Vs, Q, coll)
	mu.triangulate(ob)
	mu.shade_smooth(ob)
	ob.data.materials.append(mat)
	c = np.array(C)
	mu.set_color_attr(ob, np.stack([c, c, c], axis=1))
	return ob


def boot_weights(F):
	"""the boot moves as two rigid parts, the shaft with the shin and the foot with the foot, bending
	only across the front of the ankle (weighted from the nearest skin, the shaft's back over the heel
	went with the foot and stood out behind in a spike when the foot pushed off)"""
	an = F.s['ankle']
	B = rig.BONES

	def fn(Vv, W):
		z, y = Vv[:, 2], Vv[:, 1]
		f = np.maximum(smoothstep(an[2] + 0.025, an[2] - 0.015, z), smoothstep(an[1] - 0.035, an[1] - 0.075, y) * smoothstep(an[2] + 0.05, an[2] + 0.01, z))
		out = np.zeros_like(W)
		for side, sx in ((1, 'L'), (-1, 'R')):
			m = Vv[:, 0] * side >= 0
			out[m, B.index('LowerLeg_' + sx)] = 1 - f[m]
			out[m, B.index('Foot_' + sx)] = f[m]
		return out
	return fn


def boot_loops(ob, F):
	"""an edge loop round a long bottom's legs just inside the boot's collar ring, so the 'tuck' draws the
	leg in through the ring there (its long triangles crossed the boot top in a jagged line)"""
	an = F.s['ankle']
	topz = an[2] + BOOT_TOP
	z1 = topz - 0.004
	mu.cut_by_mask(ob, lambda P: np.where(P[:, 2] < topz + 0.07, P[:, 2] - z1, 1.0), delete=False)
	mu.triangulate(ob)


def zip_strip(F, M, coll, mat, z0, z1, width=0.011, n=48, lift=0.0016):
	"""the zip: a ribbon laid down the front of the garment's surface (a material band cut into the
	coarse mesh broke into grey shards over the bust)"""
	zs = np.linspace(z0, z1, n)
	rows = []
	for x in (-width / 2, 0.0, width / 2):
		xx = np.full(n, x)
		a = np.full(n, -0.35)
		b = np.full(n, 0.02)
		for _ in range(32):
			mid = (a + b) / 2
			out = M.eval(np.stack([xx, mid, zs], axis=1)) > 0
			a = np.where(out, mid, a)
			b = np.where(out, b, mid)
		S = np.stack([xx, (a + b) / 2, zs], axis=1)
		g = M.grad(S)
		g /= np.maximum(np.linalg.norm(g, axis=1), 1e-9)[:, None]
		rows.append(S + g * lift)
	Vv = np.concatenate(rows)
	Q = []
	for c in range(2):
		for i in range(n - 1):
			a0, a1 = c * n + i, c * n + i + 1
			b0, b1 = (c + 1) * n + i, (c + 1) * n + i + 1
			Q.append((a0, b0, b1, a1))
	ob = mu.mesh_from_arrays('zip', Vv, np.array(Q), coll)
	mu.triangulate(ob)
	mu.recalc_normals(ob)
	ob.data.materials.clear()
	ob.data.materials.append(mat)
	return ob


# ------------------------------------------------------------------ tops

def tops(F, coll, mats, body_ob, only=None):
	body_ob = fitting_body(body_ob)
	s = F.s
	m = F.m
	sx = F.sh[0]
	reach = abs(F.wr[0]) + 0.1
	nz = s['neck'][2]
	hipz = s['hips'][2]
	LO = V(-reach, -0.2, hipz - 0.2)
	HI = V(reach, 0.22, nz + 0.1)
	out = {}
	top, trim, white = mats['top'], mats['top_trim'], mats['white']
	sfx = '_' + F.sex
	chin = F.clear_head(0.03)
	no_head = F.no_head(0.03)

	def want(k):
		return only is None or k in only

	# the openings of the plain-necked tops (build(fine=)); not the polo's and the shirt's stand collars (split finer,
	# the crease where the collar's ends meet at the front showed as a dark pinch). (The shoulders split finer too,
	# `sag_zone`, came out rounder but their small triangles folded over with the arms up: cheer's folds doubled on
	# every such top, even split along the ridge only; .qa/upd3/E3/tools/foldlab.py)
	fine = opening_lengths(F)
	sag = None
	# around the hips every top is looser than any bottom (low-poly chords sag ~4 mm): no poke-through
	hip_band = lambda P: 0.007 * np.exp(-((P[:, 2] - (hipz - 0.02)) / 0.09) ** 2)

	def tee_ease(extra=0.0):
		return lambda P: 0.009 + extra + 0.008 * smoothstep(0.06, 0.16, F.arm(P)[0]) * (np.abs(P[:, 0]) > sx - 0.02) + 0.006 * smoothstep(hipz + 0.15, hipz - 0.02, P[:, 2]) + hip_band(P)

	hem = hipz - 0.08 if m else hipz - 0.07
	# where the loose tops hang straight down from: the man's from the hips, the woman's from the bust
	# (from her hips they nipped in at the waist and flared out over the hips into a roll at the hem)
	zf = None if m else s['chest'][2] - 0.01
	collar_band = lambda R, depth=0.022: (lambda C: np.minimum(R + 0.026 - F.neck_r(C), C[:, 2] - (nz - depth - 0.03 * smoothstep(0.03, -0.06, C[:, 1]))))
	if want('tee'):
		M = hang(F, F.ease(tee_ease()), z_from=zf, ramp=0.1, aline=None if m else hem, cling=0.0 if m else CLING_F)
		ob = build('top_tee' + sfx, F, M, coll, LO, HI, keep(neck_mask(F, 0.072, 0.03, soft=0.012), sleeve_mask(F, 0.15), hem_mask(hem), no_head), mats=[top], crisp=not m, budget=760,
			fine=fine, fine_sag=sag)
		skin(ob, body_ob, F)
		out['tee'] = ob.name
	if want('gucchi'):
		M = hang(F, F.ease(tee_ease()), z_from=zf, ramp=0.1, aline=None if m else hem, cling=0.0 if m else CLING_F)
		ob = build('top_gucchi' + sfx, F, M, coll, LO, HI, keep(neck_mask(F, 0.072, 0.03, soft=0.012), sleeve_mask(F, 0.15), hem_mask(hem), no_head), mats=[top], crisp=not m, budget=680,
			fine=fine, fine_sag=sag)
		logo = text_on(F, M, 'GUCCHI', coll, center=(0.0, s['chest'][2] + 0.03), size=0.045, front=True, mat=mats['gold'], cloth=ob)
		ob = mu.join([ob, logo], 'top_gucchi' + sfx)
		skin(ob, body_ob, F)
		bind_overlay(ob)
		out['gucchi'] = ob.name
	if want('singlet'):
		# fitted: just enough over the bottoms' waistband (more puffed it into a roll at the hem)
		# hung from the chest (following the body down, it creased between the pecs into a dark slit)
		e0, hb = tune('singlet.ease', 0.0085, F.sex), tune('singlet.hip', 0.6, F.sex)
		M = hang(F, F.ease(lambda P: np.full(len(P), e0) + 0.003 * smoothstep(hipz + 0.15, hipz - 0.02, P[:, 2]) + hb * hip_band(P)), z_from=s['chest'][2] + (0.02 if m else -0.05), ramp=0.1)
		arm_z = s['chest'][2] + (0.05 if m else 0.06)
		armhole = lambda P: np.maximum((sx - 0.055) - np.abs(P[:, 0]), arm_z - P[:, 2] - 0.06 * smoothstep(sx - 0.1, sx, np.abs(P[:, 0])))
		# (round the arms only: lower down the woman's hips are wider than her shoulders, and it cut notches
		# into the hem's sides)
		cut_arms = lambda P: np.where(P[:, 2] > s['chest'][2] - 0.08, (sx + 0.02) - np.abs(P[:, 0]), 1.0)
		ob = build('top_singlet' + sfx, F, M, coll, LO, HI, keep(neck_mask(F, 0.1, 0.07, soft=tune('singlet.soft', 0.012, F.sex)), armhole, cut_arms, hem_mask(hem), no_head), mats=[top], budget=tune('singlet.budget', 660, F.sex), rim=0.004,
			fine=fine if tune('singlet.fine', 1, F.sex) else None, fine_sag=sag)
		skin(ob, body_ob, F)
		out['singlet'] = ob.name
	if want('polo'):
		M = hang(F, F.ease(tee_ease(tune('polo.ease', 0.0, F.sex))), z_from=zf, ramp=0.1, aline=None if m else hem, cling=0.0 if m else tune('polo.cling', CLING_F))
		M.add(collar(F, 0.075, 0.022, stand=True, flare=0.012), 0.004)
		pl = lambda C: placket(F, C)
		ob = build('top_polo' + sfx, F, M, coll, LO, HI, keep(neck_mask(F, 0.072, 0.02, back_rise=0.01), sleeve_mask(F, 0.15), hem_mask(hem), no_head), mats=[top, trim], crisp=not m, budget=tune('polo.budget', 700, F.sex),
			regions=[(collar_band(0.075), 1), (pl, 1)])
		skin(ob, body_ob, F)
		out['polo'] = ob.name
	if want('jersey'):
		M = hang(F, F.ease(tee_ease(0.003)), z_from=zf, ramp=0.1, aline=None if m else hem, cling=0.0 if m else CLING_F)
		nm = neck_mask(F, 0.072, 0.02, v_depth=0.05, v_width=0.06, soft=0.008)
		sl = sleeve_mask(F, 0.16)
		ob = build('top_jersey' + sfx, F, M, coll, LO, HI, keep(nm, sl, hem_mask(hem), no_head), mats=[mats['jersey'], white], crisp=not m, budget=740, fine=fine, fine_sag=sag,
			regions=[(lambda C: 0.013 - nm(C), 1), (lambda C: 0.02 - sl(C), 1)])
		# the V-neck leaves the upper torso drawn under it (HIDES): the cloth stands off it
		clear_skin(ob, body_ob, F, ['torso_up'])
		num = text_on(F, M, '9', coll, center=(0.0, s['chest'][2] - 0.03), size=0.13, front=False, mat=white, cloth=ob)
		# (3 mm off the bust's front, cut along its facets: text_on)
		crest = text_on(F, M, 'NGA', coll, center=(0.07 if m else 0.065, s['chest'][2] + 0.07), size=0.028, front=True, mat=white, cloth=ob, lift=0.003)
		ob = mu.join([ob, num, crest], 'top_jersey' + sfx)
		skin(ob, body_ob, F)
		bind_overlay(ob)
		out['jersey'] = ob.name
	if want('shirtTie'):
		M = hang(F, F.ease(lambda P: 0.008 + 0.004 * smoothstep(0.06, 0.2, F.arm(P)[0]) + 0.005 * smoothstep(hipz + 0.15, hipz - 0.02, P[:, 2]) + hip_band(P)))
		M.add(collar(F, 0.07, 0.024, stand=True, flare=0.008), 0.003)
		M.add(tie_shape(F), 0.002)
		ob = build('top_shirtTie' + sfx, F, M, coll, LO, HI, keep(neck_mask(F, 0.07, 0.012, back_rise=0.015), sleeve_mask(F, F.ua + F.fa - 0.035), hem_mask(hem), no_head), mats=[top, mats['tie']], budget=820,
			regions=[(lambda C: tie_region(F, C), 1)])
		skin(ob, body_ob, F)
		out['shirtTie'] = ob.name
	if want('hoodie'):
		ease = lambda P: 0.015 + 0.006 * smoothstep(0.06, 0.3, F.arm(P)[0]) + 0.008 * smoothstep(hipz + 0.2, hipz, P[:, 2])
		M = hang(F, F.ease(ease))
		M.add(hood(F), 0.03)
		M.add(pocket(F), 0.006)
		sl = sleeve_mask(F, F.ua + F.fa - 0.03)
		hm = hem_mask(hem - 0.01)
		head_clear = lambda P: np.minimum(F.head.eval(P) - 0.032, np.maximum((nz + 0.012) - P[:, 2], np.maximum(P[:, 1] + 0.012, F.neck_r(P) - 0.13)))
		ob = build('top_hoodie' + sfx, F, M, coll, LO, HI + V(0, 0.06, 0.06), keep(neck_mask(F, 0.072, 0.03, back_rise=0.05), sl, hm, head_clear), mats=[top, trim], budget=760,
			regions=[(lambda C: 0.045 - sl(C), 1), (lambda C: 0.05 - hm(C), 1), (lambda C: pocket_region(F, C), 1)])
		strings = drawstrings(F, coll, white)
		ob = mu.join([ob, strings], 'top_hoodie' + sfx)
		skin(ob, body_ob, F)
		out['hoodie'] = ob.name
	for key in ('blazer', 'designer'):
		if not want(key):
			continue
		ease = lambda P: 0.014 + 0.004 * smoothstep(0.06, 0.3, F.arm(P)[0]) + 0.006 * smoothstep(hipz + 0.2, hipz, P[:, 2])
		M = hang(F, F.ease(ease))
		for x in (-1, 1):
			M.add(sphere(V(x * (sx + 0.01), 0.004, F.sh[2] + 0.015), 0.062 if m else 0.052), 0.04)
		M.add(lapels(F), 0.002)
		vcut = v_open(F, 0.045, s['spine'][2] - 0.02)
		ob = build(f'top_{key}' + sfx, F, M, coll, LO, HI, keep(neck_mask(F, 0.078, 0.015, back_rise=0.02), vcut, sleeve_mask(F, F.ua + F.fa - 0.03), hem_mask(hem - 0.04), no_head), mats=[top, trim], budget=570,
			regions=[(lambda C: lapel_region(F, C), 1)])
		# (the shirt front inside the V sits well under the jacket: closer, it came through the lapels' edge
		# in white zigzags)
		inner = build(f'top_{key}_inner' + sfx, F, F.ease(lambda P: np.full(len(P), 0.0045)), coll, LO, HI,
			keep(neck_mask(F, 0.068, 0.0), lambda P: -vcut(P) + 0.03, hem_mask(s['spine'][2] - 0.08), lambda P: 0.1 - np.abs(P[:, 0]), no_head),
			mats=[mats['shirt_white'] if key == 'blazer' else mats['black']], budget=200, rim=0.0, uv=False)
		parts = [ob, inner]
		parts.append(badge(F, M, coll, mats['gold'], ob) if key == 'designer' else buttons(F, M, coll, mats['black']))
		ob = mu.join(parts, f'top_{key}' + sfx)
		skin(ob, body_ob, F)
		bind_overlay(ob)
		out[key] = ob.name
	if want('puffer'):
		# a down jacket (it read as a thin jacket): thick, with puffed baffles between stitched seams in rows
		# round the body and in rings round the sleeves, the seams sunk and shaded dark, a high padded collar.
		# The seams are cut into the mesh as edge loops after decimation (a quilted field decimated into
		# big flat facets)
		def on_arm(P):
			return (F.arm(P)[0] > 0.05) & (np.abs(P[:, 0]) > sx - 0.02)

		def phase(P):
			"""baffle coordinate: whole numbers on the seams"""
			t = F.arm(P)[0]
			return np.where(on_arm(P), t / 0.08, (P[:, 2] - 0.02) / 0.09)

		def ease(P):
			return np.where(on_arm(P), 0.03, 0.04 + 0.008 * smoothstep(hipz + 0.2, hipz, P[:, 2]))
		M = hang(F, F.ease(ease))
		M.add(round_cone(V(0, 0.015, nz - 0.04), V(0, 0.018, nz + 0.055), 0.094 if m else 0.086, 0.08 if m else 0.072), 0.03)
		M.add(capsule(V(0, -0.125 if m else -0.115, hipz - 0.05), V(0, -0.15 if m else -0.14, nz - 0.02), 0.004), 0.004)
		ob = build('top_puffer' + sfx, F, M, coll, LO - V(0.04, 0.05, 0), HI + V(0.04, 0.05, 0.04),
			keep(lambda P: np.maximum(F.neck_r(P) - 0.06, (nz + 0.05) - P[:, 2]), sleeve_mask(F, F.ua + F.fa - 0.025), hem_mask(hem - 0.03), F.no_head(0.05, 0.065)),
			mats=[top], budget=420, h=0.0045)
		quilted = lambda P: P[:, 2] < nz - 0.035
		seams = lambda P: np.where(quilted(P), np.sin(PI * phase(P)), 1.0)
		mu.cut_by_mask(ob, seams, delete=False)
		mu.triangulate(ob)
		Vv = mu.verts_of(ob)
		N = mu.vertex_normals(ob)
		ph = phase(Vv)
		puff = np.where(quilted(Vv), np.abs(np.sin(PI * ph)), 0.6)
		# a flat placket down the front for the zip (puffed under it, the zip stood off the seams in slivers)
		flat_front = smoothstep(0.016, 0.034, np.abs(Vv[:, 0])) * (Vv[:, 1] < 0) + (Vv[:, 1] >= 0)
		puff = puff * flat_front + 0.35 * (1 - flat_front)
		mu.set_verts(ob, Vv + N * (0.012 * puff ** 0.6 - 0.004 * (1 - puff) ** 4)[:, None])
		mu.shade_smooth(ob)
		c = ao_term(M, ob) * (0.58 + 0.42 * puff ** 0.5)
		mu.set_color_attr(ob, np.stack([c, c, c], axis=1))
		zp = zip_strip(F, M, coll, mats['zip'], hem - 0.03 + 0.012, nz + 0.03, lift=0.0055)
		ob = mu.join([ob, zp], 'top_puffer' + sfx)
		skin(ob, body_ob, F)
		out['puffer'] = ob.name
	if want('buba') and not m:
		def ease(P):
			t, rad = F.arm(P)
			on = (t > 0.05) & (np.abs(P[:, 0]) > sx - 0.02)
			# the bell opens past the elbow (opening from the shoulder, its fullness hung behind a bent elbow
			# at hip height and read as a bustle)
			return tune('buba.ease', 0.014) + np.where(on, 0.036 * smoothstep(F.ua - 0.06, F.ua + 0.16, t), 0) + tune('buba.hip', 0.006) * smoothstep(hipz + 0.18, hipz - 0.05, P[:, 2])
		# a loose tunic: hung straight from the bust (from the hips only, it nipped in at the waist and
		# flared out over the hips into a peplum)
		# (an A-line with soft folds from the waist down, ending a little below the hips: hung straight from
		# the hips' and the seat's width all the way up, it was a box from behind)
		bhem = hem - 0.035
		M = hang(F, F.ease(ease), z_from=s['chest'][2] - 0.02, aline=bhem, flare=0.0, folds=(8, 0.011))
		ob = build('top_buba' + sfx, F, M, coll, LO - V(0.05, 0.03, 0), HI + V(0.05, 0.03, 0), keep(neck_mask(F, 0.08, 0.035, soft=tune('buba.soft', 0.012)), sleeve_mask(F, F.ua + F.fa * 0.55), hem_mask(bhem), no_head),
			mats=[top], budget=tune('buba.budget', 1000), h=0.0045, crisp=True, fine=fine if tune('buba.fine', 1) else None, fine_sag=sag)
		skin(ob, body_ob, F, sleeves=True, tunic=(hipz - 0.02, s['chest'][2] - 0.02))
		# seated, lifted over the iro's lap only (sit_layers): over every bottom at once its sides flared out over
		# the skirt's seated hem
		ob['over'] = 'iro'
		out['buba'] = ob.name
	if want('senator'):
		knee = s['knee'][2]
		# (roomier round the hips, where the trousers' waist came through it as a dark dash)
		e0, eh = tune('senator.ease', 0.011, F.sex), tune('senator.hip', 0.006, F.sex)
		M = F.ease(lambda P: e0 + 0.004 * smoothstep(0.06, 0.3, F.arm(P)[0]) + eh * smoothstep(hipz + 0.12, hipz - 0.02, P[:, 2]))
		M.add(skirt_cone(F, s['spine'][2], 0.15 if m else 0.14, knee - 0.06, 0.2 if m else 0.21, 0.78), 0.06)
		M.add(collar(F, 0.064, 0.018, stand=True), 0.003)
		LO2 = V(-reach, -0.22, knee - 0.12)
		# (hers without the fine opening: split round the neck, her placket between the fuller bust was cut into loose
		# triangles and a collar vertex was pushed 8 cm out of the cloth, .qa/upd3/E3/lab/w11)
		ob = build('top_senator' + sfx, F, M, coll, LO2, HI, keep(neck_mask(F, 0.066, 0.008, back_rise=0.012, soft=tune('senator.soft', 0.01, F.sex)), sleeve_mask(F, F.ua + F.fa - 0.03), hem_mask(knee - 0.05), no_head),
			mats=[top, trim], budget=tune('senator.budget', 880, F.sex), h=0.0045, fine=fine if m and tune('senator.fine', 1, F.sex) else None, fine_sag=sag,
			regions=[(collar_band(0.064, 0.016), 1), (lambda C: np.minimum(np.minimum(0.011 - np.abs(C[:, 0]), -0.04 - C[:, 1]), C[:, 2] - (s['chest'][2] - 0.06)), 1)])
		densify(ob, knee - 0.1, knee + 0.1)
		skin(ob, body_ob, F, 'skirt', pull=0.022, over=tune('senator.over', 0.02, F.sex))
		out['senator'] = ob.name
	if want('dress') and not m:
		knee = s['knee'][2]
		M = F.ease(lambda P: 0.007 + 0.006 * smoothstep(0.06, 0.16, F.arm(P)[0]))
		M.add(skirt_cone(F, s['spine'][2] - 0.02, 0.13, knee - 0.07, 0.29, 0.82), 0.05)
		LO2 = V(-reach, -0.3, knee - 0.12)
		ob = build('top_dress' + sfx, F, M, coll, LO2, HI + V(0, 0.08, 0), keep(neck_mask(F, 0.085, 0.05, soft=0.012), sleeve_mask(F, 0.13), hem_mask(knee - 0.06), no_head),
			mats=[top], budget=900, h=0.0045, fine=fine, fine_sag=sag)
		densify(ob, knee - 0.1, knee + 0.1)
		skin(ob, body_ob, F, 'skirt', pull=0.022)
		out['dress'] = ob.name
	if want('gown'):
		knee = s['knee'][2]
		def ease(P):
			t, rad = F.arm(P)
			on = (t > 0.05) & (np.abs(P[:, 0]) > sx - 0.02)
			return e0 + np.where(on, 0.04 * smoothstep(F.ua * 0.6, F.ua + F.fa * 0.6, t), 0) + eh * np.exp(-((P[:, 2] - (hipz + 0.07)) / 0.09) ** 2)
		e0 = tune('gown.ease', 0.019, F.sex)
		eh = tune('gown.hip', 0.0, F.sex)
		M = F.ease(ease)
		M.add(skirt_cone(F, s['chest'][2], 0.17 if m else 0.155, knee - 0.22, 0.27, 0.8), 0.08)
		LO2 = V(-reach - 0.05, -0.3, knee - 0.3)
		nm = neck_mask(F, 0.08, 0.06, v_depth=0.06, v_width=0.09)
		stole = lambda C: np.minimum(np.minimum(0.02 - np.abs(np.abs(C[:, 0]) - 0.055), -C[:, 1]), np.minimum(C[:, 2] - (s['spine'][2] - 0.1), (nz - 0.02) - C[:, 2]))
		ob = build('top_gown' + sfx, F, M, coll, LO2, HI + V(0.05, 0.08, 0), keep(nm, sleeve_mask(F, F.ua + F.fa - 0.04), hem_mask(knee - 0.2), no_head),
			mats=[top, mats['stole']], budget=tune('gown.budget', 840, F.sex), h=0.0048, regions=[(stole, 1)])
		densify(ob, knee - 0.2, knee + 0.1, lmax=0.05)
		skin(ob, body_ob, F, 'skirt', sleeves=True, pull=0.022, over=tune('gown.over', 0.02, F.sex))
		out['gown'] = ob.name
	if want('agbada') and m:
		out['agbada'] = agbada(F, coll, mats, body_ob).name
	return out


def agbada(F, coll, mats, body_ob):
	"""the robe: shoulders and sleeves grown wide, a bell to the shins, and the cloth that hangs
	from each arm (in the A-pose it spans wrist to hip), over the kaftan. Embroidered round the neckline,
	down the chest and on the left chest pocket"""
	s = F.s
	sx = F.sh[0]
	nz = s['neck'][2]
	hemz = 0.34
	M = F.ease(lambda P: 0.022 + 0.03 * smoothstep(0.12, 0.45, F.arm(P)[0]) * (np.abs(P[:, 0]) > sx))
	# deep front to back over the shoulders too (from the side it was a narrow tube)
	M.add(skirt_cone(F, s['chest'][2] + 0.02, 0.21, hemz - 0.02, 0.34, 0.78), 0.08)
	for x in (-1, 1):
		el, wr = F.el * V(x, 1, 1), F.wr * V(x, 1, 1)
		c = (el + wr) / 2 * 0.62 + V(x * 0.02, 0.012, 0.0) + V(0, 0, 0.0)
		# (the drape under each arm ends round the hips: hanging to mid-thigh, its corners stood out as
		# flaps when the arms came down)
		c[2] = (wr[2] + s['hips'][2]) / 2 + 0.04
		R = rot_y(np.radians(-x * 14))
		M.add(ellipsoid(c, (0.15, 0.085, 0.2), R), 0.09)
	# the drape ends square with the sleeve opening at the wrist, closed (cut by the hem mask it opened a
	# window into the robe; left on, its corner stuck out past the hand as a spike)
	reach_c = F.ua + F.fa - 0.005

	def past_wrist(P):
		t, rad = F.arm(P)
		return np.maximum(np.maximum(reach_c - t, 0.1 - rad), (abs(F.wr[0]) - 0.1) - np.abs(P[:, 0]))
	M.sub(custom(past_wrist, V(-1, -1, 0), V(1, 1, 2), 'past_wrist'), 0.012)
	nm = neck_mask(F, 0.085, 0.07, v_depth=0.03, v_width=0.07)
	wide = abs(F.wr[0]) + 0.15
	LO = V(-wide, -0.3, hemz - 0.06)
	HI = V(wide, 0.3, nz + 0.1)
	cz = s['chest'][2]

	def emb(C):
		x, y, z = np.abs(C[:, 0]), C[:, 1], C[:, 2]
		front = -0.04 - y
		# a band round the neckline running down into a rounded point on the chest
		neck = 0.03 - nm(C)
		drop = np.minimum(np.minimum(0.045 * np.clip((z - (cz - 0.16)) / 0.14, 0, 1) - x, z - (cz - 0.16)), front)
		# the pocket on the left chest (+x)
		pocket = np.minimum(np.minimum(np.minimum(C[:, 0] - 0.07, 0.15 - C[:, 0]), np.minimum(z - (cz - 0.1), (cz - 0.01) - z)), front)
		return np.maximum(np.maximum(neck, drop), pocket)
	# the sleeve ends: a clean cut square to the arm at the wrist, round the sleeve only (cut further
	# down, the drape under the wrist opened a window into the robe that showed as a dark wedge)
	reach = F.ua + F.fa - 0.01

	def cuffs(P):
		t, rad = F.arm(P)
		return np.maximum(np.maximum(reach - t, (abs(F.wr[0]) - 0.06) - np.abs(P[:, 0])), rad - 0.12)
	robe = build('top_agbada_robe_' + F.sex, F, M, coll, LO, HI, keep(nm, hem_mask(hemz), cuffs, F.no_head(0.065)),
		mats=[mats['robe'], mats['emb']], budget=760, h=0.0052, regions=[(emb, 1)], uv='torso')
	# (the lap: seated, its big flat triangles let the knees through)
	densify(robe, hemz, s['hip'][2], lmax=0.05, rounds=2, xmax=0.2)
	inner = build('top_agbada_inner_' + F.sex, F, F.ease(lambda P: np.full(len(P), 0.009)), coll, LO, HI,
		keep(neck_mask(F, 0.068, 0.01), lambda P: -nm(P) + 0.025, lambda P: 0.12 - np.abs(P[:, 0]), F.no_head(0.02)), mats=[mats['top']], budget=120, rim=0.0)
	ob = mu.join([robe, inner], 'top_agbada_' + F.sex)
	skin(ob, body_ob, F, 'robe', pull=0.034, over=0.02)
	return ob


# ------------------------------------------------------------------ top details

def collar(F, r, h, stand=False, flare=0.0):
	"""a band round the neckline, leaning out by `flare` at the top"""
	nz = F.s['neck'][2]
	def f(P):
		rho = F.neck_r(P)
		zc = nz - 0.004 + 0.012 * smoothstep(0.0, 0.06, P[:, 1]) - 0.018 * smoothstep(0.02, -0.06, P[:, 1])
		rr = r + flare * np.clip((P[:, 2] - zc) / h, 0, 1)
		wall = np.abs(rho - rr) - 0.0045
		return np.maximum(wall, np.abs(P[:, 2] - zc - h * 0.5) - h * 0.5)
	return custom(f, V(-0.13, -0.13, nz - 0.08), V(0.13, 0.15, nz + 0.06), 'collar')


def placket(F, C):
	nz = F.s['neck'][2]
	return np.minimum(0.013 - np.abs(C[:, 0]), np.minimum(-0.04 - C[:, 1], C[:, 2] - (nz - 0.11)))


def tie_shape(F):
	nz = F.s['neck'][2]
	sp = F.s['spine'][2]
	y0 = -0.1 if F.m else -0.09
	pts = [V(0, y0 + 0.02, nz - 0.03), V(0, y0 - 0.008, nz - 0.07), V(0, y0 - 0.012, F.s['chest'][2]), V(0, y0 - 0.008, sp + 0.02)]
	def f(P):
		# a flat strip widening downwards, following the shirt front
		zt = np.clip((nz - 0.04 - P[:, 2]) / (nz - 0.04 - sp), 0, 1)
		w = 0.011 + 0.017 * zt
		yc = np.interp(-P[:, 2], [-p[2] for p in pts], [p[1] for p in pts])
		knot = np.sqrt(P[:, 0] ** 2 + ((P[:, 1] - (y0 + 0.004)) / 1.2) ** 2 + ((P[:, 2] - (nz - 0.04)) / 1.1) ** 2) - 0.016
		strip = np.maximum(np.maximum(np.abs(P[:, 0]) - w, np.abs(P[:, 1] - yc) - 0.004), np.maximum(P[:, 2] - (nz - 0.04), sp - 0.01 - P[:, 2] - 0.02 * (np.abs(P[:, 0]) / 0.028)))
		return np.minimum(strip, knot)
	return custom(f, V(-0.04, -0.17, sp - 0.05), V(0.04, -0.04, nz), 'tie')


def tie_region(F, C):
	nz = F.s['neck'][2]
	sp = F.s['spine'][2]
	zt = np.clip((nz - 0.04 - C[:, 2]) / (nz - 0.04 - sp), 0, 1)
	w = 0.012 + 0.018 * zt
	return np.minimum(np.minimum(w - np.abs(C[:, 0]), -0.05 - C[:, 1]), np.minimum(nz - 0.025 - C[:, 2], C[:, 2] - (sp - 0.04)))


def hood(F):
	"""the hood, down: a thick roll from the sides of the neck round the back, rising behind the neck,
	with its bulk lying on the upper back"""
	nz = F.s['neck'][2]
	R = rot_x(np.radians(-28))
	t = torus(V(0, 0.03, nz + 0.012), 0.086 if F.m else 0.076, 0.026, R)
	bulk = ellipsoid(V(0, 0.118, nz - 0.045), (0.1, 0.042, 0.085), rot_x(np.radians(-15)))
	def f(P):
		# the roll fades out towards the front, where the two edges meet over the drawstrings
		front = smoothstep(0.0, -0.06, P[:, 1])
		return np.minimum(t(P) + 0.03 * front, bulk(P))
	lo = np.minimum(t.lo, bulk.lo)
	hi = np.maximum(t.hi, bulk.hi)
	return custom(f, lo, hi, 'hood')


def pocket(F):
	hipz = F.s['hips'][2]
	y = -0.115 if F.m else -0.1
	return rbox(V(0, y, hipz + 0.04), V(0.1 if F.m else 0.09, 0.008, 0.06), 0.006, rot_x(np.radians(-8)))


def pocket_region(F, C):
	hipz = F.s['hips'][2]
	return np.minimum(np.minimum(0.1 - np.abs(C[:, 0]), -0.08 - C[:, 1]), np.minimum(C[:, 2] - (hipz - 0.02), hipz + 0.1 - C[:, 2]))


def drawstrings(F, coll, mat):
	nz = F.s['neck'][2]
	y = -0.11 if F.m else -0.1
	M = Model()
	for x in (-0.03, 0.03):
		M.add(polyline([V(x, y + 0.03, nz - 0.03), V(x * 1.1, y - 0.004, nz - 0.08), V(x * 1.15, y - 0.012, nz - 0.17)], [0.003, 0.003, 0.0035], 0.003))
	return hk.make('strings', M, coll, h=0.0012, lo=V(-0.06, -0.16, nz - 0.2), hi=V(0.06, -0.04, nz), budget=90, mats=[mat], relax=0, fit=None)


def lapels(F):
	nz = F.s['neck'][2]
	sp = F.s['spine'][2]
	y0 = -0.112 if F.m else -0.1
	def f(P):
		x = np.abs(P[:, 0])
		zt = np.clip((P[:, 2] - sp) / (nz - sp), 0, 1)
		edge = 0.012 + 0.07 * zt
		band = np.maximum(edge - 0.003 - x, x - (edge + 0.045 * np.sin(zt * PI) ** 0.7))
		return np.maximum(band, np.maximum(np.abs(P[:, 1] - y0 + 0.003 - 0.01 * zt) - 0.004, np.maximum(P[:, 2] - nz + 0.03, sp - P[:, 2])))
	return custom(f, V(-0.2, -0.16, sp - 0.02), V(0.2, -0.03, nz), 'lapels')


def lapel_region(F, C):
	nz = F.s['neck'][2]
	sp = F.s['spine'][2]
	x = np.abs(C[:, 0])
	zt = np.clip((C[:, 2] - sp) / (nz - sp), 0, 1)
	edge = 0.012 + 0.07 * zt
	inside = (x > edge - 0.006) & (x < edge + 0.045 * np.sin(zt * PI) ** 0.7) & (C[:, 1] < -0.05) & (C[:, 2] > sp) & (C[:, 2] < nz - 0.02)
	return np.where(inside, 1.0, -1.0)


def v_open(F, w_low, z_low):
	nz = F.s['neck'][2]
	def f(P):
		zt = np.clip((P[:, 2] - z_low) / (nz - z_low), 0, 1)
		w = 0.004 + 0.075 * zt
		front = P[:, 1] < -0.02
		return np.where(front & (P[:, 2] > z_low), np.abs(P[:, 0]) - w, 1.0)
	return f


def cuff(ob, F, length):
	"""nothing to add geometrically; kept for the trim material at cuffs"""
	return ob


def skirt_cone(F, z_top, r_top, z_bot, r_bot, squash):
	return round_cone(V(0, 0.012, z_top), V(0, 0.02, z_bot), r_top, r_bot, squash=(V(0, 1, 0), squash))


def skin_samples(body_ob, regions, M=None):
	"""points on the body's triangles in the given skin regions (their corners, edge middles and middles: the
	body's big triangles poke through cloth between their corners) and their normals, at rest or posed by M
	(the body's own weights, blended as the body is)"""
	me = body_ob.data
	want_ = {'skin.' + r for r in regions}
	ids = [i for i, m_ in enumerate(me.materials) if m_ is not None and m_.name in want_]
	me.calc_loop_triangles()
	Tb = np.array([t.vertices[:] for t in me.loop_triangles])
	R = mu.verts_of(body_ob) if M is None else posed_body(body_ob, M)[0]
	fn = np.cross(R[Tb[:, 1]] - R[Tb[:, 0]], R[Tb[:, 2]] - R[Tb[:, 0]])
	Rn = np.zeros_like(R)
	for k in range(3):
		np.add.at(Rn, Tb[:, k], fn)
	Rn /= np.maximum(np.linalg.norm(Rn, axis=1), 1e-12)[:, None]
	Tb = Tb[np.isin(np.array([t.material_index for t in me.loop_triangles]), ids)]
	Wt = np.array([(1, 0, 0), (0, 1, 0), (0, 0, 1), (0.5, 0.5, 0), (0, 0.5, 0.5), (0.5, 0, 0.5), (1 / 3, 1 / 3, 1 / 3)])
	Pb = np.einsum('sk,tkd->tsd', Wt, R[Tb]).reshape(-1, 3)
	Nb = np.einsum('sk,tkd->tsd', Wt, Rn[Tb]).reshape(-1, 3)
	Pb, ui = np.unique(np.round(Pb, 6), axis=0, return_index=True)
	Nb = Nb[ui]
	Nb /= np.maximum(np.linalg.norm(Nb, axis=1), 1e-9)[:, None]
	return Pb, Nb


def push_off(ob, T, Pb, Nb, gap, depth=0.015, rounds=4):
	"""cloth positions T (rest or posed) pushed out so that no skin point Pb under it comes within `gap` of
	it: straight out from `depth` under each point along its normal Nb to the cloth over it (the nearest
	cloth point is the wrong test in a crease, where the skin can be outside one facet and nearest another);
	the inside of a folded hem (facing back at the skin) is passed through, skin with no cloth over it is
	left alone; each such triangle's corners are pushed along the skin's normal, their neighbours by half
	the pushes round them (no crease). Returns (T, how many skin points were under the cloth)"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	cm = ob.data
	cm.calc_loop_triangles()
	tris = np.array([t.vertices[:] for t in cm.loop_triangles])
	E = mu.edges_of(ob)
	deg = np.maximum(np.bincount(E.ravel(), minlength=len(T)), 1)[:, None]
	T = np.array(T, dtype=np.float64)
	n_under = 0
	for rnd in range(rounds):
		bvh = BVHTree.FromPolygons(T.tolist(), tris.tolist(), all_triangles=True)
		D = np.zeros_like(T)
		for i in range(len(Pb)):
			o, dv = Pb[i] - Nb[i] * depth, Vector(Nb[i])
			travelled = 0.0
			for _ in range(3):
				loc, n, fi, dist = bvh.ray_cast(Vector(o), dv, depth + 0.06 - travelled)
				if loc is None:
					break
				travelled += dist
				if float(np.dot(n[:], Nb[i])) > 0:
					off = travelled - depth
					if rnd == 0:
						n_under += 1
					if off < gap:
						d = Nb[i] * (gap - off)
						for v in tris[fi]:
							if d @ d > D[v] @ D[v]:
								D[v] = d
					break
				o = np.array(loc[:]) + Nb[i] * 1e-4
				travelled += 1e-4
		if not D.any():
			break
		acc = np.zeros_like(D)
		np.add.at(acc, E[:, 0], D[E[:, 1]])
		np.add.at(acc, E[:, 1], D[E[:, 0]])
		pushed = np.linalg.norm(D, axis=1)[:, None] > 0
		T = T + np.where(pushed, D, 0.5 * acc / deg)
	return T, n_under


def clear_skin(ob, body_ob, F, regions, gap=0.007):
	"""a garment lifted off the body regions it covers but does not hide (HIDES; the jersey's V-neck leaves
	the upper torso drawn; bare shins in boots), at rest (push_off). (The cloth's big flat facets cut a chord
	under the woman's bust, and its corner came out through the jersey below the crest; the boots' front let
	flecks of the ankle through)"""
	P = mu.verts_of(ob)
	Pb, Nb = skin_samples(body_ob, regions)
	T, n = push_off(ob, P, Pb, Nb, gap)
	hk.log('clear skin', ob.name, n, 'skin points under it, moved', int((np.linalg.norm(T - P, axis=1) > 1e-4).sum()), 'verts')
	mu.set_verts(ob, T)


COLLAR_GAP = 0.0035


def neck_clear(ob, body_ob, F, gap=COLLAR_GAP):
	"""a top's collar and neckline kept `gap` off the neck and the base of the neck (the head region, never
	hidden, which every top that hides torso_up overlaps by a centimetre or more: people.head_border). The
	dress's scoop sat 1.9 mm off the skin and the skin showed through it in a pose (docs/SIM-SPEC.md §4.4:
	2 mm or more)"""
	# (the shipped body's own neck, not the 10 Oct one the clothes are fitted to: fitting_body)
	body_ob = bpy.data.objects.get(body_ob.get('final_body', '')) or body_ob
	P = mu.verts_of(ob)
	Pb, Nb = skin_samples(body_ob, ['head'])
	keep = Pb[:, 2] < F.s['neck'][2] + 0.04
	T, n = push_off(ob, P, Pb[keep], Nb[keep], gap)
	# and every cloth vertex round the neck at least `gap` off the skin's surface (nearest point: the rays above
	# miss a collar's rim lying along the neck)
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	me = body_ob.data
	me.calc_loop_triangles()
	Vb = mu.verts_of(body_ob)
	bvh = BVHTree.FromPolygons(Vb.tolist(), [t.vertices[:] for t in me.loop_triangles], all_triangles=True)
	near_neck = (T[:, 2] > F.s['shoulder'][2] - 0.08) & (F.neck_r(T) < 0.16)
	for i in np.nonzero(near_neck)[0]:
		# (searched 2 cm round: a vertex further inside than gap * 2 was never found, and stayed in the neck)
		loc, nrm, fi, d = bvh.find_nearest(Vector(T[i]), max(gap * 2, 0.02))
		if loc is None:
			continue
		nv = np.array(nrm[:])
		off = float(np.dot(T[i] - np.array(loc[:]), nv))
		if off < gap:
			T[i] = T[i] + nv * (gap - off)
	moved = int((np.linalg.norm(T - P, axis=1) > 1e-4).sum())
	if moved:
		hk.log('neck clear', ob.name, n, 'skin points under it, moved', moved, 'verts')
		mu.set_verts(ob, T)


def text_on(F, M, txt, coll, center, size, front, mat, cloth=None, lift=0.0016, edge=0.009, facets=True):
	"""flat text laid on the garment's front or back: one face (no extruded walls or back), cut into small
	triangles and laid on the cloth mesh itself (`cloth`, the built garment) `lift` off it, then tied to the
	cloth under it by bind_overlay once the garment is skinned. (Laid on the field in long glyph-wide
	triangles, the cloth's own flat facets came out over the middle of the strokes: on the A-line back the
	women's jersey number read as a broken 9 or a 7, and seated it was gone.) Without `cloth`, on the
	field M. The vertices are marked in the 'ovl' attribute"""
	import bmesh
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	cu = bpy.data.curves.new('txt_' + txt, 'FONT')
	cu.body = txt
	cu.size = size
	cu.align_x = 'CENTER'
	cu.align_y = 'CENTER'
	cu.extrude = 0.0
	cu.resolution_u = 1
	tob = bpy.data.objects.new('txt_' + txt, cu)
	coll.objects.link(tob)
	dg = bpy.context.evaluated_depsgraph_get()
	me = bpy.data.meshes.new_from_object(tob.evaluated_get(dg))
	bpy.data.objects.remove(tob, do_unlink=True)
	bpy.data.curves.remove(cu)
	ob = bpy.data.objects.new('txtm_' + txt, me)
	coll.objects.link(ob)
	bm = bmesh.new()
	bm.from_mesh(me)
	bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
	bmesh.ops.triangulate(bm, faces=bm.faces[:])
	for _ in range(10):
		long = [e for e in bm.edges if e.calc_length() > edge]
		if not long:
			break
		bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=False)
		bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='BEAUTY')
	bm.to_mesh(me)
	bm.free()
	Vv = mu.verts_of(ob)
	# text lies in xy; map x -> x, y -> z on the surface
	x = Vv[:, 0] * (1 if front else -1) + center[0]
	z = Vv[:, 1] + center[1]
	ystart = -0.3 if front else 0.3
	a = np.full(len(x), ystart)
	b = np.full(len(x), 0.015)
	for _ in range(30):
		mid = (a + b) / 2
		f = M.eval(np.stack([x, mid, z], axis=1))
		out = f > 0
		a = np.where(out, mid, a)
		b = np.where(out, b, mid)
	S = np.stack([x, (a + b) / 2, z], axis=1)
	g = M.grad(S)
	g /= np.linalg.norm(g, axis=1)[:, None]
	S = S + g * lift
	out_dir = np.array([0.0, -1.0 if front else 1.0, 0.0])
	# (the facet cut only on the women's tops, whose A-line fronts and backs bent the text away: on the men's the
	# text lay whole without it, and its many small triangles folded under the skinning, dancing)
	facets = facets and not F.m
	if cloth is not None:
		# straight in from the front (or the back) onto the cloth's outside
		cm = cloth.data
		cm.calc_loop_triangles()
		CV = mu.verts_of(cloth)
		CT = np.array([t.vertices[:] for t in cm.loop_triangles])
		bvh = BVHTree.FromPolygons(CV.tolist(), CT.tolist(), all_triangles=True)
		d = Vector(-out_dir)

		def onto_cloth(Sx, Sz, S0):
			S1 = S0.copy()
			hit = set()
			for i in range(len(S1)):
				loc, n, fi, _ = bvh.ray_cast(Vector((Sx[i], 0.4 * out_dir[1], Sz[i])), d, 0.8)
				if loc is None:
					continue
				n = np.array(n[:])
				if n @ out_dir < 0:
					n = -n
				S1[i] = np.array(loc[:]) + n * lift
				hit.add(fi)
			return S1, hit
		S, hit = onto_cloth(x, z, S)
		if facets:
			# the glyphs cut along the cloth's facet edges (seen from the front), so every text triangle lies
			# on one cloth triangle and bind_overlay carries it with that one: a stroke spanning a fold of the
			# A-line front sank under the cloth when it bent (the women's 'NGA' read '.VGA' seated and dancing)
			edges = set()
			for fi in hit:
				t = CT[fi]
				for a_, b_ in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
					edges.add((min(a_, b_), max(a_, b_)))
			mu.set_verts(ob, np.stack([x, np.zeros(len(x)), z], axis=1))
			for a_, b_ in sorted(edges):
				A_, B_ = CV[a_], CV[b_]
				e2 = np.array([B_[0] - A_[0], B_[2] - A_[2]])
				if np.linalg.norm(e2) < 1e-6:
					continue
				# the edge's line in the front view (x, z), as a plane through y
				nrm = np.array([-e2[1], 0.0, e2[0]]) / np.linalg.norm(e2)
				A0 = np.array([A_[0], 0.0, A_[2]])
				mu.cut_by_mask(ob, lambda P, nrm=nrm, A0=A0: (P - A0) @ nrm + 1e-9, delete=False)
			mu.triangulate(ob)
			F0 = mu.verts_of(ob)
			x, z = F0[:, 0], F0[:, 2]
			S, _ = onto_cloth(x, z, np.stack([x, np.zeros(len(x)), z], axis=1))
	mu.set_verts(ob, S)
	# the face looks out, away from the body
	bm = bmesh.new()
	bm.from_mesh(me)
	bm.normal_update()
	if sum(f.normal.dot(Vector(out_dir)) for f in bm.faces) < 0:
		bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
	bm.to_mesh(me)
	bm.free()
	me.attributes.new('ovl', 'INT', 'POINT').data.foreach_set('value', np.ones(len(me.vertices), dtype=np.int32))
	ob.data.materials.clear()
	ob.data.materials.append(mat)
	return ob


def bind_overlay(ob, weights=True):
	"""overlays on a garment (text, badges: the vertices marked 'ovl') move with the cloth under them: each
	overlay vertex takes the weights and the shape-key positions of the cloth triangle nearest it, blended by
	where it lies on that triangle, and keeps its lift off it along the triangle's normal in every key.
	(Weighted from the nearest skin and keyed on their own, they came apart from the cloth's big flat
	facets as soon as a pose or the seated key bent them, and sank under the cloth)"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	me = ob.data
	at = me.attributes.get('ovl')
	if at is None:
		return
	fl = np.zeros(len(me.vertices), dtype=np.int32)
	at.data.foreach_get('value', fl)
	ov = fl > 0
	if not ov.any() or ov.all():
		return
	me.calc_loop_triangles()
	T = np.array([t.vertices[:] for t in me.loop_triangles])
	T = T[~ov[T].any(axis=1)]
	P = mu.verts_of(ob)
	bvh = BVHTree.FromPolygons(P.tolist(), T.tolist(), all_triangles=True)
	idx = np.nonzero(ov)[0]
	tri = np.zeros((len(idx), 3), dtype=np.int64)
	bary = np.zeros((len(idx), 3))
	h = np.zeros(len(idx))
	for j, i in enumerate(idx):
		loc, n, fi, _ = bvh.find_nearest(Vector(P[i]))
		t = T[fi]
		A, B, C = P[t]
		v0, v1, v2 = B - A, C - A, np.array(loc[:]) - A
		d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
		den = max(d00 * d11 - d01 * d01, 1e-18)
		bv = (d11 * d20 - d01 * d21) / den
		bw = (d00 * d21 - d01 * d20) / den
		bary[j] = (1 - bv - bw, bv, bw)
		tri[j] = t
		nn = np.cross(v0, v1)
		h[j] = (P[i] - np.array(loc[:])) @ (nn / max(np.linalg.norm(nn), 1e-12))
	if weights:
		W = rig.weights_array(ob)
		W[idx] = np.einsum('jk,jkb->jb', bary, W[tri])
		rig.set_weights(ob, W)
	ks = me.shape_keys
	if not ks:
		return
	for kb in ks.key_blocks[1:]:
		K = np.empty(len(me.vertices) * 3, dtype=np.float32)
		kb.data.foreach_get('co', K)
		K = K.reshape(-1, 3).astype(np.float64)
		A, B, C = K[tri[:, 0]], K[tri[:, 1]], K[tri[:, 2]]
		nk = np.cross(B - A, C - A)
		nk /= np.maximum(np.linalg.norm(nk, axis=1), 1e-12)[:, None]
		K[idx] = bary[:, :1] * A + bary[:, 1:2] * B + bary[:, 2:] * C + nk * h[:, None]
		kb.data.foreach_set('co', K.astype(np.float32).ravel())


def badge(F, M, coll, mat, cloth=None):
	c = V(0.075 if F.m else 0.07, -0.13, F.s['chest'][2] + 0.06)
	return text_on(F, M, 'DD', coll, center=(c[0], c[2]), size=0.03, front=True, mat=mat, cloth=cloth)


def buttons(F, M, coll, mat):
	sp = F.s['spine'][2]
	Mb = Model()
	for z in (sp + 0.0, sp - 0.06):
		x = 0.0
		lo_, hi_ = -0.3, 0.0
		for _ in range(30):
			mid = (lo_ + hi_) / 2
			if M.eval(V(x, mid, z)[None, :])[0] > 0:
				lo_ = mid
			else:
				hi_ = mid
		Mb.add(sphere(V(x, lo_ + 0.001, z), 0.0065))
	return hk.make('buttons', Mb, coll, h=0.0012, lo=V(-0.03, -0.2, sp - 0.1), hi=V(0.03, 0.0, sp + 0.03), budget=40, mats=[mat], relax=0, fit=None)


# ------------------------------------------------------------------ bottoms

def bottoms(F, coll, mats, body_ob, only=None):
	body_ob = fitting_body(body_ob)
	s = F.s
	m = F.m
	hipz = s['hips'][2]
	knee = s['knee'][2]
	an = s['ankle']
	out = {}
	bot, trim = mats['bottom'], mats['bottom_trim']
	sfx = '_' + F.sex
	LO = V(-0.3, -0.25, -0.02)
	HI = V(0.3, 0.22, hipz + 0.12)
	waist = hipz + 0.035

	def want(k):
		return only is None or k in only

	# at the waist every bottom hugs the body (7 mm), so any top's hem sits outside it
	tight = lambda P, t: t - (t - 0.006) * smoothstep(hipz - 0.14, hipz - 0.05, P[:, 2])

	# the crotch: where the body's middle line leaves the body going down
	crotch = s['hip'][2]
	while F.body.eval(V(0, s['hip'][1], crotch)[None, :])[0] < 0 and crotch > 0.3:
		crotch -= 0.005

	def legs_model(t, straight=0.0, flare=0.0):
		M = F.ease(lambda P: tight(P, t + 0.004 * smoothstep(waist - 0.02, waist - 0.12, P[:, 2])))
		if straight:
			for x in (-1, 1):
				k_, a_ = s['knee'] * V(x, 1, 1), an * V(x, 1, 1)
				M.add(round_cone(k_ + V(0, 0, 0.05), a_ + V(0, -0.005, 0.03), straight, straight - 0.004 + flare), 0.04)
		# the two legs apart below the crotch (grown by the ease and blended, the man's trouser legs fused
		# into one: a skirt between the knees when he walked)
		# (wide enough that the mesher cannot bridge it: the joggers' looser legs still met in a sheet)
		M.sub(rbox(V(0, 0.0, (crotch - 0.02) / 2), V(0.0035 + 0.004 * (t > 0.012), 0.3, (crotch - 0.02) / 2), 0.002), 0.006)
		return M

	if want('jeans'):
		M = legs_model(0.009, 0.06 if m else 0.055)
		wb = lambda C: C[:, 2] > waist - 0.035
		seam = lambda C: (np.abs(np.abs(C[:, 0]) - s['knee'][0] - (0.07 if m else 0.07)) < 0.006) & (C[:, 2] < hipz - 0.05)
		ob = build('bottom_jeans' + sfx, F, M, coll, LO, HI, keep(below(waist), ankle_mask(F, an[2] + 0.025)), mats=[bot, trim], budget=590,
			regions=[(lambda C: C[:, 2] - (waist - 0.035), 1)])
		boot_loops(ob, F)
		skin(ob, body_ob, F, legs='own')
		tuck_key(ob, F)
		out['jeans'] = ob.name
	if want('trousers'):
		M = legs_model(tune('trousers.t', 0.01, F.sex), 0.064 if m else 0.058)
		M.disp(lambda P, F_: 0.0015 * np.exp(-((np.abs(P[:, 0]) - s['knee'][0]) / 0.006) ** 2) * (P[:, 1] < 0) * (P[:, 2] < hipz - 0.08), V(-1, -1, -1), V(1, 1, 2))
		ob = build('bottom_trousers' + sfx, F, M, coll, LO, HI, keep(below(waist), ankle_mask(F, an[2] + 0.02)), mats=[bot, trim], budget=tune('trousers.budget', 530, F.sex),
			regions=[(lambda C: C[:, 2] - (waist - 0.03), 1)])
		boot_loops(ob, F)
		skin(ob, body_ob, F, legs='own')
		tuck_key(ob, F)
		out['trousers'] = ob.name
	if want('joggers'):
		# tapering to the cuffs (straight 14 cm tubes, the two legs met in the middle like one sheet when he
		# walked, and crushed into shards where they tucked into boots)
		M = legs_model(0.017, 0.062 if m else 0.058, flare=-0.014)
		for x in (-1, 1):
			a_ = an * V(x, 1, 1)
			M.add(round_cone(a_ + V(0, -0.003, 0.06), a_ + V(0, -0.003, 0.035), 0.048, 0.044), 0.012)
		cuffz = an[2] + 0.075
		ob = build('bottom_joggers' + sfx, F, M, coll, LO, HI, keep(below(waist + 0.005), ankle_mask(F, an[2] + 0.03)), mats=[bot, trim], budget=610,
			regions=[(lambda C: C[:, 2] - (waist - 0.035), 1), (lambda C: cuffz - C[:, 2], 1)])
		boot_loops(ob, F)
		skin(ob, body_ob, F, legs='own')
		tuck_key(ob, F)
		out['joggers'] = ob.name
	if want('shorts'):
		M = legs_model(tune('shorts.t', 0.013, F.sex))
		rs = tune('shorts.r', 0.0, F.sex)
		for x in (-1, 1):
			hp = s['hip'] * V(x, 1, 1)
			M.add(round_cone(hp + V(x * 0.012, 0, -0.11), s['knee'] * V(x, 1, 1) + V(x * 0.008, -0.004, 0.14), (0.084 if m else 0.086) + rs, (0.07 if m else 0.072) + rs), 0.03)
		ob = build('bottom_shorts' + sfx, F, M, coll, LO, HI, keep(below(waist), hem_mask(knee + 0.1)), mats=[bot, trim], budget=tune('shorts.budget', 520, F.sex),
			regions=[(lambda C: C[:, 2] - (waist - 0.03), 1)])
		cl = tune('shorts.clear', 0.0, F.sex)
		if cl > 0:
			# the bare thigh under the legs' ends (thigh_low shows below the hem) kept under the cloth
			clear_skin(ob, body_ob, F, ['thigh_low'], gap=cl)
		skin(ob, body_ob, F, legs='own')
		out['shorts'] = ob.name
	if want('skirt') and not m:
		M = F.ease(lambda P: np.full(len(P), tune('skirt.ease', 0.006)))
		M.add(skirt_cone(F, waist - 0.09, 0.128, knee + 0.02, 0.22, 0.82), 0.03)
		ob = build('bottom_skirt' + sfx, F, M, coll, LO, HI, keep(below(waist), hem_mask(knee + 0.03)), mats=[bot, trim], budget=tune('skirt.budget', 520),
			regions=[(lambda C: C[:, 2] - (waist - 0.03), 1)])
		skin(ob, body_ob, F, 'skirt', pull=0.022, cover=True)
		out['skirt'] = ob.name
	if want('iro') and not m:
		M = F.ease(lambda P: np.full(len(P), tune('iro.ease', 0.008)))
		M.add(skirt_cone(F, waist - 0.07, 0.135, an[2] + 0.06, 0.2, 0.8), 0.035)
		# the wrap: an overlapping fold down the front-left and a tuck at the waist
		M.add(custom(lambda P: np.maximum(np.abs(P[:, 0] - 0.06 + 0.04 * (waist - P[:, 2])) - 0.012, np.maximum(-0.09 - P[:, 1] - 0.0, P[:, 2] - waist + 0.0)) , V(-0.1, -0.3, 0), V(0.2, 0.0, waist)), 0.02)
		# (flat: a top is always worn over it, and a rounder knot came through the fitted jackets)
		M.add(ellipsoid(V(0.05, -0.1, waist - 0.04), (0.026, 0.008, 0.018)), 0.01)
		ob = build('bottom_iro' + sfx, F, M, coll, LO, HI, keep(below(waist), hem_mask(an[2] + 0.07)), mats=[bot], budget=tune('iro.budget', 500), h=0.0045)
		# (the whole front of the shins: seated, its long triangles let the shins through)
		densify(ob, an[2] + 0.08, knee + 0.1, lmax=0.05)
		skin(ob, body_ob, F, 'skirt', pull=0.022, cover=True)
		out['iro'] = ob.name
	return out


# ------------------------------------------------------------------ shoes

def shoe_weights(F, reach=0.6):
	"""shoes move with the foot, the collar round the ankle taking up to `reach` of the shin towards its top
	(weighted from the nearest skin, the heel counter took the Achilles' share of the shin and folded into a
	crumpled step behind the heel when the foot pushed off, and the collars stood up in white spikes)"""
	an = F.s['ankle']
	B = rig.BONES

	def fn(Vv, W):
		u = reach * smoothstep(an[2] - 0.005, an[2] + 0.06, Vv[:, 2])
		out = np.zeros_like(W)
		for side, sx in ((1, 'L'), (-1, 'R')):
			m = Vv[:, 0] * side >= 0
			out[m, B.index('Foot_' + sx)] = 1 - u[m]
			out[m, B.index('LowerLeg_' + sx)] = u[m]
		return out
	return fn


def foot_only(Vv, W):
	B = rig.BONES
	out = np.zeros_like(W)
	out[Vv[:, 0] >= 0, B.index('Foot_L')] = 1.0
	out[Vv[:, 0] < 0, B.index('Foot_R')] = 1.0
	return out


def shoes(F, coll, mats, body_ob, only=None):
	s = F.s
	m = F.m
	an = s['ankle']
	sc = s['foot_scale']
	out = {}
	sfx = '_' + F.sex
	LO = V(-0.2, -0.25, -0.03)
	HI = V(0.2, 0.12, 0.4)

	def want(k):
		return only is None or k in only

	def sole(M, th=0.014, ext=0.006):
		for x in (-1, 1):
			ax = an[0] * x
			M.add(rbox(V(ax + x * 0.004, -0.055 * sc, 0.006 - th / 2), V(0.05 * sc, 0.135 * sc, th / 2 + 0.006), 0.012), 0.008)
		return M

	def upper(t, top_z):
		M = F.ease(lambda P: np.full(len(P), t))
		return M

	def foot_keep(top_z, collar=None):
		def f(P):
			z = P[:, 2]
			zt = top_z(P) if callable(top_z) else top_z
			return zt - z
		return f

	def leg_cut(P):
		return 0.2 - np.abs(P[:, 0])

	if want('sneakers'):
		M = sole(upper(0.009, 0.1), 0.02)
		top = lambda P: an[2] + 0.025 - 0.035 * smoothstep(-0.02, -0.12, P[:, 1])
		soleR = lambda C: C[:, 2] < 0.012
		stripe = lambda C: (np.abs(C[:, 2] - 0.045 - 0.25 * (C[:, 1] + 0.05) * 0) < 0.008) & (np.abs(C[:, 1] + 0.04) < 0.05) & (np.abs(np.abs(C[:, 0]) - an[0]) > 0.03)
		stripe_f = lambda C: np.minimum(0.0075 - np.abs(C[:, 2] - 0.045), np.minimum(0.05 - np.abs(C[:, 1] + 0.04), np.abs(np.abs(C[:, 0]) - an[0]) - 0.03))
		ob = build('shoes_sneakers' + sfx, F, M, coll, LO, HI, foot_keep(top), mats=[mats['white'], mats['sole'], mats['black']], budget=360, h=0.003, rim=0.0, uv=False, islands=2,
			regions=[(stripe_f, 2), (lambda C: 0.012 - C[:, 2], 1)])
		rig.transfer_weights(body_ob, ob, shoe_weights(F))
		out['sneakers'] = ob.name
	if want('jordans'):
		M = sole(upper(0.01, 0.16), 0.022)
		top = lambda P: an[2] + 0.075 - 0.02 * smoothstep(-0.0, -0.1, P[:, 1])
		red_f = lambda C: np.maximum(np.maximum(-0.11 * sc - C[:, 1], C[:, 2] - (an[2] + 0.02)), C[:, 1] - 0.04 * sc)
		swoosh = lambda C: np.minimum(np.abs(np.abs(C[:, 0]) - an[0]) - 0.035, 0.011 - np.abs(C[:, 2] - 0.05 - 0.2 * (C[:, 1] + 0.03)))
		ob = build('shoes_jordans' + sfx, F, M, coll, LO, HI, foot_keep(top), mats=[mats['white'], mats['red'], mats['black']], budget=230, h=0.003, rim=0.0, uv=False, islands=2,
			regions=[(red_f, 1), (swoosh, 2), (lambda C: 0.012 - C[:, 2], 0)])
		rig.transfer_weights(body_ob, ob, shoe_weights(F))
		out['jordans'] = ob.name
	if want('loafers'):
		M = sole(upper(0.007, 0.08), 0.012)
		top = lambda P: an[2] - 0.005 - 0.035 * smoothstep(0.0, -0.1, P[:, 1])
		strap = lambda C: np.minimum(0.011 - np.abs(C[:, 1] + 0.075 * sc), C[:, 2] - 0.04)
		ob = build('shoes_loafers' + sfx, F, M, coll, LO, HI, foot_keep(top), mats=[mats['leather'], mats['sole_dark'], mats['black']], budget=320, h=0.003, rim=0.0, uv=False, islands=2,
			regions=[(strap, 2), (lambda C: 0.008 - C[:, 2], 1)])
		rig.transfer_weights(body_ob, ob, shoe_weights(F))
		out['loafers'] = ob.name
	if want('boots'):
		M = sole(boot_model(F), 0.026, 0.01)
		topz = an[2] + BOOT_TOP
		# the field-built boot ends BOOT_CUT below the mouth, where the lathe-turned collar (a darker padded band
		# and the rolled lip) takes over
		ob = build('shoes_boots' + sfx, F, M, coll, LO, HI, foot_keep(topz - BOOT_CUT), mats=[mats['boot'], mats['sole_dark']], budget=290, h=0.0035, rim=0.0, uv=False, islands=2,
			regions=[(lambda C: 0.006 - C[:, 2], 1)])
		# (bare shins go into boots under skirts and shorts: flecks of the ankle came through the front's big facets)
		clear_skin(ob, body_ob, F, ['shin'], gap=0.009)
		ob = mu.join([ob, boot_collar(F, coll, mats['boot'])], 'shoes_boots' + sfx)
		rig.transfer_weights(body_ob, ob, boot_weights(F))
		out['boots'] = ob.name
	if want('slides'):
		M = Model()
		for x in (-1, 1):
			ax = an[0] * x
			M.add(rbox(V(ax + x * 0.003, -0.056 * sc, -0.004), V(0.045 * sc, 0.124 * sc, 0.009), 0.012))
		Ms = F.ease(lambda P: np.full(len(P), 0.006))
		strap = lambda P: np.minimum(np.minimum(P[:, 1] + 0.12 * sc, -0.02 * sc - P[:, 1]), 0.08 - P[:, 2])
		so = hk.make('slides_sole', M, coll, h=0.003, lo=LO, hi=HI, budget=100, mats=[mats['slide']], relax=0, fit=None)
		st = build('slides_strap', F, Ms, coll, LO, HI, keep(strap, lambda P: P[:, 2] - 0.006), mats=[mats['top']], budget=160, h=0.003, rim=0.004, uv=False, islands=2)
		ob = mu.join([so, st], 'shoes_slides' + sfx)
		# rigid on the feet (a sole weighted from the nearest skin bent up at the heel with the ankle and
		# stood out behind a lifted foot as a flat plate)
		rig.transfer_weights(body_ob, ob, lambda Vv, W: foot_only(Vv, W))
		out['slides'] = ob.name
	if want('heels') and not m:
		M = upper(0.006, 0.06)
		for x in (-1, 1):
			ax = an[0] * x
			M.add(rbox(V(ax, -0.06 * sc, -0.004), V(0.044 * sc, 0.115 * sc, 0.006), 0.005), 0.006)
			M.add(round_cone(V(ax, 0.045 * sc, 0.0), V(ax, 0.05 * sc, -0.028), 0.012, 0.005), 0.006)
		# a court shoe: a closed toe box, low sides, a heel cup (it read as bare feet on flat plates)
		top = lambda P: 0.03 + 0.07 * smoothstep(-0.072 * sc, -0.098 * sc, P[:, 1]) + 0.014 * smoothstep(0.01, 0.05, P[:, 1])
		ob = build('shoes_heels' + sfx, F, M, coll, LO - V(0, 0, 0.03), HI, foot_keep(top), mats=[mats['heel'], mats['sole_dark']], budget=320, h=0.0028, rim=0.0, uv=False, islands=2,
			regions=[(lambda C: -0.001 - C[:, 2], 1)])
		rig.transfer_weights(body_ob, ob, shoe_weights(F))
		out['heels'] = ob.name
	return out


# ------------------------------------------------------------------ body jewellery

def jewelry(F, coll, mats, body_ob):
	s = F.s
	nz = s['neck'][2]
	out = {}
	sfx = '_' + F.sex
	# a gold cuban chain hanging onto the chest
	path = []
	for k in range(25):
		a = 2 * PI * k / 24
		sag = 0.5 + 0.5 * np.cos(a)
		r = 0.075 if F.m else 0.066
		# round the back of the neck it sits up on the neck, inside any collar (lower, it lay on a jacket's back
		# below the collar, or showed through it); at the front it hangs onto the chest
		back = (1 - sag) ** 2
		path.append(V(np.sin(a) * r * (1 + 0.15 * sag - 0.12 * back), 0.015 - np.cos(a) * r * (1 + 0.32 * sag - 0.12 * back), nz - 0.035 - 0.07 * sag ** 1.5 + 0.035 * back))
	path = fit_neck(F, path, 0.012)
	Vv, Q = hk.tube(path, [0.0055] * len(path), 4, PI / 4)
	ch = mu.mesh_from_arrays('jewel_chain' + sfx, Vv, Q, coll)
	mu.shade_smooth(ch)
	ch.data.materials.append(mats['gold'])
	rig.transfer_weights(body_ob, ch)
	out['chain'] = ch.name
	# coral beads: two strands of beads
	Mb = Model()
	for j, (r, drop) in enumerate(((0.07, 0.05), (0.082, 0.085))):
		r = r * (1 if F.m else 0.92)
		pts = []
		for k in range(28):
			a = 2 * PI * k / 28
			sag = 0.5 + 0.5 * np.cos(a)
			pts.append(V(np.sin(a) * r * (1 + 0.1 * sag), 0.015 - np.cos(a) * r * (1 + 0.3 * sag), nz - 0.03 - drop * sag ** 1.5))
		pts = fit_neck(F, pts, 0.012)
		for p in pts:
			Mb.add(sphere(p, 0.0075), 0.002)
	bd = hk.make('jewel_beads' + sfx, Mb, coll, h=0.0018, lo=V(-0.15, -0.2, nz - 0.2), hi=V(0.15, 0.15, nz + 0.05), budget=380, mats=[mats['coral']], relax=0, fit=None)
	rig.transfer_weights(body_ob, bd)
	out['beads'] = bd.name
	# the Rolex on the left wrist (+x)
	wr, d = F.wr, F.d
	Mw = Model()
	c = wr - d * 0.02
	R = np.stack([np.cross(d, V(0, 1, 0)), V(0, 1, 0), d], axis=1)
	r_w = 0.03 if F.m else 0.026
	Mw.add(torus(c, r_w, 0.006, R))
	n = np.cross(d, V(0, 1, 0))
	n /= np.linalg.norm(n)
	Mw.add(round_cone(c + n * r_w * 0.95, c + n * (r_w + 0.006), 0.014, 0.013), 0.003)
	wt = hk.make('jewel_rolex' + sfx, Mw, coll, h=0.0011, lo=c - 0.06, hi=c + 0.06, budget=170, mats=[mats['gold']], relax=0, fit=None)
	rig.transfer_weights(body_ob, wt)
	out['rolex'] = wt.name
	out['earrings'] = None
	return out


def fit_neck(F, pts, clear):
	"""points of a closed necklace laid on the body `clear` off it: pushed out along the field's gradient
	(fit_out), except where that went far (from inside the trapezius the gradient sent the sides off to
	the back of the shoulders, and the chain stood out through a jacket's back there): those are put
	between their neighbours and moved out, tilted up the slope to the neck, to the first point clear"""
	P0 = np.array(pts, dtype=np.float64)
	P = fit_out(F, pts, clear)
	far = np.linalg.norm(P - P0, axis=1) > 0.045
	n = len(P)
	closed = np.linalg.norm(P0[0] - P0[-1]) < 1e-6
	for i in np.nonzero(far)[0]:
		j0, j1 = i - 1, i + 1
		while far[j0 % n]:
			j0 -= 1
		while far[j1 % n]:
			j1 += 1
		if not closed and (j0 < 0 or j1 >= n):
			continue
		t = (i - j0) / (j1 - j0)
		p = P[j0 % n] * (1 - t) + P[j1 % n] * t
		h = V(p[0], p[1] - 0.015, 0.0)
		h = h / max(np.linalg.norm(h), 1e-9)
		u = h + V(0, 0, 0.9)
		u /= np.linalg.norm(u)
		lo, hi = 0.0, 0.06
		if F.body.eval(p[None, :])[0] < clear:
			for _ in range(32):
				m = (lo + hi) / 2
				if F.body.eval((p + u * m)[None, :])[0] >= clear:
					hi = m
				else:
					lo = m
			p = p + u * hi
		P[i] = p
	return P


def fit_out(F, pts, clear):
	"""pushes points out of the body (and a top's thickness) along the field gradient"""
	P = np.array(pts)
	for _ in range(8):
		f = F.body.eval(P)
		g = F.body.grad(P)
		g /= np.linalg.norm(g, axis=1)[:, None]
		push = np.maximum(0, clear - f)
		P = P + g * push[:, None]
	return P
