# 多州支持 + 俄勒冈、华盛顿 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 网站支持加州、俄勒冈、华盛顿三个州（每州一套页面）和"全美"视图，并补齐俄勒冈、华盛顿的精选数据。

**Architecture:** 页面主体移到 `src/views/*.astro`（接收 `state` 参数），`src/pages/[state]/…` 和 `src/pages/us/…` 只负责生成路由；旧网址改成跳转页。纯逻辑（视图包含哪些物种、切换时的对应网址、多州季节数据）放在 `src/lib/views.ts` 并单测。数据由 4 个后台助手并行整理：州文件、地点、临时规定直接写进 `src/data/`；物种法规写进 `staging/<州>/`，最后用 `scripts/merge-state-data.mjs` 合并进物种文件，避免多人同时改同一个物种文件。

**Tech Stack:** Astro 7 静态站、Zod 4（`astro/zod`）、vitest 4、yaml（`parseDocument` 原地编辑）、Leaflet、Node 25 本地脚本（可直接 import `.ts`）。

## Global Constraints

- 视图 id：`ca`、`or`、`wa`、`us`；州 id 来自 `src/data/states/*.yaml` 的文件名。
- 网址：`/<州>/`、`/<州>/{tidepool,shore,boat,dive,map}/`、`/<州>/species/<id>/`、`/<州>/locations/<slug>/`；`/us/` 下同名页面（无 locations）。
- 旧网址保留为跳转页，保留查询参数和 `#`。
- 所有对外请求 User-Agent 用 `seafood-collector-static-site/1.0`；不得关闭 TLS 证书校验；下载的网页放在各自新建的临时目录，读它们的 Python 用 `-I`。
- 开发服务器只绑 127.0.0.1。
- 内容为中文；法规必须附官方来源和 `verified` 日期；查不到的写明"未能核实"，不得编造。
- 不提交价格；船家只列主要港口。
- 后台助手不得运行 git 命令；只写各自负责的文件。

## 文件结构

| 文件 | 职责 |
|---|---|
| `src/lib/views.ts`（新） | 视图常量、某州包含哪些物种、地点网址、切换对应网址 |
| `src/lib/data.ts` | 去掉 `CURRENT_STATE` 默认值；按州取物种、地点、临时规定；多州季节数据 |
| `src/scripts/status.ts` | 支持多州季节数据（徽章按 `data-sd` 选州）；全美卡片取各州最好状态 |
| `src/layouts/Base.astro` | `view` 参数、州切换菜单、按州的官方链接和页脚、记住上次视图 |
| `src/views/{SpeciesIndex,ActivityView,SpeciesDetail,LocationDetail,MapView,SpeciesOverview}.astro`（新，从原页面移来） | 页面主体 |
| `src/pages/[state]/…`、`src/pages/us/…`（新） | 路由 |
| `src/pages/{index,tidepool,shore,boat,dive,map}.astro`、`src/pages/species/[id].astro`、`src/pages/locations/[...id].astro` | 改为跳转页（根网址为视图选择 + 自动跳转） |
| `src/components/Redirect.astro`（新） | 跳转页模板 |
| `scripts/lib/merge-core.mjs`、`scripts/merge-state-data.mjs`（新） | 合并、检查 `staging/<州>/` 里的物种法规 |
| `scripts/fetch-mpa.mjs`、`scripts/watch-sources.*` | 按州（助手 D） |

---

### Task 1: 合并工具（先做，助手要用它自查）

**Files:** Create `scripts/lib/merge-core.mjs`、`scripts/merge-state-data.mjs`、`tests/merge-core.test.ts`；Modify `.gitignore`（加 `staging/`）

