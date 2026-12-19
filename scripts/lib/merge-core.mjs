// 把某州的物种法规（staging/<州>/species/<id>.yaml）合并进物种文件：只改 distribution.<州> 和 regulations.<州>，
// 其余内容、注释、顺序都不动。
import { isMap, parseDocument } from 'yaml';

/**
 * @param {string} text 物种 YAML 原文
 * @param {string} state 州 id
 * @param {{ distribution?: string[], regulations?: object }} staged
 * @returns {string}
 */
export function mergeSpeciesText(text, state, staged) {
  const doc = parseDocument(text);
  for (const key of ['distribution', 'regulations']) {
    if (staged[key] === undefined) continue;
    const node = doc.get(key, true);
    if (!isMap(node)) doc.set(key, doc.createNode({}));
    doc.setIn([key, state], doc.createNode(staged[key]));
  }
  return doc.toString({ lineWidth: 0 });
}
