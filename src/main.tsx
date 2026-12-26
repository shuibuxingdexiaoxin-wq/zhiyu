import { createRoot } from 'react-dom/client'
import { useState, useEffect } from 'react'
import {
  MessageCircle,
  LibraryBig,
  BookOpen,
  Printer,
  UserRound,
  Settings,
  PanelLeft,
  Search,
  SquarePen,
  WifiOff,
  CircleHelp,
  Plus,
  X,
  ArrowUpCircle,
} from 'lucide-react'
import { ui, base, go, patch, usePref, setPref, page, fail, newChat, toast } from './data'
import { Chat, ThreadList } from './chat'
import { Library, Reader } from './library'
import { Editor } from './edit'
import { Study } from './study'
import { Printing } from './printing'
import { Me, Models } from './settings'
import { startDevice, resume } from './device'
import { Icon, Modal } from './ui'
import { cancelFile } from './files'
import './style.css'
const routes = [
  ['chat', '对话', MessageCircle],
  ['library', '资料', LibraryBig],
  ['study', '学习', BookOpen],
  ['print', '打印', Printer],
  ['me', '我的', UserRound],
] as const
function App() {
  const p = usePref(),
    s = ui(),
    [view, V] = useState(page()),
    [compact, C] = useState(matchMedia('(max-width:1000px)').matches),
    [night, N] = useState(matchMedia('(prefers-color-scheme: dark)').matches),
    [waiting, U] = useState<ServiceWorker>()
  useEffect(() => {
    const hash = () => {
      V(page())
      patch({ modal: '' })
      document.querySelector('main')?.scrollTo(0, 0)
    }
    void startDevice().catch(fail)
    const status = () => {
      patch({ online: navigator.onLine })
      if (navigator.onLine) void resume().catch(fail)
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) void resume().catch(fail)
    })
    const theme = matchMedia('(prefers-color-scheme: dark)')
    const change = () => N(theme.matches)
    const resize = () => {
      const v = window.visualViewport
      document.documentElement.style.setProperty('--vh', (v?.height || innerHeight) + 'px')
    }
    resize()
    visualViewport?.addEventListener('resize', resize)
    theme.addEventListener('change', change)
    addEventListener('hashchange', hash)
    addEventListener('online', status)
    addEventListener('offline', status)
    addEventListener('unhandledrejection', (e) => fail(e.reason))
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register(base + 'sw.js', { scope: base })
        .then((reg) => {
          if (reg.waiting && navigator.serviceWorker.controller) U(reg.waiting)
          reg.addEventListener('updatefound', () => {
            const next = reg.installing
            next?.addEventListener('statechange', () => {
              if (next.state === 'installed' && navigator.serviceWorker.controller) U(next)
            })
          })
        })
        .catch(() => toast('未能准备离线缓存，请重新联网加载'))
    }
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = p.color === '跟随系统' ? (night ? '深夜灰' : '晨雾蓝') : p.color
    document.documentElement.style.fontSize = p.font + 'px'
  }, [p.color, p.font, night])
  const nav = (
    <nav>
      {routes.map(([v, label, I]) => (
        <button key={v} className={view === v ? 'active' : ''} aria-label={label} onClick={() => go(v)}>
          <I />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
  return (
    <div className={'app ' + (compact ? 'collapsed' : '')}>
      <aside>
        <div className="brand">
          <img src={base + 'logo.svg'} />
          <strong>知屿</strong>
          <span>ZhiYu</span>
          <Icon label={compact ? '展开侧栏' : '收起侧栏'} onClick={() => C(!compact)}>
            <PanelLeft />
          </Icon>
        </div>
        <button className="new" aria-label="新对话" onClick={() => newChat()}>
          <SquarePen />
          <span>新建对话</span>
          <Plus className="tail" />
        </button>
        {nav}
        <div className="asidehead">
          <span>最近对话</span>
          <Icon label="搜索对话" onClick={() => patch({ modal: 'history' })}>
            <Search />
          </Icon>
        </div>
        <div className="recent">
          <ThreadList />
        </div>
        <div className="asidebottom">
          {p.guide && (
            <div className="hint row">
              <button
                onClick={() => {
                  go('me')
                  setTimeout(() => patch({ modal: 'help' }), 160)
                }}
              >
                <CircleHelp />
                初次使用指南
              </button>
              <Icon label="跳过引导" onClick={() => setPref({ guide: false })}>
                <X />
              </Icon>
            </div>
          )}
          <button className="personal" onClick={() => go('me')}>
            {p.avatar ? (
              <img src={p.avatar} />
            ) : (
              <div className="avatar">
                <UserRound />
              </div>
            )}
            <span>
              {p.name || '我的空间'}
              <small>本地模式</small>
            </span>
            <Settings />
          </button>
        </div>
      </aside>
      <main>
        {!s.online && (
          <div className="notice">
            <WifiOff />
            已离线 · 本机资料可用
          </div>
        )}
        {waiting && (
          <button
            className="notice"
            onClick={() => {
              navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
                once: true,
              })
              waiting.postMessage('activate')
            }}
          >
            <ArrowUpCircle />
            新版本可用，保存后点击更新
          </button>
        )}
        <div className="chatwrap" hidden={view !== 'chat'}>
          <Chat />
        </div>
        {view === 'library' ? (
          <Library />
        ) : view === 'study' ? (
          <Study />
        ) : view === 'print' ? (
          <Printing />
        ) : view === 'me' ? (
          <Me />
        ) : null}
        {view !== 'chat' && (
          <Icon
            className="assistantButton"
            label="唤起 AI"
            onClick={() => {
              const text = window.getSelection()?.toString().trim()
              if (text) patch({ draft: '请解释这段内容：' + text })
              go('chat')
            }}
          >
            <img src={base + 'logo.svg'} />
          </Icon>
        )}
      </main>
      <div className="phone">{nav}</div>
      {s.modal === 'history' && (
        <Modal title="历史对话">
          <ThreadList all />
        </Modal>
      )}
      {s.modal === 'edit' && s.edit && <Editor key={s.edit.id} orig={s.edit} />}
      {s.modal === 'read' && <Reader />}
      {s.modal === 'models' && <Models p={p} />}
      {s.error && (
        <div role="status" className="toast">
          {s.error}
        </div>
      )}
      {s.progress && (
        <div className="progress">
          {s.progress}
          <button onClick={cancelFile}>取消</button>
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
