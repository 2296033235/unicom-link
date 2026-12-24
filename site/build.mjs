import fs from 'node:fs'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
const dir = 'docs/try'
fs.mkdirSync(dir + '/geo', { recursive: true })
fs.mkdirSync('docs/assets', { recursive: true })
await build({
  bundle: true,
  minify: true,
  legalComments: 'none',
  entryPoints: { trial: 'site/try.tsx' },
  outdir: dir,
  jsx: 'automatic',
  format: 'esm',
  platform: 'browser',
  target: ['chrome110', 'safari16.4'],
  external: ['/type.woff2'],
  define: { 'process.env.NODE_ENV': '"production"', STATIC_DEMO: 'true' },
})
const css = dir + '/trial.css'
fs.writeFileSync(css, fs.readFileSync(css, 'utf8').replaceAll('/type.woff2', '../assets/type.woff2'))
fs.copyFileSync('public/icon.svg', 'docs/assets/icon.svg')
fs.copyFileSync(
  'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'docs/assets/type.woff2',
)
for (const name of fs.readdirSync('public/geo')) {
  if (!/^(?:(?:\d{6}|national|relief)\.json\.gz|places\.json|source\.txt)$/.test(name)) continue
  const target = name.replace(/\.gz$/, '.bin')
  fs.copyFileSync('public/geo/' + name, dir + '/geo/' + target)
}
fs.copyFileSync('site/index.html', dir + '/index.html')
const srt = fs
  .readFileSync('docs/assets/subtitles-zh.srt', 'utf8')
  .replace(/^\ufeff/, '')
  .replaceAll('\r\n', '\n')
assert.equal((srt.match(/-->/g) || []).length, 42)
fs.writeFileSync(
  'docs/assets/subtitles-zh.vtt',
  'WEBVTT\n\n' + srt.replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2'),
)
console.log('Static trial built in docs/try')
