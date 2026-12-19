// 数据结构定义（构建时和测试共用）。改字段时同时更新 docs/data-guide.md。
import { z } from 'astro/zod';

export const ACTIVITIES = ['tidepool', 'shore', 'boat', 'dive'] as const;
export const activity = z.enum(ACTIVITIES);
export const CATEGORIES = ['fish', 'crab', 'shrimp-lobster', 'clam', 'snail', 'cephalopod', 'urchin-cucumber', 'seaweed', 'other'] as const;
export const FISH_GROUPS = ['groundfish', 'nearshore', 'drum', 'reef', 'pelagic', 'flatfish', 'surfperch', 'shark-ray', 'anadromous', 'baitfish'] as const;
/** 海岸分组（切换菜单、全美页按它分组） */
export const COASTS = ['pacific', 'atlantic', 'gulf'] as const;
export type Category = (typeof CATEGORIES)[number];
export type FishGroup = (typeof FISH_GROUPS)[number];

const mmdd = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, '格式应为 MM-DD');
// Astro 的 YAML 解析器会把未加引号的 2026-12-11 解析成 Date，这里统一转回字符串
const isoDate = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '格式应为 YYYY-MM-DD'),
);
const source = z.object({ title: z.string(), url: z.url() });

export const period = z.object({ from: mmdd, to: mmdd });

export const imageSchema = z.object({ url: z.url(), credit: z.string(), license: z.string(), source_url: z.url() });

export const season = z.object({
  /** 适用的法规管理区 id（见 states/<州>.yaml 的 zones）；省略 = 全州 */
  zones: z.array(z.string()).optional(),
  /** 中文描述适用范围，如 "Point Arena 以北" */
  area: z.string().optional(),
  /** 只适用于这些活动（如石斑季节只管船钓）；省略 = 所有活动 */
  activities: z.array(activity).optional(),
  /** 只适用于这些特殊水域（如 sf-bay，见 states/<州>.yaml 的 waters）；省略 = 一般海岸。
   *  地点在该水域时，水域专属规定优先于一般规定。 */
  waters: z.array(z.string()).optional(),
  /** 开放时段；空数组 = 该范围全年关闭 */
  open: z.array(period),
  note: z.string().optional(),
});

export const stateRegulation = z.object({
  /** open = 可捕；restricted = 有特别限制（如只能部分区域/只能某方法）；closed = 禁捕 */
  status: z.enum(['open', 'restricted', 'closed']),
  status_note: z.string().optional(),
  license: z.string(),
  min_size: z.string().optional(),
  bag_limit: z.string().optional(),
  /** 省略 = 全年开放（status 不是 closed 时） */
  seasons: z.array(season).optional(),
  methods: z.string().optional(),
  other: z.array(z.string()).optional(),
  /** 该州卫生部门每年固定的禁食期（如加州贻贝 5/1–10/31 隔离期），MM-DD；季节条显示为"可捕但禁食" */
  no_eat_periods: z.array(period).optional(),
  sources: z.array(source).min(1),
  verified: isoDate,
});

