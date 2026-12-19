# 海获图鉴 v3 设计：按大类分组 · 地图 · 公告变化提醒

日期：2026-12-15。前序：v1/v2 见 `2026-12-11-seafood-collector-design.md`。

## 1. 按大类分组

### 分类体系（替换现有 `category`）
`category`（必填，按此顺序展示）：

| id | 中文 | 说明 |
|---|---|---|
| fish | 鱼 | 必须再填 `fish_group` |
| crab | 蟹 | 含沙蟹（mole crab） |
| shrimp-lobster | 虾/龙虾 | 龙虾、斑点虾、鬼虾 |
| clam | 蛤/牡蛎 | 所有双壳贝：蛤、贻贝、扇贝、牡蛎、竹蛏、象拔蚌 |
| snail | 螺/鲍/帽贝 | 腹足类 |
| cephalopod | 章鱼/鱿鱼 | |
| urchin-cucumber | 海胆/海参 | |
| seaweed | 海藻 | |
| other | 其他 | 海肠、鹅颈藤壶 |

`fish_group`（`category: fish` 时必填，其他类别不得填写；按此顺序展示）：

| id | 中文 | 现有成员 |
|---|---|---|
| groundfish | 石斑/底栖鱼 | 各种 rockfish、lingcod、cabezon、kelp greenling、California scorpionfish |
| nearshore | 鲈/石首/近岸鱼 | kelp bass、barred sand bass、white seabass、corbina、white croaker、sheephead、ocean whitefish、monkeyface prickleback |
| pelagic | 金枪鱼/远洋鱼 | albacore、bluefin、yellowfin、yellowtail、dorado、bonito、barracuda、Pacific/jack mackerel、cutlassfish |
| flatfish | 比目鱼 | California/Pacific halibut、sanddab、starry flounder |
| surfperch | 海鲫 | 5 种海鲫 |
| shark-ray | 鲨/鳐 | leopard、sevengill、thresher、bat ray |
| anadromous | 鲑/鲟/条纹鲈 | chinook、white sturgeon、striped bass |
| baitfish | 小型鱼 | herring、grunion、jacksmelt |

- schema 用 `superRefine` 强制 fish ⇔ fish_group。标签与顺序集中在 `src/lib/labels.ts`（`CATEGORY_ORDER`、`FISH_GROUP_ORDER`）。
- 86 个物种文件用一次性迁移脚本改写（crustacean 按物种拆到 crab / shrimp-lobster / other）。
- 修正：jacksmelt 的 `name_zh` 改为"大银汉鱼"（与 grunion 重名）。

### 物种页（首页）
- 一页到底：按大类分块（`<section>`，标题 `鱼 54`），鱼块内按小类分小节（`<h3>` + 网格）。块内排序沿用现有规则（禁捕最后 → 可食程度降序 → 中文名）。
- 跳转条：大类按钮（带数量），`position: sticky` 固定在顶部，点击跳到对应块。
- 筛选（搜索、活动、区域、可食、只看今天能抓）对全部块生效；筛选后更新各块/小节数量与跳转条数量，0 结果的块、小节、按钮隐藏。

### 地点页"能抓什么"
- 表格按同样顺序插入分组行（`鱼 · 石斑/底栖鱼`；非鱼类只显示大类名）。手机卡片布局显示同样的分组标题。

## 2. 地图（新增第 6 个标签"地图"，`/map/`）

### 技术
- Leaflet 1.9（npm 依赖，由 Astro 打包，不用 CDN）+ OpenStreetMap 标准瓦片，按 OSM 瓦片使用政策标注来源。
- 地点数据在构建时序列化成页面内 JSON（69 个点，体积小）；保护区边界是静态文件，地图加载后再异步读取。

### 布局
- 桌面：左侧筛选面板（约 320px）+ 右侧地图占满剩余高度。
- 手机：筛选面板默认收起在地图上方（点"筛选"展开/收起），地图占据其余高度。

### 筛选（与网址参数同步，可分享）
- 活动多选：`act=tidepool,shore`。
- 物种：下拉框（`<select>` + 按大类/小类的 `<optgroup>`，桌面可直接键入首字跳转），`sp=dungeness-crab`；只显示该物种出现的地点（地点物种表 + 船家航次目标）。
- 保护区图层开关：`mpa=0` 关闭（默认开）。
- 定位到某地点：`loc=ca/point-lobos`（居中并打开弹窗）。

### 地点标记
- 圆点，颜色按地点类型分 5 组：潮间带（rocky-intertidal）、沙滩/泥滩（beach、mudflat、bay-shore）、码头/防波堤（pier、jetty）、出船港口（harbor）、潜点（kelp-forest、dive-site）。图例在面板中。
- 弹窗：中文名、类型、活动标签、保护区标签、主要物种（最多 8 个，按可食程度；每个带今日状态圆点，复用 `status.ts` 的计算）、"详情"链接、"Google 导航"链接。选了物种时额外显示该物种在此地点的说明。

