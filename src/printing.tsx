import { useEffect, useMemo, useRef, useState } from 'react'
import { Printer, Download, History, Plus, Camera } from 'lucide-react'
import {
  useItems,
  ui,
  patch,
  save,
  newItem,
  toast,
  fail,
  ask,
  describe,
  download,
  dataURL,
  uid,
  printItem,
  type Item,
  type Layout,
} from './data'
import { Title, Field, Switch, MD, Modal, Entry, Empty } from './ui'
import { paper, grading } from './ai'
const templates = [
  '自选学习资料',
  '专项练习卷',
  '综合模拟卷',
  '历史错题重练卷',
  '知识点清单',
  '公式汇总',
  '单词默写纸',
  '古诗文默写纸',
  '化学方程式练习',
  '背诵提纲',
  '作文素材',
  'AI 对话笔记',
  '学习计划',
  '返校学习包',
  '空白答题纸',
]
const defaults: Layout = {
  land: false,
  dual: false,
  margin: 15,
  font: 12,
  space: 2,
  ink: true,
  answers: '另起一页',
  head: '知屿 · 学习资料',
  foot: '',
  number: true,
}
type Block = { s: string; img?: string; gap?: number; answer?: boolean; rule?: boolean }
function blocks(i: Item, items: Item[], layout: Layout) {
  const questions: Block[] = [],
    answers: Block[] = []
  const add = (s: string, a = '', img?: string, gap = 0) => {
    const chunks = s.split(/\n\s*\n/).filter(Boolean)
    if (!chunks.length && img) chunks.push('')
    for (let j = 0; j < chunks.length; j++)
      questions.push({ s: chunks[j], img: j ? undefined : img, gap: j === chunks.length - 1 ? gap : 0 })
    if (a && layout.answers === '另起一页') answers.push({ s: a, answer: true })
    if (a && layout.answers === '紧跟题目') questions.push({ s: '**解析**　' + a })
  }
  if (i.image) add('', '', i.image)
  let counter = 0
  for (const part of i.text.split(/\n\s*\n/)) {
    if (!part.trim()) continue
    const [q, ...a] = part.split(/\n答案[：:]/)
    if (a.length) counter++
    const num = q.match(/^\s*(\d+)[.、．]/)?.[1] || String(counter)
    add(
      a.length && !/^\s*\d+[.、．]/.test(q) ? num + '、' + q : q,
      a.length ? num + '、' + a.join('\n') : '',
      undefined,
      a.length ? layout.space : 0,
    )
  }
  items.forEach((r, k) => {
    const idx = counter + k + 1 + '、'
    const q = ['错题', '卡片'].includes(r.kind)
    const title = r.title + (r.text ? '\n\n' + r.text : '')
    add((q ? idx : '### ') + title, r.answer ? idx + r.answer : '', r.image, q ? layout.space : 0)
  })
  if (i.title === '空白答题纸' && !items.length && !i.text)
    for (let k = 1; k <= 10; k++) questions.push({ s: k + '.　', gap: layout.space, rule: true })
  return [...questions, ...answers]
}
function Piece({ b }: { b: Block }) {
  return (
    <div className="piece">
      <MD s={b.s.replace(/\$([，。；、：])/g, '$\u2060$1')} />
      {b.img && <img src={b.img} />}
      {!!b.gap && Array.from({ length: b.gap }, (_, k) => <div className="rule" key={k} />)}
    </div>
  )
}
type Column = { parts: Block[]; answer: boolean }
type Sheet = { cols: Column[]; answer: boolean }
// The canvas renderer clones into a temporary document. A fresh frame may have
// no offline controller. Copy the app's own CSS and math fonts into that frame.
async function printableCSS() {
  let styles = ''
  for (const sheet of document.styleSheets) {
    if (sheet.href && new URL(sheet.href).origin !== location.origin) continue
    try {
      styles += [...sheet.cssRules].map((rule) => rule.cssText).join('\n') + '\n'
    } catch {
      continue
    }
  }
  const fonts = new Set([...styles.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)].map((m) => m[1]))
  await Promise.all(
    [...fonts].map(async (src) => {
      const url = new URL(src, location.href)
      if (url.origin !== location.origin) return
      const res = await fetch(url)
      if (res.ok) {
        const data = await dataURL(await res.blob())
        styles = styles.replaceAll(src, data)
      }
    }),
  )
  return styles
}
const px = 96 / 25.4
function Paper({ draft, settings, records }: { draft: Item; settings: Layout; records: Item[] }) {
  const probe = useRef<HTMLDivElement>(null),
    zone = useRef<HTMLDivElement>(null)
  const [sheets, S] = useState<Sheet[]>([]),
    [scale, Z] = useState(0.5),
    [warn, W] = useState(''),
    [wait, T] = useState(false)
  const l = settings,
    w = (l.land ? 297 : 210) * px,
    h = (l.land ? 210 : 297) * px,
    margin = l.margin * px,
    n = l.dual ? 2 : 1
  const cw = (w - 2 * margin - 26 * (n - 1)) / n,
    ch = h - margin * 2 - 110
  const pieces = useMemo(() => blocks(draft, records, l), [draft, records, l])
  useEffect(() => {
    const ob = new ResizeObserver(([r]) => Z(Math.min(1, r.contentRect.width / w)))
    ob.observe(zone.current!)
    return () => ob.disconnect()
  }, [w])
  useEffect(() => {
    let alive = true
    async function paginate() {
      const el = probe.current!
      await document.fonts.ready
      await Promise.all([...el.querySelectorAll('img')].map((img) => img.decode().catch(() => {})))
      if (!alive) return
      const pages: Sheet[] = []
      let room = 0,
        bad = false
      function place(b: Block, height: number) {
        let pg = pages.at(-1)
        if (!pg || pg.answer !== !!b.answer || (height > room && pg.cols.length === n)) {
          pg = { answer: !!b.answer, cols: [] }
          pages.push(pg)
          room = 0
        }
        if (height > room || !pg.cols.length) {
          pg.cols.push({ parts: [], answer: pg.answer })
          room = ch
        }
        pg.cols.at(-1)!.parts.push(b)
        room -= height
      }
      pieces.forEach((b, j) => {
        const node = el.children[j] as HTMLElement
        const height = Math.ceil(node.getBoundingClientRect().height) + 2
        if (
          Array.from(node.querySelectorAll('.katex-display,.scroll,.md,pre')).some(
            (x) => x.scrollWidth > x.clientWidth + 2,
          )
        )
          bad = true
        if (height <= ch) {
          place(b, height)
          return
        }
        const lines = b.s.split(/(?<=。|！|？|\n|；)|(?<=.{100})\s/u)
        const split = lines.flatMap((s) =>
          s.length > 140 && !s.includes('$') ? s.match(/.{1,115}/gu) || [s] : [s],
        )
        if (split.length < 2) {
          bad = true
          place(b, height)
          return
        }
        const test = node.cloneNode(false) as HTMLElement
        el.appendChild(test)
        split.forEach((s, k) => {
          const part = { ...b, s, img: k === 0 ? b.img : undefined, gap: k === split.length - 1 ? b.gap : 0 }
          test.textContent = s
          const est =
            Math.ceil(test.getBoundingClientRect().height) + (part.img ? 320 : 0) + (part.gap || 0) * 28 + 28
          if (est > ch) bad = true
          place(part, est)
        })
        test.remove()
      })
      W(bad ? '有过宽公式、表格或超长题目，请改用单栏、缩小字号或分段。' : '')
      S(pages)
    }
    const timer = setTimeout(() => void paginate().catch(fail), 120)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [pieces, w, h, cw, ch, n])
  async function output(pdf: boolean) {
    const pages = [...document.querySelectorAll<HTMLElement>('#papers .paper')]
    if (!pages.length) return toast('请先添加打印内容')
    if (
      warn ||
      pages.some((x) =>
        [...x.querySelectorAll('.col,.paperhead,.paperfoot')].some(
          (e) => e.scrollHeight > e.clientHeight + 2,
        ),
      )
    )
      return toast('检测到内容溢出，请调整字号、页边距或拆分过长题目后重试')
    T(true)
    try {
      await document.fonts.ready
      if (pdf) {
        const [{ default: html2canvas }, { PDFDocument }] = await Promise.all([
          import('html2canvas'),
          import('pdf-lib'),
        ])
        const doc = await PDFDocument.create()
        const css = await printableCSS()
        for (const el of pages) {
          const canvas = await html2canvas(el, {
            scale: 2,
            backgroundColor: '#ffffff',
            logging: false,
            width: Math.ceil(w),
            height: Math.ceil(h),
            windowWidth: Math.max(1300, innerWidth),
            ignoreElements: (node) => node.tagName === 'LINK' && node.getAttribute('rel') === 'stylesheet',
            onclone: async (d) => {
              const tag = d.createElement('style')
              tag.textContent = css
              d.head.appendChild(tag)
              d.querySelectorAll<HTMLElement>('.paper').forEach((node) => {
                node.style.transform = 'none'
                node.style.position = 'relative'
              })
              d.querySelectorAll<HTMLElement>('.paperslot').forEach((e) => {
                e.style.width = w + 'px'
                e.style.height = h + 'px'
              })
              d.querySelectorAll('style[data-preview]').forEach((e) => e.remove())
              const head = d.querySelector<HTMLElement>('.paperhead')
              if (!head || head.offsetHeight !== 78) throw Error('打印样式未就绪，请重新载入后再试。')
              await d.fonts.ready
            },
          })
          const bitmap = await doc.embedJpg(canvas.toDataURL('image/jpeg', 0.95))
          const page = doc.addPage([w * 0.75, h * 0.75])
          page.drawImage(bitmap, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
          canvas.width = 1
        }
        const bytes = await doc.save()
        download(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), draft.title + '.pdf')
      } else window.print()
      const history = newItem('打印', {
        ...draft,
        id: uid(),
        sheet: l,
        created: Date.now(),
        updated: Date.now(),
        refs: [],
        parts: records.map(({ title, text, image, answer, kind }) => ({ title, text, image, answer, kind })),
        source: draft.id,
      })
      await save(history)
    } catch (e) {
      fail(e)
    } finally {
      T(false)
    }
  }
  const style = {
    fontSize: l.font + 'pt',
    color: l.ink ? '#151515' : '#193853',
    fontFamily: '"Microsoft YaHei","PingFang SC",sans-serif',
  }
  return (
    <div className="proof stack" ref={zone}>
      <style>{'@page{size:A4 ' + (l.land ? 'landscape' : 'portrait') + ';margin:0}'}</style>
      <div className="between wrap screen">
        <h3>A4 预览 · {sheets.length} 页</h3>
        <div className="row wrap small">
          <button disabled={wait || !sheets.length} onClick={() => output(true)}>
            <Download />
            {wait ? '正在排版' : '下载 PDF'}
          </button>
          <button className="primary" disabled={wait || !sheets.length} onClick={() => output(false)}>
            <Printer />
            系统打印
          </button>
        </div>
      </div>
      {warn && <small className="warn">{warn}</small>}
      <div ref={probe} className="measure" style={{ ...style, width: cw }}>
        {pieces.map((b, j) => (
          <Piece key={j} b={b} />
        ))}
      </div>
      {!pieces.length && <Empty title="添加想带走的内容" desc="选择本机记录，或直接编写一份资料。" />}
      <div id="papers">
        {sheets.map((page, k) => (
          <div className="paperslot" key={k} style={{ width: w * scale, height: h * scale }}>
            <div
              className={'paper ' + (l.ink ? 'ink' : '')}
              style={{ ...style, width: w, height: h, padding: margin, transform: 'scale(' + scale + ')' }}
            >
              <div className="paperhead">
                <small>{l.head}</small>
                <h2>{page.answer ? '参考答案与解析' : draft.title}</h2>
              </div>
              <div className="columns">
                {page.cols.map((col, j) => (
                  <div key={j} className="col" style={{ width: cw, height: ch }}>
                    {col.parts.map((b, k) => (
                      <Piece b={b} key={k} />
                    ))}
                  </div>
                ))}
              </div>
              <div className="paperfoot">
                <span>{l.foot}</span>
                {l.number && (
                  <span>
                    {k + 1} / {sheets.length}
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
export function Printing() {
  const { printing, modal } = ui(),
    all = useItems()
  const [empty] = useState(() => newItem('打印', { title: templates[0] })),
    [q, Q] = useState('')
  const draft = printing || empty
  const settings = draft.sheet || defaults
  const records = useMemo(
    () => [
      ...(draft.parts || []).map((part, k) => newItem(part.kind, { ...part, id: 'snapshot-' + k })),
      ...(draft.refs || []).map((id) => all.find((i) => i.id === id)).filter((i): i is Item => !!i),
    ],
    [draft.refs, draft.parts, all],
  )
  function update(fields: Partial<Item>) {
    patch({ printing: { ...draft, ...fields } })
  }
  function change(fields: Partial<Layout>) {
    update({ sheet: { ...settings, ...fields } })
  }
  function pack(pages: number) {
    const groups = [
      ['本次学习重点', '笔记'],
      ['尚未掌握', '知识点'],
      ['错题重练', '错题'],
      ['公式与单词', '卡片'],
      ['学习安排', '计划'],
    ]
    const text = groups
      .map(([name, kind]) => {
        const list = all
          .filter((i) => i.kind === kind && (!i.level || !['基本掌握', '熟练掌握'].includes(i.level)))
          .slice(0, pages || 6)
        return list.length
          ? '### ' +
              name +
              '\n' +
              list
                .map(
                  (i) =>
                    '• ' +
                    i.title +
                    ' ' +
                    i.text.slice(0, pages ? 60 : 260) +
                    (i.answer ? '\n答案：' + i.answer : ''),
                )
                .join('\n\n')
          : ''
      })
      .filter(Boolean)
      .join('\n\n')
    if (!text) return toast('请先添加笔记、知识点、错题、卡片或计划')
    if (!confirm('使用最近的本机记录替换当前打印草稿？')) return
    update({
      title: '返校学习包',
      parts: [],
      refs: [],
      image: '',
      text: text + '\n\n### 想请教老师的问题\n_______________________________',
      sheet: { ...defaults, font: pages === 1 ? 10 : 12, space: 1 },
    })
  }
  return (
    <div className="page printpage stack">
      <Title name="打印中心">
        <button onClick={() => patch({ modal: 'printHistory' })}>
          <History />
          历史
        </button>
        <button
          onClick={() => {
            if (confirm('清空当前打印草稿？')) patch({ printing: newItem('打印', { title: templates[0] }) })
          }}
        >
          新建
        </button>
      </Title>
      <div className="printsplit">
        <div className="stack panel config">
          <button
            className="mobile"
            onClick={() => document.querySelector('.proof')?.scrollIntoView({ behavior: 'smooth' })}
          >
            查看预览与下载
          </button>
          <Field
            label="打印类型"
            value={templates.includes(draft.title) ? draft.title : ''}
            options={['', ...templates]}
            set={(title) =>
              update({
                title,
                refs:
                  title === '历史错题重练卷'
                    ? all.filter((i) => i.kind === '错题').map((i) => i.id)
                    : title === '学习计划'
                      ? all.filter((i) => i.kind === '计划').map((i) => i.id)
                      : draft.refs,
              })
            }
          />
          <Field label="资料标题" value={draft.title} set={(title) => update({ title })} />
          <Field
            label="打印正文"
            area
            hint={'空一行分题，答案另起一行写「答案：…」'}
            value={draft.text}
            set={(text) => update({ text })}
          />
          <div className="row wrap small">
            <button onClick={() => patch({ modal: 'pickPrint' })}>
              <Plus />
              从本机选择
            </button>
            <button
              onClick={() =>
                ask(
                  '制作' +
                    draft.title +
                    '。' +
                    draft.text +
                    '。' +
                    paper +
                    (draft.parts?.map((r) => r.title + ' ' + r.text).join('\n') || ''),
                  records.filter((i) => !i.id.startsWith('snapshot-')),
                  '组卷',
                )
              }
            >
              AI 组卷
            </button>
          </div>
          {records.map((r, k) => (
            <div key={r.id} className="row small">
              <button
                className="grow line"
                onClick={() => {
                  const text = prompt('编辑本次打印正文，不更改原记录', r.text)
                  if (text === null) return
                  const title = prompt('打印标题', r.title)
                  if (!title) return
                  const answer = r.answer ? (prompt('答案', r.answer) ?? r.answer) : r.answer
                  update({
                    refs: [],
                    parts: records.map((i) => (i.id === r.id ? { ...r, title, text, answer } : i)),
                  })
                }}
              >
                {k + 1}. {r.title}
              </button>
              <button onClick={() => update({ refs: [], parts: records.filter((i) => i.id !== r.id) })}>
                移除
              </button>
            </div>
          ))}
          <details open>
            <summary>排版选项</summary>
            <div className="stack">
              <div className="grid">
                <Switch label="横向" on={settings.land} set={(land) => change({ land })} />
                <Switch label="双栏" on={settings.dual} set={(dual) => change({ dual })} />
                <Switch label="省墨" on={settings.ink} set={(ink) => change({ ink })} />
                <Switch label="页码" on={settings.number} set={(number) => change({ number })} />
              </div>
              <Field
                label={'页边距 ' + settings.margin + ' mm'}
                type="range"
                min={8}
                max={30}
                value={settings.margin}
                set={(s) => change({ margin: +s })}
              />
              <Field
                label={'字号 ' + settings.font + ' pt'}
                type="range"
                min={9}
                max={20}
                value={settings.font}
                set={(s) => change({ font: +s })}
              />
              <Field
                label={'答题区 ' + settings.space + ' 行'}
                type="range"
                min={0}
                max={12}
                value={settings.space}
                set={(s) => change({ space: +s })}
              />
              <Field
                label="答案"
                options={['另起一页', '不显示', '紧跟题目']}
                value={settings.answers}
                set={(v) => change({ answers: v as Layout['answers'] })}
              />
              <Field label="页眉" value={settings.head} set={(head) => change({ head })} />
              <Field label="页脚" value={settings.foot} set={(foot) => change({ foot })} />
            </div>
          </details>
          <h3>返校学习包</h3>
          <div className="row wrap small">
            {['完整', '一页精简', '两页标准'].map((s, k) => (
              <button key={k} onClick={() => pack(k)}>
                {s}
              </button>
            ))}
          </div>
          <small>页数目标仅用于选材，实际页数以右侧预览为准。答案单独计算。</small>
          <button
            onClick={() =>
              ask(
                grading + '\n印刷稿：' + [draft.text, ...records.map(describe)].join('\n').slice(0, 7000),
                [],
                '错题',
              )
            }
          >
            <Camera />
            拍照批改作答
          </button>
        </div>
        <Paper draft={draft} settings={settings} records={records} />
      </div>
      {modal === 'pickPrint' && (
        <Modal title="添加到打印队列">
          <input placeholder="搜索标题" value={q} onChange={(e) => Q(e.target.value)} />
          {all
            .filter((i) => !['打印', '记忆'].includes(i.kind) && i.title.includes(q))
            .map((i) => (
              <button
                key={i.id}
                className="line"
                onClick={() =>
                  update({
                    refs: records.includes(i)
                      ? (draft.refs || []).filter((r) => r !== i.id)
                      : [...(draft.refs || []), i.id],
                  })
                }
              >
                {records.includes(i) ? '✓ ' : ''}
                {i.kind} · {i.title}
              </button>
            ))}
          <button className="primary" onClick={() => patch({ modal: '' })}>
            完成选择
          </button>
        </Modal>
      )}
      {modal === 'printHistory' && (
        <Modal title="打印历史">
          {!all.some((i) => i.kind === '打印') && <p>打印或下载后会保留本地记录。</p>}
          {all
            .filter((i) => i.kind === '打印')
            .map((i) => (
              <Entry key={i.id} i={i} open={() => printItem({ ...i, id: uid() })}>
                <button onClick={() => ask(grading, [i], '错题')}>提交手写作答</button>
              </Entry>
            ))}
        </Modal>
      )}
    </div>
  )
}
