extends CanvasLayer
## Godot window overlay for play/replay (design: Play.dc.html). Achromatic, built in code, drawn at screen pixels.
## Reads the Gym autoload (its parent) every frame.

const WHITE := Color("#ffffff")
const FOG := Color("#a3a3a3")
const PEARL := Color("#d4d4d5")
const GRAPHITE := Color("#262626")
const SLATE := Color("#525252")
const SCRIM := Color(0, 0, 0, 0.78)

var _gym: Variant
var _ui := SystemFont.new()
var _mono := SystemFont.new()
var _root := Control.new()
var _panel := PanelContainer.new()
var _title := Label.new()
var _expect_row: Control
var _expect: Label
var _frame_line: Label
var _values := GridContainer.new()
var _value_labels := {}
var _bottom_divider: Control
var _result_row: Control
var _badge: PanelContainer
var _badge_text: Label
var _result_frame: Label
var _totals_row: Control
var _totals: Label
var _judge_line: Label


func _ready() -> void:
	layer = 128
	_gym = get_parent()
	_ui.font_names = ["Inter", "Apple SD Gothic Neo", "Noto Sans KR", "sans-serif"]
	_mono.font_names = ["SF Mono", "Menlo", "monospace"]
	_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	# Glyphs are rasterised for the stretched size; the project's nearest filter drops strokes when scaled back.
	_root.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
	add_child(_root)
	_build_panel()
	_build_keys()


func toggle_panel() -> void:
	_panel.visible = not _panel.visible


func _build_panel() -> void:
	_panel.add_theme_stylebox_override("panel", _box(SCRIM, GRAPHITE, 8, 18, 16))
	_panel.custom_minimum_size.x = 400
	_panel.position = Vector2(24, 24)
	_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_root.add_child(_panel)
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 10)
	_panel.add_child(box)

	var play: bool = _gym.mode == "play"
	var header := HBoxContainer.new()
	header.add_theme_constant_override("separation", 0)
	header.add_child(_label("GYM · " if play else "다시 보기 · ", 12, FOG))
	header.add_child(_label(_gym.item if play else str(_gym.input_name), 12, FOG, true))
	_style(_title, 12, FOG)
	_title.text = "" if play else " (지금 코드)"
	header.add_child(_title)
	box.add_child(header)

	if play:
		_expect = _label("", 13, WHITE)
		_expect.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_expect.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_expect_row = _row("기대", [_expect])
		box.add_child(_expect_row)
	else:
		_frame_line = _label("", 13, WHITE)
		box.add_child(_frame_line)

	box.add_child(_divider())
	_values.columns = 2
	_values.add_theme_constant_override("h_separation", 24)
	_values.add_theme_constant_override("v_separation", 2)
	box.add_child(_values)
	_bottom_divider = _divider()
	box.add_child(_bottom_divider)

	if play:
		# Mode-specific nodes are created only when used, so none is left outside the tree.
		_badge = PanelContainer.new()
		_badge_text = _label("", 12, WHITE)
		_badge.add_child(_badge_text)
		_result_frame = _label("", 13, WHITE)
		_result_row = _row("이번 시도", [_badge, _result_frame])
		box.add_child(_result_row)
		_totals = _label("", 13, WHITE)
		_totals_row = _row("지금까지", [_totals])
		box.add_child(_totals_row)
	else:
		_judge_line = _label("", 13, WHITE)
		box.add_child(_judge_line)


func _build_keys() -> void:
	var pill := PanelContainer.new()
	pill.add_theme_stylebox_override("panel", _box(SCRIM, Color.TRANSPARENT, 18, 16, 8))
	pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
	pill.anchor_top = 1
	pill.anchor_bottom = 1
	pill.grow_vertical = Control.GROW_DIRECTION_BEGIN
	pill.offset_left = 24
	pill.offset_top = -20
	pill.offset_bottom = -20
	_root.add_child(pill)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 16)
	pill.add_child(row)
	if _gym.mode == "play":
		row.add_child(_key_hint("F5", "처음부터 (새 시도)"))
		row.add_child(_key_hint("F1", "값 숨기기"))
		row.add_child(_label("창을 닫으면 앱에서 시도를 저장합니다", 12, FOG))
		return
	row.add_child(_key_hint("Space", "멈춤·재생"))
	row.add_child(_key_hint("→", "한 프레임"))
	row.add_child(_key_hint("F5", "처음부터"))
	row.add_child(_label("창을 닫으면 앱으로 돌아갑니다", 12, FOG))


