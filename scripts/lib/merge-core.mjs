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

/** 合并"已有物种的修改版"时不动的字段：各州分布、法规、图片都以现有文件为准 */
export const EDIT_KEEP = ['distribution', 'regulations', 'image'];

/**
 * 把修改版的共用文字搬进现有物种文件：除 EDIT_KEEP 以外的顶层字段用修改版的，其余原样保留。
 * 这样别的州在这期间合并进来的法规不会被旧副本覆盖。
 * @param {string} currentText 现有物种 YAML
 * @param {string} editText 修改版 YAML
 */
export function mergeEditText(currentText, editText) {
  const doc = parseDocument(currentText);
  const edit = parseDocument(editText);
  const keys = (d) => (isMap(d.contents) ? d.contents.items.map((i) => String(i.key)) : []);
  for (const k of keys(edit)) if (!EDIT_KEEP.includes(k)) doc.set(k, edit.get(k, true));
  for (const k of keys(doc)) if (!EDIT_KEEP.includes(k) && !edit.has(k)) doc.delete(k);
  return doc.toString({ lineWidth: 0 });
}
