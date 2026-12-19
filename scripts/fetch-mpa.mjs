#!/usr/bin/env node
// 从官方 GIS 要素服务下载海洋保护区边界，服务端简化后存为 public/data/mpa-<州>.geojson，供地图页使用。
// 来源优先用州官方服务；州里没有的，用 NOAA 全国海洋保护区名录（按 Site_ID 挑选）或其他联邦官方服务
// （国家海洋保护区分区、NMFS/渔业管理委员会的禁渔区等）。只收会限制休闲捕捞的区（禁捕、只许部分方式、季节性禁区），
// 完全不限制捕捞的多用途保护区不收。me、ct、ny、sc、ms 找不到可靠的限捕区域数据，没有配置。
// 保护区边界很少变，每年跑一次即可（州里新设或调整保护区后也跑一次）。
// 用法：node scripts/fetch-mpa.mjs [ca|or|wa|fl ...]   不带参数时下载全部州
//
// 州配置：单图层写 layer + outFields + props；多图层写 layers: [{ layer, where?, outFields, props, expect?, simplify?, localSimplify? }]。
// props 返回 null 表示该要素不收；min 是全州要素数下限（防止数据源出问题时生成残缺文件）。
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

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// ── NOAA 全国海洋保护区名录（MPA Inventory 2024，NOAA National MPA Center）──
// 名录把公园、野生动物保护区里只按全州规定钓鱼的也标成 "Recreational Fishing Restricted"，按字段自动收会一片颜色却没意义；
// 所以按 Site_ID 逐个挑出确实限制休闲捕捞的区，level 和中文说明按官方规定手写。
// 名录边界含陆地（岛屿型野生动物保护区尤其多），只挑以水域为主的区。该服务忽略服务端简化参数，在本地简化。
const MPAI = 'https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/NOAA_MPA_Inventory_2023/FeatureServer/0';
/** picks：Site_ID → [level, type_zh, url?, name?]；url 不给时用名录里的 URL 字段 */
function mpai(picks) {
  const ids = Object.keys(picks);
  return {
    layer: MPAI,
    where: `Site_ID IN (${ids.map((s) => `'${s}'`).join(',')})`,
    outFields: 'Site_ID,Site_Name,Design,URL',
    localSimplify: true,
    expect: ids.length,
    props: (p) => {
      const [level, type_zh, url, name] = picks[p.Site_ID];
      return { name: name ?? clean(p.Site_Name), type: clean(p.Design), level, type_zh, url: url ?? clean(p.URL) };
    },
  };
}

// ── 夏威夷：DAR 海洋管理区（Hawaii Statewide GIS Program 的 CoastalMarine 服务，DAR/HCRI 2025 年 6 月版）──
// 只收会限制休闲捕捞（钩钓、叉鱼、投网、手采）的区。不收：淡水公共钓鱼区（PFA）；
// 只禁刺网/围网的区（毛伊岛、欧胡岛全岛的 Lay Net Fishing Prohibited Area，Honolulu Harbor，Kīholo Bay）；
// 西夏威夷各鱼类补充区（FRA）、禁网区（NRA）和 Kona Coast FMA——它们比区域规定多出的只是禁采观赏鱼、禁喂鱼、禁刺网，
// 区域通用规定（禁水肺叉鱼等）由 West Hawaiʻi Regional FMA 一个大区表示；Hāʻena 的 Vessel Transit Boundary 只是船只过境线。
const HI_MMA = 'https://geodata.hawaii.gov/arcgis/rest/services/CoastalMarine/MapServer/39';
const HI_DAR = 'https://dlnr.hawaii.gov/dar/fishing/fishing-regulations/regulated-areas/';
const HI_SKIP = ['Haena CBSFA: Vessel Transit Boundary', 'Honolulu Harbor', 'Kiholo Bay FMA'];
const HI_LINE = '法定限捕水域（只许单竿钩钓、小型蟹网和虾网）';
const HI_HARBOR_NET = '港口渔业管理区（除抄网外禁用网，禁钩扎；akule 每人每天不超过 75 条）';
// site_name → [level, 中文说明]（先匹配先用，顺序有意义）
const HI_RULES = [
  // 海洋生物保育区（MLCD）
  [/^Hanauma Bay MLCD/, 'no-take', '海洋生物保育区（全面禁捕，也不许携带渔具）'],
  [/^Waikiki MLCD/, 'no-take', '海洋生物保育区（全面禁捕）'],
  [/^Honolua-Mokuleia Bay MLCD/, 'no-take', '海洋生物保育区（全面禁捕）'],
  [/^Manele-Hulopoe MLCD/, 'limited', '海洋生物保育区（只许在岸上竿钓鱼类和 ʻaʻama 蟹）'],
  [/^(Kealakekua Bay|Lapakahi|Molokini Shoal) MLCD: Zone A/, 'no-take', '海洋生物保育区 A 区（全面禁捕）'],
  [/^Kealakekua Bay MLCD: Zone B/, 'limited', '海洋生物保育区 B 区（只许钩钓、投网捕鱼；akule、ʻōpelu 和甲壳类可用笼以外的合法方式）'],
  [/^Lapakahi MLCD: Zone B/, 'limited', '海洋生物保育区 B 区（只许钩钓、投网捕鱼和甲壳类，ʻōpelu 网捕 ʻōpelu）'],
  [/^Molokini Shoal MLCD: Zone B/, 'limited', '海洋生物保育区 B 区（只许拖钓鱼类）'],
  [/^Old Kona Airport MLCD/, 'limited', '海洋生物保育区（只许岸上竿钓（不带绕线轮）或投网捕鱼、夜间手线钓 akule、网捕 ʻōpelu；6/1–10/1 可用手工具采海胆）'],
  [/^Pupukea MLCD: Shark/, 'no-take', '海洋生物保育区（禁止捕鱼和采贝；只许手采少量 limu kohu、limu lipeʻepeʻe 两种海藻）'],
  [/^Pupukea MLCD: Waimea Bay/, 'limited', '海洋生物保育区（只许岸上钩钓鱼类；8–9 月可网捕 ʻōpelu、11–12 月可网捕 akule；可手采少量两种海藻）'],
  [/^Waialea Bay MLCD/, 'limited', '海洋生物保育区（只许钩钓鱼类，禁放网）'],
  // 渔业管理区（FMA）
  [/^Waikiki-Diamond Head Shoreline FMA/, 'limited', '渔业管理区（隔年轮休：奇数年全年禁捕，偶数年只许钩钓、投网、叉鱼、手采）'],
  [/^Hilo Harbor/, 'limited', '渔业管理区（只许投网、小型虾网和饵鱼网；限竿数，鲻鱼、moi、ulua 和蟹有数量限制；Wailoa 河禁投网和叉鱼）'],
  [/^Hanamaulu Bay/, 'limited', '渔业管理区（禁止游泳；只许投网和蟹网；码头 50 码内禁投网、叉鱼；akule、鲻鱼限量）'],
  [/^(Port Allen|Nawiliwili Harbor) FMA/, 'limited', HI_HARBOR_NET],
  [/^Waimea Bay & Waimea Recreational Pier FMA/, 'limited', '渔业管理区（码头 50 码内禁叉鱼、笼和蟹网以外的网；码头上最多 2 竿、禁投网）'],
  [/^Kahului Harbor FMA/, 'limited', '港口渔业管理区（限用网种类，禁钩扎，最多 2 竿；每人每天渔获不超过 50）'],
  [/^Kailua Bay FMA: Zone/, 'limited', '港口渔业管理区（只许钩钓（最多 2 线）、小型蟹网和虾网；禁钩扎；B 区可用规定网目的网）'],
  [/^Manele Harbor FMA/, 'limited', '港口渔业管理区（只许蟹网、虾网和抄网，禁用其他网）'],
  [/^Puako Bay and Puako Reef FMA/, 'limited', '渔业管理区（除投网外禁用和携带任何网，禁喂鱼）'],
  [/^Kawaihae Harbor FMA/, 'limited', '港口渔业管理区（只许钩钓（最多 2 线）和小抄网，禁钩扎）'],
  [/^Kaunakakai Harbor FMA/, 'limited', '港口渔业管理区（只许竿钓，部分分区可投网，其他网需许可）'],
  [/^Keauhou Bay FMA/, 'limited', '港口渔业管理区（只许钩钓（最多 2 线）和虾抄网；投网只限指定区；禁钩扎、禁喂鱼）'],
  [/^Kahekili Herbivore FMA/, 'limited', '草食鱼保护区（禁捕鹦嘴鱼、刺尾鱼、nenue 和海胆）'],
  [/^Maunalua Bay FMA/, 'limited', '渔业管理区（禁捕 ʻalakuma 蟹、ula 龙虾和几种法螺；夜间禁潜水叉鱼）'],
  [/^South Kona Opelu/, 'limited', 'ʻōpelu 特别规定区（用鱼饵或动物饵捕 ʻōpelu 只许钩钓）'],
  [/^West Hawaii Regional FMA/, 'limited', '区域渔业管理区（禁止水肺潜水叉鱼，禁捕部分鲨、鳐和法螺；采观赏鱼需许可，鱼类补充区内禁采）'],
  [/^Kauplehu Marine Reserve/, 'limited', '海洋保护区（20 英寻以外只许钩钓指定的深水底栖鱼和远洋鱼、用 Kona 蟹网捕 Kona 蟹）'],
  // 法定限捕水域（港池、运河）
  [/^(Ala Wai Canal|Kapalama Canal|Heeia Kea Wharf|Kapaa & Waikaea Canals|Pokai Bay|Waialua Bay)/, 'limited', HI_LINE],
  [/Coconut Island/, 'no-take', '海洋实验室保护区（全面禁捕）'],
  [/^Ewa Limu Management Area/, 'limited', '海藻管理区（采海藻须持许可证）'],
  // 社区自给渔区（CBSFA）
  [/^Haena CBSFA: Makua Puuhonua/, 'no-take', '社区自给渔区·Makua 禁入区（未经许可禁止进入）'],
  [/^Haena CBSFA: Opihi/, 'limited', '社区自给渔区·ʻopihi 管理区（全区唯一可采 ʻopihi、pipipi 等螺贝的地方，限量）'],
  [/^Haena CBSFA/, 'limited', '社区自给渔区（禁鱼枪和夜间叉鱼，禁采活螺贝，禁放网；限渔具和数量，见规定）'],
  [/^Kipahulu CBSFA: Kukui Bay/, 'no-take', '社区自给渔区·Kukui 湾禁捕区（全面禁捕）'],
  [/^Kipahulu CBSFA: Opihi/, 'limited', '社区自给渔区·ʻopihi 休养区（禁采 ʻopihi）'],
  [/^Kipahulu CBSFA/, 'limited', '社区自给渔区（鱼类每人每天不超过 10 条等额外数量、尺寸、季节限制，夜间禁潜水捕捞）'],
  [/^Milolii CBSFA: Opelu/, 'limited', '社区自给渔区·ʻōpelu 传统管理区（2–8 月 ʻōpelu 只许钩钓）'],
  [/^Milolii CBSFA: Pakuikui/, 'limited', '社区自给渔区·休养区（禁捕 pākuʻikuʻi 刺尾鱼）'],
  [/^Milolii CBSFA: Puakaia/, 'limited', '社区自给渔区（只许手持鱼叉，禁叉 uhu 等五种鱼，夜间禁放网）'],
  [/^Milolii CBSFA: Puuhonua/, 'limited', '社区自给渔区·禁护区（只许岸上投网、抄网、钩钓，船上钩钓、手持鱼叉和 akule 网；禁采 ʻopihi）'],
  [/^Milolii CBSFA/, 'limited', '社区自给渔区（禁采观赏鱼，多种鱼、蟹另有数量、尺寸、季节限制）'],
  // DLNR 其他部门管理的区
  [/^Ahihi-Kinau NAR/, 'no-take', '自然保护区海域（全面禁捕，禁机动船；部分区域封闭）'],
  [/^Paiko Lagoon WS/, 'no-take', '野生动物保护区（全面禁捕）'],
  [/^Kahoolawe Island Reserve: Zone A/, 'no-take', '岛屿保护区 A 区（30 英寻以内，未经委员会许可禁入、禁捕）'],
  [/^Kahoolawe Island Reserve: Zone B/, 'limited', '岛屿保护区 B 区（未经许可禁入；只在 KIRC 公布的每月两个周末、登记后可拖钓）'],
];

