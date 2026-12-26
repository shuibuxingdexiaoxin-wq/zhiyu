import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createRelay } from '../server/relay.mjs'
import { trialChoices, cutoff, blocked } from '../server/trials.mjs'
import { configureTrial } from '../scripts/trial.mjs'

const origin = 'http://127.0.0.1:4173'
const env = {
  ZHIYU_TOKEN: randomUUID(),
  QWEN_KEY: randomUUID(),
  ALLOWED_ORIGINS: origin,
  QWEN_TRIAL_CONFIRMED: 'yes',
  QWEN_TRIAL_MODELS: trialChoices.join(','),
  QWEN_TRIAL_UNTIL: '2099-05-09',
  QWEN_BASE: 'https://example.invalid',
  QWEN_MODELS: 'qwen-plus',
  DEEPSEEK_KEY: randomUUID(),
  CUSTOM_BASE: 'https://example.invalid',
  CUSTOM_KEY: randomUUID(),
  CUSTOM_MODELS: 'other',
}
test('试用配置必须确认、限定对话模型并设置尚未到期的日期', () => {
  for (const over of [
    { QWEN_KEY: '' },
    { QWEN_TRIAL_CONFIRMED: '' },
    { QWEN_TRIAL_MODELS: '' },
    { QWEN_TRIAL_MODELS: 'qwen3-vl-plus,gui-plus' },
    { QWEN_TRIAL_MODELS: 'qwen-mt-lite' },
    { QWEN_TRIAL_UNTIL: '2001-01-01' },
    { QWEN_TRIAL_UNTIL: '2099-02-29' },
    { ZHIYU_MODE: 'other' },
    { ZHIYU_MODE: 'standard' },
  ])
    assert.throws(() => createRelay({ ...env, ...over }))
  assert.equal(cutoff('2099-05-09'), Date.parse('2099-05-08T16:00:00Z'))
  assert.match(blocked({ end: Date.now() }), /停用日期/)
})
test('本机向导只在确认后隐藏输入，支持子集并每次生成新的转发口令', async () => {
  const run = async (codes, ok) => {
    const answers = [codes, '2099/05/09', ok, 'sk-' + randomUUID()]
    return configureTrial(async (label, hidden) => {
      if (answers.length === 1) assert.equal(hidden, true)
      return answers.shift()
    })
  }
  await assert.rejects(run('1 9', 'YES'), /编号/)
  await assert.rejects(run('ALL', 'no'), /未确认/)
  const a = await run('1，4 4', 'YES')
  const b = await run('all', 'yes')
  assert.equal(a.QWEN_TRIAL_MODELS, 'qwen3-vl-plus,deepseek-v4.1-flash')
  assert.equal(b.QWEN_TRIAL_MODELS, env.QWEN_TRIAL_MODELS)
  assert.notEqual(a.ZHIYU_TOKEN, b.ZHIYU_TOKEN)
  assert.equal(b.QWEN_TRIAL_UNTIL, '2099-05-09')
})

test('百炼专用名单、图文、额度与权限错误会隔离，停用后不切换也不重发', async (t) => {
  const calls = []
  const app = createRelay(env, async (url, options) => {
    const body = JSON.parse(options.body)
    assert.equal(url, 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
    assert.equal(options.headers.Authorization, 'Bearer ' + env.QWEN_KEY)
    assert.equal(body.stream, true)
    calls.push(body.model)
    if (body.model === trialChoices[0])
      return new Response(
        JSON.stringify({ error: { code: 'AllocationQuota.FreeTierOnly', message: env.QWEN_KEY } }),
        { status: 403 },
      )
    if (body.model === trialChoices[1]) return new Response(env.QWEN_KEY, { status: 403 })
    if (body.model === trialChoices[2]) return new Response('', { status: 429 })
    return new Response('data: [DONE]\n\n')
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  const base = 'http://127.0.0.1:' + app.address().port
  const headers = { origin, Authorization: 'Bearer ' + env.ZHIYU_TOKEN, 'Content-Type': 'application/json' }
  const list = async () => (await fetch(base + '/models', { headers })).json()
  const chat = (model, provider = '通义千问') =>
    fetch(base + '/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        provider,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
              { type: 'text', text: 'test' },
            ],
          },
        ],
      }),
    })
  const info = await list()
  assert.deepEqual(
    info.map((m) => m.model),
    trialChoices,
  )
  assert(info.every((m) => m.vision && !m.blocked && m.until === env.QWEN_TRIAL_UNTIL))
  assert(!JSON.stringify(info).includes(env.QWEN_KEY))
  assert.equal((await chat('qwen-plus')).status, 422)
  assert.equal((await chat('deepseek-flash', 'DeepSeek')).status, 422)
  for (const model of trialChoices.slice(0, 2)) {
    for (let i = 0; i < 2; i++) {
      const r = await chat(model)
      assert.equal(r.status, 403)
      const result = await r.json()
      assert.equal(result.code, 'MODEL_STOPPED')
      assert(!result.error.includes(env.QWEN_KEY))
    }
  }
  assert.equal((await chat(trialChoices[2])).status, 429)
  assert.equal((await chat(trialChoices[3])).status, 200)
  assert.equal((await chat(trialChoices[4])).status, 200)
  assert.deepEqual(calls, trialChoices)
  const after = await list()
  assert.match(after[0].blocked, /免费额度/)
  assert.match(after[1].blocked, /拒绝/)
  assert(after.slice(2).every((m) => !m.blocked))
})
