extends RefCounted

const HERO_GENDERS := ["unspecified","female","male"]
const HERO_HAIR := ["short","long"]
const HERO_COLORS := ["amber","moss","dusk"]

var world: Dictionary
var journal: Dictionary
var campaign: Dictionary = {}
var profiles: Dictionary = {}
var state: Dictionary
var save_path: String
var error := ""

func _init(path := "user://aniidle.json", now: int = -1):
	save_path = path
	world = read_json("res://world.json")
	var notes = read_json("res://journal.json")
	journal = notes if notes is Dictionary else {}
	var extra = read_json("res://campaign.json")
	if extra is Dictionary:
		campaign = extra
		for field in ["areas","routes","items"]:
			world[field].append_array(campaign.get(field,[]))
		journal.merge(campaign.get("journal",{}))
		for route in world.routes:
			if campaign.get("earlyExperience",{}).has(route.id):
				route.experienceReward = campaign.earlyExperience[route.id]
	for id in read_json("res://content/index.json"):
		profiles[id] = read_json("res://content/characters/%s.json" % id)
	state = fresh(unix() if now == -1 else now)
	if FileAccess.file_exists(save_path):
		var raw = read_json(save_path)
		if validate(raw):
			state = with_new_profiles(raw)
			normalize_hero_setup()
		else:
			error = "Сохранение не читается. Исходный файл не изменён."

func read_json(path: String) -> Variant:
	var parser := JSON.new()
	if parser.parse(FileAccess.get_file_as_string(path)) != OK:
		return null
	return parser.data

func unix() -> int:
	return int(Time.get_unix_time_from_system())

func fresh(now: int) -> Dictionary:
	var s := {"version":world.saveVersion,"created":false,"chapter":world.startChapter,"hero":{"name":world.hero.name,"gender":"unspecified","appearance":{},"level":1,"experience":0,"totalExperience":0,"developmentPoints":0,"developmentChoices":[]},"resources":world.resources.duplicate(),"inventory":{},"equipment":{"weapon":null,"armor":null,"accessory":null,"talisman":null},"buildings":{},"party":["hero"],"characters":{},"flags":{},"sceneProgress":{},"expedition":null,"productionRemainders":{},"lastUtc":now,"pendingRewards":null}
	for b in world.buildings:
		s.buildings[b.id] = {"built":b.get("startsBuilt",false),"level":1 if b.get("startsBuilt",false) else 0}
	for id in profiles:
		s.characters[id] = profile_defaults(id)
	s.hero.merge(hero_stats(s),true)
	return s

func profile_defaults(id: String) -> Dictionary:
	return {"unlocked":profiles[id].get("startsUnlocked",false),"friendship":0,"romance":0,"readScenes":[],"decisions":{},"job":null,"level":1}

func with_new_profiles(s: Dictionary) -> Dictionary:
	for id in profiles:
		if not s.characters.has(id):
			s.characters[id] = profile_defaults(id)
	return s

func normalize_hero_setup() -> void:
	# Old native saves have no creation marker and must resume, not restart.
	if not state.get("created") is bool:
		state.created = true

func configure_hero(name: String, gender: String, hair: String, color: String) -> bool:
	var clean := name.strip_edges()
	if clean.is_empty() or clean.length() > 32 or gender not in HERO_GENDERS or hair not in HERO_HAIR or color not in HERO_COLORS:
		return false
	if not state.created:
		state.lastUtc = unix()
	state.created = true
	state.hero.name = clean
	state.hero.gender = gender
	var look: Dictionary = state.hero.get("appearance",{}) if state.hero.get("appearance") is Dictionary else {}
	look.merge({"hair":hair,"color":color},true)
	state.hero.appearance = look
	return true

