const clone = value => structuredClone(value);
const idOf = value => typeof value === 'string' ? value : value?.id;
const records = value => Array.isArray(value) ? value : Object.values(value ?? {});
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const find = (list, id) => records(list).find(item => idOf(item) === id);
const fail = message => { throw new Error(message); };

export function validateSave(state, { partial = false } = {}) {
  if (!isRecord(state) || !Number.isInteger(state.version) || state.version < 1) fail('Save has an invalid format version');
  if (!isRecord(state.hero)) fail('Save has no valid hero');
  if ((!partial || state.lastUtc !== undefined) && (!Number.isFinite(state.lastUtc) || state.lastUtc < 0)) fail('Save has an invalid UTC timestamp');
  if (!partial && (typeof state.chapter !== 'string' || !Number.isInteger(state.hero.level) || state.hero.level < 1 || !Number.isFinite(state.hero.experience ?? 0))) fail('Save has invalid chapter or hero progress');
  for (const [name, value] of [['resources', state.resources], ['inventory', state.inventory], ['buildings', state.buildings], ['characters', state.characters], ['flags', state.flags], ['sceneProgress', state.sceneProgress], ['productionRemainders', state.productionRemainders]]) {
    if ((!partial || value !== undefined) && !isRecord(value)) fail(`Save has invalid ${name}`);
  }
  for (const [id, amount] of Object.entries(state.resources ?? {})) if (!Number.isFinite(amount) || amount < 0) fail(`Save has invalid resource count: ${id}`);
  for (const [id, amount] of Object.entries(state.inventory ?? {})) if (!Number.isInteger(amount) || amount < 0) fail(`Save has invalid item count: ${id}`);
  for (const [id, building] of Object.entries(state.buildings ?? {})) {
    if (!isRecord(building) || !Number.isInteger(building.level) || building.level < 0 || typeof building.built !== 'boolean') fail(`Save has invalid building: ${id}`);
    if (building.upgrade && (!Number.isInteger(building.upgrade.targetLevel) || building.upgrade.targetLevel <= building.level || !Number.isFinite(building.upgrade.remainingSeconds) || building.upgrade.remainingSeconds < 0)) fail(`Save has invalid building upgrade: ${id}`);
  }
  for (const [id, character] of Object.entries(state.characters ?? {})) {
    if (!isRecord(character) || (character.unlocked !== undefined && typeof character.unlocked !== 'boolean') || !Number.isFinite(character.friendship ?? 0) || !Number.isFinite(character.romance ?? 0) || !Array.isArray(character.readScenes ?? [])) fail(`Save has invalid character progress: ${id}`);
  }
  if (!partial && !Array.isArray(state.party)) fail('Save has invalid party');
  if (state.party && (!Array.isArray(state.party) || state.party.some(id => typeof id !== 'string') || new Set(state.party).size !== state.party.length)) fail('Save has invalid party');
  if (state.equipment !== undefined && (!isRecord(state.equipment) || Object.values(state.equipment).some(id => id !== null && typeof id !== 'string'))) fail('Save has invalid equipment');
  for (const [id, remainder] of Object.entries(state.productionRemainders ?? {})) if (!Number.isFinite(remainder) || remainder < 0 || remainder >= 1 + 1e-8) fail(`Save has invalid production remainder: ${id}`);
  if (state.expedition !== undefined && state.expedition !== null) {
    const run = state.expedition;
    if (!isRecord(run) || typeof run.routeId !== 'string' || !Number.isFinite(run.remainingSeconds) || run.remainingSeconds < 0 || typeof run.ready !== 'boolean') fail('Save has invalid expedition');
    if (run.battle !== undefined && (!isRecord(run.battle) || typeof run.battle.won !== 'boolean' || !Array.isArray(run.battle.log))) fail('Save has invalid battle result');
  }
  return true;
}

export function newGame(world, { now = Math.floor(Date.now() / 1000), name, gender, appearance } = {}) {
  const resources = Object.fromEntries(Object.keys(world.resources ?? {}).map(id => [id, 0]));
  const buildings = Object.fromEntries(records(world.buildings).map(building => [idOf(building), {
    level: building.startsBuilt ? 1 : 0,
    built: Boolean(building.startsBuilt),
  }]));
  const characters = Object.fromEntries(records(world.characters).map(character => [idOf(character), {
    unlocked: Boolean(character.startsUnlocked), friendship: 0, romance: 0,
    readScenes: [], decisions: {}, job: null, level: 1,
  }]));
  return {
    version: world.saveVersion ?? 1,
    chapter: world.startChapter ?? 'chapter.1.start',
    hero: { name: name ?? world.hero?.name ?? 'Странник', gender: gender ?? 'unspecified', appearance: appearance ?? {}, level: 1, maxHp: world.hero?.baseHp ?? 36, attack: world.hero?.baseAttack ?? 5, defense: 0, experience: 0, totalExperience: 0, developmentPoints: 0, developmentChoices: [] },
    resources, inventory: {}, equipment: { weapon: null, armor: null, accessory: null, talisman: null },
    buildings, party: ['hero'], characters, flags: {}, sceneProgress: {}, expedition: null,
    productionRemainders: {}, lastUtc: Math.floor(now), pendingRewards: null,
  };
}

function unlockCharacters(state, world) {
  for (const character of records(world.characters)) {
    const progress = state.characters[idOf(character)];
    if (!progress) continue;
    const conditions = character.unlock?.conditions ?? [];
    const unlocked = character.startsUnlocked || conditions.every(condition => evaluateCondition(state, condition));
    if (unlocked) progress.unlocked = true;
  }
}

const clearKey = route => route.firstFlag ?? `route.clear.${route.id}`;

