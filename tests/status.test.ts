import { describe, expect, it } from 'vitest';
import { bestState, pickSeason, summaryText, type SeasonData } from '../src/scripts/status';

const sd = (tz: string): SeasonData => ({ zones: ['z'], tz, rules: [], species: {} });

describe('pickSeason', () => {
  it('单州数据原样返回', () => {
    const a = sd('America/Los_Angeles');
    expect(pickSeason(a)).toBe(a);
    expect(pickSeason(a, 'or')).toBe(a);
  });
  it('多州数据按州取，不给州取第一个', () => {
    const ca = sd('A');
    const or = sd('B');
    const raw = { states: { ca, or } };
    expect(pickSeason(raw, 'or')).toBe(or);
    expect(pickSeason(raw)).toBe(ca);
    expect(pickSeason(raw, 'wa')).toBeUndefined();
    expect(pickSeason(null)).toBeUndefined();
  });
});

describe('bestState', () => {
  it('取最能抓的状态', () => {
    expect(bestState(['closed', 'noeat', 'banned'])).toBe('noeat');
    expect(bestState(['tempclosed', 'partial'])).toBe('partial');
    expect(bestState(['banned', 'closed'])).toBe('closed');
    expect(bestState([])).toBe('unknown');
    expect(bestState(['weird'])).toBe('unknown');
  });
});

describe('summaryText', () => {
  it('一个州写州名，多个州写可捕州数', () => {
    expect(summaryText(['加州'], ['open'])).toBe('加州 · 今日开放');
    expect(summaryText(['加州', '俄勒冈', '华盛顿'], ['open', 'noeat', 'closed'])).toBe('2/3 州今日可捕');
    expect(summaryText(['加州', '俄勒冈'], ['banned', 'closed'])).toBe('0/2 州今日可捕');
  });
});
