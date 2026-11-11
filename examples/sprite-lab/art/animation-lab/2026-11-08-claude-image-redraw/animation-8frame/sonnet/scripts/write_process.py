"""process.json per motion (+ top level): what was reused / transformed / hand-painted, source hashes, durations, palette, exact Aseprite commands."""
import json, platform, subprocess
from lib import *
from ase_tools import sha, LOG
import walk_frames, build_idle, build_attack

REQ = read_json(OUT.parent / "request.json")
INV = read_json(OUT / "invocation.json")
PAL = read_json(OLD / "analysis" / "palette.json")["palette"]
KEYMAP = {"idle": [1, 1, 2, 3, 3, 4, 4, 4], "walk": [1, 1, 2, 2, 1, 1, 4, 4], "attack": [1, 1, 2, 2, 3, 4, 4, 4]}
NAMES = {
    "idle": ["exhaled rest", "inhale begins", "inhale", "peak", "exhale begins", "exhale", "settle undershoot", "follow-through return"],
    "walk": ["near-leg-forward contact", "near support down / far toe-off", "near support / far passing", "far forward up",
             "far-leg-forward contact (representative)", "far support down / near toe-off", "far support / near passing", "near forward up"],
    "attack": ["guard", "load", "accelerate", "impact", "follow-through", "retract", "settle", "held guard"],
}
REUSE = {
 "idle": [
  "old idle pose 1 verbatim (0 pixels edited); rows >= 66 are the reference for the fixed shins/feet",
  "old idle pose 1; ONE pixel row inserted at y=40 (code): head+shoulders+chest rise 1 px, hands/legs/tail stay; shins/feet identical to role 1",
  "old idle pose 2 (high); rows >= 66 (shins/feet) copied from pose 1 so planted legs cannot flicker",
  "old idle pose 3 (peak) verbatim (0 px edited)",
  "old idle pose 3; far (right) arm cut out and re-posed -3 deg about the shoulder (hand drifts forward with delay), ONE row deleted at y=39 (upper body sinks 1 px), shins/feet copied from pose 1",
  "old idle pose 4 (low); shins/feet copied from pose 1",
  "old idle pose 4; ONE row deleted at y=41 (upper body 1 px below rest = undershoot), tail sheared +1 (tip down), right arm +2 deg; feet unified",
  "old idle pose 4; tail sheared -1 (tip lifts late), right arm -2 deg; feet unified"],
 "walk": [
  "old walk pose 1 cut into body/legs/arms; both feet rotated about the ankle (lit foot -8 deg heel-strike with heel on row 77, shaded foot +6 deg); edge clean-up",
  "old walk pose 1, whole body 1 px lower; near leg bar rotated +29 deg about the hip and retracted 2.2 px (planted ~9 px behind role 1), far leg bar -3.5 deg retracted 2.5 px with foot +28 deg (heel up, toe down); arms -2/+3 deg",
  "old walk pose 2 (+2 px alignment), tone swap: old support leg becomes the lit near leg, shifted rigidly +9 px (foot under the body); old raised leg becomes the dark far leg, bar +5 deg, foot +8 deg; arms -5/+18 deg; 7 explicitly painted pixels (orphan cap stub removed, contour fixed)",
  "old walk pose 2 (+2 px), tone swap, legs unmoved (near support behind the body, far leg raised forward-up); arms -9/+22 deg; 1 painted contour pixel",
  "old walk pose 1, tone swap: old back leg -> lit near leg (foot +12 deg, heel lifting), old front leg -> dark far leg (heel-strike -8 deg); arms -12/+14 deg; the representative",
  "old walk pose 1, whole body 1 px lower, tone swap: far leg planted ~9 px back (bar +29 deg, retracted), near leg toe-off (foot +28 deg); arms -9/+11 deg",
  "old walk pose 4 (+3 px alignment): far support = old support leg shifted +9 px; near passing = old raised leg bar +8 deg, foot +6 deg; arms -19/+25 deg; 1 painted contour pixel",
  "old walk pose 4 (+3 px): old legs unmoved (near raised forward, far support behind); arms -16/+21 deg; 1 painted contour pixel"],
 "attack": [
  "old attack pose 1 verbatim (reference for both planted feet: rows >= 73 are copied from it in every frame)",
  "old attack pose 1 body: row shear leans head/chest 3 px back, two rows deleted (crouch), striking arm cut out and re-posed +14 deg (hand tucked toward the body)",
  "old attack pose 2 body (arm extended): one row deleted, lean -1, striking arm +25 deg (angled down, rising into the strike), rear foot re-anchored +2 px; 7 explicitly painted shoulder-fur pixels (the rotated arm left the deltoid empty)",
  "old attack pose 2 (impact) with rear foot re-anchored +2 px (151 px differ from the old key: rear-foot shear + feet rows copied from pose 1)",
  "old attack pose 3 (follow-through) with rear foot re-anchored +4 px (201 px differ from the old key: rear-foot shear + feet rows copied from pose 1)",
  "old attack pose 4 body leaning forward +2 px, striking arm +10 deg (pulled back from the swing), rear foot +1 px",
  "old attack pose 4 (recovery) with rear foot +1 px and feet rows copied from pose 1 (126 px differ from the old key)",
  "old attack pose 4 body, lean -1, one row deleted (settled lower), arm +22 deg (resting nearer the body), tail sheared -1, rear foot +1 px"],
}
PAINTED = {"walk": {3: 7, 4: 1, 7: 1, 8: 1}, "idle": {}, "attack": {3: 7}}


