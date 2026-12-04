"""partrig colour finishing [B] (spec 7): colour check.

    import colour                           # with tools/partrig on sys.path
    rep = colour.check("mini/build/mini.rig.json", frames_dir="mini/build/frames")   # A1-A8, B1-B8

NOTICE: Aseprite batch running (test fixtures) follows MalloyTheDev/aseprite-mcp (MIT), see aseprite_run.py.
"""
from .color_check import run as check

__all__ = ["check"]
