"""
The hijab and the khimar (KIT_REV 10, .qa/hm/H): head coverings as Nigerian Muslim women commonly wear them, fitted to
each body and skinned to it like the clothes (not rigid head parts: they cover the neck and fall over the shoulders,
so they move with the head, the neck and the chest).

  hijab   wrapped: covers all the hair, the ears and the neck, frames the face (the folded edge across the forehead,
          down the temples in front of the ears and under the chin) and falls over the shoulders and the upper chest
  khimar  the same head and face, cut long like a cape: over the shoulders and the upper arms, to the waist in front
          and at the back

Built as the garments are (garments.build: a distance field meshed, cut with exact edges, decimated, relaxed, a folded
hem): the head part is the scalp (skull, face mass, cheeks, chin and brow) with covers over the ears and a soft bun at
the back (the hair gathered under it), grown thin at the face opening and full over the crown; the neck part a web
from under the jaw down onto the shoulders (the cloth goes straight from the chin to the chest, never into the
throat); the drape the body grown by an ease and cut along a rounded hem. Everything under it is hidden by the game
(character.ts: no hair, beard, earrings or neck chain under a hijab), so no hairstyle can come through.

Shape keys (character.ts sets them):
  face_oval, face_square   the face shapes (body.face_field), as on the body
  top_<top>                 the cloth lifted clear of that top (collars, hoods, shoulder pads, the puffer's collar:
                            only where the top reaches under it), on while that top is worn
  top_<top>~sit             seated (the seated clips), clear of that top's own seated shape (seat_keys)
  glasses                   the sides lifted over the glasses' arms (they go under it, at the temples)
  bow, sujud, ...           pose correctives turned on by the clips that need them (manifest poseKeys, pose_curves):
                            bow follows the head bowing towards the chest (the chin into the cloth under it), sujud
                            keeps the forehead's band on the floor
"""
import time
import numpy as np
import bpy
import sdf
from sdf import Model, sphere, ellipsoid, round_cone, capsule, custom
import body
from body import V, smoothstep
import meshutil as mu
import rig
import headkit as hk
import garments as G

PI = np.pi
KINDS = ('hijab', 'khimar')
# (KIT_REV 12, style.py) the shipped head: FRAME(sex) -> (origin, scale) of the head kit's frame on that body (the
# anchor's; None: the build frame). With it set the covering is built round the shipped head itself (the cap, the face
# opening, the web under the chin, the drape's head: everything head-local is worn in that frame), SHIP(ob) then
# gives it the face's own warp (style A's jaw, the eyes' fall-off at the temples) and the body it is kept clear of is
# the shipped one (build.py's garments stage)
FRAME = None
SHIP = None
# (KIT_REV 12) the body the coverings take their weights from (the 10 Oct body, people.legacy_body) is in the build
# frame: SRC_MAP(points) puts it on the shipped body first (style.body_map), or the cloth round the smaller head and
# under the chin that moved with it took the throat's weights for the chin's (its lip lagged the bowed head in julus)
SRC_MAP = None


def head_frame(F):
	if FRAME is not None:
		return FRAME(F.sex)
	return V(0, 0, F.s['head_z']), body.HEAD_SCALE


def framed(F):
	"""F for the frame the covering is built in: with FRAME set, a copy whose body field wears the head there (the drape
	is the body grown by its ease, the head included)"""
	if FRAME is None:
		return F
	import copy
	F2 = copy.copy(F)
	F2.body = body.body_model(F.sex, legacy_head=True, head_at=FRAME(F.sex))
	return F2

# the face opening, head-local: its half-width by height, from under the chin up to the band across the forehead
# (the eyes are at z 0.002, the brows at 0.034, the hairline at 0.073, the chin's lowest point at -0.134)
OPEN_Z = np.array([-0.146, -0.138, -0.125, -0.105, -0.08, -0.05, -0.02, 0.01, 0.035, 0.05, 0.059, 0.064])
OPEN_W = np.array([0.0, 0.026, 0.042, 0.054, 0.062, 0.068, 0.071, 0.072, 0.068, 0.058, 0.04, 0.0])
# cloth thickness over the head (head-local): at the face opening's edge, and over the crown and the back (the hair
# under it); it grows over OPEN_RAMP from the edge
T_EDGE = 0.0024
T_CAP = 0.011
T_SIDE = 0.006
OPEN_RAMP = 0.045
# the drape's ease off the body (world metres) and its folded hem
E_DRAPE = 0.02
E_FRONT = 0.008
# how far the khimar's A-line comes back in at the waist (garments.hang cling)
KHIMAR_CLING = 0.35
RIM = 0.0035
# how far the drape reaches from the base of the neck (world metres), front / side / back, per kind and body
REACH = {
	'hijab': {'f': (0.128, 0.076, 0.15), 'm': (0.112, 0.086, 0.15)},
	'khimar': {'f': (0.14, 0.086, 0.17), 'm': (0.125, 0.096, 0.17)},
}
BUDGET = {'hijab': 1100, 'khimar': 1500}
# the cloth's clearance over each top (world metres) and over the skin it covers
TOP_GAP = 0.006
SKIN_GAP = 0.0025
UV_SCALE = G.UV_M * 0.6


def local(F, P):
	"""world -> head-local"""
	ho, hs = head_frame(F)
	return (np.asarray(P) - ho) / hs


# (KIT_REV 12) the opening's lower part (under the chin, up the jaw) raised by this much, head-local (0: KIT_REV 10-11's;
# build.py sets it with FRAME)
OPEN_LIFT = 0.0


def open_local(L, lift=None):
	"""positive outside the face opening (head-local), about a distance near its edge"""
	x, y, z = L[:, 0], L[:, 1], L[:, 2]
	lift = OPEN_LIFT if lift is None else lift
	Z = OPEN_Z + lift * smoothstep(-0.07, -0.146, OPEN_Z) if lift else OPEN_Z
	w = np.interp(z, Z, OPEN_W)
	a = np.abs(x) - w
	b = np.maximum(Z[0] - z, z - Z[-1])
	c = (y + 0.005) * 2.0
	m = np.maximum(np.maximum(a, b * 0.7), c)
	# (a soft maximum: the corner where the sides meet the forehead band is rounded)
	return m


def open_world(F):
	S = head_frame(F)[1]
	return lambda P: open_local(local(F, P)) * S


def cap_local(fem, bun=0.0):
	"""the head the cloth is fitted over (head-local): the scalp (skull, face mass, cheeks, chin, brow) and the hair
	pressed flat under it (a little fuller than the skull over the crown and the sides: a bare skull grown by the cloth
	came out as a tall pointed hood), covers over the ears (the cloth goes straight from the temple past the ear), and
	with bun > 0 the hair gathered in a bun high at the back"""
	M = body.head_model(fem=fem, parts='scalp')
	M.add(ellipsoid(V(0, 0.012, 0.03), (0.098, 0.108, 0.108)), 0.03)
	for sx in (-1, 1):
		M.add(ellipsoid(V(sx * 0.087, 0.022, -0.016), (0.021, 0.032, 0.042)), 0.02)
	if bun > 0:
		M.add(ellipsoid(V(0, 0.1 + 0.006 * bun, 0.062), (0.048 * bun + 0.01, 0.034 * bun + 0.008, 0.044 * bun + 0.01)), 0.035)
	return M


