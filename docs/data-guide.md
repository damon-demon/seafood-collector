# 数据填写指南

所有数据在 `src/data/`，YAML 格式。改完运行 `npm test` 校验格式和引用，`npm run build` 生成网站。
字段的权威定义在 [src/lib/schema.ts](../src/lib/schema.ts)，模板见 [california-mussel.yaml](../src/data/species/california-mussel.yaml)。

## 总原则
- 全中文，简洁、实用（像老钓友给新手的说明）。英文名、学名、地名、法规原文术语保留英文。
- **法规必须来自官方来源**（CDFW / CDPH / 联邦 NOAA），`sources` 填你实际查阅过的页面，`verified` 填核实日期。查不到或有疑问就在 `status_note` 写清楚"未能核实：……"，不要编。
- 尺寸写清楚量法（全长 total length / 叉长 fork length / 背甲长），单位用英寸并附厘米，如 `22 英寸（约 56 cm）全长`。
- 文件名 = id，小写短横线，如 `black-rockfish.yaml`。

## 物种（`species/<id>.yaml`）
| 字段 | 说明 |
|---|---|
| `name_zh` | 常用中文名（加州华人钓友习惯叫法优先，如 rockfish = 石斑） |
| `aliases` | 其他叫法（中英都可） |
| `category` | 大类：fish 鱼 / crab 蟹 / shrimp-lobster 虾/龙虾 / clam 蛤/牡蛎 / snail 螺/鲍/帽贝 / cephalopod 章鱼/鱿鱼 / urchin-cucumber 海胆/海参 / seaweed 海藻 / other 其他 |
| `fish_group` | 鱼的小类（只有鱼填，且必填）：groundfish 石斑/底栖鱼 / nearshore 鲈/石首/近岸鱼 / pelagic 金枪鱼/远洋鱼 / flatfish 比目鱼 / surfperch 海鲫 / shark-ray 鲨/鳐 / anadromous 鲑/鲟/条纹鲈 / baitfish 小型鱼 |
| `edibility` | 5 极品 · 4 美味 · 3 可食 · 2 一般 · 1 不建议或有毒 |
| `activities` | tidepool 赶海 / shore 岸钓 / boat 船钓 / dive 潜水（自由潜或水肺） |
| `summary` | 一句话：是什么、为什么值得抓 |
| `identification` | 外形识别要点 |
| `lookalikes` | 易混物种；如果对方也在本站，填 `species: <id>` |
| `habitat` | 栖息环境、水深 |
| `distribution.ca` | 加州出现的区域：norcal / bayarea / central / socal |
| `how_to` | methods 方法、gear 装备、best_time 最佳季节/潮汐/时段、tips 技巧 |
| `eating` | taste 口感、prep 处理、recipes 推荐做法（中式优先） |
| `safety.level` | low 无特别风险 / caution 需注意（刺、汞、寄生虫、偶发毒素）/ danger 可能致命或有固定禁食期 |
| `distribution.<州>` | 该州能找到它的区域 id（见 `states/<州>.yaml` 的 `regions`）。有分布或有该州法规的物种才会出现在该州页面 |
| `regulations.<州>` | 见下（每个州一份，格式相同） |

### 法规 `regulations.<州>`

共用文字（简介、识别、怎么抓、吃法）写成不针对某一州的说法；各州特有的说明写在这里的 `status_note`、`other`，或写进地点数据。

- `status`: open 可捕 / restricted 有特殊限制（部分区域关闭、子限额等）/ closed 全州禁捕
- `license`: 执照/报告卡/验证要求
- `min_size`, `bag_limit`: 文字描述，含与其他物种合计限额（如"与其他石斑类合计每日 10 条"）
- `seasons`: 按法规管理区写开放时段。管理区 id 见 `states/<州>.yaml` 的 `zones`（加州：`northern`、`mendocino`、`san-francisco`、`central`、`southern`）。
  - `zones` 省略 = 全州适用；`open: []` = 该范围全年关闭；跨年时段写 `{ from: "11-01", to: "06-30" }`。
  - 开放日期每年变化的（如龙虾"10 月第一个周六 ~ 3 月 15 日后第一个周三"），填**当前或即将到来的这一季**的具体日期，并在 `note` 写规则。
  - 有水深限制的（石斑类）写在 `note`，如"仅限 50 英寻以内"。
  - `activities`（可选）：该条目只针对某些活动，如石斑类季节只管船钓 → `activities: [boat]`；岸钓/潜水不受限时就不用为它们写条目。
  - `waters`（可选）：特殊水域专属规定，如旧金山湾 → `waters: [sf-bay]`（水域定义在 `states/ca.yaml` 的 `waters`）。地点在该水域时，专属条目优先于一般条目。
  - 管理区边界与本物种法规边界不一致时（如珍宝蟹以 Mendocino/Sonoma 县界划分），选最接近的管理区，并用 `area` 写清楚真实边界。
