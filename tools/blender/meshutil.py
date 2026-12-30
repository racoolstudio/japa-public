"""
Blender mesh helpers: numpy arrays <-> meshes, decimation by region, cutting a mesh along an
implicit mask, shell rims, UV projection, and small utilities shared by the build scripts.
"""
import bpy
import bmesh
import numpy as np
from mathutils import Vector


def get_coll(name, parent=None):
	c = bpy.data.collections.get(name)
	if c is None:
		c = bpy.data.collections.new(name)
		(parent or bpy.context.scene.collection).children.link(c)
	return c


def mesh_from_arrays(name, V, F, coll=None):
	"""F: (n,4) quads or (n,3) tris, or a list of variable-size faces"""
	me = bpy.data.meshes.new(name)
	V = np.asarray(V, dtype=np.float64)
	if isinstance(F, np.ndarray) and F.ndim == 2:
		n, k = F.shape
		me.vertices.add(len(V))
		me.vertices.foreach_set('co', V.astype(np.float32).ravel())
		me.loops.add(n * k)
		me.loops.foreach_set('vertex_index', F.astype(np.int32).ravel())
		me.polygons.add(n)
		me.polygons.foreach_set('loop_start', np.arange(0, n * k, k, dtype=np.int32))
		me.update(calc_edges=True)
	else:
		me.from_pydata(V.tolist(), [], [list(f) for f in F])
		me.update()
	me.validate(clean_customdata=False)
	ob = bpy.data.objects.new(name, me)
	(coll or bpy.context.scene.collection).objects.link(ob)
	return ob


def verts_of(ob):
	me = ob.data
	a = np.empty(len(me.vertices) * 3, dtype=np.float32)
	me.vertices.foreach_get('co', a)
	return a.reshape(-1, 3).astype(np.float64)


def set_verts(ob, V):
	ob.data.vertices.foreach_set('co', np.asarray(V, dtype=np.float32).ravel())
	ob.data.update()


def tri_count(ob):
	me = ob.data
	n = np.empty(len(me.polygons), dtype=np.int32)
	me.polygons.foreach_get('loop_total', n)
	return int((n - 2).sum())


def activate(ob):
	for o in bpy.context.scene.objects:
		if o is not None and o.select_get():
			o.select_set(False)
	bpy.context.view_layer.objects.active = ob
	ob.select_set(True)


def decimate_regions(ob, regions, symmetric=True):
	"""regions: list of (vertex mask (bool array over current verts), target tri count). Each region is
	decimated on its own (edit-mode decimate works on the selection), so a face can keep more
	triangles than the body. Masks are evaluated on face centres via a callable(face_centres)->bool."""
	activate(ob)
	for fn, target in regions:
		bpy.ops.object.mode_set(mode='OBJECT')
		me = ob.data
		n = len(me.polygons)
		c = np.empty(n * 3, dtype=np.float32)
		me.polygons.foreach_get('center', c)
		sel = fn(c.reshape(-1, 3).astype(np.float64))
		cur = int(sel.sum()) * 2  # quads -> tris (approximate; recounted below)
		lt = np.empty(n, dtype=np.int32)
		me.polygons.foreach_get('loop_total', lt)
		cur = int(((lt - 2) * sel).sum())
		if cur <= target:
			continue
		me.polygons.foreach_set('select', sel)
		vsel = np.zeros(len(me.vertices), dtype=bool)
		me.vertices.foreach_set('select', vsel)
		me.edges.foreach_set('select', np.zeros(len(me.edges), dtype=bool))
		me.update()
		bpy.ops.object.mode_set(mode='EDIT')
		bpy.ops.mesh.select_mode(type='FACE')
		bpy.ops.object.mode_set(mode='OBJECT')
		me.polygons.foreach_set('select', sel)
		me.update()
		bpy.ops.object.mode_set(mode='EDIT')
		bpy.ops.mesh.decimate(ratio=max(0.0005, target / cur), use_symmetry=symmetric, symmetry_axis='X')
		bpy.ops.object.mode_set(mode='OBJECT')


