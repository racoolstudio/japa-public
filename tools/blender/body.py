"""
Body and head definitions: joint positions (shared with the armature) and the signed distance
models of the two bodies. Units are metres, Blender axes: Z up, the figure faces -Y.

The head is the same for both bodies (so every hairstyle, hat, eye, brow and mouth fits both); it
is built in head-local coordinates (origin between the ears at eye height) and placed on each body
at HEAD_Z. A woman's head only differs below the mouth (a softer jaw) and in the lashes.
"""
import numpy as np
from sdf import (Model, sphere, ellipsoid, round_cone, capsule, rbox, halfspace, rot_x, rot_y, rot_z, smin)

ARM_ANGLE = np.radians(35.0)  # rest pose: arms 35 degrees out from vertical (A-pose)
HEAD_SCALE = 1.1  # the head-local model is built at 1.0 and worn at this size (a friendly, big head)


def V(*a):
	return np.array(a, dtype=np.float64)


# ------------------------------------------------------------------ skeleton

def skeleton(sex):
	"""joint positions for one body (right side = +x; the left side mirrors)"""
	m = sex == 'm'
	s = {}
	s['height'] = 1.72 if m else 1.64
	s['head_z'] = s['height'] - 0.145 * HEAD_SCALE  # head-local origin
	s['head_scale'] = HEAD_SCALE
	hz = s['head_z']
	s['hips'] = V(0, 0.01, 0.95 if m else 0.90)
	s['spine'] = V(0, 0.012, 1.06 if m else 1.00)
	s['chest'] = V(0, 0.01, 1.20 if m else 1.13)
	s['neck'] = V(0, 0.015, 1.385 if m else 1.305)
	s['head'] = V(0, 0.012, hz - 0.075 * HEAD_SCALE)
	s['head_top'] = V(0, 0.012, hz + 0.145 * HEAD_SCALE)
	sh = V(0.19, 0.005, 1.325) if m else V(0.168, 0.005, 1.252)
	s['clav'] = V(0.035, -0.005, sh[2] + 0.025)  # shoulder (clavicle) bone head
	s['shoulder'] = sh
	d = V(np.sin(ARM_ANGLE), 0, -np.cos(ARM_ANGLE))
	s['arm_dir'] = d
	ua, fa, ha = (0.28, 0.25, 0.185) if m else (0.26, 0.23, 0.168)
	s['elbow'] = sh + ua * d
	s['wrist'] = s['elbow'] + fa * d
	s['hand_tip'] = s['wrist'] + ha * d
	s['hip'] = V(0.088, 0.005, 0.90) if m else V(0.09, 0.005, 0.85)
	s['knee'] = V(0.085, 0.0, 0.485) if m else V(0.082, 0.0, 0.46)
	s['ankle'] = V(0.082, 0.012, 0.085) if m else V(0.078, 0.012, 0.08)
	s['toe'] = V(0.088, -0.15, 0.03) if m else V(0.082, -0.135, 0.028)
	s['hand_scale'] = 1.0 if m else 0.9
	s['foot_scale'] = 1.0 if m else 0.92
	return s


def mirror(p):
	return V(-p[0], p[1], p[2])


# ------------------------------------------------------------------ head (head-local)

EYE = V(0.041, -0.0765, 0.002)   # right eyeball centre (mirror for the left)
EYE_R = 0.0175
MOUTH = V(0.0, -0.103, -0.079)  # front of the muzzle where the lips sit
NOSE_TIP = V(0.0, -0.116, -0.042)


