"""
A preview lineup in Blender: assembles a dozen Looks from the kit (the same rules character.ts
uses: what each item shows and hides, colours, fabric prints, face shapes), poses them, lights and
frames them, and renders front / three-quarter / back / face close-ups.
"""
import os
import bpy
import numpy as np
from mathutils import Matrix, Vector
import meshutil as mu
import kitmats
import anims
import body
import preview
import rig

SKIN = ['#f1c7a1', '#d9a074', '#b97a4b', '#8d5524', '#6b3f1d', '#4a2a14', '#3b2314']

LOOKS = [
	('Default man', dict(body='m', skin=3, hair='lowcut', top='tee', topColor='#22b573', bottom='jeans', bottomColor='#1d4ed8', shoes='sneakers', mouth='smile')),
	('Agbada, aso-oke, fila', dict(body='m', skin=5, hair='lowcut', beard='full', top='agbada', fabric='asooke', topColor='#7c2d12', bottom='trousers', bottomColor='#f3efe4', shoes='loafers', hat='fila', jewelry='beads', face='square')),
	('Gele, buba and iro', dict(body='f', skin=6, hair='gele', top='buba', fabric='ankara', topColor='#14b8a6', bottom='iro', bottomColor='#14b8a6', shoes='slides', jewelry='earrings', mouth='grin', eyes='almond', brows='arched')),
	('Puffer, beanie (winter)', dict(body='m', skin=2, hair='cornrows', top='puffer', topColor='#334155', bottom='joggers', bottomColor='#1d2433', shoes='boots', hat='beanie', mouth='neutral')),
	('Jersey, Jordans, afro', dict(body='m', skin=4, hair='afro', top='jersey', bottom='joggers', bottomColor='#1d2433', shoes='jordans', mouth='grin')),
	('Graduation gown', dict(body='f', skin=5, hair='puff', top='gown', topColor='#1d2433', bottom='trousers', bottomColor='#1d2433', shoes='heels', glasses='round', mouth='smile', face='oval')),
	('Ankara dress, long weave', dict(body='f', skin=3, hair='long', hairColor='#2b1a10', top='dress', fabric='ankara', topColor='#f59e0b', shoes='heels', jewelry='earrings', brows='arched', face='oval')),
	('Senator, adire, waves', dict(body='m', skin=6, hair='waves', beard='goatee', top='senator', fabric='adire', topColor='#2f7de1', bottom='trousers', bottomColor='#1d2433', shoes='loafers')),
	('Hoodie, cap, locs', dict(body='m', skin=1, hair='locs', top='hoodie', topColor='#6b7280', bottom='joggers', bottomColor='#1d2433', shoes='sneakers', hat='cap', mouth='smirk', eyes='almond')),
	('Box braids, polo, skirt', dict(body='f', skin=4, hair='braids', top='polo', topColor='#ec4899', bottom='skirt', bottomColor='#1d2433', shoes='sneakers', mouth='smile')),
	('Blazer, shades, chain', dict(body='m', skin=5, hair='fade', beard='stubble', top='blazer', topColor='#7c2d12', bottom='trousers', bottomColor='#1d2433', shoes='loafers', glasses='shades', jewelry='chain', brows='bold')),
	('Curls, singlet, shorts', dict(body='f', skin=0, hair='curls', hairColor='#4a2b17', top='singlet', topColor='#f3efe4', bottom='shorts', bottomColor='#2f7de1', shoes='slides', mouth='grin')),
	('Odogwu: crown, Rolex', dict(body='m', skin=4, hair='waves', beard='full', top='designer', topColor='#111827', bottom='trousers', bottomColor='#111827', shoes='jordans', hat='crown', glasses='shades', jewelry='rolex')),
	('Durag, shirt and tie', dict(body='m', skin=3, hair='durag', top='shirtTie', topColor='#f3efe4', bottom='trousers', bottomColor='#1d2433', shoes='loafers', glasses='square', mouth='neutral')),
	# KIT_REV 10: the head coverings (hijab.py)
	('Hijab, buba and iro', dict(body='f', skin=5, hair='afro', hat='hijab', hijabColor='#6d1f2e', top='buba', fabric='ankara', topColor='#0f766e', bottom='iro', bottomColor='#0f766e', shoes='slides', eyes='almond')),
	('Khimar, kaftan', dict(body='f', skin=3, hair='braids', hat='khimar', hijabColor='#15151a', top='senator', topColor='#f3efe4', bottom='trousers', bottomColor='#1d2433', shoes='slides', glasses='round')),
]