def decimate(ob, target, symmetric=True, keep=None, keep_factor=50.0):
	"""whole-object collapse decimation to about `target` triangles. keep (a bool per vertex): those
	vertices are expensive to collapse (an open edge's: on a flat stretch of cloth the collapse costs
	nothing, and hem vertices slid up the cloth into V-shaped notches)"""
	cur = tri_count(ob)
	if cur <= target:
		return
	activate(ob)
	m = ob.modifiers.new('dec', 'DECIMATE')
	m.decimate_type = 'COLLAPSE'
	m.ratio = target / cur
	m.use_symmetry = symmetric
	m.symmetry_axis = 'X'
	g = None
	if keep is not None and np.any(keep):
		g = ob.vertex_groups.new(name='_dec_keep')
		free = np.nonzero(~np.asarray(keep, dtype=bool))[0].tolist()
		if free:
			g.add(free, 1.0, 'REPLACE')
		kept = np.nonzero(np.asarray(keep, dtype=bool))[0].tolist()
		g.add(kept, 0.0, 'REPLACE')
		m.vertex_group = g.name
		m.vertex_group_factor = keep_factor
	bpy.ops.object.modifier_apply(modifier=m.name)
	if g is not None:
		vg = ob.vertex_groups.get('_dec_keep')
		if vg is not None:
			ob.vertex_groups.remove(vg)


def coarsen_boundary(ob, lmin=0.025, rounds=6):
	"""collapses open-edge segments shorter than lmin into their midpoints (along the hem line itself, so it
	stays where the cut put it): a cut through a dense mesh leaves a hem of tiny segments, each costing a
	folded rim. Shortest first, mirrored pairs in turn"""
	for _ in range(rounds):
		bm = bmesh.new()
		bm.from_mesh(ob.data)
		E = [e for e in bm.edges if e.is_boundary and all(v.is_boundary for v in e.verts)]
		if callable(lmin):
			# (a length per place: finer round a neckline than at a hem)
			lm = lmin(np.array([((e.verts[0].co + e.verts[1].co) * 0.5)[:] for e in E])) if E else []
			E = [e for e, l in zip(E, lm) if e.calc_length() < l]
		else:
			E = [e for e in E if e.calc_length() < lmin]
		if not E:
			bm.free()
			break
		key = lambda e: (round(e.calc_length(), 5), round(abs((e.verts[0].co.x + e.verts[1].co.x) / 2), 5), round((e.verts[0].co.z + e.verts[1].co.z) / 2, 5), (e.verts[0].co.x + e.verts[1].co.x) / 2)
		E.sort(key=key)
		used = set()
		pick = []
		for e in E:
			a, b = e.verts
			# never two touching segments in one round, never a vertex on a corner where two loops meet
			if a.index in used or b.index in used:
				continue
			if sum(1 for x in a.link_edges if x.is_boundary) != 2 or sum(1 for x in b.link_edges if x.is_boundary) != 2:
				continue
			used.update((a.index, b.index))
			pick.append(e)
		if not pick:
			bm.free()
			break
		bmesh.ops.collapse(bm, edges=pick, uvs=False)
		bm.to_mesh(ob.data)
		bm.free()
		ob.data.update()


def close_slits(ob, max_edges=8, max_width=0.016):
	"""fills open-edge loops that are slits, not openings: a few edges round a gap narrower than max_width
	across (symmetric decimation on a flat stretch of cloth sometimes left one along the middle line)"""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	left = set(e for e in bm.edges if e.is_boundary)
	fill = []
	while left:
		e = left.pop()
		comp, stack = [e], [e]
		while stack:
			x = stack.pop()
			for v in x.verts:
				for y in v.link_edges:
					if y in left:
						left.discard(y)
						comp.append(y)
						stack.append(y)
		P = np.array([v.co[:] for x in comp for v in x.verts])
		span = P.max(axis=0) - P.min(axis=0)
		if len(comp) <= max_edges and min(span[0], span[1]) < max_width:
			fill += comp
	n = 0
	if fill:
		res = bmesh.ops.holes_fill(bm, edges=fill, sides=max_edges)
		n = len(res['faces'])
		bmesh.ops.triangulate(bm, faces=res['faces'])
	bm.to_mesh(ob.data)
	bm.free()
	ob.data.update()
	return n


def drop_fins(ob):
	"""removes sliver faces standing off an edge shared by more than two faces (a fin: the folded hem built
	along its open edges opened a slit in the cloth), and anything left loose"""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	kill = set()
	for e in bm.edges:
		if len(e.link_faces) > 2:
			fs = sorted(e.link_faces, key=lambda f: (f.calc_area(), f.index))
			kill.update(fs[:len(fs) - 2])
	n = len(kill)
	if kill:
		bmesh.ops.delete(bm, geom=list(kill), context='FACES_ONLY')
		loose_e = [e for e in bm.edges if not e.link_faces]
		bmesh.ops.delete(bm, geom=loose_e, context='EDGES')
		loose_v = [v for v in bm.verts if not v.link_faces]
		bmesh.ops.delete(bm, geom=loose_v, context='VERTS')
	bm.to_mesh(ob.data)
	bm.free()
	ob.data.update()
	return n


def triangulate(ob):
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='BEAUTY')
	bm.to_mesh(ob.data)
	bm.free()


