extends SceneTree

const Game = preload("res://game_state.gd")
const SAVE := "user://test-journey-native.json"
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

func click(node: Node, title: String, prefix := false) -> bool:
	for control in controls(node,"Button"):
		if control.text == title or (prefix and control.text.begins_with(title)):
			check(not control.disabled,"Enabled: "+title)
			if not control.disabled:
				control.pressed.emit()
				return true
			return false
	check(false,"Missing button: "+title)
	return false

func pointer(at: Vector2) -> void:
	for down in [true,false]:
		var event := InputEventMouseButton.new()
		event.button_index = MOUSE_BUTTON_LEFT
		event.pressed = down
		event.position = at
		event.global_position = at
		root.push_input(event,true)

func run() -> void:
	DirAccess.remove_absolute(SAVE)
	var model = Game.new(SAVE)
	check(model.configure_hero("Астра","female","long","dusk"),"Hero created")
	check(not model.start_run("route.old_road",true),"New route forbids auto-repeat")
	var scene = load("res://main.tscn").instantiate()
	scene.game = model
	root.add_child(scene)
	scene.set_process(false)
	await process_frame
	pointer(Vector2(195,707))
	await process_frame
	check(scene.mode == "story","Town action hit by real GUI mouse dispatch")
	if scene.mode != "story":
		click(scene,"Поговорить с Ивой  ›")
	click(scene,"Дальше  ›")
	click(scene,"Дальше  ›")
	click(scene,"Посеем у ворот")
	for i in range(6):
		if scene.mode != "story": break
		var done := false
		for control in controls(scene,"Button"):
			if control.text in ["Дальше  ›","К посёлку","Закрыть","Готово","Завершить","В посёлок  ›","К жителю  ›"]:
				control.pressed.emit()
				done = true
				break
		if not done: break
	scene.show_town()
	check(scene.town_goal().action == "На старую дорогу  ›","Completed Iva story points to road")
	click(scene,"На старую дорогу  ›")
	click(scene,"Отправить отряд")
	model.advance(int(model.state.lastUtc)+12)
	scene.show_expedition()
	click(scene,"Взять награду")
	var paid: Dictionary = model.state.resources.duplicate()
	click(scene,"Смотреть бой  ›")
	check(scene.mode == "replay","Replay opens")
	click(scene,"Пропустить  ›")
	check(scene.mode == "battle" and model.state.resources == paid,"Skip without duplicate reward")
	scene.show_expedition()
	click(scene,"Последний отчёт")
	click(scene,"Смотреть бой  ›")
	await create_timer(1.7).timeout
	check(scene.replay_turn >= 1 and model.state.resources == paid,"Watch does not issue rewards")
	scene.show_town()
	click(scene,"Выбрать оружие  ›")
	click(scene,model.lookup(model.world.items,"gear.rusty_sword").name,true)
	check(model.state.equipment.weapon == "gear.rusty_sword","First sword equipped through game")
	scene.show_town()
	click(scene,"К зданию  ›")
	click(scene,"Восстановить")
	check(model.state.buildings.garden.built,"Garden restored")
	scene.show_town()
	click(scene,"К зданию  ›")
	click(scene,"Восстановить")
	check(model.state.buildings.cafe.built and model.state.characters.mira.unlocked,"Café restores and recruits Mira")
	click(scene,"Поговорить с Мирой  ›")
	check(scene.selected_character == "mira","Mira opens from café")
	check(scene.route_art(model.lookup(model.world.routes,"route.fog_woods"),"enemy") == "enemy-1","Later route uses another enemy")
	var now: int = int(model.state.lastUtc)+48*3600
	check(model.return_from_absence(now),"Write offline summary")
	check(model.state.offlineReport.elapsed == 48*3600 and model.state.offlineReport.credited == 24*3600,"48-hour absence credits 24-hour limit")
	scene.free()
	model = Game.new(SAVE)
	var balance: Dictionary = model.state.resources.duplicate()
	check(model.state.has("offlineReport") and not model.return_from_absence(now),"Reopen does not recalculate already applied absence")
	scene = load("res://main.tscn").instantiate()
	# Pin the wall-clock-sensitive entry test to an already applied report.
	model.state.lastUtc = model.unix()
	scene.game = model
	root.add_child(scene)
	scene.set_process(false)
	await process_frame
	click(scene,"Продолжить  ›")
	check(scene.mode == "town" and model.state.resources == balance and not model.state.has("offlineReport"),"Dismiss is not another claim")
	scene.free()
	check(model.start_run("route.old_road",true),"Mastered route permits repeat")
	model.advance(int(model.state.lastUtc)+12)
	var expedition: Dictionary = model.state.expedition
	expedition.battle = expedition.battle.duplicate(true)
	expedition.battle.won = false
	model.advance(int(model.state.lastUtc)+12)
	var xp_before: int = int(model.state.hero.totalExperience)
	check(model.claim() and model.state.pendingRewards.won and model.state.hero.totalExperience > xp_before,"Banked success is not overwritten by later defeat")
	check(model.state.pendingRewards.battle.get("won") == true,"Replay presents completed banked win")
	check(model.state.expedition.ready and model.claim() and not model.state.pendingRewards.won,"Later defeat remains claimable separately")
	check(not model.claim(),"Do not pay either report twice")
	var old_snapshot := JSON.stringify(model.state)
	var old_iva: Dictionary = model.state.characters.iva.duplicate(true)
	model.profiles["synthetic.seventh"] = {"startsUnlocked":false}
	check(model.import_text(old_snapshot),"Old save can import after character catalog grows")
	check(model.state.characters.iva == old_iva and not model.state.characters["synthetic.seventh"].unlocked,"New profile gets defaults without changing Iva")
	DirAccess.remove_absolute(SAVE)
	if failures.is_empty():
		print("PASS: Iva → road → replay → sword → garden → café → Mira; absence, repeat and reward separation")
	quit(0 if failures.is_empty() else 1)
