// NOAA CO-OPS 潮汐预报（高低潮）。浏览器直接请求（接口允许跨域），结果按天缓存在 sessionStorage。
// 文档：https://api.tidesandcurrents.noaa.gov/api/prod/

export interface TideEvent {
  t: Date; // UTC
  v: number; // 英尺，基准 MLLW
  type: 'H' | 'L';
}

const API = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';

/** 把 NOAA 返回（time_zone=gmt）的 "2026-12-14 20:47" 解析为 UTC 时间 */
export function parseNoaa(json: { predictions?: { t: string; v: string; type: string }[]; error?: { message: string } }): TideEvent[] {
  if (json.error) throw new Error(json.error.message);
  return (json.predictions ?? []).map((p) => ({
    t: new Date(`${p.t.replace(' ', 'T')}:00Z`),
    v: Number(p.v),
    type: p.type === 'H' ? 'H' : 'L',
  }));
}

function yyyymmdd(d: Date) {
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function tideUrl(station: string, begin: Date, days: number): string {
  const q = new URLSearchParams({
    product: 'predictions',
    datum: 'MLLW',
    interval: 'hilo',
    units: 'english',
    time_zone: 'gmt',
    format: 'json',
    application: 'seafood_collector',
    station,
    begin_date: yyyymmdd(begin),
    range: String(days * 24),
  });
  return `${API}?${q}`;
}

/** 从今天（UTC 日期）起 days 天的高低潮 */
export async function fetchTides(station: string, days: number, now = new Date()): Promise<TideEvent[]> {
  const begin = new Date(now.valueOf() - 86400000); // 提前一天，避免时区导致漏掉今天早上
  const key = `tides:${station}:${yyyymmdd(begin)}:${days}`;
  try {
    const cached = sessionStorage.getItem(key);
    if (cached) return (JSON.parse(cached) as { t: string; v: number; type: 'H' | 'L' }[]).map((e) => ({ ...e, t: new Date(e.t) }));
  } catch {
    /* 无痕模式等无法使用 sessionStorage 时忽略 */
  }
  const res = await fetch(tideUrl(station, begin, days + 1));
  if (!res.ok) throw new Error(`NOAA ${res.status}`);
  const events = parseNoaa(await res.json());
  try {
    sessionStorage.setItem(key, JSON.stringify(events));
  } catch {
    /* 忽略 */
  }
  return events;
}