func validate(s: Variant) -> bool:
	if not s is Dictionary or s.get("version") != world.saveVersion:
		return false
	for key in ["hero","resources","inventory","equipment","buildings","characters","flags","sceneProgress","productionRemainders"]:
		if not s.get(key) is Dictionary:
			return false
	if not s.get("party") is Array or s.party.is_empty() or s.party[0] != "hero" or not s.get("lastUtc") is float and not s.get("lastUtc") is int:
		return false
	var seen := {}
	for id in s.party:
		if not id is String or seen.has(id) or (id != "hero" and not profiles.has(id)):
			return false
		seen[id] = true
	for key in ["resources","inventory"]:
		for amount in s[key].values():
			if (not amount is float and not amount is int) or not is_finite(float(amount)) or amount < 0:
				return false
	for p in s.characters.values():
		if not p is Dictionary or not p.get("readScenes") is Array or not p.get("decisions") is Dictionary:
			return false
	for b in world.buildings:
		var p = s.buildings.get(b.id)
		if not p is Dictionary or not p.get("built") is bool or int(p.get("level",-1)) < 0:
			return false
	if s.has("gearRanks"):
		if not s.gearRanks is Dictionary:
			return false
		for id in s.gearRanks:
			var rank = s.gearRanks[id]
			if typeof(rank) not in [TYPE_INT,TYPE_FLOAT] or not is_finite(float(rank)) or rank < 0 or rank > campaign.get("workshop",[]).size() or rank != int(rank) or lookup(world.items,id).get("kind") != "gear":
				return false
	if s.hero.has("learnedTalents") and not s.hero.learnedTalents is Array:
		return false
	if s.hero.has("activeTalent") and not s.hero.activeTalent is String:
		return false
	if s.has("offlineReport"):
		var report = s.offlineReport
		if not report is Dictionary or not report.get("resources") is Dictionary or not report.get("items") is Dictionary or not report.get("ready") is bool:
			return false
		for field in ["elapsed","credited","banked"]:
			if typeof(report.get(field)) not in [TYPE_INT,TYPE_FLOAT]:
				return false
	var run = s.get("expedition")
	if run != null and (not run is Dictionary or lookup(world.routes,run.get("routeId")).is_empty() or not run.get("battle") is Dictionary or not run.get("party") is Array):
		return false
	return true

func save() -> bool:
	if not error.is_empty():
		return false
	var file := FileAccess.open(save_path + ".tmp", FileAccess.WRITE)
	if not file:
		return false
	file.store_string(JSON.stringify(state))
	file.flush()
	var result := file.get_error()
	file.close()
	return result == OK and DirAccess.rename_absolute(save_path + ".tmp",save_path) == OK

func import_text(value: String) -> bool:
	var parser := JSON.new()
	if parser.parse(value) != OK or not validate(parser.data):
		return false
	var prior := state
	state = with_new_profiles(parser.data)
	normalize_hero_setup()
	state.hero.merge(hero_stats(state),true)
	if not save():
		state = prior
		return false
	return true

func lookup(list: Array, id: Variant) -> Dictionary:
	for row in list:
		if row.id == id:
			return row
	return {}

func put(target: Dictionary,id: String, delta: float, cap := INF) -> void:
	target[id] = clampf(float(target.get(id,0)) + delta, 0.0, cap)

func hero_stats(s: Dictionary) -> Dictionary:
	var level := int(s.hero.get("level",1))
	var result := {"maxHp":int(world.hero.baseHp)+(level-1)*int(world.hero.hpPerLevel),"attack":int(world.hero.baseAttack)+(level-1)*int(world.hero.attackPerLevel),"defense":0}
	for id in s.equipment.values():
		var item := gear_stats(s,id)
		result.attack += int(item.get("attack",0))
		result.defense += int(item.get("defense",0))
	for id in s.hero.get("developmentChoices",[]):
		var item := lookup(world.hero.developmentChoices,id)
		result.maxHp += int(item.get("hp",0))
		result.attack += int(item.get("attack",0))
		result.defense += int(item.get("defense",0))
	return result

func xp_goal() -> int:
	return int(world.progression.xpPerLevel) * int(state.hero.level) if state.hero.level < world.progression.maxLevel else 0

func gear_stats(s: Dictionary,id: Variant) -> Dictionary:
	var item := lookup(world.items,id)
	if item.is_empty():
		return {}
	var stats := item.duplicate()
	var rank := int(s.get("gearRanks",{}).get(id,0))
	for key in ["attack","defense"]:
		var base := int(stats.get(key,0))
		stats[key] = base + rank if base > 0 else 0
	stats.rank = rank
	return stats

func workshop_cost(id: String) -> Dictionary:
	var table: Array = campaign.get("workshop",[])
	var rank := int(state.get("gearRanks",{}).get(id,0))
	return table[rank] if rank >= 0 and rank < table.size() else {}

