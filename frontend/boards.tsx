import { useState } from 'react'
import {
  Check,
  ChevronRight,
  Search,
  RefreshCcw,
  Plus,
  Upload,
  FileCheck2,
  ShieldCheck,
  AlertCircle,
  Sparkles,
} from 'lucide-react'
import type { Desk } from './desk'
import { bw, names, price, route, areas, originFor, stages } from '../core/schema'
import { approvalName } from '../core/pricing'
import { post } from './client'
import { Button, CashSummary, Label, Notice, RouteIcon, Segment } from './ui'
export function Boards({ d }: { d: Desk }) {
  return d.board === 'quote' ? <QuoteGrid d={d} /> : <AuditBoard d={d} />
}
function QuoteGrid({ d }: { d: Desk }) {
  const [scope, set] = useState('all'),
    [search, find] = useState('')
  const { p, calc, atlas } = d
  const planned = p.draft.lines.filter((l) => l.layer === 'plan')
  const shown = planned.filter((l) => {
    const q = calc.byId[l.id]
    return (
      (scope === 'all' ||
        (scope === 'counted' && q.included && q.sum != null) ||
        (scope === 'choice' && l.group) ||
        (scope === 'pending' && (q.missing.length || q.conflicts.length))) &&
      [l.circuit, l.description, l.spec, bw(l.speed), route(l, atlas), names[l.product]]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase())
    )
  })
  const original = planned.filter((l) => l.origin && p.sources[l.origin]?.tag === 'word')
  return (
    <div className="board quote-board">
      <div className="row between board-head">
        <div>
          <h1>报价明细</h1>
          <small>
            {p.draft.name}　V{p.rev}　{p.draft.months} 个月　{p.book.name}
          </small>
        </div>
        <div className="row">
          {d.canEdit && (
            <>
              <Button kind="outline" onClick={() => d.open('import')}>
                <Upload />
                导入需求
              </Button>
              <Button kind="red" onClick={() => d.add()}>
                <Plus />
                新增线路
              </Button>
            </>
          )}
          <Button kind="outline" onClick={() => d.open('books')}>
            资费依据
          </Button>
        </div>
      </div>
      <CashSummary d={d} />
      {original.length > 0 && (
        <Notice>
          原表 {original.length} 行，其中 {original.filter((l) => calc.byId[l.id].missing.length).length}{' '}
          行缺价或缺条件。多档比选按组统计，原单价仅供复核。{' '}
          {d.canEdit && (
            <>
              <button className="link" onClick={() => d.open('clarify')}>
                批量补全共同条件
              </button>
              <button className="link" onClick={() => d.open('export')}>
                生成复核副本
              </button>
            </>
          )}
        </Notice>
      )}
      <div className="board-filter row between">
        <Segment
          value={scope}
          onChange={set}
          items={[
            ['all', '全部 ' + planned.length],
            ['counted', '已计入'],
            ['choice', '多档比选'],
            ['pending', '待核项'],
          ]}
        />
        <div className="mini-search">
          <Search />
          <input value={search} placeholder="搜索线路、服务或规格" onChange={(e) => find(e.target.value)} />
        </div>
      </div>
      <div className="tabular">
        <table className="data">
          <thead>
            <tr>
              <th>计入</th>
              <th>线路与服务</th>
              <th>规格</th>
              <th>分类 / 税率</th>
              <th>含税单价</th>
              <th>未税单价</th>
              <th>合同含税</th>
              <th>审批 / 核价</th>
              <th>原始位置</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const q = calc.byId[l.id],
                s = originFor(l, p.sources)
              return (
                <tr key={l.id} className={l.include ? '' : 'not-counted'} onClick={() => d.edit(l.id)}>
                  <td onClick={(e) => e.stopPropagation()}>
                    {l.group ? (
                      <input
                        type="radio"
                        name={l.group}
                        disabled={!d.canEdit}
                        aria-label={'选择' + (l.spec || bw(l.speed))}
                        checked={l.include}
                        onChange={() => d.pick(l)}
                      />
                    ) : (
                      <span className="tick">
                        <Check />
                      </span>
                    )}
                  </td>
                  <td>
                    <button className="cell-route">
                      <RouteIcon l={l} />
                      <div>
                        <b>
                          <Label l={l} d={atlas} />
                        </b>
                        <small>
                          {names[l.product]}　{l.kind === 'backup' ? '备线' : l.circuit || '主线'}
                        </small>
                      </div>
                    </button>
                  </td>
                  <td>
                    <b>{l.spec || bw(l.speed)}</b>
                    {l.group && (
                      <button
                        className="link mini"
                        onClick={(e) => {
                          e.stopPropagation()
                          d.open('compare', l.id)
                        }}
                      >
                        比选
                      </button>
                    )}
                  </td>
                  <td>
                    {areas[q.zone]}
                    <small>
                      {q.tax / 100}%　数量 {q.qty}
                    </small>
                  </td>
                  <td>
                    {price(q.gross, true)}
                    <small>元 / {q.unit}</small>
                  </td>
                  <td>{price(q.net, true)}</td>
                  <td>
                    <b>{l.include ? price(q.sum, true) : '未计入'}</b>
                  </td>
                  <td className="status-cell">
                    {q.missing.length ? (
                      <span className="warn-text" title={q.missing.join('，')}>
                        {q.missing[0]}
                        {q.missing.length > 1 && ' 等' + q.missing.length + '项'}
                      </span>
                    ) : (
                      <>
                        {approvalName[q.approval]}
                        <small className={q.conflicts.length ? 'warn-text' : ''}>
                          {q.grant ? '已授权特价' : q.conflicts[0] || q.ref}
                        </small>
                      </>
                    )}
                  </td>
                  <td className="origin-cell">{s?.where || '手工录入'}</td>
                  <td>
                    <ChevronRight />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!shown.length && (
          <div className="empty-mini">
            <FileCheck2 />
            <b>没有符合条件的明细</b>
            <small>请调整筛选条件或新增线路。</small>
          </div>
        )}
      </div>
      <div className="grid-note">单价按分四舍五入后按数量与周期汇总。已排除已有服务、未选档位及缺价项。</div>
    </div>
  )
}
function AuditBoard({ d }: { d: Desk }) {
  const [mode, setMode] = useState('open'),
    [text, setText] = useState(''),
    [busy, wait] = useState(false)
  const { p, issues, openIssues, viewer } = d,
    hard = openIssues.filter((v) => v.hard)
  const selected = issues.filter((i) =>
    mode === 'closed' ? i.resolved : mode === 'hard' ? i.hard && !i.resolved : !i.resolved,
  )
  const eligible = p.draft.lines.filter(
    (l) =>
      d.calc.byId[l.id].included &&
      l.offer != null &&
      !d.calc.byId[l.id].grant &&
      d.calc.byId[l.id].conflicts.some((m) => /核准/.test(m)),
  )
  const advise = async () => {
    if (!d.model) {
      d.open('model')
      return
    }
    wait(true)
    try {
      const r = await post('model', { ...(await d.flush()), model: d.model, task: 'audit' })
      setText(r.advice.reason)
    } catch (e: any) {
      setText(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="board audit-board">
      <div className="row between board-head">
        <div>
          <h1>智能审单</h1>
          <small>
            {p.draft.name}　V{p.rev}　{stages[p.stage]}
          </small>
        </div>
        <div className="row">
          {viewer.role === 'sales' && openIssues.length > 0 && (
            <Button kind="outline" disabled={busy} onClick={advise}>
              <Sparkles />
              {busy ? '正在分析' : '模型解释'}
            </Button>
          )}
          <Button
            kind="outline"
            onClick={() => {
              d.reload()
              setText('')
            }}
          >
            <RefreshCcw />
            重新检查
          </Button>
        </div>
      </div>
      <div className="audit-summary">
        <div className={'round-check ' + (openIssues.length ? 'alert' : '')}>
          {openIssues.length ? <AlertCircle /> : <ShieldCheck />}
        </div>
        <div>
          <h2>{openIssues.length ? '还有 ' + openIssues.length + ' 项需要处理' : '复核通过'}</h2>
          <p>
            {Object.keys(p.sources).length} 项原始需求，{d.calc.counted} 项选入。
            {hard.length ? '其中 ' + hard.length + ' 项须修正后复核。' : '已按当前费表和原始需求复算。'}
          </p>
        </div>
        <div className="row push">
          {d.canEdit && p.stage === 'draft' && (
            <Button kind="red" disabled={!!openIssues.length} onClick={() => d.review('submit')}>
              提交核准
            </Button>
          )}
          {p.stage === 'pending' && (
            <>
              {viewer.role === 'review' ? (
                <>
                  <Button kind="soft" onClick={() => d.open('approval', 'reject')}>
                    退回
                  </Button>
                  <Button kind="red" onClick={() => d.open('approval', 'approve')}>
                    核准版本
                  </Button>
                </>
              ) : (
                <span className="muted">等待审批员核准</span>
              )}
            </>
          )}
          {d.canEdit && p.stage === 'approved' && (
            <Button kind="red" onClick={() => d.open('export')}>
              导出已核准版本
            </Button>
          )}
        </div>
      </div>
      {text && <Notice>本机模型建议　{text}</Notice>}
      {p.stage === 'pending' && d.canEdit && (
        <Notice>
          本机模拟流程。使用应用目录下的「审批复核.cmd」打开审批员窗口，选择此方案，在智能审单页核准。核准后点击重新检查。
        </Notice>
      )}
      {eligible.length > 0 && (
        <Notice kind="warn">
          有 {eligible.length} 条价格需要逐项授权。
          {viewer.role === 'review'
            ? eligible.map((l) => (
                <button className="link" key={l.id} onClick={() => d.open('grant', l.id)}>
                  登记 {route(l, d.atlas)} {bw(l.speed)} 的授权
                </button>
              ))
            : '请由审批员登记授权编号，任何后续关键条件变更都需重新核对。'}
        </Notice>
      )}
      <div className="board-filter row between">
        <Segment
          value={mode}
          onChange={setMode}
          items={[
            ['open', '待处理 ' + openIssues.length],
            ['hard', '必须修正 ' + hard.length],
            ['closed', '已裁决 ' + (issues.length - openIssues.length)],
          ]}
        />
        <span className="muted">本机复核　{p.book.name}</span>
      </div>
      <div className="issue-list">
        {selected.map((i) => {
          const l = p.draft.lines.find((x) => x.id === i.lineId)
          return (
            <section className="issue" key={i.id}>
              <span className={'issue-type ' + (i.hard ? 'urgent' : i.resolved ? 'done' : '')}>
                {i.resolved ? '已裁决' : i.hard ? '须修正' : '待确认'}
              </span>
              <div>
                <h3>
                  {i.type}
                  {l && (
                    <small>
                      {route(l, d.atlas)}　{l.spec || bw(l.speed)}
                    </small>
                  )}
                </h3>
                <p>{i.evidence}</p>
                <p>{i.impact}</p>
                {i.comment && <small>裁决依据　{i.comment}</small>}
              </div>
              <div className="row push">
                {l ? (
                  <Button kind="soft" onClick={() => d.edit(l.id)}>
                    {d.canEdit ? '查看与修正' : '查看'}
                  </Button>
                ) : i.sourceId && d.canEdit ? (
                  <Button
                    kind="soft"
                    onClick={() => {
                      const s = p.sources[i.sourceId!]
                      const old = s.line
                      d.updateLines([...p.draft.lines, { ...old, group: '', include: true }], '恢复漏项')
                      d.toast('已恢复原始明细')
                    }}
                  >
                    恢复漏项
                  </Button>
                ) : i.hard ? (
                  <Button kind="soft" onClick={() => d.open(i.id.startsWith('empty') ? 'import' : 'books')}>
                    处理
                  </Button>
                ) : null}
                {!i.resolved && !i.hard && d.canEdit && (
                  <Button kind="outline" onClick={() => d.open('resolve', i.id)}>
                    记录裁决
                  </Button>
                )}
              </div>
            </section>
          )
        })}
        {!selected.length && (
          <div className="empty-mini">
            <ShieldCheck />
            <b>此处没有未处理的问题</b>
            <small>核准前仍需核对客户名称、资质和审批依据。</small>
          </div>
        )}
      </div>
    </div>
  )
}