function normalizedRewardSet(rewards, world) {
  if (rewards?.resources || rewards?.items) return { resources: { ...(rewards.resources ?? {}) }, items: { ...(rewards.items ?? {}) }, events: rewards.events ?? [] };
  const resources = {}, items = {};
  for (const [id, amount] of Object.entries(rewards ?? {})) (find(world.items, id) ? items : resources)[id] = amount;
  return { resources, items, events: [] };
}

function addRewards(target, rewards, world) {
  const bundle = normalizedRewardSet(rewards, world);
  for (const [id, amount] of Object.entries(bundle.resources)) target.resources[id] = (target.resources[id] ?? 0) + amount;
  for (const [id, amount] of Object.entries(bundle.items)) target.items[id] = (target.items[id] ?? 0) + amount;
  return target;
}

const nextUnitSeconds = (rate, remainder) => rate > 0
  ? Math.max(1, Math.ceil(((1 - remainder) * 3600) / rate - 1e-9)) : Infinity;

function productionMultiplier(state, world, building) {
  const workers = productionWorkers(state, world, idOf(building));
  return 1 + workers * (building.workerBonusPerWorker ?? 0.25);
}

function productionWorkers(state, world, buildingId) {
  return records(world.characters).filter(character => {
    const id = idOf(character);
    const away = state.expedition && !state.expedition.ready && (state.expedition.party ?? []).includes(id);
    return !away && state.characters[id]?.job === buildingId;
  }).length;
}

export function buildingProduction(state, world, buildingId) {
  const building = find(world.buildings, buildingId);
  const progress = state.buildings[buildingId];
  if (!building || !progress?.built) return { inputs: {}, outputs: {}, status: 'not-built', workers: 0 };
  const workers = productionWorkers(state, world, buildingId);
  const factor = progress.level * productionMultiplier(state, world, building);
  const inputs = Object.fromEntries(Object.entries(building.inputPerHour ?? {}).map(([id, rate]) => [id, rate * factor]));
  const outputs = {
    resources: Object.fromEntries(Object.entries(building.productionPerHour ?? building.production ?? {}).map(([id, rate]) => [id, rate * factor])),
    items: Object.fromEntries(Object.entries(building.productionItemsPerHour ?? {}).map(([id, rate]) => [id, rate * factor])),
    sales: Object.fromEntries(Object.entries(building.salesPerHour ?? {}).map(([id, rate]) => [id, rate * factor])),
    incomePerHour: Object.entries(building.salesPerHour ?? {}).reduce((sum, [id, rate]) => sum + rate * factor * (building.salesValue?.[id] ?? 0), 0),
  };
  const missing = Object.entries(inputs).some(([id, rate]) => (state.resources[id] ?? 0) <= 0 && rate > 0);
  const full = Object.keys(outputs.resources).some(id => (state.resources[id] ?? 0) >= world.storage.capacity) ||
    Object.keys(outputs.items).some(id => (state.inventory[id] ?? 0) >= world.storage.capacity);
  const status = progress.upgrade ? 'upgrading' : missing ? 'waiting-for-input' : full ? 'storage-full' : 'working';
  return { inputs, outputs, status, workers, level: progress.level, upgrade: progress.upgrade ?? null };
}

function productionStep(state, world, seconds) {
  for (const building of records(world.buildings)) {
    const progress = state.buildings[idOf(building)];
    if (!progress?.built) continue;
    const multiplier = productionMultiplier(state, world, building);
    const inputs = building.inputPerHour ?? {};
    if (Object.entries(inputs).some(([resource, rate]) => rate > 0 &&
        (state.resources[resource] ?? 0) + (state.productionRemainders[`${building.id}:input:${resource}`] ?? 0) + 1e-9 < rate * progress.level * multiplier * seconds / 3600)) continue;
    for (const [resource, rate] of Object.entries(inputs)) {
      const key = `${building.id}:input:${resource}`;
      const amount = (state.productionRemainders[key] ?? 0) + rate * progress.level * multiplier * seconds / 3600;
      const whole = Math.floor(amount + 1e-9);
      state.resources[resource] = (state.resources[resource] ?? 0) - whole;
      state.productionRemainders[key] = Math.max(0, amount - whole);
    }
    for (const [resource, perHour] of Object.entries(building.productionPerHour ?? building.production ?? {})) {
      const key = `${building.id}:output:${resource}`;
      const amount = (state.productionRemainders[key] ?? 0) + perHour * progress.level * multiplier * seconds / 3600;
      const whole = Math.floor(amount + 1e-9);
      const room = Math.max(0, world.storage.capacity - (state.resources[resource] ?? 0));
      const accepted = Math.min(whole, room);
      state.resources[resource] = (state.resources[resource] ?? 0) + accepted;
      state.productionRemainders[key] = Math.max(0, amount - whole);
    }
    for (const [itemId, perHour] of Object.entries(building.productionItemsPerHour ?? {})) {
      const key = `${building.id}:item:${itemId}`;
      const amount = (state.productionRemainders[key] ?? 0) + perHour * progress.level * multiplier * seconds / 3600;
      const whole = Math.floor(amount + 1e-9);
      const room = Math.max(0, world.storage.capacity - (state.inventory[itemId] ?? 0));
      state.inventory[itemId] = (state.inventory[itemId] ?? 0) + Math.min(whole, room);
      state.productionRemainders[key] = Math.max(0, amount - whole);
    }
    for (const [itemId, perHour] of Object.entries(building.salesPerHour ?? {})) {
      const key = `${building.id}:sale:${itemId}`;
      const stock = state.inventory[itemId] ?? 0;
      if (!stock) { state.productionRemainders[key] = 0; continue; }
      const amount = (state.productionRemainders[key] ?? 0) + perHour * progress.level * multiplier * seconds / 3600;
      const due = Math.floor(amount + 1e-9);
      const sold = Math.min(due, stock);
      state.inventory[itemId] -= sold;
      state.productionRemainders[key] = sold < due ? 0 : Math.max(0, amount - due);
      const income = sold * (building.salesValue?.[itemId] ?? 0);
      state.resources.coin = Math.min(world.storage.capacity, (state.resources.coin ?? 0) + income);
    }
  }
}

