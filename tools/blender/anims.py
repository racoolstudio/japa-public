"""
Animations on the shared armature, keyed every frame from small pose functions (loopable: the
last frame equals the first). 24 fps. Rotations are written as "about a world axis, relative to
the rest pose" (rig.world_rot), so the same code poses both bodies.

  idle   3.0 s  breathing, a slow weight shift, a glance round
  walk   1.0 s  two steps
  run    0.667 s
  wave   2.0 s  right hand up, forearm waving
  sit    2.0 s  seated (hips at chair height), hands on thighs, breathing
  dance  2.0 s  owambe two-step: side steps on the beat, bounce, arms swaying, hands turning
  shiver 1.0 s  arms hugging the chest, shoulders up, trembling
  cheer  2.0 s  both arms up, two little hops ("visa granted")

The sim's clips (docs/SIM-SPEC.md §4.1), posed with the same world-axis rotations plus a small two-bone IK
(arms and legs) so hands land on a desk, a bar, handlebars or the mouth and planted feet never slide:

  sleep   4.0 s  on the back (pose 'lie'), slow breathing, the head turned 10 degrees
  wake    1.6 s  once: from sleep's first frame, arms stretch up and back, the back arches, settles back to it
  sitEat  2.0 s  sit's seat; right hand from the table to the mouth and back, left hand on the table
  sitType 2.0 s  sit's seat; both hands on the desk, alternating taps, small nods at a screen
  talk    3.0 s  standing; the hands gesture in turn, head nods, weight shift
  pray    4.0 s  kneeling (pose 'kneel'), hands together at the chest, a slow 25 degree bow and back
  lift    2.0 s  standing; both hands press a bar from the shoulders to overhead and back
  browse  3.0 s  standing; the head turns left and right, the right hand reaches forward at chest height
  ride    1.0 s  astride a saddle (pose 'astride'), hands on the handlebars, a small bounce
  cook    2.0 s  standing; the right hand stirs a circle at waist height, the left holds a pot handle

Worship (update 3, KIT_REV 8 and 9; docs/SIM-SPEC.md §4.1): salah (one rak'ah, once), salahSit (the tashahhud), praise
(standing, hands raised), khutbah (the imam at the minbar), readSeated (cross-legged on the floor, a book open in both
hands: the kit's book prop rides on the left hand) and sing (a choir: sway and clap). The fingers (rig.FINGER_BONES:
the index and the other three) are posed only where a clip says so (`fingers`): the tashahhud's pointing index, talk's
and khutbah's raised index, the book's grip, the clap.

Work (KIT_REV 11, docs/WORK-SPEC.md §9.1): carry, carryWalk, handOver (once) and write; the carton and the clipboard ride on
the chest and the hands are put on them every frame (holds() writes where, for the game's props).

The furniture they need is measured on the posed body at build time (measure(): the seat, the bed, the
kneel, the saddle, the palm's grip point), kept on the armature (`japa_pose`) and written to the manifest.
Seat contract: the desk / table top is at seat.y + 0.27 and its front edge seat.depth + 0.05 in front of
the root; the seated clips share sit's legs and hips exactly.
"""
import json
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
import body
import rig

FPS = 24
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
_c, _s = float(np.cos(body.ARM_ANGLE)), float(np.sin(body.ARM_ANGLE))
# elbow / wrist hinge axes in the A-pose rest: a positive angle bends the forearm forwards
HINGE = {'L': (-_c, 0.0, -_s), 'R': (-_c, 0.0, _s)}
TAU = 2 * np.pi


def S(x):
	return np.sin(x)


def C(x):
	return np.cos(x)


def bump(t, a, b):
	"""0 outside [a,b], a smooth hump inside"""
	if t < a or t > b:
		return 0.0
	return float(np.sin(np.pi * (t - a) / (b - a)) ** 2)


class Pose:
	def __init__(self):
		self.rot = {}  # bone -> list of (axis, deg) applied in order
		self.loc = np.zeros(3)  # hips offset in world metres

	def r(self, bone, axis, deg):
		self.rot.setdefault(bone, []).append((axis, float(deg)))
		return self


def arms_down(p, spread=8.0):
	"""from the A-pose (35 degrees) down to `spread` degrees off vertical"""
	a = np.degrees(body.ARM_ANGLE) - spread
	p.r('UpperArm_L', Y, a).r('UpperArm_R', Y, -a)
	return p


# ------------------------------------------------------------------ clips (t in [0,1))

def idle(t, s):
	p = Pose()
	ph = TAU * t
	br = S(ph * 2)  # two breaths per loop
	w = S(ph)  # one weight shift
	arms_down(p, 8 + 0.8 * br)
	# (no sideways sway of the root: carried 1.1 cm each way with the weight shift, the planted feet slid 2 cm on
	# the floor; re-solved by IK, the knees bent otherwise and a long wrapper's hull with them, folding at the shins)
	p.loc[:] = (0.0, 0.0, -0.004 - 0.002 * (1 - C(ph * 2)) * 0.5)
	p.r('Hips', Y, 1.6 * w)
	p.r('UpperLeg_L', Y, -1.6 * w).r('UpperLeg_R', Y, -1.6 * w)
	p.r('UpperLeg_L', X, -2 - 1.5 * max(0, -w)).r('LowerLeg_L', X, 3 + 3.5 * max(0, -w))
	p.r('UpperLeg_R', X, -2 - 1.5 * max(0, w)).r('LowerLeg_R', X, 3 + 3.5 * max(0, w))
	p.r('Foot_L', X, -1 - 2 * max(0, -w)).r('Foot_R', X, -1 - 2 * max(0, w))
	p.r('Spine', Y, -1.2 * w).r('Spine', X, 1.0 + 0.6 * br)
	p.r('Chest', X, -1.4 * br).r('Chest', Y, -0.6 * w)
	p.r('Shoulder_L', Y, -1.0 * br).r('Shoulder_R', Y, 1.0 * br)
	p.r('Neck', X, 2 + 0.5 * br)
	p.r('Head', Z, 7 * S(ph + 0.8) * bump(t, 0.15, 0.85)).r('Head', X, -1.5 + 1.5 * S(ph * 2 + 1)).r('Head', Y, 1.2 * w)
	for side, sg in (('L', 1), ('R', -1)):
		p.r(f'UpperArm_{side}', X, 2 + 1.5 * S(ph + (0 if sg > 0 else 1.5)))
		p.r(f'LowerArm_{side}', HINGE[side], 12 + 2 * br)
		p.r(f'Hand_{side}', HINGE[side], 6)
	return p


def walk(t, s):
	p = Pose()
	ph = TAU * t
	sw = 26
	for side, sg, off in (('L', 1, 0.0), ('R', -1, np.pi)):
		a = ph + off
		thigh = -sw * S(a)
		swing = max(0.0, C(a - 0.25))
		knee = 6 + 46 * swing ** 1.6 + 8 * max(0.0, -C(a - 0.2)) * 0.5
		push = max(0.0, S(a - 0.4) * -1)
		foot = -(thigh + knee) * 0.75 + 16 * push ** 2 - 6 * swing
		p.r(f'UpperLeg_{side}', X, thigh).r(f'LowerLeg_{side}', X, knee).r(f'Foot_{side}', X, foot)
		p.r(f'UpperLeg_{side}', Z, -3 * sg)
	arms_down(p, 7)
	for side, sg, off in (('L', 1, 0.0), ('R', -1, np.pi)):
		a = ph + off
		p.r(f'UpperArm_{side}', X, 20 * S(a))
		p.r(f'LowerArm_{side}', HINGE[side], 18 + 14 * max(0.0, -S(a)))
		p.r(f'Hand_{side}', HINGE[side], 6)
	p.loc[:] = (0.0, 0.0, 0.013 * C(2 * ph) - 0.016)
	p.r('Hips', Z, 7 * S(ph)).r('Hips', Y, 2.5 * C(2 * ph) * 0 + 3 * S(ph + np.pi / 2) * 0.4)
	p.r('Spine', X, 3).r('Chest', Z, -9 * S(ph)).r('Chest', X, 1.5 * C(2 * ph))
	p.r('Neck', Z, 2 * S(ph)).r('Head', X, -1 + 1.2 * C(2 * ph))
	return p


def run(t, s):
	p = Pose()
	ph = TAU * t
	for side, off in (('L', 0.0), ('R', np.pi)):
		a = ph + off
		thigh = -40 * S(a) - 8
		swing = max(0.0, C(a - 0.35))
		knee = 18 + 92 * swing ** 1.3
		foot = -(thigh + knee) * 0.55 + 22 * max(0.0, -S(a - 0.5)) ** 2
		p.r(f'UpperLeg_{side}', X, thigh).r(f'LowerLeg_{side}', X, knee).r(f'Foot_{side}', X, foot)
	arms_down(p, 12)
	for side, off in (('L', 0.0), ('R', np.pi)):
		a = ph + off
		p.r(f'UpperArm_{side}', X, 38 * S(a) - 6)
		p.r(f'LowerArm_{side}', HINGE[side], 82 + 12 * max(0.0, -S(a)))
		p.r(f'Hand_{side}', HINGE[side], 10)
	p.loc[:] = (0.0, 0.0, 0.03 * abs(C(ph)) - 0.045)
	p.r('Hips', Z, 9 * S(ph)).r('Spine', X, 9).r('Chest', Z, -13 * S(ph)).r('Chest', X, 2)
	p.r('Neck', X, -5).r('Head', X, -3 + 2 * C(2 * ph))
	return p


def wave(t, s):
	p = idle(t * 2 % 1.0 * 0 + t, s)
	ph = TAU * t
	# right arm up and out, forearm waving three times
	p.rot['UpperArm_R'] = [(Y, 118), (X, -12)]
	p.rot['LowerArm_R'] = [(Y, 32 + 24 * S(ph * 3)), (HINGE['R'], 14)]
	p.rot['Hand_R'] = [(Y, 10 + 8 * S(ph * 3 - 0.6))]
	p.r('Spine', Y, -2.5).r('Chest', Y, -2).r('Head', Y, 4).r('Head', Z, -6)
	p.r('Shoulder_R', Y, 9)
	return p


def sit(t, s):
	p = Pose()
	ph = TAU * t
	br = S(ph)
	hip = s['hip'][2]
	thigh_len = np.linalg.norm(s['hip'] - s['knee'])
	shin = np.linalg.norm(s['knee'] - s['ankle'])
	# hip joints come down to knee height so the shins stand on the floor
	target = s['ankle'][2] + shin
	p.loc[:] = (0.0, 0.0, target - hip)
	p.r('UpperLeg_L', X, -88).r('UpperLeg_R', X, -88)
	p.r('UpperLeg_L', Z, -4).r('UpperLeg_R', Z, 4)
	p.r('LowerLeg_L', X, 86).r('LowerLeg_R', X, 86)
	p.r('Foot_L', X, 2).r('Foot_R', X, 2)
	p.r('Spine', X, -4 + 0.6 * br).r('Chest', X, 3 - 1.2 * br)
	arms_down(p, 10)
	for side in ('L', 'R'):
		# (the hands rest on the lap of a skirt or robe as well as on bare thighs: lower, they sank into it)
		p.r(f'UpperArm_{side}', X, -34.5 + 1.0 * br)
		p.r(f'LowerArm_{side}', HINGE[side], 35)
		p.r(f'Hand_{side}', HINGE[side], -12)
	p.r('Shoulder_L', Y, -0.8 * br).r('Shoulder_R', Y, 0.8 * br)
	p.r('Head', Z, 8 * S(ph + 1) * bump(t, 0.1, 0.9)).r('Head', X, 2 + 1.5 * S(ph * 2))
	return p


def dance(t, s):
	"""owambe two-step: step right, close, step left, close (4 beats in 2 s), knees bounce on every
	beat, arms bent and swaying with the hips, hands turning like fanned handkerchiefs"""
	p = Pose()
	ph = TAU * t
	beat = (t * 4) % 1.0
	bounce = 0.5 - 0.5 * C(TAU * t * 4)
	side = S(ph)
	p.loc[:] = (-0.04 * side, 0.0, -0.028 - 0.022 * bounce)
	# steps: right foot lifts on beat 1, left on beat 3
	liftR = bump(t, 0.0, 0.25)
	liftL = bump(t, 0.5, 0.75)
	for nm, lift, sg in (('R', liftR, -1), ('L', liftL, 1)):
		p.r(f'UpperLeg_{nm}', X, -10 - 22 * lift - 6 * bounce)
		p.r(f'LowerLeg_{nm}', X, 14 + 36 * lift + 10 * bounce)
		p.r(f'Foot_{nm}', X, -4 - 6 * bounce + 10 * lift)
		p.r(f'UpperLeg_{nm}', Y, 4 * side)
	p.r('Hips', Y, 5 * side).r('Hips', Z, 7 * S(ph + 0.5))
	p.r('Spine', Y, -4 * side).r('Spine', X, 6 + 2 * bounce)
	p.r('Chest', Z, -10 * S(ph + 0.5)).r('Chest', Y, -3 * side).r('Chest', X, -2 * bounce)
	arms_down(p, 22)
	for nm, sg in (('L', 1), ('R', -1)):
		p.r(f'UpperArm_{nm}', X, -38 + 8 * bounce)
		p.r(f'UpperArm_{nm}', Z, 14 * side)
		p.r(f'LowerArm_{nm}', HINGE[nm], 72 - 10 * S(ph * 2 + (0 if sg > 0 else np.pi)))
		p.r(f'Hand_{nm}', Y, 28 * S(TAU * t * 4 + (0 if sg > 0 else np.pi)))
	p.r('Shoulder_L', Y, -5 * bounce).r('Shoulder_R', Y, 5 * bounce)
	p.r('Neck', Y, 4 * side).r('Head', X, -4 + 5 * bounce).r('Head', Z, 6 * S(ph + 1.0))
	return p


def shiver(t, s):
	p = Pose()
	ph = TAU * t
	j1, j2 = S(ph * 9), S(ph * 13 + 1.0)
	# arms wrapped round the chest
	p.r('UpperArm_L', Y, 31).r('UpperArm_L', X, -22).r('UpperArm_L', Z, -48)
	p.r('UpperArm_R', Y, -31).r('UpperArm_R', X, -24).r('UpperArm_R', Z, 50)
	p.r('LowerArm_L', HINGE['L'], 112)
	p.r('LowerArm_R', HINGE['R'], 106)
	p.r('Hand_L', HINGE['L'], 10).r('Hand_R', HINGE['R'], 10)
	p.r('Shoulder_L', Y, -10 + 1.5 * j1).r('Shoulder_R', Y, 10 - 1.5 * j1)
	p.r('Spine', X, 8).r('Chest', X, 6).r('Chest', Z, 2.2 * j1).r('Chest', Y, 1.2 * j2)
	p.r('Neck', X, 8).r('Head', X, 6).r('Head', Z, 2.5 * j2)
	p.r('UpperLeg_L', X, -6).r('UpperLeg_R', X, -6).r('UpperLeg_L', Z, 4).r('UpperLeg_R', Z, -4)
	p.r('LowerLeg_L', X, 10).r('LowerLeg_R', X, 10)
	p.r('Foot_L', X, -4).r('Foot_R', X, -4)
	p.loc[:] = (0.003 * j2, 0.0, -0.012 + 0.002 * j1)
	return p


