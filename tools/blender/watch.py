"""
Build the character kit in a Blender window you can watch: each stage runs from a timer, so the
viewport redraws between stages (hair appears, then the bodies, then the clothes, then the lineup).

  /Applications/Blender.app/Contents/MacOS/Blender --factory-startup -P tools/blender/watch.py [-- --no-export]

In an already-open Blender (e.g. through the Blender MCP add-on) exec this file instead; it builds
into the Japa_Characters scene and leaves other scenes alone.
"""
import os
import sys
import bpy

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.path.join(os.getcwd(), 'tools', 'blender')
if HERE not in sys.path:
	sys.path.insert(0, HERE)
BUILD = os.path.join(HERE, 'build.py')
STAGES = ['scene', 'face', 'hair', 'hats', 'body_m', 'tops_m', 'rest_m', 'body_f', 'tops_f', 'rest_f', 'export', 'lineup']
user = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
queue = [s for s in STAGES if not ('--no-export' in user and s == 'export')]


def frame_all():
	for win in bpy.context.window_manager.windows:
		for area in win.screen.areas:
			if area.type == 'VIEW_3D':
				for space in area.spaces:
					if space.type == 'VIEW_3D':
						space.shading.type = 'MATERIAL'
						space.overlay.show_bones = False
				with bpy.context.temp_override(window=win, area=area, region=next(r for r in area.regions if r.type == 'WINDOW')):
					try:
						bpy.ops.view3d.view_all()
					except Exception:
						pass


def step():
	if not queue:
		return None
	stage = queue.pop(0)
	sys.argv = ['blender', '--', '--stage', stage] + [a for a in user if a != '--no-export']
	g = {'__file__': BUILD, '__name__': 'japa_build'}
	exec(compile(open(BUILD).read(), BUILD, 'exec'), g)
	frame_all()
	return 0.2 if queue else None


bpy.app.timers.register(step, first_interval=1.0)
