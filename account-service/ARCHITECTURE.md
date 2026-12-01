# BEATLAB 账号服务架构

最后更新于：2026-11-30

## 1. 项目概述

为 BEATLAB 电子鼓 App 提供账号：手机号加验证码注册 / 登录，可选的登录密码，收藏、成绩和录音跟随账号保存，用户自行注销，以及一个管理后台。它是一个独立的 HTTP 服务，默认只监听本机 `127.0.0.1:8767`，与原型页面（8765）和 HIFIVE 联调台（8766）分开运行。原型页面里登录是可选的，不登录照常使用全部功能。

当前状态：只在本机以演示模式运行过。演示模式不发送短信，验证码显示在页面上和服务日志里。真实短信通道没有接入；`deploy/` 下的服务器部署文件是模板，没有在服务器上验证过。

## 2. 技术栈

| 分类 | 技术 | 版本/说明 |
| :--- | :--- | :--- |
| **后端框架** | FastAPI | 0.165.0（随之安装 Starlette 1.10.0、Pydantic 2.14.4），由 uvicorn 0.55.0 运行 |
| **数据库** | SQLite | Python 自带的 `sqlite3`（本机为 SQLite 3.45.1），单文件，WAL 模式 |
| **编程语言** | Python 3.11 | 管理页是原生 HTML / CSS / JavaScript，没有构建步骤 |
| **包管理器** | pip + venv | `requirements.txt` 固定运行依赖；`requirements-dev.txt` 另加 pytest 9.2.0、httpx2 2.16.2 |
| **部署环境** | 本机 | 服务器部署见 `deploy/DEPLOY.md`（systemd + nginx 模板，未验证） |
| **其他关键库** | 无 | 密码哈希（scrypt）、HMAC、随机数都用 Python 标准库 |

## 3. 目录结构

```text
account-service/
├── server.py                 启动入口：读配置、建应用、交给 uvicorn
├── account_service/
│   ├── config.py             配置：环境变量优先于 .env.local；不安全的组合拒绝启动
│   ├── db.py                 SQLite：表结构（按 PRAGMA user_version 迁移）、每个事务一条连接
│   ├── security.py           登录令牌、验证码、密码哈希、手机号打码
│   ├── sms.py                验证码的发送通道；目前只有写日志的 ConsoleSender
│   ├── validation.py         手机号、验证码、昵称、密码、三项练习数据的校验
│   ├── service.py            全部业务规则（AccountService），不含 HTTP
│   └── api.py                HTTP 层：路由、请求模型、错误格式、CORS、请求体上限、响应头
├── web/admin/                管理后台页面（index.html、admin.js、admin.css、favicon.svg）
├── tests/                    pytest：验证码与会话、账号与数据、管理员、HTTP 与配置
├── deploy/                   服务器部署模板：systemd 单元、nginx 站点、DEPLOY.md
├── requirements.txt / requirements-dev.txt
├── .env.example              配置模板；本机配置写在 .env.local（不入库）
├── data/                     运行后生成：accounts.sqlite3、secret.key（不入库）
├── README.md
└── ARCHITECTURE.md
```

## 4. 核心模块与数据流

### 4.1. 模块关系图 (Mermaid)

```mermaid
flowchart LR
    Page[原型页面 account.js] -- JSON + Bearer 令牌 --> CORS
    Admin[管理页 web/admin，同源] --> Guard
    subgraph api.py
        CORS[CORS 来源白名单] --> Guard[Guard：1 MB 上限、响应头、兜底 500]
        Guard --> Routes[路由与请求模型]
    end
    Routes --> Service[service.py：AccountService]
    Service --> Validation[validation.py]
    Service --> Security[security.py]
    Service --> DB[(db.py：SQLite)]
    Service --> Sms[sms.py：SmsSender]
    Sms --> Console[ConsoleSender：写到服务日志]
    Config[config.py] --> Routes
    Config --> Service
```

