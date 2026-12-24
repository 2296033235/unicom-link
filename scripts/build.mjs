import { build } from 'esbuild'
import fs from 'node:fs'
const options = { bundle: true, minify: true, legalComments: 'none', metafile: true, logLevel: 'warning' }
fs.mkdirSync('dist/public', { recursive: true })
fs.mkdirSync('.local', { recursive: true })
fs.cpSync('public', 'dist/public', { recursive: true })
fs.copyFileSync(
  'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'dist/public/type.woff2',
)
const server = await build({
  ...options,
  entryPoints: ['server/main.ts'],
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  outfile: 'dist/service.cjs',
})
const web = process.argv.includes('--service')
  ? { inputs: {} }
  : await build({
      ...options,
      entryPoints: { app: 'frontend/main.tsx', customer: 'frontend/customer.tsx' },
      outdir: 'dist/public',
      jsx: 'automatic',
      format: 'esm',
      platform: 'browser',
      target: ['chrome115', 'edge115'],
      external: ['/type.woff2'],
      define: { 'process.env.NODE_ENV': '"production"' },
    })
const modules = Array.from(
  new Set(
    Object.keys({ ...server.metafile.inputs, ...web.metafile?.inputs })
      .filter((k) => k.startsWith('node_modules/'))
      .map((k) =>
        k
          .split('/')
          .slice(1, k.startsWith('node_modules/@') ? 3 : 2)
          .join('/'),
      ),
  ),
).sort()
fs.writeFileSync('.local/modules.json', JSON.stringify(modules, null, 2))
console.log('Local build ready', modules.length, 'bundled packages')
