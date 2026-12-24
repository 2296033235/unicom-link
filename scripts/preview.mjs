// Optional product recording. Captures only the browser page in a fresh fictitious demo.
import { chromium } from 'playwright-core'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createApp } from '../server/api.ts'
const out = fs.mkdtempSync('.local/preview-')
const app = createApp('dist/public', out + '/store')
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const url = 'http://127.0.0.1:' + app.server.address().port
const browser = await chromium.launch({
  channel: 'msedge',
  headless: true,
  args: ['--disable-background-networking'],
})
const frames = []
try {
  const p = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    deviceScaleFactor: 1,
  })
  await p.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(url + '/')
      ? r.continue()
      : r.abort(),
  )
  await p.goto(url + '/#' + app.ticket('sales'), { waitUntil: 'networkidle' })
  const wait = (ms) => p.waitForTimeout(ms)
  await wait(700)
  await p.screenshot({ path: 'release/工作台预览.png' })
  await p.evaluate(() => {
    const dot = document.createElement('div')
    dot.style.cssText =
      'width:18px;height:18px;position:fixed;left:0;top:0;border-radius:50%;background:#26344bcd;border:2px solid white;box-shadow:0 1px 6px #24374740;pointer-events:none;z-index:9999;transform:translate(780px,480px)'
    document.body.appendChild(dot)
    function surface() {
      const parent = document.querySelector('dialog[open]') || document.body
      if (dot.parentNode !== parent) parent.appendChild(dot)
    }
    window.addEventListener('pointermove', (e) => {
      surface()
      dot.style.transform = 'translate(' + (e.clientX - 9) + 'px,' + (e.clientY - 9) + 'px)'
    })
    window.addEventListener('pointerdown', () => {
      surface()
      const f = dot.cloneNode(true)
      Object.assign(f.style, { background: 'transparent', border: '2px solid #e91838' })
      dot.parentNode.appendChild(f)
      f.animate(
        [
          { scale: 0.8, opacity: 0.85 },
          { scale: 3.1, opacity: 0 },
        ],
        420,
      ).onfinish = () => f.remove()
    })
  })
  const cdp = await p.context().newCDPSession(p)
  cdp.on('Page.screencastFrame', async (f) => {
    const name = 'f' + String(frames.length).padStart(5, '0') + '.jpg'
    frames.push({ name, at: f.metadata.timestamp })
    fs.writeFileSync(out + '/' + name, Buffer.from(f.data, 'base64'))
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 94,
    maxWidth: 1440,
    maxHeight: 900,
    everyNthFrame: 1,
  })
  await p.mouse.move(788, 488)
  const click = async (locator) => {
    await locator.scrollIntoViewIfNeeded()
    const r = await locator.boundingBox()
    if (!r) throw Error('missing preview control')
    await p.mouse.move(r.x + r.width * 0.53, r.y + r.height * 0.51, { steps: 13 })
    await wait(110)
    await p.mouse.down()
    await wait(90)
    await p.mouse.up()
  }
  const button = (t) => p.getByRole('button', { name: t, exact: true }).first()
  await wait(1050)
  await click(p.locator('.line-main').nth(2))
  await wait(800)
  await click(button('定位'))
  await wait(1630)
  await click(button('回到全国'))
  await wait(760)
  await click(p.locator('#smart-input'))
  await wait(660)
  await click(p.locator('.prompt-example').first())
  await wait(800)
  await click(button('生成变更预览'))
  await wait(1960)
  await p.screenshot({ path: 'release/变更预览.png' })
  await click(button('排除 11 条'))
  await wait(1280)
  await click(button('确认应用'))
  await wait(1100)
  await click(button('撤销上次修改 Ctrl+Z'))
  await wait(1300)
  await click(button('预算推演'))
  await wait(1200)
  await click(p.locator('.scenario-list button').nth(1))
  await wait(1580)
  await click(button('保留原方案'))
  await wait(800)
  await click(button('报价明细'))
  await wait(1530)
  await click(button('方案设计'))
  await wait(1600)
  await p.mouse.move(664, 702, { steps: 12 })
  await wait(120)
  await cdp.send('Page.stopScreencast')
} finally {
  await browser.close()
  app.server.close()
  await once(app.server, 'close')
}
if (frames.length < 100) throw Error('Not enough frames')
const files = ['ffconcat version 1.0']
frames.forEach((f, i) => {
  const duration = (frames[i + 1]?.at ?? f.at + 1.4) - f.at
  files.push(
    "file '" + f.name + "'",
    'option framerate 60',
    'duration ' + Math.max(0.001, duration).toFixed(6),
  )
})
files.push("file '" + frames.at(-1).name + "'", 'option framerate 60')
fs.writeFileSync(out + '/take.ffconcat', files.join('\n') + '\n')
const dest = path.resolve('release/联通智链-交互实录.mp4')
execFileSync(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    'take.ffconcat',
    '-vf',
    'fps=30:start_time=0,scale=in_range=full:out_range=tv,format=yuv420p,setpts=N/(30*TB)',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '16',
    '-an',
    '-movflags',
    '+faststart',
    '-map_metadata',
    '-1',
    dest,
  ],
  { cwd: out, windowsHide: true, stdio: 'inherit' },
)
console.log(
  'captured frames',
  frames.length,
  'duration',
  frames.at(-1).at - frames[0].at + 1.4,
  'bytes',
  fs.statSync(dest).size,
)
