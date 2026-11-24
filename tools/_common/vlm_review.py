"""Run independent visual reviews and group repeated observations."""
import json
from concurrent.futures import ThreadPoolExecutor

LOOK_MODELS = {"codex": ("gpt-6.2-astra", "high"), "claude": ("claude-fable-5-2", None)}
LOOK_ROUNDS = 2


class ReviewAnswerError(ValueError):
    """The model returned missing or invalid review data."""


def ask_review(run_command, by, work, pictures, prompt, *, schema, schema_file, answer_file, log, log_root=None):
    """Run the model transport, then extract and validate its JSON answer."""
    model, effort = LOOK_MODELS[by]
    text, returncode = run_command(by, model, effort, work, pictures, prompt, schema=schema,
                                   schema_file=schema_file, answer_file=answer_file, log=log)
    try:
        answer = json.loads(text[text.find("{"):text.rfind("}") + 1])
    except (ValueError, AttributeError) as error:
        path = log if log_root is None else log.relative_to(log_root)
        raise ReviewAnswerError(f"{by}의 답을 읽지 못했습니다(종료 코드 {returncode}). 기록: {path}") from error
    try:
        validate_review_answer(answer, schema)
    except ValueError as error:
        path = log if log_root is None else log.relative_to(log_root)
        raise ReviewAnswerError(f"{by}의 답을 읽지 못했습니다(종료 코드 {returncode}). {error} 기록: {path}") from error
    return answer, model


def ask_two_round(ask, jobs):
    """Send the jobs for both rounds concurrently, returning answers in job order."""
    with ThreadPoolExecutor(len(jobs)) as pool:
        return list(pool.map(ask, jobs))


def same_part_kind(first, second):
    return first.get("part") == second.get("part") and first.get("kind") == second.get("kind")


def merge_verdicts(rounds, matches, *, merge_duplicates=False):
    """Yield observations in first-seen order, with their members and agreement across all rounds."""
    groups = []
    for index, problems in enumerate(rounds):
        for problem in problems:
            for first, by_round in groups:
                if (merge_duplicates or index not in by_round) and matches(first, problem):
                    by_round.setdefault(index, []).append(problem)
                    break
            else:
                groups.append((problem, {index: [problem]}))
    for first, by_round in groups:
        yield first, [p for found in by_round.values() for p in found], len(by_round) == len(rounds)


def strongest_severity(problems):
    return "visible" if any(p.get("severity") == "visible" for p in problems) else "minor"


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
