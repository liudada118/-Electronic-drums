# 电子鼓

传感器电子鼓（BEATLAB）的全部材料：产品文档、调研、浏览器原型、安卓应用和配套工具。2026-11-27 从调研仓库 `D:\pm-skill` 迁出，集中放在 F 盘。

## 东西在哪

| 位置 | 内容 |
|---|---|
| [产品文档/](产品文档/) | 当前有效的两份 PRD 和一份立项风险评审；旧版本在 `产品文档/存档/` |
| [调研/](调研/) | 市场、竞品、用户人群、教学融合、曲库供应商询价，共 5 份 |
| [Obsidian笔记/](Obsidian笔记/) | 产品功能架构、流程架构等 4 份层级笔记 |
| [曲库清单/](曲库清单/) | QQ 音乐流行歌曲清单（完整清单和精选 100 首） |
| [app-prototype/](app-prototype/) | 浏览器原型：曲库、整曲鼓点跟练、闯关、自由演奏、传感器鼓接入 |
| [hifive-integration/](hifive-integration/) | HIFIVE 曲库的本机签名服务，原型的「HIFIVE 曲库」标签用它 |
| [beatlab-stems/](beatlab-stems/) | 把歌曲里的鼓声分离出去的工具（Demucs），用来制作可跟练的伴奏 |
| [存档/](存档/) | `app-prototype.zip`：2026-11-17 打包的原型快照，比当前的 `app-prototype` 旧 |
| `F:\beatlab-mobile` | 安卓应用。**不在本文件夹里**，原因见下 |

安卓应用放在 `F:\beatlab-mobile`，与本文件夹并排：安卓的构建工具在 Windows 上不接受带中文的工程路径。它打包时从 `..\电子鼓\app-prototype` 取页面，所以这两个文件夹要保持并排；挪动其中一个时，用环境变量 `BEATLAB_WEB_DIR` 指明原型的位置。

## 当前版本

- 玩具电子鼓：[PRD v0.3](产品文档/PRD-传感器玩具电子鼓.md)，依据 [用户人群调研](调研/玩具电子鼓产品与用户人群调研-2026-11-09.md)。
- 成人演奏与训练软件：[PRD v0.2](产品文档/PRD-传感器电子鼓演奏与训练软件.md)，配套 [立项风险评审](产品文档/PreMortem-传感器电子鼓演奏与训练软件-2026-10-30.md)。两份 PRD 分开管理。
- 原型的功能、验证记录和结构：[README](app-prototype/README.md)、[QA](app-prototype/QA.md)、[ARCHITECTURE](app-prototype/ARCHITECTURE.md)。

## 怎么启动

浏览器原型：

```powershell
python "F:\电子鼓\app-prototype\serve.py"
```

然后打开 <http://127.0.0.1:8765>。关掉命令窗口即停止。

HIFIVE 曲库服务（只有要用「HIFIVE 曲库」标签时才需要）：

```powershell
Set-Location 'F:\电子鼓\hifive-integration'
.\.venv\Scripts\python.exe server.py
```

安卓应用的调试和打包步骤见 `F:\beatlab-mobile\README.md`。

## 注意

- 这些文件夹都没有纳入版本管理，改动前自己留备份。原型的历次备份在 `F:\beatlab-mobile\backup`。
- 《天外来物》的音频只供内部演示，没有分发授权：`app-prototype/assets/music/tianwailaiwu.mp3`、`beatlab-stems` 的输入输出、`F:\beatlab-mobile\music` 都不要外传，含这首歌的安装包也一样。
- `hifive-integration/.env.local` 里是 HIFIVE 账号凭据，不要外传。
