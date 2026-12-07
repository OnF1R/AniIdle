extends Control

const Game = preload("res://game_state.gd")
const Embers = preload("res://embers.gd")
const ASSETS := "res://content/assets/"
const INK := Color("#12101e")
const PAPER := Color("#f6e8d1")
const GOLD := Color("#e9bf7c")
const SOFT := Color("#bcb0cb")
const STEP := 390.0
const SITES := ["Пост дозора", "Ателье", "Кузница", "Тихий сад", "Дом у дороги", "Кафе у дороги", "Лавка Ивы"]
const SITE_X := [0.06, 0.19, 0.315, 0.435, 0.55, 0.74, 0.92]

var game = Game.new()
var selected_character := "iva"
var current_scene: Dictionary = {}
var timer_line: Label
var poll := 0.0
var page: Control
var panorama: TextureRect
var mark: Button
var camera_tween: Tween
var site := 5
var pan_start := Vector2.ZERO
var swiping := false
var mode := "town"
var notice := ""

func _ready() -> void:
	if game.advance(game.unix()):
		game.save()
	show_town()

func _process(delta: float) -> void:
	poll += delta
	if poll < 1:
		return
	poll = 0.0
	var was_ready: bool = game.state.expedition != null and game.state.expedition.ready
	if game.advance(game.unix()):
		game.save()
	if mode == "expedition":
		var run = game.state.expedition
		if run != null and not was_ready and run.ready:
			show_expedition()
		elif is_instance_valid(timer_line):
			timer_line.text = remaining_text()


func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_GO_BACK_REQUEST and is_node_ready():
		show_town()

func clear(kind: String) -> void:
	if camera_tween and camera_tween.is_valid():
		camera_tween.kill()
	swiping = false
	mode = kind
	if is_instance_valid(page):
		remove_child(page)
		page.queue_free()
	page = Control.new()
	page.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(page)
	page.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)

func place(node: Control, rect: Rect2, parent: Control = null) -> Control:
	(parent if parent != null else page).add_child(node)
	node.position = rect.position
	node.size = rect.size
	return node

func panel_style(fill: Color, border: Color, radius: int = 18) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = fill
	style.border_color = border
	style.set_border_width_all(1)
	style.set_corner_radius_all(radius)
	style.anti_aliasing = true
	return style

func panel(rect: Rect2, fill: Color, border: Color, radius: int = 18) -> Panel:
	var n := Panel.new()
	n.mouse_filter = Control.MOUSE_FILTER_IGNORE
	n.add_theme_stylebox_override("panel", panel_style(fill, border, radius))
	place(n, rect)
	return n

func word(message: String, rect: Rect2, font_size: int, color: Color = PAPER, align: int = HORIZONTAL_ALIGNMENT_LEFT, wrap: bool = false) -> Label:
	var n := Label.new()
	n.text = message
	n.mouse_filter = Control.MOUSE_FILTER_IGNORE
	n.add_theme_font_size_override("font_size", font_size)
	n.add_theme_color_override("font_color", color)
	n.horizontal_alignment = align
	if wrap:
		n.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	else:
		n.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	place(n, rect)
	return n

func button(message: String, rect: Rect2, action: Callable, strong: bool = false) -> Button:
	var n := Button.new()
	n.text = message
	n.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	n.add_theme_font_size_override("font_size", 16)
	n.add_theme_color_override("font_color", INK if strong else PAPER)
	n.add_theme_color_override("font_hover_color", INK if strong else GOLD)
	n.add_theme_color_override("font_pressed_color", INK if strong else GOLD)
	n.add_theme_stylebox_override("normal", panel_style(GOLD if strong else Color("#211a31"), Color("#84654e") if strong else Color("#534567"), 14))
	n.add_theme_stylebox_override("hover", panel_style(Color("#f7d89f") if strong else Color("#302444"), GOLD, 14))
	n.add_theme_stylebox_override("pressed", panel_style(Color("#d8a85e") if strong else Color("#382945"), GOLD, 14))
	n.add_theme_stylebox_override("focus", panel_style(Color.TRANSPARENT, GOLD, 14))
	n.pressed.connect(action)
	place(n, rect)
	return n