def cheer(t, s):
	p = Pose()
	ph = TAU * t
	hop = abs(S(ph * 2))  # two hops
	crouch = 1 - hop
	p.loc[:] = (0.0, 0.0, 0.05 * hop ** 1.5 - 0.035 * crouch ** 2)
	pump = S(ph * 4)
	p.r('UpperArm_L', Y, -128 + 6 * pump).r('UpperArm_R', Y, 128 - 6 * pump)
	p.r('UpperArm_L', X, -10).r('UpperArm_R', X, -10)
	p.r('LowerArm_L', Y, -22 - 10 * pump).r('LowerArm_R', Y, 22 + 10 * pump)
	p.r('Hand_L', HINGE['L'], 20).r('Hand_R', HINGE['R'], 20)
	for nm in ('L', 'R'):
		p.r(f'UpperLeg_{nm}', X, -14 * crouch ** 2).r(f'LowerLeg_{nm}', X, 26 * crouch ** 2 + 4).r(f'Foot_{nm}', X, -10 * crouch ** 2 + 14 * hop ** 2)
	p.r('Spine', X, -4).r('Chest', X, -7 + 3 * crouch).r('Neck', X, -6).r('Head', X, -8 + 4 * crouch)
	return p


# ------------------------------------------------------------------ rig maths for the sim's clips (FK, two-bone IK)

_REST = {}
# the rig (and its measured furniture) the clip functions below pose; set by use()
_CUR = {'arm': None, 'sex': 'm', 'ctx': None}
ONCE = {'wake', 'salah', 'handOver'}
# planted feet sit this far below their rest height (idle's settle; build.py IDLE_SINK)
SETTLE = 0.005


def rest_data(arm_ob):
	"""rest matrices (armature space), parents and a parents-first order, cached per armature data"""
	key = arm_ob.data.name
	hit = _REST.get(key)
	if hit is None:
		bones = arm_ob.data.bones
		R = {b.name: b.matrix_local.copy() for b in bones}
		par = {b.name: (b.parent.name if b.parent else None) for b in bones}

		def depth(n):
			return 0 if par[n] is None else 1 + depth(par[n])
		order = sorted(R, key=lambda n: (depth(n), rig.BONES.index(n) if n in rig.BONES else 99))
		hit = (R, par, order)
		_REST[key] = hit
	return hit


def entry_quat(arm_ob, bone, axis, val):
	"""one pose entry as a bone-local quaternion: (world axis, degrees), ('Q', world-relative quaternion:
	a rotation in the parent's posed frame, as the axis entries are) or ('L', bone-local quaternion)"""
	if isinstance(axis, str):
		if axis == 'L':
			return val.copy()
		Rq = rig.rest_quat(arm_ob, bone)
		return Rq.inverted() @ val @ Rq
	return rig.world_rot(arm_ob, bone, axis, val)


def local_quat(arm_ob, bone, p):
	q = Quaternion()
	for axis, val in p.rot.get(bone, []):
		q = entry_quat(arm_ob, bone, axis, val) @ q
	return q


def fk(arm_ob, p):
	"""posed armature-space matrices of every bone for a Pose (exactly what make_action keys)"""
	R, par, order = rest_data(arm_ob)
	hips_rest = R['Hips'].to_3x3()
	M = {}
	for b in order:
		basis = local_quat(arm_ob, b, p).to_matrix().to_4x4()
		if b == 'Hips':
			basis = Matrix.Translation(hips_rest.inverted() @ Vector(tuple(p.loc))) @ basis
		M[b] = R[b] @ basis if par[b] is None else M[par[b]] @ R[par[b]].inverted() @ R[b] @ basis
	return M


def delta(M, R, b):
	"""a posed bone's rotation relative to its rest orientation, in armature space"""
	return M[b].to_quaternion() @ R[b].to_quaternion().inverted()


def frame(a, b):
	"""rotation matrix with columns a, b, a x b (a, b unit, perpendicular)"""
	a = Vector(a).normalized()
	b = Vector(b)
	b = (b - a * b.dot(a)).normalized()
	return Matrix((a, b, a.cross(b))).transposed()


def two_bone(arm_ob, p, upper, lower, end, target, pole, hinge, twist=0.0):
	"""sets `upper` and `lower` so the head of `end` reaches `target` (armature space), bending about the
	rest `hinge` axis (positive = the way the joint bends) with the middle joint towards `pole`"""
	R, par, order = rest_data(arm_ob)
	p.rot.pop(upper, None)
	p.rot.pop(lower, None)
	M = fk(arm_ob, p)
	pa = par[upper]
	P = delta(M, R, pa)
	S = (M[pa] @ R[pa].inverted() @ R[upper]).translation
	lu = (R[lower].translation - R[upper].translation).length
	lf = (R[end].translation - R[lower].translation).length
	d = Vector(target) - S
	L = min(max(d.length, abs(lu - lf) + 1e-4), (lu + lf) * 0.9995)
	e = d.normalized()
	pv = Vector(pole)
	pp = pv - e * pv.dot(e)
	if pp.length < 1e-6:
		pp = Vector(hinge).cross(e)
	pp.normalize()
	a = (lu * lu - lf * lf + L * L) / (2 * L)
	h = float(np.sqrt(max(lu * lu - a * a, 0.0)))
	E = S + e * a + pp * h
	W = S + e * L
	d1 = (E - S).normalized()
	f1 = (W - E).normalized()
	u = f1 - d1 * f1.dot(d1)
	if u.length < 1e-6:
		# a straight limb: the far bone would bend away from the pole
		u = -pp
	u.normalize()
	h1 = d1.cross(u)
	d0 = (R[lower].translation - R[upper].translation).normalized()
	h0 = Vector(hinge)
	h0 = (h0 - d0 * h0.dot(d0)).normalized()
	D = (frame(d1, h1) @ frame(d0, h0).transposed()).to_quaternion()
	q = P.inverted() @ D
	theta = float(np.degrees(np.arctan2(d1.cross(f1).dot(h1), d1.dot(f1))))
	p.rot[upper] = [('Q', q)]
	ld = (R[end].translation - R[lower].translation).normalized()
	p.rot[lower] = ([(tuple(ld), twist)] if twist else []) + [(tuple(h0), theta)]
	return W


def orient(arm_ob, p, bone, fwd, nrm, fwd0, nrm0):
	"""sets `bone` so its rest directions fwd0 / nrm0 (armature space) point along fwd / nrm in the pose"""
	R, par, order = rest_data(arm_ob)
	p.rot.pop(bone, None)
	M = fk(arm_ob, p)
	P = delta(M, R, par[bone])
	D = (frame(fwd, nrm) @ frame(fwd0, nrm0).transposed()).to_quaternion()
	p.rot[bone] = [('Q', P.inverted() @ D)]


def _sg(side):
	return 1.0 if side == 'L' else -1.0


def palm0(side):
	"""the palm's normal and the fingers' direction in the rest A-pose (body.hand: the back of the hand faces
	out and up, the thumb forwards)"""
	sg = _sg(side)
	d = Vector((sg * np.sin(body.ARM_ANGLE), 0.0, -np.cos(body.ARM_ANGLE)))
	n = Vector(HINGE['L']) if side == 'L' else -Vector(HINGE['R'])
	return d, n


def grip_local(side):
	g = _CUR['ctx']['grip'][side]
	return Vector(g)


def place_hand(p, side, grip, fingers, palm, pole, iters=3):
	"""puts the hand's grip point (the palm centre, measured) on `grip` with the fingers along `fingers`
	and the palm facing `palm` (armature space), the elbow towards `pole`"""
	arm = _CUR['arm']
	G = grip_local(side)
	d0, n0 = palm0(side)
	target = Vector(grip)
	w = target.copy()
	for _ in range(iters):
		two_bone(arm, p, f'UpperArm_{side}', f'LowerArm_{side}', f'Hand_{side}', w, pole, HINGE[side])
		orient(arm, p, f'Hand_{side}', fingers, palm, d0, n0)
		g = fk(arm, p)[f'Hand_{side}'] @ G
		w = w + (target - g)
	return p


def plant_feet(p, s, spread=0.0, keep=False):
	"""legs by IK so both feet stay flat where they stand at rest (`spread` metres further out each). keep: the
	pose's own legs, only drawn back sideways to where the feet stand at rest (the ankles as far forward and as
	high as the pose puts them, the feet turned as it turns them): the knees bend as the pose bends them, and the hull
	bones, which follow the knees, with them"""
	arm = _CUR['arm']
	R, par, order = rest_data(arm)
	M0 = fk(arm, p) if keep else None
	for side, sg in (('L', 1.0), ('R', -1.0)):
		# (as low as idle settles them: the shoes' lift in the manifest counts that in)
		an = R[f'Foot_{side}'].translation + Vector((sg * spread, 0, -SETTLE))
		if keep:
			an.y = M0[f'Foot_{side}'].translation.y
			an.z = M0[f'Foot_{side}'].translation.z
			two_bone(arm, p, f'UpperLeg_{side}', f'LowerLeg_{side}', f'Foot_{side}', an, (0, -1, 0), (1, 0, 0))
			continue
		two_bone(arm, p, f'UpperLeg_{side}', f'LowerLeg_{side}', f'Foot_{side}', an, (0, -1, 0), (1, 0, 0))
		# the foot keeps its rest orientation in the world (flat, toes where they were)
		M = fk(arm, p)
		Dl = delta(M, R, f'LowerLeg_{side}')
		p.rot[f'Foot_{side}'] = [('Q', Dl.inverted())]
	return p


def slerp_rot(p, a, b, bones, k):
	"""bone-local blend of two poses' rotations (k = 0: a, 1: b) written into p"""
	arm = _CUR['arm']
	for bn in bones:
		qa, qb = local_quat(arm, bn, a), local_quat(arm, bn, b)
		if qa.dot(qb) < 0:
			qb.negate()
		p.rot[bn] = [('L', qa.slerp(qb, float(k)))]


def smooth(x):
	x = min(1.0, max(0.0, x))
	return x * x * (3 - 2 * x)


def ramp(t, a, b, c, d):
	"""0 before a, up to 1 by b, held to c, down to 0 by d (smooth)"""
	if t <= a or t >= d:
		return 0.0
	if t < b:
		return smooth((t - a) / (b - a))
	if t <= c:
		return 1.0
	return 1.0 - smooth((t - c) / (d - c))


ARMS = [f'{b}_{sd}' for sd in ('L', 'R') for b in ('UpperArm', 'LowerArm', 'Hand')]


def drop_arms(p, sides=('L', 'R')):
	for sd in sides:
		for b in ('UpperArm', 'LowerArm', 'Hand'):
			p.rot.pop(f'{b}_{sd}', None)
	return p


def has_fingers():
	arm = _CUR['arm']
	return arm is not None and 'Index_L' in arm.data.bones


def finger_axis(side, bone):
	"""the axis a finger bone curls about (armature space, rest): a positive angle turns it towards the palm"""
	R, par, order = rest_data(_CUR['arm'])
	u = (R[bone].to_3x3() @ Vector((0, 1, 0))).normalized()
	d0, n0 = palm0(side)
	return tuple(u.cross(n0).normalized())


def fingers(p, side, index=0.0, rest=0.0):
	"""the index (index) and the other three fingers (rest) curled further towards the palm (degrees, +) or straightened
	(-) from the curl they are modelled with (body.FINGER_CURL); nothing on a rig without finger bones"""
	if not has_fingers():
		return p
	for b, a in ((f'Index_{side}', index), (f'Fingers_{side}', rest)):
		if abs(a) > 1e-6:
			p.r(b, finger_axis(side, b), a)
	return p


# ------------------------------------------------------------------ the furniture each body needs

def defaults(sex):
	"""the furniture from the skeleton alone (measure() replaces it with the posed body's numbers)"""
	s = body.skeleton(sex)
	m = sex == 'm'
	hip, knee, ankle = s['hip'], s['knee'], s['ankle']
	shin = float(np.linalg.norm(knee - ankle))
	seat_hip = float(ankle[2] + shin)
	k = s['height'] / 1.72
	return {
		'seat_y': round(seat_hip - 0.075 * k, 4), 'seat_depth': round(0.33 * k, 4),
		'lie_y': round(0.105 * k, 4), 'lie_head': round(-0.86 * k, 4), 'lie_feet': round(0.88 * k, 4),
		'kneel_hip': round(0.47 * k, 4), 'ride_hip': round(0.70 * k, 4), 'ride_y': round(0.625 * k, 4),
		'bars': [round(0.27 * k, 4), round(-0.40 * k, 4), round(0.93 * k, 4)], 'ride_hands': [round(0.93 * k, 4), round(0.40 * k, 4)],
		'grip': {'L': [0.012, round(0.062 * s['hand_scale'], 4), 0.0], 'R': [-0.012, round(0.062 * s['hand_scale'], 4), 0.0]},
		'height': s['height'],
	}


def use(arm_ob, sex):
	"""the rig and furniture the clip functions pose (stored on the armature by measure())"""
	ctx = None
	try:
		raw = arm_ob.get('japa_pose') if arm_ob is not None else None
		if raw:
			ctx = json.loads(raw)
	except Exception:
		ctx = None
	_CUR['arm'], _CUR['sex'], _CUR['ctx'] = arm_ob, sex, ctx or defaults(sex)
	return _CUR['ctx']


def _posed_verts(arm_ob, body_ob, sex, clip, t):
	pose_at(arm_ob, sex, clip, t)
	bpy.context.view_layer.update()
	dg = bpy.context.evaluated_depsgraph_get()
	ev = body_ob.evaluated_get(dg)
	me = ev.to_mesh()
	V = np.array([v.co[:] for v in me.vertices])
	ev.to_mesh_clear()
	Mw = np.array(body_ob.matrix_world)
	return V @ Mw[:3, :3].T + Mw[:3, 3]


def _region_verts(body_ob, regions):
	"""the body's vertices on faces of these skin regions (material slots skin.<region>)"""
	me = body_ob.data
	ids = {i for i, m in enumerate(me.materials) if m is not None and m.name.split('.')[-1] in regions}
	out = np.zeros(len(me.vertices), dtype=bool)
	for poly in me.polygons:
		if poly.material_index in ids:
			out[list(poly.vertices)] = True
	return out