func upgrade_gear(id: String) -> bool:
	var owned: bool = id in state.equipment.values() or state.inventory.get(id,0) > 0
	var cost := workshop_cost(id)
	if not state.buildings.smithy.built or not owned or lookup(world.items,id).get("kind") != "gear" or cost.is_empty() or not can_spend(cost):
		return false
	spend(cost)
	if not state.has("gearRanks"):
		state.gearRanks = {}
	state.gearRanks[id] = int(state.gearRanks.get(id,0))+1
	state.hero.merge(hero_stats(state),true)
	return true

func talent_available(id: String) -> bool:
	var talent := lookup(campaign.get("talents",[]),id)
	var known: Array = state.hero.get("learnedTalents",[])
	return not talent.is_empty() and not id in known and state.hero.developmentPoints > 0 and state.hero.level >= talent.level and (not talent.has("requires") or talent.requires in known)

func learn_talent(id: String) -> bool:
	if not talent_available(id):
		return false
	if not state.hero.has("learnedTalents"):
		state.hero.learnedTalents = []
	state.hero.learnedTalents.append(id)
	state.hero.developmentPoints -= 1
	return select_talent(id)

func select_talent(id: String) -> bool:
	if id != "" and not id in state.hero.get("learnedTalents",[]):
		return false
	state.hero.activeTalent = id
	return true

func hero_abilities(s: Dictionary) -> Array:
	var result := []
	var talent: String = s.hero.get("activeTalent","")
	if talent != "" and talent in s.hero.get("learnedTalents",[]):
		result.append(talent)
	for id in s.equipment.values():
		var ability = lookup(world.items,id).get("ability")
		if ability != null and not ability in result:
			result.append(ability)
	return result

func abandon_run() -> bool:
	var run = state.expedition
	if run == null or run.rewardClaimed or run.ready or run.bankedRuns > 0:
		return false
	state.expedition = null
	return true

func xp(amount: int) -> void:
	var h: Dictionary = state.hero
	h.experience += amount
	h.totalExperience += amount
	while h.level < world.progression.maxLevel and h.experience >= world.progression.xpPerLevel * h.level:
		h.experience -= world.progression.xpPerLevel * h.level
		h.level += 1
		h.developmentPoints += 1
	h.merge(hero_stats(state),true)

func companion_xp(ids: Array, amount: int) -> void:
	for id in ids:
		if id == "hero" or not state.characters.has(id):
			continue
		var progress: Dictionary = state.characters[id]
		var level := maxi(1,int(progress.get("level",1)))
		var earned := int(progress.get("combatExperience",0))+amount
		while level < 15 and earned >= 75*level:
			earned -= 75*level
			level += 1
		progress.level = level
		progress.combatExperience = earned

func reset_development() -> bool:
	var h: Dictionary = state.hero
	var spent: int = h.get("developmentChoices",[]).size()+h.get("learnedTalents",[]).size()
	if spent <= 0:
		return false
	h.developmentPoints += spent
	h.developmentChoices = []
	h.learnedTalents = []
	h.activeTalent = ""
	h.merge(hero_stats(state),true)
	return true

func train(id: String) -> bool:
	if state.hero.developmentPoints <= 0 or lookup(world.hero.developmentChoices,id).is_empty():
		return false
	state.hero.developmentPoints -= 1
	state.hero.developmentChoices.append(id)
	state.hero.merge(hero_stats(state),true)
	return true

func equip(slot: String, id: Variant) -> bool:
	if not state.equipment.has(slot):
		return false
	if state.equipment[slot] == id:
		return true
	var item := lookup(world.items,id)
	if id != null and (item.get("kind") != "gear" or item.get("slot") != slot or state.inventory.get(id,0) < 1):
		return false
	var old = state.equipment[slot]
	if old != null:
		put(state.inventory,old,1)
	state.equipment[slot] = id
	if id != null:
		put(state.inventory,id,-1)
	state.hero.merge(hero_stats(state),true)
	return true

func toggle_party(id: String) -> bool:
	if not state.characters.get(id,{}).get("unlocked",false):
		return false
	if id in state.party:
		state.party.erase(id)
	elif state.party.size() < world.expedition.partySize:
		state.party.append(id)
	else:
		return false
	return true

func can_spend(cost: Dictionary, items := false) -> bool:
	for id in cost:
		if state.resources.get(id,0) + (state.inventory.get(id,0) if items else 0) < cost[id]:
			return false
	return true

func spend(cost: Dictionary, items := false) -> void:
	for id in cost:
		var count := minf(state.inventory.get(id,0),cost[id]) if items else 0.0
		if count > 0:
			put(state.inventory,id,-count)
		put(state.resources,id,-(cost[id]-count))

