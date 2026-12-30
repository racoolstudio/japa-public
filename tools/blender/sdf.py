"""
Signed distance fields in numpy, and a surface-nets mesher.

A Model is an ordered list of operations (smooth union, smooth subtraction, smooth intersection,
displacement) on primitives. Each primitive knows its bounding box, so a model is only evaluated
where a primitive can change the (clamped) field. Grids are evaluated block by block and blocks
far from the surface are skipped (narrow band), which keeps a 3 mm whole-body grid to a few seconds.

Everything here is pure numpy and deterministic: no random numbers unless a seeded RandomState is
passed in by the caller.
"""
import numpy as np

CLAMP = 0.1  # the field is clamped to +-CLAMP away from the surface
BLOCK = 16   # grid block edge (cells) for narrow-band evaluation


def _v(x):
	return np.asarray(x, dtype=np.float64)


def norm(a):
	return np.sqrt(np.einsum('...i,...i->...', a, a))


def rot_x(a):
	c, s = np.cos(a), np.sin(a)
	return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def rot_y(a):
	c, s = np.cos(a), np.sin(a)
	return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rot_z(a):
	c, s = np.cos(a), np.sin(a)
	return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def smin(a, b, k):
	if k <= 0:
		return np.minimum(a, b)
	h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
	return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
	return -smin(-a, -b, k)


class Prim:
	"""a distance function with a bounding box (lo, hi) of the shape itself"""

	def __init__(self, fn, lo, hi, name=''):
		self.fn = fn
		self.lo = _v(lo)
		self.hi = _v(hi)
		self.name = name

	def __call__(self, p):
		return self.fn(p)


# ------------------------------------------------------------------ primitives

def sphere(c, r):
	c = _v(c)
	return Prim(lambda p: norm(p - c) - r, c - r, c + r, 'sphere')


def _local(p, c, R):
	q = p - c
	return q if R is None else q @ R  # R columns are the local axes in world space


def _rbox(c, R, ext):
	"""world bbox of a local box of half-extents ext"""
	c = _v(c)
	if R is None:
		return c - ext, c + ext
	e = np.abs(R) @ _v(ext)
	return c - e, c + e


def ellipsoid(c, r, R=None):
	c, r = _v(c), _v(r)

	def f(p):
		q = _local(p, c, R)
		k0 = norm(q / r)
		k1 = norm(q / (r * r))
		return np.where(k1 > 1e-9, k0 * (k0 - 1.0) / np.maximum(k1, 1e-9), -r.min())
	lo, hi = _rbox(c, R, r)
	return Prim(f, lo, hi, 'ellipsoid')


def round_cone(a, b, r1, r2, squash=None):
	"""capsule from a (radius r1) to b (radius r2); squash=(axis, factor) flattens the cross-section"""
	a, b = _v(a), _v(b)
	ba = b - a
	l2 = float(ba @ ba)
	rr = r1 - r2
	a2 = l2 - rr * rr
	il2 = 1.0 / l2
	if squash is not None:
		u = _v(squash[0])
		u = u / np.linalg.norm(u)
		fac = float(squash[1])
	mid = (a + b) / 2

	def f(p):
		if squash is not None:
			q = p - mid
			q = q + (1.0 / fac - 1.0) * np.outer(q @ u, u)
			p = q + mid
		pa = p - a
		y = pa @ ba
		z = y - l2
		x2v = pa * l2 - np.outer(y, ba)
		x2 = np.einsum('ij,ij->i', x2v, x2v)
		y2 = y * y * l2
		z2 = z * z * l2
		k = np.sign(rr) * rr * rr * x2
		d3 = (np.sqrt(np.maximum(x2 * a2 * il2, 0)) + y * rr) * il2 - r1
		d1 = np.sqrt(x2 + z2) * il2 - r2
		d2 = np.sqrt(x2 + y2) * il2 - r1
		d = np.where(np.sign(z) * a2 * z2 > k, d1, np.where(np.sign(y) * a2 * y2 < k, d2, d3))
		if squash is not None:
			d = d * min(1.0, fac)
		return d
	r = max(r1, r2)
	if squash is not None:
		r = r * max(1.0, float(squash[1]))
	lo = np.minimum(a, b) - r
	hi = np.maximum(a, b) + r
	return Prim(f, lo, hi, 'round_cone')


def capsule(a, b, r, squash=None):
	return round_cone(a, b, r, r, squash)


def rbox(c, ext, rad, R=None):
	"""rounded box: half extents ext (the rounding is inside them)"""
	c, ext = _v(c), _v(ext)

	def f(p):
		q = np.abs(_local(p, c, R)) - (ext - rad)
		return norm(np.maximum(q, 0)) + np.minimum(q.max(axis=1), 0) - rad
	lo, hi = _rbox(c, R, ext)
	return Prim(f, lo, hi, 'rbox')