function nextProductionEvent(state, world, maxSeconds) {
  let seconds = maxSeconds;
  for (const building of records(world.buildings)) {
    const progress = state.buildings[idOf(building)];
    if (!progress?.built) continue;
    const multiplier = productionMultiplier(state, world, building);
    let active = true;
    for (const [resource, rate] of Object.entries(building.inputPerHour ?? {})) {
      const key = `${building.id}:input:${resource}`;
      const available = (state.resources[resource] ?? 0) + (state.productionRemainders[key] ?? 0);
      if (rate > 0 && available <= 0) { active = false; break; }
      if (rate > 0) seconds = Math.min(seconds, Math.max(1, Math.ceil(available * 3600 / (rate * progress.level * multiplier) - 1e-9)));
    }
    if (!active) continue;
    for (const [resource, rate] of Object.entries(building.productionPerHour ?? building.production ?? {})) {
      if ((state.resources[resource] ?? 0) >= world.storage.capacity) continue;
      const key = `${building.id}:output:${resource}`;
      seconds = Math.min(seconds, nextUnitSeconds(rate * progress.level * multiplier, state.productionRemainders[key] ?? 0));
    }
    for (const [itemId, rate] of Object.entries(building.productionItemsPerHour ?? {})) {
      if ((state.inventory[itemId] ?? 0) >= world.storage.capacity) continue;
      const key = `${building.id}:item:${itemId}`;
      seconds = Math.min(seconds, nextUnitSeconds(rate * progress.level * multiplier, state.productionRemainders[key] ?? 0));
    }
    for (const [itemId, rate] of Object.entries(building.salesPerHour ?? {})) {
      if ((state.inventory[itemId] ?? 0) < 1) continue;
      const key = `${building.id}:sale:${itemId}`;
      seconds = Math.min(seconds, nextUnitSeconds(rate * progress.level * multiplier, state.productionRemainders[key] ?? 0));
    }
  }
  return Math.max(1, seconds);
}

export function advance(input, world, seconds) {
  const state = clone(input);
  const elapsed = Math.max(0, Math.min(Math.floor(seconds), world.storage.offlineCapSeconds));
  let remaining = elapsed;
  while (remaining > 0) {
    let eventStep = nextProductionEvent(state, world, remaining);
    if (state.expedition && !state.expedition.ready) eventStep = Math.min(eventStep, state.expedition.remainingSeconds);
    for (const progress of Object.values(state.buildings)) if (progress.upgrade) eventStep = Math.min(eventStep, progress.upgrade.remainingSeconds);
    productionStep(state, world, eventStep);
    if (state.expedition && !state.expedition.ready) {
      state.expedition.remainingSeconds = Math.max(0, state.expedition.remainingSeconds - eventStep);
      if (state.expedition.remainingSeconds === 0) {
        const run = state.expedition;
        const route = find(world.routes, run.routeId);
        if (run.autoRepeat && !run.firstClear && run.battle?.won) {
          run.accumulatedRewards ??= { resources: {}, items: {} };
          addRewards(run.accumulatedRewards, route.repeatRewards ?? route.rewards?.repeat ?? route.rewards, world);
          run.bankedRuns = (run.bankedRuns ?? 0) + 1;
          run.remainingSeconds = route.durationSeconds;
          run.battle = resolveBattle(state, world, route.id);
        } else run.ready = true;
      }
    }
    for (const progress of Object.values(state.buildings)) {
      if (!progress.upgrade) continue;
      progress.upgrade.remainingSeconds -= eventStep;
      if (progress.upgrade.remainingSeconds <= 0) {
        progress.level = progress.upgrade.targetLevel;
        progress.upgrade = null;
      }
    }
    remaining -= eventStep;
  }
  state.lastUtc += elapsed;
  unlockCharacters(state, world);
  return state;
}

export function catchUp(input, world, nowUtcSeconds) {
  const state = clone(input);
  const now = Math.floor(nowUtcSeconds);
  const elapsed = Math.max(0, Math.min(now - state.lastUtc, world.storage.offlineCapSeconds));
  const advanced = advance(state, world, elapsed);
  advanced.lastUtc = Math.max(state.lastUtc, now);
  return advanced;
}

export function buildBuilding(input, world, buildingId) {
  const state = clone(input);
  const building = find(world.buildings, buildingId);
  if (!building) fail(`Unknown building: ${buildingId}`);
  if (state.buildings[buildingId]?.built) fail(`Building already built: ${buildingId}`);
  for (const [resource, amount] of Object.entries(building.cost ?? {})) {
    if ((state.resources[resource] ?? 0) < amount) fail(`Not enough ${resource} to build ${buildingId}`);
  }
  for (const [resource, amount] of Object.entries(building.cost ?? {})) state.resources[resource] -= amount;
  state.buildings[buildingId] = { level: 1, built: true };
  unlockCharacters(state, world);
  return state;
}

export function upgradeBuilding(input, world, buildingId) {
  const state = clone(input);
  const building = find(world.buildings, buildingId);
  const progress = state.buildings[buildingId];
  if (!building || !progress?.built) fail(`Building is not built: ${buildingId}`);
  if (progress.upgrade) fail(`Building upgrade is already in progress: ${buildingId}`);
  const maxLevel = building.maxLevel ?? 3;
  if (progress.level >= maxLevel) fail(`Building is already at maximum level: ${buildingId}`);
  const cost = Object.fromEntries(Object.entries(building.cost ?? {}).map(([id, amount]) => [id, amount * progress.level]));
  for (const [resource, amount] of Object.entries(cost)) if ((state.resources[resource] ?? 0) < amount) fail(`Not enough ${resource} to upgrade ${buildingId}`);
  for (const [resource, amount] of Object.entries(cost)) state.resources[resource] -= amount;
  progress.upgrade = { targetLevel: progress.level + 1, remainingSeconds: building.upgradeDurationSeconds ?? 300 };
  return state;
}