def shade_smooth(ob):
	me = ob.data
	me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), dtype=bool))
	me.update()


def cut_by_mask(ob, mask_fn, project_fn=None, iters=6, delete=True):
	"""keeps the part of the mesh where mask_fn(points) > 0, splitting edges exactly at the zero
	crossing (so hems and necklines are clean). project_fn(points) re-projects new verts onto a surface.
	delete=False only inserts the edge loop (for clean material borders)."""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	# a band narrower than the triangles (a stole, a stripe) can pass between two corners without
	# either of them seeing it: split edges whose middle or quarter points disagree with both ends
	for _ in range(2):
		bm.verts.ensure_lookup_table()
		E = list(bm.edges)
		if not E:
			break
		A = np.array([e.verts[0].co[:] for e in E])
		B = np.array([e.verts[1].co[:] for e in E])
		sa, sb = mask_fn(A) > 0, mask_fn(B) > 0
		odd = np.zeros(len(E), dtype=bool)
		for t in (0.25, 0.5, 0.75):
			odd |= (mask_fn(A + (B - A) * t) > 0) != sa
		odd &= sa == sb
		if not odd.any():
			break
		bmesh.ops.subdivide_edges(bm, edges=[e for e, o in zip(E, odd) if o], cuts=1, use_grid_fill=False)
		bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method='BEAUTY', ngon_method='BEAUTY')
	bm.verts.ensure_lookup_table()
	co = np.array([v.co[:] for v in bm.verts])
	m = mask_fn(co)
	vals = {v: float(m[i]) for i, v in enumerate(bm.verts)}
	# split crossing edges
	cross = [e for e in bm.edges if (vals[e.verts[0]] > 0) != (vals[e.verts[1]] > 0)]
	newv = []
	for e in cross:
		a, b = e.verts
		fa, fb = vals[a], vals[b]
		t = fa / (fa - fb)
		# refine the crossing point along the edge (the mask is not linear)
		pa, pb = np.array(a.co[:]), np.array(b.co[:])
		lo, hi = 0.0, 1.0
		for _ in range(iters):
			mid = (lo + hi) / 2
			fm = mask_fn((pa + (pb - pa) * mid)[None, :])[0]
			if (fm > 0) == (fa > 0):
				lo = mid
			else:
				hi = mid
		t = (lo + hi) / 2
		ne, nv = bmesh.utils.edge_split(e, a, t)
		vals[nv] = 0.0
		newv.append(nv)
	# connect new verts across each face
	newset = set(newv)
	# a list in discovery order, not a set: set order follows memory addresses and made builds differ
	for f in list(dict.fromkeys(f for v in newv for f in v.link_faces)):
		if not f.is_valid:
			continue
		vs = [v for v in f.verts if v in newset]
		if len(vs) == 2 and not any(e for e in vs[0].link_edges if e.other_vert(vs[0]) is vs[1]):
			try:
				bmesh.utils.face_split(f, vs[0], vs[1])  # (bmesh.ops per face is O(mesh))
			except Exception:
				pass
	# delete the outside
	if delete:
		kill = [v for v in bm.verts if vals.get(v, 1.0) < 0]
		bmesh.ops.delete(bm, geom=kill, context='VERTS')
	# drop slivers / loose bits
	loose = [v for v in bm.verts if not v.link_faces]
	bmesh.ops.delete(bm, geom=loose, context='VERTS')
	if project_fn is not None and newv:
		alive = [v for v in newv if v.is_valid]
		if alive:
			P = project_fn(np.array([v.co[:] for v in alive]))
			for v, p in zip(alive, P):
				v.co = p
	bm.to_mesh(ob.data)
	bm.free()
	ob.data.update()


def keep_largest(ob, min_faces=0):
	"""removes small disconnected islands"""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	bm.faces.ensure_lookup_table()
	seen = set()
	islands = []
	for f in bm.faces:
		if f.index in seen:
			continue
		stack = [f]
		isl = []
		seen.add(f.index)
		while stack:
			g = stack.pop()
			isl.append(g)
			for e in g.edges:
				for h in e.link_faces:
					if h.index not in seen:
						seen.add(h.index)
						stack.append(h)
		islands.append(isl)
	islands.sort(key=len, reverse=True)
	kill = []
	for isl in islands[1:]:
		if len(isl) < max(min_faces, 1) or min_faces == 0:
			kill.extend(isl)
	if kill:
		bmesh.ops.delete(bm, geom=kill, context='FACES')
	bm.to_mesh(ob.data)
	bm.free()


