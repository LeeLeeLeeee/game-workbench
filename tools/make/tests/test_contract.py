"""The files the app writes, read the way the agent reads them (§4-2, §6-2). spec, skeleton and the item request are
the app's vitest fixtures; the step flow uses fixtures/goblin_sword (the app's goblin_sword as a character without parts)."""
import json
import shutil

import numpy as np
import pytest

import rig2d
import status
from conftest import APP_FIXTURE, APP_FIXTURES, FIXTURE, ITEM_FIXTURE, decide, read

STATUS_FILES = sorted(p.name for p in FIXTURE.glob("status.*.json"))
FIXTURE_STEPS = [s["id"] for s in read(FIXTURE / "requests" / "manifest.json")["steps"]]
RECORD_KEYS = {"state", "attempt", "startedAt", "endedAt", "handled", "outputs", "candidates", "checks", "message"}
OPTIONAL_KEYS = {"inputs", "cause", "diagnosis", "failureCount"}


def test_every_kind_accepts_the_step_orders_in_the_app_contract():
    orders = read(APP_FIXTURES / "step-orders.json")
    assert status.KIND_STEPS == {kind: tuple(map(tuple, variants)) for kind, variants in orders.items()}


def test_app_generated_item_fixture_has_the_same_contract_without_a_skeleton():
    manifest, spec, skeleton, st, decisions = status.load(ITEM_FIXTURE)
    assert manifest["specSha256"] == status.sha256(ITEM_FIXTURE / "spec.json")
    assert manifest["view"] == "side" and spec["kind"] == "item" and skeleton is None
    assert list(st["steps"]) == list(status.KIND_STEPS["item"][0])
    assert decisions == []
    assert not (ITEM_FIXTURE / "skeleton.json").exists()
    assert not (ITEM_FIXTURE / "requests/directions.md").exists()
    for s in manifest["steps"]:
        assert set(s) == {"id", "file", "outDir", "gate"}
        assert s["outDir"] == s["id"] and (ITEM_FIXTURE / s["file"]).exists()
        assert s["gate"] == (s["id"] in ("04-touch", "05-item"))


def test_manifest_fingerprints_spec_and_lists_the_four_steps_of_a_character_without_parts():
    m = read(FIXTURE / "requests" / "manifest.json")
    assert m["version"] == 1 and m["char"] == "goblin_sword"
    assert m["specSha256"] == status.sha256(FIXTURE / "spec.json")
    assert read(FIXTURE / "spec.json")["parts"] is False
    assert [s["id"] for s in m["steps"]] == ["01-design", "02-pixel", "03-clean", "04-touch"]
    assert tuple(s["id"] for s in m["steps"]) in status.KIND_STEPS["character"]
    assert [s["id"] for s in m["steps"] if s["gate"]] == ["04-touch"]
    for s in m["steps"]:
        assert s["outDir"] == s["id"] and (FIXTURE / s["file"]).exists()


def test_spec_has_what_the_steps_read():
    c = read(APP_FIXTURE / "spec.json")["criteria"]
    assert all(len(x) == 7 and x.startswith("#") for x in c["palette"]["colors"])
    assert 2 <= len(c["palette"]["colors"]) <= 64
    assert c["outline"] in ("darkest", "hue-dark", "none")
    assert c["description"] and c["mustKeep"] and c["equipment"]


def test_skeleton_is_the_rig2d_skeleton():
    sk = read(APP_FIXTURE / "skeleton.json")
    assert {"version", "char", "body", "canvas", "ground_y", "height", "bones", "ik", "slots"} <= set(sk)
    assert sk["ground_y"] == sk["canvas"][1] - 2
    seen = set()
    for b in sk["bones"]:
        assert {"name", "parent", "pivot", "radius", "part"} <= set(b) <= {"name", "parent", "pivot", "radius", "part", "side", "group"}, \
            "radius: flesh px, part: partOf or the name; side and group since 2026-11-22 (split.py reads them when there)"
        assert b["parent"] is None or b["parent"] in seen, "parents first"
        seen.add(b["name"])
    for c in sk["ik"].values():
        assert set(c) == {"bones", "end", "bend"} and c["bend"] in (1, -1) and set(c["bones"]) <= seen
    for s in sk["slots"]:
        assert {"name", "bone", "part", "bones"} <= set(s) and s["bone"] in seen and set(s["bones"]) <= seen
    assert set(sk["rest"]) == {"pivots", "ends"} and set(sk["rest"]["pivots"]) == seen


