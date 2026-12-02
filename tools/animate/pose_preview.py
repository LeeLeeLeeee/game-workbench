"""Live animation pose preview. One JSON request and response per line, no files written."""
import base64
import io
import json
import math
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "make"))
import rig2d

WEAPON = re.compile(r"(^|[_.-])(weapon|sword|blade|dagger|axe|spear|staff|bow|club|hammer|mace|gun|rifle|shield)([_.-]|$)")


def png(pixels):
    out = io.BytesIO()
    Image.fromarray(pixels).save(out, format="PNG", compress_level=1)
    return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode("ascii")


def finite(value, bound):
    return type(value) in (int, float) and math.isfinite(value) and abs(value) <= bound


class Preview:
    def __init__(self):
        self.sha = None

    def load(self, sha, rig, raw):
        if sha != self.sha:
            width, height = rig["canvas"]
            if not (0 < width <= 1024 and 0 < height <= 1024):
                raise ValueError("부위 캔버스는 최대 1024×1024입니다.")
            parts = rig2d.decode_parts(rig, raw)
            bones = {b["name"]: b for b in rig["bones"]}
            weapons = []
            for s in rig["slots"]:
                name = s["part"]
                if s.get("fx") or not name or not any(WEAPON.search(k.lower()) for k in (s["name"], s["bone"], name)):
                    continue
                part = parts[name]
                h, w = part["img"].shape[:2]
                weapons.append({"slot": s["name"], "bone": s["bone"], "part": name, "at": part["at"],
                                "size": [w, h], "image": png(part["img"])})
            self.rig, self.parts, self.bones, self.weapons = rig, parts, bones, weapons
            self.cache, self.sha = {}, sha
        return {"canvas": self.rig["canvas"], "groundY": self.rig.get("ground_y"), "bones": list(self.bones.values()),
                "reachTolerance": rig2d.REACH_TOLERANCE, "chains": self.rig.get("ik", {}), "slots": [s["name"] for s in self.rig["slots"]], "weapons": self.weapons}

    def render(self, pose, tips):
        if self.sha is None:
            raise ValueError("부위 리그를 먼저 열어 주세요.")
        chains = self.rig.get("ik", {})
        slots = {s["name"] for s in self.rig["slots"]}
        bound = max(self.rig["canvas"]) * 4
        keys = {"ik": chains, "rot": self.bones, "world": self.bones, "move": self.bones,
                "order": slots, "attach": slots}
        for channel, names in keys.items():
            values = pose.get(channel, {})
            if not isinstance(values, dict):
                raise ValueError(f"자세의 {channel} 값을 확인해 주세요.")
            for name, val in values.items():
                if channel in ("ik", "move"):
                    valid = isinstance(val, list) and len(val) == 2 and all(finite(x, bound) for x in val)
                elif channel == "attach":
                    valid = val is None or isinstance(val, str) and val in self.parts
                else:
                    valid = finite(val, 3600)
                if name not in names or not valid:
                    raise ValueError(f"자세의 {channel}.{name} 값을 확인해 주세요.")
        channels = rig2d.pose_channels(pose)
        world = rig2d.solve(self.rig, channels)
        bottom_rows = []
        body, fx, clipped = rig2d.compose(self.rig, self.parts, channels, world=world, cache=self.cache, bottom_rows=bottom_rows)
        ground = self.rig.get("ground_y")
        bottom = max((row for row, _ in bottom_rows), default=None)
        ground_offset = None
        if ground is not None and bottom is not None:
            ground_offset = ground - bottom
            if ground_offset:
                # Center the lowest body part on the line when the integer shift would hit a rounding boundary.
                center = min(ground - row + rounding for row, rounding in bottom_rows)
                if abs(ground_offset - center) >= 0.5 - 1e-9:
                    ground_offset = center
        ends = {}
        for chain, at in rig2d.ik_ends(self.rig, world).items():
            goal = channels["ik"].get(chain)
            ends[chain] = {"at": at.tolist(), "target": None if goal is None else goal.tolist(),
                           "gap": 0 if goal is None else float(np.linalg.norm(at - goal))}
        weapon_tips = {}
        for w in self.weapons:
            tip = tips.get(w["slot"])
            if tip is None or channels["attach"].get(w["slot"], w["part"]) != w["part"]:
                continue
            if not isinstance(tip, list) or len(tip) != 2 or not all(finite(x, bound) for x in tip):
                raise ValueError("무기 끝점 좌표를 확인해 주세요.")
            angle, at = world[w["bone"]]
            offset = np.array(w["at"]) + tip - self.bones[w["bone"]]["pivot"]
            weapon_tips[w["slot"]] = (np.round(at) + rig2d.rot(offset, angle)).tolist()
        return {"image": png(rig2d.flat(body, fx)), "joints": {name: {"angle": angle, "at": at.tolist()}
                for name, (angle, at) in world.items()}, "ends": ends, "tips": weapon_tips,
                "clipped": clipped, "bottom": bottom, "groundOffset": ground_offset}


def serve(lines, output):
    preview = Preview()
    for line in lines:
        message = {}
        try:
            message = json.loads(line)
            if message["op"] == "load":
                result = preview.load(message["sha"], message["rig"], message["parts"])
            elif message["op"] == "render":
                result = preview.render(message["pose"], message["tips"])
            else:
                raise ValueError("알 수 없는 자세 미리보기 요청입니다.")
            response = json.dumps({"id": message["id"], "value": result}, allow_nan=False)
        except (KeyError, TypeError, ValueError, ArithmeticError, IndexError, AttributeError) as error:
            response = json.dumps({"id": message.get("id") if isinstance(message, dict) else None, "error": str(error)})
        print(response, file=output, flush=True)


if __name__ == "__main__":
    serve(sys.stdin, sys.stdout)
