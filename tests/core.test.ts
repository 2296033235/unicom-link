import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { performance } from 'node:perf_hooks'
import {
  id,
  makeLine,
  type Sources,
  type Source,
  type Atlas,
  type Draft,
  type Project,
  type Line,
  type Grant,
  type Place,
  draftSchema,
  searchPlaces,
  setChoice,
} from '../core/schema'
import { sampleBook, demoDraft } from '../core/demo'
import { quoteLine, calculate, terms, ratio, withoutTax } from '../core/pricing'
import { reconcile } from '../core/reconcile'
import { solve } from '../core/budget'
import { audit } from '../core/review'
import { extractIntent, planChange, wantLines } from '../core/interpret'
import { workbook } from '../server/xlsx'
import { parseFile } from '../server/importer'
import { makeZip, openPackage } from '../server/ooxml'
import { publicText, customerData } from '../core/customer'
const atlas: Atlas = Object.fromEntries(
  JSON.parse(fs.readFileSync('public/geo/places.json', 'utf8')).map((p: Place) => [p.id, p]),
)
const book = sampleBook()
const make = (lines: Line[]): Draft => ({ bookId: book.id, lines, months: 12, name: '虚构 · 回归' })
const q = (params: Partial<Line>) => quoteLine(makeLine(params), book, atlas, 12)
const source = (l: Line): Source => ({
  id: l.origin!,
  where: '需求 第1行',
  tag: 'text',
  raw: '原始线路',
  line: { ...l },
})
const setup = (large = false): Project => ({
  ...demoDraft(atlas, large),
  id: id(),
  rev: 1,
  files: [],
  stage: 'draft',
  updated: new Date().toISOString(),
  book,
})
const check = (draft: Draft, sources: Sources = {}) => audit(draft, book, atlas, sources, {}, {})