func build(id: String) -> bool:
	var b := lookup(world.buildings,id)
	if b.is_empty():
		return false
	var p: Dictionary = state.buildings[id]
	var cost: Dictionary = b.get("cost",{}).duplicate()
	if p.built:
		if p.get("upgrade") != null or p.level >= b.get("maxLevel",3):
			return false
		for key in cost:
			cost[key] *= p.level
	if not can_spend(cost):
		return false
	spend(cost)
	if p.built:
		p.upgrade = {"targetLevel":p.level+1,"remainingSeconds":b.get("upgradeDurationSeconds",300)}
	else:
		p.built = true
		p.level = 1
	unlock()
	return true

func assign(id: String, building: String) -> bool:
	if not state.characters.get(id,{}).get("unlocked",false) or not state.buildings.get(building,{}).get("built",false) or not building in profiles[id].settlement.get("venues",[]):
		return false
	state.characters[id].job = building
	return true

func craft(id: String) -> bool:
	var item := lookup(world.recipes,id)
	if item.is_empty() or (item.has("building") and not state.buildings.get(item.building,{}).get("built",false)) or not can_spend(item.get("cost",{}),true):
		return false
	spend(item.get("cost",{}),true)
	put(state.inventory,item.itemId,item.get("amount",1))
	return true

func set_hero_costume(id: String) -> bool:
	if id not in ["default","festival"] or (id == "festival" and not state.buildings.atelier.built):
		return false
	var look: Dictionary = state.hero.get("appearance",{}) if state.hero.get("appearance") is Dictionary else {}
	look.costume = id
	state.hero.appearance = look
	return true

func set_resident_costume(character_id: String,id: String) -> bool:
	if not profiles.has(character_id) or not state.characters.get(character_id,{}).get("unlocked",false):
		return false
	if lookup(profiles[character_id].materials.get("costumes",[]),id).is_empty():
		return false
	state.characters[character_id].costume = id
	return true

func gift(id: String, item_id: String) -> bool:
	var item := lookup(world.items,item_id)
	if not state.characters.get(id,{}).get("unlocked",false) or item.get("kind") != "gift" or state.inventory.get(item_id,0) < 1:
		return false
	var favorite: bool = id in item.get("favoriteOf",[]) or item_id in profiles[id].get("gifts",[])
	put(state.inventory,item_id,-1)
	put(state.characters[id],"friendship",item.get("friendship",8) if favorite else 1, profiles[id].get("friendshipCap",100))
	return true

func condition(c: Dictionary) -> bool:
	match c.get("type"):
		"flag": return bool(state.flags.get(c.id,false)) == c.get("value",true)
		"friendship","romance": return state.characters.get(c.characterId,{}).get(c.type,0) >= c.value
		"item": return state.inventory.get(c.id,0) >= c.amount
		"building": return state.buildings.get(c.id,{}).get("level",0) >= c.get("level",0 if c.get("built",true) == false else 1)
		"all": return all_conditions(c.get("conditions",[]))
		"any": return c.get("conditions",[]).any(func(part): return condition(part))
		"not": return not condition(c.condition)
	return false

func all_conditions(list: Array) -> bool:
	return list.all(func(c): return condition(c))

func unlock() -> void:
	for id in profiles:
		if profiles[id].get("startsUnlocked",false) or all_conditions(profiles[id].get("unlock",{}).get("conditions",[])):
			state.characters[id].unlocked = true

func effects(list: Array) -> void:
	for effect in list:
		match effect.type:
			"friendship","romance":
				if state.characters.has(effect.characterId):
					put(state.characters[effect.characterId],effect.type,effect.value)
			"flag": state.flags[effect.id] = effect.get("value",true)
			"resource": put(state.resources,effect.id,effect.amount)
			"item": put(state.inventory,effect.id,effect.amount)

func may_read(scene: Dictionary) -> bool:
	var p: Dictionary = state.characters.get(scene.characterId,{})
	return p.get("unlocked",false) and p.get("friendship",0) >= scene.get("minFriendship",0) and all_conditions(scene.get("conditions",[]))

func open_scene(scene: Dictionary) -> bool:
	if not may_read(scene):
		return false
	if not state.sceneProgress.has(scene.id):
		state.sceneProgress[scene.id] = {"sceneId":scene.id,"nodeId":scene.entry,"done":false,"appliedNodeIds":[],"replay":scene.id in state.characters[scene.characterId].readScenes}
	return true

