extends Control

const Game = preload("res://game_state.gd")
const Embers = preload("res://embers.gd")
const ASSETS := "res://content/assets/"
const INK := Color("#12101e")
const PAPER := Color("#f6e8d1")
const GOLD := Color("#e9bf7c")
const SOFT := Color("#bcb0cb")
const STEP := 390.0
const HERO_HUE = preload("res://hero_hue.gdshader")
const SITES := ["Пост дозора", "Ателье", "Кузница", "Тихий сад", "Дом у дороги", "Кафе у дороги", "Лавка Ивы"]
const SITE_X := [0.06, 0.19, 0.315, 0.435, 0.55, 0.74, 0.92]

var game = Game.new()
var selected_character := "iva"
var current_scene: Dictionary = {}
var timer_line: Label
var poll := 0.0
var page: Control
var panorama: TextureRect
var street_actors: Array[Dictionary] = []
var mark: Button
var camera_tween: Tween
var site := 5
var pan_start := Vector2.ZERO
var swiping := false
var mode := "town"
var replay_turn := 0

func _ready() -> void:
	if not game.state.created and game.error.is_empty():
		show_appearance(true)
		return
	var now: int = game.unix()
	if now-int(game.state.lastUtc) >= 60:
		game.return_from_absence(now)
	elif game.advance(now):
		game.save()
	if game.state.has("offlineReport"):
		show_offline()
	else:
		show_town()

func _process(delta: float) -> void:
	if not game.state.created:
		return
	poll += delta
	if poll < 1:
		return
	poll = 0.0
	var was_ready := can_claim()
	var now: int = game.unix()
	if now-int(game.state.lastUtc) >= 60:
		if game.return_from_absence(now):
			show_offline()
		return
	if game.advance(now):
		game.save()
	if mode == "expedition":
		if can_claim() != was_ready:
			show_expedition()
		elif is_instance_valid(timer_line):
			timer_line.text = remaining_text()


