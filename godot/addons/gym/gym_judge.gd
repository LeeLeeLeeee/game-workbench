class_name GymJudge
extends RefCounted
## Helpers for GymItem.judge(): "언제 / 몇 프레임 안에 / 무엇이 참".
## The Gym autoload evaluates expectations once per physics frame, after the game nodes.

## Merged gym_state() values of the current frame (set by the Gym autoload).
var frame_values: Dictionary = {}

var _expectations: Array[Dictionary] = []
var _reads: Dictionary = {}
var _logging := false


## The FIRST frame `when` is true opens a window; passes at the first later frame (up to `frames`) where `then` is true.
func expect_within(when: Callable, frames: int, then: Callable) -> void:
	_expectations.append({
		"when": when, "frames": frames, "then": then,
		"when_frame": -1, "verdict": "", "judge_frame": -1, "values": {},
	})


## All declared keys are read on the deciding frame, including missing ones (null).
## Rules: {"op": "<", "value": 0} or an inclusive range {"min": 0, "max": 5}.
func expect_values_within(when: Callable, frames: int, expected: Dictionary) -> void:
	_expectations.append({
		"when": when, "frames": frames, "expected": expected.duplicate(true),
		"when_frame": -1, "verdict": "", "judge_frame": -1, "values": {},
	})


func _check_values(expected: Dictionary) -> bool:
	var ok := true
	for key in expected:
		var actual: Variant = value(String(key))
		if not _matches(actual, expected[key]):
			ok = false
	return ok


func _matches(actual: Variant, rule: Dictionary) -> bool:
	if actual == null:
		return false
	var target: Variant = rule.get("value")
	match rule.get("op", ""):
		"==": return actual == target
		"!=": return actual != target
	if not (actual is int or actual is float):
		return false
	match rule.get("op", ""):
		"<": return actual < target
		"<=": return actual <= target
		">": return actual > target
		">=": return actual >= target
		"": return (rule.has("min") or rule.has("max")) and (not rule.has("min") or actual >= rule.min) and (not rule.has("max") or actual <= rule.max)
	return false


## Action was pressed this frame.
func pressed(action: StringName) -> bool:
	return Input.is_action_just_pressed(action)


## Action is held this frame.
func held(action: StringName) -> bool:
	return Input.is_action_pressed(action)


## Current frame value from gym_state(); reads inside `then` are kept for the reason.
func value(name: String) -> Variant:
	var v: Variant = frame_values.get(name)
	if _logging:
		_reads[name] = v
	return v


## Drops the expectations: their lambdas capture this judge (a reference cycle that would leak).
func clear() -> void:
	_expectations.clear()


func has_expectations() -> bool:
	return not _expectations.is_empty()


func step(frame: int) -> void:
	for e in _expectations:
		_step_one(e, frame)


func _step_one(e: Dictionary, frame: int) -> void:
	if e.verdict != "":
		return
	if e.when_frame < 0:
		if e.when.call():
			e.when_frame = frame
		return
	_reads = {}
	_logging = true
	var ok: bool = _check_values(e.expected) if e.has("expected") else e.then.call()
	_logging = false
	# Each expectation keeps its own last reads: close() may fail several open windows at once.
	e.values = _reads
	if ok:
		_resolve(e, "pass", frame)
		return
	if frame >= e.when_frame + e.frames:
		_resolve(e, "fail", frame)


func _resolve(e: Dictionary, verdict: String, frame: int) -> void:
	e.verdict = verdict
	e.judge_frame = frame


## A window opened and is still waiting for `then`.
func has_open_window() -> bool:
	for e in _expectations:
		if e.when_frame >= 0 and e.verdict == "":
			return true
	return false


## End of a capped run: open windows fail on the last frame.
func close(last_frame: int) -> void:
	for e in _expectations:
		if e.when_frame >= 0 and e.verdict == "":
			if e.has("expected"):
				for key in e.expected:
					e.values[String(key)] = frame_values.get(String(key))
			_resolve(e, "fail", last_frame)


## pass | fail | not_triggered | no_judge
func verdict() -> String:
	if _expectations.is_empty():
		return "no_judge"
	if _deciding() == null:
		return "not_triggered"
	return _deciding().verdict


## Expectation whose result is the overall verdict: the earliest fail, else the last pass when all passed.
func _deciding() -> Variant:
	var last: Variant = null
	for e in _expectations:
		if e.verdict == "fail" and (last == null or e.judge_frame < last.judge_frame):
			last = e
	if last != null:
		return last
	for e in _expectations:
		if e.verdict != "pass":
			return null
		if last == null or e.judge_frame > last.judge_frame:
			last = e
	return last


## Frame of the overall verdict, -1 while undecided.
func judge_frame() -> int:
	var e: Variant = _deciding()
	return -1 if e == null else e.judge_frame


## Declared comparisons for the deciding expectation, or null.
func expected() -> Variant:
	var e: Variant = _deciding()
	return null if e == null else e.get("expected")


## Reason JSON object, or null while undecided.
func reason() -> Variant:
	var e: Variant = _deciding()
	if e == null:
		return null
	return {"whenFrame": e.when_frame, "within": e.frames, "judgeFrame": e.judge_frame, "values": e.values}
