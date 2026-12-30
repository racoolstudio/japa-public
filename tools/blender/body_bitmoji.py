"""
Bitmoji body, built beside the production kit.

`build.py --body bitmoji` installs these proportions onto the `body` module for that process only and
writes the kit to `.qa/bitmoji/kit`. `body.py` and `static/models/characters/` stay the production body.

Bigger head (about 4.5 heads tall), a rounder torso and slightly thicker limbs. The legs, ankles and
feet stay on the production measurements: `foot()` and the skin-region cut are in absolute metres, and
moving them drops the foot out of the mesh the clothes are fitted to. Joint names match the production
rig, so garments, the hijab solve and the clips are regenerated against this field. Style A's adult-head
shrink is off (HEAD_K = 1); the bigger eyes and fuller lips still run.
"""
import os
import numpy as np
from sdf import Model, sphere, ellipsoid, round_cone, capsule, halfspace
from body import V, head_model, hand, foot

HEAD_SCALE = 1.28
ARM_ANGLE = np.radians(35.0)


def skeleton(sex):
	"""production joints, with the head larger and the shoulders dropped to meet it"""
	m = sex == 'm'
	s = {}
	s['height'] = 1.68 if m else 1.60
	s['head_scale'] = HEAD_SCALE
	s['head_z'] = s['height'] - 0.145 * HEAD_SCALE
	hz = s['head_z']
	# legs match the production body so the feet, the knee loops and the shoe collars land where they do there
	s['hips'] = V(0, 0.01, 0.95 if m else 0.90)
	s['spine'] = V(0, 0.012, 1.04 if m else 0.98)
	s['chest'] = V(0, 0.01, 1.16 if m else 1.09)
	s['neck'] = V(0, 0.015, hz - 0.17)
	s['head'] = V(0, 0.012, hz - 0.075 * HEAD_SCALE)
	s['head_top'] = V(0, 0.012, hz + 0.145 * HEAD_SCALE)
	sh = V(0.20, 0.006, 1.24) if m else V(0.172, 0.005, 1.16)
	s['clav'] = V(0.038, -0.005, sh[2] + 0.02)
	s['shoulder'] = sh
	d = V(np.sin(ARM_ANGLE), 0, -np.cos(ARM_ANGLE))
	s['arm_dir'] = d
	ua, fa, ha = (0.27, 0.24, 0.185) if m else (0.25, 0.22, 0.168)
	s['elbow'] = sh + ua * d
	s['wrist'] = s['elbow'] + fa * d
	s['hand_tip'] = s['wrist'] + ha * d
	s['hip'] = V(0.092, 0.005, 0.90) if m else V(0.094, 0.005, 0.85)
	s['knee'] = V(0.085, 0.0, 0.485) if m else V(0.082, 0.0, 0.46)
	s['ankle'] = V(0.082, 0.012, 0.085) if m else V(0.078, 0.012, 0.08)
	s['toe'] = V(0.088, -0.15, 0.03) if m else V(0.082, -0.135, 0.028)
	s['hand_scale'] = 1.08 if m else 0.98
	s['foot_scale'] = 1.0 if m else 0.92
	return s