test('精确匹配，未知档、未知地址及外地互联网都不能进入总价', () => {
  for (const speed of [0, 9, 25, 99.8, 501, 1500]) assert.equal(q({ speed }).gross, null)
  assert.equal(q({ a: '', b: '310000' }).sum, null)
  assert.equal(q({ a: '310000', product: 'net', area: 'urban' }).gross, null)
  const c = calculate(make([makeLine(), makeLine({ speed: 77 })]), book, atlas)
  assert.equal(c.matched, 1)
  assert.equal(c.unresolved, 1)
  assert.equal(c.total, q({}).sum)
})
test('业务判区、相同端点和异地不重收接入段', () => {
  assert.equal(q({ a: '410105', b: '410102' }).zone, 'local')
  const r = q({ a: '410184', b: '411000' })
  assert.equal(r.zone, 'intra')
  assert.equal(r.baseline, 189000)
  assert.equal(r.recommendation, 207900)
  assert.equal(q({ b: '310115' }).zone, 'inter')
  assert.equal(q({ b: '310115' }).approval, 'province')
  assert.equal(q({ extras: 2 }).sum, r.sum)
  assert.ok(q({ area: 'local' }).conflicts.length)
})
test('互联网市县、续约取高、1G 提级及超配 IP 逐档计价', () => {
  const p: Partial<Line> = { product: 'net', speed: 100, b: '' }
  assert.equal(q(p).gross, null)
  assert.equal(q({ ...p, a: '410105' }).baseline, 156000)
  assert.equal(q({ ...p, a: '410184' }).baseline, 124800)
  assert.equal(q({ ...p, area: 'county', speed: 1000 }).approval, 'province')
  assert.equal(q({ ...p, area: 'county', speed: 800 }).approval, 'city')
  assert.equal(q({ ...p, area: 'urban', renewal: true }).sum, null)
  assert.equal(q({ ...p, area: 'urban', renewal: true, previous: 180000 }).baseline, 180000)
  assert.equal(q({ ...p, area: 'urban', renewal: true, previous: 30000 }).baseline, 156000)
  const v = q({ ...p, a: '410105', ipv4: 9, ipv6: '/60' })
  assert.equal(v.extra, 144000)
  assert.equal(v.minimum, 300000)
  assert.equal(q({ ...p, area: 'urban', ipv4: 8 }).extra, 0)
  assert.equal(q({ ...p, area: 'urban', period: 'temp' }).gross, null)
})
test('临租日进一、10天封顶、混合合同周期与分级舍入', () => {
  const base = q({}).gross!
  for (const [days, factor] of [
    [0.01, 1],
    [1, 1],
    [1.2, 2],
    [9.99, 10],
    [10, 10],
    [10.1, 10],
    [28, 10],
  ]) {
    const r = q({ period: 'temp', days })
    assert.equal(r.sum, (base * factor) / 10)
    assert.equal(r.annual, null)
  }
  assert.equal(q({ period: 'temp', days: 30 }).sum, null)
  const line = makeLine({ period: 'year' })
  assert.equal(quoteLine(line, book, atlas, 24).sum, base * 24)
  assert.ok(quoteLine(line, book, atlas, 17).conflicts.length)
  assert.equal(withoutTax(10000, 900), 9174)
  assert.equal(ratio(1, 5000), 1)
  assert.equal(q({ qty: 3 }).untaxed, withoutTax(base, 900) * 36)
})
test('低价授权随商定条件失效，冻结价格不会自动跟随换表', () => {
  const l = makeLine({ offer: 80001 })
  const grant: Grant = {
    price: l.offer!,
    fingerprint: terms(l, book, 12),
    ref: '模拟批准 88',
    by: '审批',
    at: 'now',
  }
  assert.ok(quoteLine(l, book, atlas, 12, undefined, grant).grant)
  for (const fields of [
    { a: '410200' },
    { offer: 80002 },
    { speed: 50 },
    { tax: 600 },
    { qty: 2 },
    { kind: 'backup' as const },
    { period: 'year' as const },
  ]) {
    assert.equal(quoteLine({ ...l, ...fields }, book, atlas, 12, undefined, grant).grant, null)
  }
  assert.equal(quoteLine(l, book, atlas, 24, undefined, grant).grant, null)
  assert.equal(quoteLine(l, { ...book, id: 'v2' }, atlas, 12, undefined, grant).grant, null)
})
test('比选组计入基数、已有服务、零选和多选校验', () => {
  const a = [20, 50, 100].map((speed) => makeLine({ group: 'Z', include: false, speed }))
  const list = [...a, makeLine({ layer: 'existing', speed: 1000 })]
  const none = calculate(make(list), book, atlas)
  assert.equal(none.total, 0)
  assert.equal(none.choices, 1)
  assert.equal(none.matched, 0)
  const chosen = setChoice(list, a[1])
  assert.equal(calculate(make(chosen), book, atlas).total, q({ speed: 50 }).sum)
  assert.equal(
    calculate(make(list.map((l) => ({ ...l, group: '', include: true }))), book, atlas).total,
    13186800,
  )
  assert.equal(draftSchema.safeParse(make(a.map((l) => ({ ...l, include: true })))).success, false)
})
test('自然语言例外与方向保护，含义不清时不执行', () => {
  const p = setup()
  const prompt = '把接入郑州总部的 20M 主线升到 100M，许昌除外，备线保持原配置，算一下全年多花多少钱'
  const intent = extractIntent(prompt, atlas)
  if (typeof intent === 'string') throw Error(intent)
  const result = planChange(p.draft.lines, intent, atlas)
  assert.deepEqual(
    result.next.filter((l) => result.changed.includes(l.id)).map((l) => l.b),
    ['610100', '650100', '410700', '411100'],
  )
  assert.equal(result.next.find((l) => l.b === '411000')!.speed, 20)
  assert.equal(result.next.find((l) => l.kind === 'backup')!.speed, 20)
  const a = calculate(p.draft, book, atlas),
    b = calculate({ ...p.draft, lines: result.next }, book, atlas)
  assert.equal(b.annual - a.annual, 17186400)
  assert.equal(a.total, 51163200)
  for (const question of [
    '把鼓楼区主线升到100M',
    '升到 100M',
    '帮我升个速',
    '把郑州到火星20M改100M',
    '把郑州20M升级到10M',
    '把50M升到100M，某某除外',
  ]) {
    assert.equal(typeof extractIntent(question, atlas), 'string', question)
  }
  const up = extractIntent('把全部主线升级到 50M', atlas)
  if (typeof up === 'string') throw Error(up)
  assert.equal(planChange([makeLine({ speed: 200 })], up, atlas).changed.length, 0)
})
test('从未参与构建的需求解析总部、异地、继承地址、独立主备和多规格', () => {
  const request = wantLines(
    '武汉总部，上海30M、成都40M，北京备线10M。武汉至南京主线 100M，备线 20M。武汉至天津各两条20M。',
    atlas,
  )
  assert.deepEqual(
    request.lines.map((l) => [l.a, l.b, l.kind, l.speed]),
    [
      ['420100', '310000', 'main', 30],
      ['420100', '510100', 'main', 40],
      ['420100', '110000', 'backup', 10],
      ['420100', '320100', 'main', 100],
      ['420100', '320100', 'backup', 20],
      ['420100', '120000', 'main', 20],
      ['420100', '120000', 'main', 20],
    ],
  )
  const free = wantLines('青岛至大连 99.8M；厦门到宁德 0.5G；昆明至丽江 20、50、100M 比选', atlas)
  assert.deepEqual(
    free.lines.map((l) => l.speed),
    [99.8, 500, 20, 50, 100],
  )
  assert.equal(free.lines.filter((l) => l.group && l.include).length, 1)
  assert.equal(wantLines('郑州到漯河主备线路，主线100M，备线20M。', atlas).lines.length, 2)
  assert.equal(searchPlaces(atlas, '鼓楼区').length, 4)
  assert.equal(searchPlaces(atlas, '河南省郑州市金水区')[0].id, '410105')
})
test('独立审单对故意破坏的原始需求逐一定位且复检为零', () => {
  const a = makeLine({ origin: id() }),
    b = makeLine({ origin: id(), kind: 'backup' }),
    c = makeLine({ origin: id(), b: '410300' })
  const sources = Object.fromEntries([a, b, c].map((l) => [l.origin!, source(l)]))
  const original = make([a, b, c])
  assert.equal(check(original, sources).length, 0)
  const cases: [Line[], string][] = [
    [[a, b], '原始需求漏项'],
    [[a, c], '遗漏备线'],
    [[a, b, c, makeLine()], '疑似重复收费'],
    [[{ ...a, extras: 1 }, b, c], '重复接入费'],
    [[{ ...a, tax: 600 }, b, c], '税率不符'],
    [[{ ...a, period: 'year' }, b, c], '计费周期变化'],
    [[a, b, { ...c, offer: 1000 }], '未经核准的价格'],
    [[a, b, { ...c, speed: 11 }], '待询价'],
  ]
  for (const [changed, expect] of cases) {
    const hits = check(make(changed), sources)
    assert.ok(
      hits.some((f) => f.type === expect && f.evidence && f.impact),
      expect,
    )
    assert.equal(check(original, sources).length, 0)
  }
  console.log('审单缺陷命中', cases.length, '/', cases.length, '对照误报 0')
})
test('独立复算拒绝被改变的资源费、税和合同总计', () => {
  const draft = make([makeLine(), makeLine({ a: '410105', product: 'net', b: '', speed: 200, ipv4: 20 })])
  const c = calculate(draft, book, atlas)
  assert.deepEqual(reconcile(draft, book, atlas, c), [])
  c.all[0].net! += 1
  c.all[1].extra += 100
  c.total += 1000
  const bad = reconcile(draft, book, atlas, c)
  assert.ok(bad.length >= 3)
})
test('预算组合满足价格、锁定、主备、最低带宽和合同期，无解缺口复算', () => {
  const p = setup(),
    copy = structuredClone(p),
    v = solve(p, atlas, 41000000)
  assert.ok(v.possible && v.plans.length >= 2)
  assert.deepEqual(p, copy)
  for (const plan of v.plans) {
    const c = calculate({ ...p.draft, lines: plan.lines }, p.book, atlas)
    assert.equal(c.total, plan.total)
    assert.ok(plan.total <= 41000000)
    assert.equal(
      plan.changes.reduce((s, i) => s + i.before - i.after, 0),
      v.total - plan.total,
    )
    for (const l of plan.lines) {
      const old = p.draft.lines.find((r) => r.id === l.id)!
      if (old.locked || old.kind === 'backup' || old.layer === 'existing') assert.deepEqual(old, l)
      assert.ok(l.speed >= old.minSpeed)
      const price = c.byId[l.id]
      assert.ok(price.gross! >= price.minimum!)
    }
  }
  const impossible = solve(p, atlas, 15000000)
  assert.equal(impossible.minimum, 32958000)
  assert.equal(impossible.shortfall, 17958000)
  assert.equal(solve(p, atlas, impossible.minimum).possible, true)
  assert.equal(solve(p, atlas, impossible.minimum - 1).possible, false)
})
test('泛化 Excel 列顺序、未知带宽与行政区县定位', () => {
  const input = workbook(
    '独立测试',
    [
      ['速率', 'B端', '备注', 'A端', '数量', '类型'],
      ['25M', '成都市', '备份', '郑州市金水区', 3, '精品网'],
      ['0.1G', '北京', '', '云南省昆明市', 1, '精品网'],
    ],
    [14, 20, 20, 26, 12, 20],
  )
  const v = parseFile('独立.xlsx', input, atlas, 'test')
  assert.equal(v.lines[0].a, '410105')
  assert.equal(v.lines[0].kind, 'backup')
  assert.equal(v.lines[0].qty, 3)
  assert.equal(v.lines[1].speed, 100)
  assert.equal(v.lines[1].a, '530100')
  assert.equal(calculate(make(v.lines), book, atlas).unresolved, 1)
})
test('不可信 Office 数据被拒绝，客户字段投影不拷贝内部信息', () => {
  for (const file of [
    Buffer.from('not a zip'),
    makeZip({ '[Content_Types].xml': '<Types/>', 'word/vbaProject.bin': 'x' }),
    makeZip({ '[Content_Types].xml': '<Types/>', 'xl/workbook.xml': '<!DOCTYPE doc>' }),
  ])
    assert.throws(() => openPackage(file))
  const p = setup()
  p.stage = 'approved'
  p.draft.lines[0].note = '内部价格与备注'
  p.sources[Object.keys(p.sources)[0]].raw = '不可展示的市场价'
  const c = customerData(p, atlas)
  assert.doesNotMatch(JSON.stringify(c), /内部|市场价|原始|fee|book|price|actor|grants|approv|baseline/)
  for (const text of ['内部价格', 'file C:\\private\\abc', '审批编号', 'Bearer xyz'])
    assert.throws(() => publicText(text))
})
test('120 条规模下重算、审单、预算和非空价保真', () => {
  const p = setup(true)
  const times: number[] = []
  for (let i = 0; i < 35; i++) {
    const start = performance.now()
    const c = calculate(p.draft, book, atlas, p.sources, p.grants)
    assert.equal(c.counted, 116)
    assert.equal(c.matched, 116)
    assert.equal(c.total, 656251200)
    assert.deepEqual(reconcile(p.draft, book, atlas, c), [])
    times.push(performance.now() - start)
  }
  const before = performance.now()
  const test = solve(p, atlas, 500000000)
  assert.ok(test.possible && test.plans.length > 0)
  console.log(
    '120 条重算含独立校验 P50 / P95 毫秒',
    times.sort((a, b) => a - b)[17].toFixed(2),
    times[33].toFixed(2),
    '预算耗时',
    (performance.now() - before).toFixed(2),
    '候选',
    test.examined,
  )
})

