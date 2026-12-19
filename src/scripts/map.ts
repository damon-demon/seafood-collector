// 地图页：Leaflet + OSM 底图；地点圆点、保护区边界、按活动/物种筛选，状态同步到网址参数。
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MPA_TYPE_LABEL } from '../lib/labels';
import { mpaLevel, spotMatches, type MapSpot, type MarkerGroup } from '../lib/mapdata';
import type { Activity } from '../lib/schema';
import { pickSeason, todayIn, todayState, type SeasonRaw } from './status';

interface Payload {
  spots: MapSpot[];
  names: Record<string, { zh: string; url: string }>;
  acts: Record<Activity, string>;
  /** 各州保护区边界文件；空 = 不显示保护区 */
  mpa: { url: string; source: string; page: string; state: string }[];
  /** 保护区边界默认显示（全美地图默认不显示，勾选后才下载） */
  mpaDefault: boolean;
}
const payload = JSON.parse(document.getElementById('map-data')!.textContent!) as Payload;
const season = JSON.parse(document.getElementById('season-data')?.textContent || 'null') as SeasonRaw | null;
const isoByTz = new Map<string, string>();
const isoOf = (tz: string) => {
  if (!isoByTz.has(tz)) isoByTz.set(tz, todayIn(tz));
  return isoByTz.get(tz)!;
};

const COLOR: Record<MarkerGroup, string> = {
  intertidal: '#3d7a4f',
  sand: '#d9a63a',
  pier: '#4a6572',
  harbor: '#0f2e3d',
  dive: '#2b7a9b',
};
const MPA_STYLE = {
  'no-take': { color: '#c92a2a', fillColor: '#e03131', fillOpacity: 0.4 },
  limited: { color: '#e67700', fillColor: '#fcc419', fillOpacity: 0.4 },
  other: { color: '#5c6b72', fillColor: '#adb5bd', fillOpacity: 0.3 },
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function link(text: string, url: string, external = false) {
  const a = el('a', undefined, text);
  a.href = url;
  if (external) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  return a;
}

const form = document.getElementById('map-filters') as HTMLFormElement;
const panel = document.querySelector<HTMLElement>('.map-panel')!;
const toggle = document.querySelector<HTMLButtonElement>('.map-toggle')!;
const count = document.getElementById('map-count')!;
const mpaStatus = document.getElementById('mpa-status')!;

const map = L.map('map', { zoomControl: true, scrollWheelZoom: true }).setView([37.2, -120.5], 6);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 18,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 贡献者' +
    (payload.mpa.length ? ` · 保护区：${[...new Set(payload.mpa.map((m) => m.source))].join('、')}` : ''),
}).addTo(map);
map.createPane('mpa').style.zIndex = '350';

function readFilters() {
  const fd = new FormData(form);
  return {
    acts: fd.getAll('act').map(String) as Activity[],
    sp: String(fd.get('sp') ?? ''),
    mpa: payload.mpa.length > 0 && fd.get('mpa') !== null,
  };
}

function popup(s: MapSpot, sp: string): HTMLElement {
  const root = el('div', 'mp');
  root.append(link(s.name, s.url), el('p', 'mp-en', s.en));
  root.append(el('p', 'mp-meta', `${s.kindLabel} · ${s.activities.map((a) => payload.acts[a]).join('、')}`));
  root.append(el('span', `mpa mpa--${s.mpa.status}`, s.mpa.label));
  if (sp) {
    const x = s.species.find((y) => y.id === sp);
    if (x) {
      const p = el('p', 'mp-focus');
      p.append(el('b', undefined, payload.names[sp]?.zh ?? sp), `（${x.acts.map((a) => payload.acts[a]).join('、')}）`);
      if (x.note) p.append('：', x.note);
      root.append(p);
    }
  }
  const ul = el('ul', 'mp-species');
  for (const x of s.species.slice(0, 8)) {
    const n = payload.names[x.id];
    if (!n) continue;
    const li = el('li');
    const dot = el('span', 'dot');
    if (x.noTake) {
      dot.dataset.state = 'mpaclosed';
      dot.title = '此地在保护区内，禁采';
    } else {
      const data = pickSeason(season, s.state);
      if (data) {
        const st = todayState(data, x.id, { zone: s.zone, acts: x.acts, waters: x.waters ?? s.waters, location: s.id }, isoOf(data.tz));
        dot.dataset.state = st.state;
      }
    }
    li.append(dot, link(n.zh, n.url));
    ul.append(li);
  }
  if (s.species.length > 8) ul.append(el('li', 'muted', `等 ${s.species.length} 种`));
  root.append(ul);
  const links = el('p', 'mp-links');
  links.append(link('详情 →', s.url), ' · ', link('Google 导航', s.maps, true));
  root.append(links);
  return root;
}

