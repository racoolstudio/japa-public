#!/usr/bin/env python3
"""Drive the live Blender window through the Blender MCP add-on's local socket (localhost:9876).
Same commands the MCP tools send, usable from any shell or session.
  python3 tools/blender/live.py scene
  python3 tools/blender/live.py run path/to/script.py      # runs it inside the open Blender
  python3 tools/blender/live.py exec "import bpy; print(len(bpy.data.objects))"
  python3 tools/blender/live.py shot out.png [max_size]    # viewport screenshot
"""
import json, socket, sys, os

HOST, PORT = 'localhost', int(os.environ.get('BLENDER_MCP_PORT', '9876'))

def send(cmd, params=None, timeout=600):
	s = socket.create_connection((HOST, PORT), timeout=10)
	s.settimeout(timeout)
	s.sendall(json.dumps({'type': cmd, 'params': params or {}}).encode())
	buf = b''
	while True:
		chunk = s.recv(1 << 20)
		if not chunk:
			break
		buf += chunk
		try:
			out = json.loads(buf.decode())
			break
		except ValueError:
			continue
	s.close()
	return json.loads(buf.decode())

def main():
	if len(sys.argv) < 2:
		print(__doc__); sys.exit(2)
	op = sys.argv[1]
	if op == 'scene':
		r = send('get_scene_info')
	elif op == 'run':
		r = send('execute_code', {'code': open(sys.argv[2]).read()})
	elif op == 'exec':
		r = send('execute_code', {'code': sys.argv[2]})
	elif op == 'shot':
		path = os.path.abspath(sys.argv[2])
		r = send('get_viewport_screenshot', {'filepath': path, 'max_size': int(sys.argv[3]) if len(sys.argv) > 3 else 1200})
	else:
		print(__doc__); sys.exit(2)
	print(json.dumps(r, indent=1)[:20000])
	sys.exit(0 if r.get('status') == 'success' else 1)

if __name__ == '__main__':
	main()
