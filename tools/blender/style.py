"""
Style A, 'premium cartoon' (KIT_REV 12): the owner's pick from the look development in .qa/look (candidate A,
.qa/look/A), built into the kit in .qa/kitA/K.

The body and every garment are built exactly as in KIT_REV 11 (the clothes stay fitted to the 10 Oct body, so their
fit, weights and correctives come out as before); then:

  head      the adult head: scaled by HEAD_K (0.88: the man about 6.3 heads tall) about the neck joint (the Head bone's
            head), fully down to the jaw line and blended out just under it (head_weight; lower under the chin,
            THROAT: the jaw's underside and the throat's top go with the chin): the neck keeps its thickness at its
            base. head_anchor_<sex> carries the new frame (head_frame), so the rigid head kit follows it; parts reaching below the chin (long
            hair, the full beard, the durag's tails) are mapped so that they land where the body's neck went
            (part_map). The hijab and the khimar are built round the shipped head itself (hijab.FRAME = head_frame,
            then the face's warp: cover_map; the opening's lower part COVER_LIFT higher) and kept clear of the
            shipped body in every clip; the clothes are moved with the body under them (follow_body: only what lies
            near the jaw and the throat moves)
  face      A's warps in head-local space, on the body's head and on every head kit part over it: eye_warp (bigger eye
            openings: sockets, lids and eyeballs together, wider and taller, not deeper), nose_warp (broader wings, the
            tip a touch back), jaw_warp (the man's cheeks hollowed under the cheekbones and his chin forward, the
            woman's jaw a soft V). The glasses follow the bigger eyes rigidly (lens_map). face.py makes A's parts:
            the 4.2 mm lash line, wider brows, fuller lips with a cupid's bow, the 3.2 mm catchlight
  maps      the face detail map per body (face_map: lid creases, nose, lip line, cheeks, jaw shadow; alpha the sheen
            mask), its UVs on the body (body_uv) and the lids (lid_uv); tileable height maps for the hair (hair_maps,
            triplanar in head-local space) and some cloth (on the garments' metre UVs); fold shading in the garments'
            vertex colours (cloth_folds); the iris and the lips' vertex colours
  manifest  manifest['style'] (manifest_style): the files, which part takes which map, the per-tone skin numbers
            (character.ts draws them: .qa/kitA/R/requests.md 'KIT CONTRACT')

Everything is numpy on the kit's own geometry: nothing is downloaded.
"""
import os
import zlib
import struct
import numpy as np
import body
from body import V, EYE, EYE_R, MOUTH, smoothstep

# ------------------------------------------------------------------ the adult head

HEAD_K = 0.88
# where the head's scale applies (head-local, build frame): the whole head down to the jaw line (JAW: its height by
# depth, from under the chin at the front up to the jaw's angles and the base of the skull behind), blended out over
# JAW_BLEND below it; the neck keeps its thickness (an adult's neck under a smaller head) and the collars and the
# shoulders, which rise level with the base of the neck on these bodies, do not move (blended by height alone, as A
# tried it, the shoulders came in by up to 2.5 cm; blended down a narrower neck column, the column's edge drew a
# ring round the base of the neck)
JAW = ((-0.07, 0.0), (-0.135, -0.09))
JAW_BLEND = (-0.03, 0.005)
# under the chin the jaw line drops by THROAT[0] (head-local) near the middle (a gaussian of THROAT[1] across) and in
# front (ramped in over THROAT[2] in y): the jaw's underside and the top of the throat go with the chin, as A's own
# z blend had them (blended out just under the jaw there, the chin rose 8 mm and went 12 mm back over a throat that
# stayed: the jaw's underside turned 14-26 degrees to face forward and a notch opened under it that a covering's lip
# left open with the head bowed, in qiyam and julus); the shoulders, the collars and the back of the neck stay put
THROAT = (0.045, 0.07, (0.02, -0.02))


def _joint():
	s = body.skeleton('m')
	return (np.asarray(s['head'], dtype=np.float64) - V(0, 0, s['head_z'])) / s['head_scale']


# the neck joint (the Head bone's head) in head-local space: the same on both bodies
LC = _joint()


def head_frame(sex):
	"""(origin, scale) of the shipped head on this body: head-local L sits at origin + scale * L (head_anchor_<sex>)"""
	s = body.skeleton(sex)
	o = V(0, 0, s['head_z']) + s['head_scale'] * (1 - HEAD_K) * LC
	return o, s['head_scale'] * HEAD_K


def anchor_matrix(sex, x=0.0):
	from mathutils import Matrix
	o, S = head_frame(sex)
	return Matrix.Translation((float(o[0]) + x, float(o[1]), float(o[2]))) @ Matrix.Diagonal((S, S, S, 1.0))


def head_weight(L):
	"""0..1: how much of the head's scale a head-local point takes"""
	zj = np.interp(L[:, 1], JAW[0], JAW[1])
	if THROAT[0]:
		zj = zj - THROAT[0] * smoothstep(THROAT[2][0], THROAT[2][1], L[:, 1]) * np.exp(-(L[:, 0] / THROAT[1]) ** 2)
	return smoothstep(zj + JAW_BLEND[0], zj + JAW_BLEND[1], L[:, 2])


def head_map(L):
	"""head-local (build frame) -> head-local (build frame): the head scaled HEAD_K about the neck joint (head_weight)"""
	L = np.asarray(L, dtype=np.float64)
	w = head_weight(L)
	return LC + (L - LC) * (1 + (HEAD_K - 1) * w)[:, None]


# ------------------------------------------------------------------ A's face warps (head-local, build frame)

FACE = dict(
	eye_scale=(1.30, 1.0, 1.48),      # x (wide), y (depth: kept, so the eyes never bulge), z (tall)
	eye_r0=0.021, eye_r1=0.044,       # full inside r0, nothing past r1
	eye_shift=(0.0018, 0.0, 0.0012),  # the eye centres a little out and up
	nose_wide=0.24,                   # the wings wider by this share
	nose_tip_back=0.0028,
	jaw_m=0.07, jaw_f=0.10,           # cheek / jaw narrowing
)


def eye_warp(L):
	L = np.array(L, dtype=np.float64)
	S = np.array(FACE['eye_scale'])
	sh = np.array(FACE['eye_shift'])
	for side in (1, -1):
		c = EYE * V(side, 1, 1)
		d = L - c
		r = np.linalg.norm(d * V(1.0, 1.25, 1.0), axis=1)
		w = 1.0 - smoothstep(FACE['eye_r0'], FACE['eye_r1'], r)
		k = 1.0 + (S[None, :] - 1.0) * w[:, None]
		L = c + d * k + w[:, None] * (sh * V(side, 1, 1))[None, :]
	return L


def nose_warp(L):
	L = np.array(L, dtype=np.float64)
	x, y, z = L[:, 0], L[:, 1], L[:, 2]
	wz = np.exp(-((z + 0.046) / 0.012) ** 2) * smoothstep(-0.068, -0.058, z) * (1 - smoothstep(-0.026, -0.016, z))
	w = wz * smoothstep(-0.075, -0.092, y) * np.exp(-(x / 0.034) ** 2)
	L[:, 0] = x * (1 + FACE['nose_wide'] * w)
	t = np.exp(-((x / 0.012) ** 2 + ((z + 0.042) / 0.011) ** 2)) * smoothstep(-0.1, -0.112, y)
	L[:, 1] = y + FACE['nose_tip_back'] * t
	return L


