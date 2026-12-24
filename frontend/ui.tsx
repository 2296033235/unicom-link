import React, { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  ChevronDown,
  MapPin,
  Search,
  X,
  ArrowRight,
  Globe,
  Network,
  ShieldCheck,
  Boxes,
  Info,
  LoaderCircle,
  AlertTriangle,
} from 'lucide-react'
import {
  address,
  searchPlaces,
  type Atlas,
  type Line,
  type Place,
  route,
  price,
  fmt,
  here,
} from '../core/schema'
import type { Desk } from './desk'
export const Button = ({
  title,
  children,
  kind = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: string }) => (
  <button type="button" title={title} aria-label={title} className={'button ' + kind} {...rest}>
    {children}
  </button>
)
export const Icon = ({
  title,
  children,
  kind = '',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: string }) => (
  <button type="button" title={title} aria-label={title} className={'icon ' + kind} {...rest}>
    {children}
  </button>
)
export function Segment<T extends string>({
  items,
  value,
  onChange,
  small = false,
}: {
  items: [T, ReactNode][]
  value: T
  onChange: (v: T) => void
  small?: boolean
}) {
  return (
    <div
      className={'segment' + (small ? ' compact' : '')}
      style={
        {
          '--cols': items.length,
          '--index': Math.max(
            0,
            items.findIndex(([k]) => k === value),
          ),
        } as React.CSSProperties
      }
    >
      <i />
      {items.map(([k, title]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
          {title}
        </button>
      ))}
    </div>
  )
}
export function Sheet({
  title,
  children,
  close,
  wide = false,
  footer,
  side = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  side?: boolean
  footer?: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const el = dialog.current!
    if (!el.open) el.showModal()
    const prev = document.activeElement
    return () => {
      el.close()
      ;(prev as HTMLElement)?.blur()
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className={'sheet ' + (wide ? 'wide ' : '') + (side ? 'side ' : '')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="sheet-inside">
        <header>
          <h2 id={titleId}>{title}</h2>
          <Icon title="关闭" onClick={close}>
            <X />
          </Icon>
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  )
}
export function Notice({ children, kind = '' }: { children: ReactNode; kind?: string }) {
  return (
    <div className={'notice ' + kind}>
      {kind === 'warn' ? <AlertTriangle /> : kind === 'ok' ? <Check /> : <Info />}
      <div>{children}</div>
    </div>
  )
}
export function Field({
  label,
  children,
  full = false,
  hint,
}: {
  label: string
  children: ReactNode
  full?: boolean
  hint?: ReactNode
}) {
  const ident = useId(),
    ref = useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    ref.current
      ?.querySelectorAll('input:not([aria-label]),select:not([aria-label]),textarea:not([aria-label])')
      .forEach((control) => control.setAttribute('aria-labelledby', ident))
  }, [ident, children])
  return (
    <div ref={ref} className={'field' + (full ? ' full' : '')}>
      <span id={ident}>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </div>
  )
}
export function Money({
  value,
  onChange,
  placeholder,
  disabled = false,
}: {
  value: number | null
  onChange: (v: number | null) => void
  placeholder?: string
  disabled?: boolean
}) {
  const [val, set] = useState(value == null ? '' : String(value / 100))
  useEffect(() => set(value == null ? '' : String(value / 100)), [value])
  return (
    <div className="money">
      <span>¥</span>
      <input
        type="number"
        inputMode="decimal"
        min={0.01}
        step=".01"
        value={val}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value
          set(v)
          const n = Math.round(Number(v) * 100)
          onChange(v === '' || n <= 0 || n > 1e11 ? null : n)
        }}
      />
    </div>
  )
}
export function PlaceField({
  atlas,
  value,
  set,
  placeholder = '输入地点名称或区划代码',
  map = false,
}: {
  atlas: Atlas
  value: string
  set: (code: string) => void
  placeholder?: string
  map?: boolean
}) {
  const [q, setQ] = useState(''),
    [active, show] = useState(false),
    [cursor, move] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const hits = q
    ? searchPlaces(atlas, q, 16)
    : ['410100', '411000', '410700', '110000', '310000', '440100'].map((k) => atlas[k])
  const choose = (p: Place) => {
    set(p.id)
    setQ('')
    show(false)
    move(0)
    ;(document.activeElement as HTMLElement)?.blur()
  }
  return (
    <div
      ref={ref}
      className={'lookup ' + (map ? 'map-find glass' : '')}
      onBlur={(e) => {
        if (!ref.current?.contains(e.relatedTarget)) show(false)
      }}
    >
      {map ? <Search /> : <MapPin />}
      <input
        id={map ? 'place-search' : undefined}
        autoComplete="off"
        aria-label={placeholder}
        value={active ? q : value ? address(atlas, value) : ''}
        placeholder={placeholder}
        onFocus={() => {
          setQ('')
          show(true)
          move(0)
        }}
        onChange={(e) => {
          setQ(e.target.value)
          show(true)
          move(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (hits[cursor]) choose(hits[cursor])
          }
          if (e.key === 'Escape') {
            show(false)
            e.stopPropagation()
            e.currentTarget.blur()
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            move(Math.min(hits.length - 1, Math.max(0, cursor + (e.key === 'ArrowDown' ? 1 : -1))))
          }
        }}
      />
      {active || value ? (
        <button
          type="button"
          className="clear"
          aria-label="清除地点"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQ('')
            set('')
            show(false)
            ;(document.activeElement as HTMLElement).blur()
          }}
        >
          <X />
        </button>
      ) : map ? (
        <kbd>/</kbd>
      ) : (
        <ChevronDown />
      )}
      {active && (
        <div className="floater place-results">
          <small>{q ? '匹配地点' : '常用城市'}</small>
          {hits.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={i === cursor ? 'hot' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(p)}
            >
              <MapPin />
              <div>
                <b>{p.name}</b>
                <span>
                  {address(atlas, p.id)}　{p.id.startsWith('TW-') ? '本地索引 ' : ''}
                  {p.id}
                </span>
              </div>
            </button>
          ))}
          {!hits.length && <p>没有找到该地点，请尝试上级城市。</p>}
        </div>
      )}
    </div>
  )
}
export function RouteIcon({ l }: { l: Line }) {
  return (
    <span className={'route-icon ' + l.product + ' ' + l.kind}>
      {l.product === 'net' ? (
        <Globe />
      ) : l.kind === 'backup' ? (
        <ShieldCheck />
      ) : l.product === 'wan' ? (
        <Network />
      ) : (
        <Boxes />
      )}
    </span>
  )
}
export function Label({ l, d }: { l: Line; d: Atlas }) {
  if (l.product !== 'wan') return <>{route(l, d)}</>
  if (l.description && (!l.a || !l.b)) return <>{l.description}</>
  return (
    <>
      {l.aLabel || here(d, l.a)} <ArrowRight /> {l.bLabel || here(d, l.b)}
    </>
  )
}
export function MoneyFlip({ amount }: { amount: number }) {
  const root = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      root.current?.animate(
        [
          { opacity: 0.94, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 280, easing: 'cubic-bezier(.22,.7,.3,1)' },
      )
  }, [amount])
  return (
    <span ref={root} className="flip">
      {fmt(amount, true)}
    </span>
  )
}
export function Loading() {
  return (
    <div className="loading">
      <LoaderCircle className="spin" /> 正在载入
    </div>
  )
}
export function CashSummary({ d }: { d: Desk }) {
  const { calc } = d
  return (
    <div className="stats">
      <div>
        <small>含税{calc.unresolved ? '已匹配小计' : '合同合计'}</small>
        <strong>{calc.matched ? price(calc.total, true) : '待询价'}</strong>
      </div>
      <div>
        <small>未税金额</small>
        <strong>{calc.matched ? price(calc.net, true) : '待核'}</strong>
      </div>
      <div>
        <small>已计入 {calc.matched} 项</small>
        <strong>
          {calc.unresolved
            ? (calc.unresolved - calc.choices ? calc.unresolved - calc.choices + ' 待询价' : '') +
              (calc.choices > 0 ? ' ' + calc.choices + ' 组待选' : '')
            : '全部已匹配'}
        </strong>
      </div>
    </div>
  )
}
