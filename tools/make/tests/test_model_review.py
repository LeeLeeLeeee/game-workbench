import json
import subprocess

import pytest

import model_review
from _common.vlm_review import validate_review_answer


@pytest.mark.parametrize("value", [1, 1.0])
def test_validate_review_answer_accepts_integer_values(value):
    validate_review_answer(value, {"type": "integer"}, "frames[0].frame")


@pytest.mark.parametrize("value", [1.5, True])
def test_validate_review_answer_rejects_non_integer_values(value):
    with pytest.raises(ValueError, match=r"frames\[0\]\.frame의 값 형식이 다릅니다\."):
        validate_review_answer(value, {"type": "integer"}, "frames[0].frame")


@pytest.mark.parametrize("by", ["codex", "claude"])
@pytest.mark.parametrize("has_answer", [True, False])
def test_run_review_command_keeps_provider_options_and_process_log(tmp_path, monkeypatch, by, has_answer):
    pictures = [tmp_path / "first.png", tmp_path / "second.png"]
    schema = {"description": "검토"}
    schema_file, answer_file, log = (tmp_path / name for name in ("schema.json", "answer.json", f"review.{by}.log"))
    answer = '{"ok": true}'
    monkeypatch.setenv("CLAUDECODE", "1")
    monkeypatch.setenv("MODEL_REVIEW_TEST", "kept")

    def run(cmd, *, stdin, capture_output, text, timeout, **options):
        assert stdin == subprocess.DEVNULL and capture_output and text and timeout == 900
        if by == "codex":
            assert cmd == ["codex", "exec", "--skip-git-repo-check", "-s", "read-only", "-C", str(tmp_path), "-m", "model",
                           "-c", 'model_reasoning_effort="high"', "-i", str(pictures[0]), "-i", str(pictures[1]),
                           "--output-schema", str(schema_file), "-o", str(answer_file), "--", "prompt"]
            assert options == {}
            if has_answer:
                answer_file.write_text(answer, encoding="utf-8")
            stdout = "codex stdout"
        else:
            assert cmd == ["claude", "-p", f"prompt\n\n그림: {pictures[0]}, {pictures[1]} (Read로 엽니다). "
                           f"답은 아래 모양의 JSON 하나만 씁니다.\n{json.dumps(schema, ensure_ascii=False)}",
                           "--model", "model", "--output-format", "json", "--permission-mode", "dontAsk", "--allowedTools",
                           "Read", "--add-dir", str(tmp_path)]
            assert options["cwd"] == tmp_path
            assert "CLAUDECODE" not in options["env"] and options["env"]["MODEL_REVIEW_TEST"] == "kept"
            stdout = json.dumps({"result": answer}) if has_answer else ""
        return subprocess.CompletedProcess(cmd, 7, stdout, "stderr")

    monkeypatch.setattr(model_review.subprocess, "run", run)
    text, returncode = model_review.run_review_command(by, "model", "high", tmp_path, pictures, "prompt",
                                                      schema=schema, schema_file=schema_file, answer_file=answer_file, log=log)
    assert (text, returncode) == (answer if has_answer else "", 7)
    stdout = "codex stdout" if by == "codex" else json.dumps({"result": answer}) if has_answer else ""
    assert log.read_text(encoding="utf-8") == stdout + "stderr"


def bridge(tmp_path):
    root = tmp_path / "art/make/.aseprite-bridge"
    root.mkdir(parents=True)
    (root / "host.json").write_text(json.dumps({"version": 1, "session": "live"}))
    work = tmp_path / "art/make/.animations/a/b/look"
    work.mkdir(parents=True)
    picture = work / "sheet.png"
    picture.write_bytes(b"png")
    return root, work, picture


def test_a_review_without_the_network_is_left_to_the_workbench_app(tmp_path, monkeypatch):
    """A Codex run's commands have no network (2026-11-24): the app runs the same review and hands back the answer."""
    import threading
    import time
    root, work, picture = bridge(tmp_path)
    monkeypatch.setenv("CODEX_SANDBOX_NETWORK_DISABLED", "1")
    monkeypatch.setattr(model_review.subprocess, "run", lambda *a, **k: pytest.fail("asked the model from inside the sandbox"))
    seen = {}

    def app():
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            jobs = [j for j in root.iterdir() if (j / "request.json").is_file()]
            if jobs:
                seen.update(json.loads((jobs[0] / "request.json").read_text()), picture=(jobs[0] / "picture-0.png").read_bytes())
                (jobs[0] / "log.txt").write_text("app log")
                (jobs[0] / "result.json").write_text(json.dumps({"ok": True, "text": '{"natural": true}', "returncode": 0}))
                return
            time.sleep(0.02)

    thread = threading.Thread(target=app)
    thread.start()
    answer, log = work / "answer.json", work / "review.codex.log"
    got = model_review.run_review_command("codex", "gpt-6.2-astra", "high", work, [picture], "prompt", schema={"type": "object"},
                                          schema_file=work / "schema.json", answer_file=answer, log=log)
    thread.join()
    assert got == ('{"natural": true}', 0)
    assert {k: seen[k] for k in ("operation", "session", "by", "model", "effort", "prompt", "pictures", "picture")} == {
        "operation": "review", "session": "live", "by": "codex", "model": "gpt-6.2-astra", "effort": "high", "prompt": "prompt",
        "pictures": 1, "picture": b"png"}
    assert answer.read_text() == '{"natural": true}' and log.read_text() == "app log"


def test_a_review_without_the_network_and_without_the_app_says_to_keep_the_app_open(tmp_path, monkeypatch):
    work = tmp_path / "look"
    work.mkdir()
    monkeypatch.setenv("CODEX_SANDBOX_NETWORK_DISABLED", "1")
    with pytest.raises(OSError, match="Workbench 앱을 켠 채"):
        model_review.run_review_command("claude", "m", None, work, [], "prompt", schema={}, schema_file=work / "s.json",
                                        answer_file=work / "a.json", log=work / "l.log")