func node_for(scene: Dictionary) -> Dictionary:
	return lookup(scene.nodes,state.sceneProgress.get(scene.id,{}).get("nodeId"))

func story_step(scene: Dictionary, choice := "") -> bool:
	var row := node_for(scene)
	if row.is_empty():
		return false
	var session: Dictionary = state.sceneProgress[scene.id]
	var next = row.get("next")
	var eligible: bool = not session.replay and not row.id in session.appliedNodeIds
	match row.type:
		"say": pass
		"choice":
			var option := lookup(row.options,choice)
			if option.is_empty():
				return false
			if eligible:
				effects(option.get("effects",[]))
				session.appliedNodeIds.append(row.id)
				state.characters[scene.characterId].decisions[scene.id] = choice
			next = option.get("next",next)
		"condition": next = row["then"] if condition(row.when) else row["else"]
		"effect":
			if eligible:
				effects(row.get("effects",[]))
				session.appliedNodeIds.append(row.id)
		"end":
			if not scene.id in state.characters[scene.characterId].readScenes:
				state.characters[scene.characterId].readScenes.append(scene.id)
			state.sceneProgress.erase(scene.id)
			return true
		_: return false
	session.nodeId = next
	session.done = next == null
	if next == null:
		state.sceneProgress.erase(scene.id)
	return true

func battle(route: Dictionary) -> Dictionary:
	var power := int(route.get("power",1))
	var enemy: Dictionary = route.get("enemy",{"hp":10+power*12,"attack":power+1,"defense":floori(power/2.0)})
	var hp := int(enemy.hp)
	var troops: Array[Dictionary] = []
	for id in state.party:
		if id == "hero":
			var h := hero_stats(state)
			var skills := hero_abilities(state)
			troops.append({"id":id,"hp":h.maxHp,"maxHp":h.maxHp,"attack":h.attack,"defense":h.defense,"abilities":skills,"element":"dew" if "dewcraft" in skills else null})
		elif profiles.has(id):
			var c: Dictionary = profiles[id].combat
			var rank := maxi(0,int(state.characters.get(id,{}).get("level",1))-1)
			var max_hp := int(c.stats.get("hp",30))+rank*3
			troops.append({"id":id,"hp":max_hp,"maxHp":max_hp,"attack":int(c.stats.get("attack",3))+floori(float(rank)/2.0),"defense":int(c.stats.get("defense",0))+floori(float(rank)/3.0),"abilities":c.get("abilities",[]),"element":c.get("element"),"skillName":c.get("skillName",profiles[id].name)})
	var log: Array[Dictionary] = []
	var marks := {}
	var reacted := {}
	for turn in range(1,41):
		var live := troops.filter(func(f): return f.hp > 0)
		if live.is_empty() or hp <= 0:
			break
		var attacks := []
		var cues := []
		for f in live:
			if hp <= 0:
				break
			var armor := maxi(0,int(enemy.get("defense",0))-(4 if "pierce" in f.abilities else 0))
			var damage := maxi(1,int(f.attack)-armor)
			var applied := mini(hp,damage)
			hp -= applied
			attacks.append({"actor":f.id,"damage":applied,"ability":"pierce"} if "pierce" in f.abilities else {"actor":f.id,"damage":applied})
			if "quick_strike" in f.abilities and turn % 3 == 1 and hp > 0:
				applied = mini(hp,ceili(damage/2.0))
				hp -= applied
				attacks.append({"actor":f.id,"damage":applied,"ability":"quick_strike"})
		if hp > 0 and turn % int(world.combat.skillEveryRounds) == 0:
			for f in live:
				if hp <= 0 or f.get("element") == null:
					continue
				marks[f.element] = true
				cues.append({"type":"mark","actor":f.id,"element":f.element})
				for reaction in world.combat.reactions:
					if hp <= 0 or reacted.has(reaction.id) or not reaction.elements.all(func(e): return marks.has(e)):
						continue
					var applied := mini(hp,maxi(1,int(reaction.bonusDamage)-int(enemy.get("defense",0))))
					hp -= applied
					reacted[reaction.id] = true
					for element in reaction.elements:
						marks.erase(element)
					attacks.append({"actor":f.id,"damage":applied,"ability":reaction.id})
		var hit := {}
		if hp > 0:
			var target: Dictionary = live[0]
			for f in live:
				if float(f.hp)/f.maxHp < float(target.hp)/target.maxHp:
					target = f
			var healers := live.filter(func(f): return "heal" in f.abilities or "dewcraft" in f.abilities)
			if turn % 2 == 0 and not healers.is_empty():
				var skilled := healers.filter(func(f): return "dewcraft" in f.abilities)
				var healer: Dictionary = healers[0] if skilled.is_empty() else skilled[0]
				var healed := mini(10 if "dewcraft" in healer.abilities else 6,int(target.maxHp-target.hp))
				target.hp += healed
				if healed > 0:
					cues.append({"type":"heal","actor":healer.id,"target":target.id,"amount":healed})
			var guards := live.filter(func(f): return "guard" in f.abilities or "bulwark" in f.abilities)
			var stronger := guards.filter(func(f): return "bulwark" in f.abilities)
			var guard := 5 if not stronger.is_empty() else (2 if not guards.is_empty() else 0)
			if guard > 0:
				var guardian: Dictionary = stronger[0] if not stronger.is_empty() else guards[0]
				cues.append({"type":"guard","actor":guardian.id,"target":target.id})
			var attack := int(enemy.get("attack",1))
			var mechanic: String = route.get("mechanic","")
			var charged := (mechanic == "rush" and turn%2 == 1) or (mechanic == "storm" and turn%3 == 0) or (mechanic == "reserve" and turn >= 6)
			if charged:
				attack += maxi(3,floori(float(attack)/2.0))
				cues.append({"type":"surge","target":target.id})
			var damage := mini(int(target.hp),maxi(1,attack-int(target.defense)-guard))
			target.hp -= damage
			hit = {"target":target.id,"damage":damage}
		log.append({"round":turn,"attacks":attacks,"enemyHp":hp,"partyHp":troops.map(func(f): return {"id":f.id,"hp":f.hp}),"incoming":hit,"cues":cues})
	return {"won":hp<=0,"rounds":log.size(),"enemyHp":hp,"enemyMaxHp":enemy.hp,"party":troops,"log":log}

