"""
The shared humanoid armature (same bone names, rolls and hierarchy for both bodies), automatic
weights for the body, weight transfer for garments, and a pose helper that turns "rotate this bone
about a world axis" into the bone-local quaternion an action key needs.

Bone names: Hips, Spine, Chest, Neck, Head, Shoulder_L/R, UpperArm_L/R, LowerArm_L/R, Hand_L/R,
UpperLeg_L/R, LowerLeg_L/R, Foot_L/R. The figure faces -Y, so its left side is +X.

The hull bones (Skirt_F, Skirt_FL, Skirt_B, Skirt_BL) carry the front and back panels of skirts, robes
and long tops. No clip keys them: they are driven from the legs (hull_angles, the same rule in
character.ts and lineup.py's drivers): the front panel swings with the thigh that leads most, the back
panel with the one that trails most (gravity holds a panel down when both thighs go its way, until they
come up to sit), and below the knee the front and back panels hang from the knees, pushed out only by a
shin (a bent knee kicks the back panel out). Blended between the two thighs instead, a stepping or lifted
knee came out through the cloth (a notch at the front hem, a slit at the back).
"""
import bpy
import numpy as np
from mathutils import Vector, Quaternion, Matrix
import body
import meshutil as mu

BONES = ['Hips', 'Spine', 'Chest', 'Neck', 'Head',
	'Shoulder_L', 'UpperArm_L', 'LowerArm_L', 'Hand_L', 'Shoulder_R', 'UpperArm_R', 'LowerArm_R', 'Hand_R',
	'UpperLeg_L', 'LowerLeg_L', 'Foot_L', 'UpperLeg_R', 'LowerLeg_R', 'Foot_R',
	'Skirt_F', 'Skirt_FL', 'Skirt_B', 'Skirt_BL',
	'Index_L', 'Fingers_L', 'Index_R', 'Fingers_R']
# KIT_REV 9: the fingers, under each hand: the index alone and the other three together (body.hand: the index a little
# apart). Bone heat weights the body's fingers to them; garments never follow them (fold_fingers: their share goes to
# the hand). Only the clips that pose them key them (anims.make_action); three.js blends a clip that does not back to
# the rest curl
FINGER_BONES = ('Index_L', 'Fingers_L', 'Index_R', 'Fingers_R')
# driven, never keyed (see hull_angles); the body has no weight on them
HULL = ('Skirt_F', 'Skirt_FL', 'Skirt_B', 'Skirt_BL')
# a panel lifts with both thighs only from HULL_LIFT[0] degrees, fully by HULL_LIFT[1] (sitting); the back
# panel below the knee follows a kicked-back shin to at most HULL_KICK degrees
HULL_LIFT = (30.0, 70.0)
HULL_KICK = 55.0
# below the knee the front and back panels go out with a shin by this much of its angle (hanging cloth
# gives way; followed fully, a long wrapper walked as a stiff cone)
HULL_SHIN = (0.4, 0.7)
# kneeling (kneel_weight): knees bent from [0] to [1] degrees, thighs within [3] to [2] degrees of vertical; the back
# panel below the knee then follows the shins fully, up to [4] degrees
HULL_KNEEL = (55.0, 75.0, 15.0, 30.0, 105.0)


def bone_specs(sex):
	s = body.skeleton(sex)
	V = lambda p: Vector(tuple(float(x) for x in p))
	X = lambda p, side: Vector((p[0] * side, p[1], p[2]))
	sp = []
	sp.append(('Hips', s['hips'], s['spine'], None, (0, -1, 0)))
	sp.append(('Spine', s['spine'], s['chest'], 'Hips', (0, -1, 0)))
	sp.append(('Chest', s['chest'], s['neck'], 'Spine', (0, -1, 0)))
	sp.append(('Neck', s['neck'], s['head'], 'Chest', (0, -1, 0)))
	sp.append(('Head', s['head'], s['head_top'], 'Neck', (0, -1, 0)))
	for side, sfx in ((1, 'L'), (-1, 'R')):
		d = s['arm_dir']
		sp.append((f'Shoulder_{sfx}', X(s['clav'], side), X(s['shoulder'], side), 'Chest', (0, -1, 0)))
		sp.append((f'UpperArm_{sfx}', X(s['shoulder'], side), X(s['elbow'], side), f'Shoulder_{sfx}', (0, -1, 0)))
		sp.append((f'LowerArm_{sfx}', X(s['elbow'], side), X(s['wrist'], side), f'UpperArm_{sfx}', (0, -1, 0)))
		sp.append((f'Hand_{sfx}', X(s['wrist'], side), X(s['wrist'] + d * 0.11 * s['hand_scale'], side), f'LowerArm_{sfx}', (0, -1, 0)))
		sp.append((f'UpperLeg_{sfx}', X(s['hip'], side), X(s['knee'], side), 'Hips', (0, -1, 0)))
		sp.append((f'LowerLeg_{sfx}', X(s['knee'], side), X(s['ankle'], side), f'UpperLeg_{sfx}', (0, -1, 0)))
		sp.append((f'Foot_{sfx}', X(s['ankle'], side), X(s['toe'], side), f'LowerLeg_{sfx}', (0, 0, 1)))
	sp += hull_specs(sex)
	sp += finger_specs(sex)
	return sp


