extends RefCounted
## Which cut a walking or jumping body shows. A motion's `strides` (asset.json) is how far the body goes while each cut is
## on show, in px of its picture; `grounded` is which cuts of a jump stand on the floor. A motion without them goes by time.
## app/src/shared/stride.ts picks the same cuts: tests of both read app/tests/fixtures/stride-cases.json.

# Generated from app/src/shared/strideDefaults.json by npm run addon-versions.
## Seconds from standing to full speed, from full speed to standing, and until a walker that gets nowhere stands.
const SECONDS := {"start":0.08,"stop":0.06,"stuck":0.1}

## How far the walk on show went since its first cut, in px of the picture. Walking backwards takes away.
var px := 0.0
## How many times it started over.
var rounds := 0
var _still := 0.0

func restart() -> void:
	px = 0.0
	rounds += 1
	_still = 0.0

func walk(distance: float) -> void:
	if distance == 0.0:
		return
	if stuck():
		restart()
	px += distance
	_still = 0.0

func wait(seconds: float) -> void:
	_still += seconds

## It walks but gets nowhere: a wall is in the way.
func stuck() -> bool:
	return _still > SECONDS.stuck

## [] when the motion has no usable strides.
static func strides_of(entry: Dictionary, count: int) -> Array:
	var strides: Variant = entry.get("strides")
	if not strides is Array or strides.size() != count \
			or strides.any(func(length: Variant) -> bool: return not (length is int or length is float) or length < 1):
		return []
	return strides

## [] when the motion does not say, or never leaves the floor.
static func grounded_of(entry: Dictionary, count: int) -> Array:
	var grounded: Variant = entry.get("grounded")
	if not grounded is Array or grounded.size() != count or grounded.any(func(on: Variant) -> bool: return not on is bool) \
			or not false in grounded:
		return []
	return grounded

static func walk_cut(strides: Array, distance: float) -> int:
	var left := fposmod(distance, strides.reduce(func(sum: float, length: float) -> float: return sum + length, 0.0))
	for cut in strides.size():
		left -= strides[cut]
		if left < 0.0:
			return cut
	return strides.size() - 1

## The cut a walk is on, counted on from its first: one round of six cuts on, 6.
static func walk_place(strides: Array, distance: float) -> int:
	var total: float = strides.reduce(func(sum: float, length: float) -> float: return sum + length, 0.0)
	return floori(distance / total) * strides.size() + walk_cut(strides, distance)

## fall: the speed downwards. leap: the speed a jump leaves the floor with.
static func air_cut(grounded: Array, fall: float, leap: float) -> int:
	var air := range(grounded.size()).filter(func(cut: int) -> bool: return not grounded[cut])
	return air[clampi(floori((fall + leap) / (2.0 * leap) * air.size()), 0, air.size() - 1)]

## The hero's velocity on the floor one step later. One that turns back stops first.
static func sped_up(velocity: Vector2, wanted: Vector2, speed: float, delta: float) -> Vector2:
	if wanted == Vector2.ZERO or velocity.dot(wanted) < 0.0:
		return velocity.move_toward(Vector2.ZERO, speed / SECONDS.stop * delta)
	return velocity.move_toward(wanted, speed / SECONDS.start * delta)
