import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateBundle, applyBundle } from '../tools/content-core.mjs';

const character = (id = 'character.demo') => ({
  schemaVersion: 1, id, version: 1, name: 'Демо', tags: ['support'],
  profile: { personality: 'Спокойная', description: 'Путница', interests: ['чай'], story: 'Ищет дорогу домой.' },
  materials: { portrait: 'content/assets/demo.svg', emotions: {}, sprite: 'content/assets/demo.svg', costumes: [{ id: 'default', texture: 'content/assets/demo.svg' }], sources: [{ path: 'content/assets/demo.svg', source: 'original', license: 'CC0', attribution: '' }] },
  combat: { role: 'support', stats: { hp: 100, attack: 10, defense: 5 }, growth: {}, abilities: ['heal'], equipmentSlots: ['weapon'] },
  settlement: { job: 'herbalist', venues: ['garden'], effects: [] },
  unlock: { conditions: [{ type: 'flag', id: 'test.ready', value: true }] },
  gifts: ['gift.moon_tea']
});

const scene = { id: 'scene.demo', entry: 'start', nodes: [
  { id: 'start', type: 'say', speaker: 'character.demo', text: 'Привет.', next: 'choice' },
  { id: 'choice', type: 'choice', options: [{ id: 'hello', text: 'Привет!', next: 'finish', effects: [] }] },
  { id: 'finish', type: 'end' }
] };

const bundle = () => ({ manifest: { schemaVersion: 1, characters: ['character.demo'] }, characters: [{ ...character(), scenes: [structuredClone(scene)] }] });

test('accepts a complete content bundle', () => {
  assert.deepEqual(validateBundle(bundle()), []);
});

test('reports duplicate IDs, missing materials, unknown venues and broken scene links with paths', () => {
  const b = bundle();
  b.characters.push(character());
  b.characters[0].materials.portrait = 'content/assets/missing.svg';
  b.characters[0].settlement.venues = ['unknown'];
  b.characters[0].scenes[0].nodes[0].next = 'absent';
  const errors = validateBundle(b);
  assert.ok(errors.some(e => e.field === 'id' && /Повтор/.test(e.message)));
  assert.ok(errors.some(e => e.field === 'materials.portrait'));
  assert.ok(errors.some(e => e.field.startsWith('settlement.venues')));
  assert.ok(errors.some(e => e.field.includes('next')));
});

