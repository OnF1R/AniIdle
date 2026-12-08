extends SceneTree

const Game = preload("res://game_state.gd")
const TEST_SAVE := "user://test-native.json"
var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("run")

func expect(condition: bool, message: String) -> void:
	if not condition:
		failures.append(message)
		push_error(message)

func button(root_node: Node, title: String) -> Button:
	for child in root_node.get_children():
		if child is Button and child.text == title:
			return child
		var nested := button(child,title)
		if nested != null:
			return nested
	return null

func press(root_node: Node, title: String) -> void:
	var target := button(root_node,title)
	expect(target != null,"Missing control: "+title)
	if target != null:
		target.pressed.emit()

func run() -> void:
	DirAccess.remove_absolute(TEST_SAVE)
	var model = Game.new(TEST_SAVE)
	expect(model.configure_hero("Тест", "unspecified", "short", "amber"),"Configure first hero")
	expect(model.profiles.size() == 6,"All six original profiles loaded")
	expect(model.world.routes.size() == 10,"All ten original routes loaded")
	expect(not model.start_run("route.fog_woods"),"Locked routes cannot start")
	var fixture: Dictionary = model.read_json("res://parity.json")
	expect(model.start_run("route.old_road"),"First expedition starts")
	expect(model.state.expedition.battle.won == fixture.won and model.state.expedition.battle.rounds == fixture.rounds,"First battle outcome matches JS")
	expect(not model.claim(),"Early claim refused")
	model.advance(int(model.state.lastUtc)+12)
	expect(model.claim(),"First expedition pays out")
	expect(model.state.resources.coin == fixture.coin and model.state.inventory["gear.rusty_sword"] == fixture.sword and model.state.hero.experience == fixture.xp,"First loot and XP match JS")
	expect(not model.claim(),"Reject second claim")
	expect(model.save(),"Save first reward")
	model = Game.new(TEST_SAVE)
	expect(not model.claim(),"No duplicate after reopening")
	expect(model.equip("weapon","gear.rusty_sword") and model.state.hero.attack == fixture.attack,"Equipment changes attack as in JS")
	expect(model.build("garden") and model.build("cafe"),"Build garden and café")
	expect(model.state.characters.mira.unlocked,"Village and expedition unlock Mira")
	expect(model.toggle_party("mira"),"Add the unlocked resident to party")
	expect(model.gift("iva","gift.moon_tea"),"Gift consumes item and raises friendship")
	var friendship: float = model.state.characters.iva.friendship
	expect(model.start_run("route.old_road",true),"Repeat expedition starts after a settled run")
	model.advance(int(model.state.lastUtc)+2400)
	expect(model.state.expedition.bankedRuns > 0 and model.claim(),"Offline repeat banks and pays runs")
	expect(model.state.resources.coin > 200,"Offline simulation advances production")
	expect(model.save(),"Save upgraded model")
	var scene = load("res://main.tscn").instantiate()
	scene.game = model
	root.add_child(scene)
	await process_frame
	expect(scene.mode == "town","Native entry starts at the village")
	press(scene,"Поговорить с Ивой  ›")
	expect(scene.mode == "story","Original Iva conversation opens")
	press(scene,"Дальше  ›")
	press(scene,"Дальше  ›")
	press(scene,"Посеем у ворот")
	expect(model.state.characters.iva.friendship == friendship+2,"Story choice applies relationship increment")
	scene.free()
	model = Game.new(TEST_SAVE)
	var story: Dictionary = model.profiles.iva.scenes[0]
	expect(model.node_for(story).id == "answer_a","In-progress story resumes at exact node")
	expect(model.story_step(story) and model.story_step(story),"Complete the story")
	expect(model.open_scene(story) and model.story_step(story) and model.story_step(story) and model.story_step(story,"listen"),"Other branch opens on replay")
	expect(model.state.characters.iva.friendship == friendship+2,"Replay does not duplicate friendship")
	expect(model.save(),"Persist replay")
	expect(not model.import_text("{\"version\":2}"),"Reject malformed original save")
	expect(model.import_text(JSON.stringify(fixture.webSave)),"Import valid original v2 snapshot")
	expect(model.state.hero.attack == fixture.attack,"Imported equipment recalculates stats")
	DirAccess.remove_absolute(TEST_SAVE)
	if failures.is_empty():
		print("PASS: native entry, all profiles, original v2 import, story, gear, unlocks, production, expedition, offline auto-repeat, save and retry safety")
	quit(0 if failures.is_empty() else 1)
