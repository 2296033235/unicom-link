import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
const standalone = !!process.env.PACK_ROOT
const root = path.resolve(process.env.PACK_ROOT || '.'),
  bin = standalone ? path.join(root, 'runtime/node.exe') : process.execPath
const run = path.resolve('.local', process.env.RUN_NAME || 'ui')
fs.mkdirSync(run, { recursive: true })
const store = standalone ? path.join(root, 'data') : fs.mkdtempSync(path.join(run, 'data-'))
const device = path.join(store, 'device.json')
assert.ok(!fs.existsSync(device), 'only use a fresh test directory')
const checkpoints = [],
  outbound = [],
  errors = []
let origin,
  control,
  proc,
  browser,
  context,
  p,
  runStarted = performance.now()
function log(title, more = {}) {
  const t = { title, ms: Math.round(performance.now() - runStarted), ...more }
  checkpoints.push(t)
  console.log(JSON.stringify(t))
  runStarted = performance.now()
}
async function start() {
  const env = { ...process.env, LINK_DATA: store, LINK_PORT: '0', LINK_HEADLESS: '1' }
  if (standalone) {
    const launcher = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', '启动联通智链.cmd'], {
      cwd: root,
      env,
      windowsHide: true,
      stdio: 'ignore',
    })
    const [code] = await once(launcher, 'exit')
    assert.equal(code, 0, 'one-click launcher')
  } else {
    proc = spawn(bin, ['dist/service.cjs', '--headless'], { cwd: root, env, windowsHide: true })
    proc.stderr.on('data', (chunk) => console.log(String(chunk).slice(-600)))
  }
  for (let i = 0; i < 100 && !fs.existsSync(device); i++) await delay(100)
  if (!fs.existsSync(device)) throw Error('服务未启动')
  const meta = JSON.parse(fs.readFileSync(device, 'utf8'))
  origin = 'http://127.0.0.1:' + meta.port
  control = meta.control
}
async function command(data) {
  const r = await fetch(origin + '/api/_control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + control },
    body: JSON.stringify(data),
  })
  assert.equal(r.status, 200)
  return r.json()
}
async function stop() {
  if (!control) return
  await command({ stop: true })
  for (let n = 0; n < 70 && fs.existsSync(device); n++) await delay(70)
  assert.ok(!fs.existsSync(device), 'local service stopped')
  control = ''
}
async function open(role = 'sales', size = { width: 1440, height: 900 }) {
  const next = await context.newPage()
  await next.setViewportSize(size)
  const code = (await command({ role })).ticket
  await next.goto(origin + '/#' + code, { waitUntil: 'networkidle' })
  await next.locator('.workspace').waitFor()
  return next
}
const button = (title, q = p) => q.getByRole('button', { name: title, exact: true }).first()
const click = async (title, q = p) => button(title, q).click()
const txt = async (title, q = p) => q.getByText(title, { exact: true }).first().click()
const close = async (q = p) => {
  await q.keyboard.press('Escape')
  await q.locator('dialog').waitFor({ state: 'hidden' })
}
const full = async (q = p) => (await q.locator('body').innerText()).replace(/\s+/g, ' ')
const total = async (q = p) =>
  Number((await q.locator('.bottom-total strong').innerText()).replace(/[^0-9.]/g, ''))