**Interfaces:**
- Produces: `mergeSpeciesText(text: string, state: string, staged: { distribution?: string[]; regulations?: object }): string` —— 在物种 YAML 文本里设置 `distribution.<state>` 和 `regulations.<state>`，保留原有注释和顺序。
- CLI：`node scripts/merge-state-data.mjs --check <州>`（只检查）、`node scripts/merge-state-data.mjs <州>`（合并）。检查项：staging 文件能用 `stateRegulation` 校验；`distribution` 的区域、`seasons.zones` 的管理区存在于 `states/<州>.yaml`；物种文件存在；`locations/<州>/*.yaml` 引用的每个物种在 staging（或物种文件已有的 `distribution.<州>`）里包含该地点的 region。

- [ ] Step 1: 写测试 `tests/merge-core.test.ts`：对一段带注释的物种 YAML 合并 `or`，断言 `parse` 后 `distribution.or`、`regulations.or.status` 正确，原注释仍在，`distribution.ca` 不变；再次合并覆盖旧值。
- [ ] Step 2: 实现 `merge-core.mjs`（`parseDocument` + `doc.setIn` + `toString({ lineWidth: 0 })`）和 CLI（CLI 直接 `import '../src/lib/schema.ts'` 做校验）。
- [ ] Step 3: `npx vitest run tests/merge-core.test.ts` 通过；对空 staging 跑 `--check or` 报"没有 staging 文件"。
- [ ] Step 4: 提交。

### Task 2: 派出 4 个后台数据助手（见文末"助手任务书"）

- [ ] 助手 A：新物种基础内容 + 共用文字去加州化 + 图片。
- [ ] 助手 B：俄勒冈（州文件、地点、临时规定、staging 法规）。
- [ ] 助手 C：华盛顿（同上）。
- [ ] 助手 D：俄勒冈/华盛顿保护区边界 + 公告提醒页面。

### Task 3: `src/lib/views.ts` + 测试

**Interfaces（Produces）：**

```ts
export const US = 'us';
export type View = string; // 'us' 或州 id
export interface SpeciesLike { distribution: Record<string, string[]>; regulations: Record<string, unknown> }
export function inState(d: SpeciesLike, state: string): boolean; // distribution[state] 非空 或 regulations[state] 存在
export function statesOf(d: SpeciesLike, states: string[]): string[]; // 按给定顺序
export function locationSlug(id: string): string; // 'ca/foo' -> 'foo'
export function locationPathOf(id: string): string; // 'ca/foo' -> 'ca/locations/foo/'
export type PageRef =
  | { kind: 'index' } | { kind: 'activity'; activity: string } | { kind: 'map' }
  | { kind: 'species'; id: string; states: string[] } | { kind: 'location'; id: string };
export function alternates(page: PageRef, states: string[]): Record<View, string>; // 视图 -> 站内路径（不含 base）
```

规则：index/activity/map 对应同类页面；species：州在 `states` 里 → `<州>/species/<id>/`，否则 `us/species/<id>/`，`us` → `us/species/<id>/`；location：本州 → 自身，其他州 → `<州>/`，`us` → `us/map/?loc=<id>`。

- [ ] Step 1: 写 `tests/views.test.ts` 覆盖以上规则。
- [ ] Step 2: 实现，测试通过，提交。

### Task 4: 数据层按州

**Files:** Modify `src/lib/data.ts`、`src/lib/schema.ts`、`src/data/species/california-mussel.yaml`、`tests/data.test.ts`

- `getState(id)`、`getTempRules(state)`、`getLocations(state)` 必须传州；新增 `getStateIds()`（states 集合 id 排序：ca、or、wa 按文件名）；`getSpeciesFor(state)`（`inState` 过滤 + 原排序，禁捕按该州）；`getAllSpecies()` 保留（全美用，禁捕按"所有州都禁"）。
- `locationPath(l)` 改为 `locationPathOf(l.id)`。
- `buildSeasonData(species, zones, { state, tz, rules })` 的 `state` 必填。
- 禁食期按州：`stateRegulation` 加 `no_eat_periods`；`california-mussel` 的 `safety.no_eat_periods` 移到 `regulations.ca.no_eat_periods`；`safety.no_eat_periods` 字段删除；`seasonSegments`/季节数据改用 `reg.no_eat_periods`。
- [ ] 改完 `npx vitest run` 全过（数据测试里的禁食期相关断言同步改），提交。

