import test from 'node:test'
import assert from 'node:assert/strict'
import worker, { Access } from '../server/cloud.mjs'
import { trialChoices } from '../server/trials.mjs'

function fixture() {
  const saved = new Map(),
    calls = []
  const storage = {
    get: (k) => saved.get(k),
    put: (k, v) => saved.set(k, v),
    transaction: (fn) => fn(storage),
  }
  const admin = crypto.randomUUID()
  const env = {
    ZHIYU_TOKEN: admin,
    QWEN_KEY: crypto.randomUUID(),
    QWEN_BASE: 'https://ws-example.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    TRIAL_CONFIRMED_UNTIL: '2099-10-31',
  }
  const actor = new Access({ storage }, env)
  actor.upstream = async (url, init) => {
    calls.push({ url, init })
    return new Response('data: [DONE]\n\n', {
      status: env.status || 200,
      headers: { 'Content-Type': 'text/event-stream' },
    })
  }
  env.ACCESS = { idFromName: (n) => n, get: () => actor }
  const ask = (
    path,
    auth = admin,
    body,
    origin = 'https://shuibuxingdexiaoxin-wq.github.io',
    method = body ? 'POST' : 'GET',
  ) =>
    worker.fetch(
      new Request('https://relay.example/' + path, {
        method,
        headers: { Origin: origin, Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      }),
      env,
    )
  const chat = {
    model: trialChoices[0],
    provider: '通义千问',
    messages: [{ role: 'user', content: 'sample', private: 1 }],
    tools: ['bad'],
  }
  return { ask, admin, env, saved, calls, chat }
}
test('cloud pairing is revocable, bound to one site and independent of vendor credentials', async () => {
  const { ask, admin, env, saved, calls } = fixture()
  assert.equal((await ask('models', 'wrong')).status, 401)
  assert.equal((await ask('models', admin, null, 'https://wrong.example')).status, 403)
  const models = await (await ask('models')).json()
  assert.deepEqual(
    models.map((m) => m.model),
    trialChoices,
  )
  assert(models.every((m) => m.pairing && !m.url && !m.secret))
  const { token } = await (await ask('devices', admin, {})).json()
  assert.match(token, /^zyd_/)
  assert.equal((await ask('models', token)).status, 200)
  assert.equal((await ask('devices', token, {})).status, 401)
  assert.equal((await ask('models', token, null, 'http://127.0.0.1:4173')).status, 401)
  for (const s of [token, admin, env.QWEN_KEY]) assert(!JSON.stringify([...saved]).includes(s))
  assert.equal((await ask('devices', token, null, undefined, 'DELETE')).status, 204)
  assert.equal((await ask('models', token)).status, 401)
  assert.equal(calls.length, 0)
})
test('no fallback on quota, invalid input or expired trial', async () => {
  const { ask, admin, env, chat, calls } = fixture()
  const send = (data) => ask('chat', admin, data)
  assert.equal((await send({ ...chat, model: 'other' })).status, 422)
  assert.equal(
    (
      await send({
        ...chat,
        messages: [
          { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://external.example' } }] },
        ],
      })
    ).status,
    400,
  )
  env.status = 403
  assert.equal((await (await send(chat)).json()).code, 'MODEL_STOPPED')
  assert.equal((await send(chat)).status, 403)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, env.QWEN_BASE + '/chat/completions')
  const payload = JSON.parse(calls[0].init.body)
  assert(!payload.tools && !payload.messages[0].private)
  env.TRIAL_CONFIRMED_UNTIL = '2000-01-01'
  assert.equal((await send(chat)).status, 503)
  env.TRIAL_CONFIRMED_UNTIL = '2099-10-31'
  env.QWEN_BASE = 'https://malicious.example'
  assert.equal((await ask('models')).status, 503)
  assert.equal(calls.length, 1)
})
test('shared quota across browsers and sanitized auth error', async () => {
  const { ask, admin, env, chat, calls } = fixture()
  env.status = 401
  assert.equal((await ask('chat', admin, chat)).status, 502)
  env.status = 200
  for (let i = 0; i < 7; i++) assert.equal((await ask('chat', admin, chat)).status, 200)
  assert.equal((await ask('chat', admin, chat)).status, 429)
  assert.equal(calls.length, 8)
})