export const startBuildingUpgrade = upgradeBuilding;

export function setParty(input, world, characterIds = []) {
  const state = clone(input);
  const unique = [...new Set(characterIds)];
  if (unique.length !== characterIds.length) fail('Party contains a duplicate character');
  if (unique.length + 1 > (world.expedition?.partySize ?? 3)) fail('Party is too large');
  for (const id of unique) if (!state.characters[id]?.unlocked) fail(`Character is unavailable: ${id}`);
  state.party = ['hero', ...unique];
  return state;
}

export function assignJob(input, world, characterId, buildingId) {
  const state = clone(input);
  const character = find(world.characters, characterId);
  if (!character || !state.characters[characterId]?.unlocked) fail(`Character is unavailable: ${characterId}`);
  if (!(character.settlement?.venues ?? [character.venue]).includes(buildingId)) fail(`${characterId} cannot work at ${buildingId}`);
  if (!state.buildings[buildingId]?.built) fail(`Building is not built: ${buildingId}`);
  state.characters[characterId].job = buildingId;
  return state;
}

export function craftItem(input, world, recipeId) {
  const state = clone(input);
  const recipe = find(world.recipes, recipeId);
  if (!recipe) fail(`Unknown recipe: ${recipeId}`);
  if (recipe.building && !state.buildings[recipe.building]?.built) fail(`Workshop is not built: ${recipe.building}`);
  if (!find(world.items, recipe.itemId)) fail(`Recipe output is unknown: ${recipe.itemId}`);
  for (const [resource, amount] of Object.entries(recipe.cost ?? {})) {
    const inventoryCount = state.inventory[resource] ?? 0;
    const resourceCount = state.resources[resource] ?? 0;
    if (inventoryCount + resourceCount < amount) fail(`Not enough ${resource} to craft ${recipeId}`);
  }
  for (const [resource, amount] of Object.entries(recipe.cost ?? {})) {
    const inInventory = Math.min(state.inventory[resource] ?? 0, amount);
    state.inventory[resource] = (state.inventory[resource] ?? 0) - inInventory;
    state.resources[resource] = (state.resources[resource] ?? 0) - (amount - inInventory);
  }
  state.inventory[recipe.itemId] = (state.inventory[recipe.itemId] ?? 0) + (recipe.amount ?? 1);
  return state;
}

export function heroStats(state, world) {
  const gear = Object.values(state.equipment ?? {}).map(itemId => find(world.items, itemId)).filter(Boolean);
  const level = state.hero.level ?? 1;
  const choices = world.hero?.developmentChoices ?? [];
  const bonuses = (state.hero.developmentChoices ?? []).map(id => find(choices, id)).filter(Boolean);
  return {
    level,
    maxHp: (world.hero?.baseHp ?? 36) + (level - 1) * (world.hero?.hpPerLevel ?? 4) + bonuses.reduce((sum, choice) => sum + (choice.hp ?? 0), 0),
    attack: (world.hero?.baseAttack ?? 5) + (level - 1) * (world.hero?.attackPerLevel ?? 1) + gear.reduce((sum, item) => sum + (item.attack ?? 0), 0) + bonuses.reduce((sum, choice) => sum + (choice.attack ?? 0), 0),
    defense: gear.reduce((sum, item) => sum + (item.defense ?? 0), 0) + bonuses.reduce((sum, choice) => sum + (choice.defense ?? 0), 0),
  };
}

function awardExperience(state, world, amount) {
  const hero = state.hero;
  hero.experience = (hero.experience ?? 0) + amount;
  hero.totalExperience = (hero.totalExperience ?? 0) + amount;
  const base = world.progression?.xpPerLevel ?? 100;
  let required = base * (hero.level ?? 1);
  while (hero.experience >= required && hero.level < (world.progression?.maxLevel ?? 99)) {
    hero.experience -= required;
    hero.level++;
    hero.developmentPoints = (hero.developmentPoints ?? 0) + 1;
    required = base * hero.level;
  }
  Object.assign(hero, heroStats(state, world));
}

export function chooseDevelopment(input, world, choiceId) {
  const state = clone(input);
  const choice = find(world.hero?.developmentChoices, choiceId);
  if (!choice) fail(`Unknown hero development: ${choiceId}`);
  if ((state.hero.developmentPoints ?? 0) < 1) fail('No development points available');
  state.hero.developmentPoints--;
  state.hero.developmentChoices ??= [];
  state.hero.developmentChoices.push(choiceId);
  Object.assign(state.hero, heroStats(state, world));
  return state;
}