def _rest_pose(arm_ob):
	for pb in arm_ob.pose.bones:
		pb.rotation_mode = 'QUATERNION'
		pb.rotation_quaternion = (1, 0, 0, 0)
		pb.location = (0, 0, 0)
	bpy.context.view_layer.update()


def measure(arm_ob, sex, body_ob):
	"""measures the furniture on the posed body (the rig is put back in its rest pose afterwards) and keeps
	it on the armature: the seat under sit, the bed under sleep, the floor under the kneel, the saddle under
	ride and the hands' grip point (the palm centre in the hand bone's own space)"""
	s = body.skeleton(sex)
	ctx = defaults(sex)
	arm_ob['japa_pose'] = json.dumps(ctx)
	use(arm_ob, sex)
	R, par, order = rest_data(arm_ob)
	# grip: the middle of the palm in the hand bone's space, moved out to just in front of the palm
	Vr = np.array([v.co[:] for v in body_ob.data.vertices])
	me = body_ob.data
	names = [m.name.split('.')[-1] if m else '' for m in me.materials]
	if 'hand' in names:
		hi = names.index('hand')
		fv = np.zeros(len(Vr), dtype=bool)
		for poly in me.polygons:
			if poly.material_index == hi:
				fv[list(poly.vertices)] = True
		meas = []
		for side, sg in (('L', 1.0), ('R', -1.0)):
			Hinv = np.array(R[f'Hand_{side}'].inverted())
			P = Vr[fv & (sg * Vr[:, 0] > 0)]
			L = P @ Hinv[:3, :3].T + Hinv[:3, 3]
			# the palm between the wrist and the knuckles, without the thumb (it stands out on the palm side
			# towards local +z, the thumb's side); the palm faces local +x on the left hand, -x on the right
			zone = L[(L[:, 1] > 0.03 * s['hand_scale']) & (L[:, 1] < 0.1 * s['hand_scale']) & (L[:, 2] < 0.02)]
			if len(zone) >= 4:
				meas.append((float(np.percentile(sg * zone[:, 0], 85)), float(np.median(zone[:, 2]))))
		if meas:
			# one grip for both hands (mirrored): the decimated hands differ by a vertex or two
			surf = float(np.mean([m_[0] for m_ in meas]))
			zc = float(np.mean([m_[1] for m_ in meas]))
			y = 0.062 * s['hand_scale']
			ctx['grip'] = {'L': [round(surf + 0.012, 4), round(y, 4), round(zc, 4)], 'R': [round(-(surf + 0.012), 4), round(y, 4), round(zc, 4)]}
	arm_ob['japa_pose'] = json.dumps(ctx)
	use(arm_ob, sex)
	# the seat: the lowest point of the seated buttocks and thighs (behind the knees)
	lap = _region_verts(body_ob, ('pelvis', 'thigh_up', 'thigh_low'))
	V = _posed_verts(arm_ob, body_ob, sex, 'sit', 0.0)
	M = fk(arm_ob, sit(0.0, s))
	ky = float(min(M['LowerLeg_L'].translation.y, M['LowerLeg_R'].translation.y))
	zone = V[lap & (V[:, 1] > ky + 0.1) & (np.abs(V[:, 0]) < 0.2)]
	ctx['seat_y'] = round(float(zone[:, 2].min()), 4)
	ctx['seat_depth'] = round(-(ky + 0.07), 4)
	_measure_prayer(ctx, s, body_ob, Vr, R)
	arm_ob['japa_pose'] = json.dumps(ctx)
	use(arm_ob, sex)
	# the bed: the pelvis height that puts the lowest point of the lying body on the surface
	ctx['lie_y'] = 0.0
	arm_ob['japa_pose'] = json.dumps(ctx)
	V = _posed_verts(arm_ob, body_ob, sex, 'sleep', 0.0)
	ctx['lie_y'] = round(-float(V[:, 2].min()), 4)
	ctx['lie_head'] = round(-float(V[:, 1].max()), 4)
	ctx['lie_feet'] = round(-float(V[:, 1].min()), 4)
	# the kneel: hips down until the knees and shins rest on the floor
	ctx['kneel_hip'] = 0.5 * s['height'] / 1.72
	arm_ob['japa_pose'] = json.dumps(ctx)
	V = _posed_verts(arm_ob, body_ob, sex, 'pray', 0.0)
	ctx['kneel_hip'] = round(ctx['kneel_hip'] - float(V[:, 2].min()), 4)
	# cross-legged on the floor (readSeated): the hip joints as high as puts the seat on the floor, the ankles as high
	# as puts the lowest shin or foot on it
	kk = s['height'] / 1.72
	ctx['cross_hip'], ctx['cross_ankle'] = round(0.12 * kk, 4), round(0.07 * kk, 4)
	seat = _region_verts(body_ob, ('pelvis',))
	legs = _region_verts(body_ob, ('shin', 'foot'))
	for _ in range(3):
		arm_ob['japa_pose'] = json.dumps(ctx)
		V = _posed_verts(arm_ob, body_ob, sex, 'readSeated', 0.0)
		ctx['cross_hip'] = round(ctx['cross_hip'] - float(V[seat, 2].min()) + 0.003, 4)
		ctx['cross_ankle'] = round(ctx['cross_ankle'] - float(V[legs, 2].min()) + 0.002, 4)
	# the saddle: the lowest point of the crotch and seat over the saddle line, and where the hands hold the bars
	arm_ob['japa_pose'] = json.dumps(ctx)
	V = _posed_verts(arm_ob, body_ob, sex, 'ride', 0.0)
	use(arm_ob, sex)
	pr = ride(0.0, s)
	M = fk(arm_ob, pr)
	ky = float(min(M['LowerLeg_L'].translation.y, M['LowerLeg_R'].translation.y))
	# (the crotch and the seat over the saddle's line: the lap's skin only, the feet hang lower beside it)
	zone = V[lap & (np.abs(V[:, 0]) < 0.07) & (V[:, 1] > ky + 0.12)]
	ctx['ride_y'] = round(float(zone[:, 2].min()), 4)
	g = [M[f'Hand_{sd}'] @ Vector(ctx['grip'][sd]) for sd in ('L', 'R')]
	ctx['ride_hands'] = [round(float((g[0].z + g[1].z) / 2), 4), round(float(-(g[0].y + g[1].y) / 2), 4)]
	arm_ob['japa_pose'] = json.dumps(ctx)
	use(arm_ob, sex)
	_rest_pose(arm_ob)
	return ctx


def _measure_prayer(ctx, s, body_ob, Vr, R):
	"""what the prayer clips need from the body at rest (armature space): the left foot, the left knee and the
	head as point sets round their joints (where they touch the floor), the chest's front (the folded hands), the
	knee's and the thigh's fronts (the hands on them) and the seat's depth under the hip joints"""
	def sub(P, n):
		if len(P) <= n:
			return P
		return P[np.linspace(0, len(P) - 1, n).astype(int)]

	def pack(P):
		return [round(float(v), 4) for v in np.asarray(P).ravel()]
	foot = _region_verts(body_ob, ('foot',)) & (Vr[:, 0] > 0)
	an = np.array(R['Foot_L'].translation)
	Pf = Vr[foot] - an
	ctx['foot_pts'] = pack(sub(Pf[np.argsort(Pf[:, 1])], 320))
	kn = np.array(R['LowerLeg_L'].translation)
	near = (np.linalg.norm(Vr - kn, axis=1) < 0.1) & (Vr[:, 0] > 0)
	shin = _region_verts(body_ob, ('shin',)) & near & (Vr[:, 2] < kn[2] + 0.01)
	thigh = _region_verts(body_ob, ('thigh_low', 'thigh_up', 'shin')) & near & (Vr[:, 2] >= kn[2] + 0.01)
	ctx['knee_shin'] = pack(sub(Vr[shin] - kn, 160))
	ctx['knee_thigh'] = pack(sub(Vr[thigh] - kn, 160))
	hand = _region_verts(body_ob, ('hand',)) & (Vr[:, 0] > 0)
	ctx['hand_pts'] = pack(sub(Vr[hand] - np.array(R['Hand_L'].translation), 320))
	front = Vr[_region_verts(body_ob, ('shin', 'thigh_low')) & (np.abs(Vr[:, 2] - kn[2] - 0.02) < 0.03) & (Vr[:, 0] > 0)]
	if len(front):
		ctx['knee_front'] = round(float(kn[1] - front[:, 1].min()), 4)
	hp = np.array(R['UpperLeg_L'].translation)
	at = hp + (kn - hp) * 0.72
	band = Vr[_region_verts(body_ob, ('thigh_up', 'thigh_low')) & (np.abs(Vr[:, 2] - at[2]) < 0.025) & (Vr[:, 0] > 0)]
	if len(band):
		ctx['thigh_front'] = round(float(at[1] - band[:, 1].min()), 4)
	h0 = np.array(R['Head'].translation)
	head = _region_verts(body_ob, ('head',)) & (Vr[:, 2] > h0[2] - 0.01)
	Ph = Vr[head] - h0
	# (the front half of the head: the forehead, the nose and the cheeks are what can touch the floor)
	Ph = Ph[Ph[:, 1] < 0.02]
	ctx['head_pts'] = pack(sub(Ph[np.argsort(Ph[:, 2])], 420))
	# (the hands' band: a hand across the chest is about 8 cm tall; under a woman's bust)
	zf = float(s['chest'][2]) + (0.0 if s['height'] < 1.7 else 0.035)
	band = Vr[_region_verts(body_ob, ('torso_up', 'torso_low')) & (np.abs(Vr[:, 2] - zf - 0.008) < 0.035) & (np.abs(Vr[:, 0]) < 0.07)]
	if len(band):
		ctx['fold'] = [round(float(band[:, 1].min()), 4), round(zf, 4)]
	shin_len = float(np.linalg.norm(s['knee'] - s['ankle']))
	ctx['seat_below'] = round(float(s['ankle'][2] + shin_len) - ctx['seat_y'], 4)


def manifest_pose(ctx):
	"""the manifest's pose data in glTF terms (Y up, the figure faces +Z): seat, lie, ride, grip"""
	gl = lambda v: [round(v[0], 4), round(v[1], 4), round(v[2], 4)]
	return {
		'seat': {'y': ctx['seat_y'], 'depth': ctx['seat_depth']},
		'lie': {'y': ctx['lie_y'], 'head': ctx['lie_head'], 'feet': ctx['lie_feet']},
		'ride': {'y': ctx['ride_y'], 'hands': ctx['ride_hands']},
		# (the bone's own space: glTF keeps Blender's bone axes, y along the bone)
		'grip': {'L': gl(ctx['grip']['L']), 'R': gl(ctx['grip']['R'])},
		'kneel': {'y': 0.0, 'hip': ctx['kneel_hip']},
	}


# ------------------------------------------------------------------ the sim's clips

def mouth_at(M, sex):
	"""the lips' front in the posed head (armature space)"""
	R, par, order = rest_data(_CUR['arm'])
	# (KIT_REV 12: on the shipped head, style.head_frame: the adult head x0.88)
	import style
	o, hs = style.head_frame(sex)
	rest = Vector((float(o[0]), float(o[1]) + float(body.MOUTH[1]) * hs, float(o[2]) + float(body.MOUTH[2]) * hs))
	return M['Head'] @ R['Head'].inverted() @ rest


def desk(ctx):
	"""desk / table top height and its front edge (Blender y, the figure faces -y)"""
	return ctx['seat_y'] + 0.27, -(ctx['seat_depth'] + 0.05)


def sit_type(t, s):
	"""seated at a desk: both hands on it, alternating taps, small nods at a screen"""
	p = drop_arms(sit(t, s))
	ph = TAU * t
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	top, edge = desk(ctx)
	p.rot['Spine'] = [(X, 7 + 0.5 * S(ph))]
	p.rot['Chest'] = [(X, 5 - 1.0 * S(ph))]
	p.rot['Neck'] = [(X, -2)]
	p.rot['Head'] = [(X, 5 + 2.5 * S(ph * 2) ** 2), (Z, 2 * S(ph))]
	for side, off in (('L', 0.0), ('R', 0.5)):
		sg = _sg(side)
		# four taps a hand per loop, the hands half a tap apart
		tap = bump((t * 4 + off) % 1.0, 0.0, 0.45)
		# (the grip point is 1.2 cm off the palm; the curled fingertips rest on the desk)
		g = (sg * 0.12 * k, edge - 0.09 * k, top + 0.006 + 0.011 * tap)
		place_hand(p, side, g, (-sg * 0.25, -1, -0.12), (0, 0.05, -1), (sg * 0.8, 0.5, -0.6))
	return p


def sit_eat(t, s):
	"""seated at a table: the right hand from the table to the mouth and back once, the left on the table"""
	p = drop_arms(sit(t, s))
	ph = TAU * t
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	top, edge = desk(ctx)
	u = ramp(t, 0.1, 0.4, 0.55, 0.88)
	p.rot['Spine'] = [(X, 6 + 3 * u)]
	p.rot['Chest'] = [(X, 3 + 2 * u - 0.8 * S(ph))]
	p.rot['Neck'] = [(X, 2 + 3 * u)]
	p.rot['Head'] = [(X, 4 + 4 * u)]
	place_hand(p, 'L', (0.13 * k, edge - 0.08 * k, top + 0.006), (-0.35, -1, -0.1), (0, 0.05, -1), (0.8, 0.5, -0.6))
	M = fk(_CUR['arm'], p)
	mouth = mouth_at(M, _CUR['sex'])
	at_table = Vector((-0.11 * k, edge - 0.09 * k, top + 0.012))
	# the spoon's bowl at the lips: the hand 8 cm out to the right, 6 cm in front and 5 cm below them
	at_mouth = mouth + Vector((-0.07 * k, -0.06 * k, -0.05 * k))
	g = at_table.lerp(at_mouth, u) + Vector((0, -0.03, 0.05)) * float(np.sin(np.pi * u))
	f0, n0 = Vector((0.3, -1, -0.15)), Vector((0, 0.1, -1))
	f1, n1 = Vector((0.75, -0.2, 0.65)), Vector((0.2, 1, 0.1))
	fq = frame(f0, n0).to_quaternion().slerp(frame(f1, n1).to_quaternion(), u).to_matrix()
	place_hand(p, 'R', g, fq.col[0], fq.col[1], (-0.9, 0.3, -0.5))
	return p


def stand_base(t, s, drop=0.006, sway=0.008):
	"""standing on planted feet (leg IK): a slow weight shift, breathing, knees a little soft"""
	p = Pose()
	ph = TAU * t
	br = S(ph * 2)
	w = S(ph)
	p.loc[:] = (sway * w, 0.0, -drop - 0.002 * (1 - C(ph * 2)) * 0.5)
	p.r('Hips', Y, 1.4 * w)
	p.r('Spine', Y, -1.0 * w).r('Spine', X, 1.0 + 0.5 * br)
	p.r('Chest', X, -1.2 * br).r('Chest', Y, -0.5 * w)
	p.r('Shoulder_L', Y, -1.0 * br).r('Shoulder_R', Y, 1.0 * br)
	p.r('Neck', X, 2 + 0.5 * br)
	return p, w, br


