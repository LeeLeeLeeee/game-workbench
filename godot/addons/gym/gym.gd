extends Node
## gym autoload (`Gym`). Does nothing unless the game is launched with user args after `--`:
## --gym-mode=<play|replay|run> --gym-item=<item> [--gym-input=<json>] [--gym-out=<path>] [--gym-seed=1234]
## play: records every attempt (F5 = new attempt, window close = last attempt) into the --gym-out session dir.
## replay: plays --gym-input in a window (Space pause, Right one frame, F5 restart); pauses where run would stop.
## With --gym-start-frame=<n> and --fixed-fps 60, replay runs without drawing and opens paused at frame n.
## With --gym-capture=<n,n,...>, replay writes the requested frames as PNGs under --gym-out and quits.
## run: headless; plays --gym-input (or no input), judges, writes a RunResult to the --gym-out file and quits.

const VERSION := "0.2.0"
const FPS := 60
const Overlay := preload("res://addons/gym/overlay.gd")

## Seeded with the gym seed at every item start. Game code uses this (or a seeded RNG) for randomness.
var rng := RandomNumberGenerator.new()

var mode := ""
var item := ""
var gym_seed := 1234
## Saved input name (replay/run), null without input.
var input_name: Variant = null
var input_frames := 0
## Play: number of the current attempt; totals of finished attempts in this session.
var attempt := 1
var totals := {"pass": 0, "fail": 0}
## Item scene root while it runs; frame = physics frames since it started (0-based, the frame being processed).
var scene: Node = null
var frame := 0
var judge := GymJudge.new()

var _out := ""
var _args := {}
## The --gym-input track; empty without input or when it cannot be read.
var _track := {}
var _actions: Array[String] = []
## [action, start, end) ranges: the replayed input, or the recording of the current attempt.
var _presses: Array = []
var _open := {}
var _series := {}
var _stepping := false
var _overlay: Overlay = null
var _seek_frame := -1
var _fixed_replay := false
var _replay_tick := 0
var _window_mode := Window.MODE_WINDOWED
var _capture_frames: Array[int] = []


## Runs after the game nodes each physics frame.
class Evaluator extends Node:
	var on_frame: Callable

	func _physics_process(_delta: float) -> void:
		on_frame.call()


## Autoloads are created before the main scene is instantiated: seeding here makes member initializers and
## _init() of the item scene deterministic too.
func _init() -> void:
	_args = _user_args()
	mode = _args.get("gym-mode", "")
	if mode == "":
		return
	if _args.has("gym-input"):
		_track = _load_input(_args["gym-input"])
	gym_seed = int(_args.get("gym-seed", _track.get("seed", 1234)))
	_seed()


func _ready() -> void:
	set_process(false)
	if mode == "":
		set_physics_process(false)
		set_process_input(false)
		return
	if not (mode in ["play", "replay", "run"]) or (mode == "run" and not _args.has("gym-out")):
		push_error("gym: bad arguments %s" % [_args])
		get_tree().quit(1)
		return
	item = _args.get("gym-item", "")
	_out = _args.get("gym-out", "")
	if _args.has("gym-input") and _track.is_empty():
		get_tree().quit(1)
		return
	Engine.physics_ticks_per_second = FPS
	process_mode = Node.PROCESS_MODE_ALWAYS
	process_physics_priority = -1000
	for a in InputMap.get_actions():
		if not String(a).begins_with("ui_"):
			_actions.append(String(a))
	var evaluator := Evaluator.new()
	evaluator.on_frame = _end_frame
	evaluator.process_physics_priority = 1000
	add_child(evaluator)
	if mode == "play":
		get_tree().set_auto_accept_quit(false)
		# The root Window's own title wins over DisplayServer.window_set_title().
		get_window().title = "입력 기록 중 · %s" % item
	if mode == "replay":
		# Only the replayed track drives the game; Space and the arrows become gym keys.
		for a in _actions:
			InputMap.action_erase_events(a)
		get_window().title = "다시 보기 · %s (지금 코드)" % input_name
		if _args.has("gym-capture"):
			if _out.is_empty():
				push_error("gym: capture needs --gym-out")
				get_tree().quit(1)
				return
			for text in String(_args["gym-capture"]).split(",", false):
				_capture_frames.append(int(text))
			RenderingServer.render_loop_enabled = false
		elif _args.has("gym-start-frame"):
			_fixed_replay = true
			_seek_frame = maxi(0, int(_args["gym-start-frame"]))
			_window_mode = get_window().mode
			get_window().mode = Window.MODE_MINIMIZED
			RenderingServer.render_loop_enabled = false
			set_process(true)
	if mode != "run" and not _args.has("gym-capture"):
		_overlay = Overlay.new()
		add_child(_overlay)
	get_tree().node_added.connect(_on_node_added)
	# The main scene can already be in the tree when autoloads become ready.
	if get_tree().current_scene:
		_start(get_tree().current_scene)