def head_model_v1(o=V(0, 0, 0), fem=False, parts='all'):
	"""the 10 Oct head (KIT_REV 5-6), kept only to decimate the body exactly as before (people.build_body): its
	features were small primitives blended over 1-3 cm, each leaving a concave ring (the lumpy cheeks, the jaw line,
	the dark rings round the eyes; .qa/sim/E2 step 1). head_model is the shipped head."""
	O = np.asarray(o, dtype=np.float64)
	M = Model()
	P = lambda *a: V(*a) + O
	# skull and face mass
	M.add(ellipsoid(P(0, 0.012, 0.02), (0.094, 0.112, 0.125)))
	M.add(ellipsoid(P(0, -0.022, -0.05), (0.079 if not fem else 0.075, 0.078, 0.09)), 0.04)
	if parts == 'cranium':
		return M
	# cheeks
	for s in (-1, 1):
		M.add(ellipsoid(P(s * 0.05, -0.066, -0.042), (0.032, 0.027, 0.028)), 0.03)
	# jaw line and chin
	if not fem:
		for s in (-1, 1):
			M.add(capsule(P(s * 0.068, 0.02, -0.072), P(s * 0.028, -0.058, -0.118), 0.015), 0.025)
	M.add(sphere(P(0, -0.068, -0.119), 0.019 if not fem else 0.017), 0.03)
	# brow ridge (soft)
	M.add(capsule(P(-0.05, -0.088, 0.033), P(0.05, -0.088, 0.033), 0.012 if not fem else 0.010), 0.03)
	if parts == 'scalp':
		return M
	# eye sockets: the eyeballs sit in these
	for s in (-1, 1):
		e = EYE * V(s, 1, 1)
		M.sub(ellipsoid(P(e[0], e[1] - 0.006, e[2] + 0.001), (EYE_R + 0.0055, EYE_R - 0.003, EYE_R + 0.0035)), 0.005)
	# nose: bridge, tip, wings, nostrils
	M.add(round_cone(P(0, -0.09, 0.008), P(0, -0.108, -0.032), 0.0068, 0.0105), 0.012)
	M.add(sphere(P(*NOSE_TIP), 0.0128), 0.01)
	for s in (-1, 1):
		M.add(sphere(P(s * 0.0175, -0.1025, -0.047), 0.0115), 0.009)
	for s in (-1, 1):
		M.sub(ellipsoid(P(s * 0.0092, -0.109, -0.0555), (0.0045, 0.0055, 0.003)), 0.002)
	# muzzle under the lips
	M.add(ellipsoid(P(0, -0.076, -0.08), (0.038, 0.027, 0.028)), 0.02)
	# ears: an angled shell with a hollow
	for s in (-1, 1):
		R = rot_z(s * np.radians(-18)) @ rot_x(np.radians(-6))
		M.add(ellipsoid(P(s * 0.093, 0.014, -0.012), (0.012, 0.02, 0.031), R), 0.006)
		M.sub(ellipsoid(P(s * 0.1, 0.01, -0.016), (0.0055, 0.011, 0.016), R), 0.003)
	return M


