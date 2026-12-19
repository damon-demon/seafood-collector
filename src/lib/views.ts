// 视图（全美 + 各州）相关的纯逻辑：不依赖 astro:content，可单测。
/** 全美视图 id；其余视图 id 就是州 id（states/<州>.yaml 的文件名） */
export const US = 'us';
export type View = string;

export interface SpeciesLike {
  distribution: Record<string, string[]>;
  regulations: Record<string, unknown>;
}

/** 物种是否属于某州：该州有分布区域，或有该州法规（如禁捕物种） */
export function inState(d: SpeciesLike, state: string): boolean {
  return (d.distribution[state]?.length ?? 0) > 0 || d.regulations[state] !== undefined;
}

/** 物种所在的州，按 states 的顺序 */
export function statesOf(d: SpeciesLike, states: string[]): string[] {
  return states.filter((s) => inState(d, s));
}

/** 地点 id 'ca/foo' 的最后一段 */
export const locationSlug = (id: string) => id.slice(id.indexOf('/') + 1);
/** 地点页路径（不含 base）：'ca/foo' -> 'ca/locations/foo/' */
export const locationPathOf = (id: string) => `${id.slice(0, id.indexOf('/'))}/locations/${locationSlug(id)}/`;

export type PageRef =
  | { kind: 'index' }
  | { kind: 'activity'; activity: string }
  | { kind: 'map' }
  | { kind: 'species'; id: string; states: string[] }
  | { kind: 'location'; id: string };

/** 切换视图时每个视图对应的页面（站内路径，不含 base） */
export function alternates(page: PageRef, states: string[]): Record<View, string> {
  const views = [US, ...states];
  const pick = (v: View): string => {
    switch (page.kind) {
      case 'index':
        return `${v}/`;
      case 'activity':
        return `${v}/${page.activity}/`;
      case 'map':
        return `${v}/map/`;
      case 'species':
        return v !== US && page.states.includes(v) ? `${v}/species/${page.id}/` : `${US}/species/${page.id}/`;
      case 'location': {
        const own = page.id.slice(0, page.id.indexOf('/'));
        if (v === US) return `${US}/map/?loc=${encodeURIComponent(page.id)}`;
        return v === own ? locationPathOf(page.id) : `${v}/`;
      }
    }
  };
  return Object.fromEntries(views.map((v) => [v, pick(v)]));
}

/** 旧网址（只有加州时的结构）对应的新网址；不认识的返回 undefined */
export function legacyTarget(path: string, caSpecies: (id: string) => boolean): string | undefined {
  const p = path.replace(/^\/+/, '');
  if (p === 'map/' || /^(tidepool|shore|boat|dive)\/$/.test(p)) return `ca/${p}`;
  let m = p.match(/^species\/([^/]+)\/$/);
  if (m) return `${caSpecies(m[1]) ? 'ca' : US}/species/${m[1]}/`;
  m = p.match(/^locations\/([^/]+\/[^/]+)\/$/);
  if (m) return locationPathOf(m[1]);
  return undefined;
}
