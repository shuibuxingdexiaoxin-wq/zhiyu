# 知屿 · ZhiYu

一个以本机存储为基础的个人学习空间。随时聊天、摘录资料、复习错题，或准备一份返校可以带走的练习。无注册、无打卡、无排名。

[打开知屿](https://shuibuxingdexiaoxin-wq.github.io/zhiyu/) · [源代码](https://github.com/shuibuxingdexiaoxin-wq/zhiyu) · [使用指南](GUIDE.md) · [测试与限制](TESTING.md) · [版本记录](CHANGELOG.md)

## 先试用

1. 打开网页。在「学习 → 笔记」新建笔记，输入标题和文字，点「预览」检查公式，再保存。未连接 AI 也可以使用。
2. 在「资料」导入自己的教材。原文件保留在本机。打开记录可核对提取文字、标为教材、截取错题或加入打印队列。
3. 在「打印」添加本机记录或输入正文。核对 A4 页数和答案后下载 PDF 或调用系统打印。
4. 在「我的 → 本地数据与备份」保存一份备份。浏览器存储可能被回收，也不会自动跨设备同步。

这是 0.1.0 公开测试版。在线问答需要个人专用转发服务与模型授权。公开网页没有默认可用的私人额度，未配置时显示设置入口。不要把私人 API 密钥发给别人或填入网页。

## 本机运行

使用 Node.js 24 和 pnpm 11.25.0。首次安装需联网。仓库里的源代码按 MIT 许可提供。

```sh
npm install -g pnpm@11.25.0
pnpm install --frozen-lockfile
pnpm dev
```

开发网址为 http://localhost:5173/zhiyu/ 。生产构建与测试使用下面的命令。

```sh
pnpm test
pnpm build
pnpm preview
```

生产预览默认使用 http://localhost:4173/zhiyu/ 。浏览器测试会自行启动预览，因此运行前请退出占用 4173 端口的进程。

```sh
pnpm exec playwright install chromium webkit
pnpm e2e
```

若使用带有 dist 目录的离线发行包，在解压目录执行 `node scripts/local.mjs` 即可打开本地生产版，无需安装前端依赖。只提供静态资源，默认仅监听本机。不要直接双击 index.html。线上、开发和本地预览使用不同来源，换地址前请先备份。

<a id="ai"></a>
## AI 服务与模型接入

转发进程只依赖 Node.js 内置模块。可单独部署 server/relay.mjs。GitHub Pages 只发布 dist。客户端通过转发口令访问两个接口，服务端从自己的环境变量读取供应商密钥。供应商密钥不会传给网页。

1. 在项目根目录把 .env.example 复制成 .env。Windows PowerShell 可用 `Copy-Item .env.example .env`。自行设置至少 24 位随机 ZHIYU_TOKEN，可在本机用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` 生成。妥善保存，只供自己使用。
2. 只配置想使用的厂商。填写 DEEPSEEK_KEY 或 QWEN_KEY。密钥只写在受控服务器的环境变量或本机 .env。请勿使用 VITE_ 前缀。不要把 .env 放入 public、dist、网盘公开目录、截图或提交记录。
3. 使用 `node --env-file=.env server/relay.mjs` 启动，默认监听 127.0.0.1:8787。打开本机网页，在「我的 → 模型连接」填写 http://127.0.0.1:8787 和 ZHIYU_TOKEN 的值。测试连接只检查身份和已配置模型列表，首条真实问答才验证厂商服务并可能计费。转发口令只存于当前网页内存，刷新后需重新填入。
4. 使用手机或公开 Pages 时，将转发服务独立部署在自己控制的 HTTPS 域名上，通过反向代理转到上述回环地址，保留 Authorization 请求头，关闭响应缓冲和正文日志，超时建议大于 155 秒。将 ALLOWED_ORIGINS 精确设为 `https://shuibuxingdexiaoxin-wq.github.io` 或自己的独立前端来源，不含路径，多个来源用英文逗号隔开。重启服务。手机网页填写转发服务的 HTTPS 地址。手机的 127.0.0.1 指向手机自身。
5. 服务端固定允许的模型和上游地址，路径自动追加 /chat/completions。若改模型名，请同步修改网页与服务端。按实际支持情况配置 VISION_MODELS，网页中也要开启相应能力。未启用视觉时可先做本机 OCR 并校对。
6. 只有勾选资料授权并确认发送范围后，才会把所选文字或相关片段发给模型。照片会以压缩图像发送。请先遮挡姓名、准考证、学校、住址等信息。关闭语音可避免使用浏览器的在线语音服务。对话会附带助手设定、上下文和已授权的相关记忆。
7. 使用可信上游。默认每分钟最多 8 次、滚动 24 小时最多 80 次，每次最多 6 张图、约 12 MB 请求体，模型输出上限 4096 Token。次数存在进程内，重启后复位。公网部署还需在厂商控制台设置费用上限并在网关限流。不要把个人口令公开分发。不要在公开实例中开放任意模型或任意上游地址。

| 服务 | 服务端设置 | 配置依据 |
| --- | --- | --- |
| DeepSeek | DEEPSEEK_BASE 与 DEEPSEEK_MODELS，默认 deepseek-flash，当前按文本使用 | [官方首次调用说明](https://api-docs.deepseek.com/zh-cn/) |
| 通义千问 | QWEN_BASE 与 QWEN_MODELS，默认 qwen3-vl-plus，可按账号地域改为业务空间专属域名 | [百炼视觉理解接入](https://help.aliyun.com/zh/model-studio/qwen-vl-compatible-with-openai) |
| 兼容接口 | CUSTOM_BASE、CUSTOM_KEY、CUSTOM_MODELS，可切换到支持流式 Chat Completions 的服务 | [百炼的兼容协议示例](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope/) |

后续如要使用 OpenAI GPT，在服务端设置 CUSTOM_BASE 为 `https://api.openai.com/v1`，CUSTOM_KEY 使用自行开通的 API 密钥，CUSTOM_MODELS 填写账号可用且兼容流式 Chat Completions 与 max_tokens 的模型名，在前端选「兼容接口」并填同名模型。按需在同一适配器切换 Kimi、豆包或本地兼容服务。此版只支持一组自定义服务。不兼容的工具、推理字段或 Responses 协议需要在 server/relay.mjs 增设转换。对话产品订阅和本应用的 API 配置各自独立。

## 本地存储与隐私

- Dexie / IndexedDB 数据库为 zhiyu.local.v1，包含资料、原始文件、检索分片、对话、偏好与调用统计。无云端学习数据库、无追踪、无远程家长端。含口令的请求不进入离线缓存。设备本身的数据库没有应用级加密。
- 所有同一协议、主机和端口下的页面共享浏览器来源。GitHub Pages 同一用户的不同项目子目录也有此风险。独立库名与缓存前缀只避免误覆盖，无法隔离同源脚本。个人敏感资料请使用独立来源，优先选择专用域名或仅本机地址。
- 临时对话不写入对话表，不自动读取记忆。主动保存、导出或打印的内容会留下独立副本。请求统计只含模型、用量、时间和费用估算。清空聊天不会自动删除已另存的笔记、引用快照或打印历史。
- 加密备份使用浏览器 Web Crypto 的 PBKDF2-SHA256 与 AES-256-GCM，随机盐和随机 IV。请妥善保管密码。恢复前核对预览并保留原始备份。切换浏览器、站点来源或清除缓存前请先导出。恢复后需要重新设置转发地址、确认授权。
- 本地索引按分片、标题、章节和关键词排序。资料和模型输出以文本及受限 Markdown 展示，外链图片不会自动拉取。模型没有直接修改数据库或调用外部工具的权限。资料有误时以原文件为准。

## 架构与更新

前端使用 React、TypeScript、Vite、Zustand、Dexie、Lucide 和手写主题样式。通过哈希路由支持 Pages 刷新。文档解析和导出按需加载，字体、OCR 资源和图标随构建发布。没有远程字体依赖。主入口为 src/main.tsx，数据模型在 src/data.ts，问答与检索在 src/ai.ts 和 src/chat.tsx，转发服务独立于前端。

- 默认 Vite base 为 /zhiyu/。其他静态站点可在构建进程中设置 ZHIYU_BASE，如 / 或 /study/。发布 dist 全部文件，确保 .mjs 为 JavaScript、.wasm 为 application/wasm，开启 HTTPS。国内网络可用性受服务商和当地网络条件影响。
- 在仓库 Settings → Pages 将来源设置为 GitHub Actions。推送 main 后由 .github/workflows/pages.yml 安装锁定依赖、运行转发测试、类型检查并构建，随后仅上传 dist。参见 [GitHub Pages 自定义工作流](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。
- 发布更新前执行测试和生产依赖审计，更新 package.json、应用内版本与 CHANGELOG.md。涉及表结构时新增 Dexie version 并保留迁移逻辑，同时更新备份版本与兼容测试。Service Worker 按文件摘要更新缓存，不清除个人数据。需要回退时通过新提交恢复上一个稳定版本，避免回退到无法识别现有数据库的版本。
- 交互设计参考了[分步学习](https://help.openai.com/en/articles/11780217-using-study-mode-in-chatgpt)、[基于资料的问答](https://support.google.com/gemininotebook/answer/16269187?hl=en)、[资料分类](https://www.notion.com/help/intro-to-databases)与[学练结合](https://yangcongxueyuan.com/digital-resource/)。岛屿图标、插画与应用界面为本项目独立实现。