func clear_key(route: Dictionary) -> String:
	return route.get("firstFlag","route.clear."+route.id)

func route_open(route: Dictionary) -> bool:
	var any_flags: Array = route.get("requiresAny",[])
	return route.get("requires",[]).all(func(flag): return state.flags.get(flag,false)) and (any_flags.is_empty() or any_flags.any(func(flag): return state.flags.get(flag,false)))

func mastered(route: Dictionary) -> bool:
	return state.flags.get(clear_key(route),false)

func discovered_notes() -> Array[Dictionary]:
	var notes: Array[Dictionary] = []
	for route in world.routes:
		if mastered(route) and journal.has(route.id):
			notes.append({"route":route.name,"note":journal[route.id]})
	return notes

func report_note(report: Dictionary) -> Dictionary:
	if report.get("firstVictory",false) == true and report.get("won",false) == true:
		return journal.get(report.get("routeId"),{})
	return {}

func preview_reward(route: Dictionary) -> Dictionary:
	return normalized(route.rewards.get("repeat",route.get("repeatRewards",route.rewards)) if mastered(route) else route.rewards.get("first",route.rewards))

func start_run(id: String, repeat := false) -> bool:
	var route := lookup(world.routes,id)
	if route.is_empty() or not route_open(route) or (repeat and not mastered(route)) or (state.expedition != null and not state.expedition.rewardClaimed):
		return false
	state.expedition = {"routeId":id,"party":state.party.duplicate(),"remainingSeconds":route.durationSeconds,"ready":false,"rewardClaimed":false,"firstClear":not state.flags.get(clear_key(route),false),"accumulatedRewards":{"resources":{},"items":{}},"bankedRuns":0,"autoRepeat":repeat,"battle":battle(route)}
	return true

func normalized(bundle: Dictionary) -> Dictionary:
	if bundle.has("resources") or bundle.has("items"):
		return {"resources":bundle.get("resources",{}),"items":bundle.get("items",{}),"events":bundle.get("events",[])}
	var result := {"resources":{},"items":{},"events":[]}
	for id in bundle:
		result["resources" if lookup(world.items,id).is_empty() else "items"][id] = bundle[id]
	return result