export function resolveBattle(state, world, routeId) {
  const route = find(world.routes, routeId);
  if (!route) fail(`Unknown route: ${routeId}`);
  const power = route.power ?? 1;
  const enemy = route.enemy ?? { hp: 10 + power * 12, attack: power + 1, defense: Math.floor(power / 2) };
  const fighters = (state.party ?? ['hero']).map(id => {
    if (id === 'hero') { const stats = heroStats(state, world); return { id, hp: stats.maxHp, maxHp: stats.maxHp, attack: stats.attack, defense: stats.defense, abilities: [] }; }
    const character = find(world.characters, id);
    if (!character) return null;
    const stats = character.combat?.stats ?? {};
    return { id, hp: stats.hp ?? 30, maxHp: stats.hp ?? 30, attack: stats.attack ?? 3, defense: stats.defense ?? 0, abilities: character.combat?.abilities ?? [], element: character.combat?.element, skillName: character.combat?.skillName ?? character.name };
  }).filter(Boolean);
  let enemyHp = enemy.hp;
  const log = [];
  const signals = [];
  const marks = new Map();
  const reactions = new Set();
  const skillEvery = world.combat?.skillEveryRounds ?? 3;
  for (let round = 1; round <= 40 && enemyHp > 0 && fighters.some(f => f.hp > 0); round++) {
    const attacks = [];
    const roundSignals = [];
    const signal = value => { roundSignals.push(value); signals.push(value); };
    for (const fighter of fighters.filter(f => f.hp > 0)) {
      if (enemyHp <= 0) break;
      const damage = Math.max(1, fighter.attack - (enemy.defense ?? 0));
      const applied = Math.min(damage, enemyHp);
      enemyHp -= applied;
      attacks.push({ actor: fighter.id, damage: applied });
      if (fighter.abilities.includes('quick_strike') && round % 3 === 1 && enemyHp > 0) {
        const extra = Math.max(1, Math.ceil(damage / 2));
        const appliedExtra = Math.min(extra, enemyHp);
        enemyHp -= appliedExtra;
        attacks.push({ actor: fighter.id, damage: appliedExtra, ability: 'quick_strike' });
      }
    }
    if (enemyHp > 0 && round % skillEvery === 0) for (const fighter of fighters.filter(f => f.hp > 0 && f.element)) {
      if (enemyHp <= 0) break;
      marks.set(fighter.element, fighter);
      signal({ actor: fighter.id, name: fighter.skillName, kind: 'mark', element: fighter.element, amount: 0, target: 'enemy' });
      for (const reaction of world.combat?.reactions ?? []) {
        if (enemyHp <= 0) break;
        const key = `${reaction.id}:${[...reaction.elements].sort().join('+')}`;
        if (reactions.has(key) || !reaction.elements.every(element => marks.has(element))) continue;
        const rawDamage = Math.max(1, reaction.bonusDamage - (enemy.defense ?? 0));
        const damage = Math.min(rawDamage, enemyHp);
        enemyHp -= damage;
        reactions.add(key);
        for (const element of reaction.elements) marks.delete(element);
        attacks.push({ actor: fighter.id, damage, ability: reaction.id });
        signal({ actor: fighter.id, name: reaction.name, kind: 'reaction', elements: [...reaction.elements], amount: damage, target: 'enemy' });
      }
    }
    if (enemyHp === 0) { log.push({ round, attacks, signals: roundSignals, enemyHp, partyHp: fighters.map(f => ({ id: f.id, hp: f.hp })), won: true }); break; }
    const healer = fighters.find(f => f.hp > 0 && f.abilities.includes('heal'));
    const target = fighters.filter(f => f.hp > 0).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    let healing = 0;
    if (healer && round % 2 === 0) {
      healing = Math.min(6, target.maxHp - target.hp);
      target.hp += healing;
      signal({ actor: healer.id, name: healer.skillName, kind: 'heal', amount: healing, target: target.id });
    }
    const guard = fighters.filter(f => f.hp > 0 && f.abilities.includes('guard')).length ? 2 : 0;
    if (guard) signal({ actor: fighters.find(f => f.hp > 0 && f.abilities.includes('guard')).id, name: fighters.find(f => f.hp > 0 && f.abilities.includes('guard')).skillName, kind: 'guard', amount: guard, target: target.id });
    const rawDamage = Math.max(1, (enemy.attack ?? 1) - target.defense - guard);
    const damage = Math.min(rawDamage, target.hp);
    target.hp -= damage;
    log.push({ round, attacks, signals: roundSignals, enemyHp, partyHp: fighters.map(f => ({ id: f.id, hp: f.hp })), healing: healing ? { target: target.id, amount: healing } : null, incoming: { target: target.id, damage } });
  }
  return { won: enemyHp <= 0, rounds: log.length, enemyHp, enemyMaxHp: enemy.hp, party: fighters.map(({ id, hp, maxHp }) => ({ id, hp, maxHp })), signals, log };
}

export function equip(input, world, slot, itemId) {
  const state = clone(input);
  if (!(slot in state.equipment)) fail(`Unknown equipment slot: ${slot}`);
  if (itemId !== null) {
    const item = find(world.items, itemId);
    if (!item || item.kind !== 'gear' || item.slot !== slot) fail(`Item ${itemId} is not compatible with ${slot}`);
    if ((state.inventory[itemId] ?? 0) < 1) fail(`Item not in inventory: ${itemId}`);
  }
  const oldId = state.equipment[slot];
  if (oldId === itemId) return state;
  if (oldId) state.inventory[oldId] = (state.inventory[oldId] ?? 0) + 1;
  state.equipment[slot] = itemId;
  if (itemId) state.inventory[itemId] -= 1;
  Object.assign(state.hero, heroStats(state, world));
  return state;
}

export function startExpedition(input, world, routeId, { autoRepeat = false } = {}) {
  const state = clone(input);
  if (state.expedition?.rewardClaimed) state.expedition = null;
  if (state.expedition) fail('An expedition is already active');
  const route = find(world.routes, routeId);
  if (!route) fail(`Unknown route: ${routeId}`);
  if ((route.requires ?? []).some(flag => !state.flags[flag])) fail(`Route is locked: ${routeId}`);
  const partySize = world.expedition?.partySize ?? 3;
  if (state.party.length > partySize) fail(`Party is limited to ${partySize} members`);
  state.expedition = {
    routeId, party: [...state.party], remainingSeconds: route.durationSeconds,
    ready: false, rewardClaimed: false, firstClear: !state.flags[clearKey(route)], accumulatedRewards: { resources: {}, items: {} }, bankedRuns: 0,
    autoRepeat, battle: resolveBattle(state, world, routeId),
  };
  return state;
}

