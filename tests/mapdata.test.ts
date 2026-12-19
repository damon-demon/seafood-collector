import { describe, expect, it } from 'vitest';
import { buildMapSpots, mpaClass, mpaLevel, spotMatches } from '../src/lib/mapdata';

const sp = (edibility: number, status = 'open') => ({ data: { edibility, regulations: { ca: { status } } } }) as any;
const species = new Map([
  ['crab', sp(5)],
  ['perch', sp(3)],
  ['tuna', sp(5)],
  ['abalone', sp(5, 'closed')],
]);
const loc = (id: string, data: any) => ({ id, data: { state: 'ca', zone: 'central', name_zh: id, name_en: id, coords: { lat: 36, lng: -122 }, mpa: { status: 'none' }, ...data } }) as any;
const locs = [
  loc('ca/harbor', {
    kind: 'harbor',
    activities: ['boat', 'shore'],
    species: [{ id: 'perch', activities: ['shore'], note: '码头' }],
    operators: [{ name: 'Boat A', trips: [{ type: 'full-day', targets: ['tuna', 'perch'] }] }],
  }),
  loc('ca/pools', { kind: 'rocky-intertidal', activities: ['tidepool'], species: [{ id: 'abalone', activities: ['tidepool'] }, { id: 'crab', activities: ['tidepool'] }] }),
  loc('ca/reserve', { kind: 'rocky-intertidal', activities: ['tidepool'], species: [{ id: 'crab', activities: ['tidepool'], no_take: true }] }),
];
const spots = buildMapSpots(locs, species, { url: (id) => `/locations/${id}/`, maps: (a, b) => `g:${a},${b}` });

describe('buildMapSpots', () => {
  it('类型分组与链接', () => {
    expect(spots.map((s) => s.group)).toEqual(['harbor', 'intertidal', 'intertidal']);
    expect(spots[0].url).toBe('/locations/ca/harbor/');
    expect(spots[0].maps).toBe('g:36,-122');
    expect(spots[0].state).toBe('ca');
  });
  it('航次目标并入物种，已有的不重复', () => {
    const ids = spots[0].species.map((s) => s.id);
    expect(ids).toEqual(['tuna', 'perch']);
    expect(spots[0].species[0]).toMatchObject({ id: 'tuna', acts: ['boat'], trip: true, note: '船家：Boat A' });
  });
  it('排序：可食程度降序，禁捕最后', () => {
    expect(spots[1].species.map((s) => s.id)).toEqual(['crab', 'abalone']);
  });
});

describe('spotMatches', () => {
  it('活动和物种筛选', () => {
    expect(spotMatches(spots[0], { acts: [], sp: '' })).toBe(true);
    expect(spotMatches(spots[0], { acts: ['tidepool'], sp: '' })).toBe(false);
    expect(spotMatches(spots[0], { acts: [], sp: 'tuna' })).toBe(true);
    expect(spotMatches(spots[0], { acts: ['shore'], sp: 'tuna' })).toBe(false);
    expect(spotMatches(spots[0], { acts: ['shore'], sp: 'perch' })).toBe(true);
  });
  it('保护区禁采的条目不算"能抓"', () => {
    expect(spots[2].species[0]).toMatchObject({ id: 'crab', noTake: true });
    expect(spotMatches(spots[2], { acts: [], sp: 'crab' })).toBe(false);
    expect(spotMatches(spots[1], { acts: [], sp: 'crab' })).toBe(true);
  });
});

describe('mpaClass', () => {
  it('分类', () => {
    expect(mpaClass('SMR')).toBe('no-take');
    expect(mpaClass('SMCA (No-Take)')).toBe('no-take');
    expect(mpaClass('Special Closure')).toBe('no-take');
    expect(mpaClass('SMCA')).toBe('limited');
    expect(mpaClass('SMRMA')).toBe('other');
    expect(mpaClass('FMR')).toBe('no-take');
    expect(mpaClass('FMCA')).toBe('limited');
  });
});

describe('mpaLevel', () => {
  it('优先用数据里的 level，否则按类型推断', () => {
    expect(mpaLevel({ type: 'Marine Reserve', level: 'no-take' })).toBe('no-take');
    expect(mpaLevel({ type: 'SMR', level: 'limited' })).toBe('limited');
    expect(mpaLevel({ type: 'SMR' })).toBe('no-take');
    expect(mpaLevel({ type: 'SMCA', level: 'bogus' })).toBe('limited');
    expect(mpaLevel({})).toBe('other');
  });
});
