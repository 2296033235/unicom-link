import { useEffect, useState } from 'react'
import { Plus, RefreshCcw, Trash2 } from 'lucide-react'
import type { Desk } from './desk'
import { type Book, bw, price, fmt, signed } from '../core/schema'
import { calculate, ratio } from '../core/pricing'
import { Sheet, Field, Segment, Notice, Button, Money, Icon } from './ui'
import { post } from './client'
type Policy = Book['policy']
const labels = {
  speed: '带宽 M',
  standard: '标准月租',
  urban: '市区基线',
  county: '县区基线',
  fusion: '融合最低',
  v4: 'IPv4',
  v6: 'IPv6',
  localStd: '本地标准',
  longStd: '全程标准',
  local: '同城基线',
  intra: '省内跨域',
  inter: '省际表列',
  ref: '原始位置',
}
const netFields = ['speed', 'standard', 'urban', 'county', 'fusion', 'v4', 'v6', 'ref'] as const
const wanFields = ['speed', 'localStd', 'longStd', 'local', 'intra', 'inter', 'ref'] as const
export function Books({ d }: { d: Desk }) {
  const [b, set] = useState<Book>(structuredClone(d.p.book)),
    [tab, switchTab] = useState<'net' | 'wan' | 'policy' | 'notes'>('net')
  const [editing, edit] = useState(false),
    [error, err] = useState(''),
    [reason, why] = useState(''),
    [name, newName] = useState(''),
    [working, busy] = useState(false)
  const { p, atlas, viewer } = d
  const admin = viewer.role === 'admin',
    same = b.id === p.draft.bookId
  const books = viewer.books.filter(
    (book) => book.demo === p.book.demo || admin || (!p.draft.lines.length && !p.files.length),
  )
  useEffect(() => {
    void d.index().catch(d.onError)
  }, [])
  function policy(part: Partial<Policy>) {
    set({ ...b, policy: { ...b.policy, ...part } })
  }
  const calc = editing ? null : calculate({ ...p.draft, bookId: b.id }, b, atlas, p.sources, p.grants)
  async function view(id: string) {
    try {
      err('')
      set(await post('book', { id }))
      edit(false)
    } catch (e: any) {
      err(e.message)
    }
  }
  function apply() {
    d.update((v) => ({ ...v, bookId: b.id }), '切换费表并复算', b)
    d.close()
    d.toast('已按 ' + b.name + ' 复算，请检查审批变化')
  }
  async function publish() {
    try {
      err('')
      busy(true)
      const next = await post('publish', { id: b.id, book: { ...b, name }, reason })
      await d.index()
      set(next)
      edit(false)
      why('')
      d.toast('已发布新版本，历史方案不自动切换')
    } catch (e: any) {
      err(e.message)
    } finally {
      busy(false)
    }
  }
  function field(k: keyof typeof labels, val: any, i: number) {
    if (!editing || k === 'ref')
      return k === 'speed' ? bw(val) : ['v4', 'v6', 'ref'].includes(k) ? String(val) : fmt(val)
    const money = !['speed', 'v4', 'v6'].includes(k)
    return (
      <input
        aria-label={labels[k] + ' 第' + (i + 1) + '档'}
        key={k + i}
        type={k === 'v6' ? 'text' : 'number'}
        step={money ? 0.01 : 1}
        value={val == null ? '' : money ? val / 100 : val}
        onChange={(e) => {
          const v = e.target.value
          if (tab !== 'net' && tab !== 'wan') return
          const next = structuredClone(b)
          Object.assign(next[tab][i], {
            [k]: k === 'v6' ? v : v === '' ? null : money ? Math.round(+v * 100) : +v,
          })
          set(next)
        }}
      />
    )
  }
  function add() {
    if (tab === 'net')
      set({
        ...b,
        net: [
          ...b.net,
          {
            speed: 0,
            standard: 0,
            urban: null,
            county: null,
            fusion: null,
            v4: 4,
            v6: '/64',
            ref: '人工维护',
          },
        ],
      })
    else
      set({
        ...b,
        wan: [
          ...b.wan,
          { speed: 0, localStd: 0, longStd: 0, local: null, intra: null, inter: null, ref: '人工维护' },
        ],
      })
  }
  const fields = tab === 'wan' ? wanFields : netFields
  const fn = (
    key: 'tax' | 'markup' | 'localFactor' | 'intraFactor' | 'interFactor' | 'dayFactor',
    label: string,
  ) => (
    <Field label={label + '（%）'}>
      <input
        type="number"
        min={0}
        max={100}
        step={0.01}
        disabled={!editing}
        value={b.policy[key] / 100}
        onChange={(e) => policy({ [key]: Math.round(+e.target.value * 100) })}
      />
    </Field>
  )
  return (
    <Sheet
      title="资费与计价口径"
      wide
      close={d.close}
      footer={
        <>
          {editing ? (
            <>
              <Button kind="soft" onClick={() => view(b.id)}>
                放弃编辑
              </Button>
              <Button
                kind="red"
                disabled={working || !name.trim() || reason.trim().length < 3 || b.policy.assumptions}
                onClick={publish}
              >
                发布新版本
              </Button>
            </>
          ) : (
            <>
              <Button kind="soft" onClick={d.close}>
                关闭
              </Button>
              {admin && (
                <Button
                  kind="red"
                  onClick={() => {
                    edit(true)
                    newName(b.name + ' 修订')
                    why('')
                    switchTab('policy')
                  }}
                >
                  修订并留版
                </Button>
              )}
              {d.canEdit && (
                <Button kind="red" disabled={same || working} onClick={apply}>
                  {same ? '当前费表' : '切换并复算'}
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <div className="row between book-picker">
        <select aria-label="资费版本" disabled={editing} value={b.id} onChange={(e) => view(e.target.value)}>
          {books.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}　{v.status === 'draft' ? '待签认' : v.demo ? '模拟' : '已发布'}
            </option>
          ))}
        </select>
        {!editing && (
          <Icon title="刷新版本" onClick={() => d.index()}>
            <RefreshCcw />
          </Icon>
        )}
        <small>创建于 {new Date(b.created).toLocaleString('zh-CN')}</small>
      </div>
      {editing ? (
        <div className="form-grid">
          <Field label="新版本名称">
            <input value={name} maxLength={72} onChange={(e) => newName(e.target.value)} />
          </Field>
          <Field label="变更依据">
            <input value={reason} maxLength={240} onChange={(e) => why(e.target.value)} />
          </Field>
        </div>
      ) : !same && calc ? (
        <Notice>
          已匹配小计 {price(d.calc.total)} → {price(calc.total)}　
          {d.calc.unresolved || calc.unresolved ? '含待核，差额待确认' : signed(calc.total - d.calc.total)}
          。切换将创建新草稿并重新核验特价。
        </Notice>
      ) : null}
      {b.status === 'draft' && !editing && (
        <Notice kind="warn">导入费表仅用于试算。请使用「资费管理.cmd」确认计价口径并发布新版本。</Notice>
      )}
      {error && <Notice kind="warn">{error}</Notice>}
      <Segment
        items={[
          ['net', '互联网专线'],
          ['wan', '精品网'],
          ['policy', '计价口径'],
          ['notes', '审批说明'],
        ]}
        value={tab}
        onChange={switchTab}
      />
      {(tab === 'net' || tab === 'wan') && (
        <>
          <div className="scroll-box">
            <table className="rates">
              <thead>
                <tr>
                  {fields.map((k) => (
                    <th key={k}>{labels[k]}</th>
                  ))}
                  {editing && <th />}
                </tr>
              </thead>
              <tbody>
                {b[tab].map((r, i) => {
                  const conflict =
                    'inter' in r &&
                    r.inter != null &&
                    !!r.longStd &&
                    r.longStd > 0 &&
                    b.policy.interFactor >= 0 &&
                    ratio(r.longStd, b.policy.interFactor) !== r.inter
                  return (
                    <tr key={i}>
                      {fields.map((k) => (
                        <td key={k} className={conflict && k === 'inter' ? 'conflict' : ''}>
                          {field(k, (r as any)[k], i)}
                          {conflict && k === 'inter' && 'inter' in r && (
                            <small>折算 {fmt(ratio(r.longStd, b.policy.interFactor))}</small>
                          )}
                        </td>
                      ))}
                      {editing && (
                        <td>
                          <Icon
                            title="移除档位"
                            onClick={() => {
                              const next = structuredClone(b)
                              next[tab].splice(i, 1)
                              set(next)
                            }}
                          >
                            <Trash2 />
                          </Icon>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {editing && (
            <button className="link" onClick={add}>
              <Plus />
              新增档位
            </button>
          )}
          <small>
            人民币元 / 月。
            {tab === 'wan'
              ? '全程标准暂按含两段接入计算。橙色显示折扣与表列不一致。'
              : '仅限郑州对应计费区。未提供的融合价格不会套用其他档位。'}
          </small>
        </>
      )}
      {tab === 'policy' && (
        <>
          <div className="form-grid policy-grid">
            {fn('tax', '默认税率')}
            {fn('markup', '推荐加价率')}
            {fn('dayFactor', '临租日比例')}
            {fn('localFactor', '同城标准比例')}
            {fn('intraFactor', '省内标准比例')}
            {fn('interFactor', '省际标准比例')}
            <Field label="IPv4 超配单价">
              <Money value={b.policy.ip4} disabled={!editing} onChange={(v) => policy({ ip4: v })} />
            </Field>
            {Object.entries(b.policy.ip6).map(([k, v]) => (
              <Field key={k} label={'IPv6 ' + k + ' 超配单价'}>
                <Money
                  value={v}
                  disabled={!editing}
                  onChange={(x) => policy({ ip6: { ...b.policy.ip6, [k]: x } })}
                />
              </Field>
            ))}
            <Field label="省际表列冲突">
              <select
                disabled={!editing}
                value={b.policy.interConflict}
                onChange={(e) => policy({ interConflict: e.target.value as any })}
              >
                <option value="ask">逐项人工裁决</option>
                <option value="table">按表列金额</option>
                <option value="formula">按折扣反算</option>
              </select>
            </Field>
            <Field label="全程标准">
              <select
                disabled={!editing}
                value={b.policy.access}
                onChange={(e) => policy({ access: e.target.value as any })}
              >
                <option value="inclusive">已含接入段</option>
                <option value="ask">逐项确认</option>
              </select>
            </Field>
          </div>
          <p className="help-text">
            月费按含税金额试算。未税单价按含税价除以（1 +
            税率）计算，先四舍五入到分，再乘数量和周期。超配单独计入，不叠加推荐加价。临租不满一天进一，按月封顶。
          </p>
        </>
      )}
      {tab === 'notes' && (
        <div className="prose">
          {b.notes.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
          {!b.notes.length && <p>本版本没有附加审批说明。</p>}
        </div>
      )}
      {editing && (
        <label className="switch">
          <input
            type="checkbox"
            checked={!b.policy.assumptions}
            onChange={(e) => policy({ assumptions: !e.target.checked })}
          />
          我已核实此版本税率、含税周期、折扣及资源单价
        </label>
      )}
    </Sheet>
  )
}
