"""
Preview renders: an orthographic or perspective camera aimed at a set of objects, soft studio
lights, EEVEE (falls back to Workbench), PNG out.
"""
import bpy
import numpy as np
from mathutils import Vector, Euler


def bbox(obs):
	lo = np.array([1e9] * 3)
	hi = -lo
	dg = bpy.context.evaluated_depsgraph_get()
	for ob in obs:
		if ob.type != 'MESH':
			continue
		ev = ob.evaluated_get(dg)
		for c in ev.bound_box:
			w = np.array((ev.matrix_world @ Vector(c))[:])
			lo = np.minimum(lo, w)
			hi = np.maximum(hi, w)
	return lo, hi


def ensure_camera(scene, name='JapaCam'):
	cam = bpy.data.objects.get(name)
	if cam is None:
		cd = bpy.data.cameras.new(name)
		cam = bpy.data.objects.new(name, cd)
		scene.collection.objects.link(cam)
	elif cam.name not in scene.objects:
		scene.collection.objects.link(cam)
	scene.camera = cam
	return cam


def aim(cam, target, direction, dist, lens=85, ortho=None):
	d = Vector(direction).normalized()
	cam.location = Vector(target) + d * dist
	cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
	if ortho:
		cam.data.type = 'ORTHO'
		cam.data.ortho_scale = ortho
	else:
		cam.data.type = 'PERSP'
		cam.data.lens = lens
	cam.data.clip_start = 0.01
	cam.data.clip_end = 100


def studio(scene, prefix='JapaLight', strength=1.0, center=(0, 0, 1.0)):
	"""three soft area lights and a light grey world"""
	c = Vector(center)
	spec = [('key', (-1.6, -2.4, 2.6), 650, 2.2), ('fill', (2.2, -1.8, 1.4), 260, 3.0), ('rim', (0.6, 2.6, 2.4), 420, 1.6)]
	out = []
	for nm, pos, power, size in spec:
		name = f'{prefix}_{nm}'
		ob = bpy.data.objects.get(name)
		if ob is None:
			ld = bpy.data.lights.new(name, 'AREA')
			ob = bpy.data.objects.new(name, ld)
		if ob.name not in scene.objects:
			scene.collection.objects.link(ob)
		ob.data.energy = power * strength
		ob.data.size = size
		ob.location = c + Vector(pos)
		ob.rotation_euler = (-(Vector(pos))).to_track_quat('-Z', 'Y').to_euler()
		out.append(ob)
	w = scene.world or bpy.data.worlds.new('JapaWorld')
	scene.world = w
	w.use_nodes = True
	bg = next((n for n in w.node_tree.nodes if n.type == 'BACKGROUND'), None)
	if bg:
		bg.inputs[0].default_value = (0.78, 0.8, 0.84, 1)
		bg.inputs[1].default_value = 0.55
	return out


def set_engine(scene, prefer='EEVEE'):
	engines = [i.identifier for i in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
	pick = None
	for cand in (['BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'] if prefer == 'EEVEE' else ['BLENDER_WORKBENCH']):
		if cand in engines:
			pick = cand
			break
	try:
		scene.render.engine = pick or 'BLENDER_WORKBENCH'
	except TypeError:
		scene.render.engine = 'BLENDER_WORKBENCH'
	if scene.render.engine == 'BLENDER_WORKBENCH':
		sh = scene.display.shading
		sh.light = 'STUDIO'
		sh.color_type = 'MATERIAL'
		sh.show_cavity = False
	else:
		try:
			scene.eevee.taa_render_samples = 32
		except Exception:
			pass
	scene.view_settings.view_transform = 'Standard'
	scene.view_settings.look = 'None'
	return scene.render.engine


def render(scene, path, res=(900, 1200), transparent=False):
	scene.render.resolution_x, scene.render.resolution_y = res
	scene.render.resolution_percentage = 100
	scene.render.film_transparent = transparent
	scene.render.image_settings.file_format = 'PNG'
	scene.render.filepath = path
	bpy.ops.render.render(write_still=True, scene=scene.name)
	return path