def _ear_mask(L):
	"""1 on the ears (they keep their place: the earrings, shared by both bodies, hang from them)"""
	d = (np.abs(L[:, 0:1]) - 0.095) / 0.02, (L[:, 1:2] - 0.012) / 0.03, (L[:, 2:3] + 0.02) / 0.06
	return np.exp(-(d[0] ** 2 + d[1] ** 2 + d[2] ** 2))[:, 0]


def jaw_warp(L, fem):
	L = np.array(L, dtype=np.float64)
	x, y, z = L[:, 0], L[:, 1], L[:, 2]
	side = smoothstep(0.028, 0.078, np.abs(x)) * (1 - _ear_mask(L))
	front = smoothstep(0.035, -0.015, y)
	if fem:
		w = np.exp(-((z + 0.098) / 0.032) ** 2)
		k = FACE['jaw_f']
	else:
		w = np.exp(-((z + 0.06) / 0.022) ** 2) + 0.7 * np.exp(-((z + 0.098) / 0.02) ** 2) * smoothstep(0.035, 0.06, np.abs(x))
		k = FACE['jaw_m']
	L[:, 0] = x * (1 - k * w * side * front)
	if not fem:
		c = np.exp(-((x / 0.03) ** 2 + ((z + 0.118) / 0.018) ** 2)) * smoothstep(-0.05, -0.08, y)
		L[:, 1] = L[:, 1] - 0.0025 * c
		L[:, 0] = L[:, 0] * (1 + 0.08 * c)
	return L


def face_warp(L, sex=None):
	"""eyes and nose (every head kit part, shared by both bodies), and the jaw for a given body"""
	L = nose_warp(eye_warp(L))
	return jaw_warp(L, sex == 'f') if sex else L


LENS_K = 1.08


def lens_map(L):
	"""glasses: each lens (and its rim) scaled LENS_K about its eye and moved with the eye's centre (rigidly: a lens in
	the eye warp's fall-off came out wavy), so the bigger eye stays inside the rim; the bridge's middle and the arms past
	the hinges stay where they were (the arms under a hijab's edge end where its 'glasses' key lifts the cloth)"""
	L = np.array(L, dtype=np.float64)
	x, y, z = L[:, 0], L[:, 1], L[:, 2]
	sd = np.where(x >= 0, 1.0, -1.0)
	cx, cz = EYE[0], EYE[2] + 0.003
	sh = np.array(FACE['eye_shift'])
	ax = sd * (cx + sh[0] + (np.abs(x) - cx) * LENS_K)
	az = cz + sh[2] + (z - cz) * LENS_K
	b = smoothstep(0.004, 0.016, np.abs(x)) * (1 - smoothstep(0.066, 0.085, np.abs(x))) * smoothstep(-0.06, -0.085, y)
	L[:, 0] = x + b * (ax - x)
	L[:, 2] = z + b * (az - z)
	return L


def puff_round_for(ob):
	"""A's puff: rounder and a little bigger, grown from where it leaves the slicked base (its hidden root stays)"""
	n = len(ob.data.vertices)
	P = np.zeros(n * 3)
	ob.data.vertices.foreach_get('co', P)
	P = P.reshape(-1, 3)
	c0 = np.array([P[:, 0].mean(), P[:, 1].mean(), 0.125])

	def grow(Q):
		t = smoothstep(0.125, 0.165, Q[:, 2])
		out = Q.copy()
		out[:, :2] = c0[:2] + (Q[:, :2] - c0[:2]) * (1 + 0.16 * t)[:, None]
		out[:, 2] = c0[2] + (Q[:, 2] - c0[2]) * (1 + 0.12 * t)
		return out
	return grow


def glasses_follow(objects, log=print):
	"""the glasses' lenses follow the bigger eyes (lens_map), before anything is fitted over them"""
	moved = {}
	for ob in objects:
		if ob.type == 'MESH' and ob.name.startswith('glasses_') and not ob.get('style_lens'):
			moved[ob.name] = round(warp_object(ob, lens_map) * 1000, 1)
			ob['style_lens'] = True
	log('style: glasses follow the eyes (mm)', moved)


def follow_body(ob, kd, Db, k=8, soft=0.004):
	"""a garment or a covering moved with the body under it: each vertex by the mean of its k nearest body points'
	moves (inverse square distance weights), the same move for every shape key, the normals kept. (Mapped by
	body_map at their own place, the cloth in front of the throat went in with the jaw and through the neck)"""
	me = ob.data
	n = len(me.vertices)
	if n == 0:
		return 0.0
	P = np.zeros(n * 3)
	me.vertices.foreach_get('co', P)
	P = P.reshape(-1, 3)
	D = np.zeros((n, 3))
	any_ = False
	for i in range(n):
		hits = kd.find_n(P[i], k)
		w = np.array([1.0 / (h[2] * h[2] + soft * soft) for h in hits])
		d = np.array([Db[h[1]] for h in hits])
		D[i] = (w[:, None] * d).sum(0) / w.sum()
	if np.abs(D).max() < 1e-7:
		return 0.0
	_set_key_cos(ob, [(kb, Q + D) for kb, Q in _key_cos(ob)])
	return float(np.linalg.norm(D, axis=1).max())


def body_moves(bob, sex):
	"""(KD tree of the body's vertices as built, their moves under body_map)"""
	from mathutils.kdtree import KDTree
	nb = len(bob.data.vertices)
	Pb = np.zeros(nb * 3)
	bob.data.vertices.foreach_get('co', Pb)
	Pb = Pb.reshape(-1, 3)
	Db = body_map(Pb, sex) - Pb
	kd = KDTree(nb)
	for i, p in enumerate(Pb):
		kd.insert(p, i)
	kd.balance()
	return kd, Db


def ship_clothes(objects, bob, sex, log=print):
	"""(build.py's garments stage, before the coverings) every garment in objects moved with the body under it onto the
	shipped body, marked style_moved (the style stage leaves it); returns (kd, Db) for the coverings built next"""
	kd, Db = body_moves(bob, sex)
	moved = {}
	for ob in objects:
		if ob.type != 'MESH' or ob is bob or ob.get('style_moved'):
			continue
		d = follow_body(ob, kd, Db)
		ob['style_moved'] = True
		if d > 1e-5:
			moved[ob.name] = round(d * 1000, 1)
	log('style: clothes moved with the body onto the shipped head (largest move, mm)', sex, moved)
	return kd, Db


# (the coverings) the face opening's lower part raised by this much (head-local, hijab.OPEN_LIFT): with the smaller
# chin the lip under it sat 1-1.5 cm below the jaw and the bowed head (salah's gaze down) showed the throat over it
COVER_LIFT = 0.006


def cover_map(P, sex):
	"""(the coverings: hijab.py builds them round the shipped head itself, hijab.FRAME = head_frame) the face's own warp
	in the shipped head's frame: above the jaw line it puts the cloth where body_map puts the face under it (the jaw,
	the eyes' fall-off at the temples); below it the warp is all but nothing"""
	o1, S1 = head_frame(sex)
	return o1 + S1 * face_warp((np.asarray(P, dtype=np.float64) - o1) / S1, sex)


def ship_cover(ob, sex):
	"""hijab.SHIP: a covering just built round the shipped head given the face's warp, marked style_moved"""
	d = warp_object(ob, lambda P: cover_map(P, sex))
	ob['style_moved'] = True
	return d


