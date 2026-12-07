extends Control

var clock := 0.0
const FIREFLIES := [
	Vector3(38, 248, 0.4), Vector3(75, 348, 2.4), Vector3(142, 290, 4.0),
	Vector3(176, 327, 1.5), Vector3(249, 304, 3.2), Vector3(292, 249, 0.7),
	Vector3(321, 374, 2.8), Vector3(362, 318, 4.9), Vector3(109, 379, 1.0),
]

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func _process(delta: float) -> void:
	clock = fmod(clock + delta, TAU * 20.0)
	queue_redraw()

func _draw() -> void:
	for firefly in FIREFLIES:
		var pulse: float = sin(clock + firefly.z) * 0.25 + 0.48
		var point := Vector2(firefly.x + cos(clock * 0.35 + firefly.z) * 18.0, firefly.y + sin(clock * 0.5 + firefly.z) * 13.0)
		draw_circle(point, 5.0, Color(1.0, 0.68, 0.31, pulse * 0.15), true, -1.0, true)
		draw_circle(point, 1.6, Color(1.0, 0.82, 0.56, pulse), true, -1.0, true)
