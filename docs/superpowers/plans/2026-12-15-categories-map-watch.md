# 按大类分组 · 地图 · 公告提醒 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 物种页和地点表按大类（鱼再分小类）分组；新增 Leaflet 地图页（地点、保护区边界、按活动/物种筛选）；新增每日公告变化检查（GitHub issue 提醒，默认关闭）。

**Architecture:** 分类写进物种 YAML（`category` + `fish_group`），分组逻辑放纯函数 `src/lib/groups.ts`，页面共用。地图数据在构建时由纯函数 `src/lib/mapdata.ts` 生成并内嵌，客户端 `src/scripts/map.ts` 用 Leaflet 渲染；保护区边界由脚本预先下载成静态 GeoJSON。公告检查是独立 Node 脚本 + 纯函数核心 `scripts/lib/watch-core.mjs`，由 GitHub Actions 定时运行。

**Tech Stack:** Astro 7、Zod 4（`astro/zod`）、vitest 4、yaml、Leaflet 1.9.4、GitHub Actions。

## Global Constraints

- 目录不是 git 仓库：各任务的"提交"步骤一律跳过（用户没要求提交）。
- 所有外部请求用 User-Agent `seafood-collector-static-site/1.0`，不带任何个人信息；不绕过 TLS 校验（Node 失败时可改用 curl，curl 也用系统证书校验）。
- 开发/预览服务器只绑 127.0.0.1。
- 全站中文；不写价格；数据核实日期格式 YYYY-MM-DD。
- 大类顺序：fish, crab, shrimp-lobster, clam, snail, cephalopod, urchin-cucumber, seaweed, other。
- 鱼小类顺序：groundfish, nearshore, pelagic, flatfish, surfperch, shark-ray, anadromous, baitfish。
- 浏览器端不引入 CDN；Leaflet 走 npm 由 Astro 打包。
- 公告检查工作流必须带 `if: vars.WATCH_ENABLED == 'true'`，权限只给 `contents: write`、`issues: write`。

---

### Task 1: 分类体系（schema、标签、数据迁移）

**Files:**
- Modify: `src/lib/schema.ts`（`speciesSchema` 的 `category`，新增 `fish_group` 和校验）
- Modify: `src/lib/labels.ts`（`CATEGORY_LABEL` 替换，新增 `FISH_GROUP_LABEL`、`MPA_TYPE_LABEL`、`MARKER_GROUP_LABEL`）
- Modify: `src/pages/species/[id].astro:130`（eyebrow 显示小类）
- Modify: 86 个 `src/data/species/*.yaml`（由一次性脚本 `/tmp/sc-migrate.mjs` 改写）
- Test: `tests/groups.test.ts`（schema 校验部分）

**Interfaces:**
- Produces: `CATEGORIES`, `FISH_GROUPS`（`as const` 数组），类型 `Category`, `FishGroup`（`src/lib/schema.ts`）；`CATEGORY_LABEL: Record<Category,string>`, `FISH_GROUP_LABEL: Record<FishGroup,string>`, `MPA_TYPE_LABEL: Record<string,string>`, `MARKER_GROUP_LABEL`（`src/lib/labels.ts`，`MarkerGroup` 类型来自 Task 5 的 `src/lib/mapdata.ts`，本任务先用 string 键）。

- [ ] **Step 1: 写失败的测试** `tests/groups.test.ts`

```ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { speciesSchema } from '../src/lib/schema';

const SP = join(import.meta.dirname, '..', 'src', 'data', 'species');
const load = (id: string) => parse(readFileSync(join(SP, `${id}.yaml`), 'utf8'));

describe('分类校验', () => {
  it('鱼必须有 fish_group', () => {
    const s = load('lingcod');
    expect(speciesSchema.safeParse(s).success).toBe(true);
    delete s.fish_group;
    expect(speciesSchema.safeParse(s).success).toBe(false);
  });
  it('非鱼类不能有 fish_group', () => {
    const s = load('dungeness-crab');
    expect(s.category).toBe('crab');
    expect(speciesSchema.safeParse(s).success).toBe(true);
    s.fish_group = 'groundfish';
    expect(speciesSchema.safeParse(s).success).toBe(false);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/groups.test.ts`
Expected: FAIL（lingcod 没有 fish_group 时仍通过 / dungeness 的 category 是 crustacean）

- [ ] **Step 3: 改 schema**（`src/lib/schema.ts`，`ACTIVITIES` 定义下方加常量；替换 `category` 行；对象末尾加 `superRefine`）

```ts
export const CATEGORIES = ['fish', 'crab', 'shrimp-lobster', 'clam', 'snail', 'cephalopod', 'urchin-cucumber', 'seaweed', 'other'] as const;
export const FISH_GROUPS = ['groundfish', 'nearshore', 'pelagic', 'flatfish', 'surfperch', 'shark-ray', 'anadromous', 'baitfish'] as const;
export type Category = (typeof CATEGORIES)[number];
export type FishGroup = (typeof FISH_GROUPS)[number];
```

`speciesSchema` 中：

```ts
  category: z.enum(CATEGORIES),
  /** category 为 fish 时必填：鱼的小类 */
  fish_group: z.enum(FISH_GROUPS).optional(),
```

对象结尾 `regulations: ...,\n})` 改为：

```ts
  regulations: z.record(z.string(), stateRegulation),
}).superRefine((s, ctx) => {
  if (s.category === 'fish' && !s.fish_group) ctx.addIssue({ code: 'custom', path: ['fish_group'], message: '鱼类必须填写 fish_group' });
  if (s.category !== 'fish' && s.fish_group) ctx.addIssue({ code: 'custom', path: ['fish_group'], message: '只有鱼类才能填写 fish_group' });
});
```

- [ ] **Step 4: 改标签**（`src/lib/labels.ts`：把 `import type { Activity }` 改为 `import type { Activity, Category, FishGroup } from './schema';`，替换 `CATEGORY_LABEL`，追加其余）

```ts
export const CATEGORY_LABEL: Record<Category, string> = {
  fish: '鱼',
  crab: '蟹',
  'shrimp-lobster': '虾/龙虾',
  clam: '蛤/牡蛎',
  snail: '螺/鲍/帽贝',
  cephalopod: '章鱼/鱿鱼',
  'urchin-cucumber': '海胆/海参',
  seaweed: '海藻',
  other: '其他',
};

export const FISH_GROUP_LABEL: Record<FishGroup, string> = {
  groundfish: '石斑/底栖鱼',
  nearshore: '鲈/石首/近岸鱼',
  pelagic: '金枪鱼/远洋鱼',
  flatfish: '比目鱼',
  surfperch: '海鲫',
  'shark-ray': '鲨/鳐',
  anadromous: '鲑/鲟/条纹鲈',
  baitfish: '小型鱼',
};

/** CDFW 保护区类型（ds582 的 Type 字段） */
export const MPA_TYPE_LABEL: Record<string, string> = {
  SMR: '州立海洋保护区（SMR）：全面禁采',
  'SMCA (No-Take)': '州立海洋保育区（禁采）',
  SMCA: '州立海洋保育区（SMCA）：部分允许，见规定',
  SMRMA: '州立海洋休闲管理区（SMRMA）',
  SMP: '州立海洋公园（SMP）',
  'Special Closure': '特别关闭区：禁止进入',
};

/** 地图圆点按地点类型分组 */
export const MARKER_GROUP_LABEL: Record<string, string> = {
  intertidal: '礁石潮间带',
  sand: '沙滩 / 泥滩 / 海湾岸边',
  pier: '码头 / 防波堤',
  harbor: '出船港口',
  dive: '潜点 / 海藻林',
};
```

- [ ] **Step 5: 迁移数据**：写 `/tmp/sc-migrate.mjs`（一次性脚本，不进仓库）

