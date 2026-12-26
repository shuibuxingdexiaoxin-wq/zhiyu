import http from 'node:http'
import { authError, blocked, trialModels } from './trials.mjs'
import { timingSafeEqual } from 'node:crypto'
import { pathToFileURL } from 'node:url'
const split = (s) =>
  (s || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
const local = (url) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
function validMessage(m) {
  if (!m || !['user', 'assistant', 'system'].includes(m.role)) return false
  if (typeof m.content === 'string') return m.content.length <= 48000
  return (
    m.role === 'user' &&
    Array.isArray(m.content) &&
    m.content.length <= 7 &&
    m.content.every((o) =>
      o?.type === 'text'
        ? typeof o.text === 'string' && o.text.length <= 48000
        : o?.type === 'image_url' &&
          typeof o.image_url?.url === 'string' &&
          /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(o.image_url.url),
    )
  )
}
export function createRelay(env = process.env, upstream = fetch) {
  const key = env.ZHIYU_TOKEN?.trim()
  if (!key || key.length < 24) throw Error('请在 .env 配置至少 24 位随机 ZHIYU_TOKEN')
  const origins = split(env.ALLOWED_ORIGINS)
  const defs = {
    DeepSeek: ['DEEPSEEK', 'https://api.deepseek.com', 'deepseek-flash'],
    通义千问: ['QWEN', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen3-vl-plus,qwen-plus'],
    兼容接口: ['CUSTOM', '', ''],
  }
  const mode = env.ZHIYU_MODE ?? 'trial'
  if (!['trial', 'standard'].includes(mode)) throw Error('未知的 ZHIYU_MODE')
  if (
    mode === 'standard' &&
    (env.QWEN_TRIAL_BASE || env.QWEN_TRIAL_CONFIRMED || env.QWEN_TRIAL_MODELS || env.QWEN_TRIAL_UNTIL)
  )
    throw Error('普通模式不接受试用配置，请检查 ZHIYU_MODE')
  const models =
    mode === 'trial'
      ? trialModels(env)
      : Object.entries(defs).flatMap(([provider, [key, base, models]]) => {
          const secret = env[key + '_KEY']
          if (!secret || !(env[key + '_BASE'] || base)) return []
          const u = new URL(env[key + '_BASE'] || base)
          if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local(u)))
            throw Error('模型服务需使用 HTTPS 或本机回环地址')
          return split(env[key + '_MODELS'] || models).map((model) => ({
            provider,
            model,
            secret,
            url: u.href.replace(/\/$/, '') + '/chat/completions',
            vision: split(env.VISION_MODELS ?? 'qwen3-vl-plus').includes(model),
          }))
        })
  const calls = []
  const token = Buffer.from('Bearer ' + key)
  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const reply = (status, obj) => {
      if (!res.headersSent) res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(obj))
    }
    const origin = req.headers.origin
    if (!origins.includes(origin)) return reply(403, { error: '该网站未被允许' })
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    const auth = Buffer.from(req.headers.authorization || '')
    if (auth.length !== token.length || !timingSafeEqual(token, auth))
      return reply(401, { error: '转发口令不匹配' })
    if (req.method === 'GET' && req.url === '/models')
      return reply(
        200,
        models.map((def) => {
          const { provider, model, vision, until } = def
          return { provider, model, vision, until, blocked: blocked(def) || undefined }
        }),
      )
    if (
      req.method !== 'POST' ||
      req.url !== '/chat' ||
      !req.headers['content-type']?.startsWith('application/json')
    )
      return reply(400, { error: '接口或格式错误' })
    const abort = new AbortController()
    res.on('close', () => abort.abort())
    let timer
    try {
      const parts = []
      let len = 0
      for await (const b of req) {
        len += b.length
        if (len > 12000000) return reply(413, { error: '请减少图片数量或尺寸' })
        parts.push(b)
      }
      let data
      try {
        data = JSON.parse(Buffer.concat(parts).toString())
      } catch {
        return reply(400, { error: '数据格式错误' })
      }
      const def = models.find((m) => m.provider === data?.provider && m.model === data?.model)
      if (!def) return reply(422, { error: '服务端未启用此模型，请检查名称或密钥' })
      const stop = () =>
        reply(403, { code: 'MODEL_STOPPED', error: blocked(def) + '，该模型已停用。请核对百炼额度和权限。' })
      if (blocked(def)) return stop()
      if (
        !Array.isArray(data.messages) ||
        !data.messages.length ||
        data.messages.length > 32 ||
        !data.messages.every(validMessage)
      )
        return reply(400, { error: '消息格式或长度不符合要求' })
      const pics = data.messages.flatMap((m) =>
        Array.isArray(m.content) ? m.content.filter((o) => o.type === 'image_url') : [],
      )
      if ((pics.length && !def.vision) || pics.length > 6)
        return reply(422, { error: '模型不支持图片或已超过六张' })
      if (
        data.messages.reduce(
          (n, m) =>
            n +
            (typeof m.content === 'string'
              ? m.content.length
              : m.content.reduce((n, x) => n + (x.text?.length || 0), 0)),
          0,
        ) > 52000
      )
        return reply(413, { error: '上下文太长' })
      const now = Date.now()
      while (calls[0] < now - 86400000) calls.shift()
      if (
        calls.length >= Number(env.REQUESTS_PER_DAY || 80) ||
        calls.filter((x) => x > now - 60000).length >= Number(env.REQUESTS_PER_MINUTE || 8)
      )
        return reply(429, { error: '达到调用上限，请稍后再试' })
      calls.push(now)
      const messages = data.messages.map(({ role, content }) => ({
        role,
        content:
          typeof content === 'string'
            ? content
            : content.map((o) =>
                o.type === 'text'
                  ? { type: 'text', text: o.text }
                  : { type: 'image_url', image_url: { url: o.image_url.url } },
              ),
      }))
      timer = setTimeout(() => abort.abort(), 150000)
      const r = await upstream(def.url, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + def.secret },
        body: JSON.stringify({
          model: def.model,
          messages,
          stream: true,
          max_tokens: 4096,
          ...(def.provider === '兼容接口' ? {} : { stream_options: { include_usage: true } }),
          ...(def.provider === 'DeepSeek' ? { thinking: { type: 'disabled' } } : {}),
        }),
        signal: abort.signal,
      })
      if (r.status === 401) {
        await r.body?.cancel().catch(() => {})
        return reply(502, {
          code: 'UPSTREAM_AUTH',
          error: def.until ? authError : '模型服务鉴权失败（401），请核对服务端密钥和接口地址。',
        })
      }
      if (def.until && r.status === 403) {
        def.reason = '百炼拒绝了访问'
        const body = await r.text().catch(() => '')
        if (body.includes('AllocationQuota.FreeTierOnly')) def.reason = '免费额度已用完或已过期'
        return stop()
      }
      if (!r.ok || !r.body) {
        await r.body?.cancel()
        return reply(r.status === 429 ? 429 : 502, {
          error: '模型服务请求失败（' + r.status + '），请检查服务端配置与额度',
        })
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' })
      for await (const chunk of r.body) {
        if (res.destroyed) break
        res.write(chunk)
      }
      res.end()
    } catch {
      if (!res.headersSent) reply(502, { error: '上游连接异常或超时' })
      else res.destroy()
    } finally {
      clearTimeout(timer)
    }
  })
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  createRelay().listen(Number(process.env.PORT || 8787), process.env.HOST || '127.0.0.1', () =>
    console.log('知屿转发服务已启动'),
  )