export const speciesSchema = z.object({
  name_zh: z.string(),
  name_en: z.string(),
  scientific: z.string(),
  aliases: z.array(z.string()).optional(),
  category: z.enum(CATEGORIES),
  /** category 为 fish 时必填：鱼的小类 */
  fish_group: z.enum(FISH_GROUPS).optional(),
  /** 5 极品 · 4 美味 · 3 可食 · 2 一般 · 1 不建议/有毒 */
  edibility: z.number().int().min(1).max(5),
  edibility_note: z.string(),
  activities: z.array(activity).min(1),
  summary: z.string(),
  image: imageSchema.optional(),
  identification: z.string(),
  lookalikes: z
    .array(
      z.object({
        name: z.string(),
        /** 站内物种 id（有的话直接用它的图片和链接） */
        species: z.string().optional(),
        /** 站外物种的学名，用于自动配图 */
        scientific: z.string().optional(),
        image: imageSchema.optional(),
        note: z.string(),
      }),
    )
    .optional(),
  habitat: z.string(),
  /** 州 id -> 该州出现的区域 id */
  distribution: z.record(z.string(), z.array(z.string())),
  how_to: z.object({
    methods: z.string(),
    gear: z.string(),
    best_time: z.string(),
    tips: z.string().optional(),
  }),
  eating: z.object({
    taste: z.string(),
    prep: z.string(),
    recipes: z.array(z.string()),
  }),
  safety: z.object({
    level: z.enum(['low', 'caution', 'danger']),
    notes: z.array(z.string()),
    // 每年固定的禁食期按州不同，放在 regulations.<州>.no_eat_periods
  }),
  /** 州 id -> 法规 */
  regulations: z.record(z.string(), stateRegulation),
}).superRefine((s, ctx) => {
  if (s.category === 'fish' && !s.fish_group) ctx.addIssue({ code: 'custom', path: ['fish_group'], message: '鱼类必须填写 fish_group' });
  if (s.category !== 'fish' && s.fish_group) ctx.addIssue({ code: 'custom', path: ['fish_group'], message: '只有鱼类才能填写 fish_group' });
});

export const TRIP_TYPES = ['half-day', 'three-quarter', 'full-day', 'twilight', 'overnight', 'multi-day', 'specialty'] as const;

export const tripSchema = z.object({
  /** half-day 半日 / three-quarter 3/4 日 / full-day 全日 / twilight 黄昏或夜钓 / overnight 过夜 / multi-day 多日 / specialty 特别航次（如螃蟹+石斑组合） */
  type: z.enum(TRIP_TYPES),
  /** 航次名称，如 "Rockfish & Lingcod" */
  name: z.string().optional(),
  /** 出发时间，如 "06:00" */
  depart: z.string().optional(),
  /** 时长，如 "约 6 小时" */
  duration: z.string().optional(),
  /** 主要目标物种 id */
  targets: z.array(z.string()).min(1),
  season: z.string().optional(),
  note: z.string().optional(),
});

export const operatorSchema = z.object({
  name: z.string(),
  url: z.url(),
  booking_url: z.url().optional(),
  phone: z.string().optional(),
  /** 码头/上船地点 */
  landing: z.string().optional(),
  boats: z.array(z.string()).optional(),
  trips: z.array(tripSchema).min(1),
  note: z.string().optional(),
});

export const locationSchema = z.object({
  state: z.string(),
  region: z.string(),
  /** 法规管理区 id，用于判断季节 */
  zone: z.string(),
  /** 所在特殊水域 id（如 sf-bay），有水域专属规定时用 */
  waters: z.array(z.string()).optional(),
  name_zh: z.string(),
  name_en: z.string(),
  kind: z.enum(['beach', 'rocky-intertidal', 'mudflat', 'pier', 'jetty', 'bay-shore', 'harbor', 'kelp-forest', 'dive-site']),
  activities: z.array(activity).min(1),
  coords: z.object({ lat: z.number(), lng: z.number() }),
  summary: z.string(),
  species: z
    .array(
      z.object({
        id: z.string(),
        activities: z.array(activity).min(1),
        note: z.string().optional(),
        /** 覆盖地点的 waters（如湾内港口出海到湾外抓蟹：waters: []） */
        waters: z.array(z.string()).optional(),
        /** 此地（保护区内）禁采，只作提醒、指向附近合法地点 */
        no_take: z.boolean().optional(),
      }),
    )
    .min(1),
  best_time: z.string(),
  access: z.string(),
  mpa: z.object({
    /** none = 不在保护区；nearby = 附近有保护区；partial = 部分区域在保护区；inside = 整体在保护区（基本禁捕） */
    status: z.enum(['none', 'nearby', 'partial', 'inside']),
    note: z.string(),
    url: z.url().optional(),
  }),
  hazards: z.array(z.string()).optional(),
  tips: z.array(z.string()).optional(),
  /** 最近的 NOAA 潮汐预报站（scripts/assign-tide-stations.mjs 自动填） */
  tide_station: z.object({ id: z.string(), name: z.string(), distance_km: z.number() }).optional(),
  /** 出船港口的船家与航次 */
  operators: z.array(operatorSchema).optional(),
  sources: z.array(source).min(1),
  verified: isoDate,
});

