// 浏览器端：按"今天"（按州时区）计算开放状态（含临时规定）、定位季节条上的今日刻度、隐藏已过期的临时规定。
import { inAnyPeriod, statusOn, type TempRuleLite } from '../lib/season';
import type { Activity, Period, StateRegulation } from '../lib/schema';

export interface SeasonData {
  zones: string[];
  tz: string;
  rules: TempRuleLite[];
  species: Record<string, { reg?: StateRegulation; noEat?: Period[]; acts?: Activity[] }>;
}
/** 单州页面是一个 SeasonData；全美页面按州分开打包 */
export type SeasonRaw = SeasonData | { states: Record<string, SeasonData> };

/** 取某州的季节数据；不给州 = 单州数据本身，或多州数据里的第一个州 */
export function pickSeason(raw: SeasonRaw | null | undefined, state?: string): SeasonData | undefined {
  if (!raw) return undefined;
  if ('states' in raw) return raw.states[state ?? Object.keys(raw.states)[0]];
  return raw;
}

const RANK = ['open', 'partial', 'noeat', 'tempclosed', 'closed', 'banned', 'unknown'];
/** 多个州的今日状态里最"能抓"的一个（全美卡片的"只看今天能抓的"用） */
export function bestState(states: string[]): string {
  let best = 'unknown';
  for (const s of states) {
    const r = RANK.indexOf(s);
    if (r !== -1 && r < RANK.indexOf(best)) best = s;
  }
  return best;
}

interface Ctx {
  zone?: string;
  /** 只按这些活动判断；省略 = 该物种的所有活动 */
  acts?: Activity[];
  waters?: string[];
  location?: string;
}

const LABEL: Record<string, string> = {
  open: '今日开放',
  partial: '部分开放',
  closed: '今日休渔',
  tempclosed: '临时关闭',
  banned: '全州关闭',
  noeat: '禁食期',
  unknown: '季节未知',
};

export function todayState(data: SeasonData, id: string, ctx: Ctx, iso: string): { state: string; temp: string | null; rules: string[] } {
  const sp = data.species[id];
  if (!sp?.reg) return { state: 'unknown', temp: null, rules: [] };
  if (sp.reg.status === 'closed') return { state: 'banned', temp: null, rules: [] };
  const r = statusOn(
    sp.reg,
    id,
    iso,
    {
      ...(ctx.zone ? { zone: ctx.zone } : { zones: data.zones }),
      activities: ctx.acts ?? sp.acts,
      waters: ctx.waters,
      location: ctx.location,
    },
    data.rules,
  );
  let state: string = r.status;
  if (state === 'closed' && r.temp === 'closed') state = 'tempclosed';
  else if ((state === 'open' || state === 'partial') && inAnyPeriod(iso.slice(5), sp.noEat)) state = 'noeat';
  return { state, temp: r.temp, rules: r.rules };
}

/** 某时区的今天 YYYY-MM-DD */
export function todayIn(tz: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function dayOfYear(iso: string): number {
  const [, m, d] = iso.split('-').map(Number);
  const day = m === 2 && d === 29 ? 28 : d; // 映射到非闰年
  return Math.round((Date.UTC(2025, m - 1, day) - Date.UTC(2025, 0, 1)) / 86400000);
}

const CATCHABLE = new Set(['open', 'partial', 'noeat']);
/** 全美卡片的汇总文字：只有一个州时写州名和状态，多个州时写"几州今日可捕" */
export function summaryText(names: string[], states: string[]): string {
  if (states.length === 1) return `${names[0]} · ${LABEL[states[0]] ?? states[0]}`;
  return `${states.filter((s) => CATCHABLE.has(s)).length}/${states.length} 州今日可捕`;
}

export function applyToday(now = new Date()) {
  const el = document.getElementById('season-data');
  const raw = el ? (JSON.parse(el.textContent || '{}') as SeasonRaw) : null;
  const first = pickSeason(raw);
  const isoCache = new Map<string, string>();
  const isoOf = (tz: string) => {
    if (!isoCache.has(tz)) isoCache.set(tz, todayIn(tz, now));
    return isoCache.get(tz)!;
  };
  const iso = isoOf(first?.tz ?? 'America/Los_Angeles');
  const list = (v?: string) => (v ? v.split(' ').filter(Boolean) : undefined);

  document.querySelectorAll<HTMLElement>('[data-status]').forEach((b) => {
    const data = pickSeason(raw, b.dataset.sd);
    if (!data) return;
    const titles = new Map(data.rules.map((r) => [r.id, r.title]));
    const { state, temp, rules } = todayState(
      data,
      b.dataset.status!,
      {
        zone: b.dataset.zone || undefined,
        acts: list(b.dataset.acts) as Activity[] | undefined,
        waters: list(b.dataset.waters),
        location: b.dataset.location || undefined,
      },
      isoOf(data.tz),
    );
    b.dataset.state = state;
    if (temp) b.dataset.temp = temp;
    else delete b.dataset.temp;
    const tip = [(b.dataset.label ?? '') + LABEL[state], ...rules.map((r) => `临时：${titles.get(r) ?? r}`)].join('\n');
    if (b.classList.contains('dot') || 'keep' in b.dataset) {
      b.title = tip;
      b.setAttribute('aria-label', tip);
      if (b.classList.contains('dot')) b.setAttribute('role', 'img');
    } else {
      b.textContent = LABEL[state] + (temp === 'restricted' && state !== 'tempclosed' ? ' · 有临时限制' : '');
      b.title = tip;
    }
    const card = b.closest<HTMLElement>('[data-card]');
    if (card && !('multi' in card.dataset)) card.dataset.today = state;
  });
  // 全美卡片：每个州一个小标签；"今天能抓"取最好的州，另记各州状态供按州筛选
  document.querySelectorAll<HTMLElement>('[data-card][data-multi]').forEach((card) => {
    const chips = [...card.querySelectorAll<HTMLElement>('[data-status][data-sd]')];
    const states = chips.map((c) => c.dataset.state ?? 'unknown');
    const best = bestState(states);
    card.dataset.today = best;
    card.dataset.todayBy = chips.map((c, i) => `${c.dataset.sd}:${states[i]}`).join(' ');
    const sum = card.querySelector<HTMLElement>('[data-sum]');
    if (sum) {
      sum.dataset.state = best;
      sum.textContent = summaryText(chips.map((c) => (c.dataset.label ?? '').replace(/：$/, '')), states);
      sum.title = chips.map((c) => c.title).join('\n');
    }
  });

  // 临时规定条目：过期隐藏，未开始标"即将生效"
  document.querySelectorAll<HTMLElement>('[data-rule-from]').forEach((r) => {
    const from = r.dataset.ruleFrom!;
    const to = r.dataset.ruleTo;
    if (to && to < iso) r.hidden = true;
    else if (from > iso) r.dataset.upcoming = 'true';
  });
  document.querySelectorAll<HTMLElement>('[data-rules-box]').forEach((box) => {
    box.hidden = !box.querySelector('[data-rule-from]:not([hidden])');
  });

  const pct = ((dayOfYear(iso) + 0.5) / 365) * 100;
  document.querySelectorAll<HTMLElement>('.strip-today').forEach((t) => {
    t.style.left = `${pct}%`;
    t.hidden = false;
  });
  const [, m, d] = iso.split('-').map(Number);
  document.querySelectorAll<HTMLElement>('[data-today-label]').forEach((t) => {
    t.textContent = `${m}月${d}日`;
  });
}

if (typeof document !== "undefined") applyToday();
