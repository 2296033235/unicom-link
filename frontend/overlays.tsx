import { useState } from 'react'
import {
  SlidersHorizontal,
  History,
  NotebookText,
  Info,
  ChevronRight,
  FileText,
  Sparkles,
  Database,
} from 'lucide-react'
import { Button, Sheet, Field, Notice } from './ui'
import { type Desk } from './desk'
import { roles } from '../core/schema'
import { Records } from './records'
import { Lines } from './lines'
import { Budget, Decision, Model, Scripts, Events } from './decisions'
import { Books } from './books'
export function Overlays({ d }: { d: Desk }) {
  const { modal } = d
  if (!modal) return null
  if (['add', 'line', 'remove', 'merge', 'compare'].includes(modal)) return <Lines d={d} />
  if (['import', 'new', 'text', 'project', 'history', 'export', 'clarify'].includes(modal))
    return <Records d={d} />
  if (['resolve', 'approval', 'grant'].includes(modal)) return <Decision d={d} />
  if (modal === 'books') return <Books d={d} />
  if (modal === 'model') return <Model d={d} />
  if (modal === 'budget') return <Budget d={d} />
  if (modal === 'scripts') return <Scripts d={d} />
  if (modal === 'events') return <Events d={d} />
  if (modal === 'account')
    return (
      <Sheet title="工作台设置" close={d.close}>
        <Notice>
          <b>{roles[d.viewer.role]} · 本机模拟身份</b>
          <br />
          数据保存在本机。身份、商机及审批接口尚未接入生产平台。
        </Notice>
        <div className="menu-list">
          {(
            [
              ['project', '项目与草稿', FileText],
              ['settings', '方案设置', SlidersHorizontal],
              ['history', '版本历史', History],
              ['books', '资费与计价口径', Database],
              ['model', '本机模型', Sparkles],
              ['events', '操作记录', NotebookText],
              ['help', '操作帮助与数据来源', Info],
            ] as const
          ).map(([key, title, I]) =>
            (key === 'events' && d.canEdit) || (key === 'model' && !d.canEdit) ? null : (
              <button key={key} onClick={() => d.open(key)}>
                <I />
                {title}
                <ChevronRight />
              </button>
            ),
          )}
        </div>
      </Sheet>
    )
  if (modal === 'help')
    return (
      <Sheet title="工作台使用说明" close={d.close}>
        <div className="prose">
          <h3>从需求出发</h3>
          <p>
            导入工作簿或询价表，也可以选择地图上的起点和终点。选择一条线路后，左侧展开速率和价格。继续添加同一路由即可并购或比选。
          </p>
          <h3>现场改方案</h3>
          <p>
            按 / 搜索区县，滚轮缩放，双击放大。点击智能输入栏或按 Ctrl +
            K，先查看调整范围和差价，再确认执行。Ctrl + Z
            撤销上次保存。预算推演保留合同期、锁定线路和最低速率。
          </p>
          <h3>核准与展示</h3>
          <p>
            智能审单复检通过后由销售提交。在应用目录双击「审批复核.cmd」进入本机审批窗口。核准后回销售窗口刷新，再展示或导出。费表变更使用「资费管理.cmd」。
          </p>
          <h3>离线数据</h3>
          <p>
            DataV.GeoAtlas 与高德开放平台 2021 年 5 月快照。台湾省下级定位参考 taiwan-atlas 2021.9.20，TW-
            仅为应用内位置索引。地形采用 Mapzen Terrain Tiles，数据包括
            SRTM、GMTED2010、ETOPO1。仅供内部学习演示，边界与地名可能已调整，禁止用于测绘或直接计费。投产前需替换经批准的底图。
          </p>
        </div>
      </Sheet>
    )
  if (modal === 'settings') return <Settings d={d} />
  return null
}
function Settings({ d }: { d: Desk }) {
  const [name, set] = useState(d.p.draft.name),
    [months, period] = useState(d.p.draft.months)
  return (
    <Sheet
      title="方案设置"
      close={d.close}
      footer={
        <>
          <Button kind="soft" onClick={d.close}>
            取消
          </Button>
          <Button
            kind="red"
            disabled={!d.canEdit || !name.trim() || !Number.isInteger(months) || months < 1 || months > 120}
            onClick={() => {
              d.update((p) => ({ ...p, name: name.trim(), months }), '更新方案条件')
              d.close()
            }}
          >
            保存修改
          </Button>
        </>
      }
    >
      <Field label="客户可见方案名称">
        <input maxLength={72} value={name} onChange={(e) => set(e.target.value)} />
      </Field>
      <Field label="合同期（月）">
        <input
          type="number"
          min={1}
          max={120}
          value={months || ''}
          onChange={(e) => period(+e.target.value)}
        />
      </Field>
      <Notice>按月计价随合同期同步调整。按项和临租费用只计一次。改变合同期将重新判断价格授权。</Notice>
    </Sheet>
  )
}