def torus(c, R_major, r_minor, R=None):
	"""torus in the local xy plane (axis = local z)"""
	c = _v(c)

	def f(p):
		q = _local(p, c, R)
		qx = np.sqrt(q[:, 0] ** 2 + q[:, 1] ** 2) - R_major
		return np.sqrt(qx * qx + q[:, 2] ** 2) - r_minor
	lo, hi = _rbox(c, R, (R_major + r_minor, R_major + r_minor, r_minor))
	return Prim(f, lo, hi, 'torus')


def halfspace(o, n, lo, hi):
	"""inside where (p-o).n < 0; bbox given by the caller"""
	o, n = _v(o), _v(n)
	n = n / np.linalg.norm(n)
	return Prim(lambda p: (p - o) @ n, lo, hi, 'halfspace')


def polyline(pts, radii, k=0.0, squash=None):
	"""a chain of round cones through pts (smooth-joined with k)"""
	pts = [_v(p) for p in pts]
	cones = [round_cone(pts[i], pts[i + 1], radii[i], radii[i + 1], squash) for i in range(len(pts) - 1)]

	def f(p):
		d = cones[0](p)
		for c in cones[1:]:
			d = smin(d, c(p), k)
		return d
	lo = np.min([c.lo for c in cones], axis=0)
	hi = np.max([c.hi for c in cones], axis=0)
	return Prim(f, lo, hi, 'polyline')


def custom(fn, lo, hi, name='custom'):
	return Prim(fn, lo, hi, name)


# ------------------------------------------------------------------ model

