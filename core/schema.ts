import { z } from 'zod'

export type Place = {
  id: string
  name: string
  alias?: string
  level: number
  province: string
  city: string
  center: [number, number]
  label: [number, number]
}
export type Atlas = Record<string, Place>
export type Role = 'sales' | 'review' | 'admin'
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,70}$/)
const text = (n: number) =>
  z
    .string()
    .trim()
    .max(n)
    .refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001f]/.test(s))
const place = z.string().regex(/^(?:[0-9]{6}|TW-[0-9]{5,8})?$/)
const amount = z.number().int().min(1).max(1e11)
const pct = z.number().int().min(0).max(10000)
const speed = z.number().min(0).max(10000000)
export const product = z.enum(['net', 'wan', 'vpn', 'other'])
export const lineSchema = z
  .object({
    id: key,
    origin: key.nullable().default(null),
    links: z.array(key).max(500).default([]),
    product,
    a: place,
    b: place,
    aLabel: text(90).default(''),
    bLabel: text(90).default(''),
    speed,
    kind: z.enum(['main', 'backup']).default('main'),
    area: z.enum(['auto', 'urban', 'county', 'fusion', 'local', 'intra', 'inter']).default('auto'),
    layer: z.enum(['plan', 'existing']).default('plan'),
    group: text(70).default(''),
    include: z.boolean().default(true),
    period: z.enum(['month', 'temp', 'item', 'year']).default('month'),
    days: z.number().min(0.01).max(31).default(1),
    renewal: z.boolean().default(false),
    previous: amount.nullable().default(null),
    ipv4: z.number().int().min(0).max(4096).default(0),
    ipv6: z.enum(['', '/64', '/60', '/58', '/56', '/52']).default(''),
    tax: pct.nullable().default(null),
    offer: amount.nullable().default(null),
    qty: z.number().int().min(1).max(10000).default(1),
    locked: z.boolean().default(false),
    minSpeed: speed.default(0),
    circuit: text(64).default(''),
    extras: z.number().int().min(0).max(2).default(0),
    description: text(150).default(''),
    spec: text(90).default(''),
    note: text(500).default(''),
  })
  .strict()
export type Line = z.infer<typeof lineSchema>
export const draftSchema = z
  .object({
    name: z.string().trim().min(1).max(72),
    months: z.number().int().min(1).max(120),
    lines: z.array(lineSchema).max(500),
    bookId: key,
  })
  .strict()
  .superRefine((d, ctx) => {
    if (new Set(d.lines.map((l) => l.id)).size !== d.lines.length)
      ctx.addIssue({ code: 'custom', message: '线路编号重复' })
    const group = new Map<string, Line[]>()
    for (const l of d.lines) {
      if (!l.group && !l.include) ctx.addIssue({ code: 'custom', message: '非比选线路不能排除计价' })
      if (l.group) group.set(l.group, [...(group.get(l.group) || []), l])
    }
    for (const a of group.values())
      if (a.filter((r) => r.include).length > 1 || new Set(a.map((r) => r.layer)).size > 1)
        ctx.addIssue({ code: 'custom', message: '比选组须同属一个图层，最多计入一个档位' })
  })
export type Draft = z.infer<typeof draftSchema>
export interface Source {
  id: string
  where: string
  raw: string
  line: Line
  tag: 'case' | 'sheet' | 'word' | 'text' | 'manual' | 'demo'
  gross?: number
  net?: number
  market?: number
  unit?: string
  remark?: string
  row?: number
  doc?: string
  duplicateOK?: boolean
  service?: string
  hints?: string[]
}
export type Sources = Record<string, Source>
export const netRow = z.object({
  speed: speed.min(1),
  standard: amount,
  urban: amount.nullable(),
  county: amount.nullable(),
  fusion: amount.nullable(),
  v4: z.number().int().min(0).max(4096),
  v6: z.string().regex(/^\/[0-9]{1,3}$/),
  ref: text(100),
})
export const wanRow = z.object({
  speed: speed.min(1),
  localStd: amount,
  longStd: amount,
  local: amount.nullable(),
  intra: amount.nullable(),
  inter: amount.nullable(),
  ref: text(100),
})
export type NetRow = z.infer<typeof netRow>
export type WanRow = z.infer<typeof wanRow>
export const policySchema = z
  .object({
    markup: pct,
    tax: pct,
    ip4: amount.nullable(),
    ip6: z.object({
      '/64': amount.nullable(),
      '/60': amount.nullable(),
      '/56': amount.nullable(),
      '/52': amount.nullable(),
      '/58': amount.nullable(),
    }),
    localFactor: pct,
    intraFactor: pct,
    interFactor: pct,
    dayFactor: pct,
    interConflict: z.enum(['ask', 'table', 'formula']),
    access: z.enum(['inclusive', 'ask']),
    assumptions: z.boolean(),
  })
  .strict()
export const bookSchema = z
  .object({
    id: key,
    name: z.string().trim().min(1).max(72),
    demo: z.boolean(),
    status: z.enum(['draft', 'published']),
    net: z.array(netRow).max(100),
    wan: z.array(wanRow).max(100),
    policy: policySchema,
    notes: z.array(text(800)).max(50),
    created: z.string().max(60),
  })
  .strict()
  .superRefine((b, ctx) => {
    for (const rows of [b.net, b.wan])
      if (new Set(rows.map((r) => r.speed)).size !== rows.length)
        ctx.addIssue({ code: 'custom', message: '同一产品不能有重复带宽档位' })
  })