def body_model(sex, head=True, legacy_head=False, sockets=True, head_at=None):
	"""this body's own field. `legacy_head` is accepted and ignored: clothes are fitted here, not to the production field"""
	m = sex == 'm'
	s = skeleton(sex)
	M = Model()
	hz = s['head_z']
	if head:
		ho, hs = head_at if head_at is not None else (V(0, 0, hz), HEAD_SCALE)
		M.extend(head_model(fem=not m, sockets=sockets).transformed(ho, hs))
	M.add(round_cone(s['neck'] + V(0, 0, -0.02), V(0, 0.014, hz - 0.075 * HEAD_SCALE), 0.062 if m else 0.050, 0.056 if m else 0.046), 0.032)
	sh = s['shoulder']
	if m:
		M.add(ellipsoid(V(0, 0.008, 1.16), (0.168, 0.116, 0.155)), 0.05)
		M.add(capsule(V(-0.175, 0.012, sh[2]), V(0.175, 0.012, sh[2]), 0.055), 0.06)
		for x in (-1, 1):
			M.add(sphere(V(x * sh[0], 0.004, sh[2]), 0.058), 0.04)
			M.add(ellipsoid(V(x * 0.068, -0.06, 1.20), (0.076, 0.046, 0.058)), 0.04)
		M.add(ellipsoid(V(0, 0.002, 1.04), (0.148, 0.108, 0.13)), 0.07)
		M.add(ellipsoid(V(0, 0.014, 0.93), (0.168, 0.112, 0.12)), 0.06)
		for x in (-1, 1):
			M.add(ellipsoid(V(x * 0.074, 0.052, 0.875), (0.082, 0.066, 0.09)), 0.04)
	else:
		M.add(ellipsoid(V(0, 0.01, 1.10), (0.136, 0.10, 0.145)), 0.05)
		M.add(capsule(V(-0.148, 0.012, sh[2]), V(0.148, 0.012, sh[2]), 0.044), 0.06)
		for x in (-1, 1):
			M.add(sphere(V(x * sh[0], 0.004, sh[2]), 0.048), 0.035)
			M.add(ellipsoid(V(x * 0.06, -0.068, 1.08), (0.068, 0.062, 0.06)), 0.03)
		M.add(ellipsoid(V(0, 0.004, 0.98), (0.112, 0.088, 0.12)), 0.07)
		M.add(ellipsoid(V(0, 0.016, 0.872), (0.176, 0.114, 0.12)), 0.06)
		for x in (-1, 1):
			M.add(ellipsoid(V(x * 0.08, 0.058, 0.83), (0.086, 0.072, 0.09)), 0.04)
	for x in (-1, 1):
		X = V(x, 1, 1)
		shj, el, wr = s['shoulder'] * X, s['elbow'] * X, s['wrist'] * X
		ra = (0.052, 0.041, 0.029) if m else (0.044, 0.034, 0.024)
		M.add(round_cone(shj, el, ra[0], ra[1]), 0.03)
		d = (wr - el) / np.linalg.norm(wr - el)
		dr = d * X
		n = np.cross(dr, V(0, 1, 0)) * X
		n /= np.linalg.norm(n)
		M.add(round_cone(el, wr, ra[1], ra[2], squash=(n, 0.82)), 0.02)
		hand(M, wr, d, n, x, s['hand_scale'])
	for x in (-1, 1):
		X = V(x, 1, 1)
		hp, kn, an = s['hip'] * X, s['knee'] * X, s['ankle'] * X
		rt = (0.084, 0.054, 0.034) if m else (0.086, 0.052, 0.032)
		M.add(round_cone(hp, kn, rt[0], rt[1]), 0.04)
		M.add(ellipsoid(V(x * 0.094, -0.016, 0.70 if m else 0.665), (0.064, 0.058, 0.15)), 0.04)
		M.add(sphere(kn + V(0, -0.004, 0), rt[1]), 0.02)
		M.add(round_cone(kn, an, rt[1], rt[2]), 0.03)
		M.add(ellipsoid(V(x * 0.088, 0.028, 0.365 if m else 0.345), (0.048, 0.048, 0.09) if m else (0.044, 0.044, 0.084)), 0.04)
		foot(M, an, x, s['foot_scale'])
	M.sub(halfspace(V(0, 0, 0), V(0, 0, 1), V(-0.3, -0.3, -0.1), V(0.3, 0.2, 0.0)), 0.004)
	return M


def install():
	"""point the production modules at this body for the rest of the process, and keep its mesh cache apart"""
	import body
	import people
	import style
	body.HEAD_SCALE = HEAD_SCALE
	body.skeleton = skeleton
	body.body_model = body_model
	style.HEAD_K = 1.0
	style.LC = style._joint()
	people.CACHE = os.path.normpath(os.path.join(people.HERE, '..', '..', '.qa', 'bitmoji', 'cache'))
	blob = open(os.path.join(people.HERE, 'body_bitmoji.py'), 'rb').read()
	orig = people.src_hash

	def src_hash(*extra):
		return orig('bitmoji-body', blob, *extra)

	people.src_hash = src_hash
