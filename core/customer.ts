import { type Atlas, type Project, bw, route, names, originFor } from './schema'
import { calculate } from './pricing'
export type CustomerRow = {
  index: number
  service: string
  route: string
  spec: string
  tax: number
  qty: number
  unit: string
  net: number
  gross: number
  sum: number
  untaxed: number
  sourceRow?: number
}
export type Customer = {
  name: string
  revision: number
  date: string
  demo: boolean
  months: number
  total: number
  untaxed: number
  items: CustomerRow[]
}
export function publicText(s: string) {
  if (
    /(?:基线|底价|内部|审批|特批|折扣|批复|加价|毛利|口径|待核|秘钥|密钥|[a-zA-Z]:[\\/]|https?:\/\/|[\r\n\t]|凭证|password|bearer|secret|token|市场价)/i.test(
      s,
    )
  )
    throw Error('客户可见名称含内部用语或路径，请先修改名称并重新核准')
  return s.trim()
}
export function customerData(project: Project, d: Atlas): Customer {
  const { draft, rev, book, sources, grants } = project
  if (project.stage !== 'approved') throw Error('须先核准当前版本')
  const c = calculate(draft, book, d, sources, grants)
  if (c.unresolved || !c.counted) throw Error('有待询价项目或尚未选定的比选组')
  const items = draft.lines
    .filter((l) => c.byId[l.id].included)
    .map((l, i) => {
      const q = c.byId[l.id],
        s = originFor(l, sources)
      return {
        index: i + 1,
        service: publicText(
          (l.description || names[l.product]) +
            (l.kind === 'backup' && !/备份|备用|备线/.test(l.description) ? '（备线）' : ''),
        ),
        route: publicText(l.product === 'wan' || l.product === 'net' ? route(l, d) : ''),
        spec: publicText(l.speed ? bw(l.speed) : l.spec),
        tax: q.tax,
        qty: q.qty,
        unit: l.period === 'temp' ? Math.ceil(l.days) + ' 天' : q.unit,
        net: q.net!,
        gross: q.gross!,
        sum: q.sum!,
        untaxed: q.untaxed!,
        sourceRow: s?.tag === 'word' ? s.row : undefined,
      }
    })
  return {
    name: publicText(draft.name),
    revision: rev,
    date: new Date(project.approvedAt || project.updated).toLocaleDateString('sv-SE', {
      timeZone: 'Asia/Shanghai',
    }),
    demo: book.demo,
    months: draft.months,
    total: c.total,
    untaxed: c.net,
    items,
  }
}
export function customerPayload(c: Customer) {
  return { ...c, items: c.items.map(({ sourceRow, ...row }) => row) }
}