class Model:
	"""ordered CSG ops; ('u', prim, k) union, ('s', prim, k) subtract, ('i', prim, k) intersect,
	('d', fn, (lo, hi)) displacement: F += fn(p, F) inside the box"""

	def __init__(self):
		self.ops = []

	def add(self, prim, k=0.0):
		self.ops.append(('u', prim, k))
		return self

	def sub(self, prim, k=0.0):
		self.ops.append(('s', prim, k))
		return self

	def inter(self, prim, k=0.0):
		self.ops.append(('i', prim, k))
		return self

	def disp(self, fn, lo, hi):
		self.ops.append(('d', fn, (_v(lo), _v(hi))))
		return self

	def offset(self, t, lo=(-9, -9, -9), hi=(9, 9, 9)):
		"""grows the shape by t (a shell t away from the surface)"""
		self.ops.append(('d', lambda p, F: np.full(len(p), -t), (_v(lo), _v(hi))))
		return self

	def copy(self):
		m = Model()
		m.ops = list(self.ops)
		return m

	def extend(self, other):
		self.ops.extend(other.ops)
		return self

	def transformed(self, o, S=1.0):
		"""the same model scaled by S about the origin, then moved to o"""
		o = _v(o)
		out = Model()
		for op in self.ops:
			if op[0] == 'd':
				fn, (lo, hi) = op[1], op[2]
				out.ops.append(('d', (lambda fn: lambda p, F: S * fn((p - o) / S, F / S))(fn), (o + S * lo, o + S * hi)))
			else:
				prim, k = op[1], op[2]
				q = Prim((lambda f: lambda p: S * f((p - o) / S))(prim.fn), o + S * prim.lo, o + S * prim.hi, prim.name)
				out.ops.append((op[0], q, k * S))
		return out

	def as_prim(self, pad=0.05):
		"""the whole model as one primitive (to subtract or union it as a unit)"""
		lo, hi = self.bounds()
		return Prim(lambda p: self.eval(p), lo - pad, hi + pad, 'model')

	def bounds(self):
		los = [op[1].lo for op in self.ops if op[0] == 'u']
		his = [op[1].hi for op in self.ops if op[0] == 'u']
		return np.min(los, axis=0), np.max(his, axis=0)

	def _apply(self, P, F, blo=None, bhi=None):
		"""apply all ops to points P (N,3) with field F; if blo/bhi given, cull by that box"""
		for op in self.ops:
			kind = op[0]
			if kind == 'd':
				fn, (lo, hi) = op[1], op[2]
				if blo is not None and (np.any(bhi < lo) or np.any(blo > hi)):
					continue
				m = np.all((P >= lo) & (P <= hi), axis=1)
				if m.any():
					F[m] = F[m] + fn(P[m], F[m])
				continue
			prim, k = op[1], op[2]
			pad = CLAMP + k
			lo, hi = prim.lo - pad, prim.hi + pad
			if kind == 'i':
				# intersection affects everything outside the prim too
				d = prim(P)
				F[:] = smax(F, d, k)
				continue
			if blo is not None:
				if np.any(bhi < lo) or np.any(blo > hi):
					continue
				if np.all(blo >= lo) and np.all(bhi <= hi):
					m = slice(None)
				else:
					m = np.all((P >= lo) & (P <= hi), axis=1)
					if not m.any():
						continue
			else:
				m = np.all((P >= lo) & (P <= hi), axis=1)
				if not m.any():
					continue
			d = prim(P[m])
			if kind == 'u':
				F[m] = smin(F[m], d, k)
			else:
				F[m] = smax(F[m], -d, k)
		np.clip(F, -CLAMP, CLAMP, out=F)
		return F

	def eval(self, P):
		P = np.asarray(P, dtype=np.float64).reshape(-1, 3)
		F = np.full(len(P), CLAMP)
		out = np.empty(len(P))
		# chunk for memory
		step = 200000
		for i in range(0, len(P), step):
			out[i:i + step] = self._apply(P[i:i + step], F[i:i + step])
		return out

	def grad(self, P, eps=5e-4):
		P = np.asarray(P, dtype=np.float64)
		g = np.empty_like(P)
		for a in range(3):
			e = np.zeros(3)
			e[a] = eps
			g[:, a] = (self.eval(P + e) - self.eval(P - e)) / (2 * eps)
		return g

	def project(self, V, iters=2, eps=5e-4):
		"""moves points onto the zero level set (Newton steps along the gradient)"""
		V = np.array(V, dtype=np.float64)
		for _ in range(iters):
			f = self.eval(V)
			g = self.grad(V, eps)
			gg = np.einsum('ij,ij->i', g, g)
			step = np.where(gg > 1e-8, f / np.maximum(gg, 1e-8), 0.0)
			step = np.clip(step, -0.01, 0.01)
			V -= g * step[:, None]
		return V

	def grid(self, lo, hi, h, symmetric_x=True):
		"""dense float32 grid over [lo, hi] with spacing h; returns (F, origin)"""
		lo, hi = _v(lo), _v(hi)
		if symmetric_x:
			# x samples symmetric about 0 so mirrored models mesh mirrored
			xm = max(abs(lo[0]), abs(hi[0]))
			# nodes at +-(i+0.5)h: the middle column of cells straddles x=0, so the mesher puts
			# vertices exactly on the mirror plane (what symmetric decimation expects)
			n = int(np.ceil(xm / h)) + 2
			lo = lo.copy(); hi = hi.copy()
			lo[0], hi[0] = -(n + 0.5) * h, (n + 0.5) * h
		shape = np.ceil((hi - lo) / h).astype(int) + 1
		origin = lo
		F = np.full(tuple(shape), CLAMP, dtype=np.float32)
		B = BLOCK
		ax = [origin[i] + h * np.arange(shape[i]) for i in range(3)]
		half = 0.5 * B * h * np.sqrt(3)
		# one vectorised pass over the block centres, then only the blocks near the surface
		starts = [np.arange(0, shape[i], B) for i in range(3)]
		I0, J0, K0 = np.meshgrid(*starts, indexing='ij')
		I0, J0, K0 = I0.ravel(), J0.ravel(), K0.ravel()
		I1 = np.minimum(I0 + B + 1, shape[0]); J1 = np.minimum(J0 + B + 1, shape[1]); K1 = np.minimum(K0 + B + 1, shape[2])
		blo = np.stack([ax[0][I0], ax[1][J0], ax[2][K0]], axis=1)
		bhi = np.stack([ax[0][I1 - 1], ax[1][J1 - 1], ax[2][K1 - 1]], axis=1)
		fc = self.eval((blo + bhi) / 2)
		near = np.abs(fc) <= 1.6 * half + 0.004
		for n in np.nonzero(~near)[0]:
			if fc[n] < 0:
				F[I0[n]:I1[n], J0[n]:J1[n], K0[n]:K1[n]] = np.float32(-CLAMP)
		for n in np.nonzero(near)[0]:
			i0, j0, k0, i1, j1, k1 = I0[n], J0[n], K0[n], I1[n], J1[n], K1[n]
			X, Y, Z = np.meshgrid(ax[0][i0:i1], ax[1][j0:j1], ax[2][k0:k1], indexing='ij')
			P = np.stack([X.ravel(), Y.ravel(), Z.ravel()], axis=1)
			f = self._apply(P, np.full(len(P), CLAMP), blo[n], bhi[n])
			F[i0:i1, j0:j1, k0:k1] = f.reshape(X.shape).astype(np.float32)
		return F, origin


