import { getCollection, getEntry, type CollectionEntry } from 'astro:content';
import type { Activity, Period, StateRegulation, TempRule } from './schema';
import { inAnyPeriod, seasonStatus, type StatusOpts } from './season';

/** v1 只有加州；以后多州时改为页面参数 */
export const CURRENT_STATE = 'ca';

export type SpeciesEntry = CollectionEntry<'species'>;
export type LocationEntry = CollectionEntry<'locations'>;

/** 拼接站内链接（兼容 GitHub Pages 的 base 路径） */
export function href(path = ''): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}/${path.replace(/^\//, '')}`;
}

export async function getState(id = CURRENT_STATE) {
  const s = await getEntry('states', id);
  if (!s) throw new Error(`找不到州数据：${id}`);
  return s.data;
}

/** 该州的临时法规变更（构建时已过期的不再输出） */
export async function getTempRules(state = CURRENT_STATE) {
  const entry = await getEntry('temporary', state);
  const today = new Date().toISOString().slice(0, 10);
  return (entry?.data.rules ?? []).filter((r) => !r.to || r.to >= today);
}

export async function getAllSpecies() {
  const all = await getCollection('species');
  // 禁捕的排最后，其余按可食程度、中文名排序
  const banned = (s: SpeciesEntry) => (s.data.regulations[CURRENT_STATE]?.status === 'closed' ? 1 : 0);
  return all.sort(
    (a, b) =>
      banned(a) - banned(b) || b.data.edibility - a.data.edibility || a.data.name_zh.localeCompare(b.data.name_zh, 'zh'),
  );
}

export async function getLocations(state = CURRENT_STATE) {
  const all = await getCollection('locations', (l) => l.data.state === state);
  return all.sort((a, b) => b.data.coords.lat - a.data.coords.lat);
}

/** 地点 URL 段：locations/<州>/<id>/ */
export const locationPath = (l: LocationEntry) => `locations/${l.id}/`;

/** 物种 id -> 物种；地点引用了不存在的物种时构建直接失败 */
export function speciesMap(all: SpeciesEntry[]) {
  const m = new Map(all.map((s) => [s.id, s]));
  return (id: string) => {
    const s = m.get(id);
    if (!s) throw new Error(`地点引用了不存在的物种：${id}`);
    return s;
  };
}

/** 能抓到该物种的地点（不含"保护区禁采、只作提醒"的条目） */
export function locationsWithSpecies(locations: LocationEntry[], speciesId: string, activity?: Activity) {
  return locations.filter((l) =>
    l.data.species.some((s) => s.id === speciesId && !s.no_take && (!activity || s.activities.includes(activity))),
  );
}

// ---------- 季节条 ----------
export type DayStatus = 'open' | 'partial' | 'closed' | 'noeat' | 'unknown';
export interface Segment {
  start: number; // 0-based day of year
  end: number; // inclusive
  status: DayStatus;
}

const DAYS: string[] = (() => {
  const out: string[] = [];
  const d = new Date(2025, 0, 1); // 非闰年
  while (d.getFullYear() === 2025) {
    out.push(`${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
})();

/** 计算全年 365 天的状态并压缩成区段，用于画季节条 */
export function seasonSegments(
  reg: StateRegulation | undefined,
  noEat: Period[] | undefined,
  opts: StatusOpts,
): Segment[] {
  const segs: Segment[] = [];
  DAYS.forEach((mmdd, i) => {
    let st: DayStatus = seasonStatus(reg, mmdd, opts);
    if ((st === 'open' || st === 'partial') && inAnyPeriod(mmdd, noEat)) st = 'noeat';
    const last = segs[segs.length - 1];
    if (last && last.status === st) last.end = i;
    else segs.push({ start: i, end: i, status: st });
  });
  return segs;
}

export const MONTH_START_DAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/** 浏览器端"今日状态"计算所需数据（只放用到的物种和相关临时规定） */
export function buildSeasonData(
  species: SpeciesEntry[],
  zones: string[],
  opts: { state?: string; tz: string; rules: TempRule[] },
) {
  const state = opts.state ?? CURRENT_STATE;
  const ids = new Set(species.map((s) => s.id));
  return {
    zones,
    tz: opts.tz,
    rules: opts.rules
      .filter((r) => r.species.some((id) => ids.has(id)))
      .map(({ id, title, species, effect, from, to, zones, activities, waters, locations }) => ({
        id, title, species, effect, from, to, zones, activities, waters, locations,
      })),
    species: Object.fromEntries(
      species.map((s) => [
        s.id,
        { reg: s.data.regulations[state], noEat: s.data.safety.no_eat_periods, acts: s.data.activities },
      ]),
    ),
  };
}

/** Google Maps 链接 */
export const mapsUrl = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