func add_bundle(target: Dictionary,bundle: Dictionary) -> void:
	var r := normalized(bundle)
	for kind in ["resources","items"]:
		for id in r[kind]:
			put(target[kind],id,r[kind][id])

func claim() -> bool:
	var run = state.expedition
	if run == null or run.rewardClaimed or not run.ready and run.bankedRuns < 1:
		return false
	var route := lookup(world.routes,run.routeId)
	var first: bool = run.firstClear
	var banked: bool = run.bankedRuns > 0
	var won: bool = banked or run.battle.won
	var count := int(run.bankedRuns) if banked else 1
	var repeat_xp := int(route.get("repeatExperience",maxi(1,floori(float(route.get("experienceReward",15))/4))))
	var reward: Dictionary
	if banked:
		reward = run.accumulatedRewards
	elif not won:
		var coins: Variant = route.rewards.get("resources",{}).get("coin",route.rewards.get("coin",1))
		reward = route.get("failureRewards",{"resources":{"coin":maxi(1,floori(float(coins)/4.0))}})
	elif first:
		reward = route.rewards.get("first",route.rewards)
	else:
		reward = route.rewards.get("repeat",route.get("repeatRewards",route.rewards))
	var bundle := normalized(reward)
	for id in bundle.resources:
		put(state.resources,id,bundle.resources[id],world.storage.capacity)
	for id in bundle.items:
		put(state.inventory,id,bundle.items[id])
	var gain := 0 if not won else (repeat_xp*count if banked or not first else int(route.get("experienceReward",15*int(route.get("power",1)))))
	if gain > 0:
		xp(gain)
		var completed: Dictionary = run.get("bankedBattle",{}) if banked else run.battle
		var participants: Array = completed.get("party",[]).map(func(f): return f.id)
		companion_xp(participants if not participants.is_empty() else run.party,gain)
	effects(bundle.events)
	if won and first:
		state.flags[clear_key(route)] = true
		if route.has("chapterComplete"):
			state.chapter = route.chapterComplete
			state.flags["ending.lighthouse_lit" if state.chapter == "chapter.1.complete" else state.chapter] = true
	run.rewardClaimed = true
	state.pendingRewards = {"routeId":route.id,"won":won,"firstVictory":won and first and not banked,"battle":run.get("bankedBattle",{}) if banked else run.battle,"completedRuns":count,"experience":gain,"rewards":bundle}
	unlock()
	if banked:
		# The bank is older than the current battle; claim it without consuming that battle.
		run.rewardClaimed = false
		run.bankedRuns = 0
		run.accumulatedRewards = {"resources":{},"items":{}}
		run.erase("bankedBattle")
	elif won and first and run.autoRepeat:
		# Honor an in-flight plan saved by the old UI after the first clear.
		start_run(route.id,true)
	return true

func factor(b: Dictionary) -> float:
	var workers := 0
	var run = state.expedition
	for id in profiles:
		if state.characters[id].get("job") == b.id and not (run != null and not run.ready and id in run.party):
			workers += 1
	return float(state.buildings[b.id].level) * (1.0 + workers * float(b.get("workerBonusPerWorker",0.25)))

func rates(b: Dictionary) -> Dictionary:
	return {"input":b.get("inputPerHour",{}),"output":b.get("productionPerHour",b.get("production",{})),"item":b.get("productionItemsPerHour",{}),"sale":b.get("salesPerHour",{})}

func remainder(b: Dictionary, kind: String, id: String) -> String:
	return "%s:%s:%s" % [b.id,kind,id]

func event_step(max_seconds: int) -> int:
	var step := max_seconds
	for b in world.buildings:
		if not state.buildings[b.id].built:
			continue
		var rate := rates(b)
		var scale := factor(b)
		var active := true
		for id in rate.input:
			var value := float(rate.input[id])*scale
			if value <= 0: continue
			var available := float(state.resources.get(id,0))+float(state.productionRemainders.get(remainder(b,"input",id),0))
			if available <= 0.0:
				active = false
				break
			step = mini(step,maxi(1,ceili(available*3600.0/value-1e-9)))
		if not active: continue
		for kind in ["output","item","sale"]:
			var counter: Dictionary = state.resources if kind == "output" else state.inventory
			for id in rate[kind]:
				if (kind == "sale" and counter.get(id,0) < 1) or (kind != "sale" and counter.get(id,0) >= world.storage.capacity):
					continue
				var value := float(rate[kind][id])*scale
				if value > 0:
					step = mini(step,maxi(1,ceili((1.0-float(state.productionRemainders.get(remainder(b,kind,id),0)))*3600.0/value-1e-9)))
	return maxi(1,step)