DEFAULT = dict(body='m', skin=3, face='round', eyes='round', brows='soft', mouth='smile', hair='lowcut', hairColor='#15100c', beard='none',
	top='tee', topColor='#22b573', fabric='plain', bottom='jeans', bottomColor='#1d4ed8', shoes='sneakers', hat='none', glasses='noGlasses', jewelry='noJewelry',
	hijabColor='#1e3a5f', hijabFabric='plain')
# the head coverings (KIT_REV 10, hijab.py): worn in the hat slot, skinned to the body (manifest 'wraps'); under one
# no hair, beard, earrings or neck chain is drawn (character.ts does the same)
WRAPS = ('hijab', 'khimar')

FABRIC_TOPS = {'tee', 'polo', 'buba', 'senator', 'dress', 'agbada'}


def hexmix(a, b, t):
	pa = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
	pb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
	return '#' + ''.join(f'{int(round(x * (1 - t) + y * t)):02x}' for x, y in zip(pa, pb))


def shade(h, f):
	p = [int(h[i:i + 2], 16) for i in (1, 3, 5)]
	c = lambda v: max(0, min(255, round(v + (255 - v) * (f - 1) if f >= 1 else v * f)))
	return '#' + ''.join(f'{c(v):02x}' for v in p)


def lip_color(skin):
	return hexmix(shade(skin, 0.72), '#6e2b2b', 0.3)


# ------------------------------------------------------------------ fabric prints (a numpy port of toon.ts paintFabric)

def fabric_image(kind, base):
	name = f'fab_{kind}_{base}'
	img = bpy.data.images.get(name)
	if img:
		return img
	N = 128
	col = lambda h: np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
	def accent(h):
		r, g, b = [int(h[i:i + 2], 16) for i in (1, 3, 5)]
		return '#' + ''.join(f'{max(40, v):02x}' for v in (b, r, g))
	a1, a2, dark = col(accent(base)), col(shade(base, 1.55)), col(shade(base, 0.45))
	px = np.zeros((N, N, 3))
	yy, xx = np.mgrid[0:N, 0:N] + 0.5
	if kind == 'ankara':
		px[:] = col(base)
		for cy in (32, 96):
			for cx in (32, 96):
				d = np.hypot(xx - cx, yy - cy)
				px[d < 24] = a1
				px[d < 15] = a2
				px[d < 7] = dark
		for oy in (0, 64):
			for ox in (0, 64):
				px[((xx - ox) + (yy - oy) < 8) & (xx >= ox) & (yy >= oy)] = a2
	elif kind == 'adire':
		px[:] = col(shade(base, 0.55))
		for cy in (32, 96):
			for cx in (32, 96):
				d = np.hypot(xx - cx, yy - cy)
				for r in (6, 13, 20):
					px[np.abs(d - r) < 1.5] = col('#e8eefc')
		for i in range(0, 128, 16):
			line = np.abs((xx - i) - (yy / 128) * 8) < 1.0
			px[line] = px[line] * 0.65 + col('#e8eefc') * 0.35
	elif kind == 'asooke':
		for y in range(0, 128, 16):
			px[y:y + 10] = col(base)
			px[y + 10:y + 13] = col('#d4af37')
			px[y + 13:y + 16] = dark
	elif kind == 'stripes':
		for x in range(0, 128, 16):
			px[:, x:x + 10] = col(base)
			px[:, x + 10:x + 16] = a2
	else:
		px[:] = col(base)
	lin = np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
	rgba = np.ones((N, N, 4), dtype=np.float32)
	rgba[:, :, :3] = lin[::-1]
	img = bpy.data.images.new(name, N, N)
	img.colorspace_settings.name = 'Linear Rec.709' if 'Linear Rec.709' in [c.identifier for c in bpy.types.ColorManagedInputColorspaceSettings.bl_rna.properties['name'].enum_items] else img.colorspace_settings.name
	img.pixels = rgba.ravel()
	img.pack()
	return img