### 保护区边界
- 新脚本 `scripts/fetch-mpa.mjs`（`npm run mpa`）：查询 CDFW 要素服务 `biosds582_fpu/FeatureServer/0`（California Marine Protected Areas [ds582]，155 个区）。参数为 `outSR=4326`、`f=geojson`、`geometryPrecision=5`，用服务端 `maxAllowableOffset` 简化，只保留 NAME、Type、CCR。输出到 `public/data/mpa-ca.geojson`，提交进仓库，体积目标 < 1.5 MB。
- 样式：SMR、SMCA (No-Take)、Special Closure → 红色（全面禁采/禁入）；SMCA → 橙色；SMRMA、SMP → 灰色。
- 点开：名称、类型中文说明、法规条款（CCR）、CDFW 保护区页面链接（`https://wildlife.ca.gov/Conservation/Marine/MPAs`）。
- 读取失败时地图照常工作，面板里提示"保护区边界暂时无法显示"。

### 入口
- 4 个活动页："在地图上看" → `/map/?act=<活动>`。
- 物种页："地图上看哪里能抓" → `/map/?sp=<id>`。
- 地点页："在地图上看" → `/map/?loc=<id>`。

## 3. 公告变化自动提醒

### 配置 `scripts/watch-sources.json`
每项：`id`、`name`、`url`、`start` / `end`（正文截取的起止标记文本，可选）。初始 4 项：
- CDFW In-Season Ocean Fishing Regulation Changes（`/Fishing/Ocean/Regulations/Inseason`）
- CDFW Health Advisories and Closures（`/Fishing/Ocean/Health-Advisories`，汇总当前所有贝毒/蟹类关闭）
- CDFW Whale Safe Fisheries（`/Conservation/Marine/Whale-Safe-Fisheries`）
- CDPH Shellfish and Seafood Advisories（`/Programs/OPA/Pages/Shellfish-Advisories.aspx`，CDPH 新闻稿列表）

CDFW 综合新闻页话题太杂、误报多，改用 Health Advisories 页。

### 脚本 `scripts/watch-sources.mjs`
1. 逐个抓取（通用 User-Agent，超时 30 秒；失败只记录，不算变化）。
2. 提取正文：去掉 script/style/noscript/svg/head，标签转换行，去零宽字符、合并空白；先按 `start`/`end` 截取（找不到标记时用整页并在 issue 中注明"页面可能改版"），再去除易变行（"Page Last Updated"、"Back to top" 等）。抓取失败时（如证书链不完整）改用 curl 重试。
3. 与快照 `.github/watch/<id>.txt` 比较；按行算差异（新增 / 删除段落）。
4. 有变化：
   - `--dry-run`：打印差异，不写文件。
   - 正式运行：写入新快照；在 GitHub 上找带 `watch:<id>` 标签的未关闭 issue，有就追加评论，没有就新建 issue（标题"官方页面有变化：<name>"）。正文包含页面链接和截断到 6000 字的差异，差异放在代码块里。
5. 首次运行（没有快照）只建立快照，不开 issue。
- 纯函数（提取正文、差异计算）放在 `scripts/lib/watch-core.mjs`，用 vitest 测试。

### GitHub Actions `.github/workflows/watch.yml`
- 每天 15:00 UTC（太平洋时间早上 7 点 / 夏令时 8 点）运行，也可手动触发（`workflow_dispatch`）。
- `if: vars.WATCH_ENABLED == 'true'`：默认不运行，部署后在仓库 Settings → Variables 设为 `true` 开启。
- 权限只给 `contents: write`（提交快照）和 `issues: write`；使用 GitHub 自带的 `GITHUB_TOKEN`，不需要任何 secret。
- 快照有变化时用 bot 身份提交 `chore: update watch snapshots`。
- 抓取的网页内容只作为文本处理，不执行；写进 issue 前截断并放进代码块。

## 测试与验证
- 数据：fish ⇔ fish_group 校验；所有分类值合法。
- 地图：从地点生成地图 JSON 的函数有单元测试（物种筛选含航次目标）。
- 提醒：提取正文、差异计算、截断的单元测试；本地 `npm run watch -- --dry-run` 对真实页面跑一次。
- 全量：`npm test`、`astro build`、链接检查、桌面 + 手机截图（首页分组、地点表格、地图三种筛选）。

## 不做的（YAGNI）
- 首页不加"大类"下拉框（跳转条已经够用）。
- 地图不做聚合（cluster）：69 个点不需要。
- 不做自动改数据：提醒只通知，人工更新。

## 实现说明（与上文的出入）
- 保护区数据里除州级类型外还有联邦的 FMR（全面禁采）和 FMCA（部分允许），已加标签并归入对应颜色。
- 新增地点物种字段 `no_take: true`：Point Lobos、Fitzgerald、Cabrillo 潮池、Natural Bridges 这类全禁区里"能看到但不能抓"的物种，地点表显示"保护区禁采"，不进物种页"在哪里"和地图筛选结果。
- 保护区颜色改为更饱和的红（禁采）/ 黄（部分允许）/ 灰（其他），填充透明度 0.3–0.4，蓝色海面上才看得清；边界按约 10 m 简化（`maxAllowableOffset=0.0001`），文件 310 KB。
- CDPH 页面面包屑里也有 "Shellfish and Seafood Advisories"，起始标记改用正文第一句 "Please see below for recent news announcing seafood"。
- 提醒脚本在 issue 开成功后才更新该页面快照；开 issue 失败时任务报错，其他页面的快照照常提交，下次运行会补发提醒。