# ------------------------------------------------------------------ surface nets

def surface_nets(F, origin, h):
	"""dual contouring lite: one vertex per sign-changing cell, one quad per sign-changing edge.
	Returns (verts (M,3) float64, quads (Q,4) int) with outward (CCW) winding."""
	nx, ny, nz = F.shape
	inside = F < 0
	cny, cnz = ny - 1, nz - 1

	def cell_lin(i, j, k):
		return (i * cny + j) * cnz + k

	cells_all = []
	pts_all = []
	quads_cells = []
	flips = []
	for axis in range(3):
		if axis == 0:
			a, b = inside[:-1, :, :], inside[1:, :, :]
		elif axis == 1:
			a, b = inside[:, :-1, :], inside[:, 1:, :]
		else:
			a, b = inside[:, :, :-1], inside[:, :, 1:]
		ii, jj, kk = np.nonzero(a != b)
		if len(ii) == 0:
			continue
		f0 = F[ii, jj, kk].astype(np.float64)
		o = [ii, jj, kk]
		o2 = list(o)
		o2[axis] = o2[axis] + 1
		f1 = F[o2[0], o2[1], o2[2]].astype(np.float64)
		t = f0 / (f0 - f1)
		p = np.stack([origin[0] + ii * h, origin[1] + jj * h, origin[2] + kk * h], axis=1)
		p[:, axis] += t * h
		# the four cells around the edge
		if axis == 0:
			cs = [(ii, jj - 1, kk - 1), (ii, jj, kk - 1), (ii, jj, kk), (ii, jj - 1, kk)]
		elif axis == 1:
			cs = [(ii - 1, jj, kk - 1), (ii - 1, jj, kk), (ii, jj, kk), (ii, jj, kk - 1)]
		else:
			cs = [(ii - 1, jj - 1, kk), (ii, jj - 1, kk), (ii, jj, kk), (ii - 1, jj, kk)]
		ok = np.ones(len(ii), dtype=bool)
		for (ci, cj, ck) in cs:
			ok &= (ci >= 0) & (cj >= 0) & (ck >= 0) & (ci < nx - 1) & (cj < cny) & (ck < cnz)
		lin = [cell_lin(ci, cj, ck) for (ci, cj, ck) in cs]
		for L in lin:
			cells_all.append(L[ok])
			pts_all.append(p[ok])
		quads_cells.append(np.stack([L[ok] for L in lin], axis=1))
		flips.append(a[ii, jj, kk][ok])  # inside at the lower end -> outward normal along +axis
	cells = np.concatenate(cells_all)
	pts = np.concatenate(pts_all)
	uniq, inv = np.unique(cells, return_inverse=True)
	cnt = np.bincount(inv)
	V = np.stack([np.bincount(inv, weights=pts[:, d]) for d in range(3)], axis=1) / cnt[:, None]
	Q = np.concatenate(quads_cells)
	fl = np.concatenate(flips)
	Q = np.searchsorted(uniq, Q)
	# CCW about +axis when the inside is at the lower end; otherwise reverse
	Q[~fl] = Q[~fl][:, ::-1]
	return V, Q


def mesh_model(model, h, lo=None, hi=None, project=1, pad=0.02):
	"""grid + surface nets + Newton projection; returns verts, quads"""
	blo, bhi = model.bounds()
	lo = blo - pad if lo is None else _v(lo)
	hi = bhi + pad if hi is None else _v(hi)
	F, origin = model.grid(lo, hi, h)
	V, Q = surface_nets(F, origin, h)
	if project:
		V = model.project(V, iters=project, eps=h * 0.25)
	V[np.abs(V[:, 0]) < 1e-5, 0] = 0.0
	return V, Q


# ------------------------------------------------------------------ hashing noise (deterministic)

def hash3(ix, iy, iz, seed=0):
	n = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791) ^ (seed * 2654435761)
	n = (n ^ (n >> 13)) * 1274126177
	n = n ^ (n >> 16)
	return (n & 0xffff) / 65535.0


def value_noise(P, scale, seed=0):
	"""smooth value noise in [-1, 1]"""
	Q = P / scale
	i = np.floor(Q).astype(np.int64)
	f = Q - i
	u = f * f * (3 - 2 * f)
	out = np.zeros(len(P))
	for dx in (0, 1):
		for dy in (0, 1):
			for dz in (0, 1):
				w = (u[:, 0] if dx else 1 - u[:, 0]) * (u[:, 1] if dy else 1 - u[:, 1]) * (u[:, 2] if dz else 1 - u[:, 2])
				out += w * hash3(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
	return out * 2 - 1
