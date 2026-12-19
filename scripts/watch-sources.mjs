#!/usr/bin/env node
// 检查官方公告页面有没有变化；有变化就在 GitHub 仓库开 issue 提醒（只提醒，不自动改数据）。
// 用法：
//   node scripts/watch-sources.mjs            正式运行：更新 .github/watch/ 快照；有 GITHUB_TOKEN 时开/更新 issue
//   node scripts/watch-sources.mjs --dry-run  只打印变化，不写快照、不开 issue
//   node scripts/watch-sources.mjs --dry-run --sources staging/<州>/watch.json  试跑另一份清单（加新州时核对截取标记）
// GitHub Actions 中需要环境变量 GITHUB_TOKEN、GITHUB_REPOSITORY（Actions 自动提供后者）。
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { diffLines, extract, fence, formatDiff } from './lib/watch-core.mjs';

const ROOT = join(import.meta.dirname, '..');
const SNAP = join(ROOT, '.github', 'watch');
const UA = 'seafood-collector-static-site/1.0';
const dry = process.argv.includes('--dry-run');
const alt = process.argv.indexOf('--sources');
if (alt !== -1 && !dry) throw new Error('--sources 只能和 --dry-run 一起用');
const sources = JSON.parse(readFileSync(alt !== -1 ? process.argv[alt + 1] : join(import.meta.dirname, 'watch-sources.json'), 'utf8'));
const run = promisify(execFile);

async function getHtml(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch {
    // 部分政府网站证书链不完整，Node 验证失败；改用 curl（系统证书库，同样校验证书）再试
    const { stdout } = await run('curl', ['-sSL', '--fail', '--max-time', '30', '-A', UA, url], { maxBuffer: 20 * 1024 * 1024 });
    return stdout;
  }
}

async function gh(path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': UA,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (res.status === 422 && path.endsWith('/labels')) return null; // 标签已存在
  if (!res.ok) throw new Error(`GitHub ${res.status} ${path}: ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}

async function notify(src, body) {
  const repo = process.env.GITHUB_REPOSITORY;
  const label = `watch:${src.id}`;
  for (const name of ['watch', label]) await gh(`/repos/${repo}/labels`, { method: 'POST', body: JSON.stringify({ name, color: 'd9480f' }) });
  const open = await gh(`/repos/${repo}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=1`);
  if (open.length) {
    await gh(`/repos/${repo}/issues/${open[0].number}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
    console.log(`  → 已追加到 issue #${open[0].number}`);
  } else {
    const issue = await gh(`/repos/${repo}/issues`, { method: 'POST', body: JSON.stringify({ title: `官方页面有变化：${src.name}`, body, labels: ['watch', label] }) });
    console.log(`  → 已开 issue #${issue.number}`);
  }
}

mkdirSync(SNAP, { recursive: true });
let changed = 0;
let failed = 0;
for (const src of sources) {
  let cur;
  try {
    cur = extract(await getHtml(src.url), src.start, src.end);
  } catch (e) {
    failed++;
    console.log(`✗ ${src.id}: 抓取失败（${e.message}）`);
    continue;
  }
  if (!cur.ok) console.log(`! ${src.id}: 没找到正文起始标记，按整页比较`);
  const file = join(SNAP, `${src.id}.txt`);
  if (!existsSync(file)) {
    if (dry) {
      console.log(`• ${src.id}: 还没有快照；截取到 ${cur.lines.length} 行，前 8 行：\n  ${cur.lines.slice(0, 8).join('\n  ')}`);
    } else {
      writeFileSync(file, `${cur.lines.join('\n')}\n`);
      console.log(`• ${src.id}: 首次运行，建立快照（${cur.lines.length} 行）`);
    }
    continue;
  }
  const prev = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const d = diffLines(prev, cur.lines);
  if (!d.added.length && !d.removed.length) {
    console.log(`✓ ${src.id}: 没有变化`);
    continue;
  }
  changed++;
  const text = formatDiff(d);
  console.log(`△ ${src.id}: 新增 ${d.added.length} 行，删除 ${d.removed.length} 行\n${text}\n`);
  if (dry) continue;
  const body = [
    `[${src.name}](${src.url}) 的内容和上次检查相比有变化（新增 ${d.added.length} 行，删除 ${d.removed.length} 行）。`,
    cur.ok ? '' : '⚠ 没找到正文截取标记，页面可能改版了，下面是整页文字的变化。',
    '',
    fence(text),
    '',
    `请对照官方页面确认是否需要更新 \`src/data/temporary/${src.state || 'ca'}.yaml\`、物种法规或地点数据。`,
  ].join('\n');
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_REPOSITORY) {
    try {
      await notify(src, body);
    } catch (e) {
      // 提醒没发出去就不更新快照，下次运行会再提醒一次
      process.exitCode = 1;
      console.log(`✗ ${src.id}: 开 issue 失败（${e.message}），快照保持不变`);
      continue;
    }
  } else console.log('  （没有 GITHUB_TOKEN，跳过开 issue）');
  writeFileSync(file, `${cur.lines.join('\n')}\n`);
}
console.log(`检查了 ${sources.length} 个页面：${changed} 个有变化，${failed} 个抓取失败。`);
if (failed === sources.length) process.exit(1);