```js
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseDocument } from '<项目目录>/node_modules/yaml/dist/index.js';
const DIR = '<项目目录>/src/data/species';
const CAT = { bivalve: 'clam', gastropod: 'snail', echinoderm: 'urchin-cucumber', cephalopod: 'cephalopod', seaweed: 'seaweed', other: 'other', fish: 'fish' };
const CRUST = { 'dungeness-crab': 'crab', 'rock-crab': 'crab', 'shore-crab': 'crab', 'sand-crab': 'crab', 'spiny-lobster': 'shrimp-lobster', 'spot-prawn': 'shrimp-lobster', 'ghost-shrimp': 'shrimp-lobster', 'gooseneck-barnacle': 'other' };
const G = {
  groundfish: ['black-rockfish', 'blue-rockfish', 'bocaccio', 'brown-rockfish', 'canary-rockfish', 'china-rockfish', 'copper-rockfish', 'gopher-rockfish', 'grass-rockfish', 'kelp-rockfish', 'olive-rockfish', 'quillback-rockfish', 'vermilion-rockfish', 'lingcod', 'cabezon', 'kelp-greenling', 'california-scorpionfish'],
  nearshore: ['kelp-bass', 'barred-sand-bass', 'white-seabass', 'california-corbina', 'white-croaker', 'california-sheephead', 'ocean-whitefish', 'monkeyface-prickleback'],
  pelagic: ['albacore', 'pacific-bluefin-tuna', 'yellowfin-tuna', 'yellowtail', 'dorado', 'pacific-bonito', 'pacific-barracuda', 'pacific-mackerel', 'jack-mackerel', 'pacific-cutlassfish'],
  flatfish: ['california-halibut', 'pacific-halibut', 'pacific-sanddab', 'starry-flounder'],
  surfperch: ['barred-surfperch', 'redtail-surfperch', 'pile-perch', 'striped-seaperch', 'walleye-surfperch'],
  'shark-ray': ['leopard-shark', 'sevengill-shark', 'thresher-shark', 'bat-ray'],
  anadromous: ['chinook-salmon', 'white-sturgeon', 'striped-bass'],
  baitfish: ['pacific-herring', 'california-grunion', 'jacksmelt'],
};
const groupOf = Object.fromEntries(Object.entries(G).flatMap(([g, ids]) => ids.map((id) => [id, g])));
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.yaml'))) {
  const id = f.replace('.yaml', '');
  const doc = parseDocument(readFileSync(`${DIR}/${f}`, 'utf8'));
  const old = String(doc.get('category'));
  const cat = old === 'crustacean' ? CRUST[id] : CAT[old];
  if (!cat) throw new Error(`${id}: 无法映射 ${old}`);
  doc.set('category', cat);
  if (cat === 'fish') {
    if (!groupOf[id]) throw new Error(`${id}: 没有 fish_group`);
    const items = doc.contents.items;
    const i = items.findIndex((p) => p.key.value === 'category');
    items.splice(i + 1, 0, doc.createPair('fish_group', groupOf[id]));
  }
  if (id === 'jacksmelt') doc.set('name_zh', '大银汉鱼');
  writeFileSync(`${DIR}/${f}`, doc.toString({ lineWidth: 0 }));
  console.log(id, cat, groupOf[id] ?? '');
}
```

Run: `node /tmp/sc-migrate.mjs | awk '{print $2}' | sort | uniq -c`
Expected: fish 54、crab 4、shrimp-lobster 3、clam 10、snail 6、cephalopod 3、urchin-cucumber 3、seaweed 1、other 2；无报错。

- [ ] **Step 6: 物种页 eyebrow**（`src/pages/species/[id].astro`：import 加 `FISH_GROUP_LABEL`；第 130 行附近）

```astro
      <p class="eyebrow">{CATEGORY_LABEL[d.category]}{d.fish_group && ` · ${FISH_GROUP_LABEL[d.fish_group]}`}</p>
```

- [ ] **Step 7: 运行测试**

Run: `npx vitest run`
Expected: 全部 PASS（含新 2 项）。

---

### Task 2: 分组纯函数

**Files:**
- Create: `src/lib/groups.ts`
- Test: `tests/groups.test.ts`（追加）

**Interfaces:**
- Consumes: `CATEGORIES`, `FISH_GROUPS`, `Category`, `FishGroup`（Task 1）；`CATEGORY_LABEL`, `FISH_GROUP_LABEL`（Task 1）
- Produces:
  ```ts
  export interface SubGroup<T> { group: FishGroup; label: string; items: T[] }
  export interface CategoryGroup<T> { category: Category; label: string; items: T[]; subgroups: SubGroup<T>[] }
  export function groupByCategory<T>(items: T[], get: (t: T) => { category: Category; fish_group?: FishGroup }): CategoryGroup<T>[]
  export function flatBlocks<T>(groups: CategoryGroup<T>[]): { key: string; label: string; items: T[] }[]
  ```

- [ ] **Step 1: 追加失败的测试**

```ts
import { flatBlocks, groupByCategory } from '../src/lib/groups';

describe('groupByCategory', () => {
  const items = [
    { id: 'crab1', category: 'crab' as const },
    { id: 'rock1', category: 'fish' as const, fish_group: 'groundfish' as const },
    { id: 'tuna1', category: 'fish' as const, fish_group: 'pelagic' as const },
    { id: 'rock2', category: 'fish' as const, fish_group: 'groundfish' as const },
    { id: 'clam1', category: 'clam' as const },
  ];
  const groups = groupByCategory(items, (t) => t);

  it('按固定顺序，只返回非空大类', () => {
    expect(groups.map((g) => g.category)).toEqual(['fish', 'crab', 'clam']);
    expect(groups[0].label).toBe('鱼');
  });
  it('鱼按小类分组且保持原顺序', () => {
    expect(groups[0].subgroups.map((s) => s.group)).toEqual(['groundfish', 'pelagic']);
    expect(groups[0].subgroups[0].items.map((t) => t.id)).toEqual(['rock1', 'rock2']);
    expect(groups[1].subgroups).toEqual([]);
  });
  it('flatBlocks 把鱼展开成"鱼 · 小类"', () => {
    expect(flatBlocks(groups).map((b) => b.label)).toEqual(['鱼 · 石斑/底栖鱼', '鱼 · 金枪鱼/远洋鱼', '蟹', '蛤/牡蛎']);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/groups.test.ts`
Expected: FAIL（找不到 `../src/lib/groups`）

- [ ] **Step 3: 实现** `src/lib/groups.ts`

```ts
// 物种按大类（鱼再按小类）分组：物种页、地点页、地图共用。
import { CATEGORY_LABEL, FISH_GROUP_LABEL } from './labels';
import { CATEGORIES, FISH_GROUPS, type Category, type FishGroup } from './schema';

export interface SubGroup<T> {
  group: FishGroup;
  label: string;
  items: T[];
}
export interface CategoryGroup<T> {
  category: Category;
  label: string;
  items: T[];
  /** 只有鱼有小类；其他大类为空数组 */
  subgroups: SubGroup<T>[];
}

/** 按固定顺序分组，组内保持传入顺序；空组不返回 */
export function groupByCategory<T>(items: T[], get: (t: T) => { category: Category; fish_group?: FishGroup }): CategoryGroup<T>[] {
  return CATEGORIES.map((category) => {
    const inCat = items.filter((t) => get(t).category === category);
    const subgroups =
      category === 'fish'
        ? FISH_GROUPS.map((group) => ({ group, label: FISH_GROUP_LABEL[group], items: inCat.filter((t) => get(t).fish_group === group) })).filter(
            (s) => s.items.length > 0,
          )
        : [];
    return { category, label: CATEGORY_LABEL[category], items: inCat, subgroups };
  }).filter((g) => g.items.length > 0);
}

/** 展平成一组组带标题的块：鱼按小类（"鱼 · 小类"），其他大类各一块 */
export function flatBlocks<T>(groups: CategoryGroup<T>[]): { key: string; label: string; items: T[] }[] {
  return groups.flatMap((g) =>
    g.subgroups.length
      ? g.subgroups.map((s) => ({ key: `${g.category}:${s.group}`, label: `${g.label} · ${s.label}`, items: s.items }))
      : [{ key: g.category, label: g.label, items: g.items }],
  );
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/groups.test.ts`
Expected: PASS（5 项）

---

### Task 3: 物种页分块 + 跳转条 + 筛选计数

**Files:**
- Modify: `src/pages/index.astro`（网格替换为分块）
- Modify: `src/components/SpeciesCard.astro:25`（加 `data-fish-group`）
- Modify: `src/scripts/filter.ts`（`apply()` 末尾更新分组计数）
- Modify: `src/styles/global.css`（追加分组样式）