def part_map(Lw):
	"""a rigid head kit part's head-local points after the head map: the anchor's uniform HEAD_K puts them where
	head_map puts the body (the same above the chin; below it, where the neck blends, they are spread back out)"""
	return LC + (head_map(Lw) - LC) / HEAD_K


# KIT_REV 12 (gate): the body's normals follow the head map only, not A's face warp. The eyes' x1.3 / x1.48 and the jaw's
# narrowing move the skin sideways and up with its depth kept, which leaves a few millimetres of ridge round the eyes and
# along the cheeks, and the warp's own Jacobian (the inverse transpose, as A had it) turned the normals into that ridge:
# creased, aged-looking cheeks on the light tones, a dark crescent on the side away from the light on every tone (b4).
# The field's own normals (smooth, as KIT_REV 11's) keep the cheek round; the ridge itself is a millimetre or two of shape
FACE_NORMALS = False


def body_shade_map(P, sex):
	"""body points -> the points the body's normals follow (head_map alone: the neck blend's slope, no eyes, nose or jaw)"""
	s = body.skeleton(sex)
	o = V(0, 0, s['head_z'])
	S = s['head_scale']
	return o + S * head_map((np.asarray(P, dtype=np.float64) - o) / S)


def body_map(P, sex):
	"""body points (build frame, world) -> shipped: A's face warp and the adult head"""
	s = body.skeleton(sex)
	o = V(0, 0, s['head_z'])
	S = s['head_scale']
	return o + S * head_map(face_warp((np.asarray(P, dtype=np.float64) - o) / S, sex))


# ------------------------------------------------------------------ applying a space warp to a mesh

def _key_cos(ob):
	ks = ob.data.shape_keys
	n = len(ob.data.vertices)
	if not ks:
		a = np.zeros(n * 3)
		ob.data.vertices.foreach_get('co', a)
		return [(None, a.reshape(-1, 3))]
	out = []
	for kb in ks.key_blocks:
		a = np.zeros(n * 3)
		kb.data.foreach_get('co', a)
		out.append((kb, a.reshape(-1, 3)))
	return out


def _set_key_cos(ob, pairs):
	ks = ob.data.shape_keys
	for kb, P in pairs:
		f = P.astype(np.float32).ravel()
		if kb is None:
			ob.data.vertices.foreach_set('co', f)
		else:
			kb.data.foreach_set('co', f)
			if kb == ks.reference_key:
				ob.data.vertices.foreach_set('co', f)
	ob.data.update()


def _jacobian(W, P, h=1e-5):
	J = np.zeros((len(P), 3, 3))
	for i in range(3):
		e = np.zeros(3)
		e[i] = h
		J[:, :, i] = (W(P + e) - W(P - e)) / (2 * h)
	return J


def warp_object(ob, W, Wn=None):
	"""a space warp (points in, points out: in the mesh's own coordinates) on every shape key of a mesh, its custom
	normals turned by the warp's inverse transpose (A's warp_object); Wn, if given, is the warp the normals follow
	instead (the shape moves by W, the shading by Wn). Returns the largest move"""
	me = ob.data
	has_cn = me.has_custom_normals
	N0 = None
	if has_cn:
		a = np.zeros(len(me.loops) * 3)
		me.corner_normals.foreach_get('vector', a)
		N0 = a.reshape(-1, 3)
	pairs = _key_cos(ob)
	base = pairs[0][1].copy()
	out = [(kb, W(P)) for kb, P in pairs]
	if not len(base) or max(float(np.abs(Q - P).max()) for (kb, P), (_, Q) in zip(pairs, out)) < 1e-9:
		return 0.0
	_set_key_cos(ob, out)
	if has_cn:
		lv = np.zeros(len(me.loops), dtype=np.int64)
		me.loops.foreach_get('vertex_index', lv)
		J = _jacobian(Wn or W, base)
		Jit = np.linalg.inv(J).transpose(0, 2, 1)
		N = np.einsum('nij,nj->ni', Jit[lv], N0)
		N /= np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]
		me.normals_split_custom_set([tuple(n) for n in N])
	return float(np.linalg.norm(out[0][1] - base, axis=1).max()) if len(base) else 0.0


def head_kit(objects, log=print):
	"""every head kit object (head-local, rigid): glasses follow the eyes (lens_map), beards take the man's jaw, every
	other part the shared eye and nose warp; then part_map (the adult head)"""
	moved = {}
	for ob in objects:
		if ob.type != 'MESH':
			continue
		nm = ob.name
		if nm.startswith('glasses_'):
			# (lens_map once: build.py's hats stage maps them before the coverings' 'glasses' keys are solved over them)
			fw = (lambda L: L) if ob.get('style_lens') else lens_map
			ob['style_lens'] = True
		elif nm.startswith('beard_'):
			fw = lambda L: face_warp(L, 'm')
		else:
			fw = lambda L: face_warp(L, None)
		moved[nm] = round(warp_object(ob, lambda L, fw=fw: part_map(fw(L))) * 1000, 1)
	log('style: head kit warped (largest move, mm)', moved)
	return moved


# ------------------------------------------------------------------ face map and UVs

TEX = 512
NEUTRAL = 0.6           # the stored value of a x1 multiplier
UX = (-0.125, 0.125)    # head-local x of the face projection
UZ = (-0.235, 0.10)     # head-local z
V0 = 0.04               # rows under this: the body's detail ramp (under V0 / 2) and neutral (V0 / 2 .. V0)
BACK_Y = 0.03           # a head triangle whose middle is behind this (head-local y) takes the neutral row
FADE_Y = (BACK_Y, 0.004)    # the paint fades to nothing towards BACK_Y (the seam to the neutral row never shows)
FADE_Z = (-0.215, -0.19)    # and under the neck (the head region's border with torso_up never shows)
SHEEN0 = 0.12           # sheen mask off the face (the back of the head)
SHEEN_BODY = 0.22       # the rest of the body
RAMP_V = 0.25 * V0      # the body's detail ramp row
BACK_V = 0.75 * V0      # the neutral row


def face_uv(L):
	u = (L[:, 0] - UX[0]) / (UX[1] - UX[0])
	v = V0 + (1 - V0) * (L[:, 2] - UZ[0]) / (UZ[1] - UZ[0])
	return np.stack([np.clip(u, 0.5 / TEX, 1 - 0.5 / TEX), np.clip(v, V0 + 0.5 / TEX, 1 - 0.5 / TEX)], axis=1)


def gauss(P, c, r):
	d = (P - np.asarray(c)) / np.asarray(r)
	return np.exp(-np.sum(d * d, axis=1))