### 4.2. 主要数据流

1. **验证码登录 / 注册**
   - `POST /api/auth/code`：校验手机号，检查频率限制，生成 6 位验证码，库里只存它的 HMAC，交给发送通道。无论手机号是否已注册，回答相同。
   - `POST /api/auth/login`：核对最新一条未用过、未过期的验证码。通过后，手机号没有账号就创建（昵称默认「鼓手 + 尾号 4 位」），然后签发登录令牌。核对验证码、建账号、建会话在同一个事务里完成。
   - 之后的请求带 `Authorization: Bearer <令牌>`。服务端用令牌的 SHA-256 查会话，不使用 Cookie。
2. **登录密码（可选）**
   - 设置或修改密码必须提供当前密码，或一条用途为 `password` 的短信验证码；只凭登录状态不能改。成功后该账号其他设备上的登录全部失效。
   - `POST /api/auth/login/password`：账号不存在、没设密码、密码错误三种情况回答完全相同，并且都做一次等量的哈希计算。
3. **练习数据**
   - `GET /api/account/data` 取回收藏、成绩、录音；`PUT /api/account/data` 按字段整体替换，后写入的覆盖先写入的。
   - 每个字段逐项重建：只保留认识的键，类型或格式不对就整体拒绝（标识只允许字母、数字、`_`、`-`；分数、速度等必须是数字）。页面那一侧在入库前按同样的规则再过一遍。
4. **注销账号**
   - `POST /api/account/delete` 需要一条用途为 `delete` 的验证码（登录用的验证码不能用）。通过后在一个事务里删除账号、全部会话、练习数据和该手机号的验证码记录。
   - 审计记录只留账号 ID。频率限制记录里是手机号的 HMAC，24 小时后清除。账号 ID 不复用，同一手机号重新注册会得到新的 ID 和空账号。
5. **管理员**
   - 管理员身份只来自配置 `ACCOUNT_ADMIN_PHONES`：启动时按配置重写全部账号的角色，注册时按配置定角色；没有任何接口能修改角色。
   - 可以查看 / 查找账号（手机号始终打码），停用 / 启用，强制下线，清除密码，删除账号。不能对管理员账号做这些操作。每次操作写入 `audit_log`。

### 4.3. 数据表

| 表 | 内容 |
| :--- | :--- |
| `users` | `id`（自增且不复用）、`phone`（唯一）、`nickname`、`password_hash`（可空）、`role`（user / admin）、`status`（active / disabled）、`created_at`、`last_login_at` |
| `sms_codes` | `phone`、`purpose`（login / password / delete）、`code_hash`、`created_at`、`expires_at`、`attempts`、`consumed_at`、`ip`；两天后清除 |
| `sessions` | `token_hash`（唯一）、`user_id`、`method`（code / password）、`created_at`、`expires_at`、`last_seen_at`；随账号删除 |
| `user_data` | `user_id`、`favorites`、`history`、`recording`（三段 JSON 文本）、`updated_at`；随账号删除 |
| `audit_log` | `actor_id`、`action`、`target_id`、`detail`、`created_at`；只有 ID，没有手机号和昵称 |
| `rate_events` | `bucket`、`key`（手机号或来源地址的 HMAC）、`created_at`；一天后清除 |

表结构的版本记在 `PRAGMA user_version`。改表时在 `db.py` 的 `MIGRATIONS` 末尾追加一条，不修改已有的条目；数据库版本比程序新时拒绝启动。

### 4.4. 规则

