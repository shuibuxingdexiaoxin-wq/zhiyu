import { createInterface } from 'node:readline/promises'
import { randomBytes } from 'node:crypto'
import { Writable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'
import { createRelay } from '../server/relay.mjs'
import { trialChoices, cutoff, workspaceBase, authError } from '../server/trials.mjs'

async function checkAccess(base, model, secret, request) {
  const url = new URL('/api/v1/models', base)
  url.searchParams.set('model', model)
  let r
  try {
    r = await request(url.href, {
      method: 'GET',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + secret },
      signal: AbortSignal.timeout(12000),
    })
  } catch {
    throw Error('无法连接百炼，检查网络与北京业务空间地址。未发送对话。')
  }
  if (!r.ok) {
    await r.body?.cancel().catch(() => {})
    if (r.status === 401) throw Error(authError)
    if (r.status === 403)
      throw Error('百炼拒绝查询模型目录（403）。请核对业务空间与访问权限，无需扩大模型范围。')
    throw Error('百炼模型目录查询失败（' + r.status + '）。未发送对话。')
  }
  const body = await r.json().catch(() => null)
  if (!Array.isArray(body?.output?.models)) throw Error('百炼模型目录响应格式异常，未验证密钥。')
}

export async function configureTrial(ask, { base = '', request = fetch } = {}) {
  const choice = (await ask('输入已核对的模型编号，多选用空格隔开，全选输入 ALL  ')).trim()
  const indices = choice.split(/[\s,，、]+/)
  const models =
    choice.toUpperCase() === 'ALL'
      ? trialChoices
      : [...new Set(indices.map((i) => (/^[1-5]$/.test(i) ? trialChoices[Number(i) - 1] : undefined)))]
  if (!models.length || models.includes(undefined)) throw Error('编号无效，请用 1 到 5 之间的数字')
  const until = (await ask('输入所选模型中最早的免费到期日，格式 YYYY/MM/DD  '))
    .trim()
    .replaceAll('/', '-')
    .replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
  if (cutoff(until) <= Date.now()) throw Error('到期日须晚于今天，请先查看剩余额度')
  const yes = await ask(
    '\n已选 ' +
      models.join('、') +
      '\n北京时间 ' +
      until +
      ' 零点起停用。\n确认每个模型都有免费余额、已开启用完即停且密钥已授权，请输入 YES  ',
  )
  if (yes.trim().toUpperCase() !== 'YES') throw Error('未确认，已取消启动')
  const target = base ? workspaceBase(base) : ''
  const secret = (await ask('粘贴百炼 API Key，然后按回车。输入时不会显示字符。', true)).trim()
  if (secret.startsWith('sk-sp-')) throw Error('请使用百炼按量付费的通用密钥，套餐密钥不适用于此试用。')
  if (
    !/^sk-[\x21-\x7e]{12,}$/.test(secret) ||
    /\*|\.\.\./.test(secret) ||
    secret.slice(secret.length / 2) === secret.slice(0, secret.length / 2)
  )
    throw Error('密钥格式不符，请复制创建时保存的完整密钥，避免粘贴脱敏值或重复粘贴。')
  if (target) await checkAccess(target, models[0], secret, request)
  return {
    ZHIYU_MODE: 'trial',
    QWEN_KEY: secret,
    QWEN_TRIAL_BASE: target,
    QWEN_TRIAL_MODELS: models.join(','),
    QWEN_TRIAL_UNTIL: until,
    QWEN_TRIAL_CONFIRMED: 'yes',
    ZHIYU_TOKEN: randomBytes(24).toString('hex'),
    ALLOWED_ORIGINS: 'http://localhost:4173,http://127.0.0.1:4173',
  }
}

async function launch() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('请在自己的电脑终端中交互启动')
  console.log(
    '知屿 · 北京百炼试用\n请先在百炼逐项确认模型仍有免费余额、用完即停已生效。知屿无法读取实时余额。',
  )
  trialChoices.forEach((model, i) => console.log('  ' + (i + 1) + '  ' + model))
  let hidden = false
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (!hidden) process.stdout.write(chunk)
      callback()
    },
  })
  const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 })
  rl.on('SIGINT', () => process.exit(1))
  let config
  try {
    const ask = async (label, secret = false) => {
      if (!secret) return rl.question(label)
      process.stdout.write(label + '\n')
      hidden = true
      try {
        return await rl.question('')
      } finally {
        hidden = false
        process.stdout.write('\n')
      }
    }
    const base = (
      await ask(
        '先粘贴百炼北京「按量付费」左侧的 OpenAI 兼容 Base URL（隐藏输入）。将用密钥只查询模型目录。直接回车可跳过检查，使用北京通用地址。',
        true,
      )
    ).trim()
    if (base) workspaceBase(base)
    config = await configureTrial(ask, { base })
    if (base) console.log('百炼模型目录验证通过。尚未验证对话权限和免费额度。')
  } finally {
    rl.close()
  }
  const relay = createRelay(config)
  relay.listen(8787, '127.0.0.1')
  await once(relay, 'listening')
  let web
  try {
    const { serveLocal } = await import('./local.mjs')
    web = serveLocal()
    await once(web, 'listening')
  } catch (e) {
    relay.close()
    throw e
  }
  console.log('\n请保持本窗口打开。打开 http://127.0.0.1:4173/zhiyu/ 后点底部「配置 AI 连接」。')
  console.log('转发服务地址为 http://127.0.0.1:8787')
  console.log('仅把下一行的临时转发口令复制到本机知屿，点「保存设置」。不要发给任何人。')
  console.log(config.ZHIYU_TOKEN)
  const finish = createInterface({ input: process.stdin, output: process.stdout, historySize: 0 })
  finish.on('SIGINT', () => finish.close())
  finish.on('close', () => {
    relay.close()
    relay.closeAllConnections()
    web.close()
    web.closeAllConnections()
  })
  finish.question('使用结束后按回车停止服务，密钥和口令均不会写入配置文件。').then(() => finish.close())
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  launch().catch((e) => {
    console.error(
      e.code === 'EADDRINUSE'
        ? '端口已占用，请先关闭之前运行的知屿窗口或本机预览服务。'
        : e.code
          ? '启动失败，请检查 Node.js 版本和发行包 dist 目录。'
          : e.message,
    )
    process.exitCode = 1
  })