async function shot(name, q = p, ms = 410) {
  await q.waitForTimeout(ms)
  await q.screenshot({ path: path.join(run, name + '.png') })
}
async function settled(q = p) {
  await q.waitForTimeout(130)
  await q.locator('.status').filter({ hasText: '已保存' }).first().waitFor({ state: 'attached' })
  assert.equal(await q.locator('.failure').count(), 0, 'no lost update')
}
async function download(match, to, q = p) {
  const result = q.waitForEvent('download', { timeout: 17000 })
  await q.locator('dialog .projects button').filter({ hasText: match }).first().click()
  const file = await result
  await file.saveAs(path.join(run, to))
  return fs.statSync(path.join(run, to)).size
}
async function upload(file, name) {
  await click('方案设计')
  await txt('导入需求')
  await p.locator('input[type=file]').setInputFiles(file)
  await p.locator('.sample-list').waitFor()
  if (name) await shot(name + '-preview')
  const count = await p.locator('.sample-list>div').count()
  await p.locator('dialog footer .red').click()
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await settled()
  return count
}
async function detectOutflow(name, q = p) {
  const overflow = await q.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        'dialog[open] .sheet-inside,dialog[open] .sheet-body,.workspace,.topbar,.foot,.map-box,.sidebar,.budget-result,.board,.form-grid,.smart-field',
      ),
    )
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 3)
      .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
  )
  assert.deepEqual(overflow, [], name + ' horizontal viewport overflow')
}
async function movement(key) {
  await p.evaluate(() => {
    let last = performance.now()
    window.t = []
    window.measure = true
    function tick(at) {
      if (!window.measure) return
      window.t.push(at - last)
      last = at
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await p.mouse.move(750, 287)
  await p.mouse.down()
  for (let i = 1; i <= 48; i++)
    await p.mouse.move(750 + Math.sin((i * Math.PI) / 24) * 115, 287 + Math.cos((i * Math.PI) / 24) * 54)
  await p.mouse.up()
  const timings = await p.evaluate(() => {
    window.measure = false
    const a = window.t.slice(2).sort((x, y) => x - y)
    return {
      frames: a.length,
      median: +a[Math.floor(a.length * 0.5)].toFixed(2),
      p95: +a[Math.floor(a.length * 0.95)].toFixed(2),
    }
  })
  await click('回到全国')
  await p.waitForTimeout(590)
  log('拖动帧间隔 ' + key, timings)
}
async function baseline() {
  assert.equal(await total(), 511632)
  await shot('01-workspace')
  log('离线工作台启动与首屏', { sum: await total() })
  await movement('15 条')
  const win = context.waitForEvent('page')
  await click('客户展示')
  const customer = await win
  await customer.locator('tbody tr').first().waitFor()
  assert.equal(await customer.locator('tbody tr').count(), 11)
  assert.equal(await customer.evaluate(() => sessionStorage.getItem('local-session')), null)
  assert.equal(await customer.evaluate(() => !!window.opener), false)
  assert.doesNotMatch(await full(customer), /基线|审批|底价|内部|批复|销售|授权|备注|政策/)
  await shot('02-customer', customer)
  await customer.close()
  await click('导出报价')
  await shot('03-delivery')
  const bytes = await download('Excel 报价', 'client.xlsx')
  const pdf = await download('PDF 报价', 'client.pdf')
  await close()
  log('客户展示凭证隔离、客户版 Excel 与 PDF 下载', { bytes, pdf })
}
async function interactive() {
  const smart = p.locator('#smart-input')
  await smart.fill('把接入郑州总部的 20M 主线升到 100M，许昌除外，备线保持原配置，算一下全年多花多少钱')
  await smart.press('Enter')
  const preview = p.locator('.change')
  await preview.waitFor()
  assert.equal(await p.locator('.change-item').count(), 4)
  assert.match(await preview.innerText(), /171,864/)
  assert.doesNotMatch(await p.locator('.change-rows').innerText(), /许昌/)
  await shot('04-command', p, 900)
  await txt('取消')
  assert.equal(await total(), 511632)
  await smart.press('Enter')
  await txt('确认应用')
  await settled()
  assert.equal(await total(), 683496)
  await click('版本历史')
  await shot('05-history')
  await close()
  await click('撤销上次修改 Ctrl+Z')
  await settled()
  assert.equal(await total(), 511632)
  await click('预算推演')
  const amount = p.locator('dialog .money input')
  await amount.fill('410000')
  const count = await p.locator('.scenario-list button').count()
  assert.ok(count >= 2)
  await shot('06-budget')
  await amount.fill('150000')
  assert.match(await full(), /无解/)
  assert.equal(await button('在地图上预览').isDisabled(), true)
  await shot('07-shortfall')
  await close()
  assert.equal(await total(), 511632)
  await click('销售话术')
  await p.locator('.mini-search input').fill('续约')
  assert.equal(await p.locator('.script-grid article').count(), 1)
  await click('编辑')
  await p.locator('dialog textarea').fill('保留{方案}原线路，核对{月数}个月的续约费用。')
  await click('保存话术')
  await p.locator('.script-grid article').first().waitFor()
  await click('收藏')
  await click('仅收藏')
  await p
    .getByText(/保留星瀚科技/)
    .first()
    .waitFor()
  await click('复制')
  assert.match(await p.evaluate(() => navigator.clipboard.readText()), /12个月/)
  await close()
  log('批量调档、排除、取消、撤销、预算有解与无解、话术', { changed: 4, plans: count, delta: 171864 })
}
async function wordRoundTrip() {
  const n = await upload(path.join(root, 'samples/虚构询价.docx'), '08-sample')
  assert.equal(n, 3)
  assert.equal(await total(), 152460)
  await click('智能审单')
  await click('提交核准')
  await p.getByText('等待审批员核准', { exact: true }).waitFor()
  const reviewer = await open('review')
  await click('智能审单', reviewer)
  await click('核准版本', reviewer)
  await reviewer.locator('dialog textarea').fill('模拟复核编号 QA-317')
  await reviewer.locator('dialog footer .red').click()
  await reviewer.locator('dialog').waitFor({ state: 'hidden' })
  await reviewer.close()
  await click('重新检查')
  await button('导出已核准版本').waitFor()
  await click('导出已核准版本')
  await download('客户版 Word', 'public.docx')
  await download('原格式回填副本', 'review.docx')
  await close()
  log('独立销售和审批会话完成虚构 Word 询价，回填与客户文件均下载', { sum: await total() })
}
async function excelFlow() {
  const file = path.join(root, 'samples/虚构组网.xlsx')
  const count = await upload(file, '09-xlsx')
  assert.equal(count, 8)
  assert.equal(await total(), 166320)
  await click('报价明细')
  await p.getByRole('radio', { name: '选择50M' }).check()
  await settled()
  const selected = await total()
  assert.equal(selected, 211464)
  await p.locator('.data .link.mini').first().click()
  await shot('10-choice')
  await click('同时采购')
  await click('应用计价方式')
  await settled()
  assert.equal(await total(), 298188)
  await click('方案设计')
  await upload(file)
  assert.equal(await total(), 298188)
  assert.equal(await p.locator('.line-main').count(), 8)
  await shot('11-multi')
  log('Excel 多档比选切换为并购与幂等导入', { choice: selected, all: await total() })
}
async function maps() {
  await click('方案设计')
  await click('切换或新建项目')
  await click('新建方案')
  await p.locator('.menu-list button').filter({ hasText: '百线压力样例' }).click()
  await click('创建方案')
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await settled()
  const rows = await p.locator('.line-main').count()
  assert.equal(rows, 116)
  await shot('12-hundred')
  await movement('120 条')
  await p.locator('.line-main').filter({ hasText: '许昌' }).first().click()
  await txt('定位')
  await shot('13-route', p, 1300)
  const timings = []
  for (const [x, y, speed] of [
    [843, 394, '50M'],
    [858, 490, '100M'],
    [841, 322, '20M'],
  ]) {
    const t = performance.now()
    await p.mouse.click(x, y)
    await p
      .locator('.line-box.sel .band')
      .filter({ hasText: new RegExp('^' + speed + '$') })
      .waitFor()
    timings.push(Math.round(performance.now() - t))
  }
  await p.mouse.click(880, 439)
  await p.waitForTimeout(130)
  assert.equal(await p.locator('.line-box.sel .band').innerText(), '20M')
  await p.mouse.move(700, 430)
  await p.mouse.down()
  await p.mouse.move(751, 471, { steps: 6 })
  await p.mouse.up()
  await p.mouse.wheel(0, -150)
  await p.waitForTimeout(400)
  await shot('13-drag', p, 50)
  log('地图直接点击三个重叠标签与弧线，拖动和缩放', { timings })
  const search = p.locator('#place-search')
  await search.fill('鼓楼区')
  const hits = await p.locator('.place-results button').count()
  assert.ok(hits >= 3)
  await shot('14-places')
  await p.locator('.place-results button').filter({ hasText: '开封' }).click()
  await p.locator('.place-card').waitFor()
  await shot('14-district', p, 1200)
  await click('关闭地点')
  await search.fill('信义区')
  assert.ok((await p.locator('.place-results button').count()) >= 2)
  await p.locator('.place-results button').filter({ hasText: '台北' }).first().click()
  await p.locator('.place-card').waitFor()
  await shot('14-island', p, 1150)
  assert.match(await p.locator('.place-card').innerText(), /台北市/)
  await click('关闭地点')
  await click('图层')
  await p.locator('.layer-card label').filter({ hasText: '已有服务' }).click()
  await p.locator('.layer-card input[type=range]').press('End')
  await click('图层')
  await click('回到全国')
  await p.waitForTimeout(620)
  const before = await total()
  await p.locator('.line-main').filter({ hasText: '许昌' }).first().click()
  if (!(await p.locator('.chips').count()))
    await p.locator('.line-main').filter({ hasText: '许昌' }).first().click()
  await p.locator('.chips button').filter({ hasText: '50M' }).click()
  await settled()
  assert.notEqual(await total(), before)
  log('120 条压力样例、区县检索、图层切换、带宽同步', { planned: rows, hits })
}
async function responsive() {
  for (const [width, height] of [
    [1280, 720],
    [390, 844],
    [1024, 768],
    [1920, 1080],
  ]) {
    await p.setViewportSize({ width, height })
    await shot('viewport-' + width)
    await detectOutflow('map ' + width)
    if (width < 880) await p.locator('.mobile-drawer').click()
    await click('新增线路')
    await detectOutflow('add ' + width)
    await close()
    if (width < 880) await p.keyboard.press('Escape')
    await click('预算推演')
    await detectOutflow('budget ' + width)
    await close()
    await click('报价明细')
    await detectOutflow('quote ' + width)
    await click('方案设计')
  }
  await p.setViewportSize({ width: 1440, height: 900 })
  log('4 种视口检查')
}
try {
  await start()
  browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: ['--disable-background-networking', '--no-first-run'],
  })
  context = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
    acceptDownloads: true,
    locale: 'zh-CN',
    serviceWorkers: 'block',
  })
  context.setDefaultTimeout(7800)
  context.on('page', (page) => {
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log('page exception', e.message)
    })
  })
  await context.route('**/*', (r) => {
    const url = r.request().url()
    if (url.startsWith(origin + '/') || url.startsWith('blob:') || url.startsWith('data:'))
      return r.continue()
    outbound.push(new URL(url).hostname)
    return r.abort()
  })
  p = await open()
  if (process.env.EXTENDED) await extended()
  if (!process.env.MAP_ONLY && process.env.FOCUS !== 'extended') {
    await baseline()
    await responsive()
    await interactive()
    await wordRoundTrip()
    await excelFlow()

  }
  if (process.env.FOCUS !== 'extended') await maps()
  const last = await total()
  await p.close()
  await stop()
  await start()
  p = await open()
  assert.equal(await total(), last)
  assert.deepEqual(errors, [])
  assert.deepEqual(outbound, [])
  log('重启后金额一致，无外网请求与页面异常', { last })
  fs.writeFileSync(
    path.join(run, 'record.json'),
    JSON.stringify({ browser: browser.version(), outbound, errors, checkpoints }, null, 2),
  )
} catch (e) {
  if (p && !p.isClosed()) {
    await shot('failure', p, 50).catch(() => {})
    console.error((await full()).slice(-920))
  }
  throw e
} finally {
  if (browser) await browser.close()
  await stop().catch(() => {})
}

