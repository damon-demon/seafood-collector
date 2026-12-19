# 海获图鉴

美国沿海赶海 / 岸钓 / 船钓 / 潜水行程规划网站（中文）。目前只有加州。

- **物种**：图鉴卡片（可食程度、适用活动、今日是否开放、全年季节条），点进去看识别、地点、怎么抓、法规、食用、安全。
- **赶海 / 岸钓 / 船钓 / 潜水**：该活动的加州通用规定 + 按区域列出地点，每个地点能抓什么、MPA 情况、最佳时间。
- **潮汐**：赶海页显示各区域未来 30 天的负潮（标白天/夜间），地点页显示最近潮汐站的 7 天高低潮。浏览器直接读 NOAA 预报，不用维护。
- **船家与航次**：出船港口列出船家、半日/全日/多日航次和目标鱼（不含价格，以官网为准）。
- **临时法规**：有起止日期的临时关闭/限制（如珍宝蟹蟹笼禁令）会自动出现在首页、物种页、地点页，并影响"今日开放"判断；过期后自动消失。

> 法规仅供参考。出发前请以 [CDFW](https://wildlife.ca.gov/Fishing/Ocean/Regulations/Sport-Fishing) 和 [CDPH 贝毒警告](https://www.cdph.ca.gov/Programs/CEH/DRSEM/Pages/EMB/Shellfish/Shellfish-Advisories.aspx) 为准。

## 本地运行

需要 Node.js 22+。

```bash
npm install
npm run dev      # 打开 http://127.0.0.1:4321/
npm test         # 校验数据格式与引用 + 季节逻辑单测
npm run build    # 生成静态网站到 dist/
npm run links    # 检查数据里所有外部链接能否打开
npm run images   # 给还没有图片的物种（和易混物种）从 iNaturalist 找 CC 授权照片
npm run tides    # 给新地点自动分配最近的 NOAA 潮汐站（已有的不动）
npm run mpa      # 更新海洋保护区边界（CDFW 官方数据，一年一次）
npm run watch    # 检查官方公告页面有没有变化（加 -- --dry-run 只看不写）
```

## 改数据

数据都在 `src/data/`，YAML 格式，填写规范见 [docs/data-guide.md](docs/data-guide.md)。

| 目录 | 内容 |
|---|---|
| `states/ca.yaml` | 加州：法规管理区、区域、四项活动通用规定、外链 |
| `species/<id>.yaml` | 物种信息 + 各州法规 |
| `locations/ca/<id>.yaml` | 地点（出船港口另有 `operators` 船家与航次） |
| `temporary/ca.yaml` | 有起止日期的临时法规变更 |

新增地点后跑一次 `npm run tides`。改完 `npm test` 通过后 push，GitHub Actions 会自动重新部署。

季节判断支持三层：法规管理区（zones）→ 只针对某些活动的条目（如石斑季节只管船钓）→ 特殊水域（如旧金山湾）。详见数据指南。

## 部署到 GitHub Pages（第一次）

1. 在 GitHub 新建仓库（例如 `seafood-collector`），把本目录推上去（默认分支 `main`）。
2. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**。
3. 之后每次 push 到 `main` 都会自动测试、构建、发布到 `https://<用户名>.github.io/<仓库名>/`。
   网址路径从仓库名自动推断，不用改配置。

注意：GitHub Pages 网站是公开的，知道网址的人都能看到。

## 公告变化提醒（部署后开启）

`.github/workflows/watch.yml` 每天早上检查 CDFW 临时变更、CDFW 健康警告、CDFW 蟹笼限制、CDPH 贝类警告 4 个页面（列表在 `scripts/watch-sources.json`）。内容一变就在仓库开 issue（同一页面已有未关闭的 issue 时追加评论），附上新增/删除的段落。它只提醒，不会自动改数据。

开启（`WATCH_ENABLED` 不是现成的开关，要自己新建一个变量）：
1. 打开仓库 **Settings → Secrets and variables → Actions**（直达：`https://github.com/<用户名>/<仓库名>/settings/variables/actions`）。
2. 页面上方有 **Secrets** 和 **Variables** 两个标签，选 **Variables**（不是 Secrets）。
3. 点 **New repository variable**，Name 填 `WATCH_ENABLED`，Value 填 `true`，保存。
也可以在 **Actions → Watch official pages → Run workflow** 手动跑一次。收到 issue 后对照官方页面更新 `src/data/`，处理完关掉 issue。

快照存在 `.github/watch/`，由工作流自动提交。如果官方网站改版导致截取不到正文，issue 里会有 ⚠ 提示，这时改 `watch-sources.json` 里的 `start` / `end` 标记（页面文字里正文开头、结尾的那一行）。

## 扩展到其他州

1. 新建 `src/data/states/<州>.yaml`（管理区、区域、活动规定）。
2. 在物种文件里加 `distribution.<州>` 和 `regulations.<州>`。
3. 地点放在 `src/data/locations/<州>/`。
4. 页面目前固定显示加州（`src/lib/data.ts` 的 `CURRENT_STATE`），多州时再加州切换。