func art(file: String, rect: Rect2, method: int = TextureRect.STRETCH_KEEP_ASPECT_COVERED, parent: Control = null) -> TextureRect:
	var img := TextureRect.new()
	img.texture = load(ASSETS + file + ".webp")
	img.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	img.stretch_mode = method
	img.mouse_filter = Control.MOUSE_FILTER_IGNORE
	place(img, rect, parent)
	return img

func veil(rect: Rect2, points: PackedFloat32Array, colors: PackedColorArray) -> void:
	var gradient := Gradient.new()
	gradient.offsets = points
	gradient.colors = colors
	var tex := GradientTexture2D.new()
	tex.gradient = gradient
	tex.fill_to = Vector2(0, 1)
	var n := TextureRect.new()
	n.texture = tex
	n.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	n.mouse_filter = Control.MOUSE_FILTER_IGNORE
	place(n, rect)

func header(section: String) -> void:
	word("◆   ПОСЁЛОК ЗА ТУМАНОМ", Rect2(22, 32, 300, 25), 13, GOLD)
	word(section, Rect2(22, 61, 346, 52), 30)
	word("%d ¤" % int(game.state.resources.coin), Rect2(306, 35, 62, 23), 12, GOLD, HORIZONTAL_ALIGNMENT_RIGHT)