def mat_copy(base, tag, hexcol=None, fabric=None, vertical=False):
	m = base.copy()
	m.name = f'{base.name}~{tag}'
	if hexcol:
		kitmats.tint(m, hexcol)
	if fabric and fabric[0] != 'plain':
		nt = m.node_tree
		bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
		mix = next((n for n in nt.nodes if n.type == 'MIX'), None)
		tex = nt.nodes.new('ShaderNodeTexImage')
		tex.image = fabric_image(*fabric)
		tex.interpolation = 'Closest'
		uv = nt.nodes.new('ShaderNodeUVMap')
		mp = nt.nodes.new('ShaderNodeMapping')
		mp.inputs['Scale'].default_value = (2, 2, 1)
		if vertical:
			mp.inputs['Rotation'].default_value = (0, 0, np.pi / 2)
		nt.links.new(uv.outputs[0], mp.inputs[0])
		nt.links.new(mp.outputs[0], tex.inputs[0])
		if mix is not None:
			nt.links.new(tex.outputs[0], mix.inputs[6])
		else:
			nt.links.new(tex.outputs[0], bs.inputs['Base Color'])
	return m


def clear_mat():
	m = bpy.data.materials.get('_hidden')
	if m is None:
		m = bpy.data.materials.new('_hidden')
		m.use_nodes = True
		nt = m.node_tree
		for n in list(nt.nodes):
			nt.nodes.remove(n)
		out = nt.nodes.new('ShaderNodeOutputMaterial')
		tr = nt.nodes.new('ShaderNodeBsdfTransparent')
		nt.links.new(tr.outputs[0], out.inputs[0])
		try:
			m.blend_method = 'CLIP'
		except Exception:
			pass
		try:
			m.surface_render_method = 'DITHERED'
		except Exception:
			pass
	return m


# ------------------------------------------------------------------ assembly

def resolve(look, winter=False, coat=False):
	"""the same swaps buildAvatar makes"""
	L = dict(DEFAULT)
	L.update(look)
	top = 'puffer' if winter and coat and L['top'] not in ('puffer', 'designer') else L['top']
	shoes = 'boots' if winter and coat else L['shoes']
	hat = 'beanie' if winter and coat and L['hat'] == 'none' and L['hair'] != 'gele' else L['hat']
	gele = L['hair'] == 'gele' and hat == 'none'
	board = top == 'gown' and hat == 'none' and L['hair'] != 'gele'
	return L, top, shoes, hat, gele, board


LONG_TOPS = {'gown', 'agbada', 'senator'}


def drop_hidden_skin(b, hidden):
	"""deletes the body's faces in hidden skin regions (as the game does: it draws only the regions
	that show; a see-through material here left dithered shadows on the cloth)"""
	import bmesh
	me = b.data
	gone = [i for i, m in enumerate(me.materials) if m and m.name.startswith('skin.') and m.name.split('.')[1] in hidden]
	if not gone:
		return
	bm = bmesh.new()
	bm.from_mesh(me)
	bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in gone], context='FACES')
	bm.to_mesh(me)
	bm.free()


def set_correctives(r, shown, sit=0.0, keys=None):
	"""sets the 'sit' shape keys of a posed look (each part's mesh data is its own copy) and any others named in keys
	({'sujud': w, ...}: the floor correctives, garments.floor_layers); the hull bones follow the legs (anims.pose_at
	drives them)"""
	rig.drive_hull(r)
	for o in shown:
		ks = o.data.shape_keys if o.type == 'MESH' else None
		if not ks:
			continue
		for kb in ks.key_blocks:
			if kb.name == 'sit':
				kb.value = sit
			elif kb.name.endswith('~sit'):
				# (a covering's seated key for one top: hijab.seat_keys)
				kb.value = sit if kb.name.split('~')[0] == o.get('wrap_top') else 0.0
			elif keys and kb.name in keys:
				kb.value = keys[kb.name]


