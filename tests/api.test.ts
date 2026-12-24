import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { once } from 'node:events'
import { createApp } from '../server/api'
import { openPackage, readWorkbook } from '../server/ooxml'
import { type Role } from '../core/schema'
import { calculate } from '../core/pricing'
import { audit } from '../core/review'
import { available, modelRequest } from '../server/model'
import { customerData } from '../core/customer'

test('本机鉴权、不可变核准、重启、业务费表隔离和客户输出', async (t) => {
  fs.mkdirSync('.local', { recursive: true })
  const dir = fs.mkdtempSync('.local/api-')
  let app = createApp('./public', dir),
    origin = ''
  async function start() {
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    origin = 'http://127.0.0.1:' + (app.server.address() as any).port
  }
  async function stop() {
    app.server.close()
    app.server.closeAllConnections()
    await once(app.server, 'close')
  }
  t.after(async () => {
    if (app.server.listening) await stop()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  await start()
  async function call(
    path: string,
    body: any,
    key = '',
    code = 200,
    headers: Record<string, string> = {},
  ): Promise<any> {
    const raw = Buffer.isBuffer(body)
    const r = await fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: {
        'Content-Type': raw ? 'application/octet-stream' : 'application/json',
        Authorization: 'Bearer ' + key,
        ...headers,
      },
      body: raw ? new Uint8Array(body) : JSON.stringify(body),
    })
    if (code !== r.status)
      assert.fail(path + ' expected ' + code + ' got ' + r.status + ' ' + (await r.text()).slice(0, 200))
    return r.headers.get('content-type')?.includes('json')
      ? await r.json()
      : Buffer.from(await r.arrayBuffer())
  }
  const login = async (role: Role) => {
    const ticket = app.ticket(role),
      v = await call('enter', { ticket })
    await call('enter', { ticket }, '', 401)
    return v.auth
  }
  const u = await login('sales'),
    v = await login('review'),
    a = await login('admin')
  await call('index', {}, '', 401)
  await call('index', {}, u, 403, { origin: 'https://example.invalid' })
  await call('_control', { role: 'admin' }, u, 403)
  const index = await call('index', {}, u)
  const p = await call('read', { id: index.projects[0].id }, u)
  const id = p.id,
    ref = { id, rev: p.rev }
  await call('publish', {}, u, 403)
  await call('review', { ...ref, action: 'approve' }, u, 403)
  await call('export', { ...ref, format: 'pdf' }, a, 403)
  await call('save', { ...ref, draft: p.draft, label: '不允许' }, v, 403)
  const view = await call('share', ref, u),
    c = await call('customer', view)
  assert.equal(c.total, 51163200)
  assert.equal(c.items.length, 11)
  assert.doesNotMatch(
    JSON.stringify(c),
    /baseline|policy|ref"|grant|trace|market|offer|source|approval|内部|底价|基线|特批|审批/i,
  )
  await call('index', {}, view.token, 401)
  const f = await call('export', { ...ref, format: 'xlsx' }, u)
  const sheets = readWorkbook(openPackage(f))
  assert.equal(+sheets[0].data('K15'), 511632)
  assert.equal(Object.keys(openPackage(f)).length, 6)
  const q = await call('export', { ...ref, format: 'pdf' }, u)
  assert.equal(q.subarray(0, 4).toString(), '%PDF')
  const draft = structuredClone(p.draft)
  draft.name = '金额校验'
  draft.lines[1].offer = 250000
  const edit = await call('save', { ...ref, draft, label: '限价' }, u)
  await call('save', { ...ref, draft, label: '旧版覆盖' }, u, 409)
  await call('export', { ...ref, format: 'xlsx' }, u, 409)
  const next = { id, rev: edit.rev }
  await call('export', { ...next, format: 'xlsx' }, u, 403)
  await call('review', { ...next, action: 'submit' }, u, 409)
  await call('review', { ...next, action: 'grant' }, u, 403)
  const granted = await call(
    'review',
    { ...next, action: 'grant', which: draft.lines[1].id, reason: '模拟编号 001' },
    v,
  )
  const submitted = await call('review', { id, rev: granted.rev, action: 'submit' }, u)
  const approved = await call(
    'review',
    { id, rev: submitted.rev, action: 'approve', reason: '模拟审批通过' },
    v,
  )
  assert.equal(approved.stage, 'approved')
  const newC = await call('customer', await call('share', { id, rev: approved.rev }, u))
  assert.equal(newC.items[1].gross, 250000)
  assert.equal(newC.total, customerData(approved, app.db.atlas).total)
  const change = structuredClone(p.book)
  change.name = '新版本 2.0'
  change.policy.markup = 1800
  const published = await call('publish', { id: change.id, book: change, reason: '核价口径调整' }, a)
  draft.bookId = published.id
  const switched = await call('save', { id, rev: approved.rev, draft, label: '切换新费表' }, u)
  assert.equal(
    calculate(switched.draft, switched.book, app.db.atlas, switched.sources, switched.grants).byId[
      draft.lines[1].id
    ].grant,
    null,
  )
  assert.equal((await call('read', ref, u)).book.policy.markup, 1000)
  assert.ok(
    audit(
      switched.draft,
      switched.book,
      app.db.atlas,
      switched.sources,
      switched.grants,
      switched.decisions,
    ).some((i) => i.type.includes('未经核准')),
  )
  await call('upload', Buffer.from('broken'), u, 400, { 'x-file-name': 'invalid.xlsx' })
  await stop()
  app = createApp('./public', dir)
  await start()
  const s = await login('sales')
  await call('index', {}, u, 401)
  assert.deepEqual((await call('read', { id }, s)).draft, switched.draft)
  assert.equal((await call('history', { id }, s)).length, switched.rev)
  console.log('复测', switched.rev, '个版本，跨会话旧令牌已失效')
  if (process.env.TEST_OLLAMA === '1') {
    const models = await available()
    assert.ok(models.length)
    for (const task of ['intent', 'budget', 'audit'] as const) {
      const res = await modelRequest(
        models[0],
        task,
        '把接入郑州总部的 20M 主线升到 100M，许昌除外，备线保持原配置',
        task === 'audit' ? switched : p,
        app.db.atlas,
        41000000,
        true,
        true,
      )
      console.log(models[0], task, res)
    }
  }
})