def talk(t, s):
	"""standing and talking: the hands gesture in turn (the right one makes its point with the index raised, the
	left one opens), the head nods, the weight shifts"""
	p, w, br = stand_base(t, s)
	plant_feet(p, s)
	ph = TAU * t
	arms_down(p, 9)
	for side, a, b in (('R', 0.02, 0.5), ('L', 0.5, 0.98)):
		sg = _sg(side)
		g = bump(t, a, b)
		h = bump(t, a, b) * (0.6 + 0.4 * S(TAU * (t - a) * 3))
		other = bump(t, 0.5, 0.98) if side == 'R' else bump(t, 0.02, 0.5)
		p.r(f'UpperArm_{side}', X, -14 - 26 * g + 4 * other)
		p.r(f'UpperArm_{side}', Z, sg * 10 * g)
		p.r(f'LowerArm_{side}', HINGE[side], 48 + 34 * g + 8 * h)
		p.r(f'Hand_{side}', Y, sg * (-24 * g))
		p.r(f'Hand_{side}', HINGE[side], 6 - 14 * h)
		if side == 'R':
			# the point made with the index (the other fingers folded in)
			fingers(p, side, -24 * g, 62 * g)
		else:
			fingers(p, side, -10 * g, -10 * g)
	p.r('Head', X, -1 + 3.5 * S(ph * 4)).r('Head', Z, 5 * S(ph + 0.6)).r('Head', Y, 1.2 * w)
	return p


def browse(t, s):
	"""looking round a shop: the head turns left and right, the right hand reaches forward at chest height"""
	p, w, br = stand_base(t, s)
	plant_feet(p, s)
	ph = TAU * t
	arms_down(p, 8)
	for side in ('L', 'R'):
		p.r(f'UpperArm_{side}', X, 3)
		p.r(f'LowerArm_{side}', HINGE[side], 14)
		p.r(f'Hand_{side}', HINGE[side], 6)
	look = S(ph)
	p.r('Neck', Z, 7 * look).r('Head', Z, 24 * look).r('Head', X, 4 + 2 * S(ph * 2))
	p.r('Chest', Z, 4 * look)
	r = ramp(t, 0.3, 0.48, 0.58, 0.8)
	if r > 0:
		ctx = _CUR['ctx']
		k = ctx['height'] / 1.72
		M = fk(_CUR['arm'], p)
		ch = M['Chest'].translation
		reach = Pose()
		reach.loc[:] = p.loc
		reach.rot = {b: list(v) for b, v in p.rot.items()}
		place_hand(reach, 'R', (-0.13 * k, ch.y - 0.42 * k, ch.z + 0.06 * k), (0.15, -1, 0.05), (0.75, 0.1, -0.65), (-0.8, 0.4, -0.6))
		slerp_rot(p, p, reach, ['UpperArm_R', 'LowerArm_R', 'Hand_R'], r)
	return p


def lift(t, s):
	"""a bar from the shoulders to overhead and back (a press with a little knee dip), both hands on it"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	dip = bump(t, 0.06, 0.24)
	p, w, br = stand_base(t, s, drop=0.006 + 0.03 * dip, sway=0.0)
	plant_feet(p, s, spread=0.0)
	u = ramp(t, 0.16, 0.46, 0.58, 0.92)
	p.r('Spine', X, -2 * u).r('Chest', X, -3 * u)
	p.r('Neck', X, -4 * u).r('Head', X, -3 * u)
	M = fk(_CUR['arm'], p)
	sh = M['UpperArm_L'].translation
	z0, z1 = sh.z - 0.01 * k, sh.z + 0.53 * k
	z = z0 + (z1 - z0) * u
	# the bar passes well in front of the face on the way up and down
	y = -0.12 * k + 0.08 * k * u - 0.12 * k * float(np.sin(np.pi * u))
	for side in ('L', 'R'):
		sg = _sg(side)
		fing = Vector((0, 0.35 * (1 - u), 1))
		place_hand(p, side, (sg * 0.25 * k, y, z), fing, (0, -1, 0.3 * (1 - u)), (sg * 0.7, -0.2 + 0.6 * u, -1))
	return p


def cook(t, s):
	"""at a stove: the right hand stirs a circle at waist height, the left holds the pot's handle"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	p, w, br = stand_base(t, s, sway=0.004)
	plant_feet(p, s)
	ph = TAU * t
	p.r('Spine', X, 4).r('Chest', X, 2)
	p.r('Neck', X, 6).r('Head', X, 12).r('Head', Z, 3 * S(ph))
	hz = float(s['hips'][2])
	pot = Vector((-0.02 * k, -0.31 * k, hz + 0.09 * k))
	a = TAU * 2 * t
	# (a fist round the spoon's handle, thumb up, the spoon down into the pot)
	g = pot + Vector((0.055 * k * C(a), 0.055 * k * S(a), 0.1 * k))
	place_hand(p, 'R', g, (0.45, -0.85, -0.25), (0.75, 0.25, -0.6), (-0.9, 0.5, -0.5))
	place_hand(p, 'L', pot + Vector((0.22 * k, 0.03 * k, 0.03 * k)), (-0.05, -1, -0.1), (-0.35, 0.1, -1), (0.9, 0.4, -0.5))
	return p


def ride(t, s):
	"""astride a saddle (okada, keke, delivery bike): hands forward on the handlebars, a small bounce"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	ph = TAU * t
	p = Pose()
	bounce = 0.008 * k * (0.5 - 0.5 * C(ph * 2))
	p.loc[:] = (0.0, 0.0, ctx['ride_hip'] - float(s['hip'][2]) + bounce)
	for side in ('L', 'R'):
		sg = _sg(side)
		# (the feet back on the pegs, under the knees)
		p.r(f'UpperLeg_{side}', X, -58).r(f'UpperLeg_{side}', Z, sg * 13)
		p.r(f'LowerLeg_{side}', X, 96)
		p.r(f'Foot_{side}', X, -26)
	p.r('Spine', X, 9 + 0.8 * S(ph * 2)).r('Chest', X, 6)
	p.r('Neck', X, -4).r('Head', X, -8 + 1.5 * S(ph * 2 + 1)).r('Head', Z, 4 * S(ph))
	bx, by, bz = ctx['bars']
	for side in ('L', 'R'):
		sg = _sg(side)
		place_hand(p, side, (sg * bx, by, bz), (sg * 0.35, -1, -0.25), (0, 0.15, -1), (sg * 0.9, 0.4, -0.4))
	return p


def lie_base(t, s):
	"""on the back on a surface at z = 0, pelvis over the root, head towards +y (behind), feet towards -y"""
	ctx = _CUR['ctx']
	p = Pose()
	ph = TAU * t
	br = S(ph)
	p.loc[:] = (0.0, -float(s['hips'][1]), ctx['lie_y'] - float(s['hips'][2]))
	p.r('Hips', X, -90)
	for side in ('L', 'R'):
		sg = _sg(side)
		p.r(f'UpperLeg_{side}', X, -5).r(f'UpperLeg_{side}', Z, sg * 4)
		p.r(f'LowerLeg_{side}', X, 8)
		p.r(f'Foot_{side}', X, 26).r(f'Foot_{side}', Z, sg * 12)
	arms_down(p, 16)
	for side in ('L', 'R'):
		p.r(f'UpperArm_{side}', X, 4)
		p.r(f'LowerArm_{side}', HINGE[side], 16)
		p.r(f'Hand_{side}', HINGE[side], 12)
	# slow breathing: the chest swells (the neck takes the turn back, so the head stays on the pillow)
	p.r('Chest', X, -1.2 * br)
	p.r('Shoulder_L', Y, -1.0 * br).r('Shoulder_R', Y, 1.0 * br)
	p.r('Neck', X, -3 + 1.2 * br).r('Head', X, -4).r('Head', Z, 10)
	return p, br


def sleep(t, s):
	p, br = lie_base(t, s)
	return p


def wake(t, s):
	"""from sleep's first frame: the arms stretch up and back over the head, the back arches, it settles"""
	p, br = lie_base(0.0, s)
	e = ramp(t, 0.04, 0.42, 0.56, 0.96)
	for side in ('L', 'R'):
		p.r(f'UpperArm_{side}', X, -158 * e)
		p.r(f'LowerArm_{side}', HINGE[side], -12 * e)
		p.r(f'Hand_{side}', HINGE[side], -16 * e)
		p.r(f'Foot_{side}', X, 24 * e)
	# the back arches: the chest comes up off the bed, the head and the pelvis stay down
	p.r('Spine', X, 6 * e).r('Chest', X, -9 * e)
	p.r('Neck', X, 2 * e).r('Head', X, -2 * e).r('Head', Z, -6 * e)
	return p


