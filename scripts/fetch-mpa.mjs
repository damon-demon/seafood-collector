#!/usr/bin/env node
// 从各州官方 GIS 要素服务下载海洋保护区边界，服务端简化后存为 public/data/mpa-<州>.geojson，供地图页使用。
// 保护区边界很少变，每年跑一次即可（州里新设或调整保护区后也跑一次）。
// 用法：node scripts/fetch-mpa.mjs [ca|or|wa ...]   不带参数时下载全部州
//
// 输出：FeatureCollection，顶层有 source、fetched；每个要素的 properties：
//   name、type（官方类型名）、level（'no-take' 全面禁采 | 'limited' 部分限制 | 'other' 其他）、
//   type_zh（可选，类型的中文短说明）、url（可选，该区或该类保护区的官方页面）；加州另有 ccr（法规条文出处）。
// 要素按 level（other → limited → no-take）再按面积从大到小排列：地图上后画的在上层，
// 重叠处显示、点击到的是更严格、更小的那个区。
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const UA = 'seafood-collector-static-site/1.0';
const OUT_DIR = join(import.meta.dirname, '..', 'public', 'data');
// 服务端简化：WGS84 经纬度、保留 5 位小数（约 1 m）、顶点最大偏移 0.0001°（约 10 m）
const SIMPLIFY = { outSR: '4326', geometryPrecision: '5', maxAllowableOffset: '0.0001' };
const run = promisify(execFile);

/** 与 src/lib/mapdata.ts 的 mpaClass 完全一致（加州类型），改一处要同步另一处 */
function caLevel(type) {
  if (type === 'SMR' || type === 'FMR' || type === 'Special Closure' || /no-take/i.test(type)) return 'no-take';
  if (type.startsWith('SMCA') || type === 'FMCA') return 'limited';
  return 'other';
}

