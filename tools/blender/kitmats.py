"""
Material roles. Every exported material is named after its role; Three.js (character.ts) decides
the colour from the Look by that name. Tinted roles are exported white (material.color takes the
Look colour, fabric prints go in .map); fixed roles keep their colour.
"""
import bpy
import meshutil as mu

# role: (export colour, preview colour, roughness, metallic, tinted)
ROLES = {
	'skin': ('#ffffff', '#8d5524', 0.55, 0.0, True),
	'lip': ('#ffffff', '#5a2620', 0.45, 0.0, True),
	'hair': ('#ffffff', '#15100c', 0.7, 0.0, True),
	'stubble': ('#ffffff', '#3a2416', 0.9, 0.0, True),
	'brow': ('#ffffff', '#120c08', 0.8, 0.0, True),
	'cloth_top': ('#ffffff', '#e0782b', 0.8, 0.0, True),
	'durag': ('#ffffff', '#1d2433', 0.56, 0.0, True),
	'beanie': ('#ffffff', '#334155', 0.95, 0.0, True),
	'top': ('#ffffff', '#22b573', 0.8, 0.0, True),
	'top_trim': ('#ffffff', '#16794d', 0.8, 0.0, True),
	'bottom': ('#ffffff', '#1d4ed8', 0.85, 0.0, True),
	'bottom_trim': ('#ffffff', '#163a9e', 0.85, 0.0, True),
	'robe': ('#ffffff', '#7c2d12', 0.8, 0.0, True),
	'emb': ('#ffffff', '#c9a227', 0.6, 0.0, True),
	# the hijab and the khimar (KIT_REV 10): the Look's hijabColor (and hijabFabric's print)
	'hijab': ('#ffffff', '#1e3a5f', 0.82, 0.0, True),
	# (style A, KIT_REV 12: whiter whites, a lighter warm brown iris, lighter below by its vertex colours, a darker rim)
	'eye_white': ('#f4efe9', '#f4efe9', 0.25, 0.0, False),
	'iris': ('#6a3d22', '#6a3d22', 0.2, 0.0, False),
	'pupil': ('#0a0706', '#0a0706', 0.2, 0.0, False),
	# the iris's darker outer ring, and the catchlight (drawn unlit in the game, so toon shading never hides it)
	'iris_rim': ('#120a06', '#120a06', 0.2, 0.0, False),
	'catchlight': ('#ffffff', '#ffffff', 0.1, 0.0, False),
	'lash': ('#0d0a08', '#0d0a08', 0.6, 0.0, False),
	'teeth': ('#f4efe6', '#f4efe6', 0.3, 0.0, False),
	'mouth': ('#3a1512', '#3a1512', 0.6, 0.0, False),
	'hairband': ('#1f2937', '#1f2937', 0.5, 0.0, False),
	'gold': ('#e5b53a', '#e5b53a', 0.32, 0.3, False),
	'gem': ('#dc2626', '#dc2626', 0.15, 0.0, False),
	'coral': ('#e11d48', '#e11d48', 0.35, 0.0, False),
	'cap': ('#1d2433', '#1d2433', 0.75, 0.0, False),
	'pom': ('#f8fafc', '#f8fafc', 0.95, 0.0, False),
	'bucket': ('#f3efe4', '#f3efe4', 0.9, 0.0, False),
	'board': ('#111827', '#111827', 0.7, 0.0, False),
	'frame': ('#1f2937', '#1f2937', 0.4, 0.2, False),
	'lens_dark': ('#0b0f19', '#0b0f19', 0.08, 0.0, False),
	'white': ('#f3f4f6', '#f3f4f6', 0.6, 0.0, False),
	'shirt_white': ('#f8fafc', '#f8fafc', 0.7, 0.0, False),
	'black': ('#111827', '#111827', 0.6, 0.0, False),
	'sole': ('#e5e7eb', '#e5e7eb', 0.7, 0.0, False),
	'sole_dark': ('#1f2937', '#1f2937', 0.7, 0.0, False),
	'red': ('#dc2626', '#dc2626', 0.5, 0.0, False),
	'tie': ('#b91c1c', '#b91c1c', 0.5, 0.0, False),
	'jersey': ('#0f8a4a', '#0f8a4a', 0.7, 0.0, False),
	'leather': ('#7c2d12', '#7c2d12', 0.45, 0.0, False),
	'heel': ('#be123c', '#be123c', 0.35, 0.0, False),
	'boot': ('#5b3a1e', '#5b3a1e', 0.75, 0.0, False),
	'slide': ('#111827', '#111827', 0.6, 0.0, False),
	'zip': ('#9ca3af', '#9ca3af', 0.3, 0.3, False),
	'stole': ('#c9a227', '#c9a227', 0.7, 0.0, False),
	# the book readSeated holds (props.book): a deep maroon leather cover, cream pages
	'book': ('#5b1f24', '#5b1f24', 0.55, 0.0, False),
	'paper': ('#f1e8d2', '#f1e8d2', 0.85, 0.0, False),
}
# (KIT_REV 12: the iris and the lips carry vertex colours too: style.paint_iris, style.paint_lips)
VCOL = set(ROLES) - {'skin', 'eye_white', 'pupil', 'iris_rim', 'catchlight', 'lash', 'teeth', 'mouth', 'brow', 'lens_dark'}


def make_all(preview=False, suffix=''):
	out = {}
	for role, (exp, prev, rough, metal, tinted) in ROLES.items():
		col = mu.srgb(prev if preview else exp)
		out[role] = mu.material(role + suffix, col, rough=rough, metal=metal, vcol=role in VCOL, emission=(col, 1.0) if role == 'catchlight' else None)
	return out


def ensure_all():
	"""the role materials, making any a saved kit does not have yet (a kit saved before a role existed)"""
	out = {}
	for role, (exp, prev, rough, metal, tinted) in ROLES.items():
		m = bpy.data.materials.get(role)
		if m is None:
			col = mu.srgb(exp)
			m = mu.material(role, col, rough=rough, metal=metal, vcol=role in VCOL, emission=(col, 1.0) if role == 'catchlight' else None)
		out[role] = m
	return out


def skin_region_mats(regions, preview=False):
	exp, prev, rough, metal, tinted = ROLES['skin']
	return [mu.material(f'skin.{r}', mu.srgb(prev if preview else exp), rough=rough) for r in regions]


def tint(mat, hexcol):
	bs = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
	c = mu.srgb(hexcol)
	mix = next((n for n in mat.node_tree.nodes if n.type == 'MIX'), None)
	if mix is not None:
		mix.inputs[6].default_value = c
	else:
		bs.inputs['Base Color'].default_value = c
	mat.diffuse_color = c