def remove_small_islands(ob, min_faces):
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	seen = set()
	kill = []
	for f in bm.faces:
		if f in seen:
			continue
		stack = [f]
		isl = [f]
		seen.add(f)
		while stack:
			g = stack.pop()
			for e in g.edges:
				for h in e.link_faces:
					if h not in seen:
						seen.add(h)
						stack.append(h)
						isl.append(h)
		if len(isl) < min_faces:
			kill.extend(isl)
	if kill:
		bmesh.ops.delete(bm, geom=kill, context='FACES')
	bm.to_mesh(ob.data)
	bm.free()


def add_rim(ob, depth=0.006, smooth_iters=1, sharp=False):
	"""turns the open boundary of a thin shell into a folded hem: each boundary loop is extruded
	inwards (against the vertex normal) by `depth`, so cut edges read as cloth thickness. Built by
	hand in index order (bmesh.ops.extrude_edge_only orders its new faces by memory address, so two
	builds wrote the same triangles in a different order). sharp=True: the folded strip is flat-shaded,
	so the cloth's own normals stop at the edge (averaged with the strip's, a loose top's big triangles
	shaded round over the last few centimetres: a rolled, puffy hem)"""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	bm.normal_update()
	bm.verts.ensure_lookup_table()
	bm.edges.ensure_lookup_table()
	edges = [e for e in bm.edges if e.is_boundary]
	if not edges:
		bm.free()
		return
	inner = {}
	for e in edges:
		for v in sorted(e.verts, key=lambda v: v.index):
			if v.index not in inner:
				inner[v.index] = bm.verts.new(v.co - v.normal * depth)
	for e in edges:
		f = e.link_faces[0]
		a, b = e.verts
		# keep the winding of the face the edge belongs to: it runs a -> b there, so the hem runs b -> a
		for lp in f.loops:
			if lp.edge is e:
				a, b = lp.vert, lp.link_loop_next.vert
				break
		nf = bm.faces.new((b, a, inner[a.index], inner[b.index]))
		nf.material_index = f.material_index
		nf.smooth = f.smooth and not sharp
	bm.normal_update()
	bm.to_mesh(ob.data)
	bm.free()


def material(name, color=(1, 1, 1, 1), rough=0.8, metal=0.0, vcol=False, alpha=None, emission=None):
	"""a glTF-friendly principled material (base colour may be multiplied by the vertex colour)"""
	mat = bpy.data.materials.get(name)
	if mat is None:
		mat = bpy.data.materials.new(name)
	mat.use_nodes = True
	nt = mat.node_tree
	for n in list(nt.nodes):
		nt.nodes.remove(n)
	out = nt.nodes.new('ShaderNodeOutputMaterial')
	bs = nt.nodes.new('ShaderNodeBsdfPrincipled')
	bs.inputs['Base Color'].default_value = color
	bs.inputs['Roughness'].default_value = rough
	bs.inputs['Metallic'].default_value = metal
	if emission is not None:
		# (colour, strength): a part that should read as lit by itself (the eyes' catchlights)
		ec, es = emission
		for k in ('Emission Color', 'Emission'):
			if k in bs.inputs:
				bs.inputs[k].default_value = ec
				break
		if 'Emission Strength' in bs.inputs:
			bs.inputs['Emission Strength'].default_value = es
	nt.links.new(bs.outputs[0], out.inputs[0])
	if vcol:
		ca = nt.nodes.new('ShaderNodeVertexColor')
		ca.layer_name = 'Col'
		mix = nt.nodes.new('ShaderNodeMix')
		mix.data_type = 'RGBA'
		mix.blend_type = 'MULTIPLY'
		mix.inputs['Factor'].default_value = 1.0
		mix.inputs[6].default_value = color
		nt.links.new(ca.outputs['Color'], mix.inputs[7])
		nt.links.new(mix.outputs[2], bs.inputs['Base Color'])
	mat.diffuse_color = color
	return mat


def assign_material_by(ob, mats, fn):
	"""mats: list of materials (slot order); fn(face_centres)->slot index per face"""
	me = ob.data
	me.materials.clear()
	for m in mats:
		me.materials.append(m)
	n = len(me.polygons)
	c = np.empty(n * 3, dtype=np.float32)
	me.polygons.foreach_get('center', c)
	idx = np.asarray(fn(c.reshape(-1, 3).astype(np.float64)), dtype=np.int32)
	me.polygons.foreach_set('material_index', idx)
	me.update()


def face_centres(ob):
	me = ob.data
	c = np.empty(len(me.polygons) * 3, dtype=np.float32)
	me.polygons.foreach_get('center', c)
	return c.reshape(-1, 3).astype(np.float64)


