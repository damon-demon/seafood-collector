#!/usr/bin/env node
// 按坐标给每个地点匹配最近的 NOAA 潮汐预报站，写入 tide_station 字段。
// 用法：node scripts/assign-tide-stations.mjs [--force]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from 'yaml';

const DIR = join(import.meta.dirname, '..', 'src', 'data', 'locations');
const force = process.argv.includes('--force');

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.yaml') ? [join(dir, e.name)] : [],
  );
}

function km(a, b) {
  const R = 6371;
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const res = await fetch('https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions', {
  headers: { 'User-Agent': 'seafood-collector-static-site/1.0' },
});
if (!res.ok) throw new Error(`NOAA 站点列表 ${res.status}`);
const stations = (await res.json()).stations.map((s) => ({ id: s.id, name: s.name, lat: Number(s.lat), lng: Number(s.lng) }));

for (const f of files(DIR)) {
  const doc = parseDocument(readFileSync(f, 'utf8'));
  if (doc.get('tide_station') && !force) continue;
  const lat = Number(doc.getIn(['coords', 'lat']));
  const lng = Number(doc.getIn(['coords', 'lng']));
  let best = null;
  for (const s of stations) {
    const d = km({ lat, lng }, s);
    if (!best || d < best.d) best = { s, d };
  }
  if (!best) continue;
  doc.set('tide_station', doc.createNode({ id: best.s.id, name: best.s.name, distance_km: Math.round(best.d * 10) / 10 }, { flow: true }));
  writeFileSync(f, doc.toString({ lineWidth: 0 }));
  const warn = best.d > 25 ? '  ⚠ 距离较远' : '';
  console.log(`${f.split('/locations/')[1]}: ${best.s.id} ${best.s.name} ${best.d.toFixed(1)} km${warn}`);
}
