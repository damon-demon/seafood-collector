// 公告检查的纯函数：网页 → 文字行、按标记截取、行级差异。不做网络请求，便于测试。

const DROP = /<(script|style|noscript|svg|head|template)\b[^>]*>[\s\S]*?<\/\1>/gi;
const BREAK = /<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|td|th|section|article|ul|ol|table|dd|dt|header|footer|nav|main|aside)>/gi;
// 常见命名实体（官方页面里经度纬度、引号、破折号都用实体写）；先按原大小写查（&prime; ≠ &Prime;），再按小写查
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  deg: '°', prime: '′', Prime: '″', ordm: 'º', ordf: 'ª', sect: '§', para: '¶', copy: '©', reg: '®', trade: '™',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„', laquo: '«', raquo: '»',
  ndash: '–', mdash: '—', hellip: '…', middot: '·', bull: '•', times: '×', divide: '÷', plusmn: '±',
  frac12: '½', frac14: '¼', frac34: '¾', cent: '¢', pound: '£', euro: '€',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
};
const ZERO_WIDTH = /[\u200b-\u200d\ufeff]/g;
// 只改日期、不代表内容变化的行：「Page Last Updated」（CDPH）、「This webpage last updated: 12/16/2026」（ODA）、
// 「Regulation updates as of December 16, 2026」（ODFW，每周报告时常只改日期）
const VOLATILE = [/^page last updated/i, /^last updated/i, /^this webpage last updated/i, /^regulation updates as of /i, /^back to top$/i, /^-->$/];

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return NAMED[e] ?? NAMED[e.toLowerCase()] ?? m;
  });
}

/** 网页 → 非空文字行（已合并空白、去零宽字符） */
export function htmlToLines(html) {
  const text = decodeEntities(html.replace(DROP, ' ').replace(BREAK, '\n').replace(/<[^>]+>/g, ' '));
  return text
    .split('\n')
    .map((l) => l.replace(ZERO_WIDTH, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** 按起止标记截取正文（起始行包含在内，结束行不含），再去掉易变行；找不到起始标记时返回整页，ok=false */
export function extract(html, start, end) {
  const all = htmlToLines(html);
  let ok = true;
  let i = 0;
  if (start) {
    i = all.findIndex((l) => l === start || l.startsWith(start));
    if (i < 0) {
      ok = false;
      i = 0;
    }
  }
  let j = all.length;
  if (end && ok) {
    const k = all.findIndex((l, idx) => idx > i && (l === end || l.startsWith(end)));
    if (k > 0) j = k;
  }
  const lines = all.slice(i, j).filter((l) => !VOLATILE.some((r) => r.test(l)));
  return { lines, ok };
}

/** 行级差异（最长公共子序列） */
export function diffLines(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const added = [];
  const removed = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  while (i < n) removed.push(a[i++]);
  while (j < m) added.push(b[j++]);
  return { added, removed };
}

export function formatDiff({ added, removed }, limit = 6000) {
  const text = [...removed.map((l) => `- ${l}`), ...added.map((l) => `+ ${l}`)].join('\n');
  return text.length > limit ? `${text.slice(0, limit)}\n…（已截断）` : text;
}

/** 放进 Markdown 代码块；围栏比内容中最长的反引号串更长，防止内容跳出代码块 */
export function fence(text) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((s) => s.length));
  const f = '`'.repeat(Math.max(3, longest + 1));
  return `${f}\n${text}\n${f}`;
}
