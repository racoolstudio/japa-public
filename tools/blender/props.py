"""
Props a clip holds (KIT_REV 9). The open book readSeated reads from: two page blocks on a leather cover, opened in a
shallow V, built in the book's own frame and carried by the left hand (weighted to Hand_L alone; the right hand is
placed on its other edge by the clip's IK, anims.read_seated). The game shows it only while readSeated plays
(character.ts); the manifest names it under props.book[sex].
"""
import bpy
import numpy as np
from mathutils import Matrix, Vector
import meshutil as mu
import rig
import anims

# the open book (metres): each page block's width, the page height, the block's thickness, the cover's margin and
# thickness, and the V each half is opened up by (degrees)
BOOK = dict(w=0.118, h=0.172, t=0.011, margin=0.004, cover=0.0028, v=9.0)


def _box(lo, hi):
	(x0, y0, z0), (x1, y1, z1) = lo, hi
	V = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
	F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
	return V, F


def book_local():
	"""vertices, quads and material index per face (0 cover, 1 paper) in the book's frame: x across (the figure's
	left +), y up the page, z out of the pages"""
	b = BOOK
	verts, faces, mats = [], [], []
	for side in (1, -1):
		a = np.radians(b['v']) * side
		R = np.array([[np.cos(a), 0, -np.sin(a)], [0, 1, 0], [np.sin(a), 0, np.cos(a)]])
		parts = [
			(_box((0.0015, -b['h'] / 2, -b['t']), (b['w'], b['h'] / 2, 0.0)), 1),
			(_box((0.0, -b['h'] / 2 - b['margin'], -b['t'] - b['cover']), (b['w'] + b['margin'], b['h'] / 2 + b['margin'], -b['t'])), 0),
		]
		for (V, F), m in parts:
			V = np.array(V, dtype=np.float64)
			V[:, 0] *= side
			V = V @ R.T
			off = len(verts)
			verts += V.tolist()
			for f in F:
				faces.append(tuple(i + off for i in (f if side > 0 else f[::-1])))
				mats.append(m)
	# the spine: a thin strip of cover between the two halves, behind the pages
	V, F = _box((-0.004, -b['h'] / 2 - b['margin'], -b['t'] - b['cover'] - 0.002), (0.004, b['h'] / 2 + b['margin'], -b['t']))
	off = len(verts)
	verts += V
	faces += [tuple(i + off for i in f) for f in F]
	mats += [0] * len(F)
	return np.array(verts), faces, mats


def book(arm, sex, coll, mats, name=None):
	"""the book prop for a body, in its left hand's rest space (so at readSeated's first frame it lies where the clip
	holds it), weighted to Hand_L"""
	name = name or f'prop_book_{sex}'
	old = bpy.data.objects.get(name)
	if old:
		bpy.data.objects.remove(old, do_unlink=True)
	c, across, up, out, Mh = anims.book_pose(arm, sex)
	F = Matrix((across, up, out)).transposed()
	V, Q, M = book_local()
	posed = [c + F @ Vector(p) for p in V]
	R = arm.data.bones['Hand_L'].matrix_local
	to_rest = R @ Mh.inverted()
	rest = np.array([(to_rest @ p)[:] for p in posed])
	me = bpy.data.meshes.new(name)
	me.from_pydata(rest.tolist(), [], Q)
	me.update()
	ob = bpy.data.objects.new(name, me)
	coll.objects.link(ob)
	for role in ('book', 'paper'):
		me.materials.append(mats[role])
	me.polygons.foreach_set('material_index', np.array(M, dtype=np.int32))
	mu.triangulate(ob)
	for p in me.polygons:
		p.use_smooth = False
	W = np.zeros((len(me.vertices), len(rig.BONES)))
	W[:, rig.BONES.index('Hand_L')] = 1.0
	rig.set_weights(ob, W)
	rig.bind(ob, arm)
	mu.ensure_col(ob)
	return ob
