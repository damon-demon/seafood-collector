// 地图页数据：构建时把地点整理成精简 JSON；筛选逻辑浏览器端复用。
// 只依赖类型和标签，不依赖 astro:content，便于测试。
import { KIND_LABEL, MPA_LABEL } from './labels';
import type { Activity, Location, Species } from './schema';

export type MarkerGroup = 'intertidal' | 'sand' | 'pier' | 'harbor' | 'dive';
export const MARKER_GROUPS: MarkerGroup[] = ['intertidal', 'sand', 'pier', 'harbor', 'dive'];
export const KIND_GROUP: Record<Location['kind'], MarkerGroup> = {
  'rocky-intertidal': 'intertidal',
  beach: 'sand',
  mudflat: 'sand',
  'bay-shore': 'sand',
  pier: 'pier',
  jetty: 'pier',
  harbor: 'harbor',
  'kelp-forest': 'dive',
  'dive-site': 'dive',
};

export interface MapSpecies {
  id: string;
  acts: Activity[];
  note?: string;
  waters?: string[];
  /** 只出现在船家航次里 */
  trip?: boolean;
  /** 此地禁采（保护区），只作提醒 */
  noTake?: boolean;
}
export interface MapSpot {
  id: string;
  /** 所在州 id，浏览器端按它取该州的季节数据 */
  state: string;
  name: string;
  en: string;
  kind: string;
  kindLabel: string;
  group: MarkerGroup;
  lat: number;
  lng: number;
  zone: string;
  waters: string[];
  activities: Activity[];
  mpa: { status: string; label: string };
  url: string;
  maps: string;
  species: MapSpecies[];
}

export function buildMapSpots(
  locs: { id: string; data: Location }[],
  species: Map<string, { data: Species }>,
  opts: { url: (id: string) => string; maps: (lat: number, lng: number) => string },
): MapSpot[] {
  // 禁捕按地点所在州算
  const rank = (id: string, state: string) => {
    const s = species.get(id)?.data;
    if (!s) return 0;
    return s.regulations[state]?.status === 'closed' ? -1 : s.edibility;
  };
  return locs.map(({ id, data: d }) => {
    const list: MapSpecies[] = d.species.map((s) => ({ id: s.id, acts: s.activities, note: s.note, waters: s.waters, ...(s.no_take ? { noTake: true } : {}) }));
    const ops = d.operators ?? [];
    const targets = [...new Set(ops.flatMap((o) => o.trips.flatMap((t) => t.targets)))];
    for (const t of targets) {
      if (list.some((s) => s.id === t)) continue;
      const names = ops.filter((o) => o.trips.some((x) => x.targets.includes(t))).map((o) => o.name);
      list.push({ id: t, acts: ['boat'], trip: true, note: `船家：${names.join('、')}` });
    }
    // 可食程度降序；全州禁捕 -1、此地禁采 -2 排最后（sort 是稳定的，同分保持原顺序）
    const score = (x: MapSpecies) => (x.noTake ? -2 : rank(x.id, d.state));
    list.sort((a, b) => score(b) - score(a));
    return {
      id,
      state: d.state,
      name: d.name_zh,
      en: d.name_en,
      kind: d.kind,
      kindLabel: KIND_LABEL[d.kind],
      group: KIND_GROUP[d.kind],
      lat: d.coords.lat,
      lng: d.coords.lng,
      zone: d.zone,
      waters: d.waters ?? [],
      activities: d.activities,
      mpa: { status: d.mpa.status, label: MPA_LABEL[d.mpa.status] },
      url: opts.url(id),
      maps: opts.maps(d.coords.lat, d.coords.lng),
      species: list,
    };
  });
}

/** 活动（任一）+ 物种筛选；选了物种时，物种要能用所选活动之一抓到（保护区禁采的条目不算） */
export function spotMatches(s: MapSpot, f: { acts: Activity[]; sp: string }): boolean {
  if (f.acts.length && !s.activities.some((a) => f.acts.includes(a))) return false;
  if (f.sp) return s.species.some((x) => x.id === f.sp && !x.noTake && (!f.acts.length || x.acts.some((a) => f.acts.includes(a))));
  return true;
}

export type MpaClass = 'no-take' | 'limited' | 'other';
export function mpaClass(type: string): MpaClass {
  if (type === 'SMR' || type === 'FMR' || type === 'Special Closure' || /no-take/i.test(type)) return 'no-take';
  if (type.startsWith('SMCA') || type === 'FMCA') return 'limited';
  return 'other';
}

/** 保护区分级：数据里给了 level（各州数据整理时已分好）就用，否则按加州的类型代码推断 */
export function mpaLevel(p: { type?: string; level?: string }): MpaClass {
  if (p.level === 'no-take' || p.level === 'limited' || p.level === 'other') return p.level;
  return mpaClass(String(p.type ?? ''));
}
