"""
Face parts of the head kit (head-local space, see body.py): eyeballs, lids and lash lines for the
three eye shapes, lashes for the woman's face, three brows, four mouths. Lids, brows and lips are
fitted to the head's distance field so they sit on (and blend into) the face.
"""
import numpy as np
import sdf
from sdf import Model, round_cone, polyline, ellipsoid, sphere, capsule
import body
from body import EYE, EYE_R, MOUTH, V


def grid_quads(nu, nv, wrap_u=False):
	"""quads of an nu x nv vertex grid (index = i*nv + j)"""
	Q = []
	for i in range(nu - 1 + (1 if wrap_u else 0)):
		i2 = (i + 1) % nu
		for j in range(nv - 1):
			Q.append((i * nv + j, i2 * nv + j, i2 * nv + j + 1, i * nv + j + 1))
	return np.array(Q, dtype=np.int64)


def flip(Q):
	return Q[:, ::-1].copy()


# ------------------------------------------------------------------ eyes

def eye_point(c, r, u, v, side):
	"""point on an eye sphere: u = angle outwards from the gaze (-Y), v = angle up"""
	return c + r * np.stack([side * np.sin(u) * np.cos(v), -np.cos(u) * np.cos(v), np.sin(v)], axis=-1)


def _cap_rings(c, r, side, thetas, seg, phase=0.0):
	"""rings of points on a sphere round the gaze axis (-Y): rows at polar angles `thetas` from the gaze"""
	rows = []
	for th in thetas:
		row = []
		for k in range(seg):
			a = 2 * np.pi * (k + phase) / seg
			row.append(c + r * V(np.sin(th) * np.cos(a), -np.cos(th), np.sin(th) * np.sin(a)))
		rows.append(row)
	return rows


def _band_faces(off, nrows, seg):
	"""quads between consecutive rings (seg points each, row-major from off), facing out of the sphere (the
	old eyeballs faced in: drawn front-side only, the game showed the inside of the far side of the eye)"""
	F = []
	for r in range(nrows - 1):
		for k in range(seg):
			k2 = (k + 1) % seg
			a, b = off + r * seg + k, off + r * seg + k2
			F.append((a, a + seg, b + seg, b))
	return F


def _disc(c, d, r, seg, lift):
	"""a disc of `seg` segments on the sphere's surface at direction d (a fan; returns points, faces from 0)"""
	d = d / np.linalg.norm(d)
	t1 = np.cross(d, V(0, 0, 1))
	t1 /= np.linalg.norm(t1)
	t2 = np.cross(t1, d)
	ctr = c + d * (EYE_R + lift)
	pts = [ctr] + [ctr + r * (np.cos(a) * t1 + np.sin(a) * t2) for a in np.linspace(0, 2 * np.pi, seg + 1)[:-1]]
	F = [(0, 1 + (k + 1) % seg, 1 + k) for k in range(seg)]
	return np.array(pts), F


# eyeball: a 16 x 12 sphere (15 degree rings) of which the part in the socket (past 90 degrees) and the part
# under the iris (inside 30 degrees) are left out; the iris a 16-segment ring (12-28 degrees, a darker rim to
# 36), the pupil its own 16-segment disc, the catchlight a small 12-segment disc (unlit in the game). The old
# 12-segment rings read as polygons close up, and the catchlight was a hexagon in the white's material.
EYE_SEG = 16
IRIS_SEG = 16
CATCH_R = 0.0032


