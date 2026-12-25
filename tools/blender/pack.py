"""
A small GLB quantiser (what gltfpack does, minus everything we do not need), so the character kit
stays small without Draco:

  POSITION        -> SHORT normalized, one dequantisation box for the whole file, folded into the
                     skins' inverse bind matrices (skinned) or the node matrix (rigid)
  NORMAL          -> BYTE normalized (padded to 4 bytes); SHORT for skin and the head kit
  TEXCOORD_0      -> SHORT normalized (uv / UV_RANGE; the loader multiplies back, see extras.uvRange)
  COLOR_0         -> UNSIGNED_BYTE normalized VEC4
  WEIGHTS_0       -> UNSIGNED_BYTE normalized, summing to 255
  morph POSITION  -> SHORT normalized deltas in the same box scale (sparse stays sparse)
  rotations       -> SHORT normalized (core glTF), constant rest-pose channels dropped

Usage: python pack.py in.glb out.glb   (or import and call pack(in, out))
Needs numpy (Blender's Python has it).
"""
import json
import struct
import sys
import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
CODE = {np.dtype(v): k for k, v in CT.items()}


def read_glb(path):
	b = open(path, 'rb').read()
	magic, ver, length = struct.unpack_from('<III', b, 0)
	assert magic == 0x46546C67
	off = 12
	js, bin_ = None, b''
	while off < length:
		clen, ctype = struct.unpack_from('<II', b, off)
		chunk = b[off + 8: off + 8 + clen]
		if ctype == 0x4E4F534A:
			js = json.loads(chunk.decode())
		elif ctype == 0x004E4942:
			bin_ = chunk
		off += 8 + clen
	return js, bin_


def write_glb(path, js, bin_):
	jb = json.dumps(js, separators=(',', ':')).encode()
	jb += b' ' * ((4 - len(jb) % 4) % 4)
	bin_ += b'\0' * ((4 - len(bin_) % 4) % 4)
	total = 12 + 8 + len(jb) + 8 + len(bin_)
	with open(path, 'wb') as f:
		f.write(struct.pack('<III', 0x46546C67, 2, total))
		f.write(struct.pack('<II', len(jb), 0x4E4F534A))
		f.write(jb)
		f.write(struct.pack('<II', len(bin_), 0x004E4942))
		f.write(bin_)


class Reader:
	def __init__(self, js, bin_):
		self.js, self.bin = js, bin_

	def view_bytes(self, vi):
		bv = self.js['bufferViews'][vi]
		o = bv.get('byteOffset', 0)
		return self.bin[o: o + bv['byteLength']], bv.get('byteStride')

	def _dense(self, bvi, off, ctype, ncomp, count, normalized):
		dt = np.dtype(CT[ctype])
		raw, stride = self.view_bytes(bvi)
		esize = dt.itemsize * ncomp
		stride = stride or esize
		buf = np.frombuffer(raw, dtype=np.uint8)
		rows = np.lib.stride_tricks.as_strided(buf[off:], shape=(count, esize), strides=(stride, 1)) if count else np.zeros((0, esize), np.uint8)
		a = np.ascontiguousarray(rows).view(dt).reshape(count, ncomp).astype(np.float64)
		if normalized:
			if dt == np.int8:
				a = np.maximum(a / 127.0, -1)
			elif dt == np.uint8:
				a = a / 255.0
			elif dt == np.int16:
				a = np.maximum(a / 32767.0, -1)
			elif dt == np.uint16:
				a = a / 65535.0
		return a

	def accessor(self, ai):
		a = self.js['accessors'][ai]
		n = NC[a['type']]
		if 'bufferView' in a:
			out = self._dense(a['bufferView'], a.get('byteOffset', 0), a['componentType'], n, a['count'], a.get('normalized', False))
		else:
			out = np.zeros((a['count'], n))
		if 'sparse' in a:
			sp = a['sparse']
			idx = self._dense(sp['indices']['bufferView'], sp['indices'].get('byteOffset', 0), sp['indices']['componentType'], 1, sp['count'], False)[:, 0].astype(np.int64)
			val = self._dense(sp['values']['bufferView'], sp['values'].get('byteOffset', 0), a['componentType'], n, sp['count'], a.get('normalized', False))
			out[idx] = val
		return out


