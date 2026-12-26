import { base, db, save, newItem, patch, toast, type Item } from './data'
const root = () => new URL(base, location.href).href
export const accept = '.pdf,.ppt,.pptx,.doc,.docx,.txt,.markdown,.md,.csv,image/jpeg,image/png,image/webp'
export async function photo(blob: Blob, max = 1800, rect = [0, 0, 100, 100]) {
  const img = new Image()
  const url = URL.createObjectURL(blob)
  try {
    img.src = url
    await img.decode()
    const [x, y, w, h] = rect,
      sw = Math.max(1, (img.naturalWidth * w) / 100),
      sh = Math.max(1, (img.naturalHeight * h) / 100)
    const ratio = Math.min(1, max / Math.max(sw, sh))
    const c = document.createElement('canvas')
    c.width = sw * ratio
    c.height = sh * ratio
    const g = c.getContext('2d')!
    g.fillStyle = 'white'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(
      img,
      (x * img.naturalWidth) / 100,
      (y * img.naturalHeight) / 100,
      sw,
      sh,
      0,
      0,
      c.width,
      c.height,
    )
    return c.toDataURL('image/jpeg', 0.88)
  } finally {
    URL.revokeObjectURL(url)
  }
}
let job: AbortController | undefined
export function cancelFile() {
  job?.abort()
  patch({ progress: '' })
}
async function pdf(file: Blob) {
  const lib = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  lib.GlobalWorkerOptions.workerSrc = worker
  return lib.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: root() + 'pdf/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: root() + 'pdf/standard_fonts/',
    wasmUrl: root() + 'pdf/wasm/',
    useSystemFonts: true,
  }).promise
}
export async function pdfPhoto(file: Blob, num: number) {
  const book = await pdf(file)
  try {
    const pg = await book.getPage(num)
    const v = pg.getViewport({ scale: 1 })
    const vp = pg.getViewport({ scale: Math.min(2, 1800 / Math.max(v.width, v.height)) })
    const c = document.createElement('canvas')
    c.width = vp.width
    c.height = vp.height
    await pg.render({ canvas: c, viewport: vp }).promise
    return c.toDataURL('image/jpeg', 0.9)
  } finally {
    await book.loadingTask.destroy()
  }
}
export async function ocr(src: string) {
  if (job) throw Error('请等待当前文件处理完成')
  const task = (job = new AbortController())
  patch({ progress: '准备本地识别引擎，首次使用需联网…' })
  try {
    const { createWorker } = await import('tesseract.js')
    const path = root() + 'ocr/'
    const w = await createWorker(['chi_sim', 'eng'], 1, {
      workerPath: path + 'worker.js',
      langPath: path,
      corePath: path + 'core.js',
      workerBlobURL: false,
      cacheMethod: 'none',
      logger: (m) => {
        if (!task.signal.aborted) patch({ progress: '本地文字识别 ' + Math.round(m.progress * 100) + '%' })
      },
      errorHandler: () => {},
    })
    try {
      task.signal.throwIfAborted()
      return await Promise.race([
        w.recognize(src).then((r) => r.data.text),
        new Promise<string>((_, reject) =>
          task.signal.addEventListener('abort', () => reject(Error('已取消识别'))),
        ),
      ])
    } finally {
      await w.terminate()
    }
  } finally {
    if (job === task) job = undefined
    patch({ progress: '' })
  }
}
export async function parseFile(file: File, signal: AbortSignal) {
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  if (file.type.startsWith('image/')) return { text: '', image: await photo(file) }
  if (['txt', 'md', 'markdown', 'csv'].includes(ext)) return { text: await file.text() }
  if (ext === 'docx') {
    const mammoth = await import('mammoth')
    return { text: (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value }
  }
  if (ext === 'pptx') {
    const { unzipSync, strFromU8 } = await import('fflate')
    let count = 0
    const z = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (e) => {
        if (!/^ppt\/slides\/slide\d+\.xml$/.test(e.name)) return false
        count += e.originalSize
        if (count > 50000000) throw Error('幻灯片解压后过大')
        return true
      },
    })
    return {
      text: Object.keys(z)
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .map((n) => {
          const xml = new DOMParser().parseFromString(strFromU8(z[n]), 'application/xml')
          return Array.from(xml.getElementsByTagNameNS('*', 't'))
            .map((t) => t.textContent)
            .join(' ')
        })
        .join('\f'),
    }
  }
  if (ext === 'pdf') {
    const book = await pdf(file)
    const pages = []
    try {
      for (let k = 1; k <= book.numPages; k++) {
        signal.throwIfAborted()
        patch({ progress: '解析 ' + file.name + ' · ' + k + ' / ' + book.numPages })
        const pg = await book.getPage(k)
        const t = await pg.getTextContent()
        pages.push(t.items.map((a) => ('str' in a ? a.str + (a.hasEOL ? '\n' : '') : '')).join(''))
        pg.cleanup()
      }
    } finally {
      await book.loadingTask.destroy()
    }
    return { text: pages.join('\f') }
  }
  throw Error('暂不解析此格式')
}
export async function ingest(files: File[], subject = '', folder = '', onSuccess?: (items: Item[]) => void) {
  if (job) throw Error('请等待上一个文件处理完成')
  const task = (job = new AbortController()),
    list: Item[] = []
  const notices = []
  try {
    for (const f of files) {
      task.signal.throwIfAborted()
      patch({ progress: '正在读取 ' + f.name })
      if (f.size > 120 * 1024 * 1024) {
        notices.push(f.name + ' 超过 120 MB，请拆分')
        continue
      }
      const digest = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer())),
      ).join('.')
      const same = await db.items.where({ digest }).first()
      if (same) {
        if (!same.trash) list.push(same)
        notices.push(same.trash ? '文件已在回收站' : '已复用相同文件')
        continue
      }
      let info: Partial<Item> = {}
      try {
        info = await parseFile(f, task.signal)
      } catch {
        notices.push(f.name + ' 仅保留原件，请转为 PDF、DOCX 或 PPTX 后重试')
      }
      task.signal.throwIfAborted()
      const title = f.name.replace(/\.[^.]+$/, '')
      const sub =
        subject ||
        ['物理', '语文', '数学', '英语', '化学', '历史', '道德与法治', '体育'].find((s) => title.includes(s))
      const item = newItem('资料', {
        ...info,
        title,
        subject: sub,
        folder,
        digest,
        original: f.name,
        format: f.type.startsWith('image/') ? '图片' : f.name.split('.').pop()?.toUpperCase(),
      })
      list.push(await save(item, f))
    }
    if (list.length) onSuccess?.(list)
    toast(notices.join(' · ') || '已保存到本机 · ' + list.length + ' 份资料')
  } finally {
    if (job === task) job = undefined
    patch({ progress: '' })
  }
}
