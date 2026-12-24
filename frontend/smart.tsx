import { useEffect, useRef, useState } from 'react'
import {
  Sparkles,
  ArrowUp,
  ArrowRight,
  ChevronDown,
  X,
  LoaderCircle,
  CornerDownLeft,
  Settings2,
  ChevronRight,
  ChevronUp,
  Plus,
} from 'lucide-react'
import { price, bw, route, signed } from '../core/schema'
import { approvalName, calculate } from '../core/pricing'
import { extractIntent, planChange } from '../core/interpret'
import { post } from './client'
import type { Desk } from './desk'
import { Button, Icon, Notice } from './ui'
const example = '把接入郑州总部的 20M 主线升到 100M，许昌除外，备线保持原配置，算一下全年多花多少钱'
export function Smart({ d }: { d: Desk }) {
  const [active, setActive] = useState(false),
    [error, setError] = useState(''),
    [busy, wait] = useState(false)
  const [more, expand] = useState(false),
    [fold, collapse] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const v = d.preview
  useEffect(() => {
    function off(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setActive(false)
    }
    window.addEventListener('pointerdown', off)
    return () => window.removeEventListener('pointerdown', off)
  }, [])
  async function preview() {
    const txt = d.quick.trim()
    if (!txt || busy) return
    wait(true)
    setError('')
    try {
      const state = await d.flush()
      let intent = extractIntent(txt, d.atlas)
      if (typeof intent === 'string') {
        setError(intent)
        return
      }
      let note = '本机规则解析'
      if (d.model) {
        try {
          const m = await post('model', { ...state, model: d.model, task: 'intent', text: txt })
          if (m.verified) {
            intent = m.intent
            note = m.model + ' 与规则校验一致'
          } else note = '模型与规则未达成一致，以下仅显示规则预览，请核对范围'
        } catch {
          note = '本机模型不可用，已用规则解析'
        }
      }
      if (typeof intent === 'string') return
      const { next, changed, excluded } = planChange(d.p.draft.lines, intent, d.atlas)
      if (!changed.length) {
        setError('没有可调整的线路。请核对地点、原带宽、主备以及锁定状态。')
        return
      }
      d.previewLines({ lines: next, ids: changed, excluded, title: '批量升降档 · ' + bw(intent.to), note })
      setActive(false)
      expand(false)
      collapse(false)
    } catch (e: any) {
      setError(e.message)
    } finally {
      wait(false)
    }
  }
  if (v) {
    const calc = calculate({ ...d.p.draft, lines: v.lines }, d.p.book, d.atlas, d.p.sources, d.p.grants)
    const map = Object.fromEntries(d.p.draft.lines.map((l) => [l.id, l]))
    const incomplete = calc.unresolved > 0 || d.calc.unresolved > 0
    const changes = v.lines.filter((l) => v.ids.includes(l.id))
    return (
      <div className={'change glass ' + (fold ? 'folded' : '')} data-testid="change-preview">
        <div className="row between preview-head">
          <b>
            预览调整 <em>{v.ids.length} 条</em>
          </b>
          <button className="link compact-map" onClick={() => collapse(!fold)}>
            {fold ? '展开差价' : '查看地图'}
          </button>
          <Icon title="取消预览" onClick={() => d.setPreview(null)}>
            <X />
          </Icon>
        </div>
        <span className="muted preview-note">{v.note}</span>
        <div className="impact">
          <div>
            <small>调整前</small>
            <b>{price(d.calc.total)}</b>
          </div>
          <ArrowRight />
          <div>
            <small>调整后{incomplete ? '小计' : ''}</small>
            <b>{price(calc.total)}</b>
          </div>
          <div>
            <small>全年月租差额</small>
            <b className="accent">{incomplete ? '待核价' : signed(calc.annual - d.calc.annual)}</b>
          </div>
        </div>
        <div className="change-rows">
          {changes.map((l) => {
            const a = d.calc.byId[l.id],
              b = calc.byId[l.id]
            return (
              <button className="change-item" type="button" key={l.id} onClick={() => d.select(l.id, true)}>
                <span>{route(l, d.atlas)}</span>
                <strong>
                  {bw(map[l.id].speed)} → {bw(l.speed)}
                </strong>
                <small>
                  {a.approval === b.approval
                    ? approvalName[b.approval] + '不变'
                    : approvalName[a.approval] + ' → ' + approvalName[b.approval]}
                </small>
                <b>{a.sum == null || b.sum == null ? '待核' : signed(b.sum - a.sum)}</b>
              </button>
            )
          })}
          <button className="why-skip" onClick={() => expand(!more)}>
            {v.excluded.length ? '排除 ' + v.excluded.length + ' 条' : '查看调整清单'}
            {more ? <ChevronUp /> : <ChevronDown />}
          </button>
          {more &&
            v.excluded.map((e) => (
              <div className="row between faded" key={e.id}>
                <span>{route(map[e.id], d.atlas)}</span>
                <span>{e.reason}</span>
              </div>
            ))}
        </div>
        <div className="preview-actions row">
          <div className="row">
            <Button kind="soft" onClick={() => d.setPreview(null)}>
              取消
            </Button>
            <Button kind="red" onClick={d.confirmPreview}>
              确认应用
            </Button>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className={'smart ' + (active ? 'focused' : '')} ref={ref}>
      {active && (
        <div className="suggest floater">
          <div className="row between">
            <b>{d.model || '离线规则'}</b>
            <button className="link" onClick={() => d.open('model')}>
              <Settings2 />
              模型设置
            </button>
          </div>
          {error && <Notice kind="warn">{error}</Notice>}
          <button
            className="prompt-example"
            onClick={() => {
              d.setQuick(example)
              setError('')
              document.getElementById('smart-input')?.focus()
            }}
          >
            <Sparkles />
            <span>{example}</span>
            <CornerDownLeft />
          </button>
          <button className="prompt-example" onClick={() => d.open('text')}>
            <Plus />
            从需求描述新增线路
            <ChevronRight />
          </button>
        </div>
      )}
      <form
        className="smart-field glass"
        onSubmit={(e) => {
          e.preventDefault()
          void preview()
        }}
      >
        <span className="spark">
          <Sparkles />
        </span>
        <input
          id="smart-input"
          aria-label="智能调整"
          autoComplete="off"
          value={d.quick}
          placeholder="描述调整需求，试试「把郑州主线升到 100M」"
          onChange={(e) => {
            d.setQuick(e.target.value)
            setActive(true)
            setError('')
          }}
          onFocus={() => setActive(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setActive(false)
              e.currentTarget.blur()
              e.stopPropagation()
            }
          }}
        />
        <button
          type="submit"
          title="生成变更预览"
          aria-label="生成变更预览"
          disabled={busy}
          onClick={() => {
            if (!d.quick) document.getElementById('smart-input')?.focus()
          }}
        >
          {busy ? <LoaderCircle className="spin" /> : <ArrowUp />}
        </button>
      </form>
    </div>
  )
}