const activityGuide = z.object({
  intro: z.string(),
  rules: z.array(z.string()),
  gear: z.array(z.string()).optional(),
  sources: z.array(source).min(1),
});

export const stateSchema = z.object({
  name_zh: z.string(),
  name_en: z.string(),
  /** 所在海岸；佛罗里达两边都有，归 atlantic */
  coast: z.enum(COASTS),
  /** 排序：同一海岸内由北到南（太平洋：阿拉斯加 → 加州 → 夏威夷） */
  order: z.number(),
  agency: z.object({ name: z.string(), url: z.url() }),
  license_summary: z.string(),
  zones: z
    .array(
      z.object({
        id: z.string(),
        name_zh: z.string(),
        /** 季节图上的短标签（名字长的州用，如华盛顿 "8-1 区"） */
        short_zh: z.string().optional(),
        name_en: z.string(),
        range: z.string(),
      }),
    )
    .min(1),
  /** IANA 时区，用于潮汐与日出日落显示 */
  timezone: z.string().default('America/Los_Angeles'),
  regions: z
    .array(
      z.object({
        id: z.string(),
        name_zh: z.string(),
        description: z.string(),
        zones: z.array(z.string()),
        /** 赶海页"未来负潮"使用的代表性 NOAA 潮汐站 */
        tide_station: z.object({ id: z.string(), name: z.string(), lat: z.number(), lng: z.number() }).optional(),
      }),
    )
    .min(1),
  /** 有单独法规的特殊水域（如旧金山湾） */
  waters: z
    .array(
      z.object({
        id: z.string(),
        name_zh: z.string(),
        /** 季节图上的短标签 */
        short_zh: z.string().optional(),
        zone: z.string(),
        description: z.string(),
      }),
    )
    .optional(),
  alerts: z.array(z.object({ title: z.string(), url: z.url(), note: z.string() })),
  activities: z.object({ tidepool: activityGuide, shore: activityGuide, boat: activityGuide, dive: activityGuide }),
  /** 地图上的海洋保护区边界：public/data/<file>；没有可靠数据的州不写 */
  mpa: z
    .object({
      file: z.string().regex(/^mpa-[a-z]+\.geojson$/),
      /** 数据来源（地图署名、说明里用），如 CDFW */
      source: z.string(),
      /** 保护区官方说明页 */
      url: z.url(),
    })
    .optional(),
  verified: isoDate,
});

/** 临时法规变更（有明确起止日期；过期自动失效） */
export const tempRuleSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** 受影响的物种 id */
  species: z.array(z.string()).min(1),
  /** closed = 临时关闭（禁止捕捞/持有）；restricted = 临时限制（如禁用蟹笼，其他方式仍可） */
  effect: z.enum(['closed', 'restricted']),
  from: isoDate,
  /** 最后生效日（含）；省略 = 直到另行通知 */
  to: isoDate.optional(),
  zones: z.array(z.string()).optional(),
  activities: z.array(activity).optional(),
  waters: z.array(z.string()).optional(),
  /** 只影响这些地点（地点 id，如 ca/clam-beach） */
  locations: z.array(z.string()).optional(),
  /** 中文描述真实范围 */
  area: z.string(),
  note: z.string(),
  sources: z.array(source).min(1),
  verified: isoDate,
});

export const temporarySchema = z.object({
  state: z.string(),
  rules: z.array(tempRuleSchema),
});

export type TempRule = z.infer<typeof tempRuleSchema>;
export type Trip = z.infer<typeof tripSchema>;
export type Operator = z.infer<typeof operatorSchema>;
export type Species = z.infer<typeof speciesSchema>;
export type Location = z.infer<typeof locationSchema>;
export type StateInfo = z.infer<typeof stateSchema>;
export type StateRegulation = z.infer<typeof stateRegulation>;
export type Season = z.infer<typeof season>;
export type Period = z.infer<typeof period>;
export type Activity = (typeof ACTIVITIES)[number];
