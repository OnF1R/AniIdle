import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { materialReferences, validateBundle as validateContentBundle } from '../web/content-schema.mjs';

const idOk = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{1,63}$/.test(value);
const safe = value => typeof value === 'string' && !path.isAbsolute(value) && !value.split(/[\\/]/).includes('..');

export function validateBundle(bundle, { assetRoot, world } = {}) {
  return validateContentBundle(bundle, { world, assetExists: assetRoot ? file => existsSync(path.join(assetRoot, file.replace(/^content[\\/]/, ''))) : undefined });
}
export async function loadBundle(inputDir) {
  const manifest = JSON.parse(await readFile(path.join(inputDir, 'manifest.json'), 'utf8'));
  const characters = [];
  for (const id of manifest.characters ?? []) {
    if (!idOk(id)) throw new Error(`Недопустимый ID в manifest: ${id}`);
    characters.push(JSON.parse(await readFile(path.join(inputDir, 'characters', `${id}.json`), 'utf8')));
  }
  return { manifest, characters };
}

export async function applyBundle(bundle, contentDir, { assetRoot, world } = {}) {
  const errors = validateBundle(bundle, { assetRoot, world });
  if (errors.length) throw Object.assign(new Error(errors.map(e => `${e.file} · ${e.field}: ${e.message}`).join('\n')), { errors });
  const parent = path.dirname(contentDir);
  await mkdir(parent, { recursive: true });
  const stage = await mkdtemp(path.join(parent, '.content-stage-'));
  const backup = `${contentDir}.backup-${process.pid}`;
  let movedOld = false;
  try {
    if (existsSync(contentDir)) await cp(contentDir, stage, { recursive: true, force: true });
    await mkdir(path.join(stage, 'characters'), { recursive: true });
    for (const c of bundle.characters) {
      await writeFile(path.join(stage, 'characters', `${c.id}.json`), `${JSON.stringify(c, null, 2)}\n`);
      if (assetRoot) for (const { path: file } of materialReferences(c)) {
        const relative = file.replace(/^content[\\/]/, '');
        const from = path.join(assetRoot, relative);
        const to = path.join(stage, relative);
        await mkdir(path.dirname(to), { recursive: true });
        await cp(from, to, { force: true });
      }
    }
    const current = existsSync(path.join(stage, 'index.json')) ? JSON.parse(await readFile(path.join(stage, 'index.json'), 'utf8')) : [];
    const ids = [...new Set([...current, ...bundle.characters.map(c => c.id)])];
    await writeFile(path.join(stage, 'index.json'), `${JSON.stringify(ids, null, 2)}\n`);
    await rm(backup, { recursive: true, force: true });
    if (existsSync(contentDir)) { await rename(contentDir, backup); movedOld = true; }
    try { await rename(stage, contentDir); }
    catch (e) { if (movedOld) await rename(backup, contentDir); throw e; }
    await rm(backup, { recursive: true, force: true });
  } finally { await rm(stage, { recursive: true, force: true }); }
}

export function formatErrors(errors) { return errors.map(e => `- ${e.file} · ${e.field}: ${e.message}`).join('\n') || 'Ошибок нет.'; }