// ── 阿拉斯加 ──
// NMFS Alaska Region：西部种群 Steller 海狮繁殖地 3 海里禁航区（50 CFR 224.103(d)，所有船只禁止靠近，休闲船同样适用）
const AK_SSL = 'https://alaskafisheries.noaa.gov/arcgis/rest/services/Ports_SSL/MapServer';
/** GeoJSON（Multi）Polygon 的外包框 [minX, minY, maxX, maxY] */
function akBox(g) {
  const pts = (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []).flat(2);
  return pts.reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);
}

// ── 新英格兰联邦水域：NOAA GARFO 的缅因湾产卵季底栖鱼禁渔区（50 CFR 648.81(b)）──
// 休闲船、出租钓船在期内只许用中上层钩钓（pelagic hook and line），不得留任何底栖鱼（鳕鱼、黑线鳕、青鳕、比目鱼等）；
// 同一图层里的 Spring Massachusetts Bay 区对用竿钓/手线的休闲船豁免，不收。
const NE_GOM_SPAWN = 'https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/GOM_Spawning_Groundfish_Closures_20180409/FeatureServer/0';
const NE_GOM_PAGE = 'https://www.fisheries.noaa.gov/new-england-mid-atlantic/commercial-fishing/northeast-multispecies-closed-area-regulations-gulf';
/** 名称 → [中文说明]；不在表里的不收 */
const NE_GOM_AREAS = {
  'GOM Cod Spawning Protection Area': '季节性底栖鱼禁渔区（4/1–6/30 只许中上层钩钓，禁留鳕鱼等底栖鱼）',
  'Winter Massachusetts Bay Spawning Protection Area': '季节性底栖鱼禁渔区（11/1–1/31 只许中上层钩钓，禁留鳕鱼等底栖鱼）',
};
const neGomLayer = (name) => ({
  layer: NE_GOM_SPAWN,
  where: `AREANAME = '${name}'`,
  outFields: 'AREANAME',
  expect: 1,
  props: (p) => {
    const type_zh = NE_GOM_AREAS[clean(p.AREANAME)];
    return type_zh ? { name: clean(p.AREANAME), type: 'Spawning Protection Area', level: 'limited', type_zh, url: NE_GOM_PAGE } : null;
  },
});

