import { describe, expect, it } from 'vitest';
import { alternates, inState, locationPathOf, locationSlug, statesOf, US } from '../src/lib/views';

const STATES = ['ca', 'or', 'wa'];
const crab = { distribution: { ca: ['norcal'], or: ['north'] }, regulations: { ca: {}, or: {} } };

describe('inState / statesOf', () => {
  it('有分布或有法规就算这个州的物种', () => {
    expect(inState(crab, 'ca')).toBe(true);
    expect(inState(crab, 'wa')).toBe(false);
    expect(inState({ distribution: { wa: [] }, regulations: { wa: {} } }, 'wa')).toBe(true);
    expect(inState({ distribution: { wa: [] }, regulations: {} }, 'wa')).toBe(false);
  });
  it('按给定的州顺序返回', () => {
    expect(statesOf(crab, ['wa', 'or', 'ca'])).toEqual(['or', 'ca']);
  });
});

describe('地点网址', () => {
  it('ca/foo -> ca/locations/foo/', () => {
    expect(locationSlug('ca/point-loma')).toBe('point-loma');
    expect(locationPathOf('ca/point-loma')).toBe('ca/locations/point-loma/');
  });
});

describe('alternates', () => {
  it('同类页面互相对应', () => {
    expect(alternates({ kind: 'index' }, STATES)).toEqual({ us: 'us/', ca: 'ca/', or: 'or/', wa: 'wa/' });
    expect(alternates({ kind: 'activity', activity: 'tidepool' }, STATES).or).toBe('or/tidepool/');
    expect(alternates({ kind: 'map' }, STATES)[US]).toBe('us/map/');
  });
  it('物种页：目标州没有这个物种时去全美对照页', () => {
    const a = alternates({ kind: 'species', id: 'dungeness-crab', states: ['ca', 'or'] }, STATES);
    expect(a).toEqual({
      us: 'us/species/dungeness-crab/',
      ca: 'ca/species/dungeness-crab/',
      or: 'or/species/dungeness-crab/',
      wa: 'us/species/dungeness-crab/',
    });
  });
  it('地点页：本州是自己，其他州去首页，全美去地图并定位', () => {
    const a = alternates({ kind: 'location', id: 'or/newport' }, STATES);
    expect(a).toEqual({ us: 'us/map/?loc=or%2Fnewport', ca: 'ca/', or: 'or/locations/newport/', wa: 'wa/' });
  });
});