def finger_specs(sex):
	"""the finger bones, knuckles to tips (body.finger_chain): Index_* the index, Fingers_* the middle, ring and little
	fingers as one"""
	s = body.skeleton(sex)
	V = lambda p: Vector(tuple(float(x) for x in p))
	sc = s['hand_scale']
	out = []
	for side, sfx in ((1, 'L'), (-1, 'R')):
		wr, d, n = body.hand_frame(s, side)
		b0, m0, t0 = body.finger_chain(wr, d, n, sc, 0)
		ch = [body.finger_chain(wr, d, n, sc, i) for i in (1, 2, 3)]
		base = sum(c[0] for c in ch) / 3
		tip = sum(c[2] for c in ch) / 3
		out.append((f'Index_{sfx}', V(b0), V(t0), f'Hand_{sfx}', (0, -1, 0)))
		out.append((f'Fingers_{sfx}', V(base), V(tip), f'Hand_{sfx}', (0, -1, 0)))
	return out


def fold_fingers(W, names=None):
	"""dense weights (rig.BONES columns) with the finger bones' share moved to their hand (garments, shoes, jewellery)"""
	names = names or BONES
	for sfx in ('L', 'R'):
		if f'Hand_{sfx}' not in names:
			continue
		h = names.index(f'Hand_{sfx}')
		for b in (f'Index_{sfx}', f'Fingers_{sfx}'):
			if b in names:
				j = names.index(b)
				W[:, h] += W[:, j]
				W[:, j] = 0.0
	return W


def hull_specs(sex):
	"""the hull bones: hip-joint height on the middle line down to the knees, then down to the ankles,
	rolled like the thighs (local X is the hip hinge, so their swing is the thighs' swing)"""
	s = body.skeleton(sex)
	V = lambda p: Vector(tuple(float(x) for x in p))
	hip, kn, an = (V((0.0, s['hip'][1], s[k][2])) for k in ('hip', 'knee', 'ankle'))
	out = []
	for p in ('F', 'B'):
		out.append((f'Skirt_{p}', hip, kn, 'Hips', (0, -1, 0)))
		out.append((f'Skirt_{p}L', kn, an, f'Skirt_{p}', (0, -1, 0)))
	return out


def _ss(a, b, x):
	t = min(1.0, max(0.0, (x - a) / (b - a)))
	return t * t * (3 - 2 * t)


def kneel_weight(tl, tr, kl, kr):
	"""1 kneeling (both knees bent past HULL_KNEEL[1] with both thighs within HULL_KNEEL[2] degrees of vertical),
	0 in every other clip (a run bends one knee that far at a time; sitting has the thighs forward)"""
	k0, k1, t0, t1 = HULL_KNEEL[0], HULL_KNEEL[1], HULL_KNEEL[3], HULL_KNEEL[2]
	return _ss(k0, k1, min(-kl, -kr)) * _ss(t0, t1, max(abs(tl), abs(tr)))


def hull_angles(tl, tr, kl, kr):
	"""the hull bones' swings (degrees, forward positive; Skirt_FL / Skirt_BL relative to their parents)
	from the thighs' swings tl, tr and the knees' kl, kr (bent negative). Kneeling (kneel_weight), the back
	panel below the knee follows the shins all the way back over the floor (HULL_KNEEL[4]); capped at HULL_KICK,
	the shins of a figure praying in a robe or a long skirt came out through its back hem"""
	a, b = HULL_LIFT
	f0, b0 = max(tl, tr), min(tl, tr)
	F = max(f0, 0.0) + min(f0, 0.0) * _ss(a, b, -f0)
	B = min(b0, 0.0) + max(b0, 0.0) * _ss(a, b, b0)
	sl, sr = tl + kl, tr + kr
	kn = kneel_weight(tl, tr, kl, kr)
	FL = HULL_SHIN[0] * max(max(sl, sr), 0.0) - F
	BL = max((HULL_SHIN[1] + (1.0 - HULL_SHIN[1]) * kn) * min(min(sl, sr), 0.0), -(HULL_KICK + (HULL_KNEEL[4] - HULL_KICK) * kn)) - B
	return {'Skirt_F': F, 'Skirt_FL': FL, 'Skirt_B': B, 'Skirt_BL': BL}


