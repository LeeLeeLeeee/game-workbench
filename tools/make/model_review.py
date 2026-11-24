"""Run a read-only external model review and retain its process log."""
import json
import os
import shutil
import subprocess

import aseprite_io

# The app runs a review for up to 900 s, as here.
REVIEW_WAIT = 960


def through_workbench(by, model, effort, work, pictures, prompt, schema):
    """The same fixed review, run by the Workbench app (2026-11-24): a Codex run's commands have no network
    (workspace-write sandbox), so the other model cannot be reached from here. None when no app is listening."""
    def fill(job):
        for i, picture in enumerate(pictures):
            shutil.copyfile(picture, job / f"picture-{i}.png")
        return {"by": by, "model": model, "effort": effort, "prompt": prompt, "schema": schema, "pictures": len(pictures)}
    job = aseprite_io.request(work, "review", fill, timeout=REVIEW_WAIT, label="판단")
    if job is None:
        return None
    result = json.loads((job / "result.json").read_text(encoding="utf-8"))
    log = job / "log.txt"
    return result.get("text") or "", result.get("returncode"), log.read_text(encoding="utf-8") if log.is_file() else ""


def run_review_command(by, model, effort, work, pictures, prompt, *, schema, schema_file, answer_file, log):
    if os.environ.get("CODEX_SANDBOX_NETWORK_DISABLED") == "1":
        routed = through_workbench(by, model, effort, work, pictures, prompt, schema)
        if routed is None:
            raise OSError("이 실행은 인터넷이 막혀 다른 모델에게 직접 물을 수 없습니다. Workbench 앱을 켠 채 다시 실행하세요.")
        text, returncode, process_log = routed
        if by == "codex":
            answer_file.write_text(text, encoding="utf-8")
        log.write_text(process_log, encoding="utf-8")
        return text, returncode
    if by == "codex":
        cmd = ["codex", "exec", "--skip-git-repo-check", "-s", "read-only", "-C", str(work), "-m", model,
               "-c", f'model_reasoning_effort="{effort}"', *[a for f in pictures for a in ("-i", str(f))],
               "--output-schema", str(schema_file), "-o", str(answer_file), "--", prompt]
        options = {}
    else:
        ask = (prompt + f"\n\n그림: {', '.join(str(f) for f in pictures)} (Read로 엽니다). 답은 아래 모양의 JSON 하나만 씁니다.\n"
               + json.dumps(schema, ensure_ascii=False))
        cmd = ["claude", "-p", ask, "--model", model, "--output-format", "json", "--permission-mode", "dontAsk",
               "--allowedTools", "Read", "--add-dir", str(work)]
        options = {"cwd": work, "env": {k: v for k, v in os.environ.items() if not k.startswith("CLAUDECODE")}}
    run = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=900, **options)
    if by == "codex":
        text = answer_file.read_text(encoding="utf-8") if answer_file.is_file() else ""
    else:
        try:
            text = json.loads(run.stdout).get("result", "")
        except ValueError:
            text = ""
    log.write_text((run.stdout or "") + (run.stderr or ""), encoding="utf-8")
    return text, run.returncode


def validate_review_answer(value, schema, path=""):
    """Check the required fields and value types used by the review schemas."""
    field_type = {"object": dict, "array": list, "string": str, "integer": int, "boolean": bool}[schema["type"]]
    whole_float = field_type is int and type(value) is float and value.is_integer()
    if type(value) is not field_type and not whole_float:
        raise ValueError(f"{path or '응답'}의 값 형식이 다릅니다.")
    if "enum" in schema and value not in schema["enum"]:
        raise ValueError(f"{path}의 값이 허용 목록에 없습니다.")
    if field_type is dict:
        for key in schema["required"]:
            field = f"{path}.{key}" if path else key
            if key not in value:
                raise ValueError(f"필수 항목 {field}이 빠졌습니다.")
            validate_review_answer(value[key], schema["properties"][key], field)
    if field_type is list:
        for index, item in enumerate(value):
            validate_review_answer(item, schema["items"], f"{path}[{index}]")
