"""A marked redo uses the bytes sent by the app, including after the old attempt is archived."""
from pathlib import Path

import pytest

import design_markup
import status
from conftest import read, write
from test_status import NOW


@pytest.fixture
def marked_candidate(char_dir):
    def finish(filename="design-v2.main.png"):
        assert status.prepare(char_dir, now=NOW)["next"] == "01-design"
        status.start(char_dir, "01-design", now=NOW)
        candidate = f"01-design/{filename}"
        path = char_dir / candidate
        path.parent.mkdir(exist_ok=True)
        original = b"candidate shown to the user"
        path.write_bytes(original)
        status.finish(char_dir, "01-design", "needs_review", candidates=[candidate], now=NOW)
        mask = b"mask with two marked regions"
        mark_texts = ["이마 띠를 파란색으로", "오른쪽 부츠를 초록색으로"]
        files = {"source.png": original, "mask.png": mask}
        marks = []
        for i, text in enumerate(mark_texts, start=1):
            name = f"mask-{i}.png"
            files[name] = f"region {i}".encode()
            marks.append({"bounds": [i, 3, i + 2, 5], "mask": name, "maskSha256": design_markup.digest(files[name]), "text": text})
        ref = {"id": design_markup.digest(candidate.encode()), "revision": 2, "attempt": 1}
        folder = design_markup.location(char_dir)
        draft = folder / "drafts" / ref["id"] / "rev-2"
        draft.mkdir(parents=True)
        write(draft / "markup.json", {
            "version": 1, "id": ref["id"], "revision": ref["revision"], "source": {
                "kind": "design", "file": candidate, "attempt": 1, "sha256": design_markup.digest(original), "width": 8, "height": 6,
            },
            "maskSha256": design_markup.digest(mask), "marks": marks,
        })
        files["markup.json"] = (draft / "markup.json").read_bytes()
        ref["sha256"] = design_markup.digest(files["markup.json"])
        snapshot = folder / "sent" / ref["sha256"]
        snapshot.mkdir(parents=True)
        for name, data in files.items():
            (snapshot / name).write_bytes(data)
        (draft / "markup.json").write_text("work continues in the editor")
        write(char_dir / "decisions.json", {
            "version": 1, "char": char_dir.name, "decisions": [
                {"id": "d1", "step": "01-design", "kind": "redo", "choice": None, "reason": "그림에 표시한 곳 고치기", "at": NOW, "markup": ref}
            ],
        })
        return path, snapshot, files, marks

    return finish


@pytest.mark.parametrize("filename", ["design-v2.main.png", "design-v2.png"])
def test_sent_markup_survives_archive_resume_and_a_later_plain_redo(char_dir, marked_candidate, filename):
    path, snapshot, files, marks = marked_candidate(filename)
    path.write_bytes(b"local candidate was subsequently changed")
    first = status.prepare(char_dir, now=NOW)
    assert (first["next"], first["attempt"], first["reasons"]) == ("01-design", 2, [])
    markup = first["markup"]
    assert (markup["candidate"], markup["width"], markup["height"]) == (f"01-design/{filename}", 8, 6)
    assert markup["marks"] == [{**{key: mark[key] for key in ("bounds", "text")}, "number": i}
                               for i, mark in enumerate(marks, start=1)]
    assert Path(markup["source"]).read_bytes() == files["source.png"]
    assert Path(markup["mask"]).read_bytes() == files["mask.png"]
    archive = char_dir / "01-design/_attempt-1"
    assert (archive / filename).read_bytes() == b"local candidate was subsequently changed"
    assert (archive / ".markup/sent" / snapshot.name / "markup.json").read_bytes() == files["markup.json"]
    assert status.prepare(char_dir, now=NOW)["markup"] == markup

    status.start(char_dir, "01-design", now=NOW)
    path.write_bytes(b"new candidate")
    status.finish(char_dir, "01-design", "needs_review", candidates=[f"01-design/{filename}"], now=NOW)
    decisions = read(char_dir / "decisions.json")
    decisions["decisions"].append({
        "id": "d2", "step": "01-design", "kind": "redo", "choice": None, "reason": "전체 색 배치를 바꿔 주세요", "at": NOW,
    })
    write(char_dir / "decisions.json", decisions)
    third = status.prepare(char_dir, now=NOW)
    assert third["attempt"] == 3
    assert third["reasons"] == ["전체 색 배치를 바꿔 주세요"]
    assert "markup" not in third


def test_broken_snapshot_stops_before_moving_candidate_or_changing_status(char_dir, marked_candidate):
    path, snapshot, _, _ = marked_candidate()
    (snapshot / "mask-2.png").unlink()
    status_before = (char_dir / "status.json").read_bytes()
    result = status.prepare(char_dir, now=NOW)
    assert result["next"] is None and "보낸 디자인 표시를 읽을 수 없습니다" in result["stop"]
    assert (char_dir / "status.json").read_bytes() == status_before
    assert path.is_file()
    assert not (char_dir / "01-design/_attempt-1").exists()
