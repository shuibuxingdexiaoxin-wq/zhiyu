import { chromium, webkit } from 'playwright'
import { preview } from 'vite'
import { trialChoices } from '../server/trials.mjs'
import { createRelay } from '../server/relay.mjs'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
const output = process.env.ZHIYU_TEST_DIR || 'test-results'
mkdirSync(output, { recursive: true })
const file = (s) => join(output, s)
const port = Number(process.env.ZHIYU_TEST_PORT || 4173)
const server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true } })
const origin = 'http://127.0.0.1:' + port
const site = process.env.ZHIYU_SITE || origin + '/zhiyu/'
const key = randomUUID()
let last
const relay = createRelay(
  {
    ZHIYU_MODE: 'standard',
    ZHIYU_TOKEN: key,
    DEEPSEEK_KEY: randomUUID(),
    QWEN_KEY: randomUUID(),
    QWEN_MODELS: 'qwen3-vl-plus,qwen4-max',
    VISION_MODELS: 'qwen3-vl-plus,qwen4-max',
    ALLOWED_ORIGINS: origin,
    REQUESTS_PER_MINUTE: '20',
  },
  async (url, opt) => {
    last = JSON.parse(opt.body)
    const q = last.messages.at(-1).content
    if (q === 'network-error') return new Response('', { status: 500 })
    if (q === 'cancel-request') await new Promise((res) => setTimeout(res, 2000))
    const events = [
      { choices: [{ delta: { content: '**接口' } }] },
      { choices: [{ delta: { content: '回归** $x^2$' } }] },
      { choices: [], usage: { prompt_tokens: 37, completion_tokens: 12 } },
    ]
    return new Response(
      events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n',
    )
  },
)
await new Promise((r) => relay.listen(0, '127.0.0.1', r))
const relayURL = 'http://127.0.0.1:' + relay.address().port
async function checkCloud(b) {
  const old = p
  capture(await b.newPage({ viewport: { width: 390, height: 830 } }))
  const device = 'zyd_' + randomUUID() + randomUUID()
  const cloud = 'https://zhiyu-test.example.workers.dev'
  let created = 0,
    reconnected = 0,
    deleted = 0
  // Test device storage with a synthetic service. No request reaches the Internet.
  await p.exposeFunction('mockDeviceCall', (path, method, auth) => {
    if (path === '/models' && ['Bearer ' + key, 'Bearer ' + device].includes(auth)) {
      if (auth === 'Bearer ' + device) reconnected++
      return [
        200,
        [{ provider: '通义千问', model: 'qwen3-vl-plus', vision: true, pairing: true, until: '2099-12-01' }],
      ]
    }
    if (path === '/devices' && method === 'POST' && auth === 'Bearer ' + key) {
      created++
      return [200, { token: device }]
    }
    if (path === '/devices' && method === 'DELETE' && auth === 'Bearer ' + device) {
      deleted++
      return [204, null]
    }
    return [401, {}]
  })
  await p.addInitScript((cloud) => {
    const original = window.fetch.bind(window)
    window.fetch = async (url, options) => {
      if (typeof url !== 'string' || !url.startsWith(cloud + '/')) return original(url, options)
      const [status, data] = await window.mockDeviceCall(
        url.slice(cloud.length),
        options.method || 'GET',
        options.headers.Authorization,
      )
      return new Response(data ? JSON.stringify(data) : null, {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    }
  }, cloud)
  await p.goto(site + '#/connect?server=' + encodeURIComponent(cloud))
  await see('模型连接')
  assert.equal(await field('转发服务地址').inputValue(), cloud)
  assert(!p.url().includes('server='))
  await field('云端配对口令').fill(key)
  await btn('保存设置')
  await see('已自动连接')
  assert.equal(created, 1)
  await p.reload()
  await see('已自动连接')
  assert.equal(reconnected, 1)
  await btn('已自动连接')
  await btn('断开并忘记此设备')
  await see('配置 AI 连接')
  await p.reload()
  await see('配置 AI 连接')
  assert.equal(deleted, 1)
  assert.equal(reconnected, 1)
  await p.close()
  p = old
  pass('mobile pairing, reload using device only and remote revocation')
}
async function checkPhotos(b) {
  const oldPage = p
  capture(await b.newPage({ viewport: { width: 920, height: 780 } }))
  const confirms = []
  p.on('dialog', (d) => confirms.push(d.message()))
  try {
    await p.goto(site)
    await btn('配置 AI 连接')
    await field('转发服务地址').fill(relayURL)
    await field('转发口令（仅本次会话）').fill(key)
    await btn('测试连接')
    await p.locator('.catalog-results button').filter({ hasText: 'qwen3-vl-plus' }).click()
    await btn('保存设置')
    await p.locator('.model').getByText('qwen3-vl-plus').waitFor()
    const question = p.locator('#prompt')
    await question.fill('题目里的数是多少？')
    const picture = await p.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 230
      c.height = 90
      const ctx = c.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 230, 90)
      ctx.fillStyle = 'black'
      ctx.font = '28px sans-serif'
      ctx.fillText('8 + 13 = ?', 20, 50)
      const decode = HTMLImageElement.prototype.decode
      HTMLImageElement.prototype.decode = async function () {
        HTMLImageElement.prototype.decode = decode
        await new Promise((r) => (window.readyToDecode = r))
        return decode.call(this)
      }
      return c.toDataURL()
    })
    await p.locator('.chat input[capture]').setInputFiles({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from(picture.split(',')[1], 'base64'),
    })
    await p.waitForFunction(() => typeof window.readyToDecode === 'function')
    const before = last
    await question.press('Enter')
    await p.waitForFunction(
      () =>
        document.querySelector('button[aria-label="发送"]:disabled') || document.querySelector('.msg.user'),
    )
    assert.deepEqual(confirms, [], 'unfinished upload must not offer to send just text')
    assert.equal(last, before)
    await p.evaluate(() => window.readyToDecode())
    await p.locator('.chips img').waitFor()
    await btn('发送')
    await see('接口回归')
    const image = last.messages.at(-1).content[1].image_url.url
    assert.match(image, /^data:image\/jpeg;base64,/)
    assert.match(confirms[0], /1 张照片/)
    await p.locator('.model').click()
    await p.locator('.catalog-results button').filter({ hasText: 'qwen4-max' }).click()
    await p.locator('.model').getByText('qwen4-max').waitFor()
    await question.fill('这句只发文字')
    await btn('发送')
    await p.locator('.assistant').nth(1).waitFor()
    assert.equal(last.model, 'qwen4-max')
    assert(!JSON.stringify(last).includes(image))
    assert(last.messages.every((m) => typeof m.content === 'string'))
    assert(last.messages.some((m) => m.content.includes('题目里的数是多少')))
    await question.fill('再核对图片')
    await btn('重新附图')
    await p.locator('.chips img').waitFor()
    assert.equal(confirms.length, 2)
    await p.locator('.chatscroll').evaluate((el) => (el.scrollTop = 0))
    await shot('photo-followup')
    await btn('发送')
    await p.locator('.assistant').nth(2).waitFor()
    assert.match(confirms[2], /1 张照片/)
    assert.equal(last.messages.at(-1).content[1].image_url.url, image)
    assert.equal(
      last.messages
        .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
        .filter((part) => part.type === 'image_url').length,
      1,
    )
    pass(
      'image decode prevents incomplete send, switching models keeps text only until explicit reattachment',
    )
  } finally {
    await p.close()
    p = oldPage
  }
}
async function checkTrials(b) {
  const hits = []
  const app = createRelay(
    {
      ZHIYU_TOKEN: key,
      ALLOWED_ORIGINS: origin,
      QWEN_KEY: randomUUID(),
      QWEN_TRIAL_MODELS: trialChoices.join(','),
      QWEN_TRIAL_UNTIL: '2099-05-09',
      QWEN_TRIAL_CONFIRMED: 'yes',
    },
    async (url, options) => {
      const { model } = JSON.parse(options.body)
      hits.push(model)
      if (model === trialChoices[0]) return new Response('private-error-text', { status: 401 })
      if (model === trialChoices[3]) return new Response('AllocationQuota.FreeTierOnly', { status: 403 })
      return new Response('data: {"choices":[{"delta":{"content":"图文测试"}}]}\n\ndata: [DONE]\n\n')
    },
  )
  await new Promise((r) => app.listen(0, '127.0.0.1', r))
  try {
    capture(
      await b.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        colorScheme: 'dark',
      }),
    )
    await p.goto(site)
    await btn('配置 AI 连接')
    await field('转发服务地址').fill('http://127.0.0.1:' + app.address().port)
    await field('转发口令（仅本次会话）').fill(key)
    await btn('测试连接')
    await see('百炼试用 · 5 个可选')
    await btn('保存设置')
    await p.locator('.model').getByText('qwen3-vl-plus').waitFor()
    assert.deepEqual(hits, [])
    await p.locator('#prompt').fill('保留鉴权失败时的草稿')
    await btn('发送')
    await p
      .getByText(/百炼鉴权失败.*401/)
      .first()
      .waitFor()
    assert.deepEqual(hits, ['qwen3-vl-plus'])
    assert.equal(await p.locator('#prompt').inputValue(), '保留鉴权失败时的草稿')
    assert.equal(await p.getByText(/private-error-text/).count(), 0)
    hits.length = 0
    pass('upstream rejection keeps local login and draft without model retries')
    await p.locator('.model').click()
    await shot('chooser')
    assert.equal(await p.locator('.catalog-results button').count(), 5)
    assert(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 2))
    await field('搜索模型').fill('deepseek')
    assert.equal(await p.locator('.catalog-results button').count(), 1)
    await p.locator('.catalog-results button').click()
    await p.locator('.model').getByText(trialChoices[3]).waitFor()
    assert.deepEqual(hits, [])
    await p.locator('#prompt').fill('试用额度耗尽')
    await btn('发送')
    await p
      .getByText(/免费额度已用完/)
      .first()
      .waitFor()
    await p.locator('#prompt').fill('没有切换')
    await btn('发送')
    await see('百炼试用 · 4 个可选')
    assert(await p.locator('.catalog-results button').filter({ hasText: trialChoices[3] }).isDisabled())
    assert.deepEqual(hits, [trialChoices[3]])
    await p.locator('.catalog-results button').filter({ hasText: 'qwen4-max' }).click()
    await p.locator('.model').getByText('qwen4-max').waitFor()
    await btn('发送')
    await see('图文测试')
    assert.deepEqual(hits, [trialChoices[3], 'qwen4-max'])
    await p.reload()
    await btn('配置 AI 连接')
    assert.equal(await field('转发口令（仅本次会话）').inputValue(), '')
    assert.equal(await p.locator('.catalog-results button').count(), 0)
    pass('trial catalog, mobile search, no paid retry or fallback, manual switch, session reset')
    await p.close()
  } finally {
    app.close()
  }
}
const errors = []
const launches = []
let p
function capture(page) {
  p = page
  p.setDefaultTimeout(6500)
  p.on('pageerror', (e) => {
    console.log('PAGE ERROR', e.message)
    errors.push(e.message)
  })
  p.on('console', (m) => {
    if (m.type() === 'error' && !/502|Failed to load resource|not recognized/.test(m.text()))
      console.log('console', m.text().slice(0, 180))
  })
  p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? d.defaultValue() : undefined))
}
const see = async (label) => p.getByText(label, { exact: true }).first().waitFor()
const btn = (label) => p.getByRole('button', { name: label, exact: true }).first().click()
const field = (label) => p.getByLabel(label, { exact: true }).first()
const shot = async (name) => {
  await p.waitForTimeout(240)
  await p.screenshot({ path: file(name + '.png') })
}
const route = async (hash) => {
  await p.evaluate((h) => (location.hash = '/' + h), hash)
  await p.waitForTimeout(190)
}
const close = async () => btn('关闭')
const upload = (name, buffer, mimeType = 'text/plain') =>
  p.locator('.page input[type=file]').first().setInputFiles({ name, mimeType, buffer })