def face_paint(P, N, fem):
	"""linear RGB multipliers (1 = the tone) at head-local points P (build frame, before the warps) with normals N
	(A's paint, faded out towards the back of the head and down the neck)"""
	x, y, z = P[:, 0], P[:, 1], P[:, 2]
	M = np.ones((len(P), 3))

	def mul(w, rgb):
		M[:] = M * (1 + w[:, None] * (np.asarray(rgb)[None, :] - 1))

	front = smoothstep(-0.02, -0.06, y)
	for s in (1, -1):
		ex = s * EYE[0]
		mul(gauss(P, (ex + s * 0.002, -0.085, 0.017), (0.021, 0.04, 0.0095)), (0.74, 0.68, 0.70))
		mul(gauss(P, (ex + s * 0.021, -0.075, 0.004), (0.008, 0.04, 0.009)), (0.82, 0.76, 0.76))
		mul(gauss(P, (s * 0.022, -0.09, 0.002), (0.0065, 0.04, 0.011)), (0.84, 0.78, 0.77))
		mul(gauss(P, (ex, -0.09, -0.016), (0.017, 0.04, 0.0055)), (0.93, 0.90, 0.90))
		mul(gauss(P, (s * 0.052, -0.083, -0.03), (0.019, 0.04, 0.014)), (1.08, 0.95, 0.92) if fem else (1.05, 0.96, 0.93))
		mul(gauss(P, (s * 0.07, -0.06, -0.062), (0.016, 0.04, 0.02)), (0.92, 0.89, 0.88))
		cw = np.array([s * 0.0155, -0.0995, -0.046])
		dw = np.linalg.norm((P - cw) * np.array([1.0, 0.6, 1.0]), axis=1)
		ring = np.exp(-((dw - 0.0122) / 0.0022) ** 2) * smoothstep(-0.036, -0.046, z) * smoothstep(0.012, 0.022, s * x)
		# (softer than A's 0.80 / 0.75: on the lightest tones the wings' ring read as a smudge)
		mul(ring, (0.86, 0.82, 0.81))
		mul(gauss(P, (s * 0.086, -0.035, 0.03), (0.018, 0.05, 0.03)), (0.93, 0.92, 0.91))
		mul(gauss(P, (s * 0.1, 0.008, -0.016), (0.008, 0.02, 0.017)), (0.66, 0.6, 0.58))
	mul(gauss(P, (0, -0.12, -0.04), (0.009, 0.02, 0.008)), (1.12, 1.10, 1.08))
	mul(gauss(P, (0, -0.1, -0.012), (0.005, 0.03, 0.017)), (1.05, 1.04, 1.03))
	mul(gauss(P, (0, -0.11, -0.0575), (0.015, 0.03, 0.0042)), (0.72, 0.66, 0.65))
	d = np.sqrt((x / 0.0335) ** 2 + ((z + 0.0795) / 0.0135) ** 2)
	mul(np.exp(-((d - 1.08) / 0.16) ** 2) * front, (0.86, 0.81, 0.80))
	mul(gauss(P, (0, -0.11, -0.064), (0.0035, 0.03, 0.005)), (0.9, 0.87, 0.86))
	mul(gauss(P, (0, -0.08, -0.118), (0.015, 0.04, 0.01)), (1.07, 1.06, 1.05))
	mul(gauss(P, (0, -0.09, 0.062), (0.03, 0.04, 0.02)), (1.05, 1.04, 1.03))
	jaw = smoothstep(-0.105, -0.135, z) * smoothstep(-0.075, -0.035, y) * np.exp(-(x / 0.075) ** 2)
	under = smoothstep(-0.2, 0.6, -N[:, 2]) * smoothstep(-0.09, -0.12, z)
	mul(np.clip(np.maximum(jaw * 0.85, under * 0.6), 0, 1), (0.70, 0.66, 0.64))
	# (warm by construction: no multiplier lifts blue over red, so no tone turns grey or purple in the paint)
	fade = smoothstep(FADE_Y[0], FADE_Y[1], y) * smoothstep(FADE_Z[0], FADE_Z[1], z)
	return 1 + (M - 1) * fade[:, None]


def face_sheen(P, N):
	"""0..1: where the skin's sheen shows (forehead, the nose's bridge and tip, cheekbones, the top of the upper lip,
	chin), none in the sockets"""
	x, y, z = P[:, 0], P[:, 1], P[:, 2]
	S = SHEEN0 * np.ones(len(P))
	S += 0.6 * gauss(P, (0, -0.09, 0.06), (0.035, 0.05, 0.022))
	S += 0.55 * gauss(P, (0, -0.1, -0.02), (0.006, 0.05, 0.022))
	S += 0.65 * gauss(P, (0, -0.12, -0.041), (0.008, 0.03, 0.008))
	for s_ in (1, -1):
		S += 0.55 * gauss(P, (s_ * 0.05, -0.085, -0.022), (0.016, 0.04, 0.01))
	S += 0.4 * gauss(P, (0, -0.11, -0.066), (0.012, 0.03, 0.003))
	S += 0.45 * gauss(P, (0, -0.08, -0.12), (0.013, 0.04, 0.01))
	for s_ in (1, -1):
		S *= 1 - 0.8 * gauss(P, (s_ * 0.041, -0.085, 0.006), (0.018, 0.05, 0.014))
	fade = smoothstep(FADE_Y[0], FADE_Y[1], y) * smoothstep(FADE_Z[0], FADE_Z[1], z)
	return np.clip(SHEEN0 + (S - SHEEN0) * fade, 0, 1)


def raster(UV, T, P, N, size, order=None):
	"""rasterises triangles T (index triples) in UV space (later ones over earlier ones); per-pixel interpolated P, N
	and a mask"""
	H = W = size
	Pp = np.zeros((H, W, 3))
	Np = np.zeros((H, W, 3))
	mask = np.zeros((H, W), dtype=bool)
	px = UV * np.array([W, H])
	for t in (T if order is None else [T[i] for i in order]):
		a, b, c = px[t[0]], px[t[1]], px[t[2]]
		x0 = int(max(0, np.floor(min(a[0], b[0], c[0]) - 1)))
		x1 = int(min(W - 1, np.ceil(max(a[0], b[0], c[0]) + 1)))
		y0 = int(max(0, np.floor(min(a[1], b[1], c[1]) - 1)))
		y1 = int(min(H - 1, np.ceil(max(a[1], b[1], c[1]) + 1)))
		if x1 < x0 or y1 < y0:
			continue
		xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
		den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
		if abs(den) < 1e-12:
			continue
		l0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / den
		l1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / den
		l2 = 1 - l0 - l1
		eps = -0.02
		ins = (l0 >= eps) & (l1 >= eps) & (l2 >= eps)
		if not ins.any():
			continue
		iy, ix = np.nonzero(ins)
		gy, gx = iy + y0, ix + x0
		Lb = np.stack([l0[ins], l1[ins], l2[ins]], axis=1)
		Pp[gy, gx] = Lb @ P[list(t)]
		Np[gy, gx] = Lb @ N[list(t)]
		mask[gy, gx] = True
	return Pp, Np, mask


def _mesh_arrays(ob):
	me = ob.data
	n = len(me.vertices)
	P = np.zeros(n * 3)
	me.vertices.foreach_get('co', P)
	Nv = np.zeros(n * 3)
	me.vertex_normals.foreach_get('vector', Nv)
	lv = np.zeros(len(me.loops), dtype=np.int64)
	me.loops.foreach_get('vertex_index', lv)
	ls = np.zeros(len(me.polygons), dtype=np.int64)
	lt = np.zeros(len(me.polygons), dtype=np.int64)
	mi = np.zeros(len(me.polygons), dtype=np.int64)
	me.polygons.foreach_get('loop_start', ls)
	me.polygons.foreach_get('loop_total', lt)
	me.polygons.foreach_get('material_index', mi)
	return P.reshape(-1, 3), Nv.reshape(-1, 3), lv, ls, lt, mi


def _set_uv(ob, UVl, name='UVMap'):
	me = ob.data
	while me.uv_layers:
		me.uv_layers.remove(me.uv_layers[0])
	ul = me.uv_layers.new(name=name)
	ul.data.foreach_set('uv', np.asarray(UVl, dtype=np.float32).ravel())


