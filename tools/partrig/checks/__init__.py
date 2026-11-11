"""partrig checks [B]: rig_render (recompose frames from rig.json) and rig_check (R0-R9, spec 6).

    from partrig import checks          # or `import checks` with tools/partrig on sys.path
    report = checks.run("mini/build/mini.rig.json", "mini/build/frames", phase="edit")
"""
from .rig_check import run
from .rig_render import RigView, owner_map, pick, render, render_index

__all__ = ["run", "RigView", "render", "render_index", "owner_map", "pick"]
