# 知屿私人云端转发

## 首次部署

1. 确认 Cloudflare Workers 为 [Free 免费套餐](https://developers.cloudflare.com/workers/platform/pricing/)。服务使用一个 [SQLite Durable Object](https://developers.cloudflare.com/durable-objects/platform/pricing/)。请保持免费套餐，遇到升级或付款要求就停止。网络必须能访问 GitHub Pages、自己的 Worker 和上游服务。部分网络可能无法访问 workers.dev。
2. 在百炼北京确认[免费额度与用完即停](https://help.aliyun.com/zh/model-studio/new-free-quota)，为下方五个模型逐一开启并等到生效。使用单独的自定义 API Key，仅允许这五个模型。若任何一个模型没有有效的免费额度，先不要启用此服务。知屿不能查询百炼余额，实际扣费控制依赖百炼开关。
3. 若已经有知屿 Worker，直接进行下一步。全新部署可用 [Cloudflare 的部署入口](https://deploy.workers.cloudflare.com/?url=https://github.com/shuibuxingdexiaoxin-wq/zhiyu/tree/main/server) 或在本目录以官方 Wrangler 登录并运行 `wrangler deploy`。确认名称未被占用。自行托管网页时，先把 cloud.mjs 中的 site 改为自己的 HTTPS 来源，并核对跳转路径。只信任自己管理的来源。
4. 在 Workers & Pages 选择自己的知屿 Worker，打开 Settings 里的 Variables and Secrets。添加下列四项，全部选 [Secret](https://developers.cloudflare.com/workers/configuration/secrets/)，保存并部署。不要把值写进仓库、部署日志、截图、聊天或网址。

| 名称 | 内容 |
| --- | --- |
| QWEN_KEY | 百炼北京业务空间的完整按量付费 API Key |
| QWEN_BASE | 同一空间按量付费左侧的 OpenAI 兼容 Base URL，以 /compatible-mode/v1 结尾 |
| ZHIYU_TOKEN | 密码管理器新生成的 32 位随机字母和数字，作为私人配对口令，另行保管 |
| TRIAL_CONFIRMED_UNTIL | 在以上免费条件均已确认后，填五个模型中最早的到期日，格式 YYYY-MM-DD。北京时间该日零点起停止请求 |

开放的模型为 qwen3-vl-plus、qwen3.8-27b、qwen4-max、deepseek-v4.1-flash、qwen4-35b-a3b。百炼返回 403 后，对应模型在同一试用日期内保持停用。不要通过更改日期绕过停用。不会自动重发或换模型。切勿为了继续使用关闭用完即停。

## 手机和电脑

在每台私人设备上打开自己的 Worker 根网址。跳转后核对服务地址，填 ZHIYU_TOKEN，保留「在此私人设备上自动连接」，点「保存设置」。首次使用可以直接选择模型。若未跳转或在主屏幕应用内操作，可在知屿的「配置 AI 连接」手动填写 Worker 的 HTTPS 地址和配对口令。旧版页面如有更新提示请先更新。

以后打开知屿或恢复联网时自动查询模型列表，不会自动提问。无需运行本机转发程序。手机浏览器、主屏幕应用和电脑浏览器可能需要分别配对。历史记录、资料与偏好只在各自浏览器内，使用备份功能迁移。清除浏览器数据之前请备份。

## 隐私与停用

- 启用自动连接后，浏览器以不可导出的 Web Crypto 密钥加密设备凭证并保存在 IndexedDB。备份不含设备凭证、配对口令或地址。同一来源的脚本可以使用凭证，请保护好浏览器、设备和网站部署账号。公共设备上关闭自动连接。
- 点「已自动连接 → 断开并忘记此设备」清除本机凭证并尝试通知云端撤销。离线撤销失败、设备遗失或口令泄漏时，在 Cloudflare 换一个全新 ZHIYU_TOKEN 使旧授权全部失效。不要重用旧口令。可同时保留最近 12 个设备凭证。
- 转发会经过 Cloudflare，确认发送的内容将传给百炼。服务不写入对话、图片或原始口令，持久状态仅含授权摘要、调用时间和模型停用记录。网页来源白名单不能替代口令。所有设备共享每分钟 8 次、滚动 24 小时 80 次限制，每条最多 6 张图片，请求体上限 12 MB。
- 如需停止全部调用，可在 Cloudflare 删除 QWEN_KEY 并部署，或在百炼禁用该密钥。云端配置不全或试用到期时服务暂停。
