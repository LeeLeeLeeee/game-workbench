extends Node
## A room's music (map.json `music`: {sound, volume}). There is one of these for the whole game, outside the rooms: the next
## room with the same music goes on with it, and one with another, or none, fades it out.
## Its ambience (map.json `ambience`, the same values) is a second one of these, which goes on whatever the music does.

const Assets = preload("assets.gd")
const META := &"workbench_room_music"
const AMBIENCE := &"workbench_room_ambience"
const CHANGE_SECONDS := 0.5

var id := ""
var player: AudioStreamPlayer
var _room: WeakRef
var _alone := 0.0
var _fade: Tween

## A room without music in a game that has had none leaves the game as it is.
static func enter(room: Node, music: Variant, meta := META) -> void:
	var root := room.get_tree().root
	var box: Variant = root.get_meta(meta) if root.has_meta(meta) else null
	if not is_instance_valid(box):
		if not music is Dictionary:
			return
		box = new()
		box.name = String(meta).to_pascal_case()
		root.set_meta(meta, box)
		root.add_child.call_deferred(box) # The root is still setting up the room.
	box._room = weakref(room)
	box._alone = 0.0
	if box.is_inside_tree():
		box.change(music)
	else:
		box.ready.connect(box.change.bind(music), CONNECT_ONE_SHOT)

## Returning to the title also silences any tracks still fading between rooms.
static func stop(room: Node) -> void:
	var root := room.get_tree().root
	for meta: StringName in [META, AMBIENCE]:
		if root.has_meta(meta):
			root.get_meta(meta).queue_free()
			root.remove_meta(meta)

func _init() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS # The end screen pauses the game.

func change(music: Variant) -> void:
	var next: String = str(music.get("sound", "")) if music is Dictionary else ""
	var volume: float = clampf(float(music.get("volume", 0)) / 100.0, 0.0, 1.0) if next != "" else 0.0
	if next == id:
		if player != null:
			_fade_to(volume)
		return
	id = next
	if player != null:
		var old := player
		player = null
		if _fade != null:
			_fade.kill()
		var out := create_tween()
		out.tween_property(old, "volume_linear", 0.0, CHANGE_SECONDS)
		out.tween_callback(old.queue_free)
	if next == "":
		return
	var files: Array = Assets.sound(next).get("files", [])
	if files.is_empty() or files[0] == null:
		push_warning("소리 없음 · " + next)
		return
	player = AudioStreamPlayer.new()
	player.stream = looped(files[0])
	player.volume_linear = volume
	add_child(player)
	player.play()

func _fade_to(volume: float) -> void:
	if _fade != null:
		_fade.kill()
	_fade = create_tween()
	_fade.tween_property(player, "volume_linear", volume, CHANGE_SECONDS)

## Godot imports files that play once. A copy, so the same file on a skill still does.
static func looped(stream: AudioStream) -> AudioStream:
	var copy: AudioStream = stream.duplicate()
	if copy is AudioStreamWAV:
		copy.loop_mode = AudioStreamWAV.LOOP_FORWARD
		copy.loop_begin = 0
		# Of a file in Godot's usual compression (QOA) the very last sample is not there: looping over it clicks.
		copy.loop_end = roundi(copy.get_length() * copy.mix_rate) - (1 if copy.format == AudioStreamWAV.FORMAT_QOA else 0)
	elif copy is AudioStreamOggVorbis:
		copy.loop = true
	return copy

## Between two rooms there is none for a moment. A game that went on to a screen of its own has left its music.
func _process(delta: float) -> void:
	if id == "" or _room == null:
		return
	var room: Variant = _room.get_ref()
	if room != null and room.is_inside_tree():
		_alone = 0.0
		return
	_alone += minf(delta, 0.05)
	if _alone > CHANGE_SECONDS:
		change(null)