class Writer:
	def __init__(self):
		self.chunks = []
		self.views = []
		self.size = 0

	def view(self, data, stride=None, target=None):
		data = bytes(data)
		pad = (4 - self.size % 4) % 4
		if pad:
			self.chunks.append(b'\0' * pad)
			self.size += pad
		bv = {'buffer': 0, 'byteOffset': self.size, 'byteLength': len(data)}
		if stride:
			bv['byteStride'] = stride
		if target:
			bv['target'] = target
		self.chunks.append(data)
		self.size += len(data)
		self.views.append(bv)
		return len(self.views) - 1

	def blob(self):
		return b''.join(self.chunks)


def qnorm(a, dt):
	if dt == np.int16:
		return np.clip(np.round(a * 32767), -32767, 32767).astype(np.int16)
	if dt == np.int8:
		return np.clip(np.round(a * 127), -127, 127).astype(np.int8)
	if dt == np.uint8:
		return np.clip(np.round(a * 255), 0, 255).astype(np.uint8)
	if dt == np.uint16:
		return np.clip(np.round(a * 65535), 0, 65535).astype(np.uint16)
	raise ValueError(dt)


def padded(arr, ncomp_store):
	"""(n, k) -> (n, ncomp_store) with zero padding, row-major bytes"""
	n, k = arr.shape
	if k == ncomp_store:
		return arr
	out = np.zeros((n, ncomp_store), dtype=arr.dtype)
	out[:, :k] = arr
	return out