export function claimExpedition(input, world) {
  const state = clone(input);
  const run = state.expedition;
  if (!run || (!run.ready && !(run.bankedRuns > 0))) fail('Expedition has no rewards to claim');
  if (run.rewardClaimed) return state;
  const route = find(world.routes, run.routeId);
  if (!route) fail(`Unknown route: ${run.routeId}`);
  const firstClear = run.firstClear;
  const hasBank = run.bankedRuns > 0;
  const completedRuns = hasBank ? run.bankedRuns : 1;
  const rewardSet = hasBank ? run.accumulatedRewards
    : !run.battle?.won
      ? route.failureRewards ?? { resources: { coin: Math.max(1, Math.floor((route.rewards?.resources?.coin ?? route.rewards?.coin ?? 1) / 4)) } }
      : firstClear ? route.rewards?.first ?? route.rewards
        : route.rewards?.repeat ?? route.repeatRewards ?? route.rewards;
  const bundle = normalizedRewardSet(rewardSet, world);
  for (const [resource, amount] of Object.entries(bundle.resources)) state.resources[resource] = Math.min(world.storage.capacity, (state.resources[resource] ?? 0) + amount);
  for (const [itemId, amount] of Object.entries(bundle.items)) state.inventory[itemId] = (state.inventory[itemId] ?? 0) + amount;
  const experience = run.battle?.won
    ? hasBank ? completedRuns * (route.repeatExperience ?? Math.max(1, Math.floor((route.experienceReward ?? 15) / 4)))
      : firstClear ? (route.experienceReward ?? 15 * (route.power ?? 1))
        : (route.repeatExperience ?? Math.max(1, Math.floor((route.experienceReward ?? 15) / 4)))
    : 0;
  if (experience) awardExperience(state, world, experience);
  applyEffects(state, rewardSet?.events);
  if (run.battle?.won && firstClear) state.flags[clearKey(route)] = true;
  if (run.battle?.won && firstClear && route.chapterComplete) {
    state.flags[route.chapterComplete === 'chapter.1.complete' ? 'ending.lighthouse_lit' : route.chapterComplete] = true;
    state.chapter = route.chapterComplete;
  }
  run.rewardClaimed = !run.autoRepeat || !firstClear || !run.battle?.won;
  if (hasBank) { run.accumulatedRewards = { resources: {}, items: {} }; run.bankedRuns = 0; }
  state.pendingRewards = { routeId: route.id, won: Boolean(run.battle?.won), battle: clone(run.battle), completedRuns, experience, rewards: clone(bundle) };
  unlockCharacters(state, world);
  if (run.autoRepeat && firstClear && run.battle?.won) {
    const next = startExpedition({ ...state, expedition: null }, world, route.id, { autoRepeat: true });
    next.pendingRewards = state.pendingRewards;
    return next;
  }
  if (hasBank && run.autoRepeat && run.battle?.won) { run.ready = false; run.rewardClaimed = false; }
  return state;
}

export function stopAutoRepeat(input) {
  const state = clone(input);
  if (state.expedition) state.expedition.autoRepeat = false;
  return state;
}

export function acknowledgeRewards(input) {
  const state = clone(input);
  state.pendingRewards = null;
  if (state.expedition?.rewardClaimed) state.expedition = null;
  return state;
}

export function giveGift(input, world, characterId, itemId) {
  const state = clone(input);
  const character = find(world.characters, characterId);
  const progress = state.characters[characterId];
  const gift = find(world.items, itemId);
  if (!character || !progress?.unlocked) fail(`Character is unavailable: ${characterId}`);
  if (!gift || gift.kind !== 'gift' || (state.inventory[itemId] ?? 0) < 1) fail(`Gift is unavailable: ${itemId}`);
  state.inventory[itemId] -= 1;
  const favorite = (gift.favoriteOf ?? []).includes(characterId) || (character.gifts ?? []).includes(itemId);
  const bonus = favorite ? (gift.friendship ?? 8) : 1;
  progress.friendship = Math.min(character.friendshipCap ?? 100, progress.friendship + bonus);
  return state;
}

function applyEffects(state, effects = []) {
  for (const effect of effects) {
    if (effect.type === 'friendship') {
      const relationship = state.characters[effect.characterId];
      if (relationship) relationship.friendship = Math.max(0, relationship.friendship + effect.value);
    } else if (effect.type === 'romance') {
      const relationship = state.characters[effect.characterId];
      if (relationship) relationship.romance = Math.max(0, relationship.romance + effect.value);
    } else if (effect.type === 'flag') state.flags[effect.id] = effect.value ?? true;
    else if (effect.type === 'resource') state.resources[effect.id] = Math.max(0, (state.resources[effect.id] ?? 0) + effect.amount);
    else if (effect.type === 'item') state.inventory[effect.id] = Math.max(0, (state.inventory[effect.id] ?? 0) + effect.amount);
    else fail(`Unknown scene effect: ${effect.type}`);
  }
}

export function evaluateCondition(state, condition = {}) {
  if (condition.type === 'flag') return Boolean(state.flags[condition.id]) === (condition.value ?? true);
  if (condition.type === 'friendship') return (state.characters[condition.characterId]?.friendship ?? 0) >= condition.value;
  if (condition.type === 'romance') return (state.characters[condition.characterId]?.romance ?? 0) >= condition.value;
  if (condition.type === 'item') return (state.inventory[condition.id] ?? 0) >= condition.amount;
  if (condition.type === 'building') return (state.buildings[condition.id]?.level ?? 0) >= (condition.level ?? (condition.built === false ? 0 : 1));
  if (condition.type === 'all') return (condition.conditions ?? []).every(part => evaluateCondition(state, part));
  if (condition.type === 'any') return (condition.conditions ?? []).some(part => evaluateCondition(state, part));
  if (condition.type === 'not') return !evaluateCondition(state, condition.condition);
  fail(`Unknown scene condition: ${condition.type}`);
}

