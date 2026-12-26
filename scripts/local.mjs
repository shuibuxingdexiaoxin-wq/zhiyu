// 本地发行包入口。仅托管 dist，不会暴露同级配置文件。
import http from 'node:http'
import { readFile, realpath } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = await realpath(fileURLToPath(new URL('../dist/', import.meta.url)))
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
}
export function serveLocal() {
  return http
    .createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost:4173')
        if (!['localhost:4173', '127.0.0.1:4173'].includes(req.headers.host) || req.method !== 'GET')
          throw Error()
        if (url.pathname === '/') {
          res.writeHead(302, { Location: '/zhiyu/' })
          res.end()
          return
        }
        if (!url.pathname.startsWith('/zhiyu/')) throw Error()
        const path = await realpath(resolve(root, decodeURIComponent(url.pathname.slice(7)) || 'index.html'))
        if (!path.startsWith(root + sep)) throw Error()
        const data = await readFile(path)
        res.writeHead(200, {
          'Content-Type': types[extname(path)] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(data)
      } catch {
        res.writeHead(404)
        res.end()
      }
    })
    .listen(4173, '127.0.0.1')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  serveLocal().on('listening', () => console.log('在浏览器中打开 http://localhost:4173/zhiyu/ · Ctrl+C 退出'))
