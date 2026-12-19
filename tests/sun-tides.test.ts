import { describe, expect, it } from 'vitest';
import { isDaylight, sunTimes } from '../src/lib/sun';
import { parseNoaa, tideUrl } from '../src/lib/tides';

const pt = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);

describe('日出日落', () => {
  // 旧金山 2026-06-21：日出约 05:48，日落约 20:35（PDT）
  it('夏至旧金山', () => {
    const { sunrise, sunset } = sunTimes(new Date('2026-06-21T19:00:00Z'), 37.78, -122.42);
    expect(pt(sunrise)).toMatch(/^05:4\d$/);
    expect(pt(sunset)).toMatch(/^20:3\d$/);
  });
  // 圣地亚哥 2026-12-21：日出约 06:46，日落约 16:46（PST）
  it('冬至圣地亚哥', () => {
    const { sunrise, sunset } = sunTimes(new Date('2026-12-21T20:00:00Z'), 32.72, -117.16);
    expect(pt(sunrise)).toMatch(/^06:4\d$/);
    expect(pt(sunset)).toMatch(/^16:4\d$/);
  });
  it('白天/夜间判断', () => {
    expect(isDaylight(new Date('2026-12-14T20:00:00Z'), 37.8, -122.47)).toBe(true); // 12:00 PST
    expect(isDaylight(new Date('2026-12-15T04:47:00Z'), 37.8, -122.47)).toBe(false); // 20:47 PST
    expect(isDaylight(new Date('2026-12-14T08:30:00Z'), 37.8, -122.47)).toBe(false); // 00:30 PST
  });
});

describe('NOAA 潮汐解析', () => {
  it('按 UTC 解析时间与数值', () => {
    const ev = parseNoaa({ predictions: [{ t: '2026-12-14 20:47', v: '-0.143', type: 'L' }] });
    expect(ev[0].t.toISOString()).toBe('2026-12-14T20:47:00.000Z');
    expect(ev[0].v).toBeCloseTo(-0.143);
    expect(ev[0].type).toBe('L');
  });
  it('错误信息抛出', () => {
    expect(() => parseNoaa({ error: { message: 'No Predictions data was found' } })).toThrow(/No Predictions/);
  });
  it('请求参数', () => {
    const u = new URL(tideUrl('9414290', new Date('2026-12-14T00:00:00Z'), 30));
    expect(u.searchParams.get('station')).toBe('9414290');
    expect(u.searchParams.get('begin_date')).toBe('20261214');
    expect(u.searchParams.get('range')).toBe('720');
    expect(u.searchParams.get('time_zone')).toBe('gmt');
    expect(u.searchParams.get('datum')).toBe('MLLW');
  });
});