function resolveScene(world, sceneId) {
  return find(world.scenes, sceneId) ?? records(world.characters)
    .flatMap(character => character.scenes ?? []).find(scene => scene.id === sceneId);
}

function sceneCharacterId(world, scene) {
  return scene.characterId ?? records(world.characters)
    .find(character => (character.scenes ?? []).some(item => item.id === scene.id))?.id;
}

export function startScene(input, world, sceneId) {
  const state = clone(input);
  const scene = resolveScene(world, sceneId);
  if (!scene) fail(`Unknown scene: ${sceneId}`);
  const characterId = sceneCharacterId(world, scene);
  if (characterId && !state.characters[characterId]?.unlocked) fail(`Character is unavailable: ${characterId}`);
  const relationship = characterId && state.characters[characterId];
  if (relationship && relationship.friendship < (scene.minFriendship ?? 0)) fail(`Scene needs friendship ${scene.minFriendship}`);
  if ((scene.conditions ?? []).some(condition => !evaluateCondition(state, condition))) fail(`Scene conditions are not met: ${sceneId}`);
  const replay = Boolean(relationship?.readScenes.includes(sceneId));
  const session = state.sceneProgress[sceneId] ?? { sceneId, nodeId: scene.entry, done: false, appliedNodeIds: [], replay };
  state.sceneProgress[sceneId] = clone(session);
  return { state, session, node: getSceneNode(world, session.sceneId, session.nodeId) };
}

export function getSceneNode(world, sceneId, nodeId) {
  return resolveScene(world, sceneId)?.nodes?.find(node => node.id === nodeId) ?? null;
}

export function stepScene(input, world, inputSession, choiceId) {
  const state = clone(input);
  const session = clone(inputSession);
  if (session.done) return { state, session, node: null };
  const scene = resolveScene(world, session.sceneId);
  if (!scene) fail(`Unknown scene: ${session.sceneId}`);
  const characterId = sceneCharacterId(world, scene);
  const nodes = Array.isArray(scene.nodes) ? scene.nodes : [];
  const node = nodes.find(item => item.id === session.nodeId);
  if (!node) fail(`Scene node not found: ${session.nodeId}`);
  let next = node.next;
  if (node.type === 'say') {
    // The returned node is displayed now; this call advances after confirmation.
  } else if (node.type === 'choice') {
    const option = (node.options ?? []).find(item => idOf(item) === choiceId);
    if (!option) return { state, session, node };
    if (!session.replay && !session.appliedNodeIds.includes(node.id)) {
      applyEffects(state, option.effects);
      session.appliedNodeIds.push(node.id);
      if (characterId) state.characters[characterId].decisions[scene.id] = choiceId;
    }
    next = option.next ?? next;
  } else if (node.type === 'condition') {
    next = evaluateCondition(state, node.when) ? node.then : node.else;
  } else if (node.type === 'effect') {
    if (!session.replay && !session.appliedNodeIds.includes(node.id)) {
      applyEffects(state, node.effects);
      session.appliedNodeIds.push(node.id);
    }
  } else if (node.type === 'end') {
    const progress = characterId && state.characters[characterId];
    if (progress && !progress.readScenes.includes(scene.id)) {
      progress.readScenes.push(scene.id);
    }
    delete state.sceneProgress[scene.id];
    session.done = true;
    session.nodeId = null;
    return { state, session, node };
  } else fail(`Unknown scene node type: ${node.type}`);
  session.nodeId = next ?? null;
  if (session.nodeId == null) session.done = true;
  state.sceneProgress[scene.id] = clone(session);
  const nextNode = nodes.find(item => item.id === session.nodeId) ?? null;
  return { state, session, node: nextNode };
}

export function playScene(input, world, sceneId, choiceId) {
  const state = clone(input);
  const scene = resolveScene(world, sceneId);
  if (!scene) fail(`Unknown scene: ${sceneId}`);
  const characterId = sceneCharacterId(world, scene);
  if (characterId && !state.characters[characterId]?.unlocked) fail(`Character is unavailable: ${characterId}`);
  const progress = characterId ? state.characters[characterId] : null;
  if (scene.nodes) {
    let { state: current, session } = startScene(state, world, sceneId);
    for (let count = 0; count < 1000 && !session.done; count++) {
      const currentNode = getSceneNode(world, sceneId, session.nodeId);
      const step = stepScene(current, world, session, currentNode?.type === 'choice' ? choiceId : undefined);
      current = step.state;
      session = step.session;
      if (currentNode?.type === 'choice' && session.nodeId === currentNode.id) fail(`Choose a valid option in ${sceneId}`);
    }
    if (!session.done) fail(`Scene did not finish: ${sceneId}`);
    return current;
  }
  if (scene.oneShot && progress?.readScenes.includes(sceneId)) return state;
  if (scene.friendship && progress) progress.friendship = Math.min(100, progress.friendship + scene.friendship);
  const choice = (scene.choices ?? []).find(item => idOf(item) === choiceId);
  if ((scene.choices?.length ?? 0) && !choice) fail(`Choose a valid option in ${sceneId}`);
  if (choice?.effects) applyEffects(state, choice.effects);
  if (progress && !progress.readScenes.includes(sceneId)) progress.readScenes.push(sceneId);
  if (choiceId && progress) progress.decisions[sceneId] = choiceId;
  return state;
}

