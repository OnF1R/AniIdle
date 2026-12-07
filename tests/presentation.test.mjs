import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, access} from 'node:fs/promises';
import {town} from '../web/views.mjs';
import {newGame, assignJob, buildBuilding, setParty, startExpedition} from '../web/engine.mjs';
const web = new URL('../web/', import.meta.url);
const json = async file => JSON.parse(await readFile(new URL(file, web), 'utf8'));

test('a working resident stands by her building and leaves town on expedition', async () => {
  const w = await json('world.json');
  w.characters = [await json('content/characters/iva.json')];
  let s = newGame(w);
  s.created = true;
  s.resources.coin = 200;
  s.resources.wood = 50;
  s = buildBuilding(s,w,'herbalist');
  s = assignJob(s,w,'iva','herbalist');
  assert.match(town({s,w,u:{}}), /data-act="resident" data-id="iva" style="left:9[0-6](?:\.\d+)?%/);
  s = startExpedition(setParty(s,w,['iva']),w,'route.old_road');
  assert.doesNotMatch(town({s,w,u:{}}), /data-act="resident" data-id="iva"/);
  assert.doesNotMatch(town({s,w,u:{}}), /hero-walker/);
});

test('release contains six illustrated residents with individually written branching stories', async () => {
  const ids = await json('content/index.json');
  assert.equal(new Set(ids).size, 6);
  const lines = new Set();
  for (const id of ids) {
    const c = await json('content/characters/' + id + '.json');
    assert.equal(c.id,id);
    for (const asset of [c.materials.portrait, c.materials.sprite, ...Object.values(c.materials.emotions)]) await access(new URL(asset,web));
    assert.ok(c.scenes.length >= 4);
    for (const scene of c.scenes) {
      assert.ok(scene.nodes.some(n => n.type === 'choice'));
      for (const n of scene.nodes.filter(n => n.type === 'say')) {
        assert.ok(!lines.has(n.text), n.text);
        lines.add(n.text);
      }
    }
  }
});

test('entry point ships offline with mobile viewport and local module', async () => {
  const html = await readFile(new URL('index.html',web),'utf8');
  assert.match(html,/viewport/);
  assert.match(html,/type="module"/);
  for (const [,file] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.doesNotMatch(file,/^https?:/);
    await access(new URL(file,web));
  }
});
