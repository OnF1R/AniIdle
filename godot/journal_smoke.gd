extends SceneTree

const Game = preload("res://game_state.gd")
const SAVE := "user://test-journal-native.json"
var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("run")

func check(ok: bool, label: String) -> void:
	if not ok:
		failures.append(label)
		push_error(label)

func has_label(node: Node, title: String) -> bool:
	for child in node.get_children():
		if child is Label and child.text.contains(title):
			return true
		if has_label(child,title):
			return true
	return false

func run() -> void:
	DirAccess.remove_absolute(SAVE)
	var model = Game.new(SAVE)
	model.configure_hero("Астра","female","long","dusk")
	check(model.journal.size() == model.world.routes.size(),"One authored note per route")
	for route in model.world.routes:
		check(model.journal.has(route.id),"Existing authored note: "+route.id)
	check(model.discovered_notes().is_empty(),"No spoilers on fresh save")
	check(model.start_run("route.old_road"),"Start first attempt")
	model.state.expedition.battle.won = false
	model.advance(int(model.state.lastUtc)+12)
	check(model.claim() and model.report_note(model.state.pendingRewards).is_empty() and model.discovered_notes().is_empty(),"Defeat does not reveal note")
	check(model.start_run("route.old_road"),"Retry road")
	model.advance(int(model.state.lastUtc)+12)
	check(model.claim() and model.report_note(model.state.pendingRewards).get("title") == "Осколок в золе","First win shows authored original note")
	var scene = load("res://main.tscn").instantiate()
	scene.game = model
	root.add_child(scene)
	scene.set_process(false)
	await process_frame
	scene.show_battle()
	check(has_label(scene,"Осколок в золе"),"Result actually renders the note")
	var snapshot := JSON.stringify(model.state)
	scene.show_journal()
	check(has_label(scene,"Осколок в золе") and not has_label(scene,"Письмо под корой"),"Journal shows only discovered notes")
	check(snapshot == JSON.stringify(model.state),"Journal is read-only")
	scene.free()
	check(model.save(),"Persist first-win result")
	model = Game.new(SAVE)
	check(model.report_note(model.state.pendingRewards).get("title") == "Осколок в золе","First-win note remains on relaunch")
	model.state.pendingRewards.erase("firstVictory")
	check(model.report_note(model.state.pendingRewards).is_empty() and model.discovered_notes().size() == 1,"Older reports remain safe; old mastery still reveals note in journal")
	check(model.start_run("route.old_road",true),"Repeat mastered route")
	model.advance(int(model.state.lastUtc)+12)
	check(model.claim() and model.report_note(model.state.pendingRewards).is_empty() and model.discovered_notes().size() == 1,"Banked repeat neither reveals nor duplicates")
	for id in ["iva","mira"]:
		model.state.characters[id].readScenes.append(model.profiles[id].scenes[0].id)
	model.equip("weapon","gear.rusty_sword")
	check(model.build("garden") and model.build("cafe"),"Earned materials restore garden and café")
	scene = load("res://main.tscn").instantiate()
	scene.game = model
	root.add_child(scene)
	scene.set_process(false)
	await process_frame
	check(scene.town_goal().action == "К туманному лесу  ›","Forest hook does not require the shop")
	model.state.resources.coin += 140
	model.state.resources.wood += 20
	check(model.build("herbalist"),"Restore the shop with a synthetic resource top-up")
	var next: Dictionary = scene.town_goal()
	check(next.title == "Дар для ночной смены","Town surfaces available joint Iva/Mira scene")
	next.open.call()
	check(scene.mode == "story" and scene.current_scene.id == "scene.mira.neighbors","Joint scene opens through the goal")
	scene.free()
	DirAccess.remove_absolute(SAVE)
	if failures.is_empty():
		print("PASS: authored notes, no spoilers, first win, repeat, defeat, old mastery, joint scene")
	quit(0 if failures.is_empty() else 1)
