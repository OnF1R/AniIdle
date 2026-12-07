import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advance, buildingProduction, catchUp, claimExpedition, chooseDevelopment, equip, giveGift, loadSave, migrateSave, newGame,
  acknowledgeRewards, assignJob, buildBuilding, craftItem, exportSave, importSave, playScene, resolveBattle,
  saveGame, setParty, startExpedition, startScene, stepScene, stopAutoRepeat, upgradeBuilding,
} from '../web/engine.mjs';
import catalog from '../web/world.json' with { type: 'json' };
import iva from '../web/content/characters/iva.json' with { type: 'json' };
import liora from '../web/content/characters/liora.json' with { type: 'json' };
import mira from '../web/content/characters/mira.json' with { type: 'json' };
import nei from '../web/content/characters/nei.json' with { type: 'json' };
import ruda from '../web/content/characters/ruda.json' with { type: 'json' };
import sever from '../web/content/characters/sever.json' with { type: 'json' };

const world = { ...catalog, characters: [iva, liora, mira, nei, ruda, sever] };

const fresh = () => newGame(world, { now: 1_000_000 });

test('offline progress is capped, partition-invariant, and safe for clock rollback', () => {
  const whole = advance(fresh(), world, 8 * 3600);
  let split = fresh();
  for (let i = 0; i < 8; i++) split = advance(split, world, 3600);
  assert.deepEqual(whole.resources, split.resources);
  assert.deepEqual(whole.buildings, split.buildings);
  assert.deepEqual(advance(fresh(), world, 5 * 60).resources,
    { coin: 5, wood: 0, herb: 0, stone: 0, ore: 0, cloth: 0 });
  assert.deepEqual(advance(fresh(), world, 48 * 3600).resources,
    advance(fresh(), world, 24 * 3600).resources);
  assert.equal(advance(fresh(), world, -60).lastUtc, 1_000_000);
  assert.deepEqual(catchUp(fresh(), world, 1_000_000 + 5 * 60), advance(fresh(), world, 5 * 60));
  assert.deepEqual(catchUp(fresh(), world, 1_000_000 + 8 * 3600), advance(fresh(), world, 8 * 3600));
  const expedition = startExpedition(fresh(), world, 'route.old_road');
  assert.deepEqual(catchUp(expedition, world, expedition.lastUtc + 5 * 60), advance(expedition, world, 5 * 60));
  assert.deepEqual(catchUp(expedition, world, expedition.lastUtc + 8 * 3600), advance(expedition, world, 8 * 3600));
});

test('UTC catch-up grants five minutes, caps long absence, and ignores rollback', () => {
  const start = fresh();
  const fiveMinutes = catchUp(start, world, start.lastUtc + 300);
  assert.equal(fiveMinutes.resources.coin, 5);
  const capped = catchUp(start, world, start.lastUtc + 48 * 3600);
  assert.deepEqual(capped.resources, advance(start, world, 24 * 3600).resources);
  assert.equal(capped.lastUtc, start.lastUtc + 48 * 3600);
  const rollback = catchUp(fiveMinutes, world, start.lastUtc - 60);
  assert.deepEqual(rollback.resources, fiveMinutes.resources);
  assert.equal(rollback.lastUtc, fiveMinutes.lastUtc);
});

test('buildings consume scarce inputs and storage clamps production', () => {
  let state = fresh();
  state.buildings.smithy = { level: 1, built: true };
  state.resources.wood = 0;
  const stalled = advance(state, world, 4 * 3600);
  assert.equal(stalled.resources.ore, 0);
  state = fresh();
  state.resources.coin = world.storage.capacity - 1;
  assert.equal(advance(state, world, 60).resources.coin, world.storage.capacity);
});

test('depletion and storage boundaries are partition-invariant', () => {
  const stocked = fresh();
  stocked.buildings.smithy = { level: 1, built: true };
  stocked.resources.wood = 360;
  const whole = advance(stocked, world, 4 * 3600);
  let split = stocked;
  for (let i = 0; i < 4; i++) split = advance(split, world, 3600);
  assert.deepEqual(whole.resources, split.resources);
  assert.equal(whole.resources.wood, 240);
  assert.equal(whole.resources.ore, 24);

  const nearlyFull = fresh();
  nearlyFull.resources.coin = world.storage.capacity - 3;
  const fullPeriod = advance(nearlyFull, world, 8 * 3600);
  let pieces = nearlyFull;
  for (let i = 0; i < 8; i++) pieces = advance(pieces, world, 3600);
  assert.deepEqual(fullPeriod.resources, pieces.resources);
  assert.equal(fullPeriod.resources.coin, world.storage.capacity);
});

