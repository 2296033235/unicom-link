// Read raw numeric elevation samples and store a projected slope grid for the offline vector renderer.
import { PNG } from 'pngjs'
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
import { setTimeout as wait } from 'node:timers/promises'
const tmp = '.local/heights/'
fs.mkdirSync(tmp, { recursive: true })
const tiles = new Map(),
  names = []
for (let x = 22; x <= 28; x++) for (let y = 10; y <= 14; y++) names.push([x, y])
const it = names.values()
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (const [x, y] of it) {
      const key = x + '_' + y,
        f = tmp + key + '.png'
      if (!fs.existsSync(f))
        for (let n = 0; n < 4; n++) {
          try {
            const r = await fetch(
              'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/5/' + x + '/' + y + '.png',
              { signal: AbortSignal.timeout(30000) },
            )
            if (!r.ok) throw Error('HTTP ' + r.status)
            fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()))
            break
          } catch (e) {
            if (n === 3) throw e
            await wait(1500)
          }
        }
      tiles.set(key, PNG.sync.read(fs.readFileSync(f)).data)
    }
  }),
)
function height(x, y) {
  const tile = tiles.get((x >> 8) + '_' + (y >> 8))
  if (!tile) return 0
  const k = ((y & 255) * 256 + (x & 255)) * 4
  return Math.max(0, tile[k] * 256 + tile[k + 1] + tile[k + 2] / 256 - 32768)
}
const D = Math.PI / 180,
  k = 0.58,
  r0 = Math.cos(35 * D) / (D * k)
const W = 1920,
  H = 1440,
  x0 = -30,
  y0 = -23,
  unit = 1 / 32
const values = Buffer.alloc(W * H)
for (let iy = 0; iy < H; iy++)
  for (let ix = 0; ix < W; ix++) {
    const x = x0 + ix * unit,
      y = y0 + iy * unit
    const lat = 35 + r0 - Math.hypot(x, y + r0),
      lng = 105 + Math.atan2(x, y + r0) / (k * D)
    const u = Math.floor(((lng + 180) / 360) * 8192),
      v = Math.floor((1 - Math.asinh(Math.tan(lat * D)) / Math.PI) * 4096)
    let dx = 0,
      dy = 0
    for (const n of [1, 2, 4]) {
      dx += (height(u + n, v) - height(u - n, v)) / n
      dy += (height(u, v + n) - height(u, v - n)) / n
    }
    const slope = Math.tanh((dx + dy) / 1000)
    values[iy * W + ix] = Math.max(0, Math.min(255, 128 - slope * 111 + height(u, v) / 280))
  }
fs.writeFileSync(
  'public/geo/relief.json.gz',
  gzipSync(JSON.stringify({ W, H, x0, y0, unit, values: values.toString('base64') })),
)
console.log(tiles.size, 'tiles projected', fs.statSync('public/geo/relief.json.gz').size)
