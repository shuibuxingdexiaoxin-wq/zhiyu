import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { configureTrial } from '../scripts/trial.mjs'
import { createRelay } from '../server/relay.mjs'
import { trialModels } from '../server/trials.mjs'

const origin = 'http://127.0.0.1:4173'
const host = 'https://ws-example.cn-beijing.maas.aliyuncs.com'
const base = host + '/compatible-mode/v1'
const fakeKey = 'sk-' + randomUUID()
const env = {
  QWEN_KEY: fakeKey,
  QWEN_TRIAL_CONFIRMED: 'yes',
  QWEN_TRIAL_UNTIL: '2099-01-01',
  QWEN_TRIAL_MODELS: 'qwen3-vl-plus',
  ALLOWED_ORIGINS: origin,
  ZHIYU_TOKEN: randomUUID(),
}

test('区分本机口令错误与百炼 401，避免误报额度或显示上游原文', async (t) => {
  let calls = 0
  const app = createRelay(env, async (url, init) => {
    calls++
    assert.equal(init.headers.Authorization, 'Bearer ' + fakeKey)
    return Response.json({ error: { code: 'invalid_api_key', message: fakeKey } }, { status: 401 })
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  const link = 'http://127.0.0.1:' + app.address().port
  const headers = { origin, Authorization: 'Bearer ' + env.ZHIYU_TOKEN, 'Content-Type': 'application/json' }
  assert.equal((await fetch(link + '/models', { headers: { origin } })).status, 401)
  assert.equal((await fetch(link + '/models', { headers })).status, 200)
  assert.equal(calls, 0)
  const r = await fetch(link + '/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      provider: '通义千问',
      model: 'qwen3-vl-plus',
      messages: [{ role: 'user', content: 'test' }],
    }),
  })
  assert.equal(calls, 1)
  assert.equal(r.status, 502)
  const data = await r.json()
  assert.match(data.error, /百炼.*401/)
  assert.doesNotMatch(data.error, /额度/)
  assert.equal(data.code, 'UPSTREAM_AUTH')
  assert(!JSON.stringify(data).includes(fakeKey))
})

test('对话走经核对的北京业务空间，错误域名、路径、地域和重定向参数不能接收密钥', () => {
  for (const b of [
    'https://example.org/compatible-mode/v1',
    base + '?key=1',
    base + '#x',
    base.replace('cn-beijing', 'us-east-1'),
    base.replace('https:', 'http:'),
    base.replace('.com/', '.com.example.org/'),
    base.replace('ws-example', 'evil@ws-example'),
    host + '/apps/',
  ]) {
    assert.throws(() => trialModels({ ...env, QWEN_TRIAL_BASE: b }), /Base URL/)
  }
  const [model] = trialModels({ ...env, QWEN_TRIAL_BASE: base + '/' })
  assert.equal(model.url, host + '/compatible-mode/v1/chat/completions')
})

function prompt(...values) {
  const items = ['1', '2099/01/01', 'YES', ...values]
  return async (label, hide) => {
    if (items.length <= values.length) assert.equal(hide, true)
    return items.shift() ?? ''
  }
}

test('按量付费试用不接受脱敏值或专属套餐密钥', async () => {
  for (const key of [
    'sk-123456***********1234',
    'sk-123456...abcdef',
    'sk-sp-' + randomUUID(),
    fakeKey + fakeKey,
  ]) {
    await assert.rejects(configureTrial(prompt(key)), /密钥/)
  }
})

test('启动检查只读模型目录，验证和对话使用同一个北京地址与密钥', async () => {
  const urls = []
  const answer = await configureTrial(prompt(fakeKey), {
    base: base + '/',
    request: async (url, init) => {
      urls.push(String(url))
      assert.equal(init.redirect, 'error')
      assert.equal(init.method, 'GET')
      assert.equal(init.body, undefined)
      assert.equal(init.headers.Authorization, 'Bearer ' + fakeKey)
      return Response.json({ output: { total: 1, models: [{ model: 'qwen3-vl-plus' }] } })
    },
  })
  assert.deepEqual(urls, [host + '/api/v1/models?model=qwen3-vl-plus'])
  const [model] = trialModels(answer)
  assert.equal(model.url, base + '/chat/completions')
  assert.equal(model.secret, fakeKey)
})

test('启动检查遇到 401、权限问题、无效响应和网络错误时停止且不泄露密钥', async () => {
  for (const [response, reason] of [
    [() => new Response(fakeKey, { status: 401 }), /401/],
    [() => new Response(fakeKey, { status: 403 }), /403/],
    [() => new Response(fakeKey, { status: 200 }), /响应/],
    [
      () => {
        throw Error(fakeKey)
      },
      /网络/,
    ],
  ]) {
    await assert.rejects(
      configureTrial(prompt(fakeKey), { base, request: response }),
      (e) => reason.test(e.message) && !e.message.includes(fakeKey),
    )
  }
})
