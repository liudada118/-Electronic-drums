# 电子鼓

传感器电子鼓（JQTempo）的全部材料：产品文档、调研、浏览器原型、安卓应用和配套工具。2026-11-27 从调研仓库 `D:\pm-skill` 迁出，集中放在 F 盘。

## 东西在哪

| 位置 | 内容 |
|---|---|
| [产品文档/](产品文档/) | 当前有效的两份 PRD 和一份立项风险评审；旧版本在 `产品文档/存档/`。`PRD-传感器玩具电子鼓-v0.4-飞书导入版-带格式.docx` 是玩具版 PRD v0.4 导出的 Word 文件，用来导入飞书；PRD 改动后用同目录的 `export_feishu_docx.py` 重新导出（用法见脚本开头）。不带「带格式」的那份 `…飞书导入版.docx` 是有缺陷的旧文件（标题没有样式），可以删除 |
| [调研/](调研/) | 市场、竞品、用户人群、教学融合、曲库供应商询价，共 5 份 |
| [Obsidian笔记/](Obsidian笔记/) | 产品架构、产品功能架构、流程架构、玩具版 PRD 的层级版等 6 份层级笔记 |
| [曲库清单/](曲库清单/) | QQ 音乐流行歌曲清单（完整清单和精选 100 首） |
| [app-prototype/](app-prototype/) | 浏览器原型：曲库、整曲鼓点跟练、闯关、自由演奏、传感器鼓接入 |
| [hifive-integration/](hifive-integration/) | HIFIVE 的本机签名服务和开发者联调台 |
| [account-service/](account-service/) | 账号服务：手机号验证码注册 / 登录、可选的登录密码、练习记录跟随账号、注销账号、管理后台。原型右上角的「登录」用它；目前是演示模式，不发真实短信，也没有部署到服务器 |
| [beatlab-stems/](beatlab-stems/) | 把歌曲里的鼓声分离出去的工具（Demucs），用来制作可跟练的伴奏 |
| [存档/](存档/) | `app-prototype.zip`：2026-11-17 打包的原型快照，比当前的 `app-prototype` 旧。`账号功能改动前-20261130/`：2026-11-30 加入账号功能之前的 `app.js`、`index.html`、原型的三份文档和本文件 |
| `F:\beatlab-mobile` | 安卓应用。**不在本文件夹里**，原因见下 |

安卓应用放在 `F:\beatlab-mobile`，与本文件夹并排：安卓的构建工具在 Windows 上不接受带中文的工程路径。它打包时从 `..\电子鼓\app-prototype` 取页面，所以这两个文件夹要保持并排；挪动其中一个时，用环境变量 `BEATLAB_WEB_DIR` 指明原型的位置。

## 当前版本

- 玩具电子鼓：[PRD v0.4](产品文档/PRD-传感器玩具电子鼓.md)，依据 [用户人群调研](调研/玩具电子鼓产品与用户人群调研-2026-11-09.md)。
- 成人演奏与训练软件：[PRD v0.2](产品文档/PRD-传感器电子鼓演奏与训练软件.md)，配套 [立项风险评审](产品文档/PreMortem-传感器电子鼓演奏与训练软件-2026-10-30.md)。两份 PRD 分开管理。
- 原型的功能、验证记录和结构：[README](app-prototype/README.md)、[QA](app-prototype/QA.md)、[ARCHITECTURE](app-prototype/ARCHITECTURE.md)。
- 账号服务的用法、结构和服务器部署：[README](account-service/README.md)、[ARCHITECTURE](account-service/ARCHITECTURE.md)、[部署说明](account-service/deploy/DEPLOY.md)。

## 怎么启动

在项目根目录运行一条命令，同时启动原型页面、账号服务和 HIFIVE 曲库服务（需要 Node.js 18 以上，不用 `npm install`）：

```powershell
npm start
```

每行输出前面标着它来自哪个服务，全部就绪后列出各自的地址，然后打开 <http://127.0.0.1:8765>。按 Ctrl+C 一起停止；在 Windows 上 npm 可能再问一句「终止批处理操作吗」，回答 Y。`npm run dev` 是同一个命令。

- 端口已被占用的服务会跳过，说明它已经在运行。要换成新代码，先关掉旧的再运行。
- 某个服务没启动成功（例如缺虚拟环境、配置有误）时，会显示原因，其余服务照常运行。
- 脚本在 `tools/start.cjs`，可用的环境变量写在文件开头。

也可以分别启动。浏览器原型：

```powershell
python "F:\电子鼓\app-prototype\serve.py"
```

然后打开 <http://127.0.0.1:8765>。关掉命令窗口即停止。

如需单独运行 HIFIVE 本机开发者联调台，执行以下命令。

```powershell
Set-Location 'F:\电子鼓\hifive-integration'
.\.venv\Scripts\python.exe server.py
```

账号服务（只有要用原型右上角的「登录」时才需要；不启动时原型照常可用）：

```powershell
Set-Location 'F:\电子鼓\account-service'
.\.venv\Scripts\python.exe server.py
```

管理后台在 <http://127.0.0.1:8767/admin/>，管理员手机号的配置方法见 [账号服务的说明](account-service/README.md)。

安卓应用的调试和打包步骤见 `F:\beatlab-mobile\README.md`。

## 注意

- 本文件夹从 2026-12-01 起是一个 git 仓库，远程是公开仓库 <https://github.com/liudada118/-Electronic-drums>，推上去的内容任何人都能看到。下面这些不入库，只在这台电脑上，换电脑要另行拷贝：`hifive-integration/.env.local`、账号数据 `account-service/data/`、《天外来物》的音频和含它的 `存档/app-prototype.zip`、`beatlab-stems` 的模型与输入输出、各个 `.venv`；规则写在各级 `.gitignore` 里。安卓工程 `beatlab-mobile` 不在这个仓库里，仍然没有纳入版本管理。原型的历次备份在 `F:\beatlab-mobile\backup`。
- 《天外来物》的音频只供内部演示，没有分发授权：`app-prototype/assets/music/tianwailaiwu.mp3`、`beatlab-stems` 的输入输出、`F:\beatlab-mobile\music` 都不要外传，含这首歌的安装包也一样。
- `hifive-integration/.env.local` 里是 HIFIVE 账号凭据，不要外传。
- 账号服务运行后会生成 `account-service/data/`，里面是账号数据（含手机号）；它和 `account-service/.env.local` 都不要外传。