def swing(arm_ob, bone):
	"""a leg bone's forward swing in degrees: its pose rotation's swing about the bone's own X axis (for the
	thighs the hip hinge, positive = forward; for the shins the knee, bent = negative)"""
	pb = arm_ob.pose.bones[bone]
	q = pb.rotation_quaternion if pb.rotation_mode == 'QUATERNION' else pb.matrix_basis.to_quaternion()
	y = q @ Vector((0, 1, 0))
	return float(np.degrees(np.arctan2(y.z, y.y)))


def drive_hull(arm_ob):
	"""poses the hull bones from the legs' current pose (static poses; lineup.py adds drivers instead)"""
	if 'Skirt_F' not in arm_ob.pose.bones:
		return
	ang = hull_angles(*(swing(arm_ob, b) for b in ('UpperLeg_L', 'UpperLeg_R', 'LowerLeg_L', 'LowerLeg_R')))
	for b, deg in ang.items():
		pb = arm_ob.pose.bones[b]
		pb.location = (0, 0, 0)
		if pb.rotation_mode == 'QUATERNION':
			pb.rotation_quaternion = Quaternion((1, 0, 0), np.radians(deg))
		else:
			pb.rotation_euler = (np.radians(deg), 0, 0)


def ensure_hull(arm_ob, sex):
	"""adds the hull bones (and the finger bones) to an armature built before they existed (a kit saved by an older
	build)"""
	if all(b in arm_ob.data.bones for b in HULL + FINGER_BONES):
		return False
	mu.activate(arm_ob)
	bpy.ops.object.mode_set(mode='EDIT')
	eb = arm_ob.data.edit_bones
	for nm, h, t, parent, zaxis in hull_specs(sex) + finger_specs(sex):
		if nm in eb:
			continue
		b = eb.new(nm)
		b.head, b.tail = h, t
		b.align_roll(Vector(zaxis))
		b.parent = eb[parent]
		b.use_connect = False
	bpy.ops.object.mode_set(mode='OBJECT')
	for b in HULL + FINGER_BONES:
		arm_ob.pose.bones[b].rotation_mode = 'QUATERNION'
	return True


def build_armature(sex, coll, name=None):
	name = name or f'rig_{sex}'
	old = bpy.data.objects.get(name)
	if old:
		bpy.data.objects.remove(old, do_unlink=True)
	arm = bpy.data.armatures.new(name)
	ob = bpy.data.objects.new(name, arm)
	coll.objects.link(ob)
	mu.activate(ob)
	bpy.ops.object.mode_set(mode='EDIT')
	eb = arm.edit_bones
	for nm, h, t, parent, zaxis in bone_specs(sex):
		b = eb.new(nm)
		b.head = Vector(tuple(float(x) for x in h))
		b.tail = Vector(tuple(float(x) for x in t))
		b.align_roll(Vector(zaxis))
		if parent:
			b.parent = eb[parent]
			b.use_connect = False
	bpy.ops.object.mode_set(mode='OBJECT')
	arm.display_type = 'STICK'
	ob.show_in_front = True
	for pb in ob.pose.bones:
		pb.rotation_mode = 'QUATERNION'
	return ob


def skin_auto(mesh_ob, arm_ob):
	"""bone-heat weights, cleaned to 4 influences and normalised (none on the hull bones, nor on the finger bones:
	people.finger_weights gives those, so the body's other weights stay KIT_REV 8's)"""
	off = HULL + FINGER_BONES
	for b in off:
		if b in arm_ob.data.bones:
			arm_ob.data.bones[b].use_deform = False
	mu.activate(mesh_ob)
	arm_ob.select_set(True)
	bpy.context.view_layer.objects.active = arm_ob
	bpy.ops.object.parent_set(type='ARMATURE_AUTO')
	for b in off:
		if b in arm_ob.data.bones:
			arm_ob.data.bones[b].use_deform = True
			g = mesh_ob.vertex_groups.get(b)
			if g:
				mesh_ob.vertex_groups.remove(g)
	clean_weights(mesh_ob)


