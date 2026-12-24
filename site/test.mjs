import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const live = !!process.env.PUBLIC_URL
const output = live ? '.local/live' : '.local/web'
fs.mkdirSync(output, { recursive: true })
const mime = {
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json',
  '.mp4': 'video/mp4',
  '.vtt': 'text/vtt',
}
const server = createServer((req, res) => {
  const base = path.resolve('docs') + path.sep
  let file = new URL(req.url, 'http://localhost').pathname
  if (!file.startsWith('/unicom-link/')) return res.writeHead(404).end()
  file = decodeURIComponent(file.slice('/unicom-link/'.length))
  const name = path.resolve(base, file.endsWith('/') || !file ? file + 'index.html' : file)
  if (!name.startsWith(base) || !fs.existsSync(name) || !fs.statSync(name).isFile())
    return res.writeHead(404).end()
  const length = fs.statSync(name).size
  const headers = {
    'Content-Type': mime[path.extname(name)] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
  }
  const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
  const start = Number(range?.[1] || 0),
    end = Math.min(Number(range?.[2] || length - 1), length - 1)
  if (start > end || start < 0) return res.writeHead(416).end()
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${length}`
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 })
  if (req.method === 'HEAD') return res.end()
  const stream = fs.createReadStream(name, { start, end })
  res.on('close', () => stream.destroy())
  stream.on('error', () => res.destroy()).pipe(res)
})
if (!live) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
}
const base = process.env.PUBLIC_URL || 'http://127.0.0.1:' + server.address().port + '/unicom-link/'
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
const errors = []
let p
try {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    const mobile = width < 700
    const context = await browser.newContext({
      viewport: { width, height },
      locale: 'zh-CN',
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: mobile ? 'reduce' : 'no-preference',
    })
    p = await context.newPage()
    p.setDefaultTimeout(live ? 60000 : 14000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push([r.status(), r.url()])
    })
    p.on('console', (m) => {
      if (m.type() === 'error') console.warn('console', m.text().slice(0, 130))
    })
    const shot = async (name) => p.screenshot({ path: output + '/' + name + width + '.png', fullPage: true })
    const click = async (name) => p.getByRole('button', { name, exact: true }).click()
    const current = async () => Number((await p.locator('.tp-head .flip').innerText()).replaceAll(',', ''))
    const check = async (n) => assert.equal(await current(), n)
    const fit = async () =>
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await p.goto(base, { waitUntil: 'load' })
    await p.evaluate(() => document.fonts.ready)
    await p.waitForTimeout(790)
    await fit()
    await shot('home')
    assert.equal(
      await p.evaluate(async () => {
        const im = new Image()
        im.src = document.querySelector('#film').poster
        await im.decode()
        return im.naturalWidth
      }),
      1672,
    )
    await p.locator('#play').click()
    await p.waitForFunction(() => document.querySelector('video').currentTime > 0.2)
    assert.equal(await p.locator('video').evaluate((v) => v.duration), 104)
    assert.equal(await p.locator('video').evaluate((v) => v.videoWidth), 1920)
    await p.locator('video').evaluate((v) => {
      v.textTracks[0].mode = 'hidden'
    })
    await p.waitForFunction(() => document.querySelector('video').textTracks[0].cues?.length === 42)
    for (const t of [15, 34, 67, 94, 0]) {
      await p.locator('[data-start="' + t + '"]').click()
      await p.waitForFunction((sec) => {
        const v = document.querySelector('video')
        return v.readyState >= 2 && !v.seeking && !v.paused && v.currentTime >= sec && v.currentTime < sec + 3
      }, t)
    }
    await p.locator('video').evaluate((v) => v.pause())
    console.log(width, 'film 104 s, 1080p, 42 subtitles, 5 chapters')
    await p.locator('.try').click()
    await p.waitForURL('**/try/')
    await p.locator('.trial-head').waitFor()
    await p.waitForFunction(() => {
      const cv = document.querySelector('.geo-bg')
      if (!cv || !cv.width) return false
      const c = cv.getContext('2d')
      const arr = c.getImageData(0, 0, cv.width, cv.height).data
      let filled = 0
      for (let n = 3; n < arr.length; n += 128) {
        if (arr[n] !== 0) filled++
      }
      return filled > 200
    })
    await p.waitForTimeout(730)
    await fit()
    await shot('trial')
    assert.equal(await p.locator('.map-error').count(), 0)
    assert.equal(await p.locator('.trial-list button').count(), 11)
    await check(511632)
    await click('主线升档')
    await check(683496)
    assert.equal(await p.locator('.trial-list button.updated').count(), 4)
    await click('撤销刚才的修改')
    await check(511632)
    await click('一句话改带宽')
    await click('预览差价')
    await p.getByText('将调整 4 条线路').waitFor()
    assert.match(await p.locator('dialog').innerText(), /171,864/)
    await p.waitForTimeout(470)
    await shot('preview')
    await click('返回修改')
    await p.keyboard.press('Escape')
    await check(511632)
    await click('一句话改带宽')
    await click('预览差价')
    await click('确认应用')
    await check(683496)
    await click('原方案')
    await click('预算推演')
    await p.waitForTimeout(470)
    await shot('budget')
    assert.match(await p.locator('.scenario-list .chosen').innerText(), /408,960/)
    await click('应用试算')
    await check(408960)
    await click('预算推演')
    await p.getByLabel('年度预算', { exact: true }).fill('150000')
    assert.match(await p.locator('dialog').innerText(), /179,580/)
    assert.ok(await p.getByRole('button', { name: '应用试算' }).isDisabled())
    await click('保留当前方案')
    await check(408960)
    await click('原方案')
    await p.locator('.trial-list button').filter({ hasText: '成都' }).click()
    await p.waitForTimeout(420)
    await shot('single')
    await p.locator('.edit-speed').getByRole('button', { name: '100M', exact: true }).click()
    const changed = await current()
    assert.ok(changed > 511632)
    await click('撤销刚才的修改')
    await check(511632)
    await click('一句话改带宽')
    await p.getByLabel('带宽调整条件').fill('把郑州到成都的主线升到 100M')
    await click('预览差价')
    if (!(await p.getByText('确认应用').count()))
      console.log((await p.locator('dialog').innerText()).slice(0, 500))
    await click('确认应用')
    await check(changed)
    await p.reload()
    await check(511632)
    await click('体验说明')
    await p.getByRole('link', { name: '返回作品页' }).click()
    await p.locator('#play').waitFor()
    console.log(
      width,
      'map, upgrade, preview, undo, budget, infeasible, individual edit, custom text, reset OK',
    )
    await context.close()
  }
  assert.deepEqual(errors, [])
  console.log('PASS', base)
} catch (err) {
  if (p && !p.isClosed()) {
    console.log(p.url(), errors, (await p.locator('body').innerText()).slice(-600))
    await p.screenshot({ path: output + '/failure.png', fullPage: true })
  }
  throw err
} finally {
  await browser.close()
  if (!live) server.close()
}
