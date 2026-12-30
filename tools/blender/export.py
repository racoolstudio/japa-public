"""
glTF export of a set of objects with the Khronos exporter, passing only the options this Blender
version knows, then pack.py over the result.
"""
import os
import bpy
import pack
import meshutil as mu


def _opts(**want):
	props = bpy.ops.export_scene.gltf.get_rna_type().properties
	names = {p.identifier for p in props}
	out = {}
	for k, v in want.items():
		if k in names:
			# enum values must exist too
			p = props[k]
			if p.type == 'ENUM' and not p.is_enum_flag and v not in {e.identifier for e in p.enum_items}:
				continue
			out[k] = v
	return out


def export_glb(objs, path, anims=False, skins=True, morphs=True):
	for o in bpy.context.scene.objects:
		if o.select_get():
			o.select_set(False)
	for o in objs:
		o.hide_set(False)
		o.hide_viewport = False
		o.select_set(True)
	bpy.context.view_layer.objects.active = objs[0]
	raw = path + '.raw.glb'
	kw = _opts(
		filepath=raw, export_format='GLB', use_selection=True, use_visible=False, use_renderable=False,
		export_apply=False, export_yup=True, export_texcoords=True, export_normals=True, export_tangents=False,
		export_materials='EXPORT', export_image_format='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False,
		export_active_vertex_color_when_no_material=False, export_colors=True, export_attributes=False,
		export_extras=False, export_cameras=False, export_lights=False,
		export_skins=skins, export_all_influences=False, export_def_bones=False, export_rest_position_armature=True,
		export_morph=morphs, export_morph_normal=False, export_morph_tangent=False, export_try_sparse_sk=True, export_try_omit_sparse_sk=False,
		export_animations=anims, export_animation_mode='NLA_TRACKS', export_frame_range=False, export_frame_step=1,
		export_force_sampling=True, export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=True,
		export_anim_single_armature=True, export_reset_pose_bones=True, export_current_frame=False, export_anim_slide_to_zero=True,
		export_bake_animation=False, export_negative_frame='SLIDE', export_leaf_bone=False, will_save_settings=False,
		export_shared_accessors=False, export_gpu_instances=False,
	)
	bpy.ops.export_scene.gltf(**kw)
	uv = pack.pack(raw, path, fine_normals=not skins)
	os.remove(raw)
	return uv