### Task 5: 浏览器端多州季节数据

**Files:** Modify `src/scripts/status.ts`、`src/scripts/map.ts`；Test `tests/status.test.ts`

- `season-data` 可以是单州 `SeasonData`，或 `{ states: Record<州, SeasonData> }`。
- 导出 `pickSeason(raw, state?: string): SeasonData | undefined`；`applyToday` 对每个 `[data-status]` 用 `b.dataset.sd` 选州。
- 带 `data-keep` 的徽章只改 `data-state` 和 `title`，不改文字（全美卡片上的"加/俄/华"）。
- 导出 `bestState(states: string[]): string`（顺序 open > partial > noeat > tempclosed > closed > banned > unknown）；`[data-card][data-multi]` 的 `data-today` 取其中最好的。
- [ ] 测试 `pickSeason`、`bestState`；`npx vitest run` 通过；提交。

### Task 6: 各州路由 + Base 切换菜单

**Files:** Create `src/views/*.astro`、`src/pages/[state]/index.astro`、`[state]/[activity].astro`、`[state]/map.astro`、`[state]/species/[id].astro`、`[state]/locations/[slug].astro`；Modify `src/layouts/Base.astro`、`src/components/{SpeciesCard,ActivityPage→views/ActivityView,TempRules?}.astro`

- 原 `pages/index.astro`、`ActivityPage.astro`、`species/[id].astro`、`locations/[...id].astro`、`map.astro` 的主体移到 `src/views/`，加 `state` 参数，所有 `CURRENT_STATE`、`getState()`、`href('species/…')` 改为按州。
- `[state]` 路由 `getStaticPaths` 用 `getStateIds()`；物种详情只为 `inState` 的物种生成；地点详情 `slug = locationSlug(id)`。
- Base：`view`、`alternates` 参数；`<details class="state-switch">` 列出 全美 / 各州（`state.name_zh`）；页面加载时 `localStorage['sc-view'] = view`；顶部官方链接、页脚按视图（全美列出各州主管机构）。
- 物种详情页加跨州提示行（`statesOf` 去掉本州）+ "各州对照 →"。
- [ ] 构建通过，`/ca/` 下页面与原来一致（截图对比首页、物种页、地点页、地图），提交。

### Task 7: 旧网址跳转 + 根网址

- `Redirect.astro`：`<meta http-equiv="refresh">` + `location.replace(目标 + location.search + location.hash)` + 可点链接；`<meta name="robots" content="noindex">`。
- 根 `/`：读 `localStorage['sc-view']`（合法值才用）跳转，默认 `/ca/`；无 JS 时显示四个入口。
- [ ] 构建后检查 `dist/species/lingcod/index.html`、`dist/map/index.html`、`dist/locations/ca/point-loma-san-diego/index.html` 指向正确；浏览器打开 `/map/?sp=dungeness-crab` 落到 `/ca/map/?sp=dungeness-crab`；提交。

### Task 8: 全美视图

- `us/index.astro`：全部物种；卡片 `data-regions` 放所在州 id，筛选下拉标题改"州"；卡片状态区换成各州小标签 `<span class="st-chip" data-status={id} data-sd={州} data-keep>加</span>`，卡片 `data-multi`；季节条不显示（各州不同）。
- `us/species/[id].astro`：共用内容 + 各州对照表（今天状态徽章 `data-sd`、法规状态、最小尺寸、每日限额、地点数、链接）。
- `us/[activity].astro`：按州分段，每段该州入门说明首段 + "完整规定 →"，再按区域列地点。
- `us/map.astro`：所有州的地点 + 所有有配置的保护区边界。
- [ ] 截图检查，提交。

