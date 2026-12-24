import { loadGeo } from './geo'
import React, { useRef, useLayoutEffect, useState, useEffect } from 'react'
import { ChevronDown, Minus, Plus, Layers, MapPin, X, Scan, ChevronRight, Globe2 } from 'lucide-react'
import {
  geo,
  screen,
  camera,
  home,
  fit,
  land,
  connections,
  build,
  loadTerrain,
  inView,
  pick,
  world,
  type View,
  type Point,
  type Scene,
  type Shape,
  type Details,
  type Terrain,
  type Layer,
  type Camera,
} from './atlas'
import type { Desk } from './desk'
import { address, bw, here, price, route, type Line } from '../core/schema'
import { PlaceField, Icon, Button } from './ui'

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
let country: Promise<Shape[]> | undefined, elevation: Promise<Terrain> | undefined
const districts = new Map<string, Details>()
const inFlight = new Map<string, Promise<Details>>()
async function getDistricts(id: string) {
  if (!inFlight.has(id)) {
    inFlight.set(
      id,
      loadGeo(id)
        .then((r) => {
          if (!r.ok) throw Error('未收录下级区划')
          return r.json()
        })
        .then((data) => ({ cities: build(data.cities), districts: build(data.districts) })),
    )
  }
  return inFlight.get(id)!
}
type MapDesk = Pick<
  Desk,
  | 'p'
  | 'atlas'
  | 'selected'
  | 'setSelected'
  | 'popup'
  | 'setPopup'
  | 'jump'
  | 'select'
  | 'preview'
  | 'canEdit'
  | 'calc'
  | 'open'
  | 'add'