func _user_args() -> Dictionary:
	var out := {}
	for arg in OS.get_cmdline_user_args():
		if not arg.begins_with("--gym-"):
			continue
		var kv := arg.trim_prefix("--").split("=", true, 1)
		out[kv[0]] = kv[1] if kv.size() > 1 else ""
	return out


## Reads a SavedInput or Attempt json; empty on failure.
func _load_input(path: String) -> Dictionary:
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
	if not data is Dictionary:
		push_error("gym: cannot read input %s" % path)
		return {}
	input_name = data.get("name", path.get_file().get_basename())
	input_frames = int(data.get("frames", 0))
	for p in data.get("presses", []):
		_presses.append([String(p[0]), int(p[1]), int(p[2])])
	return data


## A new item scene (F5 or replay restart) starts at frame 0. Other nodes the game adds under root
## (bullets, popups) are not a new start.
func _on_node_added(node: Node) -> void:
	if node != get_tree().current_scene:
		return
	_start(node)


func _seed() -> void:
	seed(gym_seed)
	rng.seed = gym_seed


func _start(node: Node) -> void:
	scene = node
	frame = 0
	_seed()
	judge.clear()
	judge = GymJudge.new()
	_series = {}
	var gym_item := node as GymItem
	if gym_item and gym_item.is_node_ready():
		gym_item.judge(judge)
	elif gym_item:
		gym_item.ready.connect(gym_item.judge.bind(judge), CONNECT_ONE_SHOT)
	# Play too: a key held across F5 counts again only once pressed again, like the replay of this attempt.
	for a in _actions:
		Input.action_release(a)
	if mode == "play":
		_presses = []
		_open = {}
		return
	_apply_presses(0)


## Before the game nodes: record the actions held this frame (play); mark the frame on stderr (run).
func _physics_process(_delta: float) -> void:
	if scene == null or get_tree().paused:
		return
	if mode == "run":
		# The app reads which frame a stderr error happened in from these lines.
		printerr("gym: frame %d" % frame)
		return
	if mode != "play":
		return
	for a in _actions:
		var down := Input.is_action_pressed(a)
		# A tap pressed and released between two frames still drives the game this frame.
		if not down and not _open.has(a) and Input.is_action_just_pressed(a):
			_presses.append([a, frame, frame + 1])
		_record(a, down)


## The fixed clock keeps the same physics delta as a headless run. Pace it only after seeking.
func _process(_delta: float) -> void:
	if not _fixed_replay or _seek_frame >= 0:
		return
	var remaining := int(1000000.0 / FPS) - (Time.get_ticks_usec() - _replay_tick)
	if remaining > 0:
		OS.delay_usec(remaining)
	_replay_tick = Time.get_ticks_usec()


func _record(action: String, down: bool) -> void:
	if down == _open.has(action):
		return
	if down:
		_open[action] = frame
		return
	_presses.append([action, _open[action], frame])
	_open.erase(action)


## After the game nodes: sample gym_state(), judge, then set up the next frame's input.
func _end_frame() -> void:
	if scene == null or get_tree().paused:
		return
	judge.frame_values = _collect_values()
	_append_series(judge.frame_values)
	judge.step(frame)
	frame += 1
	if _capture_frames.has(frame - 1):
		_capture_frame(frame - 1)
		return
	if mode != "play":
		# Pressed between frames, like a real key event, so is_action_just_pressed() is true on the start frame.
		_apply_presses(frame)
	if _stepping:
		_stepping = false
		get_tree().paused = true
	if mode == "run" and _run_done():
		_finish_run()
	elif _seek_frame >= 0:
		var gym_item := scene as GymItem
		var max_frames := gym_item.max_frames if gym_item else 600
		if frame > _seek_frame or frame >= max_frames:
			_seek_frame = -1
			get_tree().paused = true
			RenderingServer.render_loop_enabled = true
			get_window().mode = _window_mode
	elif mode == "replay" and _run_done():
		if _args.has("gym-capture"):
			get_tree().quit()
		else:
			get_tree().paused = true


func _capture_frame(index: int) -> void:
	get_tree().paused = true
	RenderingServer.render_loop_enabled = true
	await RenderingServer.frame_post_draw
	var image := get_viewport().get_texture().get_image()
	if image == null or image.is_empty() or image.save_png(_out.path_join("%d.png" % index)) != OK:
		push_error("gym: could not draw frame %d" % index)
	else:
		_write_json(_out.path_join("%d.json" % index), judge.frame_values)
	_capture_frames.erase(index)
	if _capture_frames.is_empty() or _run_done():
		get_tree().quit()
		return
	RenderingServer.render_loop_enabled = false
	_apply_presses(frame)
	get_tree().paused = false