func _process(_delta: float) -> void:
	# Undo the game's stretch so the overlay keeps its pixel sizes.
	var s := get_viewport().get_final_transform().get_scale()
	scale = Vector2.ONE / s
	_root.size = get_viewport().get_visible_rect().size * s
	if _gym.scene == null:
		return
	_update_values(_gym.judge.frame_values)
	if _gym.mode == "play":
		_update_play()
	else:
		_update_replay()
	_panel.reset_size()


func _update_values(values: Dictionary) -> void:
	for name in values:
		if not _value_labels.has(name):
			var key := _label(str(name), 13, FOG, true)
			key.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var value := _label("", 13, WHITE, true)
			value.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			_values.add_child(key)
			_values.add_child(value)
			_value_labels[name] = value
		_value_labels[name].text = _format(values[name])


func _update_play() -> void:
	var judge: GymJudge = _gym.judge
	var has_judge := judge.has_expectations()
	var expect: Variant = _gym.scene.get("expect")
	_title.text = " · 시도 %d" % _gym.attempt
	_expect.text = "%s%s" % [expect if expect else "", "" if has_judge else " (눈으로 확인)"]
	_expect_row.visible = expect != null and expect != ""
	var verdict := judge.verdict()
	var judged := verdict == "pass" or verdict == "fail"
	_bottom_divider.visible = has_judge
	_totals_row.visible = has_judge
	_result_row.visible = has_judge and judged
	var passes: int = _gym.totals["pass"] + (1 if verdict == "pass" else 0)
	var fails: int = _gym.totals["fail"] + (1 if verdict == "fail" else 0)
	_totals.text = "통과 %d · 실패 %d" % [passes, fails]
	if not judged:
		return
	var fail := verdict == "fail"
	_badge_text.text = "실패" if fail else "통과"
	_badge_text.add_theme_color_override("font_color", Color.BLACK if fail else FOG)
	_badge.add_theme_stylebox_override("panel", _badge_box(WHITE if fail else GRAPHITE))
	_result_frame.text = "프레임 %d" % judge.judge_frame()


func _update_replay() -> void:
	var judge: GymJudge = _gym.judge
	_frame_line.text = "프레임 %d / %d" % [maxi(_gym.frame - 1, 0), _gym.input_frames]
	var verdict := judge.verdict()
	var judged := verdict == "pass" or verdict == "fail"
	_bottom_divider.visible = judged
	_judge_line.visible = judged
	if judged:
		_judge_line.text = "판정 %d · %s" % [judge.judge_frame(), "통과" if verdict == "pass" else "실패"]


## Floats show a sign like the app (+160, −280); ints and bools as they are.
func _format(v: Variant) -> String:
	if not v is float:
		return str(v)
	var r := snappedf(v, 0.1)
	var digits := str(int(absf(r))) if r == roundf(r) else str(absf(r))
	if r > 0:
		return "+" + digits
	if r < 0:
		return "−" + digits
	return "0"


func _row(caption: String, content: Array) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	var label := _label(caption, 12, FOG)
	label.custom_minimum_size.x = 56
	row.add_child(label)
	for c in content:
		row.add_child(c)
	return row


func _divider() -> ColorRect:
	var line := ColorRect.new()
	line.color = GRAPHITE
	line.custom_minimum_size.y = 1
	line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return line


func _key_hint(key: String, text: String) -> HBoxContainer:
	var hint := HBoxContainer.new()
	hint.add_theme_constant_override("separation", 6)
	var cap := PanelContainer.new()
	cap.add_theme_stylebox_override("panel", _box(Color.TRANSPARENT, SLATE, 4, 5, 0))
	cap.custom_minimum_size = Vector2(20, 20)
	var label := _label(key, 12, PEARL, true)
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	cap.add_child(label)
	hint.add_child(cap)
	hint.add_child(_label(text, 13, WHITE))
	return hint


func _label(text: String, size: int, color: Color, mono := false) -> Label:
	var label := Label.new()
	_style(label, size, color, mono)
	label.text = text
	return label


func _style(label: Label, size: int, color: Color, mono := false) -> void:
	label.add_theme_font_override("font", _mono if mono else _ui)
	label.add_theme_font_size_override("font_size", size)
	label.add_theme_color_override("font_color", color)
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE


func _box(bg: Color, border: Color, radius: int, pad_x: int, pad_y: int) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = bg
	box.border_color = border
	box.set_border_width_all(1 if border.a > 0 else 0)
	box.set_corner_radius_all(radius)
	box.content_margin_left = pad_x
	box.content_margin_right = pad_x
	box.content_margin_top = pad_y
	box.content_margin_bottom = pad_y
	return box


## Status badge: attention (white fill) for 실패, done (dark fill) for 통과; 22px tall.
func _badge_box(fill: Color) -> StyleBoxFlat:
	return _box(fill, fill, 11, 9, 2)
