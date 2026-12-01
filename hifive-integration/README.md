# HIFIVE 本机联调台

已配置用户提供的官方公开测试账号，凭据保存在本机 `.env.local`，被 Git 忽略，并且无法通过 HTTP 下载。控制台：<http://127.0.0.1:8766>。

2026-11-12 实测：鉴权成功，返回 2 个电台及 11 个歌单，但歌单均显示 0 首歌曲；示例歌曲试听返回 `422：歌曲未授权-`。本轮真实调用 7 次，尚未获得可播放音频。需要 HIFIVE 提供该账号已授权的测试歌曲 ID；完整结果与可发给供应商的说明见 [QA.md](QA.md)。

## 在 App 里选曲

直接打开 [App 的 HIFIVE 曲库](http://127.0.0.1:8765/?v=20261112.4&source=hifive)。App 内可选歌单、搜索和选择歌曲，不必使用以下开发者表单。需要 8765 页面服务及本目录的 8766 服务同时运行，两者共用同一调用账本。

## 开发者联调台使用

1. 打开页面，点击「发送请求」读取电台。
2. 点击电台结果中的按钮，自动填入下一步的 GroupId，再点击「发送请求」。
3. 点击歌单结果中的按钮，填入 SheetId 并查询歌曲。
4. 若返回实际歌曲，点击「获取试听」，再发送请求；成功获得短期 HTTPS 地址后，点击页面播放器试听。HIFIVE 此接口是约 15 秒片段。
5. 也可从接口下拉框切换到搜索歌曲，输入歌手或歌名。业务成功但没有数据会明确显示空结果。

页面只有点击「发送请求」才调用 HIFIVE；加载页面、刷新本机状态、选择结果均不会消耗网关调用。保留原始业务码、JSON、耗时和本机调用历史，不把 HTTP 200 当作业务成功。

## 启动与配置

当前环境已创建虚拟环境并安装固定版本依赖。重新启动：

```powershell
Set-Location 'F:\电子鼓\hifive-integration'
.\.venv\Scripts\python.exe server.py
```

首次在其他电脑配置时：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env.local
```

编辑本机 `.env.local` 填写 AppId / ServerCode 后启动。不要将该文件发到前端或提交到 Git。环境变量优先于文件；修改配置后需重启服务。

- `HIFIVE_APP_ID`：官方测试账号或自己的 AppId。
- `HIFIVE_SERVER_CODE`：对应服务端密钥。
- `HIFIVE_CLIENT_ID`：本机联调的用户标识，默认 `beatlab-local-test`。
- `HIFIVE_DAILY_LIMIT`：本工具上限，默认 25、最大 100。共享测试账号的真实剩余额度无法从本工具得知，平台可更早限流。

本机账本 `.state/usage.json` 按北京时间跨日更新并跨重启保留；失败的实际请求尝试也计数，不通过自动重试消耗额度。每秒至多发起一次调用，低于官方 QPS 10。一次 SDK 调用超时为 12 秒。

## 供脚本调用

无需在脚本中重复放密钥，调用本机服务即可：

```powershell
$payload = @{ action = 'Channel'; version = 'V4.2.0'; params = @{} } | ConvertTo-Json
Invoke-RestMethod -Uri 'http://127.0.0.1:8766/api/call' -Method Post -ContentType 'application/json' -Body $payload
```

只开放 `Channel`、`ChannelSheet`、`SheetMusic`、`SearchMusic`、`TrafficTrial`。结果中的 ID 才用于后续查询，接口文档的示例 ID 不保证当前测试账号可以播放。

## 范围

这是接口调试工具，与 8765 端口的电子鼓原型分别运行。当前不下载、代理或缓存音乐音频；播放器直接使用服务商返回的短期地址。未开放购买、订单、正式整曲播放或自动使用量上报。

试听链接在服务商有效期内使用；音频失败会提示，不会自动切换到整曲。官方上报字段 Duration 的具体计量及上报触发时机未明确，本工具不编造上报记录。账号测试内容和正式曲库覆盖不同，接口联调成功不表示获得热门歌曲正式跟练内容。

## 官方依据

- [快速入门与公开测试](https://open.haifanwu.com/api/base/V4.2.0/startIntro)
- [Python SDK](https://open.haifanwu.com/api/base/V4.2.0/method/sdk/python)
- [签名规范](https://open.haifanwu.com/api/base/V4.2.0/method/sign)
- [15 秒试听](https://open.haifanwu.com/api/base/V4.2.0/service/traffic/trial)
- [有效期及音频缓存限制](https://open.haifanwu.com/api/base/V4.2.0/others/tips)

官方文档存在版本混用，页面提供 V4.2.0 / V4.1.2 / V4.1.1 手动选择，不自动换版本重试。SDK 签名需要将 `version` 保留在请求参数中，已由官方 SDK 完成。当前实测结果见 [QA.md](QA.md)。
