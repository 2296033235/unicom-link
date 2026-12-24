import {
  areas,
  bw,
  price,
  type Line,
  type Atlas,
  type Book,
  type Grant,
  type Draft,
  type Source,
  type Grants,
  type Sources,
  originFor,
} from './schema'

export type Zone = keyof typeof areas
export type Approval = 'routine' | 'city' | 'province' | 'manual'
export const approvalName = {
  routine: '市公司基线内',
  city: '市分政企分管领导',
  province: '省公司审批',
  manual: '人工核价',
}
export interface Quote {
  id: string
  zone: Zone
  ref: string
  standard: number | null
  baseline: number | null
  minimum: number | null
  recommendation: number | null
  gross: number | null
  net: number | null
  sum: number | null
  untaxed: number | null
  annual: number | null
  monthly: number | null
  approval: Approval
  grant: Grant | null
  tax: number
  extra: number
  included: boolean
  free: string
  trace: string[]
  missing: string[]
  conflicts: string[]
  warnings: string[]
  qty: number
  unit: string
}
export const ratio = (n: number, num: number, den = 10000) => {
  if (![n, num, den].every(Number.isSafeInteger) || den <= 0 || n < 0 || num < 0)
    throw Error('金额超出支持范围')
  const v = Number((BigInt(n) * BigInt(num) + BigInt(Math.floor(den / 2))) / BigInt(den))
  if (!Number.isSafeInteger(v)) throw Error('金额超出支持范围')
  return v
}
export function totalOf(arr: (number | null)[]) {
  let r = 0
  for (const n of arr) {
    r += n ?? 0
    if (!Number.isSafeInteger(r)) throw Error('金额超出支持范围')
  }
  return r
}
export const withoutTax = (v: number, tax: number) => ratio(v, 10000, 10000 + tax)
export function locate(l: Line, atlas: Atlas): Zone {
  const a = atlas[l.a],
    b = atlas[l.b]
  if (l.product === 'net') {
    if (a?.city !== '410100') return 'auto'
    if (['urban', 'county', 'fusion'].includes(l.area)) return l.area
    if (a.level !== 3) return 'auto'
    return ['410102', '410103', '410104', '410105', '410106', '410108'].includes(a.id) ? 'urban' : 'county'
  }
  if (l.product !== 'wan' || !a || !b) return 'auto'
  if (['local', 'intra', 'inter'].includes(l.area)) return l.area
  return a.city === b.city ? 'local' : a.province === b.province ? 'intra' : 'inter'
}
// Grants cover one set of commercial terms. UI-only fields (order, labels for comparison) do not change price.
export function terms(l: Line, book: Book, months: number) {
  const { locked, minSpeed, group, include, note, ...conditions } = l
  return JSON.stringify([book.id, months, conditions])
}
export function quoteLine(
  l: Line,
  book: Book,
  d: Atlas,
  months: number,
  source?: Source,
  grant?: Grant,
): Quote {
  const p = book.policy,
    zone = locate(l, d),
    a = d[l.a],
    b = d[l.b],
    tax = l.tax ?? p.tax
  const missing: string[] = [],
    trace: string[] = [],
    conflicts: string[] = [],
    warnings: string[] = []
  let standard: number | null = null,
    base: number | null = null,
    minimum: number | null = null,
    recommendation: number | null = null
  let ref = '',
    extra = 0,
    free = '',
    approval: Approval = 'routine',
    qty = l.qty
  const monthly = l.period === 'month',
    temp = l.period === 'temp'
  const manual = l.period === 'item' || l.product === 'other' || l.product === 'vpn'
  const matched =
    grant && terms(l, book, months) === grant.fingerprint && grant.price === l.offer ? grant : null
  if (l.product === 'net' || l.product === 'wan') {
    if (!a) missing.push('确认接入地点')
    if (l.product === 'wan' && !b) missing.push('确认另一端地点')
    if (!l.speed) missing.push('确认接入带宽')
    if (
      [a, ...(l.product === 'wan' ? [b] : [])].some(
        (t) => t?.level === 1 && !['110000', '120000', '310000', '500000', '810000', '820000'].includes(t.id),
      )
    )
      missing.push('地点请细化到地市或区县')
  }
  if (l.product === 'net') {
    if (a && a.city !== '410100') missing.push('当前互联网费表仅适用郑州，其他地区待询价')
    else if (a && zone === 'auto') missing.push('请选择郑州市区或县区计价')
    const r = book.net.find((r) => r.speed === l.speed)
    if (!r) missing.push('互联网专线无 ' + bw(l.speed) + ' 精确档位')
    if (r) {
      ref = r.ref
      standard = r.standard
      base = zone === 'urban' ? r.urban : zone === 'county' ? r.county : zone === 'fusion' ? r.fusion : null
      if (base == null && zone !== 'auto') missing.push(areas[zone] + '缺销售基线')
      if (base != null) trace.push(`${areas[zone]}表列基线 ${price(base)}/月，标准 ${price(standard)}/月`)
      if (l.renewal) {
        if (l.previous == null) missing.push('续约请填写存量月租（不含超配）')
        else if (base != null) {
          base = Math.max(base, l.previous)
          trace.push('续约取存量与基线较高值 ' + price(base))
        }
      }
      free = `IPv4 × ${r.v4}，IPv6 ${r.v6} × 1`
      if (l.ipv4 > r.v4) {
        const assigned = 2 ** Math.ceil(Math.log2(Math.max(4, l.ipv4)))
        if (p.ip4 == null) missing.push('缺少 IPv4 超配单价')
        else {
          extra = (assigned - r.v4) * p.ip4
          trace.push(
            `IPv4 申请 ${l.ipv4} 个，按 ${assigned} 个分配，(${assigned} − ${r.v4}) × ${price(p.ip4)} = ${price(extra)}/月`,
          )
        }
        if (l.ipv4 !== assigned) warnings.push('IPv4 按整档分配，须确认实际分配数量')
      }
      if (l.ipv6) {
        const cost = p.ip6[l.ipv6]
        if (cost == null) missing.push('缺少 IPv6 ' + l.ipv6 + ' 超配单价')
        else {
          extra += cost
          trace.push('另加 IPv6 ' + l.ipv6 + ' 一段 ' + price(cost) + '/月')
        }
      }
      if (extra) warnings.push('申请说明中须写明超配 IP 数量和资费')
      if (zone === 'fusion') conflicts.push('融合拉动条件与最低价格适用性需复核')
      if (
        l.area !== 'auto' &&
        a?.level === 3 &&
        zone !== locate({ ...l, area: 'auto' }, d) &&
        zone !== 'fusion'
      )
        conflicts.push('手选计费区域与行政区推定不同')
    }
    if (temp) missing.push('互联网专线无临租规则')
    approval = l.speed >= 1000 ? 'province' : 'city'
  } else if (l.product === 'wan') {
    const r = book.wan.find((r) => r.speed === l.speed)
    if (!r) missing.push('精品网无 ' + bw(l.speed) + ' 精确档位')
    if (zone === 'inter') approval = 'province'
    if (l.area !== 'auto' && zone !== locate({ ...l, area: 'auto' }, d))
      conflicts.push('手选业务区域与行政区推定不同，核对两端归属')
    if (r && ['local', 'intra', 'inter'].includes(zone)) {
      ref = r.ref
      standard = zone === 'local' ? r.localStd : r.longStd
      base = zone === 'local' ? r.local : zone === 'intra' ? r.intra : r.inter
      if (base == null) missing.push(areas[zone] + '缺销售基线')
      const factor = zone === 'local' ? p.localFactor : zone === 'intra' ? p.intraFactor : p.interFactor
      const calc = ratio(standard, factor)
      if (zone !== 'local') {
        trace.push(
          `全电路 ${price(standard)} 已含两段接入，长途段反推 ${price(standard - 2 * r.localStd)}，不再叠加`,
        )
        if (p.access === 'ask' || standard < 2 * r.localStd) conflicts.push('全电路是否含两段接入需人工确认')
        if (l.extras > 0) conflicts.push(`已含两段接入，另列 ${l.extras} 段疑似重复计费，未重复加入小计`)
      }
      if (base != null) {
        trace.push(
          `${areas[zone]}表列 ${price(base)}，标准 ${price(standard)} × ${factor / 100}% = ${price(calc)}`,
        )
        if (calc !== base) {
          const msg = `折扣与表列不符，表列 ${price(base)}，计算 ${price(calc)}，月差 ${price(Math.abs(calc - base))}`
          if (zone === 'inter' && p.interConflict !== 'ask') {
            warnings.push(msg + '，按已配置口径取' + (p.interConflict === 'formula' ? '公式' : '表列'))
            if (p.interConflict === 'formula') base = calc
          } else conflicts.push(msg + '，暂按表列试算')
        }
      }
    }
    if (l.renewal) conflicts.push('精品网续约口径待核，未套用互联网续约规则')
    if (l.ipv4 || l.ipv6) conflicts.push('精品网 IP 需求须单独询价')
  }
  if (temp && l.days >= 30) missing.push('临租仅用于不满一个月，请核对起止日期')
  if (l.speed < l.minSpeed) conflicts.push('当前带宽低于最低服务要求')
  if (l.product === 'vpn') {
    if (l.qty > 33) missing.push('2027 年节点数量上限为 33，请核对')
    if (monthly) {
      qty = Math.max(10, l.qty)
      trace.push('每节点月租，最低 10 个节点，按 ' + qty + ' 个结算')
    } else if (source?.remark?.includes('节点')) missing.push('确认每节点月费及节点数量')
  }
  if (manual) {
    approval = 'manual'
    if (l.offer == null)
      missing.push(l.period === 'item' ? '原表按项，须确认周期与授权单价' : '无有效费表，待人工询价')
    else if (!matched) conflicts.push('人工单价须取得逐项核准')
    if (l.offer != null) trace.push('人工录入含税单价 ' + price(l.offer))
  }
  const scale = (v: number) =>
    temp ? ratio(v, Math.min(10000, p.dayFactor * Math.ceil(l.days))) : l.period === 'year' ? v * 12 : v
  if (base != null && !manual && !missing.some((v) => v.includes('超配单价') || v.includes('存量月租'))) {
    minimum = scale(base + extra)
    recommendation = scale(ratio(base, 10000 + p.markup) + extra)
    trace.push(`月租基线 ${price(base)} × (1 + ${p.markup / 100}%) + 资源 ${price(extra)}`)
    if (temp)
      trace.push(
        `临租 ${Math.ceil(l.days)} 天，按月租的 ${Math.min(10000, p.dayFactor * Math.ceil(l.days)) / 100}% 收取，月租封顶`,
      )
    if (l.period === 'year') trace.push('年租为月单价 × 12')
    if (l.offer != null && l.offer < minimum) {
      approval = 'province'
      if (!matched) conflicts.push('低于销售基线，缺少本次交易的特价核准')
    }
  }
  if (grant && !matched) warnings.push('关键条件已变，原特价授权不再适用')
  if (matched) trace.push('已核准特价 ' + price(matched.price) + '，依据 ' + matched.ref)
  if (!manual && minimum == null && !missing.length) missing.push('缺适用地区或价格档位')
  const gross = missing.length ? null : (l.offer ?? recommendation)
  const net = gross == null ? null : withoutTax(gross, tax)
  const cycles = monthly ? months : l.period === 'year' ? months / 12 : 1
  if (l.period === 'year' && months % 12 !== 0) conflicts.push('年付合同不足整年，须确认折算规则')
  const mult = (n: number) =>
    ratio(n, qty * (monthly ? months : l.period === 'year' ? months : 1), l.period === 'year' ? 12 : 1)
  const sum = gross == null ? null : mult(gross),
    untaxed = net == null ? null : mult(net)
  const annual =
    gross == null || temp || l.period === 'item' ? null : ratio(gross, qty * (monthly ? 12 : 1), 1)
  const unit =
    l.period === 'item'
      ? '项'
      : temp
        ? '次'
        : l.period === 'year'
          ? '年'
          : l.product === 'vpn'
            ? '节点/月'
            : '月'
  if (gross != null) {
    trace.push(`未税 ${price(gross, true)} ÷ (1 + ${tax / 100}%) = ${price(net, true)}，单价四舍五入到分`)
    trace.push(`含税 ${price(gross, true)} × ${qty} × ${+cycles.toFixed(4)} = ${price(sum, true)}`)
  }
  if (source?.gross != null) {
    trace.push(
      `原始参考 ${price(source.gross, true)}/${source.unit}，反算未税 ${price(withoutTax(source.gross, tax), true)}，不作授权价`,
    )
    if (source.net != null && source.net !== withoutTax(source.gross, tax))
      conflicts.push(
        `历史未税 ${price(source.net, true)}，按 ${tax / 100}% 反算 ${price(withoutTax(source.gross, tax), true)}，差 ${price(Math.abs(source.net - withoutTax(source.gross, tax)), true)}/${source.unit}`,
      )
  }
  return {
    id: l.id,
    zone,
    ref,
    standard,
    baseline: base,
    minimum,
    recommendation,
    gross,
    net,
    sum,
    untaxed,
    annual,
    monthly: annual != null ? ratio(annual, 1, 12) : null,
    approval,
    grant: matched,
    tax,
    extra,
    included: l.layer === 'plan' && l.include,
    free,
    trace,
    missing,
    conflicts,
    warnings,
    qty,
    unit,
  }
}
export function calculate(draft: Draft, book: Book, d: Atlas, sources: Sources = {}, grants: Grants = {}) {
  const all = draft.lines.map((l) => quoteLine(l, book, d, draft.months, originFor(l, sources), grants[l.id]))
  const counted = all.filter((q) => q.included),
    used = counted.filter((q) => q.sum != null)
  const choices = new Set(draft.lines.filter((l) => l.layer === 'plan' && l.group).map((l) => l.group))
  for (const l of draft.lines) if (l.include) choices.delete(l.group)
  const unresolved = counted.length - used.length + choices.size
  return {
    all,
    byId: Object.fromEntries(all.map((q) => [q.id, q])) as Record<string, Quote>,
    counted: counted.length,
    matched: used.length,
    choices: choices.size,
    unresolved,
    total: totalOf(used.map((q) => q.sum)),
    net: totalOf(used.map((q) => q.untaxed)),
    monthly: totalOf(used.map((q) => q.monthly)),
    annual: totalOf(used.map((q) => q.annual)),
    once: totalOf(used.filter((q) => q.annual == null).map((q) => q.sum)),
    approval: counted.filter((q) => q.approval !== 'routine').length,
  }
}
export type Calculation = ReturnType<typeof calculate>
