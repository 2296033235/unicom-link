import { useEffect, useState, useRef } from 'react'
import {
  Upload,
  FileText,
  FileSpreadsheet,
  CloudUpload,
  NotebookText,
  ArrowRight,
  ChevronRight,
  Plus,
  Check,
  FolderOpen,
  RefreshCw,
  History,
  FileDown,
  MonitorPlay,
  FileCheck,
  Search,
  Layers,
} from 'lucide-react'
import { Sheet, Button, Field, Notice, Segment, CashSummary, PlaceField } from './ui'
import { type Desk } from './desk'
import {
  route,
  bw,
  names,
  stages,
  price,
  signed,
  type Line,
  type Project,
  type Sources,
  type Version,
} from '../core/schema'
import { calculate } from '../core/pricing'
import { post, saveFile } from './client'
import { wantLines } from '../core/interpret'
const date = (s: string) => new Date(s).toLocaleString('zh-CN', { hour12: false })
interface UploadPreview {
  upload: string
  name: string
  lines: Line[]
  sources: Sources
  warnings: string[]
  book: { net: number; wan: number } | null
  duplicate: boolean
}
function Importer({ d }: { d: Desk }) {
  const input = useRef<HTMLInputElement>(null)
  const [v, show] = useState<UploadPreview>(),
    [working, setWorking] = useState(false),
    [error, err] = useState('')
  const [target, how] = useState<'new' | 'append'>('new'),
    [demo, setDemo] = useState(false),
    [drag, setDrag] = useState(false)
  async function load(file?: File) {
    if (!file || working) return
    setWorking(true)
    err('')
    show(undefined)
    setDemo(false)
    how('new')
    try {
      if (file.size > 8 * 1024 * 1024) throw Error('请上传小于 8 MB 的文件')
      const next = await post<UploadPreview>('upload', {}, file)
      show(next)
      if (!next.book && /虚构|演示/.test(next.name)) setDemo(true)
    } catch (e: any) {
      err(e.message)
    } finally {
      setWorking(false)
    }
  }
  async function apply() {
    if (!v || working) return
    setWorking(true)
    err('')
    try {
      const result = await post<{ project: Project; duplicate: boolean }>('import', {
        ...(await d.flush()),
        upload: v.upload,
        append: target === 'append',
        demo,
      })
      d.apply(result.project)
      d.tab(result.project.files.some((f) => f.kind === 'docx') ? 'quote' : 'map')
      d.toast(
        result.duplicate ? '已打开原有方案，未重复添加' : '已导入 ' + v.lines.length + ' 项，来源已留存',
      )
    } catch (e: any) {
      err(e.message)
    } finally {
      setWorking(false)
    }
  }
  const appOK = !d.p.book.demo || (demo && !v?.book)
  return (
    <Sheet
      title="导入需求"
      close={d.close}
      wide={!!v}
      footer={
        <>
          <Button kind="soft" onClick={() => d.open('text')}>
            <NotebookText />
            用文字描述
          </Button>
          <div className="push" />
          {v && (
            <Button kind="outline" onClick={() => input.current?.click()}>
              换个文件
            </Button>
          )}
          <Button kind="red" disabled={working || !v || (target === 'append' && !appOK)} onClick={apply}>
            {working ? '处理中' : v?.duplicate && target === 'new' ? '打开已有方案' : '确认导入'}
          </Button>
        </>
      }
    >
      <input
        type="file"
        hidden
        ref={input}
        accept=".docx,.xlsx"
        onChange={(e) => {
          void load(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {!v && (
        <button
          className={'drop-zone ' + (drag ? 'over' : '')}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            void load(e.dataTransfer.files[0])
          }}
        >
          <span>
            <CloudUpload />
          </span>
          <strong>{working ? '正在识别表格' : '选择文件或拖放至此'}</strong>
          <small>Excel 工作簿或 Word 询价表，最大 8 MB</small>
        </button>
      )}
      {error && <Notice kind="warn">{error}</Notice>}
      {!v ? (
        <>
          <div className="formats">
            <div>
              <FileSpreadsheet />
              <b>Excel 需求与费表</b>
              <p>支持开通地点、连接地点、带宽、类型等列。业务资费独立留版。</p>
            </div>
            <div>
              <FileText />
              <b>Word 原表回填</b>
              <p>按行保留服务、规格、税率、参考单价、市场价和备注。</p>
            </div>
          </div>
          <Notice>仅在本机处理，原文件不被改写。请使用获准的资料。</Notice>
        </>
      ) : (
        <>
          <div className="row between">
            <h3>{v.name}</h3>
            <span className="muted">已识别 {v.lines.length} 项</span>
          </div>
          {v.duplicate && (
            <Notice>本机已导入过相同内容。重复导入会打开已有记录，同一项目不会累加重复行。</Notice>
          )}
          {v.book ? (
            <Notice>
              互联网专线 {v.book.net} 档，精品网 {v.book.wan} 档。首次导入为业务试算费表，须由资费管理员确认。
            </Notice>
          ) : (
            d.p.book.demo && (
              <label className="switch">
                <input
                  type="checkbox"
                  checked={demo}
                  onChange={(e) => {
                    setDemo(e.target.checked)
                    how('new')
                  }}
                />
                仅导入虚构练习数据，允许使用演示资费
              </label>
            )
          )}
          <div className="sample-list">
            {v.lines.map((l, i) => {
              const s = v.sources[l.origin!]
              return (
                <div key={l.id}>
                  <em>{i + 1}</em>
                  <b>{l.description || route(l, d.atlas)}</b>
                  <span>{l.spec || bw(l.speed)}</span>
                  <small>{l.group ? '待选档' : names[l.product]}</small>
                  <small>{s.where}</small>
                </div>
              )
            })}
          </div>
          <div className="import-flags">
            {[...new Set(v.warnings)].slice(0, 3).map((w) => (
              <small key={w}>{w}</small>
            ))}
          </div>
          {appOK ? (
            <Segment
              value={target}
              onChange={how}
              items={[
                ['new', '独立方案'],
                ['append', '附加到当前方案'],
              ]}
            />
          ) : (
            <small>默认新建独立业务方案，不套用虚构费表。</small>
          )}
        </>
      )}
    </Sheet>
  )
}
function TextInput({ d }: { d: Desk }) {
  const [value, set] = useState(d.quick)
  let preview: ReturnType<typeof wantLines> | undefined
  let message = ''
  try {
    if (value) preview = wantLines(value, d.atlas)
  } catch {
    message = '请核对数量、日期和带宽是否有效'
  }
  return (
    <Sheet
      title="描述客户需求"
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={() => d.open('import')}>
            从文件导入
          </Button>
          <Button
            kind="red"
            disabled={!preview?.lines.length || d.busy}
            onClick={() => d.action('text', { text: value }, '已加入识别结果', true)}
          >
            加入 {preview?.lines.length || 0} 项
          </Button>
        </>
      }
    >
      <Field label="用分号或换行分隔不同需求">
        <textarea
          rows={5}
          autoFocus
          placeholder="郑州总部市区互联网出口 100M；郑州到许昌 20M、50M、100M 比选；郑州至安阳 20M 主备"
          maxLength={3500}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      </Field>
      <button
        className="link"
        onClick={() =>
          set('郑州总部市区互联网出口 100M；郑州到许昌 20M、50M、100M 比选；郑州至安阳 20M 主备')
        }
      >
        填入虚构示例
      </button>
      {message && <Notice kind="warn">{message}</Notice>}
      {preview && (
        <>
          <h3>识别预览</h3>
          <div className="sample-list compact-list">
            {preview.lines.map((l) => (
              <div key={l.id}>
                <b>{route(l, d.atlas)}</b>
                <span>{bw(l.speed)}</span>
                <small>
                  {l.kind === 'main' ? '主线' : '备线'}
                  {l.group ? ' · 比选' : ''}
                </small>
              </div>
            ))}
          </div>
          {preview.warnings.map((m) => (
            <Notice kind="warn" key={m}>
              {m}
            </Notice>
          ))}
        </>
      )}
      <Notice>按本机词典和规则拆分，请核对地名、主备与多档计价方式。原文随项目一同保留。</Notice>
    </Sheet>
  )
}
function Projects({ d }: { d: Desk }) {
  const [all, set] = useState(d.viewer.projects),
    [search, find] = useState('')
  useEffect(() => {
    d.index()
      .then((v) => set(v.projects))
      .catch(d.onError)
  }, [])
  const list = all.filter((p) => p.name.includes(search))
  return (
    <Sheet
      title="项目与草稿"
      close={d.close}
      footer={
        d.canEdit && (
          <>
            <Button kind="soft" onClick={() => d.open('import')}>
              <Upload />
              导入需求
            </Button>
            <Button kind="red" onClick={() => d.open('new')}>
              <Plus />
              新建方案
            </Button>
          </>
        )
      }
    >
      <div className="mini-search wide-action">
        <Search />
        <input value={search} placeholder="搜索本机方案" onChange={(e) => find(e.target.value)} />
      </div>
      <div className="menu-list projects">
        {list.map((p) => (
          <button className={p.id === d.p.id ? 'chosen' : ''} key={p.id} onClick={() => d.openProject(p.id)}>
            <FolderOpen />
            <span>
              <b>{p.name}</b>
              <small>
                V{p.rev}　{p.count} 项　{date(p.updated)}
              </small>
            </span>
            <em>
              {p.demo ? '模拟 · ' : ''}
              {stages[p.stage]}
            </em>
            <ChevronRight />
          </button>
        ))}
        {!list.length && <div className="empty-mini">没有匹配的项目</div>}
      </div>
    </Sheet>
  )
}
function NewProject({ d }: { d: Desk }) {
  const [kind, type] = useState<'empty' | 'demo' | 'large'>('empty'),
    [name, set] = useState(''),
    [bookId, book] = useState(d.p.book.id)
  const choices = [
    ['empty', '空白方案', '手填、地图选点或文字描述'],
    ['demo', '全国组网', '虚构的总部、分支、备线和已有服务'],
    ['large', '百线压力样例', '120 条虚构线路，含多条重叠路由'],
  ] as const
  return (
    <Sheet
      title="新建方案"
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={() => d.open('project')}>
            返回
          </Button>
          <Button
            kind="red"
            onClick={() =>
              d.action(
                'create',
                { kind, name: name.trim() || (kind === 'empty' ? '未命名组网方案' : ''), bookId },
                '已新建方案',
              )
            }
          >
            创建方案
          </Button>
        </>
      }
    >
      <Field label="方案名称">
        <input
          value={name}
          maxLength={72}
          onChange={(e) => set(e.target.value)}
          placeholder="输入客户可见名称"
        />
      </Field>
      <div className="menu-list projects">
        {choices.map(([k, n, t]) => (
          <button key={k} className={kind === k ? 'chosen' : ''} onClick={() => type(k)}>
            <Layers />
            <span>
              <b>{n}</b>
              <small>{t}</small>
            </span>
            {kind === k && <Check />}
          </button>
        ))}
      </div>
      {kind === 'empty' && (
        <Field label="计价版本">
          <select value={bookId} onChange={(e) => book(e.target.value)}>
            {d.viewer.books.map((b) => (
              <option value={b.id} key={b.id}>
                {b.name}
                {b.demo ? ' · 仅虚构演示' : ''}
              </option>
            ))}
          </select>
        </Field>
      )}
    </Sheet>
  )
}
function HistorySheet({ d }: { d: Desk }) {
  const [history, list] = useState<Version[]>([]),
    [old, set] = useState<Project>(),
    [err, error] = useState('')
  const { p, calc, atlas } = d
  async function view(v: number) {
    try {
      set(await post('read', { id: p.id, rev: v }))
    } catch (e: any) {
      error(e.message)
    }
  }
  useEffect(() => {
    d.flush()
      .then((ref) => post<Version[]>('history', { id: ref.id }))
      .then((v) => {
        list(v)
        if (v[1]) void view(v[1].rev)
      })
      .catch((e) => error(e.message))
  }, [])
  const comp = old ? calculate(old.draft, old.book, atlas, old.sources, old.grants) : null
  const changed = old
    ? Array.from(new Set([...old.draft.lines, ...p.draft.lines].map((l) => l.id))).flatMap((k) => {
        const a = old.draft.lines.find((l) => l.id === k),
          b = p.draft.lines.find((l) => l.id === k)
        const from = comp?.byId[k],
          to = calc.byId[k]
        if (
          JSON.stringify(a) === JSON.stringify(b) &&
          from?.sum === to?.sum &&
          from?.approval === to?.approval
        )
          return []
        return [
          {
            id: k,
            label: route((a || b)!, atlas),
            before: a ? bw(a.speed) + ' ' + (from?.included ? price(from.sum) : '不计') : '新增',
            after: b ? bw(b.speed) + ' ' + (to?.included ? price(to.sum) : '不计') : '已移除',
          },
        ]
      })
    : []
  return (
    <Sheet
      title="方案版本"
      wide
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={d.reload}>
            <RefreshCw />
            载入最新
          </Button>
          {old && d.canEdit && (
            <Button
              kind="red"
              disabled={old.rev === p.rev}
              onClick={() => d.action('restore', { target: old.rev }, '已还原内容并创建新草稿', true)}
            >
              从 V{old.rev} 恢复草稿
            </Button>
          )}
        </>
      }
    >
      {err && <Notice kind="warn">{err}</Notice>}
      <div className="history-layout">
        <div className="versions">
          {history.map((v) => (
            <button key={v.rev} onClick={() => view(v.rev)} className={old?.rev === v.rev ? 'chosen' : ''}>
              <b>
                V{v.rev}　{v.label}
              </b>
              <small>
                {v.actor}　{date(v.at)}
              </small>
              <span>
                {price(v.total)}　{stages[v.stage]}
              </span>
            </button>
          ))}
        </div>
        <div className="version-diff">
          {old && comp ? (
            <>
              <h3>
                V{old.rev} → V{p.rev}
              </h3>
              <div className="impact">
                <div>
                  <small>历史小计</small>
                  <b>{price(comp.total)}</b>
                </div>
                <div>
                  <small>当前小计</small>
                  <b>{price(calc.total)}</b>
                </div>
                <div>
                  <small>差额</small>
                  <b className="accent">
                    {comp.unresolved || calc.unresolved ? '待核' : signed(calc.total - comp.total)}
                  </b>
                </div>
              </div>
              <small>
                {old.book.name} → {p.book.name}
              </small>
              <br />
              <small>
                合同期 {old.draft.months} → {p.draft.months} 个月
              </small>
              <div className="diff-list">
                {changed.map((v) => (
                  <div key={v.id}>
                    <b>{v.label}</b>
                    <span>{v.before}</span>
                    <ArrowRight />
                    <span>{v.after}</span>
                  </div>
                ))}
              </div>
              {!changed.length && <p className="help-text">线路与金额相同。</p>}
            </>
          ) : (
            <div className="empty-mini">
              <History />
              还没有更早的版本
            </div>
          )}
        </div>
      </div>
      <Notice>恢复只创建新草稿，不改写原版本。旧特价授权与人工裁决需要重新核实。</Notice>
    </Sheet>
  )
}
function Delivery({ d }: { d: Desk }) {
  const { p } = d,
    ready = p.stage === 'approved',
    files = p.files.filter((f) => f.kind === 'docx')
  const [file, choose] = useState(files[0]?.id || ''),
    [busy, wait] = useState(''),
    [error, err] = useState(''),
    [saved, set] = useState('')
  const outputs = [
    ['xlsx', FileSpreadsheet, 'Excel 报价', '仅含客户核准字段，单页可筛选'],
    ['pdf', FileDown, 'PDF 报价', '适合直接打印和交付'],
    ['docx', FileText, '客户版 Word', '按核准明细重建客户表格，清除内部字段'],
    ['internal', FileCheck, '原格式回填副本', '内部复核稿，含原表参考价和市场价'],
  ] as const
  async function download(format: string) {
    if (busy) return
    wait(format)
    err('')
    set('')
    try {
      const ref = await d.flush(),
        name =
          (format === 'internal' ? '内部复核-' : '') +
          p.draft.name +
          '-V' +
          ref.rev +
          '.' +
          (format === 'internal' ? 'docx' : format)
      await saveFile(name, { ...ref, format, file })
      set('已生成 ' + name)
    } catch (e: any) {
      err(e.message)
    } finally {
      wait('')
    }
  }
  return (
    <Sheet
      title="导出与交付"
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={d.close}>
            关闭
          </Button>
          {ready ? (
            <Button kind="red" onClick={d.share}>
              <MonitorPlay />
              客户展示
            </Button>
          ) : (
            <Button
              kind="red"
              onClick={() => {
                d.close()
                d.tab('audit')
              }}
            >
              去审单 <ChevronRight />
            </Button>
          )}
        </>
      }
    >
      <CashSummary d={d} />
      {ready ? (
        <Notice kind="ok">V{p.rev} 已模拟核准。客户文件仅含已选线路和核准价格。</Notice>
      ) : (
        <Notice kind="warn">
          V{p.rev} {stages[p.stage]}，客户展示和对外文件暂停。
          {files.length > 0 ? '可先下载内部复核副本。' : ''}
        </Notice>
      )}
      {files.length > 1 && (
        <Field label="选择 Word 原表">
          <select value={file} onChange={(e) => choose(e.target.value)}>
            {files.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="menu-list projects">
        {outputs.map(([k, I, name, desc]) =>
          !file && (k === 'docx' || k === 'internal') ? null : (
            <button key={k} disabled={!!busy || (!ready && k !== 'internal')} onClick={() => download(k)}>
              <I />
              <span>
                <b>{busy === k ? '正在生成…' : name}</b>
                <small>{desc}</small>
              </span>
              <FileDown />
            </button>
          ),
        )}
      </div>
      {!file && <small>导入 Word 询价表后可回填原表。</small>}
      {error && <Notice kind="warn">{error}</Notice>}
      {saved && <Notice kind="ok">{saved}</Notice>}
    </Sheet>
  )
}
export function Records({ d }: { d: Desk }) {
  if (d.modal === 'clarify') return <Clarify d={d} />
  if (d.modal === 'project') return <Projects d={d} />
  if (d.modal === 'new') return <NewProject d={d} />
  if (d.modal === 'text') return <TextInput d={d} />
  if (d.modal === 'history') return <HistorySheet d={d} />
  if (d.modal === 'export') return <Delivery d={d} />
  return <Importer d={d} />
}

// One missing headquarters and billing convention can affect dozens of customer rows.
// Apply only to checked rows from the same source document; leave explicit endpoints untouched.
function Clarify({ d }: { d: Desk }) {
  const { p, atlas } = d
  const orders = p.files.filter((f) => f.kind === 'docx')
  const [doc, selectDoc] = useState(orders[0]?.id || '')
  const forDoc = (key: string) =>
    p.draft.lines.filter(
      (l) => l.layer === 'plan' && l.origin && p.sources[l.origin]?.doc === key && l.product === 'wan',
    )
  const list = forDoc(doc)
  const [checked, update] = useState(list.filter((l) => !l.a || l.period === 'item').map((l) => l.id))
  const [place, where] = useState(''),
    [period, how] = useState<'item' | 'month' | 'year'>('item')
  const changes = p.draft.lines.filter(
    (l) => checked.includes(l.id) && ((!l.a && place) || (l.period === 'item' && period !== 'item')),
  )
  const next = p.draft.lines.map((l) =>
    !changes.includes(l)
      ? l
      : {
          ...l,
          a: l.a || place,
          aLabel: l.a || !place ? l.aLabel : '',
          period: l.period === 'item' ? period : l.period,
          offer: null,
        },
  )
  const preview = calculate({ ...p.draft, lines: next }, p.book, atlas, p.sources, p.grants)
  const matched = list.filter((l) => preview.byId[l.id].gross != null).length
  const [accepted, accept] = useState(false)
  return (
    <Sheet
      title="批量补全共同条件"
      close={d.close}
      wide
      footer={
        <>
          <Button kind="soft" onClick={d.close}>
            取消
          </Button>
          <Button
            kind="red"
            disabled={!accepted || !changes.length}
            onClick={() => {
              d.updateLines(next, '批量补全 ' + changes.length + ' 行共同条件')
              d.close()
              d.toast('已补全 ' + changes.length + ' 项，原文已保留')
            }}
          >
            应用到 {changes.length} 行
          </Button>
        </>
      }
    >
      <Notice>
        仅补全所选精品网缺失的起点和按项周期。已知地点保持不变，相关手工价需重新登记。比选组不会自动选档。
      </Notice>
      {orders.length > 1 && (
        <Field label="询价表">
          <select
            value={doc}
            onChange={(e) => {
              selectDoc(e.target.value)
              update(forDoc(e.target.value).map((l) => l.id))
              accept(false)
            }}
          >
            {orders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="form-grid">
        <Field label="客户确认的中心机房地点">
          <PlaceField
            atlas={atlas}
            value={place}
            set={(v) => {
              where(v)
              accept(false)
            }}
            placeholder="确认城市或区县"
          />
        </Field>
        <Field label="客户确认的计价周期">
          <select
            value={period}
            onChange={(e) => {
              how(e.target.value as any)
              accept(false)
            }}
          >
            <option value="item">保留原按项口径</option>
            <option value="month">每月</option>
            <option value="year">每年</option>
          </select>
        </Field>
      </div>
      <div className="row between">
        <span>
          本次范围可核价{' '}
          <b>
            {matched} / {list.length}
          </b>{' '}
          行
        </span>
        <button
          className="link"
          onClick={() => {
            update(checked.length === list.length ? [] : list.map((l) => l.id))
            accept(false)
          }}
        >
          {checked.length === list.length ? '取消全选' : '全选'}
        </button>
      </div>
      <div className="sample-list clarify">
        {list.map((l) => {
          const q = preview.byId[l.id]
          return (
            <label key={l.id}>
              <input
                type="checkbox"
                checked={checked.includes(l.id)}
                onChange={() => {
                  update(checked.includes(l.id) ? checked.filter((i) => i !== l.id) : [...checked, l.id])
                  accept(false)
                }}
              />
              <span>
                {p.sources[l.origin!]?.row}　{l.description || route(l, atlas)}
              </span>
              <b>{bw(l.speed)}</b>
              <small className={q.missing.length ? 'warn-text' : ''}>
                {q.missing[0] || price(q.gross) + ' / ' + q.unit}
              </small>
            </label>
          )
        })}
      </div>
      <label className="switch">
        <input type="checkbox" checked={accepted} onChange={(e) => accept(e.target.checked)} />
        我已与客户核对所选行的共同条件
      </label>
    </Sheet>
  )
}
