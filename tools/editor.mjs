import { validateBundle } from '../web/content-schema.mjs';
import * as engine from '../web/engine.mjs';

const $ = id => document.getElementById(id);
const state = { characters: [], world: null, selected: null, sceneId: null, nodeId: null };
const csv = value => value.split(',').map(x => x.trim()).filter(Boolean);
const list = id => JSON.parse($(id).value || '[]');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const note = (message, ok = true) => { $('message').textContent = message; $('message').className = 'status ' + (ok ? 'ok' : 'warn'); };

function blank(id = 'character.new') {
  return {
    schemaVersion: 1, id, version: 1, name: '', tags: ['support'],
    profile: { personality: '', description: '', interests: [], story: '' },
    materials: { portrait: '', emotions: {}, sprite: '', costumes: [], sources: [] },
    combat: { role: 'support', stats: { hp: 100, attack: 10, defense: 5 }, growth: {}, abilities: ['heal'], equipmentSlots: ['weapon'] },
    settlement: { job: 'herbalist', venues: ['garden'], effects: [] },
    unlock: { conditions: [] }, gifts: [], scenes: [],
  };
}
function selected(selectId) { return [...$(selectId).selectedOptions].map(x => x.value); }
function choose(selectId, values) {
  const wanted = new Set(Array.isArray(values) ? values : [values]);
  for (const option of $(selectId).options) option.selected = wanted.has(option.value);
}
function fillOptions(selectId, values, current = []) {
  const ids = [...new Set([...values, ...(Array.isArray(current) ? current : [current])].filter(Boolean))];
  $(selectId).innerHTML = ids.map(x => '<option value="' + esc(x) + '">' + esc(x) + '</option>').join('');
}
function fillCatalogs(c = state.selected ?? blank()) {
  const chars = state.world?.characters ?? [];
  fillOptions('role', state.world?.roles ?? [...chars.map(x => x.role), 'damage', 'defense', 'support'], c.combat?.role);
  fillOptions('job', state.world?.jobs ?? chars.map(x => x.job), c.settlement?.job);
  fillOptions('abilities', state.world?.abilities ?? [...chars.map(x => x.ability), 'basic_attack', 'guard', 'heal', 'quick_strike'], c.combat?.abilities ?? []);
  fillOptions('venues', (state.world?.buildings ?? []).map(x => typeof x === 'string' ? x : x.id), c.settlement?.venues ?? []);
  fillOptions('gifts', (state.world?.items ?? []).filter(x => x.kind === 'gift').map(x => x.id), c.gifts ?? []);
}
function readForm() {
  const c = structuredClone(state.selected ?? blank());
  c.schemaVersion = 1; c.id = $('id').value.trim(); c.version = c.version || 1; c.name = $('name').value.trim(); c.tags = csv($('tags').value);
  c.profile = { ...(c.profile ?? {}), greetings: $('greetings').value.split(/\r?\n/).map(line => line.trim()).filter(Boolean), personality: $('personality').value, description: $('description').value, interests: csv($('interests').value), story: $('story').value };
  c.materials = { ...(c.materials ?? {}), portrait: $('portraitPath').value.trim(), sprite: $('spritePath').value.trim(), costumes: list('costumes'), sources: list('sources') };
  c.combat = { ...(c.combat ?? {}), role: $('role').value, abilities: selected('abilities'), stats: JSON.parse($('stats').value), growth: JSON.parse($('growth').value) };
  c.settlement = { ...(c.settlement ?? {}), job: $('job').value, venues: selected('venues') };
  c.unlock = { ...(c.unlock ?? {}), conditions: list('unlock') };
  c.gifts = selected('gifts'); c.scenes = list('scenes');
  return c;
}
function load(c = blank()) {
  state.selected = c; fillCatalogs(c);
  const fields = {
    id: c.id, name: c.name, tags: (c.tags ?? []).join(','),
    personality: c.profile?.personality ?? '', description: c.profile?.description ?? '',
    greetings: (c.profile?.greetings ?? []).join('\n'), interests: (c.profile?.interests ?? []).join(','), story: c.profile?.story ?? '',
    portraitPath: c.materials?.portrait ?? '', spritePath: c.materials?.sprite ?? '',
    costumes: JSON.stringify(c.materials?.costumes ?? [], null, 2),
    sources: JSON.stringify(c.materials?.sources ?? [], null, 2),
    stats: JSON.stringify(c.combat?.stats ?? {}, null, 2), growth: JSON.stringify(c.combat?.growth ?? {}, null, 2),
    unlock: JSON.stringify(c.unlock?.conditions ?? [], null, 2),
    scenes: JSON.stringify(c.scenes ?? [], null, 2),
  };
  for (const [id, value] of Object.entries(fields)) $(id).value = value;
  $('role').value = c.combat?.role ?? '';
  $('job').value = c.settlement?.job ?? '';
  choose('abilities', c.combat?.abilities ?? []); choose('venues', c.settlement?.venues ?? []); choose('gifts', c.gifts ?? []);
  $('title').textContent = c.name || 'Новый персонаж';
  $('portrait').src = c.materials?.portrait ? '/' + c.materials.portrait : '';
  fillScenes(c.scenes?.[0]?.id);
  $('validation').textContent = 'Нажмите «Проверить и сохранить», чтобы получить точные ошибки полей.';
}
function renderList() {
  const query = $('search').value.toLowerCase(), filter = $('filter').value;
  const rows = state.characters.filter(c => (c.id + ' ' + c.name).toLowerCase().includes(query))
    .filter(c => filter === 'all' || (filter === 'ready') === Boolean(c.materials?.portrait && c.materials?.sprite));
  $('items').innerHTML = rows.map(c => '<div class="card ' + (state.selected?.id === c.id ? 'active' : '') + '" data-id="' + esc(c.id) + '"><b>' + esc(c.name || c.id) + '</b><br><small>' + esc(c.id) + ' · ' + (c.materials?.portrait && c.materials?.sprite ? 'материалы есть' : 'нужны материалы') + '</small></div>').join('') || '<span class="muted">Нет персонажей</span>';
  $('items').querySelectorAll('[data-id]').forEach(x => x.onclick = () => load(state.characters.find(c => c.id === x.dataset.id)));
}
function sceneData() { return list('scenes'); }
function fillScenes(keepId) {
  try {
    const scenes = sceneData();
    $('sceneSelect').innerHTML = scenes.map(s => '<option value="' + esc(s.id) + '">' + esc(s.id) + '</option>').join('');
    state.sceneId = scenes.some(s => s.id === (keepId ?? state.sceneId)) ? (keepId ?? state.sceneId) : scenes[0]?.id ?? null;
    $('sceneSelect').value = state.sceneId ?? '';
    loadScene();
  } catch { $('sceneSelect').innerHTML = ''; $('nodeList').innerHTML = ''; }
}
function activeScene() { return sceneData().find(s => s.id === state.sceneId); }
function saveSceneData(scenes, keepNode = state.nodeId) {
  $('scenes').value = JSON.stringify(scenes, null, 2);
  state.sceneId = scenes.find(s => s.id === state.sceneId)?.id ?? scenes[0]?.id ?? null;
  fillScenes(state.sceneId);
  if (keepNode) chooseNode(keepNode);
}
function storeNode() {
  const scenes = sceneData(), scene = scenes.find(s => s.id === state.sceneId);
  if (!scene) return;
  scene.id = $('sceneId').value.trim() || scene.id;
  scene.entry = $('sceneEntry').value.trim() || scene.entry;
  const node = scene.nodes.find(n => n.id === state.nodeId);
  if (!node) { saveSceneData(scenes); return; }
  node.id = $('nodeId').value.trim() || node.id;
  node.type = $('nodeType').value;
  node.speaker = $('nodeSpeaker').value;
  node.text = $('nodeText').value;
  node.next = $('nodeNext').value.trim();
  const advanced = JSON.parse($('nodeAdvanced').value || '{}');
  if (node.type === 'choice') node.options = Array.isArray(advanced) ? advanced : advanced.options ?? [];
  if (node.type === 'condition') Object.assign(node, advanced);
  if (node.type === 'effect') node.effects = Array.isArray(advanced) ? advanced : advanced.effects ?? [];
  saveSceneData(scenes, node.id);
}
function loadScene() {
  const scene = activeScene();
  if (!scene) { $('sceneId').value = ''; $('sceneEntry').value = ''; $('nodeSelect').innerHTML = ''; $('nodeList').innerHTML = ''; state.nodeId = null; return; }
  $('sceneId').value = scene.id; $('sceneEntry').value = scene.entry;
  $('nodeSelect').innerHTML = scene.nodes.map(n => '<option value="' + esc(n.id) + '">' + esc(n.id + ' · ' + n.type) + '</option>').join('');
  $('nodeList').innerHTML = scene.nodes.map(n => '<button class="card" data-node="' + esc(n.id) + '">' + esc(n.type + ' · ' + n.id + (n.text ? ' — ' + n.text.slice(0, 54) : '')) + '</button>').join('');
  $('nodeList').querySelectorAll('[data-node]').forEach(x => x.onclick = () => chooseNode(x.dataset.node));
  const nodeId = scene.nodes.some(n => n.id === state.nodeId) ? state.nodeId : scene.entry;
  chooseNode(nodeId);
}
function chooseNode(nodeId) {
  const scene = activeScene();
  if (!scene) return;
  state.nodeId = nodeId;
  const node = scene.nodes.find(n => n.id === nodeId);
  if (!node) return;
  $('nodeSelect').value = node.id; $('nodeId').value = node.id; $('nodeType').value = node.type;
  $('nodeSpeaker').value = node.speaker ?? ''; $('nodeText').value = node.text ?? ''; $('nodeNext').value = node.next ?? '';
  const advanced = node.type === 'choice' ? node.options ?? [] : node.type === 'condition' ? { when: node.when ?? {}, then: node.then ?? '', else: node.else ?? '' } : node.effects ?? [];
  $('nodeAdvanced').value = JSON.stringify(advanced, null, 2);
}
function addScene() {
  const scenes = sceneData(), base = $('id').value.trim() || 'character.new';
  let id = base + '.story.' + (scenes.length + 1);
  while (scenes.some(s => s.id === id)) id += '_new';
  scenes.push({ id, entry: 'start', nodes: [{ id: 'start', type: 'say', speaker: base, text: '', next: 'end' }, { id: 'end', type: 'end' }] });
  state.sceneId = id; state.nodeId = 'start'; saveSceneData(scenes, 'start');
}
function removeScene() {
  if (!state.sceneId || !confirm('Удалить сцену ' + state.sceneId + '?')) return;
  const scenes = sceneData().filter(s => s.id !== state.sceneId);
  state.sceneId = scenes[0]?.id ?? null; state.nodeId = null; saveSceneData(scenes);
}
function addNode() {
  const scenes = sceneData(), scene = scenes.find(s => s.id === state.sceneId);
  if (!scene) return;
  let id = 'node_' + (scene.nodes.length + 1);
  while (scene.nodes.some(n => n.id === id)) id += '_new';
  const end = scene.nodes.find(n => n.type === 'end');
  scene.nodes.splice(Math.max(0, scene.nodes.indexOf(end)), 0, { id, type: 'say', speaker: $('id').value, text: '', next: end?.id ?? '' });
  saveSceneData(scenes, id);
}
function removeNode() {
  const scenes = sceneData(), scene = scenes.find(s => s.id === state.sceneId);
  if (!scene || !state.nodeId || scene.nodes.length < 2) return;
  scene.nodes = scene.nodes.filter(n => n.id !== state.nodeId);
  if (scene.entry === state.nodeId) scene.entry = scene.nodes[0].id;
  state.nodeId = scene.entry; saveSceneData(scenes, state.nodeId);
}
async function refresh() {
  [state.characters, state.world] = await Promise.all([fetch('/api/characters').then(r => r.json()), fetch('/api/world').then(r => r.json())]);
  fillCatalogs(); renderList();
  if (!state.selected && state.characters.length) load(state.characters[0]);
}
async function save() {
  try {
    storeNode();
    const c = readForm(), errors = validateBundle({ manifest: { schemaVersion: 1, characters: [c.id] }, characters: [c] }, { world: state.world });
    if (errors.length) { $('validation').innerHTML = errors.map(e => '<div class="warn">' + esc(e.entity) + ' · ' + esc(e.field) + ': ' + esc(e.message) + '</div>').join(''); return note('Исправьте ошибки полей.', false); }
    const r = await fetch('/api/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(c) });
    const d = await r.json(); if (!r.ok) throw Error(d.error || JSON.stringify(d.errors));
    await refresh(); load(state.characters.find(x => x.id === c.id)); note('Проверено и сохранено.');
  } catch (e) { $('validation').textContent = e.message; note('Проверьте данные.', false); }
}
async function upload(fileId, pathId, kind) {
  const file = $(fileId).files[0]; if (!file) return;
  const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  const name = $('id').value.replace(/[^a-z0-9._-]/gi, '_') + '-' + kind + '.' + file.name.split('.').pop().toLowerCase();
  const r = await fetch('/api/asset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, data }) });
  const result = await r.json(); if (!r.ok) throw Error(result.error);
  $(pathId).value = result.path;
  const sources = list('sources');
  if (!sources.some(x => x.path === result.path)) sources.push({ path: result.path, source: 'original', license: 'укажите лицензию', attribution: '' });
  $('sources').value = JSON.stringify(sources, null, 2);
  if (kind === 'portrait') $('portrait').src = '/' + result.path;
}
function showNode(node) {
  const box = $('scenePreview');
  if (!node) { box.textContent = 'Сцена завершена.'; return; }
  if (node.type === 'say') { box.innerHTML = '<b>' + esc(node.speaker) + '</b><p>' + esc(node.text) + '</p><button id="nextNode">Дальше</button>'; $('nextNode').onclick = () => step(); }
  else if (node.type === 'choice') {
    box.innerHTML = '<b>Выберите ответ</b>';
    for (const option of node.options ?? []) { const button = document.createElement('button'); button.className = 'choice'; button.textContent = option.text; button.onclick = () => step(option.id); box.append(button); }
  } else { box.innerHTML = '<span>' + (node.type === 'end' ? 'Сцена завершена.' : 'Узел ' + esc(node.type) + ' обработан игровым движком.') + '</span><button id="nextNode">Дальше</button>'; if (node.type !== 'end') $('nextNode').onclick = () => step(); }
}
function previewWorld(c) { return { ...state.world, characters: [...state.characters.filter(x => x.id !== c.id), c] }; }
function step(choice) {
  const result = engine.stepScene(window.previewState, window.previewWorld, window.sceneSession, choice);
  window.previewState = result.state; window.sceneSession = result.session; showNode(result.node);
}
function preview() {
  try {
    storeNode();
    const c = readForm(), sceneId = $('sceneSelect').value;
    if (!sceneId) throw Error('В карточке нет сцен.');
    window.previewWorld = previewWorld(c); window.previewState = engine.newGame(window.previewWorld);
    window.previewState.characters[c.id] = { unlocked: true, friendship: 0, romance: 0, readScenes: [], decisions: {}, job: null, level: 1 };
    const result = engine.startScene(window.previewState, window.previewWorld, sceneId);
    window.sceneSession = result.session; window.previewState = result.state; showNode(result.node);
  } catch (e) { $('scenePreview').textContent = e.message; }
}
function download(name, data) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('new').onclick = () => load(blank());
$('save').onclick = save;
$('search').oninput = renderList; $('filter').onchange = renderList;
$('portraitFile').onchange = () => upload('portraitFile', 'portraitPath', 'portrait').catch(e => note(e.message, false));
$('spriteFile').onchange = () => upload('spriteFile', 'spritePath', 'sprite').catch(e => note(e.message, false));
$('sceneSelect').onchange = () => { storeNode(); state.sceneId = $('sceneSelect').value; state.nodeId = null; loadScene(); };
$('sceneId').onchange = () => { storeNode(); };
$('sceneEntry').onchange = () => { storeNode(); };
$('nodeSelect').onchange = () => { storeNode(); chooseNode($('nodeSelect').value); };
$('nodeType').onchange = () => {
  const n = activeScene()?.nodes.find(x => x.id === state.nodeId); if (!n) return;
  n.type = $('nodeType').value;
  $('nodeAdvanced').value = n.type === 'choice' ? '[]' : n.type === 'condition' ? '{"when":{"type":"flag","id":"","value":true},"then":"","else":""}' : '[]';
};
for (const id of ['nodeId', 'nodeSpeaker', 'nodeText', 'nodeNext', 'nodeAdvanced']) $(id).onchange = () => { try { storeNode(); } catch (e) { note(e.message, false); } };
$('scenes').onchange = () => fillScenes($('sceneSelect').value);
$('addScene').onclick = addScene; $('removeScene').onclick = removeScene;
$('addNode').onclick = addNode; $('removeNode').onclick = removeNode; $('previewScene').onclick = preview;
$('copy').onclick = () => {
  const id = prompt('Новый ID:', (state.selected?.id || 'character') + '.copy');
  if (id) { const c = structuredClone(readForm()); c.id = id; c.version = 1; load(c); }
};
$('export').onclick = () => {
  try { storeNode(); const c = readForm(); const errors = validateBundle({ manifest: { schemaVersion: 1, characters: [c.id] }, characters: [c] }, { world: state.world }); if (errors.length) throw Error(errors.map(e => e.field + ': ' + e.message).join('\n')); download(c.id + '.json', c); }
  catch (e) { note(e.message, false); }
};
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  try {
    const data = JSON.parse(await $('file').files[0].text());
    if (Array.isArray(data.characters)) {
      const send = async value => { const r = await fetch('/api/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) }); return { r, x: await r.json() }; };
      const check = await send({ ...data, dryRun: true }); if (!check.r.ok) throw Error(JSON.stringify(check.x.errors || check.x));
      $('validation').textContent = 'Новые ID: ' + (check.x.added.join(', ') || 'нет') + '; обновления: ' + (check.x.updates.join(', ') || 'нет');
      if (check.x.updates.length && !confirm('Обновить существующие ID: ' + check.x.updates.join(', ') + '?')) return;
      const applied = await send({ ...data, replace: check.x.updates.length > 0 }); if (!applied.r.ok) throw Error(JSON.stringify(applied.x.errors || applied.x));
      await refresh();
    } else load(data);
    note('Импортировано.');
  } catch (e) { note(e.message, false); }
};
await refresh();
