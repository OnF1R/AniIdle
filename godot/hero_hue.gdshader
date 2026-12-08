shader_type canvas_item;

uniform float angle = 0.0;

void fragment() {
	vec3 axis = vec3(0.57735027);
	vec3 rgb = COLOR.rgb;
	COLOR.rgb = clamp(rgb * cos(angle) + cross(axis, rgb) * sin(angle)
		+ axis * dot(axis, rgb) * (1.0 - cos(angle)), vec3(0.0), vec3(1.0));
}