test('atomic apply leaves project unchanged when input is invalid', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'anidle-'));
  try {
    const project = path.join(root, 'content');
    await mkdir(project, { recursive: true });
    await writeFile(path.join(project, 'sentinel'), 'keep');
    const bad = bundle(); bad.characters[0].materials.portrait = 'content/assets/missing.svg';
    await assert.rejects(applyBundle(bad, project));
    assert.equal(await readFile(path.join(project, 'sentinel'), 'utf8'), 'keep');
    await assert.rejects(readFile(path.join(project, 'characters', 'character.demo.json')));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('atomic apply imports a package and repeat import leaves one indexed record', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'anidle-'));
  try {
    const assets = path.join(root, 'incoming', 'assets');
    await mkdir(assets, { recursive: true });
    await writeFile(path.join(assets, 'demo.svg'), '<svg/>');
    const dest = path.join(root, 'project', 'content');
    await applyBundle(bundle(), dest, { assetRoot: path.join(root, 'incoming') });
    await applyBundle(bundle(), dest, { assetRoot: path.join(root, 'incoming') });
    assert.deepEqual(JSON.parse(await readFile(path.join(dest, 'index.json'), 'utf8')), ['character.demo']);
    assert.match(await readFile(path.join(dest, 'assets', 'demo.svg'), 'utf8'), /svg/);
    assert.equal(JSON.parse(await readFile(path.join(dest, 'characters', 'character.demo.json'), 'utf8')).name, 'Демо');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('100-profile import validates and deduplicates at project scale', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'anidle-scale-'));
  const started = process.hrtime.bigint();
  const heapBefore = process.memoryUsage().heapUsed;
  try {
    const input = path.join(root, 'input'); await mkdir(path.join(input, 'assets'), { recursive: true }); await mkdir(path.join(input, 'characters'), { recursive: true });
    await writeFile(path.join(input, 'assets', 'demo.svg'), '<svg/>');
    const characters = Array.from({ length: 100 }, (_, i) => ({ ...character(`character.test${String(i).padStart(3, '0')}`), name: `Тест ${i}` }));
    const pack = { manifest: { schemaVersion: 1, characters: characters.map(x => x.id) }, characters };
    assert.deepEqual(validateBundle(pack, { assetRoot: input }), []);
    const dest = path.join(root, 'content');
    await applyBundle(pack, dest, { assetRoot: input });
    await applyBundle(pack, dest, { assetRoot: input });
    assert.equal(JSON.parse(await readFile(path.join(dest, 'index.json'), 'utf8')).length, 100);
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const heapMb = (process.memoryUsage().heapUsed - heapBefore) / 1024 / 1024;
    console.log(`100 profiles: ${ms.toFixed(1)} ms, ${heapMb.toFixed(2)} MiB heap delta (Node.js ${process.version}).`);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('CLI scene preview follows the shared runtime and applies choice effects', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'anidle-preview-'));
  try {
    const dir = path.join(root, 'content');
    await mkdir(path.join(dir, 'characters'), { recursive: true });
    const c = { ...character('vesna'), scenes: [{ id: 'scene.demo', entry: 'start', nodes: [
      { id: 'start', type: 'say', speaker: 'vesna', text: 'Привет', next: 'choose' },
      { id: 'choose', type: 'choice', options: [{ id: 'yes', text: 'Да', next: 'finish', effects: [{ type: 'friendship', characterId: 'vesna', value: 5 }] }] },
      { id: 'finish', type: 'end' }
    ] }] };
    await writeFile(path.join(dir, 'index.json'), JSON.stringify(['vesna']));
    await writeFile(path.join(dir, 'characters', 'vesna.json'), JSON.stringify(c));
    const cli = spawnSync(process.execPath, [path.resolve('tools/content.mjs'), 'preview', '--character', 'vesna', '--scene', 'scene.demo', '--root', dir, '--choice', 'yes'], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    const result = JSON.parse(cli.stdout);
    assert.equal(result.state.characters.vesna.friendship, 5);
    assert.ok(result.transcript.some(node => node.text === 'Привет'));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('CLI import/export preserves the runtime index with a complete package', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'anidle-cli-package-'));
  try {
    const input = path.join(root, 'input'); await mkdir(path.join(input, 'assets'), { recursive: true }); await mkdir(path.join(input, 'characters'), { recursive: true });
    await writeFile(path.join(input, 'assets', 'demo.svg'), '<svg/>');
    await writeFile(path.join(input, 'assets', 'demo-thumb.svg'), '<svg/>');
    const pack = bundle();
    pack.characters[0].materials.thumbnail = 'content/assets/demo-thumb.svg';
    pack.characters[0].materials.sources.push({ path: 'content/assets/demo-thumb.svg', source: 'test', license: 'CC0', attribution: '' });
    await writeFile(path.join(input, 'manifest.json'), JSON.stringify(pack.manifest));
    await writeFile(path.join(input, 'characters', 'character.demo.json'), JSON.stringify(pack.characters[0]));
    const target = path.join(root, 'content');
    const cli = path.resolve('tools/content.mjs');
    const imported = spawnSync(process.execPath, [cli, 'import', '--input', input, '--target', target, '--apply'], { encoding: 'utf8' });
    assert.equal(imported.status, 0, imported.stderr);
    const output = path.join(root, 'exported');
    const exported = spawnSync(process.execPath, [cli, 'export', '--root', target, '--output', output], { encoding: 'utf8' });
    assert.equal(exported.status, 0, exported.stderr);
    assert.deepEqual(JSON.parse(await readFile(path.join(output, 'index.json'), 'utf8')), ['character.demo']);
    await access(path.join(output, 'assets', 'demo-thumb.svg'));
    const verified = spawnSync(process.execPath, [cli, 'validate', '--input', output], { encoding: 'utf8' });
    assert.equal(verified.status, 0, verified.stderr);
    assert.match(verified.stdout, /Пакет корректен/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('thumbnail references require registry entries and existing files', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'anidle-thumbnail-'));
  try {
    await mkdir(path.join(root, 'assets'), { recursive: true }); await writeFile(path.join(root, 'assets', 'demo.svg'), '<svg/>');
    const b = bundle();
    b.characters[0].materials.thumbnail = 'content/assets/missing-thumb.svg';
    b.characters[0].materials.sources.push({ path: 'content/assets/missing-thumb.svg', source: 'test', license: 'CC0', attribution: '' });
    const errors = validateBundle(b, { assetRoot: root });
    assert.ok(errors.some(e => e.field === 'materials.thumbnail' && /Файл не найден/.test(e.message)));
    b.characters[0].materials.sources = b.characters[0].materials.sources.filter(x => x.path !== b.characters[0].materials.thumbnail);
    assert.ok(validateBundle(b).some(e => e.field === 'materials.thumbnail' && /реест/.test(e.message)));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('CLI index keeps existing order, adds character files, and skips nested index.json', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'anidle-index-'));
  try {
    const content = path.join(root, 'content');
    await mkdir(path.join(content, 'characters'), { recursive: true });
    await writeFile(path.join(content, 'index.json'), JSON.stringify(['two', 'removed', 'two']));
    await writeFile(path.join(content, 'characters', 'one.json'), '{}');
    await writeFile(path.join(content, 'characters', 'two.json'), '{}');
    await writeFile(path.join(content, 'characters', 'index.json'), JSON.stringify({ version: 1, characters: ['one', 'two'] }));
    const cli = spawnSync(process.execPath, [path.resolve('tools/content.mjs'), 'index', '--root', content], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    assert.deepEqual(JSON.parse(await readFile(path.join(content, 'index.json'), 'utf8')), ['two', 'one']);
  } finally { await rm(root, { recursive: true, force: true }); }
});
