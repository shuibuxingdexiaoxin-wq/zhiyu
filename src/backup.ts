import {
  db,
  dataURL,
  download,
  setPref,
  makeChunks,
  today,
  initial,
  types,
  isPhoto,
  safeLink,
  type Item,
  type Thread,
  type Usage,
} from './data'
const enc = new TextEncoder(),
  dec = new TextDecoder()
const raw = (s: string) => Uint8Array.from(atob(s.slice(s.indexOf(',') + 1)), (c) => c.charCodeAt(0))
interface Exported {
  format: 'zhiyu'
  version: number
  items: Item[]
  threads: Thread[]
  usage: Usage[]
  settings: { key: string; value: unknown }[]
  files: { id: string; type: string; data?: string }[]
}
async function key(pw: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', iterations: 600000, hash: 'SHA-256', salt },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export async function encrypt(bytes: Uint8Array<ArrayBuffer>, pw: string) {
  if (pw.length < 10) throw Error('备份密码请至少使用 10 个字符')
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pw, salt), bytes)
  return new Blob(['ZYB1', salt, iv, ciphertext])
}
export async function decrypt(bytes: Uint8Array<ArrayBuffer>, pw: string) {
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(20, 32) },
        await key(pw, bytes.slice(4, 20)),
        bytes.slice(32),
      ),
    )
  } catch {
    throw Error('密码错误或备份已损坏')
  }
}
const userSettings = (s: Exported['settings']) =>
  s.filter(
    (i) =>
      Object.hasOwn(initial, i.key) &&
      !['relay', 'analysis', 'memory', 'autoFile', 'auto', 'autoMemory'].includes(i.key),
  )