def test_skeleton_height_is_what_the_01_prompt_asks_for():
    """pixel.py checks 02 against skeleton.json's height, the number the 01 prompt states (§4-2)."""
    sk = read(APP_FIXTURE / "skeleton.json")
    assert sk["height"] == 56
    assert f"{sk['height']} logical pixels tall" in (APP_FIXTURE / "requests" / "01-design.md").read_text(encoding="utf-8")


def test_rig2d_loads_skeleton_json_with_empty_parts(tmp_path):
    """06 adds symbols and base to skeleton.json; with an empty part per slot rig2d.py must load and compose it."""
    sk = read(APP_FIXTURE / "skeleton.json")
    (tmp_path / "parts").mkdir()
    for s in sk["slots"]:
        (tmp_path / "parts" / f"{s['part']}.json").write_text(json.dumps({"at": [0, 0], "rows": ["."]}))
    (tmp_path / "rig.json").write_text(json.dumps({**sk, "symbols": {".": None}}))
    rig, parts = rig2d.load(tmp_path)
    assert sorted(parts) == sorted(s["part"] for s in sk["slots"])
    body, fx, clipped = rig2d.compose(rig, parts, rig2d.SETUP)
    assert body.shape == (sk["canvas"][1], sk["canvas"][0], 4) and not body[..., 3].any() and not fx and clipped == 0


def test_every_bone_is_cut_into_one_slot():
    """06 cuts per bone and joins the bones into parts by the slots' bones: each bone in exactly one slot, whose part
    is the bone's part (partOf or its own name)."""
    sk = read(APP_FIXTURE / "skeleton.json")
    part_of = {n: s["part"] for s in sk["slots"] for n in s["bones"]}
    assert sorted(n for s in sk["slots"] for n in s["bones"]) == sorted(b["name"] for b in sk["bones"])
    assert {b["name"]: b["part"] for b in sk["bones"]} == part_of
    assert all(s["bone"] in s["bones"] and s["part"] == s["bone"] for s in sk["slots"])


def test_rest_is_the_same_bones_unposed():
    """split.py's stand preview turns the assembly joints toward rest with rig2d.toward: lengths kept, every joint
    lands within 1 px (rounding) of skeleton.json's rest."""
    sk = read(APP_FIXTURE / "skeleton.json")
    rest = sk["rest"]
    world = rig2d.solve(sk, rig2d.toward(sk, rest["pivots"], rest["ends"]))
    shift = np.subtract(rest["pivots"]["root"], world["root"][1])
    for name, (_, p) in world.items():
        assert np.hypot(*(p + shift - rest["pivots"][name])) <= 1.0 + 1e-9, name


def test_decisions_are_appended_in_id_order():
    dec = read(FIXTURE / "decisions.json")
    assert [d["id"] for d in dec["decisions"]] == [f"d{i}" for i in range(1, len(dec["decisions"]) + 1)]
    for d in dec["decisions"]:
        assert d["step"] in FIXTURE_STEPS and d["kind"] in ("confirm", "redo", "pick")
        assert (d["kind"] == "redo") == (d["reason"] is not None)
        assert (d["kind"] == "pick") == (d["choice"] is not None)


