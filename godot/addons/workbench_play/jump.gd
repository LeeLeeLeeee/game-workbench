extends RefCounted
## When a press leaves the floor, how high it goes and how a let-go key cuts it short, from the hero's `jump`
## (character_settings.gd). With none of its values set a body jumps as it always did.
## app/src/shared/jump.ts plays the same rule: tests of both read app/tests/fixtures/jump-cases.json.

# Generated from app/src/shared/jumpDefaults.json by npm run addon-versions.
## The usual jump, the fastest fall in cells a second, and how far a let-go jump still rises, in cells.
const DEFAULTS := {"cells":3.25,"riseMs":400,"fallCells":20,"restCells":0.25}
## Frame times add up to a hair more than they should.
const HAIR_MS := 0.1

## Still jumps this long after walking off a ledge; 0: not at all.
var late_ms := 0.0
## A press this long before landing still jumps; 0: not at all.
var early_ms := 0.0
## The lowest jump, for a key let go at once; 0: always the whole jump.
var low_cells := 0.0
## Reaches its height at any frame rate. Only for a hero with a height or a time of its own, so older games jump as they did.
var exact := false

var _air_ms := 0.0
var _asked_ms := INF

func set_up(values: Dictionary) -> void:
	late_ms = values.get("lateMs", 0.0)
	early_ms = values.get("earlyMs", 0.0)
	low_cells = values.get("lowCells", 0.0)
	exact = values.has("cells") or values.has("riseMs")

## Whether this step leaves the floor. jumped: it is in the air because it jumped.
func starts(pressed: bool, on_floor: bool, jumped: bool, ms: float) -> bool:
	_asked_ms = 0.0 if pressed else _asked_ms + ms
	_air_ms = 0.0 if on_floor else _air_ms + ms
	var result := false
	if on_floor:
		result = pressed or early_ms > 0.0 and _asked_ms <= early_ms + HAIR_MS
	elif pressed and not jumped:
		result = late_ms > 0.0 and _air_ms <= late_ms + HAIR_MS
	if result or on_floor:
		forget()
	return result

## A press before landing no longer counts.
func forget() -> void:
	_asked_ms = INF

## The speed downwards left when the key is let go, risen cells above where it jumped. gravity and cell in px.
func let_go(fall: float, risen: float, cells: float, gravity: float, cell: float) -> float:
	if low_cells == 0.0 or fall >= 0.0:
		return fall
	return maxf(fall, -sqrt(2.0 * gravity * maxf(minf(low_cells, cells) - risen, DEFAULTS.restCells) * cell))
