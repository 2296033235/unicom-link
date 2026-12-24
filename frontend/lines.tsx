import { useMemo, useRef, useState } from 'react'
import {
  Check,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Trash2,
  Split,
  FileSearch,
  ShieldCheck,
  ArrowRight,
  ArrowDownUp,
} from 'lucide-react'
import { type Desk } from './desk'
import { Sheet, Icon, Button, Money, PlaceField, Notice, Field, Segment } from './ui'
import {
  type Line,
  type Source,
  id,
  areas,
  bw,
  names,
  price,
  fmt,
  route,
  originFor,
  connection,
  lineSchema,
  periods,
} from '../core/schema'
import { quoteLine, approvalName, withoutTax, calculate, type Quote } from '../core/pricing'

function StepNumber({
  value,
  onChange,
  min = 1,
  max = 10000,
  step = 1,
  disabled = false,
}: {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
}) {
  return (
    <input
      type="number"
      value={value || ''}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}
export function Origin({ s }: { s: Source }) {
  return (
    <div className="source-data">
      <h4>
        <FileSearch />
        原始需求 <small>{s.where}</small>
      </h4>
      {s.gross != null && (
        <div className="source-money">
          <div>
            <small>
              {s.tag === 'case' ? '历史含税' : '原含税'} / {s.unit}
            </small>
            <b>{price(s.gross, true)}</b>
          </div>
          {s.net != null && (
            <div>
              <small>原始未税</small>
              <b>{price(s.net, true)}</b>
            </div>
          )}
          {s.market != null && (
            <div>
              <small>市场参考</small>
              <b>{price(s.market, true)}</b>
            </div>
          )}
          <div>
            <small>按原税率反算</small>
            <b>{s.line.tax == null ? '待确认' : price(withoutTax(s.gross, s.line.tax), true)}</b>
          </div>
        </div>
      )}
      <p>{s.raw}</p>
      {s.hints?.map((v) => (
        <small className="warn-text" key={v}>
          {v}
        </small>
      ))}
    </div>
  )
}
function Trace({ q, d, l }: { q: Quote; d: Desk; l: Line }) {
  return (
    <div className="trace">
      <div className="row between">
        <h3>核价依据</h3>
        <span className="muted">{d.p.book.name}</span>
      </div>
      <div className="source-money">
        <div>
          <small>标准月租</small>
          <b>{price(q.standard)}</b>
        </div>
        <div>
          <small>销售基线 / 月</small>
          <b>{price(q.baseline)}</b>
        </div>
        <div>
          <small>内部最低 / {q.unit}</small>
          <b>{price(q.minimum)}</b>
        </div>
      </div>
      <p className="trace-label">
        {q.ref || '无适用价格档位'}　{areas[q.zone]}
      </p>
      {q.free && <p>赠送 {q.free}</p>}
      {q.trace.map((v, i) => (
        <p key={i}>{v}</p>
      ))}
      <p className="emphasis">
        <ShieldCheck />
        {q.grant ? '本次特价已登记，' + q.grant.ref : approvalName[q.approval]}
      </p>
      {l.product === 'net' && (
        <p>
          新增及续约均需发起资费审批，客户资质、申请单位与实际受理内容需一致。达到 1G 或低于基线须报省公司。
        </p>
      )}
      {l.product === 'wan' && q.zone === 'inter' && <p>省际线路由省公司审批，按商机折扣申请流程办理。</p>}
      {q.warnings.map((v) => (
        <small className="warn-text" key={v}>
          {v}
        </small>
      ))}
    </div>
  )
}
function LineEditor({ d }: { d: Desk }) {
  const add = d.modal === 'add',
    initial = (add ? d.draftLine : d.p.draft.lines.find((l) => l.id === d.which))!
  const [l, set] = useState<Line>(initial),
    [error, fail] = useState(''),
    [count, inc] = useState(0)
  const [expanded, toggle] = useState(
    !add && (initial.renewal || initial.ipv4 > 0 || initial.period !== 'month' || initial.offer != null),
  )
  const body = useRef<HTMLDivElement>(null)
  const { atlas, p } = d,
    src = originFor(l, p.sources)
  const patch = (part: Partial<Line>) => {
    set((v) => ({ ...v, ...part }))
    fail('')
  }
  const speed = (n: number) => patch({ speed: n, spec: '', offer: null })
  const valid = lineSchema.safeParse(l)
  const q = useMemo(() => {
    try {
      return quoteLine(
        valid.success ? valid.data : initial,
        p.book,
        atlas,
        p.draft.months,
        src,
        p.grants[l.id],
      )
    } catch {
      return null
    }
  }, [l, p])
  const relevant = l.product === 'net' || l.product === 'wan',
    net = l.product === 'net',
    wan = l.product === 'wan'
  const rates = net ? p.book.net : p.book.wan
  const common = [20, 50, 100, 200, 500, 1000].filter((n) => rates.some((r) => r.speed === n))
  const matches = p.draft.lines.filter((r) => connection(r) === connection(l) && r.id !== l.id)
  function save(more = false) {
    if (!valid.success || !q) {
      fail('请检查带宽、数量、费率及天数等输入范围')
      return
    }
    if (add && relevant && (!l.a || (wan && !l.b))) {
      fail('请先选定接入点和线路终点')
      return
    }
    if (add && relevant && !l.speed) {
      fail('请填写带宽')
      return
    }
    const next = valid.data
    const out = add ? [...p.draft.lines, next] : p.draft.lines.map((x) => (x.id === next.id ? next : x))
    d.updateLines(out, add ? '新增 ' + bw(next.speed) + ' 线路' : '修改线路配置')
    d.select(next.id)
    if (more) {
      inc((c) => c + 1)
      const available = rates.find((r) => r.speed > next.speed && common.includes(r.speed))
      set({
        ...next,
        id: id(),
        offer: null,
        circuit: '',
        speed: available?.speed || next.speed,
        group: '',
        include: true,
      })
      body.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    } else {
      d.close()
      d.toast(add ? '已加入线路' : '配置已保存')
    }
  }
  return (
    <Sheet
      title={add ? '新增线路' : '线路配置'}
      close={d.close}
      side
      footer={
        <>
          {!add && d.canEdit && (
            <Icon title="删除线路" kind="danger" onClick={() => d.open('remove', initial.id)}>
              <Trash2 />
            </Icon>
          )}
          <div style={{ flex: 1 }} />
          {add && wan ? (
            <Button kind="outline" onClick={() => save(true)}>
              保存并继续
            </Button>
          ) : (
            <Button kind="soft" onClick={d.close}>
              关闭
            </Button>
          )}
          {d.canEdit && (
            <Button kind="red" onClick={() => save()}>
              {add ? '加入线路' : '保存配置'}
            </Button>
          )}
        </>
      }
    >
      <div ref={body} className="line-form">
        {count > 0 && <Notice kind="ok">已添加 {count} 条。两端地点已保留，选下一档后可以继续添加。</Notice>}
        {error && <Notice kind="warn">{error}</Notice>}
        {q && (
          <div className="live-price">
            <div className="row between">
              <span>
                {l.layer === 'existing' ? '已有服务试算' : l.include ? '当前含税单价' : '比选试算 · 未计入'}
              </span>
              <small>
                {areas[q.zone]}　{approvalName[q.approval]}
              </small>
            </div>
            <div className="cash">
              {price(q.gross, true)}
              {q.gross != null && <small> / {q.unit}</small>}
            </div>
            <div className="row between">
              <small>未税 {price(q.net, true)}</small>
              <small>合同 {price(q.sum, true)}</small>
            </div>
          </div>
        )}
        {q?.missing.length ? <Notice kind="warn">{q.missing.join('。')}</Notice> : null}
        {src && <Origin s={src} />}
        {l.links.map((k) => p.sources[k] && <Origin key={k} s={p.sources[k]} />)}
        <fieldset disabled={!d.canEdit}>
          <div className="form-grid">
            <Field label="产品">
              <select
                value={l.product}
                onChange={(e) => {
                  const product = e.target.value as Line['product']
                  patch({
                    product,
                    area: 'auto',
                    b: product === 'net' ? '' : l.b,
                    bLabel: product === 'net' ? '' : l.bLabel,
                    offer: null,
                    spec: '',
                    description: '',
                    ipv4: 0,
                    ipv6: '',
                    renewal: false,
                    previous: null,
                    extras: 0,
                    period: product === 'other' ? 'item' : 'month',
                    speed: product === 'other' ? 0 : l.speed,
                    group: '',
                    include: true,
                  })
                }}
              >
                {Object.entries(names).map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="归属">
              <Segment
                small
                items={[
                  ['plan', '拟建'],
                  ['existing', '已有'],
                ]}
                value={l.layer}
                onChange={(layer) => patch({ layer, group: '', include: true })}
              />
            </Field>
            {relevant && (
              <Field label={wan ? '线路两端' : '接入地点'} full>
                <div className="endpoints">
                  <PlaceField
                    atlas={atlas}
                    value={l.a}
                    set={(a) => patch({ a, aLabel: '', area: 'auto', offer: null })}
                    placeholder="搜索起点城市或区县"
                  />
                  {wan && (
                    <>
                      <Icon
                        title="交换起点终点"
                        onClick={() => patch({ a: l.b, b: l.a, aLabel: l.bLabel, bLabel: l.aLabel })}
                      >
                        <ArrowDownUp />
                      </Icon>
                      <PlaceField
                        atlas={atlas}
                        value={l.b}
                        set={(b) => patch({ b, bLabel: '', area: 'auto', offer: null })}
                        placeholder="搜索终点城市或区县"
                      />
                    </>
                  )}
                </div>
              </Field>
            )}
            {relevant && (
              <Field label="计费区域">
                <select
                  value={l.area}
                  onChange={(e) => patch({ area: e.target.value as Line['area'], offer: null })}
                >
                  {(net
                    ? (['auto', 'urban', 'county', 'fusion'] as const)
                    : (['auto', 'local', 'intra', 'inter'] as const)
                  ).map((a) => (
                    <option key={a} value={a}>
                      {areas[a]}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {relevant && (
              <Field label="线路角色">
                <Segment
                  small
                  items={[
                    ['main', '主线'],
                    ['backup', '备线'],
                  ]}
                  value={l.kind}
                  onChange={(kind) => patch({ kind, group: '', include: true })}
                />
              </Field>
            )}
            {l.product !== 'other' ? (
              <Field label="带宽（Mbps）" full>
                <div className="speed-row">
                  {common.map((v) => (
                    <button
                      type="button"
                      key={v}
                      className={l.speed === v ? 'active' : ''}
                      onClick={() => speed(v)}
                    >
                      {bw(v)}
                    </button>
                  ))}
                </div>
                <div className="row speed-pick">
                  <StepNumber value={l.speed} onChange={speed} min={0} max={10000000} />
                  {relevant && (
                    <select
                      aria-label="费表带宽档位"
                      value={rates.some((r) => r.speed === l.speed) ? l.speed : ''}
                      onChange={(e) => e.target.value && speed(+e.target.value)}
                    >
                      <option value="">所有档位</option>
                      {rates.map((r) => (
                        <option value={r.speed} key={r.speed}>
                          {bw(r.speed)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </Field>
            ) : (
              <Field label="服务规格" full>
                <input value={l.spec} maxLength={90} onChange={(e) => patch({ spec: e.target.value })} />
              </Field>
            )}
            {!relevant && (
              <Field label="服务名称" full>
                <input
                  maxLength={150}
                  value={l.description}
                  onChange={(e) => patch({ description: e.target.value })}
                />
              </Field>
            )}
            <Field label="计费周期">
              <select
                value={l.period}
                onChange={(e) => patch({ period: e.target.value as Line['period'], offer: null })}
              >
                {Object.entries(periods).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={l.product === 'vpn' ? '实际节点数' : '数量'}>
              <StepNumber value={l.qty} onChange={(qty) => patch({ qty })} />
            </Field>
            {l.period === 'temp' && (
              <Field label="临租天数" hint="不足一天按一天计算">
                <StepNumber
                  value={l.days}
                  onChange={(days) => patch({ days })}
                  min={0.01}
                  max={31}
                  step={0.1}
                />
              </Field>
            )}
            <Field label="税率（%）">
              <input
                type="number"
                min="0"
                max="100"
                step=".01"
                value={l.tax == null ? '' : l.tax / 100}
                placeholder={p.book.policy.tax / 100 + '（费表默认）'}
                onChange={(e) =>
                  patch({ tax: e.target.value === '' ? null : Math.round(+e.target.value * 100) })
                }
              />
            </Field>
            <Field label={'拟成交含税单价 / ' + (q?.unit || '项')}>
              <Money
                value={l.offer}
                onChange={(offer) => patch({ offer })}
                placeholder={q?.recommendation ? fmt(q.recommendation) : '待询价'}
              />
            </Field>
          </div>
          {relevant && (
            <div className="row between lock-bar">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={l.locked}
                  onChange={(e) => patch({ locked: e.target.checked })}
                />
                锁定带宽与报价
              </label>
              <label className="min">
                最低带宽{' '}
                <StepNumber
                  value={l.minSpeed}
                  min={0}
                  max={10000000}
                  onChange={(minSpeed) => patch({ minSpeed })}
                />{' '}
                M
              </label>
            </div>
          )}
          <button className="fold" type="button" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
            {net ? '续约、IP 与电路信息' : '电路、接入段与补充说明'}
            {expanded ? <ChevronUp /> : <ChevronDown />}
          </button>
          {expanded && (
            <div className="form-grid more-config">
              {relevant && (
                <>
                  <Field label="起点别名">
                    <input
                      placeholder="例如 郑州总部"
                      maxLength={90}
                      value={l.aLabel}
                      onChange={(e) => patch({ aLabel: e.target.value })}
                    />
                  </Field>
                  {wan && (
                    <Field label="终点别名">
                      <input
                        placeholder="分支名称"
                        maxLength={90}
                        value={l.bLabel}
                        onChange={(e) => patch({ bLabel: e.target.value })}
                      />
                    </Field>
                  )}
                  <Field label="独立电路标识">
                    <input
                      maxLength={64}
                      value={l.circuit}
                      placeholder="区分相同线路"
                      onChange={(e) => patch({ circuit: e.target.value })}
                    />
                  </Field>
                  {wan && (
                    <Field label="原单另列接入段数" hint="用于复查重复费用">
                      <StepNumber value={l.extras} min={0} max={2} onChange={(extras) => patch({ extras })} />
                    </Field>
                  )}
                  <Field label="入网类型">
                    <select
                      value={l.renewal ? '1' : '0'}
                      onChange={(e) => patch({ renewal: e.target.value === '1' })}
                    >
                      <option value="0">新开</option>
                      <option value="1">续约</option>
                    </select>
                  </Field>
                  {l.renewal && (
                    <Field label="存量月租（不含超配）">
                      <Money value={l.previous} onChange={(previous) => patch({ previous })} />
                    </Field>
                  )}
                </>
              )}
              {net && (
                <>
                  <Field label="IPv4 需求总量" hint={q?.free}>
                    <StepNumber value={l.ipv4} min={0} max={4096} onChange={(ipv4) => patch({ ipv4 })} />
                  </Field>
                  <Field label="另加一段 IPv6">
                    <select value={l.ipv6} onChange={(e) => patch({ ipv6: e.target.value as Line['ipv6'] })}>
                      <option value="">无需超配</option>
                      {Object.entries(p.book.policy.ip6).map(([k, n]) => (
                        <option key={k} value={k}>
                          {k}　{price(n)}/月
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              )}
              <Field label="内部说明" full>
                <textarea
                  maxLength={500}
                  rows={2}
                  value={l.note}
                  onChange={(e) => patch({ note: e.target.value })}
                />
              </Field>
            </div>
          )}
        </fieldset>
        {q?.conflicts.map((m) => (
          <Notice key={m} kind="warn">
            {m}
          </Notice>
        ))}
        {q && <Trace q={q} d={d} l={l} />}
        {matches.length > 0 && (
          <Notice>
            同一路由另有 {matches.length} 条。新线路默认同时采购。可进入多档比选选择只计其中一档。
          </Notice>
        )}
        {!add && d.canEdit && (
          <div className="row card-links">
            <Button kind="soft" onClick={() => d.open('merge', initial.id)}>
              <Split />
              拆分与合并
            </Button>
            {(l.group || matches.length > 0) && (
              <Button kind="soft" onClick={() => d.open('compare', initial.id)}>
                <ArrowLeftRight />
                多档比选
              </Button>
            )}
          </div>
        )}
      </div>
    </Sheet>
  )
}
function Compare({ d, l }: { d: Desk; l: Line }) {
  const { p, calc, atlas } = d
  const list = p.draft.lines.filter((v) =>
    l.group ? v.group === l.group : connection(l) === connection(v) && !v.group,
  )
  const [chosen, choose] = useState(l.group ? list.find((v) => v.include)?.id || '' : l.id)
  const [single, setMode] = useState<'one' | 'all'>('one')
  const selected = new Set(list.map((l) => l.id))
  const apply = (one: boolean) =>
    p.draft.lines.map((r) =>
      selected.has(r.id)
        ? { ...r, group: one ? l.group || 'option-' + l.id : '', include: !one || r.id === chosen }
        : r,
    )
  const total = calculate({ ...p.draft, lines: apply(false) }, p.book, atlas, p.sources, p.grants)
  const one = calculate({ ...p.draft, lines: apply(true) }, p.book, atlas, p.sources, p.grants)
  const delta = total.total - one.total
  return (
    <Sheet
      title="多档比选"
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={d.close}>
            取消
          </Button>
          <Button
            kind="red"
            disabled={!d.canEdit || (single === 'one' && (!chosen || list.length < 2))}
            onClick={() => {
              d.updateLines(apply(single === 'one'), single === 'one' ? '切换为互斥比选' : '切换为同时采购')
              d.close()
              d.toast('已按所选方式更新总价')
            }}
          >
            应用计价方式
          </Button>
        </>
      }
    >
      <Segment
        value={single}
        onChange={setMode}
        items={[
          ['one', '只计选中档'],
          ['all', '同时采购'],
        ]}
      />
      <p className="help-text">
        {l.description || route(l, atlas)}　{l.kind === 'backup' ? '备线' : '主线'}
      </p>
      <div className="choices">
        {list.map((r) => (
          <button
            key={r.id}
            className={single === 'all' || chosen === r.id ? 'chosen' : ''}
            onClick={() => choose(r.id)}
          >
            <span>{(single === 'all' || chosen === r.id) && <Check />}</span>
            <b>{r.spec || bw(r.speed)}</b>
            <small>{originFor(r, p.sources)?.where}</small>
            <strong>{price(calc.byId[r.id].sum, true)}</strong>
          </button>
        ))}
      </div>
      <div className="impact">
        <div>
          <small>全部采购小计</small>
          <b>{price(total.total)}</b>
        </div>
        <ArrowRight />
        <div>
          <small>选一档小计</small>
          <b>{price(one.total)}</b>
        </div>
        <div>
          <small>差额</small>
          <b>{total.unresolved || one.unresolved ? '待核' : price(delta)}</b>
        </div>
      </div>
      <Notice>
        以上对比为整个合同的含税金额。
        {total.unresolved || one.unresolved
          ? '仍有缺价或未选组，仅显示已匹配部分。'
          : '未选规格保留原始记录，后续可随时切换。'}
      </Notice>
    </Sheet>
  )
}
function Merge({ d, l }: { d: Desk; l: Line }) {
  const list = d.p.draft.lines
  const candidates = list.filter(
    (x) =>
      x !== l &&
      connection(l) === connection(x) &&
      !l.group &&
      !x.group &&
      x.speed === l.speed &&
      x.tax === l.tax &&
      x.period === l.period &&
      x.days === l.days &&
      x.offer === l.offer &&
      x.area === l.area &&
      x.ipv4 === l.ipv4 &&
      x.ipv6 === l.ipv6 &&
      x.previous === l.previous &&
      x.renewal === l.renewal &&
      x.spec === l.spec &&
      x.description === l.description &&
      x.locked === l.locked &&
      x.minSpeed === l.minSpeed,
  )
  const [other, set] = useState(candidates[0]?.id || '')
  const [n, num] = useState(1)
  function split() {
    const newRow = { ...l, id: id(), qty: n, circuit: l.circuit ? l.circuit + '-2' : '支路 B', links: [] }
    d.updateLines(
      [
        ...list.map((x) => (x.id === l.id ? { ...x, qty: l.qty - n, circuit: l.circuit || '支路 A' } : x)),
        newRow,
      ],
      '拆分明细',
    )
    d.close()
  }
  function merge() {
    const a = candidates.find((r) => r.id === other)!
    const combined = {
      ...l,
      qty: l.qty + a.qty,
      links: [...new Set([...l.links, ...a.links, ...(a.origin && a.origin !== l.origin ? [a.origin] : [])])],
    }
    d.updateLines(
      list.filter((r) => r.id !== other).map((r) => (r.id === l.id ? combined : r)),
      '合并同类明细',
    )
    d.close()
  }
  return (
    <Sheet title="拆分与合并" close={d.close}>
      <h3>按数量拆分</h3>
      <p className="help-text">当前数量 {l.qty}。拆出后两行合计数量保持不变，共用来源。先解除比选再拆分。</p>
      <div className="row">
        <StepNumber value={n} onChange={num} max={l.qty - 1} />
        <Button
          kind="soft"
          disabled={!!l.group || n < 1 || n >= l.qty || !Number.isInteger(n)}
          onClick={split}
        >
          拆出一行
        </Button>
      </div>
      <h3>合并同类明细</h3>
      {candidates.length ? (
        <div className="row">
          <select value={other} onChange={(e) => set(e.target.value)}>
            {candidates.map((x) => (
              <option key={x.id} value={x.id}>
                {route(x, d.atlas)} {bw(x.speed)} · {originFor(x, d.p.sources)?.where}
              </option>
            ))}
          </select>
          <Button kind="red" onClick={merge}>
            合并数量
          </Button>
        </div>
      ) : (
        <Notice>
          没有计价条件一致的其他明细。只有同一路由、主备、规格、服务条件和价格相同的独立项可合并。
        </Notice>
      )}
    </Sheet>
  )
}
export function Lines({ d }: { d: Desk }) {
  const l = d.p.draft.lines.find((v) => v.id === d.which)
  if (d.modal === 'add' || (d.modal === 'line' && l)) return <LineEditor d={d} />
  if (!l) return null
  if (d.modal === 'compare') return <Compare d={d} l={l} />
  if (d.modal === 'merge') return <Merge d={d} l={l} />
  return (
    <Sheet
      title="移除这条线路？"
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={d.close}>
            取消
          </Button>
          <Button kind="red" onClick={() => d.remove(l)}>
            确认移除
          </Button>
        </>
      }
    >
      <p>
        {route(l, d.atlas)}　{bw(l.speed)}　{price(d.calc.byId[l.id].sum, true)}
      </p>
      <Notice>会保留历史版本和原始需求。若客户已取消，请在审单中登记依据。</Notice>
    </Sheet>
  )
}
