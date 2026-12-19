#!/usr/bin/env node
// 检查 / 合并 staging/ 里整理好的数据（多人并行整理时先放 staging，避免写到一半把网站构建弄坏）。
//
// staging/species/<id>.yaml        新物种（完整物种文件）
// staging/species-edits/<id>.yaml  已有物种的修改版（完整文件；只采用共用文字，distribution / regulations / image 以现有文件为准，
//                                  所以里面已有各州的内容不能改，新州的分布和法规放 staging/<州>/species/）
// staging/<州>/state.yaml          -> src/data/states/<州>.yaml（已上线的州做补充时可以不交，用现有的）
// staging/<州>/temporary.yaml      -> src/data/temporary/<州>.yaml（可选）
// staging/<州>/watch.json          -> 追加到 scripts/watch-sources.json（可选；[{ id, name, url, start, end }]，先用 watch-sources.mjs --dry-run --sources 核对）
// staging/<州>/locations/*.yaml    -> src/data/locations/<州>/
// staging/<州>/species/<id>.yaml   该州的 { distribution: [...], regulations: {...} }，合并进物种文件
//
// 用法：
//   node scripts/merge-state-data.mjs --check species|<州>   只检查
//   node scripts/merge-state-data.mjs species|<州>           检查通过后合并
//   node scripts/merge-state-data.mjs [--check] species --ids=a,b,c   只处理这几个物种（多人并行时各合并各的）
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'yaml';
import { locationSchema, speciesSchema, stateRegulation, stateSchema, temporarySchema } from '../src/lib/schema.ts';
import { mergeEditText, mergeSpeciesText } from './lib/merge-core.mjs';

const ROOT = join(import.meta.dirname, '..');
const DATA = join(ROOT, 'src', 'data');
const STAGING = join(ROOT, 'staging');
const WATCH = join(ROOT, 'scripts', 'watch-sources.json');
const args = process.argv.slice(2);
const check = args.includes('--check');
const target = args.find((a) => !a.startsWith('--'));
const idsArg = args.find((a) => a.startsWith('--ids='));
const ids = idsArg ? new Set(idsArg.slice(6).split(',').filter(Boolean)) : null;
if (ids && target !== 'species') {
  console.log('--ids 只能和 species 一起用');
  process.exit(2);
}
if (!target) {
  console.log('用法：node scripts/merge-state-data.mjs [--check] species|<州>');
  process.exit(2);
}

const errors = [];
const err = (file, msg) => errors.push(`${file}: ${msg}`);
const yamlIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort() : []);
const load = (p) => parse(readFileSync(p, 'utf8'));
const idOf = (f) => f.replace(/\.yaml$/, '');
/** 只处理 --ids 指定的物种 */
const picked = (files) => (ids ? files.filter((f) => ids.has(idOf(f))) : files);
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const zodMsg = (e) => e.issues.map((i) => `${i.path.join('.') || '(根)'}：${i.message}`).join('；');

function validate(schema, value, file) {
  const r = schema.safeParse(value);
  if (!r.success) err(file, zodMsg(r.error));
  return r.success ? r.data : null;
}

const existingSpecies = new Set(yamlIn(join(DATA, 'species')).map(idOf));
const newSpecies = new Set(yamlIn(join(STAGING, 'species')).map(idOf));
// 只检查时可以引用 staging 里还没合并的新物种；真合并州数据时物种必须已经合并进来
const allSpecies = check ? new Set([...existingSpecies, ...newSpecies]) : existingSpecies;
/** 物种文件（新物种优先读 staging） */
const speciesDoc = (id) => {
  const p = newSpecies.has(id) ? join(STAGING, 'species', `${id}.yaml`) : join(DATA, 'species', `${id}.yaml`);
  return existsSync(p) ? load(p) : null;
};