- `methods`: 允许/禁止的工具和方法（如"潜水只能徒手，不能用矛"）
- `no_eat_periods`（可选）：该州每年固定的卫生禁食期（MM-DD），如加州贻贝 `[{ from: "05-01", to: "10-31" }]`。季节条上显示为"可捕但禁食"。
- `other`: 其他要点（报告卡、MPA、带上岸要求等）

## 地点（`locations/<州>/<id>.yaml`）
| 字段 | 说明 |
|---|---|
| `region` / `zone` | 展示区域 id / 法规管理区 id |
| `waters` | （可选）所在特殊水域，如旧金山湾内的地点写 `[sf-bay]` |
| `kind` | beach 沙滩 / rocky-intertidal 礁石潮间带 / mudflat 泥滩 / pier 码头 / jetty 防波堤 / bay-shore 海湾岸边 / harbor 出船港口 / kelp-forest 海藻林 / dive-site 潜点 |
| `activities` | 该地点可做的活动 |
| `coords` | 十进制经纬度（用于 Google Maps 链接） |
| `species` | 能抓的物种：`{ id, activities, note }`，activities 是在这里用什么方式抓它；可选 `waters` 覆盖地点水域（如湾内港口出船到湾外抓蟹写 `waters: []`）；地点在禁采保护区内、只是告诉大家"这里能看到"的物种写 `no_take: true`（页面显示"保护区禁采"，不会出现在该物种的"在哪里"和地图筛选结果里） |
| `best_time` | 最佳季节、潮汐、时段 |
| `access` | 停车、步道、收费、开放时间 |
| `mpa.status` | none / nearby / partial / inside；`note` 写清边界，`url` 链接 CDFW 对应 MPA 页面 |
| `hazards` / `tips` | 危险（疯狗浪、离岸流、涨潮被困）/ 经验 |
| `tide_station` | `{ id, name, distance_km }` 最近的 NOAA 潮汐预报站。不用手填，`npm run tides` 自动写入；距离超过 25 km 会提示，可以手动换成更合适的站 |

## 易混物种配图
`lookalikes` 里：对方在本站就写 `species: <id>`（自动用它的图）；不在本站就写 `scientific: <学名>`，`npm run images` 会自动配 CC 授权图。

## 船家与航次（出船港口的 `operators`）
```yaml
operators:
  - name: Emeryville Sportfishing
    url: https://...            # 官网
    booking_url: https://...    # 订票页（可选）
    phone: "(510) 654-6040"     # 可选
    landing: 3310 Powell St, Emeryville   # 上船地点（可选）
    boats: [New Huck Finn, Sea Wolf]      # 可选
    trips:
      - type: full-day          # half-day / three-quarter / full-day / twilight / overnight / multi-day / specialty
        name: Rockfish & Lingcod
        depart: "06:00"
        duration: 约 10 小时
        targets: [black-rockfish, lingcod]   # 物种 id
        season: 4 月–12 月
        note: 可选说明
    note: 可选说明
```
不写价格（变化快），以官网/订票页为准。只收录能在官网或可靠来源确认仍在营业的船家。

## 临时法规变更（`temporary/<州>.yaml`）
有明确起止日期的临时规定（紧急关闭、开季推迟、禁用某种工具）。过了 `to` 日期自动失效，网站不再显示。
```yaml
state: ca
rules:
  - id: crab-trap-ban-2026-27          # 唯一 id
    title: 休闲蟹笼暂停使用
    species: [dungeness-crab, rock-crab]
    effect: restricted                  # closed 临时关闭 / restricted 临时限制（其他方式仍可）
    from: 2026-10-30
    to: 2027-01-01                      # 最后生效日（含）；省略 = 直到另行通知
    zones: [northern, mendocino, san-francisco, central]   # 可选，省略 = 全州
    activities: [boat, shore]           # 可选
    waters: [sf-bay]                    # 可选
    locations: [ca/clam-beach]          # 可选，只影响这些地点
    area: 俄勒冈州界至 Point Conception
    note: hoop net、蟹套索、徒手不受影响。
    sources: [{ title: ..., url: ... }]
    verified: 2026-12-14
```

## 州（`states/<州>.yaml`）

- `zones`：法规管理区（季节按它判断）；`regions`：页面上按地理分组用的区域，`zones` 列出该区域涉及的管理区；`waters`：有单独法规的特殊水域。
- `alerts`：顶部"官方公告"链接（全美视图会逐州列出）。
- `activities.<活动>`：该州这项活动的 `intro` 入门说明（全美活动页只显示第一段）、`rules`、`gear`、`sources`。
- `mpa`（可选）：地图上的保护区边界 —— `file`（`public/data/` 下的文件名，如 `mpa-or.geojson`）、`source`（如 ODFW）、`url`（保护区官方说明页）。边界文件由 `npm run mpa <州>` 生成，要素属性 `{ name, type, level, type_zh?, url?, ccr? }`，`level` 为 `no-take` / `limited` / `other`。