def join(obs, name=None):
	obs = [o for o in obs if o is not None]
	if len(obs) == 1:
		if name:
			obs[0].name = name
			obs[0].data.name = name
		return obs[0]
	activate(obs[0])
	for o in obs[1:]:
		o.select_set(True)
	bpy.ops.object.join()
	ob = bpy.context.view_layer.objects.active
	if name:
		ob.name = name
		ob.data.name = name
	return ob


def delete(ob):
	if ob is None:
		return
	me = ob.data if ob.type == 'MESH' else None
	bpy.data.objects.remove(ob, do_unlink=True)
	if me is not None and me.users == 0:
		bpy.data.meshes.remove(me)


def set_color_attr(ob, rgb, name='Col'):
	"""per-vertex colours (n,3) in 0..1 written as a byte colour attribute on the face corners"""
	me = ob.data
	if name in me.color_attributes:
		me.color_attributes.remove(me.color_attributes[name])
	ca = me.color_attributes.new(name, 'BYTE_COLOR', 'CORNER')
	vi = np.empty(len(me.loops), dtype=np.int32)
	me.loops.foreach_get('vertex_index', vi)
	rgba = np.ones((len(me.loops), 4), dtype=np.float32)
	rgba[:, :3] = np.asarray(rgb, dtype=np.float32)[vi]
	ca.data.foreach_set('color', rgba.ravel())
	me.color_attributes.active_color = ca
	return ca


def loop_arrays(ob):
	me = ob.data
	vi = np.empty(len(me.loops), dtype=np.int32)
	me.loops.foreach_get('vertex_index', vi)
	ls = np.empty(len(me.polygons), dtype=np.int32)
	lt = np.empty(len(me.polygons), dtype=np.int32)
	me.polygons.foreach_get('loop_start', ls)
	me.polygons.foreach_get('loop_total', lt)
	return vi, ls, lt


def set_uv(ob, uv_per_loop, name='UVMap'):
	me = ob.data
	while me.uv_layers:
		me.uv_layers.remove(me.uv_layers[0])
	ul = me.uv_layers.new(name=name)
	ul.data.foreach_set('uv', np.asarray(uv_per_loop, dtype=np.float32).ravel())
	return ul


def vertex_normals(ob):
	me = ob.data
	n = np.empty(len(me.vertices) * 3, dtype=np.float32)
	me.vertices.foreach_get('normal', n)
	return n.reshape(-1, 3).astype(np.float64)


def edges_of(ob):
	me = ob.data
	e = np.empty(len(me.edges) * 2, dtype=np.int32)
	me.edges.foreach_get('vertices', e)
	return e.reshape(-1, 2)


def relax(ob, project_fn=None, iters=6, lam=0.5, pin=None, mirror=True):
	"""tangential Laplacian relaxation (evens out triangle sizes without changing the shape), each
	step re-projected onto the true surface with project_fn(points)->points. pin: bool mask of verts
	that must not move (e.g. seams)."""
	V = verts_of(ob)
	E = edges_of(ob)
	n = len(V)
	deg = np.bincount(E.ravel(), minlength=n).astype(np.float64)
	mid = np.abs(V[:, 0]) < 1e-6 if mirror else np.zeros(n, dtype=bool)
	for _ in range(iters):
		S = np.zeros_like(V)
		np.add.at(S, E[:, 0], V[E[:, 1]])
		np.add.at(S, E[:, 1], V[E[:, 0]])
		avg = S / np.maximum(deg, 1)[:, None]
		set_verts(ob, V)
		N = vertex_normals(ob)
		d = avg - V
		d -= N * np.einsum('ij,ij->i', d, N)[:, None]
		if pin is not None:
			d[pin] = 0
		V = V + lam * d
		if project_fn is not None:
			free = np.ones(n, dtype=bool) if pin is None else ~pin
			V[free] = project_fn(V[free])
		V[mid, 0] = 0.0
	set_verts(ob, V)
	return V


def srgb(hexstr, a=1.0):
	"""'#rrggbb' -> linear rgba tuple (Blender colours are linear)"""
	h = hexstr.lstrip('#')
	c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
	lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
	return (lin[0], lin[1], lin[2], a)


def recalc_normals(ob, inside=False):
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
	if inside:
		bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
	bm.to_mesh(ob.data)
	bm.free()


def mesh_parts(name, parts, mats, coll=None):
	"""parts: list of (V, faces, mat_index or per-face list); one object with material slots"""
	Vs, Fs, Ms = [], [], []
	off = 0
	for Vv, F, mi in parts:
		F = [tuple(int(i) + off for i in f) for f in F]
		Vs.append(np.asarray(Vv, dtype=np.float64))
		Fs.extend(F)
		Ms.extend(mi if isinstance(mi, (list, tuple, np.ndarray)) else [mi] * len(F))
		off += len(Vv)
	ob = mesh_from_arrays(name, np.concatenate(Vs), Fs, coll)
	me = ob.data
	for m in mats:
		me.materials.append(m)
	me.polygons.foreach_set('material_index', np.asarray(Ms, dtype=np.int32))
	me.update()
	return ob


