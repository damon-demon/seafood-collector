#!/usr/bin/env node
// 给还没有 image 的物种（以及"容易混淆"里只写了 scientific 的站外物种），
// 从 iNaturalist 找一张 Creative Commons 授权的照片并写入 YAML。
// 用法：node scripts/fetch-images.mjs [--force] [物种id ...]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from 'yaml';

const DIR = join(import.meta.dirname, '..', 'src', 'data', 'species');
const ALLOWED = new Set(['cc0', 'cc-by', 'cc-by-sa', 'cc-by-nc', 'cc-by-nc-sa']);
const UA = { 'User-Agent': 'seafood-collector-static-site/1.0' };

const args = process.argv.slice(2);
const force = args.includes('--force');
const only = args.filter((a) => !a.startsWith('--'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

/** "Cancer productus / Romaleon antennarium" -> "Cancer productus"；"Tresus spp." -> "Tresus" */
function searchName(scientific) {
  const first = scientific.split(/[\/,;、（(]/)[0].trim();
  return first.replace(/\s+spp?\.?$/i, '').trim();
}

async function findPhoto(scientific) {
  const name = searchName(scientific);
  const q = await getJson(`https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(name)}&is_active=true&per_page=10`);
  const exact = (rs) => rs.find((t) => t.name.toLowerCase() === name.toLowerCase());
  let taxon = exact(q.results);
  if (!taxon) {
    // taxa?q= 有时找不到精确学名（如 Sarda sarda 会先返回 Clupeiformes），再用 autocomplete 查一次
    await sleep(1100);
    taxon = exact((await getJson(`https://api.inaturalist.org/v1/taxa/autocomplete?q=${encodeURIComponent(name)}&per_page=10`)).results);
  }
  // 都没有精确匹配时，只接受同属的第一个结果，避免配上完全无关的图
  const genus = name.split(/\s+/)[0].toLowerCase();
  taxon ??= q.results.find((t) => t.name.toLowerCase().split(/\s+/)[0] === genus);
  if (!taxon) return null;
  await sleep(1100);
  const full = (await getJson(`https://api.inaturalist.org/v1/taxa/${taxon.id}`)).results[0];
  const photos = (full.taxon_photos ?? []).map((tp) => tp.photo);
  const photo = photos.find((p) => ALLOWED.has(p.license_code));
  if (!photo) return null;
  return {
    url: photo.url.replace('/square.', '/medium.'),
    credit: photo.attribution,
    license: photo.license_code.toUpperCase(),
    source_url: `https://www.inaturalist.org/photos/${photo.id}`,
    taxon: `${full.name} (${full.id})`,
  };
}

const cache = new Map();
async function photoFor(scientific) {
  const key = searchName(scientific).toLowerCase();
  if (!cache.has(key)) {
    cache.set(key, await findPhoto(scientific));
    await sleep(1100);
  }
  return cache.get(key);
}

const files = readdirSync(DIR).filter((f) => f.endsWith('.yaml'));
for (const f of files) {
  const id = f.replace(/\.yaml$/, '');
  if (only.length && !only.includes(id)) continue;
  const path = join(DIR, f);
  const doc = parseDocument(readFileSync(path, 'utf8'));
  let changed = false;

  if (!doc.get('image') || force) {
    const scientific = String(doc.get('scientific'));
    try {
      const p = await photoFor(scientific);
      if (!p) {
        console.log(`✗ ${id}: 没有找到 CC 授权照片（${scientific}）`);
      } else {
        const { taxon, ...image } = p;
        doc.set('image', image);
        changed = true;
        console.log(`✓ ${id}: ${taxon} ${image.license}`);
      }
    } catch (e) {
      console.log(`✗ ${id}: ${e.message}`);
    }
  }

  // 容易混淆：站内物种直接用对方的图片；站外物种按 scientific 配图
  const looks = doc.get('lookalikes');
  for (const item of looks?.items ?? []) {
    if (item.get('species')) continue;
    const sci = item.get('scientific');
    if (!sci || (item.get('image') && !force)) continue;
    try {
      const p = await photoFor(String(sci));
      if (!p) {
        console.log(`  ✗ ${id} / ${item.get('name')}: 没有 CC 照片（${sci}）`);
        continue;
      }
      const { taxon, ...image } = p;
      item.set('image', doc.createNode(image));
      changed = true;
      console.log(`  ✓ ${id} / ${item.get('name')}: ${taxon}`);
    } catch (e) {
      console.log(`  ✗ ${id} / ${item.get('name')}: ${e.message}`);
    }
  }

  if (changed) writeFileSync(path, doc.toString({ lineWidth: 0 }));
}
