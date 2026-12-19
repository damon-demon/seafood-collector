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