// ── 俄勒冈：ODFW 海洋管理区（Recreational Marine Map 用的合并图层）──
// 类型标签（Label 字段会被截断，按前缀匹配）→ [官方类型名, level, 中文说明]
const OR_TYPES = [
  ['MR', 'Marine Reserve', 'no-take', '海洋保护区（全面禁采）'],
  ['MPA', 'Marine Protected Area', 'limited', '限捕保护区（只许部分捕捞，见规定）'],
  ['SPA', 'Seabird Protection Area', 'limited', '海鸟保护区（禁捕鲱鱼、沙丁鱼等饵料鱼）'],
  ['MG', 'Marine Garden', 'limited', '海洋花园（潮间带禁采贝类和其他无脊椎动物）'],
  ['MRA', 'Marine Research Area', 'limited', '海洋研究区（潮间带限采无脊椎动物，见规定）'],
  ['MCA', 'Marine Conservation Area', 'limited', '海洋保育区（限采无脊椎动物，见规定）'],
  ['Shellfish Preserve', 'Shellfish Preserve', 'limited', '贝类保护区（禁挖蛤）'],
  ['Yelloweye Rockfish', 'Yelloweye Rockfish Conservation Area', 'limited', '黄眼石斑保育区（禁钓底栖鱼和大比目鱼）'],
  ['Pyramid Rock', 'Seasonal Closure', 'limited', '季节性禁采区（5/1–8/31 禁采鱼类和无脊椎动物）'],
  ['Three Arch Rocks', 'Seasonal Boat Closure', 'limited', '野生动物保护区（5/1–9/15 船只禁入岩石 500 英尺内）'],
];
const OR_NAME_FIX = {
  'Three Arch Rock': 'Three Arch Rocks',
  'Otter Rock Marine Reserve Area': 'Otter Rock Marine Reserve',
  'Stonewall Bank Yelloweye Rockfish': 'Stonewall Bank Yelloweye Rockfish Conservation Area',
};
const ODFW_TSP = 'https://www.dfw.state.or.us/MRP/TSP/';
const OMR = 'https://oregonmarinereserves.com/reserves/';
// 名称 → 官方页面（ODFW 海洋管理区索引页上的链接；先匹配先用，顺序有意义）
const OR_URLS = [
  [/^Otter Rock Marine Garden/, `${ODFW_TSP}Otter_Rock_MG.html`],
  [/^Cape Perpetua (Marine Garden|Seabird)/, `${ODFW_TSP}Cape_Perpetua.html`],
  [/^Cape Falcon/, `${OMR}cape-falcon/`],
  [/^Cascade Head/, `${OMR}cascade-head/`],
  [/^Otter Rock/, `${OMR}otter-rock/`],
  [/^Cape Perpetua/, `${OMR}cape-perpetua/`],
  [/^Redfish Rock/, `${OMR}redfish-rocks/`],
  [/^Chapman Point/, `${ODFW_TSP}Chapman_Point.html`],
  [/^Haystack Rock/, `${ODFW_TSP}Haystack_Rock.html`],
  [/^Cape Kiwanda/, `${ODFW_TSP}Cape_Kiwanda_Marine_Garden.html`],
  [/^Yaquina Head/, `${ODFW_TSP}Yaquina_Head_Marine_Garden.html`],
  [/^Yachats/, `${ODFW_TSP}Yachats_Marine_Garden.html`],
  [/^Coquille Point/, `${ODFW_TSP}Coquille_Point_Marine_Garden.html`],
  [/^Harris Beach/, `${ODFW_TSP}Harris_Beach_Marine_Garden.html`],
  [/^Ecola Point/, `${ODFW_TSP}Ecola_Point.html`],
  [/^Cape Lookout/, `${ODFW_TSP}Cape_Lookout.html`],
  [/^Fogarty Creek/, `${ODFW_TSP}Fogarty_Creek_Marine_Conservation_Area.html`],
  [/^Whale Cove/, `${ODFW_TSP}Whale_Cove_Marine_Conservation_Area.html`],
  [/^Blacklock Point/, `${ODFW_TSP}Blacklock_Point.html`],
  [/^Boiler Bay/, `${ODFW_TSP}Boiler_Bay_Marine_Research_Area.html`],
  [/^Pirate Cove/, `${ODFW_TSP}Pirate_Cove.html`],
  [/^Neptune/, `${ODFW_TSP}Neptune_State_Marine_Research_Area.html`],
  [/^Gregory Point/, `${ODFW_TSP}Gregory_Point_Research_Area.html`],
  [/^Cape Arago/, `${ODFW_TSP}Cape_Arago_Research_Area.html`],
  [/^Cape Blanco/, `${ODFW_TSP}Cape_Blanco.html`],
  [/^Brookings/, `${ODFW_TSP}Brookings_Research_Area.html`],
  [/^Netarts Bay/, `${ODFW_TSP}Netarts_Bay_Shellfish_Preserve.html`],
  [/^Yaquina Bay/, `${ODFW_TSP}Yaquina_Shellfish_Preserve.html`],
  [/^Stonewall Bank/, `${ODFW_TSP}Stonewall_Yelloweye_Rockfish_Conservation_Area.html`],
  [/^Pyramid Rock/, `${ODFW_TSP}Pyramid_Rock.html`],
  [/^Three Arch Rocks/, 'https://www.fws.gov/refuge/three-arch-rocks'],
];

// ── 华盛顿：WDFW Marine Protected Areas ──
// TypeOfMPA → [level, 中文说明]。WDFW：Conservation Area 禁采一切海洋资源；Marine Preserve 禁采部分；
// 海胆海参排除区只禁采海胆、海参；章鱼保护区禁止休闲捕章鱼。
const WA_TYPES = {
  'Conservation Area': ['no-take', '保育区（全面禁采）'],
  'Marine Preserve': ['limited', '海洋保留区（部分禁采，见规定）'],
  'Octopus Preserve': ['limited', '章鱼保护区（禁捕章鱼）'],
  'Urchin and Cucumber': ['limited', '海胆海参禁采区（禁采海胆、海参）'],
  'Health Closure': ['limited', '卫生关闭区（禁采海胆、海参）'],
};
const WDFW_MPA = 'https://wdfw.wa.gov/fishing/management/mpa';
// 「MPA Information」点图层里各类休闲捕捞的状态（Closed / Limited / Open）；六类全是 Closed 的区按全面禁采处理
const WA_REC = ['RecreationalSalmon', 'RecreationalTrout', 'RecreationalBottomfish', 'RecreationalForageFish', 'RecreationalShellfish', 'RecreationalUnclassified'];

