import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs'
import path from 'node:path'
import { z, ZodError } from 'zod'
import { Ledger, Failure, check, type Actor, digest } from './storage'
import { id, roles, type Role, type Place, type Atlas, bookSchema, draftSchema } from '../core/schema'
import { parseFile } from './importer'
import { customerData, customerPayload, type Customer } from '../core/customer'
import { pdf } from './pdf'
import { word } from './docx'
import { excel } from './xlsx'
import { available, modelRequest } from './model'

const token = () => randomBytes(32).toString('base64url')
const role = z.enum(['sales', 'review', 'admin'])
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,70}$/)
const revision = z.number().int().min(1)
const ref = { id: key, rev: revision }
const short = z.string().trim().max(240)
const s = z.string().max(3500)
const acl: Record<string, Role[]> = {
  index: ['sales', 'review', 'admin'],
  read: ['sales', 'review', 'admin'],
  history: ['sales', 'review', 'admin'],
  book: ['sales', 'review', 'admin'],
  events: ['admin', 'review'],
  save: ['sales'],
  create: ['sales'],
  text: ['sales'],
  upload: ['sales'],
  import: ['sales'],
  restore: ['sales'],
  review: ['review', 'sales'],
  publish: ['admin'],
  script: ['sales'],
  export: ['sales'],
  share: ['sales'],
  models: ['sales'],
  model: ['sales'],
  logout: ['sales', 'admin', 'review'],
}
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
function send(res: ServerResponse, status: number, v: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(v))
}
async function readBody(req: IncomingMessage, limit = 3_000_000) {
  const count = Number(req.headers['content-length'] || 0)
  check(count <= limit, '文件或请求过大', 413)
  let n = 0
  const bufs: Buffer[] = []
  for await (const c of req) {
    n += c.length
    check(n <= limit, '内容过大', 413)
    bufs.push(c)
  }
  return Buffer.concat(bufs)
}
type Login = Actor & { expires: number }
type FileSlot = {
  owner: string
  expires: number
  name: string
  buf: Buffer
  parsed: ReturnType<typeof parseFile>
}
export function createApp(publicDir: string, storage: string) {
  const places: Place[] = JSON.parse(readFileSync(path.join(publicDir, 'geo', 'places.json'), 'utf8'))
  const atlas: Atlas = Object.fromEntries(places.map((p) => [p.id, p]))
  const db = new Ledger(storage, atlas)
  const tickets = new Map<string, Login>(),
    sessions = new Map<string, Login>(),
    uploads = new Map<string, FileSlot>(),
    views = new Map<string, { expires: number; customer: Customer }>()
  const control = token()
  function ticket(r: Role) {
    const code = token()
    tickets.set(code, { expires: Date.now() + 120000, role: r, actor: '本机' + roles[r] })
    return code
  }
  function sweep() {
    for (const map of [tickets, sessions, uploads, views])
      for (const [k, v] of map) if (v.expires <= Date.now()) map.delete(k)
  }
  const timer = setInterval(sweep, 45000)
  timer.unref()
  let close = false
  async function api(op: string, req: IncomingMessage, res: ServerResponse) {
    sweep()
    if (op === 'upload') {
      auth(req, op)
      const owner = req.headers.authorization!
      check(req.headers['content-type'] === 'application/octet-stream', '需要 Office 数据流', 415)
      const name =
        decodeURIComponent((req.headers['x-file-name'] || '').toString())
          .split(/[\\/]/)
          .pop() || ''
      check(/^.{1,100}\.(docx|xlsx)$/i.test(name), '请导入 .xlsx 或 .docx')
      const buf = await readBody(req, 8 * 1024 * 1024),
        uid = id()
      check(uploads.size < 18, '暂存区已满，请稍后重试')
      const parsed = parseFile(name, buf, atlas, uid)
      for (const [k, v] of uploads) if (v.owner === owner) uploads.delete(k)
      uploads.set(uid, { owner, expires: Date.now() + 600000, name, buf, parsed })
      return {
        upload: uid,
        name,
        lines: parsed.lines,
        sources: parsed.sources,
        warnings: parsed.warnings,
        book: parsed.book ? { wan: parsed.book.wan.length, net: parsed.book.net.length } : null,
        duplicate: !!db.duplicate(digest(buf)),
      }
    }
    check(req.headers['content-type']?.split(';')[0] === 'application/json', '请求类型不受支持', 415)
    let body: any
    try {
      body = JSON.parse((await readBody(req)).toString('utf8'))
    } catch (e) {
      if (e instanceof Failure) throw e
      throw new Failure('无效的 JSON')
    }
    if (op === '_control') {
      check(!req.headers.origin && req.headers.authorization === 'Bearer ' + control, '无权操作', 403)
      if (body.stop) {
        close = true
        setTimeout(() => {
          server.close()
          server.closeAllConnections()
        }, 100).unref()
        return { stopped: true }
      }
      return { ticket: ticket(role.parse(body.role)) }
    }
    if (op === 'enter') {
      const code = key.parse(body.ticket),
        who = tickets.get(code)
      tickets.delete(code)
      check(who, '启动凭据已失效，请重新双击启动入口', 401)
      const auth = token()
      sessions.set(auth, { ...who, expires: Date.now() + 8 * 3600000 })
      db.log(who.actor, '本机登录')
      return { auth }
    }
    if (op === 'customer') {
      const code = key.parse(body.token),
        v = views.get(code)
      check(v, '展示凭证已过期，请从已核准方案重新打开', 401)
      return v.customer
    }
    const u = auth(req, op)
    switch (op) {
      case 'logout':
        sessions.delete(req.headers.authorization!.slice(7))
        return { ok: true }
      case 'index':
        return db.index({ actor: u.actor, role: u.role })
      case 'read':
        return db.read(key.parse(body.id), revision.optional().parse(body.rev))
      case 'history':
        return db.history(key.parse(body.id))
      case 'events':
        return db.all('SELECT * FROM log ORDER BY seq DESC LIMIT 150')
      case 'book':
        return db.book(key.parse(body.id))
      case 'publish':
        return db.publish(key.parse(body.id), bookSchema.parse(body.book), u, short.parse(body.reason))
      case 'script':
        return db.script(
          z
            .object({
              id: key,
              title: z.string().trim().min(1).max(60),
              body: z.string().trim().min(1).max(3000),
              category: z.string().min(1).max(30),
              star: z.boolean(),
            })
            .strict()
            .parse(body),
          u,
        )
      case 'create':
        return db.create(
          z.string().trim().max(72).parse(body.name),
          z.enum(['empty', 'large', 'demo']).parse(body.kind),
          key.parse(body.bookId),
          u,
        )
      case 'models':
        return available()
    }
    const { id: pid, rev } = z.object(ref).parse(body)
    switch (op) {
      case 'save':
        return db.save(
          pid,
          rev,
          draftSchema.parse(body.draft),
          z.string().trim().min(1).max(60).parse(body.label),
          u,
        )
      case 'restore':
        return db.restore(pid, rev, revision.parse(body.target), u)
      case 'text':
        return db.fromText(pid, rev, s.parse(body.text), u)
      case 'import': {
        const doc = key.parse(body.upload),
          v = uploads.get(doc)
        check(v && v.owner === req.headers.authorization, '暂存文件已过期，请重新选择')
        const result = db.import(
          v.name,
          v.buf,
          doc,
          v.parsed,
          u,
          pid,
          rev,
          z.boolean().parse(body.append),
          z.boolean().parse(body.demo),
        )
        uploads.delete(doc)
        return result
      }
      case 'review': {
        const action = z.enum(['decide', 'submit', 'grant', 'approve', 'reject']).parse(body.action)
        check(
          ['grant', 'approve', 'reject'].includes(action) ? u.role === 'review' : u.role === 'sales',
          '本角色没有该操作权限',
          403,
        )
        return db.review(pid, rev, action, short.parse(body.which || ''), short.parse(body.reason || ''), u)
      }
      case 'model': {
        const req = z
          .object({
            task: z.enum(['intent', 'budget', 'audit']),
            text: s.default(''),
            model: short,
            budget: z.number().nonnegative().default(0),
            keep: z.boolean().default(true),
            base: z.boolean().default(true),
          })
          .parse(body)
        try {
          return await modelRequest(
            req.model,
            req.task,
            req.text,
            db.current(pid, rev),
            atlas,
            req.budget,
            req.keep,
            req.base,
          )
        } catch (e) {
          if (e instanceof Failure) throw e
          throw new Failure('本机模型暂不可用，已保留离线规则结果', 503)
        }
      }
      case 'share': {
        const p = db.current(pid, rev)
        check(p.stage === 'approved', '仅能展示当前已核准版本', 403)
        const t = token()
        views.set(t, { expires: Date.now() + 30 * 60000, customer: customerPayload(customerData(p, atlas)) })
        db.log(u.actor, '打开客户展示', pid, rev)
        return { token: t }
      }
      case 'export': {
        const p = db.current(pid, rev),
          format = z.enum(['pdf', 'xlsx', 'docx', 'internal']).parse(body.format)
        check(format === 'internal' || p.stage === 'approved', '客户文件仅允许导出已核准版本', 403)
        let bytes: Buffer
        if (format === 'internal' || format === 'docx') {
          const doc = key.parse(body.file)
          check(
            p.files.some((f) => f.id === doc && f.kind === 'docx'),
            '请先导入 Word 模板',
          )
          bytes = word(p, atlas, doc, db.file(pid, doc, rev), format === 'internal')
        } else {
          const c = customerPayload(customerData(p, atlas))
          bytes = format === 'pdf' ? await pdf(c) : excel(c)
        }
        db.current(pid, rev)
        db.log(u.actor, '导出 ' + format, pid, rev, digest(bytes))
        const ext = format === 'internal' ? 'docx' : format
        res.writeHead(200, {
          'Content-Type': types['.' + ext],
          'Content-Length': bytes.length,
          'Content-Disposition': 'attachment; filename="quote-v' + rev + '.' + ext + '"',
          'Cache-Control': 'no-store',
        })
        res.end(bytes)
        return
      }
      default:
        throw new Failure('无此操作', 404)
    }
  }
  function auth(req: IncomingMessage, op: string) {
    const h = req.headers.authorization || ''
    const user = h.startsWith('Bearer ') ? sessions.get(h.slice(7)) : undefined
    check(user, '登录已失效，请重新双击本机启动入口', 401)
    check(Object.hasOwn(acl, op) && acl[op].includes(user.role), '本角色无权执行此操作', 403)
    return user
  }
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'",
    )
    const url = req.url?.split('?')[0] || '/'
    try {
      const host = '127.0.0.1:' + req.socket.localPort
      check(req.headers.host === host && !close, '无效的本机请求', 403)
      check(!req.headers.origin || req.headers.origin === 'http://' + host, '拒绝跨站访问', 403)
      if (url.startsWith('/api/')) {
        check(req.method === 'POST', '仅接收 POST', 405)
        const result = await api(url.slice(5), req, res)
        if (!res.writableEnded) send(res, 200, result)
        return
      }
      check(req.method === 'GET' || req.method === 'HEAD', '方法不受支持', 405)
      const file = url === '/' ? 'index.html' : url.slice(1)
      check(
        /^(?:(?:index|customer)\.html|(?:app|customer)\.(?:js|css)|icon\.svg|type\.woff2|geo\/(?:\d{6}|national|places|relief)\.json)$/.test(
          file,
        ),
        '资源不存在',
        404,
      )
      const full = path.join(publicDir, file),
        gz = existsSync(full + '.gz') && !!req.headers['accept-encoding']?.includes('gzip')
      const target = gz ? full + '.gz' : full
      if (!gz && !existsSync(full) && existsSync(full + '.gz')) {
        const { gunzipSync } = await import('node:zlib')
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(gunzipSync(readFileSync(full + '.gz')))
        return
      }
      check(existsSync(target), '资源不存在', 404)
      if (gz) res.setHeader('Content-Encoding', 'gzip')
      res.writeHead(200, {
        'Content-Type': types[path.extname(file)],
        'Content-Length': statSync(target).size,
        'Cache-Control': file.startsWith('geo/') ? 'private, max-age=3600' : 'no-cache',
        Vary: 'Accept-Encoding',
      })
      if (req.method === 'HEAD') res.end()
      else
        createReadStream(target)
          .on('error', () => res.destroy())
          .pipe(res)
    } catch (e) {
      if (res.headersSent) {
        res.destroy()
        return
      }
      const status = e instanceof Failure ? e.status : e instanceof ZodError ? 422 : 400
      const msg =
        e instanceof ZodError
          ? '请检查输入项 ' +
            e.issues[0].path.join(' / ') +
            ' ' +
            (e.issues[0].code === 'custom' ? e.issues[0].message : '格式或取值范围不正确')
          : e instanceof Failure
            ? e.message
            : e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && !/[\\\/][\w.]+[\\\/]/.test(e.message)
              ? e.message.slice(0, 200)
              : '请求未完成，请检查文件或输入内容'
      send(res, status, { error: msg })
    }
  })
  server.requestTimeout = 60000
  server.headersTimeout = 10000
  server.once('close', () => {
    clearInterval(timer)
    db.close()
  })
  return { server, db, ticket, control }
}
