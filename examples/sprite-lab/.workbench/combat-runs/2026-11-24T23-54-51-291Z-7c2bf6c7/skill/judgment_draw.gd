extends RefCounted

static func shape(canvas: Node2D, box: Dictionary, title: String, color: Color, width: float, size: int, world := false):
	var origin: Vector2
	if box.kind == "circle":
		var center := Vector2(box.x, box.y)
		origin = canvas.to_local(center) if world else center
		canvas.draw_arc(origin, box.radius, 0, TAU, 48, color, width)
		origin.y -= box.radius
	else:
		var points := PackedVector2Array()
		for p in box.corners:
			var corner := Vector2(p.x, p.y)
			points.append(canvas.to_local(corner) if world else corner)
		origin = points[0]
		points.append(origin)
		canvas.draw_polyline(points, color, width, true)
	if not title.is_empty():
		canvas.draw_string(ThemeDB.fallback_font, origin - Vector2(0, 2), title, HORIZONTAL_ALIGNMENT_LEFT, -1, size, color)

static func cross_at(canvas: Node2D, p: Vector2, radius: float, width: float):
	canvas.draw_line(p - Vector2(radius, 0), p + Vector2(radius, 0), Color.WHITE, width)
	canvas.draw_line(p - Vector2(0, radius), p + Vector2(0, radius), Color.WHITE, width)
