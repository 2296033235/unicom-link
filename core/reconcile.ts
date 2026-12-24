// Independent cross-check. Does not call the quotation engine, even for rounding.
import type { Atlas, Book, Draft, Line } from './schema'
import type { Calculation } from './pricing'
export type Mismatch = { line?: Line; message: string }
const round = (a: number, b: number, c: number) =>
  Number((BigInt(a) * BigInt(b) * 2n + BigInt(c)) / (2n * BigInt(c)))
function expectedBase(l: Line, b: Book, d: Atlas): [number | null, number] {
  const p = b.policy
  if (l.product === 'wan') {
    const row = b.wan.find((r) => r.speed === l.speed)
    const a = d[l.a],
      end = d[l.b]
    if (!row || !a || !end) return [null, 0]
    const group =
      l.area !== 'auto'
        ? l.area
        : a.province !== end.province
          ? 'inter'
          : a.city !== end.city
            ? 'intra'
            : 'local'
    const amount =
      group === 'local'
        ? row.local
        : group === 'intra'
          ? row.intra
          : group === 'inter'
            ? p.interConflict === 'formula' && row.inter !== null
              ? round(row.longStd, p.interFactor, 10000)
              : row.inter
            : null
    return [amount, 0]
  }
  if (l.product === 'net') {
    const r = b.net.find((v) => v.speed === l.speed)
    const a = d[l.a]
    if (!r || a?.city !== '410100') return [null, 0]
    const area =
      l.area !== 'auto'
        ? l.area
        : a.level === 3
          ? ['410102', '410103', '410104', '410105', '410106', '410108'].includes(l.a)
            ? 'urban'
            : 'county'
          : 'auto'
    const price =
      area === 'urban' ? r.urban : area === 'county' ? r.county : area === 'fusion' ? r.fusion : null
    let count = 4
    while (count < l.ipv4) count *= 2
    const v4 = l.ipv4 <= r.v4 ? 0 : Math.max(0, count - r.v4)
    if ((v4 && p.ip4 == null) || (l.ipv6 && p.ip6[l.ipv6] == null)) return [null, 0]
    const fees = v4 * (p.ip4 ?? 0) + (l.ipv6 ? p.ip6[l.ipv6]! : 0)
    return [l.renewal && price != null && l.previous != null ? Math.max(price, l.previous) : price, fees]
  }
  return [null, 0]
}
export function reconcile(plan: Draft, b: Book, d: Atlas, calc: Calculation) {
  const errors: Mismatch[] = []
  let total = 0n,
    net = 0n,
    count = 0
  for (const l of plan.lines) {
    const q = calc.byId[l.id]
    const fail = (message: string) => errors.push({ line: l, message })
    if (!q) {
      fail('最终报价缺少当前行')
      continue
    }
    const included = l.layer === 'plan' && l.include
    if (q.included !== included) fail('计入状态与采购范围不同')
    if (!included) continue
    if (q.gross == null) {
      if (q.net != null || q.sum != null || q.untaxed != null) fail('缺价行出现了金额')
      continue
    }
    count++
    const tax = l.tax ?? b.policy.tax,
      unitNet = round(q.gross, 10000, 10000 + tax)
    if (q.tax !== tax || q.net !== unitNet) fail('未税金额无法按本行税率复算')
    const countable = l.product === 'vpn' && l.period === 'month' ? Math.max(10, l.qty) : l.qty
    const cycles = l.period === 'month' || l.period === 'year' ? plan.months : 1
    const divisor = l.period === 'year' ? 12 : 1
    const sum = round(q.gross, cycles * countable, divisor),
      ns = round(unitNet, cycles * countable, divisor)
    if (q.sum !== sum || q.untaxed !== ns || q.qty !== countable) fail('计费数量或合同周期与明细不符')
    total += BigInt(sum)
    net += BigInt(ns)
    if (l.offer != null && l.offer !== q.gross) fail('单价与人工拟成交价不同')
    if (l.period === 'item' || l.product === 'vpn' || l.product === 'other') {
      if (!l.offer) fail('人工计价项缺少来源单价')
      continue
    }
    const [base, extra] = expectedBase(l, b, d)
    if (base == null) {
      fail('有效费表中没有对应档位或计价区域')
      continue
    }
    const due = (n: number) =>
      l.period === 'temp'
        ? round(n, Math.min(10000, Math.ceil(l.days) * b.policy.dayFactor), 10000)
        : l.period === 'year'
          ? 12 * n
          : n
    const min = due(base + extra),
      ask = due(round(base, b.policy.markup, 10000) + base + extra)
    if (q.extra !== extra || q.baseline !== base || q.minimum !== min || q.recommendation !== ask)
      fail('基线、接入段或资源费与费表复算不一致')
    if (q.gross !== (l.offer ?? ask)) fail('最终含税单价与复算结果不一致')
    const needsProvince =
      q.gross < min ||
      (l.product === 'net' && l.speed >= 1000) ||
      (l.product === 'wan' && d[l.a]?.province !== d[l.b]?.province)
    if (needsProvince && q.approval !== 'province') fail('省际、千兆或低于基线的审批级别不足')
  }
  if (count !== calc.matched || total !== BigInt(calc.total) || net !== BigInt(calc.net))
    errors.push({ message: '总计与独立逐项加总结果不同' })
  return errors
}
