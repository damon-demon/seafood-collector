import { getCollection, getEntry, type CollectionEntry } from 'astro:content';
import type { Activity, Period, StateRegulation, TempRule } from './schema';
import { inAnyPeriod, seasonStatus, type StatusOpts } from './season';
import { inState, locationPathOf } from './views';

export type SpeciesEntry = CollectionEntry<'species'>;
export type LocationEntry = CollectionEntry<'locations'>;

/** 拼接站内链接（兼容 GitHub Pages 的 base 路径） */
export function href(path = ''): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  return `${base}/${path.replace(/^\//, '')}`;
}

const COAST_ORDER = ['pacific', 'atlantic', 'gulf'];
/** 所有州 id：按海岸分组，组内由北到南（州文件的 coast、order） */
export async function getStateIds(): Promise<string[]> {
  return (await getCollection('states'))
    .sort((a, b) => COAST_ORDER.indexOf(a.data.coast) - COAST_ORDER.indexOf(b.data.coast) || a.data.order - b.data.order)
    .map((s) => s.id);
}

export async function getState(id: string) {
  const s = await getEntry('states', id);
  if (!s) throw new Error(`找不到州数据：${id}`);
  return s.data;
}

/** 该州的临时法规变更（构建时已过期的不再输出） */
export async function getTempRules(state: string) {
  const entry = await getEntry('temporary', state);
  const today = new Date().toISOString().slice(0, 10);
  return (entry?.data.rules ?? []).filter((r) => !r.to || r.to >= today);
}

/**
 * 物种列表：禁捕的排最后，其余按可食程度、中文名排序。
 * 给了 state：只要该州的物种，禁捕按该州算；不给：全部物种，所有州都禁捕才算禁捕。
 */
export async function getAllSpecies(state?: string) {
  const all = (await getCollection('species')).filter((s) => !state || inState(s.data, state));
  const banned = (s: SpeciesEntry) => {
    const regs = state ? [s.data.regulations[state]] : Object.values(s.data.regulations);
    return regs.length > 0 && regs.every((r) => r?.status === 'closed') ? 1 : 0;
  };
  return all.sort(
    (a, b) =>
      banned(a) - banned(b) || b.data.edibility - a.data.edibility || a.data.name_zh.localeCompare(b.data.name_zh, 'zh'),
  );
}

/** 某州的地点（不给州 = 所有州），由北到南 */
export async function getLocations(state?: string) {
  const all = await getCollection('locations', (l) => !state || l.data.state === state);
  return all.sort((a, b) => b.data.coords.lat - a.data.coords.lat);
}

/** 地点页路径（不含 base）：<州>/locations/<slug>/ */
export const locationPath = (l: LocationEntry) => locationPathOf(l.id);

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

/** 浏览器端只需要判断"今天"用的字段：去掉来源、说明文字，页面数据小很多 */
export function slimReg(reg: StateRegulation | undefined) {
  if (!reg) return undefined;
  return {
    status: reg.status,
    ...(reg.seasons
      ? {
          seasons: reg.seasons.map((x) => ({
            open: x.open,
            ...(x.zones ? { zones: x.zones } : {}),
            ...(x.activities ? { activities: x.activities } : {}),
            ...(x.waters ? { waters: x.waters } : {}),
          })),
        }
      : {}),
  } as StateRegulation;
}

/** 浏览器端"今日状态"计算所需数据（只放用到的物种和相关临时规定） */
export function buildSeasonData(
  species: SpeciesEntry[],
  zones: string[],
  opts: { state: string; tz: string; rules: TempRule[] },
) {
  const { state } = opts;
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
        { reg: slimReg(s.data.regulations[state]), noEat: s.data.regulations[state]?.no_eat_periods, acts: s.data.activities },
      ]),
    ),
  };
}

/** Google Maps 链接 */
export const mapsUrl = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/** 某州页面的季节数据（只放属于该州的物种） */
export async function stateSeasonData(state: string, species: SpeciesEntry[], rules?: TempRule[]) {
  const info = await getState(state);
  return buildSeasonData(
    species.filter((s) => inState(s.data, state)),
    info.zones.map((z) => z.id),
    { state, tz: info.timezone, rules: rules ?? (await getTempRules(state)) },
  );
}

/** 全美页面的季节数据：每个州一份 */
export async function usSeasonData(species: SpeciesEntry[]) {
  const ids = await getStateIds();
  const entries = await Promise.all(ids.map(async (st) => [st, await stateSeasonData(st, species)] as const));
  return { states: Object.fromEntries(entries) };
}

/** 所有州的基本信息，按 id 排序 */
export async function getStates() {
  const ids = await getStateIds();
  return Promise.all(ids.map(async (id) => ({ id, ...(await getState(id)) })));
}

/** 州的单字简称（全美卡片上的小标签）：加 / 俄 / 华 */
export const stateShort = (name_zh: string) => name_zh.slice(0, 1);
