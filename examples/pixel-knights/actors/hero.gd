extends CharacterBody2D
## Platformer hero. Reads input through actions only (gym records and replays them).

const SPEED := 90.0
## px/s added every physics frame (velocity_y climbs +20 per frame while falling).
const GRAVITY_STEP := 20.0
const JUMP_VELOCITY := -280.0
## Jump still allowed this many frames after leaving the floor. Bug: too small for the design (5).
const COYOTE_FRAMES := 3

var frames_since_floor := 0
## velocity.y the hero actually moved with this frame.
var velocity_y := 0.0


func _physics_process(_delta: float) -> void:
	move_and_slide()
	velocity_y = velocity.y
	frames_since_floor = 0 if is_on_floor() else frames_since_floor + 1
	# Velocity for the next frame.
	velocity.y += GRAVITY_STEP
	if Input.is_action_just_pressed("jump") and frames_since_floor <= COYOTE_FRAMES:
		velocity.y = JUMP_VELOCITY
	velocity.x = Input.get_axis("move_left", "move_right") * SPEED


func gym_state() -> Dictionary:
	return {"is_on_floor": is_on_floor(), "velocity_y": velocity_y, "frames_since_floor": frames_since_floor}
