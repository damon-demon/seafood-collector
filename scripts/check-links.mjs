#!/usr/bin/env node
// 检查数据里所有外部链接能否打开（来源、MPA、图片）。用法：node scripts/check-links.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';

// 这些网站会拒绝脚本访问（403），但浏览器能正常打开
// 这些网站对脚本返回 403（Cloudflare 等反爬），浏览器能正常打开
const BOT_BLOCKED = ['www.inaturalist.org', 'codes.findlaw.com', 'windrosecharters.com', 'dem.ri.gov'];
const BOT_BLOCKED_SUFFIX = ['.rezdy.com'];

const DATA = join(import.meta.dirname, '..', 'src', 'data');
const UA = { 'User-Agent': 'Mozilla/5.0 (seafood-collector link check)' };

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.yaml') ? [join(dir, e.name)] : [],
  );
}

const urls = new Map(); // url -> [files]
for (const f of files(DATA)) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>）)]+/g)) {
    const u = m[0].replace(/[.,;，。]+$/, '');
    if (!urls.has(u)) urls.set(u, new Set());
    urls.get(u).add(relative(DATA, f));
  }
}

// Node 无法验证部分政府网站（如 cdph.ca.gov）的证书链时，改用 curl 再试
function curlStatus(url) {
  try {
    return Number(
      execFileSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-L', '-m', '20', '-A', UA['User-Agent'], url]).toString(),
    );
  } catch {
    return 'curl failed';
  }
}

async function check(url) {
  const st = await fetchStatus(url);
  if (typeof st === 'number' && st < 400) return st;
  const host = new URL(url).host;
  if (st === 403 && (BOT_BLOCKED.includes(host) || BOT_BLOCKED_SUFFIX.some((x) => host.endsWith(x)))) return 'skip';
  if (typeof st !== 'number') return curlStatus(url);
  return st;
}

async function fetchStatus(url) {
  for (const method of ['HEAD', 'GET']) {
    try {
      const res = await fetch(url, { method, headers: UA, redirect: 'follow', signal: AbortSignal.timeout(20000) });
      if (res.ok) return res.status;
      if (method === 'GET') return res.status;
    } catch (e) {
      if (method === 'GET') return e.name === 'TimeoutError' ? 'timeout' : e.message;
    }
  }
}

const list = [...urls.keys()];
let bad = 0;
const CONCURRENCY = 6;
for (let i = 0; i < list.length; i += CONCURRENCY) {
  const batch = list.slice(i, i + CONCURRENCY);
  const results = await Promise.all(batch.map(check));
  batch.forEach((u, j) => {
    const st = results[j];
    if (st !== 'skip' && !(typeof st === 'number' && st < 400)) {
      bad++;
      console.log(`✗ ${st}  ${u}\n    ${[...urls.get(u)].join(', ')}`);
    }
  });
}
console.log(`\n检查了 ${list.length} 个链接，${bad} 个有问题。`);
process.exitCode = bad ? 1 : 0;
