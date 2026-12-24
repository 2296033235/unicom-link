import { chromium } from 'playwright-core'
import fs from 'node:fs'
import { once } from 'node:events'
import { createApp } from '../server/api.ts'
import assert from 'node:assert/strict'
fs.mkdirSync('.local', { recursive: true })
const dir = fs.mkdtempSync('.local/axe-test-')
const app = createApp('dist/public', dir)
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const url = 'http://127.0.0.1:' + app.server.address().port
const ticket = app.ticket('sales')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const result = {}
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  await p.addInitScript({ path: 'node_modules/axe-core/axe.min.js' })
  await p.goto(url + '/#' + ticket, { waitUntil: 'networkidle' })
  const test = async (name) => {
    await p.waitForTimeout(540)
    const v = await p.evaluate(async () => {
      const data = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })
      return data.violations.map((x) => ({
        id: x.id,
        impact: x.impact,
        count: x.nodes.length,
        issues: x.nodes
          .slice(0, 12)
          .map((n) => ({ selector: n.target[0], why: n.failureSummary?.slice(0, 155) })),
      }))
    })
    result[name] = v
    console.log(
      name,
      v.map((i) => [i.id, i.count]),
    )
  }
  const click = (t) => p.getByRole('button', { name: t, exact: true }).first().click()
  await test('main')
  for (const [b, t] of [
    ['新增线路', 'line'],
    ['预算推演', 'budget'],
    ['导入需求', 'upload'],
    ['销售话术', 'scripts'],
    ['版本历史', 'versions'],
  ]) {
    await click(b)
    await test(t)
    await p.keyboard.press('Escape')
  }
  await click('报价明细')
  await test('quote')
  await click('智能审单')
  await test('audit')
  fs.writeFileSync('.local/a11y.json', JSON.stringify(result, null, 2))
  assert.ok(!Object.values(result).some((x) => x.length))
} finally {
  await browser.close()
  app.server.close()
  await once(app.server, 'close')
  fs.rmSync(dir, { recursive: true, force: true })
}