**Interfaces:**
- Consumes: `groupByCategory`（Task 2）
- Produces: DOM 约定：`section.cat[data-cat=<category>]`、`div.subcat[data-subcat=<group>]`、`[data-count=<category>]`（标题与跳转条上的数字）、`a[data-jump=<category>]`。

- [ ] **Step 1: 改 `src/pages/index.astro`**：frontmatter 加 `import { groupByCategory } from '../lib/groups';` 和 `const groups = groupByCategory(species, (s) => s.data);`；把

```astro
  <div class="sp-grid">
    {species.map((s) => <SpeciesCard species={s} zones={zones} />)}
  </div>
```

替换为：

```astro
  <nav class="cat-jump" aria-label="按大类跳转">
    {
      groups.map((g) => (
        <a href={`#cat-${g.category}`} data-jump={g.category}>
          {g.label} <span data-count={g.category}>{g.items.length}</span>
        </a>
      ))
    }
  </nav>

  {
    groups.map((g) => (
      <section class="cat" id={`cat-${g.category}`} data-cat={g.category} aria-labelledby={`cat-h-${g.category}`}>
        <h2 class="cat-head" id={`cat-h-${g.category}`}>
          {g.label} <span class="cat-count" data-count={g.category}>{g.items.length}</span>
        </h2>
        {g.subgroups.length > 0 ? (
          g.subgroups.map((sg) => (
            <div class="subcat" data-subcat={sg.group}>
              <h3 class="subcat-head">
                {sg.label} <span class="cat-count" data-subcount>{sg.items.length}</span>
              </h3>
              <div class="sp-grid">
                {sg.items.map((s) => (
                  <SpeciesCard species={s} zones={zones} />
                ))}
              </div>
            </div>
          ))
        ) : (
          <div class="sp-grid">
            {g.items.map((s) => (
              <SpeciesCard species={s} zones={zones} />
            ))}
          </div>
        )}
      </section>
    ))
  }
```

- [ ] **Step 2: `SpeciesCard.astro`**：`data-category={d.category}` 下一行加 `data-fish-group={d.fish_group}`。

- [ ] **Step 3: `filter.ts`**：在 `apply()` 里 `if (empty) empty.hidden = shown !== 0;` 之后调用 `updateGroups();`，并在文件中加：

```ts
/** 筛选后：更新各大类/小类的数量，隐藏没有结果的块和跳转按钮 */
function updateGroups() {
  document.querySelectorAll<HTMLElement>('[data-cat]').forEach((sec) => {
    const n = sec.querySelectorAll('[data-card]:not([hidden])').length;
    sec.hidden = n === 0;
    document.querySelectorAll<HTMLElement>(`[data-count="${sec.dataset.cat}"]`).forEach((e) => (e.textContent = String(n)));
    const jump = document.querySelector<HTMLElement>(`[data-jump="${sec.dataset.cat}"]`);
    if (jump) jump.hidden = n === 0;
  });
  document.querySelectorAll<HTMLElement>('[data-subcat]').forEach((sub) => {
    const n = sub.querySelectorAll('[data-card]:not([hidden])').length;
    sub.hidden = n === 0;
    const c = sub.querySelector<HTMLElement>('[data-subcount]');
    if (c) c.textContent = String(n);
  });
}
```

- [ ] **Step 4: CSS**（追加到 `src/styles/global.css` 末尾）

```css
/* ---------- v3：物种按大类分组 ---------- */
.cat-jump {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 10px 0;
  margin: 14px 0 4px;
  background: var(--paper);
  border-bottom: 1px solid var(--rule);
  scrollbar-width: none;
}
.cat-jump::-webkit-scrollbar {
  display: none;
}
.cat-jump a {
  flex: none;
  padding: 4px 12px;
  border: 1px solid var(--rule);
  border-radius: 999px;
  background: var(--card);
  color: var(--ink);
  text-decoration: none;
  font-size: 0.88rem;
  white-space: nowrap;
}
.cat-jump a:hover {
  border-color: var(--ink);
}
.cat-jump span,
.cat-count {
  font-family: var(--mono);
  font-size: 0.8em;
  color: var(--ink-2);
}
.cat {
  margin-top: 28px;
  scroll-margin-top: 64px;
}
.cat-head {
  font-family: var(--serif-zh);
  font-size: 1.5rem;
  margin: 0 0 12px;
  padding-bottom: 6px;
  border-bottom: 2px solid var(--ink);
}
.subcat + .subcat {
  margin-top: 22px;
}
.subcat-head {
  font-size: 1rem;
  margin: 14px 0 10px;
  color: var(--ink-2);
}
```

- [ ] **Step 5: 构建并检查**

Run: `npx astro build 2>&1 | tail -3 && grep -c 'data-cat=' dist/index.html && grep -c 'data-subcat=' dist/index.html`
Expected: 构建成功；`data-cat=` 9 个；`data-subcat=` 8 个。

---

### Task 4: 地点页"能抓什么"分组

**Files:**
- Modify: `src/pages/locations/[...id].astro`（表格 tbody）
- Modify: `src/styles/global.css`（分组行样式，桌面 + 手机）

**Interfaces:**
- Consumes: `groupByCategory`, `flatBlocks`（Task 2）

- [ ] **Step 1: frontmatter** 加 `import { flatBlocks, groupByCategory } from '../../lib/groups';`，在 `const rows = ...` 之后加：

```ts
const rowBlocks = flatBlocks(groupByCategory(rows, (r) => r.entry.data));
```

- [ ] **Step 2: tbody**：把 `rows.map((r) => { ... })` 整段替换为：

```astro
          {
            rowBlocks.map((blk) => (
              <>
                <tr class="grp-row">
                  <th colspan="5" scope="colgroup">{blk.label}</th>
                </tr>
                {blk.items.map((r) => {
                  const reg = r.entry.data.regulations[CURRENT_STATE];
                  return (
                    <tr>
                      <td>
                        <a href={href(`species/${r.id}/`)}><b>{r.entry.data.name_zh}</b></a>
                        <div class="sp-latin">{r.entry.data.name_en}</div>
                        <Edibility value={r.entry.data.edibility} />
                      </td>
                      <td data-label="方式">{r.activities.map((a) => ACTIVITY_LABEL[a]).join('、')}</td>
                      <td data-label="今天"><span class="badge" data-status={r.id} data-zone={d.zone} data-location={location.id} data-acts={r.activities.join(' ')} data-waters={(r.waters ?? d.waters)?.join(' ')}>…</span></td>
                      <td class="small" data-label="尺寸 / 限额">
                        {reg?.min_size && <div>尺寸：{reg.min_size}</div>}
                        {reg?.bag_limit && <div>限额：{reg.bag_limit}</div>}
                      </td>
                      <td class="small" data-label="说明">{r.note ?? ''}</td>
                    </tr>
                  );
                })}
              </>
            ))
          }
```

- [ ] **Step 3: CSS**（追加）

```css
/* v3：地点物种表分组行 */
.sp-table .grp-row th {
  background: var(--paper);
  color: var(--ink);
  font-size: 0.85rem;
  font-weight: 700;
  padding-top: 14px;
  border-bottom: 2px solid var(--ink);
}
@media (max-width: 760px) {
  .sp-table tr.grp-row {
    background: none;
    border: 0;
    padding: 14px 0 4px;
    margin: 0;
  }
  .sp-table .grp-row th {
    display: block;
    padding: 0 0 4px;
    background: none;
  }
}
```

- [ ] **Step 4: 构建并检查**

Run: `npx astro build 2>&1 | tail -2 && grep -o 'scope="colgroup">[^<]*' dist/locations/ca/point-loma-san-diego/index.html`
Expected: 列出"鱼 · 石斑/底栖鱼""鱼 · 鲈/石首/近岸鱼""鱼 · 金枪鱼/远洋鱼""鱼 · 比目鱼""虾/龙虾"等。

---

### Task 5: 地图数据纯函数

**Files:**
- Create: `src/lib/mapdata.ts`
- Test: `tests/mapdata.test.ts`

**Interfaces:**
- Consumes: 类型 `Location`, `Species`, `Activity`（`src/lib/schema.ts`）；`KIND_LABEL`, `MPA_LABEL`（`src/lib/labels.ts`）
- Produces:
  ```ts
  export type MarkerGroup = 'intertidal' | 'sand' | 'pier' | 'harbor' | 'dive';
  export const MARKER_GROUPS: MarkerGroup[];
  export const KIND_GROUP: Record<Location['kind'], MarkerGroup>;
  export interface MapSpecies { id: string; acts: Activity[]; note?: string; waters?: string[]; trip?: boolean }
  export interface MapSpot { id; name; en; kind; kindLabel; group: MarkerGroup; lat; lng; zone; waters: string[]; activities: Activity[]; mpa: { status: string; label: string }; url: string; maps: string; species: MapSpecies[] }
  export function buildMapSpots(locs: { id: string; data: Location }[], species: Map<string, { data: Species }>, opts: { url: (id: string) => string; maps: (lat: number, lng: number) => string; state: string }): MapSpot[]
  export function spotMatches(s: MapSpot, f: { acts: Activity[]; sp: string }): boolean
  export type MpaClass = 'no-take' | 'limited' | 'other';
  export function mpaClass(type: string): MpaClass
  ```

- [ ] **Step 1: 写失败的测试** `tests/mapdata.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { buildMapSpots, mpaClass, spotMatches } from '../src/lib/mapdata';