def trs_matrix(node):
	if 'matrix' in node:
		return np.array(node['matrix'], dtype=np.float64).reshape(4, 4).T
	t = np.array(node.get('translation', [0, 0, 0]), dtype=np.float64)
	r = np.array(node.get('rotation', [0, 0, 0, 1]), dtype=np.float64)
	s = np.array(node.get('scale', [1, 1, 1]), dtype=np.float64)
	x, y, z, w = r
	R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
		[2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
		[2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
	M = np.eye(4)
	M[:3, :3] = R * s[None, :]
	M[:3, 3] = t
	return M


LAST_BOX = [None]


def pack(src, dst, uv_range=None, verbose=True, fine_normals=False):
	js, bin_ = read_glb(src)
	R = Reader(js, bin_)
	W = Writer()
	acc_out = []
	acc_map = {}

	def new_acc(arr, dt, typ, normalized=False, target=None, minmax=False, stride_comp=None):
		arr = np.ascontiguousarray(arr)
		n = len(arr)
		ncomp = NC[typ]
		store = arr.reshape(n, -1)
		if stride_comp:
			store = padded(store, stride_comp)
		stride = store.shape[1] * np.dtype(dt).itemsize if stride_comp else None
		vi = W.view(store.astype(dt).tobytes(), stride=stride, target=target)
		a = {'bufferView': vi, 'componentType': CODE[np.dtype(dt)], 'count': n, 'type': typ}
		if normalized:
			a['normalized'] = True
		if minmax:
			flat = arr.reshape(n, ncomp)
			a['min'] = [float(v) if dt == np.float32 else int(v) for v in flat.min(axis=0)]
			a['max'] = [float(v) if dt == np.float32 else int(v) for v in flat.max(axis=0)]
		acc_out.append(a)
		return len(acc_out) - 1

	def copy_acc(ai, target=None):
		if ai in acc_map:
			return acc_map[ai]
		a = js['accessors'][ai]
		data = R.accessor(ai)
		dt = CT[a['componentType']]
		if a.get('normalized'):
			data = qnorm(data, dt).astype(np.float64)
		k = new_acc(data.astype(dt), dt, a['type'], a.get('normalized', False), target, minmax='min' in a)
		if 'min' in a:
			acc_out[k]['min'], acc_out[k]['max'] = a['min'], a['max']
		acc_map[ai] = k
		return k

	# ---- the dequantisation box over every position in the file
	los, his, uvmax = [], [], 0.0
	for m in js.get('meshes', []):
		for p in m['primitives']:
			P = R.accessor(p['attributes']['POSITION'])
			los.append(P.min(axis=0))
			his.append(P.max(axis=0))
			if 'TEXCOORD_0' in p['attributes']:
				uvmax = max(uvmax, float(np.abs(R.accessor(p['attributes']['TEXCOORD_0'])).max()))
			for t in p.get('targets', []):
				if 'POSITION' in t:
					d = R.accessor(t['POSITION'])
					los.append(P.min(axis=0) + np.minimum(d.min(axis=0), 0))
					his.append(P.max(axis=0) + np.maximum(d.max(axis=0), 0))
	lo, hi = np.min(los, axis=0), np.max(his, axis=0)
	c = (lo + hi) / 2
	s = np.max(hi - lo) / 2 * 1.0001
	D = np.eye(4)
	D[:3, :3] *= s
	D[:3, 3] = c
	uv_range = uv_range or (float(np.ceil(uvmax)) if uvmax > 0 else 1.0)

	# ---- meshes
	# (KIT_REV 12: skin too, the body and the lids, for the face map: style.py)
	FABRIC = {'top', 'robe', 'bottom', 'cloth_top', 'hijab', 'skin'}
	for m in js.get('meshes', []):
		for p in m['primitives']:
			at = p['attributes']
			na = {}
			mname = js['materials'][p['material']]['name'] if 'material' in p else ''
			for k, ai in at.items():
				data = R.accessor(ai)
				# only fabric-printable materials need UVs; all-white vertex colours are no colours
				if k.startswith('TEXCOORD') and mname.split('.')[0].split('~')[0] not in FABRIC:
					continue
				if k.startswith('COLOR') and float(data[:, :3].min()) > 0.985:
					continue
				if k == 'POSITION':
					q = qnorm((data - c) / s, np.int16)
					na[k] = new_acc(q, np.int16, 'VEC3', True, 34962, minmax=True, stride_comp=4)
				elif k == 'NORMAL':
					nrm = data / np.maximum(np.linalg.norm(data, axis=1)[:, None], 1e-9)
					# skin and the head kit (faces, hair, hats) at 16 bits: 8-bit normals drew light
					# streaks across cheeks and foreheads; clothes and shoes stay at 8
					if fine_normals or mname.split('.')[0] in ('skin', 'lip'):
						na[k] = new_acc(qnorm(nrm, np.int16), np.int16, 'VEC3', True, 34962, stride_comp=4)
					else:
						na[k] = new_acc(qnorm(nrm, np.int8), np.int8, 'VEC3', True, 34962, stride_comp=4)
				elif k.startswith('TEXCOORD'):
					na[k] = new_acc(qnorm(data / uv_range, np.int16), np.int16, 'VEC2', True, 34962)
				elif k.startswith('COLOR'):
					cc = data if data.shape[1] == 4 else np.concatenate([data, np.ones((len(data), 1))], axis=1)
					na[k] = new_acc(qnorm(np.clip(cc, 0, 1), np.uint8), np.uint8, 'VEC4', True, 34962)
				elif k.startswith('WEIGHTS'):
					w = np.clip(data, 0, None)
					w = w / np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
					q = np.floor(w * 255).astype(np.int64)
					rem = 255 - q.sum(axis=1)
					order = np.argsort(-(w * 255 - q), axis=1)
					for i in range(4):
						q[np.arange(len(q)), order[:, i]] += (rem > i)
					na[k] = new_acc(q.astype(np.uint8), np.uint8, 'VEC4', True, 34962)
				elif k.startswith('JOINTS'):
					dt = np.uint8 if data.max() < 256 else np.uint16
					na[k] = new_acc(data.astype(dt), dt, 'VEC4', False, 34962)
				else:
					na[k] = copy_acc(ai, 34962)
			p['attributes'] = na
			if 'indices' in p:
				idx = R.accessor(p['indices'])[:, 0].astype(np.int64)
				dt = np.uint16 if idx.max() < 65536 else np.uint32
				p['indices'] = new_acc(idx.astype(dt), dt, 'SCALAR', False, 34963)
			nt = []
			for t in p.get('targets', []):
				t2 = {}
				for k, ai in t.items():
					if k != 'POSITION':
						continue
					a = js['accessors'][ai]
					d = R.accessor(ai)
					q = qnorm(d / s, np.int16)
					if 'sparse' in a:
						nz = np.nonzero(np.any(q != 0, axis=1))[0]
						if len(nz) == 0:
							nz = np.array([0])
						iv = W.view(nz.astype(np.uint32 if nz.max() >= 65536 else np.uint16).tobytes())
						vv = W.view(q[nz].tobytes())
						acc_out.append({'componentType': 5122, 'normalized': True, 'count': len(d), 'type': 'VEC3',
							'min': [int(v) for v in q.min(axis=0)], 'max': [int(v) for v in q.max(axis=0)],
							'sparse': {'count': int(len(nz)), 'indices': {'bufferView': iv, 'componentType': 5125 if nz.max() >= 65536 else 5123}, 'values': {'bufferView': vv}}})
						t2[k] = len(acc_out) - 1
					else:
						t2[k] = new_acc(q, np.int16, 'VEC3', True, 34962, minmax=True, stride_comp=4)
				nt.append(t2)
			if nt:
				p['targets'] = nt

	# ---- skins: fold the box into the inverse bind matrices
	for sk in js.get('skins', []):
		if 'inverseBindMatrices' in sk:
			ibm = R.accessor(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
			ibm = ibm @ D
			sk['inverseBindMatrices'] = new_acc(ibm.transpose(0, 2, 1).reshape(-1, 16).astype(np.float32), np.float32, 'MAT4')
	skinned_nodes = set()
	for i, n in enumerate(js.get('nodes', [])):
		if 'mesh' in n and 'skin' in n:
			skinned_nodes.add(i)
	for i, n in enumerate(js.get('nodes', [])):
		if 'mesh' in n and i not in skinned_nodes:
			M = trs_matrix(n) @ D
			for k in ('translation', 'rotation', 'scale'):
				n.pop(k, None)
			n['matrix'] = [float(v) for v in M.T.reshape(-1)]

	# ---- animations
	dropped = 0
	for an in js.get('animations', []):
		keep_ch, samplers, smap = [], [], {}
		for ch in an['channels']:
			sm = an['samplers'][ch['sampler']]
			path = ch['target']['path']
			node = js['nodes'][ch['target']['node']]
			out = R.accessor(sm['output'])
			rest = {'translation': node.get('translation', [0, 0, 0]), 'rotation': node.get('rotation', [0, 0, 0, 1]), 'scale': node.get('scale', [1, 1, 1])}.get(path)
			if rest is not None and len(out) and np.allclose(out, np.array(rest)[None, :], atol=2e-4):
				dropped += 1
				continue
			if path == 'scale' and np.allclose(out, 1, atol=1e-4):
				dropped += 1
				continue
			inp = copy_acc(sm['input'])
			if path == 'rotation':
				o = new_acc(qnorm(out, np.int16), np.int16, 'VEC4', True)
			else:
				o = new_acc(out.astype(np.float32), np.float32, js['accessors'][sm['output']]['type'])
			samplers.append({'input': inp, 'output': o, 'interpolation': sm.get('interpolation', 'LINEAR')})
			ch2 = dict(ch)
			ch2['sampler'] = len(samplers) - 1
			keep_ch.append(ch2)
		an['channels'] = keep_ch
		an['samplers'] = samplers

	js['accessors'] = acc_out
	js['bufferViews'] = W.views
	blob = W.blob()
	js['buffers'] = [{'byteLength': len(blob) + ((4 - len(blob) % 4) % 4)}]
	for k in ('extensionsUsed', 'extensionsRequired'):
		ext = set(js.get(k, []))
		ext.add('KHR_mesh_quantization')
		js[k] = sorted(ext)
	# (the dequantisation box too: a mesh's local positions are c + s * position; style.py's head-local maps need it)
	box = {'c': [round(float(v), 6) for v in c], 's': round(float(s), 6)}
	LAST_BOX[0] = box
	js.setdefault('asset', {})['extras'] = {'uvRange': uv_range, 'box': box}
	js['asset']['generator'] = 'japa tools/blender (pack.py over Khronos Blender glTF I/O)'
	write_glb(dst, js, blob)
	if verbose:
		import os
		print(f'pack: {src} {os.path.getsize(src)} -> {dst} {os.path.getsize(dst)} bytes, uvRange {uv_range}, dropped {dropped} constant channels', flush=True)
	return uv_range


if __name__ == '__main__':
	pack(sys.argv[1], sys.argv[2])
