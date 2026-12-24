import { makeLine, type Line, type Atlas, type Place, cityName, type Sources, id } from './schema'
const lookup = new WeakMap<Atlas, Map<string, Place[]>>()
function gazetteer(a: Atlas) {
  let ref = lookup.get(a)
  if (!ref) {
    ref = new Map()
    for (const p of Object.values(a)) {
      for (const n of new Set([p.name, cityName(p.name), p.alias || ''])) {
        if (n.length < 2) continue
        if (!ref.has(n)) ref.set(n, [])
        ref.get(n)!.push(p)
      }
    }
    lookup.set(a, ref)
  }
  return ref
}
export type Hit = { at: number; end: number; name: string; options: Place[] }
export function matches(text: string, a: Atlas): Hit[] {
  const dict = gazetteer(a),
    res: Hit[] = []
  for (let i = 0; i < text.length; i++) {
    for (let n = Math.min(18, text.length - i); n > 1; n--) {
      const name = text.slice(i, i + n),
        v = dict.get(name)
      if (v) {
        let options = v
        const prev = res.at(-1)
        if (prev && prev.end === i && prev.options.length === 1) {
          const parent = prev.options[0]
          const scoped = v.filter((q) => q.city === parent.id || q.province === parent.id)
          if (scoped.length) {
            options = scoped
            res.pop()
          }
        }
        res.push({ at: i, end: i + n, name, options })
        i += n - 1
        break
      }
    }
  }
  return res
}
export function resolveLocation(text: string, a: Atlas) {
  const hits = matches(text, a)
  const last = hits.sort((u, v) => (v.options[0]?.level || 0) - (u.options[0]?.level || 0))[0]
  return last?.options.length === 1 ? last.options[0].id : ''
}
export function speedsIn(text: string) {
  const v = text.replace(/(\d+)(?=[、/，,和及]\s*\d+(?:[、/，,和及]\s*\d+)*\s*M)/gi, '$1M')
  return Array.from(v.matchAll(/(\d+(?:\.\d+)?)\s*([MG])(?:bps|B)?/gi)).map((m) => ({
    value: +m[1] * (m[2].toUpperCase() === 'G' ? 1000 : 1),
    at: m.index!,
    raw: m[0],
  }))
}
export function wantLines(text: string, atlas: Atlas) {
  const sources: Sources = {},
    lines: Line[] = [],
    warnings: string[] = []
  let start = '',
    seq = 0
  const normalized = text.replace(/[，,](?=\s*(?:主(?:干|线)|备(?:用|线|份))[^，,。；;]*\d+\s*[MmGg])/g, ' ')
  for (const sentence of normalized
    .split(/[。；;\n]+|[，,](?!\s*\d+\s*[MmGg])/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    const hits = matches(sentence, atlas)
    const locs = hits.map((h) => (h.options.length === 1 ? h.options[0].id : ''))
    if (hits.some((h) => h.options.length > 1)) warnings.push('有同名地点，请在地图选择具体区县')
    const speeds = speedsIn(sentence)
    const net = /互联网|宽带|公网|出口/.test(sentence)
    const inherited = start
    if (locs[0] && (/总部|中心机房/.test(sentence) || !start)) start = locs[0]
    if (!speeds.length && !net && locs.length === 1 && /总部|中心机房/.test(sentence)) continue
    if (!speeds.length) warnings.push('需确认带宽：' + sentence)
    const paired =
      !!inherited &&
      hits.length > 1 &&
      speeds.length === hits.length &&
      speeds.every((v, i) => v.at >= hits[i].end && (!hits[i + 1] || v.at < hits[i + 1].at))
    const namedRoute = /至|到|→|之间|连接/.test(sentence)
    const from = net
      ? locs[0] || start
      : paired
        ? inherited
        : locs.length > 1 && (namedRoute || !inherited || !/各|分别/.test(sentence))
          ? locs[0]
          : start
    const dest = net
      ? ['']
      : locs.length > 1
        ? locs[0] === from
          ? locs.slice(1)
          : locs
        : [locs[0] === from ? '' : locs[0] || '']
    const backup = /主备|一主一备|主(?:线|干).{0,40}备(?:线|用|份)|备(?:线|用|份).{0,40}主(?:线|干)/.test(
      sentence,
    )
    const alternate = /比选|备选|任选|选一|或/.test(sentence)
    const plural = /同时|各一|各开|都要/.test(sentence)
    const kinds: Line['kind'][] = backup
      ? ['main', 'backup']
      : [/备用|备线|备份/.test(sentence) ? 'backup' : 'main']
    if (dest.length > 1 && speeds.length > 1 && /分别/.test(sentence) && dest.length !== speeds.length)
      warnings.push('地点和带宽数量不一致，请逐项确认')
    for (const [di, b] of dest.entries())
      for (const [ki, kind] of kinds.entries()) {
        const reverse = /备(?:线|用|份).{0,40}主(?:线|干)/.test(sentence)
        const spec =
          backup && speeds.length === 2
            ? [speeds[reverse ? 1 - ki : ki]]
            : dest.length === speeds.length && (paired || /分别/.test(sentence))
              ? [speeds[di]]
              : speeds.length
                ? speeds
                : [{ value: 0, at: 0, raw: '' }]
        const group = spec.length > 1 && !plural ? id() : ''
        if (group && !alternate) warnings.push('多档需求未说明是否并购，已设为待选择')
        const count = sentence.match(/(\d+|[一二两三四五六七八九十]+)\s*条/)?.[1] || '1'
        const number = (s: string) => '一二三四五六七八九十'.indexOf(s.replace('两', '二')) + 1
        const [tens, ones] = count.split('十')
        const repeat = /^\d+$/.test(count)
          ? Number(count)
          : count.includes('十')
            ? (tens ? number(tens) : 1) * 10 + (ones ? number(ones) : 0)
            : number(count)
        if (repeat < 1 || repeat > 500) throw Error('每种规格须为 1 至 500 条')
        for (const [i, v] of spec.entries())
          for (let j = 0; j < repeat; j++) {
            const temp = sentence.match(/([\d.]+)\s*天/)
            const origin = id()
            const l = makeLine({
              a: from,
              b,
              product: net ? 'net' : 'wan',
              speed: v.value,
              kind,
              group,
              include: !group || (alternate && i === 0 && j === 0),
              area:
                net && sentence.includes('市区')
                  ? 'urban'
                  : net && sentence.includes('县区')
                    ? 'county'
                    : 'auto',
              renewal: sentence.includes('续约'),
              period: temp ? 'temp' : 'month',
              days: temp ? +temp[1] : 1,
              origin,
              layer: sentence.includes('已有') ? 'existing' : 'plan',
              circuit: repeat > 1 ? '并行-' + (j + 1) : '',
            })
            lines.push(l)
            sources[origin] = {
              id: origin,
              line: { ...l },
              where: '需求描述 第 ' + ++seq + ' 项',
              tag: 'text',
              raw: sentence,
            }
            if (lines.length > 500) throw Error('需求超过 500 条，请拆分项目')
          }
      }
  }
  return { sources, lines, warnings: [...new Set(warnings)] }
}
export interface Intent {
  from: number
  to: number
  kind: 'main' | 'backup' | 'all'
  locations: string[]
  except: string[]
  product: 'net' | 'wan' | 'all'
  direction?: 'up' | 'down' | 'set'
}
export function extractIntent(text: string, d: Atlas): Intent | string {
  const speeds = speedsIn(text)
  if (speeds.length > 2 || /删除|取消线路|不要改|不调整|不要升/.test(text))
    return '请每次说明一组需要调整的线路和目标带宽'
  if (!/(调|改|升|降|换|变|扩|提|设|到|为)/.test(text) || !speeds.length)
    return '请说明目标带宽，例如“把郑州的 20M 主线调到 100M，许昌除外”'
  if (speeds.length === 1 && !/(?:为|至|到|改成|升|降|调整成|扩容)\s*\d+/i.test(text))
    return '请补充调整后的带宽，例如“升到 100M”'
  const direction = /升|提速|扩容|增加到/.test(text) ? 'up' : /降|削减|减到/.test(text) ? 'down' : 'set'
  if (
    speeds.length === 2 &&
    ((direction === 'up' && speeds[1].value < speeds[0].value) ||
      (direction === 'down' && speeds[1].value > speeds[0].value))
  )
    return '调整方向和带宽数值相矛盾，请再确认'
  const hits = matches(text, d)
  if (speeds.length === 2 && !/(升|改|调|扩|降|换|变|提|设|从.{0,20}到|[MmGg]\s*(至|到|→))/.test(text))
    return '请说明从哪个带宽调整至哪个带宽'
  for (const hit of hits) {
    const following = text.slice(hit.end)
    if (/^(到|至|→)\s*[\u4e00-\u9fff]{2}/.test(following) && !hits.some((other) => other.at === hit.end + 1))
      return '未识别另一端地点，请指定准确的地市或区县'
  }
  const except: string[] = [],
    locations: string[] = []
  for (const h of hits) {
    if (h.options.length !== 1) return h.name + ' 有多个同名地点，请加上所属城市'
    const before =
      text
        .slice(0, h.at)
        .split(/[，,。；;]/)
        .at(-1) || ''
    const after = text.slice(h.end).split(/[，,。；;]/)[0]
    if (
      /(?:除了|排除|跳过|除去|不含|但不包括|除)[^，,。；;]*$/.test(before) ||
      (/^(?:和|、|及)?.{0,10}?(?:除外|不变|保持|不动|不调|不改|例外)/.test(after) &&
        !/\d/.test(after.split(/除外|不变|保持|不动|不调|不改/)[0]))
    )
      except.push(h.options[0].id)
    else locations.push(h.options[0].id)
  }
  if (/除外|除了|跳过|不含|排除/.test(text) && !except.length)
    return '没有识别出应排除的地点，请补充完整城市或区县名'
  const main = /主线|主干|主路/.test(text),
    back = /备线|备路|备用|备份/.test(text)
  const keepBack =
    /备.{0,5}(保持|不变|不动|不改|不调|不要动|不用改|不升|不降)|不.{0,2}(改|动|调|变更).{0,2}备/.test(text)
  const keepMain = /主.{0,5}(保持|不变|不动|不改|不调)/.test(text)
  if (main && back && !keepBack && !keepMain && !/主备|全部|都|一起/.test(text))
    return '请确认要改主线、备线还是两者一起调整'
  const kind = keepBack || (main && !back) ? 'main' : keepMain || (back && !main) ? 'backup' : 'all'
  if (!locations.length && !except.length && !/(所有|全部|全网|都|每|各|统一|批量|互联网|出口)/.test(text))
    return '请指定地点，或明确说“全部”以批量调整'
  return {
    from: speeds.length > 1 ? speeds[0].value : 0,
    to: speeds.at(-1)!.value,
    kind,
    locations,
    except,
    direction,
    product: /互联网|出口/.test(text) ? 'net' : /精品网|组网/.test(text) ? 'wan' : 'all',
  }
}
export function planChange(lines: Line[], intent: Intent, d: Atlas) {
  const excluded: { id: string; reason: string }[] = [],
    changed: string[] = []
  function touches(l: Line, p: string) {
    return [l.a, l.b].some((c) => c === p || d[c]?.city === p || d[c]?.province === p)
  }
  const next = lines.map((l) => {
    let reason = ''
    if (l.layer !== 'plan') reason = '已有服务'
    else if (!l.include) reason = '未勾选档位'
    else if (intent.except.some((p) => touches(l, p))) reason = '明确排除'
    else if (intent.locations.length && !intent.locations.every((p) => touches(l, p))) reason = '地点不同'
    else if (intent.kind !== 'all' && l.kind !== intent.kind)
      reason = '保留' + (l.kind === 'backup' ? '备线' : '主线')
    else if (l.locked) reason = '已锁定'
    else if (
      !['net', 'wan'].includes(l.product) ||
      (intent.product !== 'all' && l.product !== intent.product)
    )
      reason = '产品不符'
    else if (intent.from && l.speed !== intent.from) reason = '原带宽不符'
    else if (intent.direction === 'up' && l.speed > intent.to) reason = '原带宽更高'
    else if (intent.direction === 'down' && l.speed < intent.to) reason = '原带宽更低'
    else if (intent.to < l.minSpeed) reason = '低于最低服务'
    else if (l.speed === intent.to) reason = '无需调整'
    if (reason) {
      excluded.push({ id: l.id, reason })
      return l
    }
    changed.push(l.id)
    return { ...l, speed: intent.to, offer: null, spec: '' }
  })
  return { next, changed, excluded }
}
