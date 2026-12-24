import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import {
  id,
  type Atlas,
  type Project,
  type Book,
  type Snapshot,
  type Line,
  type Stage,
  type Draft,
  type Version,
  type Viewer,
  type ScriptItem,
  type Role,
  type Sources,
  draftSchema,
  bookSchema,
  policy,
  route,
  bw,
} from '../core/schema'
import { calculate, terms } from '../core/pricing'
import { audit } from '../core/review'
import { sampleBook, demoDraft, defaultScripts } from '../core/demo'
import { customerData } from '../core/customer'
import { type Imported } from './importer'
import { wantLines } from '../core/interpret'

export type Actor = { actor: string; role: Role }
export class Failure extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export function check(condition: unknown, reason: string, status = 400): asserts condition {
  if (!condition) throw new Failure(reason, status)
}
const now = () => new Date().toISOString()
export const digest = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
export class Ledger {
  db: DatabaseSync
  constructor(
    dir: string,
    public atlas: Atlas,
  ) {
    mkdirSync(dir, { recursive: true })
    this.db = new DatabaseSync(path.join(dir, 'workspace.sqlite'), { timeout: 4000 })
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
   CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, name TEXT, demo INTEGER, status TEXT, body TEXT, created TEXT);
   CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT, rev INTEGER, stage TEXT, updated TEXT, count INTEGER, demo INTEGER);
   CREATE TABLE IF NOT EXISTS versions (project TEXT, rev INTEGER, at TEXT, actor TEXT, stage TEXT, label TEXT, total INTEGER, pending INTEGER, bookId TEXT REFERENCES books(id), snapshot TEXT, PRIMARY KEY(project,rev));
   CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, project TEXT, rev INTEGER, hash TEXT, name TEXT, kind TEXT, data BLOB, UNIQUE(project,hash));
   CREATE INDEX IF NOT EXISTS filehash ON files(hash);
   CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY, at TEXT, actor TEXT, action TEXT, project TEXT, rev INTEGER, detail TEXT);
   CREATE TABLE IF NOT EXISTS scripts (id TEXT PRIMARY KEY, content TEXT);
   PRAGMA user_version=1;`)
    if (!this.one('SELECT id FROM books LIMIT 1'))
      this.tx(() => {
        this.addBook(sampleBook())
        for (const s of defaultScripts())
          this.run('INSERT INTO scripts VALUES (?,?)', s.id, JSON.stringify(s))
        this.commit(id(), 0, demoDraft(atlas), 'approved', '演示核准样例', '本机样例')
      })
  }
  one(sql: string, ...v: SQLInputValue[]) {
    return this.db.prepare(sql).get(...v)
  }
  all(sql: string, ...v: SQLInputValue[]) {
    return this.db.prepare(sql).all(...v)
  }
  run(sql: string, ...v: SQLInputValue[]) {
    return this.db.prepare(sql).run(...v)
  }
  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const r = fn()
      this.db.exec('COMMIT')
      return r
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  log(actor: string, action: string, project = '', rev = 0, detail = '') {
    this.run(
      'INSERT INTO log(at,actor,action,project,rev,detail) VALUES(?,?,?,?,?,?)',
      now(),
      actor,
      action,
      project,
      rev,
      detail,
    )
  }
  addBook(book: Book) {
    const b = bookSchema.parse(book)
    this.run(
      'INSERT INTO books VALUES (?,?,?,?,?,?)',
      b.id,
      b.name,
      +b.demo,
      b.status,
      JSON.stringify(b),
      b.created,
    )
  }
  book(bid: string): Book {
    const row = this.one('SELECT body FROM books WHERE id=?', bid)
    check(row, '费表不存在', 404)
    return JSON.parse(String(row.body))
  }
  publish(baseId: string, input: Book, who: Actor, reason: string) {
    const old = this.book(baseId)
    check(who.role === 'admin', '仅资费管理员可发布', 403)
    check(reason.trim().length >= 3, '请记录发布依据')
    const next = bookSchema.parse({ ...input, created: now(), id: id(), demo: old.demo, status: 'published' })
    check(next.net.length || next.wan.length, '空费表不能发布')
    check(!next.policy.assumptions, '请先确认税率、加价、折扣与资源单价')
    check(next.name !== old.name, '请为新版本填写独立名称')
    return this.tx(() => {
      this.addBook(next)
      this.log(who.actor, '发布资费', '', 0, old.id + ' → ' + next.id + ' ' + reason)
      return next
    })
  }
  index(actor: Actor): Viewer {
    const projects = this.all('SELECT * FROM projects ORDER BY updated DESC').map((r) => ({
      ...r,
      demo: !!r.demo,
    })) as Viewer['projects']
    const books = this.all('SELECT id,name,demo,status FROM books ORDER BY created DESC').map((r) => ({
      ...r,
      demo: !!r.demo,
    })) as Viewer['books']
    return {
      ...actor,
      projects,
      books,
      scripts: this.all('SELECT content FROM scripts').map((r) => JSON.parse(String(r.content))),
    }
  }
  read(pid: string, rev?: number): Project {
    const row = rev
      ? this.one('SELECT * FROM versions WHERE project=? AND rev=?', pid, rev)
      : this.one('SELECT * FROM versions WHERE project=? ORDER BY rev DESC LIMIT 1', pid)
    check(row, '没有找到方案或指定版本', 404)
    const files = this.all(
      'SELECT id,name,kind FROM files WHERE project=? AND rev<=? ORDER BY rev',
      pid,
      row.rev,
    ) as Project['files']
    return {
      ...JSON.parse(String(row.snapshot)),
      id: pid,
      rev: row.rev,
      stage: row.stage,
      updated: row.at,
      approvedAt: row.stage === 'approved' ? row.at : undefined,
      book: this.book(String(row.bookId)),
      files,
    }
  }
  current(pid: string, rev: number) {
    const p = this.read(pid)
    check(p.rev === rev, '已有较新版本，请重新载入后核对。当前改动未覆盖服务器数据。', 409)
    return p
  }
  history(pid: string) {
    return this.all(
      'SELECT rev,at,actor,label,stage,total,pending,bookId FROM versions WHERE project=? ORDER BY rev DESC',
      pid,
    ) as unknown as Version[]
  }
  commit(pid: string, rev: number, state: Snapshot, stage: Stage, label: string, actor: string): Project {
    const { sources, decisions, grants } = state,
      draft = draftSchema.parse(state.draft),
      book = this.book(draft.bookId)
    const current = this.one('SELECT rev FROM projects WHERE id=?', pid)
    check((current?.rev ?? 0) === rev, '另一窗口已保存，请刷新后再操作', 409)
    for (const l of draft.lines) {
      check((!l.a || this.atlas[l.a]) && (!l.b || this.atlas[l.b]), '地点编号无效')
      check(
        (!l.origin || Object.hasOwn(sources, l.origin)) && l.links.every((i) => Object.hasOwn(sources, i)),
        '来源与此方案不匹配',
      )
    }
    const cal = calculate(draft, book, this.atlas, sources, grants)
    const t = now(),
      v = rev + 1
    this.run(
      'INSERT INTO versions VALUES(?,?,?,?,?,?,?,?,?,?)',
      pid,
      v,
      t,
      actor,
      stage,
      label,
      cal.total,
      cal.unresolved,
      draft.bookId,
      JSON.stringify({ draft, sources, decisions, grants }),
    )
    this.run(
      'INSERT OR REPLACE INTO projects VALUES (?,?,?,?,?,?,?)',
      pid,
      draft.name,
      v,
      stage,
      t,
      draft.lines.length,
      +book.demo,
    )
    this.log(actor, label, pid, v, book.id)
    return this.read(pid, v)
  }
  create(name: string, kind: 'empty' | 'large' | 'demo', bookId: string, who: Actor) {
    const source =
      kind === 'empty'
        ? { draft: { name, lines: [], bookId, months: 12 }, sources: {}, grants: {}, decisions: {} }
        : demoDraft(this.atlas, kind === 'large')
    if (name) source.draft.name = name
    return this.tx(() => this.commit(id(), 0, source, 'draft', '新建方案', who.actor))
  }
  save(pid: string, rev: number, input: Draft, label: string, who: Actor) {
    const p = this.current(pid, rev),
      draft = draftSchema.parse(input)
    const next = this.book(draft.bookId)
    check(
      next.demo === p.book.demo || (!p.draft.lines.length && !p.files.length),
      '虚构与业务费表不得混用，请另建方案',
    )
    const original = new Map(p.draft.lines.map((l) => [l.id, l]))
    for (const l of draft.lines) {
      const old = original.get(l.id)
      if (old?.origin) check(old.origin === l.origin, '已登记的原始来源不能替换')
      if (!l.origin) {
        const uid = l.id
        check(!['__proto__', 'constructor', 'prototype'].includes(uid), '无效的线路标识')
        if (!Object.hasOwn(p.sources, uid))
          p.sources[uid] = {
            id: uid,
            line: { ...l, origin: uid },
            tag: 'manual',
            raw: route(l, this.atlas) + ' ' + bw(l.speed),
            where: '手工添加 · V' + (rev + 1),
          }
        l.origin = uid
      }
    }
    return this.tx(() => this.commit(pid, rev, { ...p, draft }, 'draft', label, who.actor))
  }
  fromText(pid: string, rev: number, text: string, who: Actor) {
    const p = this.current(pid, rev),
      add = wantLines(text, this.atlas)
    check(add.lines.length, '没有识别出可添加的需求')
    p.draft.lines.push(...add.lines)
    Object.assign(p.sources, add.sources)
    return this.tx(() => this.commit(pid, rev, p, 'draft', '录入客户描述', who.actor))
  }
  duplicate(hash: string, pid?: string) {
    return pid
      ? this.one('SELECT project FROM files WHERE hash=? AND project=?', hash, pid)
      : this.one('SELECT project FROM files WHERE hash=? ORDER BY rev DESC LIMIT 1', hash)
  }
  import(
    name: string,
    data: Buffer,
    docId: string,
    parsed: Imported,
    who: Actor,
    pid: string,
    rev: number,
    append: boolean,
    asDemo: boolean,
  ) {
    const hash = digest(data),
      repeated = this.duplicate(hash, append ? pid : undefined)
    if (repeated) return { project: this.read(String(repeated.project)), duplicate: true }
    const old = this.current(pid, rev)
    return this.tx(() => {
      let bid = old.book.id
      if (parsed.book) {
        check(!append || !old.book.demo, '业务资费不能附加到虚构样例，请导入为独立项目')
        parsed.book.name =
          '导入资费 ' +
          new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }) +
          ' · ' +
          parsed.book.id.slice(0, 4)
        this.addBook(parsed.book)
        bid = parsed.book.id
      } else if (old.book.demo && !asDemo) {
        check(!append, '真实询价请新建业务项目，不能叠加演示价格')
        const active = this.one(
          "SELECT id FROM books WHERE demo=0 ORDER BY (status='published') DESC,created DESC LIMIT 1",
        )
        if (active) bid = String(active.id)
        else {
          bid = id()
          this.addBook({
            id: bid,
            name: '待导入业务费表',
            demo: false,
            status: 'draft',
            notes: [],
            net: [],
            wan: [],
            policy: {
              ...policy,
              ip4: null,
              ip6: { '/64': null, '/60': null, '/56': null, '/52': null, '/58': null },
            },
            created: now(),
          })
        }
      }
      const plan = append
        ? old
        : {
            draft: { name: parsed.title, lines: [] as Line[], bookId: bid, months: 12 },
            sources: {} as Sources,
            decisions: {},
            grants: {},
          }
      plan.draft.bookId = bid
      plan.draft.lines.push(...parsed.lines)
      Object.assign(plan.sources, parsed.sources)
      const target = append ? pid : id(),
        last = append ? rev : 0
      this.run(
        'INSERT INTO files VALUES(?,?,?,?,?,?,?)',
        docId,
        target,
        last + 1,
        hash,
        name.replace(/[\u0000-\u001f/\\]/g, '').slice(0, 100),
        parsed.kind,
        data,
      )
      const project = this.commit(target, last, plan, 'draft', '导入 ' + parsed.kind.toUpperCase(), who.actor)
      return { project, duplicate: false }
    })
  }
  file(pid: string, docId: string, rev: number) {
    const v = this.one('SELECT data FROM files WHERE id=? AND project=? AND rev<=?', docId, pid, rev)
    check(v, '本版本未包含该文件', 404)
    return Buffer.from(v.data as Uint8Array)
  }
  restore(pid: string, rev: number, old: number, who: Actor) {
    this.current(pid, rev)
    const p = this.read(pid, old)
    return this.tx(() =>
      this.commit(
        pid,
        rev,
        { draft: p.draft, sources: p.sources, decisions: {}, grants: {} },
        'draft',
        '从 V' + old + ' 恢复',
        who.actor,
      ),
    )
  }
  review(pid: string, rev: number, op: string, which: string, reason: string, who: Actor) {
    const p = this.current(pid, rev)
    const issues = audit(p.draft, p.book, this.atlas, p.sources, p.grants, p.decisions).filter(
      (i) => !i.resolved,
    )
    let stage: Stage = 'draft',
      label = ''
    if (op === 'decide') {
      const issue = issues.find((i) => i.id === which)
      check(issue && !issue.hard, '该问题需修改数据或取得特批')
      check(reason.trim().length >= 4, '请提供裁决依据，至少四个字')
      p.decisions[issue.id] = { reason, by: who.actor, key: issue.key, at: now() }
      label = '复核 · ' + issue.type
    } else if (op === 'grant') {
      check(who.role === 'review', '仅审批员可登记逐项特价', 403)
      const l = p.draft.lines.find((l) => l.id === which)
      check(l && l.offer != null, '请先由销售填写拟成交价')
      check(reason.trim().length >= 4, '须填写授权编号或依据')
      p.grants[which] = {
        ref: reason,
        at: now(),
        price: l.offer,
        by: who.actor,
        fingerprint: terms(l, p.book, p.draft.months),
      }
      label = '模拟特价授权 · ' + reason
    } else if (op === 'submit' || op === 'approve') {
      check(!issues.length, '有 ' + issues.length + ' 项未复核，无法提交或核准', 409)
      check(p.stage === (op === 'submit' ? 'draft' : 'pending'), '请检查提交状态', 409)
      if (op === 'approve') {
        check(who.role === 'review', '审批员权限不足', 403)
        check(reason.trim().length >= 4, '请登记核准依据')
      }
      stage = op === 'submit' ? 'pending' : 'approved'
      customerData({ ...p, stage: 'approved' }, this.atlas)
      label = stage === 'pending' ? '提交复核' : '模拟核准 · ' + reason
    } else if (op === 'reject') {
      check(p.stage === 'pending' && reason.length >= 4, '请填写退回原因')
      label = '退回 · ' + reason
    } else throw new Failure('未知操作')
    return this.tx(() => this.commit(pid, rev, p, stage, label, who.actor))
  }
  script(item: ScriptItem, who: Actor) {
    this.run('INSERT OR REPLACE INTO scripts VALUES (?,?)', item.id, JSON.stringify(item))
    this.log(who.actor, '更新话术')
    return this.index(who).scripts
  }
  close() {
    this.db.close()
  }
}