function checkSpecies() {
  if (ids) {
    const staged = new Set([...yamlIn(join(STAGING, 'species')), ...yamlIn(join(STAGING, 'species-edits'))].map(idOf));
    for (const id of ids) if (!staged.has(id)) err(`--ids ${id}`, 'staging/species 和 species-edits 里都没有');
  }
  // 引用只能指向合并后一定存在的物种
  const known = new Set([...existingSpecies, ...picked(yamlIn(join(STAGING, 'species'))).map(idOf)]);
  for (const f of picked(yamlIn(join(STAGING, 'species')))) {
    const file = `staging/species/${f}`;
    if (!KEBAB.test(idOf(f))) err(file, '文件名要用小写短横线');
    if (existingSpecies.has(idOf(f))) err(file, '这个物种已经存在，改已有物种请放 species-edits/');
    const d = validate(speciesSchema, load(join(STAGING, 'species', f)), file);
    for (const l of d?.lookalikes ?? []) if (l.species && !known.has(l.species)) err(file, `lookalikes 引用了不存在（或这次没合并）的物种 ${l.species}`);
  }
  for (const f of picked(yamlIn(join(STAGING, 'species-edits')))) {
    const file = `staging/species-edits/${f}`;
    if (!existingSpecies.has(idOf(f))) { err(file, '物种不存在'); continue; }
    const d = validate(speciesSchema, load(join(STAGING, 'species-edits', f)), file);
    if (!d) continue;
    const cur = speciesSchema.parse(load(join(DATA, 'species', f)));
    // 已有各州的分布和法规必须原样保留；别的州随后合并进来的可以不在这份副本里
    for (const key of ['distribution', 'regulations'])
      for (const st of Object.keys(d[key] ?? {})) {
        if (!(st in (cur[key] ?? {}))) err(file, `${key}.${st} 是新加的，放 staging/${st}/species/${f}`);
        else if (!isDeepStrictEqual(d[key][st], cur[key][st])) err(file, `不得改动 ${key}.${st}`);
      }
    if (!isDeepStrictEqual(d.image, cur.image)) console.log(`  提示：${file} 的 image 改动不会采用（图片以现有文件为准）`);
    for (const l of d.lookalikes ?? []) if (l.species && !known.has(l.species)) err(file, `lookalikes 引用了不存在（或这次没合并）的物种 ${l.species}`);
  }
}

