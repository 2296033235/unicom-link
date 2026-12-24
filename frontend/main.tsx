import { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  Map as MapIcon,
  TableProperties,
  MessageSquareText,
  CloudCheck,
  History,
  Undo2,
  ChevronDown,
  ChevronRight,
  Upload,
  Plus,
  Focus,
  LockKeyhole,
  LoaderCircle,
  X,
  MonitorPlay,
  ChartNoAxesCombined,
  Ellipsis,
  Rows3,
  ShieldCheck,
  PanelLeft,
  Download,
  CircleAlert,
  RefreshCcw,
  ClipboardList,
  Search,
} from 'lucide-react'
import { connect } from './client'
import { useDesk, type Desk } from './desk'
import { Button, Icon, Label, RouteIcon, MoneyFlip, Loading } from './ui'
import { NetworkMap } from './Map'
import { Smart } from './smart'
import { Boards } from './boards'
import { Overlays } from './overlays'
import { bw, price, route, areas, stages, names, type Line, roles, connection } from '../core/schema'
import './theme.css'
import './panels.css'

function Head({ d }: { d: Desk }) {
  const { viewer, board, canEdit } = d
  const items = [
    ['map', MapIcon, '方案设计'],
    ['quote', TableProperties, '报价明细'],
    ['audit', ShieldCheck, '智能审单'],
  ] as const
  return (
    <header className="topbar">
      <button className="brand" onClick={() => d.tab('map')}>
        <img src="/icon.svg" alt="" />
        <b>联通智链</b>
      </button>
      <nav className="primary">
        {items.map(([k, I, label]) => (
          <button
            key={k}
            aria-label={label}
            aria-current={board === k ? 'page' : undefined}
            onClick={() => d.tab(k)}
          >
            <I />
            <span>{label}</span>
            {k === 'audit' && d.openIssues.length > 0 && <sup>{d.openIssues.length}</sup>}
          </button>
        ))}
        <button onClick={() => d.open('scripts')}>
          <MessageSquareText />
          <span>销售话术</span>
        </button>
      </nav>
      <div className="tools">
        <button
          className={'status ' + (d.failed ? 'bad' : '')}
          onClick={() => (d.failed ? d.reload() : d.open('history'))}
          title={d.failed || '本机自动保存'}
        >
          {d.saving ? <LoaderCircle className="spin" /> : d.failed ? <CircleAlert /> : <CloudCheck />}
          <span>{d.failed ? '未保存' : d.saving ? '保存中' : '已保存'}</span>
        </button>
        <Icon
          kind="undo"
          title="撤销上次修改 Ctrl+Z"
          disabled={!d.undoTo || d.busy || d.saving || !canEdit}
          onClick={d.undo}
        >
          <Undo2 />
        </Icon>
        <Icon title="版本历史" onClick={() => d.open('history')}>
          <History />
        </Icon>
        <div className="sep" />
        <button
          className="portrait"
          aria-label={roles[viewer.role] + '，账户与设置'}
          onClick={() => d.open('account')}
        >
          <span>{roles[viewer.role][0]}</span>
          <ChevronDown />
        </button>
      </div>
    </header>
  )
}
function QuickLine({ d, l }: { d: Desk; l: Line }) {
  const q = d.calc.byId[l.id]
  const rates = l.product === 'net' ? d.p.book.net : d.p.book.wan
  const speeds = [...new Set([20, 50, 100, l.speed].filter((x) => x > 0))].sort((a, b) => a - b)
  const other = l.layer === 'existing'
  return (
    <div className="line-quick">
      <div className="row between">
        <span>
          {areas[q.zone]} · {names[l.product]}
        </span>
        <button className="link" onClick={() => d.select(l.id, true)}>
          <Focus />
          定位
        </button>
      </div>
      {d.canEdit && ['net', 'wan'].includes(l.product) && (
        <div className="chips">
          {speeds.map((s) => (
            <button
              type="button"
              key={s}
              onClick={() => {
                if (s !== l.speed) d.patch(l.id, { speed: s, spec: '', offer: null }, '调整带宽至 ' + bw(s))
              }}
              disabled={!rates.find((r) => r.speed === s)}
              className={l.speed === s ? 'on' : ''}
            >
              {bw(s)}
            </button>
          ))}
          <button title="更多带宽" onClick={() => d.edit(l.id)}>
            <Ellipsis />
          </button>
        </div>
      )}
      {q.missing.length > 0 && <div className="subwarn">{q.missing[0]}</div>}
      <div className="row between">
        <strong>{q.gross == null ? '待询价' : price(q.gross) + ' / ' + q.unit}</strong>
        <button className="link" onClick={() => d.edit(l.id)}>
          详细配置 <ChevronRight />
        </button>
      </div>
      {d.canEdit && (
        <div className="row inline-links">
          {other ? (
            <button
              className="link"
              onClick={() => {
                d.patch(l.id, { layer: 'plan', include: true, group: '' }, '已有服务加入方案')
                d.toast('已加入拟建方案')
              }}
            >
              确认加入方案
            </button>
          ) : (
            <>
              {l.product === 'wan' && (
                <button
                  className="link"
                  onClick={() =>
                    d.add({
                      a: l.a,
                      b: l.b,
                      aLabel: l.aLabel,
                      bLabel: l.bLabel,
                      kind: l.kind,
                      speed: l.speed === 20 ? 50 : 20,
                    })
                  }
                >
                  <Plus />
                  同路由加线
                </button>
              )}
              {l.group && !l.include && (
                <button className="link" onClick={() => d.pick(l)}>
                  选用此档
                </button>
              )}
              {d.p.draft.lines.filter((r) => connection(r) === connection(l)).length > 1 && (
                <button className="link" onClick={() => d.open('compare', l.id)}>
                  比选
                </button>
              )}
              <button className="link danger" onClick={() => d.open('remove', l.id)}>
                删除
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
function Sidebar({ d }: { d: Desk }) {
  const [filter, set] = useState<'plan' | 'existing'>('plan')
  const [query, search] = useState(''),
    [searching, toggle] = useState(false)
  const { p, calc, selected } = d
  const planned = p.draft.lines.filter((l) => l.layer === 'plan')
  const rows = p.draft.lines.filter(
    (l) =>
      l.layer === filter &&
      (!query ||
        [l.description, l.spec, route(l, d.atlas), bw(l.speed), l.circuit, names[l.product]]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase())),
  )
  useEffect(() => {
    if (d.line) {
      set(d.line.layer)
      search('')
      setTimeout(() => {
        document.querySelector('.line-box.sel')?.scrollIntoView({
          block: 'nearest',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        })
      }, 70)
    }
  }, [selected, d.line?.layer])
  useEffect(() => {
    set('plan')
    search('')
    toggle(false)
  }, [p.id])
  return (
    <>
      <button className="mobile-drawer glass" onClick={() => d.setDrawer(!d.drawer)}>
        <PanelLeft />
        线路 <b>{planned.length}</b>
      </button>
      <aside className={'sidebar ' + (d.drawer ? 'shown' : '')}>
        <div className="project-block">
          <div className="row between">
            <button
              className="project-name"
              aria-label={p.draft.name + '，切换或新建项目'}
              title="切换或新建项目"
              onClick={() => d.open('project')}
            >
              <span>{p.draft.name}</span>
              <ChevronDown />
            </button>
            <Icon title="方案设置" onClick={() => d.open('settings')}>
              <Ellipsis />
            </Icon>
            <Icon title="收起线路" kind="close-side" onClick={() => d.setDrawer(false)}>
              <X />
            </Icon>
          </div>
          <div className="project-meta">
            {p.book.demo && <span className="demo-tag">模拟</span>}
            <span>
              V{p.rev}　{stages[p.stage]}
            </span>
            <i />
            <button onClick={() => d.open('settings')}>{p.draft.months} 个月</button>
            <i />
            <button title={p.book.name} onClick={() => d.open('books')}>
              资费表 <ChevronRight />
            </button>
          </div>
          {d.canEdit ? (
            <div className="actions">
              <Button kind="soft" onClick={() => d.open('import')}>
                <Upload />
                导入需求
              </Button>
              <Button kind="red" onClick={() => d.add()}>
                <Plus />
                新增线路
              </Button>
            </div>
          ) : (
            <Button
              kind="soft wide-action"
              onClick={() => d.open(d.viewer.role === 'admin' ? 'books' : 'project')}
            >
              {d.viewer.role === 'admin' ? '维护资费版本' : '查看待审方案'}
            </Button>
          )}
        </div>
        <div className="line-head row between">
          {searching ? (
            <div className="route-search">
              <Search />
              <input
                autoFocus
                placeholder="搜索线路、带宽"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <Icon
                title="关闭搜索"
                onClick={() => {
                  toggle(false)
                  search('')
                }}
              >
                <X />
              </Icon>
            </div>
          ) : (
            <>
              <div className="tabs-line">
                {(['plan', 'existing'] as const).map((k) => (
                  <button
                    key={k}
                    aria-pressed={filter === k}
                    onClick={() => {
                      set(k)
                      d.setSelected('')
                    }}
                  >
                    {k === 'plan' ? '拟建线路' : '已有服务'}
                    <em>{k === 'plan' ? planned.length : p.draft.lines.length - planned.length}</em>
                  </button>
                ))}
              </div>
              <Icon title="查找线路" onClick={() => toggle(true)}>
                <Search />
              </Icon>
            </>
          )}
        </div>
        <div className="line-list">
          {filter === 'existing' && <p className="light-hint">已有服务单独试算，确认加入后计入方案。</p>}
          {rows.map((l) => {
            const q = calc.byId[l.id],
              changed = d.preview?.ids.includes(l.id),
              selectedNow = selected === l.id
            return (
              <div
                className={'line-box ' + (selectedNow ? 'sel ' : '') + (changed ? 'revised' : '')}
                key={l.id}
                data-route={l.id}
              >
                <button
                  className="line-main"
                  aria-expanded={selectedNow}
                  onClick={() => d.select(selectedNow ? '' : l.id)}
                >
                  <RouteIcon l={l} />
                  <div className="line-title">
                    <b title={l.description || route(l, d.atlas)}>
                      <Label l={l} d={d.atlas} />
                    </b>
                    <small>
                      {l.kind === 'backup' ? '备线' : l.product === 'wan' ? '主线' : names[l.product]}
                      {l.locked && <LockKeyhole />}
                      {l.group ? (
                        <span className={'flag ' + (l.include ? 'positive' : '')}>
                          {l.include ? '已选' : '比选'}
                        </span>
                      ) : q.missing.length ? (
                        <span className="flag">待询价</span>
                      ) : (
                        <>
                          <span className="middot">·</span>
                          {areas[q.zone]}
                        </>
                      )}
                    </small>
                  </div>
                  <div className="band">{l.speed ? bw(l.speed) : l.spec || '待核'}</div>
                </button>
                {selectedNow && <QuickLine d={d} l={l} />}
              </div>
            )
          })}
          {!rows.length && (
            <div className="empty-mini">
              <Rows3 />
              <b>{query ? '未找到相关线路' : filter === 'plan' ? '添加第一条线路' : '暂无已有服务'}</b>
              <small>{query ? '请更换关键词' : '可在地图上选点，或导入询价文件。'}</small>
            </div>
          )}
        </div>
        <button className="bottom-list" onClick={() => d.tab('quote')}>
          <ClipboardList />
          <span>查看报价明细</span>
          <ChevronRight />
        </button>
      </aside>
    </>
  )
}
function Foot({ d }: { d: Desk }) {
  const { calc, p } = d
  const [showMonth, toggle] = useState(false)
  const pending = calc.unresolved
  return (
    <footer className="foot">
      <button className="bottom-total" onClick={() => toggle(!showMonth)} title="点击切换合同合计与常规月租">
        <span>
          {showMonth ? '常规月租' : pending ? '已匹配小计' : p.draft.months === 12 ? '年度总价' : '合同总价'}
          <ChevronDown />
        </span>
        {calc.matched && (!showMonth || calc.annual) ? (
          <strong>
            <i>¥</i>
            <MoneyFlip amount={showMonth ? calc.monthly : calc.total} />
          </strong>
        ) : (
          <strong className="na">{showMonth ? '无月租' : '待询价'}</strong>
        )}
        <small>含税</small>
      </button>
      <div className="foot-meta">
        <span>
          {calc.matched} 项计入
          {pending > 0 && (
            <button onClick={() => d.tab('audit')}>
              　
              {calc.choices > 0
                ? calc.choices +
                  ' 组待选' +
                  (pending > calc.choices ? ' ' + (pending - calc.choices) + ' 项缺价' : '')
                : pending + ' 项待核'}
            </button>
          )}
        </span>
        <span>
          {calc.matched
            ? showMonth
              ? '合同合计 ' + price(calc.total)
              : '未税 ' + price(calc.net, true)
            : '请补齐计价条件'}
        </span>
      </div>
      <div className="foot-actions">
        {d.canEdit ? (
          <>
            <Button kind="outline" onClick={() => d.open('budget')}>
              <ChartNoAxesCombined />
              预算推演
            </Button>
            <Button kind="outline" onClick={d.share}>
              <MonitorPlay />
              客户展示
            </Button>
            <Button kind="red" onClick={() => d.open('export')}>
              <Download />
              导出报价
            </Button>
          </>
        ) : (
          <>
            <Button kind="outline" onClick={d.reload}>
              <RefreshCcw />
              刷新
            </Button>
            <Button kind="red" onClick={() => (d.viewer.role === 'admin' ? d.open('books') : d.tab('audit'))}>
              {d.viewer.role === 'admin' ? '资费维护' : '复核当前版本'}
            </Button>
          </>
        )}
      </div>
    </footer>
  )
}
function App({ start }: { start: Awaited<ReturnType<typeof connect>> }) {
  const d = useDesk(start)
  return (
    <div className="workspace">
      <Head d={d} />
      <main className={d.board === 'map' ? 'stage' + (d.preview ? ' previewing' : '') : 'paper'}>
        {d.board === 'map' ? (
          <>
            <Sidebar d={d} />
            <div className="map-box">
              <NetworkMap d={d} />
              {d.canEdit && <Smart d={d} />}
            </div>
          </>
        ) : (
          <Boards d={d} />
        )}
      </main>
      <Foot d={d} />
      {d.modal && <Overlays key={d.modal + '-' + d.which} d={d} />}
      {d.busy && (
        <div className="busy-sash">
          <LoaderCircle className="spin" />
          正在处理
        </div>
      )}
      {d.banner &&
        createPortal(
          <div className="toast" role="status">
            {d.banner}
          </div>,
          (d.modal && document.querySelector('dialog[open]')) || document.body,
        )}
      {d.failed && (
        <div className="failure" role="alert">
          <CircleAlert />
          {d.failed}
          <button onClick={d.reload}>重新载入</button>
        </div>
      )}
    </div>
  )
}
const root = createRoot(document.getElementById('root')!)
root.render(
  <div className="welcome">
    <img src="/icon.svg" alt="联通智链" />
    <Loading />
  </div>,
)
connect()
  .then((start) => root.render(<App start={start} />))
  .catch((e) =>
    root.render(
      <div className="welcome">
        <img src="/icon.svg" alt="" />
        <h2>联通智链</h2>
        <p>{e.message}</p>
        <p>双击「启动联通智链.cmd」进入销售工作台。</p>
      </div>,
    ),
  )
