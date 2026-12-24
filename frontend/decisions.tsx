import { useState, useEffect, useMemo } from 'react'
import { Star, Copy, Search, Plus, ChevronDown, Check, Cpu, Sparkles, Layers, RefreshCw } from 'lucide-react'
import { Button, Icon, Field, Notice, Sheet, Money, Loading } from './ui'
import { type Desk } from './desk'
import { post } from './client'
import { price, route, id, bw, type ScriptItem } from '../core/schema'
import { solve } from '../core/budget'
export function Budget({ d }: { d: Desk }) {
  const [target, money] = useState<number | null>(Math.floor((d.calc.total * 0.85) / 100) * 100),
    [back, keep] = useState(true),
    [floor, allow] = useState(true)
  const [selected, choose] = useState(0),
    [lock, show] = useState(false),
    [working, wait] = useState(false),
    [message, tell] = useState('')
  const [pins, pin] = useState(d.p.draft.lines.filter((l) => l.locked).map((l) => l.id))
  const plan = useMemo(
    () => ({
      ...d.p,
      draft: { ...d.p.draft, lines: d.p.draft.lines.map((l) => ({ ...l, locked: pins.includes(l.id) })) },
    }),
    [d.p, pins],
  )
  const r = useMemo(() => solve(plan, d.atlas, target ?? 0, back, floor), [plan, target, back, floor])
  const pick = r.plans[Math.min(r.plans.length - 1, selected)]
  const act = plan.draft.lines.filter((l) => l.include && l.layer === 'plan')
  function apply() {
    if (!pick) return
    d.previewLines({
      title: '预算推演 · ' + pick.name,
      note: '合同期不变，节省 ' + price(d.calc.total - pick.total),
      lines: pick.lines,
      ids: pick.changes.map((c) => c.id),
      excluded: act
        .filter((l) => !pick.changes.some((c) => c.id === l.id))
        .map((l) => ({
          id: l.id,
          reason: l.locked ? '已锁定' : back && l.kind === 'backup' ? '保留备线' : '无需调整',
        })),
    })
  }
  async function advice() {
    if (!d.model) {
      d.open('model')
      return
    }
    if (act.some((l) => !!d.p.draft.lines.find((x) => x.id === l.id)?.locked !== l.locked)) {
      tell('临时锁定与已保存方案不同。请保存锁定条件后再调用模型。')
      return
    }
    wait(true)
    try {
      const v = await post('model', {
        ...(await d.flush()),
        model: d.model,
        task: 'budget',
        budget: target,
        keep: back,
        base: floor,
      })
      tell('模型建议 · ' + r.plans[v.advice.choice].name + '。' + v.advice.reason)
    } catch (e: any) {
      tell(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <Sheet
      title="预算推演"
      wide
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={d.close}>
            保留原方案
          </Button>
          <div className="push" />
          {d.model && pick && (
            <Button kind="outline" disabled={working} onClick={advice}>
              <Sparkles />
              {working ? '分析中' : '模型建议'}
            </Button>
          )}
          <Button kind="red" disabled={!pick || working} onClick={apply}>
            在地图上预览
          </Button>
        </>
      }
    >
      <div className="budget-layout">
        <div className="constraints">
          <Field label={'合同预算（含税 · ' + plan.draft.months + ' 个月）'}>
            <Money
              value={target}
              onChange={(n) => {
                money(n)
                tell('')
                choose(0)
              }}
            />
          </Field>
          <div className="row targets">
            {[10, 15, 25, 40].map((v) => (
              <button
                key={v}
                onClick={() => {
                  money(Math.round((d.calc.total * (100 - v)) / 100))
                  tell('')
                  choose(0)
                }}
              >
                −{v}%
              </button>
            ))}
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={back}
              onChange={(e) => {
                keep(e.target.checked)
                tell('')
              }}
            />
            保护全部备线
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={floor}
              onChange={(e) => {
                allow(e.target.checked)
                tell('')
              }}
            />
            允许让价至销售基线
          </label>
          <button className="fold" onClick={() => show(!lock)}>
            锁定关键线路（{pins.length}）<ChevronDown />
          </button>
          {lock && (
            <div className="lock-rows">
              {act.map((l) => (
                <label key={l.id}>
                  <input
                    type="checkbox"
                    checked={l.locked}
                    onChange={() => {
                      pin(l.locked ? pins.filter((i) => i !== l.id) : [...pins, l.id])
                      tell('')
                    }}
                  />
                  {route(l, d.atlas)} {bw(l.speed)}
                </label>
              ))}
            </div>
          )}
          <p>保留原产品、合同期、主备角色与线路最低带宽。点击线路配置可修改最低要求。</p>
          <p>
            共 {r.count} 项，锁定 {r.locked} 项，检查 {r.examined} 个价格与档位组合。
          </p>
        </div>
        <div className="budget-result">
          <div className="impact">
            <div>
              <small>当前合同</small>
              <b>{price(r.total)}</b>
            </div>
            <div>
              <small>最低可达</small>
              <b>{r.examined || r.possible || r.shortfall ? price(r.minimum) : '未计算'}</b>
            </div>
            <div>
              <small>{r.shortfall ? '预算缺口' : '本方案节省'}</small>
              <b className={r.shortfall ? 'accent' : 'positive'}>
                {r.shortfall ? price(r.shortfall) : pick ? price(r.total - pick.total) : '—'}
              </b>
            </div>
          </div>
          {!pick ? (
            <Notice kind={r.possible ? 'ok' : 'warn'}>{r.reason}</Notice>
          ) : (
            <>
              <div className="scenario-list">
                {r.plans.map((a, i) => (
                  <button className={a === pick ? 'chosen' : ''} key={a.name} onClick={() => choose(i)}>
                    <b>{a.name}</b>
                    <strong>{price(a.total)}</strong>
                    <small>调整 {a.changes.length} 条</small>
                  </button>
                ))}
              </div>
              <div className="diff-list plan-diffs" tabIndex={0} role="region" aria-label="逐项费用差异">
                {pick.changes.map((c) => (
                  <div key={c.id}>
                    <div className="row between">
                      <b>
                        {route(
                          act.find((l) => l.id === c.id)!,
                          d.atlas,
                        )}
                      </b>
                      <strong>节省 {price(c.before - c.after)}</strong>
                    </div>
                    <small>
                      {c.reason}　{c.approval}
                    </small>
                  </div>
                ))}
              </div>
              <small>{r.reason}</small>
            </>
          )}
          {message && <Notice>{message}</Notice>}
        </div>
      </div>
    </Sheet>
  )
}
export function Decision({ d }: { d: Desk }) {
  const [reason, set] = useState('')
  const kind =
    d.modal === 'grant'
      ? 'grant'
      : d.modal === 'resolve'
        ? 'decide'
        : d.which === 'reject'
          ? 'reject'
          : 'approve'
  const isGrant = kind === 'grant',
    isIssue = kind === 'decide'
  const title = {
    grant: '登记模拟特价',
    decide: '记录人工裁决',
    approve: '模拟核准报价',
    reject: '退回销售修正',
  }[kind]
  const issue = d.issues.find((i) => i.id === d.which)
  const l = d.p.draft.lines.find((l) => l.id === d.which)
  return (
    <Sheet
      title={title}
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={d.close}>
            取消
          </Button>
          <Button
            kind="red"
            disabled={reason.trim().length < 4 || d.busy}
            onClick={() => d.review(kind, reason, d.which)}
          >
            {title}
          </Button>
        </>
      }
    >
      <h3>
        {d.p.draft.name}　V{d.p.rev}
      </h3>
      {isIssue ? (
        <>
          <b>{issue?.type}</b>
          <p className="help-text">{issue?.evidence}</p>
          <Notice>{issue?.impact}</Notice>
        </>
      ) : isGrant && l ? (
        <>
          <p>
            {route(l, d.atlas)}　{bw(l.speed)}　{price(l.offer, true)}
          </p>
          <Notice kind="warn">仅绑定此线路、费用、费表与合同条件，改变条件后需重新登记。</Notice>
        </>
      ) : (
        <Notice>
          本机模拟审批，合同含税 {price(d.calc.total, true)}，共 {d.calc.matched}{' '}
          项。上线前仍需走联通正式流程。
        </Notice>
      )}
      <Field label={isGrant ? '特批编号与依据' : isIssue ? '客户确认或业务处理依据' : '处理意见与依据'}>
        <textarea
          autoFocus
          rows={4}
          value={reason}
          maxLength={240}
          placeholder="至少 4 个字，记录后可在历史版本复核"
          onChange={(e) => set(e.target.value)}
        />
      </Field>
    </Sheet>
  )
}
export function Model({ d }: { d: Desk }) {
  const [models, change] = useState<string[] | null>(null)
  function refresh() {
    change(null)
    post<string[]>('models')
      .then(change)
      .catch(() => change([]))
  }
  useEffect(refresh, [])
  return (
    <Sheet
      title="本机智能能力"
      close={d.close}
      footer={
        <Button kind="soft" onClick={refresh}>
          <RefreshCw />
          重新检测
        </Button>
      }
    >
      <Notice>
        本机规则负责识别常见句式、核价和审单。可选本机 Ollama
        模型辅助理解调档指令、比较预算方案和解释审单发现。不会自动提交。
      </Notice>
      <div className="menu-list projects">
        <button
          className={!d.model ? 'chosen' : ''}
          onClick={() => {
            d.setModel('')
            d.close()
            d.toast('仅使用离线规则')
          }}
        >
          <Layers />
          <span>
            <b>仅使用离线规则</b>
            <small>不调用本机模型，所有核心功能可用</small>
          </span>
          {!d.model && <Check />}
        </button>
        {models?.map((m) => (
          <button
            key={m}
            className={d.model === m ? 'chosen' : ''}
            onClick={() => {
              d.setModel(m)
              d.close()
              d.toast('本次会话使用 ' + m)
            }}
          >
            <Cpu />
            <span>
              <b>{m}</b>
              <small>Ollama · 127.0.0.1　限本次会话</small>
            </span>
            {d.model === m && <Check />}
          </button>
        ))}
      </div>
      {!models ? <Loading /> : !models.length && <small>没有检测到可用的本机 GGUF 模型。</small>}
      <p className="help-text">
        启用后仅在本机传递您输入的指令、地名或候选摘要。模型和规则不一致时显示规则预览，请人工核对。只使用获准的模型。
      </p>
    </Sheet>
  )
}
export function Scripts({ d }: { d: Desk }) {
  const [q, query] = useState(''),
    [star, faves] = useState(false),
    [edit, set] = useState<ScriptItem>(),
    [message, tell] = useState('')
  const [items, save] = useState(d.viewer.scripts)
  const list = items
    .filter((s) => (!star || s.star) && [s.title, s.category, s.body].join('').includes(q))
    .sort((a, b) => +b.star - +a.star)
  const replace = (s: string) =>
    s
      .replaceAll('{方案}', d.p.draft.name)
      .replaceAll('{金额}', d.calc.matched ? price(d.calc.total, true) : '待询价')
      .replaceAll('{月数}', String(d.p.draft.months))
  async function sync(item: ScriptItem) {
    try {
      const scripts = await post<ScriptItem[]>('script', item)
      save(scripts)
      d.setViewer({ ...d.viewer, scripts })
      set(undefined)
      tell('已保存至本机')
    } catch (e: any) {
      tell(e.message)
    }
  }
  async function copy(item: ScriptItem) {
    try {
      await navigator.clipboard.writeText(replace(item.body))
      tell('已复制「' + item.title + '」')
    } catch {
      tell('请选中正文使用 Ctrl + C 复制')
    }
  }
  return (
    <Sheet
      title={edit ? '编辑销售话术' : '销售话术'}
      close={d.close}
      wide={!edit}
      footer={
        edit ? (
          <>
            <Button kind="soft" onClick={() => set(undefined)}>
              取消
            </Button>
            <Button kind="red" disabled={!edit.body.trim() || !edit.title.trim()} onClick={() => sync(edit)}>
              保存话术
            </Button>
          </>
        ) : (
          <>
            <span className="muted">{message || '点击复制会填入当前方案参数，发送前请自行核对。'}</span>
            <div className="push" />
            {d.canEdit && (
              <Button
                kind="red"
                onClick={() => set({ id: id(), title: '', body: '', category: '首次报价', star: false })}
              >
                <Plus />
                新增话术
              </Button>
            )}
          </>
        )
      }
    >
      {edit ? (
        <>
          <Field label="标题">
            <input
              value={edit.title}
              maxLength={60}
              onChange={(e) => set({ ...edit, title: e.target.value })}
            />
          </Field>
          <Field label="使用场景">
            <select value={edit.category} onChange={(e) => set({ ...edit, category: e.target.value })}>
              {['首次报价', '价格异议', '方案调整', '续约', '其他'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="话术正文" hint="可用变量　{方案}　{金额}　{月数}">
            <textarea
              value={edit.body}
              rows={6}
              maxLength={3000}
              onChange={(e) => set({ ...edit, body: e.target.value })}
            />
          </Field>
        </>
      ) : (
        <>
          <div className="row between">
            <div className="mini-search">
              <Search />
              <input placeholder="搜索场景、标题或关键词" value={q} onChange={(e) => query(e.target.value)} />
            </div>
            <Button kind={star ? 'red' : 'soft'} onClick={() => faves(!star)}>
              <Star />
              仅收藏
            </Button>
          </div>
          <div className="script-grid">
            {list.map((s) => (
              <article key={s.id}>
                <div className="row between">
                  <small>{s.category}</small>
                  {d.canEdit && (
                    <Icon title={s.star ? '取消收藏' : '收藏'} onClick={() => sync({ ...s, star: !s.star })}>
                      <Star fill={s.star ? '#f3a41a' : 'none'} color={s.star ? '#df910c' : 'currentColor'} />
                    </Icon>
                  )}
                </div>
                <h3>{s.title}</h3>
                <p>{replace(s.body)}</p>
                <div className="row">
                  {d.canEdit && (
                    <button className="link" onClick={() => set(s)}>
                      编辑
                    </button>
                  )}
                  <Button kind="soft" onClick={() => copy(s)}>
                    <Copy />
                    复制
                  </Button>
                </div>
              </article>
            ))}
          </div>
          {!list.length && <div className="empty-mini">没有匹配的话术。</div>}
        </>
      )}
    </Sheet>
  )
}
export function Events({ d }: { d: Desk }) {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => {
    post('events').then(setRows).catch(d.onError)
  }, [])
  return (
    <Sheet title="操作记录" wide close={d.close}>
      <small>本机最近 150 条操作。核价依据和原始明细保存在对应的历史版本。</small>
      <div className="event-list">
        {rows.map((r) => (
          <div key={r.seq}>
            <b>{r.actor}</b>
            <div>
              <strong>{r.action}</strong>
              <small>
                {' '}
                {r.rev ? 'V' + r.rev + ' ' : ''}
                {r.detail}
              </small>
            </div>
            <small>{new Date(r.at).toLocaleString('zh-CN')}</small>
          </div>
        ))}
      </div>
    </Sheet>
  )
}
