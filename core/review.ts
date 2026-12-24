import {
  type Atlas,
  type Draft,
  type Sources,
  type Book,
  type Grants,
  type Decisions,
  type Line,
  route,
  periods,
  bw,
  price,
  originFor,
} from './schema'
import { reconcile } from './reconcile'
import { calculate, withoutTax, terms, approvalName } from './pricing'

export type Finding = {
  id: string
  key: string
  lineId: string
  sourceId?: string
  type: string
  evidence: string
  impact: string
  hard: boolean
  resolved: boolean
  comment?: string
}
export function audit(
  plan: Draft,
  book: Book,
  d: Atlas,
  sources: Sources,
  grants: Grants,
  decisions: Decisions,
): Finding[] {
  const rows = plan.lines.filter((l) => l.layer === 'plan'),
    actual = rows.filter((l) => l.include)
  const calc = calculate(plan, book, d, sources, grants)
  const out: Finding[] = []
  function add(
    l: Line | undefined,
    code: string,
    type: string,
    evidence: string,
    impact: string,
    hard = false,
    sourceId?: string,
  ) {
    const id = code + '_' + (l?.id || sourceId || 'plan')
    const key = JSON.stringify([book.id, plan.months, l ? terms(l, book, plan.months) : '', evidence, impact])
    const dec = decisions[id],
      resolved = !hard && !!dec && dec.key === key
    out.push({
      id,
      key,
      lineId: l?.id || '',
      sourceId,
      type,
      evidence,
      impact,
      hard,
      resolved,
      comment: resolved ? dec.reason : undefined,
    })
  }
  for (const [i, f] of reconcile(plan, book, d, calc).entries())
    add(f.line, 'independent' + i, '独立复算不符', f.message, '停止交付，请核查费表、主数据与计价过程', true)
  if (!rows.length) add(undefined, 'empty', '方案为空', '没有拟建线路', '请添加至少一条可计价服务', true)
  if (book.status === 'draft')
    add(
      undefined,
      'book',
      '费表未发布',
      book.name + ' 处于待确认状态',
      '由资费管理员核对并发布，再切换新版本',
      true,
    )
  if (!book.demo && book.policy.assumptions)
    add(
      undefined,
      'terms',
      '计价口径未签认',
      '税率、加价率、计费周期与长途段口径为试算设置',
      '需确认并在费表维护中发布签认版本',
      true,
    )
  const groups = new Map<string, Line[]>(),
    seen = new Map<string, Line>()
  const assigned = new Map<string, Line[]>()
  for (const l of rows) {
    for (const key of new Set([l.origin, ...l.links]))
      if (key) assigned.set(key, [...(assigned.get(key) || []), l])
    if (l.group) groups.set(l.group, [...(groups.get(l.group) || []), l])
  }
  for (const g of groups.values()) {
    if (!g.some((l) => l.include))
      add(
        g[0],
        'choice',
        '比选尚未定档',
        g.map((l) => l.spec || bw(l.speed)).join(' / '),
        '整组未计入合同金额，请选一档或改为同时采购',
        true,
      )
    if (new Set(g.map((l) => [l.product, l.a, l.b, l.kind].join('/'))).size > 1)
      add(g[0], 'mixed', '比选范围跨路线', '同一组包含不同端点、产品或主备', '可能排除了独立线路', true)
  }
  for (const s of Object.values(sources)) {
    const old = s.line
    if (old.layer !== 'plan') continue
    const linked = assigned.get(s.id) || []
    if (!linked.length) {
      add(
        undefined,
        'omit',
        old.kind === 'backup' ? '遗漏备线' : '原始需求漏项',
        s.where + ' · ' + s.raw,
        '该项未计入，恢复原始明细或记录客户取消依据',
        false,
        s.id,
      )
      continue
    }
    if (old.kind === 'main' && !linked.some((l) => l.kind === 'main'))
      add(linked[0], 'main' + s.id, '主备遗漏', s.where + ' 要求主线', '未保留主用通道，请核对承载安排')
    if (old.kind === 'backup' && !linked.some((l) => l.kind === 'backup'))
      add(linked[0], 'backup' + s.id, '主备遗漏', s.where + ' 要求备线', '未保留备用通道，请核对容灾安排')
    const total = linked.reduce((n, l) => n + l.qty, 0)
    if (total !== old.qty && !linked.every((l) => l.group))
      add(
        linked[0],
        'qty' + s.id,
        '数量变化',
        s.where + ' 原数量 ' + old.qty + '，当前 ' + total,
        '确认拆分、合并和实际结算数量',
      )
    for (const l of linked) {
      if (!l.include) continue
      if (l.period !== old.period)
        add(
          l,
          'period' + s.id,
          '计费周期变化',
          s.where + ' · ' + periods[old.period] + ' → ' + periods[l.period],
          '月费和年费混用会造成金额偏差，请还原或记录变更依据',
        )
      if ((l.tax ?? book.policy.tax) !== (old.tax ?? book.policy.tax))
        add(
          l,
          'tax' + s.id,
          '税率不符',
          s.where +
            ' · ' +
            (old.tax ?? book.policy.tax) / 100 +
            '% → ' +
            (l.tax ?? book.policy.tax) / 100 +
            '%',
          '未税收入与原始口径不一致',
        )
      if (
        (old.speed && old.speed !== l.speed) ||
        old.product !== l.product ||
        (old.a && old.a !== l.a) ||
        (old.b && old.b !== l.b)
      )
        add(
          l,
          'changed' + s.id,
          '原需求已调整',
          s.where + ' · ' + route(old, d) + ' ' + bw(old.speed) + ' → ' + route(l, d) + ' ' + bw(l.speed),
          '需要保留客户确认的变更理由',
        )
    }
  }
  for (const l of actual) {
    const q = calc.byId[l.id],
      s = originFor(l, sources)
    const label = route(l, d) + ' ' + (l.spec || bw(l.speed))
    if (q.missing.length)
      add(l, 'missing', '待询价', label + ' · ' + q.missing.join('，'), '未计入已匹配小计', true)
    for (const [i, c] of q.conflicts.entries()) {
      const hard = /缺少本次|人工单价须|疑似重复计费|低于最低服务|不足整年/.test(c)
      const type = /重复/.test(c)
        ? '重复接入费'
        : /核准/.test(c)
          ? '未经核准的价格'
          : /历史未税/.test(c)
            ? '历史税额冲突'
            : /折扣/.test(c)
              ? '表列价与折扣不符'
              : '计价条件待判定'
      add(
        l,
        'conflict' + i,
        type,
        (c.startsWith('历史') && s ? s.where : q.ref || label) + ' · ' + c,
        hard ? '须修正或取得匹配的授权后才能核准' : '保留原始值与试算结果，需人工裁决',
        hard,
      )
    }
    if (l.tax != null && l.tax !== book.policy.tax && s?.line.tax == null)
      add(l, 'nonstandard', '非默认税率', label + ' · ' + l.tax / 100 + '%', '核实合同税类及未税口径')
    if (s?.remark?.includes('重新审批'))
      add(l, 'again', '原表要求重审', s.where + ' · 重新审批', '须核对新批复编号和适用条件')
    if (s?.hints?.length)
      add(l, 'hints', '原表备注待核', s.where + ' · ' + s.hints.join('，'), '原表条件影响结算，请确认')
    if (q.gross != null && q.net !== withoutTax(q.gross, q.tax))
      add(l, 'net', '含税与未税不一致', label, '重新核算税额', true)
    if (q.minimum != null && q.gross != null && q.gross < q.minimum && !q.grant && q.approval !== 'province')
      add(l, 'low', '授权等级错误', label + ' · ' + approvalName[q.approval], '低于基线须提级', true)
    if (l.product === 'wan' && l.extras > 0 && !q.conflicts.some((c) => c.includes('重复')))
      add(l, 'access', '额外接入段', label, '需清除手工叠加的接入费用', true)
    const finger = [
      l.product,
      ...[l.a, l.b].sort(),
      l.speed,
      l.kind,
      l.circuit,
      l.product === 'other' ? l.spec : '',
    ].join(':')
    const prev = seen.get(finger)
    if (prev) {
      const original = originFor(prev, sources)
      const justified = original && s && original.id !== s.id && s.duplicateOK && original.duplicateOK
      if (!justified)
        add(
          l,
          'duplicate',
          '疑似重复收费',
          label + ' 与 ' + (original?.where || prev.id.slice(0, 8)) + ' 端点、带宽、主备和电路标识相同',
          '可能多计 ' + price(q.sum) + '，独立线路请填写不同电路编号',
        )
    }
    seen.set(finger, l)
  }
  if (new Set(actual.map((l) => l.period)).size > 1)
    add(
      undefined,
      'mixedPeriod',
      '多种计费周期',
      Array.from(new Set(actual.map((l) => periods[l.period]))).join('、'),
      '一次性项目未年化，核对合同合计是否符合实际',
    )
  return out.sort((a, b) => Number(a.resolved) - Number(b.resolved) || Number(b.hard) - Number(a.hard))
}
