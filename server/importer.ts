import { openPackage, readTable, readWorkbook, asNum, cents, speedValue, type Sheet } from './ooxml'
import {
  id,
  makeLine,
  policy,
  bookSchema,
  bw,
  type Book,
  type Line,
  type Sources,
  type Source,
  type Atlas,
} from '../core/schema'
import { resolveLocation } from '../core/interpret'

export interface Imported {
  lines: Line[]
  sources: Sources
  book?: Book
  warnings: string[]
  title: string
  kind: 'xlsx' | 'docx'
}
const clean = (s: string) => s?.replace(/\s|（|）|\(|\)/g, '') || ''
const rate = (s: string) => {
  const n = asNum(s)
  return n == null ? null : Math.round(n <= 1 && !s.includes('%') ? n * 10000 : n * 100)
}
function tariff(sheets: Sheet[]): Book | undefined {
  const n = sheets.find((s) => s.name.includes('互联网专线资费')),
    w = sheets.find((s) => s.name.includes('精品网资费'))
  if (!n && !w) return
  const p: Book['policy'] = {
      ...structuredClone(policy),
      ip4: null,
      ip6: { '/64': null, '/60': null, '/56': null, '/52': null, '/58': null },
    },
    notes: string[] = []
  const result: Book = {
    id: id(),
    name: '导入资费 · 待签认',
    created: new Date().toISOString(),
    status: 'draft',
    demo: false,
    net: [],
    wan: [],
    policy: p,
    notes,
  }
  if (n) {
    if (!n.data('C2').includes('标准') || !n.data('F4').includes('市区') || !n.data('G4').includes('县区'))
      throw Error('互联网费表表头变化，未导入，请核对标准资费与销售基线列')
    for (const [r, c] of n.rows) {
      if (r >= 22 && c.A) notes.push(c.A)
      if (!speedValue(c.B || '') || !cents(c.C)) continue
      if (asNum(c.D) == null || !c.E) throw Error('请确认资费表第 ' + r + ' 行赠送资源，不能将空格按零处理')
      result.net.push({
        speed: speedValue(c.B),
        standard: cents(c.C)!,
        urban: cents(c.F),
        county: cents(c.G),
        fusion: cents(c.H),
        v4: asNum(c.D) ?? 0,
        v6: c.E || '',
        ref: n.name + '!B' + r + ':H' + r,
      })
    }
    const v4 = notes.find((x) => /IPV4/i.test(x) && x.includes('付费'))?.match(/付费\s*(\d+)/)
    if (v4) p.ip4 = +v4[1] * 100
    const v6 = notes.find((x) => /IPV6/i.test(x) && x.includes('付费')) || ''
    for (const k of Object.keys(p.ip6) as (keyof typeof p.ip6)[]) {
      const m = v6.match(new RegExp(k + '\\s*[=＝]\\s*(\\d+)'))
      if (m) p.ip6[k] = Number(m[1]) * 100
    }
    if (!v4 || Object.values(p.ip6).some((x) => x === null))
      notes.push('未完整识别超配资源，请核实全部 IP 单价')
  }
  if (w) {
    if (!w.data('D3').includes('长途') || !w.data('F3').includes('跨域') || !w.data('G3').includes('省际'))
      throw Error('精品网费表列发生变化，请核对 B 到 G 列')
    function factor(addr: string) {
      const m = w!.data(addr).match(/([\d.]+)\s*折/)
      if (!m) throw Error('折扣表头缺失 ' + addr)
      return Math.round(+m[1] * 1000)
    }
    p.localFactor = factor('E3')
    p.intraFactor = factor('F3')
    p.interFactor = factor('G3')
    p.access = /两个本地接入段/.test(w.data('D3')) ? 'inclusive' : 'ask'
    notes.push(w.data('D3'))
    for (const [r, c] of w.rows) {
      if (r >= 19 && c.A) notes.push(c.A)
      if (!speedValue(c.B || '') || !cents(c.C) || !cents(c.D)) continue
      result.wan.push({
        speed: speedValue(c.B),
        localStd: cents(c.C)!,
        longStd: cents(c.D)!,
        local: cents(c.E),
        intra: cents(c.F),
        inter: cents(c.G),
        ref: w.name + '!B' + r + ':G' + r,
      })
    }
    const temp = notes.find((x) => x.includes('临时'))?.match(/([\d.]+)%/)
    if (temp) p.dayFactor = Math.round(+temp[1] * 100)
  }
  if ((n && !result.net.length) || (w && !result.wan.length)) throw Error('有效费表档位为空')
  return bookSchema.parse(result)
}
function alternatives(imp: Imported) {
  const groups = new Map<string, Line[]>()
  for (const l of imp.lines) {
    const s = imp.sources[l.origin!]
    if (!['wan', 'net', 'vpn'].includes(l.product) || !l.speed || l.note.includes('同时采购')) continue
    const group = [l.product, l.a, l.b, l.kind, s.service || '', l.aLabel, l.bLabel].join(',')
    groups.set(group, [...(groups.get(group) || []), l])
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const distinct = new Set(group.map((l) => l.speed))
    if (distinct.size === 1) {
      if (group.every((l) => imp.sources[l.origin!].tag === 'case'))
        for (const l of group) imp.sources[l.origin!].duplicateOK = true
      continue
    }
    const g = id()
    for (const l of group) {
      l.group = g
      l.include = false
      imp.sources[l.origin!].line = { ...l }
    }
    imp.warnings.push(group.length + ' 个规格请选定一档或切换为同时采购')
  }
}
function readXlsx(files: Record<string, string>, atlas: Atlas, docId: string): Imported {
  const sheets = readWorkbook(files),
    book = tariff(sheets)
  const imp: Imported = { lines: [], sources: {}, warnings: [], book, title: 'Excel 导入方案', kind: 'xlsx' }
  for (const s of sheets) {
    if (/资费/.test(s.name)) continue
    const header = Array.from(s.rows.entries()).find(
      ([, r]) =>
        Object.values(r).some((t) => /带宽|速率|规格/.test(t)) &&
        Object.values(r).some((t) => /开通地点|起点|A端|出发地|接入地|总部|起始地/.test(t)),
    )
    if (!header) continue
    const [start, h] = header,
      key = (re: RegExp) => Object.keys(h).find((k) => re.test(clean(h[k]))) || '_'
    const aa = key(/开通地点|起点|A端|出发地|接入地|总部|起始地/),
      bb = key(/连接地点|终点|Z端|B端|对端|分支|目的地/),
      ss = key(/带宽|速率|规格/),
      pm = key(/产品|类型|业务/),
      note = key(/备注|说明/)
    const special = s.name === '案例' && h[aa] === '开通地点'
    for (const [r, c] of s.rows) {
      if (r <= start) continue
      if (/^报价/.test(c.A || '')) break
      if (!c[aa] && !c[ss]) continue
      const origin = id(),
        va = c[aa] || '',
        vb = c[bb] || '',
        desc = [c[pm], c[key(/主备|用途/)], c[note]].filter(Boolean).join(' ')
      const kindText = c[pm] || ''
      const product: Line['product'] = /虚拟专网|VPN/i.test(kindText)
        ? 'vpn'
        : /互联网|公网|出口/.test(kindText) ||
            (!kindText && (/互联网|公网|出口/.test(desc) || /^[\/—-]$/.test(vb)))
          ? 'net'
          : !kindText || /精品|同城|异地|跨域|省内|省际|长途|组网|主干|链路|专线/.test(kindText)
            ? 'wan'
            : 'other'
      const net = product === 'net'
      const speed = speedValue(c[ss] || '') || asNum(c[ss]) || 0
      const kind = /备份|备线|备用|^备$/.test(desc) ? 'backup' : 'main'
      const period = c[key(/周期|计费单位/)] || ''
      if (/临租|按日|天/.test(period) && !asNum(c[key(/天数/)]) && !asNum(period))
        throw Error('临租天数未确认，请核对 ' + s.name + ' 第 ' + r + ' 行')
      const area = net
        ? /县区/.test(desc)
          ? 'county'
          : /市区/.test(desc)
            ? 'urban'
            : 'auto'
        : /同城/.test(desc)
          ? 'local'
          : /省内跨域/.test(desc)
            ? 'intra'
            : /省际/.test(desc)
              ? 'inter'
              : 'auto'
      const amountCell = c[key(/数量|条数/)]
      const qty = amountCell ? asNum(amountCell) : 1
      if (!qty || qty < 1 || !Number.isInteger(qty))
        throw Error('数量无效，请检查 ' + s.name + ' 第 ' + r + ' 行')
      const line = makeLine({
        a: resolveLocation(va, atlas),
        b: net ? '' : resolveLocation(vb, atlas),
        origin,
        aLabel: va.slice(0, 90),
        bLabel: net ? '' : vb.slice(0, 90),
        product,
        kind,
        area,
        speed: product === 'other' ? 0 : speed,
        description: product === 'other' || product === 'vpn' ? kindText.slice(0, 150) : '',
        spec: product === 'other' ? (c[ss] || '').slice(0, 90) : '',
        note: (c[note] || '').slice(0, 500),
        qty,
        tax: rate(c[key(/税率/)]),
        period: period.includes('年')
          ? 'year'
          : period.includes('项')
            ? 'item'
            : /临租|按日|天/.test(period)
              ? 'temp'
              : (period && !period.includes('月')) || (!period && ['other', 'vpn'].includes(product))
                ? 'item'
                : 'month',
        days: asNum(c[key(/天数/)]) || (/临租|按日|天/.test(period) ? asNum(period) : 0) || 1,
        renewal: desc.includes('续约'),
        previous: cents(c[key(/原月租|存量价/)]),
        layer: desc.includes('已有') ? 'existing' : 'plan',
        circuit: c[key(/电路号/)] || '',
      })
      const history = special
        ? Array.from(s.rows.entries()).find(
            ([i, x]) =>
              i > r && x.B === (net ? '互联网专线' : line.area === 'local' ? '同城' : '异地') + bw(speed),
          )
        : null
      const src: Source = {
        id: origin,
        line: { ...line },
        where: s.name + '!' + aa + r + ':' + ss + r,
        tag: special ? 'case' : 'sheet',
        doc: docId,
        raw: Object.values(c).join(' · ').slice(0, 650),
        row: r,
      }
      if (history) {
        const [i, m] = history
        src.gross = cents(m.C) ?? undefined
        src.net = cents(m.D) ?? undefined
        src.unit = '条/年'
        src.where += '，历史 C' + i + ':D' + i
      }
      imp.sources[origin] = src
      imp.lines.push(line)
    }
    imp.title = s.name + ' · 组网询价'
    if (s.merged.length) imp.warnings.push('已展开合并单元格 ' + s.merged.slice(0, 6).join('、'))
  }
  if (!imp.lines.length && !book) throw Error('未识别表头，请提供开通地点、连接地点、带宽和类型列')
  if (book) imp.warnings.push('费表已独立留版，签认前仅可试算')
  alternatives(imp)
  return imp
}
export function columns(h: string[]) {
  const col = (re: RegExp) => h.findIndex((v) => re.test(clean(v)))
  return {
    service: col(/技术服务名称|服务名称|项目内容|产品名称/),
    spec: col(/规格|带宽/),
    tax: col(/税率/),
    net: col(/不含税|未税/),
    gross: h.findIndex((v) => /含税/.test(v) && !/不含税/.test(v)),
    market: col(/市场价/),
    remark: col(/备注/),
    unit: col(/^(计价)?单位/),
  }
}
function readDocx(files: Record<string, string>, atlas: Atlas, docId: string) {
  const { rows } = readTable(files),
    h = rows[0].data,
    c = columns(h)
  if (c.service < 0 || c.spec < 0) throw Error('请使用带有服务名称和规格列的询价表')
  const imp: Imported = {
    lines: [],
    sources: {},
    title: rows[1]?.data[0]?.slice(0, 65) || 'Word 询价',
    warnings: [],
    kind: 'docx',
  }
  for (let i = 1; i < rows.length; i++) {
    const vals = rows[i].data,
      service = vals[c.service] || '',
      spec = vals[c.spec] || ''
    if (!service || /^合计|^小计/.test(service)) continue
    const origin = id(),
      remark = vals[c.remark] || '',
      unit = vals[c.unit] || h[c.gross]?.match(/单位[：:]\s*([^，；]+)/)?.[1] || '元/项'
    const product = /虚拟专网|VPN/i.test(service)
      ? 'vpn'
      : /物联|其他/.test(service)
        ? 'other'
        : /互联网|公网/.test(service)
          ? 'net'
          : /专线|链路|主干|组网|精品网/.test(service)
            ? 'wan'
            : 'other'
    const kind = /备份|备用|备线/.test(service) && !/主干/.test(service) ? 'backup' : 'main'
    const parts = service.split(/[至到→]/),
      a = resolveLocation(parts[0], atlas),
      b = resolveLocation(parts[1] || '', atlas)
    const speed = product === 'other' ? 0 : speedValue(spec)
    const line = makeLine({
      origin,
      product,
      speed,
      kind,
      a,
      b,
      description: service.slice(0, 150),
      spec: spec.slice(0, 90),
      aLabel: !a && product === 'wan' ? parts[0].replace(/专线.*|主干.*|链路.*/, '').slice(0, 90) : '',
      tax: rate(vals[c.tax]),
      period: unit.includes('月') ? 'month' : unit.includes('年') ? 'year' : 'item',
    })
    const gross = cents(vals[c.gross]) ?? undefined,
      hints: string[] = []
    const vpnPrice = remark.match(/每节点\s*(\d+(?:\.\d+)?)/)
    if (vpnPrice && gross !== undefined && gross !== Math.round(+vpnPrice[1] * 100))
      hints.push('表列单价和合并备注中的节点月租不一致')
    if (remark.includes('据实结算')) hints.push('需确认实际工作量与计量区间')
    if (service.includes('主备线路切换')) hints.push('主干服务含主备切换，确认是否另购备线')
    imp.sources[origin] = {
      id: origin,
      doc: docId,
      where: '询价表 · 第 ' + (i + 1) + ' 行',
      raw: vals.slice(1).join(' | ').slice(0, 800),
      tag: 'word',
      row: i + 1,
      service,
      line: { ...line },
      gross,
      net: cents(vals[c.net]) ?? undefined,
      market: cents(vals[c.market]) ?? undefined,
      unit,
      remark,
      hints,
    }
    imp.lines.push(line)
  }
  if (!imp.lines.length) throw Error('询价表没有可识别的服务明细')
  alternatives(imp)
  return imp
}
export function parseFile(name: string, data: Buffer, atlas: Atlas, docId: string) {
  const files = openPackage(data)
  const imported = /\.xlsx$/i.test(name)
    ? readXlsx(files, atlas, docId)
    : /\.docx$/i.test(name)
      ? readDocx(files, atlas, docId)
      : null
  if (!imported) throw Error('仅支持 .xlsx 和 .docx')
  if (imported.lines.length > 500) throw Error('请分批导入，每个项目最多 500 项')
  return imported
}