def decimate_by_region(ob, regions, total=None, symmetric=True):
	"""collapse decimation one region at a time: verts outside the region (and on its border) get
	weight 0 with a huge factor, so they stay put and borders between regions never crack.
	regions: list of (fn(face_centres)->bool, target tris). A last gentle pass brings the whole mesh
	to `total` (it eats the dense seams left between regions)."""
	activate(ob)
	for fn, target in regions:
		me = ob.data
		C = face_centres(ob)
		sel = fn(C)
		vi, ls, lt = loop_arrays(ob)
		fidx = np.repeat(np.arange(len(lt)), lt)
		inside = np.zeros(len(me.vertices), dtype=bool)
		outside = np.zeros(len(me.vertices), dtype=bool)
		np.logical_or.at(inside, vi, sel[fidx])
		np.logical_or.at(outside, vi, ~sel[fidx])
		free = inside & ~outside
		cur_total = tri_count(ob)
		cur = int(((lt - 2) * sel).sum())
		if cur <= target:
			continue
		g = ob.vertex_groups.get('_dec') or ob.vertex_groups.new(name='_dec')
		g.remove(list(range(len(me.vertices))))
		g.add(np.nonzero(free)[0].tolist(), 1.0, 'REPLACE')
		m = ob.modifiers.new('dec', 'DECIMATE')
		m.decimate_type = 'COLLAPSE'
		m.ratio = (cur_total - cur + target) / cur_total
		m.use_symmetry = symmetric
		m.symmetry_axis = 'X'
		m.vertex_group = '_dec'
		m.vertex_group_factor = 1000.0
		bpy.ops.object.modifier_apply(modifier=m.name)
	g = ob.vertex_groups.get('_dec')
	if g:
		ob.vertex_groups.remove(g)
	if total:
		decimate(ob, total, symmetric)


def keep_islands(ob, n=1):
	"""keeps the n largest connected pieces"""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	seen = set()
	islands = []
	for f in bm.faces:
		if f in seen:
			continue
		stack = [f]
		isl = [f]
		seen.add(f)
		while stack:
			g = stack.pop()
			for e in g.edges:
				for h in e.link_faces:
					if h not in seen:
						seen.add(h)
						stack.append(h)
						isl.append(h)
		islands.append(isl)
	islands.sort(key=len, reverse=True)
	kill = [f for isl in islands[n:] for f in isl]
	if kill:
		bmesh.ops.delete(bm, geom=kill, context='FACES')
	bm.to_mesh(ob.data)
	bm.free()


def split_materials(ob, mats, regions):
	"""mats: slot materials; regions: list of (mask_fn, slot) applied in order (later wins). Each
	region's border is cut into the mesh first, so material edges are clean curves."""
	for fn, slot in regions:
		cut_by_mask(ob, fn, delete=False)
		triangulate(ob)
	me = ob.data
	me.materials.clear()
	for m in mats:
		me.materials.append(m)
	C = face_centres(ob)
	idx = np.zeros(len(C), dtype=np.int32)
	for fn, slot in regions:
		idx[fn(C) > 0] = slot
	me.polygons.foreach_set('material_index', idx)
	me.update()


def ensure_col(ob):
	"""every mesh gets a colour attribute (white where nothing was baked), so vertex-colour
	materials never multiply by black"""
	if ob.type == 'MESH' and 'Col' not in ob.data.color_attributes:
		set_color_attr(ob, np.ones((len(ob.data.vertices), 3)))


def border_verts(ob):
	"""verts on an open boundary or between two materials (they define hems and trims)"""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	m = np.zeros(len(bm.verts), dtype=bool)
	for e in bm.edges:
		lf = e.link_faces
		if len(lf) < 2 or len({f.material_index for f in lf}) > 1:
			for v in e.verts:
				m[v.index] = True
	nb = sum(1 for e in bm.edges if e.is_boundary)
	bm.free()
	return m, nb