def head_model(o=V(0, 0, 0), fem=False, parts='all', sockets=True):
	"""the head in head-local space shifted by o: a smooth stylised head (KIT_REV 7). The skull and the face mass
	are the 10 Oct ones (every hairstyle and hat is fitted to them); on them the features are few and soft: full
	cheeks low under the eyes, the man's lower face a little wider (no jaw-line capsules: they drew an angular jaw
	with a crease under the cheeks), a round chin, a soft brow, a small button nose (no nostril holes), the muzzle
	under the lips, all blended over 1.2-4.5 cm so no fillet shows as a dent, and the eye sockets cut last (the wide
	blends would fill them and cover the eyes). parts='cranium' gives the skull and face mass, 'scalp' adds the
	cheeks, lower face, chin and brow (the surface the hair is fitted to). sockets=False leaves the eye sockets out:
	the face as if they were not there, whose normals the skin round the eyes and the lids are shaded with (the
	sockets' bowls, lit as they are, drew a light patch under each eye and a dark one over it)."""
	O = np.asarray(o, dtype=np.float64)
	M = Model()
	P = lambda *a: V(*a) + O
	# skull and face mass
	M.add(ellipsoid(P(0, 0.012, 0.02), (0.094, 0.112, 0.125)))
	M.add(ellipsoid(P(0, -0.022, -0.05), (0.079 if not fem else 0.075, 0.078, 0.09)), 0.04)
	if parts == 'cranium':
		return M
	# full cheeks, low under the eyes (higher or wider, their blend came up over the lower lids)
	for s in (-1, 1):
		M.add(ellipsoid(P(s * 0.048, -0.058, -0.048), (0.033, 0.028, 0.03)), 0.035)
	# the man's lower face, a little wider and squarer, blended wide
	if not fem:
		M.add(ellipsoid(P(0, -0.032, -0.086), (0.066, 0.058, 0.04)), 0.04)
	M.add(sphere(P(0, -0.064, -0.116), 0.02 if not fem else 0.018), 0.04)
	# brow (soft)
	M.add(capsule(P(-0.045, -0.085, 0.034), P(0.045, -0.085, 0.034), 0.0105 if not fem else 0.009), 0.028)
	if parts == 'scalp':
		return M
	# nose: a small soft button (bridge from under the eyes, tip, wings)
	M.add(round_cone(P(0, -0.093, -0.006), P(0, -0.105, -0.03), 0.0058, 0.0092), 0.014)
	M.add(sphere(P(0, -0.1135, -0.042), 0.0115), 0.015)
	for s in (-1, 1):
		M.add(sphere(P(s * 0.0155, -0.0995, -0.046), 0.0105), 0.012)
	# muzzle under the lips
	M.add(ellipsoid(P(0, -0.074, -0.08), (0.04, 0.028, 0.03)), 0.035)
	# ears: an angled shell with a hollow
	for s in (-1, 1):
		R = rot_z(s * np.radians(-18)) @ rot_x(np.radians(-6))
		M.add(ellipsoid(P(s * 0.093, 0.014, -0.012), (0.012, 0.02, 0.031), R), 0.01)
		M.sub(ellipsoid(P(s * 0.1, 0.01, -0.016), (0.0055, 0.011, 0.016), R), 0.004)
	if not sockets:
		return M
	# eye sockets, last: the eyeballs sit in these
	for s in (-1, 1):
		e = EYE * V(s, 1, 1)
		M.sub(ellipsoid(P(e[0], e[1] - 0.006, e[2] + 0.001), (EYE_R + 0.0055, EYE_R - 0.003, EYE_R + 0.0035)), 0.006)
	return M


# ------------------------------------------------------------------ body