func navigation(selected: String) -> void:
	panel(Rect2(10, 758, 370, 66), Color("#181323"), Color("#5b4761"), 22)
	var names := ["Улица", "Жители", "Карта", "Герой"]
	var icons := ["nav-town", "nav-people", "nav-map", "traveler-face"]
	var actions: Array[Callable] = [show_town, show_residents, show_expedition, show_hero]
	for i in names.size():
		var x := 16.0 + i * 91
		button("", Rect2(x, 765, 87, 52), actions[i], names[i] == selected)
		art(icons[i], Rect2(x+34, 769, 19, 20), TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
		word(names[i], Rect2(x+4, 791, 79, 20), 11, INK if names[i] == selected else PAPER, HORIZONTAL_ALIGNMENT_CENTER)

func camera_x() -> float:
	return clampf(195.0 - SITE_X[site] * 1188.0, STEP - 1188.0, 0.0)

func turn_site(delta: int) -> void:
	site = clampi(site + delta, 0, SITES.size() - 1)
	if camera_tween and camera_tween.is_valid():
		camera_tween.kill()
	camera_tween = create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	camera_tween.tween_property(panorama, "position:x", camera_x(), 0.32)
	mark.text = "◆  " + SITES[site]

func scene_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			swiping = true
			pan_start = event.position
		elif swiping:
			swiping = false
			var delta: float = event.position.x - pan_start.x
			if absf(delta) > 30:
				turn_site(1 if delta < 0 else -1)

func inspect_site() -> void:
	match site:
		0: show_expedition()
		4: show_hero()
		5,6: show_character("iva")
		_: show_building()

func show_town() -> void:
	clear("town")
	var stage := Control.new()
	stage.clip_contents = true
	stage.mouse_filter = Control.MOUSE_FILTER_STOP
	place(stage, Rect2(0, 128, 390, 424))
	stage.gui_input.connect(scene_input)
	panorama = art("street", Rect2(camera_x(), 0, 1188, 424), TextureRect.STRETCH_KEEP_ASPECT_COVERED, stage)
	var lights := Embers.new()
	place(lights, Rect2(0, 0, 390, 424), stage)
	veil(Rect2(0, 0, 390, 202), PackedFloat32Array([0.0, 0.6, 1.0]), PackedColorArray([INK, INK, Color(0.071, 0.063, 0.118, 0)]))
	veil(Rect2(0, 464, 390, 157), PackedFloat32Array([0.0, 0.57, 1.0]), PackedColorArray([Color(0.071, 0.063, 0.118, 0), INK, INK]))
	header("Улица фонарей")
	word("ВЕЧЕР   /   ПЕРВАЯ ГЛАВА", Rect2(23, 112, 340, 23), 11, SOFT)
	button("‹", Rect2(16, 402, 48, 57), func() -> void: turn_site(-1))
	button("›", Rect2(326, 402, 48, 57), func() -> void: turn_site(1))
	mark = button("◆  " + SITES[site], Rect2(77, 478, 236, 49), inspect_site)
	word("Листай улицу или нажми на вывеску", Rect2(16, 531, 358, 27), 13, SOFT, HORIZONTAL_ALIGNMENT_CENTER)
	panel(Rect2(17, 570, 356, 170), Color("#1d172b"), Color("#5b4761"))
	art("iva-thumb", Rect2(29, 585, 69, 69))
	word("ВСТРЕЧА  /  ИВА", Rect2(112, 583, 241, 23), 12, GOLD)
	word("Сад на обороте карты", Rect2(112, 612, 246, 40), 19)
	if not notice.is_empty():
		word(notice, Rect2(29, 656, 332, 21), 12, SOFT)
		notice = ""
	button("Поговорить с Ивой  ›", Rect2(29, 680, 332, 47), show_first_iva, true)
	button("Посёлок", Rect2(267, 101, 105, 46), show_buildings)
	navigation("Улица")

const SITE_IDS := ["expedition_post","atelier","smithy","garden","home","cafe","herbalist"]
const RESOURCE_NAMES := {"coin":"монеты","wood":"дерево","herb":"травы","stone":"камень","ore":"руда","cloth":"ткань"}
const SLOTS := {"weapon":"Оружие","armor":"Доспех","accessory":"Аксессуар","talisman":"Талисман"}
const GEAR_ICONS := {"gear.rusty_sword":"gear-blade","gear.moon_blade":"gear-blade","gear.ash_bow":"gear-bow","gear.iron_spear":"gear-spear","gear.ranger_dagger":"gear-dagger","gear.beacon_key":"gear-key","gear.red_scarf":"gear-scarf","gear.silver_pin":"gear-brooch"}

func commit(operation: Callable, success: Callable) -> void:
	var before: Dictionary = game.state.duplicate(true)
	if not operation.call():
		game.state = before
		status("Действие пока недоступно")
		return
	if not game.save():
		game.state = before
		status("Не удалось записать прогресс")
		return
	success.call()

func status(message: String) -> void:
	var p := panel(Rect2(16,702,358,45),INK,GOLD,14)
	var l := word(message,Rect2(23,711,344,30),13,PAPER,HORIZONTAL_ALIGNMENT_CENTER)
	var anim := create_tween().bind_node(p)
	anim.tween_interval(2.2)
	anim.tween_callback(func(): l.queue_free();p.queue_free())

func section_list(rect := Rect2(14,142,362,602)) -> VBoxContainer:
	var scroll := ScrollContainer.new()
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	place(scroll,rect)
	var column := VBoxContainer.new()
	column.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	column.add_theme_constant_override("separation",10)
	scroll.add_child(column)
	return column

func list_text(list: VBoxContainer,title: String, detail := "") -> void:
	var row := Label.new()
	row.text = title + ("\n"+detail if detail != "" else "")
	row.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	row.add_theme_color_override("font_color",GOLD if detail.is_empty() else PAPER)
	row.add_theme_font_size_override("font_size",17)
	row.custom_minimum_size.y = 31
	list.add_child(row)

func list_button(list: VBoxContainer,title: String,action: Callable,enabled := true,strong := false) -> Button:
	var n := button(title,Rect2(0,0,350,55),action,strong)
	page.remove_child(n)
	n.custom_minimum_size.y = 56
	n.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	n.disabled = not enabled
	list.add_child(n)
	return n

func name_of(id: String) -> String:
	return RESOURCE_NAMES.get(id, game.lookup(game.world.items,id).get("name",id))

func cost_text(cost: Dictionary) -> String:
	var labels := PackedStringArray()
	for id in cost:
		labels.append("%s %d" % [name_of(id),int(cost[id])])
	return " · ".join(labels)

func show_first_iva() -> void:
	var profile: Dictionary = game.profiles.iva
	for scene in profile.scenes:
		if game.may_read(scene) and not scene.id in game.state.characters.iva.readScenes:
			show_story(scene)
			return
	show_character("iva")

func show_residents() -> void:
	clear("residents")
	header("Жители")
	var list := section_list()
	for id in game.profiles:
		var p: Dictionary = game.profiles[id]
		var unlocked: bool = game.state.characters[id].unlocked
		list_button(list, "%s  ·  %s" % [p.name,p.profile.get("profession","") if unlocked else "Ещё не встречен"], show_character.bind(id), unlocked)
	navigation("Жители")

func material(path: String) -> String:
	return path.get_file().get_basename()

func show_character(id: String) -> void:
	selected_character = id
	clear("character")
	var p: Dictionary = game.profiles[id]
	var progress: Dictionary = game.state.characters[id]
	header(p.name)
	art(material(p.materials.portrait),Rect2(16,124,358,230))
	veil(Rect2(16,257,358,97),PackedFloat32Array([0.0,1.0]),PackedColorArray([Color(0.071,0.063,0.118,0),INK]))
	word("%s  •  ДРУЖБА %d  •  БЛИЗОСТЬ %d" % [p.profile.get("profession","").to_upper(),int(progress.friendship),int(progress.romance)],Rect2(27,328,335,23),12,GOLD)
	var list := section_list(Rect2(16,368,358,374))
	list_text(list,p.profile.get("description",""))
	list_button(list,"Убрать из отряда" if id in game.state.party else "Взять в отряд",func(): commit(game.toggle_party.bind(id),show_character.bind(id)))
	for item in game.world.items:
		if item.kind == "gift" and game.state.inventory.get(item.id,0) > 0:
			list_button(list,"Подарить: "+item.name,func(): commit(game.gift.bind(id,item.id),show_character.bind(id)))
	for building in p.settlement.get("venues",[]):
		var b: Dictionary = game.lookup(game.world.buildings,building)
		if not b.is_empty() and game.state.buildings[building].built:
			list_button(list,"Назначить: "+b.name,func(): commit(game.assign.bind(id,building),show_character.bind(id)))
	for scene in p.scenes:
		var suffix := " · прочитано" if scene.id in progress.readScenes else ""
		list_button(list,scene.title+suffix,show_story.bind(scene),game.may_read(scene),suffix.is_empty())
	navigation("Жители")

func show_story(scene: Dictionary) -> void:
	commit(game.open_scene.bind(scene),func():
		current_scene = scene
		render_story()
	)

func render_story() -> void:
	# Control nodes do not stand in for story state. A reload resumes by the original node ID.
	for i in range(80):
		var edge: Dictionary = game.node_for(current_scene)
		if not edge.get("type") in ["condition","effect"]:
			break
		if not game.story_step(current_scene):
			break
	game.save()
	var row: Dictionary = game.node_for(current_scene)
	if row.is_empty():
		show_character(current_scene.characterId)
		return
	clear("story")
	var p: Dictionary = game.profiles[current_scene.characterId]
	var speaker: Dictionary = game.profiles.get(row.get("speaker"),p)
	var portrait_path: String = speaker.materials.get("emotions",{}).get(row.get("emotion"),speaker.materials.portrait)
	art("street", Rect2(0,0,390,844)).modulate = Color("#594758")
	var portrait := art(material(portrait_path),Rect2(0,96,390,447))
	portrait.modulate.a = 0.85
	create_tween().tween_property(portrait,"modulate:a",1.0,0.19)
	veil(Rect2(0,350,390,494),PackedFloat32Array([0.0,0.72,1.0]),PackedColorArray([Color(0.071,0.063,0.118,0),INK,INK]))
	button("‹",Rect2(18,30,48,48),show_character.bind(p.id))
	word("ИСТОРИЯ  /  " + p.name.to_upper(),Rect2(81,37,291,35),13,GOLD)
	panel(Rect2(16,485,358,336),Color("#1c1629"),Color("#8a644c"),23)
	word(current_scene.title,Rect2(31,506,320,27),13,GOLD)
	word(speaker.name,Rect2(31,539,320,38),25)
	var list := section_list(Rect2(31,589,328,212))
	match row.type:
		"choice":
			list_text(list,"Что ответишь?")
			for opt in row.options:
				list_button(list,opt.text,story_action.bind(opt.id),true,true)
		"end":
			list_text(list,"Разговор окончен.")
			list_button(list,"К жителю  ›",story_action,true,true)
		_:
			list_text(list,row.get("text",""))
			list_button(list,"Дальше  ›",story_action,true,true)

func story_action(choice := "") -> void:
	commit(game.story_step.bind(current_scene,choice),render_story)

func show_buildings() -> void:
	clear("buildings")
	header("Посёлок")
	var list := section_list()
	list_text(list,cost_text(game.state.resources))
	for i in range(SITE_IDS.size()):
		var b: Dictionary = game.lookup(game.world.buildings,SITE_IDS[i])
		var p: Dictionary = game.state.buildings[b.id]
		list_button(list,b.name + ("  ·  ур. %d" % int(p.level) if p.built else ""),func(): site=i;show_building())
	navigation("Улица")

func show_building() -> void:
	clear("building")
	var id: String = SITE_IDS[site]
	var b: Dictionary = game.lookup(game.world.buildings,id)
	var p: Dictionary = game.state.buildings[id]
	header(b.name)
	var list := section_list()
	list_button(list,"‹ Ко всем зданиям",show_buildings)
	list_text(list,"На складе",cost_text(game.state.resources))
	if p.built:
		list_text(list,"Уровень %d" % int(p.level))
		if p.get("upgrade") != null:
			list_text(list,"Улучшение · осталось %d с" % ceili(p.upgrade.remainingSeconds))
	var c: Dictionary = b.get("cost",{}).duplicate()
	if p.built:
		for key in c: c[key] *= p.level
	if not p.built or (p.get("upgrade") == null and p.level < b.get("maxLevel",3) and not c.is_empty()):
		list_text(list,"Необходимо",cost_text(c))
		list_button(list,"Улучшить" if p.built else "Восстановить",func(): commit(game.build.bind(id),show_building),game.can_spend(c),true)
	for r in game.world.recipes:
		if r.get("building") == id:
			list_text(list,cost_text(r.cost))
			list_button(list,"Изготовить: "+name_of(r.itemId),func(): commit(game.craft.bind(r.id),show_building),p.built and game.can_spend(r.cost,true))
	navigation("Улица")

func show_hero() -> void:
	clear("hero")
	header(game.state.hero.name)
	var weapon = game.state.equipment.weapon
	art("traveler-face",Rect2(16,130,165,172))
	if weapon != null:
		art(GEAR_ICONS.get(weapon,"gear-blade"),Rect2(110,222,70,72),TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
	var h: Dictionary = game.state.hero
	word("УРОВЕНЬ %d" % int(h.level),Rect2(198,151,172,26),14,GOLD)
	word("Здоровье  %d" % int(h.maxHp),Rect2(198,187,172,25),16)
	word("Атака  %d" % int(h.attack),Rect2(198,221,172,25),16)
	word("Защита  %d" % int(h.defense),Rect2(198,255,172,25),16)
	var list := section_list(Rect2(16,326,358,417))
	for slot in SLOTS:
		var item = game.state.equipment[slot]
		list_button(list,SLOTS[slot]+(" · "+name_of(item) if item else " · пусто"),show_slot.bind(slot))
	if h.developmentPoints > 0:
		list_text(list,"Очки развития: %d" % int(h.developmentPoints))
		for choice in game.world.hero.developmentChoices:
			list_button(list,choice.name,func(): commit(game.train.bind(choice.id),show_hero))
	list_button(list,"Сменить имя",show_name)
	list_button(list,"Сохранение · экспорт / импорт",show_save)
	navigation("Герой")

func show_name() -> void:
	clear("name")
	header("Имя героя")
	var entry := LineEdit.new()
	entry.text = game.state.hero.name
	entry.max_length = 30
	place(entry,Rect2(16,163,358,54))
	button("Записать",Rect2(16,245,358,54),func(): commit(func(): 
		var value := entry.text.strip_edges()
		if value.is_empty(): return false
		game.state.hero.name = value
		return true,show_hero),true)
	navigation("Герой")

func show_slot(slot: String) -> void:
	clear("slot")
	header(SLOTS[slot])
	var list := section_list()
	list_button(list,"‹ К герою",show_hero)
	list_button(list,"Снять",func(): commit(game.equip.bind(slot,null),show_hero),game.state.equipment[slot]!=null)
	for item in game.world.items:
		if item.kind == "gear" and item.slot == slot and game.state.inventory.get(item.id,0) > 0:
			list_button(list,"%s  ·  атака %d / защита %d" % [item.name,int(item.get("attack",0)),int(item.get("defense",0))],func(): commit(game.equip.bind(slot,item.id),show_hero),true,true)
	navigation("Герой")

func show_save() -> void:
	clear("save")
	header("Сохранение")
	word("Импорт заменит прогресс в этой сборке.",Rect2(16,135,358,30),13,SOFT)
	var input := TextEdit.new()
	input.text = JSON.stringify(game.state)
	input.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
	place(input,Rect2(16,180,358,374))
	button("Копировать JSON",Rect2(16,578,358,50),func(): DisplayServer.clipboard_set(JSON.stringify(game.state));status("JSON скопирован"))
	button("Импортировать введённый JSON",Rect2(16,641,358,50),func():
		var confirm := ConfirmationDialog.new()
		confirm.dialog_text = "Заменить прогресс в Godot?\nСохранение старой игры не затрагивается."
		page.add_child(confirm)
		confirm.confirmed.connect(func():
			if game.import_text(input.text): show_hero()
			else: status("Формат сохранения не подходит")
		)
		confirm.popup_centered()
	,true)
	navigation("Герой")

func remaining_text() -> String:
	var run = game.state.expedition
	if run == null:
		return ""
	if run.rewardClaimed:
		return "Награда получена"
	if run.ready:
		return "Отряд вернулся"
	return "В пути · %d с" % int(run.remainingSeconds) + ("   +%d проходов" % int(run.bankedRuns) if run.bankedRuns > 0 else "")

func show_expedition() -> void:
	clear("expedition")
	header("Экспедиции")
	art("region-0",Rect2(15,124,360,138))
	veil(Rect2(15,201,360,61),PackedFloat32Array([0.0,1.0]),PackedColorArray([Color(0.071,0.063,0.118,0),INK]))
	timer_line = word(remaining_text(),Rect2(26,230,338,28),16,GOLD)
	var list := section_list(Rect2(16,274,358,469))
	var run = game.state.expedition
	if run != null and not run.rewardClaimed:
		list_text(list,game.lookup(game.world.routes,run.routeId).name)
		list_button(list,"Взять награду",func(): commit(game.claim,show_battle),run.ready or run.bankedRuns>0,true)
		if run.autoRepeat:
			list_button(list,"Остановить автоповтор",func(): commit(func(): run.autoRepeat=false;return true,show_expedition))
	else:
		if game.state.pendingRewards != null:
			list_button(list,"Последний отчёт",show_battle)
		for area in game.world.areas:
			list_text(list,area.name)
			for route in game.world.routes:
				if route.area == area.id:
					list_button(list,route.name + (" · %d с" % int(route.durationSeconds)),show_route.bind(route),game.route_open(route))
	navigation("Карта")

func show_route(route: Dictionary) -> void:
	clear("route")
	header(route.name)
	var ids: Array = game.state.party
	var names := PackedStringArray()
	for id in ids:
		names.append(game.state.hero.name if id == "hero" else game.profiles[id].name)
	art("field-0",Rect2(16,131,358,322))
	var list := section_list(Rect2(16,470,358,273))
	list_text(list,"В отряде: "+", ".join(names))
	list_button(list,"Отправить отряд",func(): commit(game.start_run.bind(route.id,false),show_expedition),true,true)
	list_button(list,"Отправить с автоповтором",func(): commit(game.start_run.bind(route.id,true),show_expedition))
	navigation("Карта")

func show_battle() -> void:
	var r = game.state.pendingRewards
	if r == null:
		show_expedition()
		return
	clear("battle")
	header("Победа" if r.won else "Отряд отступил")
	art("field-0",Rect2(16,124,358,249))
	art("enemy-0",Rect2(216,149,140,183),TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
	var list := section_list(Rect2(16,389,358,354))
	list_text(list,"Награда уже на складе",cost_text(r.rewards.resources)+" "+cost_text(r.rewards.items))
	list_text(list,"Опыт: %d  ·  Раунды: %d" % [int(r.experience),int(r.battle.rounds)])
	for turn in r.battle.log:
		list_text(list,"Раунд %d  ·  здоровье противника %d" % [int(turn.round),int(turn.enemyHp)])
	navigation("Карта")
