// 季节判断：纯函数，构建期和浏览器端共用。
import type { Activity, Period, StateRegulation } from './schema';

export type SeasonStatus = 'open' | 'closed' | 'partial' | 'unknown';

/** 把 Date 转成 "MM-DD"（使用本地时区） */
export function toMMDD(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}-${d}`;
}

/** 日期是否落在时段内；from > to 表示跨年（如 11-01 ~ 06-30） */
export function inPeriod(mmdd: string, p: Period): boolean {
  if (p.from <= p.to) return mmdd >= p.from && mmdd <= p.to;
  return mmdd >= p.from || mmdd <= p.to;
}

export function inAnyPeriod(mmdd: string, periods: Period[] | undefined): boolean {
  return (periods ?? []).some((p) => inPeriod(mmdd, p));
}

/**
 * 单一条件下（一个管理区、一种活动、地点所在水域）当天是否开放。
 * 规则：
 *  - 没有任何季节条目 = 全年开放
 *  - 该管理区没有条目 = 未知（数据缺口）
 *  - 该管理区有条目、但都只针对别的活动 = 本活动不受季节限制（开放）
 *  - 地点在特殊水域且有该水域专属条目时，只看专属条目；否则只看一般条目
 *  - 任一适用条目的时段包含当天 = 开放
 */
export function statusAt(
  reg: StateRegulation,
  mmdd: string,
  zone: string,
  activity?: Activity,
  waters: string[] = [],
): SeasonStatus {
  if (reg.status === 'closed') return 'closed';
  const seasons = reg.seasons ?? [];
  if (seasons.length === 0) return 'open';
  const inZone = seasons.filter((s) => !s.zones || s.zones.includes(zone));
  if (inZone.length === 0) return 'unknown';
  const forActivity = inZone.filter((s) => !s.activities || !activity || s.activities.includes(activity));
  if (forActivity.length === 0) return 'open';
  const specific = forActivity.filter((s) => s.waters?.some((w) => waters.includes(w)));
  const general = forActivity.filter((s) => !s.waters);
  const use = specific.length > 0 ? specific : general;
  if (use.length === 0) return 'open';
  return use.some((s) => inAnyPeriod(mmdd, s.open)) ? 'open' : 'closed';
}

export interface StatusOpts {
  /** 只看这个管理区 */
  zone?: string;
  /** 全州视图：所有管理区 */
  zones?: string[];
  /** 按这些活动汇总；省略 = 不区分活动 */
  activities?: Activity[];
  /** 地点所在特殊水域 */
  waters?: string[];
}

/**
 * 当天状态（汇总多个管理区 × 多种活动）：
 * 全部开放 = open，全部关闭 = closed，有开有关 = partial（部分区域或部分方式开放）
 */
export function seasonStatus(reg: StateRegulation | undefined, mmdd: string, opts: StatusOpts): SeasonStatus {
  if (!reg) return 'unknown';
  if (reg.status === 'closed') return 'closed';
  if (!reg.seasons || reg.seasons.length === 0) return 'open';
  const zones = opts.zone ? [opts.zone] : (opts.zones ?? []);
  const acts: (Activity | undefined)[] = opts.activities?.length ? opts.activities : [undefined];
  const results = zones
    .flatMap((z) => acts.map((a) => statusAt(reg, mmdd, z, a, opts.waters)))
    .filter((r) => r !== 'unknown');
  if (results.length === 0) return 'unknown';
  if (results.every((r) => r === 'open')) return 'open';
  if (results.every((r) => r === 'closed')) return 'closed';
  return 'partial';
}

// ---------- 临时法规变更（按具体日期） ----------
export interface TempRuleLite {
  id: string;
  title: string;
  species: string[];
  effect: 'closed' | 'restricted';
  from: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD，含
  zones?: string[];
  activities?: Activity[];
  waters?: string[];
  locations?: string[];
}

/** 当天对该物种生效的临时规定 */
export function activeRules(rules: TempRuleLite[] | undefined, speciesId: string, iso: string): TempRuleLite[] {
  return (rules ?? []).filter((r) => r.species.includes(speciesId) && r.from <= iso && (!r.to || iso <= r.to));
}

/** 规则是否覆盖这个（管理区、活动、水域、地点）；只列了地点的规则在没有地点的查询里不算覆盖 */
function ruleCovers(r: TempRuleLite, zone: string, activity: Activity | undefined, waters: string[], location?: string) {
  if (r.zones && !r.zones.includes(zone)) return false;
  if (r.activities && activity && !r.activities.includes(activity)) return false;
  if (r.waters && !r.waters.some((w) => waters.includes(w))) return false;
  if (r.locations) return !!location && r.locations.includes(location);
  return true;
}

export interface DayResult {
  status: SeasonStatus;
  /** closed = 有临时关闭生效；restricted = 有临时限制（或部分地点临时关闭）；null = 无 */
  temp: 'closed' | 'restricted' | null;
  /** 生效的临时规定 id */
  rules: string[];
}

/**
 * 某一天（YYYY-MM-DD）的状态，叠加临时规定。
 * 常规季节开放但被临时关闭覆盖的组合视为关闭。
 */
export function statusOn(
  reg: StateRegulation | undefined,
  speciesId: string,
  iso: string,
  opts: StatusOpts & { location?: string },
  rules: TempRuleLite[] = [],
): DayResult {
  const mmdd = iso.slice(5);
  const active = activeRules(rules, speciesId, iso);
  if (!reg) return { status: 'unknown', temp: null, rules: [] };
  if (reg.status === 'closed') return { status: 'closed', temp: null, rules: [] };
  const zones = opts.zone ? [opts.zone] : (opts.zones ?? []);
  const acts: (Activity | undefined)[] = opts.activities?.length ? opts.activities : [undefined];
  const waters = opts.waters ?? [];
  const used = new Set<string>();
  let tempClosed = false;
  let restricted = false;
  const results: SeasonStatus[] = [];
  for (const z of zones) {
    for (const a of acts) {
      let st = statusAt(reg, mmdd, z, a, waters);
      if (st === 'unknown') continue;
      for (const r of active) {
        if (ruleCovers(r, z, a, waters, opts.location)) {
          used.add(r.id);
          if (r.effect === 'closed') {
            if (st === 'open') {
              st = 'closed';
              tempClosed = true;
            }
          } else restricted = true;
        } else if (r.locations && !opts.location && (!r.zones || r.zones.includes(z))) {
          // 只影响部分地点的规则：在区域/全州视图里提示"有临时限制"
          used.add(r.id);
          restricted = true;
        }
      }
      results.push(st);
    }
  }
  let status: SeasonStatus;
  if (results.length === 0) status = 'unknown';
  else if (results.every((r) => r === 'open')) status = 'open';
  else if (results.every((r) => r === 'closed')) status = 'closed';
  else status = 'partial';
  const temp = tempClosed ? 'closed' : restricted ? 'restricted' : null;
  return { status, temp, rules: [...used] };
}