def eyeballs():
	"""both eyeballs as one mesh; returns (V, faces, mat index per face): 0 white, 1 iris, 2 pupil, 3 iris rim,
	4 catchlight"""
	Vs, Fs, Ms = [], [], []
	off = 0
	white = np.radians([30, 45, 60, 75, 90])
	iris = np.radians([12, 21, 28])
	rim = np.radians([28, 36])
	for side in (1, -1):
		c = EYE * V(side, 1, 1)
		for thetas, lift, seg, mat in ((white, 0.0, EYE_SEG, 0), (iris, 0.0003, IRIS_SEG, 1), (rim, 0.0003, IRIS_SEG, 3)):
			rows = _cap_rings(c, EYE_R + lift, side, thetas, seg)
			P = np.array(rows).reshape(-1, 3)
			F = _band_faces(off, len(thetas), seg)
			Vs.append(P)
			Fs.extend(F)
			Ms.extend([mat] * len(F))
			off += len(P)
		# the pupil: a disc over the iris's hole
		P, F = _disc(c, V(0, -1, 0), EYE_R * np.sin(np.radians(12.5)), IRIS_SEG, 0.0006)
		Vs.append(P)
		Fs.extend([tuple(i + off for i in f) for f in F])
		Ms.extend([2] * len(F))
		off += len(P)
	# catchlights: a disc in front of each iris, up and to the left of the viewer (KIT_REV 12, style A: 3.2 mm, was 2.2)
	for side in (1, -1):
		c = EYE * V(side, 1, 1)
		u, v = np.radians(13), np.radians(15)
		d = V(np.sin(u) * np.cos(v), -np.cos(u) * np.cos(v), np.sin(v))
		P, F = _disc(c, d, CATCH_R, 12, 0.0012)
		Vs.append(P)
		Fs.extend([tuple(i + off for i in f) for f in F])
		Ms.extend([4] * len(F))
		off += len(P)
	return np.concatenate(Vs), Fs, Ms


EYE_SHAPES = {
	# upper and lower lid edge (angle up, radians) as a function of u (outwards angle)
	'round': (lambda u: 0.50 - 0.30 * u * u, lambda u: -0.55 + 0.28 * u * u),
	'almond': (lambda u: 0.30 - 0.36 * u * u + 0.10 * u, lambda u: -0.36 + 0.22 * u * u + 0.07 * u),
	'sleepy': (lambda u: 0.08 - 0.20 * u * u + 0.03 * u, lambda u: -0.42 + 0.24 * u * u),
}


def _skin_radius(head, c, dirs, r0, r1, steps=28):
	"""for rays from the eye centre c along dirs: the radius where each first enters the head (inf: never)"""
	rs = np.linspace(r0, r1, steps)
	out = np.full(len(dirs), np.inf)
	P = c[None, None, :] + dirs[:, None, :] * rs[None, :, None]
	f = head.eval(P.reshape(-1, 3)).reshape(len(dirs), steps)
	for i in range(len(dirs)):
		k = np.nonzero(f[i] < 0)[0]
		if not len(k):
			continue
		k = k[0]
		if k == 0:
			out[i] = r0
			continue
		lo_, hi_ = rs[k - 1], rs[k]
		for _ in range(10):
			mid = (lo_ + hi_) / 2
			if head.eval((c + dirs[i] * mid)[None, :])[0] < 0:
				hi_ = mid
			else:
				lo_ = mid
		out[i] = (lo_ + hi_) / 2
	return out


LID_SEG = 12  # segments along each lid line (the old 8 read as a polygon close up)
LASH_W = 0.0042  # the lash line's width over the outer two thirds of the lid (head-local; style A, KIT_REV 12: was 2.5 mm)


