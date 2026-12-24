import { quoteLine, calculate, type Quote, approvalName, totalOf } from './pricing'
import { type Line, type Atlas, type Project, bw, price, originFor } from './schema'
export type Adjustment = {
  id: string
  before: number
  after: number
  from: number
  to: number
  approval: string
  reason: string
}
export type Scenario = { name: string; lines: Line[]; total: number; changes: Adjustment[] }
export type Result = {
  budget: number
  total: number
  minimum: number
  shortfall: number
  possible: boolean
  count: number
  examined: number
  locked: number
  reason: string
  plans: Scenario[]
}
type Option = { line: Line; q: Quote; cost: number; penalty: number }
export function solve(
  p: Project,
  atlas: Atlas,
  budget: number,
  preserveBackups = true,
  allowBase = true,
): Result {
  const { book, draft, sources, grants } = p,
    calc = calculate(draft, book, atlas, sources, grants)
  const originals = draft.lines.filter((l) => calc.byId[l.id].included)
  const r: Result = {
    budget,
    total: calc.total,
    minimum: calc.total,
    shortfall: 0,
    possible: false,
    count: originals.length,
    examined: 0,
    locked: 0,
    reason: '',
    plans: [],
  }
  if (!Number.isSafeInteger(budget) || budget <= 0) {
    r.reason = '请填写大于零的合同预算'
    return r
  }
  if (!originals.length || calc.unresolved) {
    r.reason = '请先定档并补齐待询价项，不能把缺价当作节省'
    return r
  }
  if (
    calc.all.some(
      (q) => q.included && q.conflicts.some((m) => /缺少本次|须取得|低于最低|疑似重复|不足整年/.test(m)),
    )
  ) {
    r.reason = '原方案含未授权价格、低于最低服务或重复计费项，请先审单'
    return r
  }
  const options = originals.map((l) => {
    const old = calc.byId[l.id],
      base: Option = { line: l, q: old, cost: old.sum!, penalty: 0 },
      arr = [base]
    if (
      l.locked ||
      (l.kind === 'backup' && preserveBackups) ||
      !['wan', 'net'].includes(l.product) ||
      l.period === 'item'
    ) {
      r.locked++
      return arr
    }
    const rates = l.product === 'net' ? book.net : book.wan
    const add = (line: Line, q: Quote) => {
      r.examined++
      if (
        q.sum == null ||
        q.sum >= base.cost ||
        q.conflicts.some((x) => !x.startsWith('历史')) ||
        q.minimum == null ||
        q.gross! < q.minimum
      )
        return
      const drop = (l.speed - line.speed) / l.speed
      const penalty =
        drop * (l.kind === 'backup' ? 1.8 : l.product === 'net' ? 2 : 1) +
        0.015 +
        (line.offer != null ? 0.003 : 0)
      if (!arr.some((o) => o.line.speed === line.speed && o.cost === q.sum))
        arr.push({ line, q, cost: q.sum, penalty })
    }
    for (const { speed } of rates) {
      if (speed > l.speed || speed < l.minSpeed) continue
      const line = { ...l, speed, offer: null, spec: speed === l.speed ? l.spec : '' }
      const quote = (v: Line) => quoteLine(v, book, atlas, draft.months, originFor(l, sources), grants[l.id])
      const q = quote(line)
      add(line, q)
      if (allowBase && q.minimum != null) {
        const min = { ...line, offer: q.minimum }
        add(min, quote(min))
      }
    }
    return arr.sort((a, b) => b.cost - a.cost)
  })
  // With independent per-line bounds the sum of minima is an exact feasibility bound.
  r.minimum = totalOf(options.map((set) => set.at(-1)!.cost))
  r.shortfall = Math.max(0, r.minimum - budget)
  if (r.shortfall > 0) {
    r.reason =
      '在合同期、主备与最低带宽限制下无解。最低可达 ' +
      price(r.minimum) +
      '，仍差 ' +
      price(r.shortfall) +
      '。可协商预算、解锁非关键线路或调整最低带宽。'
    return r
  }
  r.possible = true
  if (calc.total <= budget) {
    r.reason = '原方案已满足预算，无需牺牲服务。'
    return r
  }
  // Explore three deterministic strategies. The final bound is exact; the ranking is heuristic.
  for (const strategy of ['优先保带宽', '尽量少改线', '优先保留报价空间', '最低可达']) {
    const picks = options.map((a) => a[0])
    let total = calc.total
    const candidates = options.flatMap((set, i) =>
      set.slice(1).map((o) => ({ i, o, savings: set[0].cost - o.cost })),
    )
    const score = (u: (typeof candidates)[number]) =>
      strategy === '尽量少改线'
        ? u.savings
        : strategy === '优先保留报价空间'
          ? u.savings / (u.o.penalty + (u.o.line.offer != null ? 2 : 0))
          : u.savings / u.o.penalty ** 1.3
    candidates.sort((a, b) => score(b) - score(a))
    for (const { i, o } of candidates) {
      if (strategy !== '最低可达' && total <= budget) break
      const diff = picks[i].cost - o.cost
      if (diff > 0) {
        total -= diff
        picks[i] = o
      }
    }
    if (strategy !== '最低可达') {
      // Return surplus to service where possible without violating the ceiling.
      for (const i of picks.map((_, i) => i).sort((a, b) => picks[b].penalty - picks[a].penalty)) {
        const prev = picks[i]
        const better = options[i]
          .filter(
            (o) => o.cost >= prev.cost && o.cost - prev.cost <= budget - total && o.penalty < prev.penalty,
          )
          .sort((a, b) => a.penalty - b.penalty || a.cost - b.cost)[0]
        if (better) {
          total += better.cost - prev.cost
          picks[i] = better
        }
      }
    }
    if (total > budget) continue
    const changes: Adjustment[] = []
    const map = new Map<string, Line>()
    for (const [i, opt] of picks.entries()) {
      const old = options[i][0]
      if (old === opt) continue
      map.set(opt.line.id, opt.line)
      changes.push({
        id: opt.line.id,
        before: old.cost,
        after: opt.cost,
        from: old.line.speed,
        to: opt.line.speed,
        approval: approvalName[opt.q.approval],
        reason:
          (old.line.speed === opt.line.speed
            ? '维持带宽'
            : bw(old.line.speed) + ' 降至 ' + bw(opt.line.speed) + '，峰值能力降低') +
          (opt.line.offer != null ? '，让至销售基线，减少报价空间' : '，使用该档推荐价'),
      })
    }
    if (!r.plans.some((x) => JSON.stringify(x.changes) === JSON.stringify(changes)))
      r.plans.push({ name: strategy, total, changes, lines: draft.lines.map((l) => map.get(l.id) || l) })
  }
  r.reason =
    '限定原产品、原合同期与精确带宽档位。按单线独立约束核对可行性，按不同偏好排列组合，未假定新增特批。'
  return r
}