def body_model(sex, head=True, legacy_head=False, sockets=True, head_at=None):
	"""legacy_head: with the 10 Oct head (head_model_v1), the field the body is decimated on (people.build_body);
	sockets=False: the shipped head without its eye sockets (head_model); head_at: (origin, scale) the head-local
	model is worn at instead of the build frame's (KIT_REV 12: the adult head's, style.head_frame, for the coverings)"""
	m = sex == 'm'
	s = skeleton(sex)
	M = Model()
	hz = s['head_z']
	if head:
		ho, hs = head_at if head_at is not None else (V(0, 0, hz), HEAD_SCALE)
		M.extend((head_model_v1(fem=not m) if legacy_head else head_model(fem=not m, sockets=sockets)).transformed(ho, hs))
	# neck (KIT_REV 8: the woman's slimmer)
	M.add(round_cone(s['neck'] + V(0, 0, -0.03), V(0, 0.014, hz - 0.075 * HEAD_SCALE), 0.056 if m else 0.0445, 0.05 if m else 0.0415), 0.03)
	# torso (KIT_REV 8: the two bodies told apart at a glance by hers: his is KIT_REV 7's (broader rounder shoulders
	# folded the agbada, the hoodie and the senator more in cheer and seated, and his joggers seated, in fitstats);
	# her shoulders narrower and rounder, a fuller bust and a narrow waist (her hips and seat KIT_REV 7's: wider and
	# fuller, every bottom's seated lap folded more, the skirt 34 -> 46, the shorts 41 -> 49). KIT_REV 7's
	# torsos differed by a few millimetres and, under a loose top, read as the same body)
	if m:
		M.add(ellipsoid(V(0, 0.006, 1.215), (0.152, 0.104, 0.17)), 0.05)
		M.add(capsule(V(-0.165, 0.012, 1.34), V(0.165, 0.012, 1.34), 0.05), 0.06)
		for x in (-1, 1):
			M.add(sphere(V(x * 0.19, 0.004, 1.318), 0.053), 0.04)
			M.add(ellipsoid(V(x * 0.062, -0.058, 1.25), (0.07, 0.04, 0.056)), 0.04)
		M.add(ellipsoid(V(0, 0.0, 1.06), (0.136, 0.095, 0.14)), 0.07)
		M.add(ellipsoid(V(0, 0.012, 0.93), (0.152, 0.1, 0.12)), 0.06)
		for x in (-1, 1):
			M.add(ellipsoid(V(x * 0.068, 0.05, 0.875), (0.074, 0.06, 0.085)), 0.04)
	else:
		M.add(ellipsoid(V(0, 0.008, 1.14), (0.124, 0.09, 0.15)), 0.05)
		M.add(capsule(V(-0.14, 0.012, 1.268), V(0.14, 0.012, 1.268), 0.04), 0.06)
		for x in (-1, 1):
			M.add(sphere(V(x * 0.165, 0.004, 1.246), 0.043), 0.035)
			M.add(ellipsoid(V(x * 0.056, -0.065, 1.122), (0.061, 0.058, 0.059)), 0.03)
		M.add(ellipsoid(V(0, 0.002, 0.995), (0.104, 0.08, 0.13)), 0.07)
		M.add(ellipsoid(V(0, 0.014, 0.872), (0.163, 0.104, 0.12)), 0.06)
		for x in (-1, 1):
			M.add(ellipsoid(V(x * 0.074, 0.056, 0.83), (0.08, 0.066, 0.088)), 0.04)
	# arms and hands
	for x in (-1, 1):
		X = V(x, 1, 1)
		sh, el, wr = s['shoulder'] * X, s['elbow'] * X, s['wrist'] * X
		ra = (0.047, 0.037, 0.026) if m else (0.04, 0.031, 0.022)
		M.add(round_cone(sh, el, ra[0], ra[1]), 0.03)
		d = (wr - el) / np.linalg.norm(wr - el)
		y = V(0, 1, 0)
		dr = d * X  # the right-hand frame, mirrored back for the left
		n = np.cross(dr, y) * X  # back of the hand
		n /= np.linalg.norm(n)
		M.add(round_cone(el, wr, ra[1], ra[2], squash=(n, 0.82)), 0.02)
		hand(M, wr, d, n, x, s['hand_scale'])
	# legs and feet
	for x in (-1, 1):
		X = V(x, 1, 1)
		hp, kn, an = s['hip'] * X, s['knee'] * X, s['ankle'] * X
		rt = (0.077, 0.05, 0.032) if m else (0.08, 0.048, 0.03)
		M.add(round_cone(hp, kn, rt[0], rt[1]), 0.04)
		M.add(ellipsoid(V(x * 0.09, -0.018, 0.70 if m else 0.665), (0.058, 0.054, 0.15)), 0.04)
		M.add(sphere(kn + V(0, -0.004, 0), rt[1] * 1.0), 0.02)
		M.add(round_cone(kn, an, rt[1], rt[2]), 0.03)
		M.add(ellipsoid(V(x * 0.086, 0.028, 0.365 if m else 0.345), (0.044, 0.044, 0.088) if m else (0.04, 0.041, 0.082)), 0.04)
		foot(M, an, x, s['foot_scale'])
	# flat soles
	M.sub(halfspace(V(0, 0, 0), V(0, 0, 1), V(-0.3, -0.3, -0.1), V(0.3, 0.2, 0.0)), 0.004)
	return M


# the fingers (offset across the hand, length) from the index (beside the thumb) to the little finger, held together
# with a little curl (FINGER_CURL at the knuckle, 2.2 times that at the middle joint). KIT_REV 9 rigs them (rig: Index_*
# for the index, Fingers_* for the other three) and parts the index from the middle finger in the mesh
# (people.part_index): the field is KIT_REV 8's, so the body's decimation, and every garment fitted to it, stays as it was
# (the index set apart in the field changed the whole body's decimation: 830 of 1880 vertices outside the hands moved)
FINGERS = ((-0.026, 0.072), (-0.0088, 0.08), (0.0088, 0.075), (0.025, 0.06))
FINGER_CURL = np.radians(21)


def finger_chain(wr, d, n, sc, i):
	"""finger i's base (knuckle), middle joint and tip for a hand at the wrist wr pointing along d with its back to n"""
	y = V(0, 1, 0)
	off, L = FINGERS[i]
	knuck = wr + d * 0.094 * sc
	base = knuck + y * off * sc - n * 0.002
	mid = base + (d * np.cos(FINGER_CURL) - n * np.sin(FINGER_CURL)) * L * 0.55 * sc
	tip = mid + (d * np.cos(FINGER_CURL * 2.2) - n * np.sin(FINGER_CURL * 2.2)) * L * 0.45 * sc
	return base, mid, tip


