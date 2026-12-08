extends SceneTree

const Game = preload("res://game_state.gd")
const SAVE := "user://test-arrival-native.json"
var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("run")

func check(ok: bool, label: String) -> void:
	if not ok:
		failures.append(label)
		push_error(label)

func controls(node: Node, klass: String) -> Array:
	var result := []
	for child in node.get_children():
		if child.is_class(klass):
			result.append(child)
		result.append_array(controls(child,klass))
	return result

func has_texture(node: Node, suffix: String) -> bool:
	for layer in controls(node,"TextureRect"):
		if layer.texture and layer.texture.resource_path.ends_with(suffix):
			return true
	return false

func click(node: Node, title: String) -> void:
	for control in controls(node,"Button"):
		if control.text == title:
			check(not control.disabled,"Enabled: "+title)
			control.pressed.emit()
			return
	check(false,"Missing: "+title)

func run() -> void:
	DirAccess.remove_absolute(SAVE)
	var scene = load("res://main.tscn").instantiate()
	scene.game = Game.new(SAVE)
	root.add_child(scene)
	await process_frame
	check(scene.mode == "appearance","Clean launch opens hero creation")
	if scene.mode == "appearance":
		var fields := controls(scene,"LineEdit")
		var choices := controls(scene,"OptionButton")
		fields[0].text = "Астра"
		fields[0].text_changed.emit("Астра")
		choices[0].select(1)
		choices[1].select(1)
		choices[1].item_selected.emit(1)
		check(has_texture(scene,"weaver-walk.webp"),"Long hair updates portrait preview")
		choices[2].select(2)
		click(scene,"Войти в деревню")
	check(scene.mode == "town","Confirmed arrival reaches village")
	scene.free()
	var model = Game.new(SAVE)
	check(model.state.hero.name == "Астра" and model.state.hero.gender == "female" and model.state.hero.appearance.get("hair") == "long" and model.state.hero.appearance.get("color") == "dusk","Appearance and name persist")
	check(model.start_run("route.old_road"),"First expedition starts")
	model.advance(int(model.state.lastUtc)+12)
	check(model.claim(),"First expedition unlock flag")
	check(model.equip("weapon","gear.rusty_sword"),"Equip original expedition weapon")
	model.state.inventory["gear.red_scarf"] = 1
	check(model.equip("accessory","gear.red_scarf"),"Equip original accessory")
	model.state.erase("created")
	check(model.save(),"Write legacy native save without creation marker")
	model = Game.new(SAVE)
	scene = load("res://main.tscn").instantiate()
	scene.game = model
	root.add_child(scene)
	await process_frame
	check(scene.mode == "town","Legacy native save resumes without creation")
	scene.show_hero()
	check(has_texture(scene,"weaver-walk.webp") and has_texture(scene,"gear-blade.webp") and has_texture(scene,"gear-scarf.webp"),"Hero shows persisted appearance and equipped art")
	scene.show_town()
	click(scene,"◆  Кафе у дороги")
	check(scene.mode == "building","Street café opens its building")
	click(scene,"Восстановить")
	check(model.state.buildings.cafe.built and model.state.characters.mira.unlocked,"Street restoration recruits Mira")
	click(scene,"Поговорить с Мирой  ›")
	check(scene.mode == "character" and scene.selected_character == "mira","Mira is reachable from restored café")
	scene.show_town()
	click(scene,"Поговорить с Ивой  ›")
	check(scene.mode == "story","Iva remains independently reachable")
	scene.free()
	DirAccess.remove_absolute(SAVE)
	if failures.is_empty():
		print("PASS: hero creation and persistence, street café restoration, Mira and Iva")
	quit(0 if failures.is_empty() else 1)
