import { useState, useRef, useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  BookOpen,
  Upload,
  Link2,
  Search,
  ExternalLink,
  FolderPlus,
  ChevronLeft,
  ChevronRight,
  ScanText,
} from 'lucide-react'
import {
  db,
  ui,
  patch,
  useItems,
  usePref,
  setPref,
  match,
  save,
  erase,
  openEdit,
  openDoc,
  toast,
  ask,
  fail,
  newItem,
  safeLink,
  download,
} from './data'
import { accept, ingest, pdfPhoto, ocr, parseFile } from './files'
import { analyze, grading } from './ai'
import { Actions, Empty, Entry, Field, MD, Modal, Tabs, Title, enqueue } from './ui'
const official = [
  ['国家中小学智慧教育平台', 'https://basic.smartedu.cn/'],
  ['电子教材', 'https://basic.smartedu.cn/tchMaterial'],
  ['湖北省教育厅', 'https://jyt.hubei.gov.cn/'],
  ['湖北省教育考试院', 'https://www.hbea.edu.cn/'],
  ['孝感市教育局', 'http://jyj.xiaogan.gov.cn/'],
  ['孝感市人民政府', 'https://www.xiaogan.gov.cn/'],
  ['国家智慧教育公共服务平台', 'https://www.smartedu.cn/'],
]
export function Explore({ exam }: { exam: boolean }) {
  const p = usePref(),
    sites = useItems('资料').filter((i) => safeLink(i.link || ''))
  const [v, set] = useState([
    exam ? '湖北 孝感' : p.region,
    p.grade,
    '',
    p.book,
    '',
    '',
    String(new Date().getFullYear()),
    '',
  ])
  const query = (label: string) =>
    'https://www.bing.com/search?q=' + encodeURIComponent([...v, label].filter(Boolean).join(' '))
  return (
    <div className="stack">
      <h2>{exam ? '湖北 · 孝感中考' : '探索学习资源'}</h2>
      <div className="grid links">
        {official.map(([s, url]) => (
          <a href={url} target="_blank" rel="noreferrer" key={s}>
            {s}
            <ExternalLink />
          </a>
        ))}
      </div>
      {exam && (
        <div className="panel stack">
          <h3>政策原文与时间节点</h3>
          <a
            target="_blank"
            rel="noreferrer"
            href="https://jyt.hubei.gov.cn/norms/202312/t20231222_5013119.shtml"
          >
            2023 年 · 湖北省初中学业水平考试统一命题通知 ↗
          </a>
          <small>
            来源为湖北省教育厅，入口更新于
            2026-12-26。此为历史文件。报名、体育考试、文化课考试、查分、志愿和录取请按报考年份查当届通知。
          </small>
        </div>
      )}
      <div className="panel stack">
        <h3>在外部搜索</h3>
        <div className="grid">
          {['地区', '年级', '学科', '教材版本', '知识点', '类型', '年份', '难度'].map((l, n) => (
            <Field
              key={n}
              label={l}
              value={v[n]}
              set={(s) => set(v.map((a, i) => (n === i ? s : a)))}
              options={
                n === 2
                  ? ['', ...p.subjects]
                  : n === 5
                    ? [
                        '',
                        '教学视频',
                        '专题讲义',
                        '知识点总结',
                        '历年真题',
                        '模拟试卷',
                        '专项练习',
                        '作文素材',
                        '常用学习工具',
                      ]
                    : n === 7
                      ? ['', '基础', '进阶', '挑战']
                      : undefined
              }
            />
          ))}
        </div>
        {!ui.getState().online ? (
          <p>当前离线，联网后再进行外部搜索。</p>
        ) : (
          <div className="row wrap">
            <a className="primary btn" href={query('')} target="_blank" rel="noreferrer">
              搜索所选条件 <ExternalLink />
            </a>
            {(exam
              ? [
                  '湖北中考真题',
                  '孝感模拟卷',
                  '中考政策 site:gov.cn',
                  '考试时间节点 site:gov.cn',
                  '高中招生录取 site:gov.cn',
                  '复习专题',
                  '高频知识点',
                ]
              : ['电子教材', '公开课', '练习题']
            ).map((t) => (
              <a className="btn" key={t} href={query(t)} target="_blank" rel="noreferrer">
                {t.split(' ')[0]} ↗
              </a>
            ))}
          </div>
        )}
        <small>仅点击时将搜索条件交给外部网站。招生、分数和时间以当年教育部门正式公告为准。</small>
      </div>
      <h3>我的网站</h3>
      {sites.map((i) => (
        <a key={i.id} href={safeLink(i.link!)} target="_blank" rel="noreferrer">
          {i.title} ↗
        </a>
      ))}
      <button onClick={() => addLink()}>收藏链接</button>
    </div>
  )
}
function addLink() {
  const url = safeLink(prompt('网页或视频链接（http / https）') || '')
  if (url) openEdit(newItem('资料', { title: new URL(url).hostname, link: url, format: '链接' }))
  else toast('没有添加有效链接')
}
export function Library() {
  const p = usePref(),
    { libraryTab: tab } = ui(),
    input = useRef<HTMLInputElement>(null)
  const [q, query] = useState(''),
    [sub, S] = useState(''),
    [format, F] = useState(''),
    [folder, D] = useState(''),
    [view, V] = useState('全部'),
    [ids, choose] = useState<string[]>([])
  const trashed = view === '回收站',
    items = useItems('资料', trashed)
  const filtered = items
    .filter(
      (i) =>
        match(i, q) &&
        (!sub || i.subject === sub) &&
        (!format || i.format === format) &&
        (!folder || i.folder === folder) &&
        (view !== '收藏' || i.star) &&
        (view !== '最近浏览' || i.viewed),
    )
    .sort((a, b) => (view === '最近浏览' ? (b.viewed || 0) - (a.viewed || 0) : 0))
  const selected = filtered.filter((i) => ids.includes(i.id))
  const folders = [...new Set([...p.folders, ...items.map((i) => i.folder || '')])].filter(Boolean)
  function remember() {
    if (q.trim()) setPref({ searches: [q, ...p.searches.filter((z) => z !== q)].slice(0, 10) })
  }
  return (
    <div className="page stack">
      <Title name="资料中心">
        <button onClick={addLink}>
          <Link2 />
          链接
        </button>
        <button className="primary" onClick={() => input.current?.click()}>
          <Upload />
          导入资料
        </button>
      </Title>
      <input
        hidden
        type="file"
        multiple
        accept={accept}
        ref={input}
        onChange={(e) => {
          ingest(Array.from(e.target.files || []), sub, folder, (list) => {
            patch({ libraryTab: '我的资料' })
            V('全部')
            if (p.autoFile && p.analysis && list.some((i) => i.image || i.text.trim()))
              ask(
                analyze,
                list,
                '分析',
                list
                  .map((i) => i.image || '')
                  .filter(Boolean)
                  .slice(0, 6),
              )
            else if (list.length === 1) openDoc(list[0])
          }).catch(fail)
          e.target.value = ''
        }}
      />
      <Tabs
        value={tab}
        set={(libraryTab) => patch({ libraryTab })}
        list={['我的资料', '资源探索', '孝感中考']}
      />
      {tab !== '我的资料' ? (
        <Explore key={tab} exam={tab === '孝感中考'} />
      ) : (
        <>
          <div className="search">
            <Search />
            <input
              placeholder="搜索文件名、标签或正文"
              value={q}
              list="previous"
              onKeyDown={(e) => e.key === 'Enter' && remember()}
              onBlur={remember}
              onChange={(e) => query(e.target.value)}
            />
            <datalist id="previous">
              {p.searches.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </datalist>
            {!!p.searches.length && <button onClick={() => setPref({ searches: [] })}>清除历史</button>}
          </div>
          <div className="row wrap filters">
            {[
              [sub, S, '所有学科', p.subjects],
              [folder, D, '所有文件夹', folders],
              [format, F, '所有类型', [...new Set(items.map((i) => i.format || '文本'))]],
              [view, V, '', ['全部', '最近浏览', '收藏', '回收站']],
            ].map(([v, set, l, a], n) => (
              <select
                key={n}
                aria-label={String(l || '范围')}
                value={String(v)}
                onChange={(e) => (set as typeof S)(e.target.value)}
              >
                {!!l && <option value="">{String(l)}</option>}
                {(a as string[]).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            ))}
            <button
              onClick={() => {
                const name = prompt('新文件夹名称')?.trim()
                if (name) {
                  setPref({ folders: [...new Set([...p.folders, name])] })
                  D(name)
                }
              }}
            >
              <FolderPlus />
              新建
            </button>
          </div>
          {selected.length > 0 && (
            <div className="row wrap">
              <span>已选 {selected.length}</span>
              {!trashed && (
                <>
                  <button onClick={() => ask('对照这些资料，梳理共同点和不同之处', selected)}>
                    跨文档提问
                  </button>
                  <button onClick={() => enqueue(selected)}>打印</button>
                  <button
                    onClick={() => {
                      const folder = prompt('移入文件夹')
                      if (folder !== null && confirm('确认批量移动？'))
                        Promise.all(selected.map((i) => save({ ...i, folder })))
                    }}
                  >
                    移动
                  </button>
                </>
              )}
              <button
                onClick={async () => {
                  if (confirm(trashed ? '永久删除所选原件？' : '移到回收站？')) {
                    for (const i of selected) await erase(i)
                    choose([])
                  }
                }}
              >
                批量删除
              </button>
              <button onClick={() => choose([])}>取消</button>
            </div>
          )}
          {!filtered.length && (
            <Empty
              title={items.length ? '没有匹配的资料' : trashed ? '回收站是空的' : '把教材和试卷放在一起'}
              desc="支持 PDF、Word、PPTX、文本和照片，原件保留在本机。"
            />
          )}
          {filtered.map((i) => (
            <Entry
              i={i}
              key={i.id}
              open={() => openDoc(i)}
              checked={ids.includes(i.id)}
              select={() => choose(ids.includes(i.id) ? ids.filter((id) => id !== i.id) : [...ids, i.id])}
            >
              {trashed ? (
                <button onClick={() => save({ ...i, trash: false })}>恢复</button>
              ) : (
                <Actions i={i}>
                  <button onClick={() => openDoc(i)}>
                    <BookOpen />
                    阅读
                  </button>
                  <button onClick={() => ask(analyze, [i], '分析', i.image ? [i.image] : [])}>
                    分析资料
                  </button>
                </Actions>
              )}
            </Entry>
          ))}
        </>
      )}
    </div>
  )
}
export function Reader() {
  const { read, ref } = ui(),
    i = useLiveQuery(() => db.items.get(read!), [read]),
    file = useLiveQuery(() => db.files.get(read!), [read])
  const [page, P] = useState(0),
    [src, set] = useState(''),
    [show, toggle] = useState(false),
    [find, Q] = useState('')
  const pages = i?.text.split('\f') || []
  useEffect(() => {
    if (i) P(Math.max(1, Math.min(pages.length, ref?.page || i.page || 1)))
  }, [i?.id])
  useEffect(() => {
    let alive = true
    set('')
    if (file && page && i?.format === 'PDF' && (show || !pages[page - 1]?.trim()))
      pdfPhoto(file.blob, page)
        .then((s) => alive && set(s))
        .catch(fail)
    return () => {
      alive = false
    }
  }, [page, show, file, i?.format])
  if (!i || !page) return null
  const change = (k: number) => {
    P(k)
    db.items.update(i.id, { page: k })
  }
  const pic = i.image || src
  const part = pages[page - 1] || ''
  return (
    <Modal title={i.title} wide>
      <div className="row wrap small">
        <Actions i={i} />
        <button onClick={() => openEdit(i)}>编辑文字 / 标签</button>
        {file && <button onClick={() => download(file.blob, i.original || i.title)}>下载原件</button>}
        {i.link && safeLink(i.link) && (
          <a href={safeLink(i.link)} target="_blank" rel="noreferrer">
            打开链接 ↗
          </a>
        )}
      </div>
      <div className="row wrap small">
        <button onClick={() => ask(analyze, [i], '分析', pic ? [pic] : [])}>AI 分析</button>
        <button onClick={() => ask('提取教材章节和知识点', [i], '章节')}>建立章节</button>
        <button onClick={() => ask(grading, [i], '错题', pic ? [pic] : [])}>试卷批改</button>
        <button
          onClick={() =>
            openEdit(
              newItem('笔记', { title: i.title, text: part, image: pic, source: i.id, subject: i.subject }),
            )
          }
        >
          记笔记
        </button>
        <button
          onClick={() =>
            openEdit(
              newItem('错题', { title: i.title, text: part, image: pic, source: i.id, subject: i.subject }),
            )
          }
        >
          摘录错题
        </button>
      </div>
      {ref && (
        <blockquote>
          检索原文 · 第 {ref.page} 页<br />
          {ref.excerpt}
        </blockquote>
      )}
      {pages.length > 1 && (
        <>
          <div className="row wrap">
            <button disabled={page === 1} onClick={() => change(page - 1)}>
              <ChevronLeft />
            </button>
            <span>
              {page} / {pages.length}
            </span>
            <button disabled={page >= pages.length} onClick={() => change(page + 1)}>
              <ChevronRight />
            </button>
            <input
              className="grow"
              placeholder="页内关键词或章节"
              value={find}
              onChange={(e) => Q(e.target.value)}
            />
          </div>
          <div className="row wrap small">
            {pages
              .map((s, k) => ({
                k,
                t: find
                  ? s.includes(find)
                    ? s.slice(s.indexOf(find), s.indexOf(find) + 12)
                    : ''
                  : s.match(/第.{1,6}[章课节].{0,12}/)?.[0],
              }))
              .filter((a) => a.t)
              .slice(0, 50)
              .map((a) => (
                <button key={a.k} onClick={() => change(a.k + 1)}>
                  {a.k + 1} · {a.t}
                </button>
              ))}
          </div>
        </>
      )}
      {i.format === 'PDF' && (
        <button onClick={() => toggle(!show)}>{show ? '只看提取文字' : '预览本页原件'}</button>
      )}
      {pic && (
        <>
          <img className="preview" src={pic} />
          <button
            onClick={async () => {
              try {
                const t = await ocr(pic)
                const result = prompt('识别结果请校对，确认后替换本页提取文字，原件不变', t)
                if (result !== null) {
                  pages[page - 1] = result
                  await save({ ...i, text: pages.join('\f') })
                }
              } catch (e) {
                fail(e)
              }
            }}
          >
            <ScanText />
            本地 OCR 识别当前图片
          </button>
        </>
      )}
      {part ? (
        <MD s={part} />
      ) : (
        <p>此页暂无文字。图片可使用本地识别，旧版 Office 请另存为 DOCX、PPTX 或 PDF，链接可手动补充摘录。</p>
      )}
      {file && (
        <button
          onClick={async () => {
            if (!confirm('重新解析并覆盖提取文字？')) return
            try {
              const data = await parseFile(
                new File([file.blob], i.original || i.title, { type: file.blob.type }),
                new AbortController().signal,
              )
              await save({ ...i, ...data })
              toast('已重新解析')
            } catch (e) {
              fail(e)
            } finally {
              patch({ progress: '' })
            }
          }}
        >
          重新解析原文件
        </button>
      )}
    </Modal>
  )
}
