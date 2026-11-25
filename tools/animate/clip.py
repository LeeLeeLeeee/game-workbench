"""Registered-asset animation: import reference frames, edit in Aseprite, export for app review."""
import subprocess
from datetime import datetime, timezone

from clip_pkg.cli import main
from clip_pkg.frame_import import cells, extract, figure_box, fit, import_frames, normalize
from clip_pkg.gait import gait, stride_shift
from clip_pkg.hold import hold
from clip_pkg.request import aseprite_io, branch, digest, elapsed, LIMIT_MINUTES, metrics, write_json
from clip_pkg.review import frame_quality, look, look_ask, look_sheets, motion_warnings, reference_nudged, review
from clip_pkg.rig_ops import rig_build, rig_outline, rig_plan, RIG_ROOT, rig_where


if __name__ == "__main__":
    main(__doc__)
