import { useMemo, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ChevronRight,
  Undo2,
  Sparkles,
  RotateCcw,
  MapPin,
  Info,
  LockKeyhole,
  ChartNoAxesCombined,
} from 'lucide-react'
import { NetworkMap } from '../frontend/Map'
import { Button, Icon, Label, RouteIcon, MoneyFlip, Sheet, Notice } from '../frontend/ui'
import { type Desk, type Preview } from '../frontend/desk'
import { sampleBook, demoDraft } from '../core/demo'
import { calculate } from '../core/pricing'
import { planChange, extractIntent } from '../core/interpret'
import { solve } from '../core/budget'
import { type Atlas, type Line, type Project, price, bw, signed, route } from '../core/schema'
import '../frontend/theme.css'
import '../frontend/panels.css'
import './try.css'
const sample = '把接入郑州总部的 20M 主线升到 100M，许昌除外，备线不变'
type Mode = 'origin' | 'up' | 'budget' | 'custom'
type State = { mode: Mode; lines: Line[] }
function Trial({ atlas, first }: { atlas: Atlas; first: Project }) {
  const [history, setHistory] = useState<State[]>([{ mode: 'origin', lines: first.draft.lines }])
  const { mode, lines } = history[history.length - 1]
  const [selected, setSelected] = useState(''),
    [popup, setPopup] = useState(''),
    [jump, setJump] = useState<{ id: string; at: number } | null>(null)
  const [prompt, type] = useState(sample),
    [error, fail] = useState(''),
    [cash, budget] = useState(410000)
  const [modal, open] = useState<'' | 'help' | 'prompt' | 'limit' | 'review'>('')
  const [candidate, preview] = useState<Preview | null>(null)
  const [n, choose] = useState(1)
  const project = useMemo(() => ({ ...first, draft: { ...first.draft, lines } }), [lines, first])
  const calc = useMemo(
    () => calculate(project.draft, first.book, atlas, first.sources),
    [project, atlas, first],
  )
  const original = useMemo(() => calculate(first.draft, first.book, atlas, first.sources), [first, atlas])
  const change = useMemo(
    () => lines.filter((l) => original.byId[l.id].sum !== calc.byId[l.id].sum),
    [lines, calc, original],
  )
  const baseline = first.draft.lines,
    active = lines.find((l) => l.id === selected)
  const proposed = useMemo(
    () =>
      candidate
        ? calculate({ ...first.draft, lines: candidate.lines }, first.book, atlas, first.sources)
        : null,
    [candidate, first, atlas],
  )
  const result = useMemo(() => solve(first, atlas, Math.round(cash * 100), true, true), [first, atlas, cash])
  const option = result.plans[n] || result.plans[0]
  function select(key: string, locate = false) {
    setSelected(key)
    setPopup('')
    if (locate) setJump({ id: key, at: Date.now() })
  }
  function commit(next: Line[], m: Mode, keep = false) {
    setHistory((h) => [...h.slice(-25), { mode: m, lines: next }])
    if (!keep) select('')
    open('')
    preview(null)
    fail('')
  }
  function revert() {
    if (history.length > 1) {
      setHistory((h) => h.slice(0, -1))
      select('')
    }
  }
  function fromPrompt() {
    const intent = extractIntent(prompt, atlas)
    if (typeof intent === 'string') {
      fail(intent)
      return
    }
    const x = planChange(lines, intent, atlas)
    if (!x.changed.length) {
      fail('本方案没有符合条件的可改线路。可以先还原原方案。')
      return
    }
    const missing = x.next.some(
      (l) =>
        x.changed.includes(l.id) &&
        !first.book[l.product === 'net' ? 'net' : 'wan'].some((t) => t.speed === l.speed),
    )
    if (missing) {
      fail('演示费表没有这个带宽档位，请尝试 20M、50M 或 100M。')
      return
    }
    preview({
      ids: x.changed,
      lines: x.next,
      title: '调整预览',
      excluded: x.excluded,
      note: '仅改变筛选出的拟建线路',
    })
    open('review')
    fail('')
  }
  function changeOne(v: number) {
    if (!active || active.locked || active.speed === v || v < active.minSpeed) return
    commit(
      lines.map((l) => (l.id === active.id ? { ...l, speed: v, offer: null } : l)),
      'custom',
      true,
    )
  }
  const mapView = {
    p: project,
    atlas,
    selected,
    setSelected,
    popup,
    setPopup,
    jump,
    select,
    preview: candidate,
    canEdit: false,
    calc,
    open: () => open('help'),
    add: () => open('help'),
  } satisfies Pick<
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
  function goUp() {
    const intent = extractIntent(sample, atlas)
    if (typeof intent === 'string') return
    commit(planChange(baseline, intent, atlas).next, 'up')
  }
  function reset() {
    select('')
    commit(baseline, 'origin')
  }
  useEffect(() => {
    if (!selected) return
    document
      .querySelector('.trial-list .chosen-route')
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        modal ||
        (event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,select,[contenteditable]'))
      )
        return
      if (event.key === '/' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        document.querySelector<HTMLInputElement>('.map-find input')?.focus()
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault()
        revert()
      }
      if (event.key === 'Escape') select('')
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [modal, history])
  const changesText = change.length ? change.length + ' 条调整' : '11 项计入'
  const start = original.total
  const featured = lines
    .filter((l) => l.layer === 'plan')
    .sort((a, b) => +change.includes(b) - +change.includes(a))
  return (
    <div className="trial">
      <header className="trial-head">
        <a href="../" className="return">
          <ArrowLeft />
          <img src="../assets/icon.svg" alt="" />
          联通智链
        </a>
        <div className="path-tabs">
          <button onClick={reset} aria-pressed={mode === 'origin'}>
            原方案
          </button>
          <button onClick={goUp} aria-pressed={mode === 'up'}>
            主线升档
          </button>
          <button
            aria-pressed={mode === 'budget'}
            onClick={() => {
              choose(1)
              budget(410000)
              open('limit')
            }}
          >
            预算推演
          </button>
        </div>
        <div className="row">
          <span className="demo-tag">虚构数据</span>
          <Icon title="体验说明" onClick={() => open('help')}>
            <Info />
          </Icon>
        </div>
      </header>
      <main className="trial-stage stage">
        <div className="trial-map">
          <NetworkMap d={mapView} />
        </div>
        <aside className="trial-panel glass">
          <div className="tp-head">
            <div className="row between">
              <b>星瀚科技 · 全国组网</b>
              <Icon title="还原原方案" onClick={reset}>
                <RotateCcw />
              </Icon>
            </div>
            <div className="row between">
              <small>含税年费</small>
              <small>{changesText}</small>
            </div>
            <div className="value" aria-live="polite">
              <span>¥</span>
              <MoneyFlip amount={calc.total} />
            </div>
            <small className={calc.total > start ? 'accent' : calc.total < start ? 'positive' : ''}>
              {mode === 'origin'
                ? '含税年费，已有服务不计入总价'
                : calc.total === start
                  ? '与原方案年费相同'
                  : '相对原方案　' + signed(calc.total - start)}
            </small>
          </div>
          <div className="trial-list">
            {featured.map((l) => (
              <button
                key={l.id}
                className={[
                  l.id === selected ? 'chosen-route' : '',
                  change.includes(l) ? 'updated' : '',
                ].join(' ')}
                onClick={() => select(l.id)}
              >
                <RouteIcon l={l} />
                <div>
                  <b>
                    <Label l={l} d={atlas} />
                  </b>
                  <small>
                    {l.kind === 'backup' ? '备线' : l.product === 'net' ? '总部出口' : '主线'} ·{' '}
                    {price(calc.byId[l.id].sum)}/年
                  </small>
                </div>
                {l.locked && <LockKeyhole />}
                <span>{bw(l.speed)}</span>
                <ChevronRight />
              </button>
            ))}
          </div>
          <div className="trial-foot">
            <Button
              kind="red"
              onClick={() => {
                fail('')
                open('prompt')
              }}
            >
              <Sparkles />
              一句话改带宽
            </Button>
            <Icon title="撤销刚才的修改" disabled={history.length === 1} onClick={revert}>
              <Undo2 />
            </Icon>
          </div>
        </aside>
        {active && (
          <div className="trial-edit glass">
            <div className="row between">
              <b>
                {route(active, atlas)}　
                {active.product === 'net' ? '总部出口' : active.kind === 'backup' ? '备线' : '主线'}
              </b>
              <button className="link" onClick={() => select(active.id, true)}>
                <MapPin />
                定位
              </button>
              <button className="link" onClick={() => select('')}>
                关闭
              </button>
            </div>
            {active.layer === 'existing' ? (
              <p>已有服务，保持 {bw(active.speed)}，本次不另收费。</p>
            ) : active.locked ? (
              <p>此线路已锁定在 {bw(active.speed)}，试算会保留原配置。</p>
            ) : (
              <>
                <div className="edit-speed">
                  {[10, 20, 50, 100, 200].map((v) => (
                    <button
                      key={v}
                      disabled={v < active.minSpeed}
                      aria-pressed={active.speed === v}
                      onClick={() => changeOne(v)}
                    >
                      {bw(v)}
                    </button>
                  ))}
                </div>
                <small>
                  当前 {price(calc.byId[active.id].gross)}/月，{price(calc.byId[active.id].sum)}/年
                </small>
              </>
            )}
          </div>
        )}
      </main>
      {modal === 'help' && (
        <Sheet title="试算这套方案" close={() => open('')}>
          <p className="help-text">
            点击地图上的线路或列表项可以换档。按 / 搜索地点，Ctrl + Z
            撤销调整。选择「主线升档」重现影片里的变更，或输入自选条件。预算推演总是从原方案出发，锁定总部出口与备线。
          </p>
          <Notice>
            计算全部在浏览器内完成，刷新即恢复。请勿输入客户资料。仅使用虚构数据，不代表正式资费和审批。
          </Notice>
          <p className="help-text">
            本页为可交互的案例节选，文件导入、历史版本、审单和交付请使用 Windows
            版。区划和地形仅供学习演示，采用 DataV、高德、taiwan-atlas 与 Mapzen 数据，非施工或计费依据。
          </p>
          <a href="../" className="link">
            返回作品页
          </a>
        </Sheet>
      )}
      {modal === 'prompt' && (
        <Sheet
          title="一句话改带宽"
          close={() => open('')}
          footer={
            <>
              <Button
                kind="soft"
                onClick={() => {
                  type(sample)
                  fail('')
                }}
              >
                填入示例
              </Button>
              <Button kind="red" onClick={fromPrompt}>
                预览差价
              </Button>
            </>
          }
        >
          <textarea
            rows={4}
            aria-label="带宽调整条件"
            maxLength={180}
            value={prompt}
            onChange={(e) => type(e.target.value)}
          />
          <p className="help-text">试试“把郑州到成都的主线升到 100M”。仅操作此虚构案例，文本不离开浏览器。</p>
          {error && <Notice kind="warn">{error}</Notice>}
        </Sheet>
      )}
      {modal === 'review' && candidate && proposed && (
        <Sheet
          title={'将调整 ' + candidate.ids.length + ' 条线路'}
          close={() => {
            preview(null)
            open('')
          }}
          footer={
            <>
              <Button
                kind="soft"
                onClick={() => {
                  preview(null)
                  open('prompt')
                }}
              >
                返回修改
              </Button>
              <Button kind="red" onClick={() => commit(candidate.lines, 'custom')}>
                确认应用
              </Button>
            </>
          }
        >
          <div className="impact">
            <div>
              <small>调整前</small>
              <b>{price(calc.total)}</b>
            </div>
            <div>
              <small>调整后</small>
              <b>{price(proposed.total)}</b>
            </div>
            <div>
              <small>全年差额</small>
              <b className="accent">{signed(proposed.total - calc.total)}</b>
            </div>
          </div>
          {candidate.lines
            .filter((l) => candidate.ids.includes(l.id))
            .map((l) => (
              <div className="row between" key={l.id}>
                <b>{route(l, atlas)}</b>
                <span>
                  {bw(lines.find((p) => p.id === l.id)!.speed)} → {bw(l.speed)}
                </span>
              </div>
            ))}
          <Notice>其余 {lines.length - candidate.ids.length} 项保持原配置。点击确认后可撤销。</Notice>
        </Sheet>
      )}
      {modal === 'limit' && (
        <Sheet
          title="预算推演"
          close={() => open('')}
          footer={
            <>
              <Button kind="soft" onClick={() => open('')}>
                保留当前方案
              </Button>
              <Button kind="red" disabled={!option} onClick={() => option && commit(option.lines, 'budget')}>
                应用试算
              </Button>
            </>
          }
        >
          <div className="row">
            <ChartNoAxesCombined />
            年度预算（元）
            <input
              type="number"
              min={1}
              max={10000000}
              step={1000}
              value={cash || ''}
              onChange={(e) => budget(Math.min(10000000, Math.floor(+e.target.value)))}
              aria-label="年度预算"
            />
          </div>
          <small>从 511,632 元的原方案出发，固定 12 个月，保护总部和备线。</small>
          {option ? (
            <>
              <div className="scenario-list">
                {result.plans.map((v, i) => (
                  <button key={v.name} className={v === option ? 'chosen' : ''} onClick={() => choose(i)}>
                    <b>{v.name}</b>
                    <strong>{price(v.total)}</strong>
                    <small>调整 {v.changes.length} 条</small>
                  </button>
                ))}
              </div>
              <div className="row between budget-note">
                <span>比原方案节省 {price(original.total - option.total)}</span>
                <b>低于预算 {price(Math.round(cash * 100) - option.total)}</b>
              </div>
              <div className="diff-list plan-diffs">
                {option.changes.map((row) => (
                  <div key={row.id}>
                    <div className="row between">
                      <b>
                        {route(
                          lines.find((l) => l.id === row.id)!,
                          atlas,
                        )}
                      </b>
                      <strong>省 {price(row.before - row.after)}</strong>
                    </div>
                    <small>{row.reason}</small>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <Notice kind={result.possible ? 'ok' : 'warn'}>{result.reason}</Notice>
          )}
        </Sheet>
      )}
    </div>
  )
}
async function main() {
  const rows = await (await fetch('geo/places.json')).json()
  const atlas = Object.fromEntries(rows.map((p: any) => [p.id, p]))
  const p: Project = {
    ...demoDraft(atlas),
    book: sampleBook(),
    rev: 1,
    stage: 'draft',
    updated: '',
    id: 'demo',
    files: [],
  }
  createRoot(document.querySelector('#root')!).render(<Trial atlas={atlas} first={p} />)
}
main().catch(() => {
  document.querySelector('#root')!.textContent = '未能加载本地试算数据，请刷新重试。'
})