def drive_hull(r):
	"""drivers on the hull bones of a look that plays an action (rig.hull_angles as driver expressions, the
	same rule character.ts runs every frame)"""
	if 'Skirt_F' not in r.pose.bones:
		return
	a, b = (float(np.radians(v)) for v in rig.HULL_LIFT)
	kick = float(np.radians(rig.HULL_KICK))
	F = f'(max(max(tl, tr), 0) + min(max(tl, tr), 0) * smoothstep({a:.5f}, {b:.5f}, -max(tl, tr)))'
	B = f'(min(min(tl, tr), 0) + max(min(tl, tr), 0) * smoothstep({a:.5f}, {b:.5f}, min(tl, tr)))'
	k0, k1, t1, t0, kmax = (float(np.radians(v)) for v in rig.HULL_KNEEL)
	kn = f'(smoothstep({k0:.5f}, {k1:.5f}, min(-kl, -kr)) * (1 - smoothstep({t1:.5f}, {t0:.5f}, max(abs(tl), abs(tr)))))'
	# (a driver expression holds at most 255 characters: the kneel weight is worked out once, by a driver on the
	# rig's 'hull_kn' property, and read by Skirt_BL's as the variable kn)
	exprs = {
		'Skirt_F': F, 'Skirt_B': B,
		'Skirt_FL': f'{rig.HULL_SHIN[0]} * max(max(tl + kl, tr + kr), 0) - {F}',
		'Skirt_BL': f'max(({rig.HULL_SHIN[1]} + {1 - rig.HULL_SHIN[1]:.5f} * kn) * min(min(tl + kl, tr + kr), 0), -({kick:.5f} + {kmax - kick:.5f} * kn)) - {B}',
	}

	def legs(d):
		for nm, bone in (('tl', 'UpperLeg_L'), ('tr', 'UpperLeg_R'), ('kl', 'LowerLeg_L'), ('kr', 'LowerLeg_R')):
			v = d.variables.new()
			v.name = nm
			v.type = 'TRANSFORMS'
			t = v.targets[0]
			t.id = r
			t.bone_target = bone
			t.transform_type = 'ROT_X'
			t.transform_space = 'LOCAL_SPACE'
			t.rotation_mode = 'SWING_TWIST_Y'

	r['hull_kn'] = 0.0
	r.driver_remove('["hull_kn"]')
	d = r.driver_add('["hull_kn"]').driver
	d.type = 'SCRIPTED'
	legs(d)
	d.expression = kn
	for bn, ex in exprs.items():
		assert len(ex) < 256, (bn, len(ex))
		pb = r.pose.bones[bn]
		pb.rotation_mode = 'XYZ'
		pb.rotation_euler = (0, 0, 0)
		pb.driver_remove('rotation_euler', 0)
		d = pb.driver_add('rotation_euler', 0).driver
		d.type = 'SCRIPTED'
		legs(d)
		if bn == 'Skirt_BL':
			v = d.variables.new()
			v.name = 'kn'
			v.type = 'SINGLE_PROP'
			v.targets[0].id = r
			v.targets[0].data_path = '["hull_kn"]'
		d.expression = ex