def head_world(F):
	"""the shipped head (ears, nose and all) in world space"""
	return body.head_model(fem=not F.m).transformed(*head_frame(F))


def reach_mask(F, kind):
	"""positive where the drape reaches: within REACH of the base of the neck, measured over the shoulders (out from
	the neck) and down the chest and the back (below the neck); the hem round and level across the front and the back
	(the reach held over the middle 40 degrees each way), rising over the shoulders"""
	s = F.s
	fr, sd, bk = REACH[kind][F.sex]
	nz = s['neck'][2] - 0.01
	r0 = 0.055 if F.m else 0.05

	def f(P):
		x, y, z = P[:, 0], P[:, 1] - 0.015, P[:, 2]
		rho = np.sqrt(x * x + y * y)
		phi = np.arctan2(np.abs(x), -y)  # 0 at the front, pi at the back
		# (the back's corners drawn in over the shoulder blades: raised arms bring a sleeve's back up there)
		L = np.where(phi < PI / 2, fr + (sd - fr) * smoothstep(0.6, PI / 2, phi), sd + (bk - sd) * smoothstep(PI / 2 + 0.7, PI - 0.15, phi))
		d = np.sqrt(np.maximum(rho - r0, 0) ** 2 + np.maximum(nz - z, 0) ** 2)
		# (the drape's reach only: above the base of the neck the head part is never cut. Measured on the head too, a
		# short side reach cut a hole over each ear, where the head is wider than the drape reaches)
		return np.maximum(L - d, (z - (nz + 0.02)) * 2.0)
	return f


# the khimar's two long panels (world metres, per body): half-width at the bust and at the hem, and the hem's drop
# below the base of the neck at the middle (front, back); the bottom corners rounded over CORNER
KHIMAR_PANEL = {'f': (0.12, 0.13, 0.0, 0.33), 'm': (0.135, 0.145, 0.0, 0.35)}
CORNER = 0.07


def panel_mask(F):
	"""positive on the khimar's front and back panels: from the shoulders down to a hem round at its corners, as wide as
	the chest (the arms are free beside them)"""
	s = F.s
	w0, w1, fr, bk = KHIMAR_PANEL[F.sex]
	nz = s['neck'][2] - 0.01

	def f(P):
		x, y, z = P[:, 0], P[:, 1], P[:, 2]
		front = y < 0.015
		drop = np.where(front, fr, bk)
		if fr <= 0:
			# (the back panel only: the front is the hijab's)
			drop = np.where(front, -1.0, bk)
		zh = nz - drop
		t = np.clip((s["chest"][2] - z) / np.maximum(s["chest"][2] - zh, 1e-6), 0, 1)
		w = w0 + (w1 - w0) * t
		ax = np.abs(x)
		# the hem: level across the middle, rounding up into the sides over CORNER
		cx = np.maximum(ax - (w - CORNER), 0)
		zc = zh + CORNER - np.sqrt(np.maximum(CORNER ** 2 - cx ** 2, 0))
		return np.minimum(w - ax, z - np.where(cx > 0, zc, zh))
	return f


def chin_point(F):
	"""where the cloth is pinned under the chin (world): the folds fan out from it"""
	ho, hs = head_frame(F)
	return V(0, -0.05, -0.15) * hs + ho


def folds_head(F):
	"""soft folds on the head part fanning out from under the chin up the sides of the head towards the crown's back
	(where a wrapped scarf is pulled from), fading out at the face's edge and over the crown (world displacement, m)"""
	c = chin_point(F)
	opw = open_world(F)

	def f(P):
		q = P - c
		ang = np.arctan2(q[:, 1] + 0.6 * q[:, 2], np.abs(q[:, 0]) + 0.02)
		w = smoothstep(0.008, 0.03, opw(P)) * smoothstep(0.24, 0.12, np.linalg.norm(q, axis=1)) * smoothstep(-0.02, 0.06, np.abs(q[:, 0]))
		return 0.0016 * np.sin(ang * 9.0) * w
	return f


def folds_drape(F):
	"""the drape's folds: straight down from under the chin over the chest, and from the shoulders' tops down the back"""
	s = F.s
	nz = s['neck'][2]

	def f(P):
		x, y = P[:, 0], P[:, 1] - 0.015
		ang = np.arctan2(x, -y)
		w = smoothstep(nz + 0.02, nz - 0.06, P[:, 2])
		return 0.0026 * np.sin(ang * 7.0 + 0.4 * np.sin(ang * 3)) * w
	return f


def model(F, kind, bun=0.0):
	"""the cloth's field (world) for one kind"""
	s = F.s
	ho, S = head_frame(F)
	# (k: the head's scale against the build frame's, 1 but for the adult head: the web's top goes with the chin)
	k = S / body.HEAD_SCALE
	fem = not F.m
	opw = open_world(F)
	# the head part: near the face opening the cloth lies on the face (the scalp's own surface, T_EDGE off it), further
	# from it on the hair pressed under it (T_CAP off the fuller cap_local), blended across OPEN_RAMP (the cap's fuller
	# sides stood a centimetre off the cheeks at the opening's edge, a dark gap from three-quarters)
	face = body.head_model(fem=fem, parts='scalp').transformed(ho, S)
	hair = cap_local(fem, bun).transformed(ho, S)
	fh = folds_head(F)

	def capf(P):
		u = smoothstep(0.0, OPEN_RAMP * S, opw(P))
		# (thinner over the sides below the crown: in sujud the palms lie on the floor 1.5 cm from the cheeks)
		L = local(F, P)
		t = T_CAP - (T_CAP - T_SIDE) * smoothstep(0.055, 0.085, np.abs(L[:, 0])) * smoothstep(0.04, -0.03, L[:, 2])
		return (1 - u) * (face.eval(P) - S * T_EDGE) + u * (hair.eval(P) - S * t) - fh(P)
	cap = Model().add(custom(capf, ho + V(-0.16, -0.17, -0.2), ho + V(0.16, 0.19, 0.2), 'cap'))
	# the web under the jaw: straight from the chin and the jaw's angles down onto the base of the neck
	chin = V(0, -0.058, -0.128) * S + ho
	web = Model()
	top = ho + k * V(0, -0.022, -0.128 * body.HEAD_SCALE + 0.004)
	web.add(round_cone(top, V(0, 0.004, s['neck'][2] - 0.035), (0.056 if fem else 0.062) * k, 0.07 if fem else 0.078, squash=(V(1, 0, 0), 1.08)))
	M = cap.copy()
	M.add(web.as_prim(), 0.025)
	# the drape: the body grown by the ease, with its folds
	fd = folds_drape(F)
	# (looser over the front below the collar: a tie, a placket and the collars' points fit under it; tops' keys then
	# stay at the neck, and the hands' correctives, worked out on this, hold over every top)
	nz_ = s['neck'][2]
	front = lambda P: E_FRONT * smoothstep(0.0, -0.06, P[:, 1]) * smoothstep(nz_ + 0.01, nz_ - 0.05, P[:, 2]) * smoothstep(0.13, 0.07, np.abs(P[:, 0]))
	drape = framed(F).ease(lambda P: E_DRAPE + front(P) + fd(P))
	if kind == 'khimar':
		# the khimar's front and back fall from the bust and the shoulder blades in a soft A-line to the waist (on the
		# body they followed in under the bust and round the belly), the arms left out (garments.hang)
		drape = G.hang(F, drape, z_from=s['chest'][2] + 0.02, ramp=0.08, aline=s['neck'][2] - 0.01 - KHIMAR_PANEL[F.sex][3] - 0.04, cling=KHIMAR_CLING)
	M.add(drape.as_prim(), 0.03)
	return M


