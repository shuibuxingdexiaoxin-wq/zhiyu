export const trialChoices = [
  'qwen3-vl-plus',
  'qwen3.8-27b',
  'qwen4-max',
  'deepseek-v4.1-flash',
  'qwen4-35b-a3b',
]

// Dates are displayed without a time. Stop at the beginning of that date in Beijing.
export function cutoff(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw Error('请填写百炼显示的到期日，格式为 YYYY-MM-DD')
  const day = Date.parse(date + 'T00:00:00Z')
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) throw Error('到期日无效')
  return day - 8 * 3600000
}

// A pasted URL must never redirect an API key to a non-Bailian or non-Beijing host.
export function workspaceBase(input) {
  const base = input.trim().replace(/\/$/, '')
  if (!/^https:\/\/ws-[a-z0-9-]{1,60}\.cn-beijing\.maas\.aliyuncs\.com\/compatible-mode\/v1$/.test(base))
    throw Error('请从百炼北京 API Key 页面复制按量付费左侧的 OpenAI 兼容 Base URL')
  return base
}

export const authError =
  '百炼鉴权失败（401）。请核对北京业务空间的 Base URL 和同一空间保存的完整按量付费 API Key。'

export function trialModels(env) {
  if (!env.QWEN_KEY?.trim() || env.QWEN_TRIAL_CONFIRMED !== 'yes')
    throw Error(
      '请在百炼确认剩余额度、用完即停和模型权限，再配置试用模式。普通模式需要显式设置 ZHIYU_MODE=standard',
    )
  const selected = (env.QWEN_TRIAL_MODELS || '').split(',').map((x) => x.trim())
  if (!selected.every((x) => trialChoices.includes(x))) throw Error('请选择已适配的百炼图文对话模型')
  const base = env.QWEN_TRIAL_BASE
    ? workspaceBase(env.QWEN_TRIAL_BASE)
    : 'https://dashscope.aliyuncs.com/compatible-mode/v1'
  const until = env.QWEN_TRIAL_UNTIL
  const end = cutoff(until)
  if (end <= Date.now()) throw Error('已到停用日期，请先核对百炼免费额度')
  return [...new Set(selected)].map((model) => ({
    provider: '通义千问',
    model,
    vision: true,
    until,
    end,
    url: base + '/chat/completions',
    secret: env.QWEN_KEY.trim(),
  }))
}
export const blocked = (def) => def.reason || (def.end <= Date.now() ? '已到本机设定的免费额度停用日期' : '')
