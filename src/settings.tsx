import { useRef, useState, useEffect } from 'react'
import {
  ShieldCheck,
  Database,
  Brain,
  Settings2,
  Palette,
  Bot,
  ChevronRight,
  UserRound,
  Download,
  Upload,
  Info,
} from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  ui,
  db,
  setPref,
  usePref,
  providers,
  toast,
  patch,
  fail,
  repository,
  openEdit,
  newItem,
  match,
  useItems,
  base,
  type Provider,
  type ModelInfo,
  type Pref,
  go,
} from './data'
import { Field, Title, Modal, Switch, Entry, Add } from './ui'
import { shortcuts } from './chat'
import { photo } from './files'
import { ModelList, selectModel } from './models'
import { probe, pair, keepDevice, forgetDevice, resume, endpoint } from './device'
import { inspect, backup } from './backup'
export function Models({ p }: { p: Pref }) {
  const { token, sessionRelay, catalog, pairedRelay, connecting, suggestedRelay } = ui()
  const linked = p.relay === sessionRelay && !!token
  const [v, V] = useState<Pref>({
      ...p,
      relay:
        suggestedRelay ||
        p.relay ||
        (['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://127.0.0.1:8787' : ''),
    }),
    [tok, T] = useState(linked && !pairedRelay && !suggestedRelay ? token : ''),
    [remember, M] = useState(true),
    [list, L] = useState<ModelInfo[]>(linked ? catalog : []),
    [report, R] = useState(''),
    [check, C] = useState(false)
  const cloud = v.relay.startsWith('https://')
  const paired = !!pairedRelay && pairedRelay === v.relay.replace(/\/$/, '')
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    if (suggestedRelay) patch({ suggestedRelay: undefined })
    return () => {
      alive.current = false
    }
  }, [])
  const stats = useLiveQuery(() => db.usage.toArray(), [], [])
  const name = v.provider
  const change = (x: Partial<Pref>) => V({ ...v, ...x })
  const reset = (text: string) => {
    T(text)
    L([])
    R('')
  }
  const trial = list.some((m) => m.until)
  const choices = providers.filter(
    (x) =>
      v.vision[x] &&
      (!list.length ||
        list.some((m) => !m.blocked && m.provider === x && m.model === v.models[x] && m.vision)),
  )
  async function connect(save: boolean) {
    const usingDevice = paired && linked && !tok.trim() && v.relay === sessionRelay
    const pass = usingDevice ? token : tok.trim()
    if (paired && !pass) {
      await resume()
      if (ui.getState().token) patch({ modal: '' })
      return
    }
    if (cloud && !pass) return toast('请填写云端配对口令')
    if (/^sk-/i.test(pass)) return toast('请仅填写转发口令，不能发送厂商密钥')
    if (v.relay !== sessionRelay && token && pass === token) return toast('更换地址请使用新口令')
    C(true)
    try {
      const result = save && !pass ? [] : await probe(v, pass)
      if (!alive.current) return
      L(result)
      let next = v
      if (pass) {
        const current = result.find((m) => m.provider === v.provider && m.model === v.models[v.provider])
        const entry =
          current ||
          (!linked || sessionRelay !== v.relay || token !== pass ? result.find((m) => !m.blocked) : undefined)
        if (entry && !entry.blocked) {
          next = { ...v, ...selectModel(v, entry) }
          V(next)
        }
        if (!entry || entry.blocked) {
          R('转发服务已连接。当前模型不可用，请手动选择其他模型或检查额度与权限。')
          return
        }
        R(
          '转发服务已连接。本机列出 ' +
            result.filter((m) => !m.blocked).length +
            ' 个可选模型。对话权限需发送问题验证。',
        )
      }
      if (!save) return
      if (cloud) next = { ...next, relay: endpoint(next) }
      const created =
        cloud && remember && !usingDevice && result.length && result.every((m) => m.pairing === true)
          ? await pair(next, pass)
          : undefined
      if (!alive.current) return
      if (!usingDevice) await keepDevice(created?.value)
      await setPref({
        provider: next.provider,
        models: next.models,
        relay: next.relay,
        imageModel: next.imageModel,
        studyModel: next.studyModel,
        vision: next.vision,
        rates: next.rates,
        context: Math.max(3000, Math.min(next.context, 42000)),
        limit: Math.max(0, next.limit),
      })
      if (!alive.current) return
      patch({
        token: created?.token || pass,
        sessionRelay: pass ? next.relay : '',
        catalog: result,
        modal: '',
      })
      toast('模型设置已保存')
    } catch (e) {
      L([])
      if (pass === token && v.relay === sessionRelay && alive.current)
        patch({ token: '', sessionRelay: '', catalog: [] })
      R('连接失败 · ' + (e as Error).message)
    } finally {
      C(false)
    }
  }
  return (
    <Modal title="模型连接">
      <p>本机功能无需密钥。请使用自己信任的转发服务，只填转发口令，切勿把百炼等厂商密钥填进网页。</p>
      <fieldset className="connection stack" disabled={check || connecting}>
        <Field
          label="转发服务地址"
          value={v.relay}
          hint="http://127.0.0.1:8787"
          set={(relay) => {
            reset('')
            change({ relay: relay.trim() })
          }}
        />
        {paired && linked ? (
          <small>此设备已配对，下次打开会自动连接。</small>
        ) : (
          <>
            <Field
              label={cloud ? '云端配对口令' : '转发口令（仅本次会话）'}
              type="password"
              value={tok}
              set={reset}
            />
            {cloud && (
              <>
                <small>请核对上方地址属于你自己的服务。只填 ZHIYU_TOKEN，切勿填百炼密钥。</small>
                <Switch label="在此私人设备上自动连接" on={remember} set={M} />
                <small>开启后，支持配对的服务会在此浏览器保存加密的设备凭证。公共设备请关闭。</small>
              </>
            )}
          </>
        )}
        {pairedRelay && <button onClick={() => void forgetDevice()}>断开并忘记此设备</button>}
        <div className="row wrap">
          <button onClick={() => connect(false)}>测试连接</button>
          <button className="primary" onClick={() => connect(true)}>
            保存设置
          </button>
        </div>
        {check && <small>正在核对转发服务…</small>}
        {report && <small role="status">{report}</small>}
        {!!list.length && <ModelList p={v} list={list} choose={(m) => change(selectModel(v, m))} />}
      </fieldset>
      {!list.length && !cloud && <small>连接后可从列表选择模型。口令只在本次页面中有效。</small>}
      {!trial && (
        <details>
          <summary>普通模式 · 模型与任务偏好</summary>
          <div className="grid">
            <Field
              label="默认服务"
              value={name}
              options={providers}
              set={(s) => change({ provider: s as Provider })}
            />
            <Field
              label="模型名称"
              value={v.models[name]}
              set={(s) => change(selectModel(v, { provider: name, model: s, vision: false }))}
            />
          </div>
          <Switch
            label="此模型支持图像理解"
            on={v.vision[name]}
            set={(x) => change({ vision: { ...v.vision, [name]: x } })}
          />
          <div className="grid">
            <Field
              label="图片备用模型"
              value={v.imageModel}
              options={choices}
              set={(s) => change({ imageModel: s as Provider })}
            />
            <Field
              label="学习任务模型（空则跟随对话）"
              value={v.studyModel}
              options={['', ...providers]}
              set={(s) => change({ studyModel: s as Provider })}
            />
          </div>
        </details>
      )}
      <details>
        <summary>上下文、费用与用量</summary>
        <div className="grid">
          <Field label="上下文字数" type="number" value={v.context} set={(s) => change({ context: +s })} />
          <Field
            label="每日次数（0 不限）"
            type="number"
            value={v.limit}
            set={(s) => change({ limit: +s })}
          />
          {!trial &&
            ['输入', '输出'].map((a, k) => (
              <Field
                key={a}
                label={a + '单价（元 / 百万 Token）'}
                type="number"
                step={0.01}
                value={v.rates[name][k]}
                set={(s) =>
                  change({
                    rates: {
                      ...v.rates,
                      [name]: v.rates[name].map((x, j) => (j === k ? Math.max(0, +s) : x)),
                    },
                  })
                }
              />
            ))}
        </div>
        <p>
          本机请求 {stats.length} 次 · {stats.reduce((n, u) => n + u.input + u.output, 0)} Token ·
          已设单价的费用估算 ¥{stats.reduce((s, u) => s + (u.cost || 0), 0).toFixed(4)}
        </p>
        <small>
          含 {stats.filter((s) => s.estimate).length}{' '}
          次按字符估算。未填单价的记录不计费估算，实际账单以厂商为准。
        </small>
      </details>
      <a href={repository + '#ai'} target="_blank" rel="noreferrer">
        AI 部署与配置指南 ↗
      </a>
    </Modal>
  )
}
function Storage() {
  const [stats, S] = useState('检测中…'),
    [password, P] = useState(''),
    [pending, A] = useState(false),
    [mode, M] = useState('跳过重复'),
    [ready, R] = useState<Awaited<ReturnType<typeof inspect>>>()
  const input = useRef<HTMLInputElement>(null),
    p = usePref()
  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then((x) =>
        S(
          '已用 ' +
            ((x.usage || 0) / 1048576).toFixed(1) +
            ' MB / ' +
            ((x.quota || 0) / 1048576).toFixed(0) +
            ' MB' +
            ((x.usage || 0) > 0.85 * (x.quota || Infinity) ? ' · 空间不足，请尽快备份' : ''),
        ),
      )
      .catch(() => S('浏览器未提供容量信息'))
  }, [])
  async function run(task: () => Promise<unknown>) {
    A(true)
    try {
      await task()
    } catch (e) {
      fail(e)
    } finally {
      A(false)
    }
  }
  return (
    <Modal title="本地数据与备份">
      <h3>{stats}</h3>
      <p>
        清除站点数据、更换浏览器或系统回收空间都可能丢失内容。请定期另存备份。同一域名的其他网页也可能读取本机记录，敏感内容优先使用独立域名。
      </p>
      <Switch label="本机定期提醒备份" on={p.notify} set={(notify) => setPref({ notify })} />
      <Field label="备份密码（留空为明文，至少 10 个字符）" type="password" value={password} set={P} />
      <small>密码丢失将无法恢复。备份含原始文件，不含转发口令、地址和分析授权。</small>
      <div className="row wrap">
        <button disabled={pending} onClick={() => run(() => backup(false, password))}>
          <Download />
          导出 JSON
        </button>
        <button className="primary" disabled={pending} onClick={() => run(() => backup(true, password))}>
          完整 ZIP 备份
        </button>
      </div>
      <hr />
      <h3>恢复数据</h3>
      <input
        type="file"
        accept=".json,.zip,.zyb"
        hidden
        ref={input}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          R(undefined)
          if (file) run(async () => R(await inspect(file, password)))
        }}
      />
      <button disabled={pending} onClick={() => input.current?.click()}>
        <Upload />
        选择备份并预览
      </button>
      {ready && (
        <>
          <p>{ready.label}</p>
          <Field label="同编号处理" options={['跳过重复', '覆盖重复', '清空后恢复']} value={mode} set={M} />
          <button
            className="primary"
            onClick={() => {
              if (confirm('按「' + mode + '」写入备份？完成后将刷新。')) run(() => ready.restore(mode))
            }}
          >
            确认恢复
          </button>
        </>
      )}
      {pending && <p>正在处理，请保持页面打开…</p>}
      <button
        className="danger"
        disabled={pending}
        onClick={async () => {
          if (prompt('将永久删除本机所有知屿数据，输入 清除 确认') === '清除') {
            await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())))
            location.reload()
          }
        }}
      >
        清除全部数据
      </button>
    </Modal>
  )
}
export function Me() {
  const p = usePref(),
    items = useItems(),
    { modal, token } = ui(),
    [q, Q] = useState('')
  const memories = items.filter((i) => i.kind === '记忆')
  function str(key: keyof Pref, label: string, opt?: string[]) {
    return <Field label={label} options={opt} value={String(p[key])} set={(s) => setPref({ [key]: s })} />
  }
  function avatar(key: 'avatar' | 'botAvatar') {
    return (
      <label className="btn">
        更换头像
        <input
          hidden
          type="file"
          accept="image/*"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (f) await setPref({ [key]: await photo(f, 192) })
          }}
        />
      </label>
    )
  }
  return (
    <div className="page stack narrow">
      <Title name="我的空间" />
      <div className="row profile">
        <img src={p.avatar || base + 'logo.svg'} />
        <div className="grow">
          <h2>{p.name || '我的学习档案'}</h2>
          <p>
            {p.region} · {p.grade}
          </p>
        </div>
        {avatar('avatar')}
      </div>
      {p.notify && items.length > 0 && Date.now() - p.backup > 14 * 86400000 && (
        <button onClick={() => patch({ modal: 'storage' })}>
          记得给本机资料留一份备份 <ChevronRight />
        </button>
      )}
      <div className="panel settings">
        {[
          '个人学习档案',
          '助手与对话',
          '模型连接',
          '长期记忆',
          '隐私与授权',
          '外观与首页',
          '本地数据与备份',
          '帮助与版本',
        ].map((s, k) => {
          const I = [UserRound, Bot, Settings2, Brain, ShieldCheck, Palette, Database, Info][k]
          return (
            <button
              key={s}
              onClick={() =>
                patch({
                  modal: ['profile', 'bot', 'models', 'memory', 'privacy', 'look', 'storage', 'help'][k],
                })
              }
            >
              <I />
              <span className="grow">{s}</span>
              <small>
                {
                  [
                    p.grade,
                    p.bot,
                    token && p.relay ? '已填口令' : '待配置',
                    p.memory ? '开启' : '关闭',
                    '',
                    p.color,
                    '',
                    'v0.3.0',
                  ][k]
                }
              </small>
              <ChevronRight />
            </button>
          )
        })}
      </div>
      <a className="muted" target="_blank" rel="noreferrer" href={repository}>
        GitHub 开源项目 ↗
      </a>
      {modal === 'profile' && (
        <Modal title="个人学习档案">
          {str('name', '昵称（可留空）')}
          {str('region', '地区')}
          {str('grade', '年级')}
          {str('book', '教材版本')}
          {str('goal', '学习目标')}
          <Switch
            label="显示假期计划"
            on={p.plans}
            set={(plans) => {
              setPref({ plans })
              patch({ tab: '概览' })
            }}
          />
          <Field
            label="自设考试倒计时（清空即关闭）"
            type="date"
            value={p.countdown}
            set={(countdown) => setPref({ countdown })}
          />
        </Modal>
      )}
      {modal === 'bot' && (
        <Modal title="助手与对话">
          {avatar('botAvatar')}
          {str('bot', '助手名称')}
          {str('persona', '性格')}
          {str('voice', '说话方式')}
          {str('detail', '回答详略', ['精简', '适中', '详细'])}
          {str('teaching', '教学风格')}
          <Switch label="可以主动提供建议" on={p.suggest} set={(suggest) => setPref({ suggest })} />
        </Modal>
      )}
      {modal === 'storage' && <Storage />}
      {modal === 'privacy' && (
        <Modal title="隐私与授权">
          <p>
            个人资料保存在本机浏览器。使用在线 AI
            时，所选服务和上游模型将处理你确认发送的内容。请先移除姓名、学校、考号等信息。
          </p>
          <Switch
            label="允许引用所选资料与学习记录"
            on={p.analysis}
            set={(analysis) => setPref({ analysis })}
          />
          <Switch label="允许引用已确认、未过期的记忆" on={p.memory} set={(memory) => setPref({ memory })} />
          <Switch
            label="导入资料后自动准备分析（发送前确认）"
            on={p.autoFile}
            set={(autoFile) => setPref({ autoFile })}
          />
          <Switch label="对话后自动整理学习摘要" on={p.auto} set={(auto) => setPref({ auto })} />
          <Switch
            label="自动提取学习记忆候选"
            on={p.autoMemory}
            set={(autoMemory) => setPref({ autoMemory })}
          />
          <small>
            自动整理需要开启资料分析，记忆提取还需开启长期记忆。只对学习请求追加一次经确认的模型调用，候选记忆需核对后才能引用。
          </small>
          <button
            onClick={() => {
              void forgetDevice()
              setPref({ memory: false, analysis: false, autoFile: false, auto: false, autoMemory: false })
              toast('已撤销并忘记口令')
            }}
          >
            撤销全部授权并忘记口令
          </button>
        </Modal>
      )}
      {modal === 'memory' && (
        <Modal title="长期记忆">
          <Switch label="开启长期记忆" on={p.memory} set={(memory) => setPref({ memory })} />
          <input placeholder="搜索记忆" value={q} onChange={(e) => Q(e.target.value)} />
          <Add
            label="手动添加"
            click={() =>
              openEdit(
                newItem('记忆', { importance: 3, confirmed: true, allowed: false, category: '学习习惯' }),
              )
            }
          />
          {memories
            .filter((i) => match(i, q))
            .map((i) => (
              <Entry key={i.id} i={i}>
                <span>
                  {i.confirmed ? '已确认' : '待确认'} · {i.allowed ? '允许引用' : '不引用'} ·{' '}
                  {i.star ? '已置顶' : '星标可置顶'}
                </span>
              </Entry>
            ))}
          <button
            className="danger"
            onClick={() => {
              if (confirm('彻底清除所有长期记忆？')) db.items.where('kind').equals('记忆').delete()
            }}
          >
            清除长期记忆
          </button>
        </Modal>
      )}
      {modal === 'look' && (
        <Modal title="外观与首页">
          {str('color', '主题', ['跟随系统', '晨雾蓝', '抹茶绿', '奶油白', '深夜灰'])}
          <Field
            label={'字体大小 ' + p.font + ' px'}
            type="range"
            min={14}
            max={21}
            value={p.font}
            set={(s) => setPref({ font: +s })}
          />
          <h3>首页快捷功能</h3>
          {Object.keys(shortcuts).map((k) => (
            <Switch
              label={k}
              key={k}
              on={p.home.includes(k)}
              set={(v) => setPref({ home: v ? [...p.home, k] : p.home.filter((n) => n !== k) })}
            />
          ))}
        </Modal>
      )}
      {modal === 'help' && (
        <Modal title="欢迎来到知屿">
          <h3>从你今天想做的事开始</h3>
          <p>
            把书本照片或文档放进资料中心。可以先离线做笔记，也可以配置转发服务后，选取片段提问。假期的计划随时可停。
          </p>
          <p>
            手机浏览器打开网站，iPhone 选择分享 → 添加到主屏幕，Android
            在菜单选择安装应用。首次加载后等离线资源准备好。
          </p>
          <p>打印选择 A4、缩放 100%，取消浏览器页眉页脚。下载的 PDF 使用图片保留中文与公式。</p>
          <p>0.3.0 · 支持私人设备配对和云端自动连接。</p>
          <p>0.2.2 · 追问题图时，可在原消息下点「重新附图」，核对缩略图后发送。</p>
          <button
            onClick={() => {
              patch({ modal: '' })
              go('chat')
            }}
          >
            回到对话
          </button>
        </Modal>
      )}
    </div>
  )
}
