// 把某州的物种法规（staging/<州>/species/<id>.yaml）合并进物种文件：只改 distribution.<州> 和 regulations.<州>，
// 其余内容、注释、顺序都不动。
import { isMap, isSeq, parseDocument } from 'yaml';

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
    // 原来是空的 {} 时换成多行写法
    if (!isMap(node) || node.flow) {
      const fresh = doc.createNode(isMap(node) ? node.toJSON() : {});
      fresh.flow = false;
      doc.set(key, fresh);
    }
    const value = doc.createNode(staged[key]);
    // 分布区域写成一行 [a, b]，和已有文件一致
    if (key === 'distribution' && isSeq(value)) value.flow = true;
    doc.setIn([key, state], value);
  }
  return doc.toString({ lineWidth: 0 });
}