def lids(shape, fem=False):
	"""upper and lower lid shells over both eyeballs plus a dark lash line on the upper lid edge (the shells
	run on under the face's skin; lid_normals shades them into it). returns (V, faces, mats): 0 skin, 1 lash"""
	up, lo = EYE_SHAPES[shape]
	nu = LID_SEG + 1
	us = np.linspace(-1.5, 1.5, nu)
	Vs, Fs, Ms = [], [], []
	off = 0
	r_lid = EYE_R + 0.0011
	r_lash = EYE_R + 0.0017
	r_out = EYE_R + 0.0085
	# (three rows across a lid: the outer ones run under the skin, lid_normals shades them into it)
	nv = 3
	for side in (1, -1):
		c = EYE * V(side, 1, 1)
		for which in ('up', 'lo'):
			rows = []
			for u in us:
				e = up(u) if which == 'up' else lo(u)
				far = 1.45 if which == 'up' else -1.45
				row = []
				for j in range(nv):
					s_ = j / (nv - 1)
					v = e + (far - e) * s_
					r = r_lid + (r_out - r_lid) * s_ ** 1.4
					row.append(eye_point(c, r, u, v, side))
				rows.append(row if which == 'up' else row[::-1])
			P = np.array(rows).reshape(-1, 3)
			Q = grid_quads(nu, nv)
			if side < 0:
				Q = flip(Q)
			Vs.append(P)
			Fs.extend([tuple(int(i) + off for i in q) for q in Q])
			Ms.extend([0] * len(Q))
			off += len(P)
		# lash line: a band just above the upper lid edge, 2.5 mm wide (narrower at the inner corner)
		ul = np.linspace(-0.95, 1.1, 16)
		rows = []
		for u in ul:
			t = (u + 0.95) / 2.05
			w = LASH_W / r_lash * (0.6 + 0.4 * min(1.0, t / 0.35)) * (1.2 if fem else 1.0)
			rows.append([eye_point(c, r_lash, u, up(u) - 0.02, side), eye_point(c, r_lash + 0.0006 * (2 if fem else 1), u, up(u) + w, side)])
		P = np.array(rows).reshape(-1, 3)
		Q = grid_quads(len(ul), 2)
		if side < 0:
			Q = flip(Q)
		Vs.append(P)
		Fs.extend([tuple(int(i) + off for i in q) for q in Q])
		Ms.extend([1] * len(Q))
		off += len(P)
		if fem:
			# three lash flicks at the outer corner
			for k, u in enumerate((0.75, 0.92, 1.06)):
				b0 = eye_point(c, r_lash + 0.0004, u - 0.05, up(u) + 0.02, side)
				b1 = eye_point(c, r_lash + 0.0004, u + 0.05, up(u) + 0.02, side)
				tipdir = eye_point(c, 1.0, u + 0.25, up(u) + 0.55, side) - c
				tip = c + tipdir / np.linalg.norm(tipdir) * (EYE_R + 0.0055 + 0.0006 * k)
				Vs.append(np.array([b0, b1, tip]))
				Fs.append((off, off + 1, off + 2) if side > 0 else (off, off + 2, off + 1))
				Ms.append(1)
				off += 3
	return np.concatenate(Vs), Fs, Ms


def lid_normals(head, Vv, mats_of_vert, face=None):
	"""lid normals: the eyeball's (radial) on the lid line, turning into the face's own (the head field's
	gradient) where the lid runs into the skin, so the lid shades into the face round it (with their own
	sphere normals the lids drew a grey ring round each eye, creased where they met the skin); the lash keeps
	the radial. face: the head without its eye sockets (body.head_model(sockets=False)), whose normals the skin
	round the eyes is shaded with too (people.smooth_normals): the lids then shade as the skin they run under"""
	N = np.zeros_like(Vv)
	r_lid = EYE_R + 0.0011
	for side in (1, -1):
		c = EYE * V(side, 1, 1)
		m = (Vv[:, 0] > 0) if side > 0 else (Vv[:, 0] <= 0)
		D = Vv[m] - c
		R = np.linalg.norm(D, axis=1)
		rad = D / np.maximum(R, 1e-9)[:, None]
		rs = _skin_radius(head, c, rad, EYE_R + 0.0006, EYE_R + 0.016)
		rs = np.where(np.isfinite(rs), rs, EYE_R + 0.0085)
		g = (face if face is not None else head).grad(Vv[m])
		g /= np.maximum(np.linalg.norm(g, axis=1), 1e-9)[:, None]
		w = np.clip((R - r_lid) / np.maximum(rs - r_lid, 0.0015), 0.0, 1.0) ** 0.8 * (mats_of_vert[m] == 0)
		n = rad * (1 - w)[:, None] + g * w[:, None]
		N[m] = n / np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
	return N


# ------------------------------------------------------------------ fitting helpers

def onto(head, P, start_dy=-0.03, lift=0.0, iters=6, y_out=-0.17, y_in=0.0):
	"""puts face points (x, z given; y ignored) on the head surface by searching along +y from the
	front (bisection), then lifts them along the surface normal"""
	P = np.array(P, dtype=np.float64)
	a = np.full(len(P), y_out)
	b = np.full(len(P), y_in)
	for _ in range(28):
		m = (a + b) / 2
		f = head.eval(np.stack([P[:, 0], m, P[:, 2]], axis=1))
		out = f > 0
		a = np.where(out, m, a)
		b = np.where(out, b, m)
	Q = np.stack([P[:, 0], (a + b) / 2, P[:, 2]], axis=1)
	if lift:
		g = head.grad(Q)
		g /= np.linalg.norm(g, axis=1)[:, None]
		Q = Q + g * lift
	return Q