test('workers and building levels affect production; offline uses the same rate', () => {
  const idle = fresh();
  idle.buildings.herbalist = { level: 1, built: true };
  const staffed = structuredClone(idle);
  staffed.characters.iva.job = 'herbalist';
  assert.equal(advance(idle, world, 3600).resources.herb, 18);
  assert.equal(advance(staffed, world, 3600).resources.herb, 22);
  assert.equal(advance(staffed, world, 3600).resources.herb, 22);
  assert.deepEqual(catchUp(staffed, world, staffed.lastUtc + 3600).resources,
    advance(staffed, world, 3600).resources);
});

test('assigned residents stop producing while away and return at expedition completion', () => {
  const timedWorld = { ...world, routes: world.routes.map(route => route.id === 'route.old_road' ? { ...route, durationSeconds: 3600 } : route) };
  let state = newGame(timedWorld, { now: 1_000_000 });
  state.buildings.herbalist = { level: 1, built: true };
  state.characters.iva.job = 'herbalist';
  state = setParty(state, timedWorld, ['iva']);
  assert.equal(buildingProduction(state, timedWorld, 'herbalist').workers, 1);
  state = startExpedition(state, timedWorld, 'route.old_road');
  assert.equal(buildingProduction(state, timedWorld, 'herbalist').workers, 0);
  assert.equal(buildingProduction(state, timedWorld, 'herbalist').outputs.resources.herb, 18);
  state = advance(state, timedWorld, 3600);
  assert.equal(state.resources.herb, 18);
  assert.equal(state.expedition.ready, true);
  assert.equal(buildingProduction(state, timedWorld, 'herbalist').workers, 1);
});

test('every equipment item is reachable from a route drop or an available recipe', () => {
  const reachable = new Set(world.recipes.map(recipe => recipe.itemId));
  for (const route of world.routes) {
    for (const rewards of [route.rewards, route.repeatRewards, route.failureRewards]) {
      for (const id of Object.keys(rewards?.items ?? {})) reachable.add(id);
      for (const [id] of Object.entries(rewards ?? {})) if (world.items.some(item => item.id === id)) reachable.add(id);
    }
  }
  const gear = world.items.filter(item => item.kind === 'gear');
  assert.equal(gear.length, 24);
  assert.ok(gear.every(item => reachable.has(item.id)), gear.filter(item => !reachable.has(item.id)).map(item => item.id).join(', '));
});

test('garden herbs feed cafe baking and sales; cafe waits when stock is empty', () => {
  const stocked = fresh();
  stocked.buildings.garden = { level: 1, built: true };
  stocked.buildings.cafe = { level: 1, built: true };
  const sale = advance(stocked, world, 3600);
  assert.equal(sale.resources.herb, 1);
  assert.equal(sale.resources.coin, 160);
  assert.equal(sale.inventory['food.moon_bun'], 1);
  assert.equal(buildingProduction(sale, world, 'cafe').status, 'working');

  const dryCafe = fresh();
  dryCafe.buildings.cafe = { level: 1, built: true };
  assert.equal(advance(dryCafe, world, 3600).resources.coin, 60);
  assert.equal(buildingProduction(dryCafe, world, 'cafe').status, 'waiting-for-input');

  const supplied = { ...stocked, resources: { ...stocked.resources, herb: 10 } };
  assert.equal(buildingProduction(supplied, world, 'cafe').status, 'working');
  assert.equal(buildingProduction(supplied, world, 'cafe').inputs.herb, 12);
  assert.equal(buildingProduction(supplied, world, 'cafe').outputs.items['food.moon_bun'], 12);
});

test('equipment changes stats, gifting and scene choices persist one-shot rewards', () => {
  let state = fresh();
  state.inventory['gear.rusty_sword'] = 1;
  state = equip(state, world, 'weapon', 'gear.rusty_sword');
  assert.equal(state.hero.attack, world.hero.baseAttack + 4);
  state.resources.herb = 3;
  state.buildings.herbalist = { level: 1, built: true };
  state = craftItem(state, world, 'recipe.moon_tea');
  state.characters.mira.unlocked = true;
  const gifted = giveGift(state, world, 'mira', 'gift.moon_tea');
  assert.equal(gifted.characters.mira.friendship, 8);
  state = playScene(gifted, world, 'scene.mira.1', 'together');
  const repeated = playScene(state, world, 'scene.mira.1', 'together');
  assert.deepEqual(repeated.resources, state.resources);
  assert.deepEqual(repeated.characters, state.characters);
  assert.equal(state.characters.mira.decisions['scene.mira.1'], 'together');
});