// ── 罗德岛：RIDEM 贝类管理区（Shellfish Management Areas，RIGIS「Marine Fisheries」服务）──
// 规定见 250-RICR-90-00-4：管理区内休闲采贝限量减为每人每天 1 peck（区外 ½ bushel），各区另有季节/方式限制；
// 季节和关闭区对硬壳蛤、软壳蛤、牡蛎、扇贝、贻贝等都适用。只禁采贝类、不禁钓鱼，所以都归 limited。
// 同一服务的「Shellfish Spawner Sanctuary」图层就是下面几个全年关闭的分区（边界几乎重合），不重复收。
const RI_SMA = 'https://services1.arcgis.com/HAt3zp2GOzn12Lxk/arcgis/rest/services/Marine_Fisheries/FeatureServer/10';
const RI_REG = 'https://rules.sos.ri.gov/regulations/part/250-90-00-4';
// 名称（去掉条文编号后）→ 中文说明；先匹配先用，顺序有意义
const RI_LIMIT = '休闲限量减为每人每天 1 peck，约 9 升，非居民减半';
const RI_RULES = [
  [/^(Potowomut Sub-Area 2|Potter Pond Sub-Area 1|Ninigret Pond Sub-Area 1|Quonochontaug Pond Sub-Area [12]|Winnapaug Pond Sub-Area 1)$/, '贝类产卵保护区（全年禁采贝类）'],
  [/^Ninigret Pond-Foster Cove Sub-Area 1$/, '贝类管理区分区（2028-04-15 前禁采贝类）'],
  [/^(Jenny Creek|Green Hill Pond|Narrow River|Little Narragansett Bay|Warren River|Town Pond)\b/, '贝类管理区（全年禁采贝类）'],
  [/^Greenwich Bay Sub-Area [12]$/, `贝类管理区分区（岸边挖贝每天开放；其他方式只在 12–4 月的指定日 8–12 点开放；${RI_LIMIT}）`],
  [/^(Bissel Cove|Bristol Harbor)/, `贝类管理区（岸边挖贝每天开放；其他方式只在 12 月第 2 个周三至 4/30 开放；${RI_LIMIT}）`],
  [/^Mill Gut/, `贝类管理区（只在 12 月第 2 个周三至 4/30 开放；${RI_LIMIT}）`],
  [/^Providence\/Seekonk/, '贝类管理区（休闲只许岸边挖硬壳蛤；禁采软壳蛤、牡蛎）'],
  [/^Quonochontaug Pond Shellfish/, `贝类管理区（${RI_LIMIT}；2029 年底前禁采牡蛎；内有全年禁采的产卵保护区）`],
  [/^(Potowomut|Potter Pond|Ninigret Pond|Winnapaug Pond) Shellfish/, `贝类管理区（${RI_LIMIT}；内有全年禁采的分区）`],
  [/^Greenwich Bay Shellfish/, `贝类管理区（${RI_LIMIT}；内有季节性开放的分区）`],
  [/Sub-Area/, `贝类管理区分区（${RI_LIMIT}）`],
  [/./, `贝类管理区（${RI_LIMIT}）`],
];

// ── 新泽西：联邦水域人工鱼礁特别管理区（SMZ，50 CFR 648.148(b)(2)）──
// 13 个位于联邦水域（EEZ）的 NJDEP 鱼礁区全年只许手线、竿钓、鱼枪（含徒手），禁用笼具、渔网等。
// 州水域的 4 个鱼礁（Sandy Hook、Axel Carlson、Manasquan Inlet、Delaware Bay）及其 Full Access Zone 的渔具规定无法从官方页面核实，不收。
const NJ_REEFS = 'https://mapsdep.nj.gov/arcgis/rest/services/Features/Environmental_admin/MapServer/9';
const NJ_SMZ_PAGE = 'https://www.ecfr.gov/current/title-50/part-648/section-648.148';
const NJ_SMZ = ['Sea Girt', 'Garden State North', 'Garden State South', 'Little Egg', 'Atlantic City', 'Great Egg', 'Ocean City', 'Shark River', 'Barnegat Light', 'Wildwood', 'Deepwater', 'Cape May', 'Townsends Inlet'];

// ── 特拉华：DNREC 人工鱼礁区里的联邦特别管理区（SMZ）──
// 50 CFR 648.148(b)(1)：Delaware artificial reef permit areas #9、10、11、13（联邦水域）全年只许手线、竿钓和鱼枪（含徒手），
// 禁用蟹笼、鱼笼、网具等。州水域里的其他礁区没有渔具限制，不收。
const DE_SMZ_SITES = [9, 10, 11, 13];
const DE_SMZ_URL = 'https://www.ecfr.gov/current/title-50/chapter-VI/part-648/subpart-I/section-648.148';

// ── 马里兰：DNR 牡蛎保护区（COMAR 08.02.04.15，iMAP 官方图层）──
// DNR：保护区内禁采野生牡蛎；2010 年 9 月以前设立的保护区连蛤也禁采（2010 年新设的只许在原有采蛤区采蛤）。钓鱼、抓蟹按全州规定。
const MD_OYSTER_URL = 'https://dnr.maryland.gov/fisheries/Pages/oysters/sanctuaries.aspx';
const MD_UPPER = new Set(['ORA', 'II', 'III']);
const mdName = (s) =>
  clean(s)
    .toLowerCase()
    .replace(/\b[a-z']+/g, (w) => (MD_UPPER.has(w.toUpperCase()) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)));

// ── 弗吉尼亚：VMRC（Virginia Marine Resources Commission）官方图层 ──
const VMRC = 'https://services8.arcgis.com/Ao3AyntnGHbbMN6D/arcgis/rest/services';
const VA_LAW = 'https://law.lis.virginia.gov/admincode/title4/agency20';
const VA_MONTH = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };
const vaDate = (s) => s.replace(/(\w+) (\d+)/, (_, m, d) => `${VA_MONTH[m]}/${d}`);
const vaText = (s) => clean(String(s ?? '').replace(/<[^>]+>/g, ' '));

// ── 北卡：NC DEQ / Division of Marine Fisheries（MFC 规则边界图层）──
const NC_DEQ = 'https://services2.arcgis.com/kCu40SDxsCGcuUWO/arcgis/rest/services';
const NC_OYSTER_URL = 'https://www.deq.nc.gov/about/divisions/marine-fisheries/habitat-information/habitat-enhancement/oyster-sanctuaries';
const NC_RULES_URL = 'https://www.deq.nc.gov/about/divisions/marine-fisheries/rules-proclamations-and-size-and-bag-limits/marine-fisheries-commission-rules';
// 15A NCAC 03L .0205：Barden Inlet 及以北 5 处 3/1–8/31，其余 3/1–10/31
const NC_CRAB_NORTH = /^(Oregon|Hatteras|Ocracoke|Ophelia|Barden)/;

// ── 佐治亚：NOAA Gray's Reef 国家海洋保护区（15 CFR 922 Subpart I）──
const GA_GRAYS = 'https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/GRNMS_research_area/FeatureServer/0';
const GA_BIRDS_URL = 'https://georgiawildlife.com/give-beach-nesting-birds-space-how-and-why';

// ── 佛罗里达 ──
// NOAA FKNMS 分区（Florida Keys National Marine Sanctuary 2026-04 版分区边界，带 Fishing_Allowed 字段）：
// 收禁止捕鱼的各类区（SPA、生态保护区、保育区、修复区、科研专用区，以及禁入/关闭的野生动物管理区）和 Key Largo、Looe Key 两个管理区；
// 只限船速或禁机动船的野生动物管理区、大船避航区、大船禁锚区、野生动物保护区管理区（只禁水上摩托、水橇等）不限制钓鱼，不收。
const FL_FKNMS = 'https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/FKNMS_Zone_Boundaries_With_Attributes_04282026/FeatureServer/1';
const FL_FK = 'https://floridakeys.noaa.gov/zones';
// ZoneType_1 → [中文说明, 官方页]
const FL_FK_TYPES = {
  'Sanctuary Preservation Area': ['珊瑚礁保护区（全面禁捕，禁止触碰珊瑚）', `${FL_FK}/spas/`],
  'Ecological Reserve': ['生态保护区（全面禁捕）', `${FL_FK}/ers/`],
  'Conservation Area': ['保育区（全面禁捕）', `${FL_FK}/ers/`],
  'Special Use Area': ['科研专用区（全面禁捕）', `${FL_FK}/ers/`],
  'Restoration Area-Nursery': ['珊瑚苗圃修复区（全面禁捕）', `${FL_FK}/special/`],
  'Restoration Area-Habitat': ['栖息地修复区（全面禁捕）', `${FL_FK}/special/`],
  'Wildlife Management Area': ['野生动物管理区（禁止进入）', `${FL_FK}/wmas/`],
  'Management Area': ['管理区（禁用鱼枪；禁采观赏鱼，禁采珊瑚和龙虾以外的无脊椎动物；禁用底拖网、鱼笼等渔具）', `${FL_FK}/emas/`],
};
const FL_MONTH = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };
const flDate = (s) => s.replace(/(\w+) (\d+)/, (_, m, d) => `${FL_MONTH[m]}/${d}`);

