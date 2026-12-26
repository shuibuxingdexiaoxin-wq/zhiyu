import Dexie, { type Table } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { create } from 'zustand'
export const base = import.meta.env.BASE_URL
export const repository = 'https://github.com/shuibuxingdexiaoxin-wq/zhiyu'
export const types = [
  '资料',
  '错题',
  '笔记',
  '卡片',
  '知识点',
  '成绩',
  '计划',
  '记忆',
  '总结',
  '打印',
  '收藏',
] as const
export type Kind = (typeof types)[number]
export type Status = '待开始' | '进行中' | '暂停' | '已跳过' | '已结束'
export interface Item {
  id: string
  kind: Kind
  title: string
  text: string
  created: number
  updated: number
  subject?: string
  tags?: string
  folder?: string
  star?: boolean
  trash?: boolean
  original?: string
  file?: string
  image?: string
  link?: string
  digest?: string
  format?: string
  page?: number
  viewed?: number
  source?: string
  refs?: string[]
  category?: string
  answer?: string
  attempt?: string
  reason?: string
  level?: string
  date?: string
  score?: number
  total?: number
  due?: number
  interval?: number
  minutes?: number
  status?: Status
  elapsed?: number
  started?: number
  confirmed?: boolean
  allowed?: boolean
  importance?: number
  expires?: string
  sheet?: Layout
  summaryKey?: string
  parts?: { title: string; text: string; answer?: string; image?: string; kind: Kind }[]
}
export interface Layout {
  land: boolean
  dual: boolean
  margin: number
  font: number
  space: number
  ink: boolean
  answers: '另起一页' | '不显示' | '紧跟题目'
  head: string
  foot: string
  number: boolean
}
export interface Chunk {
  id: string
  owner: string
  page: number
  excerpt: string
  section: string
  offset: number
}
export interface Ref extends Chunk {
  title: string
}
export interface Msg {
  role: 'user' | 'assistant'
  content: string
  images?: string[]
  refs?: Ref[]
  model?: string
}
export interface Thread {
  id: string
  title: string
  messages: Msg[]
  updated: number
  star?: boolean
  archived?: boolean
  category?: string
}
export const providers = ['DeepSeek', '通义千问', '兼容接口'] as const
export type Provider = (typeof providers)[number]
export type ModelInfo = {
  pairing?: boolean
  provider: Provider
  model: string
  vision: boolean
  until?: string
  blocked?: string
}
export const initial = {
  name: '',
  avatar: '',
  bot: '知屿',
  botAvatar: '',
  persona: '自然、亲切、有耐心，偶尔幽默',
  voice: '像朋友一样，尊重我的选择',
  detail: '适中',
  teaching: '一次讲一个要点，先问我想要提示还是答案',
  suggest: false,
  region: '湖北省孝感市',
  grade: '初三',
  book: '',
  goal: '',
  subjects: ['语文', '数学', '英语', '物理', '化学', '历史', '道德与法治', '体育'],
  hidden: [] as string[],
  folders: [] as string[],
  color: '跟随系统',
  font: 16,
  guide: true,
  home: ['拍照答疑', '整理笔记', '复习计划', '随便聊聊'],
  plans: true,
  countdown: '',
  school: '',
  energy: '还不错',
  mode: '轻松复习',
  mins: 30,
  holiday: 0,
  memory: false,
  analysis: false,
  autoFile: false,
  auto: false,
  autoMemory: false,
  notify: true,
  backup: 0,
  searches: [] as string[],
  relay: '',
  provider: 'DeepSeek' as Provider,
  models: { DeepSeek: 'deepseek-flash', 通义千问: 'qwen3-vl-plus', 兼容接口: '' },
  imageModel: '通义千问' as Provider,
  studyModel: '' as Provider | '',
  vision: { DeepSeek: false, 通义千问: true, 兼容接口: false },
  context: 12000,
  limit: 0,
  rates: { DeepSeek: [0, 0], 通义千问: [0, 0], 兼容接口: [0, 0] },
}
export type Pref = typeof initial
export interface Usage {
  id: string
  time: number
  model: string
  input: number
  output: number
  estimate: boolean
  cost: number | null
}
class Island extends Dexie {
  items!: Table<Item, string>
  files!: Table<{ id: string; blob: Blob }, string>
  threads!: Table<Thread, string>
  chunks!: Table<Chunk, string>
  settings!: Table<{ key: string; value: unknown }, string>
  usage!: Table<Usage, string>
  constructor() {
    super('zhiyu.local.v1')
    this.version(1).stores({
      items: 'id,kind,updated,subject,digest',
      threads: 'id,updated',
      settings: 'key',
      files: 'id',
      chunks: 'id,owner',
      usage: 'id,time',
    })
  }
}
export const db = new Island()
export const uid = () => crypto.randomUUID()
export const stamp = (t = Date.now()) =>
  new Date(t).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