const markers = new Map<string, L.CircleMarker>();
const layer = L.layerGroup().addTo(map);
for (const s of payload.spots) {
  const m = L.circleMarker([s.lat, s.lng], { radius: 7, color: '#fff', weight: 1.5, fillColor: COLOR[s.group], fillOpacity: 0.95 });
  m.bindTooltip(s.name, { direction: 'top', offset: [0, -6] });
  m.bindPopup(() => popup(s, readFilters().sp), { maxWidth: 300 });
  markers.set(s.id, m);
}

// 各州保护区边界放进同一个图层组，一起开关
let mpaLayer: L.LayerGroup | null = null;
let mpaLoading = false;
async function loadMpa() {
  if (!payload.mpa.length || mpaLoading || mpaLayer) return;
  mpaLoading = true;
  mpaStatus.hidden = false;
  mpaStatus.textContent = '正在加载保护区边界…';
  const group = L.layerGroup();
  const failed: string[] = [];
  await Promise.all(
    payload.mpa.map(async (cfg) => {
      try {
        const res = await fetch(cfg.url);
        if (!res.ok) throw new Error(String(res.status));
        const gj = await res.json();
        L.geoJSON(gj, {
          pane: 'mpa',
          style: (f) => ({ weight: 1, ...MPA_STYLE[mpaLevel(f?.properties ?? {})] }),
          onEachFeature: (f, lyr) => {
            const p = f.properties as { name: string; type: string; type_zh?: string; url?: string; ccr?: string };
            const root = el('div', 'mp');
            root.append(el('b', undefined, p.name), el('p', 'mp-meta', MPA_TYPE_LABEL[p.type] ?? p.type_zh ?? p.type));
            if (p.ccr) root.append(el('p', 'small muted', `法规：14 CCR ${p.ccr.replace(/^Section\s*/, '§')}`));
            root.append(link(`${cfg.source} 保护区说明 →`, p.url ?? cfg.page, true));
            lyr.bindPopup(root);
          },
        }).addTo(group);
      } catch {
        failed.push(cfg.state);
      }
    }),
  );
  mpaLayer = group;
  if (readFilters().mpa) mpaLayer.addTo(map);
  mpaStatus.hidden = !failed.length;
  mpaStatus.textContent = failed.length ? `${failed.join('、')}的保护区边界暂时无法显示。` : '';
}

function apply(fit: boolean) {
  const f = readFilters();
  layer.clearLayers();
  const shown: MapSpot[] = [];
  for (const s of payload.spots) {
    if (!spotMatches(s, f)) continue;
    const m = markers.get(s.id)!;
    m.setRadius(f.sp ? 9 : 7);
    layer.addLayer(m);
    shown.push(s);
  }
  count.textContent = `显示 ${shown.length} / ${payload.spots.length} 个地点`;
  if (f.mpa && !mpaLayer) void loadMpa();
  if (mpaLayer) {
    if (f.mpa && !map.hasLayer(mpaLayer)) mpaLayer.addTo(map);
    if (!f.mpa && map.hasLayer(mpaLayer)) map.removeLayer(mpaLayer);
  }
  if (fit && shown.length) map.fitBounds(L.latLngBounds(shown.map((s) => [s.lat, s.lng] as [number, number])), { padding: [30, 30], maxZoom: 11 });

  const params = new URLSearchParams();
  if (f.acts.length) params.set('act', f.acts.join(','));
  if (f.sp) params.set('sp', f.sp);
  if (payload.mpa.length && f.mpa !== payload.mpaDefault) params.set('mpa', f.mpa ? '1' : '0');
  const qs = params.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

function restore() {
  const p = new URLSearchParams(location.search);
  const acts = (p.get('act') ?? '').split(',').filter(Boolean);
  form.querySelectorAll<HTMLInputElement>('input[name="act"]').forEach((i) => (i.checked = acts.includes(i.value)));
  const sp = p.get('sp');
  const sel = form.querySelector<HTMLSelectElement>('select[name="sp"]')!;
  if (sp && [...sel.options].some((o) => o.value === sp)) sel.value = sp;
  const mpaBox = form.querySelector<HTMLInputElement>('input[name="mpa"]');
  if (mpaBox) mpaBox.checked = p.has('mpa') ? p.get('mpa') === '1' : payload.mpaDefault;
  return p.get('loc');
}

const loc = restore();
apply(!loc);
const focus = loc ? payload.spots.find((s) => s.id === loc) : undefined;
if (focus) {
  map.setView([focus.lat, focus.lng], 13);
  markers.get(focus.id)!.openPopup();
}
form.addEventListener('change', () => apply(true));
form.addEventListener('submit', (e) => e.preventDefault());
toggle.addEventListener('click', () => {
  const open = panel.dataset.open !== 'true';
  panel.dataset.open = String(open);
  toggle.setAttribute('aria-expanded', String(open));
  setTimeout(() => map.invalidateSize(), 50);
});
