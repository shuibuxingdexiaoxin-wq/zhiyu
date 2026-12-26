import { db, ui, patch, preferences, toast, type Pref, providers, type ModelInfo } from './data'
export function endpoint(p: Pref) {
  let u: URL
  try {
    u = new URL(p.relay)
  } catch {
    throw Error('请在「我的 → 模型连接」填写转发服务地址')
  }
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !(
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname))
    )
  )
    throw Error('转发地址需要 HTTPS 或本机地址，不含口令和参数')
  return u.href.replace(/\/$/, '')
}
export class Unauthorized extends Error {}
export async function probe(p: Pref, token: string) {
  if (!token || !p.relay) throw Error('请先填写转发地址和本次口令')
  const r = await fetch(endpoint(p) + '/models', {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(12000),
  })
  if (r.status === 401) throw new Unauthorized('转发口令无效，请重新配对')
  if (r.status === 503) throw Error('请检查云端配置和免费额度到期日期')
  if (!r.ok) throw Error('连接失败，请核对转发口令与来源设置（' + r.status + '）')
  const list = (await r.json()) as ModelInfo[]
  if (
    !Array.isArray(list) ||
    !list.every(
      (m) =>
        m &&
        providers.includes(m.provider) &&
        typeof m.model === 'string' &&
        m.model.trim() &&
        typeof m.vision === 'boolean' &&
        (!m.until || typeof m.until === 'string') &&
        (!m.blocked || typeof m.blocked === 'string'),
    )
  )
    throw Error('无效的转发服务响应')
  return list
}

type Stored = { url: string; key: CryptoKey; iv: Uint8Array<ArrayBuffer>; cipher: ArrayBuffer }
const record = 'linkedDevice'
const encode = (s: string) => new TextEncoder().encode(s)
const parameters = (url: string, iv: Uint8Array<ArrayBuffer>) => ({
  name: 'AES-GCM',
  iv,
  additionalData: encode(url),
})
let generation = 0
let retry: number | undefined
const cancel = () => {
  generation++
  clearTimeout(retry)
}
const read = async () => (await db.settings.get(record))?.value as Stored | undefined
async function open(entry: Stored) {
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(parameters(entry.url, entry.iv), entry.key, entry.cipher),
  )
}
function deviceRequest(url: string, token: string, method: 'POST' | 'DELETE') {
  return fetch(url + '/devices', {
    method,
    keepalive: method === 'DELETE',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(10000),
  })
}
export async function pair(p: Pref, pass: string) {
  const url = endpoint(p)
  if (!url.startsWith('https://')) throw Error('自动连接需要 HTTPS')
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const result = await deviceRequest(url, pass, 'POST')
  if (!result.ok) throw Error('配对失败，请核对云端配对口令')
  const { token } = await result.json()
  if (typeof token !== 'string' || !/^zyd_[a-zA-Z0-9_-]{40,128}$/.test(token)) throw Error('设备凭证无效')
  const cipher = await crypto.subtle.encrypt(parameters(url, iv), key, encode(token))
  return { token, value: { url, key, iv, cipher } }
}
export async function keepDevice(value?: Stored) {
  cancel()
  if (value) await db.settings.put({ key: record, value })
  else await db.settings.delete(record)
  patch({ pairedRelay: value?.url, connecting: false })
}
export async function forgetDevice(revoke = true) {
  cancel()
  patch({ token: '', sessionRelay: '', catalog: [], pairedRelay: undefined, connecting: true })
  const dialog = ui.getState().modal
  try {
    const entry = await read()
    await db.settings.delete(record)
    if (entry && revoke) {
      try {
        const response = await deviceRequest(entry.url, await open(entry), 'DELETE')
        if (!response.ok && response.status !== 401) throw Error()
      } catch {
        toast('本机已忘记。云端撤销未确认，可更换云端配对口令让全部设备失效。')
      }
    }
  } finally {
    patch({
      connecting: false,
      ...(dialog === 'models' && ui.getState().modal === dialog ? { modal: '' } : {}),
    })
  }
}
export async function resume(attempt = 0) {
  if (ui.getState().token || ui.getState().connecting) return
  cancel()
  const current = generation
  const p = await preferences()
  const entry = await read()
  if (current !== generation || !entry || !p.relay || entry.url !== endpoint(p)) return
  patch({ pairedRelay: entry.url })
  if (!navigator.onLine) return
  patch({ connecting: true })
  try {
    const token = await open(entry)
    if (current !== generation) return
    const catalog = await probe(p, token)
    if (p.relay !== (await preferences()).relay || current !== generation || ui.getState().token) return
    patch({ token, sessionRelay: p.relay, catalog })
  } catch (e) {
    if (current !== generation) return
    if (e instanceof Unauthorized) {
      await forgetDevice(false)
      toast('配对已失效，请重新输入云端配对口令')
    } else if (attempt < 2) {
      retry = window.setTimeout(() => void resume(attempt + 1), attempt ? 15000 : 3500)
    } else toast('云端暂未连上，联网后会自动重连')
  } finally {
    if (current === generation) patch({ connecting: false })
  }
}
export async function startDevice() {
  const match = location.hash.startsWith('#/connect?')
  if (match) {
    const raw = new URLSearchParams(location.hash.split('?')[1]).get('server') || ''
    history.replaceState(null, '', location.pathname + location.search + '#/chat')
    if (/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(raw)) {
      const saved = await read()
      if (!saved) {
        patch({ suggestedRelay: raw, modal: 'models' })
        return
      }
    }
  }
  await resume()
}