func production(seconds: int) -> void:
	for b in world.buildings:
		if not state.buildings[b.id].built:
			continue
		var rate := rates(b)
		var scale := factor(b)
		var active := true
		for id in rate.input:
			if float(state.resources.get(id,0)) + float(state.productionRemainders.get(remainder(b,"input",id),0)) + 1e-9 < float(rate.input[id])*scale*seconds/3600.0:
				active = false
				break
		if not active: continue
		for kind in ["input","output","item","sale"]:
			for id in rate[kind]:
				var key := remainder(b,kind,id)
				var amount := float(state.productionRemainders.get(key,0))+float(rate[kind][id])*scale*seconds/3600.0
				var whole := floori(amount+1e-9)
				state.productionRemainders[key] = maxf(0,amount-whole)
				match kind:
					"input": put(state.resources,id,-whole)
					"output": put(state.resources,id,whole,world.storage.capacity)
					"item": put(state.inventory,id,whole,world.storage.capacity)
					"sale":
						var stock := int(state.inventory.get(id,0))
						var sold := mini(stock,whole)
						if stock == 0 or sold < whole:
							state.productionRemainders[key] = 0
						put(state.inventory,id,-sold)
						put(state.resources,"coin",sold*int(b.get("salesValue",{}).get(id,0)),world.storage.capacity)

func return_from_absence(now: int) -> bool:
	var elapsed := now-int(state.lastUtc)
	if elapsed < 60 or not state.created or not error.is_empty():
		return false
	var before := state.duplicate(true)
	var resources_before: Dictionary = state.resources.duplicate()
	var inventory_before: Dictionary = state.inventory.duplicate()
	if not advance(now):
		return false
	var prior = state.get("offlineReport",{})
	var changes := prior.get("resources",{}) as Dictionary
	var item_changes := prior.get("items",{}) as Dictionary
	for key in state.resources:
		changes[key] = changes.get(key,0) + state.resources[key] - resources_before.get(key,0)
	for key in inventory_before.keys() + state.inventory.keys().filter(func(key): return not inventory_before.has(key)):
		item_changes[key] = item_changes.get(key,0) + state.inventory.get(key,0) - inventory_before.get(key,0)
	var run = state.expedition
	state.offlineReport = {
		"elapsed":int(prior.get("elapsed",0))+elapsed,
		"credited":int(prior.get("credited",0))+mini(elapsed,int(world.storage.offlineCapSeconds)),
		"resources":changes,"items":item_changes,
		"banked":int(run.bankedRuns) if run != null and not run.rewardClaimed else 0,
		"ready":run != null and not run.rewardClaimed and run.ready,
	}
	if save():
		return true
	state = before
	return false

func dismiss_absence() -> bool:
	state.erase("offlineReport")
	return true

func advance(now: int) -> bool:
	var elapsed := clampi(now-int(state.lastUtc),0,int(world.storage.offlineCapSeconds))
	if elapsed <= 0:
		return false
	var left := elapsed
	while left > 0:
		var step := event_step(left)
		var run = state.expedition
		if run != null and not run.ready:
			step = mini(step,maxi(1,int(run.remainingSeconds)))
		for p in state.buildings.values():
			if p.get("upgrade") != null:
				step = mini(step,maxi(1,int(p.upgrade.remainingSeconds)))
		production(step)
		if run != null and not run.ready:
			run.remainingSeconds = maxi(0,int(run.remainingSeconds)-step)
			if run.remainingSeconds == 0:
				var route := lookup(world.routes,run.routeId)
				if run.autoRepeat and not run.firstClear and run.battle.won:
					add_bundle(run.accumulatedRewards,route.rewards.get("repeat",route.get("repeatRewards",route.rewards)))
					run.bankedRuns += 1
					run.bankedBattle = run.battle
					run.remainingSeconds = route.durationSeconds
					run.battle = battle(route)
					run.party = state.party.duplicate()
				else:
					run.ready = true
		for p in state.buildings.values():
			if p.get("upgrade") != null:
				p.upgrade.remainingSeconds -= step
				if p.upgrade.remainingSeconds <= 0:
					p.level = p.upgrade.targetLevel
					p.upgrade = null
		left -= step
	state.lastUtc = now
	unlock()
	return true