def pray(t, s):
	"""kneeling (knees on the floor a little ahead of the root, shins flat behind), hands together at the
	chest, a slow 25 degree bow and back"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	p = Pose()
	p.loc[:] = (0.0, 0.0, ctx['kneel_hip'] - float(s['hip'][2]))
	for side in ('L', 'R'):
		sg = _sg(side)
		p.r(f'UpperLeg_{side}', X, -9).r(f'UpperLeg_{side}', Z, sg * 3)
		p.r(f'LowerLeg_{side}', X, 99)
		p.r(f'Foot_{side}', X, 62)
	p.r('Spine', X, 2).r('Chest', X, 1)
	# the hands, solved once on the upright body and carried by the chest through the bow
	key = ('pray', _CUR['arm'].data.name if _CUR['arm'] else '', _CUR['sex'])
	arms = _PRAY.get(key)
	if arms is None:
		up = Pose()
		up.loc[:] = p.loc
		up.rot = {b: list(v) for b, v in p.rot.items()}
		M = fk(_CUR['arm'], up)
		ch = M['Chest'].translation
		for side in ('L', 'R'):
			sg = _sg(side)
			# (KIT_REV 10: 3 cm lower and 1 cm further out, at the lower chest: the fingertips came up under the chin, into
			# the front of a hijab)
			place_hand(up, side, (sg * 0.016 * k, ch.y - 0.21 * k, ch.z + 0.04 * k), (0, -0.3, 1), (-sg, 0, 0), (sg * 0.9, 0.3, -1))
		arms = {b: [('L', local_quat(_CUR['arm'], b, up))] for b in ARMS}
		_PRAY[key] = arms
	for b, v in arms.items():
		p.rot[b] = list(v)
	bow = 25.0 * (0.5 - 0.5 * C(TAU * t))
	p.r('Spine', X, 0.55 * bow).r('Chest', X, 0.45 * bow)
	p.r('Neck', X, 4 + 0.25 * bow).r('Head', X, 5 + 0.2 * bow)
	return p


_PRAY = {}


# ------------------------------------------------------------------ prayer: salah (one rak'ah), salahSit, praise
#
# salah (one-shot, SALAH_S seconds, starts and ends in qiyam, so rak'ahs can follow one another):
#   qiyam    standing, the right hand over the left on the chest, the head bowed (eyes on the place of sujud)
#   ruku     bowed from the hips with the back flat and level, the hands on the knees, the head in line with the back
#   i'tidal  standing again, the arms at the sides
#   sujud    down knees first, then the hands, then the forehead and the nose: palms flat on the floor beside the
#            head (fingers to the qibla), elbows off the floor (a man's out from the sides, a woman's closer in),
#            the toes bent on the floor
#   julus    sitting back on the left foot laid flat, the right foot upright on its toes, the hands on the thighs
#   sujud    again, then up to qiyam (hands, knees, stand, the hands back on the chest)
# The feet stay where they stand: the toes never leave their spot (the heels rise over them, the left foot is laid
# under the seat and back). The knees, the palms and the forehead land on the floor (root z = 0), measured on the
# body (measure(): the foot, the knee and the head as point sets). In sujud the pelvis tilts SUJUD_HIPS degrees and the
# spine bends the rest of the way until the forehead is on the floor (_sujud: tilted 100 degrees the hull's lower
# panels lie along the shins, but the trousers' seat came through a robe's back in more places: 40 points on the
# agbada against 24 at 80; at 70 the forehead no longer reaches the floor). In ruku the pelvis tilts 32 degrees and
# the spine takes the rest: tilted further, the hull's front panel kicks back below the knee (rig.hull_angles is made
# for an upright pelvis) and the shins come through a robe's front.
# salahSit (loop): julus held for the tashahhud, the right hand's fingers raised and pointing ahead (the rig has no
# finger bones: the hand points, not the index alone), the head bowed, breathing.
# praise (loop): standing, both hands raised, palms forward, a slow sway (a church's worship).

SALAH_S = 10.0
# the heel's rise over the toes kneeling (a rigid foot: up on the toes, bent toward the qibla)
TUCK = 58.0
# the left foot laid under the seat in julus (the top of the foot on the floor, the sole up, the toes back)
FLAT = 161.0
SUJUD_HIPS = 80.0
# the share of sujud's spine bend taken low (Spine) rather than high (Chest)
SUJUD_SPLIT = 0.6
# the head's top this far below level in sujud (the forehead and the nose both on the floor)
SUJUD_HEAD = 12.0
_SALAH = {}


def _rx(deg):
	return Quaternion((1, 0, 0), float(np.radians(deg)))


def _pts(key, side='L'):
	"""a measured point set (offsets from its joint in the rest pose, the left side's; the right mirrors x)"""
	P = np.array(_CUR['ctx'].get(key) or [], dtype=np.float64).reshape(-1, 3)
	return P if side == 'L' else P * np.array([-1.0, 1.0, 1.0])


def _low(P, q):
	"""the lowest z of offsets P turned by the armature-space rotation q"""
	if not len(P):
		return 0.0
	return float((P @ np.array(q.to_matrix()).T)[:, 2].min())


def _keys(T, keys):
	"""a value from (time, value) keys: held before the first and after the last, eased between"""
	if T <= keys[0][0]:
		return keys[0][1]
	for (t0, v0), (t1, v1) in zip(keys, keys[1:]):
		if T <= t1:
			u = smooth((T - t0) / (t1 - t0)) if t1 > t0 else 1.0
			return v0 + (v1 - v0) * u
	return keys[-1][1]


def _track(T, keys):
	"""the two named keys either side of T and the eased blend between them"""
	if T <= keys[0][0]:
		return keys[0][1], keys[0][1], 0.0
	for (t0, a), (t1, b) in zip(keys, keys[1:]):
		if T <= t1:
			return a, b, (smooth((T - t0) / (t1 - t0)) if t1 > t0 else 1.0)
	return keys[-1][1], keys[-1][1], 0.0


def _legs_rest():
	R, par, order = rest_data(_CUR['arm'])
	g = {}
	for sd in ('L', 'R'):
		hip, kn, an = (R[f'{b}_{sd}'].translation.copy() for b in ('UpperLeg', 'LowerLeg', 'Foot'))
		g[sd] = (hip, kn, an, (kn - hip).length, (an - kn).length)
	return g


def _toe(sd):
	"""the toe's middle (the ball the heel rises over), as an offset from the ankle in the rest pose"""
	s = body.skeleton(_CUR['sex'])
	sc = s['foot_scale']
	sg = _sg(sd)
	an = s['ankle']
	return Vector((sg * 0.008, -0.152 * sc - float(an[1]), 0.026 * sc - float(an[2])))


def _foot_low(sd, q):
	"""the lowest z of the foot turned by q, from the ankle (the measured foot, else a rough one)"""
	P = _pts('foot_pts', sd)
	if len(P):
		return _low(P, q)
	s = body.skeleton(_CUR['sex'])
	sc = s['foot_scale']
	an = s['ankle']
	rough = np.array([[0, 0.034 * sc - an[1], 0.0 - an[2]], [0, -0.152 * sc - an[1], 0.0 - an[2]], [0, -0.194 * sc - an[1], 0.026 * sc - an[2]],
		[0, 0.034 * sc + 0.043 * sc - an[1], 0.046 * sc - an[2]], [0, -0.05 * sc - an[1], 0.075 * sc - an[2]], [0, 0.03 * sc - an[1], 0.12 * sc - an[2]]])
	return _low(rough, q)


def _foot_on_floor(sd, beta, settle):
	"""the ankle for a foot turned beta degrees about x (heel up) round its toe, the toe's middle kept where it stands
	and the foot's lowest point on the floor (less `settle`, as the planted standing feet)"""
	q = _rx(beta)
	g = _legs_rest()[sd]
	an0 = g[2]
	T = _toe(sd)
	toe_w = an0 + T
	A = toe_w - q @ T
	A.z = 0.0
	A.z = -_foot_low(sd, q) - settle
	return A, q


def _knee_low(sd, qs, qt):
	"""the lowest z round the knee joint: the shin's points turned by qs, the thigh's by qt"""
	lo = 0.0
	Ps, Pt = _pts('knee_shin', sd), _pts('knee_thigh', sd)
	if len(Ps):
		lo = min(lo, _low(Ps, qs))
	if len(Pt):
		lo = min(lo, _low(Pt, qt))
	if not len(Ps) and not len(Pt):
		lo = -0.055 * _CUR['ctx']['height'] / 1.72
	return lo


def _dir_q(d0, d1):
	return Vector(d0).normalized().rotation_difference(Vector(d1).normalized())


def _kneel_knee(sd, A, H_guess):
	"""the knee on the floor in front of the ankle A (the shin's length away), its joint as high as the knee's
	lowest point needs (two passes: the knee's shape turns with the shin)"""
	g = _legs_rest()[sd]
	hip0, kn0, an0, lu, lf = g
	hk = 0.055 * _CUR['ctx']['height'] / 1.72
	K = None
	for _ in range(3):
		e = float(np.arcsin(np.clip((A.z - hk) / lf, -0.99, 0.99)))
		K = Vector((kn0.x, A.y - lf * np.cos(e), hk))
		qs = _dir_q(an0 - kn0, A - K)
		qt = _dir_q(kn0 - hip0, K - H_guess)
		hk = -_knee_low(sd, qs, qt) + 0.0015
	K.z = hk
	e = float(np.arcsin(np.clip((A.z - hk) / lf, -0.99, 0.99)))
	K.y = A.y - lf * np.cos(e)
	return K


def _flat_ankle(sd, K, beta, out=0.0):
	"""the ankle behind the knee K (on the circle of the shin's length) for a foot turned beta, as low as the foot's
	lowest point allows; `out` turns the shin out to the side (the right foot beside the seat in julus)"""
	g = _legs_rest()[sd]
	lf = g[4]
	q = _rx(beta)
	# (laid flat, the skin over the ankle, half the foot's and half the shin's, sank 1.8 cm into the floor)
	z = -_foot_low(sd, q) - SETTLE + 0.013 * _CUR['ctx']['height'] / 1.72 * smooth((beta - TUCK) / (FLAT - TUCK))
	dz = z - K.z
	h = float(np.sqrt(max(lf * lf - dz * dz, 1e-6)))
	sg = _sg(sd)
	return Vector((K.x + sg * h * np.sin(np.radians(out)), K.y + h * np.cos(np.radians(out)), z)), q


TORSO = ['Hips', 'Spine', 'Chest', 'Neck', 'Head']
# the torso's key poses: Hips, Spine, Chest, Neck, Head about x (degrees forward); S (sujud) is solved
TORSO_KEYS = {
	'Q': (0, 1.5, -0.5, 5, 13), 'R': (32, 43, 15, -6, 2), 'I': (0, 0, 0, 3, 7),
	'D': (4, 12, 8, 2, 8), 'K': (5, 8, 4, 4, 10), 'J': (5, 3, 0, 5, 13), 'T': (5, 3, 0, 6, 16),
}


def _torso_key(name, k):
	"""the torso's key poses (rotations about x, degrees forward; Q qiyam, R ruku, I i'tidal, D half way down on
	the knees, K upright on the knees, S sujud (solved: _sujud), J julus)"""
	p = Pose()
	sujud = _sujud() if name == 'S' else None
	if sujud is not None:
		return sujud['torso']
	val = TORSO_KEYS[name]
	for b, v in zip(TORSO, val):
		p.r(b, X, v)
	return p


def _sujud():
	"""sujud's torso, solved once per rig: the pelvis at SUJUD_HIPS, the face down (the head's top SUJUD_HEAD below
	level), the spine bent until the head's lowest point (the forehead, the nose) is on the floor"""
	arm = _CUR['arm']
	key = ('sujud', arm.data.name, _CUR['sex'], len(_CUR['ctx'].get('head_pts') or []))
	hit = _SALAH.get(key)
	if hit is not None:
		return hit
	R, par, order = rest_data(arm)
	ctx = _CUR['ctx']
	H = _salah_hips(1.0, 5.0, 0.0, 0.0)[0]
	hd = np.radians(SUJUD_HEAD)
	up = Vector((0, -np.cos(hd), -np.sin(hd)))
	face = Vector((0, np.sin(hd), -np.cos(hd)))
	Ph = _pts('head_pts')
	h0 = R['Head'].translation

	def build(ex):
		p = Pose()
		p.r('Hips', X, SUJUD_HIPS).r('Spine', X, 8 + SUJUD_SPLIT * ex).r('Chest', X, 4 + (1 - SUJUD_SPLIT) * ex).r('Neck', X, 6)
		_place_hips(p, H)
		orient(arm, p, 'Head', up, face, Vector((0, 0, 1)), Vector((0, -1, 0)))
		M = fk(arm, p)
		hq = delta(M, R, 'Head')
		if len(Ph):
			low = M['Head'].translation.z + _low(Ph, hq)
		else:
			low = (M['Head'] @ R['Head'].inverted() @ (h0 + Vector((0, -0.09, 0.03)))).z - 0.02
		return p, low
	lo, hi = -40.0, 80.0
	for _ in range(22):
		mid = 0.5 * (lo + hi)
		p, low = build(mid)
		if low > 0.0025:
			lo = mid
		else:
			hi = mid
	p, low = build(0.5 * (lo + hi))
	M = fk(arm, p)
	t = Pose()
	for b in TORSO:
		t.rot[b] = [('L', local_quat(arm, b, p))]
	hit = {'torso': t, 'head_y': float(M['Head'].translation.y), 'head_low': low, 'chest': M['Chest'].translation.copy(), 'ex': 0.5 * (lo + hi)}
	_SALAH[key] = hit
	return hit


def _place_hips(p, H):
	"""sets the hips' offset so the hip joints' middle is at H with the pelvis as the pose turns it"""
	arm = _CUR['arm']
	R, par, order = rest_data(arm)
	p.loc[:] = (0, 0, 0)
	M = fk(arm, p)
	mid = (M['UpperLeg_L'].translation + M['UpperLeg_R'].translation) / 2
	d = H - mid
	p.loc[:] = (d.x, d.y, d.z)


def _salah_hips(kd, th, hb, drop):
	"""the hip joints' middle, the ankles, the knees on the floor and the feet's turns for the legs' state:
	kd 0 standing .. 1 on the knees, th the thighs' forward lean on the knees (degrees), hb the hips drawn back in
	ruku (0..1), drop the standing knees' give (metres)"""
	g = _legs_rest()
	k = _CUR['ctx']['height'] / 1.72
	feet, knees = {}, {}
	phi = TUCK * smooth(kd / 0.6)
	for sd in ('L', 'R'):
		A, q = _foot_on_floor(sd, phi, SETTLE)
		feet[sd] = (A, q)
	# standing: the hips over the ankles (drawn back in ruku), the legs straight but for a little give
	A_mid = (feet['L'][0] + feet['R'][0]) / 2
	hip_mid0 = (g['L'][0] + g['R'][0]) / 2
	an_mid0 = (g['L'][2] + g['R'][2]) / 2
	Ls = (hip_mid0 - an_mid0).length - 0.006 - drop
	dy = 0.09 * k * hb
	H_st = Vector((0.0, A_mid.y + dy + (hip_mid0.y - an_mid0.y), A_mid.z + float(np.sqrt(max(Ls * Ls - dy * dy, 1e-6)))))
	if kd <= 0.0:
		return H_st, feet, None
	# kneeling down: the shins swing forward over the ankles until the knees are on the floor
	lu = 0.5 * (g['L'][3] + g['R'][3])
	lf = 0.5 * (g['L'][4] + g['R'][4])
	A_end = {sd: _foot_on_floor(sd, TUCK, SETTLE)[0] for sd in ('L', 'R')}
	thr = np.radians(th)
	K_end = {}
	for sd in ('L', 'R'):
		Hg = A_end[sd] + Vector((0, -lf, lu))
		K_end[sd] = _kneel_knee(sd, A_end[sd], Hg)
	for sd in ('L', 'R'):
		A = feet[sd][0]
		e_end = float(np.arcsin(np.clip((A_end[sd].z - K_end[sd].z) / lf, -0.99, 0.99)))
		psi = (np.pi / 2 + e_end) * smooth(kd)
		K = A + Vector((0, -lf * np.sin(psi), lf * np.cos(psi)))
		K.x = g[sd][1].x
		if kd >= 1.0:
			K = K_end[sd].copy()
		knees[sd] = K
	K_mid = (knees['L'] + knees['R']) / 2
	w = smooth((kd - 0.1) / 0.8)
	hy = (1 - w) * A_mid.y + w * (K_mid.y + lu * np.sin(thr))
	dyk = hy - K_mid.y
	H_kn = Vector((0.0, hy, K_mid.z + float(np.sqrt(max(lu * lu - dyk * dyk, 1e-6)))))
	b = smooth(kd / 0.15)
	return H_st.lerp(H_kn, b), feet, knees


def _hand_frame(M, R, sd):
	"""a posed hand's grip point, fingers and palm (armature space)"""
	d0, n0 = palm0(sd)
	q = delta(M, R, f'Hand_{sd}')
	return M[f'Hand_{sd}'] @ grip_local(sd), q @ d0, q @ n0


def _arm_targets(p, mode, sd, extra=None):
	"""(grip, fingers, palm, elbow pole) for one hand in one of the prayer's hand places, on the pose so far"""
	arm = _CUR['arm']
	R, par, order = rest_data(arm)
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	sg = _sg(sd)
	woman = _CUR['sex'] == 'f'
	M = fk(arm, p)
	if mode == 'fold':
		# on the chest (the measured front of the chest), the left hand under, the right over its wrist
		cq = delta(M, R, 'Chest')
		fy, fz = ctx.get('fold', [-0.12 * k, float(body.skeleton(_CUR['sex'])['chest'][2]) + 0.04 * k])
		c0 = R['Chest'].translation
		if sd == 'L':
			g, f, n, pole = Vector((0.028 * k, fy + 0.012, fz)), Vector((-1, 0.05, 0.22)), Vector((0, 1, 0)), Vector((1, 0.5, -0.7))
		else:
			g, f, n, pole = Vector((0.05 * k, fy - 0.02 * k, fz - 0.012 * k)), Vector((1, 0.0, 0.05)), Vector((0.1, 1, 0)), Vector((-1, 0.5, -0.7))
		return M['Chest'] @ R['Chest'].inverted() @ g, cq @ f, cq @ n, pole
	if mode == 'side':
		q = Pose()
		q.loc[:] = p.loc
		q.rot = {b: list(v) for b, v in p.rot.items() if b not in ARMS}
		arms_down(q, 8)
		q.r(f'UpperArm_{sd}', X, 3)
		q.r(f'LowerArm_{sd}', HINGE[sd], 12)
		q.r(f'Hand_{sd}', HINGE[sd], 6)
		Mq = fk(arm, q)
		g, f, n = _hand_frame(Mq, R, sd)
		return g, f, n, Vector((sg * 0.4, 1, -0.3))
	if mode == 'knee':
		# the palm on the knee cap (a little above the joint), the fingers down the shin, the arm straight
		kq = delta(M, R, f'LowerLeg_{sd}')
		kn = M[f'LowerLeg_{sd}'].translation
		front = float(ctx.get('knee_front', 0.055 * k))
		g = kn + kq @ Vector((sg * 0.006, -(front - 0.006), 0.03 * k))
		return g, kq @ Vector((sg * 0.12, -0.15, -1)), kq @ Vector((-sg * 0.1, 1, 0)), Vector((sg * 1, 0.25, 0.1))
	if mode == 'floor':
		# palms flat on the floor beside the head, the fingers to the qibla, the elbows up (a man's out wide)
		# (KIT_REV 10: 2 cm further out, level with the ears: at 15 / 17.5 cm the palms lay 1.4 cm from the cheeks, inside
		# any hijab, khimar or big hairstyle)
		sj = _sujud()
		x = (0.17 if woman else 0.195) * k
		f, n, gz = _palm_down(sd)
		g = Vector((sg * x, sj['head_y'] - 0.035 * k, gz))
		return g, f, n, Vector((sg * (0.5 if woman else 1.0), 0.12, 0.6 if woman else 0.5))
	if mode == 'thigh':
		# the palm on the thigh near the knee, the fingers to the knee
		hp = M[f'UpperLeg_{sd}'].translation
		kn = M[f'LowerLeg_{sd}'].translation
		tq = delta(M, R, f'UpperLeg_{sd}')
		ax = (kn - hp)
		r = float(ctx.get('thigh_front', 0.07 * k))
		at = hp + ax * 0.72
		# the thigh's front at rest (-y) is up on the knees
		upv = tq @ Vector((0, -1, 0))
		g = at + upv * (r + 0.004 - 0.012) + Vector((-sg * 0.008, 0, 0))
		f = ax.normalized()
		n = -upv
		if extra == 'point':
			# the tashahhud without finger bones: the fingers raised off the knee, pointing ahead
			f = (ax.normalized() + upv * 0.42).normalized()
			n = (-upv + ax.normalized() * 0.42).normalized()
			g = g + upv * 0.012
		elif extra == 'index':
			# the tashahhud: the hand resting on the thigh on its folded fingers (fingers(): the middle, ring and
			# little fingers folded in, the index straight along the thigh to the qibla, a little raised)
			f = (ax.normalized() + upv * 0.16).normalized()
			n = (-upv + ax.normalized() * 0.16).normalized()
			g = g + upv * 0.017
		return g, f, n, Vector((sg * 0.8, 0.6, -0.1))
	raise ValueError(mode)


def _palm_down(sd):
	"""a hand flat on the floor, the fingers ahead: its fingers' and palm's directions and the grip point's height
	that puts the hand's lowest point on the floor (the fingers curl a little: the hand is tipped up until the
	heel of the palm and the finger tips both rest on it)"""
	arm = _CUR['arm']
	key = ('palm', arm.data.name, _CUR['sex'], sd)
	hit = _SALAH.get(key)
	if hit is not None:
		return hit
	R, par, order = rest_data(arm)
	sg = _sg(sd)
	d0, n0 = palm0(sd)
	P = _pts('hand_pts', sd)
	G = R[f'Hand_{sd}'].to_3x3() @ grip_local(sd)
	best = None
	for pitch in range(0, 31, 2):
		a_ = np.radians(pitch)
		f = Vector((sg * 0.06, -np.cos(a_), np.sin(a_))).normalized()
		n = Vector((0, -np.sin(a_), -np.cos(a_)))
		q = (frame(f, n) @ frame(d0, n0).transposed()).to_quaternion()
		low = _low(P, q) if len(P) else -0.02
		gz = 0.0015 - low + (q @ G).z
		if best is None or gz < best[2] - 1e-4:
			best = (f, n, gz)
	_SALAH[key] = best
	return best


def _place_arms(p, weights, extra=None):
	"""both hands by IK to the weighted blend of their places (weights: mode -> weight)"""
	tot = sum(weights.values())
	for sd in ('L', 'R'):
		G, F, N, Pl = Vector(), Vector(), Vector(), Vector()
		for mode, w in weights.items():
			if w <= 1e-4:
				continue
			g, f, n, pl = _arm_targets(p, mode, sd, extra if sd == 'R' else None)
			G += g * (w / tot)
			F += f.normalized() * w
			N += n.normalized() * w
			Pl += pl.normalized() * w
		place_hand(p, sd, G, F.normalized(), N.normalized(), Pl.normalized())
	return p


def _salah_legs(p, H, feet, knees, fl=0.0, out=0.0):
	"""the legs by IK: the hips' middle at H, each ankle on its target, the feet turned on the floor; fl lays the
	left foot flat under the seat (julus), out turns the right shin out beside it"""
	arm = _CUR['arm']
	R, par, order = rest_data(arm)
	_place_hips(p, H)
	for sd in ('L', 'R'):
		A, q = feet[sd]
		if knees is not None and (fl > 0 and sd == 'L' or out > 0 and sd == 'R'):
			K = knees[sd]
			if sd == 'L':
				beta = TUCK + (FLAT - TUCK) * fl
				A1, q = _flat_ankle(sd, K, beta)
				# (the foot is lifted a little while it turns over)
				A = A1 + Vector((0, 0, 0.03 * float(np.sin(np.pi * fl))))
			else:
				A1, q1 = _flat_ankle(sd, K, TUCK, out=12.0 * out)
				A = A.lerp(A1, out)
				q = _rx(TUCK) if out < 1 else q1
				q = Quaternion((0, 0, 1), float(np.radians(-10.0 * out))) @ q
		pole = (0, -1, 0)
		# (two_bone measures the knee from the bones' rest angle, which is 2.4 degrees bent: corrected by the
		# residual, as place_hand does)
		w_ = A.copy()
		for _ in range(3):
			two_bone(arm, p, f'UpperLeg_{sd}', f'LowerLeg_{sd}', f'Foot_{sd}', w_, pole, (1, 0, 0))
			w_ = w_ + (A - fk(arm, p)[f'Foot_{sd}'].translation)
		M = fk(arm, p)
		Dl = delta(M, R, f'LowerLeg_{sd}')
		p.rot[f'Foot_{sd}'] = [('Q', Dl.inverted() @ q)]
	return p


# the timeline (seconds): torso keys, legs, hands
SALAH_TORSO = [(0.0, 'Q'), (1.3, 'Q'), (2.0, 'R'), (3.0, 'R'), (3.6, 'I'), (4.2, 'I'), (4.6, 'D'), (4.95, 'K'),
	(5.6, 'S'), (6.45, 'S'), (7.05, 'J'), (7.6, 'J'), (8.2, 'S'), (8.85, 'S'), (9.2, 'K'), (9.5, 'D'), (9.8, 'I'), (10.0, 'Q')]
SALAH_HANDS = {
	'fold': [(0.0, 1), (1.3, 1), (1.9, 0), (9.4, 0), (9.95, 1)],
	'knee': [(1.3, 0), (1.9, 1), (3.0, 1), (3.5, 0)],
	'side': [(3.0, 0), (3.5, 1), (4.65, 1), (5.3, 0)],
	'floor': [(4.65, 0), (5.3, 1), (6.5, 1), (6.95, 0), (7.6, 0), (7.95, 1), (8.85, 1), (9.15, 0)],
	# (rising from the second sujud the hands push on the thighs, then fold on the chest)
	'thigh': [(6.5, 0), (6.95, 1), (7.6, 1), (7.95, 0), (8.85, 0), (9.15, 1), (9.4, 1), (9.95, 0)],
}


def salah(t, s):
	T = t * SALAH_S
	arm = _CUR['arm']
	kd = _keys(T, [(4.2, 0.0), (4.95, 1.0), (9.15, 1.0), (9.75, 0.0)])
	th = _keys(T, [(4.95, 0.0), (5.55, 5.0), (6.5, 5.0), (7.05, _julus_th()), (7.6, _julus_th()), (8.15, 5.0), (8.85, 5.0), (9.15, 0.0)])
	hb = _keys(T, [(1.3, 0.0), (2.0, 1.0), (3.0, 1.0), (3.6, 0.0)])
	fl = _keys(T, [(6.5, 0.0), (6.95, 1.0), (7.6, 1.0), (7.95, 0.0)])
	a, b, u = _track(T, SALAH_TORSO)
	p = Pose()
	pa, pb = _torso_key(a, 0), _torso_key(b, 0)
	slerp_rot(p, pa, pb, TORSO, u)
	H, feet, knees = _salah_hips(kd, th, hb, 0.0)
	# (in ruku the shoulders come forward with the arms reaching for the knees)
	p.r('Shoulder_L', Z, -9 * hb).r('Shoulder_R', Z, 9 * hb)
	_salah_legs(p, H, feet, knees, fl=fl, out=fl)
	_place_arms(p, {m: _keys(T, kk) for m, kk in SALAH_HANDS.items()})
	return p


def _julus_th():
	"""the thighs' forward lean sitting back on the left foot (degrees)"""
	arm = _CUR['arm']
	key = ('julus', arm.data.name, _CUR['sex'])
	hit = _SALAH.get(key)
	if hit is None:
		H, feet, knees = _salah_hips(1.0, 5.0, 0.0, 0.0)
		hz = _seat_z(knees)
		g = _legs_rest()
		lu = 0.5 * (g['L'][3] + g['R'][3])
		Kz = 0.5 * (knees['L'].z + knees['R'].z)
		hit = float(np.degrees(np.arccos(np.clip((hz - Kz) / lu, -1, 1))))
		_SALAH[key] = hit
	return hit


def _seat_z(knees):
	"""the hip joints' height sitting on the left foot laid flat: the foot's top, plus the seat's depth below the
	hip joints (measured: seat_below)"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	K = knees['L']
	A, q = _flat_ankle('L', K, FLAT)
	P = _pts('foot_pts', 'L')
	top = A.z + (float((P @ np.array(q.to_matrix()).T)[:, 2].max()) if len(P) else 0.05 * k)
	# (the heel and the sole under the seat bones; the seat sinks a little into the foot)
	# (seat_below is measured seated on a chair, the thighs level; sitting back on the heels the thighs slope down to
	# the knees and the seat comes lower under the hip joints: 1.2 cm off, the man sat 5 cm over his foot)
	return top + float(ctx.get('seat_below', 0.1 * k)) - 0.035 * k


def salah_sit(t, s):
	"""the tashahhud: julus held (sitting back on the left foot, the right foot upright), the hands on the thighs, the
	right hand's index pointing ahead along the thigh (the other fingers folded in; raised a little once a loop, at the
	shahada), the left hand flat, the head bowed, breathing"""
	ph = TAU * t
	br = S(ph * 2)
	p = _torso_key('T', 0)
	p.r('Chest', X, -0.8 * br).r('Spine', X, 0.4 * br)
	p.r('Shoulder_L', Y, -0.8 * br).r('Shoulder_R', Y, 0.8 * br)
	H, feet, knees = _salah_hips(1.0, _julus_th(), 0.0, 0.0)
	_salah_legs(p, H, feet, knees, fl=1.0, out=1.0)
	if has_fingers():
		_place_arms(p, {'thigh': 1.0}, extra='index')
		lift = bump(t, 0.3, 0.7)
		fingers(p, 'R', -26 - 12 * lift, 74)
		fingers(p, 'L', -12, -12)
	else:
		_place_arms(p, {'thigh': 1.0}, extra='point')
	return p


def praise(t, s):
	"""standing worship: both hands raised (palms forward, elbows soft), the face lifted, a slow sway"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	p, w, br = stand_base(t, s, sway=0.012)
	plant_feet(p, s)
	ph = TAU * t
	p.r('Spine', X, -1.5).r('Chest', X, -3 - 0.8 * br).r('Chest', Y, -1.5 * w)
	p.r('Neck', X, -5).r('Head', X, -9 + 1.5 * S(ph * 2)).r('Head', Y, 4 * w)
	M = fk(_CUR['arm'], p)
	for sd in ('L', 'R'):
		sg = _sg(sd)
		sh = M[f'UpperArm_{sd}'].translation
		# up and out in a V, swaying with the body, the hands a little out of step
		sw = 0.035 * k * S(ph + (0.5 if sd == 'L' else 0.0))
		g = sh + Vector((sg * 0.27 * k + sw, -0.07 * k, 0.5 * k + 0.012 * k * br))
		place_hand(p, sd, g, (sg * 0.3, -0.12, 1), (0, -1, 0.3), (sg * 1, 0.6, -0.2))
	return p