def strip(head, center, width, n, lift, thick, tilt=None):
	"""a thin raised strip on the face: center(t)->(x,z), width(t) for t in 0..1. Returns (V, quads)
	of a closed slab (top, bottom, sides) sitting `lift` above the surface, `thick` deep."""
	ts = np.linspace(0, 1, n)
	C = np.array([center(t) for t in ts])
	dC = np.gradient(C, axis=0)
	N2 = np.stack([-dC[:, 1], dC[:, 0]], axis=1)
	N2 /= np.linalg.norm(N2, axis=1)[:, None]
	W = np.array([width(t) for t in ts])
	rows = 3
	pts2 = []
	for i in range(n):
		for j in range(rows):
			a = (j / (rows - 1) - 0.5) * W[i]
			pts2.append(C[i] + N2[i] * a)
	pts2 = np.array(pts2)
	P = np.stack([pts2[:, 0], np.full(len(pts2), -0.14), pts2[:, 1]], axis=1)
	S = onto(head, P)
	g = head.grad(S)
	g /= np.linalg.norm(g, axis=1)[:, None]
	# crown the top: the middle row stands a little prouder
	prof = np.tile(np.array([0.55, 1.0, 0.55]), n)
	top = S + g * (lift + thick * prof)[:, None]
	bot = S + g * (lift * 0.3)
	Vv = np.concatenate([top, bot])
	m = n * rows
	Q = []
	for i in range(n - 1):
		for j in range(rows - 1):
			a, b, c, d = i * rows + j, (i + 1) * rows + j, (i + 1) * rows + j + 1, i * rows + j + 1
			Q.append((a, b, c, d))
			Q.append((m + d, m + c, m + b, m + a))
	# sides
	for i in range(n - 1):
		for j in (0, rows - 1):
			a, b = i * rows + j, (i + 1) * rows + j
			q = (a, m + a, m + b, b) if j == 0 else (b, m + b, m + a, a)
			Q.append(q)
	for i, jj in ((0, None), (n - 1, None)):
		for j in range(rows - 1):
			a, b = i * rows + j, i * rows + j + 1
			q = (b, m + b, m + a, a) if i == 0 else (a, m + a, m + b, b)
			Q.append(q)
	return Vv, np.array(Q)


# ------------------------------------------------------------------ brows

BROWS = {
	# centre line z(t) over x from inner (t=0) to outer (t=1); width(t)
	'soft': (lambda t: 0.0345 + 0.006 * np.sin(np.pi * t * 0.85) - 0.003 * t, lambda t: (0.0052 - 0.0022 * t) * 1.7),
	'bold': (lambda t: 0.0325 + 0.0035 * np.sin(np.pi * t * 0.9) - 0.002 * t, lambda t: (0.0085 - 0.003 * t) * 1.6),
	'arched': (lambda t: 0.034 + 0.011 * np.sin(np.pi * min(1, t * 1.25) * 0.5) * (1 - 0.6 * max(0, t - 0.8) / 0.2) - 0.004 * t, lambda t: (0.0045 - 0.002 * t) * 1.75),
}
# (style A, KIT_REV 12: the brows' widths x1.6-1.75 of KIT_REV 11's)


def brows(head, kind):
	zc, wd = BROWS[kind]
	Vs, Qs = [], []
	off = 0
	for side in (1, -1):
		x0, x1 = 0.017, 0.067
		center = lambda t: (side * (x0 + (x1 - x0) * t), zc(t))
		Vv, Q = strip(head, center, wd, 8, 0.0008, 0.0019)
		if side < 0:
			Q = flip(Q)
		Vs.append(Vv)
		Qs.append(Q + off)
		off += len(Vv)
	return np.concatenate(Vs), np.concatenate(Qs)


# ------------------------------------------------------------------ mouths

# style A (KIT_REV 12): fuller lips (radii x LIP_K, the mouth x LIP_W wider) with a clearer cupid's bow
LIP_K = 1.32
LIP_W = 1.06


