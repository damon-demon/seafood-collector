import { describe, expect, it } from 'vitest';
import { inPeriod, seasonStatus, statusOn, toMMDD } from '../src/lib/season';
import type { StateRegulation } from '../src/lib/schema';

const base: Omit<StateRegulation, 'status'> = {
  license: 'x',
  sources: [{ title: 's', url: 'https://example.com' }],
  verified: '2026-01-01',
};

describe('inPeriod', () => {
  it('普通时段含首尾', () => {
    expect(inPeriod('04-01', { from: '04-01', to: '12-31' })).toBe(true);
    expect(inPeriod('12-31', { from: '04-01', to: '12-31' })).toBe(true);
    expect(inPeriod('03-31', { from: '04-01', to: '12-31' })).toBe(false);
  });
  it('跨年时段', () => {
    const p = { from: '11-01', to: '06-30' };
    expect(inPeriod('11-01', p)).toBe(true);
    expect(inPeriod('01-15', p)).toBe(true);
    expect(inPeriod('06-30', p)).toBe(true);
    expect(inPeriod('07-01', p)).toBe(false);
    expect(inPeriod('10-31', p)).toBe(false);
  });
});

describe('toMMDD', () => {
  it('补零', () => expect(toMMDD(new Date(2026, 0, 5))).toBe('01-05'));
});

describe('seasonStatus', () => {
  const zones = ['north', 'south'];
  it('closed 始终关闭', () => {
    expect(seasonStatus({ ...base, status: 'closed' }, '06-01', { zones })).toBe('closed');
  });
  it('无季节 = 全年开放', () => {
    expect(seasonStatus({ ...base, status: 'open' }, '06-01', { zones })).toBe('open');
  });
  it('未提供法规 = 未知', () => {
    expect(seasonStatus(undefined, '06-01', { zones })).toBe('unknown');
  });
  const byZone: StateRegulation = {
    ...base,
    status: 'open',
    seasons: [
      { zones: ['north'], open: [{ from: '05-01', to: '10-31' }] },
      { zones: ['south'], open: [{ from: '03-01', to: '12-31' }] },
    ],
  };
  it('按管理区判断', () => {
    expect(seasonStatus(byZone, '04-01', { zone: 'north' })).toBe('closed');
    expect(seasonStatus(byZone, '04-01', { zone: 'south' })).toBe('open');
  });
  it('全州：部分开放', () => {
    expect(seasonStatus(byZone, '04-01', { zones })).toBe('partial');
    expect(seasonStatus(byZone, '06-01', { zones })).toBe('open');
    expect(seasonStatus(byZone, '01-15', { zones })).toBe('closed');
  });
  it('全州季节（无 zones）', () => {
    const r: StateRegulation = { ...base, status: 'open', seasons: [{ open: [{ from: '10-03', to: '03-17' }] }] };
    expect(seasonStatus(r, '01-01', { zone: 'north' })).toBe('open');
    expect(seasonStatus(r, '07-01', { zones })).toBe('closed');
  });
  it('空 open 数组 = 该范围全年关闭', () => {
    const r: StateRegulation = { ...base, status: 'restricted', seasons: [{ zones: ['north'], open: [] }, { zones: ['south'], open: [{ from: '01-01', to: '12-31' }] }] };
    expect(seasonStatus(r, '07-01', { zone: 'north' })).toBe('closed');
    expect(seasonStatus(r, '07-01', { zones })).toBe('partial');
  });
  const groundfish: StateRegulation = {
    ...base,
    status: 'open',
    seasons: [{ zones: ['north', 'south'], activities: ['boat'], open: [{ from: '04-01', to: '12-31' }] }],
  };
  it('只针对船钓的季节不影响岸钓', () => {
    expect(seasonStatus(groundfish, '02-01', { zone: 'north', activities: ['boat'] })).toBe('closed');
    expect(seasonStatus(groundfish, '02-01', { zone: 'north', activities: ['shore'] })).toBe('open');
    expect(seasonStatus(groundfish, '02-01', { zones, activities: ['shore', 'boat'] })).toBe('partial');
    expect(seasonStatus(groundfish, '05-01', { zones, activities: ['shore', 'boat'] })).toBe('open');
  });
  const perch: StateRegulation = {
    ...base,
    status: 'open',
    seasons: [
      { open: [{ from: '01-01', to: '12-31' }] },
      { zones: ['north'], waters: ['bay'], open: [{ from: '08-01', to: '03-31' }] },
    ],
  };
  it('特殊水域规定只对该水域内地点生效', () => {
    expect(seasonStatus(perch, '05-01', { zone: 'north', waters: ['bay'] })).toBe('closed');
    expect(seasonStatus(perch, '09-01', { zone: 'north', waters: ['bay'] })).toBe('open');
    expect(seasonStatus(perch, '05-01', { zone: 'north' })).toBe('open');
    expect(seasonStatus(perch, '05-01', { zones })).toBe('open');
  });
});

