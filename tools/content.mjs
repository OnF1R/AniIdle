#!/usr/bin/env node
import http from 'node:http';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyBundle, formatErrors, loadBundle, validateBundle } from './content-core.mjs';
import { getSceneNode, newGame, startScene, stepScene } from '../web/engine.mjs';
import { materialReferences } from '../web/content-schema.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = path.join(root, 'web');
const defaultContent = path.join(web, 'content');
const world = JSON.parse(await readFile(path.join(web, 'world.json'), 'utf8'));
const arg = name => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const has = name => process.argv.includes(name);
const json = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`);

async function idsAt(dir) {
  const files = (await readdir(path.join(dir, 'characters')).catch(() => []))
    .filter(x => x.endsWith('.json') && x.toLowerCase() !== 'index.json')
    .map(x => x.slice(0, -5))
    .filter(id => /^[a-z0-9][a-z0-9._-]{1,63}$/.test(id));
  const available = new Set(files);
  const index = path.join(dir, 'index.json');
  const previous = existsSync(index) ? JSON.parse(await readFile(index, 'utf8')) : [];
  const ids = [];
  const seen = new Set();
  for (const id of Array.isArray(previous) ? previous : []) if (available.has(id) && !seen.has(id)) { ids.push(id); seen.add(id); }
  return [...ids, ...files.filter(id => !seen.has(id)).sort()];
}
async function bundleAt(dir) {
  const characters = await idsAt(dir);
  return { manifest: { schemaVersion: 1, characters }, characters: await Promise.all(characters.map(async id => JSON.parse(await readFile(path.join(dir, 'characters', `${id}.json`), 'utf8')))) };
}
async function report(bundle, assetRoot) {
  const errors = validateBundle(bundle, { assetRoot, world });
  console.log(errors.length ? formatErrors(errors) : `Пакет корректен: ${bundle.characters.length} персонажей.`);
  return errors;
}
function usage() {
  console.log(`AniIdle content tools (Node.js, без зависимостей)
  node tools/content.mjs character create --id character.vesna --output incoming
  node tools/content.mjs validate --input incoming --report reports/check.json
  node tools/content.mjs import --input incoming --dry-run [--replace]
  node tools/content.mjs import --input incoming --apply [--replace] [--target web/content]
  node tools/content.mjs export --output incoming [--root web/content]
  node tools/content.mjs index
  node tools/content.mjs preview --character vesna [--scene scene.vesna.first] [--choice id,id]
  node tools/content.mjs editor [--port 4173] [--root web/content]