export const today = (t = Date.now()) =>
  new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10)
export const newItem = (kind: Kind, attrs: Partial<Item> = {}): Item => ({
  kind,
  id: uid(),
  title: '',
  text: '',
  created: Date.now(),
  updated: Date.now(),
  ...attrs,
})
export const makeThread = (): Thread => ({ id: uid(), messages: [], title: '新对话', updated: Date.now() })
export async function preferences() {
  return {
    ...initial,
    ...Object.fromEntries(
      (await db.settings.toArray()).filter((r) => Object.hasOwn(initial, r.key)).map((r) => [r.key, r.value]),
    ),
  } as Pref
}
export const setPref = (p: Partial<Pref>) =>
  db.settings.bulkPut(Object.entries(p).map(([key, value]) => ({ key, value })))
export const usePref = () => useLiveQuery(preferences, [], initial)
export function useItems(kind?: Kind, trash = false) {
  return useLiveQuery(
    async () =>
      (await (kind ? db.items.where({ kind }) : db.items).toArray())
        .filter((i) => !!i.trash === trash)
        .sort((a, b) => Number(!!b.star) - Number(!!a.star) || b.updated - a.updated),
    [kind, trash],
    [] as Item[],
  )
}
export function makeChunks(i: Item) {
  const parts: Chunk[] = []
  let section = '',
    pos = 0
  i.text.split('\f').forEach((page, k) => {
    for (let start = 0; start < page.length; start += 680) {
      const excerpt = page.slice(start, start + 760)
      const h = excerpt.match(/^(?:#{1,5}\s+|第.{1,10}[章节单元课]).{0,48}/m)
      if (h) section = h[0]
      if (excerpt.trim())
        parts.push({
          id: i.id + '-' + parts.length,
          owner: i.id,
          page: k + 1,
          excerpt,
          section,
          offset: pos + start,
        })
    }
    pos += page.length + 1
  })
  return parts
}
export async function save(i: Item, blob?: Blob) {
  const data = { ...i, title: i.title.trim() || i.text.slice(0, 26) || i.kind, updated: Date.now() }
  await db.transaction('rw', db.items, db.chunks, db.files, async () => {
    const prev = await db.items.get(data.id)
    if (data.kind === '资料' || data.kind === '笔记') {
      if (prev?.text !== data.text || prev.trash !== data.trash || prev?.title !== data.title) {
        await db.chunks.where({ owner: data.id }).delete()
        if (!data.trash) await db.chunks.bulkPut(makeChunks(data))
      }
    }
    if (blob) {
      data.file = data.id
      await db.files.put({ id: data.id, blob })
    }
    await db.items.put(data)
  })
  return data
}
export async function erase(i: Item) {
  if (!i.trash && i.kind === '资料') return save({ ...i, trash: true })
  await db.transaction('rw', db.items, db.files, db.chunks, async () => {
    await db.files.delete(i.id)
    await db.chunks.where({ owner: i.id }).delete()
    await db.items.delete(i.id)
  })
}
export function terms(q: string) {
  const ws = q.toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]+/g) || []
  return [
    ...new Set(
      ws.flatMap((w) =>
        w.length < 3 || /^\w/.test(w)
          ? [w]
          : [w, ...Array.from({ length: w.length - 1 }, (_, n) => w.slice(n, n + 2))],
      ),
    ),
  ].filter(
    (w) =>
      ![
        '帮我',
        '这个',
        '一下',
        '什么',
        '怎么',
        '请问',
        '整理',
        '根据',
        '分析',
        '资料',
        '一下',
        '解释',
        '文档',
        '总结',
        '内容',
      ].includes(w),
  )
}
export function rank(text: string, words: string[]) {
  const s = text.toLowerCase()
  return words.reduce((score, w) => score + (s.includes(w) ? Math.min(12, w.length) : 0), 0)
}
export async function findRefs(q: string, ids: string[] = [], cap = 5): Promise<Ref[]> {
  const allowed = (await db.items.toArray()).filter((r) => !r.trash && (!ids.length || ids.includes(r.id)))
  const titles = new Map(allowed.map((i) => [i.id, i.title]))
  const words = terms(q)
  const chunks = ids.length ? await db.chunks.where('owner').anyOf(ids).toArray() : await db.chunks.toArray()
  const sorted = chunks
    .filter((c) => titles.has(c.owner))
    .map((c) => ({
      v: { ...c, title: titles.get(c.owner)! },
      score: rank(c.excerpt + ' ' + c.section + ' ' + titles.get(c.owner), words),
    }))
    .filter((c) => ids.length || c.score > 0)
    .sort((a, b) => b.score - a.score)
  const picks = new Set<(typeof sorted)[number]>()
  for (const id of ids) {
    const m = sorted.find((v) => v.v.owner === id)
    if (m) picks.add(m)
  }
  for (const entry of sorted) {
    if (picks.size >= cap) break
    picks.add(entry)
  }
  return [...picks].slice(0, cap).map((a) => a.v)
}
export const activeSubjects = (p: Pref) => p.subjects.filter((s) => !p.hidden.includes(s))
export const match = (i: Item, q: string) =>
  [i.title, i.text, i.answer, i.subject, i.tags, i.folder, i.reason, i.category, i.original]
    .join(' ')
    .toLowerCase()
    .includes(q.toLowerCase().trim())