def body_detail(P, N, hand, sex):
	"""per body vertex: -1 darker .. 0 .. +1 lighter (the palms lighter, the backs of the hands a little darker,
	elbows and knees a little darker; A's body_detail)"""
	d = np.zeros(len(P))
	s = body.skeleton(sex)
	ad = np.array(s['arm_dir'])
	for side in (1, -1):
		dirv = ad * np.array([side, 1, 1])
		m = hand & (np.sign(P[:, 0]) == side)
		inward = np.array([-side, 0, 0.0])
		inward = inward - inward.dot(dirv) * dirv
		inward /= np.linalg.norm(inward)
		pal = smoothstep(0.05, 0.6, N[m] @ inward)
		back = smoothstep(-0.05, -0.6, N[m] @ inward)
		d[m] = pal * 1.0 - back * 0.35
		e = np.array(s['elbow']) * np.array([side, 1, 1])
		de = np.linalg.norm(P - e, axis=1)
		d -= 0.4 * np.exp(-(de / 0.03) ** 2) * smoothstep(0.0, 0.5, N @ np.array([0, 1.0, 0]))
		k = np.array(s['knee']) * np.array([side, 1, 1])
		dk = np.linalg.norm(P - k, axis=1)
		d -= 0.4 * np.exp(-(dk / 0.035) ** 2) * smoothstep(0.0, 0.6, N @ np.array([0, -1.0, 0]))
	return np.clip(d, -1, 1)


def body_uv_and_map(bob, sex):
	"""(before the warps) UVs on every corner of the body into the face map, and the face map itself painted on the
	build-frame surface: (rgb, alpha) arrays, row 0 = v 0 (Blender's order). A head triangle whose middle is in front
	of BACK_Y takes the face projection at its corners, one behind it the neutral row (per corner: no triangle runs
	from the face down to the neutral row, A's smear behind the ears); the rest of the body the detail ramp"""
	me = bob.data
	s = body.skeleton(sex)
	o = V(0, 0, s['head_z'])
	S = s['head_scale']
	P, Nv, lv, ls, lt, mi = _mesh_arrays(bob)
	L = (P - o) / S
	names = [m.name if m else '' for m in me.materials]
	head = names.index('skin.head')
	hand = np.zeros(len(P), dtype=bool)
	hs_ = names.index('skin.hand')
	fidx = np.repeat(np.arange(len(lt)), lt)
	hand[lv[mi[fidx] == hs_]] = True
	det = body_detail(P, Nv, hand, sex)
	# per polygon: its centre's head-local y
	cy = np.zeros(len(lt))
	np.add.at(cy, fidx, L[lv, 1])
	cy /= lt
	is_head = mi == head
	front_f = is_head & (cy < BACK_Y)
	back_f = is_head & ~front_f
	UV = np.zeros((len(lv), 2))
	fl = front_f[fidx]
	bl = back_f[fidx]
	ol = ~(fl | bl)
	UV[fl] = face_uv(L[lv[fl]])
	UV[bl, 0] = face_uv(L[lv[bl]])[:, 0]
	UV[bl, 1] = BACK_V
	UV[ol, 0] = 0.5 + 0.45 * det[lv[ol]]
	UV[ol, 1] = RAMP_V
	_set_uv(bob, UV)
	# the face map: the front triangles rasterised (the front-most last, so it wins where two overlap)
	me.calc_loop_triangles()
	tri_v = np.zeros(len(me.loop_triangles) * 3, dtype=np.int64)
	me.loop_triangles.foreach_get('vertices', tri_v)
	tri_p = np.zeros(len(me.loop_triangles), dtype=np.int64)
	me.loop_triangles.foreach_get('polygon_index', tri_p)
	Tv = tri_v.reshape(-1, 3)
	keep = front_f[tri_p]
	T = Tv[keep]
	order = np.argsort(-L[T].mean(axis=1)[:, 1])
	Pp, Np, mask = raster(face_uv(L), [tuple(t) for t in T], L, Nv, TEX, order=order)
	img = np.full((TEX, TEX, 3), NEUTRAL)
	alpha = np.full((TEX, TEX), SHEEN0)
	idx = np.nonzero(mask)
	img[idx] = NEUTRAL * face_paint(Pp[idx], Np[idx], sex == 'f')
	alpha[idx] = face_sheen(Pp[idx], Np[idx])
	# the detail ramp (rows under V0 / 2): u 0.05 .. 0.5 darker -> neutral, 0.5 .. 0.95 neutral -> the palms' lighter
	rows = int(0.5 * V0 * TEX)
	u = (np.arange(TEX) + 0.5) / TEX
	dval = np.clip((u - 0.5) / 0.45, -1, 1)
	ramp = np.ones((TEX, 3))
	dark = np.array([0.80, 0.76, 0.75])
	light = np.array([1.55, 1.40, 1.30])
	neg = dval < 0
	ramp[neg] = 1 + (-dval[neg])[:, None] * (dark - 1)
	ramp[~neg] = 1 + dval[~neg][:, None] * (light - 1)
	img[:rows] = NEUTRAL * ramp[None, :, :]
	img[rows:int(V0 * TEX) + 1] = NEUTRAL
	alpha[:rows] = SHEEN_BODY
	alpha[rows:int(V0 * TEX) + 1] = SHEEN0
	return np.clip(img, 0, 1), np.clip(alpha, 0, 1), int(mask.sum())


def lid_uv(ob):
	"""the lids (head kit, head-local, before the warps) take the face projection (the skin under them is painted)"""
	P, Nv, lv, ls, lt, mi = _mesh_arrays(ob)
	_set_uv(ob, face_uv(P)[lv])


# ------------------------------------------------------------------ vertex colours: the iris, the lips

def paint_iris(eyes):
	"""the iris lighter below (A's two-tone iris), white elsewhere"""
	import meshutil as mu
	P, Nv, lv, ls, lt, mi = _mesh_arrays(eyes)
	names = [m.name.split('.')[0] if m else '' for m in eyes.data.materials]
	fidx = np.repeat(np.arange(len(lt)), lt)
	col = np.ones((len(lv), 3))
	iris = np.array([names[m] == 'iris' for m in mi])[fidx]
	dz = (P[lv, 2] - EYE[2]) / EYE_R
	k = 0.55 + 0.45 * smoothstep(0.35, -0.45, dz)
	col[iris] = k[iris, None]
	_corner_colors(eyes, col)


def paint_lips(mo):
	"""the lips lighter where they face forward, the upper a little darker (A's paint_lips), white elsewhere"""
	P, Nv, lv, ls, lt, mi = _mesh_arrays(mo)
	names = [m.name.split('.')[0] if m else '' for m in mo.data.materials]
	fidx = np.repeat(np.arange(len(lt)), lt)
	lip = np.array([names[m] == 'lip' for m in mi])[fidx]
	f = smoothstep(0.45, 0.95, -Nv[lv, 1])
	c = 0.82 + 0.33 * f
	c = np.where(P[lv, 2] > MOUTH[2], c * 0.9, c)
	c = np.where(lip, c, 1.0)
	_corner_colors(mo, np.repeat(np.clip(c, 0, 1)[:, None], 3, axis=1))


def _corner_colors(ob, col, name='Col'):
	me = ob.data
	if name in me.color_attributes:
		me.color_attributes.remove(me.color_attributes[name])
	ca = me.color_attributes.new(name, 'BYTE_COLOR', 'CORNER')
	rgba = np.ones((len(me.loops), 4), dtype=np.float32)
	rgba[:, :3] = col
	ca.data.foreach_set('color', rgba.ravel())
	me.color_attributes.active_color = ca