const STATES = {
  ca: {
    source: 'CDFW California Marine Protected Areas [ds582]',
    layer: 'https://services2.arcgis.com/Uq9r85Potqm3MfRV/arcgis/rest/services/biosds582_fpu/FeatureServer/0',
    outFields: 'NAME,Type,CCR',
    min: 100,
    props: (p) => ({ name: p.NAME, type: p.Type, level: caLevel(p.Type), ccr: p.CCR }),
  },
  or: {
    source: 'ODFW Oregon Marine Management Areas (Recreational Marine Map)',
    layer: 'https://services.arcgis.com/uUvqNMGPm7axC2dD/arcgis/rest/services/MarineMapMerge/FeatureServer/0',
    outFields: 'Name,Label,Regulations',
    min: 40,
    props: (p) => {
      const raw = String(p.Name ?? '').replace(/\s+/g, ' ').trim();
      const name = OR_NAME_FIX[raw] ?? raw;
      const label = String(p.Label ?? '').trim();
      const t = OR_TYPES.find(([code]) => label === code || (label.length >= 8 && code.startsWith(label)));
      if (!t) console.warn(`  ! 未知类型「${label}」（${name}），按 other 处理`);
      let [, type, level, type_zh] = t ?? [, label, 'other', undefined];
      if (type === 'Marine Conservation Area') {
        // 部分保育区目前没有额外限制，按全州规定（Blacklock Point、Cape Foulweather Complex）
        if (/no special restrictions/i.test(p.Regulations ?? '')) [level, type_zh] = ['other', '海洋保育区（暂无额外限制，按全州规定）'];
        // Whale Cove：极高潮线以下禁采鱼类、贝类和其他无脊椎动物
        else if (/^Whale Cove/.test(name)) [level, type_zh] = ['no-take', '海洋保育区（全面禁采）'];
      }
      const url = OR_URLS.find(([re]) => re.test(name))?.[1] ?? ODFW_TSP;
      return { name, type, level, type_zh, url };
    },
  },
  wa: {
    source: 'WDFW Marine Protected Areas',
    layer: 'https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/MarineProtectedAreas/MapServer/3',
    outFields: 'MPA_ID,MPA_Name,TypeOfMPA,DetailedInfoURL',
    min: 35,
    async prepare() {
      const info = await query('https://geodataservices.wdfw.wa.gov/arcgis/rest/services/FP_FishMaps/MarineProtectedAreas/MapServer/0', {
        outFields: ['MPA_ID', ...WA_REC].join(','),
        returnGeometry: 'false',
        f: 'json',
      });
      const closed = new Set(info.features.filter((f) => WA_REC.every((k) => f.attributes[k] === 'Closed')).map((f) => f.attributes.MPA_ID));
      return { closed };
    },
    props: (p, { closed }) => {
      const type = String(p.TypeOfMPA ?? '').trim();
      const t = WA_TYPES[type];
      if (!t) console.warn(`  ! 未知类型「${type}」（${p.MPA_Name}），按 other 处理`);
      let [level, type_zh] = t ?? ['other', undefined];
      if (closed.has(p.MPA_ID) && level !== 'no-take') [level, type_zh] = ['no-take', type_zh?.replace(/（.*）$/, '（全面禁采）')];
      return { name: String(p.MPA_Name ?? '').trim(), type, level, type_zh, url: p.DetailedInfoURL || WDFW_MPA };
    },
  },
};

async function getJson(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if (e instanceof SyntaxError) throw e;
    // 部分政府网站证书链不完整，Node 验证失败；改用 curl（系统证书库，同样校验证书）再试
    const { stdout } = await run('curl', ['-sSL', '--fail', '--max-time', '60', '-A', UA, url], { maxBuffer: 50 * 1024 * 1024 });
    return JSON.parse(stdout);
  }
}