export const describe = (i: Item) =>
  [
    i.title,
    i.text,
    i.attempt && '原作答 ' + i.attempt,
    i.reason,
    i.answer && '答案 ' + i.answer,
    i.level,
    i.score !== undefined && i.score + '/' + i.total,
    i.minutes && i.minutes + ' 分钟',
    i.status,
  ]
    .filter(Boolean)
    .join('\n')
export type Page = 'chat' | 'library' | 'study' | 'print' | 'me'
export const page = (): Page =>
  ['library', 'study', 'print', 'me'].includes(location.hash.slice(2).split('/')[0])
    ? (location.hash.slice(2).split('/')[0] as Page)
    : 'chat'
export function go(to: Page) {
  location.hash = '/' + to
}
type UI = {
  error: string
  online: boolean
  token: string
  sessionRelay: string
  pairedRelay?: string
  connecting?: boolean
  suggestedRelay?: string
  catalog: ModelInfo[]
  modal: string
  edit?: Item
  ref?: Ref
  read?: string
  thread: Thread
  temp: boolean
  draft: string
  context: string[]
  images: string[]
  preparingPhoto?: symbol
  tab: string
  libraryTab: string
  progress: string
  busy: boolean
  selected: string
  printing?: Item
  request?: '总结' | '练习' | '错题' | '卡片' | '分析' | '组卷' | '记忆' | '计划' | '提分' | '章节'
  lastReturn?: string
}
export const ui = create<UI>(() => ({
  error: '',
  online: navigator.onLine,
  token: '',
  sessionRelay: '',
  catalog: [],
  modal: '',
  thread: makeThread(),
  temp: false,
  draft: '',
  context: [],
  images: [],
  tab: '概览',
  libraryTab: '我的资料',
  progress: '',
  busy: false,
  selected: '',
}))
export const patch = ui.setState
let timeout: number
export function toast(error: string) {
  patch({ error })
  window.clearTimeout(timeout)
  timeout = window.setTimeout(() => patch({ error: '' }), 4200)
}
export function fail(e: unknown) {
  toast(
    (e as Error)?.name?.includes('Quota')
      ? '本地空间不足，请先备份并清理资料。'
      : (e as Error)?.message || '操作失败，请重试',
  )
}
export function openEdit(edit: Item) {
  patch({ modal: 'edit', edit })
}
export function openDoc(i: Item, ref?: Ref) {
  patch({ modal: 'read', read: i.id, ref })
  db.items.update(i.id, { viewed: Date.now(), page: ref?.page || i.page || 1 })
}
export function newChat(temp = false, t = makeThread()) {
  if (ui.getState().busy) return toast('请先停止当前回答')
  patch({
    thread: t,
    modal: '',
    temp,
    draft: '',
    images: [],
    preparingPhoto: undefined,
    context: [],
    request: undefined,
  })
  go('chat')
}
export function ask(draft: string, items: Item[] = [], request?: UI['request'], images: string[] = []) {
  if (ui.getState().busy) return toast('请先停止当前回答')
  newChat()
  patch({ draft, context: items.map((i) => i.id), images, request })
  setTimeout(() => document.querySelector<HTMLTextAreaElement>('#prompt')?.focus(), 120)
}
export function printItem(i: Item) {
  patch({ printing: i, modal: '' })
  go('print')
}
export function download(data: Blob | string, name: string) {
  const url = URL.createObjectURL(
    typeof data === 'string' ? new Blob([data], { type: 'text/plain;charset=utf-8' }) : data,
  )
  const el = document.createElement('a')
  el.href = url
  el.download = name.replace(/[\\/:*?"<>|]/g, '-')
  el.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export const dataURL = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const f = new FileReader()
    f.onload = () => resolve(String(f.result))
    f.onerror = reject
    f.readAsDataURL(file)
  })
export const safeLink = (s: string) => {
  try {
    const u = new URL(s)
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ''
  } catch {
    return ''
  }
}
export const isPhoto = (s?: string) => !!s && /^data:image\/(png|webp|jpeg|gif);base64,/i.test(s)