export function migrateSave(raw, world) {
  const state = typeof raw === 'string' ? JSON.parse(raw) : clone(raw);
  if (!state || typeof state !== 'object') fail('Save is not an object');
  const version = state.version ?? 1;
  if (version > (world.saveVersion ?? 1)) fail(`Unsupported save version: ${version}`);
  if (version === (world.saveVersion ?? 1)) validateSave(state);
  if (version === 1) {
    if (!state.resources) state.resources = { ...world.resources, coin: state.gold ?? 0 };
    state.chapter ??= 'chapter.1.start';
    state.inventory ??= {};
    state.equipment ??= { weapon: null, armor: null, accessory: null, talisman: null };
    state.buildings ??= Object.fromEntries(records(world.buildings).map(building => [building.id, { level: building.startsBuilt ? 1 : 0, built: Boolean(building.startsBuilt) }]));
    state.characters ??= {};
    for (const character of records(world.characters)) state.characters[idOf(character)] ??= { unlocked: Boolean(character.startsUnlocked), friendship: 0, romance: 0, readScenes: [], decisions: {}, job: null, level: 1 };
    state.party ??= ['hero']; state.flags ??= {}; state.sceneProgress ??= {}; state.productionRemainders ??= {};
    state.expedition ??= null; state.pendingRewards ??= null; state.lastUtc ??= 0;
    if (state.gold !== undefined) delete state.gold;
    state.version = world.saveVersion ?? 2;
  }
  validateSave(state, { partial: true });
  state.characters ??= {}; state.inventory ??= {}; state.equipment ??= {}; state.sceneProgress ??= {};
  for (const [oldId, newId] of Object.entries(world.idAliases?.characters ?? {})) {
    if (!state.characters[oldId]) continue;
    const old = state.characters[oldId];
    const current = state.characters[newId];
    state.characters[newId] = current ? {
      ...old, ...current,
      friendship: Math.max(old.friendship ?? 0, current.friendship ?? 0),
      romance: Math.max(old.romance ?? 0, current.romance ?? 0),
      readScenes: [...new Set([...(old.readScenes ?? []), ...(current.readScenes ?? [])])],
      decisions: { ...(old.decisions ?? {}), ...(current.decisions ?? {}) },
    } : old;
    delete state.characters[oldId];
    state.party = (state.party ?? []).map(id => id === oldId ? newId : id);
  }
  for (const [oldId, newId] of Object.entries(world.idAliases?.items ?? {})) {
    if (state.inventory[oldId] !== undefined) {
      state.inventory[newId] = (state.inventory[newId] ?? 0) + state.inventory[oldId];
      delete state.inventory[oldId];
    }
    for (const slot of Object.keys(state.equipment ?? {})) if (state.equipment[slot] === oldId) state.equipment[slot] = newId;
  }
  for (const [oldId, newId] of Object.entries(world.idAliases?.routes ?? {})) {
    if (state.expedition?.routeId === oldId) state.expedition.routeId = newId;
  }
  for (const [oldId, newId] of Object.entries(world.idAliases?.scenes ?? {})) {
    for (const progress of Object.values(state.characters)) {
      progress.readScenes = (progress.readScenes ?? []).map(id => id === oldId ? newId : id);
      if (progress.decisions?.[oldId] !== undefined) {
        progress.decisions[newId] = progress.decisions[oldId];
        delete progress.decisions[oldId];
      }
    }
    if (state.sceneProgress[oldId]) {
      const progress = state.sceneProgress[oldId];
      progress.sceneId = newId;
      state.sceneProgress[newId] = progress;
      delete state.sceneProgress[oldId];
    }
    if (state.expedition?.battle?.sceneId === oldId) state.expedition.battle.sceneId = newId;
  }
  state.resources ??= {};
  for (const id of Object.keys(world.resources ?? {})) state.resources[id] ??= 0;
  state.inventory ??= {};
  state.equipment ??= {};
  for (const slot of ['weapon', 'armor', 'accessory', 'talisman']) state.equipment[slot] ??= null;
  state.buildings ??= {};
  for (const building of records(world.buildings)) state.buildings[idOf(building)] ??= { level: 0, built: false };
  state.characters ??= {};
  for (const character of records(world.characters)) {
    const progress = state.characters[idOf(character)] ??= { unlocked: false, friendship: 0, romance: 0, readScenes: [], decisions: {}, job: null, level: 1 };
    progress.friendship ??= 0; progress.romance ??= 0; progress.readScenes ??= [];
    progress.decisions ??= {}; progress.job ??= null; progress.level ??= 1;
  }
  state.flags ??= {}; state.party ??= ['hero']; state.sceneProgress ??= {};
  state.productionRemainders ??= {}; state.expedition ??= null; state.pendingRewards ??= null;
  state.hero.level ??= 1; state.hero.experience ??= 0; state.hero.totalExperience ??= state.hero.experience;
  state.hero.developmentPoints ??= 0; state.hero.developmentChoices ??= [];
  Object.assign(state.hero, heroStats(state, world));
  unlockCharacters(state, world);
  validateSave(state);
  return state;
}

export function exportSave(state) { return JSON.stringify(state); }
export function importSave(text, world) { return migrateSave(text, world); }

const SAVE_KEY = 'save';
const BACKUP_KEY = 'save.backup';
const read = async (adapter, key) => await adapter.get(key);
const write = async (adapter, key, value) => await adapter.set(key, value);

export async function saveGame(adapter, state) {
  const previous = await read(adapter, SAVE_KEY);
  const serialized = exportSave(state);
  if (previous != null) {
    try { validateSave(JSON.parse(previous), { partial: true }); await write(adapter, BACKUP_KEY, previous); } catch { /* retain last valid backup */ }
  } else if (await read(adapter, BACKUP_KEY) == null) {
    await write(adapter, BACKUP_KEY, serialized);
  }
  await write(adapter, SAVE_KEY, serialized);
}

export async function loadSave(adapter, world) {
  const primary = await read(adapter, SAVE_KEY);
  try { return primary == null ? newGame(world) : migrateSave(primary, world); }
  catch (primaryError) {
    const backup = await read(adapter, BACKUP_KEY);
    try {
      if (backup == null) throw primaryError;
      const restored = migrateSave(backup, world);
      await write(adapter, SAVE_KEY, exportSave(restored));
      return restored;
    } catch { throw new Error('Main save and backup are invalid; active save was not replaced'); }
  }
}