def clean_weights(ob, limit=4, thresh=0.01):
	mu.activate(ob)
	bpy.ops.object.mode_set(mode='WEIGHT_PAINT')
	try:
		bpy.ops.object.vertex_group_clean(group_select_mode='ALL', limit=thresh)
		bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=limit)
		bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
	finally:
		bpy.ops.object.mode_set(mode='OBJECT')


def weights_array(ob, names=BONES):
	"""(n_verts, n_bones) dense weights"""
	idx = {g.index: names.index(g.name) for g in ob.vertex_groups if g.name in names}
	W = np.zeros((len(ob.data.vertices), len(names)))
	for v in ob.data.vertices:
		for g in v.groups:
			j = idx.get(g.group)
			if j is not None:
				W[v.index, j] = g.weight
	return W


def set_weights(ob, W, names=BONES, limit=4):
	"""writes dense weights (keeps the top `limit` per vertex, normalised)"""
	for g in list(ob.vertex_groups):
		ob.vertex_groups.remove(g)
	W = np.array(W, dtype=np.float64)
	if limit:
		order = np.argsort(-W, axis=1)
		mask = np.zeros_like(W, dtype=bool)
		rows = np.arange(len(W))[:, None]
		mask[rows, order[:, :limit]] = True
		W = np.where(mask, W, 0)
	W[W < 0.01] = 0
	s = W.sum(axis=1, keepdims=True)
	W = np.where(s > 0, W / np.maximum(s, 1e-9), 0)
	groups = [ob.vertex_groups.new(name=n) for n in names]
	for j, g in enumerate(groups):
		nz = np.nonzero(W[:, j])[0]
		for i in nz:
			g.add([int(i)], float(W[i, j]), 'REPLACE')


def transfer_weights(src, dst, blend_fn=None):
	"""nearest-surface weights from the body (src) to a garment (dst); blend_fn(verts, W)->W can
	stiffen parts (skirts follow the hips, not the legs). A body with src['weights_src'] gives the weights of that
	object instead (people.legacy_body: the 10 Oct body the weights were worked out on)"""
	ws_ = bpy.data.objects.get(src.get('weights_src', '')) if src.get('weights_src') else None
	Vs = mu.verts_of(ws_ or src)
	Ws = weights_array(ws_ or src)
	Vd = mu.verts_of(dst)
	# nearest few body verts, inverse-distance blended (cheap and smooth enough at these counts)
	from mathutils.kdtree import KDTree
	kd = KDTree(len(Vs))
	for i, p in enumerate(Vs):
		kd.insert(p, i)
	kd.balance()
	W = np.zeros((len(Vd), len(BONES)))
	for i, p in enumerate(Vd):
		hits = kd.find_n(p, 6)
		ws = np.array([1.0 / (h[2] + 0.004) ** 2 for h in hits])
		ids = [h[1] for h in hits]
		W[i] = (Ws[ids] * ws[:, None]).sum(axis=0) / ws.sum()
	W = fold_fingers(W)
	if blend_fn is not None:
		W = blend_fn(Vd, W)
	set_weights(dst, W)
	bind(dst, src.parent if src.parent else None)


def bind(ob, arm_ob):
	if arm_ob is None:
		return
	ob.parent = arm_ob
	ob.matrix_parent_inverse = arm_ob.matrix_world.inverted()
	m = next((m for m in ob.modifiers if m.type == 'ARMATURE'), None) or ob.modifiers.new('Armature', 'ARMATURE')
	m.object = arm_ob


def bind_rigid(ob, arm_ob, bone):
	"""parents an object to one bone, keeping its world transform"""
	mw = ob.matrix_world.copy()
	ob.parent = arm_ob
	ob.parent_type = 'BONE'
	ob.parent_bone = bone
	ob.matrix_world = mw


# ------------------------------------------------------------------ posing

def rest_quat(arm_ob, bone):
	return arm_ob.data.bones[bone].matrix_local.to_quaternion()


def world_rot(arm_ob, bone, axis, angle_deg):
	"""bone-local quaternion for a rotation about a world (armature-space, rest) axis"""
	R = rest_quat(arm_ob, bone)
	q = Quaternion(Vector(axis).normalized(), np.radians(angle_deg))
	return R.inverted() @ q @ R


def combine(*qs):
	out = Quaternion()
	for q in qs:
		out = out @ q
	return out
