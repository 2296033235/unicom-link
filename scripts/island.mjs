import fs from 'node:fs'
import * as OpenCC from 'opencc-js'
import { feature } from 'topojson-client'
const convert = OpenCC.Converter({ from: 'tw', to: 'cn' })
function anchor(rings) {
  // Pick a point inside the widest horizontal interval on the main polygon.
  let widest = 0,
    result
  const outline = [...rings].sort((a, b) => b.length - a.length)[0]
  const ys = outline.map((p) => p[1]),
    south = Math.min(...ys),
    north = Math.max(...ys)
  for (const f of [0.5, 0.43, 0.57, 0.36, 0.64, 0.28, 0.72]) {
    const y = south + (north - south) * f
    const xs = []
    for (let i = 1; i < outline.length; i++) {
      const [a, b] = outline[i - 1],
        [c, d] = outline[i]
      if (b > y !== d > y) xs.push(a + ((y - b) / (d - b)) * (c - a))
    }
    xs.sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i += 2) {
      const w = (xs[i] - xs[i - 1]) * (1 - Math.abs(f - 0.5))
      if (w > widest) {
        result = [+((xs[i] + xs[i - 1]) / 2).toFixed(6), +y.toFixed(6)]
        widest = w
      }
    }
  }
  if (!result) throw Error('Invalid region shape')
  return result
}
export function supplement(places) {
  const file = JSON.parse(fs.readFileSync('node_modules/taiwan-atlas/towns-10t.json', 'utf8'))
  const shape = { cities: [], districts: [] }
  for (const k of ['counties', 'towns']) {
    const data = feature(file, file.objects[k])
    const isCity = k === 'counties'
    for (const f of data.features) {
      const { COUNTYCODE, TOWNCODE, COUNTYNAME, TOWNNAME } = f.properties
      // 金门与连江由主数据的福建条目覆盖，避免叠加不同体系的边界。
      if (['09007', '09020'].includes(COUNTYCODE)) continue
      const original = isCity ? COUNTYNAME : TOWNNAME,
        id = 'TW-' + (isCity ? COUNTYCODE : TOWNCODE)
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
      const rings = polys.flatMap((p) => p.map((r) => r.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)])))
      const center = anchor(rings)
      if (places.has(id)) throw Error('Duplicate local index ' + id)
      places.set(id, {
        id,
        name: convert(original),
        alias: original,
        level: isCity ? 2 : 3,
        center,
        label: center,
        city: 'TW-' + COUNTYCODE,
        province: '710000',
      })
      shape[isCity ? 'cities' : 'districts'].push({ id, rings })
    }
  }
  return shape
}