def cmds_for(m):
    out = []
    for line in LOG.read_text().splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        txt = r["command"] + " " + r["note"]
        if f"/{m}/" in r["command"] or f"{m}:" in r["note"] or f"verify {m}" in r["note"] or f" {m}" in r["note"] or f"-{m}-" in r["command"] or f"{m}.job" in r["command"] or f"draft-{m}" in r["command"]:
            out.append({k: r[k] for k in ("note", "argv", "command", "returncode", "seconds")})
    return out


def write(m):
    d = OUT / m
    v = read_json(d / "verify.json")
    exp = read_json(d / "export.json")
    cfg = REQ["motions"][m]
    build = read_json(OUT / "work" / "build-info.json").get(m)
    frames = []
    for i in range(8):
        frames.append({
            "index": i + 1, "role": NAMES[m][i], "reusedKey": f"{m} old pose {KEYMAP[m][i]} (frame {KEYMAP[m][i]} of {m}/source-4pose.aseprite)",
            "whatWasReusedTransformedDrawn": REUSE[m][i], "paintedPixelsByHand": PAINTED[m].get(i + 1, 0),
            "pixelsDifferentFromStartingKeyCel": v["comparisonToOldKeys"][i]["diffToOldKeys"][KEYMAP[m][i] - 1],
            "durationMs": exp["frames"][i]["duration"], "png": f"frames/{i:02d}.png", "sha256": v["sha256"][f"frames/{i:02d}.png"]})
    p = {
        "model": {"actual": "claude-sonnet-5-5", "effort": "max", "invocation": INV},
        "executedTools": ["Aseprite 1.3.18.6-dev: CLI batch (--script, --sheet, --data, --save-as) and Lua API (Sprite:newFrame, Cel.image, Image:drawPixel, tags, durations)",
                          "Python 3.13 with Pillow + numpy: planning, cut/rotate/shift/tone-swap of reused clusters, review images, verification",
                          "no image generation, no other model, no subagent, no external service"],
        "honestyNote": "Most edits are code-assisted transforms of reused clusters (rotate/shift/row insert-delete/shear/tone swap + automatic silhouette edge clean-up). "
                       "Only the pixels listed under paintedPixelsByHand were placed by explicit painting. Nothing here is hand-drawn pixel art beyond that.",
        "sources": {"old4PoseDraft(readOnly)": str(OLD / m / "draft.aseprite"), "old4PoseDraftSha256": sha(OLD / m / "draft.aseprite"),
                    "copyInThisFolder": f"{m}/source-4pose.aseprite", "copySha256": sha(d / "source-4pose.aseprite"),
                    "referenceSheet": f"references/{m}-v1.png"},
        "output": {"draft": f"{m}/draft.aseprite", "draftSha256": sha(d / "draft.aseprite"), "sheet": f"{m}/sheet.png", "exportJson": f"{m}/export.json"},
        "canvas": [96, 84], "colorMode": "RGB (RGBA export), binary alpha, transparent 1-px perimeter, ground row 77",
        "durationsMs": [f["duration"] for f in exp["frames"]], "requestedDurationsMs": cfg["durations"], "loop": cfg["loop"],
        "tag": {"name": m, "from": 0, "to": 7, "aseTagRaw": exp["meta"]["frameTags"]},
        "palette": {"source": "my recovered 48-colour palette (not the registered 11-colour Base)", "colours": PAL, "opaqueColoursUsed": v["opaqueColourCount"],
                    "coloursOutsidePalette": v["coloursOutsideRecoveredPalette"]},
        "frames": frames,
        "asepriteBuildEdits": build,
        "asepriteCommands": cmds_for(m),
        "machineChecks": {"allMachineChecksOk": v["allMachineChecksOk"], "distinctFrameHashes": v["distinctFrameHashes"]},
        "scripts": sorted(str(x.relative_to(OUT)) for x in (OUT / "scripts").glob("*") if x.is_file()),
    }
    write_json(d / "process.json", p)
    return p


if __name__ == "__main__":
    allp = {m: write(m) for m in ("idle", "walk", "attack")}
    write_json(OUT / "process.json", {
        "model": "claude-sonnet-5-5", "effort": "max", "registration": "none", "userApproval": "pending",
        "perMotion": {m: f"{m}/process.json" for m in allp},
        "reuseSummary": {m: {"verbatimOldKeys": [i + 1 for i, f in enumerate(allp[m]["frames"]) if f["pixelsDifferentFromStartingKeyCel"] == 0],
                             "editedFrames": [i + 1 for i, f in enumerate(allp[m]["frames"]) if f["pixelsDifferentFromStartingKeyCel"] > 0]} for m in allp},
        "walkSchedule": {"stanceBallX_perFrame_note": "planted ball x steps by (front-back)/4 ~ 9.4 px per frame; see visual-review.md for measured claw clusters"},
        "representative": {"frame": "walk role 5", "firstExport": "walk/representative/draft-representative.aseprite", "final": "walk/draft.aseprite frame 5",
                           "rejected": "work/rejected/ (v1 with rebuilt thick contours, v2 first export)"},
        "commandsLog": "commands.log (every Aseprite invocation, one JSON per line)"})
    print("process.json written")
