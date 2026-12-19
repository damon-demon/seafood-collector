// 数据校验：格式（schema）+ 引用完整性。运行：npm test
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { locationSchema, speciesSchema, stateSchema, temporarySchema } from '../src/lib/schema';

const DATA = join(import.meta.dirname, '..', 'src', 'data');

function yamlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return yamlFiles(p);
    return e.name.endsWith('.yaml') ? [p] : [];
  });
}
const load = (p: string) => parse(readFileSync(p, 'utf8'));
const idOf = (p: string) => p.split('/').pop()!.replace(/\.yaml$/, '');

const stateFiles = yamlFiles(join(DATA, 'states'));
const speciesFiles = yamlFiles(join(DATA, 'species'));
const locationFiles = yamlFiles(join(DATA, 'locations'));
const tempFiles = yamlFiles(join(DATA, 'temporary'));
const locationIds = new Set(locationFiles.map((f) => relative(join(DATA, 'locations'), f).replace(/\.yaml$/, '')));

const states = Object.fromEntries(stateFiles.map((f) => [idOf(f), load(f)]));
const speciesIds = new Set(speciesFiles.map(idOf));
const speciesById = new Map(speciesFiles.map((f) => [idOf(f), load(f)]));

describe('文件名', () => {
  it.each([...speciesFiles, ...locationFiles].map((f) => relative(DATA, f)))('%s 是小写短横线格式', (f) => {
    expect(idOf(f)).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe('州', () => {
  it.each(stateFiles.map((f) => [relative(DATA, f), f]))('%s 格式正确', (_n, f) => {
    const s = stateSchema.parse(load(f));
    const zoneIds = new Set(s.zones.map((z) => z.id));
    for (const r of s.regions) for (const z of r.zones) expect(zoneIds, `区域 ${r.id} 的 zone ${z}`).toContain(z);
    for (const w of s.waters ?? []) expect(zoneIds, `水域 ${w.id} 的 zone`).toContain(w.zone);
  });
});

describe('物种', () => {
  it.each(speciesFiles.map((f) => [relative(DATA, f), f]))('%s', (_n, f) => {
    const s = speciesSchema.parse(load(f));
    for (const [st, regions] of Object.entries(s.distribution)) {
      const state = states[st];
      expect(state, `distribution 里的州 ${st}`).toBeDefined();
      const regionIds = state.regions.map((r: { id: string }) => r.id);
      for (const r of regions) expect(regionIds, `distribution.${st} 区域`).toContain(r);
    }
    for (const [st, reg] of Object.entries(s.regulations)) {
      const state = states[st];
      expect(state, `regulations 里的州 ${st}`).toBeDefined();
      const zoneIds = state.zones.map((z: { id: string }) => z.id);
      const waterIds = (state.waters ?? []).map((w: { id: string }) => w.id);
      for (const season of reg.seasons ?? []) {
        for (const z of season.zones ?? []) expect(zoneIds, '季节 zones').toContain(z);
        for (const w of season.waters ?? []) expect(waterIds, '季节 waters（需在州文件 waters 中定义）').toContain(w);
      }
    }
    for (const l of s.lookalikes ?? []) if (l.species) expect(speciesIds, `易混物种 ${l.species}`).toContain(l.species);
  });
});

describe('地点', () => {
  it.each(locationFiles.map((f) => [relative(DATA, f), f]))('%s', (_n, f) => {
    const l = locationSchema.parse(load(f));
    const state = states[l.state];
    expect(state, `州 ${l.state}`).toBeDefined();
    expect(f.includes(`/locations/${l.state}/`), '文件应放在 locations/<州>/ 下').toBe(true);
    expect(state.regions.map((r: { id: string }) => r.id)).toContain(l.region);
    expect(state.zones.map((z: { id: string }) => z.id)).toContain(l.zone);
    for (const w of l.waters ?? []) expect((state.waters ?? []).map((x: { id: string }) => x.id), `水域 ${w}`).toContain(w);
    for (const op of l.operators ?? []) {
      for (const t of op.trips) for (const id of t.targets) expect(speciesIds, `${op.name} 航次目标 ${id}`).toContain(id);
    }
    if (l.operators?.length) expect(l.activities, '有船家的地点应包含 boat 活动').toContain('boat');
    // 地点里出现的物种（含航次目标），其分布应包含该地点所在区域
    const here = new Set([...l.species.map((x) => x.id), ...(l.operators ?? []).flatMap((o) => o.trips.flatMap((t) => t.targets))]);
    for (const id of here) {
      const dist = speciesById.get(id)?.distribution?.[l.state] ?? [];
      expect(dist, `${id} 的 distribution.${l.state} 应包含 ${l.region}`).toContain(l.region);
    }
    for (const sp of l.species) {
      expect(speciesIds, `物种 ${sp.id}`).toContain(sp.id);
      for (const w of sp.waters ?? []) expect((state.waters ?? []).map((x: { id: string }) => x.id), `${sp.id} 的水域 ${w}`).toContain(w);
      for (const a of sp.activities) expect(l.activities, `${sp.id} 的活动 ${a} 应包含在地点 activities 中`).toContain(a);
    }
  });
});

describe('临时法规变更', () => {
  it.each(tempFiles.map((f) => [relative(DATA, f), f]))('%s', (_n, f) => {
    const t = temporarySchema.parse(load(f));
    const state = states[t.state];
    expect(state, `州 ${t.state}`).toBeDefined();
    const ids = new Set<string>();
    for (const r of t.rules) {
      expect(ids.has(r.id), `规则 id 重复：${r.id}`).toBe(false);
      ids.add(r.id);
      if (r.to) expect(r.to >= r.from, `${r.id} 结束日期早于开始日期`).toBe(true);
      for (const sp of r.species) expect(speciesIds, `${r.id} 物种 ${sp}`).toContain(sp);
      for (const z of r.zones ?? []) expect(state.zones.map((x: { id: string }) => x.id), `${r.id} zone`).toContain(z);
      for (const w of r.waters ?? []) expect((state.waters ?? []).map((x: { id: string }) => x.id), `${r.id} waters`).toContain(w);
      for (const l of r.locations ?? []) expect(locationIds, `${r.id} 地点 ${l}`).toContain(l);
    }
  });
});
