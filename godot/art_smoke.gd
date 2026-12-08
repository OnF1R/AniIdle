extends SceneTree

const Game = preload("res://game_state.gd")
const SAVE := "user://test-art-native.json"
var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("run")

func check(ok: bool, label: String) -> void:
	if not ok:
		failures.append(label)
		push_error(label)

func mouse(at: Vector2, down: bool) -> void:
	var event := InputEventMouseButton.new()
	event.button_index = MOUSE_BUTTON_LEFT
	event.pressed = down
	event.position = at
	event.global_position = at
	root.push_input(event,true)

func actor(scene: Control,id: String) -> TextureRect:
	for item in scene.street_actors:
		if item.id == id: return item.sprite
	return null

func run() -> void:
	DirAccess.remove_absolute(SAVE)
	var model = Game.new(SAVE)
	model.configure_hero("Астра","female","long","dusk")
	check(not model.set_hero_costume("festival"),"Festival outfit gated by atelier")
	check(not model.set_resident_costume("mira","festival"),"Locked resident cannot be changed")
	model.state.flags["chapter.1.road_cleared"] = true
	model.state.resources.merge({"coin":500,"wood":100,"cloth":5},true)
	check(model.build("cafe") and model.build("atelier"),"Restore the café and atelier")
	model.state.inventory.merge({"gear.rusty_sword":1,"gear.red_scarf":1},true)
	check(model.equip("weapon","gear.rusty_sword") and model.equip("accessory","gear.red_scarf"),"Equip separable layers")
	var stats: Dictionary = model.hero_stats(model.state)
	var gear: Dictionary = model.state.equipment.duplicate()
	check(model.set_hero_costume("festival") and model.set_resident_costume("mira","festival"),"Change hero and Mira independently")
	check(model.hero_stats(model.state) == stats and model.state.equipment == gear,"Costume leaves stats and equipment untouched")
	check(model.save(),"Save both costumes")
	model = Game.new(SAVE)
	var scene = load("res://main.tscn").instantiate()
	scene.game = model
	root.add_child(scene)
	scene.set_process(false)
	await process_frame
	var hero := actor(scene,"hero")
	var mira := actor(scene,"mira")
	check(hero != null and hero.texture.resource_path.ends_with("weaver-festival.webp"),"Street uses hero festival art after reopening")
	check(hero != null and hero.get_child_count() == 2,"Weapon and accessory stay independent art layers")
	check(mira != null and mira.texture.resource_path.ends_with("mira-festival.webp"),"Street uses Mira’s festival art after reopening")
	check(actor(scene,"ruda") == null,"Locked resident not placed on the street")
	if mira != null:
		var point := mira.get_global_rect().get_center()
		mouse(point,true)
		mouse(point,false)
		await process_frame
		check(scene.mode == "character" and scene.selected_character == "mira","Tap on actual street sprite opens Mira")
	scene.show_hero()
	var supported := false
	for child in scene.page.get_children():
		if child is TextureRect and child.texture.resource_path.ends_with("weaver-festival.webp"):
			supported = child.get_child_count() == 2
	check(supported,"Hero portrait uses the same outfit and equipment layers")
	scene.free()
	DirAccess.remove_absolute(SAVE)
	if failures.is_empty():
		print("PASS: original street assets, clickable resident, layered equipment, costumes persist without stats changes")
	quit(0 if failures.is_empty() else 1)