@pytest.mark.parametrize("name", STATUS_FILES)
def test_status_fixtures_have_the_agent_shape(name):
    st = read(FIXTURE / name)
    assert st["version"] == 1 and st["char"] == "goblin_sword"
    assert st["manifestSha256"] == status.sha256(FIXTURE / "requests" / "manifest.json")
    assert list(st["steps"]) == FIXTURE_STEPS
    for rec in st["steps"].values():
        assert RECORD_KEYS <= set(rec) <= RECORD_KEYS | OPTIONAL_KEYS, "inputs: {file: sha256}, written by finish"
        assert rec["state"] in ("pending", "running", "needs_review", "done", "failed") and rec["attempt"] >= 1


# Each fixture state + the decisions the app sent next = the next fixture state, as status.py handles them.
# gate2 is the last confirm point of a character without parts: confirming 04 finishes it.
REPLAY = [
    ("status.01-pick.json", 1, "status.gate1.json", ["01-design"]),
    ("status.gate1.json", 2, "status.redo-handled.json", ["04-touch"]),
    ("status.gate2.json", 4, "status.done.json", FIXTURE_STEPS),
]


@pytest.mark.parametrize("before,upto,after,same", REPLAY)
def test_prepare_turns_one_fixture_state_into_the_next(char_dir, before, upto, after, same):
    shutil.copy(FIXTURE / before, char_dir / "status.json")
    decide(char_dir, upto)
    status.prepare(char_dir, now="2026-11-03T07:00:00.000Z")
    got, want = status.read_status(char_dir)["steps"], read(FIXTURE / after)["steps"]
    for sid in same:
        assert got[sid] == want[sid], sid


def test_a_second_redo_after_a_failure_counts_another_attempt(char_dir):
    shutil.copy(FIXTURE / "status.04-failed.json", char_dir / "status.json")
    decide(char_dir, 3)
    out = status.prepare(char_dir, now="2026-11-03T06:21:00.000Z")
    rec = status.read_status(char_dir)["steps"]["04-touch"]
    assert (rec["state"], rec["attempt"], rec["handled"], rec["outputs"]) == ("pending", 3, ["d2", "d3"], [])
    assert out["next"] == "04-touch" and out["handled"] == ["d3"]
    assert out["reasons"] == [read(FIXTURE / "decisions.json")["decisions"][i]["reason"] for i in (1, 2)]


def test_the_generated_status_file_for_the_app(char_dir):
    """status.py's own output, kept next to the fixtures so the app's parseStatus test reads it (§6-2)."""
    t = iter(f"2026-11-03T05:{m:02d}:00.000Z" for m in range(10, 60))
    status.prepare(char_dir, now=next(t))
    status.start(char_dir, "01-design", now=next(t))
    (char_dir / "01-design").mkdir()
    for v in (1, 2):
        (char_dir / "01-design" / f"design-v{v}.png").write_bytes(b"")
    status.finish(char_dir, "01-design", "needs_review", candidates=["01-design/design-v1.png", "01-design/design-v2.png"],
                  now=next(t))
    decide(char_dir, 1)
    assert status.prepare(char_dir, now=next(t))["next"] == "02-pixel"
    status.start(char_dir, "02-pixel", now=next(t))
    (char_dir / "02-pixel").mkdir()
    (char_dir / "02-pixel" / "diagnosis.md").write_text("# 02 진단\n", encoding="utf-8")
    status.finish(char_dir, "02-pixel", "failed", checks=[{"id": "height", "ok": False, "detail": "키 61px (기준 56px)"}],
                  message="검사를 통과하지 못했습니다.", now=next(t), cause="size", diagnosis="02-pixel/diagnosis.md")
    text = (char_dir / "status.json").read_text(encoding="utf-8")
    st = json.loads(text)
    assert st["steps"]["01-design"]["state"] == "done" and st["steps"]["02-pixel"]["state"] == "failed"
    assert (st["steps"]["02-pixel"]["cause"], st["steps"]["02-pixel"]["diagnosis"]) == ("size", "02-pixel/diagnosis.md")
    assert text == json.dumps(st, ensure_ascii=False, indent=2) + "\n"
    assert text == (FIXTURE / "status.generated.json").read_text(encoding="utf-8")