const sp = (edibility: number, status = 'open') => ({ data: { edibility, regulations: { ca: { status } } } }) as any;
const species = new Map([
  ['crab', sp(5)],
  ['perch', sp(3)],
  ['tuna', sp(5)],
  ['abalone', sp(5, 'closed')],
]);
const loc = (id: string, data: any) => ({ id, data: { state: 'ca', zone: 'central', name_zh: id, name_en: id, coords: { lat: 36, lng: -122 }, mpa: { status: 'none' }, ...data } }) as any;
const locs = [
  loc('ca/harbor', {
    kind: 'harbor',
    activities: ['boat', 'shore'],
    species: [{ id: 'perch', activities: ['shore'], note: '码头' }],
    operators: [{ name: 'Boat A', trips: [{ type: 'full-day', targets: ['tuna', 'perch'] }] }],
  }),
  loc('ca/pools', { kind: 'rocky-intertidal', activities: ['tidepool'], species: [{ id: 'abalone', activities: ['tidepool'] }, { id: 'crab', activities: ['tidepool'] }] }),
];
const spots = buildMapSpots(locs, species, { url: (id) => `/locations/${id}/`, maps: (a, b) => `g:${a},${b}`, state: 'ca' });

describe('buildMapSpots', () => {
  it('类型分组与链接', () => {
    expect(spots.map((s) => s.group)).toEqual(['harbor', 'intertidal']);
    expect(spots[0].url).toBe('/locations/ca/harbor/');
    expect(spots[0].maps).toBe('g:36,-122');
  });
  it('航次目标并入物种，已有的不重复', () => {
    const ids = spots[0].species.map((s) => s.id);
    expect(ids).toEqual(['tuna', 'perch']);
    expect(spots[0].species[0]).toMatchObject({ id: 'tuna', acts: ['boat'], trip: true, note: '船家：Boat A' });
  });
  it('排序：可食程度降序，禁捕最后', () => {
    expect(spots[1].species.map((s) => s.id)).toEqual(['crab', 'abalone']);
  });
});

describe('spotMatches', () => {
  it('活动和物种筛选', () => {
    expect(spotMatches(spots[0], { acts: [], sp: '' })).toBe(true);
    expect(spotMatches(spots[0], { acts: ['tidepool'], sp: '' })).toBe(false);
    expect(spotMatches(spots[0], { acts: [], sp: 'tuna' })).toBe(true);
    expect(spotMatches(spots[0], { acts: ['shore'], sp: 'tuna' })).toBe(false);
    expect(spotMatches(spots[0], { acts: ['shore'], sp: 'perch' })).toBe(true);
  });
});