async function query(layer, params) {
  const data = await getJson(`${layer}/query?${new URLSearchParams({ where: '1=1', ...params })}`);
  if (data.error) throw new Error(`${layer} 返回错误：${JSON.stringify(data.error)}`);
  if (data.exceededTransferLimit || data.properties?.exceededTransferLimit) throw new Error(`${layer} 超过单次返回上限，需要分页`);
  if (!Array.isArray(data.features)) throw new Error(`${layer} 返回格式异常`);
  return data;
}

const RANK = { other: 0, limited: 1, 'no-take': 2 };
/** 经纬度平面上的近似面积，只用来排序 */
function area(g) {
  const ring = (r) => Math.abs(r.reduce((s, [x1, y1], i) => (i ? s + (r[i - 1][0] * y1 - x1 * r[i - 1][1]) : 0), 0)) / 2;
  const poly = (p) => ring(p[0]) - p.slice(1).reduce((s, r) => s + ring(r), 0);
  return g.type === 'Polygon' ? poly(g.coordinates) : g.type === 'MultiPolygon' ? g.coordinates.reduce((s, p) => s + poly(p), 0) : 0;
}

async function fetchState(id) {
  const cfg = STATES[id];
  const ctx = cfg.prepare ? await cfg.prepare() : {};
  const gj = await query(cfg.layer, { outFields: cfg.outFields, ...SIMPLIFY, f: 'geojson' });
  const withGeom = gj.features.filter((f) => f.geometry);
  if (withGeom.length < gj.features.length) console.warn(`  ! ${gj.features.length - withGeom.length} 个要素没有边界，已跳过`);
  if (withGeom.length < cfg.min) throw new Error(`${id} 保护区数量异常：${withGeom.length}（预期至少 ${cfg.min}）`);

  // 同一块区域同时属于两类（如华盛顿 Hood Canal 既是章鱼保护区又是海胆海参禁采区）时合并成一个要素
  const byGeom = new Map();
  for (const f of withGeom) {
    const p = Object.fromEntries(Object.entries(cfg.props(f.properties, ctx)).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    if (!p.name || !p.type || !(p.level in RANK)) throw new Error(`${id} 要素属性不完整：${JSON.stringify(p)}`);
    const key = JSON.stringify(f.geometry);
    const prev = byGeom.get(key);
    if (!prev) {
      byGeom.set(key, { type: 'Feature', properties: p, geometry: f.geometry });
      continue;
    }
    const q = prev.properties;
    if (q.type.split(' + ').includes(p.type)) continue;
    const [hi, lo] = RANK[p.level] > RANK[q.level] ? [p, q] : [q, p];
    prev.properties = {
      ...hi,
      type: `${hi.type} + ${lo.type}`,
      ...(hi.type_zh || lo.type_zh ? { type_zh: [hi.type_zh, lo.type_zh].filter(Boolean).join('；') } : {}),
    };
  }
  const features = [...byGeom.values()]
    .map((f) => ({ f, rank: RANK[f.properties.level], size: area(f.geometry) }))
    .sort((a, b) => a.rank - b.rank || b.size - a.size)
    .map(({ f }) => f);
  const out = { type: 'FeatureCollection', source: cfg.source, fetched: new Date().toISOString().slice(0, 10), features };
  const text = JSON.stringify(out);
  const file = join(OUT_DIR, `mpa-${id}.geojson`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);

  const counts = {};
  for (const { properties: p } of features) counts[`${p.type} → ${p.level}`] = (counts[`${p.type} → ${p.level}`] ?? 0) + 1;
  console.log(`✓ ${id}: ${features.length} 个保护区，${(text.length / 1024).toFixed(0)} KB → ${file}`);
  for (const [k, n] of Object.entries(counts)) console.log(`    ${k}：${n}`);
}

const args = process.argv.slice(2);
const ids = args.length ? args : Object.keys(STATES);
const bad = ids.filter((s) => !STATES[s]);
if (bad.length) {
  console.error(`未知的州：${bad.join(', ')}（可选：${Object.keys(STATES).join(', ')}）`);
  process.exit(2);
}
let failed = 0;
for (const id of ids) {
  try {
    await fetchState(id);
  } catch (e) {
    failed++;
    console.error(`✗ ${id}: ${e.message}`);
  }
}
if (failed) process.exit(1);