def untangle(ob, field, iters=12, lam=0.6, tol=0.2, pin=None):
	"""unfolds triangles that point the wrong way (their normal against the field's gradient): the
	seams left between decimation regions (neck base, wrists) fold over when relaxed. Their vertices
	and the ring around them are smoothed towards their neighbours and put back on the surface.
	`pin` (bool per vertex) keeps vertices out of it (between fingers held together the field's
	gradient says nothing useful). Returns how many folded faces are left."""
	vi, ls, lt = loop_arrays(ob)
	if (lt != 3).any():
		triangulate(ob)
		vi, ls, lt = loop_arrays(ob)
	T = vi.reshape(-1, 3)
	E = edges_of(ob)
	V = verts_of(ob)
	n = len(V)
	deg = np.maximum(np.bincount(E.ravel(), minlength=n), 1).astype(np.float64)
	mid = np.abs(V[:, 0]) < 1e-6
	bad = np.zeros(len(T), dtype=bool)
	for _ in range(iters):
		a, b, c = V[T[:, 0]], V[T[:, 1]], V[T[:, 2]]
		N = np.cross(b - a, c - a)
		N /= np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]
		G = field.grad((a + b + c) / 3)
		G /= np.maximum(np.linalg.norm(G, axis=1), 1e-12)[:, None]
		bad = np.einsum('ij,ij->i', N, G) < tol
		if not bad.any():
			break
		sel = np.zeros(n, dtype=bool)
		sel[T[bad].ravel()] = True
		ring = sel.copy()
		ring[E[sel[E[:, 0]], 1]] = True
		ring[E[sel[E[:, 1]], 0]] = True
		if pin is not None:
			ring &= ~pin
		S = np.zeros_like(V)
		np.add.at(S, E[:, 0], V[E[:, 1]])
		np.add.at(S, E[:, 1], V[E[:, 0]])
		avg = S / deg[:, None]
		V[ring] = V[ring] + lam * (avg[ring] - V[ring])
		V[ring] = field.project(V[ring], iters=2, eps=0.0004)
		V[mid, 0] = 0.0
	set_verts(ob, V)
	return int(bad.sum())


def drop_faces_outside(ob, mask_fn, tol=-0.001):
	"""deletes faces whose centre is clearly outside a mask (a triangle that bridged a hole the
	vertex-based cut could not see)"""
	C = face_centres(ob)
	bad = mask_fn(C) < tol
	if not bad.any():
		return 0
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	bm.faces.ensure_lookup_table()
	bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(bad)[0]], context='FACES')
	loose = [v for v in bm.verts if not v.link_faces]
	bmesh.ops.delete(bm, geom=loose, context='VERTS')
	bm.to_mesh(ob.data)
	bm.free()
	ob.data.update()
	return int(bad.sum())


def split_sagging_edges(ob, field, tol=0.0012, lmin=0.008, rounds=4, under=None, near=0.006):
	"""a heavy decimation can leave a few huge triangles that cut a chord through a curved shell (the
	crown of a hairstyle sank into the scalp): split every edge whose middle lies more than `tol` off
	the true surface (`field`, a distance field) and put the new vertex on it, until none is left (or
	`rounds` runs out). With `under` (the body the shell sits on), only edges whose middle comes within
	`near` of it count. Flat parts and parts well clear of the skin keep their big triangles."""
	for _ in range(rounds):
		bm = bmesh.new()
		bm.from_mesh(ob.data)
		edges = [e for e in bm.edges if e.calc_length() > lmin]
		if not edges:
			bm.free()
			return
		mids = np.array([((e.verts[0].co + e.verts[1].co) * 0.5)[:] for e in edges])
		hit = np.abs(field.eval(mids)) > tol
		if under is not None:
			hit &= under.eval(mids) < near
		bad = [e for e, h in zip(edges, hit) if h]
		if not bad:
			bm.free()
			return
		res = bmesh.ops.subdivide_edges(bm, edges=bad, cuts=1, use_grid_fill=False)
		newv = [g for g in res['geom_inner'] if isinstance(g, bmesh.types.BMVert)]
		bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method='BEAUTY', ngon_method='BEAUTY')
		# middles of boundary edges stay on the boundary line (projecting them would curl hems)
		inner = [v for v in newv if not v.is_boundary]
		if inner:
			P = field.project(np.array([v.co[:] for v in inner]), iters=2, eps=0.0004)
			for v, p in zip(inner, P):
				v.co = p
		bm.to_mesh(ob.data)
		bm.free()
		ob.data.update()


def push_out(ob, field, clear=0.0015, iters=4, max_push=0.02):
	"""keeps a shell clear of the body under it: where a face centre or vertex is within `clear` of
	`field` (signed distance, negative inside), move that face's vertices out along the field
	gradient by the shortfall. Low-poly chords sag inwards; this is what stops skin poking through."""
	me = ob.data
	vi, ls, lt = loop_arrays(ob)
	fidx = np.repeat(np.arange(len(lt)), lt)
	for _ in range(iters):
		Vv = verts_of(ob)
		C = face_centres(ob)
		need_f = np.maximum(0.0, clear - field.eval(C))
		need_v = np.maximum(0.0, clear - field.eval(Vv))
		push = need_v.copy()
		np.maximum.at(push, vi, need_f[fidx])
		push = np.minimum(push, max_push)
		if push.max() < 1e-5:
			break
		G = field.grad(Vv)
		G /= np.maximum(np.linalg.norm(G, axis=1), 1e-9)[:, None]
		mid = np.abs(Vv[:, 0]) < 1e-6
		D = G * push[:, None]
		D[mid, 0] = 0.0
		set_verts(ob, Vv + D)