function checkState(st) {
  const dir = join(STAGING, st);
  // 已上线的州可以只交补充（species/、locations/ 等），不交 state.yaml 时用现有的州文件
  const staged = join(dir, 'state.yaml');
  const stateFile = existsSync(staged) ? staged : join(DATA, 'states', `${st}.yaml`);
  if (!existsSync(stateFile)) { err(`staging/${st}`, '缺少 state.yaml'); return null; }
  const state = validate(stateSchema, load(stateFile), existsSync(staged) ? `staging/${st}/state.yaml` : `src/data/states/${st}.yaml`);
  if (!state) return null;
  const zones = new Set(state.zones.map((z) => z.id));
  const regions = new Map(state.regions.map((r) => [r.id, r]));
  const waters = new Set((state.waters ?? []).map((w) => w.id));
  for (const r of state.regions) for (const z of r.zones) if (!zones.has(z)) err(`staging/${st}/state.yaml`, `区域 ${r.id} 的管理区 ${z} 不存在`);
  for (const w of state.waters ?? []) if (!zones.has(w.zone)) err(`staging/${st}/state.yaml`, `水域 ${w.id} 的管理区 ${w.zone} 不存在`);

  // 该州物种法规
  const dist = new Map(); // 物种 -> 该州区域
  for (const f of yamlIn(join(dir, 'species'))) {
    const file = `staging/${st}/species/${f}`;
    const id = idOf(f);
    if (!allSpecies.has(id)) err(file, `物种 ${id} 不存在（新物种要先由 species 任务建好）`);
    const v = load(join(dir, 'species', f)) ?? {};
    const extra = Object.keys(v).filter((k) => !['distribution', 'regulations'].includes(k));
    if (extra.length) err(file, `只能有 distribution 和 regulations，多了：${extra.join(', ')}`);
    if (!Array.isArray(v.distribution) || v.distribution.length === 0) err(file, 'distribution 要列出该州的区域 id');
    for (const r of v.distribution ?? []) if (!regions.has(r)) err(file, `区域 ${r} 不存在`);
    dist.set(id, new Set(v.distribution ?? []));
    const reg = v.regulations ? validate(stateRegulation, v.regulations, file) : (err(file, '缺少 regulations'), null);
    for (const s of reg?.seasons ?? []) {
      for (const z of s.zones ?? []) if (!zones.has(z)) err(file, `季节里的管理区 ${z} 不存在`);
      for (const w of s.waters ?? []) if (!waters.has(w)) err(file, `季节里的水域 ${w} 不存在`);
    }
  }
  const regionsOf = (id) => dist.get(id) ?? new Set(speciesDoc(id)?.distribution?.[st] ?? []);

  // 地点
  // 已上线的州：现有地点也算（补充时只交了部分地点）
  const locIds = new Set(yamlIn(join(DATA, 'locations', st)).map((f) => `${st}/${idOf(f)}`));
  for (const f of yamlIn(join(dir, 'locations'))) {
    const file = `staging/${st}/locations/${f}`;
    if (!KEBAB.test(idOf(f))) err(file, '文件名要用小写短横线');
    locIds.add(`${st}/${idOf(f)}`);
    const l = validate(locationSchema, load(join(dir, 'locations', f)), file);
    if (!l) continue;
    if (l.state !== st) err(file, `state 应为 ${st}`);
    const region = regions.get(l.region);
    if (!region) err(file, `区域 ${l.region} 不存在`);
    if (!zones.has(l.zone)) err(file, `管理区 ${l.zone} 不存在`);
    else if (region && !region.zones.includes(l.zone)) err(file, `管理区 ${l.zone} 不属于区域 ${l.region}`);
    for (const w of l.waters ?? []) if (!waters.has(w)) err(file, `水域 ${w} 不存在`);
    for (const s of l.species) {
      if (!allSpecies.has(s.id)) { err(file, `物种 ${s.id} 不存在`); continue; }
      if (!regionsOf(s.id).has(l.region)) err(file, `物种 ${s.id} 在该州的 distribution 里没有区域 ${l.region}`);
      for (const a of s.activities) if (!l.activities.includes(a)) err(file, `物种 ${s.id} 的活动 ${a} 不在地点 activities 里`);
      for (const w of s.waters ?? []) if (!waters.has(w)) err(file, `物种 ${s.id} 的水域 ${w} 不存在`);
    }
    if (l.operators?.length && !l.activities.includes('boat')) err(file, '有船家（operators）的地点 activities 要包含 boat；只是摆渡/接送的船写进 access');
    for (const o of l.operators ?? []) for (const t of o.trips) for (const id of t.targets) {
      if (!allSpecies.has(id)) err(file, `船家 ${o.name} 的航次目标 ${id} 不存在`);
      else if (!regionsOf(id).has(l.region)) err(file, `航次目标 ${id} 在该州的 distribution 里没有区域 ${l.region}`);
    }
  }

  // 临时规定
  const tempFile = join(dir, 'temporary.yaml');
  if (existsSync(tempFile)) {
    const t = validate(temporarySchema, load(tempFile), `staging/${st}/temporary.yaml`);
    if (t && t.state !== st) err(`staging/${st}/temporary.yaml`, `state 应为 ${st}`);
    for (const r of t?.rules ?? []) {
      for (const id of r.species) if (!allSpecies.has(id)) err(`staging/${st}/temporary.yaml`, `${r.id}：物种 ${id} 不存在`);
      for (const z of r.zones ?? []) if (!zones.has(z)) err(`staging/${st}/temporary.yaml`, `${r.id}：管理区 ${z} 不存在`);
      for (const w of r.waters ?? []) if (!waters.has(w)) err(`staging/${st}/temporary.yaml`, `${r.id}：水域 ${w} 不存在`);
      for (const loc of r.locations ?? []) if (!locIds.has(loc)) err(`staging/${st}/temporary.yaml`, `${r.id}：地点 ${loc} 不存在`);
    }
  }
  const watchFile = join(dir, 'watch.json');
  if (existsSync(watchFile)) {
    let list = [];
    try {
      list = JSON.parse(readFileSync(watchFile, 'utf8'));
    } catch (e) {
      err(`staging/${st}/watch.json`, `JSON 格式错误：${e.message}`);
    }
    const have = new Set(JSON.parse(readFileSync(WATCH, 'utf8')).map((x) => x.id));
    for (const w of Array.isArray(list) ? list : []) {
      for (const k of ['id', 'name', 'url']) if (typeof w[k] !== 'string' || !w[k]) err(`staging/${st}/watch.json`, `缺少 ${k}`);
      if (w.state && w.state !== st) err(`staging/${st}/watch.json`, `${w.id}：state 应为 ${st}`);
      if (have.has(w.id)) err(`staging/${st}/watch.json`, `${w.id}：id 已存在`);
      if (!/^https:\/\//.test(w.url ?? '')) err(`staging/${st}/watch.json`, `${w.id}：网址应为 https`);
    }
  }
  return { dir };
}

function mergeSpecies() {
  mkdirSync(join(DATA, 'species'), { recursive: true });
  const edits = picked(yamlIn(join(STAGING, 'species-edits')));
  const added = picked(yamlIn(join(STAGING, 'species')));
  for (const f of edits) {
    const dest = join(DATA, 'species', f);
    writeFileSync(dest, mergeEditText(readFileSync(dest, 'utf8'), readFileSync(join(STAGING, 'species-edits', f), 'utf8')));
  }
  for (const f of added) copyFileSync(join(STAGING, 'species', f), join(DATA, 'species', f));
  console.log(`✓ 物种：改 ${edits.length} 个，新建 ${added.length} 个`);
}

function mergeState(st, dir) {
  const supplement = !existsSync(join(dir, 'state.yaml'));
  if (!supplement) copyFileSync(join(dir, 'state.yaml'), join(DATA, 'states', `${st}.yaml`));
  if (existsSync(join(dir, 'temporary.yaml'))) copyFileSync(join(dir, 'temporary.yaml'), join(DATA, 'temporary', `${st}.yaml`));
  mkdirSync(join(DATA, 'locations', st), { recursive: true });
  const locs = yamlIn(join(dir, 'locations'));
  for (const f of locs) copyFileSync(join(dir, 'locations', f), join(DATA, 'locations', st, f));
  const sp = yamlIn(join(dir, 'species'));
  for (const f of sp) {
    const target = join(DATA, 'species', f);
    if (!existsSync(target)) throw new Error(`${f}：物种文件还不存在，先合并 species`);
    writeFileSync(target, mergeSpeciesText(readFileSync(target, 'utf8'), st, load(join(dir, 'species', f))));
  }
  const watchFile = join(dir, 'watch.json');
  let watchN = 0;
  if (existsSync(watchFile)) {
    const all = JSON.parse(readFileSync(WATCH, 'utf8'));
    const add = JSON.parse(readFileSync(watchFile, 'utf8')).map((w) => ({ id: w.id, state: st, name: w.name, url: w.url, start: w.start, end: w.end }));
    writeFileSync(WATCH, JSON.stringify([...all, ...add], null, 2) + '\n');
    watchN = add.length;
  }
  console.log(`✓ ${st}：${supplement ? '补充' : '州文件'}、${locs.length} 个地点、${sp.length} 个物种法规${existsSync(join(dir, 'temporary.yaml')) ? '、临时规定' : ''}${watchN ? `、${watchN} 个公告页` : ''}`);
}

let ctx = null;
if (target === 'species') checkSpecies();
else if (!existsSync(join(STAGING, target))) err(`staging/${target}`, '没有 staging 目录');
else ctx = checkState(target);

if (errors.length) {
  console.log(`✗ ${errors.length} 个问题：\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
if (check) {
  console.log(`✓ staging/${target} 检查通过`);
} else if (target === 'species') mergeSpecies();
else mergeState(target, ctx.dir);
