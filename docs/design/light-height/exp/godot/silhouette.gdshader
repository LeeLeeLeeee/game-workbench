shader_type canvas_item;
// Draws the parts of the actor that something in front of it has covered.
uniform sampler2D screen_tex : hint_screen_texture, filter_nearest;
uniform bool outline_only = false;
uniform vec4 tint : source_color = vec4(0.78, 0.82, 0.91, 0.6);

void fragment() {
	vec4 own = texture(TEXTURE, UV);
	if (own.a < 0.5) discard;
	vec3 shown = texture(screen_tex, SCREEN_UV).rgb;
	if (distance(shown, own.rgb) < 0.02) discard;
	if (outline_only) {
		vec2 p = TEXTURE_PIXEL_SIZE;
		float edge = texture(TEXTURE, UV + vec2(p.x, 0)).a * texture(TEXTURE, UV - vec2(p.x, 0)).a
			* texture(TEXTURE, UV + vec2(0, p.y)).a * texture(TEXTURE, UV - vec2(0, p.y)).a;
		if (edge > 0.5) discard;
		COLOR = vec4(tint.rgb, 1.0);
	} else {
		COLOR = tint;
	}
}