func _collect_values() -> Dictionary:
	var values := {}
	for actor in get_tree().get_nodes_in_group("gym_actor"):
		if actor.has_method("gym_state"):
			values.merge(actor.call("gym_state"), true)
	return values


func _append_series(values: Dictionary) -> void:
	for name in values:
		if _series.has(name):
			continue
		var column := []
		column.resize(frame)
		_series[name] = column
	for name in _series:
		_series[name].append(values.get(name))


func _apply_presses(f: int) -> void:
	for p in _presses:
		if p[2] == f:
			Input.action_release(p[0])
	for p in _presses:
		if p[1] == f:
			Input.action_press(p[0])


## max(input frames, judgeFrame + 10), capped by max_frames; without input: judged + 10 or max_frames.
func _run_done() -> bool:
	var gym_item := scene as GymItem
	var max_frames := gym_item.max_frames if gym_item else 600
	var uses_input := gym_item.uses_input if gym_item else true
	if frame >= max_frames:
		return true
	if uses_input and frame < input_frames:
		return false
	if judge.has_open_window():
		return false
	var decided := judge.judge_frame()
	if decided >= 0:
		return frame > decided + 10
	return uses_input


func _finish_run() -> void:
	judge.close(frame - 1)
	var failed := judge.verdict() == "fail"
	var reason: Variant = judge.reason()
	var result := {
		"version": 1,
		"item": item,
		"input": input_name,
		"seed": gym_seed,
		"frames": frame,
		"verdict": judge.verdict(),
		"judgeFrame": _frame_or_null(judge.judge_frame()),
		"reason": reason,
		"failedFrame": _frame_or_null(judge.judge_frame()) if failed else null,
		"expected": judge.expected() if failed else null,
		"actual": reason.values if failed else null,
		"snapshotPath": null,
		"series": {"values": _series, "presses": _presses},
	}
	scene = null
	# Errors on stderr after this line came after the result (quit-time engine noise), not from the run.
	printerr("gym: result")
	get_tree().quit(0 if _write_json(_out, result) else 1)


## Play: writes attempt-<n>.json for the current attempt when it has at least one frame and, for an item that
## uses input, at least one press (a window closed right away is no attempt).
func _end_attempt() -> void:
	if scene == null or frame < 1:
		return
	var gym_item := scene as GymItem
	var uses_input := gym_item.uses_input if gym_item else true
	if uses_input and _presses.is_empty() and _open.is_empty():
		return
	for a in _open:
		_presses.append([a, _open[a], frame])
	_open = {}
	var verdict := judge.verdict()
	if totals.has(verdict):
		totals[verdict] += 1
	var data := {
		"version": 1,
		"item": item,
		"fps": FPS,
		"seed": gym_seed,
		"frames": frame,
		"actions": _actions,
		"presses": _presses,
		"attempt": attempt,
		"session": _out.trim_suffix("/").get_file(),
		"lengthSec": snappedf(frame / float(FPS), 0.1),
		"verdict": verdict,
		"judgeFrame": _frame_or_null(judge.judge_frame()),
		"reason": judge.reason(),
	}
	if _out != "":
		_write_json(_out.path_join("attempt-%d.json" % attempt), data)
	attempt += 1
	scene = null


func _frame_or_null(f: int) -> Variant:
	return null if f < 0 else f


func _write_json(path: String, data: Dictionary) -> bool:
	DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		push_error("gym: cannot write %s" % path)
		return false
	f.store_string(JSON.stringify(data, "  ", false))
	f.close()
	return true


func _input(event: InputEvent) -> void:
	if _seek_frame >= 0 or _args.has("gym-capture"):
		return
	var key := event as InputEventKey
	if key == null or not key.pressed or key.echo:
		return
	if key.keycode == KEY_F5:
		_restart()
	elif key.keycode == KEY_F1 and _overlay:
		_overlay.toggle_panel()
	elif mode == "replay" and key.keycode == KEY_SPACE:
		get_tree().paused = not get_tree().paused
	elif mode == "replay" and key.keycode == KEY_RIGHT and get_tree().paused:
		_stepping = true
		get_tree().paused = false
	else:
		return
	get_viewport().set_input_as_handled()


## F5: play ends the attempt (new attempt); replay starts over.
func _restart() -> void:
	if mode == "play":
		_end_attempt()
	scene = null
	get_tree().paused = false
	# reload_current_scene() instantiates the scene right away (member initializers, _init()).
	_seed()
	get_tree().reload_current_scene()


func _exit_tree() -> void:
	judge.clear()


func _notification(what: int) -> void:
	if what != NOTIFICATION_WM_CLOSE_REQUEST or mode != "play":
		return
	_end_attempt()
	get_tree().quit()