test('clean save completes chapter, opens all six residents and supports two romances', () => {
  let state = fresh();
  const clear = routeId => {
    state = startExpedition(state, world, routeId);
    const duration = world.routes.find(route => route.id === routeId).durationSeconds;
    state = advance(state, world, duration);
    assert.equal(state.expedition.battle.won, true, `${routeId} battle`);
    state = claimExpedition(state, world);
    assert.equal(state.pendingRewards.won, true, `${routeId} reward`);
  };

  clear('route.old_road');
  assert.equal(state.flags['chapter.1.road_cleared'], true);
  state = equip(state, world, 'weapon', 'gear.rusty_sword');
  state = buildBuilding(state, world, 'garden');
  state = buildBuilding(state, world, 'cafe');
  state = assignJob(state, world, 'mira', 'cafe');
  assert.equal(state.characters.mira.unlocked, true);
  state = setParty(state, world, ['iva', 'mira']);
  state = giveGift(state, world, 'iva', 'gift.moon_tea');
  state = giveGift(state, world, 'iva', 'gift.moon_tea');
  state = giveGift(state, world, 'mira', 'gift.moon_tea');
  state = giveGift(state, world, 'mira', 'gift.moon_tea');
  state = playScene(state, world, 'scene.iva.4', 'together');
  state = playScene(state, world, 'scene.mira.4', 'together');
  assert.equal(state.characters.iva.romance, 1);
  assert.equal(state.characters.mira.romance, 1);
  assert.equal(playScene(state, world, 'scene.iva.4', 'together').characters.iva.romance, 1);

  for (let i = 0; i < 3; i++) clear('route.abandoned_mill');
  clear('route.road_wraith');
  clear('route.fog_woods');
  state = buildBuilding(state, world, 'smithy');
  state = assignJob(state, world, 'ruda', 'smithy');
  assert.equal(state.characters.ruda.unlocked, true);
  clear('route.witch_hollow');
  state = buildBuilding(state, world, 'atelier');
  state = assignJob(state, world, 'liora', 'atelier');
  assert.equal(state.characters.liora.unlocked, true);
  clear('route.hollow_stag');
  clear('route.sunken_quarter');
  clear('route.abandoned_mill');
  clear('route.abandoned_mill');
  state = buildBuilding(state, world, 'expedition_post');
  state = assignJob(state, world, 'nei', 'expedition_post');
  state = assignJob(state, world, 'sever', 'expedition_post');
  assert.equal(state.characters.nei.unlocked, true);
  assert.equal(state.characters.sever.unlocked, true);
  clear('route.lighthouse');
  assert.equal(state.chapter, 'chapter.1.complete');
  assert.equal(state.flags['ending.lighthouse_lit'], true);
  clear('route.abandoned_mill');
  clear('route.abandoned_mill');
  for (const id of ['iva', 'mira', 'ruda', 'liora', 'nei', 'sever']) assert.equal(state.characters[id].unlocked, true);
  state = buildBuilding(state, world, 'herbalist');
  state = assignJob(state, world, 'iva', 'herbalist');
  assert.ok(state.hero.level > 1);
  assert.equal(state.hero.developmentPoints, state.hero.level - 1);
  const attack = state.hero.attack;
  state = chooseDevelopment(state, world, 'might');
  assert.equal(state.hero.attack, attack + 2);
});

test('timed building upgrade finishes consistently across visible and offline updates', () => {
  const state = { ...fresh(), resources: { coin: 1000, wood: 100, herb: 0, stone: 0, ore: 0, cloth: 0 }, buildings: { ...fresh().buildings, garden: { level: 1, built: true } } };
  const upgrading = upgradeBuilding(state, world, 'garden');
  const duration = world.buildings.find(building => building.id === 'garden').upgradeDurationSeconds ?? 300;
  const total = duration + 3600;
  const whole = advance(upgrading, world, total);
  let split = upgrading;
  for (let seconds = 0; seconds < total; seconds += 30) split = advance(split, world, Math.min(30, total - seconds));
  assert.deepEqual(whole, split);
  assert.deepEqual(catchUp(upgrading, world, upgrading.lastUtc + total), whole);
  assert.equal(whole.buildings.garden.level, 2);
});

