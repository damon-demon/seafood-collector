import { describe, expect, it } from 'vitest';
// @ts-expect-error 纯 JS 模块，无类型声明
import { diffLines, extract, fence, formatDiff, htmlToLines } from '../scripts/lib/watch-core.mjs';

const page = `<html><head><title>x</title><script>var a=1</script></head><body>
<nav>Home</nav><h1>Title Here</h1><p>First&nbsp;para &amp; more\u200b</p><ul><li>Item A</li><li>Item B</li></ul>
<p>Page Last Updated : 12/14/2026</p><p>Back to top</p><footer>About CDFW</footer></body></html>`;

describe('htmlToLines', () => {
  it('去掉脚本、标签、实体和零宽字符', () => {
    const lines = htmlToLines(page);
    expect(lines).toContain('First para & more');
    expect(lines).toContain('Item A');
    expect(lines.join(' ')).not.toContain('var a');
  });

  it('解码经纬度、引号、破折号等命名实体（CDFW 页面常用）', () => {
    const lines = htmlToLines('<p>40&deg; 10&rsquo; N. &ndash; 34&deg;27&prime; &ldquo;hoop&rdquo; 5&Prime; &bogus;</p>');
    expect(lines).toEqual(['40° 10’ N. – 34°27′ “hoop” 5″ &bogus;']);
  });
});

describe('extract', () => {
  it('按起止标记截取并去掉易变行', () => {
    const r = extract(page, 'Title Here', 'About CDFW');
    expect(r.ok).toBe(true);
    expect(r.lines).toEqual(['Title Here', 'First para & more', 'Item A', 'Item B']);
  });
  it('去掉 ODA、ODFW 页面里只改日期的行（起始标记行本身也可以是易变行）', () => {
    const html = `<nav>Regulation Updates</nav><h2>Regulation updates as of December 16, 2026</h2>
<p>Mussels: OPEN coastwide</p><p>This webpage last updated: 12/16/2026</p><p>Razor clams: CLOSED</p><footer>Sign up</footer>`;
    const r = extract(html, 'Regulation updates as of', 'Sign up');
    expect(r.ok).toBe(true);
    expect(r.lines).toEqual(['Mussels: OPEN coastwide', 'Razor clams: CLOSED']);
  });
  it('找不到标记时返回整页并标记 ok=false', () => {
    const r = extract(page, 'Nope', 'About CDFW');
    expect(r.ok).toBe(false);
    expect(r.lines).toContain('Home');
  });
});

describe('diffLines', () => {
  it('找出新增和删除的行', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'c', 'd'])).toEqual({ added: ['d'], removed: ['b'] });
    expect(diffLines(['a'], ['a'])).toEqual({ added: [], removed: [] });
  });
});

describe('formatDiff / fence', () => {
  it('截断过长的差异', () => {
    const d = { added: ['x'.repeat(50)], removed: [] };
    expect(formatDiff(d, 20)).toMatch(/已截断/);
  });
  it('代码块围栏比内容里的反引号更长', () => {
    expect(fence('a ``` b')).toBe('````\na ``` b\n````');
    expect(fence('plain')).toBe('```\nplain\n```');
  });
});