describe('mpaClass', () => {
  it('分类', () => {
    expect(mpaClass('SMR')).toBe('no-take');
    expect(mpaClass('SMCA (No-Take)')).toBe('no-take');
    expect(mpaClass('Special Closure')).toBe('no-take');
    expect(mpaClass('SMCA')).toBe('limited');
    expect(mpaClass('SMRMA')).toBe('other');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/mapdata.test.ts`
Expected: FAIL（找不到模块）

- [ ] **Step 3: 实现** `src/lib/mapdata.ts`

```ts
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
}
export interface MapSpot {
  id: string;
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
  opts: { url: (id: string) => string; maps: (lat: number, lng: number) => string; state: string },
): MapSpot[] {
  const rank = (id: string) => {
    const s = species.get(id)?.data;
    if (!s) return 0;
    return s.regulations[opts.state]?.status === 'closed' ? -1 : s.edibility;
  };
  return locs.map(({ id, data: d }) => {
    const list: MapSpecies[] = d.species.map((s) => ({ id: s.id, acts: s.activities, note: s.note, waters: s.waters }));
    const ops = d.operators ?? [];
    const targets = [...new Set(ops.flatMap((o) => o.trips.flatMap((t) => t.targets)))];
    for (const t of targets) {
      if (list.some((s) => s.id === t)) continue;
      const names = ops.filter((o) => o.trips.some((x) => x.targets.includes(t))).map((o) => o.name);
      list.push({ id: t, acts: ['boat'], trip: true, note: `船家：${names.join('、')}` });
    }
    list.sort((a, b) => rank(b.id) - rank(a.id));
    return {
      id,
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

/** 活动（任一）+ 物种筛选；选了物种时，物种要能用所选活动之一抓到 */
export function spotMatches(s: MapSpot, f: { acts: Activity[]; sp: string }): boolean {
  if (f.acts.length && !s.activities.some((a) => f.acts.includes(a))) return false;
  if (f.sp) return s.species.some((x) => x.id === f.sp && (!f.acts.length || x.acts.some((a) => f.acts.includes(a))));
  return true;
}

export type MpaClass = 'no-take' | 'limited' | 'other';
export function mpaClass(type: string): MpaClass {
  if (type === 'SMR' || type === 'Special Closure' || /no-take/i.test(type)) return 'no-take';
  if (type.startsWith('SMCA')) return 'limited';
  return 'other';
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/mapdata.test.ts`
Expected: PASS（6 项）

---

### Task 6: 保护区边界下载脚本

**Files:**
- Create: `scripts/fetch-mpa.mjs`
- Create: `public/data/mpa-ca.geojson`（脚本输出）
- Modify: `package.json`（`scripts.mpa`）

- [ ] **Step 1: 写脚本** `scripts/fetch-mpa.mjs`

```js
#!/usr/bin/env node
// 从 CDFW 官方要素服务下载加州海洋保护区边界（California Marine Protected Areas [ds582]），
// 服务端简化后存为 public/data/mpa-ca.geojson，供地图页使用。保护区边界很少变，每年跑一次即可。
// 用法：node scripts/fetch-mpa.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const SERVICE = 'https://services2.arcgis.com/Uq9r85Potqm3MfRV/arcgis/rest/services/biosds582_fpu/FeatureServer/0/query';
const OUT = join(import.meta.dirname, '..', 'public', 'data', 'mpa-ca.geojson');
const params = new URLSearchParams({
  where: '1=1',
  outFields: 'NAME,Type,CCR',
  outSR: '4326',
  geometryPrecision: '5',
  maxAllowableOffset: '0.0002', // 单位是度，约 20 m
  f: 'geojson',
});

const res = await fetch(`${SERVICE}?${params}`, { headers: { 'User-Agent': 'seafood-collector-static-site/1.0' } });
if (!res.ok) throw new Error(`CDFW 服务返回 ${res.status}`);
const gj = await res.json();
if (!Array.isArray(gj.features) || gj.features.length < 100) throw new Error(`保护区数量异常：${gj.features?.length}`);

const out = {
  type: 'FeatureCollection',
  source: 'CDFW California Marine Protected Areas [ds582]',
  fetched: new Date().toISOString().slice(0, 10),
  features: gj.features
    .filter((f) => f.geometry)
    .map((f) => ({ type: 'Feature', properties: { name: f.properties.NAME, type: f.properties.Type, ccr: f.properties.CCR }, geometry: f.geometry })),
};
const text = JSON.stringify(out);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text);
const types = [...new Set(out.features.map((f) => f.properties.type))].join(', ');
console.log(`✓ ${out.features.length} 个保护区（${types}），${(text.length / 1024).toFixed(0)} KB → ${OUT}`);
```

- [ ] **Step 2: npm 脚本**

Run: `npm pkg set scripts.mpa="node scripts/fetch-mpa.mjs"`

- [ ] **Step 3: 运行并检查**

Run: `npm run mpa`
Expected: `✓ 155 个保护区（SMCA, SMR, ...）`，体积 < 1500 KB。若类型列表里有 `MPA_TYPE_LABEL` 没覆盖的值，补进 `src/lib/labels.ts`，并确认 `mpaClass` 分类合理。

---

### Task 7: 地图页

**Files:**
- Modify: `package.json`（依赖 `leaflet@1.9.4`，开发依赖 `@types/leaflet`）
- Modify: `src/layouts/Base.astro`（`active` 类型加 `'map'`，tabs 加地图）
- Create: `src/pages/map.astro`
- Create: `src/scripts/map.ts`
- Modify: `src/styles/global.css`（地图样式）

**Interfaces:**
- Consumes: `buildMapSpots`, `spotMatches`, `mpaClass`, `MARKER_GROUPS`, `MapSpot`（Task 5）；`groupByCategory`, `flatBlocks`（Task 2）；`todayState`, `todayIn`（`src/scripts/status.ts`，已存在）；`MARKER_GROUP_LABEL`, `MPA_TYPE_LABEL`, `ACTIVITY_LABEL`（labels）
- Produces: 页面 `/map/`，网址参数 `act`（逗号分隔）、`sp`、`mpa=0`、`loc`。

- [ ] **Step 1: 安装依赖**

Run: `npm install leaflet@1.9.4 && npm install -D @types/leaflet`
Expected: `package.json` 出现 `"leaflet": "^1.9.4"`。

- [ ] **Step 2: Base 导航**（`src/layouts/Base.astro`）

```ts
  active?: 'species' | 'tidepool' | 'shore' | 'boat' | 'dive' | 'map';
```

tabs 数组末尾加：

```ts
  { key: 'map', label: '地图', path: 'map/' },
```

- [ ] **Step 3: 页面** `src/pages/map.astro`

```astro
---
import Base from '../layouts/Base.astro';
import { CURRENT_STATE, buildSeasonData, getAllSpecies, getLocations, getState, getTempRules, href, locationPath, mapsUrl } from '../lib/data';
import { flatBlocks, groupByCategory } from '../lib/groups';
import { ACTIVITY_LABEL, MARKER_GROUP_LABEL } from '../lib/labels';
import { buildMapSpots, MARKER_GROUPS } from '../lib/mapdata';
import { ACTIVITIES } from '../lib/schema';

const state = await getState();
const species = await getAllSpecies();
const locations = await getLocations();
const rules = await getTempRules();
const byId = new Map(species.map((s) => [s.id, s]));
const pathById = new Map(locations.map((l) => [l.id, href(locationPath(l))]));
const spots = buildMapSpots(locations, byId, { url: (id) => pathById.get(id)!, maps: mapsUrl, state: CURRENT_STATE });
const used = new Set(spots.flatMap((s) => s.species.map((x) => x.id)));
const usedSpecies = species.filter((s) => used.has(s.id));
const blocks = flatBlocks(groupByCategory(usedSpecies, (s) => s.data));
const seasonData = buildSeasonData(usedSpecies, state.zones.map((z) => z.id), { tz: state.timezone, rules });
const names = Object.fromEntries(usedSpecies.map((s) => [s.id, { zh: s.data.name_zh, url: href(`species/${s.id}/`) }]));
const payload = { spots, names, acts: ACTIVITY_LABEL, mpaUrl: href('data/mpa-ca.geojson') };
const json = JSON.stringify(payload).replace(/</g, '\\u003c');
---

<Base title="地图" active="map" seasonData={seasonData} description="加州赶海、岸钓、船钓、潜水地点地图，含海洋保护区边界。">
  <h1 class="sr-only">地点地图</h1>
  <div class="map-page">
    <aside class="map-panel" data-open="false">
      <button class="map-toggle" type="button" aria-expanded="false" aria-controls="map-filters">筛选 · 图例</button>
      <form id="map-filters" class="map-filters" aria-label="地图筛选">
        <fieldset class="f-chips">
          <legend>活动（可多选）</legend>
          {
            ACTIVITIES.map((a) => (
              <label>
                <input type="checkbox" name="act" value={a} />
                <span>{ACTIVITY_LABEL[a]}</span>
              </label>
            ))
          }
        </fieldset>
        <label class="map-field">
          <span>想抓什么</span>
          <select name="sp">
            <option value="">全部物种</option>
            {
              blocks.map((b) => (
                <optgroup label={b.label}>
                  {b.items.map((s) => (
                    <option value={s.id}>{s.data.name_zh}（{s.data.name_en}）</option>
                  ))}
                </optgroup>
              ))
            }
          </select>
        </label>
        <label class="f-check">
          <input type="checkbox" name="mpa" checked />
          <span>显示海洋保护区边界</span>
        </label>
        <p id="map-count" class="small muted" aria-live="polite"></p>
        <p id="mpa-status" class="small muted" hidden></p>
        <div class="map-legend">
          <p class="small"><b>地点类型</b></p>
          <ul>
            {MARKER_GROUPS.map((g) => <li><i class={`mk mk--${g}`}></i>{MARKER_GROUP_LABEL[g]}</li>)}
          </ul>
          <p class="small"><b>海洋保护区</b></p>
          <ul>
            <li><i class="mpa-key mpa-key--no-take"></i>全面禁采 / 禁入（SMR 等）</li>
            <li><i class="mpa-key mpa-key--limited"></i>部分允许（SMCA，见规定）</li>
            <li><i class="mpa-key mpa-key--other"></i>其他管理区（SMRMA、SMP）</li>
          </ul>
          <p class="small muted">保护区边界来自 CDFW 官方数据，已简化，边缘以官方地图为准。</p>
        </div>
      </form>
    </aside>
    <div id="map" class="map" role="region" aria-label="地点地图"></div>
  </div>
  <script type="application/json" id="map-data" set:html={json} />
  <script>
    import '../scripts/map';
  </script>
</Base>
```

- [ ] **Step 4: 客户端脚本** `src/scripts/map.ts`

```ts
// 地图页：Leaflet + OSM 底图；地点圆点、保护区边界、按活动/物种筛选，状态同步到网址参数。
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MPA_TYPE_LABEL } from '../lib/labels';
import { mpaClass, spotMatches, type MapSpot, type MarkerGroup } from '../lib/mapdata';
import type { Activity } from '../lib/schema';
import { todayIn, todayState } from './status';

interface Payload {
  spots: MapSpot[];
  names: Record<string, { zh: string; url: string }>;
  acts: Record<Activity, string>;
  mpaUrl: string;
}
const payload = JSON.parse(document.getElementById('map-data')!.textContent!) as Payload;
const season = JSON.parse(document.getElementById('season-data')?.textContent || 'null');
const iso = todayIn(season?.tz ?? 'America/Los_Angeles');

const COLOR: Record<MarkerGroup, string> = {
  intertidal: '#3d7a4f',
  sand: '#d9a63a',
  pier: '#4a6572',
  harbor: '#0f2e3d',
  dive: '#2b7a9b',
};
const MPA_STYLE = {
  'no-take': { color: '#b3261e', fillColor: '#d9480f', fillOpacity: 0.28 },
  limited: { color: '#c77700', fillColor: '#f0a43a', fillOpacity: 0.22 },
  other: { color: '#6b7b82', fillColor: '#9aa8ae', fillOpacity: 0.18 },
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
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 贡献者 · 保护区：CDFW',
}).addTo(map);
map.createPane('mpa').style.zIndex = '350';

function readFilters() {
  const fd = new FormData(form);
  return {
    acts: fd.getAll('act').map(String) as Activity[],
    sp: String(fd.get('sp') ?? ''),
    mpa: fd.get('mpa') !== null,
  };
}

function popup(s: MapSpot, sp: string): HTMLElement {
  const root = el('div', 'mp');
  root.append(link(s.name, s.url), el('p', 'mp-en', s.en));
  root.append(el('p', 'mp-meta', `${s.kindLabel} · ${s.activities.map((a) => payload.acts[a]).join('、')}`));
  const mpa = el('span', `mpa mpa--${s.mpa.status}`, s.mpa.label);
  root.append(mpa);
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
    if (season) {
      const st = todayState(season, x.id, { zone: s.zone, acts: x.acts, waters: x.waters ?? s.waters, location: s.id }, iso);
      dot.dataset.state = st.state;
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

let mpaLayer: L.GeoJSON | null = null;
async function loadMpa() {
  try {
    const res = await fetch(payload.mpaUrl);
    if (!res.ok) throw new Error(String(res.status));
    const gj = await res.json();
    mpaLayer = L.geoJSON(gj, {
      pane: 'mpa',
      style: (f) => ({ weight: 1, ...MPA_STYLE[mpaClass(String(f?.properties?.type ?? ''))] }),
      onEachFeature: (f, lyr) => {
        const p = f.properties as { name: string; type: string; ccr?: string };
        const root = el('div', 'mp');
        root.append(el('b', undefined, p.name), el('p', 'mp-meta', MPA_TYPE_LABEL[p.type] ?? p.type));
        if (p.ccr) root.append(el('p', 'small muted', `法规：14 CCR §632 ${p.ccr.replace(/^Section 632\s*/, '')}`));
        root.append(link('CDFW 保护区说明 →', 'https://wildlife.ca.gov/Conservation/Marine/MPAs', true));
        lyr.bindPopup(root);
      },
    });
    if (readFilters().mpa) mpaLayer.addTo(map);
  } catch {
    mpaStatus.hidden = false;
    mpaStatus.textContent = '保护区边界暂时无法显示。';
  }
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
  if (mpaLayer) {
    if (f.mpa && !map.hasLayer(mpaLayer)) mpaLayer.addTo(map);
    if (!f.mpa && map.hasLayer(mpaLayer)) map.removeLayer(mpaLayer);
  }
  if (fit && shown.length) map.fitBounds(L.latLngBounds(shown.map((s) => [s.lat, s.lng] as [number, number])), { padding: [30, 30], maxZoom: 11 });

  const params = new URLSearchParams();
  if (f.acts.length) params.set('act', f.acts.join(','));
  if (f.sp) params.set('sp', f.sp);
  if (!f.mpa) params.set('mpa', '0');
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
  form.querySelector<HTMLInputElement>('input[name="mpa"]')!.checked = p.get('mpa') !== '0';
  return p.get('loc');
}

const loc = restore();
apply(!loc);
const focus = loc ? payload.spots.find((s) => s.id === loc) : undefined;
if (focus) {
  map.setView([focus.lat, focus.lng], 13);
  markers.get(focus.id)!.openPopup();
}
void loadMpa();

form.addEventListener('change', () => apply(true));
form.addEventListener('submit', (e) => e.preventDefault());
toggle.addEventListener('click', () => {
  const open = panel.dataset.open !== 'true';
  panel.dataset.open = String(open);
  toggle.setAttribute('aria-expanded', String(open));
  setTimeout(() => map.invalidateSize(), 50);
});
```

- [ ] **Step 5: CSS**（追加）

```css
/* ---------- v3：地图 ---------- */
.map-page {
  display: grid;
  grid-template-columns: 300px 1fr;
  gap: 14px;
  height: calc(100vh - 200px);
  min-height: 520px;
  margin-top: 16px;
}
.map {
  border: 1px solid var(--rule);
  border-radius: var(--radius);
  min-height: 0;
}
.map-panel {
  overflow-y: auto;
  background: var(--card);
  border: 1px solid var(--rule);
  border-radius: var(--radius);
  padding: 12px 14px;
}
.map-toggle {
  display: none;
}
.map-filters {
  display: grid;
  gap: 12px;
}
.map-filters legend {
  font-size: 0.85rem;
  font-weight: 600;
  margin-bottom: 4px;
}
.map-field {
  display: grid;
  gap: 4px;
  font-size: 0.85rem;
  font-weight: 600;
}
.map-field select {
  font: inherit;
  font-weight: 400;
  padding: 6px;
  border: 1px solid var(--rule);
  border-radius: var(--radius);
  background: #fff;
}
.map-legend ul {
  list-style: none;
  padding: 0;
  margin: 4px 0 10px;
  display: grid;
  gap: 4px;
  font-size: 0.85rem;
}
.mk,
.mpa-key {
  display: inline-block;
  width: 12px;
  height: 12px;
  margin-right: 6px;
  vertical-align: -1px;
}
.mk {
  border-radius: 50%;
  border: 1.5px solid #fff;
  box-shadow: 0 0 0 1px var(--rule);
}
.mk--intertidal { background: #3d7a4f; }
.mk--sand { background: #d9a63a; }
.mk--pier { background: #4a6572; }
.mk--harbor { background: #0f2e3d; }
.mk--dive { background: #2b7a9b; }
.mpa-key { border-radius: 2px; }
.mpa-key--no-take { background: rgba(217, 72, 15, 0.45); border: 1px solid #b3261e; }
.mpa-key--limited { background: rgba(240, 164, 58, 0.45); border: 1px solid #c77700; }
.mpa-key--other { background: rgba(154, 168, 174, 0.45); border: 1px solid #6b7b82; }
.mp {
  font-family: var(--sans);
  font-size: 0.88rem;
  line-height: 1.45;
}
.mp > a:first-child {
  font-weight: 700;
  font-size: 1rem;
  color: var(--ink);
}
.mp p {
  margin: 2px 0;
}
.mp-en {
  color: var(--ink-2);
  font-size: 0.8rem;
}
.mp-focus {
  background: var(--shoal);
  padding: 4px 6px;
  border-radius: 4px;
  margin: 6px 0 !important;
}
.mp-species {
  list-style: none;
  padding: 0;
  margin: 6px 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
}
.mp-species li {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.mp-links {
  margin-top: 6px !important;
}
@media (max-width: 760px) {
  .map-page {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr;
    height: calc(100vh - 170px);
    min-height: 460px;
  }
  .map-toggle {
    display: block;
    width: 100%;
    font: inherit;
    font-weight: 600;
    padding: 6px;
    border: 0;
    background: none;
    text-align: left;
  }
  .map-toggle::after {
    content: ' ▾';
  }
  .map-panel[data-open='true'] .map-toggle::after {
    content: ' ▴';
  }
  .map-panel {
    padding: 6px 12px;
    max-height: 55vh;
  }
  .map-panel[data-open='false'] .map-filters {
    display: none;
  }
}
```

- [ ] **Step 6: 构建 + 截图检查**

Run: `npx astro build 2>&1 | tail -2 && ls dist/map/index.html dist/data/mpa-ca.geojson`
Expected: 构建成功，两个文件都在。然后用无头 Chrome（`--virtual-time-budget=12000`）分别截图 `http://127.0.0.1:4321/map/`、`/map/?sp=dungeness-crab`、`/map/?act=tidepool`、`/map/?loc=ca%2Fpoint-lobos`，以及 390px 宽 iframe 手机版；确认圆点、保护区色块、弹窗、计数正确。

---

### Task 8: 各页面的地图入口

**Files:**
- Modify: `src/components/ActivityPage.astro`（`lede-links`）
- Modify: `src/pages/species/[id].astro`（"在哪里"区块）
- Modify: `src/pages/locations/[...id].astro`（`loc-links`）

- [ ] **Step 1: 活动页**：`lede-links` 段落内现有链接后加：

```astro
      <a href={href(`map/?act=${activity}`)}>在地图上看 →</a>
```

并在 CSS 追加 `.lede-links a + a { margin-left: 16px; }`。

- [ ] **Step 2: 物种页**："在哪里" `<h2>在哪里</h2>` 后、`locByActivity.length > 0` 分支内的 `<div class="where-groups">` 前加：

```astro
        <p><a href={href(`map/?sp=${species.id}`)}>地图上看哪里能抓 →</a></p>
```

（`locByActivity.length > 0 ? (<>…</>) : (...)`：把原来的 `<div class="where-groups">…</div>` 包进 Fragment 与这一行一起。）

- [ ] **Step 3: 地点页**：`loc-links` 段落中 Google 按钮后加：

```astro
      <a class="btn btn--ghost" href={href(`map/?loc=${encodeURIComponent(location.id)}`)}>在地图上看</a>
```

CSS 追加：

```css
.btn--ghost {
  background: none;
  color: var(--ink);
  border: 1px solid var(--ink);
}
.loc-links .btn + .btn {
  margin-left: 8px;
}
```

- [ ] **Step 4: 构建检查**

Run: `npx astro build 2>&1 | tail -1 && grep -o 'map/?act=tidepool' dist/tidepool/index.html && grep -o 'map/?sp=lingcod' dist/species/lingcod/index.html && grep -o 'map/?loc=ca%2Fpoint-lobos' dist/locations/ca/point-lobos/index.html`
Expected: 三处都找到。

---

### Task 9: 公告检查核心（纯函数）

**Files:**
- Create: `scripts/lib/watch-core.mjs`
- Test: `tests/watch-core.test.ts`

**Interfaces:**
- Produces:
  ```js
  export function htmlToLines(html: string): string[]
  export function extract(html: string, start?: string, end?: string): { lines: string[]; ok: boolean }
  export function diffLines(a: string[], b: string[]): { added: string[]; removed: string[] }
  export function formatDiff(d: { added: string[]; removed: string[] }, limit?: number): string
  export function fence(text: string): string
  ```

- [ ] **Step 1: 写失败的测试** `tests/watch-core.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { diffLines, extract, fence, formatDiff, htmlToLines } from '../scripts/lib/watch-core.mjs';

const page = `<html><head><title>x</title><script>var a=1</script></head><body>
<nav>Home</nav><h1>Title Here</h1><p>First&nbsp;para &amp; more\u200b</p><ul><li>Item A</li><li>Item B</li></ul>
<p>Page Last Updated : 12/14/2026</p><p>Back to top</p><footer>About CDFW</footer></body></html>`;

describe('htmlToLines', () => {
  it('去掉脚本、标签、实体和零宽字符', () => {
    const lines = htmlToLines(page);
    expect(lines).toContain('First para & more');
    expect(lines).toContain('Item A');
    expect(lines.join(' ')).not.toContain('var a');
  });
});

describe('extract', () => {
  it('按起止标记截取并去掉易变行', () => {
    const r = extract(page, 'Title Here', 'About CDFW');
    expect(r.ok).toBe(true);
    expect(r.lines).toEqual(['Title Here', 'First para & more', 'Item A', 'Item B']);
  });
  it('找不到标记时返回整页并标记 ok=false', () => {
    const r = extract(page, 'Nope', 'About CDFW');
    expect(r.ok).toBe(false);
    expect(r.lines).toContain('Home');
  });
});

describe('diffLines', () => {
  it('找出新增和删除的行', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'c', 'd'])).toEqual({ added: ['d'], removed: ['b'] });
    expect(diffLines(['a'], ['a'])).toEqual({ added: [], removed: [] });
  });
});

describe('formatDiff / fence', () => {
  it('截断过长的差异', () => {
    const d = { added: ['x'.repeat(50)], removed: [] };
    expect(formatDiff(d, 20)).toMatch(/已截断/);
  });
  it('代码块围栏比内容里的反引号更长', () => {
    expect(fence('a ``` b')).toBe('````\na ``` b\n````');
    expect(fence('plain')).toBe('```\nplain\n```');
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `npx vitest run tests/watch-core.test.ts`
Expected: FAIL（找不到模块）

- [ ] **Step 3: 实现** `scripts/lib/watch-core.mjs`

```js
// 公告检查的纯函数：网页 → 文字行、按标记截取、行级差异。不做网络请求，便于测试。

const DROP = /<(script|style|noscript|svg|head|template)\b[^>]*>[\s\S]*?<\/\1>/gi;
const BREAK = /<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|td|th|section|article|ul|ol|table|dd|dt|header|footer|nav|main|aside)>/gi;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const VOLATILE = [/^page last updated/i, /^last updated/i, /^back to top$/i, /^-->$/];

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/** 网页 → 非空文字行（已合并空白、去零宽字符） */
export function htmlToLines(html) {
  const text = decodeEntities(html.replace(DROP, ' ').replace(BREAK, '\n').replace(/<[^>]+>/g, ' '));
  return text
    .split('\n')
    .map((l) => l.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** 按起止标记截取正文（起始行包含在内，结束行不含），再去掉易变行；找不到起始标记时返回整页，ok=false */
export function extract(html, start, end) {
  const all = htmlToLines(html);
  let ok = true;
  let i = 0;
  if (start) {
    i = all.findIndex((l) => l === start || l.startsWith(start));
    if (i < 0) {
      ok = false;
      i = 0;
    }
  }
  let j = all.length;
  if (end && ok) {
    const k = all.findIndex((l, idx) => idx > i && (l === end || l.startsWith(end)));
    if (k > 0) j = k;
  }
  const lines = all.slice(i, j).filter((l) => !VOLATILE.some((r) => r.test(l)));
  return { lines, ok };
}

/** 行级差异（最长公共子序列） */
export function diffLines(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const added = [];
  const removed = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  while (i < n) removed.push(a[i++]);
  while (j < m) added.push(b[j++]);
  return { added, removed };
}

export function formatDiff({ added, removed }, limit = 6000) {
  const text = [...removed.map((l) => `- ${l}`), ...added.map((l) => `+ ${l}`)].join('\n');
  return text.length > limit ? `${text.slice(0, limit)}\n…（已截断）` : text;
}

/** 放进 Markdown 代码块；围栏比内容中最长的反引号串更长，防止内容跳出代码块 */
export function fence(text) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((s) => s.length));
  const f = '`'.repeat(Math.max(3, longest + 1));
  return `${f}\n${text}\n${f}`;
}
```

- [ ] **Step 4: 运行确认通过**

Run: `npx vitest run tests/watch-core.test.ts`
Expected: PASS（7 项）

---

### Task 10: 公告检查脚本 + 工作流 + 文档

**Files:**
- Create: `scripts/watch-sources.json`
- Create: `scripts/watch-sources.mjs`
- Create: `.github/watch/*.txt`（首次本地运行生成的快照）
- Create: `.github/workflows/watch.yml`
- Modify: `package.json`（`scripts.watch`）
- Modify: `README.md`、`docs/data-guide.md`

**Interfaces:**
- Consumes: `extract`, `diffLines`, `formatDiff`, `fence`（Task 9）

- [ ] **Step 1: 配置** `scripts/watch-sources.json`

```json
[
  {
    "id": "cdfw-inseason",
    "name": "CDFW 年内临时法规变更（In-Season）",
    "url": "https://wildlife.ca.gov/Fishing/Ocean/Regulations/Inseason",
    "start": "In-Season Ocean Fishing Regulation Changes",
    "end": "About CDFW"
  },
  {
    "id": "cdfw-health",
    "name": "CDFW 健康警告与渔业关闭",
    "url": "https://wildlife.ca.gov/Fishing/Ocean/Health-Advisories",
    "start": "Health Advisories and Closures for California",
    "end": "About CDFW"
  },
  {
    "id": "cdfw-whale-safe",
    "name": "CDFW 鲸鱼安全渔业（蟹笼限制）",
    "url": "https://wildlife.ca.gov/Conservation/Marine/Whale-Safe-Fisheries",
    "start": "Whale Safe Fisheries",
    "end": "About CDFW"
  },
  {
    "id": "cdph-shellfish",
    "name": "CDPH 贝类与海产警告",
    "url": "https://www.cdph.ca.gov/Programs/OPA/Pages/Shellfish-Advisories.aspx",
    "start": "Please see below for recent news announcing seafood",
    "end": "Page Last Updated"
  }
]
```

- [ ] **Step 2: 脚本** `scripts/watch-sources.mjs`

```js
#!/usr/bin/env node
// 检查官方公告页面有没有变化；有变化就在 GitHub 仓库开 issue 提醒（只提醒，不自动改数据）。
// 用法：
//   node scripts/watch-sources.mjs            正式运行：更新 .github/watch/ 快照；有 GITHUB_TOKEN 时开/更新 issue
//   node scripts/watch-sources.mjs --dry-run  只打印变化，不写快照、不开 issue
// GitHub Actions 中需要环境变量 GITHUB_TOKEN、GITHUB_REPOSITORY（Actions 自动提供后者）。
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { diffLines, extract, fence, formatDiff } from './lib/watch-core.mjs';

const ROOT = join(import.meta.dirname, '..');
const SNAP = join(ROOT, '.github', 'watch');
const UA = 'seafood-collector-static-site/1.0';
const sources = JSON.parse(readFileSync(join(import.meta.dirname, 'watch-sources.json'), 'utf8'));
const dry = process.argv.includes('--dry-run');
const run = promisify(execFile);

async function getHtml(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch {
    // 部分政府网站证书链不完整，Node 验证失败；改用 curl（系统证书库，同样校验证书）再试
    const { stdout } = await run('curl', ['-sSL', '--fail', '--max-time', '30', '-A', UA, url], { maxBuffer: 20 * 1024 * 1024 });
    return stdout;
  }
}

async function gh(path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': UA,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (res.status === 422 && path.endsWith('/labels')) return null; // 标签已存在
  if (!res.ok) throw new Error(`GitHub ${res.status} ${path}: ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}

async function notify(src, body) {
  const repo = process.env.GITHUB_REPOSITORY;
  const label = `watch:${src.id}`;
  for (const name of ['watch', label]) await gh(`/repos/${repo}/labels`, { method: 'POST', body: JSON.stringify({ name, color: 'd9480f' }) });
  const open = await gh(`/repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=1`);
  if (open.length) {
    await gh(`/repos/${repo}/issues/${open[0].number}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
    console.log(`  → 已追加到 issue #${open[0].number}`);
  } else {
    const issue = await gh(`/repos/${repo}/issues`, { method: 'POST', body: JSON.stringify({ title: `官方页面有变化：${src.name}`, body, labels: ['watch', label] }) });
    console.log(`  → 已开 issue #${issue.number}`);
  }
}

mkdirSync(SNAP, { recursive: true });
let changed = 0;
let failed = 0;
for (const src of sources) {
  let cur;
  try {
    cur = extract(await getHtml(src.url), src.start, src.end);
  } catch (e) {
    failed++;
    console.log(`✗ ${src.id}: 抓取失败（${e.message}）`);
    continue;
  }
  if (!cur.ok) console.log(`! ${src.id}: 没找到正文起始标记，按整页比较`);
  const file = join(SNAP, `${src.id}.txt`);
  if (!existsSync(file)) {
    if (dry) {
      console.log(`• ${src.id}: 还没有快照；截取到 ${cur.lines.length} 行，前 8 行：\n  ${cur.lines.slice(0, 8).join('\n  ')}`);
    } else {
      writeFileSync(file, `${cur.lines.join('\n')}\n`);
      console.log(`• ${src.id}: 首次运行，建立快照（${cur.lines.length} 行）`);
    }
    continue;
  }
  const prev = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const d = diffLines(prev, cur.lines);
  if (!d.added.length && !d.removed.length) {
    console.log(`✓ ${src.id}: 没有变化`);
    continue;
  }
  changed++;
  const text = formatDiff(d);
  console.log(`△ ${src.id}: 新增 ${d.added.length} 行，删除 ${d.removed.length} 行\n${text}\n`);
  if (dry) continue;
  writeFileSync(file, `${cur.lines.join('\n')}\n`);
  const body = [
    `[${src.name}](${src.url}) 的内容和上次检查相比有变化（新增 ${d.added.length} 行，删除 ${d.removed.length} 行）。`,
    cur.ok ? '' : '⚠ 没找到正文截取标记，页面可能改版了，下面是整页文字的变化。',
    '',
    fence(text),
    '',
    '请对照官方页面确认是否需要更新 `src/data/temporary/`、物种法规或地点数据。',
  ].join('\n');
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) await notify(src, body);
  else console.log('  （没有 GITHUB_TOKEN，跳过开 issue）');
}
console.log(`检查了 ${sources.length} 个页面：${changed} 个有变化，${failed} 个抓取失败。`);
if (failed === sources.length) process.exit(1);
```

- [ ] **Step 3: npm 脚本与本地验证**

Run: `npm pkg set scripts.watch="node scripts/watch-sources.mjs" && npm run watch -- --dry-run`
Expected: 4 个页面都打印"还没有快照；截取到 N 行"，前 8 行是正文（标题行开头），没有 `!` 警告。

Run: `npm run watch`
Expected: 4 个"首次运行，建立快照"；`.github/watch/` 下有 4 个 txt。

Run: `npm run watch -- --dry-run`
Expected: 4 个"没有变化"（证明没有易变内容导致误报）。若有误报，把误报的行模式加进 `VOLATILE` 并补单元测试。

- [ ] **Step 4: 工作流** `.github/workflows/watch.yml`

```yaml
# 每天检查官方公告页面是否变化，有变化就开 issue 提醒。
# 默认不运行：部署后在仓库 Settings → Secrets and variables → Actions → Variables 新建 WATCH_ENABLED=true 开启。
name: Watch official pages

on:
  schedule:
    - cron: '0 15 * * *' # 太平洋时间早上 7 点（夏令时 8 点）
  workflow_dispatch:

permissions:
  contents: write
  issues: write

concurrency:
  group: watch
  cancel-in-progress: false

jobs:
  watch:
    if: vars.WATCH_ENABLED == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - name: Check pages
        run: node scripts/watch-sources.mjs
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      - name: Commit snapshots
        run: |
          if [ -n "$(git status --porcelain .github/watch)" ]; then
            git config user.name "github-actions[bot]"
            git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
            git add .github/watch
            git commit -m "chore: update watch snapshots"
            git push
          fi
```

- [ ] **Step 5: 文档**

README.md：在"本地运行"命令列表加

```
npm run mpa      # 更新海洋保护区边界（CDFW 官方数据，一年一次）
npm run watch    # 检查官方公告页面有没有变化（加 -- --dry-run 只看不写）
```

在"部署到 GitHub Pages"后加一节：

```markdown
## 公告变化提醒（部署后开启）

`.github/workflows/watch.yml` 每天早上检查 CDFW 临时变更、CDFW 健康警告、CDFW 蟹笼限制、CDPH 贝类警告 4 个页面。内容一变就在仓库开 issue（同一页面已有未关闭的 issue 时追加评论），附上新增/删除的段落。它只提醒，不会自动改数据。

开启：仓库 **Settings → Secrets and variables → Actions → Variables → New repository variable**，名字 `WATCH_ENABLED`，值 `true`。也可以在 **Actions → Watch official pages → Run workflow** 手动跑一次。收到 issue 后对照官方页面更新 `src/data/`，处理完关掉 issue。
```

`docs/data-guide.md` 物种字段表加两行：

```markdown
| `category` | 大类：fish 鱼 / crab 蟹 / shrimp-lobster 虾/龙虾 / clam 蛤/牡蛎 / snail 螺/鲍/帽贝 / cephalopod 章鱼/鱿鱼 / urchin-cucumber 海胆/海参 / seaweed 海藻 / other 其他 |
| `fish_group` | 鱼的小类（只有鱼填，且必填）：groundfish 石斑/底栖鱼 / nearshore 鲈/石首/近岸鱼 / pelagic 金枪鱼/远洋鱼 / flatfish 比目鱼 / surfperch 海鲫 / shark-ray 鲨/鳐 / anadromous 鲑/鲟/条纹鲈 / baitfish 小型鱼 |
```

---

### Task 11: 全量验证

- [ ] **Step 1:** `npx vitest run` → 全部 PASS。
- [ ] **Step 2:** `npx astro build` → 成功，页面数 = 160 + 1（地图）。
- [ ] **Step 3:** `node scripts/check-links.mjs` → 只剩已知的 Marina del Rey 证书问题。
- [ ] **Step 4:** 无头 Chrome 截图：首页（分组、跳转条、筛选"蟹"后只剩蟹块）、Point Loma 地点表（分组行，桌面 + 390px）、地图 4 种网址参数（桌面 + 390px）。
- [ ] **Step 5:** `lsof -nP -iTCP -sTCP:LISTEN | grep node` → 只有 127.0.0.1。
- [ ] **Step 6:** 更新 spec 末尾"实现说明"（若实现与 spec 有出入）。
