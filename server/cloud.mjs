import { createHash, timingSafeEqual } from 'node:crypto'
import { authError, trialModels, trialChoices, workspaceBase } from './trials.mjs'
import { cleanMessages } from './messages.mjs'

const site = 'https://shuibuxingdexiaoxin-wq.github.io'
const origins = new Set([site, 'http://127.0.0.1:4173', 'http://localhost:4173'])
const hash = (s) => createHash('sha256').update(s).digest()
const digest = (s) => hash(s).toString('hex')
const reject = (status, error, code) => Response.json({ error, code }, { status })
const unavailable = () => reject(503, '云端未配置、试用已到期或服务暂不可用，请核对云端设置。')
const stopped = () => reject(403, '该模型已停用，请核对百炼免费额度和权限。', 'MODEL_STOPPED')
const denied = () => reject(401, '请核对配对口令或重新配对。')
const maxBytes = 12000000

export default {
  async fetch(request, env) {
    const u = new URL(request.url)
    if (request.method === 'GET' && u.pathname === '/') {
      return Response.redirect(site + '/zhiyu/#/connect?server=' + encodeURIComponent(u.origin), 302)
    }
    const origin = request.headers.get('Origin')
    if (!origins.has(origin)) return reject(403, '不允许该来源')
    const headers = new Headers({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      Vary: 'Origin',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    let result
    try {
      if (u.search || !['/models', '/devices', '/chat'].includes(u.pathname))
        result = reject(404, '接口不存在')
      else if (!request.headers.has('Authorization')) result = denied()
      else if (Number(request.headers.get('content-length')) > maxBytes)
        result = reject(413, '请减少图片数量或尺寸')
      else result = await env.ACCESS.get(env.ACCESS.idFromName('personal')).fetch(request)
    } catch {
      result = unavailable()
    }
    headers.set('Content-Type', result.headers.get('Content-Type') || 'application/json')
    return new Response(result.body, { status: result.status, headers })
  },
}

async function readChat(request) {
  const reader = request.body.getReader(),
    decoder = new TextDecoder()
  let n = 0,
    text = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.length
    if (n > maxBytes) {
      await reader.cancel()
      throw Error()
    }
    text += decoder.decode(value, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}

// A single SQLite-backed object serializes device changes and shared request limits.
// No conversation, image, API key or plaintext device credential is written to storage.
export class Access {
  constructor(ctx, env) {
    this.storage = ctx.storage
    this.env = env
    this.upstream = (url, init) => fetch(url, init)
  }
  async fetch(request) {
    const env = this.env,
      storage = this.storage,
      master = env.ZHIYU_TOKEN?.trim()
    if (
      !master ||
      !/^[!-~]{24,128}$/.test(master) ||
      /^(sk-|zyd_)/i.test(master) ||
      master === env.QWEN_KEY?.trim()
    )
      return unavailable()
    let models
    try {
      models = trialModels({
        QWEN_KEY: env.QWEN_KEY,
        QWEN_TRIAL_BASE: workspaceBase(env.QWEN_BASE),
        QWEN_TRIAL_UNTIL: env.TRIAL_CONFIRMED_UNTIL,
        QWEN_TRIAL_CONFIRMED: 'yes',
        QWEN_TRIAL_MODELS: trialChoices.join(','),
      })
    } catch {
      return unavailable()
    }
    const origin = request.headers.get('Origin')
    const value = request.headers.get('Authorization') || ''
    const owner = timingSafeEqual(hash(value), hash('Bearer ' + master))
    const id = (token) => digest(JSON.stringify([master, origin, token]))
    const device = id(value)
    const path = request.method + ' ' + new URL(request.url).pathname
    if (!owner && !((await storage.get('devices')) || []).includes(device)) return denied()
    if (path === 'POST /devices') {
      if (!owner) return denied()
      const token = 'zyd_' + crypto.randomUUID() + crypto.randomUUID()
      await storage.transaction(async (tx) => {
        const list = (await tx.get('devices')) || []
        await tx.put('devices', [...list.slice(-11), id('Bearer ' + token)])
      })
      return Response.json({ token })
    }
    if (path === 'DELETE /devices' && !owner) {
      await storage.transaction(async (tx) => {
        await tx.put(
          'devices',
          ((await tx.get('devices')) || []).filter((d) => d !== device),
        )
      })
      return new Response(null, { status: 204 })
    }
    const lock = (m) => 'stop:' + m.until + ':' + m.model
    if (path === 'GET /models') {
      const result = []
      for (const m of models) {
        const { provider, model, vision, until } = m
        result.push({
          provider,
          model,
          vision,
          until,
          pairing: true,
          blocked: (await storage.get(lock(m))) ? '已停用，请核对额度和权限' : undefined,
        })
      }
      return Response.json(result)
    }
    if (path !== 'POST /chat' || !request.headers.get('Content-Type')?.startsWith('application/json'))
      return reject(400, '请求格式错误')
    let data
    try {
      data = await readChat(request)
    } catch {
      return reject(400, '请求内容或大小不符合要求')
    }
    const def = models.find((m) => m.model === data?.model && m.provider === data?.provider)
    if (!def) return reject(422, '模型未启用')
    const { messages, status, error } = cleanMessages(data, def)
    if (error) return reject(status, error)
    const limit = await storage.transaction(async (tx) => {
      const now = Date.now()
      if (now >= def.end || (await tx.get(lock(def)))) return 403
      const calls = ((await tx.get('calls')) || []).filter((t) => t > now - 86400000)
      if (calls.length >= 80 || calls.filter((t) => t > now - 60000).length >= 8) return 429
      await tx.put('calls', [...calls, now])
      return 0
    })
    if (limit === 403) return stopped()
    if (limit) return reject(limit, '已达到云端调用上限，请稍后再试')
    if (Date.now() >= def.end) return stopped()
    const response = await this.upstream(def.url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(150000),
      headers: { Authorization: 'Bearer ' + def.secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: def.model,
        messages,
        stream: true,
        max_tokens: 4096,
        stream_options: { include_usage: true },
      }),
    })
    if (response.ok && response.headers.get('Content-Type')?.includes('text/event-stream'))
      return new Response(response.body, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } })
    await response.body?.cancel().catch(() => {})
    if (response.status === 403) {
      await storage.put(lock(def), true)
      return stopped()
    }
    if (response.status === 401) return reject(502, authError, 'UPSTREAM_AUTH')
    return reject(response.status === 429 ? 429 : 502, '百炼未返回可用的回答，没有重试或切换模型。')
  }
}
