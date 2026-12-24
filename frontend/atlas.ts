import { loadGeo } from './geo'
import { type Atlas, type Line, cityName, bw } from '../core/schema'
export type Point = [number, number]
export type View = { x: number; y: number; z: number; t: number }
export type Camera = View & { w: number; h: number; s: number; ox: number; oy: number }
export type Shape = { id: string; path: Path2D; box: [number, number, number, number] }
export type Details = { cities: Shape[]; districts: Shape[] }
export type Layer = { plan: boolean; existing: boolean; labels: boolean; terrain: boolean }
export type Arc = { id: string; a: Point; b: Point; c: Point; path: Path2D; mid: Point; badge?: number[] }
export type RenderProps = {
  atlas: Atlas
  lines: Line[]
  selected: string
  hover: string
  layers: Layer
  changes: Set<string>
  focus: string
  progress: number
}
export type Pin = { id: string; x: number; y: number; rect?: number[] }
export type Scene = { pins: Pin[]; arcs: Arc[]; areas: Shape[] }
const D = Math.PI / 180,
  K = 0.58,
  R0 = Math.cos(35 * D) / (D * K)
export const geo = ([lon, lat]: Point): Point => {
  const r = R0 + 35 - lat,
    angle = (lon - 105) * K * D
  return [r * Math.sin(angle), r * Math.cos(angle) - R0]
}
export const home: View = { x: -1.2, y: -1.9, z: 1, t: 0.83 }
export function camera(v: View, w: number, h: number): Camera {
  const s = Math.max(4, Math.min((w - 42) / 51, (h - 112) / (39 * Math.max(home.t, v.t)))) * v.z
  return { ...v, w, h, s, ox: w * 0.496 - v.x * s, oy: h * 0.496 - v.y * s * v.t }
}
export function screen(cam: Camera, [x, y]: Point): Point {
  return [cam.ox + x * cam.s, cam.oy + y * cam.s * cam.t]
}
export function world(cam: Camera, x: number, y: number): Point {
  return [(x - cam.ox) / cam.s, (y - cam.oy) / (cam.s * cam.t)]
}
export function fit(v: View, w: number, h: number, pts: Point[]): View {
  if (!pts.length) return home
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]),
    xmin = Math.min(...xs),
    xmax = Math.max(...xs),
    ymin = Math.min(...ys),
    ymax = Math.max(...ys)
  const s = camera({ ...home, t: v.t }, w, h).s
  return {
    x: (xmin + xmax) / 2,
    y: (ymin + ymax) / 2 - (ymax - ymin) * 0.09,
    z: Math.max(
      0.72,
      Math.min(
        72,
        (w * 0.72) / (s * Math.max(0.25, xmax - xmin)),
        (h * 0.56) / (v.t * s * Math.max(0.25, ymax - ymin)),
      ),
    ),
    t: v.t,
  }
}
export function build(raw: { id: string; rings: Point[][] }[]): Shape[] {
  return raw.map(({ id, rings }) => {
    const path = new Path2D()
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = geo(ring[i])
        if (!i) path.moveTo(x, y)
        else path.lineTo(x, y)
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      }
      path.closePath()
    }
    return { id, path, box: [left, top, right, bottom] }
  })
}
export function inView(c: Camera, s: Shape) {
  const [x0, y0] = screen(c, [s.box[0], s.box[1]]),
    [x1, y1] = screen(c, [s.box[2], s.box[3]])
  return x0 < c.w && y0 < c.h && x1 > 0 && y1 > 0
}
export interface Terrain {
  canvas: HTMLCanvasElement
  x0: number
  y0: number
  width: number
  height: number
}
export async function loadTerrain(): Promise<Terrain> {
  const { W, H, x0, y0, unit, values } = await (await loadGeo('relief')).json()
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!,
    im = ctx.createImageData(W, H),
    s = atob(values)
  for (let i = 0; i < s.length; i++) {
    const diff = s.charCodeAt(i) - 128,
      o = i * 4
    im.data[o] = 237 + diff * 0.56
    im.data[o + 1] = 243 + diff * 0.47
    im.data[o + 2] = 249 + diff * 0.36
    im.data[o + 3] = 255
  }
  ctx.putImageData(im, 0, 0)
  return { canvas, x0, y0, width: W * unit, height: H * unit }
}
export function setup(canvas: HTMLCanvasElement, c: Camera) {
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  if (canvas.width !== Math.round(c.w * scale) || canvas.height !== Math.round(c.h * scale)) {
    canvas.width = Math.round(c.w * scale)
    canvas.height = Math.round(c.h * scale)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, c.w, c.h)
  return ctx
}
type C = CanvasRenderingContext2D
function baseTransform(ctx: C, c: Camera) {
  ctx.translate(c.ox, c.oy)
  ctx.scale(c.s, c.s * c.t)
}
function lines(ctx: C, c: Camera) {
  const step = c.z >= 8 ? 1 : c.z > 2 ? 5 : 10
  ctx.beginPath()
  for (let n = 60; n < 157; n += step) {
    for (let j = 0; j <= 60; j += 1) {
      const [x, y] = screen(c, geo([n, j]))
      if (j === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
  }
  for (let n = 0; n <= 62; n += step)
    for (let i = 60; i <= 155; i++) {
      const [x, y] = screen(c, geo([i, n]))
      if (i === 60) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
  ctx.strokeStyle = 'rgba(123,151,177,.17)'
  ctx.lineWidth = 0.7
  ctx.stroke()
}
export function land(
  canvas: HTMLCanvasElement,
  c: Camera,
  regions: Shape[],
  detail: Map<string, Details>,
  relief: Terrain | undefined,
  layer: Layer,
  focus: string,
) {
  const ctx = setup(canvas, c),
    all = new Path2D(),
    items = regions.filter((r) => inView(c, r))
  lines(ctx, c)
  for (const r of items) all.addPath(r.path)
  const depth = (1 - c.t) * 29 + 1.5
  ctx.save()
  baseTransform(ctx, c)
  if (c.z < 4) {
    ctx.save()
    ctx.fillStyle = '#adc2d6'
    ctx.shadowColor = 'rgba(57,91,131,.32)'
    ctx.shadowBlur = 23
    ctx.shadowOffsetY = 13
    ctx.translate(0, depth / (c.s * c.t))
    ctx.fill(all)
    ctx.restore()
    for (let i = Math.ceil(depth); i > 0; i--) {
      ctx.save()
      ctx.translate(0, i / (c.s * c.t))
      ctx.fillStyle = i > depth * 0.55 ? '#acbfd0' : '#c2d2df'
      ctx.fill(all)
      ctx.restore()
    }
  }
  ctx.fillStyle = '#f6f9fc'
  ctx.fill(all)
  if (relief && layer.terrain && c.z < 9) {
    ctx.save()
    ctx.clip(all)
    ctx.globalAlpha = Math.min(0.88, (9 - c.z) * 0.22)
    ctx.drawImage(relief.canvas, relief.x0, relief.y0, relief.width, relief.height)
    ctx.restore()
  }
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  const areas: Shape[] = [...items]
  for (const r of items) {
    if ((r.id === '410000' && c.z < 3) || r.id === focus) {
      ctx.fillStyle = r.id === focus ? 'rgba(245,47,68,.10)' : 'rgba(245,47,68,.045)'
      ctx.fill(r.path)
    }
    ctx.lineWidth = 1.7 / c.s
    ctx.strokeStyle = 'rgba(255,255,255,.93)'
    ctx.stroke(r.path)
    ctx.lineWidth = 0.75 / c.s
    ctx.strokeStyle = '#b9cbd9'
    ctx.stroke(r.path)
    if (c.z >= 1.9 && detail.has(r.id)) {
      const local = detail.get(r.id)!
      const paint = (s: Shape, district: boolean) => {
        if (!inView(c, s)) return
        areas.push(s)
        if (s.id === focus) {
          ctx.fillStyle = 'rgba(230,0,38,.14)'
          ctx.fill(s.path)
        }
        ctx.strokeStyle = s.id === focus ? '#ef4059' : district ? '#cbd6df' : '#afc2d2'
        ctx.lineWidth = (s.id === focus ? 1.7 : district ? 0.55 : 0.88) / c.s
        ctx.stroke(s.path)
      }
      for (const s of local.cities) paint(s, false)
      if (c.z > 6 || !local.cities.length) for (const s of local.districts) paint(s, true)
    }
  }
  ctx.restore()

  return areas
}
function inset(ctx: C, c: Camera, shapes: Shape[]) {
  if (c.w < 500 || c.h < 370) return
  const h = Math.round(Math.min(112, c.h * 0.16)),
    w = h * 0.72
  const x = c.w - w - 76,
    y = c.h - h - 90
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 8)
  ctx.clip()
  ctx.fillStyle = 'rgba(246,250,253,.6)'
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = '#b8ccd9'
  ctx.stroke()
  ctx.translate(x + w * 0.48, y + h * 0.5 - 5)
  const k = h / 22
  ctx.scale(k, k)
  const [a, b] = geo([113.5, 12.7])
  ctx.translate(-a, -b)
  ctx.lineWidth = 0.85 / k
  ctx.strokeStyle = '#91abc0'
  ctx.fillStyle = '#d1e0e9'
  for (const s of shapes) {
    ctx.fill(s.path)
    ctx.stroke(s.path)
  }
  ctx.restore()
  ctx.font = '10px "Microsoft YaHei",sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#69839b'
  ctx.fillText('南海诸岛', x + w / 2, y + h - 7)
}
function circle(ctx: C, x: number, y: number, r: number, fill: string, stroke?: string, w = 1) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = w
    ctx.stroke()
  }
}
export function curve(a: Point, b: Point, i: number, n: number, dir = 1): Omit<Arc, 'id'> {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    len = Math.hypot(dx, dy)
  const shift = (i - (n - 1) / 2) * Math.min(42, 16 + 120 / n) * dir
  const path = new Path2D()
  path.moveTo(...a)
  let c: Point, mid: Point
  if (len < 1) {
    const r = 23 + i * 13
    c = [a[0] + r, a[1] - r]
    path.bezierCurveTo(a[0] - r * 1.55, a[1] - r * 2.1, a[0] + r * 1.55, a[1] - r * 2.1, ...a)
    mid = [a[0], a[1] - r * 1.575]
  } else {
    const bend = Math.min(175, Math.max(22, len * 0.37))
    c = [
      (a[0] + b[0]) / 2 - (dy / len) * (shift + (Math.abs(dx) < Math.abs(dy) * 0.4 ? bend * 0.68 : 0)),
      (a[1] + b[1]) / 2 - bend + (dx / len) * shift,
    ]
    path.quadraticCurveTo(...c, ...b)
    mid = [(a[0] + b[0] + 2 * c[0]) / 4, (a[1] + b[1] + 2 * c[1]) / 4]
  }
  return { a, b, c, path, mid }
}
export function connections(canvas: HTMLCanvasElement, c: Camera, p: RenderProps, areas: Shape[]): Scene {
  const ctx = setup(canvas, c),
    { atlas, lines, selected, layers, changes, focus, hover } = p
  if (c.z < 1.5)
    inset(
      ctx,
      c,
      areas.filter((s) => !atlas[s.id] || atlas[s.id].level === 1),
    )
  const active = lines.find((l) => l.id === selected)
  const groups = new Map<string, Line[]>(),
    counts = new Map<string, number>(),
    built = new Set<string>()
  const visible = lines.filter((l) => layers[l.layer])
  for (const l of visible) {
    for (const k of [l.a, l.b])
      if (atlas[k]) {
        counts.set(k, (counts.get(k) || 0) + 1)
        if (l.layer === 'plan') built.add(k)
      }
    if (!atlas[l.a] || !atlas[l.b] || l.product !== 'wan') continue
    const key = [l.a, l.b].sort().join('-')
    groups.set(key, [...(groups.get(key) || []), l])
  }
  const nodes = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)
  const hub = nodes[0]
  if (focus && !nodes.includes(focus) && atlas[focus]) nodes.push(focus)
  const arcs: Arc[] = [],
    pins: Pin[] = []
  const point = (k: string) => screen(c, geo(atlas[k].center))
  for (const g of groups.values())
    g.forEach((l, i) =>
      arcs.push({ id: l.id, ...curve(point(l.a), point(l.b), i, g.length, l.a > l.b ? -1 : 1) }),
    )
  const byId = new Map(lines.map((l) => [l.id, l]))
  const highlight = (id: string) => (id === hover ? 3 : changes.has(id) ? 2 : id === selected ? 1 : 0)
  arcs.sort((a, b) => highlight(a.id) - highlight(b.id))
  for (const a of arcs) {
    const l = byId.get(a.id)!,
      on = highlight(l.id),
      old = l.layer === 'existing',
      changing = changes.has(l.id)
    const peer =
      !!active && l.id !== active.id && [l.a, l.b].sort().join('-') === [active.a, active.b].sort().join('-')
    const alpha =
      changes.size && !changing
        ? 0.14
        : peer
          ? 0.98
          : active && c.z > 2.5 && !on
            ? 0.085
            : !l.include
              ? 0.32
              : arcs.length > 45 && !on
                ? 0.39
                : 1
    const hue = changing ? '#ef640c' : old ? '#4179af' : on ? '#e40027' : '#ef4359'
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const weight = on ? 3.4 : peer ? 2.35 : arcs.length > 45 ? 1.16 : old ? 1.7 : 2.08
    if (on) {
      ctx.shadowColor = old ? '#5796bd79' : '#e900254f'
      ctx.shadowBlur = 9
      ctx.shadowOffsetY = 3
    }
    if (old || l.kind === 'backup' || !l.include) ctx.setLineDash(l.kind === 'backup' ? [3, 5] : [6, 5])
    if (on && p.progress < 1)
      ctx.setLineDash([Math.hypot(a.a[0] - a.b[0], a.a[1] - a.b[1]) * 1.85 * p.progress, 5000])
    ctx.lineWidth = weight + 1.75
    ctx.strokeStyle = '#ffffffc7'
    ctx.stroke(a.path)
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
    ctx.lineWidth = weight
    ctx.strokeStyle = hue
    ctx.stroke(a.path)
    ctx.restore()
  }
  const used: number[][] = []
  const overlap = (r: number[], t: number[], margin = 2) =>
    r[0] < t[2] + margin && r[2] > t[0] - margin && r[1] < t[3] + margin && r[3] > t[1] - margin
  const blocks = (r: number[], margin = 1) =>
    r[0] < 3 || r[1] < 2 || r[2] > c.w - 4 || r[3] > c.h - 4 || used.some((t) => overlap(t, r, margin))
  const priority = (k: string) =>
    k === focus ? 5 : k === hub ? 4 : k === active?.b || k === active?.a ? 3 : built.has(k) ? 1 : 0
  for (const k of nodes) {
    const [x, y] = point(k)
    if (x < -25 || x > c.w + 25 || y < -25 || y > c.h + 25) continue
    pins.push({ id: k, x, y })
    used.push([x - 5, y - 5, x + 5, y + 5])
  }
  pins.sort((a, b) => priority(a.id) - priority(b.id))
  for (const pin of pins) {
    const { id: k, x, y } = pin,
      main = k === hub,
      on = priority(k) > 2
    const color = k === focus ? '#117bec' : built.has(k) ? '#ea1435' : '#427dae'
    ctx.save()
    if (main || on) circle(ctx, x, y, main ? 17 : 11, color + '22', color + '45')
    ctx.shadowColor = '#243d603a'
    ctx.shadowBlur = 6
    ctx.shadowOffsetY = 2
    circle(ctx, x, y, main ? 9 : on ? 6.5 : pins.length > 40 ? 3.5 : 5, color, 'white', main ? 3 : 2)
    if (main) circle(ctx, x, y, 3, 'white')
    ctx.restore()
  }
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  if (layers.labels)
    for (const pin of [...pins].reverse()) {
      const { id: k, x, y } = pin,
        main = k === hub,
        on = priority(k) > 2
      const name = cityName(atlas[k].name) + (main && counts.get(k)! > 1 ? '总部' : '')
      const size = main ? 14 : on ? 13 : 12
      ctx.font = `${on ? 650 : 550} ${size}px "Microsoft YaHei",sans-serif`
      const w = ctx.measureText(name).width + (on ? 22 : 13),
        h = on ? 27 : 21
      const delta = k === hub ? 20 : 9,
        side = x > c.w * 0.54 ? 1 : -1
      const pos = [
        [0, main && c.z > 2 ? -(delta + h / 2) : main ? delta + h / 2 : -(delta + h / 2)],
        [(w / 2 + delta) * side, 0],
        [-(w / 2 + delta) * side, 0],
        [0, delta + h / 2],
        [0, -delta - h / 2],
        [(w / 2 + delta) * side, -18],
        [-(w / 2 + delta) * side, 18],
      ]
      let chosen: number[] | undefined
      for (const [a, b] of pos) {
        const r = [x + a - w / 2, y + b - h / 2, x + a + w / 2, y + b + h / 2]
        if (!blocks(r)) {
          chosen = r
          break
        }
      }
      if (!chosen && (main || k === focus || on)) {
        const x1 = Math.min(c.w - w - 5, Math.max(5, x - w / 2)),
          y1 = Math.min(c.h - h - 6, Math.max(6, y - h - 23))
        chosen = [x1, y1, x1 + w, y1 + h]
      }
      if (!chosen) continue
      pin.rect = chosen
      used.push(chosen)
      const [u, v] = chosen
      ctx.save()
      if (on) {
        ctx.shadowColor = 'rgba(37,57,83,.16)'
        ctx.shadowBlur = 12
        ctx.shadowOffsetY = 3
        ctx.fillStyle = main ? '#ed1536' : '#fff'
        ctx.beginPath()
        ctx.roundRect(u, v, w, h, main ? 9 : 8)
        ctx.fill()
      } else {
        ctx.lineWidth = 4
        ctx.lineJoin = 'round'
        ctx.strokeStyle = '#f8fcff'
        ctx.strokeText(name, u + w / 2, v + h / 2 + 1)
      }
      ctx.shadowColor = 'transparent'
      ctx.fillStyle = main ? 'white' : on ? '#1e2939' : '#303f54'
      ctx.fillText(name, u + w / 2, v + h / 2 + 0.8)
      ctx.restore()
    }
  if (active && active.product === 'wan' && layers[active.layer]) {
    const key = [active.a, active.b].sort().join('-')
    const siblings = groups.get(key) || []
    if (siblings.length > 1 && siblings.length <= 16) {
      const badges = arcs
        .filter((a) => siblings.some((l) => l.id === a.id))
        .sort((a, b) => siblings.findIndex((l) => l.id === a.id) - siblings.findIndex((l) => l.id === b.id))
      badges.forEach((arc, i) => {
        const l = byId.get(arc.id)!,
          on = l.id === selected || l.id === hover
        const text = bw(l.speed) + (l.kind === 'backup' ? ' 备' : '')
        ctx.font = '700 12px Manrope,"Microsoft YaHei",sans-serif'
        const w = ctx.measureText(text).width + 17,
          h = 23
        const t = 0.22 + ((i + 0.5) / badges.length) * 0.56
        const x = arc.a[0] * (1 - t) ** 2 + 2 * arc.c[0] * t * (1 - t) + arc.b[0] * t * t
        const y = arc.a[1] * (1 - t) ** 2 + 2 * arc.c[1] * t * (1 - t) + arc.b[1] * t * t
        const dist = Math.hypot(arc.a[0] - arc.b[0], arc.a[1] - arc.b[1])
        let a = x - w / 2,
          b = y - h / 2
        if (dist < 165 || blocks([a, b, a + w, b + h])) {
          const dir = arc.a[0] > c.w * 0.65 ? -1 : 1
          a = arc.a[0] + dir * 108 - w / 2
          b = arc.a[1] + (i - (siblings.length - 1) / 2) * 31 - 12
          if (dist < 1) {
            a = arc.mid[0] + dir * 80 - w / 2
            b = arc.mid[1] - 11 - i * 5
          }
          if (b < 5 || b + h > c.h - 4 || a < 2 || a + w > c.w - 4) return
          ctx.save()
          ctx.beginPath()
          ctx.moveTo(...arc.mid)
          ctx.lineTo(a + w / 2, b + h / 2)
          ctx.strokeStyle = on ? '#ed5068' : '#a5b3c4'
          ctx.setLineDash([2, 3])
          ctx.lineWidth = 1
          ctx.stroke()
          ctx.restore()
        }
        arc.badge = [a, b, a + w, b + h]
        used.push(arc.badge)
        ctx.save()
        ctx.beginPath()
        ctx.roundRect(a, b, w, h, 8)
        ctx.shadowColor = '#21355124'
        ctx.shadowBlur = 10
        ctx.shadowOffsetY = 3
        ctx.fillStyle = on ? '#e51433' : 'white'
        ctx.fill()
        ctx.strokeStyle = on ? '#d90728' : '#e8c6cb'
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.shadowColor = 'transparent'
        ctx.fillStyle = on ? 'white' : '#ae2441'
        ctx.fillText(text, a + w / 2, b + h / 2 + 0.5)
        ctx.restore()
      })
    }
  }
  if (layers.labels) {
    for (const r of [...areas].sort((a, b) => (atlas[a.id]?.level || 0) - (atlas[b.id]?.level || 0))) {
      const item = atlas[r.id]
      if (!item || counts.has(item.id) || focus === item.id) continue
      const level = item.level
      if ((level === 1 && c.z > 3.2) || (level === 2 && (c.z < 2.5 || c.z > 21)) || (level === 3 && c.z < 7))
        continue
      const [x, y] = screen(c, geo(item.label)),
        name = level === 3 ? item.name : cityName(item.name)
      const font = level === 1 ? 11 : level === 2 ? 12 : 11
      ctx.font = `500 ${font}px "Microsoft YaHei",sans-serif`
      const half = ctx.measureText(name).width / 2,
        rect = [x - half, y - 7, x + half, y + 7]
      if (blocks(rect, level === 1 ? 7 : 8)) continue
      used.push(rect)
      ctx.fillStyle = level === 1 ? '#74879b' : level === 2 ? '#60728a' : '#55677e'
      ctx.strokeStyle = '#f4f9fcdf'
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.strokeText(name, x, y)
      ctx.fillText(name, x, y)
    }
  }
  return { arcs, pins, areas }
}
export function pick(scene: Scene, c: Camera, x: number, y: number, ctx: C, area = false) {
  const badge = scene.arcs.find(
    (a) => a.badge && x >= a.badge[0] && y >= a.badge[1] && x <= a.badge[2] && y <= a.badge[3],
  )
  if (badge) return { line: badge.id }
  const hit = scene.pins
    .filter(
      (p) =>
        Math.hypot(p.x - x, p.y - y) < 9 ||
        (p.rect && x > p.rect[0] && x < p.rect[2] && y > p.rect[1] && y < p.rect[3]),
    )
    .sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y))[0]
  if (hit) return { place: hit.id }
  ctx.save()
  ctx.resetTransform()
  ctx.lineWidth = 11
  try {
    for (const width of [3, 8, 13]) {
      ctx.lineWidth = width
      for (const a of [...scene.arcs].reverse()) if (ctx.isPointInStroke(a.path, x, y)) return { line: a.id }
    }
    if (area) {
      const pt = world(c, x, y)
      for (const r of [...scene.areas].reverse()) if (ctx.isPointInPath(r.path, ...pt)) return { place: r.id }
    }
    return {}
  } finally {
    ctx.restore()
  }
}