func _notification(what: int) -> void:
	if not is_node_ready() or not game.state.created:
		return
	if what == NOTIFICATION_WM_GO_BACK_REQUEST:
		show_town()
	elif what == NOTIFICATION_APPLICATION_RESUMED and game.return_from_absence(game.unix()):
		show_offline()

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
	var icons := ["nav-town", "nav-people", "nav-map", hero_sprite(hero_look(), "face")]
	var actions: Array[Callable] = [show_town, show_residents, show_expedition, show_hero]
	for i in names.size():
		var x := 16.0 + i * 91
		button("", Rect2(x, 758, 87, 66), actions[i], names[i] == selected)
		art(icons[i], Rect2(x+34, 767, 19, 20), TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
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
			elif event.position.distance_to(pan_start) < 15:
				for actor in street_actors:
					var sprite: Control = actor.sprite
					if Rect2(panorama.position+sprite.position,sprite.size).has_point(event.position):
						var id: String = actor.id
						if id == "hero": show_hero()
						else: show_character(id)
						return

func inspect_site() -> void:
	match site:
		0: show_expedition()
		4: show_hero()
		6: show_character("iva")
		_: show_building()

func hero_layers(parent: Control, rect: Rect2) -> TextureRect:
	var look := hero_look()
	var portrait := art(hero_sprite(look),rect,TextureRect.STRETCH_KEEP_ASPECT_CENTERED,parent)
	color_hero(portrait,look.get("color","amber"))
	for slot in ["weapon","accessory"]:
		var id = game.state.equipment[slot]
		if id == null or not GEAR_ICONS.has(id):
			continue
		var placement := Vector2(0.58,0.54) if slot == "weapon" else Vector2(0.18,0.40)
		var scale_factor := 0.42 if slot == "weapon" else 0.30
		art(GEAR_ICONS[id],Rect2(rect.size*placement,rect.size*scale_factor),TextureRect.STRETCH_KEEP_ASPECT_CENTERED,portrait)
	return portrait

func resident_texture(id: String) -> String:
	var data: Dictionary = game.profiles[id].materials
	var costume = game.state.characters[id].get("costume","default")
	return material(game.lookup(data.get("costumes",[]),costume).get("texture",data.get("sprite",data.portrait)))

func build_street_actors() -> void:
	street_actors.clear()
	var positions := {"hero":0.55,"iva":0.90,"mira":0.72,"ruda":0.30,"liora":0.41,"nei":0.15,"sever":0.065}
	var run = game.state.expedition
	var away: Array = run.party if run != null and not run.ready and not run.rewardClaimed else []
	for id in ["hero"]+game.profiles.keys():
		if id in away or (id != "hero" and not game.state.characters[id].unlocked):
			continue
		var x := 1188.0 * float(positions.get(id,0.47)) - 35.0
		var rect := Rect2(x,242,70,83)
		var sprite := hero_layers(panorama,rect) if id == "hero" else art(resident_texture(id),rect,TextureRect.STRETCH_KEEP_ASPECT_CENTERED,panorama)
		street_actors.append({"id":id,"sprite":sprite})
		if id != "hero":
			var sign := Label.new()
			sign.text = game.profiles[id].name
			sign.add_theme_font_size_override("font_size",12)
			sign.add_theme_color_override("font_outline_color",INK)
			sign.add_theme_constant_override("outline_size",6)
			sign.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			sign.mouse_filter = Control.MOUSE_FILTER_IGNORE
			place(sign,Rect2(0,81,70,20),sprite)
		var drift := create_tween().bind_node(sprite).set_loops()
		drift.set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
		drift.tween_property(sprite,"position",rect.position+Vector2(7,-2),1.6+fmod(x,5.0)*0.18)
		drift.tween_property(sprite,"position",rect.position,1.9+fmod(x,7.0)*0.15)

func show_town() -> void:
	clear("town")
	var stage := Control.new()
	stage.clip_contents = true
	stage.mouse_filter = Control.MOUSE_FILTER_STOP
	place(stage, Rect2(0, 128, 390, 424))
	stage.gui_input.connect(scene_input)
	panorama = art("street", Rect2(camera_x(), 0, 1188, 424), TextureRect.STRETCH_KEEP_ASPECT_COVERED, stage)
	build_street_actors()
	var lights := Embers.new()
	place(lights, Rect2(0, 0, 390, 424), stage)
	veil(Rect2(0, 0, 390, 202), PackedFloat32Array([0.0, 0.6, 1.0]), PackedColorArray([INK, INK, Color(0.071, 0.063, 0.118, 0)]))
	veil(Rect2(0, 464, 390, 157), PackedFloat32Array([0.0, 0.57, 1.0]), PackedColorArray([Color(0.071, 0.063, 0.118, 0), INK, INK]))
	var ending: bool = game.state.flags.get("ending.lighthouse_lit",false)
	header("Огни на дороге" if ending else "Улица фонарей")
	if ending:
		art("nav-town",Rect2(167,304,56,56),TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
		word("◆   МАЯК СНОВА ГОРИТ",Rect2(80,352,230,33),15,GOLD,HORIZONTAL_ALIGNMENT_CENTER)
	word("РАССВЕТ   /   ГЛАВА ЗАВЕРШЕНА" if ending else "ВЕЧЕР   /   ПЕРВАЯ ГЛАВА", Rect2(23, 112, 340, 23), 11, SOFT)
	button("‹", Rect2(13, 397, 66, 66), func() -> void: turn_site(-1))
	button("›", Rect2(311, 397, 66, 66), func() -> void: turn_site(1))
	mark = button("◆  " + SITES[site], Rect2(77, 464, 236, 66), inspect_site)
	word("Листай улицу или нажми на вывеску", Rect2(16, 531, 358, 27), 13, SOFT, HORIZONTAL_ALIGNMENT_CENTER)
	panel(Rect2(17, 570, 356, 170), Color("#1d172b"), Color("#5b4761"))
	var goal := town_goal()
	art(goal.icon,Rect2(29,581,62,62))
	word(goal.kicker,Rect2(104,581,243,21),11,GOLD)
	word(goal.title,Rect2(104,604,246,24),17)
	word(goal.detail,Rect2(28,637,334,30),12,SOFT,HORIZONTAL_ALIGNMENT_LEFT,true)
	button(goal.action,Rect2(29,671,332,66),goal.open,true)
	button("Посёлок", Rect2(267, 101, 105, 46), show_buildings)
	navigation("Улица")

func town_goal() -> Dictionary:
	if game.state.has("offlineReport"):
		return {"icon":"nav-town","kicker":"С ВОЗВРАЩЕНИЕМ","title":"Пока тебя не было","detail":"Посмотри, что успел сделать посёлок.","action":"К сводке  ›","open":show_offline}
	var iva: Dictionary = game.profiles.iva.scenes[0]
	var progress: Dictionary = game.state.characters.iva
	if not iva.id in progress.readScenes:
		return {"icon":"iva-thumb","kicker":"ВСТРЕЧА  /  ИВА","title":"Сад на обороте карты","detail":"У Ивы есть идея, с чего начать.","action":"Поговорить с Ивой  ›","open":show_first_iva}
	if game.state.expedition != null and not game.state.expedition.rewardClaimed and (not game.state.expedition.autoRepeat or game.state.expedition.bankedRuns > 0):
		var run = game.state.expedition
		return {"icon":"nav-map","kicker":"ОТРЯД","title":"Отряд вернулся" if run.ready or run.bankedRuns > 0 else "Отряд в пути","detail":"На карте видны время и добыча.","action":"К экспедиции  ›","open":show_expedition}
	if not game.state.flags.get("chapter.1.road_cleared",false):
		return {"icon":"nav-map","kicker":"ПЕРВАЯ ЭКСПЕДИЦИЯ","title":"Проверить старую дорогу","detail":"Первый трофей: оружие и материалы для посёлка.","action":"На старую дорогу  ›","open":show_route.bind(game.lookup(game.world.routes,"route.old_road"))}
	if game.state.equipment.weapon == null and game.state.inventory.get("gear.rusty_sword",0) > 0:
		return {"icon":"gear-blade","kicker":"СНАРЯЖЕНИЕ","title":"Меч из первой экспедиции","detail":"Сравни атаку и посмотри, как изменится герой.","action":"Выбрать оружие  ›","open":show_slot.bind("weapon")}
	if not game.state.buildings.garden.built:
		return building_goal("garden","Тихий сад","Травы для кафе и подарков.")
	if not game.state.buildings.cafe.built:
		return building_goal("cafe","Кафе у дороги","Восстанови кафе, чтобы познакомиться с Мирой.")
	var mira: Dictionary = game.profiles.mira.scenes[0]
	if not mira.id in game.state.characters.mira.readScenes:
		return {"icon":"mira-thumb","kicker":"НОВАЯ ЖИТЕЛЬНИЦА","title":"Мира ждёт в кафе","detail":"Открой её первую историю: «Заказ у окна».","action":"Поговорить с Мирой  ›","open":show_character.bind("mira")}
	var neighbors: Dictionary = game.lookup(game.profiles.mira.scenes,"scene.mira.neighbors")
	if not neighbors.is_empty() and game.may_read(neighbors) and not neighbors.id in game.state.characters.mira.readScenes:
		return {"icon":"mira-thumb","kicker":"ВСТРЕЧА  /  ИВА И МИРА","title":neighbors.title,"detail":"У кафе готовят угощение для смотрителей.","action":"К Иве и Мире  ›","open":show_story.bind(neighbors)}
	if not game.state.flags.get("chapter.1.woods_cleared",false):
		return {"icon":"nav-map","kicker":"СЛЕДУЮЩАЯ ЗАЦЕПКА","title":"След уходит в туманный лес","detail":"Узнай, почему на дороге остался осколок маячного стекла.","action":"К туманному лесу  ›","open":show_route.bind(game.lookup(game.world.routes,"route.fog_woods"))}
	if game.state.flags.get("ending.lighthouse_lit",false):
		for chapter in game.campaign.get("chapters",[]):
			if game.state.flags.get(chapter.unlock,false) and not game.state.flags.get(chapter.complete,false):
				return {"icon":"nav-map","kicker":"НОВАЯ ГЛАВА","title":chapter.name,"detail":"Выбери одну из двух троп к боссу.","action":"К новой области  ›","open":show_area.bind("area."+chapter.id)}
		return {"icon":"nav-town","kicker":"КАМПАНИЯ ЗАВЕРШЕНА","title":"Путники возвращаются","detail":"Можно добрать пропущенные маршруты и находки.","action":"Открыть журнал  ›","open":show_journal}
	return {"icon":"nav-map","kicker":"СЛЕДУЮЩИЙ ВЫБОР","title":"Найдём следующий маршрут?","detail":"Лес даёт травы, лесопилка — руду для снаряжения.","action":"Открыть карту  ›","open":show_expedition}

func building_goal(id: String, title: String, detail: String) -> Dictionary:
	var building: Dictionary = game.lookup(game.world.buildings,id)
	var available: bool = game.can_spend(building.cost)
	return {"icon":"nav-town","kicker":"ПОСЁЛОК","title":title,"detail":detail if available else "Не хватает ресурсов. Старая дорога приносит монеты и дерево.","action":"К зданию  ›" if available else "К маршрутам  ›","open":open_building.bind(id) if available else show_expedition}

func open_building(id: String) -> void:
	site = SITE_IDS.find(id)
	show_building()

const SITE_IDS := ["expedition_post","atelier","smithy","garden","home","cafe","herbalist"]
const RESOURCE_NAMES := {"coin":"монеты","wood":"дерево","herb":"травы","stone":"камень","ore":"руда","cloth":"ткань"}
const SLOTS := {"weapon":"Оружие","armor":"Доспех","accessory":"Аксессуар","talisman":"Талисман"}
const GEAR_ICONS := {"gear.rusty_sword":"gear-blade","gear.moon_blade":"gear-blade","gear.ash_bow":"gear-bow","gear.iron_spear":"gear-spear","gear.ranger_dagger":"gear-dagger","gear.beacon_key":"gear-key","gear.red_scarf":"gear-scarf","gear.silver_pin":"gear-brooch","gear.ridge_knife":"gear-dagger","gear.ridge_spear":"gear-spear","gear.kiln_bow":"gear-bow","gear.kiln_ring":"gear-brooch"}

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
	var n := button(title,Rect2(0,0,350,64),action,strong)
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
	if progress.unlocked:
		list_text(list,"Боевой уровень %d" % int(progress.level),"Опыт получают участники победившего отряда.")
	if progress.unlocked and p.materials.get("costumes",[]).size() > 1:
		list_button(list,"Костюм на улице  ›",show_resident_costumes.bind(id))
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

func show_resident_costumes(id: String) -> void:
	clear("costumes")
	var profile: Dictionary = game.profiles[id]
	header("Костюм · "+profile.name)
	art(resident_texture(id),Rect2(83,128,224,268),TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
	var list := section_list(Rect2(16,415,358,329))
	var costume = game.state.characters[id].get("costume","default")
	for option in profile.materials.get("costumes",[]):
		var current: bool = costume == option.id
		list_button(list,option.name + ("  ✓" if current else ""),func():
			commit(game.set_resident_costume.bind(id,option.id),show_resident_costumes.bind(id)),not current)
	list_button(list,"‹ К жителю",show_character.bind(id))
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
	button("‹",Rect2(12,21,64,64),show_character.bind(p.id))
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
		if id == "cafe" and game.state.characters.get("mira",{}).get("unlocked",false):
			list_button(list,"Поговорить с Мирой  ›",show_character.bind("mira"),true,true)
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
	hero_layers(page,Rect2(16,130,165,172))
	var h: Dictionary = game.state.hero
	word("УРОВЕНЬ %d" % int(h.level),Rect2(198,151,172,26),14,GOLD)
	word("Здоровье  %d" % int(h.maxHp),Rect2(198,187,172,25),16)
	word("Атака  %d" % int(h.attack),Rect2(198,221,172,25),16)
	word("Защита  %d" % int(h.defense),Rect2(198,255,172,25),16)
	var target_xp: int = game.xp_goal()
	word("%d / %d XP" % [int(h.experience),target_xp] if target_xp > 0 else "Макс. уровень",Rect2(198,282,172,24),13,GOLD)
	var list := section_list(Rect2(16,326,358,417))
	list_button(list,"Развитие  ·  %d очк." % int(h.developmentPoints),show_talents,true,h.developmentPoints > 0)
	for slot in SLOTS:
		var item = game.state.equipment[slot]
		list_button(list,SLOTS[slot]+(" · "+gear_name(item) if item else " · пусто"),show_slot.bind(slot))
	list_button(list,"Имя и облик",show_appearance.bind(false))
	var festival: bool = hero_look().get("costume") == "festival"
	if game.state.buildings.atelier.built or festival:
		list_button(list,"Надеть повседневный костюм" if festival else "Надеть костюм фонарей",func():
			commit(game.set_hero_costume.bind("default" if festival else "festival"),show_hero))
	else:
		list_text(list,"Костюм фонарей откроется после восстановления ателье.")
	list_button(list,"Сохранение · экспорт / импорт",show_save)
	navigation("Герой")

func show_talents() -> void:
	clear("talents")
	header("Развитие героя")
	var h: Dictionary = game.state.hero
	var list := section_list()
	var selected: String = h.get("activeTalent","")
	var known: Array = h.get("learnedTalents",[])
	list_text(list,"Свободно очков: %d" % int(h.developmentPoints),"Одну изученную способность можно взять в бой. Смена бесплатна.")
	for talent in game.campaign.get("talents",[]):
		var learned: bool = talent.id in known
		var active: bool = talent.id == selected
		var requirement := ""
		if not learned and h.level < talent.level:
			requirement += " · ур. %d" % int(talent.level)
		if not learned and talent.has("requires") and not talent.requires in known:
			requirement += " · сначала «%s»" % ability_name(talent.requires)
		list_text(list,talent.role+" · "+talent.name+requirement,talent.description)
		if active:
			list_text(list,"Уже выбрана")
		elif learned:
			list_button(list,"Выбрать: "+talent.name,func(): commit(game.select_talent.bind(talent.id),show_talents),true,true)
		else:
			list_button(list,"Изучить за 1 очко",func(): commit(game.learn_talent.bind(talent.id),show_talents),game.talent_available(talent.id),true)
	list_text(list,"Тренировка характеристик","Альтернатива изучению способности: постоянный бонус за 1 очко.")
	for choice in game.world.hero.developmentChoices:
		var detail := "+%d к атаке" % int(choice.attack) if choice.has("attack") else ("+%d ОЗ" % int(choice.hp) if choice.has("hp") else "+%d к защите" % int(choice.defense))
		list_button(list,choice.name+" · "+detail,func(): commit(game.train.bind(choice.id),show_talents),h.developmentPoints > 0)
	if not known.is_empty() or not h.developmentChoices.is_empty():
		list_button(list,"Вернуть все очки развития",confirm_respec)
	list_button(list,"‹ К герою",show_hero)
	navigation("Герой")

func confirm_respec() -> void:
	var confirm := ConfirmationDialog.new()
	confirm.dialog_text = "Вернуть потраченные очки? Уровень, инвентарь и уже начатый бой не изменятся."
	page.add_child(confirm)
	confirm.confirmed.connect(func(): commit(game.reset_development,show_talents))
	confirm.popup_centered()

func ability_name(id: String) -> String:
	if id == "":
		return "Без способности"
	if id == "warm_mist":
		return "Тёплый туман"
	return game.lookup(game.campaign.get("talents",[]),id).get("name",id)

func gear_name(id: String) -> String:
	var stats: Dictionary = game.gear_stats(game.state,id)
	return stats.get("name",id) + (" +%d" % int(stats.rank) if stats.get("rank",0) > 0 else "")

func gear_caption(item: Dictionary) -> String:
	var line := "Атака %d · Защита %d" % [int(item.get("attack",0)),int(item.get("defense",0))]
	return line + (" · "+ability_name(item.ability) if item.has("ability") else "")

func hero_look() -> Dictionary:
	var look = game.state.hero.get("appearance")
	return look if look is Dictionary else {}

func hero_sprite(look: Dictionary, variant := "walk") -> String:
	var key := "weaver" if look.get("hair") == "long" else "traveler"
	return key + "-" + ("festival" if variant == "walk" and look.get("costume") == "festival" else variant)

func color_hero(portrait: TextureRect, color: String) -> void:
	var hue := ShaderMaterial.new()
	hue.shader = HERO_HUE
	hue.set_shader_parameter("angle",deg_to_rad({"moss":34.0,"dusk":-26.0}.get(color,0.0)))
	portrait.material = hue

func appearance_option(title: String, labels: Array[String], index: int, y: float) -> OptionButton:
	word(title,Rect2(22,y,122,44),15,GOLD)
	var field := OptionButton.new()
	for label in labels:
		field.add_item(label)
	field.select(maxi(index,0))
	place(field,Rect2(155,y,213,44))
	return field

func show_appearance(first: bool) -> void:
	clear("appearance")
	header("Прибытие" if first else "Облик героя")
	var look := hero_look()
	var entry := LineEdit.new()
	entry.text = "" if first else game.state.hero.name
	entry.placeholder_text = "Имя героя"
	entry.max_length = 32
	place(entry,Rect2(22,386,346,48))
	var gender := appearance_option("Обращение",["По имени","Путница","Путник"],Game.HERO_GENDERS.find(game.state.hero.get("gender")),454)
	var hair := appearance_option("Волосы",["Короткие","Длинные"],Game.HERO_HAIR.find(look.get("hair")),505)
	var color := appearance_option("Цвет",["Янтарь","Мох","Сумерки"],Game.HERO_COLORS.find(look.get("color")),556)
	var portrait := art(hero_sprite(look),Rect2(68,118,254,248),TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
	color_hero(portrait,Game.HERO_COLORS[color.selected])
	var preview := func(_index: int):
		var next := look.duplicate()
		next.hair = Game.HERO_HAIR[hair.selected]
		portrait.texture = load(ASSETS+hero_sprite(next)+".webp")
		color_hero(portrait,Game.HERO_COLORS[color.selected])
	hair.item_selected.connect(preview)
	color.item_selected.connect(preview)
	var confirm := button("Войти в деревню" if first else "Сохранить",Rect2(22,632,346,50),func():
		commit(func(): return game.configure_hero(entry.text,Game.HERO_GENDERS[gender.selected],Game.HERO_HAIR[hair.selected],Game.HERO_COLORS[color.selected]),show_town if first else show_hero),true)
	confirm.disabled = entry.text.strip_edges().is_empty()
	entry.text_changed.connect(func(value): confirm.disabled = value.strip_edges().is_empty())
	if not first:
		navigation("Герой")

func show_slot(slot: String) -> void:
	clear("slot")
	header(SLOTS[slot])
	var list := section_list()
	list_button(list,"‹ К герою",show_hero)
	var equipped = game.state.equipment[slot]
	if equipped != null:
		list_text(list,"Надето: "+gear_name(equipped),gear_caption(game.gear_stats(game.state,equipped)))
		list_button(list,"Улучшить в кузнице",show_upgrade.bind(equipped,slot),game.state.buildings.smithy.built)
		if not game.state.buildings.smithy.built:
			list_text(list,"Для улучшений восстанови кузницу.")
		list_button(list,"Снять",func(): commit(game.equip.bind(slot,null),show_hero))
	for item in game.world.items:
		if item.kind == "gear" and item.slot == slot and game.state.inventory.get(item.id,0) > 0 and item.id != equipped:
			list_text(list,gear_name(item.id),gear_caption(game.gear_stats(game.state,item.id)))
			list_button(list,item.name+"  ·  надеть",func(): commit(game.equip.bind(slot,item.id),show_hero),true,true)
	navigation("Герой")

func show_upgrade(id: String,slot: String) -> void:
	clear("upgrade")
	header("Кузница")
	var list := section_list()
	list_text(list,gear_name(id),gear_caption(game.gear_stats(game.state,id)))
	var cost: Dictionary = game.workshop_cost(id)
	if cost.is_empty():
		list_text(list,"Предельная ступень: +5.")
	else:
		list_text(list,"Следующее улучшение","Каждая ненулевая характеристика вырастет на 1. Улучшенный экземпляр сохраняется при смене вещи.")
		list_text(list,"Стоимость",cost_text(cost))
		list_button(list,"Улучшить",func(): commit(game.upgrade_gear.bind(id),show_upgrade.bind(id,slot)),game.can_spend(cost),true)
	list_button(list,"‹ К снаряжению",show_slot.bind(slot))
	navigation("Герой")

func signed_changes(changes: Dictionary) -> String:
	var labels := PackedStringArray()
	for id in changes:
		var delta := int(changes[id])
		if delta != 0:
			labels.append("%s%d %s" % ["+" if delta > 0 else "",delta,name_of(id)])
	return " · ".join(labels)

func show_offline() -> void:
	var report = game.state.get("offlineReport")
	if report == null:
		show_town()
		return
	clear("offline")
	header("С возвращением")
	var list := section_list(Rect2(16,157,358,488))
	list_text(list,"Пока тебя не было","Учтено %d из %d мин." % [floori(float(report.credited)/60.0),floori(float(report.elapsed)/60.0)])
	if report.credited < report.elapsed:
		list_text(list,"Не больше 24 часов за одно отсутствие.")
	var changes := signed_changes(report.resources)
	var items := signed_changes(report.items)
	list_text(list,"Посёлок",changes if changes != "" else "Без изменений ресурсов")
	if items != "":
		list_text(list,"Предметы",items)
	if report.ready or report.banked > 0:
		list_text(list,"Экспедиция","Награды выдаются на карте по возвращении отряда.")
	button("Продолжить  ›",Rect2(19,674,352,66),func(): commit(game.dismiss_absence,show_town),true)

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

func can_claim() -> bool:
	var run = game.state.expedition
	return run != null and not run.rewardClaimed and (run.ready or run.bankedRuns > 0)

func remaining_text() -> String:
	var run = game.state.expedition
	if run == null:
		return ""
	if run.rewardClaimed:
		return "Награда получена"
	if run.ready:
		return "Отряд вернулся"
	return "В пути · "+duration_text(int(run.remainingSeconds)) + ("   +%d проходов" % int(run.bankedRuns) if run.bankedRuns > 0 else "")

func show_expedition() -> void:
	clear("expedition")
	header("Экспедиции")
	art("region-0",Rect2(15,124,360,138))
	veil(Rect2(15,201,360,61),PackedFloat32Array([0.0,1.0]),PackedColorArray([Color(0.071,0.063,0.118,0),INK]))
	timer_line = word(remaining_text(),Rect2(26,230,338,28),16,GOLD)
	var list := section_list(Rect2(16,274,358,469))
	var run = game.state.expedition
	list_button(list,"Журнал находок · %d/%d" % [game.discovered_notes().size(),game.journal.size()],show_journal)
	if game.state.pendingRewards != null:
		list_button(list,"Последний отчёт",show_battle)
	if run != null and not run.rewardClaimed:
		list_text(list,game.lookup(game.world.routes,run.routeId).name)
		list_button(list,"Взять награду",func(): commit(game.claim,show_battle),run.ready or run.bankedRuns>0,true)
		if run.autoRepeat:
			list_button(list,"Остановить автоповтор",func(): commit(func(): run.autoRepeat=false;return true,show_expedition))
		if not run.ready and run.bankedRuns == 0:
			list_button(list,"Отозвать отряд",confirm_recall)
	else:
		var areas: Array = game.world.areas.duplicate()
		areas.reverse()
		for area in areas:
			var routes: Array = game.world.routes.filter(func(r): return r.area == area.id)
			var open: bool = routes.any(func(r): return game.route_open(r))
			var done: int = routes.filter(func(r): return game.mastered(r)).size()
			if open:
				list_button(list,"%s · %d/%d" % [area.name,done,routes.size()],show_area.bind(area.id),true,done<routes.size())
			elif not area.has("artArea"):
				list_button(list,area.name+" · закрыто",show_area.bind(area.id),false)
	navigation("Карта")

func confirm_recall() -> void:
	var confirm := ConfirmationDialog.new()
	confirm.dialog_text = "Отозвать отряд? Этот незавершённый поход не принесёт добычу."
	page.add_child(confirm)
	confirm.confirmed.connect(func(): commit(game.abandon_run,show_expedition))
	confirm.popup_centered()

func duration_text(seconds: int) -> String:
	return "%d с" % seconds if seconds < 60 else ("%d мин %02d с" % [seconds/60,seconds%60] if seconds%60 else "%d мин" % (seconds/60))

func show_area(id: String) -> void:
	clear("area")
	var area: Dictionary = game.lookup(game.world.areas,id)
	header("Карта")
	var list := section_list()
	list_text(list,area.name,"Сверь особенности противников и ожидаемую добычу перед выходом.")
	for route in game.world.routes:
		if route.area != id:
			continue
		var label: String = route.name + ("  ✓" if game.mastered(route) else "  ·  "+duration_text(int(route.durationSeconds)))
		if route.has("requiresAny") and not game.route_open(route):
			list_text(list,"Босс откроется после завершения любой из двух троп.")
		list_button(list,label,show_route.bind(route),game.route_open(route),route.get("boss",false))
	list_button(list,"‹ К экспедициям",show_expedition)
	navigation("Карта")

func show_journal() -> void:
	clear("journal")
	header("Журнал находок")
	var list := section_list()
	var notes: Array = game.discovered_notes()
	if notes.is_empty():
		list_text(list,"Пока здесь пусто","Сюжетные находки появляются после первой победы на маршруте.")
	for entry in notes:
		list_text(list,"%s · %s" % [entry.route,entry.note.title],entry.note.text)
	list_button(list,"К экспедициям",show_expedition)
	navigation("Карта")

func route_art(route: Dictionary, prefix: String) -> String:
	# Original catalog has one illustration per area.
	for i in range(game.world.areas.size()):
		if game.world.areas[i].id == route.get("area"):
			var key := "%s-%d" % [prefix,int(game.world.areas[i].get("artArea",i))]
			if ResourceLoader.exists(ASSETS + key + ".webp"):
				return key
	return prefix + "-0"

func bundle_text(bundle: Dictionary) -> String:
	var reward := cost_text(bundle.get("resources",{}))
	var items := cost_text(bundle.get("items",{}))
	return reward + (" · " if reward != "" and items != "" else "") + items

func show_route(route: Dictionary) -> void:
	clear("route")
	header("Подготовка")
	art(route_art(route,"field"),Rect2(16,122,358,191))
	art(route_art(route,"enemy"),Rect2(239,135,118,144),TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
	var list := section_list(Rect2(16,324,358,420))
	var veterans: bool = game.mastered(route)
	var names := PackedStringArray()
	for id in game.state.party:
		names.append(fighter_name(id))
	list_text(list,route.name,"Время: %s · Отряд: %s" % [duration_text(int(route.durationSeconds)),", ".join(names)])
	var mechanic: Dictionary = game.campaign.get("mechanics",{}).get(route.get("mechanic",""),{})
	if not mechanic.is_empty():
		list_text(list,mechanic.label,mechanic.hint)
	var skills := PackedStringArray()
	for id in game.hero_abilities(game.state):
		skills.append(ability_name(id))
	if not skills.is_empty():
		list_text(list,"Способности героя",", ".join(skills))
	var loot: Dictionary = game.preview_reward(route)
	var xp_reward := int(route.get("experienceReward",15*int(route.get("power",1))))
	if veterans:
		xp_reward = int(route.get("repeatExperience",maxi(1,floori(float(route.get("experienceReward",15))/4))))
	list_text(list,"За победу при повторе" if veterans else "За первую победу",bundle_text(loot) + " · %d опыта" % xp_reward)
	list_button(list,"Отправить отряд",func(): commit(game.start_run.bind(route.id,false),show_expedition),true,true)
	if veterans:
		list_button(list,"Отправить с автоповтором",func(): commit(game.start_run.bind(route.id,true),show_expedition))
	else:
		list_text(list,"Автоповтор откроется после первой победы.")
	navigation("Карта")

func fighter_name(id: String) -> String:
	return game.state.hero.name if id == "hero" else game.profiles.get(id,{}).get("name",id)

func show_battle() -> void:
	var r = game.state.pendingRewards
	if r == null:
		show_expedition()
		return
	clear("battle")
	header("Победа" if r.won else "Отряд отступил")
	var route: Dictionary = game.lookup(game.world.routes,r.routeId)
	art(route_art(route,"field"),Rect2(16,124,358,215))
	art(route_art(route,"enemy"),Rect2(216,149,140,165),TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
	var list := section_list(Rect2(16,351,358,393))
	list_text(list,route.get("name","Экспедиция"),"На складе: "+bundle_text(r.rewards))
	var note: Dictionary = game.report_note(r)
	if not note.is_empty():
		list_text(list,note.title,note.text)
		list_button(list,"Журнал находок",show_journal)
	var log: Array = r.battle.get("log",[])
	list_text(list,"Опыт: %d  ·  Проходы: %d" % [int(r.experience),int(r.completedRuns)])
	if not log.is_empty():
		list_button(list,"Смотреть бой  ›",start_replay,true,true)
	if not r.won:
		list_text(list,"Попробуй с другим отрядом или оружием.","В неудачном походе экипировка не теряется. Добыть материалы можно на старой дороге.")
		list_button(list,"К герою",show_hero)
	list_button(list,"К экспедициям",show_expedition)
	navigation("Карта")

func start_replay() -> void:
	replay_turn = 0
	show_replay()

func show_replay() -> void:
	var result = game.state.pendingRewards
	if result == null or replay_turn >= result.battle.get("log",[]).size():
		show_battle()
		return
	clear("replay")
	var route: Dictionary = game.lookup(game.world.routes,result.routeId)
	var turn: Dictionary = result.battle.log[replay_turn]
	header("Бой · раунд %d/%d" % [int(turn.round),int(result.battle.rounds)])
	art(route_art(route,"field"),Rect2(16,119,358,278))
	var foe := art(route_art(route,"enemy"),Rect2(218,136,140,176),TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
	if not turn.attacks.is_empty():
		var jump := create_tween().bind_node(page)
		jump.tween_property(foe,"position:x",230.0,0.12)
		jump.tween_property(foe,"position:x",218.0,0.15)
	word("Противник   %d / %d" % [int(turn.enemyHp),int(result.battle.enemyMaxHp)],Rect2(26,142,182,32),15)
	var i := 0
	for fighter in turn.partyHp:
		word("%s  ·  %d ОЗ" % [fighter_name(fighter.id),int(fighter.hp)],Rect2(26,193+i*31,180,28),14)
		i += 1
	var list := section_list(Rect2(16,412,358,244))
	for attack in turn.attacks:
		var action := ""
		if attack.has("ability"):
			action = " · " + ability_name(attack.ability)
		list_text(list,"%s: −%d ОЗ%s" % [fighter_name(attack.actor),int(attack.damage),action])
	for cue in turn.get("cues",[]):
		match cue.type:
			"mark": list_text(list,"%s: метка «%s»" % [fighter_name(cue.actor),{"dew":"роса","ember":"уголь"}.get(cue.element,cue.element)])
			"heal": list_text(list,"%s лечит %s: +%d ОЗ" % [fighter_name(cue.actor),fighter_name(cue.target),int(cue.amount)])
			"guard": list_text(list,"%s прикрывает %s" % [fighter_name(cue.actor),fighter_name(cue.target)])
			"surge": list_text(list,"Противник усиливает удар")
	if not turn.incoming.is_empty():
		list_text(list,"%s получает −%d ОЗ" % [fighter_name(turn.incoming.target),int(turn.incoming.damage)])
	button("Пропустить  ›",Rect2(19,674,352,66),show_battle,true)
	var next := create_tween().bind_node(page)
	next.tween_interval(1.6)
	next.tween_callback(func(): replay_turn += 1;show_replay())
	navigation("Карта")