test('save migration and atomic backup restore damaged primary data', async () => {
  const v1 = { version: 1, hero: { attack: 5 }, gold: 12, lastUtc: 50, characters: { old_iva: { friendship: 14, readScenes: ['old_scene'] } }, inventory: { old_sword: 1 } };
  const migrationWorld = { ...world, idAliases: { characters: { old_iva: 'iva' }, items: { old_sword: 'gear.rusty_sword' }, scenes: { old_scene: 'scene.iva.1' } } };
  const migrated = migrateSave(v1, migrationWorld);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.resources.coin, 12);
  assert.equal(migrated.characters.iva.friendship, 14);
  assert.deepEqual(migrated.characters.iva.readScenes, ['scene.iva.1']);
  assert.equal(migrated.inventory['gear.rusty_sword'], 1);
  const updatedContent = migrateSave(migrated, { ...world, characters: [...world.characters, { id: 'new_friend', startsUnlocked: true, unlock: { conditions: [] } }] });
  assert.equal(updatedContent.characters.new_friend.unlocked, true);
  assert.equal(updatedContent.characters.iva.friendship, 14);
  const temporarilyMissing = migrateSave(migrated, { ...world, characters: world.characters.filter(character => character.id !== 'iva') });
  assert.equal(temporarilyMissing.characters.iva.friendship, 14);
  assert.equal(migrateSave(temporarilyMissing, world).characters.iva.friendship, 14);
  const store = new Map();
  const adapter = { get: key => store.get(key), set: (key, value) => store.set(key, value) };
  await saveGame(adapter, migrated);
  const valid = store.get('save');
  await saveGame(adapter, { ...migrated, chapter: 'changed' });
  store.set('save', '{bad json');
  assert.equal((await loadSave(adapter, world)).chapter, migrated.chapter);
  assert.equal(store.get('save'), valid);
  store.set('save', JSON.stringify({ ...migrated, resources: 'semantically broken' }));
  assert.equal((await loadSave(adapter, world)).chapter, migrated.chapter);
  assert.throws(() => importSave(JSON.stringify({ ...migrated, version: 99 }), world), /Unsupported save version/);
});

test('scene cursor resumes, recorded choices do not repeat, and exports round trip', () => {
  const start = startScene(fresh(), world, 'scene.iva.1');
  const firstStep = stepScene(start.state, world, start.session);
  const resumed = startScene(firstStep.state, world, 'scene.iva.1');
  assert.equal(resumed.session.nodeId, 'ask');
  const choose = stepScene(resumed.state, world, resumed.session);
  const selected = stepScene(choose.state, world, choose.session, 'together');
  assert.equal(selected.state.characters.iva.friendship, 2);
  const atFinish = stepScene(selected.state, world, selected.session);
  const completed = stepScene(atFinish.state, world, atFinish.session);
  const replayStart = startScene(completed.state, world, 'scene.iva.1');
  const replayTalk = stepScene(replayStart.state, world, replayStart.session);
  const replayChoice = stepScene(replayTalk.state, world, replayTalk.session);
  const replaySelected = stepScene(replayChoice.state, world, replayChoice.session, 'listen');
  assert.equal(replaySelected.state.characters.iva.friendship, 2);
  assert.deepEqual(importSave(exportSave(replaySelected.state), world), replaySelected.state);
});

test('scene AND conditions require both the story flag and venue', () => {
  const scene = { id: 'scene.mira.joint', characterId: 'mira', minFriendship: 0, entry: 'end', conditions: [
    { type: 'flag', id: 'chapter.1.woods_cleared' }, { type: 'building', id: 'atelier', level: 1 },
  ], nodes: [{ id: 'end', type: 'end' }] };
  const sceneWorld = { ...world, characters: world.characters.map(character => character.id === 'mira' ? { ...character, scenes: [...character.scenes, scene] } : character) };
  let state = fresh();
  state.characters.mira.unlocked = true;
  assert.throws(() => startScene(state, sceneWorld, scene.id), /conditions are not met/);
  state.flags['chapter.1.woods_cleared'] = true;
  assert.throws(() => startScene(state, sceneWorld, scene.id), /conditions are not met/);
  state.buildings.atelier = { level: 1, built: true };
  assert.equal(startScene(state, sceneWorld, scene.id).session.nodeId, 'end');
});

test('independent romance lines can advance together and replay has no second effect', () => {
  let state = fresh();
  for (const id of ['iva', 'mira']) {
    state.characters[id].unlocked = true;
    state.characters[id].friendship = 16;
    state = playScene(state, world, `scene.${id}.4`, 'together');
  }
  assert.equal(state.characters.iva.romance, 1);
  assert.equal(state.characters.mira.romance, 1);
  const replay = playScene(state, world, 'scene.iva.4', 'together');
  assert.equal(replay.characters.iva.romance, 1);
});