def assemble(sc, man, rigs, look, x, tag, clip='idle', phase=0.25, coll=None):
	L, top, shoes, hat, gele, board = resolve(look)
	sex = L['body']
	# a head covering (hijab.py) comes from the body's own kit; a kit without one wears the gele instead (character.ts)
	wrap = man.get('wraps', {}).get(hat, {}).get(sex) if hat in WRAPS else None
	if hat in WRAPS and not wrap:
		hat, gele = 'none', True
	arm, bob, c, anchor = rigs[sex]
	coll = coll or sc.collection
	r = arm.copy()
	r.name = f'rig~{tag}'
	coll.objects.link(r)
	r.location = (x, 0, 0)
	r.animation_data_clear()
	for pb in r.pose.bones:
		pb.rotation_quaternion = (1, 0, 0, 0)
		pb.location = (0, 0, 0)
	shown = []
	skin = SKIN[L['skin']]
	sm = mat_copy(bpy.data.materials['skin'], tag, skin)
	hidden = set()
	worn = [top, L['bottom'], shoes]
	if top == 'dress':
		worn = [top, shoes]
	for k in worn:
		hidden.update(man['hides'].get(k, []))

	def skinned(name, mats_fn=None, data_copy=False):
		src = bpy.data.objects[name]
		o = src.copy()
		if data_copy:
			o.data = src.data.copy()
		o.name = f'{name}~{tag}'
		coll.objects.link(o)
		o.parent = r
		o.matrix_parent_inverse = Matrix.Identity(4)
		o.location = (0, 0, 0)
		for m in o.modifiers:
			if m.type == 'ARMATURE':
				m.object = r
		for i, slot in enumerate(o.material_slots):
			if not src.material_slots[i].material:
				continue
			slot.link = 'OBJECT'
			nm = src.material_slots[i].material.name
			slot.material = mats_fn(nm) if mats_fn else src.material_slots[i].material
		shown.append(o)
		return o

	fab = L['fabric'] if top in FABRIC_TOPS or top == 'gele' else 'plain'
	hfab = L.get('hijabFabric', 'plain')
	vert = L['fabric'] in ('asooke', 'stripes')
	cache = {}

	def roles(nm):
		if nm in cache:
			return cache[nm]
		base = bpy.data.materials[nm]
		role = nm.split('.')[0]
		if role == 'skin':
			reg = nm.split('.')[1] if '.' in nm else ''
			m = clear_mat() if reg in hidden else sm
		elif role == 'top':
			m = mat_copy(base, tag, L['topColor'] if top != 'puffer' or L['top'] == 'puffer' else '#334155', (fab, L['topColor']) if fab != 'plain' and top in FABRIC_TOPS else None)
		elif role == 'robe':
			m = mat_copy(base, tag, L['topColor'], (fab, L['topColor']) if fab != 'plain' else None, vertical=vert)
		elif role == 'top_trim':
			m = mat_copy(base, tag, shade(L['topColor'], 0.72))
		elif role == 'emb':
			m = mat_copy(base, tag, hexmix(shade(L['topColor'], 1.35), '#e8c55a', 0.55))
		elif role == 'bottom':
			bf = (L['fabric'], L['bottomColor']) if L['bottom'] in ('iro', 'skirt') and top in FABRIC_TOPS and L['fabric'] != 'plain' else None
			m = mat_copy(base, tag, L['bottomColor'], bf)
		elif role == 'bottom_trim':
			m = mat_copy(base, tag, shade(L['bottomColor'], 0.78))
		elif role == 'hair':
			m = mat_copy(base, tag, L['hairColor'])
		elif role == 'brow':
			m = mat_copy(base, tag, shade(L['hairColor'], 0.8))
		elif role == 'stubble':
			m = mat_copy(base, tag, hexmix(skin, L['hairColor'], 0.55))
		elif role == 'lip':
			m = mat_copy(base, tag, lip_color(skin))
		elif role == 'cloth_top':
			m = mat_copy(base, tag, L['topColor'], (L['fabric'], L['topColor']) if L['fabric'] != 'plain' else None)
		elif role == 'durag':
			# its own satin in the hair colour (character.ts does the same)
			m = mat_copy(base, tag, L['hairColor'])
		elif role == 'beanie':
			m = mat_copy(base, tag, '#334155')
		elif role == 'hijab':
			m = mat_copy(base, tag, L['hijabColor'], (hfab, L['hijabColor']) if hfab != 'plain' else None)
		else:
			m = base
		cache[nm] = m
		return m

	b = skinned(bob.name, roles, data_copy=True)
	if b.data.shape_keys:
		for kb in b.data.shape_keys.key_blocks:
			kb.value = 1.0 if kb.name == f"face_{L['face']}" else 0.0
	drop_hidden_skin(b, hidden)
	parts = [man['tops'][top][sex]]
	# (character.ts: shorts or a skirt under a robe, a gown or a senator are out of sight, not drawn)
	if top != 'dress' and not (top in LONG_TOPS and L['bottom'] in ('shorts', 'skirt')):
		parts.append(man['bottoms'][L['bottom']][sex])
	# (no shoes: barefoot, as in a prayer hall; character.ts CharacterOpts.barefoot)
	if shoes and shoes in man['shoes']:
		parts.append(man['shoes'][shoes][sex])
	# (under a head covering the neck chain and the beads are out of sight: not drawn)
	if L['jewelry'] == 'rolex' or (L['jewelry'] in ('chain', 'beads') and not wrap):
		parts.append(man['jewelry'][L['jewelry']][sex])
	if wrap:
		parts.append(wrap)
	for p in parts:
		o = skinned(p, roles)
		# shape keys are shared data: each look sets them on its own copy (long bottoms tuck into boots;
		# 'sit' follows the pose)
		if o.data.shape_keys and len(o.data.shape_keys.key_blocks) > 1:
			o.data = o.data.copy()
			kb_ = o.data.shape_keys.key_blocks
			if 'tuck' in kb_:
				kb_['tuck'].value = 1.0 if shoes == 'boots' else 0.0
			if p == wrap:
				o['wrap_top'] = f'top_{top}'
				# the covering: its face shape, clear of the top worn under it, over the glasses
				for k_ in kb_[1:]:
					k_.value = 0.0
				for k_, v_ in ((f"face_{L['face']}", 1.0), (f'top_{top}', 1.0), ('glasses', 1.0 if L['glasses'] != 'noGlasses' else 0.0)):
					if k_ in kb_:
						kb_[k_].value = v_
	# head kit, hung from the Head bone (the anchor's rest transform: head-local origin, head scale)
	bpy.context.view_layer.update()
	# (KIT_REV 12: the shipped head's frame, style.head_frame: the anchor's rest transform; an older kit's, without
	# manifest['style'], is the build frame)
	import style
	hs = body.skeleton(sex)
	A = style.anchor_matrix(sex, x) if man.get('style') else Matrix.Translation((x, 0, hs['head_z'])) @ Matrix.Diagonal((hs['head_scale'],) * 3 + (1.0,))
	fp = man['face']
	hk = [fp['eyeballs'], fp['eyes'][L['eyes'] + ('_f' if sex == 'f' else '')], fp['brows'][L['brows']], fp['mouths'][L['mouth']]]
	hatted = hat != 'none' or board
	if wrap:
		pass
	elif gele:
		hk += man['hair']['gele']['full']
	else:
		key = 'lowcut' if L['hair'] == 'gele' else L['hair']
		hv = man['hair'][key]
		# (a hairstyle may have its own version under each hat: character.ts does the same)
		hk += hv.get('hats', {}).get(hat if hat != 'none' else 'board', hv['hatted']) if hatted else hv['full']
	if hat != 'none' and not wrap:
		hk += man['hats'][hat]
	if board:
		hk += man['hats']['board']
	if sex == 'm' and L['beard'] != 'none' and not wrap:
		hk += man['beards'][L['beard']]
	if L['glasses'] != 'noGlasses':
		# (under a covering, the pair whose arms end under its edge: headkit.glasses_wrap)
		hk += man.get('glassesWrap', {}).get(L['glasses'], man['glasses'][L['glasses']]) if wrap else man['glasses'][L['glasses']]
	if L['jewelry'] == 'earrings' and not wrap:
		hk.append(man['jewelry']['earrings']['head'])
	for name in hk:
		src = bpy.data.objects[name]
		o = src.copy()
		if L['face'] != 'round' and src.data.shape_keys:
			o.data = src.data.copy()
			for kb in o.data.shape_keys.key_blocks:
				kb.value = 1.0 if kb.name == f"face_{L['face']}" else 0.0
		o.name = f'{name}~{tag}'
		coll.objects.link(o)
		for i, slot in enumerate(o.material_slots):
			if not src.material_slots[i].material:
				continue
			slot.link = 'OBJECT'
			slot.material = roles(src.material_slots[i].material.name)
		o.parent = r
		o.parent_type = 'BONE'
		o.parent_bone = 'Head'
		bpy.context.view_layer.update()
		o.matrix_world = A
		shown.append(o)
	lt = man['lift']
	lift = (lt.get(sex) if isinstance(lt.get(sex), dict) else lt).get(shoes, 0.0)
	r.location = (x, 0, lift)
	if clip:
		anims.pose_at(r, sex, clip, phase)
		bpy.context.view_layer.update()
		set_correctives(r, shown, 1.0 if clip == 'sit' else 0.0)
	return r, shown


