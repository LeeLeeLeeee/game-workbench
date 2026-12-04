"""A marked touch redo carries pixel work, and an app refresh imports only the current Aseprite save."""
import shutil

import pytest
from PIL import Image

import design_markup
import status
import touch
from conftest import FIXTURE, decide, read, write
from test_status import NOW
from test_touch import cleaned


BASE = "04-touch/base.png"
STEP = "04-touch"


@pytest.fixture
def review(char_dir, touch_roundtrip):
    cleaned(char_dir)
    shutil.copyfile(FIXTURE / "status.gate1.json", char_dir / "status.json")
    decide(char_dir, 1)
    status.prepare(char_dir, now=NOW)
    for stage in ("02-pixel", "03-clean"):
        status.finish(char_dir, stage, "done")
    status.start(char_dir, STEP, now=NOW)
    folder = char_dir / STEP
    folder.mkdir()
    patches = [{"x": 31, "y": 25, "before": touch.colour(touch.load_rgba(char_dir / design_markup.CLEAN)[25, 31]),
                "after": "#123456", "reason": "이전 손질"}]
    write(folder / "patches.json", {"patches": patches})
    assert touch.run(char_dir) == 0
    status.finish(char_dir, STEP, "needs_review", outputs=[{"file": BASE, "label": "픽셀 그림"}], now=NOW)
    return folder


def queue_markup(folder):
    d = folder.parent
    digest = design_markup.digest
    source = (folder / "base.png").read_bytes()
    mask_file = folder / "mask.png"
    with Image.open(folder / "base.png") as base:
        width, height = base.size
    mask = Image.new("L", (width, height))
    for point in [(32, 25), (33, 25), (32, 26)]:
        mask.putpixel(point, 255)
    mask.save(mask_file)
    mask_bytes = mask_file.read_bytes()
    mask_file.unlink()
    ref = {"id": digest(BASE.encode()), "revision": 1, "attempt": 1}
    source_basis = {key: digest((folder / name).read_bytes()) for key, name in design_markup.TOUCH_FILES.items()}
    source_basis["clean"] = digest((d / design_markup.CLEAN).read_bytes())
    record = {
        "version": 1, "id": ref["id"], "revision": 1,
        "source": {"kind": "touch", "file": BASE, "attempt": 1, "sha256": digest(source),
                   "width": width, "height": height, "basis": source_basis},
        "maskSha256": digest(mask_bytes), "marks": [{"bounds": [32, 25, 33, 26], "text": "테두리를 밝게",
                                                     "mask": "mask-1.png", "maskSha256": digest(mask_bytes)}]
    }
    raw = folder / "markup.json"
    write(raw, record)
    ref["sha256"] = digest(raw.read_bytes())
    snapshot = folder / ".markup/sent" / ref["sha256"]
    snapshot.mkdir(parents=True)
    raw.replace(snapshot / raw.name)
    for name, data in {"source.png": source, "mask.png": mask_bytes, "mask-1.png": mask_bytes}.items():
        (snapshot / name).write_bytes(data)
    decisions = read(d / "decisions.json")
    decisions["decisions"].append({
        "id": "d2", "step": STEP, "kind": "redo", "reason": "그림에 표시한 곳 고치기",
        "choice": None, "at": NOW, "markup": ref
    })
    write(d / "decisions.json", decisions)


def test_marked_touch_carries_work_then_plain_redo_starts_fresh(char_dir, review):
    seed = {name: (review / name).read_bytes() for name in design_markup.TOUCH_FILES.values()}
    clean = (char_dir / design_markup.CLEAN).read_bytes()
    queue_markup(review)
    prepared = status.prepare(char_dir, now=NOW)
    assert (prepared["next"], prepared["attempt"], prepared["reasons"]) == (STEP, 2, [])
    assert prepared["markup"]["marks"][0]["spans"] == [[25, 32, 34], [26, 32, 33]]
    for name, content in seed.items():
        assert (review / name).read_bytes() == content == (review / "_attempt-1" / name).read_bytes()
    assert (char_dir / design_markup.CLEAN).read_bytes() == clean

    status.start(char_dir, STEP, now=NOW)
    patches = read(review / "patches.json")["patches"]
    patches.append({"x": 31, "y": 25, "before": "#123456", "after": "#523456", "reason": "다시 손질"})
    write(review / "patches.json", {"patches": patches})
    assert status.prepare(char_dir, now=NOW)["markup"] == prepared["markup"]
    assert read(review / "patches.json")["patches"] == patches
    assert touch.run(char_dir) == 0
    status.finish(char_dir, STEP, "needs_review", outputs=[{"file": BASE, "label": "픽셀 그림"}], now=NOW)
    decisions = read(char_dir / "decisions.json")
    decisions["decisions"].append({"id": "d3", "step": STEP, "kind": "redo", "reason": "처음부터", "choice": None, "at": NOW})
    write(char_dir / "decisions.json", decisions)
    prepared = status.prepare(char_dir, now=NOW)
    assert (prepared["next"], prepared["attempt"], prepared["reasons"]) == (STEP, 3, ["처음부터"])
    assert "markup" not in prepared
    assert not (review / "patches.json").exists()
    assert not (review / ".markup").exists()
    assert read(review / "_attempt-2/patches.json")["patches"] == patches


@pytest.mark.parametrize("changed", ["04-touch/base.aseprite", design_markup.CLEAN])
def test_marked_redo_refuses_files_changed_after_send(char_dir, review, changed):
    queue_markup(review)
    before = (char_dir / "status.json").read_bytes()
    (char_dir / changed).write_bytes(b"changed")
    result = status.prepare(char_dir, now=NOW)
    assert result["next"] is None
    assert "04 손질의 원본이나 03 입력이 달라졌습니다" in result["stop"]
    assert (char_dir / "status.json").read_bytes() == before
    assert not (review / "_attempt-1").exists()


def test_reflect_imports_save_in_current_review_without_overwriting_aseprite(char_dir, review):
    aseprite = review / "base.aseprite"
    expected = touch.load_rgba(aseprite)
    expected[25, 32] = (80, 70, 60, 255)
    Image.fromarray(expected).save(aseprite, format="PNG")
    saved = aseprite.read_bytes()
    old_png = (review / "base.png").read_bytes()
    with pytest.raises(ValueError, match="현재 손질 검토"):
        touch.run(char_dir, reflect_attempt=2)
    assert (review / "base.png").read_bytes() == old_png
    assert touch.run(char_dir, reflect_attempt=1) == 0
    assert aseprite.read_bytes() == saved
    assert (touch.load_rgba(review / "base.png") == expected).all()
    patches = read(review / "patches.json")["patches"]
    assert [patch["reason"] for patch in patches] == ["이전 손질", touch.EDITED]
    step = status.read_status(char_dir)["steps"][STEP]
    assert (step["state"], step["attempt"]) == ("needs_review", 1)
    assert step["checks"] == read(review / "checks.json")