# ------------------------------------------------------------------ worship halls (KIT_REV 9): khutbah, readSeated, sing

KHUTBAH_S = 6.0


def khutbah(t, s):
	"""the imam's sermon at the minbar: standing tall, the gaze moving slowly over the congregation, measured gestures of
	the right hand (an open hand at chest height on two beats, then the index raised for emphasis), the left hand at
	rest at the side"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	arm = _CUR['arm']
	p, w, br = stand_base(t, s, sway=0.004)
	plant_feet(p, s)
	ph = TAU * t
	p.r('Spine', X, -1.0).r('Chest', X, -1.5)
	look = S(ph)
	p.r('Chest', Z, 3 * look).r('Neck', Z, 5 * look).r('Head', Z, 11 * look)
	# the speech's stresses: small nods, stronger in the middle of each gesture
	p.r('Head', X, 3 + 2.0 * S(ph * 6) * (0.6 + 0.4 * S(ph * 2)))
	arms_down(p, 9)
	for sd in ('L', 'R'):
		p.r(f'UpperArm_{sd}', X, 2)
		p.r(f'LowerArm_{sd}', HINGE[sd], 16)
		p.r(f'Hand_{sd}', HINGE[sd], 6)
	M = fk(arm, p)
	ch = M['Chest'].translation
	sh = M['UpperArm_R'].translation
	arm_r = ['UpperArm_R', 'LowerArm_R', 'Hand_R']
	wA = ramp(t, 0.04, 0.15, 0.38, 0.5)
	wB = ramp(t, 0.55, 0.65, 0.85, 0.96)
	if wA > 0:
		a = Pose()
		a.loc[:] = p.loc
		a.rot = {b: list(v) for b, v in p.rot.items()}
		# an open hand, palm up, fingers ahead, at the lower chest; two beats while it is out
		beat = 0.016 * k * bump(t, 0.15, 0.265) - 0.012 * k * bump(t, 0.265, 0.38)
		place_hand(a, 'R', (-0.17 * k, ch.y - 0.31 * k, ch.z - 0.08 * k + beat), (0.25, -1, 0.22), (-0.3, -0.15, 1), (-0.9, 0.4, -0.6))
		slerp_rot(p, p, a, arm_r, wA)
		fingers(p, 'R', -10 * wA, -8 * wA)
	if wB > 0:
		b = Pose()
		b.loc[:] = p.loc
		b.rot = {bn: list(v) for bn, v in p.rot.items()}
		# the index raised at the shoulder, the palm forward
		rise = 0.012 * k * bump(t, 0.65, 0.85)
		place_hand(b, 'R', (-0.24 * k, ch.y - 0.29 * k, sh.z + 0.03 * k + rise), (0.12, -0.35, 1), (0.15, -1, 0.1), (-1, 0.2, -0.6))
		slerp_rot(p, p, b, arm_r, wB)
		fingers(p, 'R', -26 * wB, 72 * wB)
	return p


READ_S = 4.0


def _cross_legs(p, H):
	"""sitting cross-legged on the floor: the hip joints' middle at H, the knees out to the sides, the right shin in
	front of the left, each foot under the other knee lying on its outside edge"""
	arm = _CUR['arm']
	R, par, order = rest_data(arm)
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	_place_hips(p, H)
	az = ctx.get('cross_ankle', 0.07 * k)
	# (the left foot under the right knee, the right shin over it, a little higher and further forward)
	targets = {'L': Vector((-0.06 * k, H.y - 0.27 * k, az)), 'R': Vector((0.07 * k, H.y - 0.35 * k, az + 0.035 * k))}
	for sd in ('L', 'R'):
		sg = _sg(sd)
		A = targets[sd]
		w_ = A.copy()
		for _ in range(3):
			two_bone(arm, p, f'UpperLeg_{sd}', f'LowerLeg_{sd}', f'Foot_{sd}', w_, (sg * 1.0, -0.35, 0.2), (1, 0, 0))
			w_ = w_ + (A - fk(arm, p)[f'Foot_{sd}'].translation)
		# the foot points on along the shin, on its outer edge (the sole turned up towards the body)
		p.rot.pop(f'Foot_{sd}', None)
		p.r(f'Foot_{sd}', X, 32).r(f'Foot_{sd}', Y, sg * 48)
	return p


def _book_frame(M, k):
	"""the open book held over the lap (armature space): its spine's middle, across (to the figure's left), up the
	page and out of the pages (towards the face). It rides on the spine bone, so it sways with the body"""
	R, par, order = rest_data(_CUR['arm'])
	sp = M['Spine']
	q = delta(M, R, 'Spine')
	c = sp.translation + q @ Vector((0.0, -0.27 * k, 0.1 * k))
	tilt = np.radians(52.0)
	up = q @ Vector((0.0, np.cos(tilt), np.sin(tilt)))
	out = q @ Vector((0.0, -np.sin(tilt), np.cos(tilt)))
	across = q @ Vector((1.0, 0.0, 0.0))
	return c, across, up, out


# the book's hold (book space: across, up the page, out of the pages; metres): each hand behind the outer edge of its
# page block, low down, the palm on the cover
BOOK_GRIP = (0.098, -0.03, -0.024)


def read_seated(t, s):
	"""sitting cross-legged on the floor, an open book held in both hands over the lap, the head bowed to it, a slow
	gentle sway (the book rides with the body: the kit's book prop is on the left hand)"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	arm = _CUR['arm']
	ph = TAU * t
	br = S(ph * 2)
	sway = S(ph)
	p = Pose()
	p.r('Hips', X, 4)
	p.r('Spine', X, 5 + 2.2 * sway + 0.4 * br).r('Chest', X, 5 + 1.2 * sway - 0.8 * br)
	p.r('Neck', X, 9).r('Head', X, 17 + 1.5 * S(ph * 2 + 1)).r('Head', Z, 3 * S(ph + 0.4))
	p.r('Shoulder_L', Y, -0.8 * br).r('Shoulder_R', Y, 0.8 * br)
	_cross_legs(p, Vector((0.0, 0.02 * k, ctx.get('cross_hip', 0.12 * k))))
	M = fk(arm, p)
	c, across, up, out = _book_frame(M, k)
	for sd in ('L', 'R'):
		sg = _sg(sd)
		gx, gy, gz = BOOK_GRIP
		g = c + across * (sg * gx) + up * gy + out * gz
		f = (-across * sg * 0.55 + up * 0.75 + out * 0.1).normalized()
		place_hand(p, sd, g, f, out, Vector((sg * 0.9, 0.4, -0.7)))
		# (the fingers flat along the back of the cover: curled, as a hand round a cup, their tips came through the pages)
		fingers(p, sd, -16, -18)
	return p


def book_pose(arm_ob, sex):
	"""the book's frame at readSeated's first frame and the left hand's posed matrix there (props.book places the book
	in the hand's rest space with them)"""
	use(arm_ob, sex)
	s = body.skeleton(sex)
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	p = read_seated(0.0, s)
	M = fk(arm_ob, p)
	c, across, up, out = _book_frame(M, k)
	return c, across, up, out, M['Hand_L']


SING_S = 2.0


def sing(t, s):
	"""a choir: swaying from foot to foot, clapping on beats two and four, the face lifted to sing"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	arm = _CUR['arm']
	ph = TAU * t
	sway = S(ph)
	dip = 0.5 - 0.5 * C(TAU * t * 2)
	p = Pose()
	p.loc[:] = (0.02 * k * sway, 0.0, -0.006 - 0.01 * dip)
	p.r('Hips', Y, 3 * sway)
	p.r('Spine', Y, -2 * sway).r('Spine', X, 1.0)
	p.r('Chest', Y, -1.5 * sway).r('Chest', X, -2.5)
	p.r('Neck', X, -3).r('Head', X, -7 + 2 * S(ph * 2)).r('Head', Y, 4 * sway).r('Head', Z, 5 * S(ph + 0.7))
	plant_feet(p, s)
	M = fk(arm, p)
	ch = M['Chest'].translation
	# the hands meet at t = 0.25 and 0.75 (the grip points sit 1.2 cm off each palm: met, they cross by 2.4 cm)
	open_ = abs(float(S(TAU * (t - 0.25))))
	sep = -0.021 * k + 0.25 * k * open_ ** 0.8
	cx = 0.012 * k * sway
	for sd in ('L', 'R'):
		sg = _sg(sd)
		g = (cx + sg * sep / 2, ch.y - 0.27 * k, ch.z - 0.06 * k + 0.035 * k * open_)
		place_hand(p, sd, g, (sg * 0.12, -0.5, 1), (-sg, -0.15, 0.05), (sg * 1, 0.5, -0.8))
		fingers(p, sd, -8, -8)
	return p


# ------------------------------------------------------------------ work clips (KIT_REV 11, docs/WORK-SPEC.md §9.1)
#
# carry      2.0 s  both forearms forward at waist height, the palms on a carton's sides (40 cm wide) just over its bottom,
#                   the fingers curled under its bottom edge, elbows in, the body leaning back a little against the load,
#                   breathing, the head up
# carryWalk  1.0 s  walk's legs and hips (the same ground speed: character.ts CLIP_SPEED.walk) with carry's arms locked to the
#                   chest; the chest turns against the hips' swing, so the load stays square
# handOver   1.2 s  once: from idle's first frame the right hand comes up to a forward reach at chest height, palm up, holds
#                   0.3 s and goes back; a small nod while it holds. Ends on idle's first frame
# write      3.0 s  a clipboard at the lower chest on the left palm (the fingers flat on its back: the rig has no thumb to
#                   close round its edge), the right hand writing two lines a loop in small strokes; the head bowed to it,
#                   looking up once a loop
#
# The things held are kept on the chest (the carton, the board) or on the right palm (what handOver gives), and the
# manifest says where (holds(): grip.both, the carton's bottom's middle in the Chest bone's space, and poses[sex].holds:
# each held thing's bone, point and turn, for a prop built upright with y up and z forward). The hands are put on them by
# IK every frame, so the game can hang a prop on that bone and the hands stay on it. A palm turned up turns the forearm
# part of the way (place_hand_tw(share=)): the whole turn at the wrist pinched it.

# the carton (metres: across, up, forward; the game's two-hand props are this wide), its middle this far in front of the root
# (x k); the palms on its sides (their grip points 1.2 cm in from the skin) this far behind its middle and this far over its
# bottom; the fingers curl under its bottom edge
CARRY_BOX = (0.40, 0.28, 0.30)
CARRY_FWD = 0.355
CARRY_BACK = 0.03
CARRY_OVER = 0.05
# the clipboard (across, along the page, thickness) and its tilt up from lying flat (degrees)
BOARD = (0.23, 0.32, 0.012)
BOARD_TILT = 42.0
WRITE_S = 3.0
HANDOVER_S = 1.2
_WORK = {}


def _twist_deg(q, axis):
	"""the signed twist (degrees) of the rotation q about the unit axis"""
	a = Vector(axis).normalized()
	v = Vector((q.x, q.y, q.z))
	ang = float(np.degrees(2.0 * np.arctan2(v.dot(a), q.w)))
	return (ang + 180.0) % 360.0 - 180.0


def place_hand_tw(p, side, grip, fingers, palm, pole, share=0.5, iters=4):
	"""place_hand, with `share` of the hand's turn about the forearm taken by the forearm (the rest stays at the wrist):
	palm up, the whole turn at the wrist pinched it like a sweet wrapper"""
	arm = _CUR['arm']
	R, par, order = rest_data(arm)
	G = grip_local(side)
	d0, n0 = palm0(side)
	target = Vector(grip)
	w = target.copy()
	tw = 0.0
	for _ in range(iters):
		two_bone(arm, p, f'UpperArm_{side}', f'LowerArm_{side}', f'Hand_{side}', w, pole, HINGE[side], twist=tw)
		orient(arm, p, f'Hand_{side}', fingers, palm, d0, n0)
		M = fk(arm, p)
		w = w + (target - M[f'Hand_{side}'] @ G)
		qr = delta(M, R, f'LowerArm_{side}').inverted() @ delta(M, R, f'Hand_{side}')
		tw = share * (_twist_deg(qr, d0) + tw)
	# (the last turn changes the hand's place a little: put it back once more)
	for _ in range(2):
		two_bone(arm, p, f'UpperArm_{side}', f'LowerArm_{side}', f'Hand_{side}', w, pole, HINGE[side], twist=tw)
		orient(arm, p, f'Hand_{side}', fingers, palm, d0, n0)
		w = w + (target - fk(arm, p)[f'Hand_{side}'] @ G)
	return p


def wrist_twist(p, side):
	"""(forearm, wrist) turn of a pose's arm about the forearm, degrees (clipcheck)"""
	arm = _CUR['arm']
	R, par, order = rest_data(arm)
	M = fk(arm, p)
	d0, n0 = palm0(side)
	qf = delta(M, R, f'LowerArm_{side}')
	qu = delta(M, R, f'UpperArm_{side}')
	qr = delta(M, R, f'LowerArm_{side}').inverted() @ delta(M, R, f'Hand_{side}')
	return round(_twist_deg(qu.inverted() @ qf, d0), 1), round(_twist_deg(qr, d0), 1)


def chest_carry(M):
	"""the transform that carries rest-pose points with the posed chest (armature space)"""
	R, par, order = rest_data(_CUR['arm'])
	return M['Chest'] @ R['Chest'].inverted()


def _carry_torso(t, s):
	"""carry's body: standing on planted feet, leaning back a little against the load, breathing, the head up"""
	p, w, br = stand_base(t, s, sway=0.003)
	plant_feet(p, s)
	ph = TAU * t
	p.r('Spine', X, -2.5).r('Chest', X, -1.0)
	p.r('Neck', X, -1.5).r('Head', X, -3 + 1.2 * S(ph * 2 + 0.7)).r('Head', Z, 4 * S(ph + 0.3) * bump(t, 0.1, 0.9))
	return p


def _carry_box():
	"""the carton's support point (the middle of its bottom) in rest-pose coordinates carried by the chest, solved once
	per rig on carry's first frame: CARRY_FWD in front of the root, as high as puts the palms (CARRY_OVER over the bottom)
	a little under elbow height, the upper arms hanging 12 degrees forward (elbows in at the sides)"""
	arm = _CUR['arm']
	key = ('carry', arm.data.name, _CUR['sex'])
	hit = _WORK.get(key)
	if hit is not None:
		return hit
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	s = body.skeleton(_CUR['sex'])
	R, par, order = rest_data(arm)
	p = _carry_torso(0.0, s)
	M = fk(arm, p)
	sh = M['UpperArm_L'].translation
	lu = (R['LowerArm_L'].translation - R['UpperArm_L'].translation).length
	# (the forearms slope down a little from the elbows to the palms: waist height)
	z = sh.z - lu * float(np.cos(np.radians(12))) - 0.045 * k - CARRY_OVER
	S_ = Vector((0.0, -CARRY_FWD * k, z))
	P = chest_carry(M).inverted() @ S_
	_WORK[key] = P
	return P


def _carry_arms(p, k):
	"""both palms on the carton's sides (it rides on the chest), the thumbs up, the hands pointing forward and down and
	the fingers curled in under its bottom edge: a closed grip round the box"""
	M = fk(_CUR['arm'], p)
	T = chest_carry(M)
	cq = T.to_quaternion()
	P = _carry_box()
	# (the palm 8 mm off the side: the thumb, modelled standing out on the palm side, and the fingers' pads fill it)
	half = 0.5 * CARRY_BOX[0] + 0.008 - 0.012
	for sd in ('L', 'R'):
		sg = _sg(sd)
		g = T @ (P + Vector((sg * half, CARRY_BACK * k, CARRY_OVER)))
		place_hand_tw(p, sd, g, cq @ Vector((sg * 0.04, -0.7, -0.71)), cq @ Vector((-sg, 0.0, 0.0)), Vector((sg * 0.5, 0.6, -1.0)), share=0.4)
		fingers(p, sd, 16, 24)
	return p


def carry(t, s):
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	p = _carry_torso(t, s)
	return _carry_arms(p, k)


def carry_walk(t, s):
	"""walk's legs, hips and bounce with carry's arms (carry's first frame, locked to the chest)"""
	ph = TAU * t
	p = walk(t, s)
	for b in ARMS + ['Shoulder_L', 'Shoulder_R'] + list(rig.FINGER_BONES):
		p.rot.pop(b, None)
	# the torso as carry's (leaning back), the chest turned against the hips' swing so the load stays square
	p.rot['Spine'] = [(X, -2.5 + 1.0 + 0.6 * C(2 * ph))]
	p.rot['Chest'] = [(Z, -7 * S(ph)), (X, -1.0 + 0.6 * C(2 * ph))]
	p.rot['Neck'] = [(Z, 1.5 * S(ph)), (X, -1.5 + 2.0)]
	p.rot['Head'] = [(X, -3 + 1.0 * C(2 * ph))]
	arms = _carry_locked()
	for b, v in arms.items():
		p.rot[b] = list(v)
	return p


def _carry_locked():
	"""carry's arms on its first frame as bone-local rotations (the shoulders, arms, hands and fingers)"""
	arm = _CUR['arm']
	key = ('carryArms', arm.data.name, _CUR['sex'])
	hit = _WORK.get(key)
	if hit is None:
		s = body.skeleton(_CUR['sex'])
		p = carry(0.0, s)
		bones = ARMS + ['Shoulder_L', 'Shoulder_R'] + [b for b in rig.FINGER_BONES if b in arm.data.bones]
		hit = {b: [('L', local_quat(arm, b, p))] for b in bones}
		_WORK[key] = hit
	return hit


def hand_over(t, s):
	"""idle's first frame; the right hand comes up from the side to a forward reach at chest height, palm up, holds,
	goes back; a small nod while it holds"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	arm = _CUR['arm']
	p = idle(0.0, s)
	T = t * HANDOVER_S
	# (0.4 s up, 0.3 s held, 0.4 s back, 0.1 s on idle's first frame)
	r = ramp(T, 0.0, 0.42, 0.72, 1.1)
	if r <= 0.0:
		return p
	p.r('Spine', X, 3.0 * r).r('Chest', Z, 5.0 * r).r('Chest', X, 1.0 * r)
	p.r('Head', X, 7.0 * bump(T, 0.32, 0.86))
	q = _hand_over_reach(s)
	slerp_rot(p, p, q, ['UpperArm_R', 'LowerArm_R', 'Hand_R', 'Index_R', 'Fingers_R'] if has_fingers() else ['UpperArm_R', 'LowerArm_R', 'Hand_R'], r)
	return p


def _hand_over_reach(s):
	"""handOver's held reach (cached per rig): the right palm up at chest height, 40 cm in front of the chest"""
	arm = _CUR['arm']
	key = ('give', arm.data.name, _CUR['sex'])
	hit = _WORK.get(key)
	if hit is not None:
		return hit
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	q = idle(0.0, s)
	q.r('Spine', X, 3.0).r('Chest', Z, 5.0).r('Chest', X, 1.0)
	M = fk(arm, q)
	ch = M['Chest'].translation
	place_hand_tw(q, 'R', (-0.1 * k, ch.y - 0.42 * k, ch.z - 0.07 * k), (0.2, -1.0, 0.08), (0.08, -0.12, 1.0), (-0.75, 0.45, -0.7))
	# (an open palm: the fingers straightened from their modelled curl)
	fingers(q, 'R', -14, -16)
	_WORK[key] = q
	return q


def _board_frame(M, k):
	"""the clipboard held at the lower chest (armature space): its middle, across (to the figure's left), out of its face
	(up and back, to the eyes) and up the page (forward and up); it rides on the chest"""
	T = chest_carry(M)
	cq = T.to_quaternion()
	key = ('board0', _CUR['arm'].data.name, _CUR['sex'])
	c0 = _WORK.get(key)
	if c0 is None:
		s = body.skeleton(_CUR['sex'])
		# (rest-pose numbers: a little left of the middle, 30 cm in front of the chest bone's root, 11 cm under it)
		c0 = Vector((0.03 * k, float(s['chest'][1]) - 0.3 * k, float(s['chest'][2]) - 0.11 * k))
		_WORK[key] = c0
	a = np.radians(BOARD_TILT)
	across = cq @ Vector((1.0, 0.0, 0.0))
	out = cq @ Vector((0.0, float(np.sin(a)), float(np.cos(a))))
	up = cq @ Vector((0.0, -float(np.cos(a)), float(np.sin(a))))
	return T @ c0, across, out, up


def _write_torso(t, s):
	p, w, br = stand_base(t, s, sway=0.004)
	plant_feet(p, s)
	return p, w, br


def write(t, s):
	"""a clipboard on the left forearm and palm, the right hand writing on it (small strokes, a line lower each half
	loop), the head bowed to it, looking up once a loop"""
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	arm = _CUR['arm']
	ph = TAU * t
	p, w, br = _write_torso(t, s)
	look = ramp(t, 0.58, 0.68, 0.8, 0.9)
	p.r('Spine', X, 2.5).r('Chest', X, 1.5)
	p.r('Neck', X, 6.0 * (1 - look)).r('Head', X, 11.0 * (1 - look) - 2.0 * look).r('Head', Z, -4.0 * (1 - look) + 3.0 * look)
	M = fk(arm, p)
	c, across, out, up = _board_frame(M, k)
	bw, bl, bt = BOARD
	# the left hand behind the board's lower left part, the palm on its back (the grip point 1.2 cm off the palm: 2 mm of
	# air), the fingers up the page and a little in, lying on it (the rig has no thumb to close round an edge)
	gL = c + across * (0.06 * k) - up * (0.07 * k) - out * (0.5 * bt + 0.002 - 0.012)
	place_hand_tw(p, 'L', gL, (up * 0.92 - across * 0.3).normalized(), out, Vector((0.9, 0.35, -0.75)))
	fingers(p, 'L', -12, -12)
	# the right hand writes: two lines a loop, each from the page's left (+across) to its right in small strokes (four
	# words), then back to the next line's start with the pen lifted; the pen also lifts between words and while the head is
	# up (the second line runs back to the first at the loop's end)
	half = (t * 2.0) % 1.0
	first = t < 0.5
	go = min(half / 0.85, 1.0)
	back = smooth((half - 0.85) / 0.15) if half > 0.85 else 0.0
	u = go * (1.0 - back)
	word = (go * 4.0) % 1.0
	sx = 0.055 * k - 0.12 * k * u + 0.005 * k * S(TAU * word * 3) * (1.0 - back)
	l0, l1 = (0.04 * k, 0.005 * k) if first else (0.005 * k, 0.04 * k)
	sy = l0 + (l1 - l0) * back + 0.004 * k * S(TAU * word * 3 + 1.2) * (1.0 - back)
	lift = 0.01 * k * bump(word, 0.82, 1.0) * (1.0 - back) + 0.018 * k * float(np.sin(np.pi * back)) + 0.02 * k * look
	gR = c + across * sx + up * sy + out * (0.5 * bt + 0.026 * k + lift)
	place_hand_tw(p, 'R', gR, (up * 0.75 + across * 0.55).normalized(), -out, Vector((-0.9, 0.3, -0.6)), share=0.4)
	# (a pen grip: the three fingers folded, the index curled over them)
	fingers(p, 'R', 34, 58)
	return p


def holds(arm_ob, sex):
	"""where the work clips' held things are, per body (manifest poses[sex].holds; each: bone, point and turn in the bone's
	own space, kit metres, a prop built upright with y up and z forward; glTF keeps Blender's bone axes): the carton (on the
	Chest bone, its bottom's middle on the support point; grip.both is the same point), the clipboard (on the left hand:
	its middle, y out of its face, z up the page) and what handOver gives (on the right palm at the hold: y out of the palm,
	z along the fingers)"""
	use(arm_ob, sex)
	s = body.skeleton(sex)
	ctx = _CUR['ctx']
	k = ctx['height'] / 1.72
	R, par, order = rest_data(arm_ob)

	def bone_frame(Mb, at, x, y, z):
		Bi = Mb.inverted()
		pt = Bi @ at
		rq = Mb.to_quaternion().inverted()
		m = Matrix((rq @ x, rq @ y, rq @ z)).transposed()
		q = m.to_quaternion()
		return [round(float(v), 4) for v in pt], [round(float(q.x), 5), round(float(q.y), 5), round(float(q.z), 5), round(float(q.w), 5)]

	out = {}
	p = carry(0.0, s)
	M = fk(arm_ob, p)
	T = chest_carry(M)
	cq = T.to_quaternion()
	at = T @ _carry_box()
	pt, q = bone_frame(M['Chest'], at, cq @ Vector((1, 0, 0)), cq @ Vector((0, 0, 1)), cq @ Vector((0, -1, 0)))
	out['box'] = {'bone': 'Chest', 'at': pt, 'q': q, 'size': list(CARRY_BOX)}
	p = write(0.0, s)
	M = fk(arm_ob, p)
	c, across, outv, up = _board_frame(M, k)
	pt, q = bone_frame(M['Hand_L'], c, across, outv, up)
	out['board'] = {'bone': 'Hand_L', 'at': pt, 'q': q, 'size': list(BOARD)}
	p = _hand_over_reach(s)
	M = fk(arm_ob, p)
	Hm = M['Hand_R']
	hq = delta(M, R, 'Hand_R')
	d0, n0 = palm0('R')
	g = Hm @ grip_local('R')
	yv = (hq @ n0).normalized()
	zv = (hq @ d0)
	zv = (zv - yv * zv.dot(yv)).normalized()
	pt, q = bone_frame(Hm, g - yv * 0.008, yv.cross(zv), yv, zv)
	out['give'] = {'bone': 'Hand_R', 'at': pt, 'q': q}
	# a cup (or any one-hand thing) in carry's / carryWalk's right hand: upright, its side in the palm (the fingers curled
	# round it), 3.5 cm from the grip point to its axis
	p = carry(0.0, s)
	M = fk(arm_ob, p)
	Hm = M['Hand_R']
	hq = delta(M, R, 'Hand_R')
	pn = (hq @ n0).normalized()
	g = Hm @ grip_local('R')
	yv = Vector((0.0, 0.0, 1.0))
	zv = Vector((0.0, -1.0, 0.0))
	pt, q = bone_frame(Hm, g + pn * 0.023 - yv * 0.04, yv.cross(zv), yv, zv)
	out['cup'] = {'bone': 'Hand_R', 'at': pt, 'q': q}
	_rest_pose(arm_ob)
	return out


def _thin(pts, tol=0.004):
	"""drops the points of a (time, weight) curve that its neighbours' straight line already gives"""
	out = [pts[0]]
	for i in range(1, len(pts) - 1):
		(t0, w0), (t1, w1), (t2, w2) = out[-1], pts[i], pts[i + 1]
		lin = w0 + (w2 - w0) * (t1 - t0) / max(t2 - t0, 1e-9)
		if abs(lin - w1) > tol:
			out.append(pts[i])
	out.append(pts[-1])
	return out


def pose_key_curves():
	"""the floor correctives' weights over each clip's time (manifest.poseKeys: key -> clip -> [[seconds, weight],
	...], straight lines between): sujud and julus follow salah's torso key poses (SALAH_TORSO: S, J), salahSit is julus
	and readSeated cross-legged throughout (garments.floor_layers makes the keys)"""
	out = {'sujud': {}, 'julus': {}, 'cross': {}}
	for key, letter in (('sujud', 'S'), ('julus', 'J')):
		pts = []
		for i in range(int(round(SALAH_S * 20)) + 1):
			T = i / 20.0
			a, b, u = _track(T, SALAH_TORSO)
			w = (1 - u) * (a == letter) + u * (b == letter)
			pts.append([round(T, 3), round(float(w), 3)])
		out[key]['salah'] = _thin(pts)
	out['julus']['salahSit'] = [[0.0, 1.0]]
	out['cross']['readSeated'] = [[0.0, 1.0]]
	return out


CLIPS = {
	'idle': (idle, 3.0), 'walk': (walk, 1.0), 'run': (run, 2 / 3), 'wave': (wave, 2.0),
	'sit': (sit, 2.0), 'dance': (dance, 2.0), 'shiver': (shiver, 1.0), 'cheer': (cheer, 2.0),
	# the sim's clips (docs/SIM-SPEC.md §4.1)
	'sleep': (sleep, 4.0), 'wake': (wake, 1.6), 'sitEat': (sit_eat, 2.0), 'sitType': (sit_type, 2.0),
	'talk': (talk, 3.0), 'pray': (pray, 4.0), 'lift': (lift, 2.0), 'browse': (browse, 3.0),
	'ride': (ride, 1.0), 'cook': (cook, 2.0),
	# prayer (owner, 12 Oct): one rak'ah of salah, the tashahhud sitting, standing praise with the hands raised
	'salah': (salah, SALAH_S), 'salahSit': (salah_sit, 4.0), 'praise': (praise, 4.0),
	# worship halls (KIT_REV 9): the imam at the minbar, reading cross-legged on the floor, a choir
	'khutbah': (khutbah, KHUTBAH_S), 'readSeated': (read_seated, READ_S), 'sing': (sing, SING_S),
	# work (KIT_REV 11, docs/WORK-SPEC.md §9.1): carrying a carton standing and walking, handing something over, writing on
	# a clipboard
	'carry': (carry, 2.0), 'carryWalk': (carry_walk, 1.0), 'handOver': (hand_over, HANDOVER_S), 'write': (write, WRITE_S),
}


# ------------------------------------------------------------------ keying

def make_action(arm_ob, sex, name, fn, dur):
	s = body.skeleton(sex)
	n = int(round(dur * FPS))
	act = bpy.data.actions.get(name)
	if act:
		bpy.data.actions.remove(act)
	act = bpy.data.actions.new(name)
	act.use_fake_user = True
	rest = {b.name: b.matrix_local.to_quaternion() for b in arm_ob.data.bones}
	hips_rest = arm_ob.data.bones['Hips'].matrix_local.to_3x3()
	frames = list(range(n + 1))
	# (the hull bones are never keyed: they are driven from the legs, rig.hull_angles)
	keyed = [b for b in rig.BONES if b not in rig.HULL]
	quats = {b: [] for b in keyed}
	locs = []
	once = name.split('_')[-1] in ONCE
	for f in frames:
		# loops end on their first frame; a one-shot clip runs t = 0..1 (wake ends where it started anyway)
		t = f / n if once else (f % n) / n
		p = fn(t, s)
		for b in keyed:
			q = local_quat(arm_ob, b, p)
			if quats[b] and quats[b][-1].dot(q) < 0:
				q.negate()
			quats[b].append(q)
		locs.append(hips_rest.inverted() @ Vector(tuple(p.loc)))
	# (the finger bones only in the clips that pose them: three.js blends the others back to the rest curl)
	keyed = [b for b in keyed if b not in rig.FINGER_BONES or any(abs(q.w) < 0.99999 for q in quats[b])]
	for b in keyed:
		path = f'pose.bones["{b}"].rotation_quaternion'
		for i in range(4):
			fc = act.fcurves.new(path, index=i, action_group=b)
			fc.keyframe_points.add(len(frames))
			co = np.empty(len(frames) * 2)
			co[0::2] = frames
			co[1::2] = [q[i] for q in quats[b]]
			fc.keyframe_points.foreach_set('co', co)
			for kp in fc.keyframe_points:
				kp.interpolation = 'LINEAR'
			fc.update()
	path = 'pose.bones["Hips"].location'
	for i in range(3):
		fc = act.fcurves.new(path, index=i, action_group='Hips')
		fc.keyframe_points.add(len(frames))
		co = np.empty(len(frames) * 2)
		co[0::2] = frames
		co[1::2] = [l[i] for l in locs]
		fc.keyframe_points.foreach_set('co', co)
		for kp in fc.keyframe_points:
			kp.interpolation = 'LINEAR'
		fc.update()
	act.frame_range = (0, n)
	return act


def make_all(arm_ob, sex, prefix=None, body_ob=None):
	"""every clip as an action (named per body, so the two rigs never share or delete each other's),
	each in its own muted NLA track named after the clip, which is what the glTF exporter names it.
	With the body, the new clips' furniture is measured on it first (measure())"""
	prefix = f'{sex}_' if prefix is None else prefix
	if body_ob is not None:
		measure(arm_ob, sex, body_ob)
	use(arm_ob, sex)
	ad = arm_ob.animation_data or arm_ob.animation_data_create()
	for tr in list(ad.nla_tracks):
		ad.nla_tracks.remove(tr)
	acts = {}
	for name, (fn, dur) in CLIPS.items():
		act = make_action(arm_ob, sex, prefix + name, fn, dur)
		tr = ad.nla_tracks.new()
		tr.name = name
		st = tr.strips.new(name, 0, act)
		st.name = name
		tr.mute = True
		acts[name] = act
	ad.action = None
	return acts


def pose_at(arm_ob, sex, name, t):
	"""applies one clip's pose at phase t (for previews)"""
	fn, dur = CLIPS[name]
	s = body.skeleton(sex)
	use(arm_ob, sex)
	p = fn(t, s)
	for pb in arm_ob.pose.bones:
		q = local_quat(arm_ob, pb.name, p)
		pb.rotation_quaternion = q
		pb.location = (0, 0, 0)
	hips_rest = arm_ob.data.bones['Hips'].matrix_local.to_3x3()
	arm_ob.pose.bones['Hips'].location = hips_rest.inverted() @ Vector(tuple(p.loc))
	rig.drive_hull(arm_ob)
