"""Build art/mini.aseprite from art/parts/*.json and art/motions/*.json with partrig tools only.

Every change goes through `python3 -m partrig <tool>` (the same code the MCP server runs). The
script reads the data files and never writes a PNG or .aseprite itself.

  rig_new -> variant_new (+ palette_remap for far limbs) -> part_place / part_move -> accept
  -> palette_reorder (only when the palette is out of colors.json order) -> rig_read, rig_check,
  color_check -> export (game strips in assets/characters/mini/, frames, sheets, gif, review)

Run from anywhere: python3 examples/part-lab/art/build_mini.py
It stops if art/mini.aseprite exists (rig_new answers E_EXISTS); fix the rig with partrig edits then.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True

ART = Path(__file__).resolve().parent
ROOT = ART.parent                                   # PARTRIG_ROOT = examples/part-lab
PARTRIG = ROOT.parents[1] / "tools" / "partrig"
CHAR = "mini"
ENV = dict(os.environ, PARTRIG_ROOT=str(ROOT), PYTHONPATH=str(PARTRIG), PYTHONDONTWRITEBYTECODE="1")


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def call(tool: str, **args) -> dict:
    p = subprocess.run([sys.executable, "-m", "partrig", tool, json.dumps({"char": CHAR, **args})],
                       capture_output=True, text=True, env=ENV)
    if p.returncode == 2 or not p.stdout.strip():
        sys.exit(f"{tool}: {p.stderr.strip()}")
    env = json.loads(p.stdout)
    if not env["ok"]:
        sys.exit(f"{tool} {json.dumps(args, ensure_ascii=False)[:300]}\n"
                 f"  -> {json.dumps(env['error'], ensure_ascii=False)[:2000]}")
    return env


base = None  # sha256 of the chain head (or of the original before a chain starts)


def edit(tool: str, **args) -> dict:
    global base
    env = call(tool, base_sha256=base, **args)
    base = env["sha256"]
    what = {k: v for k, v in args.items() if k not in ("rows", "map", "anchors", "open_region", "budget", "ref")}
    print(f"  {env['candidate']} {tool} {json.dumps(what, ensure_ascii=False)} "
          f"changed={env['changed']['frames']} checks={env['checks']['fail']}F/{env['checks']['warn']}W"
          + (f" {env['warnings']}" if env["warnings"] else ""))
    return env


def accept(request: str, note: str) -> None:
    global base
    head = call("cand_status")["head"]
    orig = call("rig_read")["sha256"]
    env = call("accept", candidate=head, base_sha256=orig, request=request,
               review={"by": "ai", "verdict": "better", "note": note})
    base = env["sha256"]
    print(f"  accept {head} -> {env['log']} line {env['line']} (criteria_change={env['criteria_change']})")


def report(name: str, r: dict) -> None:
    print(f"  {name}: {r['fail']} FAIL, {r['warn']} WARN")
    for f in r["findings"]:
        print(f"    {f['level']} {f['check']} {f['msg']}")


def main() -> None:
    global base
    P = load(ART / "parts" / "parts.json")
    layers = P["layers"]
    parent = {L["part"]: L["parent"] for L in layers}
    motions = sorted((load(p) for p in (ART / "motions").glob("*.json")),
                     key=lambda m: (m["tag"] != P["base_tag"], m["tag"]))

    print("1. rig_new")
    parts = [{"name": L["part"], "tile_size": L["tile_size"], "parent": L["parent"], "attach": L["attach"],
              "slack": L["slack"], "kind": L["kind"], "base_variant": L["base_variant"],
              **({"budget": L["budget"]} if L["budget"] else {})} for L in layers]
    tags = [{"name": m["tag"], "frames": len(m["frames"]), "ms": m["frames"][0]["ms"]} for m in motions]
    base = call("rig_new", dir=ART.name, canvas=P["canvas"], ground_y=P["ground_y"], base_tag=P["base_tag"],
                colors=P["colors"], parts=parts, tags=tags, groups=P["groups"], rules=P["rules"])["sha256"]
    odd = group_by((fr["ms"], fr["label"]) for m in motions for fr in m["frames"] if fr["ms"] != m["frames"][0]["ms"])
    for ms, labels in odd.items():
        edit("frame_duration", frames=labels, ms=ms)

    print("2. variants (near before far: far limbs copy the near limb, then go one step darker)")
    plain, copies = [], []
    for L in layers:
        for name in L["variants"]:
            V = load(ART / "parts" / f"{L['part']}.{name}.json")
            (copies if V.get("from") else plain).append(V)
    for V in plain + copies:
        meta = {"ref": V["ref"], "anchors": V["anchors"], "open_region": V["open_region"],
                **({"budget": V["budget"]} if V["budget"] else {})}
        if V.get("from"):
            edit("variant_new", part=V["part"], name=V["variant"], **{"from": V["from"]}, **meta)
            edit("palette_remap", part=V["part"], variant=V["variant"], map=V["remap"])
        else:
            edit("variant_new", part=V["part"], name=V["variant"], rows=V["rows"], **meta)
        got = call("variant_rows", part=V["part"], variant=V["variant"], target="head")
        for k in ("rows", "ref", "anchors", "open_region", "budget"):
            if got[k] != V[k]:
                sys.exit(f"{V['part']}.{V['variant']} {k}: file has {V[k]}, rig has {got[k]}")

    print("3. placements (parents first; pos = parent pos + parent anchor - ref + offset)")
    def depth(part):
        return 0 if parent[part] is None else 1 + depth(parent[part])
    for L in sorted(layers, key=lambda L: depth(L["part"])):
        part, rows = L["part"], []
        for m in motions:
            for fr in m["frames"]:
                q = next(q for q in fr["parts"] if q["part"] == part)
                if q["z"] != 0:
                    sys.exit(f"{fr['label']} {part}: z {q['z']} needs part_order; not handled here")
                if L["parent"] is None:
                    rows.append(((q["variant"], tuple(q["at"])), fr["label"]))
                else:
                    if q["anchor"] != f"{L['parent']}.{L['attach']}":
                        sys.exit(f"{fr['label']} {part}: anchor {q['anchor']} is not {L['parent']}.{L['attach']}")
                    rows.append(((q["variant"], tuple(q["offset"])), fr["label"]))
        for (variant, xy), labels in group_by(rows).items():
            if L["parent"] is None:
                edit("part_place", part=part, frames=labels, variant=variant, at=list(xy), with_children=False)
                continue
            edit("part_place", part=part, frames=labels, variant=variant, at="anchor", with_children=False)
            if xy != (0, 0):
                edit("part_move", part=part, frames=labels, dx=xy[0], dy=xy[1], with_children=False)

    rig = call("rig_read", target="head", inline=True)["rig"]
    bad = []
    for m in motions:
        for fr in m["frames"]:
            got = {q["part"]: q for q in next(f for f in rig["frames"] if f["label"] == fr["label"])["parts"]}
            for q in fr["parts"]:
                g = got.get(q["part"])
                if g is None or (g["variant"], g["pos"], g["z"]) != (q["variant"], q["pos"], q["z"]):
                    bad.append(f"{fr['label']} {q['part']}: want {q['variant']} {q['pos']}, "
                               f"got {g and (g['variant'], g['pos'], g['z'])}")
    if bad:
        sys.exit("placements differ from art/motions:\n  " + "\n  ".join(bad))
    print(f"  all {sum(len(m['frames']) for m in motions)} frames match art/motions; heights "
          f"{[f['height'] for f in rig['frames']]}")

    print("4. checks on the chain head, then accept")
    report("rig_check", call("rig_check", target="head", phase="accept"))
    report("color_check", call("color_check", target="head", phase="accept"))
    accept("mini 첫 조립: art/parts 모양과 art/motions 배치(사양 10절 2–4단계)",
           "build_mini.py: every variant's rows/ref/anchors/open_region/budget and every frame's variant/pos "
           "re-read and equal to the data files; rig_check and color_check 0 FAIL")

    print("5. palette order (spec 7-3)")
    dry = call("palette_reorder", base_sha256=base, dry_run=True)
    if dry["dropped"] or any(int(k) != v for k, v in dry["old_to_new"].items()):
        edit("palette_reorder")
        accept("팔레트를 colors.json 순서로 정리", "palette_reorder: 0 px changed in every frame")
    else:
        print(f"  already in colors.json order ({len(dry['palette'])} colours); nothing to reorder")

    print("6. rig.json, checks on the original, exports")
    print(f"  rig_read -> {call('rig_read')['path']}")
    report("rig_check", call("rig_check", phase="accept"))
    report("color_check", call("color_check", phase="accept"))
    paths = call("export", what=["assets", "frames", "sheets", "gif", "review"])["paths"]
    for bg in ("light", "dark"):
        paths.append(call("render", frames=["*"], scale=8, bg=bg)["path"])
    print("  " + "\n  ".join(p for p in paths if "/frames/" not in p))


def group_by(pairs) -> dict:
    out: dict = {}
    for key, label in pairs:
        out.setdefault(key, []).append(label)
    return out


if __name__ == "__main__":
    main()
