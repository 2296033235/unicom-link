import fs from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { createApp } from './api'
import type { Role } from '../core/schema'
const root = __dirname
const store = process.env.LINK_DATA || path.resolve(root, '../data')
const controlFile = path.join(store, 'device.json')
const flags = process.argv.slice(2)
const role: Role = flags.includes('--review') ? 'review' : flags.includes('--admin') ? 'admin' : 'sales'
function open(port: number, code: string) {
  const url = 'http://127.0.0.1:' + port + '/#' + code
  if (flags.includes('--open')) {
    const exe = path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'rundll32.exe')
    spawn(exe, ['url.dll,FileProtocolHandler', url], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    }).unref()
  } else console.log(url)
}
async function main() {
  if (fs.existsSync(controlFile)) {
    try {
      const { port, control } = JSON.parse(fs.readFileSync(controlFile, 'utf8'))
      if (Number.isInteger(port) && port > 1024 && port <= 65535) {
        const stop = flags.includes('--stop')
        const res = await fetch('http://127.0.0.1:' + port + '/api/_control', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + control },
          body: JSON.stringify({ role, stop }),
        })
        if (res.ok) {
          const obj = (await res.json()) as { ticket: string }
          if (!stop && process.env.LINK_HEADLESS !== '1') open(port, obj.ticket)
          return
        }
      }
    } catch {
      /* Stale launch metadata after a system restart. */
    }
  }
  if (flags.includes('--stop')) return
  const srv = createApp(path.join(root, 'public'), store)
  const port = Number(process.env.LINK_PORT || 0)
  srv.server.listen(port, '127.0.0.1', () => {
    const address = srv.server.address()
    if (!address || typeof address === 'string') throw Error('本机服务未就绪')
    const info = { port: address.port, control: srv.control, pid: process.pid }
    fs.writeFileSync(controlFile, JSON.stringify(info), { mode: 0o600 })
    if (!flags.includes('--headless') && process.env.LINK_HEADLESS !== '1')
      open(address.port, srv.ticket(role))
    else console.log('LOCAL_READY ' + address.port)
  })
  srv.server.once('close', () => {
    try {
      if (JSON.parse(fs.readFileSync(controlFile, 'utf8')).control === srv.control) fs.unlinkSync(controlFile)
    } catch {}
  })
  process.on('SIGINT', () => srv.server.close())
  process.on('SIGTERM', () => srv.server.close())
}
main().catch(() => {
  console.error('无法启动，请检查解压目录写入权限和本机端口。')
  process.exitCode = 1
})
