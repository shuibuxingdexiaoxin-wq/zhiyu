import { useEffect, useRef, useState } from 'react'
import { Scissors, ImagePlus, Bold, Italic, Table2, Sigma, Heading, ScanText } from 'lucide-react'
import {
  db,
  useItems,
  usePref,
  save,
  fail,
  patch,
  toast,
  today,
  openEdit,
  type Item,
  ask,
  describe,
  download,
  safeLink,
  openDoc,
} from './data'
import { photo, ocr } from './files'
import { Field, Modal, Switch, MD, Tabs, enqueue } from './ui'
export const levels = ['未学习', '暂未评估', '需要帮助', '正在学习', '需要巩固', '基本掌握', '熟练掌握']
export const reasons = [
  '概念不清',
  '知识点遗漏',
  '公式记忆错误',
  '计算失误',
  '解题思路错误',
  '审题错误',
  '时间不足',
  '其他',
]
export const categories = [
  '基础个人信息',
  '兴趣爱好',
  '生活经历',
  '对话偏好',
  '学习习惯',
  '教材与学科基础',
  '学校教学进度',
  '平台学习进度',
  '薄弱知识点',
  '历史错题',
  '学习目标',
  '近期计划',
  '重要对话摘要',
  '已上传资料索引',
]
export function Editor({ orig }: { orig: Item }) {
  const p = usePref(),
    items = useItems(),
    [i, I] = useState(orig),
    [view, V] = useState('编辑'),
    [dirty, D] = useState(false),
    [crop, C] = useState(false),
    [box, B] = useState([0, 0, 100, 100]),
    [state, status] = useState('')
  const input = useRef<HTMLInputElement>(null),
    area = useRef<HTMLTextAreaElement>(null)
  const type = i.kind,
    note = type === '笔记',
    memory = type === '记忆',
    img = useRef<Blob | null>(null)
  function update(v: Partial<Item>) {
    D(true)
    I((old) => ({ ...old, ...v }))
  }
  function field(
    k: keyof Item,
    label: string,
    opts?: string[],
    multiline = false,
    number = false,
    hint = '',
  ) {
    return (
      <Field
        label={label}
        options={opts}
        area={multiline}
        type={number ? 'number' : 'text'}
        value={String(i[k] ?? '')}
        hint={hint}
        set={(v) => update({ [k]: number ? Number(v) : v })}
      />
    )
  }
  async function commit(auto = false) {
    if (!(i.title.trim() || i.text.trim() || i.image)) {
      if (!auto) toast('请先写下内容或添加图片')
      return false
    }
    if (i.link && !safeLink(i.link)) {
      toast('请使用有效的网址')
      return false
    }
    if (type === '成绩' && (!(i.total! > 0) || i.score === undefined || i.score < 0 || i.score > i.total!)) {
      toast('请核对分数和满分')
      return false
    }
    if (type === '计划' && !(i.minutes! > 0)) {
      toast('请填写分钟数')
      return false
    }
    if (memory) {
      const same = items.find(
        (x) =>
          x.id !== i.id &&
          x.kind === '记忆' &&
          ((x.text.trim() === i.text.trim() && i.text.trim()) || (x.title === i.title && i.title.trim())) &&
          x.category === i.category,
      )
      if (
        same &&
        confirm('同类记忆已有「' + same.title + '」：' + same.text + '。用本次内容合并更新？取消将保留两条。')
      ) {
        await save({ ...same, ...i, id: same.id, created: same.created })
        if (items.some((x) => x.id === i.id)) await db.items.delete(i.id)
        return true
      }
    }
    await save({ ...i, format: type === '资料' ? i.format || '文本' : i.format }, img.current || undefined)
    if (auto) status('已自动保存')
    return true
  }
  useEffect(() => {
    if (note && dirty) {
      status('正在编辑')
      const timer = setTimeout(() => commit(true).catch(fail), 650)
      return () => clearTimeout(timer)
    }
  }, [i])
  async function close() {
    if (dirty && note && state !== '已自动保存') await commit(true)
    if (dirty && !note && !confirm('离开并放弃未保存的修改？')) return
    patch({ modal: '' })
  }
  function insert(left: string, right = '') {
    const a = area.current!
    const s = a.selectionStart,
      e = a.selectionEnd
    update({ text: i.text.slice(0, s) + left + i.text.slice(s, e) + right + i.text.slice(e) })
    requestAnimationFrame(() => {
      a.focus()
      a.setSelectionRange(s + left.length, e + left.length)
    })
  }
  const source = items.find((x) => x.id === i.source)
  const allowsPhoto = ['错题', '笔记', '资料', '知识点', '卡片'].includes(type)
  return (
    <Modal wide={note || type === '资料'} title={type} close={() => void close()}>
      <div className="grid">
        {field('title', type === '卡片' ? '正面问题' : type === '错题' ? '题目 / 标题' : '标题')}
        {!memory && field('subject', '学科', ['', ...p.subjects])}
      </div>
      {type === '资料' && (
        <>
          <div className="grid">
            {field('folder', '文件夹')}
            {field('tags', '标签')}
          </div>
          {field('category', '资料用途', ['', '教材', '作业', '试卷', '参考资料', '成绩单'])}
          {(i.link || i.format === '链接') && field('link', '网页地址')}
        </>
      )}
      {type === '成绩' && (
        <div className="grid">
          {field('score', '得分', undefined, false, true)}
          {field('total', '满分', undefined, false, true)}
          <Field label="考试日期" type="date" value={i.date || today()} set={(date) => update({ date })} />
        </div>
      )}
      {type === '计划' && (
        <div className="grid">
          {field('minutes', '分钟', undefined, false, true)}
          {field('category', '优先级', ['优先解决', '有空再学', '自由拓展'])}
        </div>
      )}
      {(type === '错题' || type === '知识点') && (
        <div className="grid">
          {field('tags', '关联知识点')}
          {field('level', '掌握状态', levels)}
        </div>
      )}
      {note && (
        <>
          {field('tags', '分类与标签')}
          <Tabs list={['编辑', '预览', '思维导图']} value={view} set={V} />
        </>
      )}
      {view === '编辑' ? (
        <>
          {note && (
            <div className="row wrap small">
              <button onClick={() => insert('**', '**')}>
                <Bold />
              </button>
              <button onClick={() => insert('*', '*')}>
                <Italic />
              </button>
              <button onClick={() => insert('\n## ')}>
                <Heading />
              </button>
              <button onClick={() => insert('$', '$')}>
                <Sigma />
                公式
              </button>
              <button onClick={() => insert('\n| 知识点 | 对照 |\n|---|---|\n|  |  |\n')}>
                <Table2 />
                表格
              </button>
              <small>{state}</small>
            </div>
          )}
          <label className="field">
            {type === '错题'
              ? '题干与补充条件'
              : type === '计划'
                ? '任务说明'
                : type === '成绩'
                  ? '考试备注'
                  : '内容'}
            <textarea
              ref={area}
              rows={note ? 10 : 4}
              placeholder={note ? '支持 Markdown、表格和 $数学公式$' : '在这里记录…'}
              value={i.text}
              onChange={(e) => update({ text: e.target.value })}
            />
          </label>
        </>
      ) : view === '预览' ? (
        <MD s={i.text} />
      ) : (
        <div className="map">
          <strong>{i.title || '主题'}</strong>
          {i.text
            .split('\n')
            .filter((s) => s.trim())
            .slice(0, 45)
            .map((s, n) => (
              <div key={n} style={{ marginLeft: 12 * (s.match(/^#+/)?.[0].length || 2) }}>
                {s.replace(/^[#*-]+/, '')}
              </div>
            ))}
        </div>
      )}
      {allowsPhoto && (
        <>
          <input
            ref={input}
            type="file"
            hidden
            accept="image/*"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f) {
                img.current = f
                update({ image: await photo(f) })
                C(false)
              }
            }}
          />
          <div className="row wrap small">
            <button onClick={() => input.current?.click()}>
              <ImagePlus />
              {i.image ? '替换图片' : '拍照或插入图片'}
            </button>
            {i.image && (
              <>
                <button onClick={() => C(!crop)}>
                  <Scissors />
                  裁切区域
                </button>
                <button
                  onClick={async () => {
                    try {
                      const t = await ocr(i.image!)
                      update({ text: i.text + '\n' + t })
                      toast('请核对识别结果')
                    } catch (e) {
                      fail(e)
                    }
                  }}
                >
                  <ScanText />
                  提取文字
                </button>
              </>
            )}
          </div>
          {i.image && (
            <div className="cropping">
              <img src={i.image} />
              {crop && (
                <div
                  style={{ left: box[0] + '%', top: box[1] + '%', width: box[2] + '%', height: box[3] + '%' }}
                />
              )}
            </div>
          )}
          {crop && (
            <>
              <div className="grid">
                {['左侧', '顶部', '宽度', '高度'].map((l, n) => (
                  <Field
                    key={l}
                    label={l}
                    type="range"
                    min={n > 1 ? 5 : 0}
                    max={n > 1 ? 100 - box[n - 2] : 95}
                    value={box[n]}
                    set={(v) => {
                      const next = box.slice()
                      next[n] = +v
                      next[2] = Math.min(next[2], 100 - next[0])
                      next[3] = Math.min(next[3], 100 - next[1])
                      B(next)
                    }}
                  />
                ))}
              </div>
              <button
                onClick={async () => {
                  const blob = await (await fetch(i.image!)).blob()
                  update({ image: await photo(blob, 1800, box) })
                  B([0, 0, 100, 100])
                  C(false)
                }}
              >
                确认裁切
              </button>
            </>
          )}
        </>
      )}
      {type === '错题' && (
        <>
          {field('attempt', '原始作答', undefined, true)}
          {field('reason', '错因', ['', ...reasons])}
        </>
      )}
      {['错题', '卡片', '知识点'].includes(type) &&
        field('answer', type === '卡片' ? '背面答案' : '答案 / 解析', undefined, true)}
      {memory && (
        <>
          <div className="grid">
            {field('category', '记忆分类', ['', ...categories])}
            <Field
              label="重要程度（1–5）"
              type="range"
              min={1}
              max={5}
              value={i.importance || 3}
              set={(s) => update({ importance: +s })}
            />
            <Field
              label="到期日（可选）"
              type="date"
              value={i.expires}
              set={(expires) => update({ expires })}
            />
          </div>
          <small>
            来源 · {source?.title || (i.source ? '对话或导入' : '手动')}　创建于{' '}
            {new Date(i.created).toLocaleString()}　更新于 {new Date(i.updated).toLocaleString()}
          </small>
        </>
      )}
      {(memory || type === '总结') && (
        <>
          <Switch label="我已确认内容" on={i.confirmed} set={(confirmed) => update({ confirmed })} />
          <Switch
            label="允许相关对话引用（需同时开启总开关）"
            on={i.allowed}
            set={(allowed) => update({ allowed })}
          />
        </>
      )}
      {(source || i.refs?.length || type === '总结') && (
        <div className="row wrap small">
          {items
            .filter((x) => x.id === i.source || i.refs?.includes(x.id))
            .map((x) => (
              <button key={x.id} onClick={() => (x.kind === '资料' ? openDoc(x) : openEdit(x))}>
                依据 · {x.title}
              </button>
            ))}
          {i.source && !source && (
            <button
              onClick={async () => {
                const t = await db.threads.get(i.source!)
                if (!t) return toast('来源已删除或没有保存')
                patch({ thread: t, temp: false, modal: '' })
                location.hash = '/chat'
              }}
            >
              来源对话
            </button>
          )}
        </div>
      )}
      <div className="row wrap sticky">
        <button
          className="primary"
          onClick={async () => {
            if (await commit()) {
              patch({ modal: '' })
              toast('已保存到本机')
            }
          }}
        >
          保存{type}
        </button>
        {type !== '记忆' && (
          <>
            <button
              onClick={async () => {
                if (await commit())
                  ask(
                    type === '错题' ? '讲解这道错题，再给我一道类似的题' : '请整理并解释以下内容',
                    [i],
                    undefined,
                    i.image ? [i.image] : [],
                  )
              }}
            >
              保存并问 AI
            </button>
            <button
              onClick={async () => {
                if (await commit()) enqueue([i])
              }}
            >
              保存并打印
            </button>
          </>
        )}
        <button onClick={() => download(describe(i), i.title + '.md')}>导出</button>
      </div>
    </Modal>
  )
}