### Task 9: 地图按州 + 多州

- `buildMapSpots` 的 spot 加 `state` 字段；地点网址用 `locationPathOf`。
- 地图负载：`mpa: { url, label }[]`（来自各州 `states/<州>.yaml` 的 `mpa` 配置），没有配置则隐藏保护区开关；`map.ts` 依次加载多个文件；弹窗类型名用 `MPA_TYPE_LABEL[type] ?? type_zh ?? type`，链接用 `properties.url ?? CDFW 默认`；分级优先用 `properties.level`，没有再用 `mpaClass(type)`。
- `states` schema 加可选 `mpa: { file, source, url }`；`ca.yaml` 加加州配置。
- [ ] `tests/mapdata.test.ts` 补 `state` 字段与 `level` 优先；截图；提交。

### Task 10: 合并数据、补齐脚本与文档

- [ ] 助手全部完成后：`node scripts/merge-state-data.mjs --check or|wa` 无错 → 合并 → 删除 `staging/`。
- [ ] `npm run tides`（新地点潮汐站）、`npm run images`（新物种图片，助手 A 已跑过则跳过）。
- [ ] 把助手 D 给出的 `mpa` 配置写进 `states/or.yaml`、`wa.yaml`。
- [ ] `scripts/assign-tide-stations.mjs`、`check-links.mjs`、`fetch-images.mjs` 确认对多州目录可用。
- [ ] README（多州结构、加新州步骤、全美视图）、`docs/data-guide.md`（`no_eat_periods` 移到法规、`mpa` 配置、staging 合并流程）。
- [ ] 提交。

### Task 11: 全量验证

- [ ] `npx vitest run` 全过；`npx astro build` 成功（页面数 = 三州页面 + 全美 + 跳转页）。
- [ ] `node scripts/check-links.mjs`：新增链接无失效（已知的 Marina del Rey 除外）。
- [ ] `node scripts/watch-sources.mjs --dry-run`：新页面截取到正文。
- [ ] 截图：`/ca/`、`/or/`、`/wa/`、`/us/` 的物种页、物种详情、地图、地点页、活动页（桌面 + 390px），跳转页。
- [ ] `lsof` 确认开发服务器只在 127.0.0.1。
- [ ] 更新 spec 末尾"实现说明"。

---

## 助手任务书（Task 2 用）

共同要求（每个助手都要遵守）：见 Global Constraints；只写自己负责的路径；不运行 git；不改 `src/` 下代码文件；工作完成后汇报：新建/修改的文件清单、查不到或有疑问的点、需要我决定的事。

新物种 id（助手 A 创建，B/C 可直接引用）：`manila-clam`、`purple-varnish-clam`、`softshell-clam`、`heart-cockle`、`bay-mussel`、`coho-salmon`、`pink-salmon`、`surf-smelt`、`giant-red-sea-cucumber`、`green-sea-urchin`、`coonstripe-shrimp`。已有物种可直接引用（`ls src/data/species`）。需要名单外的新物种时写进 `staging/<州>/_requests.md`，不要自己建物种文件。

所有数据先写进 `staging/`（见 `scripts/merge-state-data.mjs` 开头的目录说明：`staging/species/`、`staging/species-edits/`、`staging/<州>/{state.yaml,temporary.yaml,locations/,species/}`），合并时再拷进 `src/data/`，避免写到一半弄坏构建。物种法规格式：`staging/<州>/species/<物种id>.yaml`，内容 `distribution: [区域id…]` 和 `regulations:`（结构同物种文件里 `regulations.ca`，见 `src/lib/schema.ts` 的 `stateRegulation`；可用 `no_eat_periods`）。自查：`node scripts/merge-state-data.mjs --check <州>` 和 `npx vitest run tests/data.test.ts`（地点、州文件校验；分布一致性在合并前会报错，以 `--check` 为准）。
