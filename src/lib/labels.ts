import type { Activity, Category, FishGroup } from './schema';

export const ACTIVITY_LABEL: Record<Activity, string> = {
  tidepool: '赶海',
  shore: '岸钓',
  boat: '船钓',
  dive: '潜水',
};

export const ACTIVITY_PATH: Record<Activity, string> = {
  tidepool: 'tidepool/',
  shore: 'shore/',
  boat: 'boat/',
  dive: 'dive/',
};

export const EDIBILITY_LABEL: Record<number, string> = {
  5: '极品',
  4: '美味',
  3: '可食',
  2: '一般',
  1: '不建议',
};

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
  groundfish: '石斑/鳕鱼/底栖鱼',
  nearshore: '鲈/近岸鱼',
  drum: '石首鱼（红鼓、海鳟等）',
  reef: '暖水礁鱼（笛鲷、石斑鱼等）',
  pelagic: '金枪鱼/远洋鱼',
  flatfish: '比目鱼',
  surfperch: '海鲫',
  'shark-ray': '鲨/鳐',
  anadromous: '鲑/鲟/条纹鲈',
  baitfish: '小型鱼',
};

export const KIND_LABEL: Record<string, string> = {
  beach: '沙滩',
  'rocky-intertidal': '礁石潮间带',
  mudflat: '泥滩',
  pier: '码头',
  jetty: '防波堤',
  'bay-shore': '海湾岸边',
  harbor: '出船港口',
  'kelp-forest': '海藻林',
  'dive-site': '潜点',
};

export const MPA_LABEL: Record<string, string> = {
  none: '不在保护区',
  nearby: '附近有保护区',
  partial: '部分在保护区',
  inside: '保护区内',
};

export const SAFETY_LABEL: Record<string, string> = {
  low: '无特别风险',
  caution: '需注意',
  danger: '高风险',
};

export const REG_STATUS_LABEL: Record<string, string> = {
  open: '可捕',
  restricted: '有特殊限制',
  closed: '全州关闭',
};

export const TRIP_LABEL: Record<string, string> = {
  'half-day': '半日',
  'three-quarter': '3/4 日',
  'full-day': '全日',
  twilight: '黄昏/夜钓',
  overnight: '过夜',
  'multi-day': '多日',
  specialty: '特别航次',
};

/** CDFW 保护区类型（ds582 的 Type 字段） */
export const MPA_TYPE_LABEL: Record<string, string> = {
  SMR: '州立海洋保护区（SMR）：全面禁采',
  'SMCA (No-Take)': '州立海洋保育区（禁采）',
  SMCA: '州立海洋保育区（SMCA）：部分允许，见规定',
  SMRMA: '州立海洋休闲管理区（SMRMA）',
  SMP: '州立海洋公园（SMP）',
  'Special Closure': '特别关闭区：禁止进入',
  FMR: '联邦海洋保护区（FMR）：全面禁采',
  FMCA: '联邦海洋保育区（FMCA）：部分允许，见规定',
};

/** 地图圆点按地点类型分组 */
export const MARKER_GROUP_LABEL: Record<string, string> = {
  intertidal: '礁石潮间带',
  sand: '沙滩 / 泥滩 / 海湾岸边',
  pier: '码头 / 防波堤',
  harbor: '出船港口',
  dive: '潜点 / 海藻林',
};

export const COAST_LABEL: Record<string, string> = { pacific: '太平洋沿岸', atlantic: '大西洋沿岸', gulf: '墨西哥湾沿岸' };