describe('statusOn 临时规定', () => {
  const zones = ['north', 'south'];
  const reg: StateRegulation = {
    license: 'x',
    sources: [{ title: 's', url: 'https://example.com' }],
    verified: '2026-01-01',
    status: 'open',
    seasons: [{ open: [{ from: '11-01', to: '06-30' }] }],
  };
  const delay = { id: 'delay', title: '推迟开季', species: ['crab'], effect: 'closed' as const, from: '2026-11-01', zones: ['north'] };
  const traps = { id: 'traps', title: '禁蟹笼', species: ['crab'], effect: 'restricted' as const, from: '2026-10-30', to: '2027-01-01' };
  const site = { id: 'site', title: '某海滩关闭', species: ['crab'], effect: 'closed' as const, from: '2026-11-01', locations: ['ca/a'] };

  it('临时关闭只作用于覆盖的管理区', () => {
    expect(statusOn(reg, 'crab', '2026-12-14', { zone: 'north' }, [delay])).toMatchObject({ status: 'closed', temp: 'closed' });
    expect(statusOn(reg, 'crab', '2026-12-14', { zone: 'south' }, [delay])).toMatchObject({ status: 'open', temp: null });
    expect(statusOn(reg, 'crab', '2026-12-14', { zones }, [delay])).toMatchObject({ status: 'partial', temp: 'closed' });
  });
  it('临时限制不改变开放状态但会标记', () => {
    expect(statusOn(reg, 'crab', '2026-12-14', { zones }, [traps])).toMatchObject({ status: 'open', temp: 'restricted', rules: ['traps'] });
  });
  it('过期规则失效', () => {
    expect(statusOn(reg, 'crab', '2027-01-02', { zones }, [traps])).toMatchObject({ status: 'open', temp: null });
  });
  it('其他物种不受影响', () => {
    expect(statusOn(reg, 'fish', '2026-12-14', { zones }, [delay, traps])).toMatchObject({ temp: null });
  });
  it('只列地点的规则：地点内关闭，区域视图提示限制', () => {
    expect(statusOn(reg, 'crab', '2026-12-14', { zone: 'north', location: 'ca/a' }, [site])).toMatchObject({ status: 'closed', temp: 'closed' });
    expect(statusOn(reg, 'crab', '2026-12-14', { zone: 'north', location: 'ca/b' }, [site])).toMatchObject({ status: 'open', temp: null });
    expect(statusOn(reg, 'crab', '2026-12-14', { zones }, [site])).toMatchObject({ status: 'open', temp: 'restricted' });
  });
  it('常规季节已关闭时，临时关闭不算"临时"', () => {
    expect(statusOn(reg, 'crab', '2026-08-01', { zone: 'north' }, [{ ...delay, from: '2026-07-01' }])).toMatchObject({ status: 'closed', temp: null });
  });
});
