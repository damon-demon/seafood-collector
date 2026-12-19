#!/usr/bin/env node
// 从 CDFW 官方要素服务下载加州海洋保护区边界（California Marine Protected Areas [ds582]），
// 服务端简化后存为 public/data/mpa-ca.geojson，供地图页使用。保护区边界很少变，每年跑一次即可。
// 用法：node scripts/fetch-mpa.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const SERVICE = 'https://services2.arcgis.com/Uq9r85Potqm3MfRV/arcgis/rest/services/biosds582_fpu/FeatureServer/0/query';
const OUT = join(import.meta.dirname, '..', 'public', 'data', 'mpa-ca.geojson');
const params = new URLSearchParams({
  where: '1=1',
  outFields: 'NAME,Type,CCR',
  outSR: '4326',
  geometryPrecision: '5',
  maxAllowableOffset: '0.0001', // 单位是度，约 10 m
  f: 'geojson',
});

const res = await fetch(`${SERVICE}?${params}`, { headers: { 'User-Agent': 'seafood-collector-static-site/1.0' } });
if (!res.ok) throw new Error(`CDFW 服务返回 ${res.status}`);
const gj = await res.json();
if (!Array.isArray(gj.features) || gj.features.length < 100) throw new Error(`保护区数量异常：${gj.features?.length}`);

const out = {
  type: 'FeatureCollection',
  source: 'CDFW California Marine Protected Areas [ds582]',
  fetched: new Date().toISOString().slice(0, 10),
  features: gj.features
    .filter((f) => f.geometry)
    .map((f) => ({ type: 'Feature', properties: { name: f.properties.NAME, type: f.properties.Type, ccr: f.properties.CCR }, geometry: f.geometry })),
};
const text = JSON.stringify(out);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text);
const types = [...new Set(out.features.map((f) => f.properties.type))].join(', ');
console.log(`✓ ${out.features.length} 个保护区（${types}），${(text.length / 1024).toFixed(0)} KB → ${OUT}`);