// FWC 州立海牛保护区（68C-22）里的「No Entry」区：期内禁止船只和人员进入水域（多是电厂温水排水渠，冬季钓鱼热点）。
// 图层没有区名，按条文号起名，没列的用县名。
const FL_MANATEE = 'https://gis.myfwc.com/hosting/rest/services/Open_Data/State_Manatee_Protection_Zones_in_Florida/MapServer/9';
const FL_MANATEE_PLACE = {
  '68C-22.006(2)(a)1. & (2)(d)5.': 'Indian River, Delespine Power Plant discharge canal',
  '68C-22.006(2)(a)2. & (2)(d)5.': 'Indian River near FPL Frontenac Power Plant',
  '68C-22.029': 'Indian River near FPL Frontenac Power Plant',
  '68C-22.010(2)(a)2.': 'FPL Port Everglades cooling canals',
  '68C-22.025(1)(e)1.': 'Biscayne Bay',
  '68C-22.025(1)(e)2.': 'Black Creek Canal',
  '68C-22.025(1)(f)1. & (1)(a)16.': 'Biscayne Canal',
  '68C-22.025(1)(f)2. & (1)(c)3.': 'Little River',
  '68C-22.025(1)(f)3. & (1)(c)5.': 'Coral Gables Canal',
  '68C-22.008(2)(a)': 'Harbor Branch waterway',
  '68C-22.013(2)(a)': 'TECO Big Bend Station discharge canal',
  '68C-22.005(2)(a) & (2)(b)': 'Orange River power plant discharge canal',
  '68C-22.005(2)(a) & (2)(e)': 'Caloosahatchee River power plant intake canal',
  '68C-22.023(2)(a)1.': 'Enchanting Shores basin, Henderson Creek',
  '68C-22.023(2)(a)2.': 'Faka Union Canal warm-water refuge',
};
const flTitle = (s) => clean(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const flSeason = (s) => clean(s).replace(/^([A-Z]{3})[A-Z]* (\d+) - ([A-Z]{3})[A-Z]* (\d+)$/, (_, m1, d1, m2, d2) => {
  const n = (m) => ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'].indexOf(m) + 1;
  return `${n(m1)}/${d1}–${n(m2)}/${d2}`;
});

// 墨西哥湾渔业管理委员会（Gulf Council）法规图层：50 CFR 622.34 的礁鱼禁渔区，边界与 eCFR 角点一致。
const FL_GULF = 'https://portal.gulfcouncil.org/arcgis/rest/services/Gulf_Regulations/MapServer';
const FL_GULF_URL = 'https://www.ecfr.gov/current/title-50/chapter-VI/part-622/subpart-B/section-622.34';
const FL_GULF_AREAS = [
  [19, 'Madison-Swanson', 'no-take', '联邦礁鱼禁渔区（全年禁止捕鱼；只有金枪鱼、旗鱼、大洋性鲨鱼等高度洄游鱼类除外）'],
  [22, 'Steamboat Lumps', 'no-take', '联邦礁鱼禁渔区（全年禁止捕鱼；只有金枪鱼、旗鱼、大洋性鲨鱼等高度洄游鱼类除外）'],
  [25, 'The Edges', 'limited', '联邦礁鱼季节禁渔区（1–4 月禁止捕鱼和持有任何鱼类；高度洄游鱼类除外）'],
];

// ── 墨西哥湾：Flower Garden Banks 国家海洋保护区（NOAA ONMS）──
// 2021 年扩区后共 17 处海底浅滩（19 块多边形），全区只许竿钓（conventional hook and line），
// 禁用鱼枪、渔网等其他渔具，禁采珊瑚和一切无脊椎动物（龙虾、海螺等），禁止下锚。
// 图层是 FGBNMS 在 NOAA ArcGIS Online 发布的分块边界（名字带 Proposed Action，但与 NOAA MPA Inventory 2024 的
// 现行边界 NMS5 逐块一致，已核对 19 块面积和中心点），比名录的整块多边形多了各浅滩的名字。
// 保护区在联邦海域，跨德州、路易斯安那州外海：按离德州 Galveston 和路州 Cameron 哪个更近分到两州（约西经 93°21′）。
const GULF_FGB = 'https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/Flower_Garden_Banks_National_Marine_Sanctuary_Revised_Preferred_Alternative/FeatureServer/0';
const GULF_FGB_TX = ['Stetson', 'WFGB', 'EFGB', 'Horseshoe', 'MacNeil', 'Rankin+28'];
const GULF_FGB_NAME = { WFGB: 'West Flower Garden', EFGB: 'East Flower Garden', 'Rankin+28': 'Rankin and 28 Fathom' };
const GULF_FGB_URL = 'https://flowergarden.noaa.gov/management/regulations.html';
/** where：选哪些浅滩（Name 字段） */
function gulfFgb(where) {
  return {
    layer: GULF_FGB,
    where,
    outFields: 'Name',
    props: (p) => {
      const bank = clean(p.Name).replace(/-\d+$/, '');
      return {
        name: `Flower Garden Banks NMS – ${GULF_FGB_NAME[bank] ?? bank} Bank${bank === 'Rankin+28' ? 's' : ''}`,
        type: 'National Marine Sanctuary',
        level: 'limited',
        type_zh: '国家海洋保护区（只许竿钓；禁用鱼枪、渔网等其他渔具，禁采珊瑚和龙虾、海螺等无脊椎动物，禁止下锚）',
        url: GULF_FGB_URL,
      };
    },
  };
}

// ── 德州：TPWD 牡蛎禁采区（31 TAC §58.21(c)(2)，长期关闭，休闲采牡蛎也不许）──
// 图层是 TPWD 发布的牡蛎采捕区合并图层（DSHS 水质分级 + TPWD 管理关闭区）；水质分级（Prohibited/Restricted 等）不收，
// 只收 CLASS = 'TPWD Management Closure'（Christmas、Carancahua、Powderhorn、Hynes、St. Charles、South Bay，
// 以及 Carlos/Mesquite/Ayres 三湾）。Galveston Bay 几处修复礁的临时关闭（2024–2026 到期）不收。
const TX_OYSTER = 'https://services1.arcgis.com/1mtXwieMId59thmg/arcgis/rest/services/Oyster_Harvest_Areas_view_layer_for_COM_Site_Viewer/FeatureServer/0';
const TX_OYSTER_URL = 'https://tpwd.texas.gov/regulations/outdoor-annual/fishing/shellfish-regulations/oyster-regulations';

// ── 路易斯安那：LDWF 州立野生动物保护区（规定见 LAC 76:III.309–339）──
// 名称 → [level, 中文说明]；St. Tammany（庞恰特雷恩湖北岸，按全州规定钓鱼）不收
const LA_REFUGES = {
  'Rockefeller Wildlife Refuge': ['limited', '州立野生动物保护区（12/1–3/1 除几条指定水道外关闭；只许白天进入；禁拖网、延绳钓、浮筒钓、刺网（含三重刺网）和笼具，虾只许手抛网，每船每天虾 25 磅、蟹 12 打、牡蛎 1 加仑）'],
  'Marsh Island Wildlife Refuge': ['limited', '州立野生动物保护区（只许白天进入；禁拖网、延绳钓、浮筒钓、刺网（含三重刺网）和笼具，虾只许手抛网，每船每天虾 25 磅、蟹 12 打、牡蛎 1 加仑）'],
  'State Wildlife Refuge': ['limited', '州立野生动物保护区（只许白天进入；禁拖网、延绳钓、浮筒钓、刺网（含三重刺网）、圈网和鱼蟹笼，虾只许手抛网，蟹网每船最多 12 个，每船每天虾 25 磅、蟹 12 打、牡蛎 1 加仑）'],
  'Isles Dernieres Barrier Islands Refuge': ['limited', '屏障岛保护区（禁止登岛和进入岛内水道，禁采动植物；可在岛岸外船钓、在浪区涉水钓）'],
  "Elmer's Island Wildlife Refuge": ['limited', '州立野生动物保护区（只许日出前 30 分钟至日落后 30 分钟进入，夜间禁钓；休闲捕捞按全州规定）'],
  'Queen Bess Wildlife Refuge': ['no-take', '鸟岛保护区（禁止登岛及进入防波堤以内水域）'],
};
const LA_REFUGE = 'https://services1.arcgis.com/6euNCaGPCgCzgAVF/arcgis/rest/services/LDWF_WildlifeRefuge/FeatureServer/0';

// ── 阿拉巴马：Alabama Special Management Zone（联邦海域人工鱼礁区，50 CFR 622.35(d)）──
// 墨西哥湾渔业管理委员会（Gulf Council）发布的法规区图层，边界与现行 eCFR 四个角点一致。
const AL_SMZ = 'https://portal.gulfcouncil.org/arcgis/rest/services/Gulf_Regulations/MapServer/16';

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
  ak: {
    source: 'NMFS Alaska Region (Steller sea lion 3 nm no-transit zones); ADF&G Round Island via NOAA MPA Inventory; NOAA Sitka Pinnacles Marine Reserve',
    min: 30,
    antimeridian: true,
    // 禁航区图层没有名称，用繁殖地点图层（同一服务第 1 层）落在哪个圈里来起名
    async prepare() {
      const coarse = { outSR: '4326', geometryPrecision: '4', maxAllowableOffset: '0.002', f: 'geojson' };
      const zones = await query(`${AK_SSL}/4`, { outFields: 'OBJECTID', ...coarse });
      const sites = await query(`${AK_SSL}/1`, { outFields: 'NEW_SITE', ...coarse });
      // 繁殖地点在岛上，禁航圈常把陆地挖掉，所以按外包框归属：点落在哪个圈的外包框里（有多个时取框中心最近的）
      const boxes = zones.features.map((z) => ({ id: z.properties.OBJECTID ?? z.id, box: akBox(z.geometry) }));
      const names = new Map();
      for (const s of sites.features) {
        if (!s.geometry) continue;
        const [x, y] = s.geometry.coordinates;
        const hit = boxes
          .filter(({ box: [a, b, c, d] }) => x >= a && x <= c && y >= b && y <= d)
          .sort((m, n) => Math.hypot(x - (m.box[0] + m.box[2]) / 2, y - (m.box[1] + m.box[3]) / 2) - Math.hypot(x - (n.box[0] + n.box[2]) / 2, y - (n.box[1] + n.box[3]) / 2))[0];
        if (hit) names.set(hit.id, [...new Set([...(names.get(hit.id) ?? []), clean(s.properties.NEW_SITE)])]);
      }
      // 合并时剩下的碎片圈（外包框里没有点）取离框中心最近的繁殖地
      for (const { id, box } of boxes) {
        if (names.has(id)) continue;
        const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
        const near = sites.features.filter((s) => s.geometry).sort((m, n) => Math.hypot(m.geometry.coordinates[0] - cx, m.geometry.coordinates[1] - cy) - Math.hypot(n.geometry.coordinates[0] - cx, n.geometry.coordinates[1] - cy))[0];
        if (near) names.set(id, [clean(near.properties.NEW_SITE)]);
      }
      for (const [k, v] of names) names.set(k, v.join(' / '));
      return { sslNames: names };
    },
    layers: [
      {
        layer: `${AK_SSL}/4`,
        outFields: 'OBJECTID',
        expect: 37,
        props: (p, { sslNames }) => ({
          name: `${sslNames.get(p.OBJECTID) ?? 'Steller sea lion rookery'} — 3 nm No-Transit Zone`,
          type: 'Steller Sea Lion Rookery No-Transit Zone',
          level: 'no-take',
          type_zh: '海狮繁殖地缓冲区（3 海里内禁止任何船只靠近，有少量例外）',
          url: 'https://www.ecfr.gov/current/title-50/chapter-II/subchapter-C/part-224/section-224.103',
        }),
      },
      mpai({
        AK50: ['no-take', '海象保护区（Round Island 及周围 3 海里水域，未经 ADF&G 许可禁止进入）', 'https://www.adfg.alaska.gov/index.cfm?adfg=walrusislands.access', 'Round Island, Walrus Islands State Game Sanctuary'],
      }),
      {
        layer: 'https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/DSC_MarineReserve/FeatureServer/0',
        outFields: 'SITENAME_L',
        expect: 1,
        props: () => ({
          name: 'Sitka Pinnacles Marine Reserve',
          type: 'Marine Reserve',
          level: 'limited',
          type_zh: '海洋保护区（禁钓大比目鱼，船上有大比目鱼时禁止锚泊；商业底栖鱼和大比目鱼捕捞关闭）',
          url: 'https://www.ecfr.gov/current/title-50/chapter-III/subchapter-A/part-300/subpart-E/section-300.66',
        }),
      },
    ],
  },
  hi: {
    source: 'Hawaii DLNR DAR Marine Managed Areas (Hawaii Statewide GIS); NOAA MPA Inventory (Papahānaumokuākea)',
    min: 52,
    // Papahānaumokuākea 的 200 海里边界在 Kure 环礁以西越过 180° 经线
    antimeridian: true,
    layers: [
      {
        layer: HI_MMA,
        // 海岸线很碎，顶点偏移放宽到 0.00015°（约 15 m），全州文件压到 300 KB 以内
        simplify: { maxAllowableOffset: '0.00015' },
        outFields: 'site_name,site_label,mma_designation,major_class,minor_class,major_area,url',
        expect: 64,
        props: (p) => {
          if (p.major_class === 'PFA' || p.major_class === 'LNFPA') return null;
          if (/^(FRA|NRA|FRA \/ NRA)$/.test(clean(p.minor_class)) || p.major_area === 'Kona Coast FMA') return null;
          const key = clean(p.site_name);
          if (HI_SKIP.includes(key)) return null;
          const name = clean(p.site_label) || key;
          let [, level, type_zh] = HI_RULES.find(([re]) => re.test(key)) ?? [];
          if (!level) {
            console.warn(`  ! 未知的夏威夷管理区「${key}」，按 limited 处理`);
            [level, type_zh] = ['limited', '受管海域（有特别捕捞规定，见 DAR 说明）'];
          }
          // Kaʻūpūlehu 两个区同名，按标签分：禁捕区（20 英寻以内）/ 限捕区
          if (/^Kauplehu/.test(key) && /No-Take/i.test(name)) [level, type_zh] = ['no-take', '海洋保护区（20 英寻以内全面禁捕）'];
          const type = clean(p.mma_designation) === 'Statutory' ? 'Statutory Regulated Fishing Area' : clean(p.mma_designation);
          return { name, type, level, type_zh, url: clean(p.url).replace(/^http:/, 'https:') || HI_DAR };
        },
      },
      // 西北夏威夷群岛（名录服务对这个区不做简化，约 60 KB）
      mpai({
        MNM1: ['no-take', '海洋国家纪念区（未经许可禁止进入；禁止商业捕捞和一般休闲捕捞）', 'https://www.papahanaumokuakea.gov/', 'Papahānaumokuākea Marine National Monument'],
      }),
    ],
  },
  nh: {
    source: 'NOAA GARFO GOM Spawning Groundfish Closures',
    min: 1,
    layers: [neGomLayer('GOM Cod Spawning Protection Area')],
  },
  ma: {
    source: 'NOAA GARFO GOM Spawning Groundfish Closures',
    min: 1,
    layers: [neGomLayer('Winter Massachusetts Bay Spawning Protection Area')],
  },
  ri: {
    source: 'RIDEM Shellfish Management Areas (RIGIS Marine Fisheries)',
    min: 28,
    layers: [
      {
        layer: RI_SMA,
        outFields: 'Name',
        props: (p) => {
          const name = clean(p.Name)
            .replace(/^[A-Z](\.\d+)*(\.[a-z])?\.?\s+/, '')
            .replace('Greewich', 'Greenwich')
            .replace(/ SMA$/, ' Shellfish Management Area')
            .replace(/(Sub-Area \d+) Shellfish Management Area$/, '$1');
          const type_zh = RI_RULES.find(([re]) => re.test(name))[1];
          const type = /Sub-Area/.test(name) ? 'Shellfish Management Sub-Area' : 'Shellfish Management Area';
          return { name, type, level: 'limited', type_zh, url: RI_REG };
        },
      },
    ],
  },
  nj: {
    source: 'NJDEP Artificial Reef Sites (federal Special Management Zones)',
    min: 10,
    layers: [
      {
        layer: NJ_REEFS,
        where: `REEF_NAME IN (${NJ_SMZ.map((s) => `'${s}'`).join(',')})`,
        outFields: 'REEF_NAME',
        expect: NJ_SMZ.length,
        props: (p) => ({
          name: `${clean(p.REEF_NAME)} Reef`,
          type: 'Artificial Reef Special Management Zone',
          level: 'limited',
          type_zh: '人工鱼礁特别管理区（只许手线、竿钓和鱼枪，禁用笼具、渔网）',
          url: NJ_SMZ_PAGE,
        }),
      },
    ],
  },
  de: {
    source: 'DNREC Delaware Artificial Reef Sites（50 CFR 648.148 Special Management Zones）',
    min: 3,
    layers: [
      {
        layer: 'https://enterprise.firstmap.delaware.gov/arcgis/rest/services/Environmental/DE_Artifical_Reef/MapServer/4',
        where: `SITENUMBER IN (${DE_SMZ_SITES.join(',')})`,
        outFields: 'SITENUMBER,SITENAME',
        expect: DE_SMZ_SITES.length,
        props: (p) => {
          const n = clean(p.SITENAME).replace(/^\*/, '');
          const name = /^\d+$/.test(n) ? `Delaware Artificial Reef Site ${n}` : `${n.replace(/(?<!Reef)$/, ' Reef')} (Site ${p.SITENUMBER})`;
          return { name, type: 'Special Management Zone', level: 'limited', type_zh: '人工鱼礁特别管理区（只许手线、竿钓和鱼枪，禁用笼具、网具）', url: DE_SMZ_URL };
        },
      },
    ],
  },
  md: {
    source: 'Maryland DNR Oyster Sanctuaries（MD iMAP）',
    min: 45,
    layers: [
      {
        layer: 'https://mdgeodata.md.gov/imap/rest/services/Biota/MD_Shellfish/FeatureServer/4',
        outFields: 'CLOSNAME,CLOSTYPE',
        // 保护区沿河岸线画、顶点很密，默认简化下近 1 MB；放宽到约 60 m 后约 270 KB
        simplify: { maxAllowableOffset: '0.0006' },
        props: (p) => {
          const pre = /^PRE-SEPT 2010/i.test(clean(p.CLOSTYPE));
          return {
            name: `${mdName(p.CLOSNAME)} Oyster Sanctuary`,
            type: 'Oyster Sanctuary',
            level: 'limited',
            type_zh: pre ? '牡蛎保护区（禁采牡蛎和蛤；钓鱼、抓蟹照常）' : '牡蛎保护区（禁采野生牡蛎；钓鱼、抓蟹照常）',
            url: MD_OYSTER_URL,
          };
        },
      },
    ],
  },
  va: {
    source: 'VMRC Blue Crab Sanctuaries / Oyster Sanctuaries / Restricted Areas',
    min: 9,
    layers: [
      {
        // 4VAC20-752-30：1A 区 6/1–9/15、1B 和 3 区 5/16–9/15 禁止商业和休闲抓蟹；2、4 区只禁商业，不收。
        // 4VAC20-240-20：Tangier Island Crab Scrape Sanctuary 禁放蟹笼、禁止用任何渔具抓硬壳蟹。
        layer: `${VMRC}/crabs/FeatureServer/0`,
        outFields: 'Name,PopupInfo',
        expect: 4,
        props: (p) => {
          const name = clean(p.Name);
          const text = vaText(p.PopupInfo);
          if (/Tangier/i.test(name)) {
            return { name: 'Tangier Island Crab Scrape Sanctuary', type: 'Crab Scrape Sanctuary', level: 'limited', type_zh: '蟹类保护区（禁放蟹笼、禁止抓硬壳蟹）', url: `${VA_LAW}/chapter240/` };
          }
          const m = /recreational crabbing.*?from (\w+ \d+) through (\w+ \d+)/i.exec(text);
          if (!m) return null; // 只禁商业捕蟹
          return {
            name: name.replace(/^Crab Sanctuary/, 'Virginia Blue Crab Sanctuary'),
            type: 'Blue Crab Sanctuary',
            level: 'limited',
            type_zh: `蓝蟹保护区（${vaDate(m[1])}–${vaDate(m[2])} 禁止商业和休闲抓蟹；钓鱼不受影响）`,
            url: `${VA_LAW}/chapter752/`,
          };
        },
      },
      {
        // 4VAC20-650-30：所有牡蛎保护区禁采牡蛎；东岸外海侧（Seaside of the Eastern Shore）的保护区禁采一切贝类。
        layer: `${VMRC}/oyster_sanctuaries/FeatureServer/0`,
        outFields: 'Name',
        expect: 6,
        props: (p) => {
          const name = clean(p.Name).replace(/^Box Tree/, 'Boxtree');
          const james = /Wreck Shoal/i.test(name);
          return {
            name: name.replace(/(?<!Oyster) Sanctuary$/, ' Oyster Sanctuary'),
            type: 'Oyster Sanctuary',
            level: 'limited',
            type_zh: james ? '牡蛎保护区（禁采牡蛎；钓鱼、抓蟹照常）' : '牡蛎保护区（禁采一切贝类；钓鱼照常）',
            url: `${VA_LAW}/chapter650/`,
          };
        },
      },
      {
        // VMRC 设立的禁入区：Surry 核电站（4VAC20-1060）、Plum Tree Island 国家野生动物保护区未爆弹危险区（4VAC20-1065）。
        // 图层里另有 4 个军事训练区（只有面积，没有规定说明），不收。
        layer: `${VMRC}/Restricted_Areas/FeatureServer/1`,
        outFields: 'Name,PopupInfo',
        expect: 3,
        props: (p) => {
          const name = clean(p.Name);
          const text = vaText(p.PopupInfo);
          if (!/No vessel or persons shall enter/i.test(text)) return null;
          const ch = /1065/.test(text) ? 'chapter1065' : 'chapter1060';
          return {
            name: /Plum Tree/i.test(name) ? 'Plum Tree Island Restricted Area' : name.replace(/^Surry Power Plant Area (\d)$/, 'Surry Power Station Restricted Area $1'),
            type: 'Restricted Area',
            level: 'no-take',
            type_zh: '禁入区（未经许可船只和人员不得进入）',
            url: `${VA_LAW}/${ch}/`,
          };
        },
      },
    ],
  },
  nc: {
    source: 'NC DEQ Division of Marine Fisheries（MFC 规则边界）; NOAA MPA Inventory',
    min: 28,
    layers: [
      {
        // 15A NCAC 03R .0117 划定、03K .0209 规定：禁采贝类、禁用机械采捕和拖网/围网；竿钓照常（DMF 鼓励在保护区钓鱼）。
        layer: `${NC_DEQ}/AR_Rules/FeatureServer/3`,
        outFields: 'SITE,SITE_NAME',
        expect: 15,
        props: (p) => ({
          name: `${clean(p.SITE_NAME).replace(/([a-z])([A-Z])/g, '$1 $2')} Oyster Sanctuary`,
          type: 'Oyster Sanctuary',
          level: 'limited',
          type_zh: '牡蛎保护区（禁采牡蛎等贝类、禁用拖网；竿钓照常）',
          url: NC_OYSTER_URL,
        }),
      },
      {
        // 15A NCAC 03R .0110 / 03L .0205：季节性禁用拖网、蟹笼和机械采贝，禁止用商业渔具抓蟹（休闲蟹笼也算笼具）。
        layer: `${NC_DEQ}/CRAB_SPAWNING/FeatureServer/0`,
        outFields: 'CSS_Name',
        expect: 19,
        props: (p) => {
          const n = clean(p.CSS_Name).replace(/^Beafort/, 'Beaufort').replace(/ #\d+$/, '');
          const season = NC_CRAB_NORTH.test(n) ? '3/1–8/31' : '3/1–10/31';
          return {
            name: `${n} Crab Spawning Sanctuary`,
            type: 'Crab Spawning Sanctuary',
            level: 'limited',
            type_zh: `蟹类产卵保护区（${season} 禁用蟹笼、拖网等；竿钓不受影响）`,
            url: NC_RULES_URL,
          };
        },
      },
      // 15 CFR 922.61：禁止下锚、停船或熄火漂流、潜水、拖网，等于只能开着船拖钓
      mpai({ NMS10: ['limited', '国家海洋保护区（禁止下锚、停船漂流、潜水和拖网）', 'https://monitor.noaa.gov/management/regulations.html', 'Monitor National Marine Sanctuary'] }),
    ],
  },
  ga: {
    source: "NOAA Gray's Reef National Marine Sanctuary; NOAA MPA Inventory",
    min: 4,
    layers: [
      {
        // 15 CFR 922.92：全区只许竿钓、手线，禁用鱼枪等其他渔具，禁止下锚；922.94：研究区禁止一切捕捞、潜水和停船。
        layer: GA_GRAYS,
        outFields: 'TYPE_',
        expect: 2,
        props: (p) =>
          /Research/i.test(clean(p.TYPE_))
            ? { name: "Gray's Reef National Marine Sanctuary Research Area", type: 'Research Area', level: 'no-take', type_zh: '国家海洋保护区研究区（禁止一切捕捞、潜水和停船）', url: 'https://graysreef.noaa.gov/science/research-area.html' }
            : { name: "Gray's Reef National Marine Sanctuary", type: 'National Marine Sanctuary', level: 'limited', type_zh: '国家海洋保护区（只许竿钓、手线；禁用鱼枪，禁止下锚）', url: 'https://graysreef.noaa.gov/management/regulations.html' },
      },
      // GA DNR：这几处鸟类繁殖沙洲禁止人员进入（周边水域照常）
      mpai({
        GA54: ['limited', '鸟类保护沙洲（禁止登滩；周边水域照常）', GA_BIRDS_URL, 'Little Egg Island Bar Natural Area'],
        GA45: ['limited', '鸟类保护沙洲（禁止登滩；周边水域照常）', GA_BIRDS_URL],
        GA36: ['limited', '鸟类保护沙洲（禁止登滩；周边水域照常）', GA_BIRDS_URL],
      }),
    ],
  },
  fl: {
    source: 'NOAA FKNMS Zones; FWC (Spiny Lobster Sanctuary, Manatee No-Entry Zones); NOAA MPA Inventory (NPS parks, John Pennekamp); Gulf Council (50 CFR 622.34)',
    min: 70,
    layers: [
      {
        layer: FL_FKNMS,
        outFields: 'Zone_Name,ZoneType_1,Regulation_Simplified,Regulation_1,Fishing_Allowed',
        expect: 52,
        props: (p) => {
          const name = clean(p.Zone_Name);
          const zt = clean(p.ZoneType_1);
          const reg = clean(p.Regulation_1);
          const simple = clean(p.Regulation_Simplified);
          const t = FL_FK_TYPES[zt];
          if (!t) return null;
          if (zt === 'Management Area') {
            // 只收 Key Largo、Looe Key 两个老管理区；野生动物保护区管理区只禁水上摩托、水橇等，不收
            return /^(Key Largo|Looe Key) Management Area$/.test(name) ? { name, type: zt, level: 'limited', type_zh: t[0], url: t[1] } : null;
          }
          if (clean(p.Fishing_Allowed) !== 'No') return null;
          let [type_zh, url] = t;
          let level = 'no-take';
          if (simple === 'Transit Only') type_zh = type_zh.replace(/）$/, '，只许不停船通过）');
          if (/^Sand Key/.test(name)) type_zh = '珊瑚礁保护区（禁捕，只许拖钓后放流；禁止触碰珊瑚）';
          if (zt === 'Wildlife Management Area') {
            const m = /between (\w+ \d+) and (\w+ \d+)/i.exec(reg);
            if (m) [level, type_zh] = ['limited', `野生动物管理区（${flDate(m[1])}–${flDate(m[2])} 禁止进入）`];
            else if (/No Motor/i.test(simple)) [level, type_zh] = ['limited', '野生动物管理区（浅滩禁用机动船，小岛周围禁止进入）'];
          }
          return { name, type: zt, level, type_zh, url };
        },
      },
      {
        // 68B-24：比斯坎湾—卡德湾龙虾保护区全年禁采龙虾（FWC 龙虾规定页 Prohibited Areas）
        layer: 'https://gis.myfwc.com/hosting/rest/services/Open_Data/Spiny_Lobster_Sanctuary_Biscayne_Bay_Florida/MapServer/6',
        outFields: 'OBJECTID',
        expect: 1,
        props: () => ({
          name: 'Biscayne Bay–Card Sound Spiny Lobster Sanctuary',
          type: 'Spiny Lobster Sanctuary',
          level: 'limited',
          type_zh: '龙虾保护区（全年禁采龙虾）',
          url: 'https://www.nps.gov/bisc/planyourvisit/biscayne-bay-card-sound-lobster-sanctuary.htm',
        }),
      },
      {
        layer: FL_MANATEE,
        where: "MASTER_CL = 'NE'",
        outFields: 'TEXT_68C,DATE1_68C,SECT_68C,NOTES_68C,COUNTY',
        expect: 21,
        props: (p) => {
          const sect = clean(p.SECT_68C);
          const place = FL_MANATEE_PLACE[sect] ?? `${flTitle(p.COUNTY)} County`;
          const allYear = /^JAN 1 - DEC 31$/.test(clean(p.DATE1_68C));
          const residents = /Residents Only/i.test(clean(p.NOTES_68C));
          const when = allYear ? '全年' : `${flSeason(p.DATE1_68C)} `;
          return {
            name: `Manatee No-Entry Zone (${place})`,
            type: 'Manatee Protection Zone – No Entry',
            level: allYear ? 'no-take' : 'limited',
            type_zh: `海牛保护区（${when}禁止船只和人员进入${residents ? '，沿岸住户除外' : ''}）`,
            url: 'https://myfwc.com/wildlifehabitats/wildlife/manatee/protection-zones/',
          };
        },
      },
      mpai({
        NPS14: ['limited', '国家公园（禁用鱼枪、禁采龙虾，只许用圆钩钓鱼；钓鱼前须在 Garden Key 登记船只许可）', 'https://www.nps.gov/drto/planyourvisit/fishing.htm'],
        FLNMS17: ['no-take', '国家公园研究自然区（全面禁捕）'],
        NPS5: ['limited', '国家公园（禁采观赏鱼和观赏海洋植物；部分鱼种尺寸、数量限制比州规定严，港池等处禁钓，见公园规定）', 'https://www.nps.gov/bisc/planyourvisit/fishing.htm'],
        FL788: ['limited', '州立公园水域（禁用鱼枪；龙虾运动季（7 月底两天）禁采龙虾）', 'https://myfwc.com/fishing/saltwater/recreational/spearing/'],
      }),
      ...FL_GULF_AREAS.map(([id, name, level, type_zh]) => ({
        layer: `${FL_GULF}/${id}`,
        outFields: 'Name',
        expect: 1,
        props: () => ({ name, type: 'Gulf Reef Fish Area Closure', level, type_zh, url: FL_GULF_URL }),
      })),
    ],
  },
  al: {
    source: 'Gulf of Mexico Fishery Management Council (50 CFR 622.35)',
    min: 1,
    layers: [
      {
        layer: AL_SMZ,
        outFields: 'Name',
        expect: 1,
        props: (p) => ({
          name: clean(p.Name) || 'Alabama Special Management Zone',
          type: 'Special Management Zone',
          level: 'limited',
          type_zh: '特别管理区（人工鱼礁区；休闲船只只许每线不超过 3 个钩的钩钓和鱼枪）',
          url: 'https://www.ecfr.gov/current/title-50/chapter-VI/part-622/subpart-B/section-622.35',
        }),
      },
    ],
  },
  la: {
    source: 'LDWF Wildlife Refuges; NOAA Flower Garden Banks NMS',
    min: 15,
    layers: [
      {
        layer: LA_REFUGE,
        outFields: 'NAME,More_Info',
        expect: Object.keys(LA_REFUGES).length,
        props: (p) => {
          const name = clean(p.NAME);
          const t = LA_REFUGES[name];
          if (!t) return null;
          return { name, type: 'State Wildlife Refuge', level: t[0], type_zh: t[1], url: clean(p.More_Info) };
        },
      },
      gulfFgb(`Name NOT IN (${GULF_FGB_TX.map((s) => `'${s}'`).join(',')})`),
    ],
  },
  tx: {
    source: 'NOAA Flower Garden Banks NMS; TPWD Closed Oyster Areas',
    min: 10,
    layers: [
      gulfFgb(`Name IN (${GULF_FGB_TX.map((s) => `'${s}'`).join(',')})`),
      {
        layer: TX_OYSTER,
        where: "CLASS = 'TPWD Management Closure'",
        outFields: 'CLASS,NAME,SYSTEM',
        expect: 7,
        props: (p) => ({
          name: (clean(p.NAME) || clean(p.SYSTEM)).replace(/^Carlos, Mesquite, Ayres Bays$/, 'Carlos, Mesquite and Ayres Bays'),
          type: 'TPWD Closed Oyster Area',
          level: 'limited',
          type_zh: '牡蛎禁采区（全年禁采牡蛎；钓鱼、抓蟹不受此限）',
          url: TX_OYSTER_URL,
        }),
      },
    ],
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

/** 跨 180° 经线的州（阿拉斯加阿留申群岛西段在东经）：东经坐标减 360°，地图上和阿拉斯加连在一起，不跑到亚洲那边 */
function westOf180(g) {
  const fix = (c) => (typeof c[0] === 'number' ? (c[0] > 0 ? [c[0] - 360, ...c.slice(1)] : c) : c.map(fix));
  return { ...g, coordinates: fix(g.coordinates) };
}

/**
 * 本地简化：有的服务（如 MPA Inventory 托管图层）忽略 maxAllowableOffset 和 geometryPrecision，原样返回全部顶点。
 * 对这类图层（localSimplify: true）按同样的参数在本地做 Douglas–Peucker 简化并取整；简化后不足 4 点的环丢掉。
 */
function simplifyLocal(g, tol, digits) {
  const k = 10 ** digits;
  const ring = (pts) => {
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const [x1, y1] = pts[a];
      const [x2, y2] = pts[b];
      const len = Math.hypot(x2 - x1, y2 - y1);
      let far = -1;
      let max = 0;
      for (let i = a + 1; i < b; i++) {
        const [x, y] = pts[i];
        const d = len ? Math.abs((y2 - y1) * x - (x2 - x1) * y + x2 * y1 - y2 * x1) / len : Math.hypot(x - x1, y - y1);
        if (d > max) [max, far] = [d, i];
      }
      if (max > tol) {
        keep[far] = 1;
        stack.push([a, far], [far, b]);
      }
    }
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      if (!keep[i]) continue;
      const p = [Math.round(pts[i][0] * k) / k, Math.round(pts[i][1] * k) / k];
      const q = out[out.length - 1];
      if (!q || q[0] !== p[0] || q[1] !== p[1]) out.push(p);
    }
    return out.length >= 4 ? out : null;
  };
  const poly = (rings) => {
    const rs = rings.map(ring);
    return rs[0] ? rs.filter(Boolean) : null;
  };
  if (g.type === 'Polygon') {
    const p = poly(g.coordinates);
    return p && { type: 'Polygon', coordinates: p };
  }
  if (g.type === 'MultiPolygon') {
    const ps = g.coordinates.map(poly).filter(Boolean);
    return ps.length ? { type: 'MultiPolygon', coordinates: ps } : null;
  }
  return g;
}

/** 一个州的全部图层依次下载；props 返回 null 的要素不收（不限制休闲捕捞的区） */
async function fetchLayers(id, cfg) {
  const ctx = cfg.prepare ? await cfg.prepare() : {};
  // 单图层州（ca/or/wa）的写法：layer + outFields + props
  const layers = cfg.layers ?? [{ layer: cfg.layer, outFields: cfg.outFields, props: cfg.props }];
  const out = [];
  for (const L of layers) {
    const simplify = { ...SIMPLIFY, ...L.simplify };
    const gj = await query(L.layer, { ...(L.where ? { where: L.where } : {}), outFields: L.outFields, ...simplify, f: 'geojson' });
    const withGeom = gj.features.filter((f) => f.geometry);
    if (withGeom.length < gj.features.length) console.warn(`  ! ${gj.features.length - withGeom.length} 个要素没有边界，已跳过`);
    let kept = 0;
    for (const f of withGeom) {
      const p = L.props(f.properties, ctx);
      if (!p) continue;
      let geometry = L.localSimplify ? simplifyLocal(f.geometry, Number(simplify.maxAllowableOffset), Number(simplify.geometryPrecision)) : f.geometry;
      if (!geometry) {
        console.warn(`  ! ${p.name} 简化后没有剩下边界，已跳过`);
        continue;
      }
      if (cfg.antimeridian) geometry = westOf180(geometry);
      kept++;
      out.push({ props: p, geometry });
    }
    if (L.expect && kept < L.expect) console.warn(`  ! ${L.layer} 只取到 ${kept} 个要素（预期 ${L.expect}），请检查数据源是否改名或删减`);
  }
  if (out.length < cfg.min) throw new Error(`${id} 保护区数量异常：${out.length}（预期至少 ${cfg.min}）`);
  return out;
}

async function fetchState(id) {
  const cfg = STATES[id];
  const raw = await fetchLayers(id, cfg);

  // 同一块区域同时属于两类（如华盛顿 Hood Canal 既是章鱼保护区又是海胆海参禁采区）时合并成一个要素
  const byGeom = new Map();
  for (const f of raw) {
    const p = Object.fromEntries(Object.entries(f.props).filter(([, v]) => v !== undefined && v !== null && v !== ''));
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