async function extended() {
  await click('切换或新建项目')
  await click('新建方案')
  await p.locator('dialog input').first().fill('青禾快运 · 试算')
  await click('创建方案')
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await settled()
  const search = p.locator('#place-search')
  await search.fill('郑州')
  await p.locator('.place-results button').first().click()
  await click('设为起点')
  await search.fill('许昌')
  await p.locator('.place-results button').first().click()
  await p.locator('.line-form').waitFor()
  assert.match(await p.locator('.live-price').innerText(), /2,079/)
  await click('保存并继续')
  await settled()
  assert.equal(await total(), 24948)
  await click('保存并继续')
  await settled()
  assert.equal(await total(), 70092)
  await click('加入线路')
  await settled()
  assert.equal(await total(), 131868)
  assert.equal(await p.locator('.line-main').count(), 3)
  await p.locator('.line-main').first().click()
  if (!(await p.locator('.line-quick').count())) await p.locator('.line-main').first().click()
  await txt('删除')
  await click('确认移除')
  await settled()
  assert.equal(await total(), 106920)
  await click('智能审单')
  assert.equal(await p.locator('.issue').filter({ hasText: '原始需求漏项' }).count(), 1)
  await click('恢复漏项')
  await settled()
  assert.equal(await total(), 131868)
  assert.equal(await p.locator('.issue').count(), 0)
  log('从空白地图选点，连续添加同路由 20/50/100M，删除与恢复')
  await click('方案设计')
  await p.locator('.line-main').first().click()
  await txt('详细配置')
  const quantity = p.locator('.field').filter({ hasText: '数量' }).first().locator('input')
  await quantity.fill('2')
  await click('保存配置')
  await settled()
  const mergedTotal = await total()
  await txt('详细配置')
  await click('拆分与合并')
  await click('拆出一行')
  await settled()
  assert.equal(await total(), mergedTotal)
  assert.equal(await p.locator('.line-main').count(), 4)
  await txt('详细配置')
  await click('拆分与合并')
  await click('合并数量')
  await settled()
  assert.equal(await total(), mergedTotal)
  assert.equal(await p.locator('.line-main').count(), 3)
  await txt('详细配置')
  await p.locator('.line-form .money input').first().fill('800')
  await click('保存配置')
  await settled()
  await click('智能审单')
  assert.ok(await p.locator('.issue').filter({ hasText: '未经核准的价格' }).count())
  await shot('21-discount')
  const review = await open('review')
  await click('智能审单', review)
  await review.locator('.notice button').filter({ hasText: '登记' }).first().click()
  await review.locator('dialog textarea').fill('模拟省分特价文件 DEMO-9')
  await review.locator('dialog footer .red').click()
  await review.locator('dialog').waitFor({ state: 'hidden' })
  await review.close()
  await click('重新检查')
  await settled()
  assert.equal(await p.locator('.issue').filter({ hasText: '未经核准的价格' }).count(), 0)
  if (await p.locator('.issue').count()) {
    await click('记录裁决')
    await p.locator('dialog textarea').fill('客户已确认需要两条相同线路')
    await p.locator('dialog footer .red').click()
    await p.locator('dialog').waitFor({ state: 'hidden' })
  }
  await button('提交核准').waitFor()
  await click('方案设计')
  const admin = await open('admin')
  await click('维护资费版本', admin)
  await click('修订并留版', admin)
  await admin
    .locator('.field')
    .filter({ hasText: '新版本名称' })
    .first()
    .locator('input')
    .fill('青禾演示 · 第二版')
  await admin
    .locator('.field')
    .filter({ hasText: '变更依据' })
    .first()
    .locator('input')
    .fill('演练费表修订与回溯')
  await admin.locator('.field').filter({ hasText: '推荐加价率' }).first().locator('input').fill('18')
  await shot('22-bookrev', admin)
  await click('发布新版本', admin)
  await admin.locator('dialog .book-picker select:not([disabled])').waitFor()
  await close(admin)
  await admin.close()
  const before = await total()
  await txt('资费表')
  const picker = p.locator('dialog .book-picker select')
  await picker.locator('option').filter({ hasText: '青禾演示' }).waitFor({ state: 'attached' })
  await picker.selectOption({ index: 0 })
  await click('切换并复算')
  await settled()
  assert.notEqual(await total(), before)
  await click('智能审单')
  assert.ok(await p.locator('.issue').filter({ hasText: '未经核准的价格' }).count())
  await click('版本历史')
  await shot('23-version-recalc')
  await close()
  log('拆分合并、逐项特价、裁决、管理员发布与切换后重审', { before, after: await total() })
  await click('方案设计')
  await click('导入需求')
  await click('用文字描述')
  await p
    .locator('dialog textarea')
    .fill('武汉总部，上海30M、成都40M，北京备线10M。武汉至南京主线 100M，备线 20M。')
  await shot('24-language')
  await p.locator('dialog footer .red').click()
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await settled()
  assert.equal(await p.locator('.line-main').count(), 8)
  await click('报价明细')
  assert.match(await full(), /待询价/)
  await click('方案设计')
  await click('切换或新建项目')
  await p.locator('.projects button').filter({ hasText: '星瀚科技' }).first().click()
  await p.locator('dialog').waitFor({ state: 'hidden' })
  await settled()
  assert.equal(await total(), 511632)
  const existing = p.locator('.tabs-line button').last()
  await existing.click()
  await p.locator('.line-main').first().click()
  assert.equal(await total(), 511632)
  await click('确认加入方案')
  await settled()
  assert.ok((await total()) > 511632)
  await click('撤销上次修改 Ctrl+Z')
  await settled()
  assert.equal(await total(), 511632)
  await p.locator('.tabs-line button').first().click()
  log('自由文本导入、无价线路、已有服务加入与撤销')
}