test('auto-repeat starts the same route after claim and can be stopped', () => {
  let state = startExpedition(fresh(), world, 'route.old_road', { autoRepeat: true });
  state = advance(state, world, 12);
  state = claimExpedition(state, world);
  assert.equal(state.expedition.routeId, 'route.old_road');
  assert.equal(state.expedition.firstClear, false);
  assert.equal(state.inventory['gear.rusty_sword'], 1);
  assert.ok(state.pendingRewards);
  state = stopAutoRepeat(acknowledgeRewards(state));
  assert.equal(state.expedition.autoRepeat, false);
});

test('mastered auto-repeat batches route completions and pays the bank once after absence', () => {
  let state = startExpedition(fresh(), world, 'route.old_road', { autoRepeat: true });
  state = claimExpedition(advance(state, world, 12), world);
  state = advance(state, world, 12 * 100, { offline: true });
  assert.equal(state.expedition.bankedRuns, 100);
  assert.equal(state.expedition.accumulatedRewards.resources.coin, 2000);
  const beforeClaim = state.resources.coin;
  state = claimExpedition(state, world);
  assert.equal(state.pendingRewards.completedRuns, 100);
  assert.equal(state.resources.coin, beforeClaim + 2000);
  assert.equal(state.expedition.bankedRuns, 0);
});

test('eight-hour auto-repeat catch-up matches visible simulation and caps aggregate payout', () => {
  let state = startExpedition(fresh(), world, 'route.old_road', { autoRepeat: true });
  state = claimExpedition(advance(state, world, 12), world);
  const seconds = 8 * 3600;
  const visible = advance(state, world, seconds);
  const away = catchUp(state, world, state.lastUtc + seconds);
  assert.deepEqual(away, visible);
  assert.equal(away.expedition.bankedRuns, seconds / 12);
  state = claimExpedition(away, world);
  assert.equal(state.resources.coin, world.storage.capacity);
  assert.equal(state.expedition.bankedRuns, 0);
});

test('guard, healing and quick-strike abilities affect deterministic battles', () => {
  let state = fresh();
  state.characters.ruda.unlocked = true;
  state = setParty(state, world, ['ruda']);
  const guarded = resolveBattle(state, world, 'route.old_road');
  assert.ok(guarded.log.filter(round => round.incoming).every(round => round.incoming.damage === 1));
  state.characters.nei.unlocked = true;
  state = setParty(state, world, ['nei']);
  const scout = resolveBattle(state, world, 'route.old_road');
  assert.ok(scout.log.some(round => round.attacks.some(hit => hit.ability === 'quick_strike')));
});

test('dew and ember produce a visible damaging Warm Mist reaction with early companions', () => {
  const state = fresh();
  state.characters.mira.unlocked = true;
  const party = setParty(state, world, ['iva', 'mira']);
  const fight = resolveBattle(party, world, 'route.hollow_stag');
  const signals = fight.log.flatMap(round => round.signals ?? []);
  assert.ok(signals.some(signal => signal.kind === 'mark' && signal.element === 'dew'));
  assert.ok(signals.some(signal => signal.kind === 'mark' && signal.element === 'ember'));
  const reaction = signals.find(signal => signal.kind === 'reaction' && signal.name === 'Тёплый туман');
  assert.ok(reaction?.amount > 0);
  assert.ok(fight.log.flatMap(round => round.attacks).some(hit => hit.ability === 'warm_mist' && hit.damage === reaction.amount));
  assert.ok(fight.log.some(round => round.enemyHp < 58));
  let hp = fight.enemyMaxHp;
  for (const round of fight.log) {
    const damage = round.attacks.reduce((sum, hit) => sum + hit.damage, 0);
    assert.ok(damage <= hp);
    hp -= damage;
    assert.equal(round.enemyHp, hp);
    if (hp === 0) assert.equal(round.signals.some(signal => signal.kind === 'mark' || signal.kind === 'reaction'), false);
  }
  assert.deepEqual(fight, resolveBattle(party, world, 'route.hollow_stag'));
  const soloWorld = { ...world, routes: world.routes.map(route => route.id === 'route.old_road' ? { ...route, enemy: { hp: 100, attack: 1, defense: 0 } } : route) };
  const soloState = setParty(fresh(), soloWorld, ['iva']);
  const soloSignals = resolveBattle(soloState, soloWorld, 'route.old_road').signals;
  assert.ok(soloSignals.some(signal => signal.kind === 'mark' && signal.element === 'dew'));
  assert.equal(soloSignals.some(signal => signal.kind === 'reaction'), false);
});
