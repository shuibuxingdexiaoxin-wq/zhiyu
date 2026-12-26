import { readdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const paths = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile())
  .map((d) => (d.parentPath + '/' + d.name).replaceAll('\\', '/').slice(5))
  .filter((n) => !['404.html', 'sw.js'].includes(n))
const hash = createHash('sha256')
for (const n of paths) hash.update(n).update(readFileSync('dist/' + n))
const core = paths.filter((n) => !n.startsWith('pdf/') && !n.startsWith('ocr/') && !/\.(ttf|woff)$/.test(n))
const code = readFileSync('scripts/service-worker.js', 'utf8')
  .replace(/\/\*FILES\*\/\s*\[\]/, JSON.stringify(core))
  .replace('VERSION', hash.digest('hex').slice(0, 14))
writeFileSync('dist/sw.js', code)
copyFileSync('dist/index.html', 'dist/404.html')