def uv_wrap(ob, F, scale=UV_SCALE):
	"""metres round the vertical axis through the neck (the seam at the back) by height, with the cloth spreading over
	the shoulders measured outwards (a print runs on round the head, down the neck and over the shoulders)"""
	vi, ls, lt = mu.loop_arrays(ob)
	P = mu.verts_of(ob)[vi]
	x, y = P[:, 0], P[:, 1] - 0.015
	ang = np.arctan2(x, -y)
	rho = np.sqrt(x * x + y * y)
	U = ang * 0.12
	W = P[:, 2] - 0.6 * np.maximum(0.0, rho - 0.11)
	for f in range(len(lt)):
		a, n = ls[f], lt[f]
		u = ang[a:a + n]
		if u.max() - u.min() > PI:
			U[a:a + n] = np.where(u < 0, u + 2 * PI, u) * 0.12
	mu.set_uv(ob, np.stack([U, W], axis=1) / scale)


def smooth_weights(ob, W, iters=4, lam=0.5):
	E = mu.edges_of(ob)
	n = len(W)
	deg = np.maximum(np.bincount(E.ravel(), minlength=n), 1)[:, None]
	for _ in range(iters):
		acc = np.zeros_like(W)
		np.add.at(acc, E[:, 0], W[E[:, 1]])
		np.add.at(acc, E[:, 1], W[E[:, 0]])
		W = (1 - lam) * W + lam * acc / deg
	return W / np.maximum(W.sum(1, keepdims=True), 1e-9)