`);
}

const command = process.argv[2];
if (!command || has('--help') || has('-h')) usage();
else if (command === 'character' && process.argv[3] === 'create') {
  const id = arg('--id');
  if (!id || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(id)) throw new Error('Нужен корректный --id.');
  const c = { schemaVersion: 1, id, version: 1, name: 'Новый персонаж', tags: ['support'], profile: { personality: '', description: '', interests: [], story: '' }, materials: { portrait: '', emotions: {}, sprite: '', costumes: [], sources: [] }, combat: { role: 'support', stats: { hp: 100, attack: 10, defense: 5 }, growth: {}, abilities: ['heal'], equipmentSlots: ['weapon'] }, settlement: { job: 'herbalist', venues: ['garden'], effects: [] }, unlock: { conditions: [] }, gifts: [], scenes: [] };
  const output = path.resolve(arg('--output') ?? 'incoming');
  await mkdir(path.join(output, 'characters'), { recursive: true });
  await json(path.join(output, 'characters', `${id}.json`), c);
  const manifestPath = path.join(output, 'manifest.json');
  const manifest = existsSync(manifestPath) ? JSON.parse(await readFile(manifestPath, 'utf8')) : { schemaVersion: 1, characters: [] };
  if (!manifest.characters.includes(id)) manifest.characters.push(id);
  await json(manifestPath, manifest);
  console.log(`Создана заготовка ${path.join(output, 'characters', id + '.json')}`);
} else if (command === 'validate') {
  const input = path.resolve(arg('--input') ?? 'incoming');
  const bundle = await loadBundle(input);
  const errors = await report(bundle, input);
  const reportPath = arg('--report');
  if (reportPath) { await mkdir(path.dirname(path.resolve(reportPath)), { recursive: true }); await json(path.resolve(reportPath), { valid: !errors.length, errors }); }
  if (errors.length) process.exitCode = 1;
} else if (command === 'import') {
  const input = path.resolve(arg('--input') ?? 'incoming');
  const bundle = await loadBundle(input);
  const errors = await report(bundle, input);
  if (errors.length) process.exitCode = 1;
  else {
    const target = path.resolve(arg('--target') ?? defaultContent);
    const existing = new Set(await idsAt(target));
    const updates = bundle.characters.map(c => c.id).filter(id => existing.has(id));
    const added = bundle.characters.map(c => c.id).filter(id => !existing.has(id));
    console.log(`Новые: ${added.join(', ') || 'нет'}\nОбновления: ${updates.join(', ') || 'нет'}`);
    if (updates.length && !has('--replace')) { console.error('Для обновления существующего ID явно добавьте --replace.'); process.exitCode = 1; }
    else if (has('--apply')) { await applyBundle(bundle, target, { assetRoot: input, world }); console.log(`Импорт применён атомарно: ${target}`); }
    else if (has('--dry-run')) console.log('Пробный запуск: файлы не изменены.');
    else { console.error('Выберите --dry-run или --apply.'); process.exitCode = 2; }
  }
} else if (command === 'export') {
  const output = path.resolve(arg('--output') ?? 'exported-content');
  const source = path.resolve(arg('--root') ?? defaultContent);
  const bundle = await bundleAt(source);
  const errors = validateBundle(bundle, { assetRoot: source, world });
  if (errors.length) throw Error(`Экспорт остановлен: материал отсутствует или карточка не проходит проверку в ${source}.\n${formatErrors(errors)}`);
  const characters = bundle.manifest.characters;
  await mkdir(path.join(output, 'characters'), { recursive: true });
  await mkdir(path.join(output, 'assets'), { recursive: true });
  const assets = new Set();
  for (const c of bundle.characters) {
    await cp(path.join(source, 'characters', `${c.id}.json`), path.join(output, 'characters', `${c.id}.json`));
    for (const { path: file } of materialReferences(c)) assets.add(file);
  }
  for (const file of assets) await cp(path.join(source, file.replace(/^content[\\/]/, '')), path.join(output, file.replace(/^content[\\/]/, '')));
  await json(path.join(output, 'manifest.json'), { schemaVersion: 1, characters, assets: [...assets] });
  await json(path.join(output, 'index.json'), characters);
  console.log(`Экспортировано ${characters.length} карточек в ${output}`);
} else if (command === 'index') {
  const content = path.resolve(arg('--root') ?? defaultContent);
  const ids = await idsAt(content);
  await json(path.join(content, 'index.json'), ids);
  console.log(`Индекс: ${ids.length} персонажей.`);
} else if (command === 'preview') {
  const id = arg('--character');
  const content = path.resolve(arg('--root') ?? defaultContent);
  const c = JSON.parse(await readFile(path.join(content, 'characters', `${id}.json`), 'utf8'));
  const sceneId = arg('--scene') ?? c.scenes?.[0]?.id;
  if (!sceneId) throw new Error('У персонажа нет сцен.');
  const previewWorld = structuredClone(world);
  previewWorld.characters = [...(previewWorld.characters ?? []).filter(item => item.id !== id), c];
  const initial = newGame(previewWorld);
  initial.characters[id] = { unlocked: true, friendship: 0, romance: 0, readScenes: [], decisions: {}, job: null, level: 1 };
  let { state, session } = startScene(initial, previewWorld, sceneId);
  const choices = (arg('--choice') ?? '').split(',').filter(Boolean);
  const transcript = [];
  for (let count = 0; count < 1000 && !session.done; count++) {
    const node = getSceneNode(previewWorld, sceneId, session.nodeId);
    if (!node) throw new Error(`Узел сцены не найден: ${session.nodeId}`);
    transcript.push(node);
    const step = stepScene(state, previewWorld, session, node.type === 'choice' ? choices.shift() : undefined);
    if (node.type === 'choice' && step.session.nodeId === node.id) throw new Error(`Для узла ${node.id} укажите корректный --choice id.`);
    state = step.state; session = step.session;
  }
  if (!session.done) throw new Error('Сцена зациклилась (более 1000 шагов).');
  console.log(JSON.stringify({ transcript, state }, null, 2));
} else if (command === 'editor') {
  const content = path.resolve(arg('--root') ?? defaultContent);
  const port = Number(arg('--port') ?? 4173);
  const respond = (res, status, value, type = 'application/json; charset=utf-8') => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(type.startsWith('application/json') ? JSON.stringify(value) : value); };
  const server = http.createServer(async (req, res) => {
    try {
      const requestHost = new URL(`http://${req.headers.host ?? ''}`).host;
      const hostname = new URL(`http://${req.headers.host ?? ''}`).hostname;
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) return respond(res, 403, { error: 'Только loopback-доступ.' });
      if (req.headers.origin && new URL(req.headers.origin).host !== requestHost) return respond(res, 403, { error: 'Cross-origin запрос отклонён.' });
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (req.method === 'OPTIONS') return respond(res, 405, { error: 'Preflight запросы не поддерживаются.' });
      if (url.pathname === '/api/world') return respond(res, 200, world);
      if (url.pathname === '/api/characters' && req.method === 'GET') {
        const ids = await idsAt(content);
        return respond(res, 200, await Promise.all(ids.map(async id => JSON.parse(await readFile(path.join(content, 'characters', `${id}.json`), 'utf8')))));
      }
      if (req.method === 'POST' && ['/api/save', '/api/asset', '/api/import'].includes(url.pathname)) {
        let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 10_000_000) throw new Error('Слишком большой запрос (лимит 10 МБ).'); }
        const data = JSON.parse(body);
        if (url.pathname === '/api/asset') {
          const filename = path.basename(data.name ?? '');
          if (!/^[\w.-]+\.(svg|png|webp|jpg|jpeg)$/.test(filename) || !data.data?.startsWith('data:')) throw new Error('Поддерживаются SVG, PNG, WebP и JPEG.');
          const dir = path.join(content, 'assets'); await mkdir(dir, { recursive: true });
          const bytes = Buffer.from(data.data.split(',')[1], 'base64');
          try { await writeFile(path.join(dir, filename), bytes, { flag: 'wx' }); }
          catch (e) {
            if (e.code !== 'EEXIST') throw e;
            const existing = await readFile(path.join(dir, filename));
            if (!existing.equals(bytes)) return respond(res, 409, { error: 'Файл с таким именем уже есть. Переименуйте материал; другие записи не перезаписываются.' });
          }
          return respond(res, 200, { path: `content/assets/${filename}` });
        }
        if (url.pathname === '/api/save') {
          const bundle = { manifest: { schemaVersion: 1, characters: [data.id] }, characters: [data] };
          const errors = validateBundle(bundle, { assetRoot: content, world });
          if (errors.length) return respond(res, 422, { errors });
          await applyBundle(bundle, content, { assetRoot: content, world });
          return respond(res, 200, { ok: true });
        }
        const errors = validateBundle(data, { assetRoot: content, world });
        if (errors.length) return respond(res, 422, { errors });
        const existing = new Set(await idsAt(content));
        const updates = data.characters.map(c => c.id).filter(id => existing.has(id));
        const added = data.characters.map(c => c.id).filter(id => !existing.has(id));
        if (data.dryRun) return respond(res, 200, { added, updates });
        if (updates.length && data.replace !== true) return respond(res, 409, { added, updates, error: 'Подтвердите обновление существующих ID.' });
        await applyBundle(data, content, { assetRoot: content, world });
        return respond(res, 200, { ok: true });
      }
      if (url.pathname === '/' || url.pathname === '/editor') return respond(res, 200, await readFile(path.join(root, 'tools', 'editor.html'), 'utf8'), 'text/html; charset=utf-8');
      if (url.pathname === '/tools/content-core.mjs') return respond(res, 200, await readFile(path.join(root, 'tools', 'content-core.mjs'), 'utf8'), 'text/javascript; charset=utf-8');
      if (url.pathname === '/tools/editor.mjs') return respond(res, 200, await readFile(path.join(root, 'tools', 'editor.mjs'), 'utf8'), 'text/javascript; charset=utf-8');
      if (url.pathname === '/web/content-schema.mjs') return respond(res, 200, await readFile(path.join(web, 'content-schema.mjs'), 'utf8'), 'text/javascript; charset=utf-8');
      if (url.pathname === '/web/engine.mjs') return respond(res, 200, await readFile(path.join(web, 'engine.mjs'), 'utf8'), 'text/javascript; charset=utf-8');
      if (url.pathname.startsWith('/content/assets/')) {
        const file = path.resolve(content, url.pathname.slice('/content/'.length));
        if (!file.startsWith(path.resolve(content) + path.sep)) return respond(res, 403, { error: 'invalid asset path' });
        const data = await readFile(file); const ext = path.extname(file).toLowerCase();
        return respond(res, 200, data, ({'.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg'})[ext] ?? 'application/octet-stream');
      }
      return respond(res, 404, { error: 'not found' });
    } catch (e) { respond(res, 400, { error: e.message }); }
  });
  server.listen(port, '127.0.0.1', () => console.log(`Редактор: http://127.0.0.1:${port}/`));
} else usage();