const pass = (s) => console.log('PASS', s)
const printTest = async () => {
  await route('print')
  const content = Array.from(
    { length: 12 },
    (_, k) =>
      k +
      1 +
      '. 已知直角三角形两条直角边分别为 $a=3$ 和 $b=4$，求斜边 $c$。\n答案：由勾股定理，$c=\\sqrt{3^2+4^2}=5$。',
  ).join('\n\n')
  await field('资料标题').fill('数学 · 几何专项练习')
  await field('打印正文').fill(content)
  await p.locator('.paper').first().waitFor()
  await p.waitForTimeout(750)
  const count = await p.locator('.paper').count()
  assert(count >= 3)
  assert.equal(await p.locator('.paper .katex-error').count(), 0)
  await shot('preview')
  const event = p.waitForEvent('download', { timeout: 30000 })
  await btn('下载 PDF')
  const d = await event
  await d.saveAs(file('direct.pdf'))
  const pdf = await PDFDocument.load(readFileSync(file('direct.pdf')))
  assert.equal(pdf.getPageCount(), count)
  assert(Math.abs(pdf.getPage(0).getSize().width - 595) < 2)
  await p.pdf({ path: file('system.pdf'), preferCSSPageSize: true, printBackground: true })
  const system = await PDFDocument.load(readFileSync(file('system.pdf')))
  assert.equal(system.getPageCount(), count)
  await p.getByRole('switch', { name: '双栏' }).click()
  await p.getByRole('switch', { name: '横向' }).click()
  await p.waitForTimeout(450)
  await p.pdf({ path: file('landscape.pdf'), preferCSSPageSize: true })
  await shot('landscape')
  assert((await PDFDocument.load(readFileSync(file('landscape.pdf')))).getPage(0).getSize().width > 800)
  pass('A4 PDF + native print, ' + count + ' pages, landscape two-column')
}
try {
  const b = await chromium.launch({ channel: 'chromium' })
  launches.push(b)
  capture(await b.newPage({ viewport: { width: 1366, height: 900 }, acceptDownloads: true }))
  await p.goto(site)
  await p.waitForSelector('#prompt')
  await shot('home')
  if (!process.env.ZHIYU_SITE) {
    if (process.env.PRINT_ONLY) {
      await printTest()
    } else {
      await checkCloud(b)
      await checkPhotos(b)
      await p.locator('#prompt').fill('离线草稿')
      await btn('发送')
      await see('模型连接')
      assert.equal(await p.locator('.assistant').count(), 0)
      await field('转发服务地址').fill(relayURL)
      await field('转发口令（仅本次会话）').fill(key)
      await btn('测试连接')
      await p.getByText(/转发服务已连接/).waitFor()
      await btn('保存设置')
      await btn('发送')
      await see('接口回归')
      assert.equal(last.model, 'deepseek-flash')
      await p.locator('.model').click()
      await p
        .getByRole('button', { name: /通义千问/ })
        .first()
        .click()
      await p.locator('dialog').waitFor({ state: 'hidden' })
      await p.locator('.model').getByText('qwen3-vl-plus').waitFor()
      await p.locator('#prompt').fill('继续')
      await btn('发送')
      await p.locator('.assistant').nth(1).waitFor()
      assert.equal(last.model, 'qwen3-vl-plus')
      assert(last.messages.length >= 4)
      await p.locator('#prompt').fill('cancel-request')
      await btn('发送')
      await btn('停止生成')
      await see('已停止生成')
      await p.locator('#prompt').fill('network-error')
      await btn('发送')
      await p.getByText(/模型服务请求失败/).waitFor()
      await btn('临时对话')
      await p.locator('#prompt').fill('临时密语')
      await btn('发送')
      await see('接口回归')
      await p.reload()
      await p.waitForSelector('#prompt')
      await btn('历史对话')
      await see('离线草稿')
      assert(!(await p.getByText('临时密语').count()))
      await close()
      pass('unconfigured, authorized relay contract SSE, switch, stop, error, temporary chat')
      await route('library')
      await upload('复习物理.txt', Buffer.from('第一章 电学\n欧姆定律和串联电路的知识。'))
      await p.locator('dialog .md').waitFor()
      await close()
      await p.getByPlaceholder('搜索文件名、标签或正文').fill('欧姆定律')
      await p.locator('.entry').waitFor()
      await p.getByPlaceholder('搜索文件名、标签或正文').fill('不该命中的字符')
      await p.locator('.entry').waitFor({ state: 'hidden' })
      await p.getByPlaceholder('搜索文件名、标签或正文').fill('')
      await upload('复习物理.txt', Buffer.from('第一章 电学\n欧姆定律和串联电路的知识。'))
      await p.locator('dialog .md').waitFor()
      await close()
      assert.equal(await p.locator('.entry').count(), 1)
      const slides = zipSync({
        'ppt/slides/slide1.xml': strToU8('<a:tx xmlns:a="urn:text"><a:t>幻灯片文本</a:t></a:tx>'),
      })
      await upload(
        '语文.pptx',
        Buffer.from(slides),
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      )
      await see('幻灯片文本')
      await close()
      const doc = zipSync({
        'word/document.xml': strToU8(
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>阅读考点</w:t></w:r></w:p></w:body></w:document>',
        ),
      })
      await upload(
        '语文.docx',
        Buffer.from(doc),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      )
      await see('阅读考点')
      await close()
      pass('TXT, DOCX, PPTX, dedup, full text')
      await route('study')
      await p.locator('.tabs').getByText('笔记').click()
      await btn('新建笔记')
      await field('标题').fill('几何笔记')
      await p.locator('dialog textarea').fill('平方关系 $a^2+b^2=c^2$')
      await btn('预览')
      await p.locator('dialog .katex').first().waitFor()
      await btn('保存笔记')
      await p.locator('dialog').waitFor({ state: 'hidden' })
      await see('几何笔记')
      await p.reload()
      await see('几何笔记')
      await p.locator('.tabs').getByText('错题').click()
      await btn('新建错题')
      await field('题目 / 标题').fill('斜边的长度')
      await field('答案 / 解析').fill('5')
      await btn('保存错题')
      await btn('错题重练')
      await btn('查看答案')
      await btn('记住了')
      await see('这一组就到这里')
      await p.locator('.tabs').getByText('假期计划').click()
      await btn('20 分钟')
      await btn('生成本地计划')
      await btn('开始')
      await btn('暂停')
      pass('notes, persistence, math, wrong answers, review, planning')
      await printTest()
      await route('library')
      await upload('练习.pdf', readFileSync(file('system.pdf')), 'application/pdf')
      await p.locator('dialog .md').first().waitFor()
      assert((await p.locator('dialog .md').first().textContent()).includes('数学'))
      await close()
      pass('PDF.js import')
      const image = await p.evaluate(() => {
        const c = document.createElement('canvas')
        c.width = 820
        c.height = 130
        const g = c.getContext('2d')
        g.fillStyle = 'white'
        g.fillRect(0, 0, 820, 130)
        g.font = '52px Arial'
        g.fillStyle = 'black'
        g.fillText('Geometry 12345', 30, 86)
        return c.toDataURL()
      })
      await upload('scan.png', Buffer.from(image.split(',')[1], 'base64'), 'image/png')
      await btn('本地 OCR 识别当前图片')
      await p.locator('dialog .md').getByText(/12345/).waitFor({ timeout: 35000 })
      await close()
      pass('local OCR on a generated printed-text image')
      await route('chat')
      await btn('配置 AI 连接')
      await field('转发口令（仅本次会话）').fill(key)
      await btn('保存设置')
      await btn('资料库')
      await btn('查看资料授权')
      await btn('允许选择资料')
      await btn('资料库')
      await btn('启用自动检索相关片段')
      await btn('完成选择')
      await p.locator('#prompt').fill('欧姆定律')
      await btn('发送')
      await see('接口回归')
      assert(last.messages.at(-1).content.includes('串联电路'))
      assert(!last.messages.at(-1).content.includes('幻灯片文本'))
      await p.locator('details summary').filter({ hasText: '查看检索依据' }).click()
      await p.locator('.source').first().click()
      await p.locator('dialog blockquote').waitFor()
      await close()
      pass('knowledge retrieval and citation opens original')
      await route('me')
      await p.getByText('长期记忆', { exact: true }).first().click()
      await p.getByRole('switch', { name: '开启长期记忆' }).click()
      await btn('手动添加')
      await field('标题').fill('欧姆定律')
      await field('内容').fill('偏好电路图举例')
      await p.getByRole('switch', { name: /允许相关对话引用/ }).click()
      await btn('保存记忆')
      await p.locator('dialog').waitFor({ state: 'hidden' })
      await route('chat')
      await btn('新对话')
      await p.locator('#prompt').fill('欧姆定律')
      await btn('发送')
      await see('接口回归')
      assert(last.messages.at(-1).content.includes('偏好电路图举例'))
      await btn('临时对话')
      await p.locator('#prompt').fill('欧姆定律')
      await btn('发送')
      await see('接口回归')
      assert(!last.messages.at(-1).content.includes('偏好电路图举例'))
      pass('opt-in shared memory and temporary-chat isolation')
      await route('me')
      await p.getByText('本地数据与备份', { exact: true }).click()
      await field('备份密码（留空为明文，至少 10 个字符）').fill('temporary local test')
      const encrypted = p.waitForEvent('download')
      await btn('完整 ZIP 备份')
      const save = await encrypted
      await save.saveAs(file('backup.zyb'))
      assert(!readFileSync(file('backup.zyb')).includes('几何笔记'))
      await p.locator('dialog input[type=file]').setInputFiles(file('backup.zyb'))
      await p.getByText(/份原件/).waitFor()
      await field('同编号处理').selectOption('清空后恢复')
      await btn('确认恢复')
      await p.waitForEvent('load')
      await route('library')
      await p.locator('.entry').first().waitFor()
      assert((await p.locator('.entry').count()) >= 4)
      pass('encrypted ZIP backup, restore and reindex')
      await p.evaluate(() => navigator.serviceWorker.ready)
      await p.context().setOffline(true)
      await p.reload({ waitUntil: 'domcontentloaded' })
      await p.locator('.entry').first().waitFor()
      await route('chat')
      await p.locator('#prompt').fill('离线提问')
      await btn('发送')
      await p
        .getByText(/当前离线/)
        .first()
        .waitFor()
      await route('print')
      await field('打印正文').fill('离线验证 $a^2$。\n答案：9')
      await p.locator('.paper').nth(1).waitFor()
      const offline = p.waitForEvent('download', { timeout: 20000 })
      await btn('下载 PDF')
      await (await offline).saveAs(file('offline.pdf'))
      const offlineDoc = await PDFDocument.load(readFileSync(file('offline.pdf')))
      assert.equal(offlineDoc.getPageCount(), 2)
      pass('offline PDF with embedded styles and math fonts')
      await p.context().setOffline(false)
      pass('offline shell, library, AI notice')
      await route('me')
      await p.evaluate(() =>
        Object.defineProperty(navigator.storage, 'estimate', {
          value: async () => ({ usage: 98, quota: 100 }),
        }),
      )
      await p.getByText('本地数据与备份', { exact: true }).click()
      await p.getByText(/空间不足/).waitFor()
      const exported = p.waitForEvent('download')
      await btn('导出 JSON')
      await (await exported).saveAs(file('backup.json'))
      const data = readFileSync(file('backup.json'), 'utf8')
      assert(!data.includes(key))
      assert(JSON.parse(data).files.length >= 4)
      pass('low quota simulation and JSON backup without relay secret')
      await checkTrials(b)
    }
  }
  if (!process.env.PRINT_ONLY) {
    for (const [w, h, name] of [
      [320, 568, 'small'],
      [390, 844, 'android'],
      [834, 1112, 'tablet'],
      [1366, 820, 'dark'],
    ]) {
      capture(
        await b.newPage({
          viewport: { width: w, height: h },
          isMobile: w < 600,
          hasTouch: w < 1000,
          colorScheme: name === 'dark' ? 'dark' : 'light',
        }),
      )
      await p.goto(site + '#/study')
      await see('学习空间')
      for (const hash of ['library', 'study', 'print', 'me', 'chat']) {
        await route(hash)
        assert(
          await p.evaluate(
            () =>
              document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth + 2,
          ),
          name + ' ' + hash + ' overflow',
        )
      }
      await shot(name)
      pass(name + ' navigation and width')
    }
    const wb = await webkit.launch({ executablePath: process.env.WEBKIT_EXE || undefined })
    launches.push(wb)
    if (!process.env.ZHIYU_SITE) await checkCloud(wb)
    capture(await wb.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }))
    await p.goto(site)
    await p.waitForSelector('#prompt')
    await shot('webkit')
    await btn('资料')
    await see('资料中心')
    await p.reload()
    await see('资料中心')
    await btn('学习')
    await see('学习空间')
    await btn('打印')
    await see('打印中心')
    await btn('我的')
    await see('我的空间')
    pass('WebKit mobile, hash routes')
  }
  assert.deepEqual(errors, [])
} catch (e) {
  if (p) await shot('failure').catch(() => {})
  throw e
} finally {
  for (const browser of launches) await browser.close()
  relay.close()
  await server.close()
}
