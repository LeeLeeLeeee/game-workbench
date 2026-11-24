"""Bench the part cut and the joint draft against confirmed characters (read only).

  python3 tools/make/bench_parts.py [<char_dir> ...] [--json]

Without folders: every character under examples/*/art/make with a cut (06-parts/rig.json). Per character:
- hand-moved: cells the cut without 06-parts/edits.json gives to another part than the cut with them (the confirmed
  parts). The confirmed parts hold the user's judgement (a shoulder stone on the arm or the torso), so 0 is not the
  goal: a change to the cut must not raise it on any character (tests/test_bench_parts.py).
- propose: distance in cells from split.py --propose's joints to the joints the agent put in 05-joints/fit.json
  (median, and the joints more than 10% of the height away).
- joint alerts: split.joint_checks() on the confirmed joints (few expected) and on the --propose draft.
Nothing is written.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

import material
import split
from pixel import darkest, load_rgba

REPO = Path(__file__).resolve().parents[2]


def characters():
    return sorted(p.parents[1] for p in REPO.glob("examples/*/art/make/*/06-parts/rig.json"))


def inputs(d):
    """(skeleton.json, 04-touch/base.png, outline colour, materials) of a character folder."""
    spec = split.read(d / "spec.json", {})
    colors = spec["criteria"]["palette"]["colors"]
    line = darkest(colors) if spec["criteria"]["outline"] == "darkest" else None
    return split.read(d / "skeleton.json", {}), load_rgba(d / "04-touch" / "base.png"), line, material.load(d, spec)


def bench(d):
    d = Path(d)
    sent, base, line, mats = inputs(d)
    skeleton = split.fitted(d, sent)
    slots = [s for s in skeleton["slots"] if s["part"]]
    names = [s["part"] for s in slots]
    edits = split.read(d / "06-parts" / "edits.json", [])
    auto = split.assign(base, skeleton, slots, line, mats, [])
    confirmed = split.assign(base, skeleton, slots, line, mats, edits)
    on = confirmed >= 0
    moved = (auto != confirmed) & on
    into = {n: int(((confirmed == i) & moved).sum()) for i, n in enumerate(names) if ((confirmed == i) & moved).any()}
    fit = split.read(d / "05-joints" / "fit.json", {})
    prop = split.propose(base, sent, line, mats)
    dist = {f"{kind[0]}:{k}": float(np.hypot(p[0] - prop[kind][k][0], p[1] - prop[kind][k][1]))
            for kind in ("pivots", "ends", "tips") for k, p in fit.get(kind, {}).items() if k in prop.get(kind, {})}
    far = {k: round(v, 1) for k, v in sorted(dist.items(), key=lambda kv: -kv[1]) if v > 0.1 * sent["height"]}

    def alerts(sk):
        return {c["id"]: c["detail"] for c in split.joint_checks(base, sk, sent, line, mats) if c["severity"] != "pass"}
    return {"char": d.name, "parts": len(names), "opaque": int(on.sum()), "handMoved": int(moved.sum()),
            "movedInto": into, "edits": len(edits),
            "propose": {"joints": len(dist), "median": round(float(np.median(list(dist.values()))), 1) if dist else 0.0,
                        "far": far},
            "jointAlerts": {"confirmed": alerts(skeleton), "propose": alerts(split.fitted(d, sent, fit=prop))}}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("char_dirs", nargs="*", type=Path)
    ap.add_argument("--json", action="store_true", help="print one JSON list")
    a = ap.parse_args(argv)
    rows = [bench(d) for d in (a.char_dirs or characters())]
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
        return 0
    for r in rows:
        p = r["propose"]
        print(f"{r['char']}: parts {r['parts']}, hand-moved {r['handMoved']} cells "
              f"({r['handMoved'] / max(1, r['opaque']):.1%}) {r['movedInto']}; "
              f"propose median {p['median']} cells over {p['joints']} joints, far {len(p['far'])} {list(p['far'].items())[:6]}")
        for which, found in r["jointAlerts"].items():
            print(f"   joint alerts on the {which} joints: " + ("none" if not found else "; ".join(found.values())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
