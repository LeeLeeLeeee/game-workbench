import pytest
from PIL import Image

import status
from conftest import write


@pytest.fixture
def review(char_dir):
    status.prepare(char_dir)
    status.start(char_dir, "01-design")
    stage = char_dir / "01-design"
    stage.mkdir(exist_ok=True)
    candidates = [f"01-design/candidate-{index}.png" for index in (1, 2)]
    for name in candidates:
        Image.new("RGBA", (16, 16)).save(char_dir / name)
    raw = {
        "version": 1,
        "stage": "01-design",
        "subject": [{"path": name, "sha256": status.sha256(char_dir / name)} for name in candidates],
        "items": [{"id": f"item-{index}", "what": "손과 어깨", "why": "팔을 굽힐 자리",
                   "where": [{"image": name, "box": [1, 2, 3, 4]} for name in candidates]}
                  for index in range(3)],
    }
    return stage / "human-check.json", raw, candidates


@pytest.mark.parametrize("present", [True, False])
def test_finish_accepts_valid_or_warns_when_missing(char_dir, review, capsys, present):
    path, raw, candidates = review
    if present:
        write(path, raw)
    status.finish(char_dir, "01-design", "needs_review", candidates=candidates)
    assert status.read_status(char_dir)["steps"]["01-design"]["state"] == "needs_review"
    assert ("human-check.json이 없습니다" in capsys.readouterr().err) is not present


@pytest.mark.parametrize("problem, message", [
    ("count", "items는 3–5개"),
    ("box", "그림 크기를 벗어납니다"),
    ("image", "subject에 있는 그림"),
    ("candidate", "남은 디자인 후보"),
    ("hash", "subject의 SHA-256이 지금 그림과 다릅니다"),
])
def test_finish_rejects_invalid_list_without_changing_status(char_dir, review, problem, message):
    path, raw, candidates = review
    location = raw["items"][0]["where"][0]
    if problem == "count":
        raw["items"].pop()
    elif problem == "box":
        location["box"] = [15, 0, 2, 1]
    elif problem == "image":
        location["image"] = "01-design/another.png"
    elif problem == "candidate":
        raw["subject"].pop()
    elif problem == "hash":
        Image.new("RGB", (16, 16), "blue").save(char_dir / candidates[0])
    write(path, raw)
    before = (char_dir / "status.json").read_bytes()
    with pytest.raises(status.Stop, match=message):
        status.finish(char_dir, "01-design", "needs_review", candidates=candidates)
    assert (char_dir / "status.json").read_bytes() == before