>
export function NetworkMap({ d }: { d: MapDesk }) {
  const { atlas, selected, jump } = d
  const [layers, setLayers] = useState<Layer>({ plan: true, existing: true, labels: true, terrain: true })
  const [menu, setMenu] = useState(false),
    [tilt, setTilt] = useState(home.t)
  const [tip, setTip] = useState<{ k: string; x: number; y: number } | null>(null),
    [pickA, setA] = useState('')
  const [popover, movePopover] = useState<Point>([0, 0]),
    [size, setSize] = useState<Point>([960, 680])
  const [loadFail, setLoadFail] = useState(false)
  const bg = useRef<HTMLCanvasElement>(null),
    fg = useRef<HTMLCanvasElement>(null),
    root = useRef<HTMLDivElement>(null)
  const pre = useRef<View | null>(null)
  const baked = useRef<Camera | null>(null),
    redrawAfter = useRef(0),
    pad = 160
  const geoData = useRef<Shape[]>([]),
    relief = useRef<Terrain | undefined>(undefined),
    current = useRef<View>({ ...home })
  const scene = useRef<Scene>({ arcs: [], pins: [], areas: [] }),
    frame = useRef(0),
    animation = useRef(0),
    stroke = useRef(0),
    dirty = useRef(true)
  const drag = useRef<{ x: number; y: number; v: View; moved: boolean } | null>(null),
    hover = useRef('')
  const last = useRef({ d, layers })
  last.current = { d, layers }
  function cam() {
    return camera(current.current, root.current?.clientWidth || 1, root.current?.clientHeight || 1)
  }
  function render(redraw = false, pan = false) {
    if (redraw && !pan) dirty.current = true
    if (pan) {
      clearTimeout(redrawAfter.current)
      redrawAfter.current = window.setTimeout(() => render(true), 150)
    }
    if (frame.current) return
    frame.current = requestAnimationFrame((t) => {
      frame.current = 0
      if (!fg.current || !bg.current) return
      const { d, layers } = last.current,
        c = cam()
      const focus = d.popup
      const saved = baked.current
      const sx = saved ? c.s / saved.s : 1,
        sy = saved ? (sx * c.t) / saved.t : 1
      const tx = saved ? c.ox - saved.ox * sx + pad * (1 - sx) : 0,
        ty = saved ? c.oy - saved.oy * sy + pad * (1 - sy) : 0
      const reuse =
        saved &&
        Math.abs(tx + pad * (sx - 1)) <= pad * 0.9 + Math.max(0, (sx - 1) * c.w) &&
        Math.abs(ty + pad * (sy - 1)) <= pad * 0.9 + Math.max(0, (sy - 1) * c.h) &&
        sx > 0.74 &&
        sx < 2.5
      if (dirty.current || (!reuse && redraw)) {
        dirty.current = false
        baked.current = c
        Object.assign(bg.current.style, {
          transform: 'none',
          transformOrigin: 'top left',
          width: c.w + pad * 2 + 'px',
          height: c.h + pad * 2 + 'px',
          left: -pad + 'px',
          top: -pad + 'px',
        })
        const expanded = { ...c, w: c.w + 2 * pad, h: c.h + 2 * pad, ox: c.ox + pad, oy: c.oy + pad }
        scene.current.areas = land(
          bg.current,
          expanded,
          geoData.current,
          districts,
          relief.current,
          layers,
          focus,
        )
        if (c.z > 1.88)
          for (const r of geoData.current) {
            if (!inView(c, r) || !atlas[r.id] || districts.has(r.id) || inFlight.has(r.id)) continue
            void getDistricts(r.id)
              .then((data) => {
                districts.set(r.id, data)
                render(true)
              })
              .catch(() => {})
          }
      } else if (saved) {
        bg.current.style.transform = 'matrix(' + sx + ',0,0,' + sy + ',' + tx + ',' + ty + ')'
      }
      if (focus && atlas[focus]) movePopover(screen(c, geo(atlas[focus].center)))
      const progress =
        reduced() || !stroke.current ? 1 : Math.min(1, Math.max(0.02, (t - stroke.current) / 460))
      scene.current = connections(
        fg.current,
        c,
        {
          atlas,
          lines: d.preview?.lines || d.p.draft.lines,
          selected: d.selected,
          hover: hover.current,
          layers,
          changes: new Set(d.preview?.ids || []),
          focus,
          progress,
        },
        scene.current.areas,
      )
      if (progress < 1) render()
    })
  }
  function animate(target: View, ms = 470) {
    cancelAnimationFrame(animation.current)
    const original = { ...current.current },
      t = performance.now()
    function next(at: number) {
      const f = reduced() || ms === 0 ? 1 : Math.min(1, (at - t) / ms),
        s = 1 - (1 - f) ** 3
      const z = original.z * (target.z / original.z) ** s
      const v = (a: number, b: number) => a + (b - a) * s
      const weight =
        original.z === target.z ? s : (((z - original.z) / (target.z - original.z)) * target.z) / z
      current.current = {
        x: original.x + (target.x - original.x) * weight,
        y: original.y + (target.y - original.y) * weight,
        z,
        t: v(original.t, target.t),
      }
      render(true, f < 1)
      if (f < 1) animation.current = requestAnimationFrame(next)
      else {
        current.current = target
        setTilt(target.t)
        render(true)
      }
    }
    animation.current = requestAnimationFrame(next)
  }
  function zoomAt(factor: number, x?: number, y?: number, smooth = false) {
    const c = cam(),
      v = current.current,
      z = Math.max(0.65, Math.min(125, v.z * factor))
    const a = world(c, x ?? c.w / 2, y ?? c.h / 2)
    const target = { ...v, z, x: a[0] + ((v.x - a[0]) * v.z) / z, y: a[1] + ((v.y - a[1]) * v.z) / z }
    if (smooth) {
      animate(target, 330)
      return
    }
    cancelAnimationFrame(animation.current)
    current.current = target
    render(true, true)
  }
  function focus(code: string) {
    d.setPopup(code)
    setTip(null)
    setMenu(false)
    if (!atlas[code]) return
    const [x, y] = geo(atlas[code].center)
    const city = ['110000', '120000', '310000', '500000', '810000', '820000'].includes(code)
    animate({
      x,
      y,
      z: atlas[code].level === 3 ? 36 : atlas[code].level === 2 || city ? 16 : 5,
      t: Math.max(0.83, current.current.t),
    })
  }
  function fitAll(line?: Line) {
    const c = cam(),
      points = (line ? [line] : d.p.draft.lines.filter((l) => layers[l.layer]))
        .flatMap((l) => [l.a, l.b])
        .filter((k) => atlas[k])
        .map((k) => geo(atlas[k].center))
    d.setPopup('')
    setTip(null)
    animate(fit(current.current, c.w, c.h, points))
  }
  useLayoutEffect(() => {
    let live = true
    const canvas = fg.current!,
      host = root.current!
    const r = new ResizeObserver(() => {
      setSize([host.clientWidth, host.clientHeight])
      render(true)
    })
    r.observe(host)
    country ??= loadGeo('national')
      .then((r) => r.json())
      .then(build)
    country
      .then((v) => {
        if (live) {
          geoData.current = v
          render(true)
        }
      })
      .catch(() => setLoadFail(true))
    elevation ??= loadTerrain()
    elevation
      .then((t) => {
        if (live) {
          relief.current = t
          render(true)
        }
      })
      .catch(() => {})
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      zoomAt(
        Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.0019),
        e.clientX - rect.left,
        e.clientY - rect.top,
      )
      setTip(null)
    }
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      live = false
      clearTimeout(redrawAfter.current)
      cancelAnimationFrame(frame.current)
      cancelAnimationFrame(animation.current)
      frame.current = 0
      r.disconnect()
      canvas.removeEventListener('wheel', wheel)
    }
  }, [])
  useEffect(() => {
    render(true)
  }, [d.popup, layers])
  useEffect(() => {
    render()
  }, [d.p, d.preview])
  useEffect(() => {
    if (!d.preview) {
      if (pre.current) {
        const v = pre.current
        pre.current = null
        animate(v)
      }
      return
    }
    pre.current = { ...current.current }
    const visible = d.preview.lines.filter((l) => d.preview?.ids.includes(l.id))
    const points = visible
      .flatMap((l) => [l.a, l.b])
      .filter((k) => atlas[k])
      .map((k) => geo(atlas[k].center))
    setLayers((prev) => ({ ...prev, plan: true }))
    const c = cam(),
      dest = fit(current.current, c.w, c.h, points)
    if (c.w < 750) dest.y += (c.h * 0.18) / (dest.z * camera(home, c.w, c.h).s * dest.t)
    if (points.length) animate(dest, 550)
  }, [d.preview])
  useEffect(() => {
    if (selected) stroke.current = performance.now()
    render()
  }, [selected])
  useEffect(() => {
    if (jump?.id) {
      const l = d.p.draft.lines.find((l) => l.id === jump.id)
      if (l) {
        setLayers((x) => ({ ...x, [l.layer]: true }))
        fitAll(l)
      }
    }
  }, [jump])
  useEffect(() => {
    const v = d.p.draft.lines
      .flatMap((l) => [l.a, l.b])
      .filter((id) => atlas[id])
      .map((k) => geo(atlas[k].center))
    const c = cam()
    const start = v.length ? fit(home, c.w, c.h, v) : home
    animate(start.z > 2.2 ? { ...start, z: Math.min(22, start.z) } : home, 0)
    setA('')
    setLayers({ plan: true, existing: true, labels: true, terrain: true })
  }, [d.p.id])
  function find(e: React.PointerEvent<HTMLCanvasElement>, area = false) {
    const rect = fg.current!.getBoundingClientRect()
    const x = e.clientX - rect.left,
      y = e.clientY - rect.top
    return { ...pick(scene.current, cam(), x, y, fg.current!.getContext('2d')!, area), x, y }
  }
  function press(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, v: { ...current.current }, moved: false }
    setMenu(false)
    setTip(null)
    cancelAnimationFrame(animation.current)
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const state = drag.current
    if (state) {
      const dx = e.clientX - state.x,
        dy = e.clientY - state.y
      if (Math.abs(dx) + Math.abs(dy) > 4) state.moved = true
      if (state.moved) {
        const c = cam()
        current.current = { ...state.v, x: state.v.x - dx / c.s, y: state.v.y - dy / (c.s * c.t) }
        e.currentTarget.style.cursor = 'grabbing'
        render(true, true)
      }
      return
    }
    const hit = find(e)
    e.currentTarget.style.cursor = hit.line || hit.place ? 'pointer' : 'grab'
    if (hover.current !== (hit.line || '')) {
      hover.current = hit.line || ''
      render()
    }
    if (hit.line) setTip({ k: hit.line, x: hit.x, y: hit.y })
    else if (tip) setTip(null)
  }
  function up(e: React.PointerEvent<HTMLCanvasElement>) {
    const state = drag.current
    drag.current = null
    e.currentTarget.style.cursor = 'grab'
    if (!state || state.moved) return
    const hit = find(e, true)
    if (hit.line) {
      d.select(hit.line)
      setTip(null)
      hover.current = ''
      render()
    } else if (hit.place) {
      const point = atlas[hit.place]
      if (!point) return
      if (pickA && hit.place !== pickA) {
        d.add({ a: pickA, b: hit.place })
        setA('')
      } else {
        movePopover(screen(cam(), geo(point.center)))
        d.setPopup(hit.place)
      }
    } else {
      d.setPopup('')
      d.setSelected('')
    }
  }
  const related = d.p.draft.lines.filter((l) => l.a === d.popup || l.b === d.popup)
  const hovered = tip && d.p.draft.lines.find((l) => l.id === tip.k)
  const reset = () => {
    d.setPopup('')
    setMenu(false)
    setA('')
    animate(home)
  }
  const hasFocus = !!atlas[d.popup]
  return (
    <div ref={root} className="map-stage">
      <canvas ref={bg} className="geo-bg" aria-hidden="true" />
      <canvas
        ref={fg}
        className="geo-fg"
        tabIndex={0}
        aria-label="交互组网地图。方向键平移，加减键缩放，按零回全国。"
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          drag.current = null
        }}
        onPointerLeave={() => {
          hover.current = ''
          setTip(null)
          render()
        }}
        onDoubleClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          d.setPopup('')
          zoomAt(1.8, e.clientX - r.left, e.clientY - r.top, true)
        }}
        onKeyDown={(e) => {
          if (e.key === '+' || e.key === '=') zoomAt(1.5, undefined, undefined, true)
          else if (e.key === '-') zoomAt(0.67, undefined, undefined, true)
          else if (e.key === '0') reset()
          else if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            const v = current.current
            animate(
              {
                ...v,
                x: v.x + ((e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * 60) / cam().s,
                y: v.y + ((e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0) * 60) / cam().s,
              },
              170,
            )
          }
        }}
      />
      {loadFail && <div className="map-error">底图未载入，请检查离线包是否完整</div>}
      <div className="map-top">
        <PlaceField
          atlas={atlas}
          value=""
          set={(code) => {
            if (pickA && code) {
              d.add({ a: pickA, b: code })
              setA('')
            } else focus(code)
          }}
          map
          placeholder="搜索城市、区县或行政区划代码"
        />
        <div className="map-tools">
          <button className="map-tool glass" title="回到全国" aria-label="回到全国" onClick={reset}>
            <Globe2 />
            <span>全国</span>
          </button>
          <button
            className={'map-tool glass ' + (menu ? 'active' : '')}
            aria-label="图层"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <Layers />
            <span>图层</span>
            <ChevronDown />
          </button>
        </div>
      </div>
      {menu && (
        <div className="layer-card floater">
          <b>地图显示</b>
          {(
            [
              ['plan', '拟建线路'],
              ['existing', '已有服务'],
              ['labels', '地点名称'],
              ['terrain', '地形阴影'],
            ] as const
          ).map(([k, title]) => (
            <label key={k}>
              {title}
              <input
                type="checkbox"
                checked={layers[k]}
                onChange={() => setLayers({ ...layers, [k]: !layers[k] })}
              />
            </label>
          ))}
          <label>
            倾斜{' '}
            <input
              aria-label="地图倾斜"
              type="range"
              min=".58"
              step=".01"
              max="1"
              value={tilt}
              onChange={(e) => {
                const n = +e.target.value
                setTilt(n)
                current.current.t = n
                render(true)
              }}
            />
          </label>
          <small>地理定位参考，不作为计费边界</small>
        </div>
      )}
      {pickA && (
        <div className="picking glass">
          <MapPin />从 {here(atlas, pickA)} 出发，选择另一端
          <Icon title="取消选点" onClick={() => setA('')}>
            <X />
          </Icon>
        </div>
      )}
      <div className="map-side">
        <div className="control-group glass">
          <Icon title="聚焦方案" onClick={() => fitAll()}>
            <Scan />
          </Icon>
          <Icon
            title={tilt > 0.91 ? '3D 倾斜' : '2D 俯视'}
            onClick={() => {
              const v = current.current
              animate({ ...v, t: v.t > 0.91 ? 0.74 : 1 })
            }}
          >
            <span className="dim">{tilt > 0.91 ? '3D' : '2D'}</span>
          </Icon>
        </div>
        <div className="control-group glass">
          <Icon title="放大" onClick={() => zoomAt(1.6, undefined, undefined, true)}>
            <Plus />
          </Icon>
          <Icon title="缩小" onClick={() => zoomAt(1 / 1.6, undefined, undefined, true)}>
            <Minus />
          </Icon>
        </div>
      </div>
      <div className="legend glass">
        {(['plan', 'existing'] as const).map((k) => (
          <button
            key={k}
            className={k}
            aria-pressed={layers[k]}
            onClick={() => setLayers({ ...layers, [k]: !layers[k] })}
          >
            <i />
            {k === 'plan' ? '拟建线路' : '已有服务'}
          </button>
        ))}
      </div>
      <button className="source-link" onClick={() => d.open('help')}>
        DataV · 高德地图　地形 Mapzen　仅供演示
      </button>
      {tip && hovered && !hasFocus && (
        <div
          className="map-tip"
          style={{ left: Math.max(10, Math.min(size[0] - 218, tip.x + 14)), top: Math.max(12, tip.y - 71) }}
        >
          <b>{route(hovered, atlas)}</b>
          <span>
            {bw(hovered.speed)}　{price(d.calc.byId[tip.k]?.gross)} / {d.calc.byId[tip.k]?.unit}
          </span>
        </div>
      )}
      {hasFocus && (
        <div
          className="place-card floater"
          style={{
            left: Math.max(12, Math.min(size[0] - 264, popover[0] + 18)),
            top: Math.max(66, Math.min(size[1] - 265, popover[1] - 80)),
          }}
        >
          <div className="row between">
            <b>{atlas[d.popup].name}</b>
            <Icon title="关闭地点" onClick={() => d.setPopup('')}>
              <X />
            </Icon>
          </div>
          <small>
            {address(atlas, d.popup)}　{d.popup.startsWith('TW-') ? '本地索引 ' : ''}
            {d.popup}
          </small>
          <div className="row">
            <Button onClick={() => focus(d.popup)}>定位</Button>
            {d.canEdit && (
              <Button
                kind="red"
                onClick={() => {
                  setA(d.popup)
                  d.setPopup('')
                }}
              >
                设为起点
              </Button>
            )}
          </div>
          {d.canEdit && (
            <button
              className="plain-link"
              onClick={() => d.add({ a: d.popup, b: '', product: 'net', speed: 100 })}
            >
              添加互联网出口
            </button>
          )}
          {related.length > 0 && (
            <div className="place-links">
              {related.map((l) => (
                <button key={l.id} onClick={() => d.select(l.id)}>
                  <span>{route(l, atlas)}</span>
                  {bw(l.speed)}
                  <ChevronRight />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