# ------------------------------------------------------------------ cloth fold shading

def cloth_folds(ob, k_in=1.6, k_out=0.6):
	"""fold shading multiplied into a garment's vertex colours: darker in the creases, a little lighter on the crests
	(the mesh's mean curvature: each vertex against its neighbours' mean, along its normal, per edge length, smoothed
	over two rings; open edges and hems keep 1). Returns (darkest, lightest)"""
	me = ob.data
	n = len(me.vertices)
	if n == 0 or 'Col' not in me.color_attributes:
		return None
	P, Nv, lv, ls, lt, mi = _mesh_arrays(ob)
	E = np.zeros(len(me.edges) * 2, dtype=np.int64)
	me.edges.foreach_get('vertices', E)
	E = E.reshape(-1, 2)
	deg = np.bincount(E.ravel(), minlength=n).astype(np.float64)
	acc = np.zeros((n, 3))
	np.add.at(acc, E[:, 0], P[E[:, 1]])
	np.add.at(acc, E[:, 1], P[E[:, 0]])
	el = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1)
	ls_ = np.zeros(n)
	np.add.at(ls_, E[:, 0], el)
	np.add.at(ls_, E[:, 1], el)
	ok = deg > 0
	U = np.zeros((n, 3))
	U[ok] = acc[ok] / deg[ok, None] - P[ok]
	h = np.zeros(n)
	h[ok] = ls_[ok] / deg[ok]
	c = np.where(ok, np.einsum('ij,ij->i', U, Nv) / np.maximum(h, 1e-6), 0.0)
	# open edges (hems, the cut lines) and their neighbours keep their own shading (a one-sided umbrella reads as a fold)
	import bmesh
	bm = bmesh.new()
	bm.from_mesh(me)
	bnd = np.zeros(n, dtype=bool)
	for e in bm.edges:
		if e.is_boundary:
			bnd[e.verts[0].index] = bnd[e.verts[1].index] = True
	bm.free()
	near = bnd.copy()
	near[E[bnd[E[:, 0]], 1]] = True
	near[E[bnd[E[:, 1]], 0]] = True
	c[near] = 0.0
	for _ in range(2):
		a2 = np.zeros(n)
		np.add.at(a2, E[:, 0], c[E[:, 1]])
		np.add.at(a2, E[:, 1], c[E[:, 0]])
		c = np.where(ok, 0.5 * c + 0.5 * a2 / np.maximum(deg, 1), c)
	f = 1 - k_in * np.clip(c, 0, 0.14) + k_out * np.clip(-c, 0, 0.08)
	f = np.clip(f, 0.78, 1.05)
	ca = me.color_attributes['Col']
	if ca.domain == 'CORNER':
		buf = np.zeros(len(me.loops) * 4, dtype=np.float32)
		ca.data.foreach_get('color', buf)
		buf = buf.reshape(-1, 4)
		buf[:, :3] *= f[lv, None]
	else:
		buf = np.zeros(n * 4, dtype=np.float32)
		ca.data.foreach_get('color', buf)
		buf = buf.reshape(-1, 4)
		buf[:, :3] *= f[:, None]
	ca.data.foreach_set('color', np.clip(buf, 0, 1).ravel())
	return round(float(f.min()), 3), round(float(f.max()), 3)


# ------------------------------------------------------------------ tileable height maps

def coil_height(size=256, n=180, seed=3, r=(0.05, 0.085), rough=0.35):
	"""a field of small round coils (A's): each pixel the height of the nearest coil's dome, with a spiral ridge"""
	rng = np.random.default_rng(seed)
	C = rng.random((n, 2))
	R = rng.uniform(r[0], r[1], n)
	yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / size
	H = np.zeros((size, size))
	for (cx, cy), rr in zip(C, R):
		dx = np.abs(xx - cx)
		dy = np.abs(yy - cy)
		dx = np.minimum(dx, 1 - dx)
		dy = np.minimum(dy, 1 - dy)
		d = np.sqrt(dx * dx + dy * dy) / rr
		dome = np.clip(1 - d * d, 0, 1) ** 0.6
		ang = np.arctan2(dy, dx)
		dome *= 1 - rough * 0.5 * (1 + np.sin(ang * 2 + d * 9.0)) * (d < 1)
		H = np.maximum(H, dome)
	return H


def _noise(size, cells, seed):
	"""tileable smooth value noise in 0..1"""
	rng = np.random.default_rng(seed)
	G = rng.random((cells, cells))
	t = (np.arange(size) + 0.5) / size * cells
	i0 = np.floor(t).astype(int) % cells
	i1 = (i0 + 1) % cells
	f = t - np.floor(t)
	f = f * f * (3 - 2 * f)
	a = G[i0][:, i0] * (1 - f)[None, :] + G[i0][:, i1] * f[None, :]
	b = G[i1][:, i0] * (1 - f)[None, :] + G[i1][:, i1] * f[None, :]
	return a * (1 - f)[:, None] + b * f[:, None]


def wave_height(size=256, rows=6, seed=11):
	"""360 waves: rows of ripples (crests and troughs across the head) with the short coily grain on them"""
	yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / size
	wob = 0.06 * np.sin(2 * np.pi * (xx * 2 + 0.3)) + 0.03 * np.sin(2 * np.pi * (xx * 3 + 0.7))
	ph = (yy * rows + wob * rows) % 1.0
	rip = 0.5 + 0.5 * np.cos(2 * np.pi * ph)
	rip = rip ** 1.5
	grain = coil_height(size, 260, seed, (0.035, 0.055), 0.3)
	return np.clip(0.72 * rip + 0.28 * grain, 0, 1)


def braid_height(size=256, cols=4, rows=8):
	"""box braids / cornrows: columns of plaited segments, each a tilted dome, leaning the other way in the next half
	(the three strands' crossings), with fine strand lines along each segment"""
	yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / size
	u = xx * cols
	v = yy * rows
	cu = np.floor(u)
	fu = u - cu - 0.5
	fv = v - np.floor(v) - 0.5
	half = np.where(fu < 0, -1.0, 1.0)
	# a segment per half column: an ellipse tilted +-35 degrees
	a = np.radians(35) * half
	lx = fu - half * 0.25
	px = lx * np.cos(a) + fv * np.sin(a)
	py = -lx * np.sin(a) + fv * np.cos(a)
	d = np.sqrt((px / 0.26) ** 2 + (py / 0.55) ** 2)
	dome = np.clip(1 - d * d, 0, 1) ** 0.5
	lines = 0.85 + 0.15 * np.cos(2 * np.pi * px * 9)
	gap = smoothstep(0.5, 0.42, np.abs(fu))
	return np.clip(dome * lines * gap, 0, 1)


def loc_height(size=256, twists=6):
	"""locs: a rope's twist (ridges running round at an angle) with a fuzzy grain"""
	yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / size
	ridge = 0.5 + 0.5 * np.cos(2 * np.pi * (xx * 2 + yy * twists))
	grain = _noise(size, 32, 5) * 0.5 + _noise(size, 64, 6) * 0.5
	return np.clip(0.65 * ridge ** 1.3 + 0.35 * grain, 0, 1)