def hand_frame(s, side=1):
	"""the rest hand's wrist, direction along it and back normal for the +x side (side=1) or the -x side"""
	X = V(side, 1, 1)
	el, wr = s['elbow'] * X, s['wrist'] * X
	d = (wr - el) / np.linalg.norm(wr - el)
	n = np.cross(d * X, V(0, 1, 0)) * X
	return wr, d, n / np.linalg.norm(n)


def hand(M, wr, d, n, x, sc):
	"""palm, four fingers held together with a little curl, and a thumb"""
	y = V(0, 1, 0)
	R = np.stack([y, d, n], axis=1)
	M.add(rbox(wr + d * 0.048 * sc - n * 0.003, V(0.04, 0.048, 0.0155) * sc, 0.013 * sc, R), 0.014)
	for i in range(4):
		base, mid, tip = finger_chain(wr, d, n, sc, i)
		M.add(round_cone(base, mid, 0.0098 * sc, 0.0088 * sc), 0.004)
		M.add(round_cone(mid, tip, 0.0088 * sc, 0.0078 * sc), 0.003)
	tb = wr + d * 0.022 * sc - y * 0.028 * sc - n * 0.006 * sc
	tm = tb + (d * 0.6 - y * 0.55 - n * 0.45) / np.linalg.norm(V(0.6, 0.55, 0.45)) * 0.041 * sc
	tt = tm + (d * 0.8 - y * 0.15 - n * 0.5) / np.linalg.norm(V(0.8, 0.15, 0.5)) * 0.031 * sc
	M.add(round_cone(tb, tm, 0.0135 * sc, 0.0108 * sc), 0.01)
	M.add(round_cone(tm, tt, 0.0108 * sc, 0.0088 * sc), 0.004)


def foot(M, an, x, sc):
	X = V(x, 1, 1)
	M.add(sphere(V(an[0], 0.034 * sc, 0.046 * sc), 0.043 * sc), 0.03)
	M.add(round_cone(V(an[0], 0.02 * sc, 0.052 * sc), V(an[0] + x * 0.006, -0.13 * sc, 0.032 * sc), 0.041 * sc, 0.031 * sc, squash=(V(0, 0, 1), 0.8)), 0.03)
	M.add(ellipsoid(V(an[0] + x * 0.008, -0.152 * sc, 0.026 * sc), V(0.043, 0.042, 0.026) * sc), 0.02)


def smoothstep(e0, e1, x):
	t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
	return t * t * (3 - 2 * t)


def face_field(P, kind):
	"""face-shape morphs as a displacement field in head-local space (applied to the head and to
	every part that sits on it). Round is the base; oval narrows the jaw and lengthens the chin;
	square widens the jaw angle and flattens the chin. Nothing above the eyes moves, so hair and
	hats need no morphs."""
	P = np.asarray(P, dtype=np.float64)
	x, y, z = P[:, 0], P[:, 1], P[:, 2]
	wz = smoothstep(0.012, -0.075, z)
	wy = smoothstep(0.07, -0.01, y)
	wn = smoothstep(-0.2, -0.145, z)
	w = wz * wy * wn
	D = np.zeros_like(P)
	front = smoothstep(0.045, 0.0, np.abs(x)) * smoothstep(-0.02, -0.06, y)
	if kind == 'oval':
		D[:, 0] = -0.10 * x * w
		chin = smoothstep(-0.075, -0.135, z) * front
		D[:, 2] = -0.009 * chin * wn
		D[:, 1] = -0.002 * chin
	elif kind == 'square':
		jaw = np.exp(-((z + 0.095) / 0.035) ** 2)
		D[:, 0] = (0.06 * w + 0.07 * jaw * wy * wn) * x
		chin = smoothstep(-0.09, -0.135, z) * front
		D[:, 2] = 0.004 * chin
		D[:, 0] += 0.25 * x * chin * smoothstep(0.03, 0.0, np.abs(x))
	return D