| 项目 | 规则 |
| :--- | :--- |
| 验证码 | 6 位数字，5 分钟有效；每个用途只有最新一条可用，用过即失效，输错 5 次作废 |
| 发送频率 | 同一手机号同一用途 60 秒 1 条；同一手机号 24 小时 10 条（各用途合计）；同一来源地址 1 小时 20 条 |
| 验证码核对 | 同一来源地址 10 分钟内失败 30 次后拒绝 |
| 密码 | 8–64 位，同时包含字母和数字，不含空格，不包含本人手机号；scrypt（N=2^15、r=8、p=3、16 字节盐） |
| 密码登录失败 | 同一手机号 15 分钟 5 次后锁定密码登录（验证码登录不受影响）；同一来源地址 10 分钟 30 次 |
| 登录状态 | 256 位随机令牌，库里只存 SHA-256；默认 30 天；每个账号最多 10 个，超出时最早的失效 |
| 大小 | 请求体 1 MB；每项练习数据 256 KB；收藏 500 条、成绩 100 条、录音 6000 个音符 |
| 存储 | 验证码、令牌、密码都不以明文入库；手机号明文保存（登录和发短信需要），对外一律打码 |

演示模式（`ACCOUNT_SMS_MODE=demo`）只在请求直接来自本机、且不带任何代理转发头时才把验证码放进响应；`ACCOUNT_ENV=production` 时拒绝以演示模式启动。

开发环境下，请求的 Host 必须是本机名称（`127.0.0.1`、`localhost`、`[::1]`），否则返回 403。这是为了防止别处的网页把自己的域名改指向 127.0.0.1 之后，以“同源”的身份读到演示验证码。生产环境由反向代理决定对哪些域名提供服务。

接口只读取 `application/json` 的请求体。浏览器跨源发送 JSON 之前必须先询问（预检），所以不在 `ACCOUNT_ALLOWED_ORIGINS` 里的网页既发不出有效请求，也读不到回答。

## 5. API 端点 (Endpoints)

错误统一为 `{"error": {"code": "...", "message": "..."}}`，频率限制另带 `retryAfter`（秒）和 `Retry-After` 响应头。

| 方法 | 路径 | 描述 |
| :--- | :--- | :--- |
| `GET` | `/api/health` | 存活检查 |
| `GET` | `/api/config` | 页面需要的公开信息：短信模式、验证码长度与有效期、重发间隔、密码最短长度 |
| `POST` | `/api/auth/code` | `{phone}` 发送登录验证码 |
| `POST` | `/api/auth/login` | `{phone, code}` 登录；首次即注册。返回 `{token, user, isNew}` |
| `POST` | `/api/auth/login/password` | `{phone, password}` 密码登录 |
| `POST` | `/api/auth/logout` | 结束当前登录 |
| `GET` | `/api/account` | 当前账号：ID、打码手机号、昵称、角色、是否设了密码 |
| `PATCH` | `/api/account` | `{nickname}` 修改昵称（1–20 个字符） |
| `POST` | `/api/account/code` | `{purpose: password \| delete}` 向本账号手机发验证码 |
| `PUT` | `/api/account/password` | `{newPassword, currentPassword}` 或 `{newPassword, code}` |
| `GET` | `/api/account/data` | 取回收藏、成绩、录音 |
| `PUT` | `/api/account/data` | `{favorites?, history?, recording?}` 给出的字段整体替换 |
| `POST` | `/api/account/delete` | `{code}` 注销账号 |
| `GET` | `/api/admin/users` | 管理员：账号列表。`query`（完整手机号 / 尾号 4 位 / 昵称）、`status`、`page`、`pageSize` |
| `POST` | `/api/admin/users/{id}/{action}` | 管理员：`disable`、`enable`、`logout`、`clear-password` |
| `DELETE` | `/api/admin/users/{id}` | 管理员：删除账号及其数据 |
| `GET` | `/api/admin/audit` | 管理员：操作记录 |
| `GET` | `/admin/` | 管理后台页面（静态文件，与 API 同源） |

除 `/api/health`、`/api/config`、`/api/auth/code`、两个登录接口和 `/admin/` 静态文件外，都需要登录令牌；`/api/admin/*` 还要求角色是管理员。接口文档页面（`/docs`、`/openapi.json`）已关闭。

## 6. 外部依赖与集成