def strand_height(size=256, seed=21):
	"""straight hair (the long weave, the ponytail): fine streaks along it, a few lighter strands"""
	rng = np.random.default_rng(seed)
	yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / size
	h = np.zeros((size, size))
	for f in range(8, 40, 3):
		h += np.cos(2 * np.pi * (xx * f + rng.random() + 0.08 * np.sin(2 * np.pi * yy))) / f ** 0.5
	h = (h - h.min()) / (h.max() - h.min())
	return np.clip(0.8 * h + 0.2 * _noise(size, 16, seed + 1), 0, 1)


def satin_height(size=128):
	"""the durag's satin: long soft ripples (folds the sheen runs along)"""
	yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / size
	h = 0.5 + 0.3 * np.sin(2 * np.pi * (yy * 2 + 0.25 * np.sin(2 * np.pi * xx))) + 0.2 * np.sin(2 * np.pi * (xx * 1 + yy * 3))
	return np.clip(h, 0, 1)


def twill_height(size=128, period=8, slope=1):
	yy, xx = np.mgrid[0:size, 0:size]
	t = ((xx + slope * yy) % period) / period
	return 0.5 + 0.5 * np.cos(2 * np.pi * t)


def knit_height(size=128, cols=16, rows=16):
	yy, xx = (np.mgrid[0:size, 0:size] + 0.5) / size
	u = (xx * cols) % 1.0
	v = (yy * rows) % 1.0
	return np.cos(np.pi * (np.abs(u - 0.5) * 2 - (v - 0.5) * 0.6)) ** 2


# map name -> (file, maker, period (head-local m for 'head', metres for 'uv'), bump, cavity, space)
MAPS = {
	'coil': ('hair-coil.png', lambda: coil_height(128, 70, 7, (0.08, 0.13), 0.45), 0.03, 2.0, 0.45, 'head'),
	'fine': ('hair-fine.png', lambda: coil_height(128, 220, 5, (0.045, 0.07)), 0.012, 2.0, 0.45, 'head'),
	'wave': ('hair-wave.png', lambda: wave_height(128), 0.05, 2.0, 0.4, 'head'),
	'braid': ('hair-braid.png', lambda: braid_height(128), 0.045, 2.0, 0.45, 'head'),
	'loc': ('hair-loc.png', lambda: loc_height(128), 0.03, 2.0, 0.4, 'head'),
	'strand': ('hair-strand.png', lambda: strand_height(128), 0.04, 1.4, 0.3, 'head'),
	'satin': ('satin.png', satin_height, 0.08, 0.8, 0.0, 'head'),
	'knit': ('cloth-knit.png', lambda: knit_height(128, 16, 16), 0.02, 0.25, 0.0, 'uv'),
	'twill': ('cloth-twill.png', lambda: twill_height(128, 8), 0.012, 0.35, 0.0, 'uv'),
}
# (128 x 128 each: at the period they tile at, 4-10 texels a millimetre, more than the look editor's close-up shows;
# 256 doubled the download and took 0.3 MB of GPU memory each as RGBA with mipmaps)

# which head kit object takes which map (by name prefix, the first match; the gele is printed cloth: none)
HEAD_MAPS = [
	('hair_afro', 'coil'), ('hair_curls', 'coil'), ('hair_puff', 'coil'), ('hair_bun', 'coil'),
	('hair_slick', 'fine'), ('hair_lowcut', 'fine'), ('hair_fade', 'fine'),
	('hair_waves', 'wave'), ('hair_braids', 'braid'), ('hair_cornrows', 'braid'), ('hair_locs', 'loc'),
	('hair_long', 'strand'), ('hair_ponytail', 'strand'), ('hair_durag', 'satin'), ('beard_stubble', None), ('beard_', 'fine'),
]
# (the stubble is a shadow on the skin: with the coils' cavity it read as a full beard)
# which garments (Look keys) take a weave map
CLOTH_MAPS = {'tee': 'knit', 'polo': 'knit', 'singlet': 'knit', 'hoodie': 'knit', 'jersey': 'knit', 'gucchi': 'knit', 'joggers': 'knit',
	'jeans': 'twill', 'trousers': 'twill', 'shorts': 'twill'}


_MAP_CACHE = {}


def map_array(name):
	if name not in _MAP_CACHE:
		_MAP_CACHE[name] = np.clip(MAPS[name][1](), 0, 1)
	return _MAP_CACHE[name]


# ------------------------------------------------------------------ PNG (written here: nothing else needed)

