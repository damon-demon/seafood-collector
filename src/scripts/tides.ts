// 浏览器端：读取 NOAA 潮汐预报并渲染。
// 用法：<div data-tides data-station data-lat data-lng data-tz data-mode="lows|week" data-days="30">
import { isDaylight, sunTimes } from '../lib/sun';
import { fetchTides, type TideEvent } from '../lib/tides';

const fmt = (tz: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('zh-CN', { timeZone: tz, ...opts });

function el(tag: string, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const ft = (v: number) => {
  const r = Math.round(v * 10) / 10;
  if (r === 0) return '0.0 ft';
  return `${r > 0 ? '+' : ''}${r.toFixed(1)} ft`;
};

function renderLows(box: HTMLElement, events: TideEvent[], lat: number, lng: number, tz: string, days: number) {
  const now = Date.now();
  const lows = events.filter((e) => e.type === 'L' && e.t.valueOf() >= now - 3600000);
  const neg = lows.filter((e) => e.v <= 0);
  const day = fmt(tz, { month: 'numeric', day: 'numeric', weekday: 'short' });
  const time = fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  if (neg.length === 0) {
    const min = lows.reduce<TideEvent | null>((m, e) => (!m || e.v < m.v ? e : m), null);
    box.append(el('p', 'muted', `未来 ${days} 天没有负潮。${min ? `最低：${day.format(min.t)} ${time.format(min.t)} ${ft(min.v)}` : ''}`));
    return;
  }
  const ul = el('ul', 'tide-lows');
  for (const e of neg) {
    const li = el('li');
    const daylight = isDaylight(e.t, lat, lng);
    li.dataset.daylight = String(daylight);
    li.append(el('span', 'tl-day', day.format(e.t)), el('span', 'tl-time mono', time.format(e.t)), el('span', 'tl-v mono', ft(e.v)));
    li.append(el('span', `tl-light ${daylight ? 'is-day' : 'is-night'}`, daylight ? '白天' : '夜间'));
    ul.append(li);
  }
  box.append(ul);
}

function renderWeek(box: HTMLElement, events: TideEvent[], lat: number, lng: number, tz: string) {
  const dayKey = fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
  const day = fmt(tz, { month: 'numeric', day: 'numeric', weekday: 'short' });
  const time = fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const today = dayKey.format(new Date());
  const groups = new Map<string, TideEvent[]>();
  for (const e of events) {
    const k = dayKey.format(e.t);
    if (k < today) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(e);
  }
  const table = el('table', 'tide-week');
  const thead = el('thead');
  const hr = el('tr');
  ['日期', '日出 / 日落', '高低潮'].forEach((h) => hr.append(el('th', undefined, h)));
  thead.append(hr);
  table.append(thead);
  const tbody = el('tbody');
  [...groups.values()].slice(0, 7).forEach((list) => {
    const tr = el('tr');
    const noon = new Date(list[0].t);
    const { sunrise, sunset } = sunTimes(noon, lat, lng);
    tr.append(el('td', 'tw-day', day.format(list[0].t)));
    tr.append(el('td', 'mono small', `${time.format(sunrise)} / ${time.format(sunset)}`));
    const td = el('td');
    const chips = el('div', 'tw-events');
    for (const e of list) {
      const c = el('span', `tw-ev tw-${e.type === 'H' ? 'high' : 'low'}`);
      if (e.type === 'L' && e.v <= 0) c.classList.add('is-neg');
      if (e.type === 'L' && !isDaylight(e.t, lat, lng)) c.classList.add('is-night');
      c.textContent = `${time.format(e.t)} ${e.type === 'H' ? '高' : '低'} ${ft(e.v)}`;
      chips.append(c);
    }
    td.append(chips);
    tr.append(td);
    tbody.append(tr);
  });
  table.append(tbody);
  const wrap = el('div', 'table-wrap');
  wrap.append(table);
  box.append(wrap);
}

async function render(box: HTMLElement) {
  const { station, lat, lng, tz = 'America/Los_Angeles', mode = 'lows', days = '30' } = box.dataset;
  if (!station || !lat || !lng) return;
  const body = box.querySelector<HTMLElement>('.tides-body') ?? box;
  try {
    const events = await fetchTides(station, Number(days));
    body.textContent = '';
    if (mode === 'week') renderWeek(body, events, Number(lat), Number(lng), tz);
    else renderLows(body, events, Number(lat), Number(lng), tz, Number(days));
  } catch {
    body.textContent = '';
    const p = el('p', 'muted', '潮汐数据暂时无法读取。');
    const a = el('a', undefined, '去 NOAA 查看预报 →') as HTMLAnchorElement;
    a.href = `https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=${station}`;
    a.target = '_blank';
    a.rel = 'noopener';
    p.append(' ', a);
    body.append(p);
  }
}

document.querySelectorAll<HTMLElement>('[data-tides]').forEach((b) => void render(b));