def closest_weights(src, Vv, W_src=None, Vs=None):
	"""each point's weights interpolated on the source mesh's nearest point (the corners of the triangle it lies in,
	by barycentric weights), and how far that point is (Vs: the source's points if not where they are)"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	from mathutils.geometry import barycentric_transform
	Vs = mu.verts_of(src) if Vs is None else Vs
	Ws = rig.weights_array(src) if W_src is None else W_src
	Ts = tris_of(src)
	bvh = BVHTree.FromPolygons(Vs.tolist(), Ts.tolist(), all_triangles=True)
	W = np.zeros((len(Vv), Ws.shape[1]))
	dist = np.zeros(len(Vv))
	for i, p_ in enumerate(Vv):
		loc, n, fi, d = bvh.find_nearest(Vector(p_))
		a_, b_, c_ = (Vector(Vs[j]) for j in Ts[fi])
		u = barycentric_transform(loc, a_, b_, c_, Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
		bc = np.clip(np.array(u[:]), 0, 1)
		bc = bc / max(bc.sum(), 1e-9)
		W[i] = bc @ Ws[Ts[fi]]
		dist[i] = d
	return W, dist


def wrap_weights(ob, body_ob, F, ref=None):
	"""the head part takes the weights of the body's nearest point (the scalp's: the face's edge moves with the face);
	below the neck the cloth takes the weights of the nearest point of the tee under it (ref: every top's shoulders
	are skinned the same way, by transfer from the body; a layer skinned as the one under it moves with it and keeps
	its distance. From the body 2 cm further in, the drape stayed behind when the shoulders rose with the arms and the
	tee came up through it), blended across the neck"""
	s = F.s
	rig.transfer_weights(body_ob, ob, lambda Vv, W: W)
	Vv = mu.verts_of(ob)
	src = bpy.data.objects.get(body_ob.get('weights_src', '')) or body_ob
	Vs = SRC_MAP(mu.verts_of(src)) if SRC_MAP is not None and src is not body_ob else None
	W, _ = closest_weights(src, Vv, Vs=Vs)
	W = rig.fold_fingers(W)
	if ref is not None:
		Wt, dist = closest_weights(ref, Vv)
		nz = s['neck'][2]
		b = smoothstep(nz + 0.01, nz - 0.04, Vv[:, 2]) * smoothstep(0.07, 0.04, dist)
		W = W * (1 - b[:, None]) + Wt * b[:, None]
	rig.set_weights(ob, W)


def build_one(F, kind, coll, mats, body_ob):
	t0 = time.time()
	s = F.s
	ho, hs = head_frame(F)
	M = model(F, kind)
	opw = open_world(F)
	rm = reach_mask(F, kind)
	reach = REACH[kind][F.sex]
	lo = V(-0.27, -0.21, s['neck'][2] - (max(KHIMAR_PANEL[F.sex][2:]) if kind == 'khimar' else max(reach)) - 0.06)
	hi = V(0.27, 0.22, ho[2] + 0.19 * hs)
	if kind == 'khimar':
		pm = panel_mask(F)
		rm0 = rm
		rm = lambda P: np.maximum(rm0(P), pm(P))
	mask = G.keep(opw, rm)
	name = f'wrap_{kind}_{F.sex}'
	ob = G.build(name, framed(F), M, coll, lo, hi, mask, h=0.0036, budget=BUDGET[kind], rim=RIM, mats=[mats['hijab']], uv=False, relax=3, ao=True)
	# never inside the head (the ears, the nose bridge's sides) or the body
	mu.push_out(ob, head_world(F), clear=SKIN_GAP, iters=6)
	mu.push_out(ob, body.body_model(F.sex, head=False), clear=E_DRAPE * 0.6, iters=4)
	uv_wrap(ob, F)
	ob.data.validate()
	hk.log('wrap', name, mu.tri_count(ob), 'tris', round(time.time() - t0, 1), 's')
	return ob


# tops worn over the covering (a winter coat's high padded collar closes round it; over the collar the cloth stood
# out round the neck like a funnel): the covering is kept inside them
UNDER_TOPS = ('puffer',)
# the body regions the covering lies over (kept clear of them in every clip: solve_rest); the hands and arms come and
# go (pose correctives: pose_keys)
ATTACHED = ('head', 'torso_up', 'torso_low', 'pelvis')
FREE = ('arm_top', 'arm_up', 'forearm', 'hand')
# in a pose the covering must stay this far off what is under it (at rest it is TOP_GAP / SKIN_GAP)
POSE_GAP = 0.0025
SEATED = ('sit', 'sitEat', 'sitType', 'ride')


def rest_mats():
	return np.repeat(np.eye(4)[None], len(rig.BONES), axis=0)


def vnormals(Vv, T):
	Nn = np.zeros_like(Vv)
	fn = np.cross(Vv[T[:, 1]] - Vv[T[:, 0]], Vv[T[:, 2]] - Vv[T[:, 0]])
	for k in range(3):
		np.add.at(Nn, T[:, k], fn)
	return Nn / np.maximum(np.linalg.norm(Nn, axis=1), 1e-12)[:, None]


def tris_of(ob):
	ob.data.calc_loop_triangles()
	return np.array([t.vertices[:] for t in ob.data.loop_triangles], dtype=np.int64).reshape(-1, 3)


def lbs(W, M, P):
	A = np.einsum('vb,bij->vij', W, M)
	return np.einsum('vij,vj->vi', A, np.c_[P, np.ones(len(P))])[:, :3], A


def _ray_off(bvh, p, n, out=0.05, back=0.03):
	"""how far the point p (cloth normal n) stands out over the surface under it (the first of its outer faces met by a
	ray from `out` outside p inward, up to `back` under p): negative when that surface comes out through the cloth
	there; None when there is nothing under it"""
	from mathutils import Vector
	o = Vector(p + n * out)
	d = Vector(-n)
	travelled = 0.0
	for _ in range(4):
		loc, nn, fi, dist = bvh.ray_cast(o, d, out + back - travelled)
		if loc is None:
			return None
		travelled += dist
		if float(np.dot(nn[:], n)) > 0:
			return travelled - out
		o = loc + d * 1e-4
		travelled += 1e-4
	return None


def _spread(E, deg, need, N, iters=6):
	"""pushes need * N spread over the cloth round them (a bulge, not spikes), every pushed point keeping its own"""
	S = N * need[:, None]
	for _ in range(iters):
		acc = np.zeros_like(S)
		np.add.at(acc, E[:, 0], S[E[:, 1]])
		np.add.at(acc, E[:, 1], S[E[:, 0]])
		S = 0.5 * S + 0.5 * acc / deg
		short = need - np.einsum('ij,ij->i', S, N)
		S = S + N * np.maximum(short, 0)[:, None]
	return S


def lift_over(ob, P, Vo, To, gap, rounds=5):
	"""the cloth (rest positions P) lifted gap over a surface under it (Vo, To): at each vertex and each triangle's
	middle a ray in along the cloth's normal finds the surface's outer face under it (never past its open edges:
	nearest-point pushes took the head's cloth above a tee's neckline for cloth over it), a short point is pushed out
	(a middle's shortfall to its three corners), spread; then closed: any triangle still cutting through the surface
	pushes its corners out until none does"""
	from mathutils.bvhtree import BVHTree
	bvh = BVHTree.FromPolygons(Vo.tolist(), To.tolist(), all_triangles=True)
	tris = tris_of(ob)
	E = mu.edges_of(ob)
	deg = np.maximum(np.bincount(E.ravel(), minlength=len(P)), 1)[:, None]
	T = P.copy()
	for _ in range(rounds):
		N = vnormals(T, tris)
		need = np.zeros(len(T))
		for i in range(len(T)):
			off = _ray_off(bvh, T[i], N[i])
			if off is not None and off < gap:
				need[i] = max(need[i], gap - off)
		C = T[tris].mean(1)
		Nc = np.cross(T[tris[:, 1]] - T[tris[:, 0]], T[tris[:, 2]] - T[tris[:, 0]])
		Nc /= np.maximum(np.linalg.norm(Nc, axis=1), 1e-12)[:, None]
		for f in range(len(tris)):
			off = _ray_off(bvh, C[f], Nc[f])
			if off is not None and off < gap:
				for v in tris[f]:
					need[v] = max(need[v], gap - off)
		if need.max() < 2e-4:
			break
		T = T + _spread(E, deg, need, N)
	for _ in range(8):
		bw = BVHTree.FromPolygons(T.tolist(), tris.tolist(), all_triangles=True)
		hit = sorted({p[0] for p in bw.overlap(bvh)})
		if not hit:
			break
		need = np.zeros(len(T))
		for f in hit:
			need[tris[f]] = 0.002
		T = T + _spread(E, deg, need, vnormals(T, tris), iters=3)
	return T


def keep_in(ob, P, F, body_ob, off=0.011):
	"""under a top worn over it (a coat), the covering below the jaw drawn in to `off` over the body (out of sight under
	the coat, and well inside it however the arms move: kept at its own ease it came out through the puffer's shoulders
	with the arms up)"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	me = body_ob.data
	me.calc_loop_triangles()
	Vb = mu.verts_of(body_ob)
	bvh = BVHTree.FromPolygons(Vb.tolist(), [t.vertices[:] for t in me.loop_triangles], all_triangles=True)
	s = F.s
	ho, hs = head_frame(F)
	jaw = ho[2] - 0.13 * hs
	T = P.copy()
	w = smoothstep(jaw, jaw - 0.06, P[:, 2])
	for i in np.nonzero(w > 0)[0]:
		loc, n, fi, d = bvh.find_nearest(Vector(P[i]), 0.2)
		if loc is None:
			continue
		n = np.array(n[:])
		cur = float(np.dot(P[i] - np.array(loc[:]), n))
		if cur > off:
			T[i] = P[i] - n * (cur - off) * w[i]
	return T


def keep_under(ob, P, tob, gap):
	"""the covering drawn in under a top worn over it: every point of it the top covers (a ray out along the covering's
	normal meets the top) kept gap inside the top, the pull spread over the cloth round it"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	Vt = mu.verts_of(tob)
	bvh = BVHTree.FromPolygons(Vt.tolist(), tris_of(tob).tolist(), all_triangles=True)
	tris = tris_of(ob)
	E = mu.edges_of(ob)
	deg = np.maximum(np.bincount(E.ravel(), minlength=len(P)), 1)[:, None]
	T = P.copy()
	for _ in range(4):
		N = vnormals(T, tris)
		need = np.zeros(len(T))
		for i in range(len(T)):
			hit = bvh.ray_cast(Vector(T[i] - N[i] * 0.03), Vector(N[i]), 0.08)
			if hit[0] is None:
				continue
			off = hit[3] - 0.03
			if off < gap:
				need[i] = gap - off
		if not need.any():
			break
		T = T - _spread(E, deg, need, N)
	return T


# ------------------------------------------------------------------ every clip

def solve_set(arm, sex):
	"""(clip, phase, bone matrices) for every clip at a few phases (salah densely: it holds many poses)"""
	import anims
	out = []
	for clip, (fn, dur) in anims.CLIPS.items():
		n = 40 if clip == 'salah' else (12 if dur >= 3 else 8)
		for i in range(n):
			out.append((clip, i / n, G.pose_mats(arm, sex, clip, i / n)))
	return out


_POSES = {}


def poses_of(arm, sex):
	key = (arm.name, sex)
	if key not in _POSES:
		_POSES[key] = solve_set(arm, sex)
	return _POSES[key]


def key_weights(ob, clip, ph):
	"""the shape key weights a garment wears in a clip's pose (as character.ts sets them): 'sit' in the seated clips,
	the floor keys by their curves"""
	import anims
	out = {}
	ks = ob.data.shape_keys
	if not ks:
		return out
	curves = anims.pose_key_curves()
	T = ph * anims.CLIPS[clip][1]
	for kb in ks.key_blocks[1:]:
		if kb.name == 'sit':
			out['sit'] = 1.0 if clip in SEATED else 0.0
		elif kb.name in curves and clip in curves[kb.name]:
			pts = curves[kb.name][clip]
			out[kb.name] = float(np.interp(T, [p[0] for p in pts], [p[1] for p in pts]))
	return out


def rest_with(ob, weights):
	P = mu.verts_of(ob)
	ks = ob.data.shape_keys
	if not ks or not weights:
		return P
	base = np.array([v.co[:] for v in ks.key_blocks[0].data])
	out = base.copy()
	for kb in ks.key_blocks[1:]:
		w = weights.get(kb.name, 0.0)
		if w:
			out += w * (np.array([v.co[:] for v in kb.data]) - base)
	return out


def outward_dirs(ob, P):
	"""each vertex's outward direction at rest: the cloth's normal, the folded hem's inner loop (which faces back in)
	taking its neighbours' on the cloth"""
	tris = tris_of(ob)
	N = vnormals(P, tris)
	bnd = hk.boundary_verts(ob)
	E = mu.edges_of(ob)
	acc = np.zeros_like(N)
	for a_, b_ in E:
		if bnd[a_] and not bnd[b_]:
			acc[a_] += N[b_]
		if bnd[b_] and not bnd[a_]:
			acc[b_] += N[a_]
	ok = np.linalg.norm(acc, axis=1) > 1e-9
	N[bnd & ok] = acc[bnd & ok] / np.linalg.norm(acc[bnd & ok], axis=1)[:, None]
	return N


def solve_rest(ob, P, arm, sex, obstacle, gap=POSE_GAP, rounds=4, label='', max_push=0.035, keys=None):
	"""rest positions P pushed out (in rest space) until in none of the clips' poses does the covering, skinned by its
	weights, come through or within gap of the obstacle under it (obstacle(clip, ph, M) -> (V, tris) posed, or None):
	at each corner of a crossing triangle and the ring round it, a ray in along the vertex's outward direction (its rest
	outward direction carried by its own bone blend) finds the obstacle's outer face under it; the shortfall (at most
	6 mm a pose) goes back to rest along that direction, spread over the cloth round it, a vertex never further than
	max_push from where it started. The covering lies over the obstacle (a top, the neck, the shoulders): it only
	ever moves out. keys(clip, ph) -> rest offsets worn in that pose besides (the pose correctives)"""
	from mathutils.bvhtree import BVHTree
	W = rig.weights_array(ob)
	tris = tris_of(ob)
	E = mu.edges_of(ob)
	deg = np.maximum(np.bincount(E.ravel(), minlength=len(P)), 1)[:, None]
	ring = [[] for _ in range(len(P))]
	for a_, b_ in E:
		ring[a_].append(b_)
		ring[b_].append(a_)
	Nout = outward_dirs(ob, P)
	T = P.copy()
	worst = []
	rnd = 0
	for rnd in range(rounds):
		moved = 0
		bad = []
		for clip, ph, M in poses_of(arm, sex):
			ob_ = obstacle(clip, ph, M)
			if ob_ is None:
				continue
			Vo, To = ob_
			extra = keys(clip, ph) if keys else 0.0
			Q, A = lbs(W, M, T + extra)
			bo = BVHTree.FromPolygons(Vo.tolist(), To.tolist(), all_triangles=True)
			bq = BVHTree.FromPolygons(Q.tolist(), tris.tolist(), all_triangles=True)
			hit = sorted({p_[0] for p_ in bq.overlap(bo)})
			if not hit:
				continue
			bad.append((clip, round(ph, 3), len(hit)))
			vs = set()
			for f in hit:
				for v in tris[f]:
					vs.add(int(v))
					vs.update(ring[v])
			R = A[:, :3, :3]
			Np = np.einsum('vij,vj->vi', R, Nout)
			ln = np.maximum(np.linalg.norm(Np, axis=1), 1e-9)
			Np = Np / ln[:, None]
			need = np.zeros(len(T))
			for i in vs:
				off = _ray_off(bo, Q[i], Np[i])
				if off is not None and off < gap:
					need[i] = min(gap - off, 0.006) / ln[i]
			if not need.any():
				continue
			room = np.maximum(max_push - np.einsum('ij,ij->i', T - P, Nout), 0.0)
			need = np.minimum(need, room)
			T = T + _spread(E, deg, need, Nout, iters=4)
			moved += 1
		worst = bad
		if not moved:
			break
	hk.log('wrap', ob.name, 'solve', label, 'rounds', rnd + 1, 'still crossing in', len(worst), 'poses', worst[:6], 'max push', round(float(np.linalg.norm(T - P, axis=1).max()) * 1000, 1), 'mm')
	return T, worst


def rigid_obstacle(Vh, Th, bone='Head'):
	"""parts rigid on a bone (the glasses on the head), at rest in world space"""
	bi = rig.BONES.index(bone)

	def f(clip, ph, M):
		return (np.c_[Vh, np.ones(len(Vh))] @ M[bi].T)[:, :3], Th
	return f


ARM_BONES = ('UpperArm_L', 'LowerArm_L', 'Hand_L', 'UpperArm_R', 'LowerArm_R', 'Hand_R', 'Index_L', 'Fingers_L', 'Index_R', 'Fingers_R')


class Posed:
	"""a skinned part posed as the game poses it (its own weights, its shape keys by the clip), split into the
	triangles that move with the arms (a sleeve: most of their weight on the arm bones) and the rest"""

	def __init__(self, ob, regions=None):
		self.ob = ob
		self.W = rig.weights_array(ob)
		self.T = tris_of(ob)
		self.P0 = mu.verts_of(ob)
		armw = self.W[:, [rig.BONES.index(b) for b in ARM_BONES]].sum(1)
		ta = armw[self.T].mean(1)
		self.arms = self.T[ta > 0.35]
		self.torso = self.T[ta <= 0.35]
		# (the sleeve's cap over the shoulder: under a covering's side, it rises into it with the arms)
		s_ = body.skeleton('m' if ob.name.endswith('_m') else 'f')
		cz = self.P0[self.T].mean(1)
		capm = (ta > 0.35) & (cz[:, 2] > s_['shoulder'][2] - 0.07) & (np.abs(cz[:, 0]) < s_['shoulder'][0] + 0.07)
		self.shoulder = self.T[(ta <= 0.35) | capm]
		if regions is not None:
			me = ob.data
			names = [m_.name.split('.')[-1] if m_ else '' for m_ in me.materials]
			reg = np.array([t.material_index for t in me.loop_triangles])
			self.by = {r: self.T[reg == names.index(r)] for r in regions if r in names}
		self.cache = {}

	def at(self, clip, ph, M):
		k = (clip, round(ph, 4))
		hit = self.cache.get(k)
		if hit is None:
			Pk = rest_with(self.ob, key_weights(self.ob, clip, ph)) if clip in SEATED or clip in ('salah', 'salahSit', 'readSeated') else self.P0
			hit = lbs(self.W, M, Pk)[0]
			self.cache[k] = hit
		return hit


class Obstacles:
	"""what the covering meets on one body: the body (ATTACHED regions lie under it, FREE ones come and go), every
	top (its torso part lies under it, its sleeves come and go with the arms) and the book readSeated holds"""

	def __init__(self, F, body_ob, man):
		self.F = F
		self.body = Posed(body_ob, ATTACHED + FREE)
		self.tops = {}
		for top, per in sorted((man or {}).get('tops', {}).items()):
			nm = per.get(F.sex)
			if nm and nm in bpy.data.objects:
				self.tops[top] = Posed(bpy.data.objects[nm])
		bk = (man or {}).get('props', {}).get('book', {}).get(F.sex)
		self.book = Posed(bpy.data.objects[bk]) if bk and bk in bpy.data.objects else None
		self.att_body = np.concatenate([self.body.by[r] for r in ATTACHED if r in self.body.by])
		self.free_body = np.concatenate([self.body.by[r] for r in FREE if r in self.body.by])

	@staticmethod
	def _join(parts):
		Vs, Ts, off = [], [], 0
		for V_, T_ in parts:
			if not len(T_):
				continue
			Vs.append(V_)
			Ts.append(T_ + off)
			off += len(V_)
		return np.concatenate(Vs), np.concatenate(Ts)

	def attached(self, top=None):
		def f(clip, ph, M):
			parts = [(self.body.at(clip, ph, M), self.att_body)]
			if top is not None:
				t = self.tops[top]
				parts.append((t.at(clip, ph, M), t.torso))
			return self._join(parts)
		return f

	def free(self, clip, ph, M, sleeves=()):
		parts = [(self.body.at(clip, ph, M), self.free_body)]
		for top in sleeves:
			t = self.tops[top]
			parts.append((t.at(clip, ph, M), t.arms))
		if clip == 'readSeated' and self.book is not None:
			parts.append((self.book.at(clip, ph, M), self.book.T))
		return self._join(parts)

	def clamp(self, clip, ph, M, top=None):
		parts = [(self.body.at(clip, ph, M), self.att_body)]
		if top is not None and top not in UNDER_TOPS:
			t = self.tops[top]
			parts.append((t.at(clip, ph, M), t.torso))
		return self._join(parts)


def head_parts_world(names, F):
	"""head kit parts (head-local) at rest in world space, as one mesh"""
	ho, hs = head_frame(F)
	A = np.diag([hs] * 3 + [1.0])
	A[:3, 3] = ho
	Vs, Ts, off = [], [], 0
	for nm in names:
		ob = bpy.data.objects.get(nm)
		if ob is None:
			continue
		Vv = (np.c_[mu.verts_of(ob), np.ones(len(ob.data.vertices))] @ A.T)[:, :3]
		Ts.append(tris_of(ob) + off)
		Vs.append(Vv)
		off += len(Vv)
	if not Vs:
		return None
	return np.concatenate(Vs), np.concatenate(Ts)


def add_key(ob, name, T, P=None, min_move=0.0012):
	P = mu.verts_of(ob) if P is None else P
	d = np.linalg.norm(T - P, axis=1)
	if d.max() < min_move:
		return None
	if not ob.data.shape_keys:
		ob.shape_key_add(name='Basis', from_mix=False)
	k = ob.shape_key_add(name=name, from_mix=False)
	k.data.foreach_set('co', T.astype(np.float32).ravel())
	return (name, round(float(d.max()) * 1000, 1), int((d > min_move).sum()))


def top_keys(ob, F, man, arm, obs, gap=TOP_GAP, keys=None):
	"""a 'top_<top>' shape key per top: the covering lifted gap clear of the top at rest (lift_over), then kept clear
	of the top's body part (not its sleeves: they come and go with the arms, pose_keys) in every clip (solve_rest
	against the top skinned as the game skins it); for the tops worn over it (UNDER_TOPS) drawn in gap under them"""
	P = mu.verts_of(ob)
	made = []
	for top, t in obs.tops.items():
		if top in UNDER_TOPS:
			T = keep_under(ob, keep_in(ob, P, F, obs.body.ob), t.ob, gap)
			T, bad = solve_rest(ob, T, arm, F.sex, obs.attached(), label=top, keys=keys, max_push=0.008)
		else:
			T = lift_over(ob, P, t.P0, t.torso, gap)
			T, bad = solve_rest(ob, T, arm, F.sex, obs.attached(top), label=top, keys=keys, max_push=0.012)
		k = add_key(ob, f'top_{top}', T, P)
		if k:
			made.append(k)
	hk.log('wrap', ob.name, 'top keys', made)
	return made


def seat_keys(ob, F, arm, obs, body_ob, gap=0.004):
	"""'top_<top>~sit': seated (sit, sitEat, sitType, ride), a top's own seated corrective moves its shoulders and back
	(the robes': the kaftan's came up through the covering's back); per top, the covering in the sit pose (its top key on)
	moved off the top with its seat key on, taken back to rest. character.ts turns it on with the seated clips while that
	top is worn"""
	W = rig.weights_array(ob)
	tris = tris_of(ob)
	P = mu.verts_of(ob)
	ks = ob.data.shape_keys
	base = np.array([v.co[:] for v in ks.key_blocks[0].data]) if ks else P
	M = G.pose_mats(arm, F.sex, 'sit', 0.25)
	made = []
	for top, t in obs.tops.items():
		if top in UNDER_TOPS:
			continue
		kb = ks.key_blocks.get(f'top_{top}') if ks else None
		D = (np.array([v.co[:] for v in kb.data]) - base) if kb is not None else np.zeros_like(P)
		Vo = t.at('sit', 0.25, M)
		hit, Q, A = _crossing(W, M, P + D, tris, Vo, t.T)
		if not hit:
			continue
		Tg = Q.copy()
		for _ in range(3):
			Tg = G.clear_of(ob, Tg, body_ob, M, gap, iters=5, passes=2, obstacles=(Vo, t.T.tolist()), reach=0.05)
		K = np.linalg.solve(A, np.c_[Tg, np.ones(len(Tg))][:, :, None])[:, :3, 0]
		after, _, _ = _crossing(W, M, K, tris, Vo, t.T)
		# (kept only where it helps: off a hood's thick roll the move made more crossings than it took away)
		if len(after) >= len(hit):
			continue
		k = add_key(ob, f'top_{top}~sit', P + (K - (P + D)), P)
		if k:
			made.append(k + (len(hit), len(after)))
	hk.log('wrap', ob.name, 'seat keys', made)
	return made


def glasses_key(ob, F, man, arm, gap=0.004, keys=None):
	"""'glasses': the sides lifted over every pair's arms (they go under the cloth at the temples)"""
	names = [n for v in (man.get('glassesWrap') or man.get('glasses', {})).values() for n in v]
	g = head_parts_world(names, F)
	if g is None:
		return None
	P = mu.verts_of(ob)
	T = lift_over(ob, P, g[0], g[1], gap)
	T, bad = solve_rest(ob, T, arm, F.sex, rigid_obstacle(*g), label='glasses', keys=keys)
	k = add_key(ob, 'glasses', T, P)
	hk.log('wrap', ob.name, 'glasses key', k)
	return k


def clear_body(ob, body_ob, F):
	"""at rest, every point of the covering clear of the body's own triangles (the field's surface is under the
	decimated body's chords where it is concave: under the jaw, where the neck meets the shoulders): SKIN_GAP on the
	head, more over the shoulders"""
	P = mu.verts_of(ob)
	gap = np.where(P[:, 2] > F.s['neck'][2] + 0.02, SKIN_GAP, 0.008)
	T = G.clear_of(ob, P, body_ob, rest_mats(), gap, iters=4, passes=4, reach=0.06)
	n = int((np.linalg.norm(T - P, axis=1) > 1e-4).sum())
	hk.log('wrap', ob.name, 'cleared off the body', n, 'verts')
	mu.set_verts(ob, T)


def solve_body(ob, F, arm, obs):
	"""the base kept clear of the body it lies over (ATTACHED regions) in every clip"""
	P = mu.verts_of(ob)
	T, bad = solve_rest(ob, P, arm, F.sex, obs.attached(), label='body', max_push=0.015)
	mu.set_verts(ob, T)
	return bad


# ------------------------------------------------------------------ pose correctives (the hands and arms)

def dense_set(arm, sex, clip):
	"""a clip's poses every eighth of a second (the curves of the pose correctives)"""
	import anims
	dur = anims.CLIPS[clip][1]
	n = max(8, int(round(dur * 8)))
	return [(clip, i / n, G.pose_mats(arm, sex, clip, i / n)) for i in range(n + 1)]


def _crossing(Wq, M, Pr, tris, Vo, To):
	from mathutils.bvhtree import BVHTree
	Q, A = lbs(Wq, M, Pr)
	bq = BVHTree.FromPolygons(Q.tolist(), tris.tolist(), all_triangles=True)
	bo = BVHTree.FromPolygons(Vo.tolist(), To.tolist(), all_triangles=True)
	return sorted({p_[0] for p_ in bq.overlap(bo)}), Q, A


# how far the cloth is kept off the hands, the forearms and the upper arms in a pose corrective (the arms by enough
# for a sleeve over them)
FREE_GAP = {'hand': 0.004, 'forearm': 0.006, 'arm_up': 0.006, 'arm_top': 0.006}
NEAR_ARMS = False


def _near(Q, tris, obs, clip, ph, M):
	"""the covering's triangles (posed Q) with a corner nearer than FREE_GAP less 2 mm to the arms (hands are bare: they
	only count when they cross)"""
	from mathutils import Vector
	from mathutils.bvhtree import BVHTree
	Vb = obs.body.at(clip, ph, M)
	out = set()
	for r in ('arm_up', 'arm_top', 'forearm'):
		if r not in obs.body.by or not len(obs.body.by[r]):
			continue
		bvh = BVHTree.FromPolygons(Vb.tolist(), obs.body.by[r].tolist(), all_triangles=True)
		lim = FREE_GAP[r] - 0.002
		close = np.zeros(len(Q), dtype=bool)
		for i, q in enumerate(Q):
			hit = bvh.find_nearest(Vector(q), lim)
			if hit[0] is not None:
				close[i] = True
		if close.any():
			out.update(np.nonzero(close[tris].any(1))[0].tolist())
	return sorted(out)


def free_goal(ob, body_ob, M, Q, obs, clip, ph, passes=3):
	"""the covering posed (Q) moved off the hands and the arms (away from their surface: off a palm beside the head it
	is pressed in towards the head, off hands folded on the chest lifted over them, off a raised arm drawn in), each
	region by its FREE_GAP, and kept off the body it lies on (POSE_GAP)"""
	Vb = obs.body.at(clip, ph, M)
	T = Q.copy()
	for _ in range(passes):
		for r, gap in FREE_GAP.items():
			if r in obs.body.by and len(obs.body.by[r]):
				T = G.clear_of(ob, T, body_ob, M, gap, iters=5, passes=2, obstacles=(Vb, obs.body.by[r].tolist()), reach=0.06)
		if clip == 'readSeated' and obs.book is not None:
			T = G.clear_of(ob, T, body_ob, M, 0.006, iters=5, passes=2, obstacles=(obs.book.at(clip, ph, M), obs.book.T.tolist()), reach=0.06)
		T = G.clear_of(ob, T, body_ob, M, POSE_GAP, iters=3, passes=2, obstacles=(Vb, obs.att_body.tolist()), reach=0.04)
		# (and off the tee, the thinnest top: pushed off a raised arm's skin alone, the cloth went in through the tee's
		# shoulders in wave and cheer; the other tops' own keys hold it further out)
		if 'tee' in obs.tops:
			t = obs.tops['tee']
			T = G.clear_of(ob, T, body_ob, M, POSE_GAP, iters=3, passes=2, obstacles=(t.at(clip, ph, M), t.T.tolist()), reach=0.04)
	return T


def body_tris(body_ob, regions):
	me = body_ob.data
	me.calc_loop_triangles()
	names = [m_.name.split('.')[-1] if m_ else '' for m_ in me.materials]
	reg = np.array([t.material_index for t in me.loop_triangles])
	Tb = np.array([t.vertices[:] for t in me.loop_triangles])
	return Tb[np.isin(reg, [names.index(r) for r in regions if r in names])]


def pose_keys(ob, F, body_ob, arm, obs, prefix):
	"""clip-driven correctives where the hands or the arms come through the covering (folded on the chest, on the floor
	beside the head in sujud, raised beside it): per clip, the frames where they do are grouped by where on the covering
	(rest space, 8 cm apart), and each group gets a shape key worked out at its worst frame (free_goal: off the hands
	by FREE_GAP, off the arms by enough for a sleeve over them) and a weight over the clip's time: at each eighth of a
	second the least of 0, 1/4 ... 1 that clears that group, held a step either side. Returns
	{key: {clip: [[seconds, weight], ...]}} (manifest poseKeys; character.ts weighs each by its clip)"""
	import anims
	W = rig.weights_array(ob)
	tris = tris_of(ob)
	P = mu.verts_of(ob)
	curves = {}
	made = []
	for clip in anims.CLIPS:
		frames = []
		for c_, ph, M in poses_of(arm, F.sex):
			if c_ != clip:
				continue
			Vo, To = obs.free(clip, ph, M)
			hit, Q, A = _crossing(W, M, P, tris, Vo, To)
			# (or coming nearer than a sleeve's thickness to the arms: the sleeve over them comes through)
			near = _near(Q, tris, obs, clip, ph, M) if NEAR_ARMS else []
			hit = sorted(set(hit) | set(near))
			if hit:
				frames.append((ph, M, hit, P[tris[hit]].reshape(-1, 3).mean(0)))
		if not frames:
			continue
		groups = []
		for fr in frames:
			for g in groups:
				if np.linalg.norm(g['c'] - fr[3]) < 0.08:
					g['f'].append(fr)
					break
			else:
				groups.append({'c': fr[3], 'f': [fr]})
		for gi, g in enumerate(groups):
			ph, M, hit, c = max(g['f'], key=lambda x: len(x[2]))
			Q, A = lbs(W, M, P)
			Tg = free_goal(ob, body_ob, M, Q, obs, clip, ph)
			K = np.linalg.solve(A, np.c_[Tg, np.ones(len(Tg))][:, :, None])[:, :3, 0]
			name = f'{prefix}_{clip}_{gi}'
			k = add_key(ob, name, K, P)
			if not k:
				continue
			D = K - P
			region = set(int(v) for fr in g['f'] for f in fr[2] for v in tris[f])
			dur = anims.CLIPS[clip][1]
			pts = []
			for c_, ph2, M2 in dense_set(arm, F.sex, clip):
				Vo, To = obs.free(clip, ph2, M2)
				w = 1.0
				for w_ in (0.0, 0.25, 0.5, 0.75, 1.0):
					h2, _, _ = _crossing(W, M2, P + w_ * D, tris, Vo, To)
					if not [f for f in h2 if region.intersection(int(v) for v in tris[f])]:
						w = w_
						break
				# (a little more than just clears it: the tops and glasses keys move the cloth too)
				pts.append([round(ph2 * dur, 3), min(1.0, w * 1.5) if w else 0.0])
			wv = np.array([p_[1] for p_ in pts])
			wv = np.maximum(wv, np.maximum(np.r_[wv[1:], 0], np.r_[0, wv[:-1]]) * 0.8)
			pts = [[p_[0], round(float(x), 3)] for p_, x in zip(pts, wv)]
			curves[name] = {clip: anims._thin(pts)}
			made.append(k + (len(g['f']),))
	hk.log('wrap', ob.name, 'pose keys', made)
	return curves


# the prayer floor's poses (anims.pose_key_curves drives keys by these names: garments.floor_layers' robes have them
# too): the head bowed to the chest, the cloth under the chin pinched between the chin and the chest
FLOOR_KEYS = (('sujud', 'salah', 0.6), ('julus', 'salahSit', 0.0), ('cross', 'readSeated', 0.0))


def floor_keys(ob, F, body_ob, arm, obs):
	"""'sujud', 'julus', 'cross' on the covering where the bowed head brings the chin down into the cloth under it: the
	cloth posed there moved off the body (away from its surface: from under the chin out over the chest) and off the
	tee's body (the thinnest top: a thicker one keeps it further out anyway), the move taken back to rest"""
	W = rig.weights_array(ob)
	tris = tris_of(ob)
	P = mu.verts_of(ob)
	made = []
	for name, clip, ph in FLOOR_KEYS:
		M = G.pose_mats(arm, F.sex, clip, ph)
		Vo, To = obs.attached('tee' if 'tee' in obs.tops else None)(clip, ph, M)
		hit, Q, A = _crossing(W, M, P, tris, Vo, To)
		if not hit:
			continue
		Tg = Q.copy()
		for _ in range(3):
			Tg = G.clear_of(ob, Tg, body_ob, M, POSE_GAP + 0.001, iters=5, passes=2, obstacles=(Vo, To.tolist()), reach=0.05)
		K = np.linalg.solve(A, np.c_[Tg, np.ones(len(Tg))][:, :, None])[:, :3, 0]
		k = add_key(ob, name, K, P)
		if k:
			after, _, _ = _crossing(W, M, K, tris, Vo, To)
			made.append(k + (len(hit), len(after)))
	hk.log('wrap', ob.name, 'floor keys', made)
	return made


def curve_at(pts, T):
	return float(np.interp(T, [p_[0] for p_ in pts], [p_[1] for p_ in pts]))


def pose_offsets(ob, curves):
	"""keys(clip, ph) -> the rest offsets of the pose correctives worn in that pose (solve_rest)"""
	import anims
	ks = ob.data.shape_keys
	if not ks or not curves:
		return None
	base = np.array([v.co[:] for v in ks.key_blocks[0].data])
	D = {k: np.array([v.co[:] for v in ks.key_blocks[k].data]) - base for k in curves if k in ks.key_blocks}

	def f(clip, ph):
		out = 0.0
		for k, per in curves.items():
			if clip in per and k in D:
				w = curve_at(per[clip], ph * anims.CLIPS[clip][1])
				if w:
					out = out + w * D[k]
		return out
	return f


def wraps(F, coll, mats, body_ob, only=None, man=None):
	"""{kind: object name} for this body; man['poseKeys'] gets the pose correctives' curves"""
	out = {}
	arm = body_ob.parent
	obs = Obstacles(F, body_ob, man)
	for kind in KINDS:
		if only and kind not in only:
			continue
		ob = build_one(F, kind, coll, mats, body_ob)
		if SHIP is not None:
			SHIP(ob)
		clear_body(ob, body_ob, F)
		ref = obs.tops['tee'].ob if 'tee' in obs.tops else None
		wrap_weights(ob, body_ob, F, ref)
		solve_body(ob, F, arm, obs)
		curves = pose_keys(ob, F, body_ob, arm, obs, f'{kind}_{F.sex}')
		floor_keys(ob, F, body_ob, arm, obs)
		# the face shapes, as on the body (body.face_field: the jaw and the chin the cloth wraps)
		import people
		ho, hs = head_frame(F)
		people.add_face_keys(ob, F.s, origin=ho, scale=hs)
		if man is not None:
			import anims
			man.setdefault('poseKeys', {}).update(curves)
			worn = dict(anims.pose_key_curves())
			worn.update(curves)
			top_keys(ob, F, man, arm, obs, keys=pose_offsets(ob, worn))
			seat_keys(ob, F, arm, obs, body_ob)
			glasses_key(ob, F, man, arm, keys=pose_offsets(ob, worn))
		out[kind] = ob.name
	return out