def mouth_model(head, kind):
	"""lips as a distance field in front of the muzzle; returns (Model, extra) where extra describes
	the open-mouth patches for the grin"""
	k = LIP_K
	w = {'smile': 0.0255, 'grin': 0.029, 'smirk': 0.0245, 'neutral': 0.0235}[kind] * LIP_W
	curve = {'smile': 0.0050, 'grin': 0.009, 'smirk': 0.0, 'neutral': 0.0005}[kind]
	open_ = kind == 'grin'

	def line(x):
		t = x / w
		z = MOUTH[2] + curve * t * t
		if kind == 'smirk':
			z += 0.0055 * max(0.0, t) ** 2 - 0.0008 * max(0.0, -t)
		return z

	xs = np.linspace(-w, w, 15)
	# surface depth along the mouth line
	base = onto(head, np.stack([xs, np.full(len(xs), MOUTH[1]), [line(x) for x in xs]], axis=1), start_dy=-0.01)
	M = Model()
	up_pts, lo_pts, up_r, lo_r = [], [], [], []
	gap = 0.0042 if open_ else 0.0
	for x, b in zip(xs, base):
		t = abs(x) / w
		taper = np.sqrt(max(0.0, 1 - t ** 2.4))
		bow = 0.0011 * np.exp(-((abs(x) - 0.0068) / 0.0042) ** 2) - 0.0007 * np.exp(-(x / 0.0032) ** 2)
		zu = line(x) + 0.0029 * k ** 0.5 + gap * taper * 0.8 + bow
		zl = line(x) - 0.0044 * k ** 0.5 - gap * taper * 1.3
		depth = 0.0030  # how far the lip core sits behind the skin
		up_pts.append(V(x, b[1] + depth, zu))
		lo_pts.append(V(x, b[1] + depth * 1.1 - 0.0005 * taper, zl))
		up_r.append((0.0010 + 0.0031 * taper) * k)
		lo_r.append((0.0011 + 0.0042 * taper) * k)
	sq = (V(0, 1, 0), 0.62)
	M.add(polyline(up_pts, up_r, 0.002, sq))
	M.add(polyline(lo_pts, lo_r, 0.002, sq))
	return M, (xs, base, line, gap, w)


def mouth_parts(head, kind, h=0.0009):
	"""lip mesh (outside the head only), plus for the grin the dark mouth and the teeth.
	returns list of (V, F, mat) with mat 0 lip, 1 teeth, 2 mouth"""
	M, (xs, base, line, gap, w) = mouth_model(head, kind)
	lo, hi = M.bounds()
	Vv, Q = sdf.mesh_model(M, h, lo - 0.004, hi + 0.004, project=0)
	out = [(Vv, Q, 0)]
	if gap == 0:
		# closed: a dark line along the mouth, under the lips
		n = 13
		rows = []
		for x in np.linspace(-w * 1.02, w * 1.02, n):
			rows.append([(x, line(x) - 0.0008), (x, line(x) + 0.0008)])
		R = np.array(rows).reshape(-1, 2)
		P = np.stack([R[:, 0], np.full(len(R), MOUTH[1]), R[:, 1]], axis=1)
		S = onto(head, P, start_dy=-0.01, lift=0.0012)
		out.append((S, grid_quads(n, 2), 2))
	if gap > 0:
		# the open mouth: a dark lens and a band of upper teeth, laid on the muzzle between the lips
		n = 13
		rows = []
		for x in np.linspace(-w * 0.86, w * 0.86, n):
			t = abs(x) / w
			taper = np.sqrt(max(0.0, 1 - t ** 2.2))
			zc = line(x)
			top = zc + 0.0024 + gap * taper * 0.8 - 0.0006
			bot = zc - 0.0034 - gap * taper * 1.3 + 0.0006
			rows.append([(x, z) for z in np.linspace(bot, top, 4)])
		R = np.array(rows).reshape(-1, 2)
		P = np.stack([R[:, 0], np.full(len(R), MOUTH[1]), R[:, 1]], axis=1)
		S = onto(head, P, start_dy=-0.01, lift=0.0009)
		Qd = grid_quads(n, 4)
		out.append((S, Qd, 2))
		trows = []
		for x in np.linspace(-w * 0.62, w * 0.62, 9):
			t = abs(x) / w
			taper = np.sqrt(max(0.0, 1 - t ** 2.2))
			top = line(x) + 0.0024 + gap * taper * 0.8 - 0.0004
			trows.append([(x, top - 0.0042 * taper - 0.0008), (x, top)])
		R = np.array(trows).reshape(-1, 2)
		P = np.stack([R[:, 0], np.full(len(R), MOUTH[1]), R[:, 1]], axis=1)
		S = onto(head, P, start_dy=-0.01, lift=0.0016)
		out.append((S, grid_quads(9, 2), 1))
	return out
