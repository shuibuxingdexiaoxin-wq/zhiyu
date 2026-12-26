import { useState, useEffect } from 'react'
import {
  Camera,
  Settings2,
  ChevronRight,
  Layers3,
  CalendarDays,
  ChartSpline,
  NotebookPen,
  BrainCircuit,
  BookMarked,
  Files,
  GraduationCap,
  Sparkles,
  Search,
} from 'lucide-react'
import {
  db,
  ui,
  useItems,
  usePref,
  patch,
  toast,
  go,
  save,
  newItem,
  setPref,
  today,
  activeSubjects,
  openDoc,
  openEdit,
  ask,
  match,
  describe,
  type Kind,
  type Item,
} from './data'
import { levels, reasons } from './edit'
import { Add, Actions, Empty, Entry, Modal, Field, Tabs, Title, MD, enqueue } from './ui'
import { tasks, grading, paper } from './ai'

const topics = ['概览', '教材', '知识点', '错题', '笔记', '卡片', '成绩', '假期计划', '总结']
const tools = [
  GraduationCap,
  BrainCircuit,
  BookMarked,
  NotebookPen,
  Layers3,
  ChartSpline,
  CalendarDays,
  Files,
]
function Subjects() {
  const p = usePref()
  return (
    <Modal title="管理学科">
      <small>隐藏或移除学科不会删除已有记录。</small>
      {p.subjects.map((s, k) => (
        <div className="row wrap small" key={s}>
          <strong className="grow">{s}</strong>
          <button
            disabled={!k}
            onClick={() => {
              const a = [...p.subjects]
              a.splice(k, 1)
              a.splice(k - 1, 0, s)
              setPref({ subjects: a })
            }}
          >
            上移
          </button>
          <button
            onClick={() =>
              setPref({ hidden: p.hidden.includes(s) ? p.hidden.filter((t) => t !== s) : [...p.hidden, s] })
            }
          >
            {p.hidden.includes(s) ? '显示' : '隐藏'}
          </button>
          <button
            onClick={() => {
              if (confirm('移除 ' + s + '？')) {
                setPref({
                  subjects: p.subjects.filter((t) => t !== s),
                  hidden: p.hidden.filter((t) => t !== s),
                })
                patch({ selected: '' })
              }
            }}
          >
            移除
          </button>
        </div>
      ))}
      <Add
        label="添加学科"
        click={() => {
          const sub = prompt('学科名称')?.trim()
          if (sub && !p.subjects.includes(sub)) setPref({ subjects: [...p.subjects, sub] })
        }}
      />
    </Modal>
  )
}
function StudyReview({ records, wrong = false }: { records: Item[]; wrong?: boolean }) {
  const [show, S] = useState(false),
    [done, D] = useState<string[]>([]),
    [text, T] = useState('')
  const session = records.filter((i) => !done.includes(i.id)).sort((a, b) => (a.due || 0) - (b.due || 0))
  const current = session[0]
  if (!current || done.length >= 8)
    return (
      <div className="panel stack">
        <h3>这一组就到这里</h3>
        <button
          onClick={() => {
            D([])
            S(false)
          }}
        >
          再来一组
        </button>
      </div>
    )
  const times = [1, 2, 5, 14]
  return (
    <div className="panel stack review">
      <div className="between">
        <small>自主回忆 · 每组最多 8 道</small>
        <small>{current.due && current.due > Date.now() ? '提前看看' : '想一想'}</small>
      </div>
      <h2>{current.title}</h2>
      {current.image && <img className="preview" src={current.image} />}
      <MD s={current.text} />
      {wrong && (
        <textarea
          placeholder="先写下自己的思路，或在纸上作答"
          value={text}
          onChange={(e) => T(e.target.value)}
        />
      )}
      {!show ? (
        <button className="primary" onClick={() => S(true)}>
          查看答案
        </button>
      ) : (
        <>
          <hr />
          <MD s={current.answer || '还没录入答案，可在编辑中补充。'} />
          {wrong && (
            <button
              onClick={() =>
                ask(
                  '我的新作答是：' + text + '。请参考题目批改并分析错因。',
                  [current],
                  '错题',
                  current.image ? [current.image] : [],
                )
              }
            >
              AI 辅助批改
            </button>
          )}
          <div className="row wrap center">
            {['忘记了', '有点印象', '记住了', '非常熟悉'].map((label, n) => (
              <button
                key={label}
                onClick={async () => {
                  const interval =
                    n < 2
                      ? times[n]
                      : Math.min(90, Math.max(times[n], (current.interval || 1) * (n === 3 ? 3 : 2)))
                  await save({
                    ...current,
                    interval,
                    due: Date.now() + interval * 86400000,
                    level: levels[[2, 4, 5, 6][n]],
                    attempt:
                      wrong && text
                        ? (current.attempt || '') + '\n' + today() + ' 重练 ' + text
                        : current.attempt,
                  })
                  S(false)
                  T('')
                  D([...done, current.id])
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
function Stats({ all }: { all: Item[] }) {
  const exams = all
    .filter((i) => i.kind === '成绩')
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  const weak = all.filter((i) => i.kind === '知识点' && ['需要帮助', '需要巩固'].includes(i.level || ''))
  const errors = reasons
    .map((r) => [r, all.filter((i) => i.reason === r).length] as const)
    .filter(([, k]) => k)
    .sort((a, b) => b[1] - a[1])
  return (
    <>
      {[...new Set(exams.map((i) => i.subject || '综合'))].map((sub) => {
        const g = exams.filter((i) => (i.subject || '综合') === sub),
          percent = g.map((i) => Math.round((100 * (i.score || 0)) / (i.total || 100)))
        const diff = percent.at(-1)! - percent.at(-2)!
        return (
          <div key={sub} className="panel stack">
            <h3>{sub} · 得分率</h3>
            {g.slice(-8).map((i, n) => (
              <div key={i.id} className="score">
                <span>{i.date || i.title}</span>
                <progress value={percent.slice(-8)[n]} max="100" />
                {percent.slice(-8)[n]}%
              </div>
            ))}
            {g.length > 1 && (
              <small>
                最近两次变化 {diff > 0 ? '+' : ''}
                {diff} 个百分点
              </small>
            )}
          </div>
        )
      })}
      {!!(weak.length || errors.length) && (
        <div className="panel stack">
          <h3>知识地图</h3>
          {weak.length > 0 && <p>下次可选 · {weak.map((i) => i.title).join('、')}</p>}
          <div className="row wrap">
            {errors.map(([r, n]) => (
              <span key={r} className="chip">
                {r} · {n}
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
export function summarize(items: Item[], scope: string) {
  const chosen = items.filter((i) => !['记忆', '总结', '打印'].includes(i.kind)).slice(0, 10)
  if (!chosen.length) return toast('请先添加学习记录')
  const key = chosen.map((i) => i.id + i.updated).join('|')
  db.items
    .where('kind')
    .equals('总结')
    .toArray()
    .then((rows) => {
      const cached = rows.find((i) => i.summaryKey === key)
      if (cached && confirm('已有相同依据的总结，直接打开？')) return openEdit(cached)
      ask('请生成' + scope + '总结，保留依据、进展、尚未解决的问题和可选建议。', chosen, '总结')
    })
}
const group = ['优先解决', '有空再学', '自由拓展']
const modes = [
  '今天只想休息',
  '随便聊聊',
  '查找学习资料',
  '解决几道问题',
  '轻松复习',
  '集中突破',
  '自定义学习计划',
]
function Planner({ all }: { all: Item[] }) {
  const p = usePref(),
    [now, N] = useState(Date.now()),
    [wish, W] = useState('')
  const plans = all.filter((i) => i.kind === '计划'),
    active = plans.filter((i) => i.created >= Math.max(p.holiday || 0, Date.now() - 2 * 86400000))
  const [old, O] = useState(false)
  useEffect(() => {
    const id = setInterval(() => N(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const recent = all.filter((i) => ['错题', '成绩', '知识点', '资料', '笔记'].includes(i.kind)).slice(0, 9)
  const start = () => {
    if (!p.holiday || Date.now() - p.holiday > 2 * 86400000) setPref({ holiday: Date.now() - 500 })
  }
  const build = async () => {
    if (p.mode === modes[0]) {
      toast('好好休息，想回来时再来。')
      return
    }
    if (p.mode === modes[1]) {
      ask('今天想聊聊天。')
      return
    }
    if (p.mode === modes[2]) {
      patch({ libraryTab: '资源探索' })
      go('library')
      return
    }
    const count = Math.max(1, Math.min(3, Math.floor(p.mins / 12), recent.length || 1))
    if (!confirm('新增 ' + count + ' 项可选任务，已有计划会保留。')) return
    start()
    for (let n = 0; n < count; n++) {
      const source = recent[n]
      await save(
        newItem('计划', {
          title:
            n === 0 && wish
              ? wish
              : source
                ? p.mode + ' · ' + source.title
                : p.school || '选一道感兴趣的问题',
          text: p.energy,
          minutes: Math.floor(p.mins / count) + (n === 0 ? p.mins % count : 0),
          category: group[n],
          status: '待开始',
          source: source?.id,
          subject: source?.subject,
        }),
      )
    }
  }
  return (
    <>
      <div className="panel stack">
        <div className="between">
          <h2>这两天，按你的节奏</h2>
          <button
            onClick={() => {
              if (confirm('将本次任务收进历史，开始新假期？')) setPref({ holiday: Date.now() })
            }}
          >
            新假期
          </button>
        </div>
        <small>以下都可以跳过。学校进度单独记录，过去的任务不累积。</small>
        <div className="grid">
          <Field label="学校最近学到哪里了？" value={p.school} set={(school) => setPref({ school })} />
          <Field label="想解决的问题或新作业" value={wish} set={W} />
          <Field
            label="现在的精力"
            options={['有些累', '还不错', '很充沛']}
            value={p.energy}
            set={(energy) => setPref({ energy })}
          />
        </div>
        <div className="row wrap small">
          {modes.map((mode) => (
            <button key={mode} className={p.mode === mode ? 'chosen' : ''} onClick={() => setPref({ mode })}>
              {mode}
            </button>
          ))}
        </div>
        {modes.indexOf(p.mode) > 2 && (
          <div className="row wrap small">
            {[5, 10, 20, 30, 60, 120].map((mins) => (
              <button
                key={mins}
                className={p.mins === mins ? 'chosen' : ''}
                onClick={() => setPref({ mins })}
              >
                {mins} 分钟
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={720}
              aria-label="自定义分钟"
              value={p.mins}
              onChange={(e) => setPref({ mins: Math.min(720, Math.max(1, +e.target.value)) })}
            />
          </div>
        )}
        <div className="row wrap">
          <button className="primary" onClick={build}>
            {modes.indexOf(p.mode) < 3 ? p.mode : '生成本地计划'}
          </button>
          {modes.indexOf(p.mode) > 2 && (
            <button
              onClick={() => {
                start()
                ask(
                  [tasks, p.mode, p.mins + '分钟', p.energy, '学校进度 ' + p.school, wish].join('，'),
                  recent,
                  '计划',
                )
              }}
            >
              <Sparkles />
              AI 重新规划
            </button>
          )}
          <Add
            label="自定任务"
            click={() => {
              start()
              openEdit(
                newItem('计划', { title: wish, minutes: p.mins, status: '待开始', category: group[0] }),
              )
            }}
          />
        </div>
      </div>
      <div className="between">
        <h3>{old ? '过往假期' : '这次的可选任务'}</h3>
        <button onClick={() => O(!old)}>{old ? '返回本次' : '查看历史'}</button>
      </div>
      {plans
        .filter((i) => (old ? !active.includes(i) : active.includes(i)))
        .sort((a, b) => group.indexOf(a.category || '') - group.indexOf(b.category || ''))
        .map((i) => {
          const elapsed = (i.elapsed || 0) + (i.started ? Math.max(0, now - i.started) : 0)
          const source = all.find((x) => x.id === i.source)
          return (
            <Entry key={i.id} i={i}>
              <span>
                {i.minutes} 分钟 · {i.status} · {Math.floor(elapsed / 60000)}分
                {Math.floor(elapsed / 1000) % 60}秒
              </span>
              {!old && (
                <>
                  {(['进行中', '暂停', '已跳过', '已结束'] as const).map((status, n) => (
                    <button
                      key={status}
                      disabled={i.status === status}
                      onClick={() => save({ ...i, status, started: n ? undefined : Date.now(), elapsed })}
                    >
                      {['开始', '暂停', '跳过', '结束'][n]}
                    </button>
                  ))}
                  <button
                    onClick={() =>
                      save({
                        ...i,
                        minutes: Math.max(1, Math.ceil((i.minutes || 5) / 2)),
                        text: '先做最基础的一步。' + i.text,
                      })
                    }
                  >
                    降低难度
                  </button>
                  <button onClick={() => openEdit(i)}>换内容 / 时间</button>
                  <button onClick={() => ask('请一步一步带我完成这项任务', [i, ...(source ? [source] : [])])}>
                    一起学
                  </button>
                </>
              )}
            </Entry>
          )
        })}
    </>
  )
}
export function Study() {
  const { tab, selected, modal } = ui(),
    p = usePref(),
    [q, Q] = useState(''),
    [ids, D] = useState<string[]>([]),
    [practice, R] = useState(false)
  const all = useItems(),
    filtered = all.filter((i) => !selected || i.subject === selected),
    list = filtered.filter(
      (i) => (tab === '教材' ? i.kind === '资料' && i.category === '教材' : i.kind === tab) && match(i, q),
    )
  const goTab = (v: string) => {
    patch({ tab: v })
    D([])
    R(false)
    Q('')
  }
  const options = topics.filter((x) => p.plans || x !== '假期计划')
  return (
    <div className="page stack">
      <Title name="学习空间">
        <select aria-label="选择学科" value={selected} onChange={(e) => patch({ selected: e.target.value })}>
          <option value="">全部学科</option>
          {activeSubjects(p).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button onClick={() => patch({ modal: 'subjects' })}>
          <Settings2 />
          学科
        </button>
      </Title>
      <Tabs list={options} value={tab} set={goTab} />
      {tab === '假期计划' && p.plans ? (
        <Planner all={all} />
      ) : tab === '概览' || !options.includes(tab) ? (
        <>
          {p.plans && (
            <div className="feature">
              <div>
                <h2>假期，给自己留点空白</h2>
                <p>只花五分钟，或今天先休息。</p>
                <button className="primary" onClick={() => goTab('假期计划')}>
                  安排这两天 <ChevronRight />
                </button>
              </div>
              <img src={import.meta.env.BASE_URL + 'island.svg'} />
            </div>
          )}
          {p.countdown && (
            <p>
              自设考试日 {p.countdown} · 相距{' '}
              {Math.abs(Math.ceil((new Date(p.countdown).getTime() - Date.now()) / 86400000))} 天
            </p>
          )}
          <div className="toolgrid">
            {topics.slice(1).map((v, k) => {
              const Icon = tools[k]
              return (
                options.includes(v) && (
                  <button key={v} onClick={() => goTab(v)}>
                    <Icon />
                    {v}
                  </button>
                )
              )
            })}
          </div>
          <div className="row wrap">
            <button onClick={() => ask(grading, [], '错题')}>
              <Camera />
              拍照批改作业
            </button>
            <button onClick={() => summarize(filtered, selected || '近期学习')}>生成学科总结</button>
          </div>
          <h2>学习记录</h2>
          <p>学校进度 · {p.school || '可在假期计划中补充'}</p>
          {filtered
            .filter((i) => ['笔记', '知识点', '错题', '成绩', '卡片'].includes(i.kind))
            .slice(0, 5)
            .map((i) => (
              <Entry key={i.id} i={i} />
            ))}
          <Stats all={filtered} />
        </>
      ) : (
        <>
          <div className="row wrap">
            <div className="search grow">
              <Search />
              <input
                placeholder={'搜索' + tab + '、学科或标签'}
                value={q}
                onChange={(e) => Q(e.target.value)}
              />
            </div>
            {tab === '教材' ? (
              <button className="primary" onClick={() => go('library')}>
                导入并标为教材
              </button>
            ) : (
              <Add
                label={'新建' + tab}
                click={() =>
                  openEdit(
                    newItem(tab as Kind, {
                      subject: selected,
                      total: tab === '成绩' ? 100 : undefined,
                      date: today(),
                      level: tab === '知识点' ? '未学习' : undefined,
                    }),
                  )
                }
              />
            )}
          </div>
          {tab === '教材' && (
            <>
              <p>在「资料」编辑文件，将资料用途设为教材。已导入的文件也可以直接加入。</p>
              <div className="row wrap small">
                {filtered
                  .filter((i) => i.kind === '资料' && i.category !== '教材')
                  .map((i) => (
                    <button key={i.id} onClick={() => save({ ...i, category: '教材' })}>
                      ＋ {i.title}
                    </button>
                  ))}
              </div>
            </>
          )}
          {tab === '成绩' && (
            <>
              <button onClick={() => ask('请从这张成绩单中提取各科成绩，等我确认后再保存。', [], '提分')}>
                从照片提取成绩
              </button>
              <Stats all={filtered} />
            </>
          )}
          {tab === '总结' && (
            <div className="row wrap">
              {['单次学习', '双周假期', '长期学习', '近期生活与兴趣'].map((scope) => (
                <button
                  key={scope}
                  onClick={() =>
                    summarize(
                      filtered.filter((i) =>
                        scope === '双周假期' ? i.updated > Date.now() - 14 * 86400000 : true,
                      ),
                      scope,
                    )
                  }
                >
                  {scope}总结
                </button>
              ))}
            </div>
          )}
          {['卡片', '错题'].includes(tab) && (
            <div className="row wrap">
              <button disabled={!list.length} onClick={() => R(!practice)}>
                {practice ? '返回列表' : tab === '卡片' ? '开始回忆' : '错题重练'}
              </button>
              <button
                onClick={() =>
                  ask(
                    tab === '错题' ? '帮我找出试卷中的错题' : '生成适合主动回忆的卡片',
                    [],
                    tab === '错题' ? '错题' : '卡片',
                  )
                }
              >
                AI 提取{tab}
              </button>
              {tab === '错题' && list.length > 0 && (
                <button onClick={() => ask(paper, list.slice(0, 8), '组卷')}>AI 同类组卷</button>
              )}
            </div>
          )}
          {practice && list.length > 0 && <StudyReview key={tab} records={list} wrong={tab === '错题'} />}
          {ids.length > 0 && (
            <div className="row wrap">
              <button onClick={() => enqueue(list.filter((i) => ids.includes(i.id)))}>
                打印选中内容 · {ids.length}
              </button>
              <button
                onClick={() =>
                  summarize(
                    list.filter((i) => ids.includes(i.id)),
                    tab,
                  )
                }
              >
                总结选中内容
              </button>
            </div>
          )}
          {!list.length && <Empty title={'这里还没有' + tab} desc="想记录的时候，随时可以开始。" />}
          {list.map((i) => (
            <Entry
              key={i.id}
              i={i}
              open={tab === '教材' ? () => openDoc(i) : undefined}
              select={() => D(ids.includes(i.id) ? ids.filter((x) => x !== i.id) : [...ids, i.id])}
              checked={ids.includes(i.id)}
            >
              <Actions i={i} />
              {tab === '知识点' && (
                <>
                  <select value={i.level} onChange={(e) => save({ ...i, level: e.target.value })}>
                    {levels.map((l) => (
                      <option key={l}>{l}</option>
                    ))}
                  </select>
                  <button
                    onClick={() =>
                      ask('从基础概念开始讲解，再给一个例题，逐步推导，等我尝试后分析易错点和掌握程度。', [
                        i,
                        ...all.filter((x) => x.id === i.source),
                      ])
                    }
                  >
                    逐步学
                  </button>
                  {all
                    .filter((x) => x.id === i.source && x.kind === '资料')
                    .map((x) => (
                      <button key={x.id} onClick={() => openDoc({ ...x, page: i.page })}>
                        教材原文
                      </button>
                    ))}
                  {all
                    .filter((x) => x.kind === '错题' && x.tags && i.tags?.includes(x.tags))
                    .map((x) => (
                      <button key={x.id} onClick={() => openEdit(x)}>
                        相关错题 · {x.title}
                      </button>
                    ))}
                </>
              )}
              {tab === '错题' && (
                <button
                  onClick={() =>
                    openEdit(
                      newItem('笔记', {
                        title: i.title,
                        text: describe(i),
                        subject: i.subject,
                        source: i.id,
                        image: i.image,
                      }),
                    )
                  }
                >
                  存笔记
                </button>
              )}
            </Entry>
          ))}
        </>
      )}
      {modal === 'subjects' && <Subjects />}
    </div>
  )
}
