import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
// @ts-expect-error 纯 JS 模块，无类型声明
import { mergeEditText, mergeSpeciesText } from '../scripts/lib/merge-core.mjs';

const base = `# 珍宝蟹
name_zh: 珍宝蟹
distribution:
  ca: [norcal, bayarea] # 加州分布
regulations:
  ca:
    status: open
    license: 需要执照
    sources:
      - title: CDFW
        url: https://wildlife.ca.gov/
`;

describe('mergeSpeciesText', () => {
  it('加入新州，保留注释和原有州', () => {
    const out = mergeSpeciesText(base, 'or', {
      distribution: ['north-coast'],
      regulations: { status: 'restricted', license: '需要俄勒冈执照', sources: [{ title: 'ODFW', url: 'https://myodfw.com/' }] },
    });
    const d = parse(out);
    expect(d.distribution.or).toEqual(['north-coast']);
    expect(d.distribution.ca).toEqual(['norcal', 'bayarea']);
    expect(d.regulations.or.status).toBe('restricted');
    expect(d.regulations.ca.status).toBe('open');
    expect(out).toContain('# 珍宝蟹');
    expect(out).toContain('# 加州分布');
  });

  it('再次合并覆盖旧值；物种原来没有这些键时也能加', () => {
    const once = mergeSpeciesText(base, 'or', { distribution: ['a'] });
    const twice = mergeSpeciesText(once, 'or', { distribution: ['b'] });
    expect(parse(twice).distribution.or).toEqual(['b']);
    const bare = mergeSpeciesText('name_zh: 新物种\n', 'wa', { distribution: ['coast'], regulations: { status: 'open' } });
    expect(parse(bare)).toMatchObject({ distribution: { wa: ['coast'] }, regulations: { wa: { status: 'open' } } });
  });
});

describe('mergeSpeciesText 写法', () => {
  it('空的 {} 换成多行；分布区域写成一行', () => {
    const out = mergeSpeciesText('name_zh: x\ndistribution: {}\nregulations: {}\n', 'or', {
      distribution: ['north-coast', 'south-coast'],
      regulations: { status: 'open', sources: [{ title: 't', url: 'https://x' }] },
    });
    expect(out).toContain('distribution:\n  or: [ north-coast, south-coast ]\n');
    expect(out).toContain('regulations:\n  or:\n    status: open\n');
  });
});

describe('mergeEditText', () => {
  it('只换共用文字，分布、法规、图片保留现有的', () => {
    const cur = 'name_zh: 旧名\nsummary: 旧\ndistribution:\n  ca: [ a ]\n  or: [ b ]\nregulations:\n  ca:\n    status: open\n  or:\n    status: closed\nimage:\n  url: x\ntips: 删掉\n';
    const edit = 'name_zh: 新名\nsummary: 新\ndistribution:\n  ca: [ a ]\nregulations:\n  ca:\n    status: open\n';
    const out = parse(mergeEditText(cur, edit));
    expect(out.name_zh).toBe('新名');
    expect(out.summary).toBe('新');
    expect(out.distribution).toEqual({ ca: ['a'], or: ['b'] });
    expect(out.regulations.or.status).toBe('closed');
    expect(out.image.url).toBe('x');
    expect(out.tips).toBeUndefined();
  });
});