def _png_rows(a, bpp):
	"""PNG filtering per row (the filter with the smallest sum of absolute values, as libpng's heuristic)"""
	H, Wb = a.shape
	out = bytearray()
	prev = np.zeros(Wb, dtype=np.int16)
	z = np.zeros(bpp, dtype=np.int16)
	for r in range(H):
		row = a[r].astype(np.int16)
		left = np.concatenate([z, row[:-bpp]])
		upl = np.concatenate([z, prev[:-bpp]])
		pa = np.abs(prev - upl)
		pb = np.abs(left - upl)
		pc = np.abs(left + prev - 2 * upl)
		paeth = np.where((pa <= pb) & (pa <= pc), left, np.where(pb <= pc, prev, upl))
		cands = [row, row - left, row - prev, row - ((left + prev) // 2), row - paeth]
		cands = [(c % 256).astype(np.uint8) for c in cands]
		score = [int(np.abs(c.astype(np.int16) - (c > 127) * 256).sum()) for c in cands]
		k = int(np.argmin(score))
		out.append(k)
		out += cands[k].tobytes()
		prev = row
	return bytes(out)


def png_write(path, arr):
	"""arr: uint8 (H, W) grey, (H, W, 3) RGB or (H, W, 4) RGBA, row 0 = the top of the image"""
	arr = np.ascontiguousarray(arr, dtype=np.uint8)
	H, W = arr.shape[:2]
	ch = 1 if arr.ndim == 2 else arr.shape[2]
	ctype = {1: 0, 3: 2, 4: 6}[ch]
	raw = _png_rows(arr.reshape(H, W * ch), ch)

	def chunk(t, d):
		c = struct.pack('>I', len(d)) + t + d
		return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
	data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, ctype, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
	with open(path, 'wb') as f:
		f.write(data)
	return len(data)


def to8(a):
	return np.clip(np.round(np.asarray(a) * 255), 0, 255).astype(np.uint8)


def face_png(path, rgb, alpha):
	"""the face map file: RGB as painted, alpha = 0.5 + 0.5 x the sheen mask (a browser that premultiplies alpha
	cannot band the colour); rows flipped to the file's top-first order (glTF UVs: v 0 is the top row)"""
	a = np.concatenate([rgb, (0.5 + 0.5 * alpha)[:, :, None]], axis=2)
	return png_write(path, to8(a[::-1]))


def blender_image(name, rgb, alpha=None):
	"""a packed Blender image of an array (row 0 = v 0), for the kit's own renders (lineup, proof renders)"""
	import bpy
	img = bpy.data.images.get(name)
	if img:
		bpy.data.images.remove(img)
	H, W = rgb.shape[:2]
	img = bpy.data.images.new(name, W, H, alpha=True, float_buffer=True)
	img.colorspace_settings.name = 'Non-Color'
	img.alpha_mode = 'CHANNEL_PACKED'
	px = np.ones((H, W, 4), dtype=np.float32)
	px[:, :, :3] = rgb if rgb.ndim == 3 else rgb[:, :, None]
	if alpha is not None:
		px[:, :, 3] = 0.5 + 0.5 * alpha
	img.pixels.foreach_set(px.ravel())
	img.pack()
	img.use_fake_user = True
	return img


# ------------------------------------------------------------------ the renderer's numbers (manifest['style'])

def hexlin(h):
	c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
	return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lum(h):
	r, g, b = [int(h[i:i + 2], 16) for i in (1, 3, 5)]
	return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255


def hexmix(a, b, t):
	pa = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
	pb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
	return '#' + ''.join(f'{round(x * (1 - t) + y * t):02x}' for x, y in zip(pa, pb))


SUN = hexlin('#fffaf0')
SKIN_TONES = ['#f1c7a1', '#d9a074', '#b97a4b', '#8d5524', '#6b3f1d', '#4a2a14', '#3b2314']


def tone(skin):
	"""per-tone skin numbers (A's: the paint's strength, half on the lightest tone where full drew a muzzle ring like
	stubble; the warm shadow band; the warm rim, stronger on darker tones, x1.35 of character.ts's; the sheen)"""
	l = lum(skin)
	rk = 0.05 + 0.2 * max(0.0, 0.45 - l) / 0.45
	rim = hexlin(hexmix(skin, '#ffc89a', 0.6)) * rk
	r3 = lambda a: [round(float(x), 4) for x in a]
	return {
		'paint': round(0.5 + 0.5 * float(np.clip((0.45 - l) / 0.3, 0, 1)), 4),
		'warm': [1.28, 0.93, 0.82],
		'rim': r3(rim * 1.35),
		'sheen': {'color': r3(np.array([1.0, 0.84, 0.68]) * SUN * 0.13), 'shininess': 48, 'lo': 0.3, 'hi': 0.85},
		'lip': {'mul': 1.06, 'warm': [1.2, 0.95, 0.9], 'rim': r3(rim), 'sheen': {'color': r3(np.array([1.0, 0.92, 0.88]) * SUN * 0.3), 'shininess': 28, 'lo': 0.3, 'hi': 0.7}},
	}


def parts_maps(man, head_names):
	out = {}
	for nm in sorted(head_names):
		for pre, mp in HEAD_MAPS:
			if nm.startswith(pre):
				if mp:
					out[nm] = mp
				break
	for key, mp in CLOTH_MAPS.items():
		for table in ('tops', 'bottoms'):
			for sex, nm in man.get(table, {}).get(key, {}).items():
				out[nm] = mp
	return out


def manifest_style(man, out_dir, face_maps, head_names, quant=None):
	"""writes the style's files beside the GLBs and returns manifest['style']"""
	files = {}
	for sex, (rgb, alpha) in sorted(face_maps.items()):
		fn = f'face-{sex}.png'
		files[fn] = face_png(os.path.join(out_dir, fn), rgb, alpha)
	maps = {}
	for name, (fn, make, period, bump, cav, space) in MAPS.items():
		a = map_array(name)
		files[fn] = png_write(os.path.join(out_dir, fn), to8(a[::-1]))
		maps[name] = {'file': fn, 'size': int(a.shape[0]), 'period': period, 'bump': bump, 'cavity': cav, 'space': space}
	st = {
		'name': 'A', 'kitRev': '12',
		'faceMap': {sex: f'face-{sex}.png' for sex in sorted(face_maps)},
		'face': {'size': TEX, 'neutral': NEUTRAL, 'sheenAlpha': [0.5, 0.5], 'note': 'rgb / neutral = the multiplier; sheen = clamp((a - 0.5) * 2, 0, 1)'},
		'maps': maps,
		'parts': parts_maps(man, head_names),
		'skin': {h: tone(h) for h in SKIN_TONES},
		'hair': {'mix': ['#3a2a20', 0.25], 'rim': [round(float(x), 4) for x in hexlin('#c9b49a') * 0.08]},
		'cloth': {'edge': [0.45, 1.6], 'ramp': 'soft'},
		'eyes': {'white': '#f4efe9', 'iris': '#6a3d22', 'iris_rim': '#120a06'},
		'head': {'k': HEAD_K, 'jaw': [list(JAW[0]), list(JAW[1])], 'jawBlend': list(JAW_BLEND), 'throat': [THROAT[0], THROAT[1], list(THROAT[2])], 'coverLift': COVER_LIFT},
		'bytes': files,
	}
	if quant:
		st['quant'] = quant
	return st


# ------------------------------------------------------------------ the build's style stage

def apply(man, c_head, log=print):
	"""the style stage (build.py, after the garments): the iris and lips' colours and the lids' UVs, then the head kit
	warped (A's face, the glasses following the eyes, the adult head); per body the face map painted and the UVs laid
	on the body as built, then the body and everything in its collection (clothes, the coverings, jewellery, the book)
	mapped together (body_map), the anchor moved to the shipped head's frame, the clothes' fold shading. Returns
	{sex: (rgb, alpha)} (the face maps, row 0 = v 0)"""
	import bpy
	heads = [ob for ob in c_head.objects if ob.type == 'MESH']
	paint_iris(bpy.data.objects[man['face']['eyeballs']])
	for nm in man['face']['mouths'].values():
		paint_lips(bpy.data.objects[nm])
	for nm in man['face']['eyes'].values():
		lid_uv(bpy.data.objects[nm])
	pf = bpy.data.objects.get('hair_puff_top')
	if pf is not None:
		log('style: the puff rounder and fuller, up to (mm)', round(warp_object(pf, puff_round_for(pf)) * 1000, 1))
	head_kit(heads, log=log)
	maps = {}
	for sex in ('m', 'f'):
		if sex not in man.get('body', {}):
			continue
		bob = bpy.data.objects[man['body'][sex]]
		arm = bpy.data.objects[man['rig'][sex]]
		rgb, alpha, npx = body_uv_and_map(bob, sex)
		maps[sex] = (rgb, alpha)
		blender_image(f'style_face_{sex}', rgb, alpha)
		log('style: face map', sex, 'painted px', npx)
		c = bpy.data.collections[f'kit_{sex}']
		kd, Db = body_moves(bob, sex)
		moved = {bob.name: round(warp_object(bob, lambda P, sex=sex: body_map(P, sex), None if FACE_NORMALS else (lambda P, sex=sex: body_shade_map(P, sex))) * 1000, 1)}
		# (what build.py's garments stage moved already, and the coverings fitted on the shipped body, stay)
		for ob in [ob for ob in c.objects if ob.type == 'MESH' and ob is not bob and not ob.get('style_moved')]:
			d = follow_body(ob, kd, Db)
			ob['style_moved'] = True
			if d > 1e-5:
				moved[ob.name] = round(d * 1000, 1)
		log('style: the body mapped, what is worn on it moved with it (largest move, mm)', sex, moved)
		folds = {}
		for ob in c.objects:
			if ob.type == 'MESH' and ob.name.startswith(('top_', 'bottom_', 'wrap_')):
				folds[ob.name] = cloth_folds(ob)
		log('style: fold shading', sex, folds)
		an = bpy.data.objects[man['anchor'][sex]]
		pp = arm.data.pose_position
		arm.data.pose_position = 'REST'
		bpy.context.view_layer.update()
		an.matrix_world = anchor_matrix(sex)
		bpy.context.view_layer.update()
		arm.data.pose_position = pp
		bpy.context.view_layer.update()
	for nm in MAPS:
		blender_image(f'style_map_{nm}', map_array(nm))
	man['headScale'] = round(head_frame('m')[1], 4)
	return maps
