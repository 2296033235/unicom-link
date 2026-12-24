// Standalone build step. No business data is read here.
import { supplement } from './island.mjs'
import fs from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
const dir = 'public/geo/',
  tmp = '.local/geo/'
fs.mkdirSync(tmp, { recursive: true })
fs.mkdirSync(dir, { recursive: true })
async function load(code) {
  const path = tmp + code + '.json'
  if (fs.existsSync(path)) return JSON.parse(fs.readFileSync(path, 'utf8')).features
  for (let n = 1; n <= 4; n++) {
    try {
      const r = await fetch('https://geo.datav.aliyun.com/areas_v3/bound/' + code + '_full.json', {
        signal: AbortSignal.timeout(32000),
      })
      if (!r.ok) throw Error('status ' + r.status)
      const d = await r.json()
      if (!d.features?.length) throw Error('bad response')
      fs.writeFileSync(path, JSON.stringify(d))
      return d.features
    } catch (e) {
      if (n === 4) {
        console.error(code, e.message)
        return []
      }
      await wait(500 * n)
    }
  }
}
async function pool(list, fn) {
  const next = list.values()
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (const item of next) await fn(item)
    }),
  )
}
const places = new Map()
function pack(f, province, city) {
  const p = f.properties,
    id = String(p.adcode),
    level = p.level === 'province' ? 1 : p.level === 'city' ? 2 : 3
  const x = p.center || p.centroid
  const item = {
    id,
    name: p.name,
    level,
    province: province || id,
    city: city || id,
    center: x,
    label: p.centroid || x,
  }
  if (p.name && x) places.set(id, item)
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
  const rings = polys.flatMap((q) => q.map((r) => r.map(([a, b]) => [+a.toFixed(5), +b.toFixed(5)])))
  return { id, rings }
}
const national = await load('100000')
const outlines = national.map((f) => pack(f))
const provinces = national.filter((f) => f.properties.childrenNum > 0)
const index = {},
  cities = []
await pool(provinces, async (f) => {
  const id = String(f.properties.adcode)
  const raw = await load(id)
  index[id] = { cities: [], districts: [] }
  for (const c of raw) {
    const p = c.properties
    const sub = p.level === 'city'
    const prefecture = sub
      ? String(p.adcode)
      : ['110000', '120000', '310000', '500000', '810000', '820000'].includes(id)
        ? id
        : String(p.adcode)
    index[id][sub ? 'cities' : 'districts'].push(pack(c, id, prefecture))
    if (sub && p.childrenNum > 0) cities.push([id, prefecture])
  }
})
console.log('Provinces', provinces.length, 'prefectures with children', cities.length)
let done = 0
await pool(cities, async ([id, city]) => {
  const raw = await load(city)
  for (const c of raw) index[id].districts.push(pack(c, id, city))
  if (++done % 40 === 0) console.log(done)
})
const json = (n, v) => fs.writeFileSync(dir + n + '.json.gz', gzipSync(JSON.stringify(v), { level: 9 }))
index['710000'] = supplement(places)
const values = [...places.values()].sort((a, b) => a.id.localeCompare(b.id))
const summary = [1, 2, 3].map((l) => values.filter((p) => p.level === l).length)
console.log('province/city/district', summary)
if (summary[0] !== 34 || summary[2] < 2800) throw Error('Incomplete atlas')
fs.writeFileSync(dir + 'places.json', JSON.stringify(values))
json('national', outlines)
for (const [id, v] of Object.entries(index))
  json(id, {
    cities: v.cities.sort((a, b) => a.id.localeCompare(b.id)),
    districts: v.districts.sort((a, b) => a.id.localeCompare(b.id)),
  })
fs.writeFileSync(
  dir + 'source.txt',
  'DataV.GeoAtlas · 高德开放平台 2021.05 数据，仅供学习交流，不作测绘、导航和计价依据。内测前须确认授权并替换为经批准的底图。https://datav.aliyun.com/portal/school/atlas/area_selector\n' +
    JSON.stringify(summary) +
    '\n台湾省下级定位参考 taiwan-atlas 2021.9.20 乡镇市区界线。TW- 前缀为应用位置索引，非业务区号。详见 licenses。https://github.com/dkaoster/taiwan-atlas\n',
)
