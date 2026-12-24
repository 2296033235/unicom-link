import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { zipSync, unzipSync } from 'fflate'
import assert from 'node:assert/strict'
const sha = (b) => createHash('sha256').update(b).digest('hex')
const app = '联通智链-Windows-x64'
const release = 'release/' + app
const runtime = process.env.LINK_RUNTIME || process.execPath
const buf = fs.readFileSync(runtime)
assert.equal(
  sha(buf),
  'ba4e6d110e8c1592a1ecd390f6b05f3da124b13871a5be62b341a07a853c6c32',
  'Use official Windows x64 Node v24.21.0 (or set LINK_RUNTIME)',
)
fs.mkdirSync(release, { recursive: true })
const cmds = {
  '启动联通智链.cmd': '--sales',
  '审批复核.cmd': '--review',
  '资费管理.cmd': '--admin',
  '停止服务.cmd': '--stop',
}
for (const [name, flag] of Object.entries(cmds)) {
  const lines = [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    'if not exist "dist\\service.cjs" (echo Build missing. Run npm ci and npm run build. & pause & exit /b 1)',
    'set "LINK_NODE=%CD%\\runtime\\node.exe"',
    'if not exist "%LINK_NODE%" set "LINK_NODE=node.exe"',
    flag === '--stop'
      ? '"%LINK_NODE%" "dist\\service.cjs" --stop'
      : `powershell.exe -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:LINK_NODE -ArgumentList 'dist/service.cjs','--open','${flag}' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden"`,
    'if errorlevel 1 (echo Failed to launch. Please extract the entire folder to a writable location. & pause & exit /b 1)',
    'endlocal',
    '',
  ]
  fs.writeFileSync(name, lines.join('\r\n'), 'ascii')
}
const modules = [
  ...JSON.parse(fs.readFileSync('.local/modules.json', 'utf8')),
  '@fontsource-variable/manrope',
]
const notes = modules.map((mod) => {
  const base = 'node_modules/' + mod
  const pkg = JSON.parse(fs.readFileSync(base + '/package.json', 'utf8'))
  const files = fs
    .readdirSync(base)
    .filter((x) => /^(?:LICENSE|LICENCE|COPYRIGHTNOTICE|NOTICE)(?:\.\w+)?$/i.test(x))
  const text = files.length
    ? files.map((file) => fs.readFileSync(base + '/' + file, 'utf8')).join('\n')
    : mod === '@pdf-lib/fontkit'
      ? fs.readFileSync('licenses/fontkit-license.txt', 'utf8')
      : ''
  assert(text, mod + ' has no license')
  return [mod + ' ' + pkg.version + ' ' + pkg.license, text].join('\n')
})
fs.writeFileSync('licenses/components.txt', notes.join('\n\n' + '='.repeat(68) + '\n\n'))
const scan = (dir, prefix = dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
    const n = dir + '/' + f.name
    return f.isDirectory() ? scan(n, prefix) : [n]
  })
const files = {}
function include(file, name = file) {
  files[name] = fs.readFileSync(file)
}
const common = [...Object.keys(cmds), ...scan('samples'), ...scan('licenses')]
for (const f of common) include(f)
for (const f of [
  'dist/service.cjs',
  'dist/public/index.html',
  'dist/public/app.css',
  'dist/public/app.js',
  'dist/public/customer.html',
  'dist/public/customer.js',
  'dist/public/customer.css',
  'dist/public/icon.svg',
  'dist/public/type.woff2',
])
  include(f)
for (const f of scan('dist/public/geo'))
  if (/\/(?:\d{6}|national|relief)\.json\.gz$|\/places\.json$|\/source\.txt$/.test(f)) include(f)
for (const doc of ['操作说明.txt', '三分钟路演.txt', '验收摘要.txt'])
  if (fs.existsSync('docs/' + doc))
    files[doc] = Buffer.from('\uFEFF' + fs.readFileSync('docs/' + doc, 'utf8').replace(/\r?\n/g, '\r\n'))
files['runtime/node.exe'] = buf
files['SHA256.txt'] = Buffer.from(
  Object.entries(files)
    .map(([k, b]) => sha(b) + '  ' + k)
    .join('\r\n') + '\r\n',
)
for (const [k, b] of Object.entries(files)) {
  const dest = path.join(release, k)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  if (!fs.existsSync(dest) || sha(fs.readFileSync(dest)) !== sha(b)) fs.writeFileSync(dest, b)
}
const forbidden = [
  'PRIVATE_WORKBOOK_DO_NOT_SHIP',
  'C:\\Users\\' + process.env.USERNAME,
  'C:/Users/' + process.env.USERNAME,
  'BEGIN PRIVATE KEY',
  'sk-proj-',
].filter(Boolean)
function archive(target, entries, clean) {
  const bytes = zipSync(
    Object.fromEntries(
      Object.entries(entries).map(([k, b]) => [
        k,
        [b, { level: k.endsWith('.gz') ? 0 : 6, mtime: new Date(2026, 0, 1) }],
      ]),
    ),
  )
  fs.writeFileSync(target, bytes)
  const read = unzipSync(fs.readFileSync(target))
  assert.deepEqual(Object.keys(read).sort(), Object.keys(entries).sort())
  for (const [k, content] of Object.entries(read)) {
    assert.equal(sha(content), sha(entries[k]))
    if (!clean) continue
    assert(
      !/^(?:\.|data\/|workfiles\/)|(?:\.sqlite|\.log$|\.env|\.pem|\.map$|\.key|device\.json)/i.test(k),
      k,
    )
    if (k.startsWith('samples/')) {
      const parts = /(?:docx|xlsx)$/.test(k) ? unzipSync(content) : { text: content }
      for (const part of Object.values(parts))
        for (const s of forbidden) assert(!Buffer.from(part).includes(s), k + ' has an invalid sample field')
    } else if (!k.endsWith('.gz') && !k.endsWith('.exe') && !k.endsWith('.woff2')) {
      for (const s of forbidden)
        assert(!Buffer.from(content).includes(s), k + ' contains restricted source data')
    }
  }
  console.log(target, bytes.length, 'bytes', Object.keys(read).length, 'checked files', sha(bytes))
  return sha(bytes)
}
const zip = 'release/' + app + '.zip',
  shas = [[archive(zip, files, true), path.basename(zip)]]
const sourceList = [
  ...common,
  ...['scripts', 'frontend', 'core', 'server', 'tests', 'docs', 'site', 'public'].flatMap((x) => scan(x)),
  'package.json',
  'package-lock.json',
  '.prettierrc.json',
  'tsconfig.json',
  '.gitignore',
  'README.md',
].filter((x) => fs.existsSync(x))
const src = 'release/联通智链-源码.zip'
shas.push([
  archive(src, Object.fromEntries(sourceList.map((f) => [f, fs.readFileSync(f)])), false),
  path.basename(src),
])
for (const n of ['工作台预览.png', '变更预览.png', '联通智链-交互实录.mp4'])
  if (fs.existsSync('release/' + n)) shas.push([sha(fs.readFileSync('release/' + n)), n])
fs.writeFileSync('release/SHA256.txt', shas.map(([v, k]) => v + '  ' + k).join('\r\n') + '\r\n')