export type Book = z.infer<typeof bookSchema>
export const policy: Book['policy'] = {
  tax: 900,
  markup: 800,
  ip4: 10000,
  ip6: { '/64': 4000, '/60': 64000, '/56': 320000, '/52': 1280000, '/58': 256000 },
  localFactor: 1000,
  intraFactor: 1500,
  interFactor: 2000,
  dayFactor: 1000,
  interConflict: 'ask',
  access: 'inclusive',
  assumptions: true,
}

export type Grant = { fingerprint: string; price: number; ref: string; by: string; at: string }
export type Grants = Record<string, Grant>
export type Decision = { reason: string; at: string; by: string; key: string }
export type Decisions = Record<string, Decision>
export type Snapshot = { draft: Draft; sources: Sources; grants: Grants; decisions: Decisions }
export type Stage = 'draft' | 'pending' | 'approved'
export interface Project extends Snapshot {
  id: string
  rev: number
  stage: Stage
  updated: string
  approvedAt?: string
  book: Book
  files: { id: string; name: string; kind: string }[]
}
export interface Summary {
  id: string
  name: string
  rev: number
  stage: Stage
  updated: string
  count: number
  demo: boolean
}
export interface Version {
  rev: number
  at: string
  label: string
  actor: string
  stage: Stage
  total: number
  pending: number
  bookId: string
}
export interface ScriptItem {
  id: string
  title: string
  category: string
  body: string
  star: boolean
}
export interface Viewer {
  actor: string
  role: Role
  projects: Summary[]
  books: Pick<Book, 'id' | 'name' | 'demo' | 'status'>[]
  scripts: ScriptItem[]
}
export const id = () => crypto.randomUUID()
export const makeLine = (props: Partial<Line> = {}): Line =>
  lineSchema.parse({ id: id(), product: 'wan', a: '410100', b: '411000', speed: 20, ...props })
export const names = { net: '互联网专线', wan: '精品网', vpn: '虚拟专网', other: '其他服务' }
export const areas = {
  urban: '郑州市区',
  county: '郑州县区',
  fusion: '市区融合',
  local: '同城',
  intra: '省内跨域',
  inter: '省际',
  auto: '自动判区',
}
export const periods = { month: '月租', temp: '临租', item: '按项', year: '年租' }
export const stages = { draft: '草稿', pending: '待核准', approved: '已核准' }
export const roles = { sales: '销售', review: '审批员', admin: '资费管理员' }
export const bw = (n: number) => (n ? (n >= 1000 && n % 1000 === 0 ? n / 1000 + 'G' : n + 'M') : '待确认')
const moneySimple = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const moneyFixed = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const fmt = (v: number | null | undefined, fixed = false) =>
  v == null ? '待询价' : (fixed ? moneyFixed : moneySimple).format(v / 100)
export const price = (v: number | null | undefined, fixed = false) =>
  v == null ? '待询价' : '¥' + fmt(v, fixed)
export const signed = (v: number) => (v === 0 ? '无变化' : (v > 0 ? '+' : '−') + price(Math.abs(v)))
export const yuan = (v: string) => (v.trim() === '' ? null : Math.round(Number(v) * 100))
export const cityName = (s: string) =>
  s?.replace(/(?:特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|市|省)$/, '') || ''
export const here = (atlas: Atlas, code: string) => cityName(atlas[code]?.name) || '待定位'
export const address = (atlas: Atlas, code: string) => {
  const p = atlas[code]
  return p
    ? [...new Set([p.province, p.city, p.id])]
        .map((i) => atlas[i]?.name)
        .filter(Boolean)
        .join(' / ')
    : '待定位'
}
export const route = (l: Line, d: Atlas) => {
  const a = l.aLabel || here(d, l.a)
  const b = l.bLabel || here(d, l.b)
  if (l.product === 'net') return a + ' · 互联网'
  if (l.product === 'wan') return a + ' → ' + b
  return l.description || names[l.product]
}
export function searchPlaces(d: Atlas, s: string, limit = 12) {
  const q = s.trim().replace(/[\s/·，,]/g, '')
  if (!q) return []
  return Object.values(d)
    .filter(
      (p) =>
        p.id.startsWith(q) ||
        p.name.includes(q) ||
        p.alias?.includes(q) ||
        address(d, p.id).replace(/[ /]/g, '').includes(q) ||
        [...new Set([p.province, p.city, p.id])]
          .map((id) => cityName(d[id]?.name))
          .join('')
          .includes(q),
    )
    .sort((x, y) => rank(y) - rank(x) || x.level - y.level || x.id.localeCompare(y.id))
    .slice(0, limit)
  function rank(p: Place) {
    return p.id === q || p.name === q ? 4 : cityName(p.name) === q ? 3 : p.name.startsWith(q) ? 2 : 0
  }
}
export function normalizeGroups(lines: Line[]): Line[] {
  const groups = new Map<string, Line[]>()
  for (const l of lines) if (l.group) groups.set(l.group, [...(groups.get(l.group) || []), l])
  return lines.map((l) =>
    l.group && groups.get(l.group)?.length === 1 ? { ...l, group: '', include: true } : l,
  )
}
export function setChoice(lines: Line[], target: Line) {
  return lines.map((l) => (l.group && l.group === target.group ? { ...l, include: l.id === target.id } : l))
}
export function connection(l: Line) {
  return [l.product, l.a, l.b, l.kind, l.layer].join('|')
}
export function originFor(l: Line, s: Sources) {
  return l.origin ? s[l.origin] : undefined
}