test('额外保留样例：调换字段、混合周期、未定价产品、数量与资源缺价', () => {
  const rows = [
    ['产品', 'A端', '规格', 'B端', '计费周期', '数量', '主备'],
    ['精品网', '西宁市', '30M', '贵阳市', '天', 2, '主'],
    ['精品网', '南宁市', '4.7M', '江门市', '月', 3, '主'],
    ['云备份', '南宁市', '100M', '江门市', '月', 1, '主'],
    ['互联网专线', '金水区', '500M', '/', '年', 1, '主'],
  ]
  const parse = (a: (string | number)[][]) =>
    parseFile('增量询价.xlsx', workbook('新客户', a, [20, 20, 10, 20, 16, 9, 10]), atlas, 'a')
  assert.throws(() => parse(rows), /天数/)
  rows[1][4] = '3天'
  const input = parse(rows)
  assert.deepEqual(
    input.lines.map((l) => [l.product, l.period, l.qty]),
    [
      ['wan', 'temp', 2],
      ['wan', 'month', 3],
      ['other', 'month', 1],
      ['net', 'year', 1],
    ],
  )
  const c = calculate(make(input.lines), book, atlas, input.sources)
  assert.equal(c.matched, 2)
  assert.equal(c.total, 209880 + 5187600)
  rows[2][5] = 0
  assert.throws(() => parse(rows), /数量/)
  const p = structuredClone(book)
  p.policy.ip6['/58'] = null
  const r = quoteLine(makeLine({ product: 'net', a: '410105', b: '', ipv6: '/58' }), p, atlas, 12)
  assert.equal(r.recommendation, null)
  assert.equal(r.sum, null)
})
test('比对 34 个省级索引及下级几何、同名消歧', async () => {
  const { gunzipSync } = await import('node:zlib')
  const provinces = Object.values(atlas).filter((p) => p.level === 1)
  assert.equal(provinces.length, 34)
  let n = 0
  for (const province of provinces) {
    const geo = JSON.parse(gunzipSync(fs.readFileSync('public/geo/' + province.id + '.json.gz')).toString())
    const lookup = new Set([...geo.cities, ...geo.districts].map((f: any) => f.id))
    for (const item of Object.values(atlas).filter((t) => t.province === province.id && t.level > 1)) {
      assert.ok(lookup.has(item.id))
      assert.ok(atlas[item.city])
      assert.ok(item.center.every(Number.isFinite))
      n++
    }
  }
  assert.equal(n, Object.keys(atlas).length - 34)
  assert.equal(searchPlaces(atlas, '台北市信义区')[0].name, '信义区')
  assert.equal(searchPlaces(atlas, '信义区').length, 2)
})
test('留出 250 个独立组合，验证金额与地区边界，保留未匹配状态', () => {
  const p = structuredClone(book)
  p.policy.markup = 1375
  p.policy.tax = 600
  const origin = ['410102', '410103', '410105', '410106', '410108']
  const target = ['410184', '410702', '411081', '330106', '440305']
  const factors = [100, 450, 450, 600, 600]
  const tiers = [5, 20, 50, 100, 200, 500, 800, 1000, 5000, 10000]
  const prices = [240, 420, 760, 1040, 1580, 2620, 3200, 3980, 10800, 16800]
  let tested = 0
  for (const a of origin)
    for (const [i, b] of target.entries())
      for (const [j, speed] of tiers.entries()) {
        const l = makeLine({ a, b, speed, qty: (j % 3) + 1 })
        const actual = quoteLine(l, p, atlas, 18)
        const expected = Math.floor((prices[j] * factors[i] * 11375 + 5000) / 10000)
        assert.equal(actual.sum, expected * l.qty * 18)
        assert.equal(actual.untaxed, Math.floor((expected * 100 + 53) / 106) * l.qty * 18)
        assert.equal(actual.approval, i >= 3 ? 'province' : 'routine')
        tested++
      }
  assert.equal(tested, 250)
})
