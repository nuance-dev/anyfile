class_name Player
extends CharacterBody2D
## Runs, jumps, and forgives you if you jump a little late.

signal died(where: Vector2)

@export var speed := 220.0
@export_range(100, 800) var jump_force := 420.0

const COYOTE_TIME := 0.12

var _since_floor := 0.0

@onready var sprite: AnimatedSprite2D = $Sprite


func _physics_process(delta: float) -> void:
	_since_floor = 0.0 if is_on_floor() else _since_floor + delta
	velocity += get_gravity() * delta

	if Input.is_action_just_pressed("jump") and _since_floor < COYOTE_TIME:
		velocity.y = -jump_force
		_since_floor = COYOTE_TIME

	var direction := Input.get_axis("left", "right")
	velocity.x = move_toward(velocity.x, direction * speed, speed * 8 * delta)

	if direction:
		sprite.flip_h = direction < 0
	sprite.play("run" if direction else "idle")
	move_and_slide()

	if position.y > 2000:
		died.emit(position)
		queue_free()
