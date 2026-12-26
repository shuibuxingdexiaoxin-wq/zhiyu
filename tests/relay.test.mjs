import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRelay } from '../server/relay.mjs'
test('转发默认拒绝空口令', () => {
  assert.throws(() => createRelay({}), /ZHIYU_TOKEN/)
})
test('来源、鉴权、白名单、正文、限流及响应脱敏', async (t) => {
  const token = randomUUID(),
    apiKey = randomUUID(),
    origin = 'http://localhost:5173'
  let hits = 0
  const app = createRelay(
    {
      ZHIYU_MODE: 'standard',
      ZHIYU_TOKEN: token,
      DEEPSEEK_KEY: apiKey,
      ALLOWED_ORIGINS: origin,
      REQUESTS_PER_MINUTE: '1',
    },
    async (url, opt) => {
      hits++
      assert.equal(url, 'https://api.deepseek.com/chat/completions')
      assert.equal(opt.headers.Authorization, 'Bearer ' + apiKey)
      assert.equal(JSON.parse(opt.body).tools, undefined)
      return new Response('data: [DONE]\n\n')
    },
  )
  await new Promise((r) => app.listen(0, '127.0.0.1', r))
  t.after(() => app.close())
  const base = 'http://127.0.0.1:' + app.address().port
  const headers = { origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
  const call = (path, over = {}, obj) =>
    fetch(base + path, {
      headers: { ...headers, ...over },
      method: obj ? 'POST' : 'GET',
      body: obj ? JSON.stringify(obj) : undefined,
    })
  assert.equal((await call('/models', { origin: 'https://invalid.example' })).status, 403)
  assert.equal((await call('/models', { Authorization: '' })).status, 401)
  const models = await (await call('/models')).text()
  assert(!models.includes(apiKey))
  assert.equal(JSON.parse(models)[0].vision, false)
  const payload = {
    provider: 'DeepSeek',
    model: 'deepseek-flash',
    messages: [{ role: 'user', content: 'a' }],
    tools: [{}],
  }
  assert.equal((await call('/chat', {}, { ...payload, model: 'unknown' })).status, 422)
  assert.equal(
    (
      await call(
        '/chat',
        {},
        {
          ...payload,
          messages: [
            { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://invalid.example' } }] },
          ],
        },
      )
    ).status,
    400,
  )
  assert.equal(
    (
      await call(
        '/chat',
        {},
        {
          ...payload,
          messages: [
            {
              role: 'user',
              content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }],
            },
          ],
        },
      )
    ).status,
    422,
  )
  assert.match(await (await call('/chat', {}, payload)).text(), /DONE/)
  assert.equal((await call('/chat', {}, payload)).status, 429)
  assert.equal(hits, 1)
})