def build(sc, man, rigs, c_head, renders=None, looks=None):
	looks = looks or LOOKS
	lc = bpy.data.collections.new('lineup')
	sc.collection.children.link(lc)
	# hide the raw kit
	for ch in sc.collection.children:
		if ch.name.startswith('Japa_Kit'):
			ch.hide_render = True
			ch.hide_viewport = True
	gap = 0.85
	n = len(looks)
	xs = [(i - (n - 1) / 2) * gap for i in range(n)]
	made = []
	for (name, look), x in zip(looks, xs):
		tag = name.split(',')[0].replace(' ', '')[:12]
		r, shown = assemble(sc, man, rigs, look, x, tag, coll=lc)
		made.append((name, look, r, shown, x))
	# stage
	fl = bpy.data.meshes.new('floor')
	fl.from_pydata([(-20, -6, 0), (20, -6, 0), (20, 8, 0), (-20, 8, 0)], [], [(0, 1, 2, 3)])
	fo = bpy.data.objects.new('floor', fl)
	lc.objects.link(fo)
	fo.data.materials.append(mu.material('floor', mu.srgb('#e8e4dc'), rough=0.9))
	preview.set_engine(sc, 'EEVEE')
	preview.studio(sc, strength=0.5, center=(0, 0, 1.0))
	sc.view_settings.view_transform = 'AgX'
	cam = preview.ensure_camera(sc)
	width = gap * n
	# the camera frames the lineup at the renders' wide aspect (also in a live Blender's camera view)
	sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 2400, 1000, 100
	preview.aim(cam, (0, 0, 0.95), (0, -1, 0.12), width * 1.25 + 2.5, 50)
	if renders:
		os.makedirs(renders, exist_ok=True)
		preview.render(sc, os.path.join(renders, 'lineup_front.png'), (2400, 1000))
		preview.aim(cam, (0, 0, 0.95), (0.55, -1, 0.15), width * 1.25 + 3, 50)
		preview.render(sc, os.path.join(renders, 'lineup_34.png'), (2400, 1000))
		preview.aim(cam, (0, 0, 0.95), (0, 1, 0.12), width * 1.25 + 2.5, 50)
		preview.render(sc, os.path.join(renders, 'lineup_back.png'), (2400, 1000))
		for name, look, r, shown, x in made[:6] + made[6:]:
			tag = name.split(',')[0].replace(' ', '')[:12].lower()
			h = man['height'][look.get('body', 'm')]
			preview.aim(cam, (x, 0, h * 0.52), (0.4, -1, 0.12), 3.2, 60)
			preview.render(sc, os.path.join(renders, f'full_{tag}.png'), (700, 1000))
			preview.aim(cam, (x, 0, h - 0.17), (0.35, -1, 0.06), 1.05, 70)
			preview.render(sc, os.path.join(renders, f'face_{tag}.png'), (700, 700))
		preview.aim(cam, (0, 0, 0.95), (0, -1, 0.12), width * 1.25 + 2.5, 50)
	# then press play in Blender: everyone dances the owambe two-step
	for name, look, r, shown, x in made:
		sex = look.get('body', 'm')
		act = bpy.data.actions.get(f'{sex}_dance')
		if act:
			ad = r.animation_data or r.animation_data_create()
			ad.action = act
			set_correctives(r, shown, 0.0)
			drive_hull(r)
	sc.frame_start, sc.frame_end = 0, int(anims.CLIPS['dance'][1] * anims.FPS) - 1
	sc.frame_set(6)
	return made
