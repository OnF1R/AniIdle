extends SceneTree

const Game = preload("res://game_state.gd")
const SAVE := "user://test-campaign-native.json"
var failures: Array[String] = []

func _initialize() -> void:
	call_deferred("run")

func check(ok: bool, label: String) -> bool:
	if not ok:
		failures.append(label)
		push_error(label)
	return ok

func clear_route(model, id: String) -> bool:
	var route: Dictionary = model.lookup(model.world.routes,id)
	if not check(model.start_run(id),"Start "+id):
		return false
	var battle: Dictionary = model.state.expedition.battle.duplicate(true)
	model.advance(int(model.state.lastUtc)+int(route.durationSeconds))
	if not check(model.claim(),"Take rewards from "+id):
		return false
	print("%s: %s (%d rounds), hero lv %d" % [id, "WIN" if battle.won else "LOST",battle.rounds,int(model.state.hero.level)])
	return check(battle.won,"Win "+id)

func run() -> void:
	DirAccess.remove_absolute(SAVE)
	var model = Game.new(SAVE)
	model.configure_hero("Маяк","unspecified","short","amber")
	check(model.world.routes.size() == 34 and model.campaign.chapters.size() == 4,"Five-chapter catalog contains 34 authored routes")
	var count := 0
	for route in model.world.routes:
		count += int(route.durationSeconds)
		check(model.journal.has(route.id),"Route has a unique narrative discovery: "+route.id)
	check(count >= 10*3600 and count <= 11*3600,"Completionist expedition-time budget")
	check(not model.route_open(model.lookup(model.world.routes,"route.ridge.relay")),"New region initially locked")
	check(not model.learn_talent("quick_strike"),"Can't learn before first level-up")
	clear_route(model,"route.old_road")
	check(model.equip("weapon","gear.rusty_sword"),"Use the original sword")
	check(model.build("garden") and model.build("cafe"),"Restore first venues from first-route rewards")
	check(model.toggle_party("iva") and model.toggle_party("mira"),"Recruit two distinct companions")
	check(not model.upgrade_gear("gear.rusty_sword"),"Upgrade locked without workshop")
	clear_route(model,"route.abandoned_mill")
	check(model.state.hero.level == 2 and model.learn_talent("quick_strike"),"Quest XP unlocks attack talent early")
	check(not model.learn_talent("quick_strike"),"No duplicate training")
	clear_route(model,"route.fog_woods")
	check(model.learn_talent("guard"),"Learn defense as a second approach")
	var armor_test := {"enemy":{"hp":121,"attack":9,"defense":3},"mechanic":"rush"}
	model.select_talent("quick_strike")
	var fast: Dictionary = model.battle(armor_test)
	model.select_talent("guard")
	var guard: Dictionary = model.battle(armor_test)
	check(fast.log[0].attacks.size() > guard.log[0].attacks.size() and fast.log[0].enemyHp < guard.log[0].enemyHp,"Double Strike deals more opening damage in the same encounter")
	check(fast.won and guard.won,"Both early talents can carry the test encounter")
	check(guard.log[0].incoming.damage < fast.log[0].incoming.damage,"Guard reduces incoming damage")
	var snapshot_route := "route.witch_hollow"
	var route: Dictionary = model.lookup(model.world.routes,snapshot_route)
	model.select_talent("quick_strike")
	check(model.start_run(snapshot_route),"Take snapshot before further training")
	var before := JSON.stringify(model.state.expedition.battle)
	model.select_talent("guard")
	check(JSON.stringify(model.state.expedition.battle) == before,"Switching talent in transit cannot rewrite battle")
	model.advance(int(model.state.lastUtc)+int(route.durationSeconds))
	check(model.claim() and model.state.pendingRewards.won,"Win optional gear route")
	clear_route(model,"route.road_wraith")
	clear_route(model,"route.hollow_stag")
	check(model.build("smithy"),"Economy earned enough for workshop")
	check(model.equip("weapon","gear.ash_bow"),"Equip earned bow")
	var attack: int = int(model.state.hero.attack)
	var coins: int = int(model.state.resources.coin)
	check(model.upgrade_gear("gear.ash_bow"),"Upgrade owned bow with earned resources")
	check(int(model.state.hero.attack) == attack+1 and model.state.resources.coin == coins-45,"Upgrade is +1 and charges the declared cost")
	check(model.equip("weapon",null) and model.equip("weapon","gear.ash_bow"),"Upgrade survives unequip and re-equip")
	check(int(model.state.hero.attack) == attack+1,"Re-equip does not duplicate or lose improvement")
	clear_route(model,"route.sunken_quarter")
	check(model.craft("recipe.spruce_mail") and model.equip("armor","gear.spruce_mail"),"Craft defense item from earned resources")
	clear_route(model,"route.flooded_archive")
	clear_route(model,"route.lighthouse")
	check(model.learn_talent("bulwark"),"Advance past the basic defensive skill")
	check(model.learn_talent("pierce"),"Advance the armor-penetration skill")
	for chapter in model.campaign.chapters:
		if chapter.id == "roadlight":
			for training in ["guard","guard","guard","vitality","vitality","might","might"]:
				check(model.train(training),"Use earned points to prepare final chapter")
		var local: Array = model.world.routes.filter(func(r): return r.area == "area."+chapter.id)
		check(local.size() == 6 and model.route_open(local[0]),"Next chapter opens on previous boss")
		check(not model.route_open(local[5]),"Boss requires one complete branch")
		for idx in [0,1,2,5]:
			var skill := "bulwark" if idx == 5 else ("pierce" if local[idx].mechanic == "armor" else "quick_strike")
			model.select_talent(skill)
			if idx == 5:
				for slot in ["weapon","armor"]:
					var equipped = model.state.equipment[slot]
					if equipped != null:
						model.upgrade_gear(equipped)
			var won := clear_route(model,local[idx].id)
			if not won:
				break
			if idx == 2 and local[idx].rewards.items.size() > 0:
				var item_id: String = local[idx].rewards.items.keys()[0]
				var item: Dictionary = model.lookup(model.world.items,item_id)
				model.equip(item.slot,item.id)
		check(model.state.flags.get(chapter.complete,false),"Chapter boss unlocks next region")
	check(model.state.flags.get("chapter.roadlight.complete",false),"Fresh save reaches campaign ending")
	# The other roads remain playable/rewarding, rather than disappearing on the critical path.
	model.select_talent("bulwark")
	for route_id in ["route.beacon_approach","route.ridge.flags","route.ridge.rope","route.river.seed","route.river.mill","route.kiln.dye","route.kiln.embers","route.roadlight.watch","route.roadlight.letters"]:
		clear_route(model,route_id)
	check(model.discovered_notes().size() == 34,"All authored notes reachable")
	var saved: Dictionary = model.state.duplicate(true)
	var spent := int(model.state.hero.learnedTalents.size()+model.state.hero.developmentChoices.size())
	check(model.reset_development() and model.state.hero.developmentPoints == saved.hero.developmentPoints+spent and model.state.equipment == saved.equipment,"Respec refunds exactly the points without moving gear")
	check(not model.reset_development(),"Respec has no duplicate refund")
	model.state = saved
	check(model.save(),"Save includes talents, gear and completion")
	model = Game.new(SAVE)
	check(model.state.flags.get("chapter.roadlight.complete",false) and model.state.hero.learnedTalents.size() >= 2 and model.state.gearRanks.get("gear.ash_bow") >= 1,"Progression survives reopening")
	DirAccess.remove_absolute(SAVE)
	if failures.is_empty():
		print("PASS: real rewards from fresh save, attack/guard, talent snapshots, workshop, four follow-on chapters and save")
	quit(0 if failures.is_empty() else 1)