| 服务/库 | 用途 | 集成方式 |
| :--- | :--- | :--- |
| 原型页面 `app-prototype/account.js` | 登录界面、练习数据同步 | 跨源调用本服务；来源必须在 `ACCOUNT_ALLOWED_ORIGINS` 里 |
| 短信服务商 | 发送验证码 | **尚未接入**。`sms.py` 的 `SmsSender` 是接入点 |
| nginx（服务器上） | HTTPS、把访问者地址写进 `X-Real-IP` | 模板见 `deploy/`，未验证 |

## 7. 环境变量

写在 `.env.local` 或真实环境变量里，后者优先。模板见 `.env.example`。

| 变量名 | 描述 | 默认值 |
| :--- | :--- | :--- |
| `ACCOUNT_ENV` | `development`：只允许监听本机，自动生成密钥。`production`：必须给密钥，拒绝演示模式，来源必须是 https（本机回环地址除外） | `development` |
| `ACCOUNT_HOST` / `ACCOUNT_PORT` | 监听地址与端口 | `127.0.0.1` / `8767` |
| `ACCOUNT_DB_PATH` | SQLite 文件，相对路径从本目录算起 | `data/accounts.sqlite3` |
| `ACCOUNT_SECRET` | 至少 32 个字符，用于验证码和频率限制的 HMAC。更换后在途的验证码失效、频率限制重新计数，登录状态和密码不受影响 | 开发环境生成到 `data/secret.key` |
| `ACCOUNT_SMS_MODE` | `demo`：验证码显示在页面和服务日志里。`console`：只写服务日志 | `demo` |
| `ACCOUNT_ADMIN_PHONES` | 管理员手机号，逗号分隔；改动后重启生效 | 空 |
| `ACCOUNT_ALLOWED_ORIGINS` | 允许调用接口的页面来源，逗号分隔 | `http://127.0.0.1:8765,http://localhost:8765` |
| `ACCOUNT_TRUST_PROXY` | `1`：连接来自本机时，以 `X-Real-IP` 作为访问者地址（放在反向代理后面时使用） | `0` |
| `ACCOUNT_SESSION_DAYS` | 登录有效天数（1–365） | `30` |

## 8. 项目进度

> 记录项目从开始到现在已经完成的所有工作，每次新增追加到末尾。

| 完成日期 | 完成的功能/工作 | 说明 |
| :--- | :--- | :--- |
| 2026-11-30 | 手机号验证码注册 / 登录 | 首次验证即注册；验证码规则与频率限制；演示模式和只写日志的内测模式 |
| 2026-11-30 | 登录状态 | Bearer 令牌，30 天，可退出；每账号最多 10 个 |
| 2026-11-30 | 可选登录密码 | 凭验证码或当前密码设置 / 修改；密码登录及其防猜测限制 |
| 2026-11-30 | 练习数据跟随账号 | 收藏、成绩、录音的保存与取回，逐字段校验 |
| 2026-11-30 | 注销账号 | 专用验证码确认后立即删除账号、登录状态和数据 |
| 2026-11-30 | 管理后台 | 账号列表与查找、停用 / 启用、强制下线、清除密码、删除；操作记录 |
| 2026-11-30 | 配置保护 | 生产环境拒绝演示模式和缺省密钥，开发环境拒绝对外监听 |
| 2026-11-30 | 测试 | pytest 109 项；与页面一起的浏览器检查 13 项（见 `app-prototype/tests/e2e/account.cjs`） |
| 2026-11-30 | 服务器部署模板 | systemd 单元、nginx 站点和步骤说明；未在服务器上验证 |

## 9. 更新日志

| 日期 | 变更类型 | 描述 |
| :--- | :--- | :--- |
| 2026-11-30 | 初始化 | 创建账号服务、管理后台、测试、部署模板和本文档 |

*变更类型：`新增功能` / `优化重构` / `修复缺陷` / `配置变更` / `文档更新` / `依赖升级` / `初始化`*
