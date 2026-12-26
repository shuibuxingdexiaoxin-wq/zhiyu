import { useEffect, useRef, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { X, Plus, ArrowUpRight, Check, Star, Trash2, PencilLine, Printer, Sparkles } from 'lucide-react'
import { cancelFile } from './files'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import math from 'remark-math'
import katex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { ask, base, db, erase, fail, openEdit, patch, safeLink, stamp, toast, ui, type Item } from './data'
export function Icon({
  label,
  children,
  ...args
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      {...args}
      className={'icon ' + (args.className || '')}
    >
      {children}
    </button>
  )
}
export function Modal({
  title,
  children,
  close = () => patch({ modal: '' }),
  wide = false,
}: {
  title: string
  children: ReactNode
  close?: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const x = ref.current!
    x.showModal()
    return () => x.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <div className="bar">
          <h2>{title}</h2>
          <Icon label="关闭" onClick={close}>
            <X />
          </Icon>
        </div>
        <div className="body stack">{children}</div>
        {ui((s) => s.progress) && (
          <div className="inerror">
            {ui.getState().progress}
            <button onClick={cancelFile}>取消</button>
          </div>
        )}
        {ui((s) => s.error) && <div className="inerror">{ui.getState().error}</div>}
      </section>
    </dialog>
  )
}
export function Field({
  label,
  value,
  set,
  options,
  area = false,
  hint = '',
  type = 'text',
  ...args
}: {
  label: string
  value?: string | number
  set: (s: string) => void
  options?: readonly string[]
  area?: boolean
  hint?: string
  type?: string
  min?: number
  max?: number
  step?: number
}) {
  const props = {
    value: value ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      set(e.currentTarget.value),
    placeholder: hint,
    'aria-label': label,
  }
  return (
    <label className="field">
      <span>{label}</span>
      {options ? (
        <select {...props}>
          {options.map((v, k) => (
            <option key={k} value={v}>
              {v || '未指定'}
            </option>
          ))}
        </select>
      ) : area ? (
        <textarea {...props} rows={5} />
      ) : (
        <input {...props} {...args} type={type} />
      )}
    </label>
  )
}
export function Switch({ label, on, set }: { label: string; on?: boolean; set: (on: boolean) => void }) {
  return (
    <button className="toggle" role="switch" aria-checked={!!on} onClick={() => set(!on)}>
      {label}
      <i />
    </button>
  )
}
export function Empty({ title, desc, children }: { title: string; desc?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <img src={base + 'island.svg'} alt="" />
      <h3>{title}</h3>
      <p>{desc}</p>
      {children}
    </div>
  )
}
export function Tabs({
  list,
  value,
  set,
}: {
  list: readonly string[]
  value: string
  set: (s: string) => void
}) {
  return (
    <div className="tabs">
      {list.map((s) => (
        <button key={s} className={s === value ? 'chosen' : ''} onClick={() => set(s)}>
          {s}
        </button>
      ))}
    </div>
  )
}
export function MD({ s }: { s: string }) {
  return (
    <div className="md">
      <Markdown
        skipHtml
        remarkPlugins={[gfm, math]}
        rehypePlugins={[[katex, { trust: false, strict: false, maxExpand: 500, maxSize: 30 }]]}
        components={{
          a: ({ href, children }) =>
            safeLink(href || '') ? (
              <a href={href} rel="noreferrer noopener" target="_blank">
                {children}
                <ArrowUpRight size={13} />
              </a>
            ) : (
              <span>{children}</span>
            ),
          img: ({ alt }) => <span>{alt || '外部图片已拦截'}</span>,
          table: ({ children }) => (
            <div className="scroll">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {s
          .replace(/\\\[([\s\S]*?)\\\]/g, (_, x) => '\n$$\n' + x + '\n$$\n')
          .replace(/\\\((.+?)\\\)/g, (_, x) => '$' + x + '$')}
      </Markdown>
    </div>
  )
}
export function Title({ name, sub, children }: { name: string; sub?: string; children?: ReactNode }) {
  return (
    <header className="title">
      <div>
        <h1>{name}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="row">{children}</div>
    </header>
  )
}
export function Entry({
  i,
  open,
  children,
  select,
  checked,
}: {
  i: Item
  open?: () => void
  children?: ReactNode
  select?: () => void
  checked?: boolean
}) {
  return (
    <article className="entry">
      <div className="row">
        {select && (
          <input type="checkbox" aria-label={'选择' + i.title} checked={!!checked} onChange={select} />
        )}
        <button className="entrytitle" onClick={open || (() => openEdit(i))}>
          <strong>{i.title}</strong>
          <small>
            {[
              i.subject,
              i.format,
              i.tags,
              i.category,
              i.level,
              i.reason,
              i.score !== undefined ? i.score + ' / ' + i.total : '',
              stamp(i.updated),
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </button>
        <Icon
          label="收藏"
          className={i.star ? 'yellow' : ''}
          onClick={() => db.items.update(i.id, { star: !i.star })}
        >
          <Star fill={i.star ? 'currentColor' : 'none'} />
        </Icon>
        <Icon label="编辑" onClick={() => openEdit(i)}>
          <PencilLine />
        </Icon>
        <Icon
          label="删除"
          onClick={async () => {
            if (confirm(i.kind === '资料' && !i.trash ? '移到回收站？' : '永久删除这条记录？')) {
              await erase(i)
              toast('已删除')
            }
          }}
        >
          <Trash2 />
        </Icon>
      </div>
      {children && <div className="row wrap small">{children}</div>}
    </article>
  )
}
export function Actions({ i, children }: { i: Item; children?: ReactNode }) {
  return (
    <>
      <button onClick={() => ask('帮我讲解这份' + i.kind, [i])}>
        <Sparkles />问 AI
      </button>
      <button onClick={() => enqueue([i])}>
        <Printer />
        加入打印
      </button>
      {children}
    </>
  )
}
export async function enqueue(input: Item[]) {
  const current = ui.getState().printing
  const prev = current?.refs || []
  const list = [...new Set([...prev, ...input.map((i) => i.id)])]
  patch({
    printing: current
      ? { ...current, refs: list }
      : {
          id: crypto.randomUUID(),
          kind: '打印',
          title: input.length === 1 ? input[0].title : '自选学习资料',
          text: '',
          created: Date.now(),
          updated: Date.now(),
          refs: list,
        },
  })
  toast('已加入打印队列，可在「打印」预览')
}
export function Add({ label, click }: { label: string; click: () => void }) {
  return (
    <button className="primary" onClick={click}>
      <Plus />
      {label}
    </button>
  )
}
export function Copy({ text }: { text: string }) {
  return (
    <button onClick={() => navigator.clipboard.writeText(text).then(() => toast('已复制'), fail)}>
      <Check />
      复制
    </button>
  )
}
