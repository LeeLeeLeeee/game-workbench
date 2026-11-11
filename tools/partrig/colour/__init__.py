"""partrig colour finishing [B] (spec 7): check, off-ramp remap, palette reorder.

    from partrig import colour
    rep = colour.check("mini/build/mini.rig.json", frames_dir="mini/build/frames")   # A1-A8, B1-B8
    fix = colour.remap_plan(rep)            # auto moves onto ramp steps, and what to ask
    colour.remap("mini/cand/c0001/mini.aseprite", fix["auto"])
    colour.reorder("mini/cand/c0001/mini.aseprite", "mini/mini.colors.json")   # pixels unchanged
    colour.same_pixels.same_pixels(a, b)    # two .aseprite files or two PNG folders

NOTICE: Aseprite batch running follows MalloyTheDev/aseprite-mcp (MIT), see aseprite_run.py.
"""
from . import same_pixels
from .aseprite_run import AsepriteError
from .color_check import run as check
from .palette_reorder import ColourError, reorder, target_palette
from .ramp_remap import apply as remap
from .ramp_remap import plan as remap_plan

__all__ = ["check", "remap_plan", "remap", "reorder", "target_palette", "same_pixels", "ColourError",
           "AsepriteError"]