def decimate_locked(ob, target, symmetric=True, lock=None):
	"""collapse decimation that never moves the locked verts (hems, material borders)"""
	cur = tri_count(ob)
	if cur <= target:
		return
	activate(ob)
	if lock is None:
		lock, _ = border_verts(ob)
	g = ob.vertex_groups.new(name='_free')
	free = np.nonzero(~lock)[0].tolist()
	if free:
		g.add(free, 1.0, 'REPLACE')
	m = ob.modifiers.new('dec', 'DECIMATE')
	m.decimate_type = 'COLLAPSE'
	m.ratio = max(0.0005, target / cur)
	m.use_symmetry = symmetric
	m.symmetry_axis = 'X'
	m.vertex_group = '_free'
	m.vertex_group_factor = 1000.0
	bpy.ops.object.modifier_apply(modifier=m.name)
	ob.vertex_groups.remove(ob.vertex_groups['_free'])


def _mask_grad(mask, P, h=0.0008):
	G = np.zeros_like(P)
	for k in range(3):
		d = np.zeros(3)
		d[k] = h
		G[:, k] = (mask(P + d) - mask(P - d)) / (2 * h)
	return G


def smooth_loops(ob, M, mask, iters=8, lam=0.5, sel=None, cap=0.006, clear=None):
	"""the open edges as smooth curves: every hem vertex between two hem neighbours moved towards their middle
	(evens the spacing, irons out the zigzag), back onto the cloth M and onto the cut line (mask = 0, a Newton step
	along the mask's gradient in the cloth's tangent plane); vertices on the middle line stay on it. clear=(field,
	gap): never closer than gap to that body (the senator's collar ends, where the loop turns sharply at the throat,
	were pulled 8 mm into the neck)"""
	bm = bmesh.new()
	bm.from_mesh(ob.data)
	nb = {}
	for e in bm.edges:
		if e.is_boundary:
			a, b = e.verts
			nb.setdefault(a.index, []).append(b.index)
			nb.setdefault(b.index, []).append(a.index)
	bm.free()
	idx = np.array(sorted(i for i, n in nb.items() if len(n) == 2), dtype=np.int64)
	if not len(idx):
		return 0
	V = verts_of(ob)
	if sel is not None:
		idx = idx[sel(V[idx])]
		if not len(idx):
			return 0
	A = np.array([nb[i][0] for i in idx])
	B = np.array([nb[i][1] for i in idx])
	mid = np.abs(V[idx, 0]) < 1e-5
	P0 = V[idx].copy()
	for _ in range(iters):
		P = V[idx]
		P = P + lam * ((V[A] + V[B]) * 0.5 - P)
		for _ in range(2):
			P = M.project(P, iters=1, eps=0.0004)
			g = _mask_grad(mask, P)
			n = M.grad(P)
			n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
			g -= n * np.einsum('ij,ij->i', g, n)[:, None]
			step = -mask(P)[:, None] * g / np.maximum(np.einsum('ij,ij->i', g, g), 1e-6)[:, None]
			ln = np.linalg.norm(step, axis=1)
			P = P + step * np.minimum(1.0, 0.006 / np.maximum(ln, 1e-12))[:, None]
		P[mid, 0] = 0.0
		V[idx] = P
	# (never far from where the cut put it: a loop whose mask is flat along it would drift)
	D = V[idx] - P0
	n = np.linalg.norm(D, axis=1)
	V[idx] = P0 + D * np.minimum(1.0, cap / np.maximum(n, 1e-12))[:, None]
	if clear is not None:
		field, gap = clear
		for _ in range(3):
			P = V[idx]
			d = field.eval(P)
			bad = d < gap
			if not bad.any():
				break
			G = field.grad(P[bad])
			G /= np.maximum(np.linalg.norm(G, axis=1), 1e-9)[:, None]
			# (at most `cap` a step: a collar vertex deep in the field under the jaw was pushed 8 cm out, a needle)
			P[bad] = P[bad] + G * np.minimum(gap - d[bad], cap)[:, None]
			P[mid, 0] = 0.0
			V[idx] = P
	set_verts(ob, V)
	return len(idx)
