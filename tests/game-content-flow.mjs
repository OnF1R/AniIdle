import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdir, mkdtemp, writeFile, rm, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const root = path.resolve(fileURLToPath(new URL('../web/', import.meta.url)));
const project = path.resolve(root, '..');
const output = fileURLToPath(new URL('../reports/screens/game-content/', import.meta.url));
const baseIds = JSON.parse(await readFile(path.join(root, 'content/index.json'), 'utf8'));
const bases = await Promise.all(baseIds.map(id => readFile(path.join(root, 'content/characters', `${id}.json`), 'utf8').then(JSON.parse)));
const ids = Array.from({ length: 100 }, (_, i) => `fixture.character.${String(i).padStart(3, '0')}`);
const temp = await mkdtemp(path.join(tmpdir(), 'aniidle-game-content-'));
const input = path.join(temp, 'input'); const imported = path.join(temp, 'imported'); const exported = path.join(temp, 'exported');
await mkdir(path.join(input, 'characters'), { recursive: true }); await mkdir(path.join(input, 'assets'), { recursive: true });
const characters = ids.map((id, i) => {
  const c = structuredClone(bases[i % bases.length]);
  c.id = id; c.name = `Тестовая героиня ${String(i).padStart(3, '0')}`;
  c.startsUnlocked = true; c.unlock = { conditions: [] }; c.scenes = [];
  return c;
});
await writeFile(path.join(input, 'manifest.json'), JSON.stringify({ schemaVersion: 1, characters: ids }));
const assetRefs = new Set();
for (const c of characters) {
  await writeFile(path.join(input, 'characters', `${c.id}.json`), `${JSON.stringify(c, null, 2)}\n`);
  const m = c.materials ?? {};
  for (const asset of [m.portrait, m.sprite, m.thumbnail, ...Object.values(m.emotions ?? {}), ...(m.costumes ?? []).map(x => x.texture)]) if (asset) assetRefs.add(asset);
}
for (const file of assetRefs) {
  const relative = file.replace(/^content[\\/]/, '');
  await cp(path.join(root, 'content', relative), path.join(input, relative));
}
const cli = path.join(project, 'tools/content.mjs');
function runCli(args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  assert.equal(result.status, 0, `${args.join(' ')} failed:\n${result.stderr}\n${result.stdout}`);
  return result.stdout;
}
runCli(['import', '--input', input, '--target', imported, '--apply']);
runCli(['export', '--root', imported, '--output', exported]);
runCli(['index', '--root', exported]);
runCli(['validate', '--input', exported]);
assert.deepEqual(JSON.parse(await readFile(path.join(exported, 'index.json'), 'utf8')), ids);
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const fileRoot = url.pathname.startsWith('/content/') ? exported : root;
    const relative = url.pathname.startsWith('/content/') ? url.pathname.slice('/content/'.length) : (url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1)));
    const file = path.resolve(fileRoot, relative);
    if (!file.startsWith(fileRoot + path.sep)) throw new Error('Invalid path');
    const type = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.webp': 'image/webp', '.json': 'application/json', '.html': 'text/html', '.css': 'text/css' }[path.extname(file)];
    res.setHeader('content-type', type || 'application/octet-stream'); res.end(await readFile(file));
  } catch { res.statusCode = 404; res.end(); }
});
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(path.join(tmpdir(), 'aniidle-chrome-'));
const chrome = spawn(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--disable-background-networking', '--no-default-browser-check', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
let ws, editor, serial = 0;
const waiting = new Map(), errors = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) { let last; for (let i = 0; i < 180; i++) { try { const r = await fn(); if (r) return r; } catch (e) { last = e; } await delay(100); } throw last || new Error('Timed out'); }
function call(method, params = {}) { return new Promise((resolve, reject) => { const id = ++serial; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); }); }
async function js(expression) { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.result.description); return r.result.value; }
async function screenshot(name) { await mkdir(output, { recursive: true }); const shot = await call('Page.captureScreenshot', { format: 'png' }); await writeFile(path.join(output, `${name}.png`), Buffer.from(shot.data, 'base64')); }
try {
  const port = await until(async () => Number((await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]));
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await once(ws, 'open');
  ws.onmessage = ({ data }) => { const m = JSON.parse(data), p = waiting.get(m.id); if (p) { waiting.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  await call('Page.enable'); await call('Runtime.enable'); await call('Page.navigate', { url: origin });
  try { await until(() => js("!!document.querySelector('#create')")); }
  catch (error) { console.error({ body: await js('document.body.innerText'), errors, resources: await js('performance.getEntriesByType("resource").map(x=>x.name+" "+x.responseStatus)') }); throw error; }
  await js("document.querySelector('[name=name]').value='Проверка';document.querySelector('[name=gender]').value='female';document.querySelector('#create').requestSubmit()");
  await until(() => js("!!document.querySelector('.nav')"));
  await js("document.querySelector('[data-act=nav][data-id=people]').click()");
  await until(() => js("document.querySelectorAll('.tile[data-act=person]').length===18"));
  const initial = await js("({cards:document.querySelectorAll('.tile[data-act=person]').length,total:document.querySelector('.roster-title small').textContent,first:document.querySelector('.tile[data-act=person] strong').textContent})");
  assert.equal(initial.total, '100 / 100'); await screenshot('100-cards-first-page');
  await js("document.querySelector('[data-act=filter][data-id=\"open\"]').click()");
  await until(() => js("document.querySelectorAll('.tile[data-act=person]').length===18"));
  assert.equal(await js("document.querySelector('.roster-title small').textContent"), '100 / 100');
  await js("document.querySelector('[data-act=filter][data-id=\"all\"]').click();document.querySelector('.tile[data-id=\"fixture.character.000\"]').click()");
  await until(() => js("!!document.querySelector('.personhead h1')"));
  await js("document.querySelector('[data-act=fav]').click();document.querySelector('[data-act=nav][data-id=\"people\"]').click()");
  await until(() => js("!!document.querySelector('#query')"));
  await js("document.querySelector('[data-act=filter][data-id=\"fav\"]').click()");
  await until(() => js("document.querySelectorAll('.tile[data-act=person]').length===1"));
  assert.equal(await js("document.querySelector('.tile strong').textContent"), 'Тестовая героиня 000');
  await js("document.querySelector('[data-act=filter][data-id=\"all\"]').click()");
  await until(() => js("document.querySelectorAll('.tile[data-act=person]').length===18"));
  await js("(()=>{const q=document.querySelector('#query');q.value='099';q.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await until(() => js("document.querySelectorAll('.tile[data-act=person]').length===1"));
  assert.match(await js("document.querySelector('.tile strong').textContent"), /099/); await screenshot('100-cards-search');
  await js("(()=>{const q=document.querySelector('#query');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-act=page][data-id=\"1\"]').click()})()");
  await until(() => js("document.querySelectorAll('.tile[data-act=person]').length===18"));
  const second = await js("({page:document.querySelectorAll('.tile[data-act=person] strong')[0].textContent,cards:document.querySelectorAll('.tile[data-act=person]').length})");
  assert.equal(second.page, 'Тестовая героиня 018'); await screenshot('100-cards-second-page');
  await js("document.querySelector('.tile[data-id=\"fixture.character.018\"]').click()");
  await until(() => js("!!document.querySelector('.personhead h1')"));
  assert.equal(await js("document.querySelector('.personhead h1').textContent"), 'Тестовая героиня 018'); await screenshot('100-cards-profile');

  const probe = createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening'); const editorPort = probe.address().port; await new Promise(resolve => probe.close(resolve));
  editor = spawn(process.execPath, [cli, 'editor', '--root', exported, '--port', String(editorPort)], { cwd: project, stdio: 'ignore', windowsHide: true });
  const editorOrigin = `http://127.0.0.1:${editorPort}/`;
  await until(async () => (await fetch(editorOrigin)).ok);
  await call('Page.navigate', { url: editorOrigin });
  await until(() => js("document.querySelectorAll('#items .card').length===100"));
  await screenshot('editor-100-profiles');
  for (const [id, name] of [['fixture.character.001', 'Изменённая героиня 001'], ['fixture.character.002', 'Изменённая героиня 002']]) {
    await js(`(()=>{const q=document.querySelector('#search');q.value=${JSON.stringify(id)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await until(() => js("document.querySelectorAll('#items .card').length===1"));
    await js("document.querySelector('#items .card').click()");
    await until(() => js("document.querySelector('#id').value===" + JSON.stringify(id)));
    await js(`document.querySelector('#name').value=${JSON.stringify(name)};document.querySelector('#save').click()`);
    await until(async () => JSON.parse(await readFile(path.join(exported, 'characters', `${id}.json`), 'utf8')).name === name);
  }
  await screenshot('editor-second-update');
  const editorValidation = runCli(['validate', '--input', exported]);
  assert.match(editorValidation, /Пакет корректен: 100 персонажей/);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ pass: true, profiles: 100, path: 'CLI import -> CLI export -> CLI index -> CLI validate', pageSize: 18, statusFilters: ['all','open','fav'], favoriteResult: 'Тестовая героиня 000', firstPage: initial, searchResult: 'Тестовая героиня 099', secondPage: second, profilePage: 'Тестовая героиня 018', editorUpdated: ['fixture.character.001', 'fixture.character.002'], consoleErrors: errors, screenshots: output }, null, 2));
} finally { ws?.close(); chrome.kill(); editor?.kill(); server.close(); await delay(300); await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); }