export async function backup(zip: boolean, password = '') {
  const { zipSync } = await import('fflate')
  const entries: Record<string, Uint8Array> = {}
  const { items, threads, usage, settings, files } = await db.transaction('r', db.tables, async () => ({
    items: await db.items.toArray(),
    threads: await db.threads.toArray(),
    usage: await db.usage.toArray(),
    settings: await db.settings.toArray(),
    files: await db.files.toArray(),
  }))
  const data: Exported = {
    format: 'zhiyu',
    version: 2,
    items,
    threads,
    usage,
    settings: userSettings(settings),
    files: [],
  }
  for (const f of files) {
    const row = { id: f.id, type: f.blob.type }
    if (zip) {
      entries['originals/' + f.id] = new Uint8Array(await f.blob.arrayBuffer())
      data.files.push(row)
    } else data.files.push({ ...row, data: await dataURL(f.blob) })
  }
  const bytes = enc.encode(JSON.stringify(data))
  entries['zhiyu.json'] = bytes
  const payload = zip ? new Uint8Array(zipSync(entries, { level: 4 })) : bytes
  download(
    password ? await encrypt(payload, password) : new Blob([payload]),
    '知屿备份-' + today() + (password ? '.zyb' : zip ? '.zip' : '.json'),
  )
  await setPref({ backup: Date.now() })
}
export async function inspect(file: File, password = '') {
  const { unzipSync } = await import('fflate')
  let bytes = new Uint8Array(await file.arrayBuffer())
  if (dec.decode(bytes.slice(0, 4)) === 'ZYB1') bytes = await decrypt(bytes, password)
  let entries: Record<string, Uint8Array> = {}
  if (bytes[0] === 80 && bytes[1] === 75) {
    let size = 0
    entries = unzipSync(bytes, {
      filter: (e) => {
        size += e.originalSize
        if (size > 800000000) throw Error('解压体积过大')
        return e.name === 'zhiyu.json' || /^originals\/[\w-]+$/.test(e.name)
      },
    })
    if (!entries['zhiyu.json']) throw Error('找不到知屿备份清单')
    bytes = new Uint8Array(entries['zhiyu.json'])
  }
  const b: Exported = JSON.parse(dec.decode(bytes))
  if (b.format !== 'zhiyu' || ![1, 2].includes(b.version)) throw Error('不支持此备份版本')
  if (b.version === 1) {
    b.usage ??= []
    b.files ??= []
    b.settings ??= []
    b.version = 2
  }
  if (![b.items, b.threads, b.usage, b.files, b.settings].every(Array.isArray)) throw Error('数据表缺失')
  const validId = (id: string) => typeof id === 'string' && /^[\w-]{1,128}$/.test(id)
  for (const i of b.items) {
    if (
      !validId(i.id) ||
      !types.includes(i.kind) ||
      typeof i.title !== 'string' ||
      typeof i.text !== 'string' ||
      (i.image && !isPhoto(i.image)) ||
      (i.link && !safeLink(i.link))
    )
      throw Error('无效的学习记录')
    if (
      i.parts &&
      (!Array.isArray(i.parts) ||
        i.parts.some(
          (x) =>
            !x || typeof x.title !== 'string' || typeof x.text !== 'string' || (x.image && !isPhoto(x.image)),
        ))
    )
      throw Error('打印历史格式无效')
    if (i.kind === '记忆' || i.kind === '总结') i.allowed = false
  }
  for (const t of b.threads)
    if (
      !validId(t.id) ||
      typeof t.title !== 'string' ||
      !Array.isArray(t.messages) ||
      t.messages.some(
        (m) =>
          !['user', 'assistant'].includes(m.role) ||
          typeof m.content !== 'string' ||
          m.images?.some((s) => !isPhoto(s)),
      )
    )
      throw Error('无效的对话')
  const files = b.files.map((f) => {
    if (!validId(f.id)) throw Error('原始文件编号错误')
    const arr = f.data ? raw(f.data) : entries['originals/' + f.id]
    if (!arr) throw Error('备份缺少原始文件')
    return { id: f.id, blob: new Blob([new Uint8Array(arr)], { type: f.type }) }
  })
  const settings = userSettings(b.settings).filter((r) => {
    const sample = initial[r.key as keyof typeof initial]
    if (['avatar', 'botAvatar'].includes(r.key) && r.value && !isPhoto(String(r.value))) return false
    if (Array.isArray(sample)) return Array.isArray(r.value) && r.value.every((v) => typeof v === 'string')
    if (typeof sample === 'object')
      return (
        !!r.value &&
        typeof r.value === 'object' &&
        Object.keys(sample).every(
          (k) =>
            typeof (sample as any)[k] === typeof (r.value as any)[k] &&
            (!Array.isArray((sample as any)[k]) || Array.isArray((r.value as any)[k])),
        )
      )
    return typeof r.value === typeof sample
  })
  const duplicates =
    (await db.items.bulkGet(b.items.map((i) => i.id))).filter(Boolean).length +
    (await db.threads.bulkGet(b.threads.map((i) => i.id))).filter(Boolean).length
  return {
    label:
      b.items.length +
      ' 条记录、' +
      b.threads.length +
      ' 个对话、' +
      files.length +
      ' 份原件，其中 ' +
      duplicates +
      ' 条记录或对话编号重复。',
    async restore(mode: string) {
      await db.transaction('rw', db.tables, async () => {
        if (mode === '清空后恢复') await Promise.all(db.tables.map((t) => t.clear()))
        for (const r of b.items) {
          if (mode === '跳过重复' && (await db.items.get(r.id))) continue
          await db.items.put(r)
          await db.chunks.where({ owner: r.id }).delete()
          if (!r.trash && ['资料', '笔记'].includes(r.kind)) await db.chunks.bulkPut(makeChunks(r))
        }
        for (const r of files) if (mode !== '跳过重复' || !(await db.files.get(r.id))) await db.files.put(r)
        for (const r of b.threads)
          if (mode !== '跳过重复' || !(await db.threads.get(r.id))) await db.threads.put(r)
        for (const r of b.usage) if (mode !== '跳过重复' || !(await db.usage.get(r.id))) await db.usage.put(r)
        for (const r of settings)
          if (mode !== '跳过重复' || !(await db.settings.get(r.key))) await db.settings.put(r)
      })
      location.reload()
    },
  }
}
