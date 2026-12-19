// 浏览器端：按"今天"（按州时区）计算开放状态（含临时规定）、定位季节条上的今日刻度、隐藏已过期的临时规定。
import { inAnyPeriod, statusOn, type TempRuleLite } from '../lib/season';
import type { Activity, Period, StateRegulation } from '../lib/schema';

interface SeasonData {
  zones: string[];
  tz: string;
  rules: TempRuleLite[];
  species: Record<string, { reg?: StateRegulation; noEat?: Period[]; acts?: Activity[] }>;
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

export function applyToday(now = new Date()) {
  const el = document.getElementById('season-data');
  const data = el ? (JSON.parse(el.textContent || '{}') as SeasonData) : null;
  const tz = data?.tz ?? 'America/Los_Angeles';
  const iso = todayIn(tz, now);
  const titles = new Map((data?.rules ?? []).map((r) => [r.id, r.title]));
  const list = (v?: string) => (v ? v.split(' ').filter(Boolean) : undefined);

  if (data) {
    document.querySelectorAll<HTMLElement>('[data-status]').forEach((b) => {
      const { state, temp, rules } = todayState(
        data,
        b.dataset.status!,
        {
          zone: b.dataset.zone || undefined,
          acts: list(b.dataset.acts) as Activity[] | undefined,
          waters: list(b.dataset.waters),
          location: b.dataset.location || undefined,
        },
        iso,
      );
      b.dataset.state = state;
      if (temp) b.dataset.temp = temp;
      else delete b.dataset.temp;
      const tip = [LABEL[state], ...rules.map((r) => `临时：${titles.get(r) ?? r}`)].join('\n');
      if (b.classList.contains('dot')) {
        b.title = tip;
        b.setAttribute('role', 'img');
        b.setAttribute('aria-label', tip);
      } else {
        b.textContent = LABEL[state] + (temp === 'restricted' && state !== 'tempclosed' ? ' · 有临时限制' : '');
        b.title = tip;
      }
      b.closest<HTMLElement>('[data-card]')?.setAttribute('data-today', state);
    });
  }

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

applyToday();
