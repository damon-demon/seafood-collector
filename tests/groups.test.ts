import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { speciesSchema } from '../src/lib/schema';

const SP = join(import.meta.dirname, '..', 'src', 'data', 'species');
const load = (id: string) => parse(readFileSync(join(SP, `${id}.yaml`), 'utf8'));

describe('分类校验', () => {
  it('鱼必须有 fish_group', () => {
    const s = load('lingcod');
    expect(speciesSchema.safeParse(s).success).toBe(true);
    delete s.fish_group;
    expect(speciesSchema.safeParse(s).success).toBe(false);
  });
  it('非鱼类不能有 fish_group', () => {
    const s = load('dungeness-crab');
    expect(s.category).toBe('crab');
    expect(speciesSchema.safeParse(s).success).toBe(true);
    s.fish_group = 'groundfish';
    expect(speciesSchema.safeParse(s).success).toBe(false);
  });
});

import { flatBlocks, groupByCategory } from '../src/lib/groups';

describe('groupByCategory', () => {
  const items = [
    { id: 'crab1', category: 'crab' as const },
    { id: 'rock1', category: 'fish' as const, fish_group: 'groundfish' as const },
    { id: 'tuna1', category: 'fish' as const, fish_group: 'pelagic' as const },
    { id: 'rock2', category: 'fish' as const, fish_group: 'groundfish' as const },
    { id: 'clam1', category: 'clam' as const },
  ];
  const groups = groupByCategory(items, (t) => t);

  it('按固定顺序，只返回非空大类', () => {
    expect(groups.map((g) => g.category)).toEqual(['fish', 'crab', 'clam']);
    expect(groups[0].label).toBe('鱼');
  });
  it('鱼按小类分组且保持原顺序', () => {
    expect(groups[0].subgroups.map((s) => s.group)).toEqual(['groundfish', 'pelagic']);
    expect(groups[0].subgroups[0].items.map((t) => t.id)).toEqual(['rock1', 'rock2']);
    expect(groups[1].subgroups).toEqual([]);
  });
  it('flatBlocks 把鱼展开成"鱼 · 小类"', () => {
    expect(flatBlocks(groups).map((b) => b.label)).toEqual(['鱼 · 石斑/鳕鱼/底栖鱼', '鱼 · 金枪鱼/远洋鱼', '蟹', '蛤/牡蛎']);
  });
});
